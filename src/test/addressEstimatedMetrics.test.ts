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
});
