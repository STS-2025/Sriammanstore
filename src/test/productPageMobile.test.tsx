import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { sortProductOptions, getNormalizedPackSize } from "../lib/productUtils";
import { ProductImageZoomModal } from "../components/product/ProductImageZoomModal";
import { Route as __ProductDetailsPageRoute } from "../routes/product";
const ProductDetailsPage = (__ProductDetailsPageRoute as any).options?.component ?? (__ProductDetailsPageRoute as any).component;
import type { Product } from "../types";

const mockNavigate = vi.fn();
let mockPathname = "/product";
let mockSearch: { id?: string; ref?: string } = { id: "prod-multi-pack" };
let mockCartCount = 3;

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => opts,
  useSearch: () => mockSearch,
  useNavigate: () => mockNavigate,
  useRouterState: () => ({ location: { pathname: mockPathname } }),
  Link: ({ children, to, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} {...props}>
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

vi.mock("../hooks/useCartFlyAnimation", () => ({
  useCartFlyAnimation: () => false,
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    isLoading: false,
  }),
}));

const mockAddToCart = vi.fn().mockResolvedValue(undefined);
vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    cartCount: mockCartCount,
    cartSubtotal: 420,
    addToCart: mockAddToCart,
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

const sampleMultiPackProduct: Product = {
  id: "prod-multi-pack",
  name: "Traditional Javvarisi",
  category: "Staples & Grains",
  categorySlug: "staples-grains",
  brand: "Sriman",
  rating: 0,
  reviewCount: 0,
  description:
    "Javvarisi listed for idli/dosa preparation; confirm the exact product type and usage from the supplier or pack.",
  imageUrl: "https://example.com/front.jpg",
  images: ["https://example.com/front.jpg", "https://example.com/back.jpg"],
  options: [
    { unit: "kg", unitSize: "1", mrp: 140, offerPrice: 130, stock: 10 },
    { unit: "g", unitSize: "250", mrp: 45, offerPrice: 38, stock: 15 },
    { unit: "gm", unitSize: "500", mrp: 80, offerPrice: 70, stock: 12 },
  ],
  tags: ["javvarisi"],
  isActive: true,
};

let mockProduct: Product = sampleMultiPackProduct;

vi.mock("../services/productService", () => ({
  productService: {
    getProductById: vi.fn(async () => mockProduct),
    getProducts: vi.fn(async () => [mockProduct]),
  },
}));

describe("Pack size ordering and pricing utilities", () => {
  it("normalizes weight and volume units into comparable values", () => {
    expect(getNormalizedPackSize("250", "g")).toBe(250);
    expect(getNormalizedPackSize("500", "gm")).toBe(500);
    expect(getNormalizedPackSize("1", "kg")).toBe(1000);
    expect(getNormalizedPackSize("250", "ml")).toBe(250);
    expect(getNormalizedPackSize("1", "ltr")).toBe(1000);
  });

  it("sorts product options in ascending pack-size order while preserving original indexes", () => {
    const sorted = sortProductOptions(sampleMultiPackProduct.options);
    expect(sorted.map((entry) => `${entry.option.unitSize} ${entry.option.unit}`)).toEqual([
      "250 g",
      "500 gm",
      "1 kg",
    ]);
    expect(sorted.map((entry) => entry.originalIndex)).toEqual([1, 2, 0]);
  });
});

describe("ProductImageZoomModal panning and swiping", () => {
  it("supports zooming and 2D panning across the image", () => {
    const onChangeIndex = vi.fn();
    const onClose = vi.fn();

    render(
      <ProductImageZoomModal
        isOpen={true}
        images={["https://example.com/front.jpg", "https://example.com/back.jpg"]}
        activeIndex={0}
        productName="Traditional Javvarisi"
        onChangeIndex={onChangeIndex}
        onClose={onClose}
      />,
    );

    const zoomInBtn = screen.getByRole("button", { name: "Zoom in" });
    fireEvent.click(zoomInBtn);
    expect(screen.getByText("150%")).toBeInTheDocument();

    const stage = screen.getByTestId("zoom-image-stage");
    fireEvent.mouseDown(stage, { button: 0, clientX: 200, clientY: 200 });
    fireEvent.mouseMove(stage, { clientX: 120, clientY: 140 });
    fireEvent.mouseUp(stage, { clientX: 120, clientY: 140 });

    const img = screen.getByAltText("Traditional Javvarisi");
    expect(img.style.transform).toContain("translate3d(-80px, -60px, 0)");
    expect(img.style.transform).toContain("scale(1.5)");

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(img.style.transform).toContain("translate3d(0px, 0px, 0) scale(1)");
  });

  it("switches to next/previous image on horizontal swipe in popup mode", () => {
    const onChangeIndex = vi.fn();
    render(
      <ProductImageZoomModal
        isOpen={true}
        images={["https://example.com/front.jpg", "https://example.com/back.jpg"]}
        activeIndex={0}
        productName="Traditional Javvarisi"
        onChangeIndex={onChangeIndex}
        onClose={vi.fn()}
      />,
    );

    const stage = screen.getByTestId("zoom-image-stage");
    fireEvent.touchStart(stage, { touches: [{ clientX: 260, clientY: 300 }] });
    fireEvent.touchMove(stage, { touches: [{ clientX: 160, clientY: 305 }] });
    fireEvent.touchEnd(stage, {
      touches: [],
      changedTouches: [{ clientX: 160, clientY: 305 }],
    });

    expect(onChangeIndex).toHaveBeenCalledWith(1);
  });
});

