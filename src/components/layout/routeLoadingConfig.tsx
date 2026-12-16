import type { ReactNode } from "react";
import {
  Bell,
  Coins,
  CreditCard,
  Crown,
  FileText,
  Gift,
  Headphones,
  Heart,
  KeyRound,
  MapPin,
  Package,
  PackageCheck,
  Settings,
  ShieldCheck,
  ShoppingBasket,
  ShoppingCart,
  Sparkles,
  Truck,
  User,
  UserCheck,
} from "lucide-react";

export interface RouteLoadingConfig {
  key: string;
  label: string;
  footnote: string;
  accentColor: string;
  accentSoft: string;
  renderScene?: () => ReactNode;
}

function normalizeRoutePath(rawPath?: string | null): string {
  if (!rawPath) return "/";
  const pathOnly = rawPath.split("?")[0]?.split("#")[0]?.trim() || "/";
  if (pathOnly.length > 1 && pathOnly.endsWith("/")) {
    return pathOnly.slice(0, -1);
  }
  return pathOnly.toLowerCase();
}

function extractQueryOrderId(rawPath?: string | null): string | null {
  if (!rawPath) return null;
  const queryPart = rawPath.split("?")[1]?.split("#")[0];
  if (!queryPart) return null;
  const orderId = new URLSearchParams(queryPart).get("id")?.trim();
  return orderId || null;
}

