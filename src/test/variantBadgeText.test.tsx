import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { normalizeLegacyProduct } from "../services/legacySchemaMapper";
import { ProductCard } from "../components/product/ProductCard";
import type { Product } from "../types";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, className, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
  }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    items: [],
    addToCart: vi.fn(),
    updateQty: vi.fn(),
    getItemQuantity: () => 0,
  }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({
    isWishlisted: () => false,
    toggleWishlist: vi.fn(),
  }),
}));

vi.mock("../context/LanguageContext", () => ({
  useLanguage: () => ({
    language: "en",
    t: (en: string) => en,
  }),
}));

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "prod-badge-test",
    name: "Cold Pressed Groundnut Oil",
    category: "Wood Pressed Oils",
    categorySlug: "wood-pressed-oils",
    brand: "Sriman",
    rating: 4.8,
    reviewCount: 24,
    description: "Pure oil",
    imageUrl: "/oil.png",
    images: ["/oil.png"],
    options: [
      {
        unit: "ml",
        unitSize: "500",
        mrp: 190,
        offerPrice: 180,
        stock: 10,
      },
      {
        unit: "L",
        unitSize: "1",
        mrp: 400,
        offerPrice: 320,
        stock: 10,
      },
    ],
    tags: [],
    isActive: true,
    ...overrides,
  };
}

describe("Product badgeText schema, card highlight, and variant popup row", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
  });

  it("normalizes badgeText on product and individual variant options in legacySchemaMapper", () => {
    const mappedWithVariantBadge = normalizeLegacyProduct({
      id: "prod-map-1",
      name: "Gingelly Oil",
      category: "Cooking Oil",
      options: [
        { unitSize: "500", unit: "ml", mrp: 240, offerPrice: 230, stock: 5 },
        {
          unitSize: "1",
          unit: "L",
          mrp: 480,
          offerPrice: 399,
          stock: 8,
          badgeText: "Save ₹81 on 1L Pack",
        },
      ],
    });

    expect(mappedWithVariantBadge?.badgeText).toBe("Save ₹81 on 1L Pack");
    expect(mappedWithVariantBadge?.options[0]?.badgeText).toBeUndefined();
    expect(mappedWithVariantBadge?.options[1]?.badgeText).toBe("Save ₹81 on 1L Pack");

    const mappedWithRootBadge = normalizeLegacyProduct({
      id: "prod-map-2",
      name: "Rock Salt",
      category: "Grocery",
      badgeText: "Best Value 1kg",
      options: [
        { unitSize: "500", unit: "g", mrp: 45, offerPrice: 40, stock: 12 },
        { unitSize: "1", unit: "kg", mrp: 90, offerPrice: 70, stock: 15 },
      ],
    });

    expect(mappedWithRootBadge?.badgeText).toBe("Best Value 1kg");
  });

  it("renders animated badgeText in the tag slot and styles the card differently from standard cards", () => {
    const badged = makeProduct({
      id: "prod-with-badge",
      badgeText: "Save ₹80 on 1L",
      isNew: true,
    });
    const regular = makeProduct({
      id: "prod-regular",
      name: "Regular Sugar",
    });

    const { container } = render(
      <div>
        <ProductCard product={badged} />
        <ProductCard product={regular} />
      </div>,
    );

    const badgePill = screen.getByTestId("product-badge-text");
    expect(badgePill).toHaveTextContent("Save ₹80 on 1L");
    expect(badgePill.className).toContain("variant-savings-badge");

    const badgedRoot = container.querySelector('[data-product-id="prod-with-badge"]');
    const regularRoot = container.querySelector('[data-product-id="prod-regular"]');
    expect(badgedRoot).toHaveAttribute("data-has-badge-text", "true");
    expect(badgedRoot?.className).toContain("border-amber-400/75");
    expect(regularRoot).not.toHaveAttribute("data-has-badge-text");
    expect(regularRoot?.className).toContain("border-outline-variant/15");
  });

  it("displays badgeText on the specific option row in the variant popup when option-level badgeText is set", () => {
    const product = makeProduct({
      badgeText: "Save ₹80 on 1L",
      options: [
        { unit: "ml", unitSize: "500", mrp: 190, offerPrice: 180, stock: 10 },
        {
          unit: "L",
          unitSize: "1",
          mrp: 400,
          offerPrice: 320,
          stock: 10,
          badgeText: "Save ₹80 on 1L",
        },
      ],
    });

    render(<ProductCard product={product} />);
    fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));

    expect(screen.queryByTestId("variant-option-badge-0")).not.toBeInTheDocument();
    const badgeInRow = screen.getByTestId("variant-option-badge-1");
    expect(badgeInRow).toHaveTextContent("Save ₹80 on 1L");
    expect(screen.getByTestId("variant-option-row-1").className).toContain("border-amber-400/65");
  });

  it("attaches product-level badgeText to the highest-savings variant row in the popup when options lack individual badges", () => {
    const product = makeProduct({
      badgeText: "Money Saver Pack",
      options: [
        { unit: "ml", unitSize: "500", mrp: 200, offerPrice: 190, stock: 10 },
        { unit: "L", unitSize: "1", mrp: 400, offerPrice: 320, stock: 10 },
      ],
    });

    render(<ProductCard product={product} />);
    fireEvent.click(screen.getByTestId("product-variant-summary"));

    expect(screen.queryByTestId("variant-option-badge-0")).not.toBeInTheDocument();
    expect(screen.getByTestId("variant-option-badge-1")).toHaveTextContent("Money Saver Pack");
  });
});
