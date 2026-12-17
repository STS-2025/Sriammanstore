import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import {
  MOBILE_SCROLL_SHOW_DELAY_MS,
  resetMobileScrollHide,
  shouldEnableMobileScrollHide,
} from "../hooks/useMobileScrollHide";

let mockPathname = "/";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  useRouterState: () => ({ location: { pathname: mockPathname } }),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null, isLoading: false }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({ cartCount: 2, cartSubtotal: 199 }),
}));

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({ unreadCount: 0 }),
}));

vi.mock("../context/LanguageContext", () => ({
  useLanguage: () => ({
    language: "en",
    toggleLanguage: vi.fn(),
    t: (en: string) => en,
  }),
}));

vi.mock("../hooks/useCartFlyAnimation", () => ({
  CART_ADD_ANIMATION_EVENT: "store:add-to-cart-animation",
  useCartFlyAnimation: () => false,
}));

vi.mock("../services/productService", () => ({
  productService: {
    getHomepageCategories: vi.fn(async () => []),
    getCategories: vi.fn(async () => []),
  },
}));

vi.mock("../services/addressService", () => ({
  addressService: {
    getAddresses: vi.fn(async () => []),
    validateDeliveryServiceability: vi.fn(() => ({ serviceable: true })),
  },
}));

vi.mock("../services/settingsService", () => ({
  DEFAULT_DELIVERY_SETTINGS: {
    storeLatitude: 0,
    storeLongitude: 0,
    maxDeliveryRadiusKm: 10,
  },
  settingsService: {
    getDeliveryConfiguration: vi.fn(async () => ({
      storeLatitude: 0,
      storeLongitude: 0,
      maxDeliveryRadiusKm: 10,
    })),
  },
}));

