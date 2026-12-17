import { useEffect, useSyncExternalStore } from "react";

/** Delay in milliseconds before hidden mobile navigation bars reappear after scrolling stops. */
export const MOBILE_SCROLL_SHOW_DELAY_MS = 1000;
const TOP_VISIBLE_THRESHOLD_PX = 16;
const HIDE_START_THRESHOLD_PX = 48;
const SCROLLED_PAST_TOP_THRESHOLD_PX = 40;
const MIN_VERTICAL_DELTA_PX = 8;

type ScrollPosition = {
  top: number;
  accumulatedDelta: number;
};

type StoreListener = () => void;

const listeners = new Set<StoreListener>();
const pauseLocks = new Set<symbol>();
let lastScrollTopByTarget = new WeakMap<object, ScrollPosition>();
let isScrollHiddenState = false;
let isScrollDirectionHiddenState = false;
let isScrollTopEndHiddenState = false;
let isScrolledPastTopState = false;
let idleShowTimer: number | null = null;
let attachedListener = false;

export const OPEN_MOBILE_SEARCH_EVENT = "store:open-mobile-search";
export const CLOSE_MOBILE_SEARCH_EVENT = "store:close-mobile-search";
export const MOBILE_SEARCH_STATE_EVENT = "store:mobile-search-state";

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function clearIdleShowTimer(): void {
  if (idleShowTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(idleShowTimer);
    idleShowTimer = null;
  }
}

function setScrollHidden(next: boolean): void {
  if (isScrollHiddenState === next) return;
  isScrollHiddenState = next;
  notifyListeners();
}

function setScrollDirectionHidden(next: boolean): void {
  if (isScrollDirectionHiddenState === next) return;
  isScrollDirectionHiddenState = next;
  notifyListeners();
}

function setScrollTopEndHidden(next: boolean): void {
  if (isScrollTopEndHiddenState === next) return;
  isScrollTopEndHiddenState = next;
  notifyListeners();
}

function setScrolledPastTop(next: boolean): void {
  if (isScrolledPastTopState === next) return;
  isScrolledPastTopState = next;
  notifyListeners();
}

/** Shows mobile chrome immediately without forgetting whether the page is scrolled past the top. */
export function showMobileScrollChrome(): void {
  clearIdleShowTimer();
  const changed =
    isScrollHiddenState || isScrollDirectionHiddenState || isScrollTopEndHiddenState;
  isScrollHiddenState = false;
  isScrollDirectionHiddenState = false;
  isScrollTopEndHiddenState = false;
  if (changed) notifyListeners();
}

/** Shows mobile chrome immediately and resets scroll-tracking state (e.g. on route change or tests). */
export function resetMobileScrollHide(): void {
  clearIdleShowTimer();
  lastScrollTopByTarget = new WeakMap<object, ScrollPosition>();
  const changed =
    isScrollHiddenState ||
    isScrollDirectionHiddenState ||
    isScrollTopEndHiddenState ||
    isScrolledPastTopState;
  isScrollHiddenState = false;
  isScrollDirectionHiddenState = false;
  isScrollTopEndHiddenState = false;
  isScrolledPastTopState = false;
  if (changed) notifyListeners();
}

