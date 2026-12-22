import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Route as __CartPageRoute } from "../routes/cart";
const CartPage = (__CartPageRoute as any).options?.component ?? (__CartPageRoute as any).component;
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
  {
    id: "slot_evening",
    type: "standard",
    title: "Evening Slot",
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

  it("places Recipient Phone Number right after Delivery Address with checkbox unchecked by default for verified account phone", async () => {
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

    const differentRecipientCheckbox = screen.getByRole("checkbox", {
      name: /Set recipient name & alternate phone/i,
    }) as HTMLInputElement;
    expect(differentRecipientCheckbox.checked).toBe(false);
    expect(screen.queryByTestId("recipient-details-dropdown")).toBeNull();
    expect(screen.getByText(/Current Phone Number/i)).toBeInTheDocument();
    expect(screen.getByText(/\+91\s+9876543210/)).toBeInTheDocument();
    expect(screen.getByText("Account Verified")).toBeInTheDocument();

    const addressRadio = container.querySelector(
      '#cart-delivery-address input[type="radio"]'
    ) as HTMLInputElement;
    expect(addressRadio).toBeTruthy();
    expect(addressRadio.checked).toBe(false);
    expect(screen.getByTestId("select-address-cart-prompt")).toBeInTheDocument();

    // Selecting delivery address lets verified user proceed immediately without extra OTP
    fireEvent.click(addressRadio);
    fireEvent.click(screen.getAllByRole("button", { name: /Proceed to Checkout/i })[0]!);

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/checkout",
        search: { step: 2 },
      });
    });
    expect(screen.queryByTestId("mock-phone-otp-modal")).toBeNull();
  });

  it("opens recipient details dropdown with name and +91 phone inputs when checkbox is checked, requires OTP for a different number, and closes cleanly on uncheck", async () => {
    renderCartPage();

    await screen.findByText(/12\/A, Main Road/i);
    fireEvent.click(screen.getByText(/12\/A, Main Road/i));

    const checkbox = screen.getByRole("checkbox", {
      name: /Set recipient name & alternate phone/i,
    }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);

    // Checking the box opens the recipient details form dropdown while keeping current phone visible
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(screen.getByText(/\+91\s+9876543210/)).toBeInTheDocument();

    const dropdown = screen.getByTestId("recipient-details-dropdown");
    expect(dropdown).toBeInTheDocument();
    expect(screen.getByLabelText("Country code +91").textContent?.trim()).toBe("+91");

    const nameInput = screen.getByLabelText("Recipient name") as HTMLInputElement;
    const phoneInput = screen.getByLabelText("Recipient 10-digit mobile number") as HTMLInputElement;
    expect(nameInput.value).toBe("");
    expect(phoneInput.value).toBe("");
    expect(phoneInput.maxLength).toBe(10);

    // Sanitize & cap at 10 digits
    fireEvent.change(phoneInput, { target: { value: "+91 91234-567890" } });
    expect(phoneInput.value).toBe("9123456789");

    // Proceeding without recipient name blocks checkout and does not open OTP yet
    fireEvent.click(screen.getAllByRole("button", { name: /Proceed to Checkout/i })[0]!);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.queryByTestId("mock-phone-otp-modal")).toBeNull();

    // Enter recipient name; now OTP verification is requested for the different number
    fireEvent.change(nameInput, { target: { value: "Karthik Raja" } });
    expect(nameInput.value).toBe("Karthik Raja");
    expect(screen.getByText("OTP Required")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /Proceed to Checkout/i })[0]!);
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

    // Proceeding now succeeds
    fireEvent.click(screen.getAllByRole("button", { name: /Proceed to Checkout/i })[0]!);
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

    fireEvent.click(screen.getAllByRole("button", { name: /Proceed to Checkout/i })[0]!);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(await screen.findByTestId("mock-phone-otp-modal")).toBeTruthy();

    // Unchecking the checkbox closes dropdown and reverts to verified account phone
    fireEvent.click(screen.getByRole("button", { name: "Close OTP Modal" }));
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(false);
    expect(screen.queryByTestId("recipient-details-dropdown")).toBeNull();
    expect(screen.getByText("Account Verified")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /Proceed to Checkout/i })[0]!);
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

    expect(screen.getByText("OTP Required")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /Proceed to Checkout/i })[0]!);
    expect(mockNavigate).not.toHaveBeenCalled();

    const modal = await screen.findByTestId("mock-phone-otp-modal");
    expect(modal.getAttribute("data-purpose")).toBe("account");

    fireEvent.click(screen.getByRole("button", { name: "Complete OTP Verification" }));
    await waitFor(() => {
      expect(screen.getByText("OTP Verified")).toBeTruthy();
    });

    fireEvent.click(screen.getAllByRole("button", { name: /Proceed to Checkout/i })[0]!);
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({
        to: "/checkout",
        search: { step: 2 },
      });
    });
  });

  it("uses an inline downward expandable dropdown menu for standard delivery slot selection instead of a native select popup", async () => {
    const { container } = renderCartPage();

    await screen.findByText(/12\/A, Main Road/i);

    const slotSection = container.querySelector("#cart-delivery-slot");
    expect(slotSection).toBeTruthy();
    expect(slotSection!.querySelector("select")).toBeNull();

    const trigger = screen.getByRole("button", { name: "Delivery time" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveTextContent("Morning Slot");
    expect(screen.queryByTestId("standard-slot-dropdown-menu")).toBeNull();

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByTestId("standard-slot-dropdown-menu");
    expect(menu).toBeInTheDocument();
    expect(
      trigger.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const eveningOptions = screen.getAllByRole("option", { name: /Evening Slot/i });
    fireEvent.click(eveningOptions[0]!);

    expect(screen.queryByTestId("standard-slot-dropdown-menu")).toBeNull();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveTextContent(/Evening Slot/i);
  });

  it("renders cart products in a mobile scrollable list capped at 6 visible rows while keeping desktop unclipped", async () => {
    const eightItems: CartItem[] = Array.from({ length: 8 }, (_, idx) => ({
      ...sampleCartItems[0]!,
      id: `cart_${idx + 1}`,
      cartKey: `prod_${idx + 1}__opt0__1kg`,
      productId: `prod_${idx + 1}`,
      name: `Sample Grocery Product ${idx + 1}`,
    }));
    vi.spyOn(cartService, "getCart").mockResolvedValue(eightItems);

    renderCartPage();

    const listEl = await screen.findByTestId("cart-items-scroll-list");
    expect(listEl.className).toContain("max-h-[600px]");
    expect(listEl.className).toContain("overflow-y-auto");
    expect(listEl.className).toContain("overscroll-auto");
    expect(listEl.className).toContain("sm:max-h-none");
    expect(listEl.className).toContain("sm:overflow-visible");
    expect(screen.getByText("Sample Grocery Product 8")).toBeInTheDocument();
  });

  it("shows a mobile-only center-bottom arrow button that steps smoothly through subsequent cart sections", async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    renderCartPage();
    await screen.findByText(/12\/A, Main Road/i);

    const nextBtn = screen.getByTestId("mobile-next-section-btn");
    expect(nextBtn.className).toContain("md:hidden");
    expect(nextBtn.className).toContain("left-1/2");
    expect(nextBtn.className).toContain("-translate-x-1/2");
    expect(nextBtn.getAttribute("data-next-section")).toBe("cart-delivery-address");

    fireEvent.click(nextBtn);
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    expect(nextBtn.getAttribute("data-next-section")).toBe("cart-recipient-phone");

    fireEvent.click(nextBtn);
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(2);
    expect(nextBtn.getAttribute("data-next-section")).toBe("cart-delivery-slot");

    fireEvent.click(nextBtn);
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(3);
    expect(nextBtn.getAttribute("data-next-section")).toBe("cart-proceed-cta");

    fireEvent.click(nextBtn);
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(4);
    await waitFor(() => {
      expect(screen.queryByTestId("mobile-next-section-btn")).toBeNull();
    });
  });
});
