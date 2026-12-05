import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { extractAddressFormPatch } from "../lib/addressFormUtils";
import { reverseGeocodeCoordinates } from "../services/reverseGeocodingService";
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
  LocationPinPicker: ({ onChange, onAddressResolved }: any) => (
    <div data-testid="mock-pin-picker">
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
      houseNo: "Kutchery Street",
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

  it("auto-fills all address fields in AddressesPage popup when live location or pin resolves", async () => {
    render(
      <LanguageProvider>
        <AddressesPage />
      </LanguageProvider>,
    );

    const addBtn = await screen.findByRole("button", { name: /Add New Address/i });
    fireEvent.click(addBtn);

    const tagGroup = await screen.findByRole("group", { name: "Address tag" });
    const titleEl = screen.getByRole("heading", { name: "Add New Delivery Location" });
    expect(tagGroup.compareDocumentPosition(titleEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: "Simulate Live Location Resolved" }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText("e.g. 14/2, Amman Kovil Street")).toHaveValue("42B");
      expect(screen.getByPlaceholderText("Type or choose a nearby area")).toHaveValue(
        "Kutchery Street, Anna Nagar",
      );
      expect(screen.getByPlaceholderText("e.g. Near Water Tank")).toHaveValue("Near Bus Stand");
      expect(screen.getByPlaceholderText(DEFAULT_DELIVERY_SETTINGS.serviceAreaDistrict)).toHaveValue(
        "Gobichettipalayam",
      );
      expect(screen.getByPlaceholderText("PIN is suggested from area")).toHaveValue("638452");
    });
  });

  it("auto-fills all address fields in CartPage Add New Delivery Address popup when pin is marked or live location resolves", async () => {
    render(
      <LanguageProvider>
        <CartProvider>
          <CartPage />
        </CartProvider>
      </LanguageProvider>,
    );

    const addBtn = await screen.findByRole("button", { name: /Add New Address/i });
    fireEvent.click(addBtn);

    fireEvent.click(await screen.findByRole("button", { name: "Simulate Live Location Resolved" }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText("e.g. Plot 14, Door 2B")).toHaveValue("42B");
      expect(screen.getByPlaceholderText("Type or choose a nearby area")).toHaveValue(
        "Kutchery Street, Anna Nagar",
      );
      expect(screen.getByPlaceholderText("e.g. Near Amman Kovil")).toHaveValue("Near Bus Stand");
      expect(screen.getByPlaceholderText(DEFAULT_DELIVERY_SETTINGS.serviceAreaDistrict)).toHaveValue(
        "Gobichettipalayam",
      );
      expect(screen.getByPlaceholderText("Suggested from area")).toHaveValue("638452");
    });
  });
});
