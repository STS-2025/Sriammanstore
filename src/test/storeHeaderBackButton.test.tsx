import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { StoreHeader } from "../components/layout/StoreHeader";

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

describe("StoreHeader back button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.history.pushState({}, "", "/");
    vi.restoreAllMocks();
  });

  it("hides the back button on the home page (/)", () => {
    window.history.pushState({}, "", "/");
    render(<StoreHeader />);
    expect(screen.queryByRole("button", { name: "Go back to previous page" })).not.toBeInTheDocument();
  });

  it("renders the back button left of the logo on sub-pages and navigates back on click", () => {
    window.history.pushState({}, "", "/product");
    const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});

    render(<StoreHeader />);
    const backBtn = screen.getByRole("button", { name: "Go back to previous page" });
    expect(backBtn).toBeInTheDocument();

    // Ensure it precedes the brand logo link in DOM order
    const brandLink = screen.getByAltText("Srimanstore.in").closest("a");
    expect(brandLink).not.toBeNull();
    expect(backBtn.compareDocumentPosition(brandLink!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    // On mobile, the back button spans both rows while the address field moves to column 2
    expect(backBtn.className).toContain("row-span-2");
    expect(backBtn.className).toContain("self-stretch");
    const addressField = screen.getByTestId("header-address-field");
    expect(addressField.className).toContain("col-start-2");
    expect(addressField.className).toContain("row-start-2");

    fireEvent.click(backBtn);
    if (window.history.length > 1) {
      expect(backSpy).toHaveBeenCalledTimes(1);
    } else {
      expect(mockNavigate).toHaveBeenCalledWith({ to: "/" });
    }
  });
});
