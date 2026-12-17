import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { StoreHeader } from "../components/layout/StoreHeader";
import { OPEN_MOBILE_SEARCH_EVENT } from "../hooks/useMobileScrollHide";

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => mockNavigate,
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null, isLoading: false }),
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
    getCachedProductsSnapshot: vi.fn(() => [
      {
        id: "millet-flour",
        name: "Millet Flour",
        category: "flour",
        tags: ["healthy"],
        isActive: true,
      },
    ]),
    getProducts: vi.fn(async () => []),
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

vi.mock("../hooks/useCartFlyAnimation", () => ({
  useCartFlyAnimation: () => false,
}));

describe("StoreHeader top search bar clear cross", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.history.pushState({}, "", "/");
    vi.restoreAllMocks();
  });

  it("shows a clear cross before voice search when the desktop query has text", () => {
    window.history.pushState({}, "", "/shop");
    render(<StoreHeader />);

    const desktopInput = screen.getByPlaceholderText("Search rice, groceries, essentials...") as HTMLInputElement;
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    fireEvent.focus(desktopInput);
    expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();

    fireEvent.change(desktopInput, { target: { value: "Millet" } });
    expect(desktopInput.value).toBe("Millet");

    const clearBtn = screen.getByRole("button", { name: "Clear search" });
    const voiceBtn = screen.getByRole("button", { name: "Start voice search" });
    expect(clearBtn.compareDocumentPosition(voiceBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(clearBtn);
    expect(desktopInput.value).toBe("");

    fireEvent.blur(desktopInput);
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
  });

  it("shows a clear cross before voice search when the mobile query has text", () => {
    window.history.pushState({}, "", "/product");
    render(<StoreHeader />);

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_MOBILE_SEARCH_EVENT));
    });

    const mobileInput = document.getElementById("store-header-mobile-search-input") as HTMLInputElement;
    expect(mobileInput).toBeInTheDocument();

    fireEvent.focus(mobileInput);
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    fireEvent.change(mobileInput, { target: { value: "Oil" } });
    expect(mobileInput.value).toBe("Oil");

    const clearBtn = screen.getByRole("button", { name: "Clear search" });
    const voiceBtn = screen.getByRole("button", { name: "Start voice search" });
    expect(clearBtn.compareDocumentPosition(voiceBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(clearBtn);
    expect(mobileInput.value).toBe("");
    expect(mobileInput).toHaveFocus();

    fireEvent.blur(mobileInput);
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
  });

  it("lists matching products beneath the mobile header search input", () => {
    window.history.pushState({}, "", "/product");
    render(<StoreHeader />);

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_MOBILE_SEARCH_EVENT));
    });

    const mobileInput = document.getElementById("store-header-mobile-search-input") as HTMLInputElement;
    fireEvent.change(mobileInput, { target: { value: "Millet" } });

    expect(screen.getByTestId("header-product-search-results")).toBeInTheDocument();
    expect(screen.getByRole("option")).toHaveTextContent("Millet Flour");
  });

  it("hides native WebKit/Edge search clear buttons in styles.css so no duplicate cross appears", () => {
    const cssPath = path.resolve(__dirname, "../styles.css");
    const css = fs.readFileSync(cssPath, "utf8");
    expect(css).toContain('input[type="search"]::-webkit-search-cancel-button');
    expect(css).toContain("display: none;");
  });
});
