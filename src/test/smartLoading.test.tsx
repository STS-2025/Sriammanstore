import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SmartImage } from "../components/ui/SmartImage";
import { PageLoadingScreen } from "../components/layout/PageLoadingScreen";
import { RouteNavigationProgress } from "../components/layout/RouteNavigationProgress";
import { getRouter } from "../router";
import { LanguageProvider } from "../context/LanguageContext";
import { Route as __HelpPageRoute } from "../routes/help";
const HelpPage = (__HelpPageRoute as any).options?.component ?? (__HelpPageRoute as any).component;
import { Route as __ProfilePageRoute } from "../routes/profile";
const ProfilePage = (__ProfilePageRoute as any).options?.component ?? (__ProfilePageRoute as any).component;
import { Route as __AccountSettingsPageRoute } from "../routes/settings";
const AccountSettingsPage = (__AccountSettingsPageRoute as any).options?.component ?? (__AccountSettingsPageRoute as any).component;
import { ShopPage } from "../routes/shop";
import { Route as __ProductDetailsPageRoute } from "../routes/product";
const ProductDetailsPage = (__ProductDetailsPageRoute as any).options?.component ?? (__ProductDetailsPageRoute as any).component;
import { productService } from "../services/productService";
import { Route as __SignUpPageRoute } from "../routes/sign-up";
const SignUpPage = (__SignUpPageRoute as any).options?.component ?? (__SignUpPageRoute as any).component;
import { Route as __ResetPasswordPageRoute } from "../routes/reset-password";
const ResetPasswordPage = (__ResetPasswordPageRoute as any).options?.component ?? (__ResetPasswordPageRoute as any).component;
import { Route as __CheckoutPageRoute } from "../routes/checkout";
const CheckoutPage = (__CheckoutPageRoute as any).options?.component ?? (__CheckoutPageRoute as any).component;
import { Route as __NotificationsPageRoute } from "../routes/notifications";
const NotificationsPage = (__NotificationsPageRoute as any).options?.component ?? (__NotificationsPageRoute as any).component;

let mockRouterPending = false;

let mockAuthState = {
  user: null as any,
  firebaseUser: null,
  identityNotice: null,
  isLoading: true,
  isResolvingIdentity: true,
  refreshUser: vi.fn(),
  logout: vi.fn(),
  updateProfile: vi.fn(),
};

let mockStoreState = {
  products: [] as any[],
  categories: [] as any[],
  subcategories: [] as any[],
  banners: [] as any[],
  isLoading: true,
  refreshCatalog: vi.fn(),
};

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useSearch: () => ({}),
    useParams: () => ({}),
    useRouterState: ({ select }: any) =>
      select
        ? select({ isLoading: mockRouterPending, status: mockRouterPending ? "pending" : "idle" })
        : { isLoading: mockRouterPending, status: mockRouterPending ? "pending" : "idle" },
    Link: ({ children, to, className, ...props }: any) => (
      <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("../components/layout/StoreHeader", () => ({
  StoreHeader: () => <header data-testid="mock-header" />,
}));

vi.mock("../components/layout/BottomNav", () => ({
  BottomNav: () => <nav data-testid="mock-bottom-nav" />,
}));

vi.mock("../components/layout/StoreFooter", () => ({
  StoreFooter: () => <footer data-testid="mock-footer" />,
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

vi.mock("../context/StoreContext", () => ({
  useStore: () => mockStoreState,
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    items: [],
    itemCount: 0,
    cartCount: 0,
    subtotal: 0,
    cartSubtotal: 0,
    addItem: vi.fn(),
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
    clearCart: vi.fn(),
    getItemQuantity: () => 0,
    checkoutSettings: {
      minimumOrderAmount: 0,
      maxItemsPerOrder: 50,
      orderCutoffTime: "23:59",
    },
    isGuestCartSyncing: false,
    guestCartSyncError: null,
    syncGuestCart: vi.fn(),
    smartCoinsToRedeem: 0,
    setSmartCoinsToRedeem: vi.fn(),
    selectedAddressId: null,
    setSelectedAddressId: vi.fn(),
    selectedSlotId: null,
    setSelectedSlotId: vi.fn(),
    pinnedAddress: null,
    setPinnedAddress: vi.fn(),
    paymentMethod: "upi",
    setPaymentMethod: vi.fn(),
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    items: [],
    isWishlisted: () => false,
    isSaved: () => false,
    toggleWishlist: vi.fn(),
  }),
}));

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({
    notifications: [],
    unreadCount: 0,
    isLoading: true,
    error: null,
    preferences: {
      inAppAlerts: true,
      orderUpdates: true,
      harvestAlerts: true,
      coinRewards: true,
      whatsappSmsMock: false,
    },
    updatePreferences: vi.fn(),
    refreshNotifications: vi.fn(),
    markAsRead: vi.fn(),
    markAllAsRead: vi.fn(),
  }),
}));