export function getRouteLoadingConfig(routePath?: string | null): RouteLoadingConfig {
  const path = normalizeRoutePath(routePath);
  const queryOrderId = extractQueryOrderId(routePath);

  if (path === "/shop") {
    return {
      key: "shop",
      label: "Browsing store aisles…",
      footnote: "Fetching live stock & today's deals",
      accentColor: "#006c48",
      accentSoft: "rgb(0 108 72 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-shop" aria-hidden="true">
          <span className="route-loader-ring" />
          <span className="route-shop-orb route-shop-orb-1" />
          <span className="route-shop-orb route-shop-orb-2" />
          <span className="route-shop-orb route-shop-orb-3" />
          <div className="route-loader-badge">
            <ShoppingBasket size={40} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path.startsWith("/product") || path.startsWith("/prod-preview")) {
    return {
      key: "product",
      label: "Opening product details…",
      footnote: "Loading pack sizes, nutrition & reviews",
      accentColor: "#0b7a53",
      accentSoft: "rgb(11 122 83 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-product" aria-hidden="true">
          <span className="route-product-frame" />
          <span className="route-product-scan" />
          <span className="route-product-sparkle">
            <Sparkles size={18} strokeWidth={2.2} />
          </span>
          <div className="route-loader-badge">
            <Package size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/cart") {
    return {
      key: "cart",
      label: "Preparing your cart…",
      footnote: "Checking item availability & delivery slots",
      accentColor: "#005f3f",
      accentSoft: "rgb(0 95 63 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-cart" aria-hidden="true">
          <span className="route-cart-road" />
          <span className="route-cart-dot route-cart-dot-1" />
          <span className="route-cart-dot route-cart-dot-2" />
          <div className="route-loader-badge route-cart-glide">
            <ShoppingCart size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/checkout") {
    return {
      key: "checkout",
      label: "Securing your checkout…",
      footnote: "Preparing coupons, Smart Coins & payment",
      accentColor: "#065f46",
      accentSoft: "rgb(6 95 70 / 13%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-checkout" aria-hidden="true">
          <span className="route-checkout-orbit" />
          <span className="route-checkout-card-chip">
            <CreditCard size={18} strokeWidth={2.2} />
          </span>
          <div className="route-loader-badge">
            <ShieldCheck size={40} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/order-details" || (path === "/orders" && queryOrderId)) {
    return {
      key: "order-details",
      label: queryOrderId ? `Loading order #${queryOrderId}…` : "Loading order details…",
      footnote: "Preparing delivery timeline, items & invoice",
      accentColor: "#0f766e",
      accentSoft: "rgb(15 118 110 / 13%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-order-details" aria-hidden="true">
          <span className="route-order-details-ring" />
          <div className="route-loader-badge route-order-details-badge">
            <PackageCheck size={38} strokeWidth={1.9} />
          </div>
          <div className="route-order-details-steps">
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
      ),
    };
  }

  if (path === "/orders") {
    return {
      key: "orders",
      label: "Tracking your orders…",
      footnote: "Fetching live delivery updates & history",
      accentColor: "#0284c7",
      accentSoft: "rgb(2 132 199 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-orders" aria-hidden="true">
          <span className="route-orders-route" />
          <span className="route-orders-hub" />
          <span className="route-orders-dest" />
          <div className="route-loader-badge route-orders-drive">
            <Truck size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/wishlist") {
    return {
      key: "wishlist",
      label: "Opening your wishlist…",
      footnote: "Gathering all your saved favorites",
      accentColor: "#e11d48",
      accentSoft: "rgb(225 29 72 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-wishlist" aria-hidden="true">
          <span className="route-wishlist-float route-wishlist-float-1">
            <Heart size={14} fill="currentColor" strokeWidth={1.5} />
          </span>
          <span className="route-wishlist-float route-wishlist-float-2">
            <Heart size={12} fill="currentColor" strokeWidth={1.5} />
          </span>
          <div className="route-loader-badge route-wishlist-pulse">
            <Heart size={38} fill="currentColor" strokeWidth={1.8} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/rewards") {
    return {
      key: "rewards",
      label: "Unlocking Smart Coins & Vault…",
      footnote: "Checking redeemable coins & pending vault balance",
      accentColor: "#d97706",
      accentSoft: "rgb(217 119 6 / 14%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-rewards" aria-hidden="true">
          <span className="route-rewards-halo" />
          <span className="route-rewards-spark route-rewards-spark-1">✦</span>
          <span className="route-rewards-spark route-rewards-spark-2">✦</span>
          <div className="route-loader-badge route-rewards-flip">
            <Coins size={40} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/addresses") {
    return {
      key: "addresses",
      label: "Pinning delivery locations…",
      footnote: "Loading saved addresses & express coverage",
      accentColor: "#0d9488",
      accentSoft: "rgb(13 148 136 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-addresses" aria-hidden="true">
          <span className="route-radar-wave route-radar-wave-1" />
          <span className="route-radar-wave route-radar-wave-2" />
          <div className="route-loader-badge route-pin-drop">
            <MapPin size={38} strokeWidth={2} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/notifications") {
    return {
      key: "notifications",
      label: "Checking store updates…",
      footnote: "Loading your order alerts & rewards",
      accentColor: "#7c3aed",
      accentSoft: "rgb(124 58 237 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-notifications" aria-hidden="true">
          <span className="route-bell-arc route-bell-arc-left" />
          <span className="route-bell-arc route-bell-arc-right" />
          <div className="route-loader-badge route-bell-swing">
            <Bell size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/account") {
    return {
      key: "account",
      label: "Opening your account…",
      footnote: "Syncing orders, coins & saved details",
      accentColor: "#005f3f",
      accentSoft: "rgb(0 95 63 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-account" aria-hidden="true">
          <span className="route-account-orbit-outer" />
          <span className="route-account-orbit-inner" />
          <div className="route-loader-badge">
            <UserCheck size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/profile") {
    return {
      key: "profile",
      label: "Loading your profile…",
      footnote: "Preparing personal & phone verification details",
      accentColor: "#2563eb",
      accentSoft: "rgb(37 99 235 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-profile" aria-hidden="true">
          <span className="route-profile-sweep" />
          <div className="route-loader-badge">
            <User size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/vip") {
    return {
      key: "vip",
      label: "Polishing VIP benefits…",
      footnote: "Checking member perks & 2X Smart Coins",
      accentColor: "#b45309",
      accentSoft: "rgb(180 83 9 / 14%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-vip" aria-hidden="true">
          <span className="route-vip-rays" />
          <span className="route-vip-coin route-vip-coin-one">
            <Coins size={16} strokeWidth={2} />
          </span>
          <span className="route-vip-coin route-vip-coin-two">
            <Coins size={13} strokeWidth={2} />
          </span>
          <div className="route-loader-badge route-vip-float">
            <Crown size={40} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/refer") {
    return {
      key: "refer",
      label: "Opening Refer & Earn…",
      footnote: "Loading your invite code & referral bonuses",
      accentColor: "#db2777",
      accentSoft: "rgb(219 39 119 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-refer" aria-hidden="true">
          <span className="route-refer-pop route-refer-pop-1" />
          <span className="route-refer-pop route-refer-pop-2" />
          <span className="route-refer-pop route-refer-pop-3" />
          <div className="route-loader-badge route-gift-wiggle">
            <Gift size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/help") {
    return {
      key: "help",
      label: "Connecting help center…",
      footnote: "Loading FAQs & order support",
      accentColor: "#0891b2",
      accentSoft: "rgb(8 145 178 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-help" aria-hidden="true">
          <div className="route-help-dots">
            <span />
            <span />
            <span />
          </div>
          <div className="route-loader-badge route-help-bob">
            <Headphones size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/settings") {
    return {
      key: "settings",
      label: "Loading settings…",
      footnote: "Preparing communication & privacy controls",
      accentColor: "#475569",
      accentSoft: "rgb(71 85 105 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-settings" aria-hidden="true">
          <span className="route-gear-mini">
            <Settings size={22} strokeWidth={2} />
          </span>
          <div className="route-loader-badge route-gear-main">
            <Settings size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/policies") {
    return {
      key: "policies",
      label: "Opening store policies…",
      footnote: "Loading privacy, shipping & return terms",
      accentColor: "#4f46e5",
      accentSoft: "rgb(79 70 229 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-policies" aria-hidden="true">
          <span className="route-policy-line route-policy-line-1" />
          <span className="route-policy-line route-policy-line-2" />
          <div className="route-loader-badge">
            <FileText size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  if (path === "/login" || path === "/sign-up" || path === "/reset-password") {
    return {
      key: "auth",
      label:
        path === "/sign-up"
          ? "Preparing registration…"
          : path === "/reset-password"
            ? "Loading password reset…"
            : "Preparing sign in…",
      footnote: "Securing your account access",
      accentColor: "#059669",
      accentSoft: "rgb(5 150 105 / 12%)",
      renderScene: () => (
        <div className="route-loader-stage route-anim-auth" aria-hidden="true">
          <span className="route-auth-ring" />
          <div className="route-loader-badge route-auth-turn">
            <KeyRound size={38} strokeWidth={1.9} />
          </div>
        </div>
      ),
    };
  }

  // Default / Home route keeps the illustrated Sriman Grocery Bag Packing scene.
  return {
    key: "home",
    label: "Getting your store ready…",
    footnote: "We care for you kitchen..",
    accentColor: "#005f3f",
    accentSoft: "rgb(0 95 63 / 12%)",
  };
}
