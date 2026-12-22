import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route as __CheckoutPageRoute } from "../routes/checkout";
const CheckoutPage = (__CheckoutPageRoute as any).options?.component ?? (__CheckoutPageRoute as any).component;
import { addressService } from "../services/addressService";
import { orderService } from "../services/orderService";
import { productService } from "../services/productService";
import { phoneVerificationService } from "../services/phoneVerificationService";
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
    refreshNotifications: vi.fn().mockResolvedValue(undefined),
  }),
}));

const mockUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  uid: "user-a-uid",
  name: "User A",
  phone: "+91 98765 43210",
  phoneVerified: true,
  email: "usera@example.com",
  smartCoins: 100,
  coins: 100,
  isVIP: false,
  referralCode: "ONCUS0000104",
  createdAt: "2026-10-29T00:00:00Z",
};

const refreshUserMock = vi.fn().mockResolvedValue(undefined);

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    firebaseUser: null,
    identityNotice: null,
    isLoading: false,
    isResolvingIdentity: false,
    refreshUser: refreshUserMock,
  }),
}));

const relativeDeliveryAddress: Address = {
  id: "addr_relative_b",
  userId: "ONCUS0000104",
  tag: "Other",
  name: "Relative B",
  phone: "+91 87784 45125",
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
    selectedAddressId: "addr_relative_b",
    pinnedAddress: null,
    selectedSlotId: "slot_exp",
    setSelectedAddressId: vi.fn(),
    setSelectedSlotId: vi.fn(),
    paymentMethod: "cod",
    selectedUpiId: "",
    isGuestCartSyncing: false,
    guestCartSyncError: null,
    setPaymentMethod: vi.fn(),
    setSelectedUpiId: vi.fn(),
    revalidateCartItems: vi.fn().mockResolvedValue(sampleItems),
    clearCart: vi.fn().mockResolvedValue(undefined),
    resetDiscounts: vi.fn(),
  }),
}));

describe("Order-only delivery phone OTP verification in Checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = { step: 2 };
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([relativeDeliveryAddress]);
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue(sampleSlots);
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue({
      ...DEFAULT_DELIVERY_SETTINGS,
      deliveryRadiusKm: 50,
    });
    vi.spyOn(settingsService, "getPaymentConfiguration").mockResolvedValue(DEFAULT_PAYMENT_SETTINGS);
    vi.spyOn(productService, "getProductBarcodeById").mockResolvedValue("8901234567890");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("verifies a relative's delivery number via simple OTP without overwriting account profile and passes it only to that order", async () => {
    const initSpy = vi
      .spyOn(phoneVerificationService, "initInvisibleRecaptcha")
      .mockResolvedValue({} as never);
    vi.spyOn(phoneVerificationService, "getActiveVerifier").mockReturnValue({} as never);
    const sendOtpSpy = vi
      .spyOn(phoneVerificationService, "sendVerificationOtp")
      .mockResolvedValue({
        kind: "delivery",
        phoneNumber: "+918778445125",
        auth: {} as never,
        confirmation: {} as never,
      });
    const confirmOtpSpy = vi
      .spyOn(phoneVerificationService, "confirmVerificationOtp")
      .mockResolvedValue({
        success: true,
        phoneNumber: "+918778445125",
      });
    const persistSpy = vi.spyOn(phoneVerificationService, "persistVerifiedPhone");
    const createOrderSpy = vi.spyOn(orderService, "createOrder").mockResolvedValue({
      id: "ORD-0009999",
      orderId: "ORD-0009999",
      userId: "ONCUS0000104",
      customerName: "Relative B",
      phone: "+918778445125",
      status: "pending",
      createdAt: "2026-12-04T10:00:00Z",
      deliveryAddress: relativeDeliveryAddress,
      delivery: { type: "express", slot: "Express 60-Min" },
      payment: { method: "cod", status: "pending_cod" },
      items: [],
      coinsRedeemed: 0,
      coinsUsed: 0,
      pricingSummary: {
        subtotal: 295,
        productSavings: 25,
        deliveryFee: 49,
        coinDiscount: 0,
        coinsRedeemed: 0,
        couponDiscount: 0,
        totalAmount: 344,
      },
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <CheckoutPage />
      </QueryClientProvider>,
    );

    // 1. Banner prompts delivery phone verification because address phone differs from User A's registered phone
    const verifyBtn = await screen.findByRole("button", { name: /Verify Delivery Number/i });
    fireEvent.click(verifyBtn);

    expect(await screen.findByRole("dialog", { name: /Verify Delivery Phone Number/i })).toBeInTheDocument();
    expect(screen.getByDisplayValue("8778445125")).toBeInTheDocument();

    // 2. Request OTP in "delivery" purpose mode (never "account" link/update)
    fireEvent.click(screen.getByRole("button", { name: /Send OTP/i }));

    await waitFor(() => {
      expect(initSpy).toHaveBeenCalled();
      expect(sendOtpSpy).toHaveBeenCalledWith("+918778445125", expect.anything(), "delivery");
    });

    // 3. Relative B shares OTP -> User A confirms OTP
    const otpInput = await screen.findByPlaceholderText("• • • • • •");
    fireEvent.change(otpInput, { target: { value: "654321" } });

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: /Verify OTP/i }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(confirmOtpSpy).toHaveBeenCalledWith(expect.objectContaining({ kind: "delivery" }), "654321");

    // Crucial: Simple checkout OTP MUST NOT run 1-to-1 profile sync or refresh/overwrite account phone
    expect(persistSpy).not.toHaveBeenCalled();
    expect(refreshUserMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    vi.useRealTimers();

    // Banner disappears and Step 2 shows verified-for-this-order state
    await waitFor(() => {
      expect(screen.queryByTestId("checkout-phone-verification-banner")).not.toBeInTheDocument();
      expect(screen.getByText(/Verified for this order/i)).toBeInTheDocument();
    });

    // 4. Advance to Step 3 and place order -> order receives Relative B's verified delivery number
    mockSearchParams = { step: 3 };
    rerender(
      <QueryClientProvider client={queryClient}>
        <CheckoutPage />
      </QueryClientProvider>,
    );

    const placeOrderBtn = await screen.findByRole("button", { name: /Place Order \(Cash on Delivery\)/i });
    fireEvent.click(placeOrderBtn);

    await waitFor(() => {
      expect(createOrderSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "ONCUS0000104",
          phone: "+918778445125",
        }),
      );
    });

    // Placing the order clears order-scoped delivery phone verification so future orders verify freshly
    mockSearchParams = { step: 2 };
    rerender(
      <QueryClientProvider client={queryClient}>
        <CheckoutPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId("checkout-phone-verification-banner")).toBeInTheDocument();
  });
});
