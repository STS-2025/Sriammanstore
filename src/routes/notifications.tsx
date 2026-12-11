/* eslint-disable prettier/prettier */
import { useEffect, useState, useMemo } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { useAuth } from "../context/AuthContext";
import { useNotifications } from "../context/NotificationContext";
import type { NotificationItem, NotificationCategory } from "../types";
import { toast } from "sonner";
import { coinService } from "../services/coinService";
import { ScrollableListContainer } from "../components/ui/ScrollableListContainer";
import { SmartImage } from "../components/ui/SmartImage";
import { useTransientFlag } from "../hooks/useTransientAction";

export const Route = createFileRoute("/notifications")({
  head: () => ({
    meta: [
      { title: "Notifications & Store Updates — Sriman Smart Store" },
      {
        name: "description",
        content:
          "Live alerts for your harvest deliveries, exclusive seasonal stock arrivals, and coin credits.",
      },
    ],
  }),
  component: NotificationsPage,
});

type FilterTab = "all" | "orders" | "offers" | "updates" | "alerts";

const notificationIcons = {
  orderConfirmed: new URL("../assests/sri_amman_notification_icons/png/01_reference/order_confirmed.png", import.meta.url).href,
  orderDelivered: new URL("../assests/sri_amman_notification_icons/png/01_reference/order_delivered.png", import.meta.url).href,
  orderOutForDelivery: new URL("../assests/sri_amman_notification_icons/png/01_reference/order_out_for_delivery.png", import.meta.url).href,
  newArrivals: new URL("../assests/sri_amman_notification_icons/png/01_reference/new_arrivals.png", import.meta.url).href,
  weekendOffer: new URL("../assests/sri_amman_notification_icons/png/01_reference/weekend_offer.png", import.meta.url).href,
  deliveryPartner: new URL("../assests/sri_amman_notification_icons/png/02_orders/delivery_partner_assigned.png", import.meta.url).href,
  orderCancelled: new URL("../assests/sri_amman_notification_icons/png/02_orders/order_cancelled.png", import.meta.url).href,
  orderDelayed: new URL("../assests/sri_amman_notification_icons/png/02_orders/order_delayed.png", import.meta.url).href,
  orderPacked: new URL("../assests/sri_amman_notification_icons/png/02_orders/order_packed.png", import.meta.url).href,
  rateOrder: new URL("../assests/sri_amman_notification_icons/png/02_orders/rate_your_order.png", import.meta.url).href,
  returnPickedUp: new URL("../assests/sri_amman_notification_icons/png/02_orders/return_picked_up.png", import.meta.url).href,
  comboDeal: new URL("../assests/sri_amman_notification_icons/png/03_offers/combo_deal_alert.png", import.meta.url).href,
  festiveSale: new URL("../assests/sri_amman_notification_icons/png/03_offers/festive_mega_sale.png", import.meta.url).href,
  flashSale: new URL("../assests/sri_amman_notification_icons/png/03_offers/flash_sale_live.png", import.meta.url).href,
  freeDelivery: new URL("../assests/sri_amman_notification_icons/png/03_offers/free_delivery_today.png", import.meta.url).href,
  cart: new URL("../assests/sri_amman_notification_icons/png/03_offers/items_waiting_in_cart.png", import.meta.url).href,
  upiCashback: new URL("../assests/sri_amman_notification_icons/png/03_offers/upi_cashback_offer.png", import.meta.url).href,
  appUpdate: new URL("../assests/sri_amman_notification_icons/png/04_updates/app_update_available.png", import.meta.url).href,
  backInStock: new URL("../assests/sri_amman_notification_icons/png/04_updates/back_in_stock.png", import.meta.url).href,
  newCategory: new URL("../assests/sri_amman_notification_icons/png/04_updates/new_category_added.png", import.meta.url).href,
  priceDrop: new URL("../assests/sri_amman_notification_icons/png/04_updates/price_drop_alert.png", import.meta.url).href,
  rewardPoints: new URL("../assests/sri_amman_notification_icons/png/04_updates/reward_points_credited.png", import.meta.url).href,
  storeTiming: new URL("../assests/sri_amman_notification_icons/png/04_updates/store_timing_update.png", import.meta.url).href,
  addressVerification: new URL("../assests/sri_amman_notification_icons/png/05_alerts/address_verification_needed.png", import.meta.url).href,
  deliveryFailed: new URL("../assests/sri_amman_notification_icons/png/05_alerts/delivery_attempt_failed.png", import.meta.url).href,
  lowStock: new URL("../assests/sri_amman_notification_icons/png/05_alerts/hurry_low_stock.png", import.meta.url).href,
  newLogin: new URL("../assests/sri_amman_notification_icons/png/05_alerts/new_login_detected.png", import.meta.url).href,
  paymentFailed: new URL("../assests/sri_amman_notification_icons/png/05_alerts/payment_failed.png", import.meta.url).href,
  pointsExpiring: new URL("../assests/sri_amman_notification_icons/png/05_alerts/points_expiring_soon.png", import.meta.url).href,
  doubleCoins: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/2x_smart_coins_unlocked.png", import.meta.url).href,
  instantDiscount: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/instant_discount_applied.png", import.meta.url).href,
  referralReward: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/referral_reward_earned.png", import.meta.url).href,
  reviewBonus: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/review_bonus_credited.png", import.meta.url).href,
  rewardUnlocked: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/reward_unlocked.png", import.meta.url).href,
  coinsCredited: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/smart_coins_credited.png", import.meta.url).href,
  coinsExpired: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/smart_coins_expired.png", import.meta.url).href,
  coinsExpiring: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/smart_coins_expiring_soon.png", import.meta.url).href,
  coinsRedeemed: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/smart_coins_redeemed.png", import.meta.url).href,
  coinsRefunded: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/smart_coins_refunded.png", import.meta.url).href,
  walletBalance: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/wallet_balance_updated.png", import.meta.url).href,
  welcomeBonus: new URL("../assests/sri_amman_notification_icons/png/06_smart_coins/welcome_bonus_added.png", import.meta.url).href,
  bankDetails: new URL("../assests/sri_amman_notification_icons/png/07_refunds/bank_details_needed.png", import.meta.url).href,
  codRefund: new URL("../assests/sri_amman_notification_icons/png/07_refunds/cod_refund_completed.png", import.meta.url).href,
  instantRefund: new URL("../assests/sri_amman_notification_icons/png/07_refunds/instant_refund_added.png", import.meta.url).href,
  partialRefund: new URL("../assests/sri_amman_notification_icons/png/07_refunds/partial_refund_processed.png", import.meta.url).href,
  refundCredited: new URL("../assests/sri_amman_notification_icons/png/07_refunds/refund_credited.png", import.meta.url).href,
  refundDelayed: new URL("../assests/sri_amman_notification_icons/png/07_refunds/refund_delayed.png", import.meta.url).href,
  refundFailed: new URL("../assests/sri_amman_notification_icons/png/07_refunds/refund_failed.png", import.meta.url).href,
  refundInitiated: new URL("../assests/sri_amman_notification_icons/png/07_refunds/refund_initiated.png", import.meta.url).href,
  refundRequested: new URL("../assests/sri_amman_notification_icons/png/07_refunds/refund_requested.png", import.meta.url).href,
  refundRejected: new URL("../assests/sri_amman_notification_icons/png/07_refunds/refund_request_rejected.png", import.meta.url).href,
};

