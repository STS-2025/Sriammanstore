import type { Order, OrderStatus } from "../types";

export const ORDER_LIFECYCLE_STAGES = [
  {
    key: "placed",
    label: "Order Placed",
    fields: ["createdAt", "timestamp", "orderDate", "placedAt", "placed_at"],
  },
  {
    key: "confirmed",
    label: "Order Confirmed",
    fields: ["confirmedAt", "orderConfirmedAt", "confirmed_at", "acceptedAt", "accepted_at"],
  },
  {
    key: "processing",
    label: "Processing",
    fields: [
      "processingAt",
      "processing_at",
      "packedAt",
      "packed_at",
      "preparedAt",
      "pickedAt",
      "pickingAt",
      "picked_at",
    ],
  },
  {
    key: "dispatched",
    label: "Dispatched",
    fields: ["dispatchedAt", "dispatchAt", "dispatched_at", "shippedAt", "shipped_at"],
  },
  {
    key: "out_for_delivery",
    label: "Out for Delivery",
    fields: ["outForDeliveryAt", "out_for_delivery_at", "onTheWayAt"],
  },
  {
    key: "delivered",
    label: "Delivered",
    fields: ["deliveredAt", "deliveryTime", "delivered_at"],
  },
] as const;

export const ORDER_STATUS_CANDIDATE_KEYS = [
  "operationalStatus",
  "deliveryStatus",
  "dispatchStatus",
  "orderStatus",
  "currentStage",
  "stage",
  "lifecycleStage",
  "status",
  "pickStatus",
] as const;

export interface StatusClassification {
  status: OrderStatus;
  stageIndex: number;
  progressionRank: number;
  isUnknown: boolean;
}

const PLACED_SET = new Set([
  "pending",
  "order placed",
  "placed",
  "created",
  "new",
  "awaiting confirmation",
]);

const CONFIRMED_SET = new Set([
  "confirmed",
  "order confirmed",
  "accepted",
  "order accepted",
  "verified",
  "approved",
]);

const PROCESSING_SET = new Set([
  "processing",
  "order processing",
  "packing",
  "preparing",
  "in progress",
  "picked",
  "picking",
  "order picked",
  "items picked",
  "item picked",
]);

const PACKED_SET = new Set([
  "packed",
  "order packed",
  "ready for dispatch",
  "ready to dispatch",
  "bagged",
  "quality checked",
  "qc passed",
]);

const DISPATCHED_SET = new Set([
  "dispatched",
  "dispatch",
  "order dispatched",
  "shipped",
  "ready to ship",
  "handover",
  "handed over",
]);

const OUT_FOR_DELIVERY_SET = new Set([
  "out for delivery",
  "outfordelivery",
  "on the way",
  "picked up",
  "arriving",
]);

const DELIVERED_SET = new Set(["delivered", "order delivered", "completed", "delivery completed"]);
const CANCELLED_SET = new Set([
  "cancelled",
  "canceled",
  "order cancelled",
  "rejected",
  "failed",
  "payment failed",
  "delivery failed",
]);
const RETURNED_SET = new Set(["returned", "refunded", "return requested"]);

