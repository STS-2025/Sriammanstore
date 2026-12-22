import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent, ReactNode } from "react";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { toast } from "sonner";
import { BottomNav } from "../components/layout/BottomNav";
import { OrderProductImage } from "../components/product/OrderProductImage";
import { StoreFooter } from "../components/layout/StoreFooter";
import { StoreHeader } from "../components/layout/StoreHeader";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useNotifications } from "../context/NotificationContext";
import { orderService } from "../services/orderService";
import { supportService } from "../services/supportService";
import type { Order, OrderStatus } from "../types";
import { extractUniqueOrderProducts, getOrderRatingRecord } from "../utils/ratingUtils";
import {
  classifyOrderStatusText,
  collectDocStatusCandidates,
  extractLifecycleTimestamp,
  highestMilestoneStageFromRaw,
  ORDER_LIFECYCLE_STAGES,
  readOrderStageTimestamp,
} from "../utils/orderLifecycle";
import { useTransientValue } from "../hooks/useTransientAction";

const RATING_LABELS = ["Poor", "Fair", "Good", "Very Good", "Excellent"] as const;

type OrdersFilter = "all" | "active" | "delivered" | "cancelled";
type TimelineState = "completed" | "current" | "pending";

interface TimelineEntry {
  key: string;
  label: string;
  state: TimelineState;
  timestamp?: string;
}

const ACTIVE_STATUSES: OrderStatus[] = ["pending", "processing", "packed", "in transit"];

export const Route = createFileRoute("/orders")({
  validateSearch: (search: Record<string, unknown>) => ({
    placed: typeof search["placed"] === "string" ? search["placed"] : undefined,
    id: typeof search["id"] === "string" ? search["id"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "My Orders — Sriman Smart Store" },
      { name: "description", content: "View your orders, order details, and delivery progress." },
    ],
  }),
  pendingComponent: () => <StoreLoadingScreen routePath="/orders" />,
  component: OrdersPage,
});

function formatDate(value?: string, withTime = false): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (date.toISOString() === "1970-01-01T00:00:00.000Z") return null;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

function rawOrder(order: Order): Record<string, unknown> {
  return order.rawOrder && typeof order.rawOrder === "object" ? order.rawOrder : {};
}

function isFailedOrder(order: Order): boolean {
  const status = `${order.rawStatus || ""} ${String(rawOrder(order)["status"] || "")}`.toLowerCase();
  return status.includes("fail") || status.includes("reject");
}

function isRefundedOrder(order: Order): boolean {
  const status = `${order.rawStatus || ""} ${String(rawOrder(order)["status"] || "")} ${order.payment?.status || ""}`.toLowerCase();
  return status.includes("refund");
}

function resolveReachedStageIndex(order: Order, includeHistory: boolean): number {
  const raw = rawOrder(order);
  const rawStatusText = String(order.rawStatus || raw["status"] || "");
  const rawClassified = rawStatusText ? classifyOrderStatusText(rawStatusText) : null;

  let currentIndex = 0;
  if (order.status === "delivered") {
    currentIndex = 5;
  } else if (order.status === "in transit") {
    currentIndex = rawClassified && rawClassified.stageIndex >= 3 ? rawClassified.stageIndex : 3;
  } else if (order.status === "packed" || order.status === "processing") {
    currentIndex = 2;
  } else if (order.status === "pending") {
    currentIndex = rawClassified && !rawClassified.isUnknown && rawClassified.stageIndex > 0 ? rawClassified.stageIndex : 0;
  } else if (order.status === "returned" && !isRefundedOrder(order)) {
    currentIndex = 5;
  }

  if (includeHistory) {
    const rawCandidates = collectDocStatusCandidates(raw);
    for (const candidate of rawCandidates) {
      const classified = classifyOrderStatusText(candidate);
      if (!classified.isUnknown && classified.stageIndex > currentIndex) {
        currentIndex = classified.stageIndex;
      }
    }
    const milestoneIndex = highestMilestoneStageFromRaw(raw);
    if (milestoneIndex > currentIndex) {
      currentIndex = milestoneIndex;
    }
  }

  return currentIndex;
}

function getOrderStatusMessage(order: Order): string {
  if (isRefundedOrder(order)) {
    const paymentStatus = order.payment?.status?.trim();
    return paymentStatus && paymentStatus.toLowerCase().includes("refund")
      ? `Refund status: ${paymentStatus}.`
      : "This order has been marked as refunded.";
  }
  if (isFailedOrder(order)) return "This order could not be completed.";
  if (order.status === "cancelled") return "This order has been cancelled.";
  if (order.status === "returned") return "This order has been returned.";

  const stageIndex = resolveReachedStageIndex(order, true);
  if (stageIndex >= 5) return "Your order was delivered successfully.";
  if (stageIndex === 4) return "Your order is out for delivery and on its way.";
  if (stageIndex === 3) return "Your order has been dispatched.";
  if (stageIndex === 2) {
    const rawText = `${order.rawStatus || ""} ${String(rawOrder(order)["status"] || "")}`.toLowerCase();
    return rawText.includes("pack")
      ? "Your order has been packed and is awaiting dispatch."
      : "Your order is being processed.";
  }
  if (stageIndex === 1) return "Your order has been confirmed.";
  return "Your order has been placed and is awaiting confirmation.";
}

function getDisplayStatus(order: Order): string {
  if (isFailedOrder(order)) return "Failed";
  if (isRefundedOrder(order)) return "Refunded";
  if (order.status === "cancelled") return "Cancelled";
  if (order.status === "returned") return "Returned";

  const stageIndex = resolveReachedStageIndex(order, true);
  return ORDER_LIFECYCLE_STAGES[stageIndex]?.label ?? "Order Placed";
}

export function buildOrderTimeline(order: Order): TimelineEntry[] {
  const failed = isFailedOrder(order);
  const refunded = isRefundedOrder(order);
  const exceptional = failed || order.status === "cancelled" || order.status === "returned";
  const currentIndex = resolveReachedStageIndex(order, true);

  const entries: TimelineEntry[] = ORDER_LIFECYCLE_STAGES.map((stage, index) => {
    let state: TimelineState;
    if (exceptional) {
      state = index === 0 || index <= currentIndex ? "completed" : "pending";
    } else if (order.status === "delivered" || currentIndex >= 5) {
      state = "completed";
    } else if (index < currentIndex) {
      state = "completed";
    } else if (index === currentIndex) {
      state = "current";
    } else {
      state = "pending";
    }
    const timestamp = readOrderStageTimestamp(order, index);
    return {
      key: stage.key,
      label: stage.label,
      state,
      ...(timestamp ? { timestamp } : {}),
    };
  });

  if (exceptional) {
    const terminalLabel = failed ? "Failed" : refunded ? "Refunded" : order.status === "returned" ? "Returned" : "Cancelled";
    const raw = rawOrder(order);
    const terminalTimestamp = extractLifecycleTimestamp(
      raw[failed ? "failedAt" : refunded ? "refundedAt" : order.status === "returned" ? "returnedAt" : "cancelledAt"]
    ) || extractLifecycleTimestamp(order.cancelledAt);
    entries.push({
      key: "terminal",
      label: terminalLabel,
      state: "current",
      ...(terminalTimestamp ? { timestamp: terminalTimestamp } : {}),
    });
  }
  return entries;
}

function statusClasses(order: Order): string {
  if (isFailedOrder(order) || order.status === "cancelled" || order.status === "returned") {
    return "bg-rose-100 text-rose-800";
  }
  const stageIndex = resolveReachedStageIndex(order, true);
  if (stageIndex >= 5) return "bg-emerald-100 text-emerald-800";
  if (stageIndex >= 3) return "bg-blue-100 text-blue-800";
  return "bg-amber-100 text-amber-900";
}

function canRequestReturn(order: Order): boolean {
  if (order.status !== "delivered" || !order.deliveredAt) return false;
  const deliveredAt = new Date(order.deliveredAt).getTime();
  const elapsed = Date.now() - deliveredAt;
  return !Number.isNaN(deliveredAt) && elapsed >= 0 && elapsed <= 24 * 60 * 60 * 1000;
}

