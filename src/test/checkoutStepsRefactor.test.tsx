import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route as __CheckoutPageRoute } from "../routes/checkout";
const CheckoutPage = (__CheckoutPageRoute as any).options?.component ?? (__CheckoutPageRoute as any).component;
import { addressService } from "../services/addressService";
import {
  settingsService,
  DEFAULT_DELIVERY_SETTINGS,
  DEFAULT_PAYMENT_SETTINGS,
  LEGACY_CHECKOUT_DEFAULTS,
} from "../services/settingsService";
import type { Address, CartItem, DeliverySlot, User } from "../types";

const mockNavigate = vi.fn();
let mockSearchParams: { step?: 2 | 3 } = { step: 2 };

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useNavigate: () => mockNavigate,
  useSearch: () => mockSearchParams,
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

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({
    notifications: [],
    unreadCount: 0,
    refreshNotifications: vi.fn(),
  }),
}));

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

const mockAddress: Address = {
  id: "addr_1",
  userId: "ONCUS0000104",
  tag: "Home",
  name: "Arun Kumar",
  phone: "+91 98765 43210",
  houseNo: "14/2",
  street: "Kasipalayam",
  city: "Gobichettipalayam",
  pincode: "638454",
  lat: 11.4602,
  lng: 77.3341,
  isDefault: true,
};

const sampleItems: CartItem[] = [
  {
    id: "prod_1__opt0__1kg",
    cartKey: "prod_1__opt0__1kg",
    userId: "ONCUS0000104",
    productId: "prod_1",
    name: "Ponni Boiled Rice",
    image: "/rice.jpg",
    unit: "kg",
    unitSize: "1",
    price: 295,
    mrp: 320,
    quantity: 1,
    optionIndex: 0,
    stock: 25,
  },
];

const sampleSlots: DeliverySlot[] = [
  {
    id: "slot_std_morning",
    type: "standard",
    title: "Tomorrow Morning (8:00 AM - 11:00 AM)",
    subtitle: "Standard delivery",
    charge: 0,
  },
];

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    items: sampleItems,
    cartCount: 1,
    cartTotalMrp: 320,
    cartSubtotal: 295,
    cartTotalSavings: 25,
    appliedCoupon: null,
    couponDiscount: 0,
    redeemCoins: false,
    coinsRedeemed: 0,
    coinsToRedeem: 50,
    coinsAvailable: 100,
    vaultCoins: 240,
    coinValueInRupees: 1,
    coinDiscount: 0,
    deliverySpeed: "express",
    deliveryFee: 49,
    deliverySettingsError: null,
    checkoutSettings: LEGACY_CHECKOUT_DEFAULTS,
    setDeliverySpeed: vi.fn(),
    setIsExpressAddressEligible: vi.fn(),
    finalTotal: 344,
    totalSavings: 25,
    totalSavingsPercent: 8,
    selectedAddressId: "addr_1",
    pinnedAddress: null,
    selectedSlotId: "slot_exp",
    paymentMethod: "upi",
    selectedUpiId: "",
    isGuestCartSyncing: false,
    guestCartSyncError: null,
    syncGuestCart: vi.fn(),
    setSelectedAddressId: vi.fn(),
    setPinnedAddress: vi.fn(),
    setSelectedSlotId: vi.fn(),
    setPaymentMethod: vi.fn(),
    setSelectedUpiId: vi.fn(),
    applyCoupon: vi.fn(),
    removeCoupon: vi.fn(),
    setRedeemCoins: vi.fn(),
    clearCart: vi.fn(),
    resetDiscounts: vi.fn(),
    revalidateCartItems: vi.fn(),
  }),
}));

function renderCheckout() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <CheckoutPage />
    </QueryClientProvider>
  );
}

