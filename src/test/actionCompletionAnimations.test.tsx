import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTransientFlag, useTransientValue } from "../hooks/useTransientAction";
import { CartDiscountControls } from "../components/checkout/CartDiscountControls";
import { Route as __ProfilePageRoute } from "../routes/profile";
const ProfilePage = (__ProfilePageRoute as any).options?.component ?? (__ProfilePageRoute as any).component;
import { Route as __HelpPageRoute } from "../routes/help";
const HelpPage = (__HelpPageRoute as any).options?.component ?? (__HelpPageRoute as any).component;
import { Route as __NotificationsPageRoute } from "../routes/notifications";
const NotificationsPage = (__NotificationsPageRoute as any).options?.component ?? (__NotificationsPageRoute as any).component;
import { Route as __OrdersPageRoute } from "../routes/orders";
const OrdersPage = (__OrdersPageRoute as any).options?.component ?? (__OrdersPageRoute as any).component;
import { Route as __ProductDetailsPageRoute } from "../routes/product";
const ProductDetailsPage = (__ProductDetailsPageRoute as any).options?.component ?? (__ProductDetailsPageRoute as any).component;
import { Route as __RewardsPageRoute } from "../routes/rewards";
const RewardsPage = (__RewardsPageRoute as any).options?.component ?? (__RewardsPageRoute as any).component;
import { orderService } from "../services/orderService";
import { supportService } from "../services/supportService";
import { productService } from "../services/productService";
import { coinService } from "../services/coinService";
import { referralService } from "../services/referralService";
import { settingsService, LEGACY_CHECKOUT_DEFAULTS } from "../services/settingsService";
import type { NotificationItem, Order, Product, User } from "../types";

const mockNavigate = vi.fn();
let mockSearch: Record<string, unknown> = {};

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useNavigate: () => mockNavigate,
  useSearch: () => mockSearch,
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

vi.mock("../components/product/WishlistHeartButton", () => ({
  WishlistHeartButton: () => <button type="button" aria-label="Wishlist" />,
}));

vi.mock("../components/product/ProductCard", () => ({
  ProductCard: () => <div data-testid="mock-product-card" />,
}));

vi.mock("../components/auth/PhoneVerificationModal", () => ({
  PhoneVerificationModal: () => null,
}));

vi.mock("../context/LanguageContext", () => ({
  useLanguage: () => ({
    language: "en",
    toggleLanguage: vi.fn(),
    t: (key: string) => key,
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    isWishlisted: () => false,
    toggleWishlist: vi.fn(async () => true),
  }),
}));

const mockUpdateProfile = vi.fn(async () => undefined);
const mockUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  name: "Arun Kumar",
  phone: "+91 98765 43210",
  phoneVerified: true,
  email: "arun@example.com",
  smartCoins: 150,
  coins: 150,
  vaultCoins: 20,
  isVIP: false,
  referralCode: "ARUN150",
  createdAt: "2026-10-29T00:00:00Z",
};

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    firebaseUser: null,
    identityNotice: null,
    isLoading: false,
    isResolvingIdentity: false,
    refreshUser: vi.fn(async () => undefined),
    updateProfile: mockUpdateProfile,
  }),
}));

const mockMarkAllAsRead = vi.fn(async () => undefined);
const mockUpdatePreferences = vi.fn();
let mockNotificationsList: NotificationItem[] = [];

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({
    notifications: mockNotificationsList,
    unreadCount: mockNotificationsList.filter((n) => !n.read).length,
    isLoading: false,
    error: null,
    preferences: {
      inAppAlerts: true,
      orderUpdates: true,
      harvestAlerts: true,
      coinRewards: true,
      whatsappSmsMock: true,
    },
    markAsRead: vi.fn(async () => undefined),
    markAllAsRead: mockMarkAllAsRead,
    updatePreferences: mockUpdatePreferences,
    refreshNotifications: vi.fn(async () => undefined),
  }),
}));

const mockCartState = {
  appliedCoupon: null as any,
  couponDiscount: 0,
  applyCoupon: vi.fn(),
  removeCoupon: vi.fn(),
  redeemCoins: false,
  coinsToRedeem: 50,
  coinsAvailable: 150,
  vaultCoins: 20,
  checkoutSettings: LEGACY_CHECKOUT_DEFAULTS,
  coinValueInRupees: 0.25,
  setRedeemCoins: vi.fn(),
  addToCart: vi.fn(async () => undefined),
  refreshCart: vi.fn(async () => undefined),
  cartCount: 1,
  items: [] as any[],
  getItemQuantity: vi.fn((_cartKey: string) => 0),
};

