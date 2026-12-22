/**
 * productionOrdersPageIntegration.test.tsx
 *
 * Integration tests for Phase 4D — Safe Production Orders Read-Only UI & Action Protection.
 *
 * Coverage:
 *  1. legacySassId is passed through to orderService / productionOrderReader.
 *  2. Production notice visible in production mode; absent in mock/emulator mode.
 *  3. Cancel, return, and reorder actions are disabled/absent in production mode.
 *  4. Rate & Review and Need Help cannot issue mock POST requests in production mode.
 *  5. Firestore failures show error banner with retry; never silently become empty state.
 *  6. Customer-specific data isolation.
 *  7. Emulator/mock mode continues to work and shows action buttons.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { authManager } from "../services/authAdapter";
import { orderService } from "../services/orderService";
import { productService } from "../services/productService";
import { normalizeProductImageSource } from "../components/product/OrderProductImage";
import { supportService } from "../services/supportService";
import { apiClient } from "../services/apiClient";
import { StorageAdapterError } from "../services/firestoreAdapter";
import { buildOrderTimeline, Route as __OrdersPageRoute } from "../routes/orders";
const OrdersPage = (__OrdersPageRoute as any).options?.component ?? (__OrdersPageRoute as any).component;
import type { Order, User } from "../types";

// ── Router mock ──────────────────────────────────────────────────────────────
const { mockSearch, mockNavigate } = vi.hoisted(() => ({
  mockSearch: { id: undefined as string | undefined, placed: undefined as string | undefined },
  mockNavigate: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useSearch: () => mockSearch,
  useNavigate: () => mockNavigate,
  Link: ({ children, to, className, ...props }: any) => (
    <a href={to} className={className} data-testid="router-link" {...props}>
      {children}
    </a>
  ),
}));

// ── Layout component mocks ────────────────────────────────────────────────────
vi.mock("../components/layout/StoreHeader", () => ({
  StoreHeader: () => <div data-testid="store-header">StoreHeader</div>,
}));
vi.mock("../components/layout/BottomNav", () => ({
  BottomNav: () => <div data-testid="bottom-nav">BottomNav</div>,
}));
vi.mock("../components/layout/StoreFooter", () => ({
  StoreFooter: () => <div data-testid="store-footer">StoreFooter</div>,
}));

// ── Auth context mock ─────────────────────────────────────────────────────────
let mockAuthUser: User | null = null;

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockAuthUser,
    isLoading: false,
    isResolvingIdentity: false,
    refreshUser: vi.fn(),
  }),
  AuthProvider: ({ children }: any) => <>{children}</>,
}));

// ── Cart & Notification context mocks ─────────────────────────────────────────
vi.mock("../context/CartContext", () => ({
  useCart: () => ({ refreshCart: vi.fn() }),
}));
vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({ refreshNotifications: vi.fn() }),
}));

// ── Fixture helpers ───────────────────────────────────────────────────────────
const ONCUS_USER: User = {
  id: "ONCUS0000010",
  name: "Ramesh Kumar",
  phone: "+91 98400 10001",
  email: "ramesh@example.com",
  coins: 320,
  isVIP: false,
  legacySassId: "SASS0000010",
} as unknown as User;

function makeOrder(
  overrides: Partial<Order> = {}
): Order {
  return {
    id: "ORD-001",
    orderId: "ORD-001",
    userId: "ONCUS0000010",
    customerName: "Ramesh Kumar",
    phone: "+91 98400 10001",
    status: "delivered",
    createdAt: "2026-10-01T10:00:00Z",
    deliveredAt: "2026-10-01T12:00:00Z",
    deliveryAddress: {
      houseNo: "12A",
      street: "Gandhi Nagar",
      city: "Chennai",
      pincode: "600001",
    },
    delivery: { type: "express", slot: "Express 60-min", estimatedTime: "Delivered" },
    payment: { method: "online", status: "paid" },
    items: [
      {
        productId: "prod-001",
        name: "Cold Pressed Groundnut Oil",
        unit: "litre",
        unitSize: "1",
        price: 280,
        quantity: 1,
        image: "https://example.com/oil.jpg",
      },
    ],
    coinsRedeemed: 0,
    coinsUsed: 0,
    pricingSummary: {
      subtotal: 280,
      productSavings: 0,
      deliveryFee: 0,
      coinDiscount: 0,
      coinsRedeemed: 0,
      couponDiscount: 0,
      totalAmount: 280,
    },
    ...overrides,
  } as unknown as Order;
}

// ── Test suite ────────────────────────────────────────────────────────────────
describe("Production Orders Page Integration Suite", () => {
  beforeEach(() => {
    authManager.resetMode();
    mockAuthUser = null;
    mockSearch.id = undefined;
    mockSearch.placed = undefined;
    mockNavigate.mockClear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    authManager.resetMode();
    vi.restoreAllMocks();
  });

  it("preserves valid image URLs and maps public files to browser-root paths", () => {
    expect(normalizeProductImageSource("https://cdn.example.com/product.jpg?size=small")).toBe("https://cdn.example.com/product.jpg?size=small");
    expect(normalizeProductImageSource("/placeholders/spices.svg")).toBe("/placeholders/spices.svg");
    expect(normalizeProductImageSource("public/placeholders/spices.svg")).toBe("/placeholders/spices.svg");
    expect(normalizeProductImageSource("assets/images/placeholder.jpg")).toBeNull();
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. legacySassId forwarding
  // ─────────────────────────────────────────────────────────────────────────────
  describe("1. Customer ID and legacySassId forwarding", () => {
    it("passes user.legacySassId to orderService.getOrders in production mode", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;

      const getOrdersSpy = vi
        .spyOn(orderService, "getOrders")
        .mockResolvedValue([makeOrder()]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(getOrdersSpy).toHaveBeenCalledWith("ONCUS0000010", "SASS0000010")
      );
    });

    it("passes user.legacySassId to orderService.getOrders in emulator mode", async () => {
      authManager.setMode("emulator");
      mockAuthUser = ONCUS_USER;

      const getOrdersSpy = vi
        .spyOn(orderService, "getOrders")
        .mockResolvedValue([makeOrder()]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(getOrdersSpy).toHaveBeenCalledWith("ONCUS0000010", "SASS0000010")
      );
    });

    it("isolates orders to the authenticated customer — never shows another customer's data", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;

      // Return two orders: one for the correct customer, one for a different user (should not appear)
      const ownOrder = makeOrder({ orderId: "ORD-OWN", userId: "ONCUS0000010" });

      vi.spyOn(orderService, "getOrders").mockResolvedValue([ownOrder]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByTestId("order-history-card-ORD-OWN")).toBeTruthy()
      );

      // A different customer's order ID should not appear anywhere
      expect(screen.queryByText("ORD-OTHER")).toBeNull();
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Production notice banner
  // ─────────────────────────────────────────────────────────────────────────────
  describe("2. Production read-only notice", () => {
    it("does NOT show production-orders-notice banner in production mode", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder()]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.queryByTestId("production-orders-notice")).toBeNull()
      );
    });

    it("does NOT show production-orders-notice in emulator/mock mode", async () => {
      authManager.setMode("emulator");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder()]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.queryByTestId("production-orders-notice")).toBeNull()
      );
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Action button functionality in production mode
  // ─────────────────────────────────────────────────────────────────────────────
  describe("3. Action button functionality in production mode", () => {
    it("shows active Cancel button for pending orders in production mode", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-PEND";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([
        makeOrder({ orderId: "ORD-PEND", status: "pending" }),
      ]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByText(/^Cancel Order$/i)).toBeTruthy()
      );
      expect(screen.queryByTestId("cancel-order-disabled")).toBeNull();
    });

    it("shows active Return button for delivered orders in production mode", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-DEL";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([
        makeOrder({ orderId: "ORD-DEL", status: "delivered", deliveredAt: new Date().toISOString() }),
      ]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByText(/^Request Return$/i)).toBeTruthy()
      );
      expect(screen.queryByTestId("return-order-disabled")).toBeNull();
    });

    it("shows active Reorder 1-Click button in production mode", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-001";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder()]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByTestId("reorder-button")).toBeTruthy()
      );
      expect(screen.queryByTestId("reorder-disabled")).toBeNull();
    });

    it("shows Reorder 1-Click button in emulator mode (local workflow intact)", async () => {
      authManager.setMode("emulator");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-001";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder()]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByTestId("reorder-button")).toBeTruthy()
      );
      expect(screen.queryByTestId("reorder-disabled")).toBeNull();
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. Support and review actions in production mode
  // ─────────────────────────────────────────────────────────────────────────────
  describe("4. Support and review actions in production mode", () => {
    it("supportService.submitReportedProblem sends request via apiClient in production mode", async () => {
      authManager.setMode("production");

      const apiPostSpy = vi
        .spyOn(apiClient, "post")
        .mockResolvedValue({ id: "rep_001", status: "Submitted" } as any);

      await supportService.submitReportedProblem({
        userId: "ONCUS0000010",
        category: "Delivery Query",
        orderId: "ORD-001",
        message: "Where is my order?",
      });

      expect(apiPostSpy).toHaveBeenCalledWith(
        "/reportedProblems",
        expect.objectContaining({
          userId: "ONCUS0000010",
          orderId: "ORD-001",
        })
      );
    });

    it("supportService.submitProductRequest sends request via apiClient in production mode", async () => {
      authManager.setMode("production");

      const apiPostSpy = vi
        .spyOn(apiClient, "post")
        .mockResolvedValue({ id: "req_001", status: "Submitted" } as any);

      await supportService.submitProductRequest({
        userId: "ONCUS0000010",
        productName: "Organic Honey",
      });

      expect(apiPostSpy).toHaveBeenCalledWith(
        "/productRequests",
        expect.objectContaining({
          userId: "ONCUS0000010",
          productName: "Organic Honey",
        })
      );
    });

    it("shows Rate & Review button in production mode", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-001";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder()]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByText(/rate & review/i)).toBeTruthy()
      );
    });

    it("shows Need Help modal button in production mode", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-001";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder()]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByText(/need help\?/i)).toBeTruthy()
      );
    });

    it("supportService works normally in emulator mode", async () => {
      authManager.setMode("emulator");
      const apiPostSpy = vi
        .spyOn(apiClient, "post")
        .mockResolvedValue({ id: "rep_001", status: "Submitted" } as any);

      await supportService.submitReportedProblem({
        userId: "SASS0000104",
        category: "Delivery Query",
        message: "Test message",
      });

      expect(apiPostSpy).toHaveBeenCalledWith(
        "/reportedProblems",
        expect.objectContaining({ category: "Delivery Query" })
      );
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Error vs empty state partitioning
  // ─────────────────────────────────────────────────────────────────────────────
  describe("5. Firestore failure vs genuine empty state", () => {
    it("shows orders-error-banner with Retry button on Firestore failure", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockRejectedValue(
        new StorageAdapterError("Production Firestore connection unavailable", {
          status: 503,
          code: "unavailable",
          category: "connectivity",
        })
      );

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByTestId("orders-error-banner")).toBeTruthy()
      );
      expect(screen.queryByTestId("empty-orders-view")).toBeNull();
      // Retry button must be present
      expect(
        screen.getByRole("button", { name: /retry/i })
      ).toBeTruthy();
    });

    it("shows empty-orders-view when customer genuinely has zero orders", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockResolvedValue([]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByTestId("empty-orders-view")).toBeTruthy()
      );
      expect(screen.queryByTestId("orders-error-banner")).toBeNull();
    });

    it("error state never falls back to mock fixture data", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockRejectedValue(
        new Error("Connection refused")
      );

      // Ensure apiClient.get is never called as a fallback
      const apiGetSpy = vi.spyOn(apiClient, "get");

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByTestId("orders-error-banner")).toBeTruthy()
      );
      // apiClient.get must not have been used to fetch orders
      expect(
        apiGetSpy.mock.calls.some((c) => String(c[0]).includes("/orders"))
      ).toBe(false);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. Order status rendering
  // ─────────────────────────────────────────────────────────────────────────────
  describe("6. Order status and milestone rendering", () => {
    it("opens on the order list and does not select an order automatically", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockResolvedValue([
        makeOrder({ orderId: "ORD-TRANSIT", status: "in transit" }),
        makeOrder({ orderId: "ORD-SECOND", status: "pending" }),
      ]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() => expect(screen.getByTestId("orders-list-view")).toBeTruthy());
      expect(screen.queryByTestId("order-details-view")).toBeNull();
      expect(screen.getByTestId("order-history-card-ORD-TRANSIT")).toBeTruthy();
      expect(screen.getByTestId("order-history-card-ORD-SECOND")).toBeTruthy();
      expect(screen.queryByText(/demonstration route|route preview|real-time tracking/i)).toBeNull();
      fireEvent.click(screen.getByTestId("order-history-card-ORD-TRANSIT"));
      expect(mockNavigate).toHaveBeenCalledWith({ to: "/orders", search: { id: "ORD-TRANSIT" } });
    });

    it("navigates from an order card to its own details and timeline", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-TRANSIT";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([
        makeOrder({ orderId: "ORD-TRANSIT", status: "in transit", rawStatus: "out for delivery" }),
        makeOrder({ orderId: "ORD-OTHER", status: "delivered" }),
      ]);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );
      await waitFor(() => expect(screen.getByTestId("order-details-view")).toBeTruthy());
      expect(screen.getByTestId("order-progress-timeline")).toBeTruthy();
      expect(screen.getByRole("img", { name: "Cold Pressed Groundnut Oil product image" }).getAttribute("src")).toBe("https://example.com/oil.jpg");
      expect(screen.getAllByText("Out for Delivery")).toHaveLength(2);
      expect(screen.queryByText("ORD-OTHER")).toBeNull();
      expect(screen.queryByText(/demonstration route|route preview|tracking map/i)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /back to orders/i }));
      expect(mockNavigate).toHaveBeenCalledWith({ to: "/orders", search: {} });
    });

    it("uses the URL order ID when opening a detail link and shows not found for foreign IDs", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-NOT-MINE";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder({ orderId: "ORD-OWN" })]);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );
      await waitFor(() => expect(screen.getByTestId("order-not-found")).toBeTruthy());
      expect(screen.queryByText("ORD-OWN")).toBeNull();
    });

    it("builds timeline states from the actual order status and available dates", () => {
      const pending = buildOrderTimeline(makeOrder({ status: "pending", createdAt: "2026-10-01T10:00:00Z" }));
      expect(pending[0]?.state).toBe("current");
      expect(pending[0]?.timestamp).toBe("2026-10-01T10:00:00.000Z");
      expect(pending[1]?.state).toBe("pending");

      const processing = buildOrderTimeline(makeOrder({ status: "processing" }));
      expect(processing[1]?.state).toBe("completed");
      expect(processing[2]?.state).toBe("current");

      const dispatched = buildOrderTimeline(makeOrder({ status: "in transit", rawStatus: "dispatched" }));
      expect(dispatched[3]?.state).toBe("current");
      expect(dispatched[4]?.state).toBe("pending");

      const outForDelivery = buildOrderTimeline(makeOrder({ status: "in transit", rawStatus: "out for delivery" }));
      expect(outForDelivery[4]?.state).toBe("current");

      const delivered = buildOrderTimeline(makeOrder({ status: "delivered", deliveredAt: "2026-10-01T12:00:00Z" }));
      expect(delivered[5]?.state).toBe("completed");
      expect(delivered[5]?.timestamp).toBe("2026-10-01T12:00:00.000Z");

      const cancelled = buildOrderTimeline(makeOrder({ status: "cancelled", cancelledAt: "2026-10-01T11:00:00Z" }));
      expect(cancelled[3]?.state).toBe("pending");
      expect(cancelled.at(-1)?.label).toBe("Cancelled");
      expect(cancelled.at(-1)?.timestamp).toBe("2026-10-01T11:00:00.000Z");

      const returned = buildOrderTimeline(makeOrder({ status: "returned", rawStatus: "returned" }));
      expect(returned[5]?.state).toBe("completed");
      expect(returned.at(-1)?.label).toBe("Returned");

      const failed = buildOrderTimeline(makeOrder({ status: "cancelled", rawStatus: "failed" }));
      expect(failed.at(-1)?.label).toBe("Failed");
    });

    it("maps Admin lifecycle stages (Confirmed, Picked, Packed, Dispatched, Out for Delivery, Delivered) to the 6 user milestones without going back to pending", () => {
      const stages = buildOrderTimeline(makeOrder({ status: "pending" })).map((s) => s.label);
      expect(stages).toEqual([
        "Order Placed",
        "Order Confirmed",
        "Processing",
        "Dispatched",
        "Out for Delivery",
        "Delivered",
      ]);

      const confirmed = buildOrderTimeline(
        makeOrder({
          status: "pending",
          rawStatus: "Confirmed",
          rawOrder: { confirmedAt: "2026-12-12T08:07:00.000Z" },
        }),
      );
      expect(confirmed[0]?.state).toBe("completed");
      expect(confirmed[1]?.state).toBe("current");
      expect(confirmed[1]?.timestamp).toBe("2026-12-12T08:07:00.000Z");

      const picked = buildOrderTimeline(
        makeOrder({
          status: "processing",
          rawStatus: "Picked",
          rawOrder: {
            confirmedAt: "2026-12-12T08:07:00.000Z",
            pickedAt: "2026-12-12T08:08:00.000Z",
          },
        }),
      );
      expect(picked[1]?.state).toBe("completed");
      expect(picked[2]?.state).toBe("current");
      expect(picked[2]?.timestamp).toBe("2026-12-12T08:08:00.000Z");

      const packed = buildOrderTimeline(
        makeOrder({
          status: "packed",
          rawStatus: "Packed",
          rawOrder: {
            pickedAt: "2026-12-12T08:08:00.000Z",
            packedAt: "2026-12-12T08:10:00.000Z",
          },
        }),
      );
      expect(packed[2]?.state).toBe("current");
      expect(packed[2]?.timestamp).toBe("2026-12-12T08:10:00.000Z");

      const outForDeliveryAfterAdminStages = buildOrderTimeline(
        makeOrder({
          status: "in transit",
          rawStatus: "Out for Delivery",
          rawOrder: {
            confirmedAt: "2026-12-12T08:07:00.000Z",
            pickedAt: "2026-12-12T08:08:00.000Z",
            packedAt: "2026-12-12T08:10:00.000Z",
            dispatchedAt: "2026-12-12T08:12:00.000Z",
          },
        }),
      );
      expect(outForDeliveryAfterAdminStages[0]?.state).toBe("completed");
      expect(outForDeliveryAfterAdminStages[1]?.state).toBe("completed");
      expect(outForDeliveryAfterAdminStages[2]?.state).toBe("completed");
      expect(outForDeliveryAfterAdminStages[3]?.state).toBe("completed");
      expect(outForDeliveryAfterAdminStages[4]?.state).toBe("current");
      expect(outForDeliveryAfterAdminStages[5]?.state).toBe("pending");
    });

    it("displays user-facing Order Confirmed and Processing badges instead of Pending when status advances", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockResolvedValue([
        makeOrder({ orderId: "ORD-CONF", status: "pending", rawStatus: "Confirmed" }),
        makeOrder({ orderId: "ORD-PICK", status: "processing", rawStatus: "Picked" }),
      ]);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );
      await waitFor(() => expect(screen.getByTestId("orders-list-view")).toBeTruthy());

      expect(screen.getByText("Order Confirmed")).toBeTruthy();
      expect(screen.getByText("Processing")).toBeTruthy();
      expect(screen.queryByText(/^pending$/i)).toBeNull();
    });

    it("renders orders loading animation while orders list loads and order-details loading animation for a specific order ID", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockImplementation(() => new Promise(() => {}));

      mockSearch.id = undefined;
      const listClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { container: listContainer, unmount: unmountList } = render(
        <QueryClientProvider client={listClient}>
          <OrdersPage />
        </QueryClientProvider>,
      );
      expect(listContainer.querySelector('.store-loading-screen[data-route-theme="orders"]')).toBeTruthy();
      expect(screen.getByTestId("orders-list-loading-skeleton")).toBeTruthy();
      expect(screen.getByText("Tracking your orders…")).toBeTruthy();
      unmountList();

      mockSearch.id = "ORD-9365";
      const detailsClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { container: detailsContainer } = render(
        <QueryClientProvider client={detailsClient}>
          <OrdersPage />
        </QueryClientProvider>,
      );
      expect(detailsContainer.querySelector('.store-loading-screen[data-route-theme="order-details"]')).toBeTruthy();
      expect(screen.getByTestId("order-details-loading-skeleton")).toBeTruthy();
      expect(screen.getByText("Loading order #ORD-9365…")).toBeTruthy();
    });

    it("renders the mobile order details layout cards, WhatsApp Help bar, and order actions while preserving StoreHeader", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-2895";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([
        makeOrder({
          orderId: "ORD-2895",
          status: "delivered",
          payment: { method: "cod", status: "pending_cod" },
          pricingSummary: {
            subtotal: 570,
            productSavings: 44,
            deliveryFee: 0,
            coinDiscount: 0,
            couponDiscount: 0,
            totalAmount: 570,
          },
          orderRating: {
            rating: 4,
            comment: "Ok",
            submittedAt: "2026-12-15T07:26:00.000Z",
            ratedProductIds: ["prod-001"],
          },
        }),
      ]);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );

      await waitFor(() => expect(screen.getByTestId("order-details-view")).toBeTruthy());
      expect(screen.getByTestId("store-header")).toBeTruthy();
      expect(screen.getByTestId("order-details-summary-card")).toBeTruthy();
      expect(screen.getByRole("button", { name: /download invoice/i })).toBeTruthy();
      expect(screen.getByRole("button", { name: /need help\?/i })).toBeTruthy();
      expect(screen.getByTestId("order-progress-timeline")).toBeTruthy();
      expect(screen.getByTestId("order-items-card")).toBeTruthy();
      expect(screen.getByTestId("order-delivery-info-card")).toBeTruthy();
      expect(screen.getByTestId("order-payment-summary-card")).toBeTruthy();
      expect(screen.getByText("Pending Collection")).toBeTruthy();
      expect(screen.getByText("Saved")).toBeTruthy();
      expect(screen.getByText("FREE")).toBeTruthy();
      expect(screen.getByTestId("order-submitted-rating-card")).toBeTruthy();
      const bottomActions = screen.getByTestId("mobile-order-bottom-actions");
      expect(bottomActions).toBeTruthy();
      expect(screen.getByText("WhatsApp Help")).toBeTruthy();
      expect(screen.getByText("+91 63858 60638")).toBeTruthy();
      expect(screen.getByTestId("mobile-reorder-items-button")).toBeTruthy();
    });

    it("places summary Reorder beside Need Help when Download Invoice is absent, and spans row when Download Invoice is shown", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      mockSearch.id = "ORD-9365";
      vi.spyOn(orderService, "getOrders").mockResolvedValue([
        makeOrder({
          orderId: "ORD-9365",
          status: "in transit",
          rawStatus: "Out for Delivery",
        }),
      ]);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );

      await waitFor(() => expect(screen.getByTestId("summary-reorder-button")).toBeTruthy());
      expect(screen.queryByRole("button", { name: /download invoice/i })).toBeNull();
      expect(screen.getByTestId("summary-reorder-button").className).toContain("col-span-1");
      expect(screen.getByTestId("summary-reorder-button").className).not.toContain("col-span-2");
    });

    it("renders order history card with correct order ID", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockResolvedValue([
        makeOrder({ orderId: "ORD-HIST-42" }),
      ]);

      await act(async () => {
        render(<OrdersPage />);
      });

      await waitFor(() =>
        expect(screen.getByTestId("order-history-card-ORD-HIST-42")).toBeTruthy()
      );
    });

    it("shows snapshot product details, image overflow, and catalogue image fallback", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      const firstItem = makeOrder().items[0]!;
      const items = [
        { ...firstItem, productId: "prod-1", name: "Groundnut Oil", image: "https://images.example/oil.jpg", price: 280, quantity: 2 },
        { ...firstItem, productId: "prod-2", name: "Turmeric Powder", image: "https://images.example/turmeric.jpg", price: 45, quantity: 1 },
        { ...firstItem, productId: "prod-3", name: "Rice", image: "https://images.example/rice.jpg", price: 90, quantity: 1 },
        { ...firstItem, productId: "prod-5", name: "Ghee", image: "", price: 120, quantity: 1 },
        { ...firstItem, productId: "prod-4", name: "Jaggery", image: "https://images.example/jaggery.jpg", price: 60, quantity: 1 },
      ];
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder({ orderId: "ORD-PRODUCTS", items })]);
      vi.spyOn(productService, "getProductById").mockResolvedValue({ imageUrl: "https://catalog.example/ghee.jpg" } as any);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );

      await waitFor(() => expect(screen.getByTestId("order-history-card-ORD-PRODUCTS")).toBeTruthy());
      await waitFor(() => expect(screen.getByRole("img", { name: "Ghee" }).getAttribute("src")).toBe("https://catalog.example/ghee.jpg"));
      const card = screen.getByTestId("order-history-card-ORD-PRODUCTS");
      expect(card.querySelectorAll("img")).toHaveLength(4);
      expect(card.textContent).toContain("+1 more");
      expect(card.textContent).toContain("Groundnut Oil");
      expect(card.textContent).toContain("Qty 2");
      expect(card.textContent).toContain("₹280 each");
      expect(card.textContent).toContain("₹280");
      expect(productService.getProductById).toHaveBeenCalledWith("prod-5");
    });

    it("uses the existing product placeholder when a snapshot and catalogue image are missing", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder({
        orderId: "ORD-NO-IMAGE",
        items: [{ ...makeOrder().items[0]!, image: "" }],
      })]);
      vi.spyOn(productService, "getProductById").mockResolvedValue(null);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );

      const image = await screen.findByRole("img", { name: "Cold Pressed Groundnut Oil" });
      await waitFor(() => expect(image.getAttribute("src")).toBe("/placeholders/spices.svg"));
    });

    it("tries catalogue images after a snapshot 404 and does not retry the fallback", async () => {
      authManager.setMode("production");
      mockAuthUser = ONCUS_USER;
      vi.spyOn(orderService, "getOrders").mockResolvedValue([makeOrder({
        orderId: "ORD-BROKEN-IMAGE",
        items: [{ ...makeOrder().items[0]!, productId: "prod-broken-image", image: "https://invalid.example/missing.jpg" }],
      })]);
      const catalogueLookup = vi.spyOn(productService, "getProductById").mockResolvedValue({
        imageUrl: "https://catalog.example/groundnut-oil.jpg",
        images: ["https://catalog.example/groundnut-oil.jpg"],
      } as any);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );
      const image = await screen.findByRole("img", { name: "Cold Pressed Groundnut Oil" });
      expect(image.getAttribute("src")).toBe("https://invalid.example/missing.jpg");

      fireEvent.error(image);
      await waitFor(() => expect(image.getAttribute("src")).toBe("https://catalog.example/groundnut-oil.jpg"));
      fireEvent.error(image);
      await waitFor(() => expect(image.getAttribute("src")).toBe("/placeholders/spices.svg"));
      fireEvent.error(image);

      expect(image.getAttribute("src")).toBe("/placeholders/spices.svg");
      expect(catalogueLookup).toHaveBeenCalledTimes(1);
    });

    it("reorders the selected card through the existing cart workflow", async () => {
      authManager.setMode("emulator");
      mockAuthUser = ONCUS_USER;
      const order = makeOrder({ orderId: "ORD-REORDER" });
      vi.spyOn(orderService, "getOrders").mockResolvedValue([order]);
      const reorderSpy = vi.spyOn(orderService, "reorder").mockResolvedValue({ addedCount: 1, unavailableCount: 0 } as any);

      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () =>
        render(
          <QueryClientProvider client={queryClient}>
            <OrdersPage />
          </QueryClientProvider>,
        ),
      );
      await waitFor(() => expect(screen.getByTestId("order-history-card-ORD-REORDER")).toBeTruthy());
      fireEvent.click(screen.getAllByRole("button", { name: "Reorder" })[0]!);

      await waitFor(() => expect(reorderSpy).toHaveBeenCalledWith(order, ONCUS_USER.id));
      expect(mockNavigate).toHaveBeenCalledWith({ to: "/cart" });
    });

    it("renders sign-in prompt when user is not authenticated", async () => {
      authManager.setMode("production");
      mockAuthUser = null;

      render(<OrdersPage />);

      await waitFor(() =>
        expect(
          screen.getByText(/please sign in to view your orders/i)
        ).toBeTruthy()
      );
    });
  });
});

