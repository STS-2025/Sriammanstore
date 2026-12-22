import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProductCard } from "../components/product/ProductCard";
import { Route as __ProductDetailsPageRoute } from "../routes/product";
const ProductDetailsPage = (__ProductDetailsPageRoute as any).options?.component ?? (__ProductDetailsPageRoute as any).component;
import { WISHLIST_IMAGE_ANIMATION_DURATION_MS } from "../components/product/WishlistImageAnimationOverlay";
import wishlistAnimationData from "../assests/lottie/wishlist-animation.json";
import { WishlistProvider } from "../context/WishlistContext";
import { wishlistService } from "../services/wishlistService";
import { productService } from "../services/productService";
import type { Product, User } from "../types";

const mockLoadAnimation = vi.fn(() => ({ destroy: vi.fn() }));
vi.mock("lottie-web/build/player/lottie_light", () => ({
  default: {
    loadAnimation: mockLoadAnimation,
  },
}));

let mockSearch: Record<string, unknown> = {};
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useNavigate: () => vi.fn(),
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

vi.mock("../context/LanguageContext", () => ({
  useLanguage: () => ({
    language: "en",
    toggleLanguage: vi.fn(),
    t: (key: string) => key,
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
  referralCode: "ARUN100",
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
  }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    addToCart: vi.fn(async () => undefined),
    updateQty: vi.fn(async () => undefined),
    getItemQuantity: () => 0,
    cartCount: 0,
  }),
}));

const sampleProduct: Product = {
  id: "prod-oil-1",
  name: "Wood Pressed Groundnut Oil",
  tamilName: "மரசெக்கு கடலை எண்ணெய்",
  category: "Cold-Pressed Oils",
  categorySlug: "cold-pressed-oils",
  brand: "Sri Amman",
  description: "Unrefined pure oil",
  rating: 4.8,
  reviewCount: 12,
  imageUrl: "https://example.com/oil.jpg",
  images: ["https://example.com/oil.jpg"],
  tags: ["Pure"],
  isActive: true,
  isNew: false,
  isBestSeller: true,
  options: [
    { unitSize: "1", unit: "L", offerPrice: 320, mrp: 360, stock: 10 },
  ],
};

