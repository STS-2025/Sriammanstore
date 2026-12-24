import { getFunctions, httpsCallable } from "firebase/functions";
import { apiClient } from "./apiClient";
import type {
  Order,
  OrderRating,
  OrderStatus,
  CartItem,
  Address,
  DeliverySlot,
  User,
} from "../types";
import {
  computeUpdatedProductRating,
  extractUniqueOrderProducts,
  isOrderRated,
} from "../utils/ratingUtils";
import { cartService } from "./cartService";
import { addressService } from "./addressService";
import {
  DEFAULT_PAYMENT_SETTINGS,
  isOrderCutoffPassed,
  settingsService,
} from "./settingsService";
import { notificationService, SUPPORTED_ORDER_STATUSES } from "./notificationService";
import {
  calculateSpendableCoinBalance,
  convertRupeesToCoins,
  coinService,
  getCoinExpiryDate,
} from "./coinService";
import { authService } from "./authService";
import { authManager } from "./authAdapter";
import { productionOrderReader } from "./productionOrderReader";
import { getCustomerProfileEndpoint, resolveCustomerDataSource } from "./customerDataSourceResolver";
import { productService } from "./productService";
import { measureLoad } from "../lib/performanceDiagnostics";
import { resolveOrderDeliverySlotForStorage } from "../lib/deliverySlots";
import { getDrivingRoute } from "./routingService";
import { formatStoredIndianPhone } from "./phoneVerificationService";

