import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { LanguageProvider } from "../context/LanguageContext";
import { CatalogDataSource } from "../services/catalogDataSource";
import { apiClient } from "../services/apiClient";
import { productService } from "../services/productService";
import { ShopPage } from "../routes/shop";
import { Route as __ProductDetailsPageRoute } from "../routes/product";
const ProductDetailsPage = (__ProductDetailsPageRoute as any).options?.component ?? (__ProductDetailsPageRoute as any).component;
import { BackgroundPageHost } from "../components/layout/BackgroundPageHost";
import { resetBackgroundWarmupForTest } from "../lib/backgroundPreloader";
import type { Category, Product } from "../types";

const sampleCategory: Category = {
  id: "cat_oils",
  name: "Wood Pressed Oils",
  slug: "wood-pressed-oils",
  itemCount: "1 Item",
  image: "/oil.png",
  isActive: true,
};

const sampleProduct: Product = {
  id: "prod_groundnut_oil",
  name: "Cold Pressed Groundnut Oil",
  description: "Unrefined farm-fresh groundnut oil",
  category: "Wood Pressed Oils",
  categorySlug: "wood-pressed-oils",
  subCategory: "Cooking Oil",
  brand: "Sriman",
  imageUrl: "/groundnut.png",
  images: ["/groundnut.png"],
  options: [
    { unit: "L", unitSize: "1", offerPrice: 320, mrp: 360, stock: 12 },
  ],
  rating: 4.8,
  reviewCount: 42,
  tags: [],
  isActive: true,
};

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

let currentPathname = "/";
const mockPreloadRoute = vi.fn().mockResolvedValue(undefined);

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router",
  );
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useNavigate: () => vi.fn(),
    useSearch: () => ({ id: "prod_groundnut_oil" }),
    useParams: () => ({}),
    useRouter: () => ({ preloadRoute: mockPreloadRoute }),
    useRouterState: ({ select }: any) =>
      select ? select({ location: { pathname: currentPathname } }) : { location: { pathname: currentPathname } },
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
  useAuth: () => ({
    user: null,
    firebaseUser: null,
    identityNotice: null,
    isLoading: false,
    isResolvingIdentity: false,
    refreshUser: vi.fn(),
  }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    items: [],
    itemCount: 0,
    cartCount: 0,
    subtotal: 0,
    addToCart: vi.fn(),
    addItem: vi.fn(),
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
    clearCart: vi.fn(),
    getItemQuantity: () => 0,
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

describe("CatalogDataSource cache preservation & snapshots", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves cached categories & products when setMode is called with the already active mode", async () => {
    const ds = new CatalogDataSource("local");
    vi.spyOn(apiClient, "get").mockImplementation(async (endpoint: string) => {
      if (endpoint === "/categories") return [sampleCategory] as any;
      if (endpoint === "/products") return [sampleProduct] as any;
      return [] as any;
    });

    await ds.getCategories();
    await ds.getProducts();

    expect(ds.getCachedCategoriesSnapshot()).toHaveLength(1);
    expect(ds.getCachedProductsSnapshot()).toHaveLength(1);
    expect(ds.getCachedProductByIdSnapshot("prod_groundnut_oil")?.name).toBe(
      "Cold Pressed Groundnut Oil",
    );

    // Calling setMode with the same mode should NOT discard cached snapshots
    ds.setMode("local");
    expect(ds.getCachedCategoriesSnapshot()).toHaveLength(1);
    expect(ds.getCachedProductsSnapshot()).toHaveLength(1);
  });
});

describe("Synchronous cache hydration on ShopPage & ProductDetailsPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders ShopPage immediately from cached catalog snapshots without showing skeleton", () => {
    vi.spyOn(productService, "getCachedCategoriesSnapshot").mockReturnValue([sampleCategory]);
    vi.spyOn(productService, "getCachedProductsSnapshot").mockReturnValue([sampleProduct]);
    vi.spyOn(productService, "getCategories").mockResolvedValue([sampleCategory]);
    vi.spyOn(productService, "getProducts").mockResolvedValue([sampleProduct]);

    render(
      <LanguageProvider>
        <ShopPage />
      </LanguageProvider>,
    );

    expect(screen.queryByTestId("shop-grid-skeleton")).toBeNull();
    expect(screen.getAllByText("Cold Pressed Groundnut Oil").length).toBeGreaterThan(0);
  });

  it("renders ProductDetailsPage immediately from cached product snapshot without a network spinner", () => {
    vi.spyOn(productService, "getCachedProductByIdSnapshot").mockReturnValue(sampleProduct);
    vi.spyOn(productService, "getCachedProductsSnapshot").mockReturnValue([sampleProduct]);

    render(
      <LanguageProvider>
        <ProductDetailsPage />
      </LanguageProvider>,
    );

    expect(screen.getByRole("heading", { name: "Cold Pressed Groundnut Oil" })).toBeInTheDocument();
  });
});

describe("BackgroundPageHost idle pre-rendering via React 19 <Activity>", () => {
  beforeEach(() => {
    currentPathname = "/";
    mockPreloadRoute.mockClear();
    resetBackgroundWarmupForTest();
    vi.useFakeTimers();

    vi.spyOn(productService, "getHomepageCategories").mockResolvedValue([sampleCategory]);
    vi.spyOn(productService, "getCategories").mockResolvedValue([sampleCategory]);
    vi.spyOn(productService, "getProducts").mockResolvedValue([sampleProduct]);
    vi.spyOn(productService, "getBanners").mockResolvedValue([]);
    vi.spyOn(productService, "getAnnouncements").mockResolvedValue([]);
    vi.spyOn(productService, "getCachedHomepageCategoriesSnapshot").mockReturnValue([sampleCategory]);
    vi.spyOn(productService, "getCachedCategoriesSnapshot").mockReturnValue([sampleCategory]);
    vi.spyOn(productService, "getCachedProductsSnapshot").mockReturnValue([sampleProduct]);
    vi.spyOn(productService, "getCachedBannersSnapshot").mockReturnValue([]);
    vi.spyOn(productService, "getCachedAnnouncementsSnapshot").mockReturnValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("mounts active '/' first, warms data & routes on idle, then keeps '/shop' pre-rendered in background Activity", async () => {
    const { rerender } = render(
      <LanguageProvider>
        <BackgroundPageHost>
          <div data-testid="route-outlet" />
        </BackgroundPageHost>
      </LanguageProvider>,
    );

    // Initially on '/', ShopPage has not mounted yet
    expect(screen.queryByText("All Items")).toBeNull();

    // Advance idle timer + microtasks so background warmup completes
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Background warmup preloaded routes and mounted ShopPage in hidden Activity
    expect(mockPreloadRoute).toHaveBeenCalledWith({ to: "/shop" });
    expect(mockPreloadRoute).toHaveBeenCalledWith({ to: "/product" });
    expect(screen.getAllByText("Cold Pressed Groundnut Oil").length).toBeGreaterThan(0);

    // Navigating to '/shop' switches Activity without losing mounted instance
    currentPathname = "/shop";
    rerender(
      <LanguageProvider>
        <BackgroundPageHost>
          <div data-testid="route-outlet" />
        </BackgroundPageHost>
      </LanguageProvider>,
    );

    expect(screen.getAllByText("Cold Pressed Groundnut Oil").length).toBeGreaterThan(0);
  });
});
