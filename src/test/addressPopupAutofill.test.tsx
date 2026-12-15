import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { extractAddressFormPatch } from "../lib/addressFormUtils";
import * as reverseGeocodingService from "../services/reverseGeocodingService";
import * as googleMapsLoader from "../services/googleMapsLoader";
const { reverseGeocodeCoordinates } = reverseGeocodingService;
import { AddressesPage } from "../routes/addresses";
import { CartPage } from "../routes/cart";
import { CartProvider } from "../context/CartContext";
import { LanguageProvider } from "../context/LanguageContext";
import { addressService } from "../services/addressService";
import { cartService } from "../services/cartService";
import { settingsService, DEFAULT_DELIVERY_SETTINGS, LEGACY_CHECKOUT_DEFAULTS } from "../services/settingsService";
import { productService } from "../services/productService";
import { coinService } from "../services/coinService";
import type { User } from "../types";

const mockUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  name: "Arun Kumar",
  phone: "+91 98765 43210",
  email: "arun@example.com",
  smartCoins: 100,
  coins: 100,
  isVIP: false,
  referralCode: "ONCUS0000104",
  createdAt: "2026-10-29T00:00:00Z",
};

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
  Link: ({ children, to, className, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("../components/layout/StoreHeader", () => ({
  StoreHeader: () => <header data-testid="mock-header" />,
}));

vi.mock("../components/layout/BottomNav", () => ({
  BottomNav: () => <nav data-testid="mock-bottom-nav" />,
}));

vi.mock("../components/layout/StoreFooter", () => ({
  StoreFooter: () => <footer data-testid="mock-footer" />,
}));

vi.mock("../components/location/LocationPinPicker", () => ({
  LocationPinPicker: ({ position, onChange, onAddressResolved, mapClassName }: any) => (
    <div
      data-testid="mock-pin-picker"
      data-map-classname={mapClassName || ""}
      data-position={position ? `${position.lat},${position.lng}` : ""}
    >
      <button
        type="button"
        onClick={() => {
          onChange({ lat: 11.4602, lng: 77.3341 });
        }}
      >
        Simulate Map Pin
      </button>
      <button
        type="button"
        onClick={() => {
          onChange({ lat: 11.4615, lng: 77.3355 });
          onAddressResolved?.({
            houseNo: "42B",
            street: "Kutchery Street, Anna Nagar",
            landmark: "Near Bus Stand",
            city: "Gobichettipalayam",
            state: "Tamil Nadu",
            pincode: "638452",
            road: "Kutchery Street",
            area: "Anna Nagar",
          });
        }}
      >
        Simulate Live Location Resolved
      </button>
    </div>
  ),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    firebaseUser: null,
    identityNotice: null,
    isLoading: false,
    isResolvingIdentity: false,
    refreshUser: vi.fn(),
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    items: [],
    isWishlisted: () => false,
    toggleWishlist: vi.fn(),
  }),
}));

