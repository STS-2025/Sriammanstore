import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { HomePage } from "../routes/index";
import { ShopPage } from "../routes/shop";
import {
  consumeProductReturnTarget,
  findVisibleProductElement,
  peekProductReturnTarget,
  saveProductReturnTarget,
} from "../lib/productScrollRestoration";
import type { Category, Product } from "../types";

let mockShopSearch: {
  category?: string;
  subCategory?: string;
  q?: string;
  focusSearch?: boolean;
  deals?: boolean;
  sort?: "popular" | "rating" | "price_asc" | "price_desc" | "discount" | "newest" | "oldest";
} = {};

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => opts,
  useSearch: () => mockShopSearch,
  useNavigate: () => mockNavigate,
  useRouterState: () => ({ location: { pathname: window.location.pathname } }),
  Link: ({ children, to, onClick, search: _search, ...props }: any) => (
    <a
      href={typeof to === "string" ? to : "/"}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
      {...props}
    >
      {children}
    </a>
  ),
}));

vi.mock("../components/layout/StoreHeader", () => ({
  StoreHeader: () => <header data-testid="mock-header" />,
}));

vi.mock("../components/layout/StoreFooter", () => ({
  StoreFooter: () => <footer data-testid="mock-footer" />,
}));

vi.mock("../components/layout/BottomNav", () => ({
  BottomNav: () => <nav data-testid="mock-bottom-nav" />,
}));

vi.mock("../components/search/VoiceSearchButton", () => ({
  VoiceSearchButton: () => <button type="button" aria-label="Voice search" />,
}));

vi.mock("../hooks/useCartFlyAnimation", () => ({
  useCartFlyAnimation: () => false,
  CART_ADD_ANIMATION_EVENT: "sriman:cart-add",
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null, isLoading: false }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    cartCount: 0,
    cartSubtotal: 0,
    addToCart: vi.fn().mockResolvedValue(undefined),
    updateQty: vi.fn(),
    getItemQuantity: () => 0,
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    isWishlisted: () => false,
    toggleWishlist: vi.fn().mockResolvedValue(true),
  }),
}));

vi.mock("../context/LanguageContext", () => ({
  useLanguage: () => ({
    language: "en",
    t: (en: string) => en,
  }),
}));

const sampleCategories: Category[] = [
  {
    id: "cat-oils",
    name: "Wood Pressed Oils",
    slug: "wood-pressed-oils",
    image: "https://example.com/oils.jpg",
    itemCount: "2",
  },
];

const sampleProducts: Product[] = [
  {
    id: "prod-sesame-oil",
    name: "Wood Pressed Sesame Oil",
    category: "Wood Pressed Oils",
    categorySlug: "wood-pressed-oils",
    brand: "Sriman",
    rating: 4.8,
    reviewCount: 12,
    description: "Pure sesame oil.",
    imageUrl: "https://example.com/sesame.jpg",
    images: ["https://example.com/sesame.jpg"],
    options: [{ unit: "ltr", unitSize: "1", mrp: 420, offerPrice: 380, stock: 10 }],
    tags: ["sesame"],
    isActive: true,
    isOffer: true,
  },
  {
    id: "prod-groundnut-oil",
    name: "Cold Pressed Groundnut Oil",
    category: "Wood Pressed Oils",
    categorySlug: "wood-pressed-oils",
    brand: "Sriman",
    rating: 4.6,
    reviewCount: 8,
    description: "Pure groundnut oil.",
    imageUrl: "https://example.com/groundnut.jpg",
    images: ["https://example.com/groundnut.jpg"],
    options: [{ unit: "ltr", unitSize: "1", mrp: 360, offerPrice: 320, stock: 15 }],
    tags: ["groundnut"],
    isActive: true,
  },
];

vi.mock("../services/productService", () => ({
  productService: {
    setCatalogMode: vi.fn(),
    getHomepageCategories: vi.fn(async () => sampleCategories),
    getCategories: vi.fn(async () => sampleCategories),
    getProducts: vi.fn(async () => sampleProducts),
    getBanners: vi.fn(async () => []),
    getAnnouncements: vi.fn(async () => []),
    getFullProductionCatalogueResult: vi.fn(async () => null),
  },
}));