function handleDocumentScroll(event: Event): void {
  if (typeof window === "undefined" || pauseLocks.size > 0) return;

  const target = event.target;
  let targetKey: object;
  let currentTop: number;

  if (
    target === null ||
    target === window ||
    target === document ||
    target === document.documentElement ||
    target === document.body
  ) {
    targetKey = document;
    currentTop = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
  } else if (target instanceof HTMLElement) {
    if (target.closest('[role="dialog"], [role="listbox"], aside')) {
      return;
    }
    // Ignore horizontal-only carousels and non-vertically-scrollable containers.
    if (target.scrollHeight <= target.clientHeight + MIN_VERTICAL_DELTA_PX) {
      return;
    }
    targetKey = target;
    currentTop = Math.max(0, target.scrollTop);
  } else {
    return;
  }

  const previousPosition = lastScrollTopByTarget.get(targetKey) ?? {
    top: 0,
    accumulatedDelta: 0,
  };

  if (currentTop <= TOP_VISIBLE_THRESHOLD_PX) {
    lastScrollTopByTarget.set(targetKey, { top: currentTop, accumulatedDelta: 0 });
    clearIdleShowTimer();
    if (targetKey === document) {
      setScrolledPastTop(false);
    }
    setScrollHidden(false);
    setScrollDirectionHidden(false);
    setScrollTopEndHidden(false);
    return;
  }

  if (targetKey === document && currentTop > SCROLLED_PAST_TOP_THRESHOLD_PX) {
    setScrolledPastTop(true);
  }

  const delta = currentTop - previousPosition.top;
  if (delta === 0) return;

  const accumulatedDelta =
    Math.sign(delta) === Math.sign(previousPosition.accumulatedDelta)
      ? previousPosition.accumulatedDelta + delta
      : delta;
  lastScrollTopByTarget.set(targetKey, { top: currentTop, accumulatedDelta });

  if (
    currentTop > HIDE_START_THRESHOLD_PX &&
    (isScrollHiddenState || isScrollDirectionHiddenState || isScrollTopEndHiddenState)
  ) {
    clearIdleShowTimer();
    idleShowTimer = window.setTimeout(() => {
      idleShowTimer = null;
      setScrollHidden(false);
    }, MOBILE_SCROLL_SHOW_DELAY_MS);
  }

  if (Math.abs(accumulatedDelta) < MIN_VERTICAL_DELTA_PX) return;

  if (currentTop <= HIDE_START_THRESHOLD_PX) {
    return;
  }

  setScrollDirectionHidden(accumulatedDelta > 0);
  if (accumulatedDelta > 0) {
    setScrollTopEndHidden(true);
  }
  setScrollHidden(true);
  clearIdleShowTimer();
  idleShowTimer = window.setTimeout(() => {
    idleShowTimer = null;
    setScrollHidden(false);
  }, MOBILE_SCROLL_SHOW_DELAY_MS);
}

function subscribe(listener: StoreListener): () => void {
  listeners.add(listener);
  if (typeof document !== "undefined" && !attachedListener) {
    document.addEventListener("scroll", handleDocumentScroll, { capture: true, passive: true });
    attachedListener = true;
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (typeof document !== "undefined" && attachedListener) {
        document.removeEventListener("scroll", handleDocumentScroll, { capture: true });
        attachedListener = false;
      }
      resetMobileScrollHide();
    }
  };
}

function getSnapshot(): boolean {
  return isScrollHiddenState;
}

function getDirectionSnapshot(): boolean {
  return isScrollDirectionHiddenState;
}

function getTopEndSnapshot(): boolean {
  return isScrollTopEndHiddenState;
}

function getServerSnapshot(): boolean {
  return false;
}

const MOBILE_SCROLL_HIDE_ROUTES = new Set([
  "/",
  "/shop",
  "/product",
  "/wishlist",
  "/orders",
  "/notifications",
  "/rewards",
  "/refer",
  "/policies",
  "/help",
]);

/** Returns true on browsing and long-content pages where mobile bars auto-hide while scrolling. */
export function shouldEnableMobileScrollHide(pathname: string): boolean {
  return MOBILE_SCROLL_HIDE_ROUTES.has(pathname);
}

function getScrolledPastTopSnapshot(): boolean {
  return isScrolledPastTopState;
}

/** Returns true once the active viewport or product list has vertically scrolled past the inline search bar. */
export function useMobileScrolledPastTop(): boolean {
  return useSyncExternalStore(subscribe, getScrolledPastTopSnapshot, getServerSnapshot);
}

/**
 * Tracks whether mobile top/bottom navigation chrome should temporarily hide
 * while vertically scrolling and automatically reappear after idle pause.
 */
export function useMobileScrollHide(options?: {
  resetKey?: string;
  enabled?: boolean;
  paused?: boolean;
  mode?: "idle" | "scroll-up" | "top-end";
}): boolean {
  const mode = options?.mode ?? "idle";
  const isHidden = useSyncExternalStore(
    subscribe,
    mode === "scroll-up"
      ? getDirectionSnapshot
      : mode === "top-end"
        ? getTopEndSnapshot
        : getSnapshot,
    getServerSnapshot,
  );
  const resetKey = options?.resetKey;
  const enabled = options?.enabled ?? true;
  const paused = Boolean(options?.paused);

  useEffect(() => {
    if (resetKey !== undefined) {
      resetMobileScrollHide();
    }
  }, [resetKey]);

  useEffect(() => {
    if (!enabled || !paused) return;
    const token = Symbol("mobile-scroll-pause");
    pauseLocks.add(token);
    showMobileScrollChrome();
    return () => {
      pauseLocks.delete(token);
    };
  }, [enabled, paused]);

  return !enabled || paused ? false : isHidden;
}
