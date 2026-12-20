import { describe, expect, it } from "vitest";
import {
  formatOnlineCustomerId,
  formatOnlineOrderId,
  getOnlineOrderDateKey,
  isFormattedOnlineOrderId,
  normalizeOnlineCustomerConfig,
} from "../lib/onlineCustomerConfig";
import { InMemoryFirestoreDriver } from "../services/firestoreAdapter";

describe("OnlineCustomerConfig ID formatting", () => {
  it("formats new customer IDs with the configured prefix, separator, and width", () => {
    const config = normalizeOnlineCustomerConfig({
      customerIdFormat: {
        numberLength: 7,
        prefix: "ONCUS",
        separator: "",
        startingNumber: 1,
      },
    });

    expect(formatOnlineCustomerId(42, config)).toBe("ONCUS0000042");
  });

  it("formats order IDs from the nested config with an ORD prefix and DDMMYYYY date", () => {
    const config = normalizeOnlineCustomerConfig({
      orderIdFormat: {
        dateFormat: "DDMMYYYY",
        includeDate: true,
        numberLength: 4,
        prefix: "ORD",
        separator: "-",
        startingNumber: 1,
      },
    });
    const id = formatOnlineOrderId(42, config, new Date("2026-12-18T12:00:00.000Z"));

    expect(id).toBe("ORD-18122026-00042");
    expect(isFormattedOnlineOrderId(id, config)).toBe(true);
    expect(isFormattedOnlineOrderId("ORD-0000042", config)).toBe(false);
  });

  it("honors a custom customer ID format", () => {
    const config = normalizeOnlineCustomerConfig({
      customerIdFormat: {
        numberLength: 5,
        prefix: "CUSTOMER",
        separator: "_",
        startingNumber: 1,
      },
    });

    expect(formatOnlineCustomerId(9, config)).toBe("CUSTOMER_00009");
  });

  it("uses the Firestore businessSettings document when assigning order IDs", async () => {
    const driver = new InMemoryFirestoreDriver();
    await driver.setDoc("businessSettings", "OnlineCustomerConfig", {
      orderIdFormat: {
        dateFormat: "DDMMYYYY",
        includeDate: true,
        numberLength: 4,
        prefix: "ORD",
        separator: "-",
        startingNumber: 1,
      },
    });

    const order = await driver.runOrderCreationTransaction({
      id: "",
      orderId: "",
      userId: "SASS0000104",
      createdAt: "2026-12-18T12:00:00.000Z",
      items: [],
    });

    expect(order.orderId).toMatch(/^ORD-\d{8}-00001$/);
  });

  it("resets a stale order sequence for the current date and continues within that date", async () => {
    const driver = new InMemoryFirestoreDriver();
    const config = normalizeOnlineCustomerConfig({
      orderIdFormat: {
        dateFormat: "DDMMYYYY",
        includeDate: true,
        numberLength: 4,
        prefix: "ORD",
        separator: "-",
        startingNumber: 1,
      },
    });
    const today = getOnlineOrderDateKey(new Date(), config);
    await driver.setDoc("businessSettings", "OnlineCustomerConfig", {
      orderIdFormat: {
        dateFormat: "DDMMYYYY",
        includeDate: true,
        numberLength: 4,
        prefix: "ORD",
        separator: "-",
        startingNumber: 1,
      },
    });
    await driver.setDoc("_metadata", "orderSequence", {
      currentSeq: 10054,
      dateKey: `stale-${today}`,
    });

    const first = await driver.runOrderCreationTransaction({
      userId: "customer-1",
      createdAt: "first-order",
      items: [{ id: "item-1" }],
    });
    const second = await driver.runOrderCreationTransaction({
      userId: "customer-2",
      createdAt: "second-order",
      items: [{ id: "item-2" }],
    });

    expect(first.orderId).toBe(`ORD-${today}-00001`);
    expect(second.orderId).toBe(`ORD-${today}-00002`);
  });
});
