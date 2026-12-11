import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { StoreHeader } from "../components/layout/StoreHeader";
import { addressService } from "../services/addressService";
import { apiClient } from "../services/apiClient";
import type { Address, User } from "../types";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => mockNavigate,
}));

const mockUser: User = {
  id: "ONCUS0000104",
  userId: "ONCUS0000104",
  name: "Arun Kumar",
  phone: "+919876543210",
  email: "arun@example.com",
  smartCoins: 100,
  isVIP: false,
  referralCode: "ONCUS0000104",
  createdAt: "2026-10-29T00:00:00Z",
};

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: mockUser, isLoading: false }),
}));

vi.mock("../context/CartContext", () => ({
  useCart: () => ({ cartCount: 0, cartSubtotal: 0 }),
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

vi.mock("../services/productService", () => ({
  productService: {
    getCategories: vi.fn(async () => []),
  },
}));

vi.mock("../services/settingsService", () => ({
  DEFAULT_DELIVERY_SETTINGS: {
    deliveryEnabled: true,
    deliveryRadiusKm: 50,
    deliveryZones: [],
    storeCoordinates: { lat: 11.4595, lng: 77.3338 },
    storeName: "Sriman Smart Store",
    storeAddress: "Gobichettipalayam",
    serviceAreaDistrict: "Erode",
    serviceAreaState: "Tamil Nadu",
  },
  settingsService: {
    getDeliveryConfiguration: vi.fn(async () => ({
      deliveryEnabled: true,
      deliveryRadiusKm: 50,
      deliveryZones: [],
      storeCoordinates: { lat: 11.4595, lng: 77.3338 },
      storeName: "Sriman Smart Store",
      storeAddress: "Gobichettipalayam",
      serviceAreaDistrict: "Erode",
      serviceAreaState: "Tamil Nadu",
    })),
  },
}));

const savedAddresses: Address[] = [
  {
    id: "addr_home",
    userId: "ONCUS0000104",
    tag: "Home",
    name: "Arun Kumar",
    phone: "+919876543210",
    houseNo: "14/2",
    street: "Kutchery Street",
    city: "Gobichettipalayam",
    pincode: "638452",
    lat: 11.4602,
    lng: 77.3341,
    isDefault: false,
  },
];

describe("StoreHeader address loading across navigation to Product page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    addressService.clearAddressCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    addressService.clearAddressCache();
  });

  it("displays cached address immediately on /product header even without isDefault flag or while background refresh is in flight", async () => {
    const apiGetSpy = vi.spyOn(apiClient, "get").mockResolvedValue(savedAddresses);

    // 1. Mount Home header and let it load addresses
    window.history.pushState({}, "", "/");
    const { unmount } = render(<StoreHeader isHomePage />);

    await waitFor(() => {
      expect(
        screen.getByText(/Kutchery Street, Gobichettipalayam, 638452/i)
      ).toBeInTheDocument();
    });
    expect(apiGetSpy).toHaveBeenCalledTimes(1);

    unmount();

    // 2. Navigate to /product where a slow network request is in flight:
    // header must IMMEDIATELY render cached address (never flash "Add address")
    let resolveSlowFetch!: (val: Address[]) => void;
    const pendingFetch = new Promise<Address[]>((resolve) => {
      resolveSlowFetch = resolve;
    });
    apiGetSpy.mockReturnValue(pendingFetch as Promise<any>);

    window.history.pushState({}, "", "/product?id=prod_1");
    render(<StoreHeader />);

    expect(
      screen.getByText(/Kutchery Street, Gobichettipalayam, 638452/i)
    ).toBeInTheDocument();
    expect(screen.queryByText("Add address")).toBeNull();

    resolveSlowFetch(savedAddresses);
    await waitFor(() => {
      expect(
        screen.getByText(/Kutchery Street, Gobichettipalayam, 638452/i)
      ).toBeInTheDocument();
    });
  });

  it("deduplicates concurrent getAddresses requests during product page loading -> loaded remount", async () => {
    let resolveFetch!: (val: Address[]) => void;
    const deferred = new Promise<Address[]>((resolve) => {
      resolveFetch = resolve;
    });
    const apiGetSpy = vi.spyOn(apiClient, "get").mockReturnValue(deferred as Promise<any>);

    window.history.pushState({}, "", "/product?id=prod_1");
    const { rerender } = render(<StoreHeader key="loading-header" />);
    rerender(<StoreHeader key="loaded-header" />);

    expect(apiGetSpy).toHaveBeenCalledTimes(1);

    resolveFetch([
      {
        ...savedAddresses[0]!,
        isDefault: true,
      },
    ]);

    await waitFor(() => {
      expect(
        screen.getByText(/Kutchery Street, Gobichettipalayam, 638452/i)
      ).toBeInTheDocument();
    });
  });
});