export function normalizeStatusToken(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Classifies any raw Admin / Firestore status or lifecycle stage string into the
 * storefront OrderStatus union and the 6-step user timeline stage (0..5).
 */
export function classifyOrderStatusText(rawCandidate: string): StatusClassification {
  const normalized = normalizeStatusToken(rawCandidate);
  if (!normalized) {
    return { status: "pending", stageIndex: 0, progressionRank: 0, isUnknown: false };
  }

  if (CANCELLED_SET.has(normalized)) {
    return { status: "cancelled", stageIndex: -1, progressionRank: -1, isUnknown: false };
  }
  if (RETURNED_SET.has(normalized)) {
    return { status: "returned", stageIndex: -1, progressionRank: -1, isUnknown: false };
  }
  if (DELIVERED_SET.has(normalized)) {
    return { status: "delivered", stageIndex: 5, progressionRank: 50, isUnknown: false };
  }
  if (
    OUT_FOR_DELIVERY_SET.has(normalized) ||
    normalized.includes("out for delivery")
  ) {
    return { status: "in transit", stageIndex: 4, progressionRank: 40, isUnknown: false };
  }
  if (PACKED_SET.has(normalized)) {
    return { status: "packed", stageIndex: 2, progressionRank: 25, isUnknown: false };
  }
  if (DISPATCHED_SET.has(normalized) || normalized.includes("dispatch")) {
    return { status: "in transit", stageIndex: 3, progressionRank: 30, isUnknown: false };
  }
  if (normalized === "in transit") {
    return { status: "in transit", stageIndex: 3, progressionRank: 28, isUnknown: false };
  }
  if (PROCESSING_SET.has(normalized)) {
    return { status: "processing", stageIndex: 2, progressionRank: 20, isUnknown: false };
  }
  if (CONFIRMED_SET.has(normalized)) {
    return { status: "pending", stageIndex: 1, progressionRank: 10, isUnknown: false };
  }
  if (PLACED_SET.has(normalized)) {
    return { status: "pending", stageIndex: 0, progressionRank: 0, isUnknown: false };
  }

  return { status: "pending", stageIndex: 0, progressionRank: -1, isUnknown: true };
}

/**
 * Extracts timestamp value in ISO format or undefined for empty/invalid/epoch-0 values.
 */
export function extractLifecycleTimestamp(value: unknown): string | undefined {
  let date: Date;
  if (typeof value === "object" && value !== null) {
    const timestamp = value as { seconds?: unknown; _seconds?: unknown; toDate?: () => Date };
    if (typeof timestamp.toDate === "function") {
      date = timestamp.toDate();
    } else {
      const seconds = typeof timestamp.seconds === "number" ? timestamp.seconds : timestamp._seconds;
      if (typeof seconds !== "number") return undefined;
      date = new Date(seconds * 1000);
    }
  } else if (typeof value === "string" || typeof value === "number") {
    if (typeof value === "string" && !value.trim()) return undefined;
    date = new Date(value);
  } else {
    return undefined;
  }
  if (Number.isNaN(date.getTime())) return undefined;
  const isoDate = date.toISOString();
  return isoDate === "1970-01-01T00:00:00.000Z" ? undefined : isoDate;
}

const STAGE_ALIAS_SETS: readonly string[][] = [
  ["placed", "orderPlaced", "order_placed", "pending"],
  ["confirmed", "orderConfirmed", "order_confirmed", "accepted"],
  ["processing", "picked", "picking", "packed", "orderPicked", "orderPacked"],
  ["dispatched", "dispatch", "shipped", "orderDispatched"],
  ["outForDelivery", "out_for_delivery", "out for delivery", "onTheWay"],
  ["delivered", "orderDelivered", "completed"],
];

function readNestedStageMapTimestamp(
  raw: Record<string, unknown>,
  stageIndex: number
): string | undefined {
  const containers = [
    raw["stageTimestamps"],
    raw["stages"],
    raw["lifecycle"],
    raw["milestones"],
  ];
  const aliases = STAGE_ALIAS_SETS[stageIndex] || [];
  const stageFields = ORDER_LIFECYCLE_STAGES[stageIndex]?.fields || [];

  for (const container of containers) {
    if (!container || typeof container !== "object") continue;
    const map = container as Record<string, unknown>;
    for (const key of [...aliases, ...stageFields]) {
      const val = map[key];
      if (!val) continue;
      if (typeof val === "object" && val !== null && !("seconds" in val) && !("_seconds" in val) && !("toDate" in val)) {
        const inner = val as Record<string, unknown>;
        const innerTs = extractLifecycleTimestamp(
          inner["timestamp"] || inner["at"] || inner["createdAt"] || inner["date"] || inner["updatedAt"]
        );
        if (innerTs) return innerTs;
      } else {
        const directTs = extractLifecycleTimestamp(val);
        if (directTs) return directTs;
      }
    }
  }
  return undefined;
}

/**
 * Extracts raw candidate status strings in precedence order from an order document.
 */
export function collectDocStatusCandidates(doc: Record<string, unknown>): string[] {
  const values: string[] = [];
  for (const key of ORDER_STATUS_CANDIDATE_KEYS) {
    const val = doc[key];
    if (typeof val === "string" && val.trim().length > 0) {
      values.push(val.trim());
    }
  }
  const nestedDelivery = (doc["delivery"] as Record<string, unknown> | undefined)?.["status"];
  if (typeof nestedDelivery === "string" && nestedDelivery.trim().length > 0) {
    values.push(nestedDelivery.trim());
  }
  const nestedShipping = (doc["shipping"] as Record<string, unknown> | undefined)?.["status"];
  if (typeof nestedShipping === "string" && nestedShipping.trim().length > 0) {
    values.push(nestedShipping.trim());
  }

  const history = doc["statusHistory"] || doc["timeline"];
  if (Array.isArray(history)) {
    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i];
      if (typeof entry === "string" && entry.trim()) {
        values.push(entry.trim());
      } else if (typeof entry === "object" && entry !== null) {
        const obj = entry as Record<string, unknown>;
        const entryStatus = obj["status"] || obj["stage"] || obj["label"];
        if (typeof entryStatus === "string" && entryStatus.trim()) {
          values.push(entryStatus.trim());
        }
      }
    }
  }

  return values;
}

