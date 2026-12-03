import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AuthProvider } from "../context/AuthContext";
import { CartProvider } from "../context/CartContext";
import { WishlistProvider } from "../context/WishlistContext";
import { LanguageProvider } from "../context/LanguageContext";
import { ProductCard } from "../components/product/ProductCard";
import { cartService } from "../services/cartService";
import { productService } from "../services/productService";
import type { Product } from "../types";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search, className, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
      {children}
    </a>
  ),
}));

const multiVariantSpice: Product = {
  id: "prod_sambar_test",
  name: "Sakthi Sambar Powder",
  category: "Spices",
  categorySlug: "spices",
  brand: "Sakthi",
  rating: 0,
  reviewCount: 0,
  description: "Authentic sambar masala",
  imageUrl: "",
  images: [],
  tags: [],
  isActive: true,
  options: [
    { unit: "g", unitSize: "50", mrp: 24, offerPrice: 20, stock: 10 },
    { unit: "g", unitSize: "20", mrp: 16, offerPrice: 10, stock: 12 },
  ],
};

function renderWithRealCart(ui: React.ReactNode) {
  return render(
    <LanguageProvider>
      <AuthProvider>
        <CartProvider>
          <WishlistProvider>{ui}</WishlistProvider>
        </CartProvider>
      </AuthProvider>
    </LanguageProvider>
  );
}

describe("Multi-variant ProductCard + real CartProvider flow", () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(productService, "getProductById").mockResolvedValue(multiVariantSpice);
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
  });

  afterEach(() => {
    localStorage.clear();
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
  });

  it("updates multiple variants live in cart, persists across remount, and supports reopening to update quantities", async () => {
    const { unmount } = renderWithRealCart(<ProductCard product={multiVariantSpice} />);

    // Wait for initial guest cart hydration
    const addBtn = await screen.findByRole("button", { name: /add to cart/i });
    fireEvent.click(addBtn);

    expect(screen.queryByRole("button", { name: /add to your cart/i })).toBeNull();

    // Rows are sorted ascending (20g first, 50g second)
    const rows = screen.getAllByTestId(/^variant-option-row-/);
    expect(rows[0]).toHaveTextContent("20g");
    expect(rows[1]).toHaveTextContent("50g");

    // Select 20g (qty 2) and 50g (qty 1) directly via row controls
    fireEvent.click(screen.getByRole("button", { name: "Add 20g" }));
    fireEvent.click(await screen.findByRole("button", { name: "Increase 20g quantity" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 50g" }));

    await waitFor(() => {
      expect(screen.getByTestId("variant-dialog-subtotal")).toHaveTextContent("₹40");
    });

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Select your option" })).toBeNull();
    });

    await waitFor(() => {
      expect(screen.getByTestId("variant-cart-summary-trigger")).toHaveTextContent("3");
    });

    const persisted = await cartService.getGuestCart();
    expect(persisted).toHaveLength(2);
    expect(persisted.find((item) => item.unitSize === "20")?.quantity).toBe(2);
    expect(persisted.find((item) => item.unitSize === "50")?.quantity).toBe(1);

    // Unmount and remount card (simulating navigation back from another page)
    unmount();
    renderWithRealCart(<ProductCard product={multiVariantSpice} />);

    await waitFor(() => {
      expect(screen.getByTestId("variant-cart-summary-trigger")).toHaveTextContent("3");
    });

    // Click total variant summary button -> reopens dialog with persisted cart quantities
    fireEvent.click(screen.getByTestId("variant-cart-summary-trigger"));
    expect(screen.getByTestId("variant-option-qty-1")).toHaveTextContent("2");
    expect(screen.getByTestId("variant-option-qty-0")).toHaveTextContent("1");

    // Remove 50g completely while increasing 20g live -> verifies no localStorage race between updateQty(0) & updateQty(3)
    fireEvent.click(screen.getByRole("button", { name: "Decrease 50g quantity" }));
    fireEvent.click(screen.getByRole("button", { name: "Increase 20g quantity" }));

    await waitFor(async () => {
      expect(screen.getByTestId("variant-option-qty-1")).toHaveTextContent("3");
      const updatedCart = await cartService.getGuestCart();
      expect(updatedCart).toHaveLength(1);
      expect(updatedCart[0]?.unitSize).toBe("20");
      expect(updatedCart[0]?.quantity).toBe(3);
    });
    expect(screen.getByTestId("variant-cart-summary-trigger")).toHaveTextContent("3");
  });
});
