import { apiClient } from "./apiClient";

export interface LegacyPromo {
  id: string;
  code: string;
  amount: number;
  type: string;
  minOrderAmount?: number;
  createdAt: unknown;
  raw: Record<string, unknown>;
}

export interface DefaultPromoOption {
  code: string;
  title: string;
  description: string;
  amount: number;
  type: "fixed" | "percentage";
  minOrderAmount?: number;
}

export const DEFAULT_PROMO_COUPONS: DefaultPromoOption[] = [
  {
    code: "AMMAN50",
    title: "Flat ₹50 Off",
    description: "Save ₹50 on orders of ₹499 & above",
    amount: 50,
    type: "fixed",
    minOrderAmount: 499,
  },
  {
    code: "FRESH10",
    title: "10% Off",
    description: "Get 10% instant discount on your order",
    amount: 10,
    type: "percentage",
  },
  {
    code: "WELCOME25",
    title: "Flat ₹25 Off",
    description: "Save ₹25 instantly on any cart value",
    amount: 25,
    type: "fixed",
  },
];

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error as { status?: number }).status === 404
  );
}

/** Reads and validates a promo using legacy Firestore collections first, then default store coupons. */
export async function fetchPromoByCode(code: string): Promise<LegacyPromo> {
  const normalizedCode = code.trim().toUpperCase();
  if (!normalizedCode) throw new Error("Please enter a promo code");

  let document: Record<string, unknown> | undefined;
  let documentId = "";

  for (const collectionName of ["promoCodes", "promos"] as const) {
    try {
      const matches = await apiClient.get<Record<string, unknown>[]>(
        `/${collectionName}`,
        { code: normalizedCode },
      );
      const match = matches.find(
        (candidate) => String(candidate["code"] || "").trim().toUpperCase() === normalizedCode,
      );
      if (match) {
        document = match;
        documentId = String(match["id"] || "");
        break;
      }
    } catch (error) {
      // A missing legacy collection can be skipped; service/permission errors stay visible.
      if (!isNotFound(error)) throw error;
    }
  }

  if (!document) {
    const defaultMatch = DEFAULT_PROMO_COUPONS.find(
      (coupon) => coupon.code === normalizedCode,
    );
    if (defaultMatch) {
      return {
        id: `default_${defaultMatch.code}`,
        code: defaultMatch.code,
        amount: defaultMatch.amount,
        type: defaultMatch.type,
        ...(defaultMatch.minOrderAmount !== undefined
          ? { minOrderAmount: defaultMatch.minOrderAmount }
          : {}),
        createdAt: null,
        raw: { ...defaultMatch },
      };
    }
    throw new Error("Invalid promo code");
  }
  if (
    document["status"] === "paused" ||
    document["status"] === "expired" ||
    document["isExpired"] === true
  ) {
    throw new Error("This promo code has expired or is inactive");
  }

  const amount = Number(
    document["value"] ?? document["amount"] ?? document["discountAmount"] ?? 0,
  );
  const rawMin = Number(document["minOrderAmount"] ?? document["minAmount"] ?? 0);
  return {
    id: documentId,
    code: String(document["code"] || normalizedCode),
    amount: Number.isFinite(amount) ? amount : 0,
    type: String(document["type"] || (document["value"] ? "percentage" : "fixed")),
    ...(Number.isFinite(rawMin) && rawMin > 0 ? { minOrderAmount: rawMin } : {}),
    createdAt: document["createdAt"] ?? null,
    raw: document,
  };
}

/** Mirrors the legacy CartPage's percentage rounding and fixed-discount cap. */
export function calculateLegacyPromoDiscount(
  promo: Pick<LegacyPromo, "amount" | "type">,
  subtotal: number,
): number {
  const amount = Number.isFinite(promo.amount) ? Math.max(0, promo.amount) : 0;
  const discount = ["percentage", "percent"].includes(promo.type.trim().toLowerCase())
    ? Math.round((subtotal * amount) / 100)
    : amount;
  return Math.min(Math.max(0, subtotal), discount);
}