describe("Wishlist Image Lottie Animation Overlay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearch = { id: sampleProduct.id };
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as any;
    }
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("plays Lottie animation over the product card image only after confirming save to a collection", async () => {
    vi.spyOn(wishlistService, "getWishlistProducts").mockResolvedValue([]);
    vi.spyOn(wishlistService, "getWishlists").mockResolvedValue([
      { id: "col-pantry", title: "Weekly Pantry", description: "", userId: mockUser.id, isDefault: true } as any,
    ]);
    vi.spyOn(wishlistService, "saveProductToWishlistFolder").mockResolvedValue({
      id: "wp-1",
      productId: sampleProduct.id,
      wishlistId: "col-pantry",
      name: sampleProduct.name,
      unitSize: "1",
      unit: "L",
      price: 320,
      mrp: 360,
      image: sampleProduct.imageUrl,
    } as any);

    render(
      <WishlistProvider>
        <ProductCard product={sampleProduct} />
      </WishlistProvider>,
    );

    const heartBtn = await screen.findByRole("button", { name: "Add to wishlist" });
    fireEvent.click(heartBtn);

    // Picker popup is open; overlay must NOT play yet before choosing a collection
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Save to a collection");
    expect(screen.queryByTestId("wishlist-image-lottie-overlay")).not.toBeInTheDocument();

    // Select collection via Save button -> completes add to collection
    fireEvent.click(screen.getByRole("button", { name: "Save to Weekly Pantry" }));

    await waitFor(() => {
      const overlay = screen.getByTestId("wishlist-image-lottie-overlay");
      expect(overlay.className).not.toContain("bg-white/");
      expect(overlay.className).not.toContain("backdrop-blur");
      expect(
        wishlistAnimationData.layers.some((layer: { nm?: string }) => layer.nm === "Shape Layer 1"),
      ).toBe(false);
      const imageContainer = overlay.closest("[data-product-image-container]");
      expect(imageContainer).not.toBeNull();
      expect(mockLoadAnimation).toHaveBeenCalledWith(
        expect.objectContaining({
          renderer: "svg",
          loop: false,
          autoplay: true,
        }),
      );
    });
  });

  it("auto-clears the Lottie overlay after duration and skips playing when collection picker is cancelled", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(wishlistService, "getWishlistProducts").mockResolvedValue([]);
    vi.spyOn(wishlistService, "getWishlists").mockResolvedValue([
      { id: "col-1", title: "Favorites", description: "", userId: mockUser.id, isDefault: true } as any,
    ]);

    render(
      <WishlistProvider>
        <ProductCard product={sampleProduct} />
      </WishlistProvider>,
    );

    const heartBtn = await screen.findByRole("button", { name: "Add to wishlist" });
    fireEvent.click(heartBtn);

    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("wishlist-image-lottie-overlay")).not.toBeInTheDocument();
    expect(mockLoadAnimation).not.toHaveBeenCalled();

    // Now add to Favorites and verify auto-clear
    vi.spyOn(wishlistService, "saveProductToWishlistFolder").mockResolvedValue({
      id: "wp-2",
      productId: sampleProduct.id,
      wishlistId: "col-1",
    } as any);

    fireEvent.click(screen.getByRole("button", { name: "Add to wishlist" }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Save to Favorites" }));

    await waitFor(() => {
      expect(screen.getByTestId("wishlist-image-lottie-overlay")).toBeInTheDocument();
    });

    act(() => {
      vi.advanceTimersByTime(WISHLIST_IMAGE_ANIMATION_DURATION_MS + 100);
    });
    expect(screen.queryByTestId("wishlist-image-lottie-overlay")).not.toBeInTheDocument();
  });

  it("plays Lottie animation over the main product image on ProductDetailsPage when saved to a collection", async () => {
    vi.spyOn(productService, "getCachedProductByIdSnapshot").mockReturnValue(sampleProduct);
    vi.spyOn(productService, "getCachedProductsSnapshot").mockReturnValue([sampleProduct]);
    vi.spyOn(productService, "getProductById").mockResolvedValue(sampleProduct);
    vi.spyOn(productService, "getProducts").mockResolvedValue([sampleProduct]);
    vi.spyOn(wishlistService, "getWishlistProducts").mockResolvedValue([]);
    vi.spyOn(wishlistService, "getWishlists").mockResolvedValue([
      { id: "col-kitchen", title: "Kitchen Must-Haves", description: "", userId: mockUser.id, isDefault: true } as any,
    ]);
    vi.spyOn(wishlistService, "saveProductToWishlistFolder").mockResolvedValue({
      id: "wp-3",
      productId: sampleProduct.id,
      wishlistId: "col-kitchen",
    } as any);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <WishlistProvider>
          <ProductDetailsPage />
        </WishlistProvider>
      </QueryClientProvider>,
    );

    const heartBtn = await screen.findByRole("button", { name: "Add to wishlist" });
    fireEvent.click(heartBtn);

    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Save to Kitchen Must-Haves" }));

    await waitFor(() => {
      const overlay = screen.getByTestId("wishlist-image-lottie-overlay");
      const heroImageBox = overlay.closest('[data-testid="product-main-image-trigger"]');
      expect(heroImageBox).not.toBeNull();
      expect(mockLoadAnimation).toHaveBeenCalled();
    });
  });

  it("renders a share button directly beneath the wishlist icon on ProductDetailsPage and opens the share dialog", async () => {
    vi.spyOn(productService, "getCachedProductByIdSnapshot").mockReturnValue(sampleProduct);
    vi.spyOn(productService, "getCachedProductsSnapshot").mockReturnValue([sampleProduct]);
    vi.spyOn(productService, "getProductById").mockResolvedValue(sampleProduct);
    vi.spyOn(productService, "getProducts").mockResolvedValue([sampleProduct]);
    vi.spyOn(wishlistService, "getWishlistProducts").mockResolvedValue([]);
    vi.spyOn(wishlistService, "getWishlists").mockResolvedValue([]);

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <WishlistProvider>
          <ProductDetailsPage />
        </WishlistProvider>
      </QueryClientProvider>,
    );

    const actionsContainer = await screen.findByTestId("product-hero-actions");
    const wishlistBtn = await screen.findByRole("button", { name: "Add to wishlist" });
    const shareBtn = screen.getByTestId("product-hero-share-btn");

    expect(actionsContainer).toContainElement(wishlistBtn);
    expect(actionsContainer).toContainElement(shareBtn);
    expect(shareBtn.querySelector("svg")).not.toBeNull();
    expect(
      wishlistBtn.compareDocumentPosition(shareBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(shareBtn);

    const shareDialog = await screen.findByRole("dialog", { name: "Share product" });
    expect(shareDialog).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "WhatsApp" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });
    const rawCopied = writeTextMock.mock.calls[0]?.[0];
    expect(typeof rawCopied).toBe("string");
    const copiedUrl = new URL(rawCopied as string);
    expect(copiedUrl.pathname).toBe("/product");
    expect(copiedUrl.searchParams.get("id")).toBe(sampleProduct.id);
    expect(copiedUrl.searchParams.get("ref")).toBe("ARUN100");
  });
});
