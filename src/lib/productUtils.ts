import type { Product, ProductNutrition, ProductOption } from "../types";

/**
 * Builds the canonical cart item key verified from the production codebase:
 * `${productId}__opt${optionIndex}__${unit}__${unitSize}`
 */
export function buildCartKey(
  productId: string,
  optionIndex: number,
  unit: string,
  unitSize: string
): string {
  return `${productId}__opt${optionIndex}__${unit}__${unitSize}`;
}

export function parseCartKey(cartKey: string): {
  productId: string;
  optionIndex: number;
  unit: string;
  unitSize: string;
} | null {
  const [productId, rawOption, unit, unitSize] = cartKey.split("__");
  if (
    productId === undefined ||
    rawOption === undefined ||
    unit === undefined ||
    unitSize === undefined
  ) {
    return null;
  }
  const optionIndex = parseInt(rawOption.replace("opt", ""), 10) || 0;
  return { productId, optionIndex, unit, unitSize };
}

function parsePackNumericValue(unitSize: string): number {
  const trimmed = (unitSize || "").trim();
  if (!trimmed) return 0;
  const fractionMatch = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (fractionMatch && fractionMatch[1] && fractionMatch[2]) {
    const num = Number.parseFloat(fractionMatch[1]);
    const den = Number.parseFloat(fractionMatch[2]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return num / den;
    }
  }
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Converts a pack size + unit into a comparable scalar within its unit family.
 * Weight normalizes to grams; volume normalizes to milliliters.
 */
export function getNormalizedPackSize(unitSize: string, unit: string): number {
  const size = parsePackNumericValue(unitSize);
  const normalizedUnit = (unit || "").trim().toLowerCase();
  if (["mg", "milligram", "milligrams"].includes(normalizedUnit)) return size * 0.001;
  if (["g", "gm", "gms", "gram", "grams"].includes(normalizedUnit)) return size;
  if (["kg", "kgs", "kilo", "kilogram", "kilograms"].includes(normalizedUnit)) return size * 1000;
  if (["ml", "mls", "milliliter", "milliliters", "millilitre", "millilitres"].includes(normalizedUnit)) return size;
  if (["l", "ltr", "ltrs", "liter", "liters", "litre", "litres"].includes(normalizedUnit)) return size * 1000;
  return size;
}

function getUnitFamilyRank(unit: string): number {
  const normalizedUnit = (unit || "").trim().toLowerCase();
  if (["mg", "milligram", "milligrams", "g", "gm", "gms", "gram", "grams", "kg", "kgs", "kilo", "kilogram", "kilograms"].includes(normalizedUnit)) {
    return 0;
  }
  if (["ml", "mls", "milliliter", "milliliters", "millilitre", "millilitres", "l", "ltr", "ltrs", "liter", "liters", "litre", "litres"].includes(normalizedUnit)) {
    return 1;
  }
  if (["pc", "pcs", "piece", "pieces", "pack", "packs", "packet", "packets", "unit", "units"].includes(normalizedUnit)) {
    return 2;
  }
  return 3;
}

export interface SortedProductOption {
  option: ProductOption;
  originalIndex: number;
}

/**
 * Sorts product pack options in ascending pack-size order (and price as tie-breaker)
 * while preserving each option's original index for cart/wishlist keying.
 */
export function sortProductOptions(options: readonly ProductOption[]): SortedProductOption[] {
  return options
    .map((option, originalIndex) => ({ option, originalIndex }))
    .sort((a, b) => {
      const familyDiff = getUnitFamilyRank(a.option.unit) - getUnitFamilyRank(b.option.unit);
      if (familyDiff !== 0) return familyDiff;

      const sizeDiff =
        getNormalizedPackSize(a.option.unitSize, a.option.unit) -
        getNormalizedPackSize(b.option.unitSize, b.option.unit);
      if (sizeDiff !== 0) return sizeDiff;

      const priceDiff = a.option.offerPrice - b.option.offerPrice;
      if (priceDiff !== 0) return priceDiff;

      return a.originalIndex - b.originalIndex;
    });
}

export interface ResolvedOptionDisplayDetails {
  name: string;
  tamilName?: string | undefined;
  brand: string;
  category: string;
  categorySlug: string;
  subCategory?: string | undefined;
  description: string;
  rating: number;
  reviewCount: number;
  origin?: string | undefined;
  extraction?: string | undefined;
  nutrition?: ProductNutrition | undefined;
  ingredients?: string | undefined;
  benefits?: string | undefined;
  usage?: string | undefined;
  shelfLife?: string | undefined;
  fssaiNumber?: string | undefined;
  gstRate?: number | undefined;
  hsnCode?: string | undefined;
  productType?: ("veg" | "non-veg") | undefined;
  reviewProductId: string;
}

/**
 * Resolves customer-facing details and specifications for the currently selected pack option.
 * For SKU-combined products (`sourceProductId` set), each option reflects its own document snapshot;
 * for inline `variants[]`, defined option fields override parent product fields while omitted ones fall back.
 */
export function resolveOptionDisplayDetails(
  product: Product,
  option: ProductOption | undefined,
): ResolvedOptionDisplayDetails {
  if (!option) {
    return {
      name: product.name,
      tamilName: product.tamilName,
      brand: product.brand,
      category: product.category,
      categorySlug: product.categorySlug,
      subCategory: product.subCategory,
      description: product.description,
      rating: product.rating,
      reviewCount: product.reviewCount,
      origin: product.origin,
      extraction: product.extraction,
      nutrition: product.nutrition,
      ingredients: product.ingredients,
      benefits: product.benefits,
      usage: product.usage,
      shelfLife: product.shelfLife,
      fssaiNumber: product.fssaiNumber,
      gstRate: product.gstRate,
      hsnCode: product.hsnCode,
      productType: product.productType,
      reviewProductId: product.id,
    };
  }

  const hasIndependentSnapshot = Boolean(option.sourceProductId);
  const pickOptional = <T,>(
    optionVal: T | undefined,
    productVal: T | undefined,
  ): T | undefined =>
    hasIndependentSnapshot
      ? (optionVal !== undefined ? optionVal : undefined)
      : (optionVal !== undefined ? optionVal : productVal);

  return {
    name: option.name ?? product.name,
    tamilName: pickOptional(option.tamilName, product.tamilName),
    brand: option.brand ?? product.brand,
    category: option.category ?? product.category,
    categorySlug: option.categorySlug ?? product.categorySlug,
    subCategory: pickOptional(option.subCategory, product.subCategory),
    description:
      option.description !== undefined ? option.description : product.description,
    rating: option.rating !== undefined ? option.rating : product.rating,
    reviewCount:
      option.reviewCount !== undefined ? option.reviewCount : product.reviewCount,
    origin: pickOptional(option.origin, product.origin),
    extraction: pickOptional(option.extraction, product.extraction),
    nutrition: pickOptional(option.nutrition, product.nutrition),
    ingredients: pickOptional(option.ingredients, product.ingredients),
    benefits: pickOptional(option.benefits, product.benefits),
    usage: pickOptional(option.usage, product.usage),
    shelfLife: pickOptional(option.shelfLife, product.shelfLife),
    fssaiNumber: pickOptional(option.fssaiNumber, product.fssaiNumber),
    gstRate: pickOptional(option.gstRate, product.gstRate),
    hsnCode: pickOptional(option.hsnCode, product.hsnCode),
    productType: pickOptional(option.productType, product.productType),
    reviewProductId: option.sourceProductId ?? product.id,
  };
}