vi.mock("../context/CartContext", () => ({
  useCart: () => mockCartState,
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("Completed User Action Animations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearch = {};
    mockCartState.appliedCoupon = null;
    mockCartState.couponDiscount = 0;
    mockCartState.redeemCoins = false;
    mockCartState.items = [];
    mockCartState.getItemQuantity = vi.fn(() => 0);
    mockNotificationsList = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn(async () => undefined) },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("auto-clears transient flags and values after timeout", () => {
    vi.useFakeTimers();
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 1;
      });

    const { result: flagHook } = renderHook(() => useTransientFlag(900));
    expect(flagHook.current[0]).toBe(false);
    act(() => flagHook.current[1]());
    expect(flagHook.current[0]).toBe(true);
    act(() => vi.advanceTimersByTime(950));
    expect(flagHook.current[0]).toBe(false);

    const { result: valHook } = renderHook(() => useTransientValue<string>(700));
    expect(valHook.current[0]).toBeNull();
    act(() => valHook.current[1]("addr-1"));
    expect(valHook.current[0]).toBe("addr-1");
    act(() => vi.advanceTimersByTime(750));
    expect(valHook.current[0]).toBeNull();

    rafSpy.mockRestore();
  });

  it("animates coupon sparkle and coin shimmer in CartDiscountControls", async () => {
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 1;
      });

    mockCartState.applyCoupon.mockImplementation(async (code: string) => {
      mockCartState.appliedCoupon = { code, discountAmount: 50 };
      mockCartState.couponDiscount = 50;
      return { success: true, message: "Coupon applied!" };
    });
    mockCartState.setRedeemCoins.mockImplementation((val: boolean) => {
      mockCartState.redeemCoins = val;
    });

    const { rerender } = render(<CartDiscountControls />);
    const input = screen.getByPlaceholderText("Enter a promo code");
    fireEvent.change(input, { target: { value: "AMMAN50" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(mockCartState.applyCoupon).toHaveBeenCalledWith("AMMAN50");
    });

    rerender(<CartDiscountControls />);
    const couponBanner = screen.getByTestId("applied-coupon-banner");
    expect(couponBanner.className).toContain("action-pop-sparkle");

    const coinCheckbox = screen.getByRole("checkbox");
    fireEvent.click(coinCheckbox);
    rerender(<CartDiscountControls />);

    const coinsRow = screen.getByText("Redeem 50 Coins").closest("div[class*='rounded-2xl']");
    expect(coinsRow?.className).toContain("action-coin-shimmer");
    expect(document.querySelector(".action-coin-flip")).not.toBeNull();

    rafSpy.mockRestore();
  });

  it("shows Added to Cart ✓ and quantity pop on ProductDetailsPage", async () => {
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 1;
      });

    const sampleProduct: Product = {
      id: "prod-1",
      name: "Cold Pressed Oil",
      tamilName: "எண்ணெய்",
      category: "Oils",
      categorySlug: "oils",
      brand: "Sri Amman",
      description: "Pure oil",
      rating: 4.8,
      reviewCount: 4,
      imageUrl: "https://example.com/oil.jpg",
      images: ["https://example.com/oil.jpg"],
      tags: ["Pure"],
      isActive: true,
      isNew: false,
      isBestSeller: true,
      options: [
        { unitSize: "1", unit: "L", offerPrice: 240, mrp: 280, stock: 12 },
      ],
    };

    vi.spyOn(productService, "getCachedProductByIdSnapshot").mockReturnValue(sampleProduct);
    vi.spyOn(productService, "getCachedProductsSnapshot").mockReturnValue([sampleProduct]);
    vi.spyOn(productService, "getProductById").mockResolvedValue(sampleProduct);
    vi.spyOn(productService, "getProducts").mockResolvedValue([sampleProduct]);

    renderWithQuery(<ProductDetailsPage />);

    const qtyPlus = await screen.findByLabelText("Increase quantity");
    fireEvent.click(qtyPlus);
    expect(screen.getByTestId("product-quantity-value").className).toContain("action-qty-pop");

    const addBtn = screen.getByRole("button", { name: /add to cart/i });
    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(mockCartState.addToCart).toHaveBeenCalled();
      expect(screen.getByRole("button", { name: /add to cart/i }).className).toContain(
        "action-pop-sparkle",
      );
      expect(screen.getByText("Added to Cart ✓")).toBeInTheDocument();
    });

    rafSpy.mockRestore();
  });

  it("shows the in-cart count for the product inside the Add to Cart button on ProductDetailsPage", async () => {
    const multiVariantProduct: Product = {
      id: "prod-1",
      name: "Cold Pressed Oil",
      tamilName: "எண்ணெய்",
      category: "Oils",
      categorySlug: "oils",
      brand: "Sri Amman",
      description: "Pure oil",
      rating: 4.8,
      reviewCount: 4,
      imageUrl: "https://example.com/oil.jpg",
      images: ["https://example.com/oil.jpg"],
      tags: ["Pure"],
      isActive: true,
      isNew: false,
      isBestSeller: true,
      options: [
        { unitSize: "1", unit: "L", offerPrice: 240, mrp: 280, stock: 12 },
        { unitSize: "2", unit: "L", offerPrice: 460, mrp: 540, stock: 8 },
      ],
    };

    mockCartState.items = [
      {
        id: "prod-1__opt0__1L",
        cartKey: "prod-1__opt0__1L",
        productId: "prod-1",
        optionIndex: 0,
        unit: "L",
        unitSize: "1",
        quantity: 2,
      },
      {
        id: "prod-1__opt1__2L",
        cartKey: "prod-1__opt1__2L",
        productId: "prod-1",
        optionIndex: 1,
        unit: "L",
        unitSize: "2",
        quantity: 3,
      },
    ];
    mockCartState.getItemQuantity = vi.fn((key: string) => {
      if (key === "prod-1__opt0__1L") return 2;
      if (key === "prod-1__opt1__2L") return 3;
      return 0;
    });

    vi.spyOn(productService, "getCachedProductByIdSnapshot").mockReturnValue(multiVariantProduct);
    vi.spyOn(productService, "getCachedProductsSnapshot").mockReturnValue([multiVariantProduct]);
    vi.spyOn(productService, "getProductById").mockResolvedValue(multiVariantProduct);
    vi.spyOn(productService, "getProducts").mockResolvedValue([multiVariantProduct]);

    renderWithQuery(<ProductDetailsPage />);

    const addBtn = await screen.findByRole("button", { name: /add to cart/i });
    const badge = screen.getByTestId("product-in-cart-count");
    expect(badge).toHaveTextContent("2 in cart");
    expect(addBtn).toContainElement(badge);

    fireEvent.click(screen.getByRole("button", { name: /2\s*L/i }));
    await waitFor(() => {
      expect(screen.getByTestId("product-in-cart-count")).toHaveTextContent("3 in cart");
    });
  });

  it("shows confetti copy state on RewardsPage referral code button", async () => {
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 1;
      });

    vi.spyOn(coinService, "getCoinHistory").mockResolvedValue([]);
    vi.spyOn(coinService, "getUserCoins").mockResolvedValue(150);
    vi.spyOn(coinService, "getVaultCoins").mockResolvedValue(20);
    vi.spyOn(referralService, "getReferrals").mockResolvedValue([]);
    vi.spyOn(settingsService, "getStoreInfo").mockResolvedValue(null as any);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue(
      LEGACY_CHECKOUT_DEFAULTS,
    );
    vi.spyOn(orderService, "getOrders").mockResolvedValue([]);

    render(<RewardsPage />);

    const copyBtn = await screen.findByRole("button", { name: "Copy referral code" });
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(copyBtn.className).toContain("action-copy-confetti");
      expect(screen.getByText("Copied ✓")).toBeInTheDocument();
    });

    rafSpy.mockRestore();
  });

  it("shows Saved ✓ badge on ProfilePage and All Read ✓ badge on NotificationsPage", async () => {
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 1;
      });

    render(<ProfilePage />);
    fireEvent.click(screen.getByRole("button", { name: /edit profile/i }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalled();
      const savedBadge = screen.getByTestId("profile-saved-badge");
      expect(savedBadge).toHaveTextContent("Saved ✓");
      expect(savedBadge.className).toContain("action-pill-pop");
    });

    mockNotificationsList = [
      {
        id: "notif-1",
        userId: mockUser.id,
        title: "Order Delivered",
        message: "Enjoy your order!",
        category: "orders",
        read: false,
        timestamp: new Date().toISOString(),
      },
    ];
    mockMarkAllAsRead.mockImplementation(async () => {
      mockNotificationsList = mockNotificationsList.map((n) => ({ ...n, read: true }));
    });

    const { rerender } = render(<NotificationsPage />);
    fireEvent.click(screen.getByTestId("mark-all-read-btn"));
    await waitFor(() => expect(mockMarkAllAsRead).toHaveBeenCalled());

    rerender(<NotificationsPage />);
    const allReadBadge = screen.getByTestId("notifications-all-read-badge");
    expect(allReadBadge).toHaveTextContent("All Read ✓");
    expect(allReadBadge.className).toContain("action-pill-pop");

    // Notification settings popup opens, has working Close button, and saves preferences
    fireEvent.click(screen.getByRole("button", { name: /alert settings/i }));
    expect(await screen.findByRole("dialog", { name: "Notification Settings" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close notification settings" }));
    expect(screen.queryByRole("dialog", { name: "Notification Settings" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /alert settings/i }));
    expect(await screen.findByRole("dialog", { name: "Notification Settings" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(mockUpdatePreferences).toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Notification Settings" })).toBeNull();

    rafSpy.mockRestore();
  });

  it("shows paper-plane Sent ✓ confirmations on HelpPage submissions", async () => {
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 1;
      });

    vi.spyOn(supportService, "getReportedProblems").mockResolvedValue([]);
    vi.spyOn(supportService, "getProductRequests").mockResolvedValue([]);
    vi.spyOn(supportService, "submitReportedProblem").mockResolvedValue({
      id: "ticket-1",
      userId: mockUser.id,
      category: "Damaged Item",
      message: "Broken jar",
      status: "Open",
      createdAt: new Date().toISOString(),
    });
    vi.spyOn(supportService, "submitProductRequest").mockResolvedValue({
      id: "req-1",
      userId: mockUser.id,
      productName: "Karuppu Kavuni Rice",
      brand: "Single Farm",
      notes: "",
      status: "Requested",
      createdAt: new Date().toISOString(),
    });

    render(<HelpPage />);

    fireEvent.click(screen.getByRole("button", { name: /report a problem/i }));
    fireEvent.change(
      screen.getByPlaceholderText("Describe the issue with your grocery delivery..."),
      { target: { value: "Broken jar" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Submit Support Ticket" }));

    await waitFor(() => {
      const ticketBadge = screen.getByTestId("ticket-sent-confirmation");
      expect(ticketBadge).toHaveTextContent("Sent ✓");
      expect(ticketBadge.querySelector(".action-plane-launch")).not.toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: /request a product/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Pure Karuppu Kavuni Black Rice"), {
      target: { value: "Karuppu Kavuni Rice" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit Sourcing Request" }));

    await waitFor(() => {
      const reqBadge = screen.getByTestId("request-sent-confirmation");
      expect(reqBadge).toHaveTextContent("Sent ✓");
      expect(reqBadge.querySelector(".action-plane-launch")).not.toBeNull();
    });

    rafSpy.mockRestore();
  });

  it("shows star wave and Rated ✓ confirmation when submitting order rating on OrdersPage", async () => {
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 1;
      });

    const deliveredOrder: Order = {
      id: "ord-1",
      orderId: "ORD-1001",
      userId: mockUser.id,
      customerName: mockUser.name,
      phone: mockUser.phone,
      status: "delivered",
      createdAt: "2026-12-01T10:00:00.000Z",
      deliveredAt: "2026-12-01T12:00:00.000Z",
      deliveryAddress: {
        houseNo: "14/2",
        street: "Kasipalayam",
        city: "Gobi",
        pincode: "638454",
      },
      delivery: { type: "express", slot: "Express 60 Min" },
      payment: { method: "upi", status: "Paid" },
      pricingSummary: {
        subtotal: 240,
        productSavings: 0,
        couponDiscount: 0,
        coinDiscount: 0,
        deliveryFee: 0,
        totalAmount: 240,
      },
      items: [
        {
          productId: "prod-1",
          name: "Groundnut Oil",
          unitSize: "1",
          unit: "L",
          quantity: 1,
          price: 240,
        },
      ],
    };

    mockSearch = { id: "ORD-1001" };
    vi.spyOn(orderService, "getOrders").mockResolvedValue([deliveredOrder]);
    vi.spyOn(orderService, "submitOrderRating").mockResolvedValue({
      orderRating: {
        rating: 5,
        comment: "Fresh!",
        submittedAt: "2026-12-02T10:00:00.000Z",
        ratedProductIds: ["prod-1"],
      },
    } as any);

    renderWithQuery(<OrdersPage />);

    const rateButton = await screen.findByTestId("rate-delivered-order-cta");
    fireEvent.click(rateButton);

    const submitRatingBtn = await screen.findByRole("button", { name: /submit rating/i });
    fireEvent.click(submitRatingBtn);

    await waitFor(() => {
      const ratingCard = screen.getByTestId("order-submitted-rating-card");
      expect(ratingCard).toHaveTextContent("Rated ✓");
      expect(ratingCard.querySelectorAll(".action-star-wave").length).toBe(5);
    });

    rafSpy.mockRestore();
  });
});
