import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { BottomNav } from "../components/layout/BottomNav";
import {
  VIEW_CART_ACTIVE_DURATION_MS,
  VIEW_CART_COLLAPSE_ANIMATION_MS,
  activateMobileViewCartOverlay,
  resetMobileViewCartOverlay,
} from "../hooks/useMobileViewCartOverlay";
import {
  MOBILE_SCROLL_SHOW_DELAY_MS,
  resetMobileScrollHide,
} from "../hooks/useMobileScrollHide";

let mockPathname = "/";
let mockCartCount = 2;
let mockCartSubtotal = 240;

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useRouterState: () => ({ location: { pathname: mockPathname } }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({
    cartCount: mockCartCount,
    cartSubtotal: mockCartSubtotal,
  }),
}));

vi.mock("../hooks/useCartFlyAnimation", () => ({
  CART_ADD_ANIMATION_EVENT: "store:add-to-cart-animation",
  useCartFlyAnimation: () => false,
}));

describe("BottomNav View Cart 6-second shrink-into-cart animation", () => {
  const originalAnimate = Element.prototype.animate;
  const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;

  beforeEach(() => {
    vi.useFakeTimers();
    mockPathname = "/";
    mockCartCount = 2;
    mockCartSubtotal = 240;
    window.history.replaceState({}, "", "/");
    Object.defineProperty(window, "scrollY", { value: 0, writable: true, configurable: true });
    resetMobileViewCartOverlay();
    resetMobileScrollHide();
  });

  afterEach(() => {
    resetMobileViewCartOverlay();
    resetMobileScrollHide();
    Element.prototype.animate = originalAnimate;
    Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("shrinks and animates View Cart bar into the Cart icon after 6 seconds, then hides it", () => {
    const animateCalls: Array<{ el: Element; keyframes: Keyframe[] }> = [];
    Element.prototype.animate = function (keyframes: Keyframe[] | PropertyIndexedKeyframes | null) {
      animateCalls.push({
        el: this,
        keyframes: Array.isArray(keyframes) ? keyframes : [],
      });
      return {
        finished: Promise.resolve(),
        cancel: vi.fn(),
      } as unknown as Animation;
    };

    Element.prototype.getBoundingClientRect = function () {
      if (this.getAttribute("data-testid") === "mobile-view-cart-bar") {
        return {
          left: 16,
          top: 640,
          width: 340,
          height: 48,
          right: 356,
          bottom: 688,
          x: 16,
          y: 640,
          toJSON: () => {},
        } as DOMRect;
      }
      return {
        left: 310,
        top: 720,
        width: 24,
        height: 24,
        right: 334,
        bottom: 744,
        x: 310,
        y: 720,
        toJSON: () => {},
      } as DOMRect;
    };

    render(<BottomNav />);

    const bar = screen.getByTestId("mobile-view-cart-bar");
    expect(bar).toBeInTheDocument();
    expect(bar).toHaveAttribute("data-collapsing", "false");

    const beforeExpiryMs = Math.max(100, VIEW_CART_ACTIVE_DURATION_MS - 1000);
    act(() => {
      vi.advanceTimersByTime(beforeExpiryMs);
    });
    expect(screen.getByTestId("mobile-view-cart-bar")).toHaveAttribute("data-collapsing", "false");

    // Reaching VIEW_CART_ACTIVE_DURATION_MS starts shrink-to-cart animation on both the bar and cart icon.
    act(() => {
      vi.advanceTimersByTime(VIEW_CART_ACTIVE_DURATION_MS - beforeExpiryMs);
    });

    const collapsingBar = screen.getByTestId("mobile-view-cart-bar");
    expect(collapsingBar).toHaveAttribute("data-collapsing", "true");
    expect(animateCalls.some((call) => call.el === collapsingBar)).toBe(true);
    expect(animateCalls.length).toBeGreaterThanOrEqual(2);

    act(() => {
      vi.advanceTimersByTime(VIEW_CART_COLLAPSE_ANIMATION_MS + 100);
    });
    expect(screen.queryByTestId("mobile-view-cart-bar")).not.toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("re-activates View Cart bar for another 6 seconds when another product is added", () => {
    const { rerender } = render(<BottomNav />);
    expect(screen.getByTestId("mobile-view-cart-bar")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(VIEW_CART_ACTIVE_DURATION_MS);
    });
    act(() => {
      vi.advanceTimersByTime(VIEW_CART_COLLAPSE_ANIMATION_MS + 100);
    });
    expect(screen.queryByTestId("mobile-view-cart-bar")).not.toBeInTheDocument();

    act(() => {
      mockCartCount = 3;
      mockCartSubtotal = 360;
      activateMobileViewCartOverlay();
      rerender(<BottomNav />);
    });

    expect(screen.getByTestId("mobile-view-cart-bar")).toBeInTheDocument();
    expect(screen.getByText("3 items")).toBeInTheDocument();

    // Resets full countdown if another product is added mid-way.
    const midAdvanceMs = Math.max(500, Math.floor(VIEW_CART_ACTIVE_DURATION_MS * 0.4));
    act(() => {
      vi.advanceTimersByTime(midAdvanceMs);
      activateMobileViewCartOverlay();
    });
    act(() => {
      vi.advanceTimersByTime(midAdvanceMs);
    });
    expect(screen.getByTestId("mobile-view-cart-bar")).toHaveAttribute("data-collapsing", "false");

    act(() => {
      vi.advanceTimersByTime(VIEW_CART_ACTIVE_DURATION_MS - midAdvanceMs);
    });
    act(() => {
      vi.advanceTimersByTime(VIEW_CART_COLLAPSE_ANIMATION_MS + 100);
    });
    expect(screen.queryByTestId("mobile-view-cart-bar")).not.toBeInTheDocument();
  });

  it("waits until BottomNav is visible before collapsing into the Cart icon if scrolled", () => {
    mockPathname = "/product";
    window.history.replaceState({}, "", "/product");

    render(<BottomNav />);
    expect(screen.getByTestId("mobile-view-cart-bar")).toBeInTheDocument();

    // Hide BottomNav during active vertical scroll
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 260, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    // Advance past 6 seconds while keeping BottomNav scrolled/hidden cleanly
    const scrollStepMs = Math.max(100, Math.floor(MOBILE_SCROLL_SHOW_DELAY_MS * 0.7));
    act(() => {
      let elapsed = 0;
      let y = 260;
      while (elapsed < VIEW_CART_ACTIVE_DURATION_MS + 200) {
        vi.advanceTimersByTime(scrollStepMs);
        elapsed += scrollStepMs;
        y += 120;
        Object.defineProperty(window, "scrollY", { value: y, writable: true, configurable: true });
        document.dispatchEvent(new Event("scroll"));
      }
    });

    // BottomNav is still hidden before MOBILE_SCROLL_SHOW_DELAY_MS elapses
    expect(screen.getByTestId("mobile-view-cart-bar")).toHaveAttribute("data-collapsing", "false");

    // Once user stops scrolling and BottomNav reappears, the expired View Cart bar collapses into it
    act(() => {
      vi.advanceTimersByTime(MOBILE_SCROLL_SHOW_DELAY_MS + 50);
    });
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByTestId("mobile-view-cart-bar")).toHaveAttribute("data-collapsing", "true");

    act(() => {
      vi.advanceTimersByTime(VIEW_CART_COLLAPSE_ANIMATION_MS + 100);
    });
    expect(screen.queryByTestId("mobile-view-cart-bar")).not.toBeInTheDocument();
  });
});
