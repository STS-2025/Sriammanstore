import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";

/** Three-second summary, 1.9-second cart glide, and a brief settle before collapse. */
export const VIEW_CART_ACTIVE_DURATION_MS = 5100;
export const VIEW_CART_COLLAPSE_ANIMATION_MS = 600;
export const CART_OVERLAY_ACTIVATE_EVENT = "store:view-cart-overlay-activate";
const CART_ADD_ANIMATION_EVENT_NAME = "store:add-to-cart-animation";

type OverlayState = {
  /** `null` = initial unset, `number > 0` = timestamp until active, `0` = collapsed into Cart icon. */
  activeUntil: number | null;
  lastCartCount: number;
};

let overlayState: OverlayState = {
  activeUntil: null,
  lastCartCount: 0,
};

const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const SERVER_OVERLAY_SNAPSHOT: OverlayState = {
  activeUntil: null,
  lastCartCount: 0,
};

function getSnapshot(): OverlayState {
  return overlayState;
}

function getServerSnapshot(): OverlayState {
  return SERVER_OVERLAY_SNAPSHOT;
}

/** Activates (or extends) the View Cart bar through its summary, glide, and collapse sequence. */
export function activateMobileViewCartOverlay(): void {
  overlayState = {
    ...overlayState,
    activeUntil: Date.now() + VIEW_CART_ACTIVE_DURATION_MS,
  };
  notifyListeners();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CART_OVERLAY_ACTIVATE_EVENT));
  }
}

/** Resets overlay state cleanly (primarily for tests). */
export function resetMobileViewCartOverlay(): void {
  overlayState = {
    activeUntil: null,
    lastCartCount: 0,
  };
  notifyListeners();
}

