import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { addressService } from "../services/addressService";
import { apiClient } from "../services/apiClient";
import {
  FirestoreAdapter,
  InMemoryFirestoreDriver,
} from "../services/firestoreAdapter";
import { authManager } from "../services/authAdapter";
import { LegacyCartAddressAdapter } from "../services/legacyCartAddressAdapter";
import * as routingService from "../services/routingService";
import * as reverseGeocodingService from "../services/reverseGeocodingService";
import { settingsService, DEFAULT_DELIVERY_SETTINGS } from "../services/settingsService";

describe("Address estimated distance and time storage in Firebase", () => {
  let driver: InMemoryFirestoreDriver;
  let originalAdapter: FirestoreAdapter;
  let originalApiMode: ReturnType<typeof apiClient.getMode>;
  const userId = "ONCUS0000104";

  beforeEach(async () => {
    vi.clearAllMocks();
    addressService.clearAddressCache();
    authManager.resetMode();

    driver = new InMemoryFirestoreDriver();
    const adapter = new FirestoreAdapter(driver, { legacyCustomerSubcollections: true });
    originalAdapter = apiClient.getFirestoreAdapter();
    originalApiMode = apiClient.getMode();

    apiClient.setFirestoreAdapter(adapter);
    apiClient.setMode("emulator");
    apiClient.resetSourceState();

    await driver.setDoc("onlineCustomers", userId, {
      id: userId,
      userId,
      name: "Saravana Kumar",
      phone: "+919876543210",
      primaryAddressId: null,
    });

    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue({
      ...DEFAULT_DELIVERY_SETTINGS,
      storeCoordinates: { lat: 11.459319, lng: 77.333565 },
    });
  });

  afterEach(() => {
    addressService.clearAddressCache();
    apiClient.setFirestoreAdapter(originalAdapter);
    apiClient.setMode(originalApiMode);
    apiClient.resetSourceState();
    vi.restoreAllMocks();
  });

  it("computes and stores estimatedDistanceKm and estimatedTimeMinutes when adding a new address (with fallback estimation)", async () => {
    vi.spyOn(routingService, "getDrivingRoute").mockResolvedValue(null);

    const saved = await addressService.addAddress({
      userId,
      tag: "Home",
      name: "Saravana Kumar",
      phone: "+919876543210",
      houseNo: "14/2",
      street: "Main Road",
      city: "Gobichettipalayam",
      pincode: "638452",
      lat: 11.495,
      lng: 77.38,
      isDefault: true,
    });

    expect(saved.estimatedDistanceKm).toBeGreaterThan(5);
    expect(saved.estimatedTimeMinutes).toBeGreaterThanOrEqual(1);

    const storedDoc = await driver.getDoc(`onlineCustomers/${userId}/addresses`, saved.id);
    expect(storedDoc?.["estimatedDistanceKm"]).toBe(saved.estimatedDistanceKm);
    expect(storedDoc?.["estimatedTimeMinutes"]).toBe(saved.estimatedTimeMinutes);
  });

  it("uses OSRM route distance and duration when available on add and updates them on address edit", async () => {
    const routeSpy = vi
      .spyOn(routingService, "getDrivingRoute")
      .mockResolvedValueOnce({ distanceKm: 4.8, durationMinutes: 11 })
      .mockResolvedValueOnce({ distanceKm: 18.5, durationMinutes: 34 });

    const created = await addressService.addAddress({
      userId,
      tag: "Home",
      name: "Saravana Kumar",
      phone: "+919876543210",
      houseNo: "14/2",
      street: "Kutchery Street",
      city: "Gobichettipalayam",
      pincode: "638452",
      lat: 11.4602,
      lng: 77.35,
      isDefault: true,
    });

    expect(created.estimatedDistanceKm).toBe(4.8);
    expect(created.estimatedTimeMinutes).toBe(11);

    let storedDoc = await driver.getDoc(`onlineCustomers/${userId}/addresses`, created.id);
    expect(storedDoc?.["estimatedDistanceKm"]).toBe(4.8);
    expect(storedDoc?.["estimatedTimeMinutes"]).toBe(11);

    // Edit address coordinates -> recalculated and saved in Firebase
    const updated = await addressService.updateAddress(created.id, {
      userId,
      street: "Erode Main Road",
      city: "Erode",
      pincode: "638011",
      lat: 11.341,
      lng: 77.7172,
    });

    expect(routeSpy).toHaveBeenCalledTimes(2);
    expect(updated.estimatedDistanceKm).toBe(18.5);
    expect(updated.estimatedTimeMinutes).toBe(34);

    storedDoc = await driver.getDoc(`onlineCustomers/${userId}/addresses`, created.id);
    expect(storedDoc?.["estimatedDistanceKm"]).toBe(18.5);
    expect(storedDoc?.["estimatedTimeMinutes"]).toBe(34);
  });

  it("recalculates metrics directly inside LegacyCartAddressAdapter when coordinates change without explicit estimates", async () => {
    const legacyAdapter = new LegacyCartAddressAdapter(driver);
    const created = await legacyAdapter.addAddress(userId, {
      name: "Near Store",
      phone: "+919876543210",
      houseNo: "1",
      street: "Market St",
      city: "Gobichettipalayam",
      pincode: "638452",
      lat: 11.465,
      lng: 77.34,
    });

    expect(created.estimatedDistanceKm).toBeGreaterThan(0);
    expect(created.estimatedTimeMinutes).toBeGreaterThanOrEqual(1);

    const updated = await legacyAdapter.updateAddress(userId, created.id, {
      lat: 11.341,
      lng: 77.7172,
      city: "Erode",
    });

    expect(updated.estimatedDistanceKm).toBeGreaterThan(20);
    expect(updated.estimatedDistanceKm).not.toBe(created.estimatedDistanceKm);
    expect(updated.estimatedTimeMinutes).toBeGreaterThan(created.estimatedTimeMinutes!);

    const storedDoc = await driver.getDoc(`onlineCustomers/${userId}/addresses`, created.id);
    expect(storedDoc?.["estimatedDistanceKm"]).toBe(updated.estimatedDistanceKm);
    expect(storedDoc?.["estimatedTimeMinutes"]).toBe(updated.estimatedTimeMinutes);
  });

  it("re-validates service area and updates metrics for all other existing addresses whenever a new address is added", async () => {
    vi.spyOn(routingService, "getDrivingRoute").mockResolvedValue(null);

    // Seed two existing addresses directly in Firestore before service-area rules tightened:
    // 1) Coords within 20 km (eligible under 50 km), missing inServiceArea & estimates
    // 2) Coords 60+ km away (outside 50 km), wrongly marked inServiceArea: true previously
    await driver.setDoc(`onlineCustomers/${userId}/addresses`, "addr_existing_in", {
      id: "addr_existing_in",
      userId,
      tag: "Home",
      name: "Saravana Kumar",
      phone: "+919876543210",
      houseNo: "10",
      street: "Town Road",
      city: "Gobichettipalayam",
      pincode: "638452",
      lat: 11.47,
      lng: 77.35,
      inServiceArea: false,
    });
    await driver.setDoc(`onlineCustomers/${userId}/addresses`, "addr_existing_out", {
      id: "addr_existing_out",
      userId,
      tag: "Work",
      name: "Saravana Kumar",
      phone: "+919876543210",
      houseNo: "99",
      street: "Chennai Hwy",
      city: "Chennai",
      pincode: "600001",
      lat: 13.0827,
      lng: 80.2707,
      inServiceArea: true,
    });
    await driver.updateDoc("onlineCustomers", userId, { primaryAddressId: "addr_existing_out" });

    // Store shrinks radius to 25 km; existing default in Chennai is outside, Gobi is inside,
    // and user adds a new serviceable address (isDefault: false).
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue({
      ...DEFAULT_DELIVERY_SETTINGS,
      deliveryRadiusKm: 25,
      storeCoordinates: { lat: 11.459319, lng: 77.333565 },
    });

    const savedNew = await addressService.addAddress({
      userId,
      tag: "Other",
      name: "Saravana Kumar",
      phone: "+919876543210",
      houseNo: "22",
      street: "Bazaar Street",
      city: "Gobichettipalayam",
      pincode: "638454",
      lat: 11.462,
      lng: 77.34,
      isDefault: false,
    });

    // Newly added serviceable address takes default since previous default was out of service area
    expect(savedNew.inServiceArea).toBe(true);
    expect(savedNew.isDefault).toBe(true);

    const updatedInDoc = await driver.getDoc(`onlineCustomers/${userId}/addresses`, "addr_existing_in");
    expect(updatedInDoc?.["inServiceArea"]).toBe(true);
    expect(typeof updatedInDoc?.["estimatedDistanceKm"]).toBe("number");
    expect(typeof updatedInDoc?.["estimatedTimeMinutes"]).toBe("number");

    const updatedOutDoc = await driver.getDoc(`onlineCustomers/${userId}/addresses`, "addr_existing_out");
    expect(updatedOutDoc?.["inServiceArea"]).toBe(false);
    expect(typeof updatedOutDoc?.["estimatedDistanceKm"]).toBe("number");
    expect(updatedOutDoc?.["estimatedDistanceKm"]).toBeGreaterThan(200);

    const cached = addressService.getCachedAddressesSnapshot(userId);
    expect(cached?.find((a) => a.id === savedNew.id)?.isDefault).toBe(true);
    expect(cached?.find((a) => a.id === "addr_existing_in")?.inServiceArea).toBe(true);
    expect(cached?.find((a) => a.id === "addr_existing_out")?.inServiceArea).toBe(false);
    expect(cached?.find((a) => a.id === "addr_existing_out")?.isDefault).toBe(false);
  });

  it("geocodes changed storeAddress even when stale default coordinates exist and validates new + existing addresses against the new store", async () => {
    vi.restoreAllMocks();
    settingsService.invalidateCache();
    vi.spyOn(routingService, "getDrivingRoute").mockResolvedValue(null);
    const geocodeSpy = vi
      .spyOn(reverseGeocodingService, "geocodeStoreAddress")
      .mockResolvedValue({ lat: 11.2325, lng: 77.1065 });

    await driver.setDoc("businessSettings", "businessSettings", {
      storeName: "Sriman Smart Store",
      storeAddress: "Annur Road, Coimbatore, Tamil Nadu 641653",
      deliveryRadiusKm: 15,
      centerLat: 11.459319,
      centerLng: 77.333565,
      state: "Tamil Nadu",
    });

    // Existing saved address near old Gobichettipalayam store (~36 km from Annur/Coimbatore)
    await driver.setDoc(`onlineCustomers/${userId}/addresses`, "addr_old_gobi", {
      id: "addr_old_gobi",
      userId,
      tag: "Home",
      name: "Saravana Kumar",
      phone: "+919876543210",
      houseNo: "14/2",
      street: "Main Road",
      city: "Gobichettipalayam",
      pincode: "638452",
      lat: 11.459319,
      lng: 77.333565,
      inServiceArea: true,
    });
    await driver.updateDoc("onlineCustomers", userId, { primaryAddressId: "addr_old_gobi" });

    const freshConfig = await settingsService.getDeliveryConfiguration({ forceRefresh: true });
    expect(geocodeSpy).toHaveBeenCalledWith("Annur Road, Coimbatore, Tamil Nadu 641653");
    expect(freshConfig.storeCoordinates).toEqual({ lat: 11.2325, lng: 77.1065 });
    expect(freshConfig.serviceAreaDistrict).toBe("Coimbatore");

    // Manual address without coordinates inside the new store's PIN/city is serviceable
    const manualNewStoreAddr = addressService.validateDeliveryServiceability(
      { city: "Annur", state: "Tamil Nadu", pincode: "641653" },
      freshConfig,
    );
    expect(manualNewStoreAddr.eligible).toBe(true);

    // Adding an address near the new store succeeds as inServiceArea: true and demotes out-of-range old store default
    const addedNew = await addressService.addAddress({
      userId,
      tag: "Work",
      name: "Saravana Kumar",
      phone: "+919876543210",
      houseNo: "88",
      street: "Annur Main Rd",
      city: "Coimbatore",
      pincode: "641653",
      lat: 11.235,
      lng: 77.11,
      isDefault: false,
    });

    expect(addedNew.inServiceArea).toBe(true);
    expect(addedNew.isDefault).toBe(true);

    const oldGobiDoc = await driver.getDoc(`onlineCustomers/${userId}/addresses`, "addr_old_gobi");
    expect(oldGobiDoc?.["inServiceArea"]).toBe(false);
    expect(oldGobiDoc?.["estimatedDistanceKm"]).toBeGreaterThan(15);

    settingsService.invalidateCache();
  });
});