describe("CheckoutPage 3-Step Flow (Step 2 Confirm Details -> Step 3 Payment Only)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = { step: 2 };
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([mockAddress]);
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue(sampleSlots);
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue(DEFAULT_DELIVERY_SETTINGS);
    vi.spyOn(settingsService, "getPaymentConfiguration").mockResolvedValue(DEFAULT_PAYMENT_SETTINGS);
  });

  it("Step 2 renders ONLY Delivery Address & Slot -> Order Summary with GSTIN -> Continue to Payment with bill amount (no Confirm Items)", async () => {
    mockSearchParams = { step: 2 };
    renderCheckout();

    await waitFor(() => {
      expect(screen.getByTestId("confirm-details-section")).toBeInTheDocument();
    });

    expect(screen.getByText("2. Confirm Details")).toBeInTheDocument();
    expect(screen.getByText("3. Payment")).toBeInTheDocument();
    expect(screen.queryByText(/Confirm Items/i)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Payment Method" })).toBeNull();

    const addressSection = screen.getByTestId("confirm-details-section");
    const summarySection = screen.getByTestId("order-bill-summary");
    const gstCheckbox = screen.getByLabelText(/Include GSTIN for Business Purchase/i);
    const continueBtn = screen.getByRole("button", { name: /Continue to Payment · ₹344/i });

    expect(summarySection).toContainElement(gstCheckbox);
    expect(
      addressSection.compareDocumentPosition(summarySection) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      summarySection.compareDocumentPosition(continueBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("Step 3 renders Apply Coupon (with 3 default coupons dropdown) -> Smart Coins (Redeemable vs Vault) -> Order Summary -> Payment Method -> Place Order", async () => {
    mockSearchParams = { step: 3 };
    renderCheckout();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Payment Method" })).toBeInTheDocument();
    });

    expect(screen.queryByTestId("confirm-details-section")).toBeNull();
    expect(screen.queryByText(/Confirm Items/i)).toBeNull();

    const couponCard = screen.getByTestId("payment-apply-coupon-card");
    const coinsCard = screen.getByTestId("payment-smart-coins-card");
    const couponToggle = screen.getByTestId("apply-coupon-card-toggle");
    const coinsToggle = screen.getByTestId("smart-coins-card-toggle");

    // Each discount card acts as its own independent collapsed dropdown by default on Step 3
    expect(couponToggle).toHaveAttribute("aria-expanded", "false");
    expect(coinsToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByPlaceholderText("Enter a promo code")).toBeNull();
    expect(screen.queryByText(/Redeem \d+ Coins/i)).toBeNull();
    expect(screen.queryByTestId("redeemable-coins-badge")).toBeNull();
    expect(screen.queryByTestId("vault-coins-badge")).toBeNull();

    // Expanding Apply Coupon leaves Smart Coins collapsed
    fireEvent.click(couponToggle);
    expect(couponToggle).toHaveAttribute("aria-expanded", "true");
    expect(coinsToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByPlaceholderText("Enter a promo code")).toBeInTheDocument();

    // Expanding Use Smart Coins reveals Redeem Coins independently
    fireEvent.click(coinsToggle);
    expect(coinsToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Redeem \d+ Coins/i)).toBeInTheDocument();
    const summarySection = screen.getByTestId("order-bill-summary");
    const paymentHeading = screen.getByRole("heading", { name: "Payment Method" });
    const placeOrderBtn = screen.getByRole("button", { name: /Place Order/i });

    expect(
      couponCard.compareDocumentPosition(coinsCard) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      coinsCard.compareDocumentPosition(summarySection) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      summarySection.compareDocumentPosition(paymentHeading) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      paymentHeading.compareDocumentPosition(placeOrderBtn) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // Separate Redeemable vs Vault coins pills
    expect(screen.getByTestId("redeemable-coins-badge")).toHaveTextContent("100 Redeemable");
    expect(screen.getByTestId("vault-coins-badge")).toHaveTextContent("240 in Vault");

    // Coupon dropdown shows 3 default coupons with discount details
    fireEvent.click(screen.getByTestId("coupon-dropdown-toggle"));
    const dropdown = screen.getByTestId("coupon-dropdown-list");
    expect(dropdown).toHaveTextContent("AMMAN50");
    expect(dropdown).toHaveTextContent("Flat ₹50 Off");
    expect(dropdown).toHaveTextContent("FRESH10");
    expect(dropdown).toHaveTextContent("WELCOME25");

    // Summary shows Total MRP and Delivery Charges
    expect(summarySection).toHaveTextContent("Total MRP");
    expect(summarySection).toHaveTextContent("Express Delivery Charges");
    expect(screen.getByRole("button", { name: /Back to Confirm Details/i })).toBeInTheDocument();
  });
});
