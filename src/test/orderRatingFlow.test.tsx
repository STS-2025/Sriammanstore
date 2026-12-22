import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orderService } from "../services/orderService";
import { productService } from "../services/productService";
import { catalogDataSource } from "../services/catalogDataSource";
import { apiClient } from "../services/apiClient";
import { authManager } from "../services/authAdapter";
import { normalizeLegacyOrder } from "../services/legacyOrderAdapter";
import { Route as __OrdersPageRoute } from "../routes/orders";
const OrdersPage = (__OrdersPageRoute as any).options?.component ?? (__OrdersPageRoute as any).component;
import type { Order, Product, User } from "../types";

const mockUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  customerId: "ONCUS0000104",
  name: "Karthik Raja",
  phone: "+919876543210",
  email: "karthik@example.com",
  smartCoins: 40,
  isVIP: false,
  referralCode: "REF104",
  createdAt: "2026-01-01T00:00:00.000Z",
};

let mockSearch: { id?: string; placed?: string } = {};

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router",
  );
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useNavigate: () => vi.fn(),
    useSearch: () => mockSearch,
    Link: ({ children, to, className, ...props }: any) => (
      <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mockUser,
    isLoading: false,
    isResolvingIdentity: false,
    refreshUser: vi.fn(),
  }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    refreshCart: vi.fn(),
  }),
}));

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({
    refreshNotifications: vi.fn(),
  }),
}));

vi.mock("../components/layout/StoreHeader", () => ({
  StoreHeader: () => <header data-testid="mock-header" />,
}));

vi.mock("../components/layout/BottomNav", () => ({
  BottomNav: () => <nav data-testid="mock-bottom-nav" />,
}));

vi.mock("../components/layout/StoreFooter", () => ({
  StoreFooter: () => <footer data-testid="mock-footer" />,
}));

function makeProduct(overrides: Partial<Product> & { id: string; name: string }): Product {
  return {
    category: "Cooking Oil",
    categorySlug: "cooking-oil",
    brand: "Sriman",
    rating: 0,
    reviewCount: 0,
    description: "Test product",
    imageUrl: "/oil.png",
    images: ["/oil.png"],
    options: [
      {
        unit: "L",
        unitSize: "1",
        mrp: 320,
        offerPrice: 280,
        stock: 15,
      },
    ],
    tags: [],
    isActive: true,
    ...overrides,
  };
}

function makeOrder(overrides?: Partial<Order>): Order {
  return {
    id: "ORD-DEL-101",
    orderId: "ORD-DEL-101",
    userId: "ONCUS0000104",
    customerName: "Karthik Raja",
    phone: "+919876543210",
    status: "delivered",
    createdAt: "2026-12-01T10:00:00.000Z",
    deliveredAt: "2026-12-01T12:00:00.000Z",
    deliveryAddress: {
      houseNo: "14/2",
      street: "Amman Kovil Street",
      city: "Gobichettipalayam",
      pincode: "638452",
    },
    delivery: {
      type: "express",
      slot: "Express Delivery",
    },
    payment: {
      method: "upi",
      status: "paid",
    },
    items: [
      {
        productId: "prod-oil-1",
        name: "Wood Pressed Groundnut Oil",
        unitSize: "500",
        unit: "ml",
        price: 160,
        quantity: 1,
      },
      {
        productId: "prod-oil-1",
        name: "Wood Pressed Groundnut Oil",
        unitSize: "1",
        unit: "L",
        price: 300,
        quantity: 1,
      },
      {
        productId: "prod-spice-1",
        name: "Erode Turmeric Powder",
        unitSize: "200",
        unit: "g",
        price: 85,
        quantity: 2,
      },
    ],
    pricingSummary: {
      subtotal: 630,
      productSavings: 40,
      deliveryFee: 0,
      coinDiscount: 0,
      couponDiscount: 0,
      totalAmount: 630,
    },
    ...overrides,
  };
}