describe("Product click scroll restoration", () => {
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  const originalElementScrollTo = Element.prototype.scrollTo;
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalRaf = window.requestAnimationFrame;
  const originalCancelRaf = window.cancelAnimationFrame;

  beforeEach(() => {
    window.sessionStorage.clear();
    mockShopSearch = {};
    vi.clearAllMocks();
    Object.defineProperty(window, "scrollY", { value: 0, writable: true, configurable: true });
    window.history.replaceState({ __TSR_key: "entry-initial", __TSR_index: 0 }, "", "/");
    Element.prototype.scrollTo = vi.fn();
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
      window.setTimeout(() => cb(performance.now()), 0)) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) =>
      window.clearTimeout(id)) as typeof window.cancelAnimationFrame;
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    Element.prototype.scrollTo = originalElementScrollTo;
    globalThis.ResizeObserver = originalResizeObserver;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancelRaf;
  });

  it("matches return target only for the exact route and history entry", () => {
    window.history.replaceState({ __TSR_key: "hist-home-1", __TSR_index: 1 }, "", "/");
    saveProductReturnTarget("prod-groundnut-oil");

    expect(peekProductReturnTarget()?.productId).toBe("prod-groundnut-oil");

    window.history.pushState({ __TSR_key: "hist-home-2", __TSR_index: 3 }, "", "/");
    expect(peekProductReturnTarget()).toBeNull();

    window.history.replaceState({ __TSR_key: "hist-home-1", __TSR_index: 1 }, "", "/");
    expect(consumeProductReturnTarget()?.productId).toBe("prod-groundnut-oil");
    expect(peekProductReturnTarget()).toBeNull();
  });

  it("prefers the visible product card when hidden mobile/desktop twins exist", () => {
    const hiddenCard = document.createElement("div");
    hiddenCard.setAttribute("data-product-id", "prod-twin");
    hiddenCard.style.display = "none";
    hiddenCard.getClientRects = () => ({ length: 0 }) as unknown as DOMRectList;

    const visibleCard = document.createElement("div");
    visibleCard.setAttribute("data-product-id", "prod-twin");
    visibleCard.getClientRects = () =>
      [{ top: 120, left: 20, width: 150, height: 220 }] as unknown as DOMRectList;

    document.body.appendChild(hiddenCard);
    document.body.appendChild(visibleCard);

    expect(findVisibleProductElement("prod-twin")).toBe(visibleCard);

    hiddenCard.remove();
    visibleCard.remove();
  });

  it("scrolls back to the clicked product on HomePage after returning", async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    window.history.replaceState({ __TSR_key: "hist-home-return", __TSR_index: 0 }, "", "/");
    const firstRender = render(<HomePage />);

    const groundnutLinks = await screen.findAllByRole("link", {
      name: /Cold Pressed Groundnut Oil/i,
    });
    fireEvent.click(groundnutLinks[0]!);

    expect(peekProductReturnTarget()?.productId).toBe("prod-groundnut-oil");
    firstRender.unmount();

    // Simulate returning via browser Back to the same history entry
    window.history.replaceState({ __TSR_key: "hist-home-return", __TSR_index: 0 }, "", "/");
    render(<HomePage />);

    await waitFor(() => {
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "center",
        inline: "center",
      });
    });

    const scrolledNode = scrollIntoViewMock.mock.contexts[0] as HTMLElement | undefined;
    expect(scrolledNode?.getAttribute("data-product-id")).toBe("prod-groundnut-oil");
  });

  it("does not jump to old product when entering HomePage via a new history entry", async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    window.history.replaceState({ __TSR_key: "hist-home-old", __TSR_index: 0 }, "", "/");
    saveProductReturnTarget("prod-groundnut-oil");

    // Push a brand new navigation to "/" (e.g. tapping Home in BottomNav)
    window.history.pushState({ __TSR_key: "hist-home-new", __TSR_index: 2 }, "", "/");
    render(<HomePage />);

    await screen.findAllByRole("link", { name: /Cold Pressed Groundnut Oil/i });
    await new Promise((resolve) => window.setTimeout(resolve, 25));

    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });

  it("restores ShopPage rail view and scrolls back to the clicked product", async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    window.history.replaceState({ __TSR_key: "hist-shop-return", __TSR_index: 1 }, "", "/shop");
    const firstRender = render(<ShopPage />);

    await screen.findAllByRole("link", { name: /Wood Pressed Sesame Oil/i });

    // Switch to Offer Zone in the mobile rail before clicking the offer product
    fireEvent.click(screen.getByRole("button", { name: /Offer Zone/i }));
    const offerProductLinks = await screen.findAllByRole("link", {
      name: /Wood Pressed Sesame Oil/i,
    });
    fireEvent.click(offerProductLinks[0]!);

    const saved = peekProductReturnTarget();
    expect(saved?.productId).toBe("prod-sesame-oil");
    expect(saved?.shopState?.isOfferZoneSelected).toBe(true);
    expect(saved?.shopState?.activeRailItem).toBe("offers");

    firstRender.unmount();

    // Simulate returning via Back to /shop
    window.history.replaceState({ __TSR_key: "hist-shop-return", __TSR_index: 1 }, "", "/shop");
    render(<ShopPage />);

    await waitFor(() => {
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "center",
        inline: "center",
      });
    });

    expect(screen.getByRole("button", { name: /Offer Zone/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const scrolledNode = scrollIntoViewMock.mock.contexts[0] as HTMLElement | undefined;
    expect(scrolledNode?.getAttribute("data-product-id")).toBe("prod-sesame-oil");
  });

  it("hides ShopPage search dropdown when search button is clicked", async () => {
    window.history.replaceState({ __TSR_key: "hist-shop-search", __TSR_index: 1 }, "", "/shop");
    render(<ShopPage />);

    const input = await screen.findByLabelText("Search products");
    fireEvent.change(input, { target: { value: "Sesame" } });

    expect(document.getElementById("shop-product-search-results")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Search the shop" }));

    expect(document.getElementById("shop-product-search-results")).not.toBeInTheDocument();
  });

  it("hides HomePage search dropdown when search button is clicked", async () => {
    window.history.replaceState({ __TSR_key: "hist-home-search", __TSR_index: 0 }, "", "/");
    render(<HomePage />);

    const input = await screen.findByLabelText("Search products");
    fireEvent.change(input, { target: { value: "Sesame" } });

    const results = document.getElementById("home-product-search-results");
    expect(results).toBeInTheDocument();
    expect(screen.getByRole("option")).toHaveTextContent("Wood Pressed Sesame Oil");

    // Keep the product suggestions mounted if mobile scrolling occurs while the query is active.
    Object.defineProperty(window, "scrollY", { value: 80, writable: true, configurable: true });
    fireEvent.scroll(document);
    expect(document.getElementById("home-product-search-results")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Submit search" }));

    expect(document.getElementById("home-product-search-results")).not.toBeInTheDocument();
  });

  it("clears HomePage and ShopPage queries with the search cross", async () => {
    window.history.replaceState({ __TSR_key: "hist-home-clear", __TSR_index: 0 }, "", "/");
    const homeRender = render(<HomePage />);

    const homeInput = (await screen.findByLabelText("Search products")) as HTMLInputElement;
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    fireEvent.focus(homeInput);
    const homeClearBtn = screen.getByRole("button", { name: "Clear search" });
    expect(homeClearBtn).toBeInTheDocument();

    fireEvent.change(homeInput, { target: { value: "Sesame" } });
    expect(document.getElementById("home-product-search-results")).toBeInTheDocument();

    fireEvent.click(homeClearBtn);
    expect(homeInput.value).toBe("");
    expect(document.getElementById("home-product-search-results")).not.toBeInTheDocument();

    fireEvent.blur(homeInput);
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    homeRender.unmount();

    window.history.replaceState({ __TSR_key: "hist-shop-clear", __TSR_index: 1 }, "", "/shop");
    render(<ShopPage />);

    const shopInput = (await screen.findByLabelText("Search products")) as HTMLInputElement;
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    fireEvent.focus(shopInput);
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    fireEvent.change(shopInput, { target: { value: "Sesame" } });
    expect(document.getElementById("shop-product-search-results")).toBeInTheDocument();
    expect(screen.getByLabelText("Shop by category").className).toContain("is-expanded");

    const shopClearBtn = screen.getByRole("button", { name: "Clear search" });
    const voiceSearchBtn = screen.getByRole("button", { name: "Voice search" });
    expect(
      shopClearBtn.compareDocumentPosition(voiceSearchBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(shopClearBtn);
    expect(shopInput.value).toBe("");
    expect(document.getElementById("shop-product-search-results")).not.toBeInTheDocument();
  });

  it("moves ShopPage main content to top when scrolled down and restores offset only when content reaches top end", async () => {
    window.history.replaceState({ __TSR_key: "hist-shop-offset", __TSR_index: 1 }, "", "/shop");
    render(<ShopPage />);

    const mainContent = await screen.findByTestId("shop-main-content");
    const productSection = mainContent.querySelector("section") as HTMLElement;
    expect(productSection).toBeTruthy();

    expect(mainContent.className).toContain("pt-20");

    Object.defineProperty(productSection, "scrollHeight", { value: 1200, configurable: true });
    Object.defineProperty(productSection, "clientHeight", { value: 450, configurable: true });
    Object.defineProperty(productSection, "scrollTop", { value: 220, writable: true, configurable: true });
    fireEvent.scroll(productSection);

    expect(mainContent).toHaveAttribute("data-header-hidden", "true");
    expect(mainContent.className).toContain("pt-[env(safe-area-inset-top)]");
    expect(screen.getByTestId("shop-inline-search-row").className).toContain("is-hidden");
    expect(screen.getByTestId("shop-mobile-sort-filter").className).not.toContain("is-hidden");

    // The top search bar reappears immediately on upward scrolling.
    Object.defineProperty(productSection, "scrollTop", { value: 90, writable: true, configurable: true });
    fireEvent.scroll(productSection);
    expect(mainContent).toHaveAttribute("data-header-hidden", "false");
    expect(mainContent.className).toContain("pt-20");
    expect(screen.getByTestId("shop-inline-search-row").className).not.toContain("is-hidden");

    // Downward scrolling hides it again without requiring the user to reach the top.
    Object.defineProperty(productSection, "scrollTop", { value: 150, writable: true, configurable: true });
    fireEvent.scroll(productSection);
    expect(mainContent).toHaveAttribute("data-header-hidden", "true");
    expect(mainContent.className).toContain("pt-[env(safe-area-inset-top)]");
    expect(screen.getByTestId("shop-inline-search-row").className).toContain("is-hidden");

    // Reaching the top also keeps the search bar visible.
    Object.defineProperty(productSection, "scrollTop", { value: 0, writable: true, configurable: true });
    fireEvent.scroll(productSection);
    expect(mainContent).toHaveAttribute("data-header-hidden", "false");
    expect(mainContent.className).toContain("pt-20");
    expect(screen.getByTestId("shop-inline-search-row").className).not.toContain("is-hidden");
  });

  it("shows the category sidebar on entry and collapses it after user product-list scrolling", async () => {
    window.history.replaceState({ __TSR_key: "hist-shop-rail-hide", __TSR_index: 1 }, "", "/shop");
    render(<ShopPage />);

    const railAside = screen.getByLabelText("Shop by category");
    expect(railAside.className).toContain("is-expanded");

    const allItemsBtn = railAside.querySelector('[data-shop-rail-item="all"]') as HTMLElement;
    expect(allItemsBtn).toHaveAttribute("aria-pressed", "true");

    const mainContent = screen.getByTestId("shop-main-content");
    const productSection = mainContent.querySelector("section") as HTMLElement;
    Object.defineProperty(productSection, "scrollHeight", { value: 1200, configurable: true });
    Object.defineProperty(productSection, "clientHeight", { value: 450, configurable: true });
    Object.defineProperty(productSection, "scrollTop", { value: 140, writable: true, configurable: true });

    // Programmatic position changes alone must not hide the rail.
    fireEvent.scroll(productSection);
    expect(railAside.className).toContain("is-expanded");

    // A user wheel/scroll gesture hides it with the animated collapsed state.
    fireEvent.wheel(productSection);
    fireEvent.scroll(productSection);

    expect(railAside.className).toContain("is-collapsed");
    expect(screen.getByRole("button", { name: "Open category menu" })).toBeInTheDocument();

    // Clicking the reopen arrow while scrolled down keeps the sidebar open even if layout reflow adjusts scrollTop slightly
    fireEvent.click(screen.getByRole("button", { name: "Open category menu" }));
    expect(railAside.className).toContain("is-expanded");
    Object.defineProperty(productSection, "scrollTop", { value: 132, writable: true, configurable: true });
    fireEvent.wheel(productSection);
    Object.defineProperty(productSection, "scrollTop", { value: 100, writable: true, configurable: true });
    fireEvent.scroll(productSection);
    // Upward scroll while already open should not trigger another open cycle.
    expect(railAside.className).toContain("is-expanded");

    // Subsequent user scroll collapses the sidebar again cleanly
    fireEvent.touchMove(productSection);
    Object.defineProperty(productSection, "scrollTop", { value: 210, writable: true, configurable: true });
    fireEvent.scroll(productSection);
    expect(railAside.className).toContain("is-collapsed");

    // Selecting a specific category does not collapse it until the user scrolls.
    fireEvent.click(screen.getByRole("button", { name: "Open category menu" }));
    await screen.findByText("Wood Pressed Oils");
    const woodOilsBtn = railAside.querySelector('[data-shop-rail-item="wood-pressed-oils"]') as HTMLElement;
    fireEvent.click(woodOilsBtn);

    expect(railAside.className).toContain("is-expanded");
    Object.defineProperty(productSection, "scrollTop", { value: 260, writable: true, configurable: true });
    fireEvent.wheel(productSection);
    fireEvent.scroll(productSection);

    expect(railAside.className).toContain("is-expanded");
  });
});
