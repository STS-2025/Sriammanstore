import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import { AuthProvider } from "../context/AuthContext";
import { CartProvider, useCart } from "../context/CartContext";
import { LanguageProvider } from "../context/LanguageContext";
import { cartService, CART_CACHE_TTL_MS } from "../services/cartService";
import { apiClient } from "../services/apiClient";
import { authManager } from "../services/authAdapter";
import { productionCartReader } from "../services/productionCartReader";
import { productService } from "../services/productService";
import type { Product } from "../types";

const sampleOil: Product = {
  id: "prod_cache_oil",
  name: "Wood Pressed Sesame Oil",
  description: "Freshly pressed",
  category: "Wood Pressed Oils",
  categorySlug: "wood-pressed-oils",
  brand: "Sriman",
  imageUrl: "/oil.png",
  images: ["/oil.png"],
  options: [{ unit: "L", unitSize: "1", offerPrice: 360, mrp: 400, stock: 10 }],
  rating: 4.9,
  reviewCount: 18,
  tags: [],
  isActive: true,
};

describe("Local browser cart cache (no Firestore persistence, 30-minute TTL)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    authManager.setMode("production");
  });

  afterEach(() => {
    vi.useRealTimers();
    authManager.resetMode();
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("keeps signed-in customer cart purely in browser cache without Firestore or API reads/writes", async () => {
    const apiGetSpy = vi.spyOn(apiClient, "get");
    const apiPostSpy = vi.spyOn(apiClient, "post");
    const apiPatchSpy = vi.spyOn(apiClient, "patch");
    const apiDeleteSpy = vi.spyOn(apiClient, "delete");
    const prodCartSpy = vi.spyOn(productionCartReader, "getCustomerCart");

    const userId = "ONCUS0000777";
    const added = await cartService.addToCart(sampleOil, 0, 2, userId, false);
    expect(added.quantity).toBe(2);

    let items = await cartService.getCart(userId);
    expect(items).toHaveLength(1);
    expect(items[0]?.quantity).toBe(2);

    await cartService.updateQuantity(added.cartKey!, 4, userId);
    items = await cartService.getCart(userId);
    expect(items[0]?.quantity).toBe(4);

    // Separate customer cart remains isolated
    expect(await cartService.getCart("ONCUS0000888")).toEqual([]);

    await cartService.removeFromCart(added.cartKey!, userId);
    expect(await cartService.getCart(userId)).toEqual([]);

    expect(apiGetSpy).not.toHaveBeenCalled();
    expect(apiPostSpy).not.toHaveBeenCalled();
    expect(apiPatchSpy).not.toHaveBeenCalled();
    expect(apiDeleteSpy).not.toHaveBeenCalled();
    expect(prodCartSpy).not.toHaveBeenCalled();
  });

  it("expires cart cache automatically after 6 hours and refreshes TTL window on updates", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
    expect(CART_CACHE_TTL_MS).toBe(6 * 60 * 60 * 1000);

    const userId = "ONCUS0000778";
    const added = await cartService.addToCart(sampleOil, 0, 1, userId);

    // At 5 hours 59 minutes: still cached
    vi.advanceTimersByTime((5 * 60 + 59) * 60 * 1000);
    expect(await cartService.getCart(userId)).toHaveLength(1);
    expect(cartService.isCartCacheExpired(userId)).toBe(false);

    // Updating quantity resets the 6-hour timer
    await cartService.updateQuantity(added.cartKey!, 2, userId);
    vi.advanceTimersByTime(5 * 60 * 60 * 1000);
    expect(await cartService.getCart(userId)).toHaveLength(1);

    // Advancing another 1 hour reaches 6 hours since the last update -> expired & cleared
    vi.advanceTimersByTime(1 * 60 * 60 * 1000);
    expect(cartService.isCartCacheExpired(userId)).toBe(true);
    expect(await cartService.getCart(userId)).toEqual([]);
  });

  it("clears React CartContext state automatically on focus/interval after 6 hours", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
    authManager.setMode("emulator");

    vi.spyOn(productService, "getProductById").mockResolvedValue(sampleOil);

    function Harness() {
      const { items, addToCart } = useCart();
      return (
        <div>
          <span data-testid="cart-count">{items.length}</span>
          <button type="button" onClick={() => void addToCart(sampleOil, 0, 1)}>
            Add Item
          </button>
        </div>
      );
    }

    render(
      <LanguageProvider>
        <AuthProvider>
          <CartProvider>
            <Harness />
          </CartProvider>
        </AuthProvider>
      </LanguageProvider>,
    );

    await act(async () => {
      screen.getByRole("button", { name: "Add Item" }).click();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId("cart-count")).toHaveTextContent("1");
    });

    await act(async () => {
      vi.advanceTimersByTime(6 * 60 * 60 * 1000);
      window.dispatchEvent(new Event("focus"));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId("cart-count")).toHaveTextContent("0");
    });
  });
});
