import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../services/apiClient";
import { authManager } from "../services/authAdapter";
import { authService } from "../services/authService";
import { cartService } from "../services/cartService";
import { productService } from "../services/productService";
import { orderService } from "../services/orderService";
import { buildCartKey } from "../lib/productUtils";
import type { CartItem } from "../types";

const GUEST_CART_KEY = "sri_amman_guest_cart_v1";

describe("guest cart persistence and account merge", () => {
  beforeEach(() => {
    localStorage.clear();
    authManager.setMode("emulator");
    vi.spyOn(authService, "getCurrentUser").mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    authManager.resetMode();
    localStorage.clear();
  });

  it("persists guest item quantities and supports removing items after a reload", async () => {
    const product = await productService.getProductById("prod_groundnut_oil");
    expect(product).not.toBeNull();

    const added = await cartService.addToCart(product!, 0, 1);
    await cartService.addToCart(product!, 0, 1);
    expect((await cartService.getGuestCart())[0]?.stock).toBeGreaterThan(0);

    const stored = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || "[]") as CartItem[];
    expect(stored).toHaveLength(1);
    expect(stored[0]?.quantity).toBe(2);

    const restored = await cartService.getCart();
    expect(restored[0]?.id).toBe(added.id);
    expect(restored[0]?.quantity).toBe(2);

    await cartService.updateQuantity(added.id, 3);
    expect((await cartService.getCart())[0]?.quantity).toBe(3);
    await cartService.removeFromCart(added.id);
    expect(await cartService.getCart()).toEqual([]);
    expect(localStorage.getItem(GUEST_CART_KEY)).toBeNull();
  });

  it("combines quantities with an existing customer cached cart item and clears guest data", async () => {
    const product = await productService.getProductById("prod_groundnut_oil");
    expect(product).not.toBeNull();
    const apiPostSpy = vi.spyOn(apiClient, "post");
    const apiPatchSpy = vi.spyOn(apiClient, "patch");

    await cartService.addToCart(product!, 0, 3, "SASS0000104");
    await cartService.addToCart(product!, 0, 2);

    const guestItems = await cartService.mergeGuestCart("SASS0000104");
    const customerCart = await cartService.getCart("SASS0000104");

    expect(guestItems).toHaveLength(1);
    expect(customerCart).toHaveLength(1);
    expect(customerCart[0]?.quantity).toBe(5);
    expect(localStorage.getItem(GUEST_CART_KEY)).toBeNull();
    expect(apiPostSpy).not.toHaveBeenCalled();
    expect(apiPatchSpy).not.toHaveBeenCalled();
  });

  it("retains guest cart when stock check rejects an unavailable merge and completes merge once stock recovers", async () => {
    const product = await productService.getProductById("prod_groundnut_oil");
    expect(product).not.toBeNull();
    await cartService.addToCart(product!, 0, 2);

    const getByIdSpy = vi
      .spyOn(productService, "getProductById")
      .mockResolvedValueOnce(null);

    await expect(cartService.mergeGuestCart("SASS0000104")).rejects.toThrow("unavailable");
    expect(localStorage.getItem(GUEST_CART_KEY)).not.toBeNull();

    getByIdSpy.mockRestore();
    const merged = await cartService.mergeGuestCart("SASS0000104");
    const customerCart = await cartService.getCart("SASS0000104");
    expect(merged).toHaveLength(1);
    expect(customerCart).toHaveLength(1);
    expect(customerCart[0]?.quantity).toBe(2);
    expect(localStorage.getItem(GUEST_CART_KEY)).toBeNull();
  });

  it("keeps unavailable products saved and blocks their account merge", async () => {
    const product = await productService.getProductById("prod_groundnut_oil");
    expect(product).not.toBeNull();
    await cartService.addToCart(product!, 0, 1);
    vi.spyOn(productService, "getProductById").mockResolvedValue(null);

    await expect(cartService.mergeGuestCart("SASS0000104")).rejects.toThrow("unavailable");
    expect(localStorage.getItem(GUEST_CART_KEY)).not.toBeNull();
  });

  it("rejects direct order creation from a guest identity", async () => {
    await expect(
      orderService.createOrder({ userId: "guest_unverified", cartItems: [] } as never)
    ).rejects.toThrow(/guest carts cannot place orders/i);
  });
});
