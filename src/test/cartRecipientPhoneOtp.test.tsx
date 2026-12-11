import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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
  LocationPinPicker: () => <div data-testid="mock-location-pin-picker" />,
}));

vi.mock("../services/reverseGeocodingService", () => ({
  reverseGeocodeCoordinates: vi.fn().mockResolvedValue({}),
}));

vi.mock("../components/auth/PhoneVerificationModal", () => ({
  PhoneVerificationModal: ({
    isOpen,
    onClose,
    onSuccess,
    initialPhone,
    purpose,
  }: any) =>
    isOpen ? (
      <div data-testid="mock-phone-otp-modal" data-purpose={purpose}>
        <span data-testid="mock-otp-initial-phone">{initialPhone}</span>
        <button
          type="button"
          onClick={() => onSuccess(initialPhone)}
        >
          Complete OTP Verification
        </button>
        <button type="button" onClick={onClose}>
          Close OTP Modal
        </button>
      </div>
    ) : null,
}));

const verifiedUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  uid: "user-a-uid",
  name: "Arun Kumar",
  phone: "+919876543210",
  verifiedPhone: "+919876543210",
  phoneVerified: true,
  email: "arun@example.com",
  smartCoins: 100,
  coins: 100,
  isVIP: false,
  referralCode: "ONCUS0000104",
  createdAt: "2026-10-29T00:00:00Z",
};

const unverifiedUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  uid: "user-a-uid",
  name: "Arun Kumar",
  phone: "+919876543210",
  phoneVerified: false,
  email: "arun@example.com",
  smartCoins: 100,
  coins: 100,
  isVIP: false,
  referralCode: "ONCUS0000104",
  createdAt: "2026-10-29T00:00:00Z",
};

let currentAuthUser: User | null = verifiedUser;
const refreshUserMock = vi.fn().mockResolvedValue(undefined);

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: currentAuthUser,
    firebaseUser: null,
    identityNotice: null,
    isLoading: false,
    isResolvingIdentity: false,
    refreshUser: refreshUserMock,
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    items: [],
    addToWishlist: vi.fn(),
    isWishlisted: () => false,
  }),
}));

const deliveryAddress: Address = {
  id: "addr_home",
  userId: "ONCUS0000104",
  tag: "Home",
  name: "Arun Kumar",
  phone: "+919876543210",
  houseNo: "12/A",
  street: "Main Road",
  city: "Gobichettipalayam",
  pincode: "638452",
  lat: 11.4602,
  lng: 77.3341,
  isDefault: true,
};

const sampleCartItems: CartItem[] = [
  {
    id: "cart_1",
    cartKey: "prod_1__opt0__1L",
    userId: "ONCUS0000104",
    productId: "prod_1",
    name: "Idhayam Gingelly Oil",
    image: "",
    unit: "L",
    unitSize: "1",
    price: 380,
    mrp: 420,
    quantity: 1,
    optionIndex: 0,
    stock: 10,
  },
];

const sampleSlots: DeliverySlot[] = [
  {
    id: "slot_morning",
    type: "standard",
    title: "Morning Slot",
    subtitle: "Standard window",
    charge: 0,
  },
];

function renderCartPage() {
  return render(
    <LanguageProvider>
      <CartProvider>
        <CartPage />
      </CartProvider>
    </LanguageProvider>
  );
}