describe("Phase 1 Delivered Order Rating -> Common Product Rating", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockSearch = {};
    catalogDataSource.clearCache();
    vi.spyOn(authManager, "getMode").mockReturnValue("emulator" as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    catalogDataSource.clearCache();
  });

  it("applies a single delivered order rating across all unique products and updates catalog cache", async () => {
    const deliveredOrder = makeOrder();
    const productStore = new Map<string, any>([
      [
        "prod-oil-1",
        makeProduct({
          id: "prod-oil-1",
          name: "Wood Pressed Groundnut Oil",
          rating: 4,
          reviewCount: 1,
        }),
      ],
      [
        "prod-spice-1",
        makeProduct({
          id: "prod-spice-1",
          name: "Erode Turmeric Powder",
          category: "Spices",
          categorySlug: "spices",
          rating: 0,
          reviewCount: 0,
        }),
      ],
    ]);
    const writtenReviews: any[] = [];
    const patchedOrderCalls: Array<{ endpoint: string; payload: any }> = [];

    // Seed catalog cache with stale product scores first
    catalogDataSource.applyProductRatingUpdates([]);
    vi.spyOn(apiClient, "get").mockImplementation(async (endpoint: string) => {
      if (endpoint.startsWith("/products/")) {
        const id = decodeURIComponent(endpoint.replace("/products/", ""));
        return productStore.get(id) ?? null;
      }
      if (endpoint.startsWith("/orders")) {
        return endpoint.includes("ORD-DEL-101") ? [deliveredOrder] : [deliveredOrder];
      }
      return [];
    });

    vi.spyOn(apiClient, "patch").mockImplementation(async (endpoint: string, data: any) => {
      if (endpoint.startsWith("/products/")) {
        const id = decodeURIComponent(endpoint.replace("/products/", ""));
        const prev = productStore.get(id) || {};
        const next = { ...prev, ...data };
        productStore.set(id, next);
        return next;
      }
      if (endpoint.startsWith("/orders/")) {
        patchedOrderCalls.push({ endpoint, payload: data });
        return { ...deliveredOrder, ...data };
      }
      return data;
    });

    vi.spyOn(apiClient, "put").mockImplementation(async (endpoint: string, data: any) => {
      if (endpoint.startsWith("/productReviews/")) {
        writtenReviews.push(data);
        return data;
      }
      return data;
    });

    // Warm catalog cache so we also verify instant cache sync
    await (async () => {
      const prodListSpy = vi.spyOn(catalogDataSource, "getProducts").mockResolvedValue([
        productStore.get("prod-oil-1"),
        productStore.get("prod-spice-1"),
      ]);
      await productService.getProducts();
      prodListSpy.mockRestore();
      // Manually hydrate via getProductById spy path
      await productService.getProductById("prod-oil-1");
      await productService.getProductById("prod-spice-1");
    })();

    const result = await orderService.submitOrderRating({
      orderId: "ORD-DEL-101",
      rating: 5,
      comment: "Very fresh items!",
      userId: "ONCUS0000104",
    });

    expect(result.orderId).toBe("ORD-DEL-101");
    expect(result.orderRating.rating).toBe(5);
    expect(result.orderRating.ratedProductIds).toEqual(["prod-oil-1", "prod-spice-1"]);

    // prod-oil-1 appeared twice in order.items (500 ml & 1 L) -> counted once: (4*1 + 5)/2 = 4.5
    expect(productStore.get("prod-oil-1").rating).toBe(4.5);
    expect(productStore.get("prod-oil-1").reviewCount).toBe(2);

    // prod-spice-1 went from unrated (0/0) to 5 (1)
    expect(productStore.get("prod-spice-1").rating).toBe(5);
    expect(productStore.get("prod-spice-1").reviewCount).toBe(1);

    // In-memory product cache updated immediately
    expect(productService.getCachedProductByIdSnapshot?.("prod-oil-1")?.rating).toBe(4.5);
    expect(productService.getCachedProductByIdSnapshot?.("prod-oil-1")?.reviewCount).toBe(2);
    expect(productService.getCachedProductByIdSnapshot?.("prod-spice-1")?.rating).toBe(5);
    expect(productService.getCachedProductByIdSnapshot?.("prod-spice-1")?.reviewCount).toBe(1);

    // Order patched with orderRating + review docs created for both unique products
    expect(patchedOrderCalls).toHaveLength(1);
    expect(patchedOrderCalls[0]?.payload.orderRating.rating).toBe(5);
    expect(writtenReviews).toHaveLength(2);
    expect(writtenReviews[0]?.variantLabel).toBe("500 ml, 1 L");
  });

  it("rejects non-delivered orders, invalid star counts, and already-rated orders", async () => {
    const activeOrder = makeOrder({ id: "ORD-ACT-1", orderId: "ORD-ACT-1", status: "in transit" });
    const alreadyRatedOrder = makeOrder({
      id: "ORD-RATED-1",
      orderId: "ORD-RATED-1",
      status: "delivered",
      orderRating: {
        rating: 4,
        submittedAt: "2026-12-02T09:00:00.000Z",
        ratedProductIds: ["prod-oil-1"],
      },
    });

    vi.spyOn(orderService, "getOrderById").mockImplementation(async (id: string) => {
      if (id === "ORD-ACT-1") return activeOrder;
      if (id === "ORD-RATED-1") return alreadyRatedOrder;
      return null;
    });

    await expect(
      orderService.submitOrderRating({ orderId: "ORD-ACT-1", rating: 0, userId: "ONCUS0000104" }),
    ).rejects.toThrow(/1 to 5/i);

    await expect(
      orderService.submitOrderRating({ orderId: "ORD-ACT-1", rating: 5, userId: "ONCUS0000104" }),
    ).rejects.toThrow(/only delivered orders/i);

    await expect(
      orderService.submitOrderRating({ orderId: "ORD-RATED-1", rating: 5, userId: "ONCUS0000104" }),
    ).rejects.toThrow(/already been rated/i);
  });

  it("preserves orderRating when normalizing legacy Firestore order snapshots", () => {
    const normalized = normalizeLegacyOrder({
      id: "ORD-NORM-1",
      orderId: "ORD-NORM-1",
      userId: "ONCUS0000104",
      status: "delivered",
      items: [{ productId: "prod-1", name: "Item 1", price: 100, quantity: 1 }],
      orderRating: {
        rating: 4,
        comment: "Good packaging",
        submittedAt: "2026-12-03T10:30:00.000Z",
        ratedProductIds: ["prod-1"],
      },
    });

    expect(normalized.orderRating?.rating).toBe(4);
    expect(normalized.orderRating?.comment).toBe("Good packaging");
    expect(normalized.rating).toBe(4);
    expect(normalized.ratedAt).toBe("2026-12-03T10:30:00.000Z");
  });

  it("renders Rate Order button only for unrated delivered orders and updates UI after submitting", async () => {
    const deliveredUnrated = makeOrder({ id: "ORD-DEL-UI-1", orderId: "ORD-DEL-UI-1", status: "delivered" });
    const inTransit = makeOrder({ id: "ORD-TRN-UI-2", orderId: "ORD-TRN-UI-2", status: "in transit" });

    vi.spyOn(orderService, "getOrders").mockResolvedValue([deliveredUnrated, inTransit]);
    const submitSpy = vi.spyOn(orderService, "submitOrderRating").mockResolvedValue({
      orderId: "ORD-DEL-UI-1",
      orderRating: {
        rating: 4,
        comment: "Fresh groundnut oil",
        submittedAt: "2026-12-08T07:00:00.000Z",
        ratedProductIds: ["prod-oil-1", "prod-spice-1"],
        userId: "ONCUS0000104",
      },
      updatedProducts: [
        { productId: "prod-oil-1", rating: 4, reviewCount: 2 },
        { productId: "prod-spice-1", rating: 4, reviewCount: 1 },
      ],
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <OrdersPage />
      </QueryClientProvider>,
    );

    const rateBtn = await screen.findByTestId("rate-order-button-ORD-DEL-UI-1");
    expect(rateBtn).toBeInTheDocument();
    expect(screen.queryByTestId("rate-order-button-ORD-TRN-UI-2")).not.toBeInTheDocument();

    fireEvent.click(rateBtn);

    expect(screen.getByRole("dialog", { name: /rate order #ORD-DEL-UI-1/i })).toBeInTheDocument();
    expect(
      screen.getByText(/Applies your 5★ rating to all 2 products in this order/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "4 stars" }));
    expect(
      screen.getByText(/Applies your 4★ rating to all 2 products in this order/i),
    ).toBeInTheDocument();

    fireEvent.change(
      screen.getByPlaceholderText(/Share feedback about product freshness/i),
      { target: { value: "Fresh groundnut oil" } },
    );

    fireEvent.click(screen.getByRole("button", { name: "Submit Rating" }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith({
        orderId: "ORD-DEL-UI-1",
        rating: 4,
        comment: "Fresh groundnut oil",
        userId: "ONCUS0000104",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("order-rated-badge-ORD-DEL-UI-1")).toHaveTextContent("★ 4/5 Rated");
      expect(screen.queryByTestId("rate-order-button-ORD-DEL-UI-1")).not.toBeInTheDocument();
    });
  });
});