describe("SmartImage", () => {
  it("configures eager + high fetchPriority without shimmer overlay for high-priority LCP images", () => {
    const { container } = render(
      <SmartImage src="/hero.jpg" alt="Hero Banner" priority="high" />
    );

    const img = screen.getByRole("img", { name: "Hero Banner" }) as HTMLImageElement;
    expect(img.getAttribute("loading")).toBe("eager");
    expect(img.getAttribute("decoding")).toBe("async");
    expect(
      img.getAttribute("fetchpriority") ?? (img as any).fetchPriority
    ).toBe("high");
    expect(img.className).toContain("opacity-100");
    expect(container.querySelector(".animate-pulse")).toBeNull();
  });

  it("configures lazy + low fetchPriority and async decoding for low-priority images", () => {
    render(<SmartImage src="/slide-2.jpg" alt="Slide 2" priority="low" />);

    const img = screen.getByRole("img", { name: "Slide 2" }) as HTMLImageElement;
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("decoding")).toBe("async");
    expect(
      img.getAttribute("fetchpriority") ?? (img as any).fetchPriority
    ).toBe("low");
  });

  it("uses lazy loading + shimmer placeholder by default and reveals bitmap on load", () => {
    const { container } = render(<SmartImage src="/product.jpg" alt="Product" />);

    const img = screen.getByRole("img", { name: "Product" }) as HTMLImageElement;
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("decoding")).toBe("async");
    expect(img.className).toContain("opacity-[0.01]");

    const shimmer = container.querySelector(".animate-pulse");
    expect(shimmer).not.toBeNull();
    expect(shimmer?.className).toContain("opacity-100");

    fireEvent.load(img);
    expect(img.className).toContain("opacity-100");
    expect(shimmer?.className).toContain("opacity-0");
  });

  it("renders fallback content when image fails to load or src is empty", () => {
    const { rerender } = render(
      <SmartImage
        src="/broken.jpg"
        alt="Broken Image"
        fallback={<span data-testid="img-fallback">Fallback Icon</span>}
      />
    );

    const img = screen.getByRole("img", { name: "Broken Image" });
    fireEvent.error(img);
    expect(screen.getByTestId("img-fallback")).toBeInTheDocument();

    rerender(
      <SmartImage
        src={null}
        alt="Missing Image"
        fallback={<span data-testid="missing-fallback">Missing</span>}
      />
    );
    expect(screen.getByTestId("missing-fallback")).toBeInTheDocument();
  });
});

describe("Router intent preloading & CSS paint deferral", () => {
  it("enables intent preloading and fast pending threshold in getRouter()", () => {
    const router = getRouter();
    expect(router.options.defaultPreload).toBe("intent");
    expect(router.options.defaultPreloadDelay).toBe(50);
    expect(router.options.defaultPendingMs).toBe(120);
  });

  it("defines .deferred-section, .deferred-card, and .route-progress-bar rules in styles.css", () => {
    const cssPath = path.resolve(__dirname, "../styles.css");
    const css = fs.readFileSync(cssPath, "utf8");
    expect(css).toContain(".deferred-section");
    expect(css).toContain(".deferred-card");
    expect(css).toContain(".route-progress-bar");
    expect(css).toContain("content-visibility: auto;");
    expect(css).toContain("contain-intrinsic-block-size: auto 380px;");
    expect(css).toContain("contain-intrinsic-block-size: auto 260px;");
  });
});

