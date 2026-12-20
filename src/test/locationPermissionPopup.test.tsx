import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { StoreHeader } from "../components/layout/StoreHeader";
import { LocationPinPicker } from "../components/location/LocationPinPicker";
import { StartupLocationPrompt } from "../components/location/StartupLocationPrompt";
import { LanguageProvider } from "../context/LanguageContext";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => mockNavigate,
  useRouterState: ({ select }: any) => select({ location: { pathname: "/" } }),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null, isLoading: false }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({ cartCount: 0, cartSubtotal: 0 }),
}));

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({ unreadCount: 0 }),
}));

vi.mock("../services/productService", () => ({
  productService: {
    getCategories: vi.fn(async () => []),
  },
}));

vi.mock("../services/settingsService", () => ({
  DEFAULT_DELIVERY_SETTINGS: {
    deliveryEnabled: true,
    deliveryRadiusKm: 50,
    deliveryZones: [],
    storeCoordinates: { lat: 11.4595, lng: 77.3338 },
    storeName: "Sriman Smart Store",
    storeAddress: "Gobichettipalayam",
    serviceAreaDistrict: "Erode",
    serviceAreaState: "Tamil Nadu",
  },
  settingsService: {
    getDeliveryConfiguration: vi.fn(async () => ({
      deliveryEnabled: true,
      deliveryRadiusKm: 50,
      deliveryZones: [],
      storeCoordinates: { lat: 11.4595, lng: 77.3338 },
      storeName: "Sriman Smart Store",
      storeAddress: "Gobichettipalayam",
      serviceAreaDistrict: "Erode",
      serviceAreaState: "Tamil Nadu",
    })),
  },
}));

vi.mock("../services/reverseGeocodingService", () => ({
  reverseGeocodeCoordinates: vi.fn(async () => ({
    houseNo: "12",
    street: "Main Road",
    city: "Gobichettipalayam",
    pincode: "638452",
    formattedAddress: "12, Main Road, Gobichettipalayam - 638452",
  })),
}));

vi.mock("../services/googleMapsLoader", () => ({
  loadGoogleMapsApi: vi.fn(async () => null),
  searchNearbyGooglePlaces: vi.fn(async () => []),
}));

vi.mock("../hooks/useCartFlyAnimation", () => ({
  useCartFlyAnimation: () => false,
}));

describe("Location permission denied popup", () => {
  const originalGeolocation = navigator.geolocation;
  const originalPermissions = navigator.permissions;

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  afterEach(() => {
    Object.defineProperty(navigator, "geolocation", {
      value: originalGeolocation,
      configurable: true,
    });
    Object.defineProperty(navigator, "permissions", {
      value: originalPermissions,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it("asks for location access on app startup and closes after the user allows it", async () => {
    const getCurrentPosition = vi.fn((success) => {
      success({ coords: { latitude: 11.4595, longitude: 77.3338, accuracy: 25 } });
    });
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });
    Object.defineProperty(navigator, "permissions", {
      value: { query: vi.fn(async () => ({ state: "prompt" })) },
      configurable: true,
    });

    render(<StartupLocationPrompt />);

    expect(await screen.findByRole("dialog")).toHaveTextContent(/Use your location while using this app/i);
    fireEvent.click(screen.getByRole("button", { name: /Allow while using app/i }));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("startup-location-backdrop")).not.toBeInTheDocument();
  });

  it("forces the signup location prompt and starts live-location onboarding after approval", async () => {
    const getCurrentPosition = vi.fn((success) => {
      success({ coords: { latitude: 11.4595, longitude: 77.3338, accuracy: 25 } });
    });
    const watchPosition = vi.fn((success) => {
      success({ coords: { latitude: 11.4595, longitude: 77.3338, accuracy: 25 } });
      return 7;
    });
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition, watchPosition, clearWatch: vi.fn() },
      configurable: true,
    });
    Object.defineProperty(navigator, "permissions", {
      value: { query: vi.fn(async () => ({ state: "granted" })) },
      configurable: true,
    });
    sessionStorage.setItem("sriman-new-customer-location-onboarding", "pending");
    render(
      <LanguageProvider>
        <>
          <StartupLocationPrompt />
          <StoreHeader />
        </>
      </LanguageProvider>,
    );

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Allow while using app/i }));

    expect(watchPosition).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Stop tracking" })).toBeInTheDocument();
    expect(await screen.findByText(/11\.45950, 77\.33380/)).toBeInTheDocument();
    expect(sessionStorage.getItem("sriman-new-customer-location-onboarding")).toBeNull();
  });

  it("opens a guided permission popup when geolocation is denied in StoreHeader and retries access when allowed", async () => {
    const getCurrentPosition = vi
      .fn()
      .mockImplementationOnce((_success, error) => {
        error({ code: 1, PERMISSION_DENIED: 1, message: "User denied Geolocation" });
      })
      .mockImplementationOnce((success) => {
        success({ coords: { latitude: 11.4595, longitude: 77.3338, accuracy: 25 } });
      });

    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });

    render(
      <LanguageProvider>
        <StoreHeader />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Deliver to:/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Get location" }));

    const dialog = await screen.findByTestId("location-permission-dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/Allow location access/i);
    expect(dialog).toHaveTextContent(/Site settings/i);

    fireEvent.click(screen.getByRole("button", { name: /Retry location access/i }));

    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("location-permission-dialog")).not.toBeInTheDocument();
    expect(await screen.findByText(/11\.45950, 77\.33380/)).toBeInTheDocument();
  });

  it("opens the location permission popup in LocationPinPicker on permission denial and supports Escape & map fallback", async () => {
    const getCurrentPosition = vi.fn((_success, error) => {
      error({ code: 1, PERMISSION_DENIED: 1, message: "Permission denied" });
    });

    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });

    render(
      <LocationPinPicker
        position={null}
        onChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Use current location/i }));

    expect(await screen.findByTestId("location-permission-dialog")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("location-permission-dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Use current location/i }));
    expect(await screen.findByTestId("location-permission-dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Set pin on map/i }));
    expect(screen.queryByTestId("location-permission-dialog")).not.toBeInTheDocument();
  });
});