describe("extractAddressFormPatch", () => {
  it("extracts houseNo, street, landmark, city, and pincode with clean fallbacks", () => {
    expect(
      extractAddressFormPatch({
        houseNo: "",
        street: "Kutchery Street, Anna Nagar",
        city: "Gobichettipalayam",
        pincode: "638452",
        road: "Kutchery Street",
        area: "Anna Nagar",
        landmark: "Near Temple",
      }),
    ).toEqual({
      street: "Kutchery Street, Anna Nagar",
      landmark: "Near Temple",
      city: "Gobichettipalayam",
      pincode: "638452",
    });

    expect(
      extractAddressFormPatch({
        houseNo: "14/2",
        street: "Main Road",
        city: "Erode",
        pincode: "638001",
        area: "Main Road",
      }),
    ).toEqual({
      houseNo: "14/2",
      street: "Main Road",
      city: "Erode",
      pincode: "638001",
    });
  });

  it("never fills the whole formatted address into street when geocoder falls back to full string", () => {
    expect(
      extractAddressFormPatch({
        houseNo: "",
        street: "63GW+QW3, Sathy Road, Rayarpalayam, Annur, Tamil Nadu 641653, India",
        city: "Annur",
        state: "Tamil Nadu",
        pincode: "641653",
        formattedAddress: "63GW+QW3, Sathy Road, Rayarpalayam, Annur, Tamil Nadu 641653, India",
      }),
    ).toEqual({
      street: "Sathy Road, Rayarpalayam",
      city: "Annur",
      state: "Tamil Nadu",
      pincode: "641653",
    });
  });

  it("deduplicates overlapping road/area/segment substrings and strips leading door or plot tokens while keeping street ordinals", () => {
    expect(
      extractAddressFormPatch({
        houseNo: "",
        street: "Ayyappan Nagar 1st St, Ayyappan Nagar",
        road: "Ayyappan Nagar 1st St",
        area: "Ayyappan Nagar",
        city: "Thoothukudi",
        pincode: "628002",
      }),
    ).toEqual({
      street: "Ayyappan Nagar 1st St",
      city: "Thoothukudi",
      pincode: "628002",
    });

    expect(
      extractAddressFormPatch({
        houseNo: "",
        street: "4/10, Ayyappan Nagar 1st St, Kurinji Nagar, Thoothukudi, Tamil Nadu 628002, India",
        city: "Thoothukudi",
        state: "Tamil Nadu",
        pincode: "628002",
        formattedAddress: "4/10, Ayyappan Nagar 1st St, Kurinji Nagar, Thoothukudi, Tamil Nadu 628002, India",
      }),
    ).toEqual({
      street: "Ayyappan Nagar 1st St, Kurinji Nagar",
      city: "Thoothukudi",
      state: "Tamil Nadu",
      pincode: "628002",
    });

    expect(
      extractAddressFormPatch({
        houseNo: "",
        street: "Plot No 12 1st W St, Kurinji Nagar",
        city: "Thoothukudi",
        pincode: "628002",
      }),
    ).toEqual({
      street: "1st W St, Kurinji Nagar",
      city: "Thoothukudi",
      pincode: "628002",
    });
  });
});

