import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { StoreHeader } from "../components/layout/StoreHeader";
import { HomePage } from "../routes/index";
import { LanguageProvider } from "../context/LanguageContext";
import { productService } from "../services/productService";
import { addressService } from "../services/addressService";
import { settingsService, DEFAULT_DELIVERY_SETTINGS } from "../services/settingsService";
import type { Banner } from "../types";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router",
  );
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useNavigate: () => vi.fn(),
    useRouterState: () => ({ location: { pathname: "/" } }),
    Link: ({ children, to, search, className, ...props }: any) => (
      <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null, isLoading: false }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({ cartCount: 0, cartSubtotal: 0, getItemQuantity: () => 0 }),
}));

vi.mock("../context/WishlistContext", () => ({
  useWishlist: () => ({ wishlistCount: 0, isWishlisted: () => false, toggleWishlist: vi.fn() }),
}));

vi.mock("../context/NotificationContext", () => ({
  useNotifications: () => ({ unreadCount: 2 }),
}));

const bannerFixtures: Banner[] = [
  {
    id: "banner_1",
    title: "Fresh Oils",
    subtitle: "Cold pressed today",
    promoCode: "OIL10",
    promoDiscount: "10% OFF",
    buttonText: "Shop Oils",
    imageUrl: "/banner-1.jpg",
    redirectUrl: "/shop",
  },
  {
    id: "banner_2",
    title: "Organic Grains",
    subtitle: "Farm harvest offers",
    promoCode: "GRAIN5",
    promoDiscount: "5% OFF",
    buttonText: "Shop Grains",
    imageUrl: "/banner-2.jpg",
    redirectUrl: "/shop?deals=true",
  },
  {
    id: "banner_3",
    title: "Festive Combos",
    subtitle: "Extra Smart Coins",
    promoCode: "FESTIVE",
    promoDiscount: "2X COINS",
    buttonText: "Explore",
    imageUrl: "/banner-3.jpg",
    redirectUrl: "/shop",
  },
];

describe("Mobile Home header icons, top dropdown address picker, and swipeable banners", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(productService, "getCategories").mockResolvedValue([]);
    vi.spyOn(productService, "getHomepageCategories").mockResolvedValue([]);
    vi.spyOn(productService, "getProducts").mockResolvedValue([]);
    vi.spyOn(productService, "getAnnouncements").mockResolvedValue([]);
    vi.spyOn(productService, "getBanners").mockResolvedValue(bannerFixtures);
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([]);
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue(
      DEFAULT_DELIVERY_SETTINGS,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders larger notification and mobile account icons on mobile Home header and opens address picker as a top dropdown", async () => {
    render(
      <LanguageProvider>
        <StoreHeader isHomePage />
      </LanguageProvider>,
    );

    const notifIcon = screen.getByTestId("header-notifications-icon");
    const mobileAccountIcon = screen.getByTestId("header-mobile-account-icon");
    const notifLink = screen.getByTestId("header-notifications-link");
    const mobileAccountLink = screen.getByTestId("header-mobile-account-link");

    expect(notifIcon.className).toContain("text-[29px]");
    expect(mobileAccountIcon.className).toContain("text-[29px]");
    expect(notifLink.className).toContain("min-h-11");
    expect(mobileAccountLink.className).toContain("min-h-11");

    const addressTrigger = screen.getByRole("button", { name: /Add address/i });
    fireEvent.click(addressTrigger);

    const backdrop = await screen.findByTestId("address-picker-backdrop");
    const dialog = screen.getByTestId("address-picker-dialog");

    expect(backdrop.className).toContain("items-start");
    expect(dialog.className).toContain("mobile-top-dropdown");
    expect(dialog.className).toContain("rounded-b-3xl");
  });

  it("slides Home banners on mobile touch swipe left and right cleanly", async () => {
    render(
      <LanguageProvider>
        <HomePage />
      </LanguageProvider>,
    );

    const carousel = await screen.findByTestId("home-banner-carousel");
    const track = screen.getByTestId("home-banner-track");
    const dot1 = screen.getByRole("button", { name: "Show promotion 1" });
    const dot2 = screen.getByRole("button", { name: "Show promotion 2" });
    const dot3 = screen.getByRole("button", { name: "Show promotion 3" });

    expect(dot1).toHaveAttribute("aria-current", "true");
    expect(track.style.transform).toContain("-0%");

    // Touch swipe left -> advances to banner 2
    fireEvent.touchStart(carousel, { touches: [{ clientX: 280, clientY: 120 }] });
    fireEvent.touchMove(carousel, { touches: [{ clientX: 160, clientY: 124 }] });
    fireEvent.touchEnd(carousel, { changedTouches: [{ clientX: 140, clientY: 125 }] });

    await waitFor(() => {
      expect(dot2).toHaveAttribute("aria-current", "true");
      expect(track.style.transform).toContain("-100%");
    });

    // Touch swipe right -> navigates back to banner 1
    fireEvent.touchStart(carousel, { touches: [{ clientX: 100, clientY: 120 }] });
    fireEvent.touchMove(carousel, { touches: [{ clientX: 240, clientY: 118 }] });
    fireEvent.touchEnd(carousel, { changedTouches: [{ clientX: 250, clientY: 118 }] });

    await waitFor(() => {
      expect(dot1).toHaveAttribute("aria-current", "true");
      expect(track.style.transform).toContain("-0%");
    });

    // Touch swipe right from first slide -> wraps to last banner 3
    fireEvent.touchStart(carousel, { touches: [{ clientX: 80, clientY: 120 }] });
    fireEvent.touchEnd(carousel, { changedTouches: [{ clientX: 220, clientY: 120 }] });

    await waitFor(() => {
      expect(dot3).toHaveAttribute("aria-current", "true");
      expect(track.style.transform).toContain("-200%");
    });
  });
});
