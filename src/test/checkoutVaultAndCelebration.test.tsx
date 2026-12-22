import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route as __CheckoutPageRoute } from "../routes/checkout";
const CheckoutPage = (__CheckoutPageRoute as any).options?.component ?? (__CheckoutPageRoute as any).component;
import { Route as __CartPageRoute } from "../routes/cart";
const CartPage = (__CartPageRoute as any).options?.component ?? (__CartPageRoute as any).component;
import { CartProvider } from "../context/CartContext";
import { LanguageProvider } from "../context/LanguageContext";
import { addressService } from "../services/addressService";
import { orderService } from "../services/orderService";
import { coinService, calculateVaultCoins } from "../services/coinService";
import { fetchPromoByCode, DEFAULT_PROMO_COUPONS } from "../services/promoService";
import { apiClient } from "../services/apiClient";
import { cartService } from "../services/cartService";
import { productService } from "../services/productService";
import {
  settingsService,
  DEFAULT_DELIVERY_SETTINGS,
  DEFAULT_PAYMENT_SETTINGS,
  LEGACY_CHECKOUT_DEFAULTS,
} from "../services/settingsService";
import type { Address, CartItem, CoinTransaction, DeliverySlot, Order, User } from "../types";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useNavigate: () => mockNavigate,
  useSearch: () => ({ step: 3 }),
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
  LocationPinPicker: () => <div data-testid="mock-pin-picker" />,
}));

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({
    notifications: [],
    unreadCount: 0,
    refreshNotifications: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    items: [],
    addToWishlist: vi.fn(),
    isWishlisted: () => false,
  }),
}));

const mockUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  uid: "user-uid-104",
  name: "Arun Kumar",
  phone: "+919876543210",
  verifiedPhone: "+919876543210",
  phoneVerified: true,
  email: "arun@example.com",
  smartCoins: 100,
  coins: 100,
  vaultCoins: 0,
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
    refreshUser: vi.fn().mockResolvedValue(undefined),
  }),
}));