describe("Mobile scroll auto-hide for StoreHeader and BottomNav", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockPathname = "/";
    window.history.replaceState({}, "", "/");
    Object.defineProperty(window, "scrollY", { value: 0, writable: true, configurable: true });
    resetMobileScrollHide();
  });

  afterEach(() => {
    resetMobileScrollHide();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("hides both StoreHeader and BottomNav while scrolling on enabled pages and shows them after stopping", () => {
    mockPathname = "/orders";
    window.history.replaceState({}, "", "/orders");

    const { container } = render(
      <>
        <StoreHeader />
        <BottomNav />
      </>,
    );

    const header = container.querySelector("header")!;
    const nav = container.querySelector("nav")!;

    expect(header.className).toContain("translate-y-0");
    expect(nav.className).toContain("translate-y-0");

    act(() => {
      Object.defineProperty(window, "scrollY", { value: 240, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-full");

    const firstPauseMs = Math.max(50, Math.floor(MOBILE_SCROLL_SHOW_DELAY_MS * 0.6));
    const secondPauseMs = Math.max(50, Math.floor(MOBILE_SCROLL_SHOW_DELAY_MS * 0.8));

    act(() => {
      vi.advanceTimersByTime(firstPauseMs);
    });
    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-full");

    // Continuing to scroll resets the idle timeout.
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 380, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    act(() => {
      vi.advanceTimersByTime(secondPauseMs);
    });
    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-full");

    act(() => {
      vi.advanceTimersByTime(MOBILE_SCROLL_SHOW_DELAY_MS - secondPauseMs);
    });
    expect(header.className).toContain("translate-y-0");
    expect(nav.className).toContain("translate-y-0");
  });

  it("ignores short scroll movement and waits for a deliberate downward scroll before hiding", () => {
    mockPathname = "/orders";
    window.history.replaceState({}, "", "/orders");

    const { container } = render(
      <>
        <StoreHeader />
        <BottomNav />
      </>,
    );

    const header = container.querySelector("header")!;
    const nav = container.querySelector("nav")!;

    act(() => {
      Object.defineProperty(window, "scrollY", { value: 32, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    expect(header.className).toContain("translate-y-0");
    expect(nav.className).toContain("translate-y-0");

    act(() => {
      Object.defineProperty(window, "scrollY", { value: 64, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-full");
  });

  it("hides reliably during slow scrolling without reacting to tiny direction reversals", () => {
    mockPathname = "/orders";
    window.history.replaceState({}, "", "/orders");

    const { container } = render(
      <>
        <StoreHeader />
        <BottomNav />
      </>,
    );

    const header = container.querySelector("header")!;
    const nav = container.querySelector("nav")!;

    // Slow, one-pixel scroll events should accumulate rather than being discarded.
    for (let scrollTop = 1; scrollTop <= 50; scrollTop += 1) {
      act(() => {
        Object.defineProperty(window, "scrollY", {
          value: scrollTop,
          writable: true,
          configurable: true,
        });
        document.dispatchEvent(new Event("scroll"));
      });
    }

    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-full");

    // Small upward movement must reset the accumulated downward delta.
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 48, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
      Object.defineProperty(window, "scrollY", { value: 52, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-full");
  });

  it("reacts to scrollable product list containers and ignores horizontal carousels", () => {
    mockPathname = "/shop";
    window.history.replaceState({}, "", "/shop");

    const { container } = render(
      <>
        <StoreHeader />
        <BottomNav />
      </>,
    );

    const header = container.querySelector("header")!;
    const nav = container.querySelector("nav")!;

    const horizontalRow = document.createElement("div");
    Object.defineProperty(horizontalRow, "scrollHeight", { value: 200 });
    Object.defineProperty(horizontalRow, "clientHeight", { value: 200 });
    Object.defineProperty(horizontalRow, "scrollTop", { value: 0 });
    document.body.appendChild(horizontalRow);

    act(() => {
      horizontalRow.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("translate-y-0");
    expect(nav.className).toContain("translate-y-0");
    horizontalRow.remove();

    const shopScrollSection = document.createElement("section");
    Object.defineProperty(shopScrollSection, "scrollHeight", { value: 1200 });
    Object.defineProperty(shopScrollSection, "clientHeight", { value: 450 });
    Object.defineProperty(shopScrollSection, "scrollTop", { value: 180, writable: true });
    document.body.appendChild(shopScrollSection);

    act(() => {
      shopScrollSection.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-0");
    expect(screen.queryByTestId("mobile-header-search-row")).not.toBeInTheDocument();

    // The header remains hidden after scrolling pauses, while BottomNav stays visible.
    act(() => {
      vi.advanceTimersByTime(MOBILE_SCROLL_SHOW_DELAY_MS);
    });
    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-0");

    // Partial upward scroll before reaching top end keeps StoreHeader hidden on /shop
    act(() => {
      Object.defineProperty(shopScrollSection, "scrollTop", { value: 90, writable: true });
      shopScrollSection.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-0");

    // Reaching top end restores StoreHeader; BottomNav remains visible throughout.
    act(() => {
      Object.defineProperty(shopScrollSection, "scrollTop", { value: 0, writable: true });
      shopScrollSection.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("translate-y-0");
    expect(nav.className).toContain("translate-y-0");
    shopScrollSection.remove();
  });

  it("keeps StoreHeader and BottomNav visible on transactional and form pages", () => {
    expect(shouldEnableMobileScrollHide("/checkout")).toBe(false);
    expect(shouldEnableMobileScrollHide("/cart")).toBe(false);
    expect(shouldEnableMobileScrollHide("/login")).toBe(false);

    mockPathname = "/checkout";
    window.history.replaceState({}, "", "/checkout");

    const { container } = render(
      <>
        <StoreHeader />
        <BottomNav />
      </>,
    );

    const header = container.querySelector("header")!;
    const nav = container.querySelector("nav")!;

    act(() => {
      Object.defineProperty(window, "scrollY", { value: 300, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    expect(header.className).toContain("translate-y-0");
    expect(nav.className).toContain("translate-y-0");
  });

  it("shows header search bar on Home only when scrolling upwards (or at top), while BottomNav returns after idle delay", () => {
    mockPathname = "/";
    window.history.replaceState({}, "", "/");

    const { container } = render(
      <>
        <StoreHeader />
        <BottomNav />
      </>,
    );

    const header = container.querySelector("header")!;
    const nav = container.querySelector("nav")!;

    expect(screen.queryByTestId("mobile-header-search-row")).not.toBeInTheDocument();

    // Scroll down on Home -> both header and BottomNav hide
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 260, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-full");
    expect(screen.getByTestId("mobile-header-search-row")).toBeInTheDocument();

    // After idle delay without scrolling upwards -> BottomNav reappears, but Home header stays hidden
    act(() => {
      vi.advanceTimersByTime(MOBILE_SCROLL_SHOW_DELAY_MS);
    });

    expect(header.className).toContain("-translate-y-full");
    expect(nav.className).toContain("translate-y-0");

    // Scroll upwards -> reveals ONLY the search bar on mobile without the full StoreHeader bar
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 200, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    expect(header.className).toContain("translate-y-0");
    expect(screen.getByTestId("mobile-store-header-bar").className).toContain("hidden md:flex");
    expect(screen.getByTestId("mobile-header-search-row")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(MOBILE_SCROLL_SHOW_DELAY_MS);
    });
    expect(header.className).toContain("translate-y-0");
    expect(screen.getByTestId("mobile-store-header-bar").className).toContain("hidden md:flex");

    // Scroll down again -> Home header hides immediately
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 320, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("-translate-y-full");

    // Returning to top restores header and hides scrolled search row
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 0, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    expect(header.className).toContain("translate-y-0");
    expect(screen.getByTestId("mobile-store-header-bar").className).not.toContain("hidden md:flex");
    expect(screen.queryByTestId("mobile-header-search-row")).not.toBeInTheDocument();
  });

  it("opens header search in place when BottomNav Search is clicked without scrolling to top", () => {
    const scrollToSpy = vi.fn();
    window.scrollTo = scrollToSpy;

    mockPathname = "/product";
    window.history.replaceState({}, "", "/product");

    const { container } = render(
      <>
        <StoreHeader />
        <BottomNav />
      </>,
    );

    act(() => {
      Object.defineProperty(window, "scrollY", { value: 420, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });

    const header = container.querySelector("header")!;
    expect(header.className).toContain("-translate-y-full");

    const searchTabBtn = screen.getByRole("button", { name: /Browse all products/i });
    fireEvent.click(searchTabBtn);

    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(header.className).toContain("translate-y-0");
    const headerInput = document.getElementById("store-header-mobile-search-input");
    expect(headerInput).toBeInTheDocument();
    expect(document.activeElement).toBe(headerInput);
  });

  it("shows only the top search bar without the StoreHeader bar when clicking footer Search on Home", () => {
    mockPathname = "/";
    window.history.replaceState({}, "", "/");

    const { container } = render(
      <>
        <StoreHeader isHomePage />
        <BottomNav />
      </>,
    );

    const header = container.querySelector("header")!;
    const storeHeaderBar = screen.getByTestId("mobile-store-header-bar");
    expect(storeHeaderBar.className).not.toContain("hidden md:flex");
    expect(screen.queryByTestId("mobile-header-search-row")).not.toBeInTheDocument();

    const searchBtn = screen.getByRole("button", { name: /^Search products$/i });
    fireEvent.click(searchBtn);

    expect(header.className).toContain("translate-y-0");
    expect(storeHeaderBar.className).toContain("hidden md:flex");
    const searchRow = screen.getByTestId("mobile-header-search-row");
    expect(searchRow).toBeInTheDocument();
    const headerInput = document.getElementById("store-header-mobile-search-input");
    expect(document.activeElement).toBe(headerInput);

    // Closing search restores the mobile StoreHeader bar cleanly
    fireEvent.click(screen.getByRole("button", { name: "Close mobile search" }));
    expect(storeHeaderBar.className).not.toContain("hidden md:flex");
    expect(screen.queryByTestId("mobile-header-search-row")).not.toBeInTheDocument();
  });

  it("keeps StoreHeader hidden on mobile when scrolled down on /product until returning to the top", () => {
    mockPathname = "/product";
    window.history.replaceState({}, "", "/product");

    const { container } = render(
      <>
        <StoreHeader />
        <BottomNav />
      </>,
    );

    const header = container.querySelector("header")!;
    expect(header.className).toContain("translate-y-0");

    // Scroll down on Product page -> top header hides
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 240, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("-translate-y-full");

    // Stopping while still scrolled down keeps top header hidden
    act(() => {
      vi.advanceTimersByTime(MOBILE_SCROLL_SHOW_DELAY_MS * 2);
    });
    expect(header.className).toContain("-translate-y-full");

    // Partial scroll up while still scrolled down keeps top header hidden
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 120, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("-translate-y-full");

    // Scrolling back to top restores top header
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 0, writable: true, configurable: true });
      document.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("translate-y-0");
  });
});
