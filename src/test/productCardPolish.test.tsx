import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProductCard } from "../components/product/ProductCard";
import {
  normalizedProductionProductFixtures,
  CHICKEN_MASALA_NEUTRAL_PLACEHOLDER,
  TURMERIC_POWDER_FIXTURE_IMAGE,
} from "../fixtures/productionProductFixtures";
import { buildCartKey } from "../lib/productUtils";
import { normalizeLegacyProduct } from "../services/legacySchemaMapper";
import type { Product } from "../types";

const cartMock = vi.hoisted(() => {
  const quantities = new Map<string, number>();
  return {
    quantities,
    addToCart: vi.fn(),
    updateQty: vi.fn(),
    getItemQuantity: vi.fn((key: string) => quantities.get(key) ?? 0),
  };
});

// Mock router Link to simple anchor
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search, className, ...props }: any) => (
    <a href={to} className={className} data-testid="router-link" {...props}>
      {children}
    </a>
  ),
}));

// Mock Contexts
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    addToCart: cartMock.addToCart,
    updateQty: cartMock.updateQty,
    getItemQuantity: cartMock.getItemQuantity,
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    isWishlisted: vi.fn(() => false),
    toggleWishlist: vi.fn(),
  }),
}));

vi.mock("../context/LanguageContext", () => ({
  useLanguage: () => ({
    t: (en: string, _ta?: string) => en,
  }),
}));

// Verified mock product with genuine ratings
const verifiedMockProduct: Product = {
  id: "prod_groundnut_oil",
  name: "Heritage Wood Churned Mara Chekku Groundnut Oil",
  tamilName: "மரச்செக்கு கடலை எண்ணெய்",
  category: "Cold Pressed Oils",
  categorySlug: "cold-pressed-oils",
  brand: "Sriman Organics",
  rating: 4.9,
  reviewCount: 1842,
  description: "Wood churned groundnut oil extracted using traditional methods.",
  imageUrl: "https://lh3.googleusercontent.com/test-groundnut.jpg",
  images: ["https://lh3.googleusercontent.com/test-groundnut.jpg"],
  tags: ["Wood Churned", "Pure Organic", "Bestseller"],
  isActive: true,
  options: [
    { unit: "L", unitSize: "1", mrp: 299, offerPrice: 245, stock: 50 },
    { unit: "L", unitSize: "5", mrp: 1420, offerPrice: 1150, stock: 10 },
  ],
};

