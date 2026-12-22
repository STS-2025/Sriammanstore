import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Route as __CartPageRoute } from "../routes/cart";
const CartPage = (__CartPageRoute as any).options?.component ?? (__CartPageRoute as any).component;
import { CartProvider } from "../context/CartContext";
import { LanguageProvider } from "../context/LanguageContext";
import { addressService } from "../services/addressService";
import { cartService } from "../services/cartService";
import { settingsService, LEGACY_CHECKOUT_DEFAULTS, DEFAULT_DELIVERY_SETTINGS } from "../services/settingsService";
import { productService } from "../services/productService";
import { coinService } from "../services/coinService";
import { validateExpressDeliveryEligibility, STORE_COORDINATES } from "../lib/haversine";
import type { Address, CartItem, DeliverySlot, User } from "../types";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useNavigate: () => mockNavigate,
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
  LocationPinPicker: ({ position, onChange }: any) => (
    <div data-testid="mock-location-pin-picker">
      <button
        type="button"
        onClick={() => onChange({ lat: 11.4602, lng: 77.3341 })}
      >
        Pick Express Pin
      </button>
      <button
        type="button"
        onClick={() => onChange({ lat: 11.341, lng: 77.7172 })}
      >
        Pick Standard Pin
      </button>
      <span>{position ? `${position.lat},${position.lng}` : "no-pin"}</span>
    </div>
  ),
}));

vi.mock("../services/reverseGeocodingService", () => ({
  reverseGeocodeCoordinates: vi.fn().mockResolvedValue({
    houseNo: "Pinned Location",
    street: "Kutchery Street",
    city: "Gobichettipalayam",
    pincode: "638454",
  }),
}));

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

let currentAuthUser: User | null = mockUser;

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: currentAuthUser,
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
    addToWishlist: vi.fn(),
    isWishlisted: () => false,
  }),
}));

const sampleCartItems: CartItem[] = [
  {
    id: "prod_1__opt0__1kg",
    cartKey: "prod_1__opt0__1kg",
    userId: "ONCUS0000104",
    productId: "prod_1",
    name: "Ponni Boiled Rice",
    image: "/rice.jpg",
    unit: "kg",
    unitSize: "1",
    price: 95,
    mrp: 110,
    quantity: 1,
    optionIndex: 0,
    stock: 25,
  },
];

const localExpressAddress: Address = {
  id: "addr_gobi_express",
  userId: "ONCUS0000104",
  tag: "Home",
  name: "Arun Kumar",
  phone: "+91 98765 43210",
  houseNo: "14/2",
  street: "Kutchery Street, Kasipalayam",
  city: "Gobichettipalayam",
  pincode: "638454",
  lat: 11.4602,
  lng: 77.3341,
  isDefault: true,
};

const erodeStandardOnlyAddress: Address = {
  id: "addr_erode_standard",
  userId: "ONCUS0000104",
  tag: "Work",
  name: "Arun Kumar",
  phone: "+91 98765 43210",
  houseNo: "88",
  street: "Perundurai Road",
  city: "Erode",
  pincode: "638011",
  lat: 11.341,
  lng: 77.7172,
  isDefault: false,
};

const outOfZoneAddress: Address = {
  id: "addr_chennai_out",
  userId: "ONCUS0000104",
  tag: "Other",
  name: "Arun Kumar",
  phone: "+91 98765 43210",
  houseNo: "9",
  street: "OMR Main Road",
  city: "Chennai",
  pincode: "600097",
  lat: 12.901,
  lng: 80.2279,
  isDefault: false,
};

const slotsFixture: DeliverySlot[] = [
  {
    id: "slot_std_morning",
    type: "standard",
    title: "Tomorrow Morning (8:00 AM - 11:00 AM)",
    subtitle: "Standard window",
    charge: 0,
  },
];

function renderCartWithProvider() {
  return render(
    <LanguageProvider>
      <CartProvider>
        <CartPage />
      </CartProvider>
    </LanguageProvider>
  );
}