function runShrinkIntoCartAnimation(
  barEl: HTMLElement | null,
  cartIconEl: HTMLElement | null,
  onComplete: () => void,
): () => void {
  let finished = false;
  const finishOnce = () => {
    if (finished) return;
    finished = true;
    onComplete();
  };

  if (typeof window === "undefined" || !barEl) {
    finishOnce();
    return () => {};
  }

  const barRect = barEl.getBoundingClientRect();
  const cartRect = cartIconEl?.getBoundingClientRect();
  const canAnimateWithWaapi =
    typeof barEl.animate === "function" &&
    barRect.width > 0 &&
    barRect.height > 0 &&
    Boolean(cartRect && cartRect.width > 0 && cartRect.height > 0);

  let fallbackTimer: number | undefined;
  let barAnimation: Animation | undefined;
  let iconAnimation: Animation | undefined;

  if (canAnimateWithWaapi && cartRect) {
    const dx = cartRect.left + cartRect.width / 2 - (barRect.left + barRect.width / 2);
    const dy = cartRect.top + cartRect.height / 2 - (barRect.top + barRect.height / 2);

    barAnimation = barEl.animate(
      [
        {
          transform: "translate3d(0, 0, 0) scale(1, 1)",
          opacity: 1,
          borderRadius: "16px",
          offset: 0,
        },
        {
          transform: `translate3d(${dx * 0.18}px, ${dy * 0.18 - 6}px, 0) scale(0.42, 0.85)`,
          opacity: 0.96,
          borderRadius: "9999px",
          offset: 0.35,
        },
        {
          transform: `translate3d(${dx * 0.82}px, ${dy * 0.82}px, 0) scale(0.18, 0.45)`,
          opacity: 0.82,
          borderRadius: "9999px",
          offset: 0.78,
        },
        {
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.06, 0.16)`,
          opacity: 0,
          borderRadius: "9999px",
          offset: 1,
        },
      ],
      {
        duration: VIEW_CART_COLLAPSE_ANIMATION_MS,
        easing: "cubic-bezier(0.32, 0, 0.25, 1)",
        fill: "forwards",
      },
    );

    if (cartIconEl && typeof cartIconEl.animate === "function") {
      iconAnimation = cartIconEl.animate(
        [
          { transform: "scale(1)", offset: 0 },
          { transform: "scale(1)", offset: 0.65 },
          { transform: "scale(1.26) rotate(-8deg)", offset: 0.82 },
          { transform: "scale(0.95) rotate(4deg)", offset: 0.92 },
          { transform: "scale(1) rotate(0deg)", offset: 1 },
        ],
        {
          duration: VIEW_CART_COLLAPSE_ANIMATION_MS + 120,
          easing: "ease-out",
        },
      );
    }

    void barAnimation.finished.catch(() => undefined).finally(finishOnce);
  }

  fallbackTimer = window.setTimeout(finishOnce, VIEW_CART_COLLAPSE_ANIMATION_MS + 60);

  return () => {
    finished = true;
    window.clearTimeout(fallbackTimer);
    barAnimation?.cancel();
    iconAnimation?.cancel();
  };
}

/**
 * Controls the active lifecycle of the mobile View Cart overlay bar,
 * shrinking and animating it into the BottomNav Cart icon when its timer expires.
 */
export function useMobileViewCartOverlay(options: {
  cartCount: number;
  isNavHidden: boolean;
  isSuppressed: boolean;
  barRef: RefObject<HTMLElement | null>;
  cartIconRef: RefObject<HTMLElement | null>;
}): {
  isOverlayVisible: boolean;
  isCollapsingIntoCart: boolean;
} {
  const { cartCount, isNavHidden, isSuppressed, barRef, cartIconRef } = options;
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [isCollapsingIntoCart, setIsCollapsingIntoCart] = useState(false);
  const isAnimatingRef = useRef(false);

  // Sync cart count transitions and cart-add activation events.
  useEffect(() => {
    if (cartCount <= 0) {
      if (overlayState.activeUntil !== null || overlayState.lastCartCount !== 0) {
        overlayState = { activeUntil: null, lastCartCount: 0 };
        notifyListeners();
      }
      isAnimatingRef.current = false;
      setIsCollapsingIntoCart(false);
      return;
    }

    if (cartCount > overlayState.lastCartCount || overlayState.activeUntil === null) {
      overlayState = {
        activeUntil: Date.now() + VIEW_CART_ACTIVE_DURATION_MS,
        lastCartCount: cartCount,
      };
      isAnimatingRef.current = false;
      setIsCollapsingIntoCart(false);
      notifyListeners();
      return;
    }

    if (cartCount !== overlayState.lastCartCount) {
      overlayState = { ...overlayState, lastCartCount: cartCount };
      notifyListeners();
    }
  }, [cartCount]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleActivate = () => {
      if (cartCount <= 0) return;
      isAnimatingRef.current = false;
      setIsCollapsingIntoCart(false);
      overlayState = {
        activeUntil: Date.now() + VIEW_CART_ACTIVE_DURATION_MS,
        lastCartCount: Math.max(cartCount, overlayState.lastCartCount),
      };
      notifyListeners();
    };

    window.addEventListener(CART_ADD_ANIMATION_EVENT_NAME, handleActivate);
    window.addEventListener(CART_OVERLAY_ACTIVATE_EVENT, handleActivate);
    return () => {
      window.removeEventListener(CART_ADD_ANIMATION_EVENT_NAME, handleActivate);
      window.removeEventListener(CART_OVERLAY_ACTIVATE_EVENT, handleActivate);
    };
  }, [cartCount]);

  // Trigger the icon slide and bar collapse after the active period.
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      cartCount <= 0 ||
      isSuppressed ||
      isNavHidden ||
      isCollapsingIntoCart
    ) {
      return;
    }

    const activeUntil = snapshot.activeUntil;
    if (activeUntil === null || activeUntil <= 0) return;

    const remainingMs = Math.max(0, activeUntil - Date.now());
    const timer = window.setTimeout(() => {
      if (isAnimatingRef.current) return;
      isAnimatingRef.current = true;
      setIsCollapsingIntoCart(true);
    }, remainingMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [cartCount, isSuppressed, isNavHidden, isCollapsingIntoCart, snapshot.activeUntil]);

  // Execute animation while `isCollapsingIntoCart` is true, then finalize collapse.
  useEffect(() => {
    if (!isCollapsingIntoCart) return;
    return runShrinkIntoCartAnimation(
      barRef.current,
      cartIconRef.current,
      () => {
        isAnimatingRef.current = false;
        setIsCollapsingIntoCart(false);
        overlayState = {
          ...overlayState,
          activeUntil: 0,
        };
        notifyListeners();
      },
    );
  }, [isCollapsingIntoCart, barRef, cartIconRef]);

  const isActive =
    cartCount > 0 &&
    !isSuppressed &&
    ((snapshot.activeUntil !== null && snapshot.activeUntil > 0) || isCollapsingIntoCart);

  return {
    isOverlayVisible: isActive,
    isCollapsingIntoCart,
  };
}