export function NotificationsPage() {
  const { user, isLoading: authLoading, isResolvingIdentity } = useAuth();
  const {
    notifications,
    unreadCount,
    isLoading,
    error,
    preferences,
    markAsRead,
    markAllAsRead,
    updatePreferences,
    refreshNotifications,
  } = useNotifications();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [displayLimit, setDisplayLimit] = useState<number>(10);
  const [showMobileActionsSidebar, setShowMobileActionsSidebar] = useState(false);
  const [showAlertSettingsModal, setShowAlertSettingsModal] = useState(false);
  const [selectedRewardNotification, setSelectedRewardNotification] = useState<NotificationItem | null>(null);
  const [rewardSummary, setRewardSummary] = useState<{ totalEarned: number; availableCoins: number } | null>(null);
  const [loadingRewardSummary, setLoadingRewardSummary] = useState(false);
  // Alert Settings form state
  const [inAppAlerts, setInAppAlerts] = useState(preferences.inAppAlerts);
  const [orderUpdates, setOrderUpdates] = useState(preferences.orderUpdates);
  const [harvestAlerts, setHarvestAlerts] = useState(preferences.harvestAlerts);
  const [coinRewards, setCoinRewards] = useState(preferences.coinRewards);
  const [whatsappSmsMock, setWhatsappSmsMock] = useState(preferences.whatsappSmsMock);
  const [justMarkedAllRead, triggerJustMarkedAllRead] = useTransientFlag(1600);
  const [justSavedAlerts, triggerJustSavedAlerts] = useTransientFlag(1800);

  useEffect(() => {
    if (!showAlertSettingsModal) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowAlertSettingsModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showAlertSettingsModal]);

  // Filter categorization logic
  const isOrderCategory = (cat: NotificationCategory) => cat === "orders";
  const isOfferCategory = (cat: NotificationCategory) => cat === "offers";
  const isUpdatesCategory = (cat: NotificationCategory) => cat === "harvest";
  const isAlertsCategory = (cat: NotificationCategory) => cat === "account" || cat === "rewards";

  // Category counts
  const ordersCount = useMemo(
    () => notifications.filter((n) => isOrderCategory(n.category)).length,
    [notifications],
  );
  const offersCount = useMemo(
    () => notifications.filter((n) => isOfferCategory(n.category)).length,
    [notifications],
  );
  const updatesCount = useMemo(
    () => notifications.filter((n) => isUpdatesCategory(n.category)).length,
    [notifications],
  );
  const alertsCount = useMemo(
    () => notifications.filter((n) => isAlertsCategory(n.category)).length,
    [notifications],
  );

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (activeTab === "orders") return isOrderCategory(n.category);
      if (activeTab === "offers") return isOfferCategory(n.category);
      if (activeTab === "updates") return isUpdatesCategory(n.category);
      if (activeTab === "alerts") return isAlertsCategory(n.category);
      return true;
    });
  }, [notifications, activeTab]);

  const visibleNotifications = useMemo(() => {
    return filteredNotifications.slice(0, displayLimit);
  }, [filteredNotifications, displayLimit]);

  const formatTimestamp = (isoString: string) => {
    try {
      const date = new Date(isoString);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMins = Math.floor(diffMs / (60 * 1000));
      const diffHours = Math.floor(diffMs / (60 * 60 * 1000));
      const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));

      if (diffMins < 60) return `${Math.max(1, diffMins)} mins ago`;
      if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? "s" : ""} ago`;
      if (diffDays === 1) {
        return `Yesterday, ${date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })}`;
      }
      return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    } catch {
      return "Recently";
    }
  };

  const formatMobileTimestamp = (isoString: string) => {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "Recently";

    const now = new Date();
    const dateDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const todayDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const daysAgo = Math.floor((todayDay - dateDay) / (24 * 60 * 60 * 1000));

    if (daysAgo === 0) {
      return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
    }
    if (daysAgo === 1) return "Yesterday";
    if (daysAgo > 1 && daysAgo < 7) {
      return date.toLocaleDateString("en-IN", { weekday: "short" });
    }
    return date.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}),
    });
  };

  const mobileMessagePreview = (message: string) =>
    message.length > 35 ? `${message.slice(0, 35).trimEnd()}...` : message;

  const navigateToNotificationTarget = (targetUrl?: string, orderId?: string) => {
    if (!targetUrl && orderId) {
      navigate({ to: "/orders", search: { id: orderId } as any });
      return;
    }
    if (!targetUrl) return;

    const [pathname, queryString] = targetUrl.split("?");
    if (queryString) {
      const params = new URLSearchParams(queryString);
      const searchObj: Record<string, string> = {};
      params.forEach((value, key) => {
        searchObj[key] = value;
      });
      navigate({ to: pathname as any, search: searchObj as any });
    } else if (pathname === "/orders" && orderId) {
      navigate({ to: "/orders", search: { id: orderId } as any });
    } else {
      navigate({ to: pathname as any });
    }
  };

  const handleNotificationClick = async (notif: NotificationItem) => {
    if (isCoinRewardNotification(notif)) {
      if (!notif.read) {
        try {
          await markAsRead(notif.id);
        } catch {
          // The reward details can still be opened if marking as read fails
        }
      }
      await openCoinRewardPopup(notif);
      return;
    }

    if (!notif.read) {
      try {
        await markAsRead(notif.id);
      } catch {
        // Continue navigation even if markAsRead fails
      }
    }
    navigateToNotificationTarget(notif.actionUrl, notif.orderId);
  };

  const handleActionClick = async (e: React.MouseEvent, notif: NotificationItem, url?: string) => {
    e.stopPropagation();
    if (!notif.read) {
      try {
        await markAsRead(notif.id);
      } catch {
        // Continue navigation
      }
    }
    navigateToNotificationTarget(url || notif.actionUrl, notif.orderId);
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;
    try {
      await markAllAsRead();
      triggerJustMarkedAllRead();
      toast.success("All notifications marked as read");
    } catch {
      toast.error("Failed to mark all notifications as read");
    }
  };

  const handleSaveAlertSettings = (e: React.FormEvent) => {
    e.preventDefault();
    updatePreferences({
      inAppAlerts,
      orderUpdates,
      harvestAlerts,
      coinRewards,
      whatsappSmsMock,
    });
    setShowAlertSettingsModal(false);
    triggerJustSavedAlerts();
    toast.success("Alert preferences saved successfully");
  };

  const isCoinRewardNotification = (notif: NotificationItem) => {
    const text = `${notif.title} ${notif.message} ${notif.badge || ""}`.toLowerCase();
    return notif.category === "rewards" || notif.type === "reward_credited" || notif.type === "coins_credited" ||
      text.includes("smart coins credited") || text.includes("coins credited") ||
      text.includes("earned smart coins") || text.includes("coins earned") ||
      text.includes("welcome bonus") || text.includes("referral reward") ||
      text.includes("reward unlocked") || text.includes("review bonus") ||
      text.includes("reward points credited") || text.includes("2x smart coins") ||
      text.includes("points credited") || typeof notif.coins === "number";
  };

  const getNotificationCoinAmount = (notif: NotificationItem) => {
    if (typeof notif.coins === "number" && Number.isFinite(notif.coins)) return notif.coins;
    const match = `${notif.title} ${notif.message}`.match(/(?:credited|earned|reward|bonus|bonus of|amount of)?\s*[+:]?\s*(\d+)\s*(?:smart\s*)?coins?/i);
    return match ? Number(match[1]) : null;
  };

  const openCoinRewardPopup = async (notif: NotificationItem) => {
    setSelectedRewardNotification(notif);
    setLoadingRewardSummary(true);
    setRewardSummary(null);

    try {
      if (!user) {
        setRewardSummary({ totalEarned: 0, availableCoins: 0 });
        return;
      }
      const [history, availableCoins] = await Promise.all([
        coinService.getCoinHistory(user.id, user.legacySassId),
        coinService.getUserCoins(user.id, user.legacySassId),
      ]);
      const stats = coinService.calculateLedgerStats(history);
      setRewardSummary({
        totalEarned: stats.totalEarned,
        availableCoins: typeof availableCoins === "number" ? availableCoins : stats.netBalance,
      });
    } catch {
      setRewardSummary({
        totalEarned: 0,
        availableCoins: typeof user?.smartCoins === "number"
          ? user.smartCoins
          : typeof user?.coins === "number" ? user.coins : 0,
      });
    } finally {
      setLoadingRewardSummary(false);
    }
  };

  const getNotificationPresentation = (notif: NotificationItem) => {
    const searchText = `${notif.title} ${notif.message} ${notif.badge || ""}`.toLowerCase();
    const unreadTint = (tint: string) => notif.read ? "bg-white" : tint;

    if (searchText.includes("delivered") && isOrderCategory(notif.category)) {
      return { iconSrc: notificationIcons.orderDelivered, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("out for delivery") || (searchText.includes("on the way") && isOrderCategory(notif.category))) {
      return { iconSrc: notificationIcons.orderOutForDelivery, iconBg: "bg-blue-50", cardBg: unreadTint("bg-blue-50/70") };
    }
    if (searchText.includes("order packed") || searchText.includes("packed and ready") || searchText.includes("refund processed")) {
      return { iconSrc: searchText.includes("refund") ? notificationIcons.refundCredited : notificationIcons.orderPacked, iconBg: "bg-blue-50", cardBg: unreadTint("bg-blue-50/70") };
    }
    if (searchText.includes("delivery partner assigned") || searchText.includes("on the way to pick")) {
      return { iconSrc: notificationIcons.deliveryPartner, iconBg: "bg-blue-50", cardBg: unreadTint("bg-blue-50/70") };
    }
    if (searchText.includes("order delayed") || searchText.includes("running late")) {
      return { iconSrc: notificationIcons.orderDelayed, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }
    if (searchText.includes("cancelled") || searchText.includes("refund request rejected") || searchText.includes("rejected")) {
      return { iconSrc: searchText.includes("refund") ? notificationIcons.refundRejected : notificationIcons.orderCancelled, iconBg: "bg-red-50", cardBg: unreadTint("bg-red-50/70") };
    }
    if (searchText.includes("refund failed")) {
      return { iconSrc: notificationIcons.refundFailed, iconBg: "bg-red-50", cardBg: unreadTint("bg-red-50/70") };
    }
    if (searchText.includes("refund delayed")) {
      return { iconSrc: notificationIcons.refundDelayed, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }
    if (searchText.includes("partial refund")) {
      return { iconSrc: notificationIcons.partialRefund, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("instant refund") || searchText.includes("refund added")) {
      return { iconSrc: notificationIcons.instantRefund, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("cod refund") || searchText.includes("cash on delivery refund")) {
      return { iconSrc: notificationIcons.codRefund, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("refund") || searchText.includes("refunded") || searchText.includes("coins refunded") || searchText.includes("refund initiated") || searchText.includes("refund requested") || searchText.includes("refund credited") || searchText.includes("refund processed")) {
      return { iconSrc: searchText.includes("initiated") || searchText.includes("requested") ? notificationIcons.refundInitiated : notificationIcons.refundCredited, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("return picked") || searchText.includes("return item")) {
      return { iconSrc: notificationIcons.returnPickedUp, iconBg: "bg-slate-50", cardBg: "bg-white" };
    }
    if (searchText.includes("rate your order") || searchText.includes("rating") || searchText.includes("review bonus") || searchText.includes("review credited")) {
      return { iconSrc: searchText.includes("review") ? notificationIcons.reviewBonus : notificationIcons.rateOrder, iconBg: "bg-amber-50", cardBg: "bg-white" };
    }
    if (searchText.includes("confirmed") || notif.type === "order_created") {
      return { iconSrc: notificationIcons.orderConfirmed, iconBg: "bg-emerald-50", cardBg: "bg-white" };
    }

    if (searchText.includes("cart")) {
      return { iconSrc: notificationIcons.cart, iconBg: "bg-amber-50", cardBg: unreadTint("bg-amber-50/70") };
    }
    if (searchText.includes("2x smart coins") || searchText.includes("2x coins")) {
      return { iconSrc: notificationIcons.doubleCoins, iconBg: "bg-amber-50", cardBg: unreadTint("bg-amber-50/70") };
    }
    if (searchText.includes("flash sale")) {
      return { iconSrc: notificationIcons.flashSale, iconBg: "bg-amber-50", cardBg: unreadTint("bg-amber-50/70") };
    }
    if (searchText.includes("festive") || searchText.includes("mega sale")) {
      return { iconSrc: notificationIcons.festiveSale, iconBg: "bg-amber-50", cardBg: unreadTint("bg-amber-50/70") };
    }
    if (searchText.includes("combo") || searchText.includes("deal")) {
      return { iconSrc: notificationIcons.comboDeal, iconBg: "bg-amber-50", cardBg: unreadTint("bg-amber-50/70") };
    }
    if (searchText.includes("upi") || searchText.includes("cashback")) {
      return { iconSrc: notificationIcons.upiCashback, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("free delivery")) {
      return { iconSrc: notificationIcons.freeDelivery, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("weekend offer") || searchText.includes("weekend")) {
      return { iconSrc: notificationIcons.weekendOffer, iconBg: "bg-amber-50", cardBg: unreadTint("bg-amber-50/70") };

    }

    if (searchText.includes("back in stock") || searchText.includes("available again")) {
      return { iconSrc: notificationIcons.backInStock, iconBg: "bg-blue-50", cardBg: unreadTint("bg-blue-50/70") };
    }
    if (searchText.includes("price drop") || searchText.includes("price dropped")) {
      return { iconSrc: notificationIcons.priceDrop, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("new category") || searchText.includes("organic") || searchText.includes("new arrival")) {
      return { iconSrc: searchText.includes("new arrival") ? notificationIcons.newArrivals : notificationIcons.newCategory, iconBg: "bg-emerald-50", cardBg: "bg-white" };
    }
    if (searchText.includes("store timing")) {
      return { iconSrc: notificationIcons.storeTiming, iconBg: "bg-slate-50", cardBg: "bg-white" };
    }
    if (searchText.includes("app update") || searchText.includes("update available")) {
      return { iconSrc: notificationIcons.appUpdate, iconBg: "bg-slate-50", cardBg: "bg-white" };
    }

    if (searchText.includes("welcome bonus")) {
      return { iconSrc: notificationIcons.welcomeBonus, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-amber-50/70") };
    }
    if (searchText.includes("referral reward") || searchText.includes("referral")) {
      return { iconSrc: notificationIcons.referralReward, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("smart coins refunded") || searchText.includes("coins refunded") || searchText.includes("coins refund")) {
      return { iconSrc: notificationIcons.coinsRefunded, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("smart coins credited") || searchText.includes("earned smart coins") || searchText.includes("coins earned") || searchText.includes("coins credited")) {
      return { iconSrc: notificationIcons.coinsCredited, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("smart coins redeemed") || searchText.includes("coins redeemed") || searchText.includes("redeemed")) {
      return { iconSrc: notificationIcons.coinsRedeemed, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("instant discount") || searchText.includes("discount applied")) {
      return { iconSrc: notificationIcons.instantDiscount, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }
    if (searchText.includes("reward unlocked")) {
      return { iconSrc: notificationIcons.rewardUnlocked, iconBg: "bg-amber-50", cardBg: "bg-white" };
    }
    if (searchText.includes("wallet balance")) {
      return { iconSrc: notificationIcons.walletBalance, iconBg: "bg-amber-50", cardBg: "bg-white" };
    }
    if (searchText.includes("reward points") || searchText.includes("points credited")) {
      return { iconSrc: notificationIcons.rewardPoints, iconBg: "bg-amber-50", cardBg: "bg-white" };
    }

    if (searchText.includes("payment failed")) {
      return { iconSrc: notificationIcons.paymentFailed, iconBg: "bg-red-50", cardBg: unreadTint("bg-red-50/70") };
    }
    if (searchText.includes("delivery attempt failed")) {
      return { iconSrc: notificationIcons.deliveryFailed, iconBg: "bg-red-50", cardBg: unreadTint("bg-red-50/70") };
    }
    if (searchText.includes("new login")) {
      return { iconSrc: notificationIcons.newLogin, iconBg: "bg-red-50", cardBg: unreadTint("bg-red-50/70") };
    }
    if (searchText.includes("coins expired") || searchText.includes("smart coins expired")) {
      return { iconSrc: notificationIcons.coinsExpired, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }
    if (searchText.includes("coins expiring") || searchText.includes("smart coins expiring")) {
      return { iconSrc: notificationIcons.coinsExpiring, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }
    if (searchText.includes("points expiring")) {
      return { iconSrc: notificationIcons.pointsExpiring, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }
    if (searchText.includes("low stock")) {
      return { iconSrc: notificationIcons.lowStock, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }
    if (searchText.includes("address verification")) {
      return { iconSrc: notificationIcons.addressVerification, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }
    if (searchText.includes("bank details needed") || searchText.includes("bank details")) {
      return { iconSrc: notificationIcons.bankDetails, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }

    if (isOfferCategory(notif.category)) {
      return { iconSrc: notificationIcons.weekendOffer, iconBg: "bg-amber-50", cardBg: unreadTint("bg-amber-50/70") };
    }
    if (isUpdatesCategory(notif.category) || searchText.includes("new arrival") || searchText.includes("update")) {
      return { iconSrc: notificationIcons.newArrivals, iconBg: "bg-amber-50", cardBg: notif.read ? "bg-white" : unreadTint("bg-amber-50/70") };
    }
    if (isAlertsCategory(notif.category) || searchText.includes("alert") || searchText.includes("warning")) {
      return { iconSrc: notificationIcons.paymentFailed, iconBg: "bg-orange-50", cardBg: unreadTint("bg-orange-50/70") };
    }

    if (isOrderCategory(notif.category)) {
      return { iconSrc: notificationIcons.orderConfirmed, iconBg: "bg-emerald-50", cardBg: unreadTint("bg-emerald-50/70") };
    }

    return { iconSrc: notificationIcons.newArrivals, iconBg: "bg-emerald-50", cardBg: notif.read ? "bg-white" : unreadTint("bg-emerald-50/70") };
  };

  const getNotificationDisplayCopy = (notif: NotificationItem) => {
    const text = `${notif.title} ${notif.message} ${notif.badge || ""}`.toLowerCase();
    const orderId = notif.orderId || "SAS12456";

    if (text.includes("delivered") && isOrderCategory(notif.category)) {
      return { title: "Your order is delivered! 🎉", message: `Order #${orderId} has been successfully delivered.` };
    }
    if (text.includes("out for delivery") || text.includes("on the way")) {
      return { title: "Your order is out for delivery! 🚚", message: `Order #${orderId} is on the way.` };
    }
    if (text.includes("packed and ready") || text.includes("order packed")) {
      return { title: "Order Packed! 📦", message: `Your order #${orderId} is packed and ready for dispatch.` };
    }
    if (text.includes("delivery partner assigned") || text.includes("pick up your order")) {
      return { title: "Delivery Partner Assigned 🛵", message: `Ramesh is on the way to pick up your order #${orderId}.` };
    }
    if (text.includes("order delayed") || text.includes("running slightly late")) {
      return { title: "Order Delayed ⏳", message: `Sorry! Order #${orderId} is running slightly late. New ETA: 4:30 PM.` };
    }
    if (text.includes("cancelled") && isOrderCategory(notif.category)) {
      return { title: "Order Cancelled ❌", message: `Your order #${orderId} has been cancelled as requested.` };
    }
    if (text.includes("confirmed") || notif.type === "order_created") {
      return { title: "Order Confirmed ✅", message: `Your order #${orderId} has been confirmed.` };
    }
    if (text.includes("smart coins credited") || text.includes("earned smart coins") || text.includes("coins earned")) {
      const rewardMessage = notif.message
        .replace(/\s*Enjoy your rewards on your next harvest delivery!?\s*/gi, "")
        .trim();
      return { title: "Smart Coins Credited! 🪙", message: rewardMessage };
    }
    if (text.includes("smart coins redeemed") || text.includes("used smart coins") || text.includes("coins redeemed")) {
      return { title: "Smart Coins Redeemed! ✅", message: notif.message };
    }
    if (text.includes("smart coins refunded") || text.includes("coins refund") || text.includes("coins refunded")) {
      return { title: "Smart Coins Refunded 🔄", message: notif.message };
    }
    if (text.includes("new arrival") || text.includes("latest products") || text.includes("stock")) {
      return { title: text.includes("back in stock") ? "Back in Stock! 🔔" : "New Arrivals! ✨", message: text.includes("back in stock") ? `Good news! ${notif.message}` : "Check out our latest products at great prices." };
    }
    if (text.includes("weekend offer") || text.includes("offer")) {
      return { title: notif.title.includes("Offer") ? notif.title : "Weekend Offer! 🛒", message: notif.message };
    }

    return { title: notif.title, message: notif.message };
  };

  if ((authLoading || isResolvingIdentity) && !user) {
    return (
      <div className="bg-[#f8faf8] font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="mx-auto min-h-[calc(100dvh-5rem)] w-full max-w-[900px] px-4 pb-16 pt-20">
          <div className="py-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h1 className="font-headline-lg text-2xl font-black text-on-surface">
                Notifications
              </h1>
              <div className="flex items-center gap-2 text-xs font-medium text-on-surface-variant">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#005f3f]/30 border-t-[#005f3f]" />
                <span>Loading notifications...</span>
              </div>
            </div>
            <div className="space-y-3 animate-pulse">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="h-20 rounded-2xl border border-outline-variant/15 bg-white p-4 flex items-center gap-3">
                  <div className="h-11 w-11 shrink-0 rounded-xl bg-surface-container-low" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-1/3 rounded bg-surface-container-low" />
                    <div className="h-3 w-3/4 rounded bg-surface-container-low" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </main>
        <StoreFooter />
        <BottomNav />
      </div>
    );
  }

  if (!user && !isLoading && !authLoading && !isResolvingIdentity) {
    return (
      <div className="bg-[#f8faf8] font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="w-full pt-20 max-w-[800px] mx-auto px-4 py-20 text-center">
          <div className="w-20 h-20 rounded-3xl bg-surface-container flex items-center justify-center text-4xl mx-auto mb-5 shadow-inner">
            🔔
          </div>
          <h2 className="font-headline-lg text-2xl font-black text-on-surface mb-2">
            Please Sign In to Access Notifications
          </h2>
          <p className="text-xs text-on-surface-variant max-w-md mx-auto mb-8 leading-relaxed">
            Sign in with your mobile number to view real-time delivery dispatches, fresh oil batch
            harvest alerts, and Amman reward coin credits.
          </p>
          <Link
            to="/login"
            search={{ redirect: "/notifications" } as any}
            className="inline-flex items-center gap-2 bg-[#005f3f] text-white px-7 py-3.5 rounded-2xl font-headline-sm text-xs font-bold shadow-md hover:bg-[#004d32] transition-all cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">lock_open</span>
            <span>Sign In with Phone OTP</span>
          </Link>
        </main>
        <StoreFooter />
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="bg-[#f8faf8] font-body-md text-on-surface antialiased min-h-screen">
      <StoreHeader />

      <main className="w-full pt-20 min-h-[calc(100vh-80px)] pb-24">
        <div className="max-w-[1240px] mx-auto px-3 pt-0 sm:px-6 lg:px-8 py-4 sm:py-6">
          {/* Breadcrumbs */}
          <nav className="hidden flex-wrap items-center gap-x-2 gap-y-1 text-xs text-on-surface-variant mb-4 md:flex">
            <Link to="/" className="hover:text-primary transition-colors">
              Home
            </Link>
            <span className="text-outline-variant/60">/</span>
            <Link to="/account" className="hover:text-primary transition-colors">
              My Account
            </Link>
            <span className="text-outline-variant/60">/</span>
            <span className="font-bold text-on-surface">Notifications Center</span>
          </nav>

          {/* Heading Row & Header Actions */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 mb-4 sm:mb-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <h1 className="font-headline-lg text-xl sm:text-3xl font-black text-on-surface">
                  Notifications
                </h1>
                {unreadCount > 0 ? (
                  <span className="bg-rose-100 text-rose-800 text-[10px] sm:text-xs font-black px-2.5 py-0.5 rounded-full">
                    {unreadCount} Unread
                  </span>
                ) : justMarkedAllRead ? (
                  <span
                    data-testid="notifications-all-read-badge"
                    className="action-pill-pop inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] sm:text-xs font-black text-emerald-800"
                  >
                    <span className="material-symbols-outlined text-[13px]">done_all</span>
                    All Read ✓
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-1 md:hidden">
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={unreadCount === 0}
                  className="flex h-10 items-center gap-1 rounded-xl px-2 text-[10px] font-bold text-[#005f3f] disabled:opacity-40"
                  aria-label="Mark all notifications as read"
                >
                  <span className="material-symbols-outlined text-[17px]">done_all</span>
                  <span>Mark all</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAlertSettingsModal(true)}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low"
                  aria-label="Notification settings"
                >
                  <span className="material-symbols-outlined text-[21px]">settings</span>
                </button>
              </div>
            </div>

            <div className="hidden w-full flex-wrap items-center gap-2 shrink-0 sm:w-auto sm:gap-3 md:flex">
              <button
                type="button"
                data-testid="mark-all-read-btn"
                onClick={handleMarkAllRead}
                disabled={unreadCount === 0}
                className="inline-flex flex-1 items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white border border-outline-variant/25 text-[11px] sm:text-xs font-bold text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-xs sm:flex-none sm:px-3.5"
              >
                <span className="material-symbols-outlined text-[16px] text-emerald-700">done_all</span>
                <span>Mark All as Read</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAlertSettingsModal(true)}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-[11px] sm:text-xs font-bold transition-colors cursor-pointer shadow-xs sm:flex-none sm:px-3.5 ${
                  justSavedAlerts
                    ? "action-pop-sparkle border-emerald-400 bg-emerald-50 text-emerald-800"
                    : "bg-white border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">
                  {justSavedAlerts ? "check_circle" : "tune"}
                </span>
                <span>{justSavedAlerts ? "Saved ✓" : "Alert Settings"}</span>
              </button>
            </div>
          </div>

          {/* <button
            type="button"
            onClick={() => setShowMobileActionsSidebar(true)}
            className="mb-4 inline-flex w-full items-center justify-between rounded-2xl border border-outline-variant/25 bg-white px-4 py-3 text-xs font-bold text-on-surface shadow-xs md:hidden"
            aria-label="Open notification filters and actions"
          >
            <span className="inline-flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-primary">tune</span>
              Filters & actions
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-on-surface-variant">
              {activeTab === "all" ? "All Notifications" : activeTab}
              <span className="material-symbols-outlined text-[16px]">chevron_right</span>
            </span>
          </button> */}

          {/* Category Filter Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none mb-1 sm:mb-6">
            {([
              { id: "all", label: "All", count: notifications.length, icon: null },
              { id: "orders", label: "Orders", count: ordersCount, icon: "inventory_2" },
              { id: "offers", label: "Offers", count: offersCount, icon: "sell" },
              { id: "updates", label: "Updates", count: updatesCount, icon: "campaign" },
              { id: "alerts", label: "Alerts", count: alertsCount, icon: "warning" },
            ] as const).map((filter) => (
              <button
                key={filter.id}
                type="button"
                onClick={() => {
                  setActiveTab(filter.id);
                  setDisplayLimit(10);
                }}
                aria-pressed={activeTab === filter.id}
                className={`inline-flex min-h-10 items-center gap-2 rounded-2xl px-1 text-xs font-bold transition-all shrink-0 cursor-pointer ${
                  activeTab === filter.id
                    ? "bg-[#005f3f] text-white shadow-xs"
                    : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                }`}
              >
                {filter.icon && (
                  <span className="material-symbols-outlined text-[17px]">{filter.icon}</span>
                )}
                <span>{filter.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${
                    activeTab === filter.id ? "bg-white/20 text-white" : "bg-surface-container text-on-surface-variant"
                  }`}
                >
                  {filter.count}
                </span>
              </button>
            ))}
          </div>

          {/* Notification List */}
          <div className="grid grid-cols-1 items-start">
            {/* ============================================================== */}
            {/* LEFT COLUMN: NOTIFICATION CARDS LIST                           */}
            {/* ============================================================== */}
            <div className="space-y-3 sm:space-y-4">
              {error && (
                <div
                  role="alert"
                  data-testid="notifications-error-banner"
                  className="bg-red-50 border border-red-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-red-900"
                >
                  <div className="flex items-center gap-3">
                    <span className="material-symbols-outlined text-red-600">error</span>
                    <div>
                      <p className="text-xs font-bold">Failed to load notifications</p>
                      <p className="text-[11px] text-red-700">{error}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => refreshNotifications()}
                    className="bg-red-700 hover:bg-red-800 text-white text-xs font-bold px-4 py-2 rounded-xl transition-colors self-start sm:self-auto cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {isLoading ? (
                <div className="space-y-3 rounded-3xl border border-outline-variant/20 bg-white p-4 sm:p-5">
                  <div className="flex items-center gap-2 text-xs font-medium text-on-surface-variant">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#005f3f]/30 border-t-[#005f3f]" />
                    <span>Loading notifications...</span>
                  </div>
                  <div className="space-y-3 animate-pulse">
                    {Array.from({ length: 4 }, (_, index) => (
                      <div key={index} className="h-20 rounded-2xl bg-surface-container-low" />
                    ))}
                  </div>
                </div>
              ) : visibleNotifications.length === 0 ? (
                <div
                  data-testid="empty-notifications-view"
                  className="p-12 text-center bg-white rounded-3xl border border-outline-variant/20 shadow-xs"
                >
                  <div className="w-16 h-16 rounded-full bg-emerald-50 text-[#005f3f] flex items-center justify-center text-3xl mx-auto mb-3">
                    🔔
                  </div>
                  <h3 className="font-headline-lg text-base font-black text-on-surface mb-1">
                    No Notifications in this Category
                  </h3>
                  <p className="text-xs text-on-surface-variant max-w-sm mx-auto mb-4 leading-relaxed">
                    You have caught up with all updates for {activeTab === "all" ? "your account" : activeTab}.
                  </p>
                  {activeTab !== "all" && (
                    <button
                      type="button"
                      onClick={() => setActiveTab("all")}
                      className="px-4 py-2 rounded-xl bg-[#005f3f] text-white text-xs font-bold shadow-xs hover:bg-[#004d32] transition-colors cursor-pointer"
                    >
                      View All Notifications
                    </button>
                  )}
                </div>
              ) : (
                visibleNotifications.map((notif, index) => {
                  const presentation = getNotificationPresentation(notif);
                  const displayCopy = getNotificationDisplayCopy(notif);

                  return (
                    <div
                      key={notif.id}
                      onClick={() => handleNotificationClick(notif)}
                      className={`relative flex min-h-16 w-full items-start rounded-2xl border gap-1 border-outline-variant/20 px-1 py-2 transition-colors cursor-pointer hover:bg-surface-container-low sm:min-h-28 sm:px-5 sm:py-5 ${index >= 6 ? "deferred-card " : ""}${presentation.cardBg}`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[21px] sm:h-11 sm:w-11 sm:text-[26px] ${presentation.iconBg}`}
                        aria-hidden="true"
                      >
                        <SmartImage
                          src={presentation.iconSrc}
                          alt=""
                          wrapperClassName="h-[34px] w-[34px] sm:h-12 sm:w-12"
                          className="h-[34px] w-[34px] object-contain sm:h-12 sm:w-12"
                          loading="lazy"
                        />
                      </div>

                      <div className="min-w-0 flex-1 pr-5">
                        <h4 className="font-headline-sm text-[12px] font-black leading-tight text-on-surface sm:text-base">
                          {displayCopy.title}
                        </h4>
                        <p className="mt-0.5 text-[10px] leading-[1.25] text-on-surface-variant sm:mt-1 sm:text-sm">
                          {displayCopy.message}
                        </p>
                        <p className="mt-1 text-[9px] font-medium leading-tight text-on-surface-variant sm:mt-2 sm:text-xs">
                          {formatTimestamp(notif.timestamp)}
                        </p>
                      </div>

                      {!notif.read && (
                        <span
                          className="absolute right-10 top-5 h-2.5 w-2.5 rounded-full bg-emerald-500"
                          aria-label="Unread"
                        />
                      )}
                      <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-[26px] text-on-surface">
                        chevron_right
                      </span>
                    </div>
                  );
                })
              )}

              {/* Pagination / Load More Footer */}
              {filteredNotifications.length > 0 && (
                <div className="pt-4 pb-2 text-center">
                  <p className="text-xs text-on-surface-variant mb-2 font-medium">
                    Showing <span className="font-bold text-on-surface">{visibleNotifications.length}</span> of{" "}
                    <span className="font-bold text-on-surface">{filteredNotifications.length}</span> notifications
                  </p>
                  {displayLimit < filteredNotifications.length && (
                    <button
                      type="button"
                      onClick={() => setDisplayLimit((prev) => prev + 5)}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-white border border-outline-variant/25 text-xs font-black text-[#005f3f] hover:bg-emerald-50 transition-colors shadow-xs cursor-pointer"
                    >
                      <span>Load More Notifications</span>
                      <span className="material-symbols-outlined text-[16px]">expand_more</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* ============================================================== */}

          </div>
        </div>
      </main>

      {showMobileActionsSidebar && (
        <div
          className="fixed inset-0 z-[110] bg-black/45 md:hidden"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowMobileActionsSidebar(false);
          }}
        >
          <aside
            className="flex h-full w-[min(20rem,86vw)] flex-col overflow-y-auto bg-white p-4 pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="Notification filters and actions"
          >
            <div className="mb-5 flex items-center justify-between gap-3 border-b border-outline-variant/20 pb-4">
              <div>
                <h2 className="text-base font-black text-on-surface">Notifications</h2>
                <p className="mt-0.5 text-[11px] text-on-surface-variant">
                  {unreadCount} unread updates
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMobileActionsSidebar(false)}
                aria-label="Close filters and actions"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-container text-on-surface-variant"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="space-y-2 border-b border-outline-variant/20 pb-5">
              <button
                type="button"
                onClick={() => {
                  setShowMobileActionsSidebar(false);
                  handleMarkAllRead();
                }}
                disabled={unreadCount === 0}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-outline-variant/20 px-3 text-left text-xs font-bold text-on-surface disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-[18px] text-primary">done_all</span>
                Mark all as read
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileActionsSidebar(false);
                  setShowAlertSettingsModal(true);
                }}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-outline-variant/20 px-3 text-left text-xs font-bold text-on-surface"
              >
                <span className="material-symbols-outlined text-[18px] text-primary">settings</span>
                Alert settings
              </button>
            </div>

            <div className="pt-5">
              <h3 className="mb-2 px-1 text-[10px] font-black uppercase tracking-wider text-on-surface-variant">
                Filter notifications
              </h3>
              <div className="space-y-1">
                {([
                  { id: "all", label: "All", count: notifications.length, icon: "notifications" },
                  { id: "orders", label: "Orders", count: ordersCount, icon: "inventory_2" },
                  { id: "offers", label: "Offers", count: offersCount, icon: "sell" },
                  { id: "updates", label: "Updates", count: updatesCount, icon: "campaign" },
                  { id: "alerts", label: "Alerts", count: alertsCount, icon: "warning" },
                ] as const).map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(filter.id);
                      setDisplayLimit(5);
                      setShowMobileActionsSidebar(false);
                    }}
                    aria-pressed={activeTab === filter.id}
                    className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-xs font-bold transition-colors ${
                      activeTab === filter.id
                        ? "bg-emerald-50 text-[#005f3f]"
                        : "text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]">{filter.icon}</span>
                    <span className="flex-1">{filter.label}</span>
                    <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px]">
                      {filter.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ============================================================== */}
      {/* ALERT SETTINGS MODAL                                           */}
      {/* ============================================================== */}
      {showAlertSettingsModal && (
        <div
          className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowAlertSettingsModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="notification-settings-modal-title"
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl sm:rounded-3xl"
          >
            <ScrollableListContainer
              containOverscroll
              className="max-h-[calc(100dvh-2rem)]"
              fadeFromClassName="from-white"
            >
            <div className="flex items-start justify-between gap-3 border-b border-outline-variant/20 bg-surface-container-low px-4 py-3 sm:px-6 sm:py-4">
              <div>
                <h2 id="notification-settings-modal-title" className="text-base font-black text-on-surface">
                  Notification Settings
                </h2>
                <p className="mt-0.5 text-xs text-on-surface-variant">
                  Manage your notification preferences
                </p>
              </div>
              <button
                type="button"
                aria-label="Close notification settings"
                onClick={() => setShowAlertSettingsModal(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
              </button>
            </div>

            <div className="space-y-4 p-4 sm:p-6">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-on-surface-variant">
                  In-App Alerts
                </p>
                <p className="mt-1 text-sm leading-relaxed text-on-surface">
                  Get real-time alerts for order updates, new offers, and important account notifications.
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setInAppAlerts(true)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      inAppAlerts
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Enabled
                  </button>
                  <button
                    type="button"
                    onClick={() => setInAppAlerts(false)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      !inAppAlerts
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Disabled
                  </button>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-on-surface-variant">
                  Order Updates
                </p>
                <p className="mt-1 text-sm leading-relaxed text-on-surface">
                  Receive updates on your order status, including dispatch and delivery notifications.
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setOrderUpdates(true)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      orderUpdates
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Enabled
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderUpdates(false)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      !orderUpdates
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Disabled
                  </button>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-on-surface-variant">
                  Harvest Alerts
                </p>
                <p className="mt-1 text-sm leading-relaxed text-on-surface">
                  Get notified about new harvest arrivals and seasonal stock updates.
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setHarvestAlerts(true)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      harvestAlerts
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Enabled
                  </button>
                  <button
                    type="button"
                    onClick={() => setHarvestAlerts(false)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      !harvestAlerts
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Disabled
                  </button>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-on-surface-variant">
                  Coin Rewards
                </p>
                <p className="mt-1 text-sm leading-relaxed text-on-surface">
                  Stay updated on your coin earnings, expirations, and bonus rewards.
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setCoinRewards(true)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      coinRewards
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Enabled
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoinRewards(false)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      !coinRewards
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Disabled
                  </button>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-on-surface-variant">
                  WhatsApp & SMS Alerts
                </p>
                <p className="mt-1 text-sm leading-relaxed text-on-surface">
                  Receive important notifications via WhatsApp or SMS for timely updates.
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setWhatsappSmsMock(true)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      whatsappSmsMock
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Enabled
                  </button>
                  <button
                    type="button"
                    onClick={() => setWhatsappSmsMock(false)}
                    className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:px-4 ${
                      !whatsappSmsMock
                        ? "bg-[#005f3f] text-white shadow-md"
                        : "bg-white border border-outline-variant/25 text-on-surface hover:bg-surface-container-low"
                    }`}
                  >
                    Disabled
                  </button>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveAlertSettings} className="border-t border-outline-variant/15 bg-surface-container-low p-4 sm:px-6 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowAlertSettingsModal(false)}
                className="min-h-12 rounded-2xl border border-outline-variant/30 bg-white px-4 text-sm font-bold text-on-surface transition-colors hover:bg-surface-container-low cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#005f3f] px-5 text-sm font-black text-white shadow-md transition-colors hover:bg-[#004d32] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">check_circle</span>
                Save Changes
              </button>
            </form>
            </ScrollableListContainer>
          </div>
        </div>
      )}

      {selectedRewardNotification && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedRewardNotification(null);
          }}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl border border-outline-variant/20 bg-white shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="coin-reward-popup-title"
          >
            <ScrollableListContainer
              containOverscroll
              className="max-h-[calc(100dvh-2rem)]"
              fadeFromClassName="from-white"
            >
            {(() => {
              const notif = selectedRewardNotification;
              const presentation = getNotificationPresentation(notif);
              const coinAmount = getNotificationCoinAmount(notif);
              const creditedDate = new Date(notif.timestamp);
              const dateLabel = Number.isNaN(creditedDate.getTime())
                ? "Recently"
                : creditedDate.toLocaleString("en-IN", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                    hour12: true,
                  });

              return (
                <>
                  <div className="flex items-start justify-between gap-4 border-b border-outline-variant/15 px-5 py-4 sm:px-6">
                    <div className="flex items-center gap-3">
                      <SmartImage
                        src={presentation.iconSrc}
                        alt=""
                        wrapperClassName="h-12 w-12 shrink-0"
                        className="h-12 w-12 object-contain"
                      />
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700">Coin Reward</p>
                        <h3 id="coin-reward-popup-title" className="mt-0.5 text-base font-black text-on-surface sm:text-lg">
                          {notif.title || "Smart Coins Credited"}
                        </h3>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedRewardNotification(null)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface-variant hover:text-on-surface"
                      aria-label="Close reward details"
                    >
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
                    </button>
                  </div>

                  <div className="space-y-4 px-5 py-5 sm:px-6">
                    {coinAmount !== null && coinAmount > 0 && (
                      <div className="rounded-2xl bg-amber-50 px-4 py-4 text-center ring-1 ring-amber-200/70">
                        <p className="text-[10px] font-black uppercase tracking-wider text-amber-800">Coins Credited</p>
                        <p className="mt-1 text-3xl font-black text-amber-700">+{coinAmount.toLocaleString("en-IN")}</p>
                        <p className="text-xs font-bold text-amber-800">Smart Coins</p>
                      </div>
                    )}

                    <div>
                      <p className="text-[10px] font-black uppercase tracking-wider text-on-surface-variant">Reward Details</p>
                      <p className="mt-1.5 text-sm leading-relaxed text-on-surface">{notif.message || "Your Smart Coins reward has been credited successfully."}</p>
                    </div>

                    {notif.highlightNote && (
                      <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-3.5 py-3 text-xs font-semibold leading-relaxed text-emerald-900">
                        {notif.highlightNote}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl border border-outline-variant/20 bg-surface-container-low px-3 py-3">
                        <p className="text-[9px] font-black uppercase tracking-wider text-on-surface-variant">Status</p>
                        <p className="mt-1 flex items-center gap-1 text-xs font-bold text-emerald-700">
                          <span className="material-symbols-outlined text-[16px]">check_circle</span>
                          Credited
                        </p>
                      </div>
                      <div className="rounded-xl border border-outline-variant/20 bg-surface-container-low px-3 py-3">
                        <p className="text-[9px] font-black uppercase tracking-wider text-on-surface-variant">Reward Type</p>
                        <p className="mt-1 text-xs font-bold text-on-surface">{notif.category === "rewards" ? "Rewards" : "Smart Coins"}</p>
                      </div>
                      {notif.orderId && (
                        <div className="col-span-2 rounded-xl border border-outline-variant/20 bg-surface-container-low px-3 py-3">
                          <p className="text-[9px] font-black uppercase tracking-wider text-on-surface-variant">Order Reference</p>
                          <p className="mt-1 text-xs font-bold text-on-surface">#{notif.orderId}</p>
                        </div>
                      )}
                      <div className="col-span-2 rounded-xl border border-outline-variant/20 bg-surface-container-low px-3 py-3">
                        <p className="text-[9px] font-black uppercase tracking-wider text-on-surface-variant">Credited On</p>
                        <p className="mt-1 text-xs font-bold text-on-surface">{dateLabel}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-2xl bg-[#005f3f] px-3 py-3 text-white">
                        <p className="text-[9px] font-bold uppercase tracking-wider text-white/75">Total Earned</p>
                        <p className="mt-1 text-xl font-black">
                          {loadingRewardSummary ? "—" : (rewardSummary?.totalEarned ?? 0).toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-emerald-50 px-3 py-3 text-[#005f3f] ring-1 ring-emerald-100">
                        <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-700">Available Balance</p>
                        <p className="mt-1 text-xl font-black">
                          {loadingRewardSummary ? "—" : (rewardSummary?.availableCoins ?? (typeof user?.smartCoins === "number" ? user.smartCoins : typeof user?.coins === "number" ? user.coins : 0)).toLocaleString("en-IN")}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-outline-variant/15 bg-surface-container-low p-4 sm:px-6">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRewardNotification(null);
                        navigate({ to: "/rewards" });
                      }}
                      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#005f3f] px-5 text-sm font-black text-white shadow-md transition-colors hover:bg-[#004d32]"
                    >
                      <span className="material-symbols-outlined text-[20px]">account_balance_wallet</span>
                      View All Rewards & Total Earned Coins
                    </button>
                  </div>
                </>
              );
            })()}
            </ScrollableListContainer>
          </div>
        </div>
      )}

      {/* ============================================================== */}
    </div>
  );
}