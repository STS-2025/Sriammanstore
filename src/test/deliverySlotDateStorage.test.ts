import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  getBookableDeliverySlots,
  resolveOrderDeliverySlotForStorage,
} from "../lib/deliverySlots";
import { orderService } from "../services/orderService";
import { productService } from "../services/productService";
import { settingsService, LEGACY_CHECKOUT_DEFAULTS, DEFAULT_DELIVERY_SETTINGS } from "../services/settingsService";
import { apiClient } from "../services/apiClient";
import type { Address, CartItem, DeliverySlot, User } from "../types";

describe("Delivery slot UI (Today/Tomorrow) vs concrete date stored in DB", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows Today and Tomorrow in UI slots while resolving exact calendar dates for database storage", () => {
    const fixedNow = new Date(2026, 11, 15, 9, 0, 0); // Dec 15, 2026 09:00 AM local
    const configuredSlots: DeliverySlot[] = [
      {
        id: "slot_morning",
        type: "standard",
        title: "Morning (11:30 AM - 01:30 PM)",
        subtitle: "Configured window",
        charge: 0,
      },
      {
        id: "slot_evening",
        type: "standard",
        title: "Evening (05:00 PM - 08:00 PM)",
        subtitle: "Configured window",
        charge: 0,
      },
    ];

    const bookable = getBookableDeliverySlots(configuredSlots, fixedNow);
    expect(bookable).toHaveLength(4);

    // UI shows Today / Tomorrow labels
    expect(bookable[0]!.title).toMatch(/^Today\b/);
    expect(bookable[2]!.title).toMatch(/^Tomorrow\b/);

    // Stored slot resolution uses the exact concrete date without Today / Tomorrow
    const todayStored = resolveOrderDeliverySlotForStorage(bookable[0]!, fixedNow);
    expect(todayStored.scheduledDate).toBe("2026-12-15");
    expect(todayStored.slot).toBe("15 Dec 2026 · Morning (11:30 AM - 01:30 PM)");
    expect(todayStored.slot).not.toMatch(/Today|Tomorrow/i);

    const tomorrowStored = resolveOrderDeliverySlotForStorage(bookable[2]!, fixedNow);
    expect(tomorrowStored.scheduledDate).toBe("2026-12-16");
    expect(tomorrowStored.slot).toBe("16 Dec 2026 · Morning (11:30 AM - 01:30 PM)");
    expect(tomorrowStored.slot).not.toMatch(/Today|Tomorrow/i);
  });

  it("resolves fallback relative titles (Tomorrow Morning / Express) to exact calendar dates", () => {
    const fixedNow = new Date(2026, 11, 15, 14, 0, 0);

    const tomorrowFallback = resolveOrderDeliverySlotForStorage(
      {
        id: "slot_std",
        type: "standard",
        title: "Tomorrow Morning (8:00 AM - 11:00 AM)",
        subtitle: "Standard",
        charge: 0,
      },
      fixedNow,
    );
    expect(tomorrowFallback.scheduledDate).toBe("2026-12-16");
    expect(tomorrowFallback.slot).toBe("16 Dec 2026 · Morning (8:00 AM - 11:00 AM)");

    const expressSlot = resolveOrderDeliverySlotForStorage(
      {
        id: "slot_exp",
        type: "express",
        title: "Express 60-Min Instant Dispatch",
        subtitle: "Express delivery",
        charge: 49,
      },
      fixedNow,
    );
    expect(expressSlot.scheduledDate).toBe("2026-12-15");
    expect(expressSlot.slot).toBe("15 Dec 2026 · Express 60-Min Instant Dispatch");
  });

  it("persists concrete scheduledDate and date-stamped slot in orderService.createOrder instead of Today/Tomorrow", async () => {
    const customerId = "SASS0000777";
    const fixedNow = new Date(2026, 11, 15, 10, 0, 0);
    vi.useFakeTimers();
    vi.setSystemTime(fixedNow);
    const tomorrowSlot = getBookableDeliverySlots(
      [
        {
          id: "slot_morning",
          type: "standard",
          title: "Morning (10:00 AM - 01:00 PM)",
          subtitle: "Scheduled window",
          charge: 0,
        },
      ],
      fixedNow,
    ).find((s) => s.scheduledDate === "2026-12-16")!;

    expect(tomorrowSlot.title).toContain("Tomorrow");

    vi.spyOn(settingsService, "getBusinessSettings").mockResolvedValue({});
    vi.spyOn(settingsService, "getDeliveryConfiguration").mockResolvedValue(DEFAULT_DELIVERY_SETTINGS);
    vi.spyOn(settingsService, "getLegacyCheckoutSettings").mockResolvedValue(LEGACY_CHECKOUT_DEFAULTS);
    vi.spyOn(productService, "getProductById").mockResolvedValue({
      id: "prod_slot_1",
      name: "Turmeric Powder",
      barcodes: ["8901234567890"],
    } as any);

    await apiClient.post("/users", {
      id: customerId,
      userId: customerId,
      name: "Slot Customer",
      phone: "+919876543210",
      phoneVerified: true,
      verifiedPhone: "+919876543210",
      smartCoins: 0,
      coins: 0,
    } satisfies Partial<User>);

    const address: Address = {
      id: "addr_slot_1",
      userId: customerId,
      tag: "Home",
      name: "Slot Customer",
      phone: "+919876543210",
      houseNo: "12",
      street: "Main Road",
      city: "Gobichettipalayam",
      pincode: "638452",
      lat: 11.4595,
      lng: 77.3338,
      isDefault: true,
    };

    const cartItem: CartItem = {
      id: "ci_slot_1",
      cartKey: "ci_slot_1",
      userId: customerId,
      productId: "prod_slot_1",
      optionIndex: 0,
      name: "Turmeric Powder",
      unit: "g",
      unitSize: "100",
      price: 150,
      mrp: 160,
      quantity: 2,
      image: "/placeholders/spices.svg",
      stock: 10,
    };

    const created = await orderService.createOrder({
      userId: customerId,
      customerName: "Slot Customer",
      phone: "+919876543210",
      address,
      deliverySlot: tomorrowSlot,
      paymentMethod: "cod",
      cartItems: [cartItem],
      subtotal: 300,
      productSavings: 20,
      deliveryFee: 0,
      coinDiscount: 0,
      couponDiscount: 0,
      totalAmount: 300,
    });

    expect(created.delivery.scheduledDate).toBe("2026-12-16");
    expect(created.delivery.slot).toBe("16 Dec 2026 · Morning (10:00 AM - 01:00 PM)");
    expect(created.delivery.slot).not.toMatch(/Today|Tomorrow/i);
  });
});