const mockAddress: Address = {
  id: "addr_1",
  userId: "ONCUS0000104",
  tag: "Home",
  name: "Arun Kumar",
  phone: "+919876543210",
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
    price: 350,
    mrp: 400,
    quantity: 1,
    optionIndex: 0,
    stock: 25,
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

describe("Default coupons, Cart cleanup, Vault Coins on delivery, and Order Placed celebration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-03T12:00:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("Cart page no longer renders coupon or smart coin discount controls", async () => {
    vi.spyOn(cartService, "getCart").mockResolvedValue(sampleItems);
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([mockAddress]);
    vi.spyOn(productService, "getProducts").mockResolvedValue([]);
    vi.spyOn(coinService, "getUserCoins").mockResolvedValue(100);
    vi.spyOn(coinService, "getVaultCoins").mockResolvedValue(50);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue(
      LEGACY_CHECKOUT_DEFAULTS
    );
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue({
      ...DEFAULT_DELIVERY_SETTINGS,
      deliveryZones: [],
      deliveryRadiusKm: 10,
    });
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue(sampleSlots);

    render(
      <LanguageProvider>
        <CartProvider>
          <CartPage />
        </CartProvider>
      </LanguageProvider>
    );

    await screen.findByText(/14\/2, Kasipalayam/i);
    expect(screen.queryByTestId("payment-apply-coupon-card")).toBeNull();
    expect(screen.queryByTestId("payment-smart-coins-card")).toBeNull();
    expect(screen.queryByTestId("order-bill-summary")).toBeNull();
    expect(screen.getAllByRole("button", { name: /Proceed to Checkout/i }).length).toBeGreaterThan(0);
  });

  it("falls back to default promo coupons when no Firestore promo codes exist", async () => {
    vi.spyOn(apiClient, "get").mockResolvedValue([]);

    expect(DEFAULT_PROMO_COUPONS.length).toBeGreaterThanOrEqual(2);
    const promo = await fetchPromoByCode("fresh10");
    expect(promo).toMatchObject({
      code: "FRESH10",
      amount: 10,
      type: "percentage",
    });
  });

  it("keeps newly earned coins in Vault on order placement and unlocks them only when delivered", async () => {
    const userState: User = { ...mockUser, smartCoins: 100, coins: 100, vaultCoins: 0, earnedCoins: 0 };
    const ordersStore: Record<string, Order> = {};
    const coinHistoryStore: CoinTransaction[] = [];

    vi.spyOn(apiClient, "get").mockImplementation(async (path: string) => {
      if (path.startsWith("/onlineCustomers/") || path.startsWith("/users/")) {
        return { ...userState } as any;
      }
      if (path === "/coinHistory") return [...coinHistoryStore] as any;
      if (path.startsWith("/orders/")) {
        const id = decodeURIComponent(path.replace("/orders/", ""));
        return ordersStore[id] as any;
      }
      if (path === "/orders") return Object.values(ordersStore) as any;
      return [] as any;
    });

    vi.spyOn(apiClient, "post").mockImplementation(async (path: string, body: any) => {
      if (path === "/orders") {
        ordersStore[body.id] = { ...body };
        return ordersStore[body.id] as any;
      }
      if (path === "/coinHistory") {
        coinHistoryStore.push({ ...body });
        return body;
      }
      return body;
    });

    vi.spyOn(apiClient, "patch").mockImplementation(async (path: string, body: any) => {
      if (path.startsWith("/onlineCustomers/") || path.startsWith("/users/")) {
        Object.assign(userState, body);
        return { ...userState } as any;
      }
      if (path.startsWith("/orders/")) {
        const id = decodeURIComponent(path.replace("/orders/", ""));
        ordersStore[id] = { ...ordersStore[id], ...body };
        return ordersStore[id] as any;
      }
      return body;
    });

    vi.spyOn(coinService, "getCoinHistory").mockImplementation(async () => [...coinHistoryStore]);
    vi.spyOn(cartService, "clearCart").mockResolvedValue(undefined);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue(
      LEGACY_CHECKOUT_DEFAULTS
    );
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue(
      DEFAULT_DELIVERY_SETTINGS
    );

    // 1. Place order (subtotal ₹350 -> earns 350 Smart Coins into Vault, redeemable stays 100)
    const createdOrder = await orderService.createOrder({
      userId: mockUser.id,
      customerName: mockUser.name,
      phone: mockUser.phone,
      address: mockAddress,
      deliverySlot: sampleSlots[0]!,
      paymentMethod: "cod",
      cartItems: sampleItems,
      subtotal: 350,
      productSavings: 50,
      deliveryFee: 0,
      coinDiscount: 0,
      coinsRedeemed: 0,
      couponDiscount: 0,
      totalAmount: 350,
    });

    expect(createdOrder.coinsEarned).toBe(350);
    expect(createdOrder.coinsUnlocked).toBe(false);
    expect(userState.smartCoins).toBe(100);
    expect(userState.vaultCoins).toBe(350);
    expect(calculateVaultCoins([createdOrder])).toBe(350);
    expect(coinHistoryStore.some((tx) => tx.type === "earned")).toBe(false);

    // 2. Deliver order -> unlocks 350 coins from Vault into redeemable smartCoins
    const delivered = await orderService.updateOrderStatus(
      createdOrder.id,
      "delivered",
      mockUser.id
    );
    expect(delivered.coinsUnlocked).toBe(true);
    expect(userState.smartCoins).toBe(450);
    expect(userState.vaultCoins).toBe(0);
    expect(calculateVaultCoins([delivered])).toBe(0);
    expect(coinHistoryStore.some((tx) => tx.type === "earned" && tx.amount === 350)).toBe(true);
  });

  it("renders confetti paper spread animation and earned Smart Coins message after placing order", async () => {
    vi.spyOn(cartService, "getCart").mockResolvedValue(sampleItems);
    vi.spyOn(cartService, "clearCart").mockResolvedValue(undefined);
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([mockAddress]);
    vi.spyOn(coinService, "getUserCoins").mockResolvedValue(100);
    vi.spyOn(coinService, "getVaultCoins").mockResolvedValue(0);
    vi.spyOn(settingsService, "getDeliverySlots").mockResolvedValue(sampleSlots);
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue({
      ...DEFAULT_DELIVERY_SETTINGS,
      deliveryZones: [],
      deliveryRadiusKm: 10,
    });
    vi.spyOn(settingsService, "getPaymentConfiguration").mockResolvedValue(
      DEFAULT_PAYMENT_SETTINGS
    );
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue({
      ...LEGACY_CHECKOUT_DEFAULTS,
      orderCutoffTime: "23:59",
    });
    vi.spyOn(productService, "getProducts").mockResolvedValue([]);
    vi.spyOn(productService, "getProductById").mockResolvedValue({
      id: "prod_1",
      name: "Ponni Boiled Rice",
      options: [{ unit: "kg", unitSize: "1", mrp: 400, offerPrice: 350, stock: 25 }],
      isActive: true,
    } as any);
    vi.spyOn(orderService, "createOrder").mockImplementation(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      return {
      id: "ORD-CEL-101",
      orderId: "ORD-CEL-101",
      userId: mockUser.id,
      customerName: mockUser.name,
      phone: mockUser.phone,
      status: "pending",
      createdAt: "2026-12-03T12:00:00Z",
      deliveryAddress: mockAddress,
      delivery: { type: "standard", slot: "Morning Slot" },
      payment: { method: "cod", status: "pending_cod" },
      items: [],
      coinsRedeemed: 0,
      coinsEarned: 350,
      coinsUnlocked: false,
      pricingSummary: {
        subtotal: 350,
        productSavings: 50,
        deliveryFee: 0,
        coinDiscount: 0,
        coinsRedeemed: 0,
        couponDiscount: 0,
        totalAmount: 350,
      },
      } as Order;
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    function CartThenCheckoutHarness() {
      const [stage, setStage] = React.useState<"cart" | "checkout">("cart");
      return (
        <QueryClientProvider client={queryClient}>
          <LanguageProvider>
            <CartProvider>
              {stage === "cart" ? (
                <div>
                  <CartPage />
                  <button type="button" onClick={() => setStage("checkout")}>
                    SwitchToCheckout
                  </button>
                </div>
              ) : (
                <CheckoutPage />
              )}
            </CartProvider>
          </LanguageProvider>
        </QueryClientProvider>
      );
    }

    const { container } = render(<CartThenCheckoutHarness />);

    await screen.findByText(/14\/2, Kasipalayam/i);
    fireEvent.click(screen.getByText(/14\/2, Kasipalayam/i));
    fireEvent.click(screen.getByRole("button", { name: "SwitchToCheckout" }));

    const placeOrderBtn = await screen.findByRole("button", { name: /Place Order/i });
    fireEvent.click(screen.getByText(/Cash on Delivery/i));
    fireEvent.click(placeOrderBtn);

    expect(await screen.findByTestId("order-progress-overlay")).toBeInTheDocument();
    await waitFor(() => expect(orderService.createOrder).toHaveBeenCalled());
    const celebration = await screen.findByTestId("order-placed-celebration");
    expect(celebration).toBeInTheDocument();
    expect(screen.queryByTestId("order-complete-overlay")).not.toBeInTheDocument();
    expect(celebration.querySelector(".order-celebration-checkmark")).toBeInTheDocument();
    expect(container.querySelectorAll(".order-confetti-piece").length).toBeGreaterThanOrEqual(12);
    expect(screen.getByTestId("order-earned-coins-banner")).toHaveTextContent(
      /You have earned 350 Smart Coins!/i
    );
    expect(screen.getByTestId("order-earned-coins-banner")).toHaveTextContent(
      /Added to your Vault/i
    );
  });
});
