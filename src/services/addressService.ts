import { apiClient } from "./apiClient";
import type { Address } from "../types";
import {
  calculateDistanceKm,
  isWithinDeliveryGeofence,
  validateDeliveryServiceability,
  validateExpressDeliveryEligibility,
  type DeliveryServiceabilityResult,
  type ExpressDeliveryEligibilityResult,
} from "../lib/haversine";
import { authManager } from "./authAdapter";
import { productionAddressReader } from "./productionAddressReader";
import { resolveCustomerDataSource } from "./customerDataSourceResolver";
import { getDrivingRoute } from "./routingService";
import {
  DEFAULT_DELIVERY_SETTINGS,
  settingsService,
  type StoreDeliverySettings,
} from "./settingsService";
import { measureLoad } from "../lib/performanceDiagnostics";

export const STORE_ADDRESSES_UPDATED_EVENT = "sri-amman:addresses-updated";

const cachedAddressesByUser = new Map<string, Address[]>();
const inFlightAddressRequests = new Map<string, Promise<Address[]>>();

function resolveAddressLookupIds(userId?: string, legacySassId?: string) {
  const cleanUserId = (userId || "").trim();
  if (!cleanUserId) {
    return { cleanUserId: "", resolvedUserId: "", resolvedLegacySassId: legacySassId };
  }
  let resolvedUserId = cleanUserId;
  let resolvedLegacySassId = legacySassId;
  try {
    const ds = resolveCustomerDataSource(cleanUserId);
    resolvedUserId = ds.canonicalCustomerId;
    resolvedLegacySassId = legacySassId || ds.legacySassId;
  } catch {
    // fallback to cleanUserId
  }
  return { cleanUserId, resolvedUserId, resolvedLegacySassId };
}

function notifyAddressesUpdated(userId: string, addresses: Address[]): void {
  cachedAddressesByUser.set(userId, addresses);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(STORE_ADDRESSES_UPDATED_EVENT, {
        detail: { userId, addresses },
      })
    );
  }
}

const FALLBACK_AVERAGE_DELIVERY_SPEED_KMH = 25;

export function estimateFallbackTravelMinutes(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return 1;
  return Math.max(1, Math.round((distanceKm / FALLBACK_AVERAGE_DELIVERY_SPEED_KMH) * 60));
}

async function computeAddressDeliveryEstimates(
  lat: unknown,
  lng: unknown,
  configOverride?: StoreDeliverySettings,
): Promise<{ estimatedDistanceKm: number; estimatedTimeMinutes: number } | null> {
  const numLat = typeof lat === "number" ? lat : Number(lat);
  const numLng = typeof lng === "number" ? lng : Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng) || (numLat === 0 && numLng === 0)) {
    return null;
  }

  const config =
    configOverride ??
    (await settingsService
      .getDeliveryConfiguration()
      .catch(() => DEFAULT_DELIVERY_SETTINGS));
  const store = config?.storeCoordinates ?? DEFAULT_DELIVERY_SETTINGS.storeCoordinates;
  const directDistanceKm = calculateDistanceKm(numLat, numLng, store.lat, store.lng);
  const route = await getDrivingRoute(store, { lat: numLat, lng: numLng }).catch(() => null);

  const rawDistance = route?.distanceKm ?? directDistanceKm;
  const estimatedDistanceKm = Number.isFinite(rawDistance)
    ? Math.round(rawDistance * 100) / 100
    : directDistanceKm;
  const estimatedTimeMinutes =
    route?.durationMinutes && Number.isFinite(route.durationMinutes)
      ? Math.max(1, Math.round(route.durationMinutes))
      : estimateFallbackTravelMinutes(estimatedDistanceKm);

  return { estimatedDistanceKm, estimatedTimeMinutes };
}

