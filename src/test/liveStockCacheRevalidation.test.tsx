import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AuthProvider } from "../context/AuthContext";
import { CartProvider, useCart } from "../context/CartContext";
import { WishlistProvider } from "../context/WishlistContext";
import { LanguageProvider } from "../context/LanguageContext";
import { ProductCard } from "../components/product/ProductCard";
import { ShopPage } from "../routes/shop";
import { Route as __ProductDetailsPageRoute } from "../routes/product";
const ProductDetailsPage = (__ProductDetailsPageRoute as any).options?.component ?? (__ProductDetailsPageRoute as any).component;
import { CatalogDataSource, catalogDataSource } from "../services/catalogDataSource";
import { apiClient } from "../services/apiClient";
import { productService } from "../services/productService";
import { cartService } from "../services/cartService";
import type { Category, Product } from "../types";
import { toast } from "sonner";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router",
  );
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useNavigate: () => vi.fn(),
    useSearch: () => ({ id: "prod_live_oil" }),
    useParams: () => ({}),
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

const sampleCategory: Category = {
  id: "cat_oils",
  name: "Wood Pressed Oils",
  slug: "wood-pressed-oils",
  itemCount: "1 Item",
  image: "/oil.png",
  isActive: true,
};

const cachedInStockOil: Product = {
  id: "prod_live_oil",
  name: "Cold Pressed Sesame Oil",
  description: "Pure sesame oil",
  category: "Wood Pressed Oils",
  categorySlug: "wood-pressed-oils",
  subCategory: "Cooking Oil",
  brand: "Sriman",
  imageUrl: "/sesame.png",
  images: ["/sesame.png"],
  options: [{ unit: "L", unitSize: "1", offerPrice: 360, mrp: 400, stock: 5 }],
  rating: 4.8,
  reviewCount: 25,
  tags: [],
  isActive: true,
};

const liveOutOfStockOil: Product = {
  ...cachedInStockOil,
  options: [{ unit: "L", unitSize: "1", offerPrice: 360, mrp: 400, stock: 0 }],
};

function renderWithProviders(ui: React.ReactNode) {
  return render(
    <LanguageProvider>
      <AuthProvider>
        <CartProvider>
          <WishlistProvider>{ui}</WishlistProvider>
        </CartProvider>
      </AuthProvider>
    </LanguageProvider>,
  );
}