/**
 * Reads the best available timestamp for a 6-step timeline stage index (0..5).
 */
export function readOrderStageTimestamp(order: Order, stageIndex: number): string | undefined {
  const raw = order.rawOrder && typeof order.rawOrder === "object" ? order.rawOrder : {};
  if (stageIndex === 0) {
    const placedAt =
      extractLifecycleTimestamp(order.createdAt) ||
      extractLifecycleTimestamp(raw["timestamp"] || raw["orderDate"] || raw["date"]);
    if (placedAt) return placedAt;
  }
  if (stageIndex === 5) {
    const deliveredAt =
      extractLifecycleTimestamp(order.deliveredAt) ||
      extractLifecycleTimestamp(raw["deliveredAt"] || raw["deliveryTime"]);
    if (deliveredAt) return deliveredAt;
  }

  for (const field of ORDER_LIFECYCLE_STAGES[stageIndex]?.fields || []) {
    const ts = extractLifecycleTimestamp(raw[field]);
    if (ts) return ts;
  }

  const mapTs = readNestedStageMapTimestamp(raw, stageIndex);
  if (mapTs) return mapTs;

  const history = raw["statusHistory"] || raw["timeline"];
  if (Array.isArray(history)) {
    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i];
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const statusText = String(item["status"] || item["stage"] || item["label"] || "");
      const classified = classifyOrderStatusText(statusText);
      if (classified.stageIndex === stageIndex) {
        const found = extractLifecycleTimestamp(
          item["timestamp"] || item["createdAt"] || item["date"] || item["at"]
        );
        if (found) return found;
      }
    }
  }
  return undefined;
}

/**
 * Checks whether an order raw document has timestamp evidence of reaching active stages (1..4).
 */
export function highestMilestoneStageFromRaw(raw: Record<string, unknown>): number {
  let highest = 0;
  for (const stageIndex of [4, 3, 2, 1] as const) {
    const fields = ORDER_LIFECYCLE_STAGES[stageIndex]?.fields || [];
    const hasField = fields.some((field) => Boolean(extractLifecycleTimestamp(raw[field])));
    if (hasField || readNestedStageMapTimestamp(raw, stageIndex)) {
      highest = Math.max(highest, stageIndex);
      break;
    }
  }
  return highest;
}