describe("ProductDetailsPage mobile layout, description toggle, pack order & BottomNav", () => {
  beforeEach(() => {
    mockPathname = "/product";
    mockSearch = { id: "prod-multi-pack" };
    mockCartCount = 3;
    mockProduct = sampleMultiPackProduct;
    vi.clearAllMocks();
  });

  it("renders half-window mobile image, expandable More description, ordered pack sizes with prices, and shows View Cart overlay on /product", async () => {
    render(<ProductDetailsPage />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Traditional Javvarisi" })).toBeInTheDocument();
    });

    // Half-window height class on mobile adjusted for the visible View Cart overlay
    const imageTrigger = screen.getByTestId("product-main-image-trigger");
    expect(imageTrigger.className).toContain("h-[calc((100dvh-11rem)/2)]");

    // Description starts collapsed with More toggle and expands to Show less
    const toggleBtn = screen.getByRole("button", { name: "More" });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggleBtn);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    // Pack sizes rendered in ascending order with prices, and smallest selected by default
    const selector = screen.getByTestId("pack-size-selector");
    const buttons = Array.from(selector.querySelectorAll("button"));
    expect(buttons.map((btn) => btn.textContent)).toEqual([
      "250 g₹38",
      "500 gm₹70",
      "1 kg₹130",
    ]);
    expect(screen.getByRole("button", { name: /Add to Cart • ₹38/i })).toBeInTheDocument();

    // Selecting 1 kg updates Add to Cart total
    fireEvent.click(buttons[2]!);
    expect(screen.getByRole("button", { name: /Add to Cart • ₹130/i })).toBeInTheDocument();

    // Clicking main image opens zoom modal
    fireEvent.click(imageTrigger);
    expect(
      await screen.findByRole("dialog", { name: "Traditional Javvarisi image viewer" }),
    ).toBeInTheDocument();

    // BottomNav shows the floating View Cart overlay on /product when cart has items
    expect(screen.getByRole("link", { name: /View Cart/i })).toBeInTheDocument();
  });

  it("uses full half-window height on /product when cart is empty", async () => {
    mockCartCount = 0;
    render(<ProductDetailsPage />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Traditional Javvarisi" })).toBeInTheDocument();
    });

    expect(screen.getByTestId("product-main-image-trigger").className).toContain(
      "h-[calc((100dvh-8.75rem)/2)]",
    );
    expect(screen.queryByRole("link", { name: /View Cart/i })).not.toBeInTheDocument();
  });

  it("shows Nutrition Facts when productType is Veg or Non-Veg", async () => {
    mockProduct = { ...sampleMultiPackProduct, productType: "veg" };
    const { rerender } = render(<ProductDetailsPage />);

    const vegAccordion = await screen.findByRole("button", {
      name: /Product Specifications & Nutrition/i,
    });
    expect(vegAccordion).toBeInTheDocument();
    fireEvent.click(vegAccordion);
    expect(screen.getByText("Nutrition Facts")).toBeInTheDocument();

    mockProduct = { ...sampleMultiPackProduct, id: "prod-non-veg", productType: "non-veg" };
    mockSearch = { id: "prod-non-veg" };
    rerender(<ProductDetailsPage />);

    const nonVegAccordion = await screen.findByRole("button", {
      name: /Product Specifications & Nutrition/i,
    });
    expect(nonVegAccordion).toBeInTheDocument();
    expect(screen.getByText("Nutrition Facts")).toBeInTheDocument();
  });

  it("hides Nutrition Facts when productType is not Veg or Non-Veg", async () => {
    const { productType: _omitted, ...withoutProductType } = sampleMultiPackProduct;
    mockProduct = withoutProductType;
    render(<ProductDetailsPage />);

    const specsAccordion = await screen.findByRole("button", {
      name: /Product Specifications/i,
    });
    expect(specsAccordion).toBeInTheDocument();
    expect(specsAccordion).not.toHaveTextContent(/Nutrition/i);
    expect(
      screen.queryByRole("button", { name: /Product Specifications & Nutrition/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(specsAccordion);
    expect(screen.queryByText("Nutrition Facts")).not.toBeInTheDocument();
    expect(screen.getByText("Product Details")).toBeInTheDocument();
  });
});