export const orderService = {
  async getOrders(userId?: string, legacySassId?: string): Promise<Order[]> {
    const cleanUserId = (userId || "").trim();
    if (!cleanUserId) return [];

    let resolvedUserId = cleanUserId;
    let resolvedLegacySassId = legacySassId;
    try {
      const ds = resolveCustomerDataSource(cleanUserId);
      resolvedUserId = ds.canonicalCustomerId;
      resolvedLegacySassId = legacySassId || ds.legacySassId;
    } catch {
      // fallback
    }

    if (authManager.getMode() === "production") {
      const activeAdapter = authManager.getActiveAdapter();
      const authUser = activeAdapter.getCurrentUser();
      const currentUser = authService.getCurrentUser();
      const finalLegacySassId = resolvedLegacySassId || currentUser?.legacySassId;
      if (finalLegacySassId) {
        return measureLoad("data orders", () =>
          productionOrderReader.getCustomerOrders(resolvedUserId, authUser?.uid, undefined, finalLegacySassId)
        );
      }
      return measureLoad("data orders", () => productionOrderReader.getCustomerOrders(resolvedUserId, authUser?.uid));
    }

    const orders = await apiClient.get<Order[]>("/orders", { userId: resolvedUserId });
    return (orders || [])
      .filter((o) => o && o.userId === resolvedUserId)
      .sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  },

  async getOrderById(orderId: string, userId?: string, legacySassId?: string): Promise<Order | null> {
    try {
      const cleanOrderId = (orderId || "").trim();
      const cleanUserId = (userId || "").trim();
      if (!cleanOrderId) return null;

      let resolvedUserId = cleanUserId;
      let resolvedLegacySassId = legacySassId;
      if (cleanUserId) {
        try {
          const ds = resolveCustomerDataSource(cleanUserId);
          resolvedUserId = ds.canonicalCustomerId;
          resolvedLegacySassId = legacySassId || ds.legacySassId;
        } catch {
          // fallback
        }
      }

      if (authManager.getMode() === "production") {
        if (!resolvedUserId) {
          return null;
        }
        const activeAdapter = authManager.getActiveAdapter();
        const authUser = activeAdapter.getCurrentUser();
        const currentUser = authService.getCurrentUser();
        const finalLegacySassId = resolvedLegacySassId || currentUser?.legacySassId;
        if (finalLegacySassId) {
          return await productionOrderReader.getOrderById(cleanOrderId, resolvedUserId, authUser?.uid, undefined, finalLegacySassId);
        }
        return await productionOrderReader.getOrderById(cleanOrderId, resolvedUserId, authUser?.uid);
      }

      const queryParams: Record<string, string> = { orderId: cleanOrderId };
      if (cleanUserId) {
        queryParams["userId"] = cleanUserId;
      }

      const orders = await apiClient.get<Order[]>("/orders", queryParams);
      const order =
        orders && orders.length > 0
          ? orders[0]
          : await apiClient.get<Order>(
              `/orders/${encodeURIComponent(cleanOrderId)}${cleanUserId ? `?userId=${encodeURIComponent(cleanUserId)}` : ""}`
            );
      if (order && cleanUserId && order.userId !== cleanUserId) {
        throw new Error("Access denied: You cannot view another customer's order.");
      }
      return order ?? null;
    } catch (err: any) {
      if (err.message?.includes("Access denied")) throw err;
      if (err.message?.includes("404") || err.status === 404) return null;
      throw err;
    }
  },

  /**
   * Subscribes to live status/progress updates for a single order.
   * Uses real-time Firestore `onSnapshot` listeners in production mode (with visibility refresh fallback)
   * and periodic polling in emulator/mock/override modes.
   */
  subscribeToOrder(
    orderId: string,
    onOrder: (order: Order | null) => void,
    options?: {
      userId?: string | undefined;
      legacySassId?: string | undefined;
      pollIntervalMs?: number | undefined;
      onError?: ((error: Error) => void) | undefined;
    }
  ): () => void {
    const cleanOrderId = (orderId || "").trim();
    if (!cleanOrderId) return () => {};

    const cleanUserId = (options?.userId || "").trim();
    let resolvedUserId = cleanUserId;
    let resolvedLegacySassId = options?.legacySassId;
    if (cleanUserId) {
      try {
        const ds = resolveCustomerDataSource(cleanUserId);
        resolvedUserId = ds.canonicalCustomerId;
        resolvedLegacySassId = options?.legacySassId || ds.legacySassId;
      } catch {
        // fallback
      }
    }

    const currentUser = authService.getCurrentUser();
    const finalLegacySassId = resolvedLegacySassId || currentUser?.legacySassId;

    let disposed = false;
    let lastFingerprint: string | null = null;
    let inFlight = false;

    const getOrderFingerprint = (order: Order | null): string => {
      if (!order) return "null";
      const raw = order as unknown as Record<string, unknown>;
      const timeline = Array.isArray(raw["timeline"])
        ? (raw["timeline"] as Array<{ status?: unknown; timestamp?: unknown }>)
        : [];
      const timelineTail = timeline.at(-1);
      return JSON.stringify([
        order.orderId,
        order.status,
        order.rawStatus ?? "",
        order.legacyStatus ?? "",
        raw["updatedAt"] ?? "",
        raw["confirmedAt"] ?? "",
        raw["processingAt"] ?? "",
        raw["pickedAt"] ?? "",
        raw["packedAt"] ?? "",
        raw["dispatchedAt"] ?? "",
        raw["outForDeliveryAt"] ?? "",
        order.deliveredAt ?? "",
        order.cancelledAt ?? "",
        order.payment?.status ?? "",
        order.rating ?? null,
        order.ratedAt ?? "",
        timeline.length,
        timelineTail?.status ?? "",
        timelineTail?.timestamp ?? "",
      ]);
    };

    const emitIfChanged = (order: Order | null) => {
      if (disposed) return;
      const nextFingerprint = getOrderFingerprint(order);
      if (nextFingerprint === lastFingerprint) return;
      lastFingerprint = nextFingerprint;
      onOrder(order);
    };

    const fetchOnce = async () => {
      if (disposed || inFlight) return;
      inFlight = true;
      try {
        const fresh = await this.getOrderById(cleanOrderId, cleanUserId || undefined, finalLegacySassId);
        if (fresh || lastFingerprint !== null) {
          emitIfChanged(fresh);
        }
      } catch (err) {
        options?.onError?.(err instanceof Error ? err : new Error("Failed to refresh order status"));
      } finally {
        inFlight = false;
      }
    };

    const unsubscribers: Array<() => void> = [];
    const isProductionFirestore =
      authManager.getMode() === "production" &&
      Boolean(resolvedUserId) &&
      !productionOrderReader.hasCustomOverride();

    if (isProductionFirestore) {
      const authUser = authManager.getActiveAdapter().getCurrentUser();
      try {
        const unsubSnapshot = productionOrderReader.subscribeToOrder(
          {
            orderId: cleanOrderId,
            customerId: resolvedUserId,
            ...(authUser?.uid ? { authUserUid: authUser.uid } : {}),
            ...(finalLegacySassId ? { legacySassId: finalLegacySassId } : {}),
          },
          emitIfChanged,
          options?.onError
        );
        unsubscribers.push(unsubSnapshot);
      } catch (err) {
        options?.onError?.(err instanceof Error ? err : new Error("Failed to start live order listener"));
      }
    } else {
      const pollIntervalMs = options?.pollIntervalMs ?? 5000;
      void fetchOnce();
      if (pollIntervalMs > 0) {
        const timer = setInterval(() => {
          if (typeof document !== "undefined" && document.hidden) return;
          void fetchOnce();
        }, pollIntervalMs);
        unsubscribers.push(() => clearInterval(timer));
      }
    }

    if (typeof window !== "undefined") {
      const handleResume = () => {
        if (typeof document !== "undefined" && document.hidden) return;
        void fetchOnce();
      };
      document.addEventListener("visibilitychange", handleResume);
      window.addEventListener("online", handleResume);
      unsubscribers.push(() => {
        document.removeEventListener("visibilitychange", handleResume);
        window.removeEventListener("online", handleResume);
      });
    }

    return () => {
      disposed = true;
      for (const unsub of unsubscribers) {
        try {
          unsub();
        } catch {
          // Ignore unsubscribe errors
        }
      }
    };
  },

  async createOrder(params: {
    userId: string;
    customerName: string;
    phone: string;
    address: Address;
    deliverySlot: DeliverySlot;
    paymentMethod: "online" | "cod" | "upi";
    cartItems: CartItem[];
    subtotal: number;
    productSavings: number;
    deliveryFee: number;
    coinDiscount: number;
    coinsRedeemed?: number;
    couponDiscount: number;
    totalAmount: number;
    buyerGstin?: string;
    paymentDetails?: Record<string, any>;
  }): Promise<Order> {
    const cleanUserId = (params.userId || "").trim();
    if (!cleanUserId) {
      throw new Error("Cannot place an order without a valid customer userId");
    }
    if (cleanUserId === "guest_session" || cleanUserId.startsWith("guest_")) {
      throw new Error("Authentication required: guest carts cannot place orders.");
    }

    if (
      params.paymentMethod === "online" &&
      !params.paymentDetails?.["paymentId"] &&
      !params.paymentDetails?.["transactionId"]
    ) {
      throw new Error(
        "Online order cannot be created until payment provider confirms the transaction."
      );
    }

    if (!params.cartItems || params.cartItems.length === 0) {
      throw new Error("Cannot place an order with an empty cart");
    }

    const [checkoutSettings, paymentSettings, deliverySettings] = await Promise.all([
      settingsService.getLegacyCheckoutSettings(),
      settingsService.getPaymentConfiguration(),
      settingsService.getDeliveryConfiguration(),
    ]);
    const itemQuantity = params.cartItems.reduce(
      (total, item) => total + item.quantity,
      0
    );
    const itemSubtotal = params.cartItems.reduce(
      (total, item) => total + item.price * item.quantity,
      0
    );
    if (Math.abs(itemSubtotal - params.subtotal) > 0.01) {
      throw new Error("Order subtotal does not match the cart items.");
    }
    if (itemSubtotal < checkoutSettings.minimumOrderAmount) {
      throw new Error(
        `The minimum order amount is ₹${checkoutSettings.minimumOrderAmount}.`
      );
    }
    if (itemQuantity > checkoutSettings.maxItemsPerOrder) {
      throw new Error(
        `An order can contain up to ${checkoutSettings.maxItemsPerOrder} items.`
      );
    }
    if (isOrderCutoffPassed(checkoutSettings.orderCutoffTime)) {
      throw new Error(
        `Today's order cutoff time (${checkoutSettings.orderCutoffTime}) has passed.`
      );
    }
    if (params.paymentMethod === "cod" && !paymentSettings.codEnabled) {
      throw new Error("Cash on delivery is currently unavailable.");
    }
    const codAmountLimit =
      paymentSettings.maxCodAmount ?? DEFAULT_PAYMENT_SETTINGS.maxCodAmount ?? 3000;
    if (
      params.paymentMethod === "cod" &&
      Math.max(
        0,
        params.subtotal -
          Math.min(
            params.subtotal,
            Math.max(0, params.coinDiscount || 0) +
              Math.max(0, params.couponDiscount || 0)
          ) +
          params.deliveryFee
      ) >
        codAmountLimit
    ) {
      throw new Error(
        `Cash on delivery is available for orders up to ₹${codAmountLimit}.`
      );
    }

    // Enforce dynamic delivery geofence validation (Settings/delivery radius)
    let estimatedDistance: number | undefined;
    if (params.address) {
      const serviceability = addressService.validateDeliveryServiceability(
        params.address,
        deliverySettings
      );
      if (!serviceability.eligible) {
        throw new Error(
          serviceability.reason ||
            `Delivery address is outside the ${deliverySettings.deliveryRadiusKm}km delivery boundary.`
        );
      }
      const store = deliverySettings.storeCoordinates;
      const destination = { lat: params.address.lat, lng: params.address.lng };
      if (
        Number.isFinite(store?.lat) && Number.isFinite(store?.lng) &&
        Number.isFinite(destination.lat) && Number.isFinite(destination.lng) &&
        (destination.lat !== 0 || destination.lng !== 0)
      ) {
        const straightLineDistance = serviceability.distanceKm;
        const route = await getDrivingRoute(store, destination).catch(() => null);
        estimatedDistance = route?.distanceKm ?? straightLineDistance;
        if (!Number.isFinite(estimatedDistance)) estimatedDistance = undefined;
      }
    }

    // Verify discount boundaries and exact total calculation
    const coinDisc = Math.max(0, params.coinDiscount || 0);
    const couponDisc = Math.max(0, params.couponDiscount || 0);
    const totalDiscounts = Math.min(params.subtotal, coinDisc + couponDisc);
    const expectedTotal = Math.max(0, params.subtotal - totalDiscounts + params.deliveryFee);

    // Resolve authoritative customer record and verify phone verification state
    const profileEndpoint = getCustomerProfileEndpoint(cleanUserId);
    let customerRecord: User | null = null;
    try {
      customerRecord = await apiClient.get<User>(profileEndpoint);
    } catch {
      try {
        customerRecord = await apiClient.get<User>(
          `/users/${encodeURIComponent(cleanUserId)}`
        );
      } catch {
        // null
      }
    }

    // Enforce Authoritative Customer Phone Verification Boundary Check
    if (!customerRecord || customerRecord.phoneVerified !== true) {
      throw new Error(
        "Phone verification required: Please verify your mobile number before placing an order."
      );
    }

    // Confirm verified account status above (customerRecord.phoneVerified === true),
    // while preserving the order-specific delivery contact number when supplied.
    const rawCanonicalPhone =
      (params.phone || "").trim() ||
      customerRecord.verifiedPhone?.trim() ||
      customerRecord.phone?.trim() ||
      "";
    const verifiedCanonicalPhone = /^\+91/.test(rawCanonicalPhone)
      ? rawCanonicalPhone
      : formatStoredIndianPhone(rawCanonicalPhone) || rawCanonicalPhone;
    if (!verifiedCanonicalPhone) {
      throw new Error(
        "Phone verification required: Customer profile does not have a verified contact number."
      );
    }

    const storedCoins =
      customerRecord && typeof customerRecord.smartCoins === "number"
        ? customerRecord.smartCoins
        : customerRecord && typeof customerRecord.coins === "number"
        ? customerRecord.coins
        : customerRecord?.availableCoins ?? 0;
    const availableCoins = await coinService
      .getUserCoins(cleanUserId)
      .catch(() => storedCoins);

    let coinsToDeduct = 0;
    if (typeof params.coinsRedeemed === "number" && params.coinsRedeemed > 0) {
      if (params.coinsRedeemed > availableCoins) {
        throw new Error(
          `Insufficient Smart Coins: requested redemption of ${params.coinsRedeemed} coins exceeds available balance of ${availableCoins} coins.`
        );
      }
      coinsToDeduct = params.coinsRedeemed;
    } else if (coinDisc > 0) {
      const calculatedCoins = convertRupeesToCoins(
        coinDisc,
        1 / checkoutSettings.coinValueInRupees,
      );
      // Cap at available balance when coinsRedeemed was not explicitly supplied
      coinsToDeduct = Math.min(availableCoins, calculatedCoins);
    }

    if (coinsToDeduct > 0) {
      if (availableCoins < checkoutSettings.minCoinsToRedeem) {
        throw new Error(`At least ${checkoutSettings.minCoinsToRedeem} Smart Coins are required to redeem.`);
      }
      const expectedCoinDiscount = Number(
        (coinsToDeduct * checkoutSettings.coinValueInRupees).toFixed(2),
      );
      if (Math.abs(coinDisc - expectedCoinDiscount) > 0.01) {
        throw new Error("Smart Coin discount does not match the current redemption value.");
      }
      const maxDiscount =
        (params.subtotal * checkoutSettings.maxCoinRedemptionPercent) / 100;
      if (coinDisc > maxDiscount + 0.01) {
        throw new Error(
          `Smart Coins can cover up to ${checkoutSettings.maxCoinRedemptionPercent}% of the item subtotal.`,
        );
      }
    } else if (coinDisc > 0) {
      throw new Error("Smart Coin discount was provided without eligible coins.");
    }

    const itemBarcodes = await Promise.all(
      params.cartItems.map(async (item) => {
        try {
          return await productService.getProductBarcodeById(item.productId, item.optionIndex);
        } catch {
          throw new Error(
            `Could not load the barcode for ${item.name}. Refresh the cart and try again.`,
          );
        }
      }),
    );
    const itemTaxMetadata = await Promise.all(
      params.cartItems.map(async (item) => {
        try {
          const product = await productService.getProductById(item.productId);
          const option = product?.options[item.optionIndex];
          const gstRate = option?.gstRate ?? product?.gstRate;
          const hsnCode = option?.hsnCode ?? product?.hsnCode;
          return {
            ...(typeof gstRate === "number" && Number.isFinite(gstRate) ? { gstRate } : {}),
            ...(hsnCode?.trim() ? { hsnCode: hsnCode.trim() } : {}),
          };
        } catch {
          return {};
        }
      }),
    );

    const submittedCustomerName = (params.customerName || "").trim();
    const isLocationPlaceholder = /^(current location|pinned delivery location|pinned location)$/i.test(submittedCustomerName);
    const orderCustomerName =
      !isLocationPlaceholder && submittedCustomerName
        ? submittedCustomerName
        : (customerRecord.name || "Customer").trim();

    const resolvedDeliverySlot = resolveOrderDeliverySlotForStorage(params.deliverySlot);
    const newOrder: Order = {
      // The Firestore transaction assigns the final ID using OnlineCustomerConfig.
      id: "",
      orderId: "",
      userId: cleanUserId,
      customerName: orderCustomerName || "Customer",
      phone: verifiedCanonicalPhone,
      ...(params.buyerGstin ? { buyerGstin: params.buyerGstin.trim().toUpperCase() } : {}),
      status: "pending",
      createdAt: new Date().toISOString(),
      deliveryAddress: {
        houseNo: params.address.houseNo,
        street: params.address.street,
        ...(params.address.landmark !== undefined
          ? { landmark: params.address.landmark }
          : {}),
        city: params.address.city,
        pincode: params.address.pincode,
        ...(typeof params.address.lat === "number" && typeof params.address.lng === "number"
          ? { lat: params.address.lat, lng: params.address.lng }
          : {}),
      },
      delivery: {
        type: params.deliverySlot.type,
        slot: resolvedDeliverySlot.slot,
        scheduledDate: resolvedDeliverySlot.scheduledDate,
        estimatedTime:
          params.deliverySlot.type === "express"
            ? "Within 60-90 minutes"
            : "Next scheduled delivery window",
        ...(estimatedDistance !== undefined ? { estimatedDistance } : {}),
      },
      payment: {
        method: params.paymentMethod,
        status:
          params.paymentMethod === "online"
            ? "paid"
            : params.paymentMethod === "upi"
            ? params.paymentDetails?.signatureVerified === true
              ? "paid"
              : "awaiting_verification"
            : "pending_cod",
      },
      items: params.cartItems.map((item, index) => ({
        productId: item.productId,
        ...(itemBarcodes[index] ? { barcode: itemBarcodes[index]! } : {}),
        name: item.name,
        unit: item.unit,
        unitSize: item.unitSize,
        price: item.price,
        quantity: item.quantity,
        ...itemTaxMetadata[index],
      })),
      coinsRedeemed: coinsToDeduct,
      coinsUsed: coinsToDeduct,
      coinsEarned: Math.floor(Math.max(0, params.subtotal)),
      coinsUnlocked: false,
      pricingSummary: {
        subtotal: params.subtotal,
        productSavings: params.productSavings,
        deliveryFee: params.deliveryFee,
        coinDiscount: coinDisc,
        coinsRedeemed: coinsToDeduct,
        couponDiscount: couponDisc,
        totalAmount: expectedTotal,
      },
    };

    // Save order first — notification is only created after order persistence succeeds
    const createdOrder = await apiClient.post<Order>("/orders", newOrder);
    const committedOrderId = createdOrder?.orderId || createdOrder?.id || "";

    // Create persistent new-order notification (isolated from failing the order itself)
    try {
      await notificationService.createOrderPlacedNotification(createdOrder);
    } catch (notifErr) {
      console.error(
        `Order ${committedOrderId} was created, but failed to persist new-order notification:`,
        notifErr
      );
    }

    // Check existing coin history to prevent duplicate deductions or awards on retry
    let alreadyBurned = false;
    let alreadyEarned = false;
    try {
      const existingHistory = await coinService.getCoinHistory(cleanUserId);
      alreadyBurned = existingHistory.some(
        (tx) =>
          tx.id === `coin_burn_${committedOrderId}` ||
          (tx.orderId === committedOrderId && tx.type === "redeemed")
      );
      alreadyEarned = existingHistory.some(
        (tx) =>
          tx.id === `coin_earn_${committedOrderId}` ||
          (tx.orderId === committedOrderId && tx.type === "earned")
      );
    } catch {
      // History check best effort
    }

    // Record coin history if coins redeemed (deterministic ID per orderId prevents duplicates)
    if (coinsToDeduct > 0 && !alreadyBurned) {
      try {
        await apiClient.post("/coinHistory", {
          id: `coin_burn_${committedOrderId}`,
          userId: cleanUserId,
          orderId: committedOrderId,
          amount: coinsToDeduct, // Deduct the exact number of coins redeemed (e.g. 100 coins)
          type: "redeemed",
          description: `Smart Coins redeemed on Order #${committedOrderId}`,
          timestamp: createdOrder?.createdAt || new Date().toISOString(),
        });

        // Trigger coin redemption notification
        try {
          await notificationService.createCoinNotification({
            userId: cleanUserId,
            amount: coinsToDeduct,
            type: "redeemed",
            orderId: committedOrderId,
          });
        } catch {}
      } catch (coinBurnErr) {
        console.error("Failed to record coin redemption history:", coinBurnErr);
      }
    }

    // Earned coins stay in Vault until the order is marked delivered.
    const earnedCoins = Math.floor(Math.max(0, params.subtotal));
    const effectiveDeduction = !alreadyBurned && coinsToDeduct > 0 ? coinsToDeduct : 0;

    if (effectiveDeduction > 0 || earnedCoins > 0) {
      try {
        const userEndpoint = getCustomerProfileEndpoint(cleanUserId);
        const latestUser = await apiClient.get<User>(userEndpoint);
        if (latestUser) {
          const startingBalance = availableCoins;
          const updatedCoins = Math.max(0, startingBalance - effectiveDeduction);
          const updatedVaultCoins = Math.max(
            0,
            Number(latestUser.vaultCoins || 0) + earnedCoins
          );

          const patchPayload: Record<string, unknown> = {};
          if (effectiveDeduction > 0) {
            patchPayload["smartCoins"] = updatedCoins;
          }
          if (earnedCoins > 0) {
            patchPayload["vaultCoins"] = updatedVaultCoins;
          }

          if (Object.keys(patchPayload).length > 0) {
            const patchedUser = await apiClient.patch<User>(
              userEndpoint,
              patchPayload
            );

            authService.syncUserSession({
              ...latestUser,
              ...patchedUser,
              smartCoins: updatedCoins,
              vaultCoins: updatedVaultCoins,
            });
          }
        }
      } catch (userCoinErr) {
        console.error("Failed to update user coin balance:", userCoinErr);
      }
    }

    // Clear only this customer's cart in backend
    await cartService.clearCart(cleanUserId);

    return createdOrder;
  },

  /**
   * Shared order status transition point.
   * - Validates the target status against SUPPORTED_ORDER_STATUSES.
   * - Enforces customer ownership when userId is provided.
   * - No-ops when the status has not changed (preventing duplicate notifications).
   * - Persists the status update and creates exactly one lifecycle notification per genuine transition.
   */
  async updateOrderStatus(
    orderId: string,
    newStatus: OrderStatus,
    userId?: string
  ): Promise<Order> {
    if (!SUPPORTED_ORDER_STATUSES.includes(newStatus)) {
      throw new Error(
        `Unsupported order status "${newStatus}". Allowed statuses: ${SUPPORTED_ORDER_STATUSES.join(", ")}`
      );
    }

    const order = await this.getOrderById(orderId, userId);
    if (!order) {
      throw new Error("Order not found");
    }

    if (userId && order.userId !== userId) {
      throw new Error("Access denied: You cannot modify another customer's order.");
    }

    const previousStatus = order.status;
    if (previousStatus === newStatus) {
      // Status unchanged — do not patch or generate duplicate notification
      notificationService.recordObservedOrderStatus(
        order.userId,
        order.orderId || order.id,
        newStatus
      );
      return order;
    }

    const nowIso = new Date().toISOString();
    const patchPayload: Partial<Order> = {
      status: newStatus,
      updatedAt: nowIso,
    };

    if (newStatus === "delivered") {
      patchPayload.deliveredAt = nowIso;
      if (!order.coinsUnlocked) {
        const canonicalOrderId = order.orderId || order.id;
        const lockedCoins =
          typeof order.coinsEarned === "number" && Number.isFinite(order.coinsEarned)
            ? Math.max(0, Math.floor(order.coinsEarned))
            : Math.floor(Math.max(0, order.pricingSummary?.subtotal || 0));

        if (lockedCoins > 0) {
          try {
            const coinPolicy = await settingsService.getLegacyCheckoutSettings();
            const existingHistory = await coinService.getCoinHistory(order.userId);
            const alreadyUnlocked = existingHistory.some(
              (tx) =>
                tx.id === `coin_earn_${canonicalOrderId}` ||
                (tx.orderId === canonicalOrderId && tx.type === "earned")
            );
            if (!alreadyUnlocked) {
              await apiClient.post("/coinHistory", {
                id: `coin_earn_${canonicalOrderId}`,
                userId: order.userId,
                orderId: canonicalOrderId,
                amount: lockedCoins,
                type: "earned",
                description: `Smart Coins unlocked on Delivery of Order #${canonicalOrderId}`,
                timestamp: nowIso,
                expiresAt: getCoinExpiryDate(
                  new Date(nowIso),
                  coinPolicy.coinValidityMonths
                ),
              });

              const userEndpoint = getCustomerProfileEndpoint(order.userId);
              const latestUser = await apiClient.get<User>(userEndpoint);
              if (latestUser) {
                const currentAvailable =
                  typeof latestUser.smartCoins === "number"
                    ? latestUser.smartCoins
                    : typeof latestUser.coins === "number"
                    ? latestUser.coins
                    : latestUser.availableCoins ?? 0;
                const updatedCoins = Math.max(0, currentAvailable + lockedCoins);
                const updatedVault = Math.max(
                  0,
                  Number(latestUser.vaultCoins || 0) - lockedCoins
                );
                const userPatch: Record<string, unknown> = {
                  smartCoins: updatedCoins,
                  vaultCoins: updatedVault,
                };
                if ("earnedCoins" in latestUser || latestUser.earnedCoins !== undefined) {
                  userPatch["earnedCoins"] = (latestUser.earnedCoins || 0) + lockedCoins;
                }
                const patchedUser = await apiClient.patch<User>(userEndpoint, userPatch);
                authService.syncUserSession({
                  ...latestUser,
                  ...patchedUser,
                  smartCoins: updatedCoins,
                  vaultCoins: updatedVault,
                });
              }

              try {
                await notificationService.createCoinNotification({
                  userId: order.userId,
                  amount: lockedCoins,
                  type: "earned",
                  orderId: canonicalOrderId,
                });
              } catch {}
            }
            patchPayload.coinsUnlocked = true;
            patchPayload.coinsUnlockedAt = nowIso;
          } catch (unlockErr) {
            console.error(
              `Failed to unlock Smart Coins for delivered order #${canonicalOrderId}:`,
              unlockErr
            );
          }
        }
      }
    } else if (newStatus === "cancelled") {
      patchPayload.cancelledAt = nowIso;
      patchPayload.coinsRefunded = true;
      try {
        await this.processOrderCancellationCoins(order);
      } catch (refundErr) {
        console.error(
          `Order ${order.orderId} cancellation coin processing failed:`,
          refundErr
        );
        throw refundErr;
      }
    }

    const updatedOrder = await apiClient.patch<Order>(
      `/orders/${encodeURIComponent(order.id)}`,
      patchPayload
    );

    try {
      await notificationService.createOrderStatusNotification(
        updatedOrder,
        previousStatus,
        newStatus,
        nowIso
      );
    } catch (notifErr) {
      console.error(
        `Order ${order.orderId} status updated to "${newStatus}", but failed to create lifecycle notification:`,
        notifErr
      );
    }

    return updatedOrder;
  },

  /**
   * Authoritative, idempotent refund of redeemed Smart Coins and reversal of unearned
   * reward coins upon order cancellation.
   * - Restores exact coins redeemed on this order.
   * - No-ops if 0 coins were redeemed (or if no coins were charged).
   * - Prevents duplicate refunds or clawbacks if cancellation is retried.
   * - Writes auditable transactions to /coinHistory with verified schema types.
   * - Updates /users/:userId and synchronizes auth session.
   */
  async processOrderCancellationCoins(order: Order): Promise<{
    refundedCoins: number;
    clawedBackCoins: number;
    newBalance: number;
  }> {
    const cleanUserId = (order.userId || "").trim();
    const orderId = order.orderId || order.id;
    if (!cleanUserId || !orderId) {
      return { refundedCoins: 0, clawedBackCoins: 0, newBalance: 0 };
    }

    // 1. Fetch user's coin history to inspect charged and awarded amounts
    let history: any[] = [];
    try {
      history = await coinService.getCoinHistory(cleanUserId);
    } catch {
      // Best effort history fetch
    }
    const coinPolicy = await settingsService.getLegacyCheckoutSettings();

    // 2. Multi-layer resolution of exact coins redeemed on this order
    const burnTx = history.find(
      (tx) =>
        tx.id === `coin_burn_${orderId}` ||
        (tx.orderId === orderId &&
          tx.type === "redeemed" &&
          !String(tx.id || "").startsWith("coin_clawback_"))
    );

    let redeemedCoins = 0;
    if (typeof order.coinsRedeemed === "number" && order.coinsRedeemed > 0) {
      redeemedCoins = order.coinsRedeemed;
    } else if (typeof order.coinsUsed === "number" && order.coinsUsed > 0) {
      redeemedCoins = order.coinsUsed;
    } else if (
      typeof order.pricingSummary?.coinsRedeemed === "number" &&
      order.pricingSummary.coinsRedeemed > 0
    ) {
      redeemedCoins = order.pricingSummary.coinsRedeemed;
    } else if (burnTx && typeof burnTx.amount === "number" && burnTx.amount > 0) {
      redeemedCoins = burnTx.amount;
    } else if (order.pricingSummary?.coinDiscount && order.pricingSummary.coinDiscount > 0) {
      redeemedCoins = convertRupeesToCoins(
        order.pricingSummary.coinDiscount,
        1 / coinPolicy.coinValueInRupees,
      );
    }

    // 3. Idempotency guard: check if redemption was already refunded
    const alreadyRefunded = history.some(
      (tx) =>
        tx.id === `coin_refund_${orderId}` ||
        (tx.orderId === orderId &&
          String(tx.description || "").toLowerCase().includes("refund"))
    );

    // 4. Determine earned reward coins awarded for this order
    let earnedCoins = 0;
    const earnTx = history.find(
      (tx) =>
        (tx.id === `coin_earn_${orderId}` ||
          (tx.orderId === orderId &&
            tx.type === "earned" &&
            !String(tx.id || "").startsWith("coin_refund_"))) &&
        !String(tx.description || "").toLowerCase().includes("refund")
    );
    if (earnTx && typeof earnTx.amount === "number" && earnTx.amount > 0) {
      earnedCoins = earnTx.amount;
    }

    // 5. Idempotency guard: check if earned reward coins were already clawed back
    const alreadyClawedBack = history.some(
      (tx) =>
        tx.id === `coin_clawback_${orderId}` ||
        (tx.orderId === orderId &&
          String(tx.description || "").toLowerCase().includes("reversed"))
    );

    const effectiveRefund = !alreadyRefunded && redeemedCoins > 0 ? redeemedCoins : 0;
    const effectiveClawback = !alreadyClawedBack && earnedCoins > 0 ? earnedCoins : 0;

    if (effectiveRefund === 0 && effectiveClawback === 0) {
      const currentCoins = await coinService.getUserCoins(cleanUserId);
      return { refundedCoins: 0, clawedBackCoins: 0, newBalance: currentCoins };
    }

    const nowIso = new Date().toISOString();

    // 6. Post refund transaction to coinHistory if coins were redeemed
    if (effectiveRefund > 0) {
      try {
        await apiClient.post("/coinHistory", {
          id: `coin_refund_${orderId}`,
          userId: cleanUserId,
          orderId: orderId,
          amount: effectiveRefund,
          type: "earned", // Conforms to firestoreAdapter validation ['earned', 'redeemed']
          description: `Smart Coins refund for cancelled Order #${orderId}`,
          timestamp: nowIso,
          expiresAt: getCoinExpiryDate(new Date(nowIso), coinPolicy.coinValidityMonths),
        });

        // Create explicit refund notification
        try {
          await notificationService.createCoinNotification({
            userId: cleanUserId,
            amount: effectiveRefund,
            type: "refunded",
            orderId,
          });
        } catch (notificationErr) {
          console.error(`Failed to create coin refund notification for order #${orderId}:`, notificationErr);
        }
      } catch (refundErr) {
        console.error(`Failed to record coin refund for order #${orderId}:`, refundErr);
        throw new Error(`Failed to record coin refund for cancelled order #${orderId}`);
      }
    }

    // 7. Post clawback transaction to coinHistory if unearned reward coins need reversal
    if (effectiveClawback > 0) {
      try {
        await apiClient.post("/coinHistory", {
          id: `coin_clawback_${orderId}`,
          userId: cleanUserId,
          orderId: orderId,
          amount: effectiveClawback,
          type: "redeemed", // Conforms to firestoreAdapter validation ['earned', 'redeemed']
          description: `Smart Coins reversed for cancelled Order #${orderId}`,
          timestamp: nowIso,
        });
      } catch (clawErr) {
        console.error(`Failed to record coin clawback for order #${orderId}:`, clawErr);
      }
    }

    // 8. Authoritative user balance update in persistent storage
    let newBalance = 0;
    try {
      const userEndpoint = getCustomerProfileEndpoint(cleanUserId);
      const latestUser = await apiClient.get<User>(userEndpoint);
      if (latestUser) {
        const storedBalance =
          typeof latestUser.smartCoins === "number"
            ? latestUser.smartCoins
            : typeof latestUser.coins === "number"
            ? latestUser.coins
            : latestUser.availableCoins ?? 0;

        let startingBalance = storedBalance;
        let balanceIncludesRefund = false;
        try {
          const refreshedHistory = await coinService.getCoinHistory(cleanUserId);
          if (refreshedHistory.length > 0) {
            startingBalance = Math.min(
              storedBalance + effectiveRefund,
              calculateSpendableCoinBalance(refreshedHistory, coinPolicy.coinValidityMonths),
            );
            balanceIncludesRefund = true;
          }
        } catch {
          startingBalance = storedBalance;
        }

        newBalance = Math.max(
          0,
          startingBalance + (balanceIncludesRefund ? 0 : effectiveRefund) - effectiveClawback,
        );

        const lockedOrderCoins =
          !order.coinsUnlocked &&
          typeof order.coinsEarned === "number" &&
          Number.isFinite(order.coinsEarned)
            ? Math.max(0, Math.floor(order.coinsEarned))
            : !order.coinsUnlocked && effectiveClawback === 0
            ? Math.floor(Math.max(0, order.pricingSummary?.subtotal || 0))
            : 0;
        const updatedVaultCoins =
          lockedOrderCoins > 0
            ? Math.max(0, Number(latestUser.vaultCoins || 0) - lockedOrderCoins)
            : latestUser.vaultCoins;

        const patchPayload: Record<string, unknown> = {
          smartCoins: newBalance,
          ...(updatedVaultCoins !== undefined ? { vaultCoins: updatedVaultCoins } : {}),
        };
        if (
          effectiveClawback > 0 &&
          ("earnedCoins" in latestUser || latestUser.earnedCoins !== undefined)
        ) {
          patchPayload["earnedCoins"] = Math.max(
            0,
            (latestUser.earnedCoins || 0) - effectiveClawback
          );
        }

        const patchedUser = await apiClient.patch<User>(
          userEndpoint,
          patchPayload
        );

        // 9. Synchronize session storage immediately
        authService.syncUserSession({
          ...latestUser,
          ...patchedUser,
          smartCoins: newBalance,
          coins: newBalance,
        });
      }
    } catch (balanceErr) {
      console.error(
        `Failed to update customer balance during cancellation of order #${orderId}:`,
        balanceErr
      );
      throw balanceErr;
    }

    return {
      refundedCoins: effectiveRefund,
      clawedBackCoins: effectiveClawback,
      newBalance,
    };
  },

  async cancelOrder(orderId: string, userId?: string): Promise<Order> {
    const order = await this.getOrderById(orderId, userId);
    if (!order) throw new Error("Order not found");

    if (userId && order.userId !== userId) {
      throw new Error("Access denied: You cannot cancel another customer's order.");
    }

    // Enforce verified business rule: Cancellation allowed ONLY if pending or processing
    if (order.status !== "pending" && order.status !== "processing") {
      throw new Error(
        `Cannot cancel order with status "${order.status}". Cancellation is only permitted while pending or processing.`
      );
    }

    return this.updateOrderStatus(orderId, "cancelled", userId);
  },

  async requestReturn(orderId: string, userId?: string): Promise<Order> {
    const order = await this.getOrderById(orderId, userId);
    if (!order) throw new Error("Order not found");

    if (userId && order.userId !== userId) {
      throw new Error("Access denied: You cannot request return for another customer's order.");
    }

    // Enforce verified business rule: Return allowed ONLY if delivered
    if (order.status !== "delivered") {
      throw new Error("Returns can only be requested for delivered orders.");
    }

    // Enforce verified business rule: Return restricted to 24-hour window after delivery
    const deliveredTimestamp = order.deliveredAt || order.createdAt;
    if (deliveredTimestamp) {
      const deliveredTime = new Date(deliveredTimestamp).getTime();
      const now = Date.now();
      const twentyFourHoursMs = 24 * 60 * 60 * 1000;
      if (now - deliveredTime > twentyFourHoursMs) {
        throw new Error("Returns can only be requested within 24 hours of delivery.");
      }
    }

    return this.updateOrderStatus(orderId, "returned", userId);
  },

  async reorder(
    order: Order,
    userId: string
  ): Promise<{ addedCount: number; unavailableCount: number; unavailableNames: string[] }> {
    let addedCount = 0;
    let unavailableCount = 0;
    const unavailableNames: string[] = [];

    for (const item of order.items) {
      try {
        const product = await apiClient.get<any>(`/products/${item.productId}`);
        if (!product || product.isActive === false) {
          unavailableCount++;
          unavailableNames.push(item.name);
          continue;
        }

        // Match exact variant option or pick first in-stock option
        let optIndex = product.options.findIndex(
          (o: any) => o.unit === item.unit && o.unitSize === item.unitSize && o.stock > 0
        );
        if (optIndex === -1) {
          optIndex = product.options.findIndex((o: any) => o.stock > 0);
        }

        if (optIndex !== -1) {
          await cartService.addToCart(product, optIndex, item.quantity, userId);
          addedCount++;
        } else {
          unavailableCount++;
          unavailableNames.push(item.name);
        }
      } catch {
        unavailableCount++;
        unavailableNames.push(item.name);
      }
    }

    return { addedCount, unavailableCount, unavailableNames };
  },

  /**
   * Submits a single common 1-5 rating for a delivered order and propagates
   * that rating to every unique product in the order.
   */
  async submitOrderRating(params: {
    orderId: string;
    rating: number;
    comment?: string;
    userId?: string;
  }): Promise<{
    orderId: string;
    orderRating: OrderRating;
    updatedProducts: Array<{ productId: string; rating: number; reviewCount: number }>;
  }> {
    const cleanOrderId = String(params.orderId || "").trim();
    if (!cleanOrderId) {
      throw new Error("Order ID is required to submit a rating.");
    }

    const numericRating = Number(params.rating);
    if (
      !Number.isFinite(numericRating) ||
      !Number.isInteger(numericRating) ||
      numericRating < 1 ||
      numericRating > 5
    ) {
      throw new Error("Please select a star rating from 1 to 5.");
    }

    const cleanComment = String(params.comment || "").trim();
    if (cleanComment.length > 1000) {
      throw new Error("Feedback comment must be 1000 characters or fewer.");
    }

    const cleanUserId = String(params.userId || "").trim();

    if (authManager.getMode() === "production") {
      const functions = getFunctions(
        authManager.getProductionAdapter().getAuthInstance().app,
        "asia-south1",
      );
      const submitRatingCallable = httpsCallable<
        { orderId: string; rating: number; comment?: string },
        {
          ok: boolean;
          orderId: string;
          orderRating: OrderRating;
          updatedProducts?: Array<{
            productId: string;
            rating: number;
            reviewCount: number;
          }>;
        }
      >(functions, "submitOrderRating");

      try {
        const response = await submitRatingCallable({
          orderId: cleanOrderId,
          rating: numericRating,
          ...(cleanComment ? { comment: cleanComment } : {}),
        });
        const data = response.data;
        const updatedProducts = Array.isArray(data?.updatedProducts)
          ? data.updatedProducts
          : [];
        if (updatedProducts.length > 0) {
          productService.applyProductRatingUpdates(updatedProducts);
        }
        return {
          orderId: data?.orderId || cleanOrderId,
          orderRating: data.orderRating,
          updatedProducts,
        };
      } catch (err: any) {
        const code = String(err?.code || "").toLowerCase();
        if (code === "functions/not-found" || code === "functions/unimplemented") {
          throw new Error(
            "The order rating service is not deployed yet. Please deploy the submitOrderRating Cloud Function and try again.",
          );
        }
        throw new Error(
          err?.message || "Could not submit your order rating. Please try again.",
        );
      }
    }

    // Local / emulator / test execution path
    const order = await this.getOrderById(cleanOrderId, cleanUserId || undefined);
    if (!order) {
      throw new Error("Order not found.");
    }

    if (cleanUserId && order.userId !== cleanUserId) {
      throw new Error("Access denied: You cannot rate another customer's order.");
    }

    if (order.status !== "delivered") {
      throw new Error("Only delivered orders can be rated.");
    }

    if (isOrderRated(order)) {
      throw new Error("This order has already been rated.");
    }

    const nowIso = new Date().toISOString();
    const canonicalOrderId = String(order.orderId || order.id).trim();
    const uniqueProducts = extractUniqueOrderProducts(order.items);
    const updatedProducts: Array<{
      productId: string;
      rating: number;
      reviewCount: number;
    }> = [];

    for (const item of uniqueProducts) {
      let existingProduct: Record<string, unknown> | null = null;
      try {
        existingProduct = await apiClient.get<Record<string, unknown>>(
          `/products/${encodeURIComponent(item.productId)}`,
        );
      } catch {
        existingProduct = null;
      }

      if (existingProduct) {
        const nextMetrics = computeUpdatedProductRating(
          existingProduct,
          numericRating,
        );
        try {
          await apiClient.patch(
            `/products/${encodeURIComponent(item.productId)}`,
            {
              ...nextMetrics,
              updatedAt: nowIso,
            },
          );
          updatedProducts.push({
            productId: item.productId,
            rating: nextMetrics.rating,
            reviewCount: nextMetrics.reviewCount,
          });
        } catch {
          // Product update failure should not abort remaining products
        }
      }

      const reviewId = `${canonicalOrderId}_${item.productId}`;
      const variantLabel = item.variants.join(", ");
      try {
        await apiClient.put(
          `/productReviews/${encodeURIComponent(reviewId)}`,
          {
            id: reviewId,
            productId: item.productId,
            orderId: canonicalOrderId,
            userId: order.userId || cleanUserId,
            customerName: order.customerName || "Verified Customer",
            ...(order.deliveryAddress?.city
              ? { city: order.deliveryAddress.city }
              : {}),
            rating: numericRating,
            ...(cleanComment ? { comment: cleanComment } : {}),
            ...(variantLabel ? { variantLabel } : {}),
            verifiedPurchase: true,
            source: "order_rating",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        );
      } catch {
        // Review document failure should not block order rating completion
      }
    }

    const orderRating: OrderRating = {
      rating: numericRating,
      ...(cleanComment ? { comment: cleanComment } : {}),
      submittedAt: nowIso,
      ratedProductIds: uniqueProducts.map((p) => p.productId),
      userId: order.userId || cleanUserId,
    };

    const targetDocId = order.id || canonicalOrderId;
    await apiClient.patch<Order>(`/orders/${encodeURIComponent(targetDocId)}`, {
      orderRating,
      rating: numericRating,
      ratedAt: nowIso,
      updatedAt: nowIso,
    });

    if (updatedProducts.length > 0) {
      productService.applyProductRatingUpdates(updatedProducts);
    }

    return {
      orderId: canonicalOrderId,
      orderRating,
      updatedProducts,
    };
  },
};
