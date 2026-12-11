"use strict";

const SUPPORTED_STATUSES = new Set([
  "pending",
  "processing",
  "packed",
  "in transit",
  "delivered",
  "cancelled",
  "returned",
]);
const { createReferralOrderRewardHandler } = require("./referralHandlers");

function normalizeCustomerId(value) {
  const customerId = String(value || "").trim();
  if (/^SASS/i.test(customerId)) {
    return `ONCUS${customerId.slice(4)}`;
  }
  return customerId;
}

function normalizeStatusSlug(status) {
  return status.trim().toLowerCase().replace(/\s+/g, "_");
}

function createOrderStatusSyncHandler({ db, FieldValue = require("firebase-admin/firestore").FieldValue }) {
  return async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    const orderId = event.params?.orderId;
    if (!before || !after || !orderId) return;

    const previousStatus = String(before.status || "").trim().toLowerCase();
    const newStatus = String(after.status || "").trim().toLowerCase();
    if (!SUPPORTED_STATUSES.has(newStatus)) return;
    const statusChanged = previousStatus !== newStatus;
    const shouldNotify = statusChanged && SUPPORTED_STATUSES.has(previousStatus);

    const customerId = normalizeCustomerId(
      after.customerId || after.userId || after.buyerId
    );
    if (!/^ONCUS\d{6,7}$/i.test(customerId)) return;

    const canonicalOrderId = String(after.orderId || orderId);
    const statusSlug = normalizeStatusSlug(newStatus);
    const orderRef = db.doc(`onlineCustomers/${customerId}/orders/${orderId}`);
    const now = new Date().toISOString();
    const notificationId = `notif_order_status_${canonicalOrderId}_${statusSlug}`;
    const notificationRef = shouldNotify
      ? db.doc(`notifications/${notificationId}`)
      : null;
    const customerNotificationRef = shouldNotify
      ? db.doc(`onlineCustomers/${customerId}/notifications/${notificationId}`)
      : null;
    const notification = shouldNotify
      ? {
          id: notificationId,
          userId: customerId,
          category: "orders",
          type: "order_status_changed",
          eventKey: `order_status:${customerId}:${canonicalOrderId}:${statusSlug}`,
          orderId: canonicalOrderId,
          previousStatus,
          newStatus,
          badge: `ORDER UPDATE • #${canonicalOrderId}`,
          title: `Order #${canonicalOrderId} status updated`,
          message: `Your order status changed from ${previousStatus} to ${newStatus}.`,
          ctaText: "View Order Details →",
          actionUrl: `/orders?id=${canonicalOrderId}`,
          read: false,
          timestamp: now,
        }
      : null;
    const shouldProcessReferralReward = newStatus === "delivered" && previousStatus !== "delivered";
    const awardReferralReward = createReferralOrderRewardHandler({ db, FieldValue });
    const customerCollection = customerId.toUpperCase().startsWith("ONCUS")
      ? "onlineCustomers"
      : "users";
    const customerRef = db.doc(`${customerCollection}/${customerId}`);
    const earnCoinRef = db.doc(
      `${customerCollection}/${customerId}/coinHistory/coin_earn_${canonicalOrderId}`
    );
    const rawOrderCoins =
      typeof after.coinsEarned === "number" && Number.isFinite(after.coinsEarned)
        ? Math.max(0, Math.floor(after.coinsEarned))
        : Math.floor(Math.max(0, Number(after.pricingSummary?.subtotal || 0)));
    const shouldCheckVaultUnlock =
      newStatus === "delivered" &&
      previousStatus !== "delivered" &&
      !after.coinsUnlocked &&
      rawOrderCoins > 0;

    await db.runTransaction(async (transaction) => {
      const [existingNotification, customerSnap, existingEarnCoin] = await Promise.all([
        notificationRef ? transaction.get(notificationRef) : Promise.resolve(null),
        shouldCheckVaultUnlock ? transaction.get(customerRef) : Promise.resolve(null),
        shouldCheckVaultUnlock ? transaction.get(earnCoinRef) : Promise.resolve(null),
      ]);
      if (shouldProcessReferralReward) {
        await awardReferralReward(transaction, after, canonicalOrderId);
      }

      const unlockedNow = Boolean(
        shouldCheckVaultUnlock && existingEarnCoin && !existingEarnCoin.exists
      );
      if (unlockedNow) {
        const customerData = customerSnap?.data() || {};
        const currentVault = Math.max(0, Number(customerData.vaultCoins || 0));
        transaction.set(earnCoinRef, {
          id: earnCoinRef.id,
          userId: customerId,
          orderId: canonicalOrderId,
          amount: rawOrderCoins,
          type: "earned",
          description: `Smart Coins unlocked on Delivery of Order #${canonicalOrderId}`,
          timestamp: now,
          createdAt: now,
        });
        transaction.set(
          customerRef,
          {
            smartCoins: FieldValue.increment(rawOrderCoins),
            earnedCoins: FieldValue.increment(rawOrderCoins),
            vaultCoins: Math.max(0, currentVault - rawOrderCoins),
            updatedAt: now,
            lastUpdated: now,
          },
          { merge: true }
        );
      }

      transaction.set(orderRef, {
        ...after,
        id: orderId,
        orderId: canonicalOrderId,
        ...(unlockedNow ? { coinsUnlocked: true, coinsUnlockedAt: now } : {}),
        updatedAt: after.updatedAt || now,
      }, { merge: true });

      if (notification && !existingNotification?.exists) {
        transaction.set(notificationRef, notification);
        transaction.set(customerNotificationRef, notification);
      }
    });
  };
}

module.exports = { createOrderStatusSyncHandler };
