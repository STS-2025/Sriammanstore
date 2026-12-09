import type { Order, OrderItem, OrderRating } from "../types";

export interface UniqueOrderProductSummary {
  productId: string;
  name: string;
  variants: string[];
}

export interface ProductRatingMetricsUpdate {
  rating: number;
  reviewCount: number;
  ratingSum: number;
}

/**
 * Computes updated average rating (rounded to 1 decimal), total reviewCount,
 * and exact cumulative ratingSum when a new integer 1-5 rating is submitted.
 */
export function computeUpdatedProductRating(
  currentData: Record<string, unknown> | null | undefined,
  submittedRating: number,
): ProductRatingMetricsUpdate {
  const data = currentData && typeof currentData === "object" ? currentData : {};

  const rawCount = Number(data["reviewCount"] ?? data["ratingCount"] ?? 0);
  const oldCount =
    Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;

  const rawRating = Number(
    data["rating"] ?? data["averageRating"] ?? data["avgRating"] ?? 0,
  );
  const oldRating =
    Number.isFinite(rawRating) && rawRating > 0 && rawRating <= 5 ? rawRating : 0;

  const rawSum = Number(data["ratingSum"]);
  const oldSum =
    data["ratingSum"] !== undefined &&
    data["ratingSum"] !== null &&
    Number.isFinite(rawSum) &&
    rawSum >= 0
      ? rawSum
      : oldRating * oldCount;

  const newCount = oldCount + 1;
  const newSum = Number((oldSum + submittedRating).toFixed(4));
  const newRating = Math.round((newSum / newCount) * 10) / 10;

  return {
    rating: newRating,
    reviewCount: newCount,
    ratingSum: newSum,
  };
}

/**
 * Deduplicates order line items by productId so a common order rating applies
 * once per unique product in that order, preserving all purchased variant labels.
 */
export function extractUniqueOrderProducts(
  items: OrderItem[] | undefined | null,
): UniqueOrderProductSummary[] {
  const byProductId = new Map<string, UniqueOrderProductSummary>();
  if (!Array.isArray(items)) return [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const productId = String(item.productId || "").trim();
    if (!productId) continue;

    const variant = [String(item.unitSize || "").trim(), String(item.unit || "").trim()]
      .filter(Boolean)
      .join(" ")
      .trim();

    const existing = byProductId.get(productId);
    if (!existing) {
      byProductId.set(productId, {
        productId,
        name: String(item.name || "Item"),
        variants: variant ? [variant] : [],
      });
    } else if (variant && !existing.variants.includes(variant)) {
      existing.variants.push(variant);
    }
  }

  return Array.from(byProductId.values());
}

export function getOrderRatingRecord(order: Order | null | undefined): OrderRating | null {
  if (!order) return null;
  if (
    order.orderRating &&
    typeof order.orderRating.rating === "number" &&
    Number.isFinite(order.orderRating.rating) &&
    order.orderRating.rating >= 1 &&
    order.orderRating.rating <= 5
  ) {
    return order.orderRating;
  }
  if (
    typeof order.rating === "number" &&
    Number.isFinite(order.rating) &&
    order.rating >= 1 &&
    order.rating <= 5
  ) {
    return {
      rating: order.rating,
      submittedAt: order.ratedAt || order.updatedAt || order.createdAt,
      ratedProductIds: extractUniqueOrderProducts(order.items).map((p) => p.productId),
    };
  }
  return null;
}

export function isOrderRated(order: Order | null | undefined): boolean {
  return Boolean(getOrderRatingRecord(order));
}