function money(value: number | undefined): string {
  return `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function OrdersPage() {
  const search = useSearch({ from: "/orders" });
  const navigate = useNavigate();
  const { user, isLoading: authLoading, isResolvingIdentity, refreshUser } = useAuth();
  const { refreshCart } = useCart();
  const { refreshNotifications } = useNotifications();
  const queryClient = useQueryClient();
  const ordersQuery = useQuery({
    queryKey: ["customer-orders", user?.id, user?.legacySassId],
    enabled: Boolean(user?.id),
    queryFn: () => user?.id ? orderService.getOrders(user.id, user.legacySassId) : Promise.resolve([]),
  });
  const orders = ordersQuery.data ?? [];
  const ordersError = !ordersQuery.data && ordersQuery.error instanceof Error ? ordersQuery.error.message : null;
  const loading = ordersQuery.isLoading;
  const [activeFilter, setActiveFilter] = useState<OrdersFilter>("all");
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [helpCategory, setHelpCategory] = useState("Delivery Query");
  const [helpMessage, setHelpMessage] = useState("");
  const [isSubmittingHelp, setIsSubmittingHelp] = useState(false);
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [isReordering, setIsReordering] = useState(false);
  const [reorderedOrderId, triggerReorderedOrder] = useTransientValue<string>(1200);
  const [justRatedOrderId, triggerJustRatedOrder] = useTransientValue<string>(1800);
  const [justStatusUpdatedOrderId, triggerStatusUpdatedOrder] = useTransientValue<string>(2200);
  const [liveSelectedOrder, setLiveSelectedOrder] = useState<{ orderId: string; order: Order } | null>(null);
  const lastTrackedOrderStageRef = useRef<{
    orderId: string;
    status: OrderStatus;
    rawStatus: string;
    stageIndex: number;
  } | null>(null);

  const loadOrders = useCallback(async () => {
    setLiveSelectedOrder(null);
    await ordersQuery.refetch();
    if (user?.id) {
      await queryClient.invalidateQueries({ queryKey: ["account-summary", user.id] });
    }
  }, [ordersQuery.refetch, queryClient, user?.id]);

  const activeOrdersCount = useMemo(() => orders.filter((order) => ACTIVE_STATUSES.includes(order.status)).length, [orders]);
  const deliveredOrdersCount = useMemo(() => orders.filter((order) => order.status === "delivered").length, [orders]);
  const cancelledOrdersCount = useMemo(() => orders.filter((order) => order.status === "cancelled" || order.status === "returned").length, [orders]);
  const selectedOrderId = search.id || "";
  const queryMatchedOrder = useMemo(
    () => selectedOrderId ? orders.find((order) => order.orderId === selectedOrderId) || null : null,
    [orders, selectedOrderId]
  );
  const selectedOrder = useMemo(() => {
    if (!selectedOrderId) return null;
    if (liveSelectedOrder?.orderId === selectedOrderId) {
      return liveSelectedOrder.order;
    }
    return queryMatchedOrder;
  }, [liveSelectedOrder, queryMatchedOrder, selectedOrderId]);

  useEffect(() => {
    if (!selectedOrder) {
      lastTrackedOrderStageRef.current = null;
      return;
    }
    const stageIndex = resolveReachedStageIndex(selectedOrder, true);
    lastTrackedOrderStageRef.current = {
      orderId: selectedOrder.orderId,
      status: selectedOrder.status,
      rawStatus: selectedOrder.rawStatus || "",
      stageIndex,
    };
  }, [selectedOrder]);

  useEffect(() => {
    setLiveSelectedOrder((prev) => (prev?.orderId === selectedOrderId ? prev : null));
    if (!user?.id || !selectedOrderId) return;

    return orderService.subscribeToOrder(
      selectedOrderId,
      (updatedOrder) => {
        if (!updatedOrder) return;

        const prevTracked = lastTrackedOrderStageRef.current;
        const nextStageIndex = resolveReachedStageIndex(updatedOrder, true);
        const didProgressChange =
          prevTracked !== null &&
          prevTracked.orderId === updatedOrder.orderId &&
          (prevTracked.status !== updatedOrder.status ||
            prevTracked.rawStatus !== (updatedOrder.rawStatus || "") ||
            prevTracked.stageIndex !== nextStageIndex);

        setLiveSelectedOrder({ orderId: selectedOrderId, order: updatedOrder });
        queryClient.setQueryData<Order[]>(
          ["customer-orders", user.id, user.legacySassId],
          (prev) => {
            if (!prev) return [updatedOrder];
            let found = false;
            const next = prev.map((existing) => {
              if (existing.orderId === updatedOrder.orderId || existing.id === updatedOrder.id) {
                found = true;
                return updatedOrder;
              }
              return existing;
            });
            return found ? next : [updatedOrder, ...next];
          },
        );

        if (didProgressChange) {
          triggerStatusUpdatedOrder(updatedOrder.orderId);
          void refreshNotifications();
          if (updatedOrder.status === "delivered" && prevTracked.status !== "delivered") {
            void refreshUser();
          }
        }
      },
      {
        userId: user.id,
        ...(user.legacySassId ? { legacySassId: user.legacySassId } : {}),
      },
    );
  }, [
    user?.id,
    user?.legacySassId,
    selectedOrderId,
    queryClient,
    refreshNotifications,
    refreshUser,
    triggerStatusUpdatedOrder,
  ]);
  const filteredOrders = useMemo(() => orders.filter((order) => {
    if (activeFilter === "active") return ACTIVE_STATUSES.includes(order.status);
    if (activeFilter === "delivered") return order.status === "delivered";
    if (activeFilter === "cancelled") return order.status === "cancelled" || order.status === "returned";
    return true;
  }), [orders, activeFilter]);

  const openOrder = (orderId: string) => {
    void navigate({ to: "/orders", search: { id: orderId } as any });
  };
  const backToOrders = () => {
    void navigate({ to: "/orders", search: {} as any });
  };

  const handleCancelOrder = async (order: Order) => {
    if (!window.confirm(`Cancel order #${order.orderId}?`)) return;
    try {
      await orderService.cancelOrder(order.orderId, user?.id);
      await refreshUser();
      await refreshNotifications();
      toast.success(`Order #${order.orderId} cancelled`);
      await loadOrders();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not cancel this order");
    }
  };

  const handleReturnRequest = async (order: Order) => {
    try {
      await orderService.requestReturn(order.orderId, user?.id);
      toast.success(`Return request for order #${order.orderId} submitted`);
      await loadOrders();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not request a return");
    }
  };

  const handleReorder = async (order: Order) => {
    if (!user) return;
    setIsReordering(true);
    try {
      const result = await orderService.reorder(order, user.id);
      await refreshCart();
      if (result.addedCount > 0) {
        triggerReorderedOrder(order.orderId);
        toast.success(`Added ${result.addedCount} item${result.addedCount === 1 ? "" : "s"} to your cart${result.unavailableCount ? `; ${result.unavailableCount} unavailable` : ""}.`);
        void navigate({ to: "/cart" });
      } else {
        toast.error("None of the products in this order are currently available.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not reorder this order");
    } finally {
      setIsReordering(false);
    }
  };

  const handleDownloadInvoice = (order: Order) => {
    if (order.status !== "delivered") {
      toast.error("The invoice is available only after the order is delivered.");
      return;
    }
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast.error("Allow pop-ups to print or save this invoice.");
      return;
    }
    const escapeHtml = (value: unknown) =>
      String(value ?? "").replace(/[&<>"']/g, (character) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
          character
        ] || character,
      );
    const invoiceDate = formatDate(order.createdAt, true) || "—";
    const rows = order.items
      .map((item, index) => {
        const lineTotal = item.price * item.quantity;
        const hasTaxRate = typeof item.gstRate === "number" && item.gstRate >= 0;
        const taxableValue = hasTaxRate ? lineTotal / (1 + item.gstRate! / 100) : null;
        const taxAmount = taxableValue === null ? null : lineTotal - taxableValue;
        return `<tr>
          <td class="center">${index + 1}</td>
          <td><strong>${escapeHtml(item.name)}</strong><span class="subline">${escapeHtml(`${item.unitSize} ${item.unit}`.trim())}</span></td>
          <td>${escapeHtml(item.hsnCode || "—")}</td>
          <td class="center">${item.quantity}</td>
          <td class="number">${money(item.price)}</td>
          <td class="number">${taxableValue === null ? "—" : money(taxableValue)}</td>
          <td class="center">${hasTaxRate ? `${item.gstRate}%` : "—"}</td>
          <td class="number">${taxAmount === null ? "—" : money(taxAmount)}</td>
          <td class="number strong">${money(lineTotal)}</td>
        </tr>`;
      })
      .join("");
    const discountTotal =
      (order.pricingSummary.productSavings || 0) +
      (order.pricingSummary.couponDiscount || 0) +
      (order.pricingSummary.coinDiscount || 0);
    const taxTotal = order.items.reduce((sum, item) => {
      if (typeof item.gstRate !== "number" || item.gstRate < 0) return sum;
      const lineTotal = item.price * item.quantity;
      return sum + lineTotal - lineTotal / (1 + item.gstRate / 100);
    }, 0);
    const address = order.deliveryAddress;
    const deliveryAddress = [address.houseNo, address.street, address.landmark, address.city, address.pincode]
      .filter(Boolean)
      .join(", ");

    printWindow.document.write(`<!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Tax invoice ${escapeHtml(order.orderId)}</title>
          <style>
            *{box-sizing:border-box}body{margin:0;background:#eef1f4;color:#1c2230;font:12px Arial,sans-serif}
            .page{width:210mm;min-height:297mm;margin:24px auto;padding:12mm;background:#fff;border:1px solid #d4d8df}
            .topline{height:8px;background:#168c86;margin:-12mm -12mm 8mm}
            .titlebar{display:flex;align-items:flex-end;justify-content:space-between;border-bottom:2px solid #26234f;padding-bottom:12px}
            h1{margin:0;color:#26234f;font-size:27px;letter-spacing:.4px}.subtitle{margin-top:5px;color:#566171;font-size:11px}
            .badge{border:1px solid #26234f;color:#26234f;padding:7px 12px;font-size:11px;font-weight:bold;letter-spacing:1.2px}
            .meta{display:grid;grid-template-columns:1fr 1fr 1fr;border:1px solid #aeb5c0;margin-top:12px}
            .meta div{padding:8px 10px;border-right:1px solid #aeb5c0}.meta div:last-child{border-right:0}
            .label{display:block;color:#687282;font-size:9px;font-weight:bold;letter-spacing:.45px;text-transform:uppercase;margin-bottom:4px}
            .parties{display:grid;grid-template-columns:1fr 1fr;margin-top:12px;border:1px solid #aeb5c0}
            .party{padding:10px 12px;min-height:100px}.party+ .party{border-left:1px solid #aeb5c0}
            .party h2{font-size:11px;margin:0 0 8px;color:#26234f;text-transform:uppercase;letter-spacing:.6px}
            .party p{margin:3px 0;line-height:1.4}.gstin{font-weight:bold;letter-spacing:.5px}
            table{width:100%;border-collapse:collapse;margin-top:14px;font-size:10px}
            thead{background:#e7f2f1;color:#202a38}th,td{border:1px solid #aeb5c0;padding:7px 6px;vertical-align:top}
            th{text-align:left;font-size:9px;text-transform:uppercase;letter-spacing:.2px}td.center,th.center{text-align:center}
            td.number,th.number{text-align:right;white-space:nowrap}.subline{display:block;margin-top:4px;color:#697384;font-size:9px}.strong{font-weight:bold}
            .summary{display:grid;grid-template-columns:1fr 230px;gap:16px;margin-top:12px;align-items:start}
            .note{border:1px solid #aeb5c0;padding:10px;color:#485365;line-height:1.5}.totals{width:100%;border-collapse:collapse;margin:0}
            .totals td{padding:6px 8px}.totals td:last-child{text-align:right;white-space:nowrap}.grand td{background:#26234f;color:#fff;font-size:13px;font-weight:bold}
            .words{margin-top:12px;padding:9px 10px;border:1px solid #aeb5c0}.words strong{color:#26234f}
            .footer{display:grid;grid-template-columns:1fr 1fr;margin-top:18px;border:1px solid #aeb5c0;min-height:90px}
            .footer div{padding:10px}.footer div+div{border-left:1px solid #aeb5c0;text-align:right;display:flex;flex-direction:column;justify-content:space-between}
            .signature{border-top:1px solid #697384;padding-top:6px!important;margin:48px 0 0 auto;min-width:170px;text-align:center;color:#586273;font-size:10px}
            .endnote{text-align:center;color:#687282;font-size:9px;margin-top:12px}
            @page{size:A4;margin:0}@media print{body{background:white}.page{width:auto;min-height:297mm;margin:0;border:0;padding:12mm;box-shadow:none}.topline{print-color-adjust:exact;-webkit-print-color-adjust:exact}.grand td{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
          </style>
        </head>
        <body>
          <main class="page">
            <div class="topline"></div>
            <header class="titlebar">
              <div><h1>TAX INVOICE</h1><div class="subtitle">Original for recipient</div></div>
              <div class="badge">GST BILL</div>
            </header>
            <section class="meta">
              <div><span class="label">Invoice number</span><strong>${escapeHtml(order.orderId)}</strong></div>
              <div><span class="label">Invoice date</span><strong>${escapeHtml(invoiceDate)}</strong></div>
              <div><span class="label">Payment</span><strong>${escapeHtml(`${order.payment.method} · ${order.payment.status}`)}</strong></div>
            </section>
            <section class="parties">
              <div class="party">
                <h2>Bill to</h2>
                <p><strong>${escapeHtml(order.customerName)}</strong></p>
                <p>${escapeHtml(order.phone)}</p>
                ${order.buyerGstin ? `<p class="gstin">GSTIN: ${escapeHtml(order.buyerGstin)}</p>` : ""}
              </div>
              <div class="party">
                <h2>Delivery address</h2>
                <p>${escapeHtml(deliveryAddress || "—")}</p>
              </div>
            </section>
            <table>
              <thead><tr><th class="center">#</th><th>Product / service</th><th>HSN / SAC</th><th class="center">Qty</th><th class="number">Rate</th><th class="number">Taxable value</th><th class="center">GST</th><th class="number">GST amount</th><th class="number">Total</th></tr></thead>
              <tbody>${rows}</tbody>
              <tfoot><tr><td colspan="3"><strong>Items total</strong></td><td class="center"><strong>${order.items.reduce((sum, item) => sum + item.quantity, 0)}</strong></td><td></td><td></td><td></td><td class="number"><strong>${money(taxTotal)}</strong></td><td class="number strong">${money(order.items.reduce((sum, item) => sum + item.price * item.quantity, 0))}</td></tr></tfoot>
            </table>
            <section class="summary">
              <div class="note"><strong>Order details</strong><br />Order reference: ${escapeHtml(order.orderId)}<br />Prices include applicable GST where product tax details are available.</div>
              <table class="totals">
                <tbody>
                  <tr><td>Items subtotal</td><td>${money(order.pricingSummary.subtotal)}</td></tr>
                  ${discountTotal ? `<tr><td>Discounts</td><td>−${money(discountTotal)}</td></tr>` : ""}
                  <tr><td>Delivery</td><td>${money(order.pricingSummary.deliveryFee)}</td></tr>
                  <tr class="grand"><td>Total amount</td><td>${money(order.pricingSummary.totalAmount)}</td></tr>
                </tbody>
              </table>
            </section>
            <div class="words"><span class="label">Amount paid / due</span><strong>${money(order.pricingSummary.totalAmount)}</strong></div>
            <footer class="footer"><div><strong>Terms and conditions</strong><p>Thank you for shopping with us.</p></div><div><span>For the seller</span><span class="signature">Authorised signatory</span></div></footer>
            <div class="endnote">Computer generated invoice</div>
          </main>
          <script>window.onload=()=>window.print()</script>
        </body>
      </html>`);
    printWindow.document.close();
  };

  const handleSubmitHelp = async (event: FormEvent) => {
    event.preventDefault();
    if (!user || !selectedOrder || !helpMessage.trim()) return;
    setIsSubmittingHelp(true);
    try {
      await supportService.submitReportedProblem({
        userId: user.id,
        category: helpCategory,
        orderId: selectedOrder.orderId,
        message: helpMessage.trim(),
      });
      toast.success(`Support request for order #${selectedOrder.orderId} submitted`);
      setHelpMessage("");
      setShowHelpModal(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit your request");
    } finally {
      setIsSubmittingHelp(false);
    }
  };

  const openReviewModal = (order: Order) => {
    setReviewRating(5);
    setReviewComment("");
    setReviewOrder(order);
  };

  const handleSubmitReview = async (event: FormEvent) => {
    event.preventDefault();
    if (!user || !reviewOrder) return;
    setIsSubmittingReview(true);
    try {
      const result = await orderService.submitOrderRating({
        orderId: reviewOrder.orderId,
        rating: reviewRating,
        comment: reviewComment.trim(),
        userId: user.id,
      });

      setLiveSelectedOrder((prev) =>
        prev &&
        (prev.order.orderId === reviewOrder.orderId || prev.order.id === reviewOrder.id)
          ? {
              ...prev,
              order: {
                ...prev.order,
                orderRating: result.orderRating,
                rating: result.orderRating.rating,
                ratedAt: result.orderRating.submittedAt,
              },
            }
          : prev,
      );
      queryClient.setQueryData<Order[]>(
        ["customer-orders", user.id, user.legacySassId],
        (prev) =>
          (prev ?? []).map((existing) =>
            existing.orderId === reviewOrder.orderId || existing.id === reviewOrder.id
              ? {
                  ...existing,
                  orderRating: result.orderRating,
                  rating: result.orderRating.rating,
                  ratedAt: result.orderRating.submittedAt,
                }
              : existing,
          ),
      );
      await queryClient.invalidateQueries({ queryKey: ["product-reviews"] });

      const uniqueCount = result.orderRating.ratedProductIds.length;
      toast.success(
        `Thanks for rating Order #${reviewOrder.orderId}! Applied ${reviewRating}★ to ${uniqueCount} product${uniqueCount === 1 ? "" : "s"}.`,
      );
      const ratedId = reviewOrder.orderId;
      setReviewComment("");
      setReviewRating(5);
      setReviewOrder(null);
      triggerJustRatedOrder(ratedId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit your review");
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const loadingRoutePath = selectedOrderId
    ? `/orders?id=${encodeURIComponent(selectedOrderId)}`
    : "/orders";
  const loadingVariant = selectedOrderId ? "details" : "list";

  if ((authLoading || isResolvingIdentity) && !user) {
    return (
      <PageShell>
        <StoreLoadingScreen routePath={loadingRoutePath} label="Restoring your session…" />
        <main className="min-h-[calc(100vh-80px)] bg-surface pb-24 pt-20">
          <div className="mx-auto max-w-[1180px] px-4 py-6 sm:px-6 lg:px-8">
            <LoadingState label="Restoring your session…" variant={loadingVariant} />
          </div>
        </main>
      </PageShell>
    );
  }
  if (!user) {
    return <PageShell><main className="mx-auto max-w-3xl px-4 py-20 pt-20 text-center"><h1 className="text-2xl font-black text-on-surface">Please sign in to view your orders</h1><p className="mx-auto mt-3 max-w-lg text-sm text-on-surface-variant">Sign in to view order details and delivery progress.</p><Link to="/login" search={{ redirect: "/orders" } as any} className="mt-6 inline-flex rounded-xl bg-primary px-5 py-3 text-sm font-bold text-white">Sign In</Link></main></PageShell>;
  }

  return (
    <PageShell>
      {loading && <StoreLoadingScreen routePath={loadingRoutePath} />}
      <main className="min-h-[calc(100vh-80px)] bg-surface pb-24 pt-20">
        <div className="mx-auto max-w-[1180px] px-4 py-3 sm:px-6 lg:px-8">
          <nav aria-label="Breadcrumb" className="mb-5 hidden flex-wrap items-center gap-2 text-xs text-on-surface-variant md:flex">
            <Link to="/" className="hover:text-primary">Home</Link><span>/</span><Link to="/account" className="hover:text-primary">My Account</Link><span>/</span><span className="font-bold text-on-surface">My Orders</span>
          </nav>
          {ordersQuery.isFetching && !loading && orders.length > 0 && (
            <p role="status" className="mb-3 text-xs text-on-surface-variant">Refreshing your latest order details…</p>
          )}

          {loading ? (
            <LoadingState
              label={selectedOrderId ? `Loading order #${selectedOrderId}…` : "Loading your orders…"}
              variant={loadingVariant}
            />
          ) : ordersError ? (
            <div data-testid="orders-error-banner" role="alert" className="mx-auto max-w-xl rounded-3xl border border-red-200 bg-white p-8 text-center">
              <h1 className="text-xl font-black text-on-surface">Unable to load your orders</h1><p className="mt-2 text-sm text-on-surface-variant">{ordersError}</p>
              <button type="button" onClick={() => void loadOrders()} className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white">Retry</button>
            </div>
          ) : selectedOrderId && !selectedOrder ? (
            <section data-testid="order-not-found" className="mx-auto max-w-xl rounded-3xl border border-outline-variant/20 bg-white p-8 text-center shadow-sm">
              <h1 className="text-2xl font-black text-on-surface">Order not found</h1><p className="mt-2 text-sm text-on-surface-variant">This order may not exist or may not belong to your account.</p>
              <button type="button" onClick={backToOrders} className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white">Go to All Orders</button>
            </section>
          ) : selectedOrder ? (
            <OrderDetails
              order={selectedOrder}
              onBack={backToOrders}
              onInvoice={() => handleDownloadInvoice(selectedOrder)}
              onHelp={() => setShowHelpModal(true)}
              onCancel={() => void handleCancelOrder(selectedOrder)}
              onReturn={() => void handleReturnRequest(selectedOrder)}
              onReorder={() => void handleReorder(selectedOrder)}
              onReview={() => openReviewModal(selectedOrder)}
              isReordering={isReordering}
              isJustReordered={reorderedOrderId === selectedOrder.orderId}
              isJustRated={justRatedOrderId === selectedOrder.orderId}
              isJustStatusUpdated={justStatusUpdatedOrderId === selectedOrder.orderId}
            />
          ) : orders.length === 0 ? (
            <section data-testid="empty-orders-view" className="mx-auto max-w-xl rounded-3xl border border-outline-variant/20 bg-white p-10 text-center shadow-sm">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><span className="material-symbols-outlined text-3xl">shopping_bag</span></div>
              <h1 className="mt-4 text-2xl font-black text-on-surface">My Orders</h1><p className="mt-2 text-sm text-on-surface-variant">You have not placed an order yet.</p>
              <Link to="/shop" className="mt-6 inline-flex rounded-xl bg-primary px-5 py-3 text-sm font-bold text-white">Browse Products</Link>
            </section>
          ) : (
            <section data-testid="orders-list-view">
              <div className="mb-4 flex flex-col gap-1.5 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
                <div><h1 className="text-2xl font-black text-on-surface sm:text-3xl">My Orders</h1><p className="mt-1 hidden text-sm text-on-surface-variant sm:block">Review your purchases and open an order for its details.</p></div>
                <p className="text-xs font-semibold text-on-surface-variant sm:text-sm">{orders.length} order{orders.length === 1 ? "" : "s"}</p>
              </div>
              <div className="mb-4 flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none sm:flex-wrap sm:gap-2" role="tablist" aria-label="Filter orders">
                <FilterButton active={activeFilter === "all"} onClick={() => setActiveFilter("all")}>
                  <span className="sm:hidden">All ({orders.length})</span>
                  <span className="hidden sm:inline">All Orders ({orders.length})</span>
                </FilterButton>
                <FilterButton active={activeFilter === "active"} onClick={() => setActiveFilter("active")}>
                  <span className="sm:hidden">Active ({activeOrdersCount})</span>
                  <span className="hidden sm:inline">Active / In Transit ({activeOrdersCount})</span>
                </FilterButton>
                <FilterButton active={activeFilter === "delivered"} onClick={() => setActiveFilter("delivered")}>
                  <span className="sm:hidden">Delivered ({deliveredOrdersCount})</span>
                  <span className="hidden sm:inline">Delivered ({deliveredOrdersCount})</span>
                </FilterButton>
                <FilterButton active={activeFilter === "cancelled"} onClick={() => setActiveFilter("cancelled")}>
                  <span className="sm:hidden">Cancelled ({cancelledOrdersCount})</span>
                  <span className="hidden sm:inline">Cancelled ({cancelledOrdersCount})</span>
                </FilterButton>
              </div>
              {filteredOrders.length === 0 ? <div className="rounded-2xl border border-outline-variant/20 bg-white p-8 text-center text-sm text-on-surface-variant">No orders match this filter.</div> : (
                <div className="space-y-3" data-testid="orders-list">
                  {filteredOrders.map((order, index) => (
                    <div key={order.orderId} className={index >= 4 ? "deferred-card" : undefined}>
                      <OrderCard
                        order={order}
                        onOpen={() => openOrder(order.orderId)}
                        onReorder={() => void handleReorder(order)}
                        onRate={() => openReviewModal(order)}
                        isReordering={isReordering}
                        isJustReordered={reorderedOrderId === order.orderId}
                        isJustRated={justRatedOrderId === order.orderId}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </main>

      {showHelpModal && selectedOrder && <Dialog title={`Need help with #${selectedOrder.orderId}`} onClose={() => setShowHelpModal(false)}>
        <form onSubmit={handleSubmitHelp} className="space-y-4">
          <label className="block text-sm font-semibold">Issue type<select value={helpCategory} onChange={(event) => setHelpCategory(event.target.value)} className="mt-1 w-full rounded-xl border border-outline-variant/30 bg-white px-3 py-2.5"><option>Delivery Query</option><option>Damaged / Missing Item</option><option>Address Change</option><option>Payment Query</option><option>Quality Concern</option></select></label>
          <label className="block text-sm font-semibold">How can we help?<textarea required rows={4} value={helpMessage} onChange={(event) => setHelpMessage(event.target.value)} className="mt-1 w-full rounded-xl border border-outline-variant/30 bg-white px-3 py-2.5" /></label>
          <DialogActions onClose={() => setShowHelpModal(false)} busy={isSubmittingHelp} submitLabel="Submit Request" />
        </form>
      </Dialog>}

      {reviewOrder && (() => {
        const uniqueOrderProducts = extractUniqueOrderProducts(reviewOrder.items);
        return (
          <Dialog title={`Rate order #${reviewOrder.orderId}`} onClose={() => setReviewOrder(null)}>
            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold text-on-surface">Your rating</p>
                  <span className="text-xs font-bold text-primary">
                    {reviewRating} / 5 · {RATING_LABELS[reviewRating - 1] || "Excellent"}
                  </span>
                </div>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`${star} stars`}
                      aria-pressed={reviewRating === star}
                      onClick={() => setReviewRating(star)}
                      className={`text-3xl transition-transform hover:scale-110 ${reviewRating >= star ? "text-amber-500" : "text-slate-300"}`}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>
              {uniqueOrderProducts.length > 0 && (
                <div className="rounded-2xl border border-primary/15 bg-primary/5 p-3">
                  <p className="text-xs font-bold text-primary">
                    Applies your {reviewRating}★ rating to all {uniqueOrderProducts.length} product{uniqueOrderProducts.length === 1 ? "" : "s"} in this order:
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {uniqueOrderProducts.slice(0, 5).map((item) => (
                      <li
                        key={item.productId}
                        className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-on-surface border border-outline-variant/20"
                      >
                        {item.name}
                      </li>
                    ))}
                    {uniqueOrderProducts.length > 5 && (
                      <li className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-on-surface-variant border border-outline-variant/20">
                        +{uniqueOrderProducts.length - 5} more
                      </li>
                    )}
                  </ul>
                </div>
              )}
              <label className="block text-sm font-semibold text-on-surface">
                Feedback <span className="font-normal text-xs text-on-surface-variant">(optional)</span>
                <textarea
                  rows={3}
                  maxLength={1000}
                  placeholder="Share feedback about product freshness, packing, or delivery..."
                  value={reviewComment}
                  onChange={(event) => setReviewComment(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-outline-variant/30 bg-white px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <DialogActions onClose={() => setReviewOrder(null)} busy={isSubmittingReview} submitLabel="Submit Rating" />
            </form>
          </Dialog>
        );
      })()}
    </PageShell>
  );
}

function PageShell({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-surface font-body-md text-on-surface antialiased"><StoreHeader />{children}<StoreFooter /><BottomNav /></div>;
}

function LoadingState({
  label,
  variant = "list",
}: {
  label: string;
  variant?: "list" | "details";
}) {
  if (variant === "details") {
    return (
      <div data-testid="order-details-loading-skeleton" className="space-y-5 animate-pulse">
        <div className="h-10 w-36 rounded-xl bg-surface-container-low" />
        <div className="rounded-3xl border border-outline-variant/15 bg-white p-5 sm:p-6 space-y-3">
          <div className="h-3 w-28 rounded bg-surface-container-low" />
          <div className="h-7 w-48 rounded bg-surface-container-low" />
          <div className="h-5 w-60 rounded bg-surface-container-low" />
        </div>
        <div className="grid gap-5 lg:grid-cols-5">
          <div className="space-y-5 lg:col-span-3">
            <div className="rounded-3xl border border-outline-variant/15 bg-white p-5 sm:p-6 space-y-4">
              <div className="h-5 w-40 rounded bg-surface-container-low" />
              {Array.from({ length: 6 }, (_, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <div className="h-6 w-6 rounded-full bg-surface-container-low" />
                  <div className="h-4 w-44 rounded bg-surface-container-low" />
                </div>
              ))}
            </div>
            <div className="rounded-3xl border border-outline-variant/15 bg-white p-5 sm:p-6 space-y-3">
              <div className="h-5 w-32 rounded bg-surface-container-low" />
              <div className="h-16 w-full rounded-xl bg-surface-container-low" />
            </div>
          </div>
          <div className="space-y-5 lg:col-span-2">
            <div className="h-48 rounded-3xl border border-outline-variant/15 bg-white p-5 sm:p-6" />
            <div className="h-44 rounded-3xl border border-outline-variant/15 bg-white p-5 sm:p-6" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="orders-list-loading-skeleton">
      <div className="mb-5">
        <h1 className="text-2xl font-black text-on-surface">My Orders</h1>
        <p role="status" className="mt-1 text-xs text-on-surface-variant">{label}</p>
      </div>
      <div className="space-y-3 animate-pulse">
        {Array.from({ length: 3 }, (_, idx) => (
          <div
            key={idx}
            className="h-32 rounded-2xl border border-outline-variant/15 bg-white p-4 shadow-xs space-y-3"
          >
            <div className="h-4 w-44 rounded bg-surface-container-low" />
            <div className="h-14 w-full rounded-xl bg-surface-container-low" />
          </div>
        ))}
      </div>
    </div>
  );
}

function FilterButton({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return <button type="button" role="tab" aria-selected={active} onClick={onClick} className={`shrink-0 whitespace-nowrap rounded-full px-3 py-2 text-xs font-bold transition-colors sm:px-4 sm:py-2.5 ${active ? "bg-primary text-white shadow-xs" : "border border-outline-variant/20 bg-white text-on-surface-variant hover:text-primary"}`}>{children}</button>;
}

function OrderCard({ order, onOpen, onReorder, onRate, isReordering, isJustReordered = false, isJustRated = false }: { order: Order; onOpen: () => void; onReorder: () => void; onRate: () => void; isReordering: boolean; isJustReordered?: boolean; isJustRated?: boolean }) {
  const itemCount = order.items.reduce((count, item) => count + item.quantity, 0);
  const placedAt = formatDate(order.createdAt, true);
  const productsToShow = order.items.slice(0, 2);
  const imageLimit = order.items.length > 4 ? 3 : 4;
  const moreImages = Math.max(order.items.length - imageLimit, 0);
  const existingRating = getOrderRatingRecord(order);
  const canRate = order.status === "delivered" && !existingRating;
  return <article data-testid={`order-history-card-${order.orderId}`} tabIndex={0} onClick={onOpen} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onOpen(); } }} className="cursor-pointer overflow-hidden rounded-2xl border border-outline-variant/20 bg-white shadow-sm transition-colors hover:border-primary/40 hover:shadow-md">
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-outline-variant/15 bg-surface-container-lowest px-4 py-3 sm:px-5">
      <div className="flex min-w-0 flex-wrap items-center gap-2"><h2 className="text-sm font-extrabold text-on-surface">Order #{order.orderId}</h2><span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${statusClasses(order)}`}>{getDisplayStatus(order)}</span>{existingRating && <span data-testid={`order-rated-badge-${order.orderId}`} className={`inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-black text-amber-900 ${isJustRated ? "action-badge-stamp ring-2 ring-amber-300/70" : ""}`}>★ {existingRating.rating}/5 Rated</span>}</div>
      <time className="text-xs text-on-surface-variant">{placedAt || "Date unavailable"}</time>
    </header>
    <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_210px] lg:items-center">
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,296px)_minmax(0,1fr)] sm:items-start">
        <div className="grid grid-cols-4 gap-2 sm:w-[296px] sm:shrink-0" aria-label={`${order.items.length} products in this order`}>
          {order.items.slice(0, imageLimit).map((item, index) => {
            return <div key={`${item.productId}-${item.unitSize}-${index}`} className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-outline-variant/15 bg-white p-0.5 sm:h-[68px] sm:w-[68px]">
              <OrderProductImage item={item} className="h-full w-full object-contain" />
            </div>;
          })}
          {moreImages > 0 && <span className="flex aspect-square w-full items-center justify-center rounded-xl border border-outline-variant/15 bg-surface-container-low px-1 text-center text-xs font-extrabold text-on-surface-variant sm:h-[68px] sm:w-[68px]">+{moreImages} more</span>}
        </div>
        <div className="min-w-0 flex-1">
          <ul className="space-y-2">
            {productsToShow.map((item, index) => <li key={`${item.productId}-${item.unitSize}-${index}`} className="min-w-0">
              <p className="whitespace-normal break-words text-sm font-bold text-on-surface">{item.name}</p>
              <p className="mt-0.5 text-xs text-on-surface-variant">{[item.unitSize, item.unit].filter(Boolean).join(" ") || "Variant unavailable"} · Qty {item.quantity} · {money(item.price)} each</p>
            </li>)}
          </ul>
          {order.items.length > productsToShow.length && <p className="mt-2 text-xs font-semibold text-primary">+{order.items.length - productsToShow.length} more product{order.items.length - productsToShow.length === 1 ? "" : "s"} in this order</p>}
          <p className="mt-3 text-xs text-on-surface-variant">{getOrderStatusMessage(order)}</p>
          <p className="mt-1 text-xs font-semibold text-on-surface-variant">{order.payment.method.toUpperCase()} · {order.payment.status}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/15 pt-3 sm:justify-end lg:flex-col lg:items-stretch lg:border-t-0 lg:border-l lg:pl-5 lg:pt-0">
        <div className="lg:text-right"><p className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">{itemCount} item{itemCount === 1 ? "" : "s"}</p><p className="mt-0.5 text-lg font-black text-on-surface">{money(order.pricingSummary.totalAmount)}</p></div>
        <div className="flex flex-wrap gap-2">
          {canRate && (
            <button
              type="button"
              data-testid={`rate-order-button-${order.orderId}`}
              onClick={(event) => {
                event.stopPropagation();
                onRate();
              }}
              className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              <span>★</span>Rate Order
            </button>
          )}
          <button type="button" aria-label="Reorder" disabled={isReordering} onClick={(event) => { event.stopPropagation(); onReorder(); }} className={`inline-flex min-h-10 items-center justify-center rounded-xl border px-3 py-2 text-xs font-bold transition-all disabled:opacity-60 ${isJustReordered ? "action-pop-sparkle border-emerald-400 bg-emerald-50 text-emerald-800" : "border-primary/30 text-primary hover:bg-primary/5"}`}>{isJustReordered ? "Added to Cart ✓" : "Reorder"}</button>
          <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(); }} className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary-container" aria-label={`View details for order ${order.orderId}`}>
            View Details<span className="material-symbols-outlined text-base">arrow_forward</span>
          </button>
        </div>
      </div>
    </div>
  </article>;
}

function formatPaymentMethodDisplay(method: string): string {
  const normalized = (method || "").trim().toLowerCase();
  if (normalized === "cod") return "Cash on Delivery (COD)";
  if (normalized === "online" || normalized === "upi") return "Online Payment";
  return method ? method.toUpperCase() : "Cash on Delivery";
}

function formatPaymentStatusDisplay(status: string, method: string): {
  label: string;
  toneClass: string;
} {
  const normalized = (status || "").trim().toLowerCase();
  if (normalized === "paid" || normalized === "captured" || normalized === "completed") {
    return { label: "Paid", toneClass: "bg-emerald-100 text-emerald-800" };
  }
  if (normalized.includes("refund")) {
    return { label: status, toneClass: "bg-sky-100 text-sky-800" };
  }
  if (normalized === "failed") {
    return { label: "Failed", toneClass: "bg-rose-100 text-rose-800" };
  }
  if (normalized === "pending_cod" || normalized === "pending" || method.toLowerCase() === "cod") {
    return { label: "Pending Collection", toneClass: "bg-amber-100 text-amber-900" };
  }
  return {
    label: status ? status.replace(/[_-]+/g, " ") : "Pending",
    toneClass: "bg-amber-100 text-amber-900",
  };
}

function OrderDetails({ order, onBack, onInvoice, onHelp, onCancel, onReturn, onReorder, onReview, isReordering, isJustReordered = false, isJustRated = false, isJustStatusUpdated = false }: {
  order: Order;
  onBack: () => void;
  onInvoice: () => void;
  onHelp: () => void;
  onCancel: () => void;
  onReturn: () => void;
  onReorder: () => void;
  onReview: () => void;
  isReordering: boolean;
  isJustReordered?: boolean;
  isJustRated?: boolean;
  isJustStatusUpdated?: boolean;
}) {
  const itemCount = order.items.reduce((count, item) => count + item.quantity, 0);
  const address = [order.deliveryAddress.houseNo, order.deliveryAddress.street, order.deliveryAddress.landmark, order.deliveryAddress.city, order.deliveryAddress.pincode].filter(Boolean).join(", ");
  const canCancel = order.status === "pending" || order.status === "processing";
  const canReturn = canRequestReturn(order);
  const timeline = buildOrderTimeline(order);
  const existingRating = getOrderRatingRecord(order);
  const uniqueProductCount = extractUniqueOrderProducts(order.items).length;
  const displayStatus = getDisplayStatus(order);
  const stageIndex = resolveReachedStageIndex(order, true);
  const isLiveTracking =
    !isFailedOrder(order) &&
    order.status !== "delivered" &&
    order.status !== "cancelled" &&
    order.status !== "returned";
  const paymentMethodText = formatPaymentMethodDisplay(order.payment.method);
  const paymentStatusBadge = formatPaymentStatusDisplay(order.payment.status, order.payment.method);
  const primaryTimestamp =
    formatDate(order.deliveredAt || order.cancelledAt || order.createdAt, true) || "Date unavailable";
  const placedTimestamp = formatDate(order.createdAt, true) || "date unavailable";

  const heroBannerTone =
    isFailedOrder(order) || order.status === "cancelled" || order.status === "returned"
      ? "border-rose-200/80 bg-rose-50/70"
      : stageIndex >= 5
        ? "border-emerald-200/80 bg-emerald-50/75"
        : stageIndex >= 3
          ? "border-blue-200/80 bg-blue-50/70"
          : "border-amber-200/80 bg-amber-50/70";

  const statusPillIcon =
    isFailedOrder(order) || order.status === "cancelled" || order.status === "returned"
      ? "cancel"
      : stageIndex >= 5
        ? "check_circle"
        : stageIndex >= 3
          ? "local_shipping"
          : "schedule";

  return (
    <section data-testid="order-details-view" className="space-y-3.5 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-outline-variant/25 bg-white px-3 py-2 text-xs font-bold text-on-surface hover:border-primary/50 sm:px-4 sm:py-2.5 sm:text-sm"
        >
          <span className="material-symbols-outlined text-base">arrow_back</span>
          Go to All Orders
        </button>
        <h1 className="break-all text-base font-black text-on-surface sm:text-xl">
          Order #{order.orderId}
        </h1>
      </div>

      {/* Top Status & Quick Action Summary Card */}
      <header
        data-testid="order-details-summary-card"
        className={`rounded-2xl border p-3.5 shadow-sm sm:rounded-3xl sm:p-5 ${heroBannerTone}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black ${statusClasses(order)}`}
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              {statusPillIcon}
            </span>
            {displayStatus}
          </span>
          <span className="text-xs font-bold text-on-surface">{primaryTimestamp}</span>
        </div>

        <p className="mt-2 text-xs text-on-surface-variant">
          Placed on {placedTimestamp} ·{" "}
          {order.payment.method.toLowerCase() === "cod" ? "Cash on Delivery" : "Online Payment"}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {(() => {
            const hasDownloadInvoice = order.status === "delivered";
            const visibleCount =
              2 + (hasDownloadInvoice ? 1 : 0) + (canCancel ? 1 : 0) + (canReturn ? 1 : 0);
            const spanReorderRow = visibleCount % 2 === 1;

            return (
              <>
                {hasDownloadInvoice && (
                  <button
                    type="button"
                    onClick={onInvoice}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/30 bg-white px-2.5 py-2 text-xs font-bold text-on-surface transition-colors hover:border-primary/50"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      receipt_long
                    </span>
                    <span>Download Invoice</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onHelp}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/30 bg-white px-2.5 py-2 text-xs font-bold text-on-surface transition-colors hover:border-primary/50"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    chat_bubble_outline
                  </span>
                  <span>Need Help?</span>
                </button>
                {canCancel && (
                  <button
                    data-testid="cancel-order-button"
                    type="button"
                    onClick={onCancel}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-2.5 py-2 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-50"
                  >
                    Cancel Order
                  </button>
                )}
                {canReturn && (
                  <button
                    type="button"
                    onClick={onReturn}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-white px-2.5 py-2 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-50"
                  >
                    Request Return
                  </button>
                )}
                <button
                  type="button"
                  data-testid="summary-reorder-button"
                  disabled={isReordering}
                  onClick={onReorder}
                  className={`${
                    spanReorderRow ? "col-span-2 sm:col-span-1" : "col-span-1"
                  } inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
                    isJustReordered
                      ? "action-pop-sparkle border-emerald-400 bg-emerald-100 text-emerald-800"
                      : "border-primary bg-white text-primary hover:bg-primary/5"
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    autorenew
                  </span>
                  <span>
                    {isReordering ? "Adding items…" : isJustReordered ? "Added to Cart ✓" : "Reorder"}
                  </span>
                </button>
              </>
            );
          })()}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-5 lg:items-start lg:gap-5">
        {/* 1. Order Status Timeline */}
        <section
          data-testid="order-progress-timeline"
          className={`order-1 rounded-2xl border bg-white p-4 shadow-xs transition-all duration-300 sm:rounded-3xl sm:p-6 lg:order-none lg:col-span-3 ${
            isJustStatusUpdated
              ? "border-emerald-400 ring-2 ring-emerald-400/35"
              : "border-outline-variant/20"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-extrabold text-on-surface sm:text-lg">
                Order Status Timeline
              </h2>
              {/* {isLiveTracking && (
                <span
                  data-testid="order-live-indicator"
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700"
                  title="Order progress updates automatically when status changes"
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" />
                  Live
                </span>
              )} */}
            </div>
            <span className="text-[11px] font-bold text-primary transition-colors duration-300 sm:text-xs">{displayStatus}</span>
          </div>
          <ol className="mt-3.5 space-y-0 sm:mt-5">
            {timeline.map((entry, index) => (
              <li
                key={entry.key}
                className="relative flex items-start gap-3 pb-3.5 last:pb-0 sm:gap-4 sm:pb-5"
              >
                {index < timeline.length - 1 && (
                  <span
                    className={`absolute bottom-0 left-[9px] top-5 w-0.5 transition-colors duration-300 sm:left-[11px] sm:top-6 ${
                      entry.state === "completed" ? "bg-emerald-400" : "bg-outline-variant/30"
                    }`}
                  />
                )}
                <span
                  className={`relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black transition-all duration-300 sm:h-6 sm:w-6 sm:text-xs ${
                    entry.state === "completed"
                      ? "bg-emerald-600 text-white"
                      : entry.state === "current"
                        ? "bg-primary text-white ring-4 ring-primary/15"
                        : "border border-outline-variant/50 bg-white text-outline"
                  }`}
                >
                  {entry.state === "completed" ? "✓" : index + 1}
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p
                      className={`text-xs font-bold sm:text-sm ${
                        entry.state === "pending" ? "text-on-surface-variant" : "text-on-surface"
                      }`}
                    >
                      {entry.label}
                    </p>
                    {entry.timestamp && (
                      <time
                        dateTime={entry.timestamp}
                        className="shrink-0 text-[11px] text-on-surface-variant sm:text-xs"
                      >
                        {formatDate(entry.timestamp, true)}
                      </time>
                    )}
                  </div>
                  {entry.state === "current" && (
                    <p className="mt-0.5 text-[11px] font-semibold text-primary">Current status</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* 2. Items in this Order */}
        <section
          data-testid="order-items-card"
          className="order-2 rounded-2xl border border-outline-variant/20 bg-white p-4 shadow-xs sm:rounded-3xl sm:p-6 lg:order-none lg:col-span-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-extrabold text-on-surface sm:text-lg">
              Items in this Order ({itemCount} item{itemCount === 1 ? "" : "s"})
            </h2>
            <span className="shrink-0 text-sm font-black text-on-surface sm:text-base">
              {money(order.pricingSummary.totalAmount)}
            </span>
          </div>
          <ul className="mt-3 divide-y divide-outline-variant/15 sm:mt-4">
            {order.items.map((item, index) => (
              <li
                key={`${item.productId}-${item.unitSize}-${index}`}
                className="flex items-center gap-3 py-3 first:pt-1 last:pb-0 sm:items-start sm:py-4"
              >
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-outline-variant/15 bg-white p-1 sm:h-16 sm:w-16">
                  <OrderProductImage
                    item={item}
                    alt={`${item.name} product image`}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-xs font-bold leading-snug text-on-surface sm:text-sm">
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-on-surface-variant sm:text-xs">
                    {[item.unitSize, item.unit].filter(Boolean).join(" ") || "Standard"} · Qty{" "}
                    {item.quantity} · {money(item.price)} each
                  </p>
                </div>
                <p className="shrink-0 whitespace-nowrap text-xs font-extrabold text-on-surface sm:text-sm">
                  {money(item.price * item.quantity)}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* 3 & 4. Delivery Information, Payment Summary, and Desktop Actions */}
        <aside className="order-3 space-y-3.5 sm:space-y-5 lg:order-none lg:col-span-2 lg:col-start-4 lg:row-start-1 lg:row-span-3">
          <section
            data-testid="order-delivery-info-card"
            className="rounded-2xl border border-outline-variant/20 bg-white p-4 shadow-xs sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                location_on
              </span>
              <h2 className="text-sm font-extrabold text-on-surface sm:text-base">
                Delivery Information
              </h2>
            </div>
            <dl className="mt-3 space-y-2.5 text-xs sm:mt-4 sm:space-y-3 sm:text-sm">
              <InfoRow label="Delivery Slot" value={order.delivery.slot || order.delivery.type} />
              <InfoRow
                label="Customer"
                value={[order.customerName, order.phone].filter(Boolean).join(" · ")}
              />
              <InfoRow label="Delivery Address" value={address || "Address unavailable"} />
            </dl>
            {typeof order.deliveryAddress.lat === "number" &&
              typeof order.deliveryAddress.lng === "number" && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${order.deliveryAddress.lat},${order.deliveryAddress.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                >
                  <span className="material-symbols-outlined text-sm" aria-hidden="true">
                    location_on
                  </span>
                  Open delivery point on map
                </a>
              )}
          </section>

          <section
            data-testid="order-payment-summary-card"
            className="rounded-2xl border border-outline-variant/20 bg-white p-4 shadow-xs sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                receipt_long
              </span>
              <h2 className="text-sm font-extrabold text-on-surface sm:text-base">
                Payment Summary
              </h2>
            </div>
            <div className="mt-3 space-y-2 text-xs sm:mt-4 sm:space-y-2.5 sm:text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Payment Method</span>
                <span className="inline-flex flex-wrap items-center justify-end gap-1.5 font-semibold text-on-surface">
                  <span>{paymentMethodText}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${paymentStatusBadge.toneClass}`}
                  >
                    {paymentStatusBadge.label}
                  </span>
                </span>
              </div>
              <InfoRow label="Items Subtotal" value={money(order.pricingSummary.subtotal)} />
              {order.pricingSummary.productSavings > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Product Savings</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                    <span>−{money(order.pricingSummary.productSavings)}</span>
                    <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      Saved
                    </span>
                  </span>
                </div>
              )}
              {order.pricingSummary.couponDiscount > 0 && (
                <InfoRow
                  label="Coupon Discount"
                  value={`−${money(order.pricingSummary.couponDiscount)}`}
                />
              )}
              {order.pricingSummary.coinDiscount > 0 && (
                <InfoRow
                  label="Coin Discount"
                  value={`−${money(order.pricingSummary.coinDiscount)}`}
                />
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Delivery Charge</span>
                <span
                  className={`font-bold ${
                    order.pricingSummary.deliveryFee === 0 ? "text-emerald-700" : "text-on-surface"
                  }`}
                >
                  {order.pricingSummary.deliveryFee === 0
                    ? "FREE"
                    : money(order.pricingSummary.deliveryFee)}
                </span>
              </div>
              <div className="border-t border-outline-variant/20 pt-2.5 sm:pt-3">
                <InfoRow label="Order Total" value={money(order.pricingSummary.totalAmount)} strong />
              </div>
            </div>
          </section>

          <section className="hidden rounded-3xl border border-outline-variant/20 bg-white p-6 shadow-xs lg:block">
            <h2 className="text-base font-extrabold text-on-surface">Order Actions</h2>
            <div className="mt-4 flex flex-col gap-2">
              {order.status === "delivered" && !existingRating && (
                <button
                  data-testid="rate-order-action-button"
                  type="button"
                  onClick={onReview}
                  className="rounded-xl border border-outline-variant/25 px-4 py-2.5 text-left text-sm font-bold text-on-surface hover:border-primary/50"
                >
                  Rate Order
                </button>
              )}
              {order.status === "delivered" && existingRating && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900">
                  Rated ★ {existingRating.rating}/5
                </div>
              )}
              <button
                data-testid="reorder-button"
                type="button"
                disabled={isReordering}
                onClick={onReorder}
                className="rounded-xl bg-primary px-4 py-2.5 text-left text-sm font-bold text-white hover:bg-primary-container disabled:opacity-60"
              >
                {isReordering ? "Adding items…" : "Reorder"}
              </button>
            </div>
          </section>
        </aside>

        {/* 5. Order Rating (after Payment Summary on mobile, left column on desktop) */}
        {order.status === "delivered" && (
          <div className="order-4 lg:order-none lg:col-span-3">
            {existingRating ? (
              <section
                data-testid="order-submitted-rating-card"
                className={`rounded-2xl border border-outline-variant/20 bg-white p-4 shadow-xs sm:rounded-3xl sm:border-amber-200/80 sm:bg-amber-50/70 sm:p-6 ${
                  isJustRated ? "action-card-flash ring-2 ring-amber-300/60" : ""
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[18px] text-amber-500" aria-hidden="true">
                      star_outline
                    </span>
                    <h2 className="text-sm font-extrabold text-on-surface sm:text-base">
                      Your Order Rating
                    </h2>
                    {isJustRated && (
                      <span className="action-badge-stamp rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800">
                        Rated ✓
                      </span>
                    )}
                  </div>
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-black text-amber-900 sm:text-xs">
                    ★ {existingRating.rating} / 5
                  </span>
                </div>
                <div
                  className="mt-2 flex flex-wrap items-center gap-1.5 text-amber-500"
                  aria-label={`Rated ${existingRating.rating} out of 5 stars`}
                >
                  {[1, 2, 3, 4, 5].map((star) => (
                    <span
                      key={star}
                      style={
                        star <= existingRating.rating && isJustRated
                          ? { animationDelay: `${(star - 1) * 70}ms` }
                          : undefined
                      }
                      className={
                        star <= existingRating.rating
                          ? `text-base sm:text-lg text-amber-500 ${isJustRated ? "action-star-wave" : ""}`
                          : "text-base sm:text-lg text-slate-300"
                      }
                    >
                      ★
                    </span>
                  ))}
                  {existingRating.comment && (
                    <span className="ml-1 text-xs font-semibold text-on-surface sm:text-sm">
                      — {existingRating.comment}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] text-on-surface-variant sm:text-xs">
                  {formatDate(existingRating.submittedAt, true)
                    ? `Feedback submitted on ${formatDate(existingRating.submittedAt, true)} · `
                    : ""}
                  Applied to {existingRating.ratedProductIds.length || uniqueProductCount} product
                  {(existingRating.ratedProductIds.length || uniqueProductCount) === 1 ? "" : "s"}
                </p>
              </section>
            ) : (
              <section className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between sm:rounded-3xl sm:p-5">
                <div>
                  <h2 className="text-sm font-extrabold text-on-surface sm:text-base">
                    Rate your delivered order
                  </h2>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    Your star rating will apply to all {uniqueProductCount} product
                    {uniqueProductCount === 1 ? "" : "s"} in this order.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="rate-delivered-order-cta"
                  onClick={onReview}
                  className="shrink-0 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-white hover:bg-primary-container"
                >
                  ★ Rate Order
                </button>
              </section>
            )}
          </div>
        )}

        {/* 6. Mobile Bottom Dual Action Bar */}
        <div
          data-testid="mobile-order-bottom-actions"
          className="order-5 grid grid-cols-2 gap-2.5 rounded-2xl border border-outline-variant/20 bg-white p-2.5 shadow-sm lg:hidden"
        >
          <a
            href="https://api.whatsapp.com/send?phone=916385860638"
            target="_blank"
            rel="noreferrer"
            className="flex min-h-11 items-center gap-2 rounded-xl border border-outline-variant/30 bg-white px-3 py-2 text-left transition-colors hover:border-emerald-400"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-[#25D366]" fill="currentColor" aria-hidden="true">
              <path d="M12.04 2a9.94 9.94 0 0 0-8.52 15.06L2.2 22l5.08-1.29A10 10 0 1 0 12.04 2Zm0 18.18a8.1 8.1 0 0 1-4.13-1.13l-.3-.18-3.02.77.8-2.94-.2-.31a8.17 8.17 0 1 1 6.85 3.79Zm4.48-6.12c-.25-.12-1.48-.73-1.71-.81-.23-.08-.4-.12-.57.12-.17.25-.65.81-.8.98-.14.16-.29.18-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.48-1.38-1.73-.15-.25-.02-.39.1-.51.1-.1.25-.29.37-.43.12-.14.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.57-1.37-.78-1.88-.2-.49-.41-.42-.57-.43h-.49c-.17 0-.43.06-.66.31-.23.25-.87.85-.87 2.08s.89 2.41 1.01 2.58c.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.53.59.19 1.12.16 1.55.1.47-.07 1.48-.61 1.69-1.2.21-.59.21-1.1.15-1.2-.06-.1-.23-.16-.48-.29Z" />
            </svg>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[11px] font-bold text-on-surface">WhatsApp Help</p>
              <p className="truncate text-[10px] text-on-surface-variant">+91 63858 60638</p>
            </div>
          </a>
          <button
            type="button"
            data-testid="mobile-reorder-items-button"
            disabled={isReordering}
            onClick={onReorder}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-primary-container disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              autorenew
            </span>
            <span>{isReordering ? "Adding items…" : "Reorder Items"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}

function InfoRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className="flex items-start justify-between gap-3"><dt className="shrink-0 text-on-surface-variant">{label}</dt><dd className={`min-w-0 break-words text-right ${strong ? "font-black text-on-surface" : "font-semibold text-on-surface"}`}>{value}</dd></div>;
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6"><header className="mb-5 flex items-center justify-between gap-3"><h2 className="text-lg font-extrabold text-on-surface">{title}</h2><button type="button" onClick={onClose} aria-label="Close" className="rounded-lg px-2 py-1 text-xl text-on-surface-variant hover:bg-surface-container">×</button></header>{children}</section></div>;
}

function DialogActions({ onClose, busy, submitLabel }: { onClose: () => void; busy: boolean; submitLabel: string }) {
  return <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={onClose} className="rounded-xl border border-outline-variant/30 px-4 py-2.5 text-sm font-bold">Close</button><button type="submit" disabled={busy} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">{busy ? "Submitting…" : submitLabel}</button></div>;
}