describe("Live stock validation & reactive cache revalidation", () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    catalogDataSource.setMode("local");
    catalogDataSource.clearCache();
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    catalogDataSource.clearCache();
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
  });

  it("refreshes single-product cache on forceRefresh, updates catalog snapshot, and notifies subscribers", async () => {
    const ds = new CatalogDataSource("local");
    let serverStock = 5;

    vi.spyOn(apiClient, "get").mockImplementation(async (endpoint: string) => {
      const current: Product = {
        ...cachedInStockOil,
        options: [{ unit: "L", unitSize: "1", offerPrice: 360, mrp: 400, stock: serverStock }],
      };
      if (endpoint === "/products") return [current] as any;
      if (endpoint === "/products/prod_live_oil") return current as any;
      return [] as any;
    });

    await ds.getProducts();
    expect(ds.getCachedProductByIdSnapshot("prod_live_oil")?.options[0]?.stock).toBe(5);

    const events: string[] = [];
    const unsubscribe = ds.subscribeCatalogUpdates((event) => {
      events.push(event.type);
    });

    // Server stock empties while cached snapshot still shows 5
    serverStock = 0;
    const staleHit = await ds.getProductById("prod_live_oil");
    expect(staleHit?.options[0]?.stock).toBe(5);

    const freshHit = await ds.getProductById("prod_live_oil", { forceRefresh: true });
    expect(freshHit?.options[0]?.stock).toBe(0);
    expect(ds.getCachedProductByIdSnapshot("prod_live_oil")?.options[0]?.stock).toBe(0);
    expect(ds.getCachedProductsSnapshot()?.[0]?.options[0]?.stock).toBe(0);
    expect(events).toContain("product-updated");

    unsubscribe();
  });

  it("blocks adding a cached in-stock product when live stock is 0 and flips ShopPage UI to Out of Stock", async () => {
    let serverStock = 5;
    vi.spyOn(productService, "setCatalogMode").mockImplementation(() => {});

    vi.spyOn(apiClient, "get").mockImplementation(async (endpoint: string) => {
      const current: Product = {
        ...cachedInStockOil,
        options: [{ unit: "L", unitSize: "1", offerPrice: 360, mrp: 400, stock: serverStock }],
      };
      if (endpoint === "/categories") return [sampleCategory] as any;
      if (endpoint === "/products") return [current] as any;
      if (endpoint === "/products/prod_live_oil") return current as any;
      return [] as any;
    });

    // Warm cache while stock is 5
    await productService.getCategories();
    await productService.getProducts();
    expect(productService.getCachedProductsSnapshot()?.[0]?.options[0]?.stock).toBe(5);

    const toastErrorSpy = vi.spyOn(toast, "error");
    const addToCartSpy = vi.spyOn(cartService, "addToCart");

    renderWithProviders(
      <>
        <ShopPage />
        <ProductCard product={cachedInStockOil} />
      </>,
    );

    // Stock drops to 0 before customer clicks Add to Cart on the stale cached ProductCard
    serverStock = 0;
    const addButtons = screen.getAllByRole("button", { name: /add to cart/i });
    fireEvent.click(addButtons[addButtons.length - 1]!);

    await waitFor(() => {
      expect(toastErrorSpy).toHaveBeenCalledWith("This product is currently out of stock");
    });

    expect(addToCartSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id: "prod_live_oil", options: [expect.objectContaining({ stock: 0 })] }),
      0,
      1,
      undefined,
      false,
    );
    expect(await cartService.getGuestCart()).toHaveLength(0);

    // ShopPage received the live product-updated event and now displays Out of Stock
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /out of stock/i }).length).toBeGreaterThan(0);
    });
  });

  it("blocks incrementing cart quantity when live stock is exhausted or lowered", async () => {
    let serverStock = 5;
    vi.spyOn(apiClient, "get").mockImplementation(async (endpoint: string) => {
      const current: Product = {
        ...cachedInStockOil,
        options: [{ unit: "L", unitSize: "1", offerPrice: 360, mrp: 400, stock: serverStock }],
      };
      if (endpoint === "/products/prod_live_oil") return current as any;
      return [] as any;
    });

    const toastErrorSpy = vi.spyOn(toast, "error");

    function TestCartHarness() {
      const { addToCart, updateQty, items } = useCart();
      return (
        <div>
          <span data-testid="qty">{items[0]?.quantity ?? 0}</span>
          <span data-testid="stock">{items[0]?.stock ?? -1}</span>
          <button type="button" onClick={() => void addToCart(cachedInStockOil, 0, 1)}>
            Add One
          </button>
          <button
            type="button"
            onClick={() => {
              const key = items[0]?.cartKey || items[0]?.id;
              if (key) void updateQty(key, items[0]!.quantity + 1);
            }}
          >
            Increment One
          </button>
        </div>
      );
    }

    renderWithProviders(<TestCartHarness />);

    fireEvent.click(screen.getByRole("button", { name: "Add One" }));
    await waitFor(() => {
      expect(screen.getByTestId("qty")).toHaveTextContent("1");
    });

    // Now server stock drops to 1 — trying to increment to 2 must be blocked cleanly
    serverStock = 1;
    fireEvent.click(screen.getByRole("button", { name: "Increment One" }));

    await waitFor(() => {
      expect(toastErrorSpy).toHaveBeenCalledWith("Only 1 units available in stock");
    });
    expect(screen.getByTestId("qty")).toHaveTextContent("1");
    expect(screen.getByTestId("stock")).toHaveTextContent("1");
  });

  it("revalidates ProductDetailsPage in background even when hydrated from cache", async () => {
    vi.spyOn(productService, "getCachedProductByIdSnapshot").mockReturnValue(cachedInStockOil);
    vi.spyOn(productService, "getCachedProductsSnapshot").mockReturnValue([cachedInStockOil]);
    const getByIdSpy = vi
      .spyOn(productService, "getProductById")
      .mockResolvedValue(liveOutOfStockOil);

    renderWithProviders(<ProductDetailsPage />);

    // Immediately hydrated without loading spinner
    expect(screen.getByRole("heading", { name: "Cold Pressed Sesame Oil" })).toBeInTheDocument();

    // Background forceRefresh flips stock status to Out of Stock
    await waitFor(() => {
      expect(getByIdSpy).toHaveBeenCalledWith("prod_live_oil", { forceRefresh: true });
      expect(screen.getAllByText(/out of stock/i).length).toBeGreaterThan(0);
    });
  });

  it("deduplicates concurrent forceRefresh product lookups to avoid redundant requests", async () => {
    const ds = new CatalogDataSource("local");
    let resolveRequest!: (val: Product) => void;
    const apiSpy = vi.spyOn(apiClient, "get").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRequest = (val: Product) => resolve(val as any);
        }),
    );

    const p1 = ds.getProductById("prod_live_oil", { forceRefresh: true });
    const p2 = ds.getProductById("prod_live_oil", { forceRefresh: true });

    expect(apiSpy).toHaveBeenCalledTimes(1);
    resolveRequest(cachedInStockOil);

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1?.id).toBe("prod_live_oil");
    expect(r2?.id).toBe("prod_live_oil");
  });
});