describe("Shell-first progressive rendering while data/auth loads", () => {
  beforeEach(() => {
    mockAuthState = {
      user: null,
      firebaseUser: null,
      identityNotice: null,
      isLoading: true,
      isResolvingIdentity: true,
      refreshUser: vi.fn(),
      logout: vi.fn(),
      updateProfile: vi.fn(),
    };
    mockStoreState = {
      products: [],
      categories: [],
      subcategories: [],
      banners: [],
      isLoading: true,
      refreshCatalog: vi.fn(),
    };
  });

  it("renders HelpPage content shell immediately while auth is loading", () => {
    render(
      <LanguageProvider>
        <HelpPage />
      </LanguageProvider>
    );
    expect(screen.getByRole("heading", { name: /Customer Support/i })).toBeInTheDocument();
  });

  it("renders ProfilePage heading shell while auth is loading", () => {
    render(
      <LanguageProvider>
        <ProfilePage />
      </LanguageProvider>
    );
    expect(screen.getByRole("heading", { name: /Profile Information/i })).toBeInTheDocument();
  });

  it("renders AccountSettingsPage heading shell while auth is loading", () => {
    render(
      <LanguageProvider>
        <AccountSettingsPage />
      </LanguageProvider>
    );
    expect(screen.getByRole("heading", { name: /Settings & Privacy/i })).toBeInTheDocument();
  });

  it("renders ShopPage header, shop StoreLoadingScreen animation, and structured grid skeletons while catalog loads", () => {
    const { container } = render(
      <LanguageProvider>
        <ShopPage />
      </LanguageProvider>
    );
    expect(screen.getByTestId("shop-grid-skeleton")).toBeInTheDocument();
    const shopLoader = container.querySelector('.store-loading-screen[data-route-theme="shop"]');
    expect(shopLoader).toBeInTheDocument();
    expect(screen.getByText("Browsing store aisles…")).toBeInTheDocument();
  });

  it("renders RouteNavigationProgress bar only while navigation is pending", () => {
    mockRouterPending = false;
    const { rerender } = render(<RouteNavigationProgress />);
    expect(screen.queryByTestId("route-navigation-progress")).toBeNull();

    mockRouterPending = true;
    rerender(<RouteNavigationProgress />);
    expect(screen.getByTestId("route-navigation-progress")).toBeInTheDocument();
    mockRouterPending = false;
  });

  it("renders form skeleton loading animations on PageLoadingScreen, SignUpPage, and ResetPasswordPage", () => {
    const { container, rerender } = render(
      <PageLoadingScreen label="Preparing form…" variant="form" withChrome={false} />
    );
    expect(screen.getByText("Preparing form…")).toBeInTheDocument();
    expect(container.querySelector(".animate-pulse")).not.toBeNull();

    rerender(<SignUpPage />);
    expect(screen.getByText("Preparing registration…")).toBeInTheDocument();

    rerender(<ResetPasswordPage />);
    expect(screen.getByText("Loading password reset…")).toBeInTheDocument();
  });

  it("renders structured animated skeletons on CheckoutPage and NotificationsPage while loading", () => {
    const queryClient = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <CheckoutPage />
        </LanguageProvider>
      </QueryClientProvider>
    );
    expect(screen.getByTestId("checkout-loading-skeleton")).toBeInTheDocument();
    expect(container.querySelector(".animate-pulse")).not.toBeNull();

    const notifRender = render(
      <LanguageProvider>
        <NotificationsPage />
      </LanguageProvider>
    );
    expect(screen.getByRole("heading", { name: "Notifications" })).toBeInTheDocument();
    expect(notifRender.container.querySelector(".animate-pulse")).not.toBeNull();
  });

  it("renders ProductDetailsPage StoreLoadingScreen animation while product details load", () => {
    vi.spyOn(productService, "getCachedProductByIdSnapshot").mockReturnValue(null);
    vi.spyOn(productService, "getProductById").mockImplementation(
      () => new Promise(() => {})
    );

    const { container } = render(
      <LanguageProvider>
        <ProductDetailsPage />
      </LanguageProvider>
    );

    const productLoader = container.querySelector('.store-loading-screen[data-route-theme="product"]');
    expect(productLoader).toBeInTheDocument();
    expect(screen.getByText("Opening product details…")).toBeInTheDocument();
  });
});
