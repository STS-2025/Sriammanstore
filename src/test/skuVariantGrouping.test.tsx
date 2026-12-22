import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AuthProvider } from "../context/AuthContext";
import { CartProvider } from "../context/CartContext";
import { WishlistProvider } from "../context/WishlistContext";
import { LanguageProvider } from "../context/LanguageContext";
import { ProductCard } from "../components/product/ProductCard";
import { Route as __ProductDetailsPageRoute } from "../routes/product";
const ProductDetailsPage = (__ProductDetailsPageRoute as any).options?.component ?? (__ProductDetailsPageRoute as any).component;
import { parseSkuVariantGroup } from "../lib/skuVariantGrouping";
import { normalizeLegacyProductList } from "../services/legacySchemaMapper";
import { catalogDataSource } from "../services/catalogDataSource";
import { productService } from "../services/productService";
import { cartService } from "../services/cartService";
import { apiClient } from "../services/apiClient";

let mockRouteProductId = "prod-sak-sam-20";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => opts,
  useSearch: () => ({ id: mockRouteProductId }),
  useNavigate: () => vi.fn(),
  Link: ({ children, to, search, className, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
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

vi.mock("../services/reviewService", () => ({
  reviewService: {
    getReviewsForProduct: vi.fn(async () => []),
  },
}));

const rawPack20Doc = {
  id: "prod-sak-sam-20",
  name: "Sakthi Sambar Powder",
  brandName: "Sakthi",
  categoryName: "Spices & Masala Powders",
  subCategory: "Sambar & Kuzhambu",
  sku: "SAK-SAM-020",
  barcode: "8906002087198",
  unit: "20 g",
  mrp: 16,
  sellingPrice: 10,
  stock: 89,
  description: "Trial 20g pouch ideal for single-pot tiffin sambar.",
  ingredients: "Chilli, coriander, cumin, turmeric",
  benefits: "Instant single-use freshness",
  usage: "Use full 20g packet for 200g dhal.",
  shelfLife: "9 Months",
  fssaiLicense: "10012042000020",
  hsnCode: "09109100",
  gstRate: 5,
  origin: "Perundurai, Erode",
  productType: "Veg",
  rating: 4.3,
  reviewCount: 4,
  nutrition: { energy: "310 kcal", protein: "11 g" },
  imageUrls: [
    "https://cdn.example.com/sambar-20g-front.jpg",
    "https://cdn.example.com/sambar-20g-back.jpg",
  ],
};

const rawPack50Doc = {
  id: "prod-sak-sam-50",
  name: "Sakthi Sambar Powder (Family Pouch)",
  brandName: "Sakthi Masala",
  categoryName: "Spices & Masala Powders",
  subCategory: "Family Spice Packs",
  sku: "SAK-SAM-050",
  barcode: "8909027278416",
  unit: "50g Pack",
  mrp: 24,
  sellingPrice: 20,
  stock: 126,
  description: "Everyday 50g family pack with zip-fresh aroma lock.",
  ingredients: "Chilli, coriander, Bengal gram, fenugreek, curry leaf",
  benefits: "Value pack for a week of home cooking",
  usage: "Add 2 spoons per sambar preparation.",
  shelfLife: "12 Months",
  fssaiLicense: "10012042000050",
  hsnCode: "09109912",
  gstRate: 12,
  origin: "Kodumudi, Tamil Nadu",
  extraction: "Low-heat stone ground",
  productType: "Veg",
  rating: 4.8,
  reviewCount: 19,
  nutrition: { energy: "355 kcal", fiber: "14 g" },
  imageUrls: [
    "https://cdn.example.com/sambar-50g-front.jpg",
    "https://cdn.example.com/sambar-50g-back.jpg",
  ],
};

const rawPack100Doc = {
  id: "prod-sak-sam-100",
  name: "Sakthi Sambar Powder",
  brandName: "Sakthi",
  categoryName: "Spices & Masala Powders",
  sku: "SAK-SAM-100",
  barcode: "8909027278999",
  unit: "100g Pack",
  mrp: 45,
  sellingPrice: 38,
  stock: 42,
  description: "100g pantry refill box for regular south Indian kitchens.",
  shelfLife: "18 Months",
  fssaiLicense: "10012042000100",
  imageUrl: "https://cdn.example.com/sambar-100g-front.jpg",
};

const rawLooseMultiVariantDoc = {
  id: "prod-loose-dal",
  name: "Toor Dal (Loose)",
  categoryName: "Grains & Staples",
  variants: [
    { name: "500g", unit: "g", weight: 500, sellingPrice: 80, mrp: 90, stock: 25 },
    { name: "1kg", unit: "kg", weight: 1, sellingPrice: 155, mrp: 175, stock: 12 },
  ],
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

describe("SKU-prefix variant grouping and per-variant imagery", () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    localStorage.clear();
    mockRouteProductId = "prod-sak-sam-20";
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
    catalogDataSource.resetMode();
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
  });

  it("parses SKU pack prefixes like SAK-SAM-020 cleanly while ignoring generic numeric/batch SKUs", () => {
    expect(parseSkuVariantGroup("SAK-SAM-020")).toEqual({
      groupKey: "SAK-SAM",
      normalizedSku: "SAK-SAM-020",
    });
    expect(parseSkuVariantGroup("sak-sam-50g")).toEqual({
      groupKey: "SAK-SAM",
      normalizedSku: "SAK-SAM-50G",
    });
    expect(parseSkuVariantGroup("SAK-SAM-1KG")).toEqual({
      groupKey: "SAK-SAM",
      normalizedSku: "SAK-SAM-1KG",
    });
    expect(parseSkuVariantGroup("SKU-4659")).toBeNull();
    expect(parseSkuVariantGroup("SKU-4660")).toBeNull();
    expect(parseSkuVariantGroup("SAK-50g-6934")).toBeNull();
  });

  it("combines separate matching SKU docs into sorted variants with per-pack images while keeping loose variants untouched", () => {
    const products = normalizeLegacyProductList([
      rawPack50Doc,
      rawLooseMultiVariantDoc,
      rawPack100Doc,
      rawPack20Doc,
    ]);

    expect(products).toHaveLength(2);

    const sambar = products.find((p) => p.id === "prod-sak-sam-20")!;
    expect(sambar).toBeDefined();
    expect(sambar.id).toBe("prod-sak-sam-20");
    expect(sambar.options).toHaveLength(3);
    expect(sambar.options.map((o) => `${o.unitSize}${o.unit}`)).toEqual(["20g", "50g", "100g"]);
    expect(sambar.options[0]?.imageUrl).toBe("https://cdn.example.com/sambar-20g-front.jpg");
    expect(sambar.options[1]?.imageUrl).toBe("https://cdn.example.com/sambar-50g-front.jpg");
    expect(sambar.options[1]?.images).toEqual([
      "https://cdn.example.com/sambar-50g-front.jpg",
      "https://cdn.example.com/sambar-50g-back.jpg",
    ]);
    expect(sambar.options[2]?.imageUrl).toBe("https://cdn.example.com/sambar-100g-front.jpg");
    expect(sambar.options.map((o) => o.sourceProductId)).toEqual([
      "prod-sak-sam-20",
      "prod-sak-sam-50",
      "prod-sak-sam-100",
    ]);

    // Strict POS field stripping remains enforced
    expect((sambar as unknown as Record<string, unknown>)["sku"]).toBeUndefined();
    expect((sambar as unknown as Record<string, unknown>)["barcode"]).toBeUndefined();
    for (const opt of sambar.options) {
      expect((opt as unknown as Record<string, unknown>)["sku"]).toBeUndefined();
      expect((opt as unknown as Record<string, unknown>)["barcode"]).toBeUndefined();
    }

    const toorDal = products.find((p) => p.id === "prod-loose-dal")!;
    expect(toorDal.options).toHaveLength(2);
    expect(toorDal.options.map((o) => `${o.unitSize}${o.unit}`)).toEqual(["500g", "1kg"]);
  });

  it("resolves live stock, sibling barcodes, and pack-specific images through CatalogDataSource and CartService", async () => {
    const rawById = new Map<string, any>([
      [rawPack20Doc.id, { ...rawPack20Doc }],
      [rawPack50Doc.id, { ...rawPack50Doc }],
      [rawPack100Doc.id, { ...rawPack100Doc }],
    ]);

    vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url === "/products") {
        return [{ ...rawPack50Doc }, { ...rawPack20Doc }, { ...rawPack100Doc }];
      }
      const id = decodeURIComponent(url.replace(/^\/products\//, ""));
      return rawById.get(id) ? { ...rawById.get(id) } : null;
    });

    const catalog = await productService.getProducts();
    expect(catalog).toHaveLength(1);
    const combined = catalog[0]!;

    // Update stock on 50g pack and verify forceRefresh fetches fresh sibling stock
    rawById.set("prod-sak-sam-50", { ...rawPack50Doc, stock: 7 });
    const liveRefreshed = await productService.getProductById(combined.id, { forceRefresh: true });
    expect(liveRefreshed?.options[1]?.stock).toBe(7);

    // Clicking or deep-linking by a sibling member ID resolves the combined product too
    const viaMemberId = await productService.getProductById("prod-sak-sam-50");
    expect(viaMemberId?.options).toHaveLength(3);

    // Barcode lookup maps option index -> backing SKU member document barcode
    await expect(productService.getProductBarcodeById(combined.id, 0)).resolves.toBe("8906002087198");
    await expect(productService.getProductBarcodeById(combined.id, 1)).resolves.toBe("8909027278416");
    await expect(productService.getProductBarcodeById(combined.id, 2)).resolves.toBe("8909027278999");

    // Cart item captures the 50g pack image rather than the 20g default image
    const addedItem = await cartService.addToCart(liveRefreshed!, 1, 1);
    expect(addedItem.image).toBe("https://cdn.example.com/sambar-50g-front.jpg");
  });

  it("switches ProductCard and ProductDetailsPage imagery when changing pack sizes", async () => {
    const [combined] = normalizeLegacyProductList([rawPack50Doc, rawPack20Doc, rawPack100Doc]);
    expect(combined).toBeDefined();

    vi.spyOn(productService, "getProductById").mockResolvedValue(combined!);
    vi.spyOn(productService, "getProducts").mockResolvedValue([combined!]);

    const cardRender = renderWithProviders(<ProductCard product={combined!} />);

    const getCardMainImg = () =>
      screen.getByRole("img", { name: "Sakthi Sambar Powder" }) as HTMLImageElement;

    expect(getCardMainImg().src).toContain("sambar-20g-front.jpg");

    fireEvent.click(screen.getByRole("button", { name: /3 variants available/i }));

    // Selecting 50g row updates card thumbnail to 50g packet image
    fireEvent.click(screen.getByTestId("variant-option-row-1").querySelector("button")!);
    expect(getCardMainImg().src).toContain("sambar-50g-front.jpg");

    cardRender.unmount();

    renderWithProviders(<ProductDetailsPage />);

    const detailImg = await screen.findByRole("img", { name: "Sakthi Sambar Powder" });
    expect((detailImg as HTMLImageElement).src).toContain("sambar-20g-front.jpg");

    fireEvent.click(screen.getByRole("button", { name: /50 g/i }));
    await waitFor(() => {
      const updatedImg = screen.getByRole("img", {
        name: "Sakthi Sambar Powder (Family Pouch)",
      }) as HTMLImageElement;
      expect(updatedImg.src).toContain("sambar-50g-front.jpg");
    });

    fireEvent.click(screen.getByRole("button", { name: /100 g/i }));
    await waitFor(() => {
      const updatedImg = screen.getByRole("img", { name: "Sakthi Sambar Powder" }) as HTMLImageElement;
      expect(updatedImg.src).toContain("sambar-100g-front.jpg");
    });
  });

  it("switches ProductDetailsPage descriptions, specifications, nutrition, and badges per selected pack size", async () => {
    const [combined] = normalizeLegacyProductList([rawPack50Doc, rawPack20Doc, rawPack100Doc]);
    expect(combined).toBeDefined();

    vi.spyOn(productService, "getProductById").mockResolvedValue(combined!);
    vi.spyOn(productService, "getProducts").mockResolvedValue([combined!]);

    renderWithProviders(<ProductDetailsPage />);

    // Initial 20g pack shows 20g description, details, specs & nutrition
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Sakthi Sambar Powder" })).toBeInTheDocument();
    });
    expect(screen.getAllByText("Trial 20g pouch ideal for single-pot tiffin sambar.").length).toBeGreaterThan(0);

    const specsCard = screen.getByTestId("product-specifications-details");
    expect(specsCard).toHaveTextContent("9 Months");
    expect(specsCard).toHaveTextContent("10012042000020");
    expect(specsCard).toHaveTextContent("09109100");
    expect(specsCard).toHaveTextContent("5%");
    expect(specsCard).toHaveTextContent("Chilli, coriander, cumin, turmeric");
    expect(specsCard).toHaveTextContent("Instant single-use freshness");
    expect(specsCard).toHaveTextContent("Use full 20g packet for 200g dhal.");
    expect(specsCard).toHaveTextContent("Perundurai, Erode");
    expect(screen.getByTestId("product-specifications-nutrition")).toHaveTextContent("310 kcal");

    // Switch to 50g pack: switches title, brand, description, rating, specs & nutrition
    fireEvent.click(screen.getByRole("button", { name: /50 g/i }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Sakthi Sambar Powder (Family Pouch)" }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getAllByText("Everyday 50g family pack with zip-fresh aroma lock.").length,
    ).toBeGreaterThan(0);
    expect(screen.getByTestId("product-details-rating")).toHaveTextContent("4.8");
    expect(screen.getByTestId("product-details-rating")).toHaveTextContent("19 Verified Ratings");
    expect(specsCard).toHaveTextContent("Sakthi Masala");
    expect(specsCard).toHaveTextContent("Family Spice Packs");
    expect(specsCard).toHaveTextContent("12 Months");
    expect(specsCard).toHaveTextContent("10012042000050");
    expect(specsCard).toHaveTextContent("09109912");
    expect(specsCard).toHaveTextContent("12%");
    expect(specsCard).toHaveTextContent("Low-heat stone ground");
    expect(specsCard).toHaveTextContent("Chilli, coriander, Bengal gram, fenugreek, curry leaf");
    expect(screen.getByTestId("product-specifications-nutrition")).toHaveTextContent("355 kcal");
    expect(screen.getByTestId("product-specifications-nutrition")).toHaveTextContent("14 g");

    // Switch to 100g pack (no productType/nutrition/ingredients in raw doc): clears stale 50g specs
    fireEvent.click(screen.getByRole("button", { name: /100 g/i }));
    await waitFor(() => {
      expect(
        screen.getAllByText("100g pantry refill box for regular south Indian kitchens.").length,
      ).toBeGreaterThan(0);
    });
    expect(specsCard).toHaveTextContent("18 Months");
    expect(specsCard).toHaveTextContent("10012042000100");
    expect(specsCard).not.toHaveTextContent("Low-heat stone ground");
    expect(screen.queryByTestId("product-specifications-nutrition")).not.toBeInTheDocument();
  });

  it("supports variant-specific descriptions and specifications on inline loose variants[]", async () => {
    const looseWithVariantSpecs = {
      id: "prod-loose-oil",
      productName: "Wood Pressed Groundnut Oil",
      brandName: "Sriman",
      categoryName: "Cold Pressed Oils",
      description: "Pure traditional wood-pressed oil.",
      fssaiLicense: "10012042000777",
      productType: "Veg",
      variants: [
        {
          name: "500ml Bottle",
          unit: "ml",
          weight: 500,
          sellingPrice: 170,
          mrp: 195,
          stock: 15,
          description: "500ml PET bottle for small households.",
          shelfLife: "6 Months",
        },
        {
          name: "1L Tin",
          unit: "L",
          weight: 1,
          sellingPrice: 325,
          mrp: 375,
          stock: 8,
          description: "1 Litre airtight metal tin for longer kitchen storage.",
          shelfLife: "9 Months",
          fssaiLicense: "10012042000999",
        },
      ],
    };

    const [mapped] = normalizeLegacyProductList([looseWithVariantSpecs]);
    expect(mapped).toBeDefined();
    mockRouteProductId = "prod-loose-oil";
    vi.spyOn(productService, "getProductById").mockResolvedValue(mapped!);
    vi.spyOn(productService, "getProducts").mockResolvedValue([mapped!]);

    renderWithProviders(<ProductDetailsPage />);

    await waitFor(() => {
      expect(
        screen.getAllByText("500ml PET bottle for small households.").length,
      ).toBeGreaterThan(0);
    });
    const specsCard = screen.getByTestId("product-specifications-details");
    expect(specsCard).toHaveTextContent("6 Months");
    expect(specsCard).toHaveTextContent("10012042000777");

    fireEvent.click(screen.getByRole("button", { name: /1 L/i }));
    await waitFor(() => {
      expect(
        screen.getAllByText("1 Litre airtight metal tin for longer kitchen storage.").length,
      ).toBeGreaterThan(0);
    });
    expect(specsCard).toHaveTextContent("9 Months");
    expect(specsCard).toHaveTextContent("10012042000999");
  });
});
