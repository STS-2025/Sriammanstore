import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
import { RouteNavigationProgress } from "../components/layout/RouteNavigationProgress";
import { getRouteLoadingConfig } from "../components/layout/routeLoadingConfig";

let mockRouterState = {
  isLoading: false,
  status: "idle",
  location: { pathname: "/" },
  resolvedLocation: { pathname: "/" },
};

vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: any) => (select ? select(mockRouterState) : mockRouterState),
}));

describe("Unique per-page loading animations across routes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockRouterState = {
      isLoading: false,
      status: "idle",
      location: { pathname: "/" },
      resolvedLocation: { pathname: "/" },
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("maps each storefront route to a distinct animation theme, icon scene, label, and accent", () => {
    const routes = [
      { path: "/", expectedKey: "home", expectedClass: ".store-loading-bag" },
      { path: "/shop", expectedKey: "shop", expectedClass: ".route-anim-shop" },
      { path: "/product", expectedKey: "product", expectedClass: ".route-anim-product" },
      { path: "/cart", expectedKey: "cart", expectedClass: ".route-anim-cart" },
      { path: "/checkout", expectedKey: "checkout", expectedClass: ".route-anim-checkout" },
      { path: "/orders", expectedKey: "orders", expectedClass: ".route-anim-orders" },
      { path: "/order-details", expectedKey: "order-details", expectedClass: ".route-anim-order-details" },
      { path: "/wishlist", expectedKey: "wishlist", expectedClass: ".route-anim-wishlist" },
      { path: "/rewards", expectedKey: "rewards", expectedClass: ".route-anim-rewards" },
      { path: "/addresses", expectedKey: "addresses", expectedClass: ".route-anim-addresses" },
      { path: "/notifications", expectedKey: "notifications", expectedClass: ".route-anim-notifications" },
      { path: "/account", expectedKey: "account", expectedClass: ".route-anim-account" },
      { path: "/profile", expectedKey: "profile", expectedClass: ".route-anim-profile" },
      { path: "/vip", expectedKey: "vip", expectedClass: ".route-anim-vip" },
      { path: "/refer", expectedKey: "refer", expectedClass: ".route-anim-refer" },
      { path: "/help", expectedKey: "help", expectedClass: ".route-anim-help" },
      { path: "/settings", expectedKey: "settings", expectedClass: ".route-anim-settings" },
      { path: "/policies", expectedKey: "policies", expectedClass: ".route-anim-policies" },
      { path: "/login", expectedKey: "auth", expectedClass: ".route-anim-auth" },
    ];

    const seenLabels = new Set<string>();
    for (const r of routes) {
      const cfg = getRouteLoadingConfig(r.path);
      expect(cfg.key).toBe(r.expectedKey);
      expect(seenLabels.has(cfg.label)).toBe(false);
      seenLabels.add(cfg.label);

      const { container, unmount } = render(<StoreLoadingScreen routePath={r.path} />);
      expect(container.querySelector(`[data-route-theme="${r.expectedKey}"]`)).toBeTruthy();
      expect(container.querySelector(r.expectedClass)).toBeTruthy();
      expect(screen.getByText(cfg.label)).toBeInTheDocument();
      unmount();
    }
  });

  it("displays each target page's unique animation when switching between pages and dismisses smoothly", () => {
    const { container, rerender } = render(<RouteNavigationProgress />);

    // Initial mount stays hidden
    expect(screen.queryByTestId("route-navigation-progress")).toBeNull();

    // Switch from "/" to "/cart"
    mockRouterState = {
      isLoading: false,
      status: "idle",
      location: { pathname: "/cart" },
      resolvedLocation: { pathname: "/cart" },
    };
    rerender(<RouteNavigationProgress />);

    let overlay = screen.getByTestId("route-navigation-progress");
    expect(overlay).toHaveAttribute("data-route-path", "/cart");
    expect(container.querySelector('[data-route-theme="cart"]')).toBeTruthy();
    expect(container.querySelector(".route-anim-cart")).toBeTruthy();
    expect(screen.getByText("Preparing your cart…")).toBeInTheDocument();

    // Auto-dismisses after transition showcase completes
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByTestId("route-navigation-progress")).toBeNull();

    // Switch from "/cart" to "/orders" while pending -> shows Orders truck animation
    mockRouterState = {
      isLoading: true,
      status: "pending",
      location: { pathname: "/cart" },
      resolvedLocation: { pathname: "/orders" },
    };
    rerender(<RouteNavigationProgress />);

    overlay = screen.getByTestId("route-navigation-progress");
    expect(overlay).toHaveAttribute("data-route-path", "/orders");
    expect(container.querySelector('[data-route-theme="orders"]')).toBeTruthy();
    expect(container.querySelector(".route-anim-orders")).toBeTruthy();
    expect(screen.getByText("Tracking your orders…")).toBeInTheDocument();

    // Navigating from "/cart" to "/product" while resolvedLocation still points at "/cart" shows Product loading screen
    mockRouterState = {
      isLoading: false,
      status: "idle",
      location: { pathname: "/cart" },
      resolvedLocation: { pathname: "/cart" },
    };
    rerender(<RouteNavigationProgress />);
    act(() => {
      vi.advanceTimersByTime(500);
    });

    mockRouterState = {
      isLoading: true,
      status: "pending",
      location: { pathname: "/product" },
      resolvedLocation: { pathname: "/cart" },
    };
    rerender(<RouteNavigationProgress />);

    overlay = screen.getByTestId("route-navigation-progress");
    expect(overlay).toHaveAttribute("data-route-path", "/product");
    expect(container.querySelector('[data-route-theme="product"]')).toBeTruthy();
    expect(container.querySelector(".route-anim-product")).toBeTruthy();
    expect(screen.getByText("Opening product details…")).toBeInTheDocument();
  });

  it("shows dedicated order-details animation when switching from /orders list to a specific /orders?id=... page", () => {
    mockRouterState = {
      isLoading: false,
      status: "idle",
      location: { pathname: "/orders" },
      resolvedLocation: { pathname: "/orders" },
    };
    const { container, rerender } = render(<RouteNavigationProgress />);

    expect(screen.queryByTestId("route-navigation-progress")).toBeNull();

    // Opening a specific order via /orders?id=ORD-9365 triggers order-details animation
    mockRouterState = {
      isLoading: false,
      status: "idle",
      location: { pathname: "/orders", searchStr: "?id=ORD-9365", search: { id: "ORD-9365" } } as any,
      resolvedLocation: { pathname: "/orders" },
    };
    rerender(<RouteNavigationProgress />);

    const overlay = screen.getByTestId("route-navigation-progress");
    expect(overlay).toHaveAttribute("data-route-path", "/orders?id=ORD-9365");
    expect(container.querySelector('[data-route-theme="order-details"]')).toBeTruthy();
    expect(container.querySelector(".route-anim-order-details")).toBeTruthy();
    expect(screen.getByText("Loading order #ORD-9365…")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByTestId("route-navigation-progress")).toBeNull();
  });
});
