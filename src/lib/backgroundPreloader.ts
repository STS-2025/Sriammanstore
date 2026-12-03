import type { AnyRouter } from "@tanstack/react-router";
import { productService } from "../services/productService";

const BACKGROUND_ROUTE_TARGETS = [
  "/shop",
  "/product",
  "/cart",
  "/wishlist",
  "/orders",
  "/account",
  "/notifications",
] as const;

let warmupStarted = false;
let warmupCompleted = false;

export function resetBackgroundWarmupForTest(): void {
  warmupStarted = false;
  warmupCompleted = false;
}

function prewarmTopProductImages(maxImages = 6): void {
  if (typeof Image === "undefined") return;
  const cachedProducts = productService.getCachedProductsSnapshot?.();
  if (!cachedProducts || cachedProducts.length === 0) return;

  const seenUrls = new Set<string>();
  for (const product of cachedProducts) {
    if (!product.isActive) continue;
    const url = product.imageUrl || product.images?.[0];
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    if (seenUrls.size >= maxImages) break;
  }
}

export async function runBackgroundWarmup(
  router: AnyRouter,
  activePathname: string,
): Promise<void> {
  if (warmupStarted) return;
  warmupStarted = true;

  try {
    await Promise.allSettled([
      productService.getHomepageCategories(),
      productService.getCategories(),
      productService.getProducts(),
      productService.getBanners(),
      productService.getAnnouncements(),
    ]);

    prewarmTopProductImages(6);

    const targets = BACKGROUND_ROUTE_TARGETS.filter((path) => path !== activePathname);
    await Promise.allSettled(
      targets.map((to) =>
        router.preloadRoute({ to } as Parameters<AnyRouter["preloadRoute"]>[0]),
      ),
    );
  } finally {
    warmupCompleted = true;
  }
}

export function isBackgroundWarmupCompleted(): boolean {
  return warmupCompleted;
}

/**
 * Schedules background route + catalog preloading strictly after the active page
 * finishes its initial render and the browser enters idle time.
 */
export function scheduleBackgroundWarmup(
  router: AnyRouter,
  activePathname: string,
  onReady?: () => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  let cancelled = false;
  let idleHandle: number | null = null;
  let timerHandle: number | null = null;

  const execute = async () => {
    if (cancelled) return;
    await runBackgroundWarmup(router, activePathname);
    if (!cancelled) {
      onReady?.();
    }
  };

  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (typeof w.requestIdleCallback === "function") {
    idleHandle = w.requestIdleCallback(() => {
      void execute();
    }, { timeout: 1500 });
  } else {
    timerHandle = window.setTimeout(() => {
      void execute();
    }, 350);
  }

  return () => {
    cancelled = true;
    if (idleHandle !== null && typeof w.cancelIdleCallback === "function") {
      w.cancelIdleCallback(idleHandle);
    }
    if (timerHandle !== null) {
      window.clearTimeout(timerHandle);
    }
  };
}
