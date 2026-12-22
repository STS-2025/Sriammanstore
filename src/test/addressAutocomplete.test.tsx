import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import * as reverseGeocodingService from "../services/reverseGeocodingService";
import { Route as __AddressesPageRoute } from "../routes/addresses";
const AddressesPage = (__AddressesPageRoute as any).options?.component ?? (__AddressesPageRoute as any).component;
import { Route as __CartPageRoute } from "../routes/cart";
const CartPage = (__CartPageRoute as any).options?.component ?? (__CartPageRoute as any).component;
import { CartProvider } from "../context/CartContext";
import { LanguageProvider } from "../context/LanguageContext";
import { addressService } from "../services/addressService";
import { cartService } from "../services/cartService";
import {
  settingsService,
  DEFAULT_DELIVERY_SETTINGS,
  LEGACY_CHECKOUT_DEFAULTS,
} from "../services/settingsService";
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
  LocationPinPicker: ({ position }: any) => (
    <div
      data-testid="mock-pin-picker"
      data-lat={position?.lat ?? ""}
      data-lng={position?.lng ?? ""}
    />
  ),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    firebaseUser: null,
    identityNotice: null,
    isLoading: false,
    isResolvingIdentity: false,
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    isWishlisted: () => false,
    toggleWishlist: vi.fn(),
  }),
}));

describe("Dynamic address autocomplete (without deliveryZones)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "");
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue({
      ...DEFAULT_DELIVERY_SETTINGS,
      deliveryZones: ["AdminOnlyZoneShouldNotAppear"],
    });
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue([]);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue(
      LEGACY_CHECKOUT_DEFAULTS,
    );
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
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("queries OpenStreetMap Nominatim search dynamically when no Google Maps key is set", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            place_id: 901,
            lat: "11.4547",
            lon: "77.4383",
            display_name: "Kutchery Street, Kasipalayam, Gobichettipalayam, Tamil Nadu, 638452, India",
            address: {
              road: "Kutchery Street",
              suburb: "Kasipalayam",
              town: "Gobichettipalayam",
              state: "Tamil Nadu",
              postcode: "638452",
            },
          },
        ]),
        { status: 200 },
      ),
    );

    const results = await reverseGeocodingService.searchAddressSuggestions({
      query: "Kutchery",
      mode: "street",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const requestUrl = String(fetchSpy.mock.calls[0]?.[0]);
    expect(requestUrl).toContain("/search?");
    expect(requestUrl).toContain("q=Kutchery");
    expect(results[0]).toMatchObject({
      primaryText: "Kutchery Street, Kasipalayam",
      city: "Gobichettipalayam",
      pincode: "638452",
      lat: 11.4547,
      lng: 77.4383,
      source: "osm",
    });
  });

  it("shows live street/area dropdown in AddressesPage and fills Street, City, Pincode, and coordinates on selection", async () => {
    const searchSpy = vi
      .spyOn(reverseGeocodingService, "searchAddressSuggestions")
      .mockResolvedValue([
        {
          id: "sug-1",
          primaryText: "Avinashi Road, Peelamedu",
          secondaryText: "Coimbatore, Tamil Nadu, 641004",
          street: "Avinashi Road, Peelamedu",
          city: "Coimbatore",
          pincode: "641004",
          landmark: "PSG Tech",
          lat: 11.0248,
          lng: 77.0028,
          source: "osm",
        },
      ]);
    const addSpy = vi.spyOn(addressService, "addAddress").mockResolvedValue({
      id: "addr_auto_1",
      userId: mockUser.id,
      tag: "Home",
      name: mockUser.name,
      phone: "+919876543210",
      houseNo: "14/2",
      street: "Avinashi Road, Peelamedu",
      landmark: "PSG Tech",
      city: "Coimbatore",
      pincode: "641004",
      lat: 11.0248,
      lng: 77.0028,
      isDefault: true,
    });

    render(
      <LanguageProvider>
        <AddressesPage />
      </LanguageProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Add New Address/i }));

    const streetInput = await screen.findByLabelText("Street / Area");
    fireEvent.change(streetInput, { target: { value: "Avinashi" } });

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ query: "Avinashi", mode: "street" }),
      );
      expect(screen.getByRole("option", { name: /Avinashi Road, Peelamedu/i })).toBeInTheDocument();
    });

    expect(screen.queryByRole("option", { name: /AdminOnlyZoneShouldNotAppear/i })).toBeNull();

    fireEvent.click(screen.getByRole("option", { name: /Avinashi Road, Peelamedu/i }));

    await waitFor(() => {
      expect(screen.getByLabelText("Street / Area")).toHaveValue("Avinashi Road, Peelamedu");
      expect(screen.getByLabelText("City")).toHaveValue("Coimbatore");
      expect(screen.getByLabelText("Pincode")).toHaveValue("641004");
    });

    fireEvent.change(screen.getByPlaceholderText("e.g. 14/2, Amman Kovil Street"), {
      target: { value: "14/2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Location" }));

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          street: "Avinashi Road, Peelamedu",
          city: "Coimbatore",
          pincode: "641004",
          lat: 11.0248,
          lng: 77.0028,
        }),
      );
    });
  });

  it("shows live city dropdown in CartPage Add New Delivery Address modal and updates City on selection", async () => {
    const searchSpy = vi
      .spyOn(reverseGeocodingService, "searchAddressSuggestions")
      .mockResolvedValue([
        {
          id: "city-1",
          primaryText: "Tiruppur",
          secondaryText: "Tiruppur District, Tamil Nadu",
          street: "",
          city: "Tiruppur",
          pincode: "641601",
          lat: 11.1085,
          lng: 77.3411,
          source: "osm",
        },
      ]);

    render(
      <LanguageProvider>
        <CartProvider>
          <CartPage />
        </CartProvider>
      </LanguageProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Add New Address/i }));

    const cityInput = await screen.findByLabelText("City");
    fireEvent.change(cityInput, { target: { value: "Tirup" } });

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ query: "Tirup", mode: "city" }),
      );
      expect(screen.getByRole("option", { name: /Tiruppur/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("option", { name: /Tiruppur/i }));

    await waitFor(() => {
      expect(screen.getByLabelText("City")).toHaveValue("Tiruppur");
      expect(screen.getByLabelText("Pincode")).toHaveValue("641601");
    });
  });
});
