import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { getSettledCurrentPosition } from "../lib/geolocationUtils";
import * as googleMapsLoader from "../services/googleMapsLoader";
import * as reverseGeocodingService from "../services/reverseGeocodingService";
import { AddressFormModal } from "../components/location/AddressFormModal";
import { LocationPinPicker } from "../components/location/LocationPinPicker";
import { DEFAULT_DELIVERY_SETTINGS } from "../services/settingsService";

describe("Location accuracy upgrades (watchPosition settle, Google ROOFTOP ranking, map search bar)", () => {
  const originalGeolocation = navigator.geolocation;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, "geolocation", {
      value: originalGeolocation,
      configurable: true,
    });
  });

  it("waits briefly via watchPosition when initial GPS accuracy is coarse and resolves when accuracy tightens <= 30m", async () => {
    vi.useFakeTimers();

    const capturedWatch: { onSuccess?: PositionCallback } = {};
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((success: PositionCallback) => {
      capturedWatch.onSuccess = success;
      return 7;
    });

    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        watchPosition,
        clearWatch,
        getCurrentPosition: vi.fn(),
      },
    });

    const promise = getSettledCurrentPosition({
      targetAccuracyMeters: 30,
      settleWindowMs: 2500,
    });

    // First coarse Wi-Fi fix (450 m) does not resolve immediately
    capturedWatch.onSuccess?.({
      coords: { latitude: 8.815, longitude: 78.128, accuracy: 450 },
    } as GeolocationPosition);

    let resolvedEarly = false;
    void promise.then(() => {
      resolvedEarly = true;
    });
    await Promise.resolve();
    expect(resolvedEarly).toBe(false);

    // Refined GPS fix (12 m) arrives 1s later and resolves immediately
    vi.advanceTimersByTime(1000);
    capturedWatch.onSuccess?.({
      coords: { latitude: 8.816127, longitude: 78.129319, accuracy: 12 },
    } as GeolocationPosition);

    const settled = await promise;
    expect(settled.coords.latitude).toBeCloseTo(8.816127, 5);
    expect(settled.coords.accuracy).toBe(12);
    expect(clearWatch).toHaveBeenCalledWith(7);
  });

  it("passes language='en' and region='IN' to Google Geocoder and prefers ROOFTOP street_address over APPROXIMATE results", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-google-key");

    const capturedRequests: Array<Record<string, unknown>> = [];
    vi.spyOn(googleMapsLoader, "loadGoogleMapsApi").mockResolvedValue({
      maps: {
        Geocoder: class {
          geocode(req: Record<string, unknown>, cb: (results: any[], status: string) => void) {
            capturedRequests.push(req);
            cb(
              [
                {
                  types: ["locality", "political"],
                  geometry: { location_type: "APPROXIMATE" },
                  formatted_address: "Old Broad Area, Thoothukudi, Tamil Nadu 628001, India",
                  address_components: [
                    { long_name: "Wrong Broad Street", types: ["route"] },
                    { long_name: "Thoothukudi", types: ["locality", "political"] },
                    { long_name: "628001", types: ["postal_code"] },
                  ],
                },
                {
                  types: ["street_address"],
                  geometry: { location_type: "ROOFTOP" },
                  formatted_address: "1st W St, Kurinji Nagar, Thoothukudi, Tamil Nadu 628002, India",
                  address_components: [
                    { long_name: "1st W St", types: ["route"] },
                    { long_name: "Kurinji Nagar", types: ["neighborhood", "political"] },
                    { long_name: "Thoothukudi", types: ["locality", "political"] },
                    { long_name: "Tamil Nadu", types: ["administrative_area_level_1", "political"] },
                    { long_name: "628002", types: ["postal_code"] },
                  ],
                },
              ],
              "OK",
            );
          }
        },
      },
    } as any);

    const resolved = await reverseGeocodingService.reverseGeocodeCoordinates({
      lat: 8.816199,
      lng: 78.129399,
    });

    expect(capturedRequests[0]).toMatchObject({
      location: { lat: 8.816199, lng: 78.129399 },
      language: "en",
      region: "IN",
    });
    expect(resolved.road).toBe("1st W St");
    expect(resolved.street).toBe("1st W St, Kurinji Nagar");
    expect(resolved.pincode).toBe("628002");
  });

  it("shows live tracking loading animation while locating and low-accuracy warning when live GPS accuracy exceeds 150m", async () => {
    vi.spyOn(reverseGeocodingService, "reverseGeocodeCoordinates").mockResolvedValue({
      houseNo: "",
      street: "Kurinji Nagar",
      city: "Thoothukudi",
      state: "Tamil Nadu",
      pincode: "628002",
    });

    const capturedPos: { success?: PositionCallback } = {};
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((success: PositionCallback) => {
          capturedPos.success = success;
        }),
      },
    });

    render(
      <AddressFormModal
        isOpen={true}
        modalKey="new"
        title="Add New Delivery Location"
        submitLabel="Save Location"
        deliveryConfig={DEFAULT_DELIVERY_SETTINGS}
        initialValues={{ tag: "Home", name: "Test", phone: "9876543210", state: "Tamil Nadu" }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const trackBtn = screen.getByRole("button", { name: /Track Live Location/i });
    fireEvent.click(trackBtn);

    expect(screen.getByTestId("track-live-location-spinner")).toBeTruthy();
    expect(screen.getByTestId("live-location-loading-banner")).toBeTruthy();
    expect(trackBtn.getAttribute("aria-busy")).toBe("true");

    await act(async () => {
      capturedPos.success?.({
        coords: { latitude: 8.8161, longitude: 78.1293, accuracy: 480 },
      } as GeolocationPosition);
    });

    const warning = await screen.findByTestId("live-location-accuracy-warning");
    expect(warning.textContent).toContain("480 m");
    expect(warning.textContent).toContain("Pin on Map");
    expect(screen.queryByTestId("track-live-location-spinner")).toBeNull();
    expect(screen.queryByTestId("live-location-loading-banner")).toBeNull();
  });

  it("renders search bar inside LocationPinPicker and moves pin when selecting a searched street/landmark", async () => {
    vi.spyOn(googleMapsLoader, "loadGoogleMapsApi").mockRejectedValue(new Error("Offline test"));
    vi.spyOn(reverseGeocodingService, "reverseGeocodeCoordinates").mockResolvedValue({
      houseNo: "",
      street: "Aadhiran Cafe, 1st W St",
      city: "Thoothukudi",
      state: "Tamil Nadu",
      pincode: "628002",
    });
    vi.spyOn(reverseGeocodingService, "searchAddressSuggestions").mockResolvedValue([
      {
        id: "place-aadhiran",
        primaryText: "Aadhiran Cafe",
        secondaryText: "1st W St, Kurinji Nagar, Thoothukudi 628002",
        street: "1st W St, Kurinji Nagar",
        city: "Thoothukudi",
        state: "Tamil Nadu",
        pincode: "628002",
        lat: 8.8164,
        lng: 78.1295,
        source: "osm",
      },
    ]);

    const onChange = vi.fn();
    render(
      <LocationPinPicker
        position={null}
        defaultCenter={{ lat: 8.816, lng: 78.129 }}
        onChange={onChange}
      />,
    );

    const searchInput = await screen.findByLabelText("Search street, area, or nearby landmark on map");
    await act(async () => {
      fireEvent.change(searchInput, { target: { value: "Aadhiran" } });
    });

    const option = await screen.findByRole("option", { name: /Aadhiran Cafe/i });
    await act(async () => {
      fireEvent.click(option);
    });

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith({ lat: 8.8164, lng: 78.1295 });
    });
  });
});