describe("ProductCard Polish & Production-Compatible Rendering", () => {
  const turmericFixture = normalizedProductionProductFixtures.find(
    (p) => p.id === "prod-mumqpksq"
  )!;
  const chickenMasalaFixture = normalizedProductionProductFixtures.find(
    (p) => p.id === "prod-munn8cp3"
  )!;

  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    vi.clearAllMocks();
    cartMock.quantities.clear();
    cartMock.addToCart.mockResolvedValue(undefined);
    cartMock.updateQty.mockResolvedValue(undefined);
    cartMock.getItemQuantity.mockImplementation((key: string) => cartMock.quantities.get(key) ?? 0);
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  // ==========================================================================
  // SUITE 1: Rating Display Invariants (Default 4.5 / Live Firestore Ratings)
  // ==========================================================================
  describe("1. Rating Display Invariants", () => {
    it("replaces the brand name with the default star rating for Sakthi Turmeric Powder when Firestore rating is 0", () => {
      expect(turmericFixture.rating).toBe(0);
      expect(turmericFixture.reviewCount).toBe(0);

      render(<ProductCard product={turmericFixture} />);

      const ratingRow = screen.getByTestId("product-rating-row");
      expect(ratingRow).toBeInTheDocument();
      expect(ratingRow).toHaveTextContent("4.5");
      expect(screen.queryByText(turmericFixture.brand)).toBeNull();
      expect(screen.queryByText("0")).toBeNull();
    });

    it("replaces the brand name with the default star rating for Sakthi Chicken Masala when Firestore rating is 0", () => {
      expect(chickenMasalaFixture.rating).toBe(0);
      expect(chickenMasalaFixture.reviewCount).toBe(0);

      render(<ProductCard product={chickenMasalaFixture} />);

      const ratingRow = screen.getByTestId("product-rating-row");
      expect(ratingRow).toBeInTheDocument();
      expect(ratingRow).toHaveTextContent("4.5");
      expect(screen.queryByText(chickenMasalaFixture.brand)).toBeNull();
    });

    it("shows the Firestore rating without fake review count when rating is positive and reviewCount is 0", () => {
      const partialProduct: Product = {
        ...turmericFixture,
        rating: 4.3,
        reviewCount: 0,
      };

      render(<ProductCard product={partialProduct} />);

      const ratingRow = screen.getByTestId("product-rating-row");
      expect(ratingRow).toHaveTextContent("4.3");
      expect(ratingRow).not.toHaveTextContent("(0)");
    });

    it("shows default star rating when rating is 0, undefined, null, NaN, or negative", () => {
      const edgeCases: Partial<Product>[] = [
        { rating: 0, reviewCount: 15 },
        { rating: undefined as any, reviewCount: undefined as any },
        { rating: null as any, reviewCount: null as any },
        { rating: Number.NaN, reviewCount: 10 },
        { rating: -1, reviewCount: 10 },
        { rating: 0, reviewCount: 0 },
      ];

      for (const edge of edgeCases) {
        const edgeProduct: Product = {
          ...turmericFixture,
          ...edge,
        };
        const { getByTestId, unmount } = render(
          <ProductCard product={edgeProduct} />
        );
        expect(getByTestId("product-rating-row")).toHaveTextContent("4.5");
        unmount();
      }
    });

    it("renders genuine star rating and review count when both rating > 0 and reviewCount > 0", () => {
      const { getByTestId, getByText } = render(
        <ProductCard product={verifiedMockProduct} />
      );

      const ratingRow = getByTestId("product-rating-row");
      expect(ratingRow).toBeInTheDocument();
      expect(getByText("4.9")).toBeInTheDocument();
      expect(getByText("(1842)")).toBeInTheDocument();
      expect(screen.queryByText(verifiedMockProduct.brand)).toBeNull();
    });

    it("displays only the current pack size beside rating and shows variant count above Add to Cart when multiple variants exist", () => {
      const taggedMultiVariant: Product = {
        ...verifiedMockProduct,
        isNew: true,
        isBestSeller: true,
        isFeatured: true,
        isOffer: true,
        options: [
          { unit: "ml", unitSize: "250", mrp: 160, offerPrice: 135, stock: 20 },
          { unit: "L", unitSize: "1", mrp: 299, offerPrice: 245, stock: 50 },
          { unit: "L", unitSize: "5", mrp: 1420, offerPrice: 1150, stock: 10 },
        ],
      };

      const { container } = render(<ProductCard product={taggedMultiVariant} />);

      expect(container.querySelector(".product-tag-scroller")).toBeNull();
      const ratingRow = screen.getByTestId("product-rating-row");
      const packSize = screen.getByTestId("product-pack-size");
      expect(packSize).toHaveTextContent("250ml");
      expect(packSize.parentElement).toBe(ratingRow.parentElement);

      const variantSummary = screen.getByTestId("product-variant-summary");
      const addToCartBtn = screen.getByRole("button", { name: /add to cart/i });
      expect(variantSummary).toHaveTextContent("3 variants");
      expect(variantSummary.parentElement).toBe(addToCartBtn.parentElement);
      expect(
        variantSummary.compareDocumentPosition(addToCartBtn) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("shows the single pack size beside rating without a variant count above Add to Cart when only one option exists", () => {
      const singleVariantProduct: Product = {
        ...turmericFixture,
        isNew: true,
        options: [
          { unit: "g", unitSize: "250", mrp: 90, offerPrice: 75, stock: 30 },
        ],
      };

      const { container } = render(<ProductCard product={singleVariantProduct} />);

      expect(container.querySelector(".product-tag-scroller")).toBeNull();
      const ratingRow = screen.getByTestId("product-rating-row");
      const packSize = screen.getByTestId("product-pack-size");
      expect(packSize).toHaveTextContent("250g");
      expect(packSize.parentElement).toBe(ratingRow.parentElement);
      expect(screen.queryByTestId("product-variant-summary")).toBeNull();
    });
  });

  // ==========================================================================
  // SUITE 2: Product Image & Fallback Rendering
  // ==========================================================================
  describe("2. Product Image & Fallback Handling", () => {
    it("renders the Turmeric Powder placeholder illustration without Puliyogare photo", () => {
      render(<ProductCard product={turmericFixture} />);

      const img = screen.getByRole("img", { name: turmericFixture.name });
      expect(img).toBeInTheDocument();
      expect(img.getAttribute("src")).toBe(TURMERIC_POWDER_FIXTURE_IMAGE);
      expect(img.getAttribute("src")).not.toContain("puliyogare");
    });

    it("renders the Chicken Masala neutral placeholder image and strictly avoids Puliyogare photos", () => {
      render(<ProductCard product={chickenMasalaFixture} />);

      const img = screen.getByRole("img", { name: chickenMasalaFixture.name });
      expect(img).toBeInTheDocument();
      expect(img.getAttribute("src")).toBe(CHICKEN_MASALA_NEUTRAL_PLACEHOLDER);
      expect(img.getAttribute("src")).not.toContain("puliyogare");
    });

    it("switches to product-image-fallback container when image fails to load (onError)", () => {
      render(<ProductCard product={verifiedMockProduct} />);

      const img = screen.getByRole("img", { name: verifiedMockProduct.name });
      expect(img).toBeInTheDocument();
      expect(screen.queryByTestId("product-image-fallback")).toBeNull();

      // Trigger error event on image
      fireEvent.error(img);

      const fallback = screen.getByTestId("product-image-fallback");
      expect(fallback).toBeInTheDocument();
      expect(fallback).toHaveTextContent(verifiedMockProduct.name);
      expect(screen.queryByRole("img")).toBeNull();
    });

    it("renders product-image-fallback directly when imageUrl is empty string", () => {
      const productNoImage: Product = {
        ...turmericFixture,
        imageUrl: "",
      };

      render(<ProductCard product={productNoImage} />);

      const fallback = screen.getByTestId("product-image-fallback");
      expect(fallback).toBeInTheDocument();
      expect(fallback).toHaveTextContent(productNoImage.name);
      expect(screen.queryByRole("img")).toBeNull();
    });
  });

  // ==========================================================================
  // SUITE 3: Read-Only Preview Mode
  // ==========================================================================
  describe("3. Read-Only Preview Mode", () => {
    it("renders image without interactive Link navigation when readOnly is true", () => {
      render(<ProductCard product={turmericFixture} readOnly={true} />);

      const img = screen.getByRole("img", { name: turmericFixture.name });
      expect(img).toBeInTheDocument();

      // Parent should be a non-link div, not router-link
      const parent = img.closest("a");
      expect(parent).toBeNull();

      // Quick wishlist button should be omitted in readOnly mode
      expect(screen.queryByTitle("Save to wishlist")).toBeNull();
      expect(screen.queryByTitle("Remove from wishlist")).toBeNull();
    });

    it("renders interactive Link navigation and wishlist button in normal mode", () => {
      render(<ProductCard product={turmericFixture} readOnly={false} />);

      const links = screen.getAllByTestId("router-link");
      expect(links.length).toBeGreaterThan(0);

      // Wishlist button is present in normal mode
      expect(screen.getByTitle("Save to wishlist")).toBeInTheDocument();
    });
  });

  // ==========================================================================
  // SUITE 4: Pack Option Selection and Discount Badges
  // ==========================================================================
  describe("4. Pack Option Selection and Discount Badges", () => {
    it("displays discount badge when mrp > offerPrice", () => {
      // verifiedMockProduct: 500ml option has mrp: 299, offerPrice: 245 => 18% OFF
      render(<ProductCard product={verifiedMockProduct} />);

      // (299 - 245) / 299 = 18.06% -> 18% OFF
      expect(screen.getByText("18% OFF")).toBeInTheDocument();
    });

    it("switches options when option pill is clicked and preserves clean UI without ratings", () => {
      render(<ProductCard product={verifiedMockProduct} />);

      // Initially 1L option is selected
      expect(screen.getByText("₹245")).toBeInTheDocument();

      // Switch to 5L option
      const fiveLPill = screen.getByRole("button", { name: /5\s*L/i });
      fireEvent.click(fiveLPill);

      // Now 5L option price is shown: ₹1150
      expect(screen.getByText("₹1150")).toBeInTheDocument();
    });
  });

  // ==========================================================================
  // SUITE 5: Product dietary type overlay
  // ==========================================================================
  describe("Product dietary type overlay", () => {
    it("normalizes veg productType and renders a vegetarian symbol", () => {
      const vegProduct = normalizeLegacyProduct({
        id: "prod-veg-1",
        productName: "Turmeric Powder",
        productType: "Veg",
        unit: "g",
        unitSize: "100",
        offerPrice: 50,
        mrp: 60,
        stock: 10,
      });

      expect(vegProduct?.productType).toBe("veg");
      render(<ProductCard product={vegProduct!} />);
      expect(screen.getByTestId("product-type-symbol")).toHaveAttribute(
        "aria-label",
        "Vegetarian product"
      );
    });

    it("normalizes non-veg productType and renders a non-vegetarian symbol", () => {
      const nonVegProduct = {
        ...turmericFixture,
        id: "prod-nonveg-1",
        name: "Chicken Masala",
        productType: "non-veg" as const,
      };

      render(<ProductCard product={nonVegProduct} />);
      expect(screen.getByTestId("product-type-symbol")).toHaveAttribute(
        "aria-label",
        "Non-vegetarian product"
      );
    });
  });

  // ==========================================================================
  // SUITE 6: Variant Selection Popup on Add to Cart
  // ==========================================================================
  describe("6. Variant Selection Popup on Add to Cart", () => {
    it("opens centered 'Select your option' popup without bottom submit button and updates cart live via quantity controls", async () => {
      cartMock.addToCart.mockImplementation(async (prod: Product, optionIdx: number, qty = 1) => {
        const option = prod.options[optionIdx];
        if (!option) return;
        const key = buildCartKey(prod.id, optionIdx, option.unit, option.unitSize);
        cartMock.quantities.set(key, (cartMock.quantities.get(key) ?? 0) + qty);
      });
      cartMock.updateQty.mockImplementation(async (key: string, nextQty: number) => {
        if (nextQty <= 0) {
          cartMock.quantities.delete(key);
        } else {
          cartMock.quantities.set(key, nextQty);
        }
      });

      const { rerender } = render(<ProductCard product={verifiedMockProduct} />);

      fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));

      expect(cartMock.addToCart).not.toHaveBeenCalled();

      const backdrop = screen.getByTestId("variant-dialog-backdrop");
      expect(backdrop.className).toContain("items-center");
      expect(backdrop.className).toContain("justify-center");

      const dialog = screen.getByRole("dialog", { name: "Select your option" });
      expect(dialog).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Select your option" })).toBeInTheDocument();

      expect(screen.queryByRole("button", { name: /add to your cart/i })).toBeNull();

      expect(screen.getByTestId("variant-option-subtotal-0")).toHaveTextContent("₹0");
      expect(screen.getByTestId("variant-option-subtotal-1")).toHaveTextContent("₹0");
      expect(screen.getByTestId("variant-dialog-subtotal")).toHaveTextContent("₹0");

      // Select 5L -> immediately calls addToCart(product, 1, 1)
      fireEvent.click(screen.getByRole("button", { name: "Add 5L" }));

      await waitFor(() => {
        expect(cartMock.addToCart).toHaveBeenCalledWith(verifiedMockProduct, 1, 1);
      });
      rerender(<ProductCard product={verifiedMockProduct} />);

      expect(screen.getByTestId("variant-option-qty-1")).toHaveTextContent("1");
      expect(screen.getByTestId("variant-option-subtotal-1")).toHaveTextContent("₹1150");
      expect(screen.getByTestId("variant-dialog-subtotal")).toHaveTextContent("₹1150");

      // Increment 5L -> immediately calls updateQty(..., 2), and add 1L -> addToCart(product, 0, 1)
      fireEvent.click(screen.getByRole("button", { name: "Increase 5L quantity" }));
      fireEvent.click(screen.getByRole("button", { name: "Add 1L" }));

      await waitFor(() => {
        expect(cartMock.updateQty).toHaveBeenCalledWith(
          buildCartKey(verifiedMockProduct.id, 1, "L", "5"),
          2
        );
        expect(cartMock.addToCart).toHaveBeenCalledWith(verifiedMockProduct, 0, 1);
      });
      rerender(<ProductCard product={verifiedMockProduct} />);

      expect(screen.getByTestId("variant-option-qty-0")).toHaveTextContent("1");
      expect(screen.getByTestId("variant-option-qty-1")).toHaveTextContent("2");
      expect(screen.getByTestId("variant-option-subtotal-0")).toHaveTextContent("₹245");
      expect(screen.getByTestId("variant-option-subtotal-1")).toHaveTextContent("₹2300");
      expect(screen.getByTestId("variant-dialog-subtotal")).toHaveTextContent("₹2545");

      // Decrement 1L -> immediately deducts from main cart via updateQty(..., 0)
      fireEvent.click(screen.getByRole("button", { name: "Decrease 1L quantity" }));

      await waitFor(() => {
        expect(cartMock.updateQty).toHaveBeenCalledWith(
          buildCartKey(verifiedMockProduct.id, 0, "L", "1"),
          0
        );
      });
      rerender(<ProductCard product={verifiedMockProduct} />);

      expect(screen.getByTestId("variant-option-subtotal-0")).toHaveTextContent("₹0");
      expect(screen.getByTestId("variant-dialog-subtotal")).toHaveTextContent("₹2300");
    });

    it("closes the popup via Escape while keeping live cart changes intact", async () => {
      cartMock.addToCart.mockImplementation(async (prod: Product, optionIdx: number, qty = 1) => {
        const option = prod.options[optionIdx];
        if (!option) return;
        const key = buildCartKey(prod.id, optionIdx, option.unit, option.unitSize);
        cartMock.quantities.set(key, (cartMock.quantities.get(key) ?? 0) + qty);
      });

      const { rerender } = render(<ProductCard product={verifiedMockProduct} />);

      fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));
      fireEvent.click(screen.getByRole("button", { name: "Add 5L" }));

      await waitFor(() => {
        expect(cartMock.addToCart).toHaveBeenCalledWith(verifiedMockProduct, 1, 1);
      });
      rerender(<ProductCard product={verifiedMockProduct} />);
      expect(screen.getByTestId("variant-dialog-subtotal")).toHaveTextContent("₹1150");

      fireEvent.keyDown(window, { key: "Escape" });

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Select your option" })).toBeNull();
      });
      expect(cartMock.quantities.get(buildCartKey(verifiedMockProduct.id, 1, "L", "5"))).toBe(1);
    });

    it("adds directly to cart without opening popup when only one variant exists", async () => {
      const singleVariantProduct: Product = {
        ...turmericFixture,
        options: [
          { unit: "g", unitSize: "250", mrp: 90, offerPrice: 75, stock: 25 },
        ],
      };

      render(<ProductCard product={singleVariantProduct} />);

      fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));

      await waitFor(() => {
        expect(cartMock.addToCart).toHaveBeenCalledWith(singleVariantProduct, 0, 1);
      });
      expect(screen.queryByRole("dialog", { name: "Select your option" })).toBeNull();
    });

    it("sorts variant rows by ascending pack size while preserving original option index for cart keys", async () => {
      const unsortedProduct: Product = {
        ...verifiedMockProduct,
        id: "prod_unsorted_spices",
        name: "Sakthi Sambar Powder",
        options: [
          { unit: "g", unitSize: "50", mrp: 24, offerPrice: 20, stock: 20 },
          { unit: "kg", unitSize: "1", mrp: 350, offerPrice: 310, stock: 10 },
          { unit: "g", unitSize: "20", mrp: 16, offerPrice: 10, stock: 30 },
        ],
      };

      render(<ProductCard product={unsortedProduct} />);

      fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));

      const rows = screen.getAllByTestId(/^variant-option-row-/);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toHaveTextContent("20g");
      expect(rows[1]).toHaveTextContent("50g");
      expect(rows[2]).toHaveTextContent("1kg");

      // Selecting 20g (original index 2) immediately passes original index 2 to addToCart
      fireEvent.click(screen.getByRole("button", { name: "Add 20g" }));

      await waitFor(() => {
        expect(cartMock.addToCart).toHaveBeenCalledWith(unsortedProduct, 2, 1);
      });
    });

    it("reflects total cart count across all variants on the card and allows reopening 'Select your option' anytime", async () => {
      cartMock.addToCart.mockImplementation(async (prod: Product, optionIdx: number, qty = 1) => {
        const option = prod.options[optionIdx];
        if (!option) return;
        const key = buildCartKey(prod.id, optionIdx, option.unit, option.unitSize);
        cartMock.quantities.set(key, (cartMock.quantities.get(key) ?? 0) + qty);
      });
      cartMock.updateQty.mockImplementation(async (key: string, nextQty: number) => {
        if (nextQty <= 0) {
          cartMock.quantities.delete(key);
        } else {
          cartMock.quantities.set(key, nextQty);
        }
      });

      const key0 = buildCartKey(verifiedMockProduct.id, 0, "L", "1");
      const key1 = buildCartKey(verifiedMockProduct.id, 1, "L", "5");
      cartMock.quantities.set(key0, 1);
      cartMock.quantities.set(key1, 2);

      // Even on a fresh mount with optIndex === 0, card shows total count (3) across variants
      const { rerender } = render(<ProductCard product={verifiedMockProduct} />);
      const trigger = screen.getByTestId("variant-cart-summary-trigger");
      expect(trigger).toHaveTextContent("3");

      // Clicking total count button or '2 variants' summary opens popup pre-filled with cart quantities
      fireEvent.click(trigger);
      expect(screen.getByRole("dialog", { name: "Select your option" })).toBeInTheDocument();
      expect(screen.getByTestId("variant-option-qty-0")).toHaveTextContent("1");
      expect(screen.getByTestId("variant-option-qty-1")).toHaveTextContent("2");

      // Decrement 1L to 0 directly -> immediately calls updateQty(key0, 0)
      fireEvent.click(screen.getByRole("button", { name: "Decrease 1L quantity" }));

      await waitFor(() => {
        expect(cartMock.updateQty).toHaveBeenCalledWith(key0, 0);
      });

      rerender(<ProductCard product={verifiedMockProduct} />);
      expect(screen.getByTestId("variant-cart-summary-trigger")).toHaveTextContent("2");
    });
  });
});