describe("CartPage Delivery Address & Address-Based Express Availability", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    // Ensure express window check (6:00-21:00) is active during the test
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-03T12:00:00"));
    currentAuthUser = mockUser;

    vi.spyOn(cartService, "mergeGuestCart").mockResolvedValue([]);
    vi.spyOn(cartService, "getCart").mockResolvedValue(sampleCartItems);
    vi.spyOn(coinService, "getUserCoins").mockResolvedValue(100);
    vi.spyOn(productService, "getProducts").mockResolvedValue([]);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue({
      ...LEGACY_CHECKOUT_DEFAULTS,
      expressStartHour: 6,
      expressEndHour: 21,
    });
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue(slotsFixture);
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue({
      ...DEFAULT_DELIVERY_SETTINGS,
      deliveryRadiusKm: 50,
      storeCoordinates: { lat: STORE_COORDINATES.lat, lng: STORE_COORDINATES.lng },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("validates express eligibility accurately using distance and fallback local hub rules", () => {
    expect(validateExpressDeliveryEligibility(localExpressAddress).eligible).toBe(true);
    expect(validateExpressDeliveryEligibility(erodeStandardOnlyAddress).eligible).toBe(false);
    expect(validateExpressDeliveryEligibility(outOfZoneAddress).eligible).toBe(false);
    expect(validateExpressDeliveryEligibility(null).eligible).toBe(false);

    // Without coordinates: Gobichettipalayam qualifies; Erode (without coordinates) is standard only
    expect(
      validateExpressDeliveryEligibility({
        city: "Gobichettipalayam",
        pincode: "638452",
        lat: 0,
        lng: 0,
      }).eligible
    ).toBe(true);
    expect(
      validateExpressDeliveryEligibility({
        city: "Erode",
        pincode: "638001",
        lat: 0,
        lng: 0,
      }).eligible
    ).toBe(false);
  });

  it("renders Delivery Address directly before Delivery Speed & Slot and toggles Express availability by selected address", async () => {
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([
      localExpressAddress,
      erodeStandardOnlyAddress,
      outOfZoneAddress,
    ]);

    renderCartWithProvider();

    const addressSection = await screen.findByRole("heading", { name: "Delivery Address" });
    const slotSection = screen.getByRole("heading", { name: /Delivery Speed & Slot/i });

    // Delivery Address appears before Delivery Speed & Slot in DOM order
    expect(
      addressSection.compareDocumentPosition(slotSection) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // No saved address is auto-selected by default, even when one has isDefault: true
    // Only valid (serviceable) addresses are shown in the cart list; outOfZoneAddress is excluded
    const homeRadio = (await screen.findByLabelText(/Home - Gobichettipalayam 638454/i)) as HTMLInputElement;
    const workRadio = screen.getByLabelText(/Work - Erode 638011/i) as HTMLInputElement;
    expect(screen.queryByLabelText(/Other - Chennai 600097/i)).toBeNull();
    expect(homeRadio.checked).toBe(false);
    expect(workRadio.checked).toBe(false);
    expect(screen.getByTestId("select-address-cart-prompt")).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-address-cart-banner")).not.toBeInTheDocument();

    const expressRadio = screen.getByLabelText(/Express 60-Min/i) as HTMLInputElement;
    const standardRadio = screen.getByLabelText(/Standard Delivery/i) as HTMLInputElement;
    expect(expressRadio).toBeDisabled();

    // Explicitly select the Gobichettipalayam Home address
    fireEvent.click(homeRadio);

    await waitFor(() => {
      expect(homeRadio.checked).toBe(true);
      expect(screen.getByTestId("cart-address-delivery-badge")).toHaveTextContent(
        /Express & Standard/i
      );
    });

    // Select Express while local Gobichettipalayam address is active
    expect(expressRadio).not.toBeDisabled();
    fireEvent.click(expressRadio);
    await waitFor(() => {
      expect(expressRadio.checked).toBe(true);
    });

    // Switch to Erode Work address (~43 km away -> Standard only, outside 6 km express zone)
    fireEvent.click(screen.getByLabelText(/Work - Erode 638011/i));

    await waitFor(() => {
      expect(screen.getByTestId("cart-address-delivery-badge")).toHaveTextContent(
        /Standard Delivery Only/i
      );
      expect(expressRadio).toBeDisabled();
      expect(expressRadio.checked).toBe(false);
      expect(standardRadio.checked).toBe(true);
    });

    // Switch back to Gobichettipalayam Home address -> Express 60-Min becomes available again
    fireEvent.click(screen.getByLabelText(/Home - Gobichettipalayam 638454/i));
    await waitFor(() => {
      expect(screen.getByTestId("cart-address-delivery-badge")).toHaveTextContent(
        /Express & Standard/i
      );
      expect(expressRadio).not.toBeDisabled();
    });
  });

  it("opens inline Add Address and Pin Location modals when user has no saved addresses and evaluates pin express eligibility", async () => {
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([]);

    renderCartWithProvider();

    expect(await screen.findByTestId("no-address-cart-banner")).toBeInTheDocument();
    const expressRadio = screen.getByLabelText(/Express 60-Min/i) as HTMLInputElement;
    expect(expressRadio).toBeDisabled();

    // Clicking 'Add New Address' opens inline Add Address modal on Cart
    fireEvent.click(screen.getByRole("button", { name: /Add New Address/i }));
    expect(await screen.findByText("Add New Delivery Address")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    // Clicking 'Use pin pointed address for delivery' opens pin location dialog and updates Express eligibility
    fireEvent.click(screen.getByRole("button", { name: /Use pin pointed address for delivery/i }));
    expect(await screen.findByRole("dialog", { name: "Pin your delivery location" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Mark your area with a pin/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Pick Express Pin" }));
    fireEvent.click(screen.getByRole("button", { name: /Use this delivery point/i }));

    await waitFor(() => {
      expect(screen.getByTestId("pinned-address-cart-card")).toBeInTheDocument();
      expect(expressRadio).not.toBeDisabled();
    });

    // Pinning an Erode location (~43 km away) disables Express 60-Min while allowing Standard delivery
    fireEvent.click(screen.getByRole("button", { name: /Use pin pointed address for delivery/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Mark your area with a pin/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Pick Standard Pin" }));
    fireEvent.click(screen.getByRole("button", { name: /Use this delivery point/i }));
    fireEvent.click(screen.getByRole("button", { name: /Use this delivery address/i }));

    await waitFor(() => {
      expect(screen.getByTestId("pinned-address-cart-card")).toHaveTextContent(
        /Standard delivery only/i
      );
      expect(expressRadio).toBeDisabled();
    });
  }, 15000);

  it("prompts guests to sign in for delivery address check and keeps Express 60-Min disabled until an address is selected", async () => {
    currentAuthUser = null;
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([]);

    renderCartWithProvider();

    expect(await screen.findByTestId("guest-address-cart-banner")).toBeInTheDocument();
    const expressRadio = screen.getByLabelText(/Express 60-Min/i) as HTMLInputElement;
    expect(expressRadio).toBeDisabled();
  });

  it("displays the live total bill amount inside the Proceed to Checkout button", async () => {
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([localExpressAddress]);

    renderCartWithProvider();

    const checkoutBtn = await screen.findByRole("button", { name: /Proceed to Checkout/i });
    expect(screen.queryByTestId("order-bill-summary")).toBeNull();
    expect(checkoutBtn).toHaveTextContent("Proceed to Checkout · ₹95");

    fireEvent.click(await screen.findByLabelText(/Home - Gobichettipalayam 638454/i));
    await waitFor(() => {
      expect(screen.getByLabelText(/Express 60-Min/i)).not.toBeDisabled();
    });

    fireEvent.click(screen.getByLabelText(/Express 60-Min/i));
    await waitFor(() => {
      expect(checkoutBtn).not.toHaveTextContent("Proceed to Checkout · ₹95");
      expect(checkoutBtn).toHaveTextContent(/Proceed to Checkout · ₹\d+/);
    });
  });

  it("deselects the currently selected delivery address when clicked again", async () => {
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([
      localExpressAddress,
      erodeStandardOnlyAddress,
    ]);

    renderCartWithProvider();

    const homeRadio = (await screen.findByLabelText(/Home - Gobichettipalayam 638454/i)) as HTMLInputElement;
    const homeCard = screen.getByTestId(`address-card-${localExpressAddress.id}`);
    const expressRadio = screen.getByLabelText(/Express 60-Min/i) as HTMLInputElement;

    expect(homeRadio.checked).toBe(false);
    expect(expressRadio).toBeDisabled();

    // First click selects the address
    fireEvent.click(homeRadio);
    await waitFor(() => {
      expect(homeRadio.checked).toBe(true);
      expect(expressRadio).not.toBeDisabled();
      expect(screen.getByRole("button", { name: "Edit selected delivery address" })).toBeInTheDocument();
    });

    // Clicking the selected address radio again deselects it
    fireEvent.click(homeRadio);
    await waitFor(() => {
      expect(homeRadio.checked).toBe(false);
      expect(expressRadio).toBeDisabled();
      expect(screen.queryByRole("button", { name: "Edit selected delivery address" })).toBeNull();
    });

    // Re-selecting via the card label and clicking the card label again also toggles cleanly
    fireEvent.click(homeCard);
    await waitFor(() => {
      expect(homeRadio.checked).toBe(true);
    });

    fireEvent.click(homeCard);
    await waitFor(() => {
      expect(homeRadio.checked).toBe(false);
    });
  });

  it("shows at most three valid deliverable addresses in the cart list", async () => {
    const validAddresses: Address[] = [
      localExpressAddress,
      erodeStandardOnlyAddress,
      { ...localExpressAddress, id: "addr_valid_3", tag: "Other", houseNo: "33", street: "Main Bazaar" },
      { ...localExpressAddress, id: "addr_valid_4", tag: "Work", houseNo: "44", street: "Modachur Road" },
      outOfZoneAddress,
    ];
    vi.spyOn(addressService, "getAddresses").mockResolvedValue(validAddresses);

    renderCartWithProvider();

    await screen.findByTestId("address-card-addr_gobi_express");
    const renderedCards = document.querySelectorAll('[data-testid^="address-card-"]');
    expect(renderedCards.length).toBe(3);
    expect(screen.queryByTestId("address-card-addr_chennai_out")).toBeNull();
    expect(screen.queryByTestId("address-card-addr_valid_4")).toBeNull();
    expect(screen.getByTestId("cart-valid-address-limit-note")).toHaveTextContent(
      /Showing 3 of 4 valid delivery addresses/i,
    );
  });
});
