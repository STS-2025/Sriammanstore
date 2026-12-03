import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CheckoutPage } from "../routes/checkout";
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
    coinsToRedeem: 0,
    coinsAvailable: 0,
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

  it("shows Confirm Details (Address & Slot summary, Confirm Items, GSTIN) in Step 2 without Payment Method", async () => {
    mockSearchParams = { step: 2 };
    renderCheckout();

    await waitFor(() => {
      expect(screen.getByTestId("confirm-details-section")).toBeInTheDocument();
    });

    expect(screen.getByText("2. Confirm Details")).toBeInTheDocument();
    expect(screen.getByText("3. Payment")).toBeInTheDocument();
    expect(screen.getByText(/Confirm Items \(1\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Include GSTIN for Business Purchase/i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Payment Method" })).toBeNull();
  });

  it("shows ONLY Payment Method in Step 3 without duplicated Confirm Details sections", async () => {
    mockSearchParams = { step: 3 };
    renderCheckout();

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Payment Method" })).toBeInTheDocument();
    });

    expect(screen.queryByTestId("confirm-details-section")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Confirm Details" })).toBeNull();
    expect(screen.queryByText(/Confirm Items \(1\)/i)).toBeNull();
    expect(screen.getByRole("button", { name: /Back to Confirm Details/i })).toBeInTheDocument();
  });
});