describe("Cart page recipient phone number & OTP verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    currentAuthUser = verifiedUser;

    vi.spyOn(cartService, "getCart").mockResolvedValue(sampleCartItems);
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([deliveryAddress]);
    vi.spyOn(productService, "getProducts").mockResolvedValue([]);
    vi.spyOn(coinService, "getUserCoins").mockResolvedValue(100);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue(
      LEGACY_CHECKOUT_DEFAULTS
    );
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue({
      ...DEFAULT_DELIVERY_SETTINGS,
      deliveryZones: [],
      deliveryRadiusKm: 10,
    });
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue(sampleSlots);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("places Recipient Phone Number right after Delivery Address with locked +91 and 10-digit cap", async () => {
    const { container } = renderCartPage();

    await screen.findByText(/12\/A, Main Road/i);

    const addressSection = container.querySelector("#cart-delivery-address");
    const phoneSection = container.querySelector("#cart-recipient-phone");
    const slotSection = container.querySelector("#cart-delivery-slot");

    expect(addressSection).toBeTruthy();
    expect(phoneSection).toBeTruthy();
    expect(slotSection).toBeTruthy();
    expect(
      addressSection!.compareDocumentPosition(phoneSection!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      phoneSection!.compareDocumentPosition(slotSection!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    expect(screen.getByLabelText("Country code +91").textContent?.trim()).toBe("+91");

    const addressRadio = container.querySelector(
      '#cart-delivery-address input[type="radio"]'
    ) as HTMLInputElement;
    expect(addressRadio).toBeTruthy();
    expect(addressRadio.checked).toBe(false);
    expect(screen.getByTestId("select-address-cart-prompt")).toBeInTheDocument();

    const phoneInput = screen.getByLabelText("Recipient 10-digit mobile number") as HTMLInputElement;
    expect(phoneInput.value).toBe("");
    expect(phoneInput.maxLength).toBe(10);

    fireEvent.change(phoneInput, { target: { value: "+91 91234-567890" } });
    expect(phoneInput.value).toBe("9123456789");
  });

  it("does not prefill the account phone and lets verified users proceed without OTP once they enter it", async () => {
    renderCartPage();

    await screen.findByText(/12\/A, Main Road/i);
    fireEvent.click(screen.getByText(/12\/A, Main Road/i));

    const phoneInput = screen.getByLabelText("Recipient 10-digit mobile number") as HTMLInputElement;
    expect(phoneInput.value).toBe("");

    // Proceeding before entering a recipient number must block navigation
    fireEvent.click(screen.getByRole("button", { name: /Proceed to Checkout/i }));
    expect(mockNavigate).not.toHaveBeenCalled();

    // Entering the verified account number allows proceeding without OTP
    fireEvent.change(phoneInput, { target: { value: "9876543210" } });
    expect(phoneInput.value).toBe("9876543210");
    expect(screen.getByText("Account Verified")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Proceed to Checkout/i }));

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/checkout",
        search: { step: 2 },
      });
    });
    expect(screen.queryByTestId("mock-phone-otp-modal")).toBeNull();
  });

  it("requires OTP verification when entering a different phone number, allows proceeding once verified, and resets if edited again", async () => {
    renderCartPage();

    await screen.findByText(/12\/A, Main Road/i);
    fireEvent.click(screen.getByText(/12\/A, Main Road/i));

    const phoneInput = screen.getByLabelText("Recipient 10-digit mobile number") as HTMLInputElement;
    fireEvent.change(phoneInput, { target: { value: "9123456789" } });

    expect(screen.getByText("OTP Required")).toBeTruthy();

    // Proceeding without verifying OTP must block navigation and open the OTP modal
    fireEvent.click(screen.getByRole("button", { name: /Proceed to Checkout/i }));

    expect(mockNavigate).not.toHaveBeenCalled();
    const modal = await screen.findByTestId("mock-phone-otp-modal");
    expect(modal.getAttribute("data-purpose")).toBe("delivery");
    expect(screen.getByTestId("mock-otp-initial-phone").textContent).toBe("+919123456789");

    // Complete OTP verification
    fireEvent.click(screen.getByRole("button", { name: "Complete OTP Verification" }));

    await waitFor(() => {
      expect(screen.queryByTestId("mock-phone-otp-modal")).toBeNull();
    });
    expect(screen.getByText("OTP Verified")).toBeTruthy();

    // Proceeding now succeeds cleanly
    fireEvent.click(screen.getByRole("button", { name: /Proceed to Checkout/i }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/checkout",
        search: { step: 2 },
      });
    });

    // Editing digits again resets verification and blocks checkout
    mockNavigate.mockClear();
    fireEvent.change(phoneInput, { target: { value: "9000011111" } });
    expect(screen.getByText("OTP Required")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Proceed to Checkout/i }));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(await screen.findByTestId("mock-phone-otp-modal")).toBeTruthy();

    // Typing the account's verified number themselves clears the OTP requirement
    fireEvent.click(screen.getByRole("button", { name: "Close OTP Modal" }));
    fireEvent.change(phoneInput, { target: { value: "9876543210" } });
    expect(phoneInput.value).toBe("9876543210");
    expect(screen.getByText("Account Verified")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Proceed to Checkout/i }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/checkout",
        search: { step: 2 },
      });
    });
  });

  it("requires OTP via account purpose when user's account phone is not yet verified", async () => {
    currentAuthUser = unverifiedUser;
    renderCartPage();

    await screen.findByText(/12\/A, Main Road/i);
    fireEvent.click(screen.getByText(/12\/A, Main Road/i));

    const phoneInput = screen.getByLabelText("Recipient 10-digit mobile number") as HTMLInputElement;
    expect(phoneInput.value).toBe("");

    fireEvent.change(phoneInput, { target: { value: "9876543210" } });
    expect(screen.getByText("OTP Required")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Proceed to Checkout/i }));
    expect(mockNavigate).not.toHaveBeenCalled();

    const modal = await screen.findByTestId("mock-phone-otp-modal");
    expect(modal.getAttribute("data-purpose")).toBe("account");

    fireEvent.click(screen.getByRole("button", { name: "Complete OTP Verification" }));
    await waitFor(() => {
      expect(screen.getByText("OTP Verified")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Proceed to Checkout/i }));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/checkout",
        search: { step: 2 },
      });
    });
  });
});
