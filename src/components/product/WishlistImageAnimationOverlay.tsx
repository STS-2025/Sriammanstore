import { useEffect, useRef } from "react";
import type { AnimationItem } from "lottie-web";
import wishlistAnimationData from "../../assests/lottie/wishlist-animation.json";

let lottieLoaderPromise: Promise<typeof import("lottie-web/build/player/lottie_light")> | null = null;

/**
 * Preloads the lightweight SVG Lottie player on user intent so the animation
 * starts immediately once the product is added to a wishlist collection.
 */
export function preloadWishlistLottie(): void {
  if (typeof window === "undefined") return;
  if (!lottieLoaderPromise) {
    lottieLoaderPromise = import("lottie-web/build/player/lottie_light");
  }
}

interface WishlistImageAnimationOverlayProps {
  active: boolean;
  compact?: boolean;
  className?: string;
}

export const WISHLIST_IMAGE_ANIMATION_DURATION_MS = 2100;

export function WishlistImageAnimationOverlay({
  active,
  compact = false,
  className = "",
}: WishlistImageAnimationOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active || typeof window === "undefined") return undefined;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return undefined;

    const container = containerRef.current;
    if (!container) return undefined;

    let cancelled = false;
    let animation: AnimationItem | null = null;

    if (!lottieLoaderPromise) {
      lottieLoaderPromise = import("lottie-web/build/player/lottie_light");
    }

    void lottieLoaderPromise
      .then((mod) => {
        if (cancelled || !containerRef.current) return;
        const lottie = mod.default;
        if (!lottie || typeof lottie.loadAnimation !== "function") return;
        try {
          animation = lottie.loadAnimation({
            container: containerRef.current,
            renderer: "svg",
            loop: false,
            autoplay: true,
            animationData: wishlistAnimationData,
            rendererSettings: {
              preserveAspectRatio: "xMidYMid meet",
            },
          });
        } catch {
          // Graceful no-op in headless/minimal DOM environments
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      try {
        animation?.destroy();
      } catch {
        // Ignore cleanup errors if SVG node was detached
      }
    };
  }, [active]);

  if (!active) return null;

  return (
    <div
      data-testid="wishlist-image-lottie-overlay"
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-[15] flex items-center justify-center bg-transparent animate-in fade-in duration-150 ${className}`}
    >
      <div
        ref={containerRef}
        data-testid="wishlist-image-lottie-stage"
        className={
          compact
            ? "h-12 w-12 drop-shadow-sm"
            : "h-3/4 w-3/4 max-h-40 max-w-40 drop-shadow-md"
        }
      />
    </div>
  );
}
