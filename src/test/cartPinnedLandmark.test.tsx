import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { CartPage } from "../routes/cart";
import { CartProvider } from "../context/CartContext";
import { LanguageProvider } from "../context/LanguageContext";
import { addressService } from "../services/addressService";
import { cartService } from "../services/cartService";
import {
  settingsService,
  LEGACY_CHECKOUT_DEFAULTS,
  DEFAULT_DELIVERY_SETTINGS,
} from "../services/settingsService";
import { productService } from "../services/productService";
import { coinService } from "../services/coinService";
import type { Address, User } from "../types";

const mockUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  name: "Arun Kumar",
  phone: "+91 98765 43210",
  phoneVerified: true,
  email: "arun@example.com",
  smartCoins: 100,
  coins: 100,
  isVIP: false,
  referralCode: "ONCUS0000104",
  createdAt: "2026-10-29T00:00:00Z",
};

const savedGobiAddress: Address = {
  id: "addr_gobi_1",
  userId: mockUser.id,
  tag: "Home",
  name: mockUser.name,
  phone: "+919876543210",
  houseNo: "14/2",
  street: "Amman Kovil Street",
  city: "Gobichettipalayam",
  pincode: "638452",
  lat: 11.4595,
  lng: 77.3338,
  isDefault: true,
};

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useNavigate: () => vi.fn(),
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
    <div data-testid="mock-pin-picker">
      {position ? `${position.lat},${position.lng}` : "no-pin"}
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
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    isWishlisted: () => false,
    toggleWishlist: vi.fn(),
  }),
}));

vi.mock("../services/reverseGeocodingService", () => ({
  reverseGeocodeCoordinates: vi.fn().mockResolvedValue({
    houseNo: "",
    street: "Kutchery Street",
    city: "Gobichettipalayam",
    pincode: "638454",
  }),
}));

describe("Cart Deliver to Current Location landmark input", () => {
  const originalGeolocation = navigator.geolocation;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue(DEFAULT_DELIVERY_SETTINGS);
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue([]);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue(LEGACY_CHECKOUT_DEFAULTS);
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([savedGobiAddress]);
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
    Object.defineProperty(navigator, "geolocation", {
      value: originalGeolocation,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it("shows GPS loading animation when tracking current location and lets user enter Nearby Landmark before confirming", async () => {
    const capturedGeo: { success?: PositionCallback } = {};
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((success: PositionCallback) => {
          capturedGeo.success = success;
        }),
      },
    });

    render(
      <LanguageProvider>
        <CartProvider>
          <CartPage />
        </CartProvider>
      </LanguageProvider>,
    );

    const deliverCurrentBtn = await screen.findByRole("button", {
      name: /Deliver to my Current Location/i,
    });
    fireEvent.click(deliverCurrentBtn);

    const dialog = await screen.findByRole("dialog", { name: "Pin your delivery location" });
    expect(dialog).toBeTruthy();

    const trackCurrentBtn = screen.getByRole("button", { name: /Track current location/i });
    fireEvent.click(trackCurrentBtn);

    // Loading animation visible while GPS resolves
    expect(screen.getByTestId("cart-track-location-spinner")).toBeTruthy();
    expect(trackCurrentBtn.getAttribute("aria-busy")).toBe("true");

    await act(async () => {
      capturedGeo.success?.({
        coords: { latitude: 11.4602, longitude: 77.3341, accuracy: 20 },
      } as GeolocationPosition);
    });

    // Map stage renders House/Room No, Apartment No, Floor, and Nearby Landmark above confirmation
    const houseRoomInput = await screen.findByLabelText(/House \/ Room No/i);
    const apartmentInput = screen.getByLabelText(/Apartment No/i);
    const floorInput = screen.getByLabelText(/Floor/i);
    const landmarkInput = screen.getByLabelText(/Nearby Landmark/i);
    const confirmBtn = screen.getByRole("button", { name: /Use this delivery point/i });
    expect(
      Boolean(landmarkInput.compareDocumentPosition(confirmBtn) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    fireEvent.change(houseRoomInput, { target: { value: "Room 12" } });
    fireEvent.change(apartmentInput, { target: { value: "Apt 3B" } });
    fireEvent.change(floorInput, { target: { value: "2nd Floor" } });
    fireEvent.change(landmarkInput, { target: { value: "Opposite Vinayagar Temple" } });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      const pinnedCard = screen.getByTestId("pinned-address-cart-card");
      expect(pinnedCard.textContent).toContain("Room 12");
      expect(pinnedCard.textContent).toContain("Apt 3B, 2nd Floor");
      expect(pinnedCard.textContent).toContain("Opposite Vinayagar Temple");
      expect(pinnedCard.textContent).toContain("11.460200, 77.334100");
    });
  });
});
