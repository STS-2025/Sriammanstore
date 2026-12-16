export const STORE_COORDINATES = {
  lat: 11.459319,
  lng: 77.333565,
  maxRadiusKm: 6.0,
  deliveryRadiusKm: 50.0,
  storeName: "Sriman Smart Store",
  locationName: "Gobichettipalayam, Erode",
  storeAddress: "Kasipalayam, Gobichettipalayam, Erode, Tamil Nadu 638454",
  serviceAreaDistrict: "Erode",
  serviceAreaState: "Tamil Nadu",
  serviceAreaPincodePrefix: "638",
};

/**
 * Calculates Great-Circle distance between two coordinates in kilometers using Haversine formula.
 */
export function calculateDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number = STORE_COORDINATES.lat,
  lon2: number = STORE_COORDINATES.lng
): number {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function isWithinDeliveryGeofence(
  lat: number,
  lng: number,
  maxRadiusKm: number = STORE_COORDINATES.maxRadiusKm,
  storeLat: number = STORE_COORDINATES.lat,
  storeLng: number = STORE_COORDINATES.lng
): { eligible: boolean; distanceKm: number } {
  const distanceKm = calculateDistanceKm(lat, lng, storeLat, storeLng);
  return {
    eligible: distanceKm <= maxRadiusKm,
    distanceKm,
  };
}

export interface DeliveryServiceabilityResult {
  eligible: boolean;
  distanceKm: number;
  maxRadiusKm: number;
  reason?: string;
  storeName: string;
  storeAddress: string;
}

/**
 * Validates delivery serviceability against dynamic store configuration (50 km radius, Erode, Tamil Nadu).
 */
export function validateDeliveryServiceability(
  address: {
    lat?: number;
    lng?: number;
    city?: string;
    district?: string;
    street?: string;
    landmark?: string;
    state?: string;
    pincode?: string;
  },
  options: {
    maxRadiusKm?: number;
    storeLat?: number;
    storeLng?: number;
    storeName?: string;
    storeAddress?: string;
    serviceAreaDistrict?: string;
    serviceAreaState?: string;
    deliveryZones?: string[];
  } = {}
): DeliveryServiceabilityResult {
  const maxRadiusKm = options.maxRadiusKm ?? STORE_COORDINATES.deliveryRadiusKm;
  const storeLat = options.storeLat ?? STORE_COORDINATES.lat;
  const storeLng = options.storeLng ?? STORE_COORDINATES.lng;
  const storeName = options.storeName ?? STORE_COORDINATES.storeName;
  const storeAddress = options.storeAddress ?? STORE_COORDINATES.storeAddress;
  const targetDistrict = options.serviceAreaDistrict ?? STORE_COORDINATES.serviceAreaDistrict;

  // Live and pinned points use exact coordinates, so validate their distance
  // before considering neighborhood names or postal data.
  if (typeof address.lat === "number" && typeof address.lng === "number" && (address.lat !== 0 || address.lng !== 0)) {
    const distanceKm = calculateDistanceKm(address.lat, address.lng, storeLat, storeLng);
    if (distanceKm > maxRadiusKm) {
      return {
        eligible: false,
        distanceKm,
        maxRadiusKm,
        reason: `Delivery is unavailable beyond ${maxRadiusKm} km from ${storeName} at ${storeAddress}. This location is approximately ${distanceKm} km away.`,
        storeName,
        storeAddress,
      };
    }
    return {
      eligible: true,
      distanceKm,
      maxRadiusKm,
      storeName,
      storeAddress,
    };
  }

  // Admin-managed delivery zones are neighborhoods, so match them against
  // customer-entered address text before consulting any legacy GPS defaults.
  const deliveryZones = options.deliveryZones?.filter(Boolean) ?? [];
  if (deliveryZones.length > 0) {
    const normalizedAddress = [
      address.city,
      address.district,
      address.street,
      address.landmark,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    const matchedZone = deliveryZones.find((zone) => {
      const normalizedZone = zone
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      return normalizedZone && normalizedAddress.includes(normalizedZone);
    });
    return {
      eligible: Boolean(matchedZone),
      distanceKm: 0,
      maxRadiusKm,
      ...(!matchedZone
        ? {
            reason: `Delivery is available in ${deliveryZones.join(", ")}. Please include your neighborhood in the address.`,
          }
        : {}),
      storeName,
      storeAddress,
    };
  }

  // Without coordinates, validate service area (district/state/pincode) against active store settings.
  const pincode = (address.pincode || "").trim();
  const city = (address.city || "").trim().toLowerCase();
  const district = (address.district || "").trim().toLowerCase();
  const street = (address.street || "").trim().toLowerCase();
  const landmark = (address.landmark || "").trim().toLowerCase();
  const state = (address.state || "").trim().toLowerCase();

  const storePinMatch = storeAddress.match(/\b(\d{6})\b/);
  const storePinPrefix = storePinMatch?.[1]?.slice(0, 3) ?? STORE_COORDINATES.serviceAreaPincodePrefix;
  const targetDistrictLower = targetDistrict.trim().toLowerCase();
  const targetStateLower = (options.serviceAreaState ?? STORE_COORDINATES.serviceAreaState)
    .trim()
    .toLowerCase();

  const storeAreaTokens = storeAddress
    .toLowerCase()
    .replace(/\b\d{6}\b/g, " ")
    .split(/[^a-z]+/)
    .filter((token) => token.length >= 4 && !["road", "street", "main", "nagar", "india", "tamil", "nadu"].includes(token));

  const addressSearchText = [district, city, street, landmark].filter(Boolean).join(" ");
  const matchesStorePin = Boolean(pincode && storePinPrefix && pincode.startsWith(storePinPrefix));
  const matchesLegacyErodeTowns =
    targetDistrictLower.includes("erode") &&
    ["erode", "gobichettipalayam", "bhavani", "perundurai", "sathyamangalam", "anthiyur"].some(
      (town) => addressSearchText.includes(town),
    );
  const matchesConfiguredDistrictOrStore =
    (targetDistrictLower.length >= 3 && addressSearchText.includes(targetDistrictLower)) ||
    storeAreaTokens.some((token) => addressSearchText.includes(token)) ||
    matchesLegacyErodeTowns;

  const isValidState =
    !state ||
    !targetStateLower ||
    state.includes(targetStateLower) ||
    (targetStateLower.includes("tamil") && (state.includes("tamil") || state === "tn"));

  if (!isValidState) {
    return {
      eligible: false,
      distanceKm: 0,
      maxRadiusKm,
      reason: `Deliveries are currently restricted to ${targetDistrict} district and up to ${maxRadiusKm} km from ${storeName} at ${storeAddress}.`,
      storeName,
      storeAddress,
    };
  }

  if (matchesStorePin || matchesConfiguredDistrictOrStore || (!pincode && !city && !district)) {
    return {
      eligible: true,
      distanceKm: 0,
      maxRadiusKm,
      storeName,
      storeAddress,
    };
  }

  return {
    eligible: false,
    distanceKm: 0,
    maxRadiusKm,
    reason: `Deliveries are currently restricted to ${targetDistrict} district and up to ${maxRadiusKm} km from ${storeName} at ${storeAddress}.`,
    storeName,
    storeAddress,
  };
}

export interface ExpressDeliveryEligibilityResult {
  eligible: boolean;
  distanceKm: number;
  expressRadiusKm: number;
  reason?: string;
}

const LOCAL_EXPRESS_PINCODES = new Set(["638452", "638453", "638454", "638476"]);

/**
 * Evaluates whether an address qualifies for Express 60-Min delivery.
 * Express requires the address to be within overall store serviceability and within
 * the store's local express radius (default 6 km) or local hub town (Gobichettipalayam).
 */
export function validateExpressDeliveryEligibility(
  address:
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
  options: {
    maxRadiusKm?: number;
    expressRadiusKm?: number;
    storeLat?: number;
    storeLng?: number;
    storeName?: string;
    storeAddress?: string;
    serviceAreaDistrict?: string;
    serviceAreaState?: string;
    deliveryZones?: string[];
  } = {}
): ExpressDeliveryEligibilityResult {
  const serviceRadiusKm = options.maxRadiusKm ?? STORE_COORDINATES.deliveryRadiusKm;
  const expressRadiusKm = Math.min(
    serviceRadiusKm,
    options.expressRadiusKm ?? STORE_COORDINATES.maxRadiusKm
  );
  const storeName = options.storeName ?? STORE_COORDINATES.storeName;

  if (!address) {
    return {
      eligible: false,
      distanceKm: 0,
      expressRadiusKm,
      reason: "Express delivery may not be available due to address and the ordering time..",
    };
  }

  const serviceability = validateDeliveryServiceability(address, options);
  if (!serviceability.eligible) {
    return {
      eligible: false,
      distanceKm: serviceability.distanceKm,
      expressRadiusKm,
      reason: serviceability.reason || "Express 60-Min is unavailable outside our delivery area",
    };
  }

  if (
    typeof address.lat === "number" &&
    typeof address.lng === "number" &&
    (address.lat !== 0 || address.lng !== 0)
  ) {
    const distanceKm = serviceability.distanceKm;
    if (distanceKm > expressRadiusKm) {
      return {
        eligible: false,
        distanceKm,
        expressRadiusKm,
        reason: `Express available within ${expressRadiusKm} km (${distanceKm} km away) · Standard delivery available`,
      };
    }
    return {
      eligible: true,
      distanceKm,
      expressRadiusKm,
    };
  }

  const deliveryZones = options.deliveryZones?.filter(Boolean) ?? [];
  if (deliveryZones.length > 0) {
    return {
      eligible: true,
      distanceKm: 0,
      expressRadiusKm,
    };
  }

  const pincode = (address.pincode || "").trim();
  const normalizedText = [
    address.city,
    address.street,
    address.landmark,
    address.district,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const storePinMatch = (options.storeAddress || "").match(/\b(\d{6})\b/);
  const storeHubTown = (options.serviceAreaDistrict || "").trim().toLowerCase();
  const isLocalHubTown =
    LOCAL_EXPRESS_PINCODES.has(pincode) ||
    (storePinMatch?.[1] !== undefined && pincode === storePinMatch[1]) ||
    (storeHubTown.length >= 3 && normalizedText.includes(storeHubTown)) ||
    normalizedText.includes("gobichettipalayam") ||
    normalizedText.includes("kasipalayam") ||
    /\bgobi\b/.test(normalizedText);

  if (isLocalHubTown) {
    return {
      eligible: true,
      distanceKm: 0,
      expressRadiusKm,
    };
  }

  return {
    eligible: false,
    distanceKm: 0,
    expressRadiusKm,
    reason: `Express available within ${expressRadiusKm} km of ${storeName} · Standard delivery available`,
  };
}



