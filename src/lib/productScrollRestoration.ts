export interface ShopReturnState {
  selectedCategories: string[];
  selectedSubcategories: string[];
  sortOption: "popular" | "rating" | "price_asc" | "price_desc" | "discount" | "newest" | "oldest";
  onlyDeals: boolean;
  searchQuery: string;
  selectedBrands: string[];
  selectedPackSizes: string[];
  inStockOnly: boolean;
  minRating: number;
  minDiscount: number;
  customPriceRange: { min: number; max: number } | null;
  activeRailItem: string;
  isAllItemsView: boolean;
  isOfferZoneSelected: boolean;
  isMobileRailCollapsed: boolean;
}

export interface HomeReturnState {
  showAllCategories: boolean;
}

export interface ProductReturnTarget {
  routeKey: string;
  historyKey?: string;
  productId: string;
  windowScrollY: number;
  containerScrollTop?: number;
  shopState?: ShopReturnState;
  homeState?: HomeReturnState;
  savedAt: number;
}

export type CapturedRouteExtraState = Partial<
  Pick<ProductReturnTarget, "containerScrollTop" | "shopState" | "homeState">
>;

type RouteStateCapturer = () => CapturedRouteExtraState;

const STORAGE_KEY = "sriman_product_return_targets_v1";
const TARGET_MAX_AGE_MS = 30 * 60 * 1000;

const routeCapturers = new Map<string, RouteStateCapturer>();
const memoryFallbackStore = new Map<string, ProductReturnTarget>();

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

export function getCurrentRouteKey(): string {
  if (!isBrowser()) return "/";
  return `${window.location.pathname}${window.location.search}`;
}

export function getCurrentHistoryKey(): string | undefined {
  if (!isBrowser()) return undefined;
  const state = window.history.state as { __TSR_key?: unknown; __TSR_index?: unknown } | null;
  if (!state) return undefined;
  if (typeof state.__TSR_key === "string" && state.__TSR_key) {
    return state.__TSR_key;
  }
  if (typeof state.__TSR_index === "number") {
    return String(state.__TSR_index);
  }
  return undefined;
}

function readStoredTargets(): Record<string, ProductReturnTarget> {
  if (!isBrowser()) return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return Object.fromEntries(memoryFallbackStore.entries());
    const parsed = JSON.parse(raw) as Record<string, ProductReturnTarget>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return Object.fromEntries(memoryFallbackStore.entries());
  }
}

function writeStoredTargets(targets: Record<string, ProductReturnTarget>): void {
  if (!isBrowser()) return;
  memoryFallbackStore.clear();
  for (const [key, value] of Object.entries(targets)) {
    memoryFallbackStore.set(key, value);
  }
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(targets));
  } catch {
    // Ignore sessionStorage quota or privacy mode errors; memory fallback remains active.
  }
}

/** Registers a route-level state capturer for the currently mounted catalog page. */
export function registerRouteStateCapturer(
  pathname: string,
  capturer: RouteStateCapturer,
): () => void {
  routeCapturers.set(pathname, capturer);
  return () => {
    if (routeCapturers.get(pathname) === capturer) {
      routeCapturers.delete(pathname);
    }
  };
}

/**
 * Captures the clicked product ID and current scroll/filter context before
 * navigating from Home ("/") or Shop ("/shop") to a product details page.
 */
export function saveProductReturnTarget(productId: string): void {
  if (!isBrowser() || !productId) return;
  const { pathname } = window.location;
  if (pathname !== "/" && pathname !== "/shop") return;

  const routeKey = getCurrentRouteKey();
  const historyKey = getCurrentHistoryKey();
  const extraState = routeCapturers.get(pathname)?.() ?? {};
  const entry: ProductReturnTarget = {
    routeKey,
    productId,
    windowScrollY: window.scrollY || 0,
    savedAt: Date.now(),
    ...(historyKey !== undefined ? { historyKey } : {}),
    ...extraState,
  };

  const existing = readStoredTargets();
  existing[routeKey] = entry;
  writeStoredTargets(existing);
}

function isMatchingReturnTarget(
  entry: ProductReturnTarget | undefined,
  currentRouteKey: string,
  currentHistoryKey: string | undefined,
): entry is ProductReturnTarget {
  if (!entry || entry.routeKey !== currentRouteKey) return false;
  if (Date.now() - entry.savedAt > TARGET_MAX_AGE_MS) return false;
  if (entry.historyKey !== undefined && currentHistoryKey !== undefined) {
    return entry.historyKey === currentHistoryKey;
  }
  if (entry.historyKey !== undefined && currentHistoryKey === undefined) {
    return false;
  }
  return true;
}

/** Reads the matching return target for the active route without consuming it. */
export function peekProductReturnTarget(): ProductReturnTarget | null {
  if (!isBrowser()) return null;
  const routeKey = getCurrentRouteKey();
  const historyKey = getCurrentHistoryKey();
  const stored = readStoredTargets();
  const entry = stored[routeKey];
  if (!isMatchingReturnTarget(entry, routeKey, historyKey)) {
    return null;
  }
  return entry;
}

/** Reads and removes the matching return target once scroll restoration is ready. */
export function consumeProductReturnTarget(): ProductReturnTarget | null {
  if (!isBrowser()) return null;
  const routeKey = getCurrentRouteKey();
  const historyKey = getCurrentHistoryKey();
  const stored = readStoredTargets();
  const entry = stored[routeKey];
  const matched = isMatchingReturnTarget(entry, routeKey, historyKey);
  if (entry) {
    delete stored[routeKey];
    writeStoredTargets(stored);
  }
  return matched ? entry : null;
}

/** Finds the visible rendered DOM node matching the saved product ID. */
export function findVisibleProductElement(productId: string): HTMLElement | null {
  if (!isBrowser() || !productId) return null;
  const escapedId =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(productId)
      : productId.replace(/["\\]/g, "\\$&");
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-product-id="${escapedId}"]`),
  );
  if (candidates.length === 0) return null;

  const visible = candidates.find((el) => {
    if (typeof el.getClientRects === "function" && el.getClientRects().length > 0) {
      return true;
    }
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    return el.offsetParent !== null;
  });

  return visible ?? candidates[0] ?? null;
}

/** Scrolls cleanly back to the clicked product card (or falls back to saved offsets). */
export function scrollToRestoredProduct(
  target: ProductReturnTarget,
  options?: {
    container?: HTMLElement | null;
    behavior?: ScrollBehavior;
  },
): boolean {
  if (!isBrowser()) return false;
  const behavior = options?.behavior ?? "smooth";
  const productElement = findVisibleProductElement(target.productId);
  if (productElement) {
    if (typeof productElement.scrollIntoView === "function") {
      productElement.scrollIntoView({
        behavior,
        block: "center",
        inline: "center",
      });
      return true;
    }
  }

  if (
    options?.container &&
    typeof target.containerScrollTop === "number" &&
    typeof options.container.scrollTo === "function"
  ) {
    options.container.scrollTo({ top: target.containerScrollTop, behavior });
    return true;
  }

  if (typeof window.scrollTo === "function") {
    window.scrollTo({ top: target.windowScrollY, behavior });
    return true;
  }

  return false;
}
