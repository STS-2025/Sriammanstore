import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { orderService } from "../services/orderService";
import { InMemoryFirestoreDriver } from "../services/firestoreAdapter";
import { productService } from "../services/productService";
import { apiClient } from "../services/apiClient";
import { settingsService, LEGACY_CHECKOUT_DEFAULTS, DEFAULT_PAYMENT_SETTINGS, DEFAULT_DELIVERY_SETTINGS } from "../services/settingsService";
import { addressService } from "../services/addressService";
import { coinService } from "../services/coinService";
import { notificationService } from "../services/notificationService";
import { OrderProductImage } from "../components/product/OrderProductImage";
import type { CartItem, Order, Product } from "../types";

describe("Compact order persistence without embedded item images (Firestore 1 MiB limit fix)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("omits large base64 item images during orderService.createOrder so >10 products stay well below 1 MiB", async () => {
    const largeBase64Image = `data:image/jpeg;base64,${"A".repeat(120_000)}`;
    const cartItems: CartItem[] = Array.from({ length: 15 }, (_, index) => ({
      id: `prod-${index}__opt0__20g`,
      cartKey: `prod-${index}__opt0__20g`,
      userId: "ONCUS0000011",
      productId: `prod-${index}`,
      name: `Spice Masala ${index + 1}`,
      price: 20,
      mrp: 25,
      quantity: 1,
      unit: "g",
      unitSize: "20",
      optionIndex: 0,
      image: largeBase64Image,
      stock: 10,
    }));

    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue({
      ...LEGACY_CHECKOUT_DEFAULTS,
      minimumOrderAmount: 100,
      maxItemsPerOrder: 50,
      orderCutoffTime: "23:59",
    });
    vi.spyOn(settingsService, "getPaymentConfiguration").mockResolvedValue(DEFAULT_PAYMENT_SETTINGS);
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue(DEFAULT_DELIVERY_SETTINGS);
    vi.spyOn(addressService, "validateDeliveryServiceability").mockReturnValue({
      eligible: true,
      distanceKm: 2,
      radiusKm: 50,
      matchedBy: "coordinates",
    } as any);
    vi.spyOn(coinService, "getUserCoins").mockResolvedValue(0);
    vi.spyOn(coinService, "getCoinHistory").mockResolvedValue([]);
    vi.spyOn(productService, "getProductBarcodeById").mockResolvedValue("8906002087198");
    vi.spyOn(notificationService, "createOrderPlacedNotification").mockResolvedValue({} as any);
    vi.spyOn(notificationService, "createCoinNotification").mockResolvedValue({} as any);

    vi.spyOn(apiClient, "get").mockImplementation(async (endpoint: string) => {
      if (endpoint.startsWith("/onlineCustomers/")) {
        return { id: "ONCUS0000011", phone: "+918778445125", phoneVerified: true, smartCoins: 0 };
      }
      return [] as any;
    });

    let capturedOrderPayload: Order | null = null;
    vi.spyOn(apiClient, "post").mockImplementation(async (endpoint: string, body: any) => {
      if (endpoint === "/orders") {
        capturedOrderPayload = body as Order;
        return body;
      }
      return body;
    });
    vi.spyOn(apiClient, "patch").mockResolvedValue({} as any);

    const created = await orderService.createOrder({
      userId: "ONCUS0000011",
      customerName: "Saravanannn",
      phone: "+918778445125",
      address: {
        id: "addr_1",
        userId: "ONCUS0000011",
        tag: "Home",
        name: "Saravanannn",
        phone: "+918778445125",
        houseNo: "557/558",
        street: "Keelakarai",
        city: "Ramanathapuram",
        pincode: "641036",
        lat: 11.4602,
        lng: 77.3341,
        isDefault: true,
      },
      deliverySlot: {
        id: "express",
        title: "Express 60-Min Instant Dispatch",
        subtitle: "Within 60-90 minutes",
        charge: 0,
        type: "express",
      },
      paymentMethod: "cod",
      cartItems,
      subtotal: 300,
      productSavings: 75,
      deliveryFee: 0,
      coinDiscount: 0,
      couponDiscount: 0,
      totalAmount: 300,
    });

    expect(created.items).toHaveLength(15);
    expect(capturedOrderPayload).not.toBeNull();
    for (const item of capturedOrderPayload!.items) {
      expect("image" in item).toBe(false);
    }

    const payloadByteSize = new TextEncoder().encode(JSON.stringify(capturedOrderPayload)).length;
    expect(payloadByteSize).toBeLessThan(20_000);
  });

  it("strips item images inside InMemoryFirestoreDriver.runOrderCreationTransaction", async () => {
    const driver = new InMemoryFirestoreDriver();
    const saved = await driver.runOrderCreationTransaction({
      userId: "ONCUS0000011",
      status: "pending",
      items: [
        {
          productId: "prod-1",
          name: "Sakthi Sambar Powder",
          unit: "g",
          unitSize: "20",
          price: 10,
          quantity: 1,
          image: `data:image/jpeg;base64,${"B".repeat(50_000)}`,
          imageCandidates: ["https://cdn.example/img.jpg"],
        },
      ],
    });

    const items = saved["items"] as Array<Record<string, unknown>>;
    expect(items).toHaveLength(1);
    expect(items[0]?.["productId"]).toBe("prod-1");
    expect("image" in (items[0] || {})).toBe(false);
    expect("imageCandidates" in (items[0] || {})).toBe(false);
  });

  it("resolves product thumbnail via productId synchronously from cache or via productService when order item omits image", async () => {
    const cacheSpy = vi.spyOn(productService, "getCachedProductByIdSnapshot").mockImplementation((id) =>
      id === "prod-cached"
        ? ({
            id: "prod-cached",
            name: "Cached Spice",
            imageUrl: "https://cdn.example/cached-spice.jpg",
            images: ["https://cdn.example/cached-spice.jpg"],
          } as Product)
        : null,
    );

    const { rerender } = render(
      <OrderProductImage
        item={{
          productId: "prod-cached",
          name: "Cached Spice",
          unit: "g",
          unitSize: "20",
          price: 10,
          quantity: 1,
        }}
        className="h-16 w-16"
      />,
    );

    expect(screen.getByRole("img", { name: "Cached Spice" })).toHaveAttribute(
      "src",
      "https://cdn.example/cached-spice.jpg",
    );

    // Ensure OrderProductImage preserves fixed thumbnail wrapper sizing without expanding to w-full
    const imgWrapper = screen.getByRole("img", { name: "Cached Spice" }).parentElement;
    expect(imgWrapper?.className).toContain("h-16");
    expect(imgWrapper?.className).toContain("w-16");
    expect(imgWrapper?.className).not.toMatch(/\bw-full\b/);

    cacheSpy.mockReturnValue(null);
    vi.spyOn(productService, "getProductById").mockResolvedValueOnce({
      id: "prod-fetched",
      name: "Fetched Spice",
      imageUrl: "https://cdn.example/fetched-spice.jpg",
      images: ["https://cdn.example/fetched-spice.jpg"],
    } as Product);

    rerender(
      <OrderProductImage
        item={{
          productId: "prod-fetched",
          name: "Fetched Spice",
          unit: "g",
          unitSize: "20",
          price: 15,
          quantity: 2,
        }}
        className="h-16 w-16"
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Fetched Spice" })).toHaveAttribute(
        "src",
        "https://cdn.example/fetched-spice.jpg",
      );
    });
  });
});