export const addressService = {
  getCachedAddressesSnapshot(userId?: string, legacySassId?: string): Address[] | null {
    const { resolvedUserId } = resolveAddressLookupIds(userId, legacySassId);
    if (!resolvedUserId) return null;
    return cachedAddressesByUser.get(resolvedUserId) ?? null;
  },

  clearAddressCache(userId?: string): void {
    if (!userId) {
      cachedAddressesByUser.clear();
      inFlightAddressRequests.clear();
      return;
    }
    const { resolvedUserId } = resolveAddressLookupIds(userId);
    if (resolvedUserId) {
      cachedAddressesByUser.delete(resolvedUserId);
      inFlightAddressRequests.delete(resolvedUserId);
    }
  },

  async getAddresses(userId?: string, legacySassId?: string): Promise<Address[]> {
    const { cleanUserId, resolvedUserId, resolvedLegacySassId } = resolveAddressLookupIds(
      userId,
      legacySassId
    );
    if (!cleanUserId) return [];

    const existingRequest = inFlightAddressRequests.get(resolvedUserId);
    if (existingRequest) {
      return existingRequest;
    }

    const requestPromise = (async () => {
      let result: Address[];
      if (authManager.getMode() === "production") {
        if (resolvedLegacySassId) {
          result = await measureLoad("data addresses", () =>
            productionAddressReader.getCustomerAddresses(
              resolvedUserId,
              undefined,
              resolvedLegacySassId
            )
          );
        } else {
          result = await measureLoad("data addresses", () =>
            productionAddressReader.getCustomerAddresses(resolvedUserId)
          );
        }
      } else {
        const list = await apiClient.get<Address[]>("/addresses", { userId: resolvedUserId });
        result = list || [];
      }

      notifyAddressesUpdated(resolvedUserId, result);
      return result;
    })();

    inFlightAddressRequests.set(resolvedUserId, requestPromise);
    try {
      return await requestPromise;
    } finally {
      if (inFlightAddressRequests.get(resolvedUserId) === requestPromise) {
        inFlightAddressRequests.delete(resolvedUserId);
      }
    }
  },

  async addAddress(address: Omit<Address, "id">): Promise<Address> {
    const cleanUserId = (address.userId || "").trim();
    if (!cleanUserId) {
      throw new Error("Cannot save an address without a valid customer userId");
    }
    const { resolvedUserId } = resolveAddressLookupIds(cleanUserId);
    const deliveryConfig = await settingsService
      .getDeliveryConfiguration({ forceRefresh: true })
      .catch(() => DEFAULT_DELIVERY_SETTINGS);

    const existingAddresses = await this.getAddresses(cleanUserId).catch(
      () => cachedAddressesByUser.get(resolvedUserId) ?? []
    );

    const hasExplicitEstimates =
      typeof address.estimatedDistanceKm === "number" &&
      Number.isFinite(address.estimatedDistanceKm) &&
      typeof address.estimatedTimeMinutes === "number" &&
      Number.isFinite(address.estimatedTimeMinutes);
    const computedEstimates = hasExplicitEstimates
      ? null
      : await computeAddressDeliveryEstimates(address.lat, address.lng, deliveryConfig);

    const candidateAddress: Omit<Address, "id"> = {
      ...address,
      ...(computedEstimates ?? {}),
      userId: cleanUserId,
    };
    const newServiceability = this.validateDeliveryServiceability(
      candidateAddress,
      deliveryConfig
    );

    const newId = `addr_${Date.now()}`;
    const newAddress: Address = {
      ...candidateAddress,
      inServiceArea:
        typeof address.inServiceArea === "boolean"
          ? address.inServiceArea
          : newServiceability.eligible,
      id: newId,
    };
    if (newAddress.isDefault) {
      await this.clearOtherDefaults(cleanUserId, undefined, existingAddresses);
    }
    const saved = await apiClient.post<Address>("/addresses", newAddress);
    let finalSaved: Address = {
      ...saved,
      inServiceArea:
        typeof saved.inServiceArea === "boolean"
          ? saved.inServiceArea
          : newServiceability.eligible,
    };

    const otherAddresses = existingAddresses.filter((other) => other.id !== saved.id);
    if (otherAddresses.length > 0) {
      const evaluatedOthers = await Promise.all(
        otherAddresses.map(async (other) => {
          const serviceability = this.validateDeliveryServiceability(other, deliveryConfig);
          const refreshedEstimates = await computeAddressDeliveryEstimates(
            other.lat,
            other.lng,
            deliveryConfig
          );
          return { other, serviceability, refreshedEstimates };
        })
      );

      // Re-evaluate default choice if an existing default became outside the service area
      let promotedAddressId: string | null = finalSaved.isDefault ? finalSaved.id : null;
      if (!promotedAddressId) {
        const outOfServiceDefault = evaluatedOthers.find(
          ({ other, serviceability }) => other.isDefault && !serviceability.eligible
        );
        if (outOfServiceDefault) {
          if (newServiceability.eligible) {
            promotedAddressId = finalSaved.id;
          } else {
            const firstEligibleOther = evaluatedOthers.find(
              ({ serviceability }) => serviceability.eligible
            );
            if (firstEligibleOther) {
              promotedAddressId = firstEligibleOther.other.id;
            }
          }
        }
      }

      if (promotedAddressId === finalSaved.id && !finalSaved.isDefault) {
        const promotedPatch = await apiClient
          .patch<Address>(
            `/addresses/${encodeURIComponent(finalSaved.id)}?userId=${encodeURIComponent(cleanUserId)}`,
            { isDefault: true, userId: cleanUserId }
          )
          .catch(() => null);
        finalSaved = promotedPatch
          ? { ...finalSaved, ...promotedPatch, isDefault: true }
          : { ...finalSaved, isDefault: true };
      }

      const revalidatedOthers = await Promise.all(
        evaluatedOthers.map(async ({ other, serviceability, refreshedEstimates }) => {
          const targetDefault =
            promotedAddressId !== null ? other.id === promotedAddressId : other.isDefault;
          const nextDistance = refreshedEstimates?.estimatedDistanceKm ?? other.estimatedDistanceKm;
          const nextTime = refreshedEstimates?.estimatedTimeMinutes ?? other.estimatedTimeMinutes;

          const patch: Partial<Address> & { userId: string } = { userId: cleanUserId };
          let hasChanges = false;

          if (other.inServiceArea !== serviceability.eligible) {
            patch.inServiceArea = serviceability.eligible;
            hasChanges = true;
          }
          if (
            refreshedEstimates &&
            (other.estimatedDistanceKm !== refreshedEstimates.estimatedDistanceKm ||
              other.estimatedTimeMinutes !== refreshedEstimates.estimatedTimeMinutes)
          ) {
            patch.estimatedDistanceKm = refreshedEstimates.estimatedDistanceKm;
            patch.estimatedTimeMinutes = refreshedEstimates.estimatedTimeMinutes;
            hasChanges = true;
          }
          if (other.isDefault !== targetDefault) {
            patch.isDefault = targetDefault;
            hasChanges = true;
          }

          if (!hasChanges) {
            return other;
          }

          const updatedOther = await apiClient
            .patch<Address>(
              `/addresses/${encodeURIComponent(other.id)}?userId=${encodeURIComponent(cleanUserId)}`,
              patch
            )
            .catch(() => null);

          if (updatedOther) {
            return updatedOther;
          }
          return {
            ...other,
            inServiceArea: serviceability.eligible,
            isDefault: targetDefault,
            ...(nextDistance !== undefined ? { estimatedDistanceKm: nextDistance } : {}),
            ...(nextTime !== undefined ? { estimatedTimeMinutes: nextTime } : {}),
          };
        })
      );

      notifyAddressesUpdated(resolvedUserId, [finalSaved, ...revalidatedOthers]);
    } else {
      notifyAddressesUpdated(resolvedUserId, [finalSaved]);
    }

    return finalSaved;
  },

  async updateAddress(id: string, data: Partial<Address>): Promise<Address> {
    if (data.isDefault && data.userId) {
      await this.clearOtherDefaults(data.userId, id);
    }
    const deliveryConfig = await settingsService
      .getDeliveryConfiguration({ forceRefresh: true })
      .catch(() => DEFAULT_DELIVERY_SETTINGS);
    const hasExplicitEstimates =
      typeof data.estimatedDistanceKm === "number" &&
      Number.isFinite(data.estimatedDistanceKm) &&
      typeof data.estimatedTimeMinutes === "number" &&
      Number.isFinite(data.estimatedTimeMinutes);
    const resolvedUserIdForLookup = data.userId
      ? resolveAddressLookupIds(data.userId).resolvedUserId
      : "";
    const cachedMatch = resolvedUserIdForLookup
      ? cachedAddressesByUser.get(resolvedUserIdForLookup)?.find((a) => a.id === id)
      : undefined;

    let payload: Partial<Address> = { ...data };
    if (!hasExplicitEstimates) {
      const effectiveLat = data.lat !== undefined ? data.lat : cachedMatch?.lat;
      const effectiveLng = data.lng !== undefined ? data.lng : cachedMatch?.lng;
      const computedEstimates = await computeAddressDeliveryEstimates(
        effectiveLat,
        effectiveLng,
        deliveryConfig
      );
      if (computedEstimates) {
        payload = {
          ...payload,
          ...computedEstimates,
        };
      }
    }
    if (payload.inServiceArea === undefined) {
      const mergedForValidation = {
        ...cachedMatch,
        ...payload,
      };
      payload.inServiceArea = this.validateDeliveryServiceability(
        mergedForValidation,
        deliveryConfig
      ).eligible;
    }
    const query = payload.userId ? `?userId=${encodeURIComponent(payload.userId)}` : "";
    const updated = await apiClient.patch<Address>(
      `/addresses/${encodeURIComponent(id)}${query}`,
      payload
    );
    const targetUser = payload.userId || updated.userId;
    if (targetUser) {
      const { resolvedUserId } = resolveAddressLookupIds(targetUser);
      const prev = cachedAddressesByUser.get(resolvedUserId);
      if (prev) {
        notifyAddressesUpdated(
          resolvedUserId,
          prev.map((a) =>
            a.id === updated.id
              ? updated
              : updated.isDefault
                ? { ...a, isDefault: false }
                : a
          )
        );
      }
    }
    return updated;
  },

  async deleteAddress(id: string, userId?: string): Promise<void> {
    const cleanUserId = (userId || "").trim();
    const query = cleanUserId ? `?userId=${encodeURIComponent(cleanUserId)}` : "";
    await apiClient.delete(`/addresses/${encodeURIComponent(id)}${query}`);
    if (cleanUserId) {
      const { resolvedUserId } = resolveAddressLookupIds(cleanUserId);
      const prev = cachedAddressesByUser.get(resolvedUserId);
      if (prev) {
        notifyAddressesUpdated(
          resolvedUserId,
          prev.filter((a) => a.id !== id)
        );
      }
    }
  },

  async setDefaultAddress(id: string, userId: string): Promise<void> {
    const cleanUserId = (userId || "").trim();
    if (!cleanUserId) {
      throw new Error("Cannot set default address without a valid customer userId");
    }
    const { resolvedUserId } = resolveAddressLookupIds(cleanUserId);
    await this.clearOtherDefaults(cleanUserId, id);
    await apiClient.patch<Address>(`/addresses/${encodeURIComponent(id)}`, {
      isDefault: true,
      userId: cleanUserId,
    });
    const prev = cachedAddressesByUser.get(resolvedUserId);
    if (prev) {
      notifyAddressesUpdated(
        resolvedUserId,
        prev.map((a) => ({ ...a, isDefault: a.id === id }))
      );
    }
  },

  async clearOtherDefaults(
    userId: string,
    currentId?: string,
    prefetchedAddresses?: Address[],
  ): Promise<void> {
    const addresses = prefetchedAddresses ?? (await this.getAddresses(userId));
    const defaults = addresses.filter((a) => a.isDefault && a.id !== currentId);
    await Promise.all(
      defaults.map((a) =>
        apiClient.patch(`/addresses/${encodeURIComponent(a.id)}`, {
          isDefault: false,
          userId,
        })
      )
    );
  },

  validateGeofence(lat: number, lng: number, maxRadiusKm?: number) {
    return isWithinDeliveryGeofence(lat, lng, maxRadiusKm);
  },

  /**
   * Validates address deliverability against dynamic store configuration (50 km radius, Erode, Tamil Nadu).
   */
  validateDeliveryServiceability(
    address: Address | { lat?: number; lng?: number; city?: string; district?: string; street?: string; landmark?: string; state?: string; pincode?: string },
    config?: Partial<StoreDeliverySettings>
  ): DeliveryServiceabilityResult {
    const options: Parameters<typeof validateDeliveryServiceability>[1] = {};
    if (config?.deliveryRadiusKm !== undefined) options.maxRadiusKm = config.deliveryRadiusKm;
    if (config?.storeCoordinates?.lat !== undefined) options.storeLat = config.storeCoordinates.lat;
    if (config?.storeCoordinates?.lng !== undefined) options.storeLng = config.storeCoordinates.lng;
    if (config?.storeName !== undefined) options.storeName = config.storeName;
    if (config?.storeAddress !== undefined) options.storeAddress = config.storeAddress;
    if (config?.serviceAreaDistrict !== undefined) options.serviceAreaDistrict = config.serviceAreaDistrict;
    if (config?.serviceAreaState !== undefined) options.serviceAreaState = config.serviceAreaState;
    if (config?.deliveryZones !== undefined) options.deliveryZones = config.deliveryZones;

    return validateDeliveryServiceability(address, options);
  },

  /**
   * Evaluates whether an address qualifies for Express 60-Min delivery.
   */
  validateExpressDeliveryEligibility(
    address:
      | Address
      | {
          lat?: number;
          lng?: number;
          city?: string;
          district?: string;
          street?: string;
          landmark?: string;
          state?: string;
          pincode?: string;
        }
      | null
      | undefined,
    config?: Partial<StoreDeliverySettings>
  ): ExpressDeliveryEligibilityResult {
    const options: Parameters<typeof validateExpressDeliveryEligibility>[1] = {};
    if (config?.deliveryRadiusKm !== undefined) options.maxRadiusKm = config.deliveryRadiusKm;
    if (config?.storeCoordinates?.lat !== undefined) options.storeLat = config.storeCoordinates.lat;
    if (config?.storeCoordinates?.lng !== undefined) options.storeLng = config.storeCoordinates.lng;
    if (config?.storeName !== undefined) options.storeName = config.storeName;
    if (config?.storeAddress !== undefined) options.storeAddress = config.storeAddress;
    if (config?.serviceAreaDistrict !== undefined) options.serviceAreaDistrict = config.serviceAreaDistrict;
    if (config?.serviceAreaState !== undefined) options.serviceAreaState = config.serviceAreaState;
    if (config?.deliveryZones !== undefined) options.deliveryZones = config.deliveryZones;

    return validateExpressDeliveryEligibility(address, options);
  },
};
