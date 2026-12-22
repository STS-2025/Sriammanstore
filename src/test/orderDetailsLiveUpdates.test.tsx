import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { authManager } from "../services/authAdapter";
import { orderService } from "../services/orderService";
import {
  productionOrderReader,
  setProductionOrderReaderOverride,
} from "../services/productionOrderReader";
import { Route as __OrdersPageRoute } from "../routes/orders";
const OrdersPage = (__OrdersPageRoute as any).options?.component ?? (__OrdersPageRoute as any).component;
import type { Order, User } from "../types";

const { mockSearch, mockNavigate, mockRefreshNotifications, mockRefreshUser } = vi.hoisted(() => ({
  mockSearch: { id: "ORD-LIVE-001" as string | undefined, placed: undefined as string | undefined },
  mockNavigate: vi.fn(),
  mockRefreshNotifications: vi.fn(async () => undefined),
  mockRefreshUser: vi.fn(async () => undefined),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useSearch: () => mockSearch,
  useNavigate: () => mockNavigate,
  Link: ({ children, to, className, ...props }: any) => (
    <a href={to} className={className} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("../components/layout/StoreHeader", () => ({
  StoreHeader: () => <div data-testid="store-header">StoreHeader</div>,
}));
vi.mock("../components/layout/BottomNav", () => ({
  BottomNav: () => <div data-testid="bottom-nav">BottomNav</div>,
}));
vi.mock("../components/layout/StoreFooter", () => ({
  StoreFooter: () => <div data-testid="store-footer">StoreFooter</div>,
}));

const TEST_USER: User = {
  id: "ONCUS0000010",
  name: "Ramesh Kumar",
  phone: "+919840010001",
  email: "ramesh@example.com",
  coins: 320,
  isVIP: false,
  legacySassId: "SASS0000010",
} as unknown as User;

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: TEST_USER,
    isLoading: false,
    isResolvingIdentity: false,
    refreshUser: mockRefreshUser,
  }),
  AuthProvider: ({ children }: any) => <>{children}</>,
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({ refreshCart: vi.fn() }),
}));

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({ refreshNotifications: mockRefreshNotifications }),
}));

function makeLiveOrder(overrides: Record<string, unknown> = {}): Order {
  return {
    id: "ORD-LIVE-001",
    orderId: "ORD-LIVE-001",
    userId: TEST_USER.id,
    customerName: TEST_USER.name,
    phone: TEST_USER.phone,
    status: "pending",
    createdAt: "2026-12-15T10:00:00.000Z",
    deliveryAddress: {
      houseNo: "14/2",
      street: "Amman Kovil Street",
      city: "Gobichettipalayam",
      pincode: "638452",
    },
    delivery: {
      type: "standard",
      slot: "Evening (4 PM - 7 PM)",
    },
    payment: {
      method: "cod",
      status: "pending_cod",
    },
    items: [
      {
        productId: "prod-1",
        name: "Sakthi Sambar Powder",
        unit: "g",
        unitSize: "50",
        price: 20,
        quantity: 2,
        image: "/placeholders/spices.svg",
      },
    ],
    pricingSummary: {
      subtotal: 40,
      productSavings: 8,
      deliveryFee: 0,
      coinDiscount: 0,
      couponDiscount: 0,
      totalAmount: 40,
    },
    ...overrides,
  } as unknown as Order;
}

describe("Order Details live progress updates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearch.id = "ORD-LIVE-001";
    authManager.setMode("emulator");
    setProductionOrderReaderOverride(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setProductionOrderReaderOverride(null);
  });

  it("updates the Order Details progress timeline immediately when live status updates push", async () => {
    const initialOrder = makeLiveOrder({
      status: "pending",
      rawStatus: "Order Placed",
    });

    vi.spyOn(orderService, "getOrders").mockResolvedValue([initialOrder]);

    let emitOrder: ((order: Order | null) => void) | null = null;
    const unsubscribeSpy = vi.fn();

    vi.spyOn(orderService, "subscribeToOrder").mockImplementation((_orderId, onOrder) => {
      emitOrder = onOrder;
      return unsubscribeSpy;
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <OrdersPage />
      </QueryClientProvider>
    );

    const timeline = await screen.findByTestId("order-progress-timeline");
    expect(timeline.textContent).toContain("Order Placed");
    expect(screen.getByTestId("order-live-indicator")).toBeTruthy();

    // Push status transition to Dispatched
    await act(async () => {
      emitOrder?.(
        makeLiveOrder({
          status: "in transit",
          rawStatus: "Dispatched",
          confirmedAt: "2026-12-15T10:05:00.000Z",
          processingAt: "2026-12-15T10:15:00.000Z",
          dispatchedAt: "2026-12-15T10:30:00.000Z",
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("order-progress-timeline").textContent).toContain("Dispatched");
    });
    expect(mockRefreshNotifications).toHaveBeenCalledTimes(1);

    // Push status transition to Out for Delivery
    await act(async () => {
      emitOrder?.(
        makeLiveOrder({
          status: "in transit",
          rawStatus: "Out for Delivery",
          confirmedAt: "2026-12-15T10:05:00.000Z",
          processingAt: "2026-12-15T10:15:00.000Z",
          dispatchedAt: "2026-12-15T10:30:00.000Z",
          outForDeliveryAt: "2026-12-15T10:45:00.000Z",
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("order-progress-timeline").textContent).toContain("Out for Delivery");
    });

    // Push final transition to Delivered — hides active Live indicator & refreshes user coins
    await act(async () => {
      emitOrder?.(
        makeLiveOrder({
          status: "delivered",
          rawStatus: "Delivered",
          deliveredAt: "2026-12-15T11:00:00.000Z",
          payment: { method: "cod", status: "paid" },
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("order-details-summary-card").textContent).toContain("Delivered");
      expect(screen.queryByTestId("order-live-indicator")).toBeNull();
    });
    expect(mockRefreshUser).toHaveBeenCalledTimes(1);

    // React Query cache stays synced too
    const cachedOrders = queryClient.getQueryData<Order[]>([
      "customer-orders",
      TEST_USER.id,
      TEST_USER.legacySassId,
    ]);
    expect(cachedOrders?.[0]?.status).toBe("delivered");

    unmount();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
  });

  it("orderService.subscribeToOrder uses productionOrderReader realtime listener and dedupes unchanged emissions", () => {
    authManager.setMode("production");
    vi.spyOn(productionOrderReader, "hasCustomOverride").mockReturnValue(false);

    const captured: { cb?: (order: Order | null) => void } = {};
    const unsubReader = vi.fn();
    const readerSubSpy = vi
      .spyOn(productionOrderReader, "subscribeToOrder")
      .mockImplementation((_params, cb) => {
        captured.cb = cb;
        return unsubReader;
      });

    const received: string[] = [];
    const unsubService = orderService.subscribeToOrder(
      "ORD-LIVE-001",
      (order) => {
        if (order) received.push(order.rawStatus || order.status);
      },
      { userId: TEST_USER.id, legacySassId: TEST_USER.legacySassId }
    );

    expect(readerSubSpy).toHaveBeenCalledTimes(1);

    const confirmed = makeLiveOrder({ status: "processing", rawStatus: "Confirmed" });
    captured.cb?.(confirmed);
    captured.cb?.({ ...confirmed }); // Duplicate snapshot should be deduped
    captured.cb?.(makeLiveOrder({ status: "packed", rawStatus: "Processing" }));

    expect(received).toEqual(["Confirmed", "Processing"]);

    unsubService();
    expect(unsubReader).toHaveBeenCalledTimes(1);
  });
});
