import type { Product, ProductOption } from "../types";
import { getNormalizedPackSize } from "./productUtils";

const GENERIC_SINGLE_SEGMENT_SKU_PREFIXES = new Set([
  "SKU",
  "PROD",
  "PRODUCT",
  "ITEM",
  "DOC",
  "VAR",
]);

const SKU_PACK_SUFFIX_RE =
  /^([A-Z0-9]+(?:[-_][A-Z0-9]+)*)[-_](\d+(?:\.\d+)?)(MG|G|GM|GMS|GRAM|GRAMS|KG|KGS|ML|L|LTR|LTRS|PC|PCS|PK|PACK)?$/i;

function readCleanSku(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * Extracts the canonical SKU string from a raw product document when it represents
 * a standalone single-SKU item (checking root `sku` first, then single-variant `sku`).
 */
export function extractRawProductSku(rawDoc: unknown): string | null {
  if (!rawDoc || typeof rawDoc !== "object" || Array.isArray(rawDoc)) {
    return null;
  }
  const record = rawDoc as Record<string, unknown>;
  const rootSku = readCleanSku(record["sku"]);
  if (rootSku) return rootSku;

  for (const listKey of ["variants", "options"] as const) {
    const entries = record[listKey];
    if (Array.isArray(entries) && entries.length === 1) {
      const first = entries[0];
      if (first && typeof first === "object" && !Array.isArray(first)) {
        const variantSku = readCleanSku((first as Record<string, unknown>)["sku"]);
        if (variantSku) return variantSku;
      }
    }
  }

  return null;
}

/**
 * Returns `true` when the raw document does not define multiple internal variants,
 * allowing packaged single-SKU documents to combine across matching SKU prefixes
 * while keeping multi-variant loose products on their own `variants[]` array.
 */
export function isSingleVariantProductDoc(rawDoc: unknown): boolean {
  if (!rawDoc || typeof rawDoc !== "object" || Array.isArray(rawDoc)) {
    return false;
  }
  const record = rawDoc as Record<string, unknown>;
  const variants = record["variants"];
  const options = record["options"];
  const variantCount = Array.isArray(variants) ? variants.length : 0;
  const optionCount = Array.isArray(options) ? options.length : 0;
  return variantCount <= 1 && optionCount <= 1;
}

/**
 * Parses a pack-variant SKU code such as `"SAK-SAM-020"` or `"SAK-SAM-50G"`
 * into its shared variant family prefix (`"SAK-SAM"`). Returns `null` when the SKU
 * does not encode a pack suffix (or is a generic numeric/timestamp SKU).
 */
export function parseSkuVariantGroup(
  rawSku: string | null | undefined,
): { groupKey: string; normalizedSku: string } | null {
  if (!rawSku) return null;
  const cleanSku = rawSku.trim().toUpperCase();
  const match = SKU_PACK_SUFFIX_RE.exec(cleanSku);
  if (!match || !match[1] || !match[2]) return null;

  const normalizedPrefix = match[1].replace(/_/g, "-");
  const numericValue = Number.parseFloat(match[2]);
  const unitSuffix = match[3] || "";
  const prefixSegments = normalizedPrefix.split("-").filter(Boolean);

  if (!Number.isFinite(numericValue) || numericValue <= 0) return null;

  if (!unitSuffix) {
    // Plain numeric pack suffix requires at least 2 prefix segments (e.g. SAK-SAM-020)
    // and bounded pack numerals so timestamp/batch suffixes (e.g. -6934) never match.
    if (prefixSegments.length < 2 || numericValue > 2000) {
      return null;
    }
  } else if (
    prefixSegments.length === 1 &&
    GENERIC_SINGLE_SEGMENT_SKU_PREFIXES.has(prefixSegments[0]!)
  ) {
    return null;
  }

  return {
    groupKey: normalizedPrefix,
    normalizedSku: cleanSku,
  };
}

export interface SkuCombinableProductEntry {
  product: Product;
  rawSku: string | null;
  canCombineBySku: boolean;
}

export interface CombinedSkuGroupMetadata {
  groupKey: string;
  primaryProductId: string;
  memberProductIds: string[];
  combinedProduct: Product;
}

export interface CombineSkuVariantResult {
  products: Product[];
  combinedGroups: CombinedSkuGroupMetadata[];
}

function getOptionSortScore(option: ProductOption): number {
  const unit = (option.unit || "").trim().toLowerCase();
  const familyOffset =
    ["mg", "g", "gm", "gms", "gram", "grams", "kg", "kgs"].some((u) => unit === u)
      ? 0
      : ["ml", "l", "ltr", "ltrs", "liter", "liters", "litre", "litres"].some((u) => unit === u)
        ? 1_000_000
        : 2_000_000;
  return familyOffset + getNormalizedPackSize(option.unitSize, option.unit);
}

function deduplicateStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (val && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

function buildCombinedOptionForMember(member: Product): ProductOption {
  const baseOption = member.options[0]!;
  const memberImages = deduplicateStrings([
    ...(member.images || []),
    ...(member.imageUrl ? [member.imageUrl] : []),
  ]);
  const memberImageUrl = member.imageUrl || memberImages[0];

  return {
    ...baseOption,
    ...(memberImageUrl ? { imageUrl: memberImageUrl } : {}),
    ...(memberImages.length > 0 ? { images: memberImages } : {}),
    sourceProductId: member.id,
    name: member.name,
    ...(member.tamilName !== undefined ? { tamilName: member.tamilName } : {}),
    brand: member.brand,
    category: member.category,
    categorySlug: member.categorySlug,
    ...(member.subCategory !== undefined ? { subCategory: member.subCategory } : {}),
    description: member.description,
    rating: member.rating,
    reviewCount: member.reviewCount,
    ...(member.origin !== undefined ? { origin: member.origin } : {}),
    ...(member.extraction !== undefined ? { extraction: member.extraction } : {}),
    ...(member.nutrition !== undefined ? { nutrition: member.nutrition } : {}),
    ...(member.ingredients !== undefined ? { ingredients: member.ingredients } : {}),
    ...(member.benefits !== undefined ? { benefits: member.benefits } : {}),
    ...(member.usage !== undefined ? { usage: member.usage } : {}),
    ...(member.shelfLife !== undefined ? { shelfLife: member.shelfLife } : {}),
    ...(member.fssaiNumber !== undefined ? { fssaiNumber: member.fssaiNumber } : {}),
    ...(member.gstRate !== undefined ? { gstRate: member.gstRate } : {}),
    ...(member.hsnCode !== undefined ? { hsnCode: member.hsnCode } : {}),
    ...(member.productType !== undefined ? { productType: member.productType } : {}),
  };
}

/**
 * Combines separately stored single-SKU packaged products that share the same
 * SKU prefix (such as `SAK-SAM-020`, `SAK-SAM-050`, `SAK-SAM-100`) into unified
 * multi-variant storefront products with per-option imagery and backing document IDs.
 * Multi-variant loose products and standalone products pass through unchanged.
 */
export function combineSkuVariantProducts(
  entries: SkuCombinableProductEntry[],
): CombineSkuVariantResult {
  const groupedIndices = new Map<string, number[]>();
  const groupKeyByIndex = new Map<number, string>();

  entries.forEach((entry, index) => {
    if (!entry.canCombineBySku || entry.product.options.length !== 1) return;
    const parsed = parseSkuVariantGroup(entry.rawSku);
    if (!parsed) return;
    groupKeyByIndex.set(index, parsed.groupKey);
    const bucket = groupedIndices.get(parsed.groupKey);
    if (bucket) {
      bucket.push(index);
    } else {
      groupedIndices.set(parsed.groupKey, [index]);
    }
  });

  const emittedGroups = new Set<string>();
  const products: Product[] = [];
  const combinedGroups: CombinedSkuGroupMetadata[] = [];

  entries.forEach((entry, index) => {
    const groupKey = groupKeyByIndex.get(index);
    if (!groupKey) {
      products.push(entry.product);
      return;
    }

    const memberIndices = groupedIndices.get(groupKey);
    if (!memberIndices || memberIndices.length < 2) {
      products.push(entry.product);
      return;
    }

    if (emittedGroups.has(groupKey)) {
      return;
    }
    emittedGroups.add(groupKey);

    const allMembers = memberIndices.map((idx) => entries[idx]!.product);
    const activeMembers = allMembers.filter((item) => item.isActive !== false);
    const candidateMembers = activeMembers.length > 0 ? activeMembers : allMembers;

    const sortedMembers = [...candidateMembers].sort((a, b) => {
      const optA = a.options[0]!;
      const optB = b.options[0]!;
      const sizeDiff = getOptionSortScore(optA) - getOptionSortScore(optB);
      if (sizeDiff !== 0) return sizeDiff;
      const priceDiff = optA.offerPrice - optB.offerPrice;
      if (priceDiff !== 0) return priceDiff;
      return a.id.localeCompare(b.id);
    });

    // Deduplicate exact duplicate pack size entries if any exist, preferring stocked entries.
    const uniqueByPack = new Map<string, Product>();
    for (const member of sortedMembers) {
      const opt = member.options[0]!;
      const key = `${opt.unit.trim().toLowerCase()}::${opt.unitSize.trim()}`;
      const existing = uniqueByPack.get(key);
      if (!existing || (existing.options[0]!.stock <= 0 && opt.stock > 0)) {
        uniqueByPack.set(key, member);
      }
    }

    const finalMembers = Array.from(uniqueByPack.values());
    if (finalMembers.length < 2) {
      const single = finalMembers[0] ?? allMembers[0]!;
      products.push(single);
      return;
    }

    const primary = finalMembers[0]!;
    const combinedOptions = finalMembers.map(buildCombinedOptionForMember);
    const primaryImages = deduplicateStrings([
      ...(primary.images || []),
      ...(primary.imageUrl ? [primary.imageUrl] : []),
    ]);

    const ratedMember =
      [...finalMembers]
        .filter((m) => m.rating > 0)
        .sort((a, b) => b.reviewCount - a.reviewCount || b.rating - a.rating)[0] ?? primary;

    const combinedProduct: Product = {
      ...primary,
      imageUrl: primary.imageUrl || primaryImages[0] || "",
      images: primaryImages,
      options: combinedOptions,
      rating: ratedMember.rating,
      reviewCount: Math.max(...finalMembers.map((m) => m.reviewCount)),
      tags: deduplicateStrings(finalMembers.flatMap((m) => m.tags || [])),
      isActive: finalMembers.some((m) => m.isActive !== false),
      ...(finalMembers.some((m) => m.isOffer) ? { isOffer: true } : {}),
      ...(finalMembers.some((m) => m.isNew) ? { isNew: true } : {}),
      ...(finalMembers.some((m) => m.isBestSeller) ? { isBestSeller: true } : {}),
      ...(finalMembers.some((m) => m.isFeatured) ? { isFeatured: true } : {}),
      ...(finalMembers.some((m) => m.isFlashDeal) ? { isFlashDeal: true } : {}),
    };

    const allMemberIds = deduplicateStrings(allMembers.map((m) => m.id));
    products.push(combinedProduct);
    combinedGroups.push({
      groupKey,
      primaryProductId: combinedProduct.id,
      memberProductIds: allMemberIds,
      combinedProduct,
    });
  });

  return { products, combinedGroups };
}