describe("reverseGeocodeCoordinates caching & field extraction", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("extracts Nominatim building/landmark and caches duplicate coordinate lookups", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        display_name: "Amman Complex, Bazaar Street, Modachur, Gobichettipalayam, 638476, India",
        address: {
          building: "Amman Complex",
          road: "Bazaar Street",
          neighbourhood: "Modachur",
          town: "Gobichettipalayam",
          postcode: "638476",
        },
      }),
    } as Response);

    const first = await reverseGeocodeCoordinates({ lat: 11.451234, lng: 77.441234 });
    const second = await reverseGeocodeCoordinates({ lat: 11.451234, lng: 77.441234 });

    expect(first).toEqual({
      houseNo: "Amman Complex",
      street: "Bazaar Street, Modachur",
      city: "Gobichettipalayam",
      pincode: "638476",
      road: "Bazaar Street",
      area: "Modachur",
      landmark: "Amman Complex",
      formattedAddress: "Amman Complex, Bazaar Street, Modachur, Gobichettipalayam, 638476, India",
    });
    expect(second).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("extracts concise street/area instead of full formatted_address on Google reverse-geocode", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-google-key");
    vi.spyOn(googleMapsLoader, "loadGoogleMapsApi").mockResolvedValue({
      maps: {
        Geocoder: class {
          geocode(_req: unknown, cb: (results: any[], status: string) => void) {
            cb(
              [
                {
                  types: ["plus_code"],
                  formatted_address: "63GW+QW3, Annur, Tamil Nadu 641653, India",
                  address_components: [
                    { long_name: "63GW+QW3", types: ["plus_code"] },
                    { long_name: "Annur", types: ["locality", "political"] },
                    { long_name: "Tamil Nadu", types: ["administrative_area_level_1", "political"] },
                    { long_name: "641653", types: ["postal_code"] },
                  ],
                },
                {
                  types: ["premise"],
                  formatted_address: "V2 Sports Academy, Sathy Road, Rayarpalayam, Annur, Tamil Nadu 641653, India",
                  address_components: [
                    { long_name: "V2 Sports Academy", types: ["premise"] },
                    { long_name: "Sathy Road", types: ["route"] },
                    { long_name: "Rayarpalayam", types: ["sublocality_level_2", "sublocality", "political"] },
                    { long_name: "Annur", types: ["locality", "political"] },
                    { long_name: "Tamil Nadu", types: ["administrative_area_level_1", "political"] },
                    { long_name: "641653", types: ["postal_code"] },
                  ],
                },
              ],
              "OK",
            );
          }
        },
      },
    } as any);

    const resolved = await reverseGeocodeCoordinates({ lat: 11.23123, lng: 77.11123 });
    expect(resolved.street).toBe("Sathy Road, Rayarpalayam");
    expect(resolved.houseNo).toBe("V2 Sports Academy");
    expect(resolved.city).toBe("Annur");
    expect(resolved.pincode).toBe("641653");
  });

  it("excludes Plus Codes, houseNo, city, state, pincode, and India if Google lacks route/sublocality", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-google-key");
    vi.spyOn(googleMapsLoader, "loadGoogleMapsApi").mockResolvedValue({
      maps: {
        Geocoder: class {
          geocode(_req: unknown, cb: (results: any[], status: string) => void) {
            cb(
              [
                {
                  types: ["street_address"],
                  formatted_address: "14/2, Amman Kovil Street, Coimbatore, Tamil Nadu 641016, India",
                  address_components: [
                    { long_name: "14/2", types: ["street_number"] },
                    { long_name: "Coimbatore", types: ["locality", "political"] },
                    { long_name: "Tamil Nadu", types: ["administrative_area_level_1", "political"] },
                    { long_name: "641016", types: ["postal_code"] },
                  ],
                },
              ],
              "OK",
            );
          }
        },
      },
    } as any);

    const resolved = await reverseGeocodeCoordinates({ lat: 11.01234, lng: 77.01234 });
    expect(resolved.houseNo).toBe("14/2");
    expect(resolved.street).toBe("Amman Kovil Street");
    expect(resolved.city).toBe("Coimbatore");
    expect(resolved.pincode).toBe("641016");
  });

  it("leaves houseNo empty when Google and Nominatim results have no house/building number", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-google-key");
    vi.spyOn(googleMapsLoader, "loadGoogleMapsApi").mockResolvedValue({
      maps: {
        Geocoder: class {
          geocode(_req: unknown, cb: (results: any[], status: string) => void) {
            cb(
              [
                {
                  types: ["route"],
                  formatted_address: "Sathy Road, Rayarpalayam, Annur, Tamil Nadu 641653, India",
                  address_components: [
                    { long_name: "Sathy Road", types: ["route"] },
                    { long_name: "Rayarpalayam", types: ["sublocality_level_1", "sublocality", "political"] },
                    { long_name: "Annur", types: ["locality", "political"] },
                    { long_name: "Tamil Nadu", types: ["administrative_area_level_1", "political"] },
                    { long_name: "641653", types: ["postal_code"] },
                  ],
                },
              ],
              "OK",
            );
          }
        },
      },
    } as any);

    const googleResolved = await reverseGeocodeCoordinates({ lat: 11.33111, lng: 77.22111 });
    expect(googleResolved.houseNo).toBe("");
    expect(googleResolved.street).toBe("Sathy Road, Rayarpalayam");
    expect(extractAddressFormPatch(googleResolved).houseNo).toBeUndefined();

    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "");
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        display_name: "Bazaar Street, Modachur, Gobichettipalayam, 638476, India",
        address: {
          road: "Bazaar Street",
          neighbourhood: "Modachur",
          town: "Gobichettipalayam",
          postcode: "638476",
        },
      }),
    } as Response);

    const osmResolved = await reverseGeocodeCoordinates({ lat: 11.44111, lng: 77.33111 });
    expect(osmResolved.houseNo).toBe("");
    expect(osmResolved.street).toBe("Bazaar Street, Modachur");
    expect(extractAddressFormPatch(osmResolved).houseNo).toBeUndefined();
  });

  it("keeps Google route strictly from the most specific result instead of pulling another route from broader results", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "test-google-key");
    vi.spyOn(googleMapsLoader, "loadGoogleMapsApi").mockResolvedValue({
      maps: {
        Geocoder: class {
          geocode(_req: unknown, cb: (results: any[], status: string) => void) {
            cb(
              [
                {
                  types: ["premise"],
                  formatted_address: "4/10, 1st W St, Kurinji Nagar, Thoothukudi, Tamil Nadu 628002, India",
                  address_components: [
                    { long_name: "4/10", types: ["premise"] },
                    { long_name: "1st W St", types: ["route"] },
                    { long_name: "Kurinji Nagar", types: ["neighborhood", "political"] },
                  ],
                },
                {
                  types: ["route"],
                  formatted_address: "Ayyappan Nagar 1st St, Muthammal Colony, Thoothukudi, Tamil Nadu 628002, India",
                  address_components: [
                    { long_name: "Ayyappan Nagar 1st St", types: ["route"] },
                    { long_name: "Muthammal Colony", types: ["sublocality_level_1", "sublocality", "political"] },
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

    const resolved = await reverseGeocodeCoordinates({ lat: 8.816127, lng: 78.129319 });
    expect(resolved.road).toBe("1st W St");
    expect(resolved.street).toBe("1st W St, Kurinji Nagar");
    expect(resolved.city).toBe("Thoothukudi");
    expect(resolved.state).toBe("Tamil Nadu");
    expect(resolved.pincode).toBe("628002");
  });
});

describe("Address popup form autofill on pin mark and live location", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "");
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue(DEFAULT_DELIVERY_SETTINGS);
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue([]);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue(LEGACY_CHECKOUT_DEFAULTS);
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([]);
    vi.spyOn(cartService, "getCart").mockResolvedValue([
      {
        id: "prod_1__opt0__1kg",
        cartKey: "prod_1__opt0__1kg",
        userId: mockUser.id,
        productId: "prod_1",
        name: "Ponni Rice",
        price: 120,
        mrp: 150,
        quantity: 1,
        unit: "kg",
        unitSize: "1",
        optionIndex: 0,
        image: "/rice.png",
        stock: 10,
      },
    ]);
    vi.spyOn(productService, "getProducts").mockResolvedValue([]);
    vi.spyOn(coinService, "getConversionRate").mockResolvedValue(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders form-first layout without map showcase and auto-fills fields via Track Live Location in AddressesPage", async () => {
    const mockGeolocation = {
      getCurrentPosition: vi.fn((success) =>
        success({ coords: { latitude: 11.4547, longitude: 77.4383, accuracy: 20 } } as any),
      ),
    };
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: mockGeolocation,
    });
    const reverseGeocodeSpy = vi
      .spyOn(reverseGeocodingService, "reverseGeocodeCoordinates")
      .mockResolvedValue({
        houseNo: "42B",
        street: "Kutchery Street, Anna Nagar",
        landmark: "Near Bus Stand",
        city: "Gobichettipalayam",
        pincode: "638452",
        road: "Kutchery Street",
        area: "Anna Nagar",
        formattedAddress: "42B, Kutchery Street, Anna Nagar, Gobichettipalayam 638452",
      });

    render(
      <LanguageProvider>
        <AddressesPage />
      </LanguageProvider>,
    );

    const addBtn = await screen.findByRole("button", { name: /Add New Address/i });
    fireEvent.click(addBtn);

    const tagGroup = await screen.findByRole("group", { name: "Address tag" });
    expect(reverseGeocodeSpy).not.toHaveBeenCalled();
    const titleEl = screen.getByRole("heading", { name: "Add New Delivery Location" });

    // Only name, phone number, and state are prefilled on Add New Address
    expect(screen.getByLabelText("Recipient Name")).toHaveValue(mockUser.name);
    expect(screen.getByLabelText("Contact Phone")).toHaveValue("9876543210");
    expect(screen.getByLabelText("State")).toHaveValue(DEFAULT_DELIVERY_SETTINGS.serviceAreaState);
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText(/House \/ Flat \/ Door No/i)).toHaveValue("");
    expect(screen.getByLabelText("Street / Area")).toHaveValue("");
    expect(screen.getByLabelText("Pincode")).toHaveValue("");
    const houseInput = screen.getByPlaceholderText("e.g. 14/2, Amman Kovil Street");
    const trackBtn = screen.getByRole("button", { name: /Track Live Location/i });
    const saveBtn = screen.getByRole("button", { name: "Save Location" });

    // Tags above form inputs, and Track Live Location above Save Location
    expect(titleEl.compareDocumentPosition(tagGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tagGroup.compareDocumentPosition(houseInput) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(houseInput.compareDocumentPosition(trackBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(trackBtn.compareDocumentPosition(saveBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Map showcase and pinned-address description card are absent
    expect(screen.queryByRole("application")).toBeNull();
    expect(screen.queryByTestId("mock-pin-picker")).toBeNull();
    expect(screen.queryByText(/Pinned address/i)).toBeNull();

    fireEvent.click(trackBtn);

    await waitFor(() => {
      expect(screen.getByPlaceholderText("e.g. 14/2, Amman Kovil Street")).toHaveValue("");
      expect(screen.getByPlaceholderText("Type or choose a nearby area")).toHaveValue(
        "Kutchery Street, Anna Nagar",
      );
      expect(screen.getByPlaceholderText("e.g. Near Water Tank")).toHaveValue("");
      expect(screen.getByLabelText("City")).toHaveValue("Gobichettipalayam");
      expect(screen.getByLabelText("Pincode")).toHaveValue("638452");
    });

    // Still no map / pinned address preview shown after live tracking
    expect(screen.queryByText(/Pinned address/i)).toBeNull();
    expect(screen.queryByText(/Pin:/i)).toBeNull();
  });

  it("renders form-first layout without map showcase and auto-fills fields via Track Live Location in CartPage", async () => {
    const mockGeolocation = {
      getCurrentPosition: vi.fn((success) =>
        success({ coords: { latitude: 11.4547, longitude: 77.4383, accuracy: 20 } } as any),
      ),
    };
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: mockGeolocation,
    });
    vi.spyOn(reverseGeocodingService, "reverseGeocodeCoordinates").mockResolvedValue({
      houseNo: "42B",
      street: "Kutchery Street, Anna Nagar",
      landmark: "Near Bus Stand",
      city: "Gobichettipalayam",
      pincode: "638452",
      road: "Kutchery Street",
      area: "Anna Nagar",
      formattedAddress: "42B, Kutchery Street, Anna Nagar, Gobichettipalayam 638452",
    });

    render(
      <LanguageProvider>
        <CartProvider>
          <CartPage />
        </CartProvider>
      </LanguageProvider>,
    );

    const addBtn = await screen.findByRole("button", { name: /Add New Address/i });
    fireEvent.click(addBtn);

    const tagGroup = await screen.findByRole("group", { name: "Address tag" });
    const titleEl = screen.getByRole("heading", { name: "Add New Delivery Address" });

    // Only name, phone number, and state are prefilled on Cart Add New Address
    expect(screen.getByLabelText("Recipient Name")).toHaveValue(mockUser.name);
    expect(screen.getByLabelText("Contact Phone")).toHaveValue("9876543210");
    expect(screen.getByLabelText("State")).toHaveValue(DEFAULT_DELIVERY_SETTINGS.serviceAreaState);
    expect(screen.getByLabelText("City")).toHaveValue("");
    expect(screen.getByLabelText("Street / Area")).toHaveValue("");
    expect(screen.getByLabelText("Pincode")).toHaveValue("");
    const houseInput = screen.getByPlaceholderText("e.g. Plot 14, Door 2B");
    const trackBtn = screen.getByRole("button", { name: /Track Live Location/i });
    const saveBtn = screen.getByRole("button", { name: "Save Address" });

    expect(titleEl.compareDocumentPosition(tagGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tagGroup.compareDocumentPosition(houseInput) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(houseInput.compareDocumentPosition(trackBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(trackBtn.compareDocumentPosition(saveBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("application")).toBeNull();
    expect(screen.queryByTestId("mock-pin-picker")).toBeNull();

    fireEvent.click(trackBtn);

    await waitFor(() => {
      expect(screen.getByPlaceholderText("e.g. Plot 14, Door 2B")).toHaveValue("");
      expect(screen.getByPlaceholderText("Type or choose a nearby area")).toHaveValue(
        "Kutchery Street, Anna Nagar",
      );
      expect(screen.getByPlaceholderText("e.g. Near Amman Kovil")).toHaveValue("");
      expect(screen.getByLabelText("City")).toHaveValue("Gobichettipalayam");
      expect(screen.getByLabelText("Pincode")).toHaveValue("638452");
    });
  });

  it("supports customLabel for Other, buildingFloor, state, alternatePhone, deliveryInstructions, isDefault toggle, PIN validation, and manual forward-geocode fallback", async () => {
    vi.spyOn(reverseGeocodingService, "forwardGeocodeAddress").mockResolvedValue({
      lat: 11.4567,
      lng: 77.4421,
    });
    const addSpy = vi.spyOn(addressService, "addAddress").mockImplementation(async (addr) => ({
      ...addr,
      id: "addr_manual_1",
    }));

    render(
      <LanguageProvider>
        <CartProvider>
          <CartPage />
        </CartProvider>
      </LanguageProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Add New Address/i }));

    // Custom label appears only when "Other" tag is selected
    expect(screen.queryByLabelText(/Custom Label/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    const customLabelInput = await screen.findByLabelText(/Custom Label/i);
    fireEvent.change(customLabelInput, { target: { value: "Parents' Home" } });

    fireEvent.change(screen.getByLabelText("Recipient Name"), { target: { value: "Karthik" } });
    fireEvent.change(screen.getByLabelText("Contact Phone"), { target: { value: "9876543210" } });
    fireEvent.change(screen.getByLabelText(/^Alternate Phone\s*\(Optional\)$/i), {
      target: { value: "9123456789" },
    });
    fireEvent.change(screen.getByLabelText(/House \/ Flat \/ Door No/i), {
      target: { value: "12A" },
    });
    fireEvent.change(screen.getByLabelText(/Building \/ Floor/i), {
      target: { value: "Sri Amman Enclave, 2nd Floor" },
    });
    fireEvent.change(screen.getByLabelText("Street / Area"), {
      target: { value: "Modachur Road" },
    });
    expect(screen.getByLabelText("City")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("City"), {
      target: { value: DEFAULT_DELIVERY_SETTINGS.serviceAreaDistrict },
    });
    fireEvent.change(screen.getByLabelText("State"), { target: { value: "Tamil Nadu" } });
    fireEvent.change(screen.getByLabelText("Pincode"), { target: { value: "638452" } });
    fireEvent.change(screen.getByLabelText(/Delivery Instructions/i), {
      target: { value: "Call at the gate" },
    });

    const defaultCheckbox = screen.getByRole("checkbox", {
      name: /Set as default delivery address/i,
    }) as HTMLInputElement;
    expect(defaultCheckbox.checked).toBe(true);
    fireEvent.click(defaultCheckbox);
    expect(defaultCheckbox.checked).toBe(false);
    fireEvent.click(defaultCheckbox);
    expect(defaultCheckbox.checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Save Address" }));

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          tag: "Other",
          customLabel: "Parents' Home",
          name: "Karthik",
          phone: "+919876543210",
          alternatePhone: "+919123456789",
          houseNo: "12A",
          buildingFloor: "Sri Amman Enclave, 2nd Floor",
          street: "Modachur Road",
          city: DEFAULT_DELIVERY_SETTINGS.serviceAreaDistrict,
          state: "Tamil Nadu",
          pincode: "638452",
          deliveryInstructions: "Call at the gate",
          isDefault: true,
          lat: 11.4567,
          lng: 77.4421,
        }),
      );
    });
  });

  it("opens portrait map popup to the right of Track Live Location and fills form on accept", async () => {
    const addSpy = vi.spyOn(addressService, "addAddress").mockImplementation(async (addr) => ({
      ...addr,
      id: "addr_pin_1",
    }));

    render(
      <LanguageProvider>
        <AddressesPage />
      </LanguageProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Add New Address/i }));

    const trackBtn = await screen.findByRole("button", { name: /Track Live Location/i });
    const pinMapBtn = screen.getByRole("button", { name: /Pin on Map/i });
    const saveBtn = screen.getByRole("button", { name: /Save Location/i });

    expect(
      Boolean(trackBtn.compareDocumentPosition(pinMapBtn) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(pinMapBtn.compareDocumentPosition(saveBtn) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    fireEvent.click(pinMapBtn);

    const mapDialog = await screen.findByRole("dialog", { name: "Pin point address on map" });
    expect(mapDialog).toBeDefined();
    const picker = await screen.findByTestId("mock-pin-picker");
    expect(picker.getAttribute("data-map-classname")).toContain("h-[340px]");

    const cancelMapBtns = screen.getAllByRole("button", { name: "Cancel" });
    fireEvent.click(cancelMapBtns[cancelMapBtns.length - 1]);

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Pin point address on map" })).toBeNull();
    });
    expect(screen.getByPlaceholderText("e.g. 14/2, Amman Kovil Street")).toHaveValue("");

    fireEvent.click(pinMapBtn);
    await screen.findByRole("dialog", { name: "Pin point address on map" });

    fireEvent.click(await screen.findByRole("button", { name: "Simulate Live Location Resolved" }));
    fireEvent.click(screen.getByRole("button", { name: /Use This Address/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Pin point address on map" })).toBeNull();
    });

    expect(screen.getByPlaceholderText("e.g. 14/2, Amman Kovil Street")).toHaveValue("");
    expect(screen.getByPlaceholderText("Type or choose a nearby area")).toHaveValue(
      "Kutchery Street, Anna Nagar",
    );
    expect(screen.getByPlaceholderText("e.g. Near Water Tank")).toHaveValue("");
    expect(screen.getByPlaceholderText("Enter your City")).toHaveValue("Gobichettipalayam");
    expect(screen.getByPlaceholderText("Enter your Pincode")).toHaveValue("638452");

    fireEvent.change(screen.getByPlaceholderText("e.g. 14/2, Amman Kovil Street"), {
      target: { value: "42B" },
    });

    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          houseNo: "42B",
          street: "Kutchery Street, Anna Nagar",
          landmark: "",
          city: "Gobichettipalayam",
          state: "Tamil Nadu",
          pincode: "638452",
          lat: 11.4615,
          lng: 77.3355,
        }),
      );
    });
  });
});
