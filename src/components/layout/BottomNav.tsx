import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ShoppingCart } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { CART_ADD_ANIMATION_EVENT, useCartFlyAnimation } from "../../hooks/useCartFlyAnimation";
import {
  OPEN_MOBILE_SEARCH_EVENT,
  CLOSE_MOBILE_SEARCH_EVENT,
  MOBILE_SEARCH_STATE_EVENT,
  showMobileScrollChrome,
  useMobileScrolledPastTop,
  useMobileScrollHide,
} from "../../hooks/useMobileScrollHide";
import { useMobileViewCartOverlay } from "../../hooks/useMobileViewCartOverlay";

export function BottomNav({ hideOnDesktop = false }: { hideOnDesktop?: boolean } = {}) {
  const { cartCount, cartSubtotal } = useCart();
  const mobileCartTargetRef = useRef<HTMLSpanElement>(null);
  const viewCartIconRef = useRef<HTMLSpanElement>(null);
  const viewCartActionRef = useRef<HTMLDivElement>(null);
  const viewCartBarRef = useRef<HTMLAnchorElement>(null);
  const viewCartSlideAnimationRef = useRef<Animation | null>(null);
  const showMobileCartAdded = useCartFlyAnimation(mobileCartTargetRef, "all");
  const routerState = useRouterState();
  const currentPath = routerState.location.pathname;
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const isMobileScrollDirectionHidden = useMobileScrollHide({
    resetKey: currentPath,
    paused: isMobileSearchOpen,
    mode: "scroll-up",
  });
  const [showCartSummary, setShowCartSummary] = useState(true);
  const [isViewCartIconSliding, setIsViewCartIconSliding] = useState(false);
  const navigate = useNavigate();
  const isMobileScrolledPastTop = useMobileScrolledPastTop();
  const isOverlaySuppressed = currentPath.includes("/cart") || currentPath.includes("/checkout");
  const { isOverlayVisible, isCollapsingIntoCart } = useMobileViewCartOverlay({
    cartCount,
    isNavHidden: false,
    isSuppressed: isOverlaySuppressed,
    barRef: viewCartBarRef,
    cartIconRef: mobileCartTargetRef,
  });

  useEffect(() => {
    setIsMobileSearchOpen(false);
  }, [currentPath]);

  useEffect(() => {
    const handleSearchState = (event: Event) => {
      const searchEvent = event as CustomEvent<boolean>;
      setIsMobileSearchOpen(searchEvent.detail);
    };
    window.addEventListener(MOBILE_SEARCH_STATE_EVENT, handleSearchState);
    return () => window.removeEventListener(MOBILE_SEARCH_STATE_EVENT, handleSearchState);
  }, []);

  useEffect(() => {
    let summaryTimer: number | undefined;
    const mediaQuery = window.matchMedia("(max-width: 767px)");
    const handleCartAdd = () => {
      if (!mediaQuery.matches) return;
      window.clearTimeout(summaryTimer);
      viewCartSlideAnimationRef.current?.cancel();
      viewCartSlideAnimationRef.current = null;
      setShowCartSummary(true);
      setIsViewCartIconSliding(false);
      summaryTimer = window.setTimeout(() => {
        setShowCartSummary(false);
        setIsViewCartIconSliding(true);
      }, 3000);
    };

    window.addEventListener(CART_ADD_ANIMATION_EVENT, handleCartAdd);
    return () => {
      window.removeEventListener(CART_ADD_ANIMATION_EVENT, handleCartAdd);
      window.clearTimeout(summaryTimer);
    };
  }, []);

  useEffect(() => {
    if (!isViewCartIconSliding || !isOverlayVisible) return;
    const icon = viewCartIconRef.current;
    const action = viewCartActionRef.current;
    if (!icon || !action || typeof icon.animate !== "function") return;

    const animationFrame = window.requestAnimationFrame(() => {
      const iconRect = icon.getBoundingClientRect();
      const actionRect = action.getBoundingClientRect();
      if (!iconRect.width || !actionRect.width) return;
      const slideX = Math.max(0, actionRect.left - iconRect.right - 8);
      viewCartSlideAnimationRef.current = icon.animate(
        [
          { transform: "translateX(0) scale(1)" },
          { transform: `translateX(${slideX}px) scale(1.08)`, offset: 0.82 },
          { transform: `translateX(${slideX}px) scale(1)` },
        ],
        { duration: 1900, easing: "cubic-bezier(.16,1,.3,1)", fill: "forwards" },
      );
    });

    return () => {
      window.cancelAnimationFrame(animationFrame);
      viewCartSlideAnimationRef.current?.cancel();
      viewCartSlideAnimationRef.current = null;
    };
  }, [isViewCartIconSliding, isOverlayVisible]);

  const isActive = (path: string) => {
    if (path === "/" && currentPath === "/") return true;
    if (path !== "/" && currentPath.startsWith(path)) return true;
    return false;
  };

  const handleSearchClick = () => {
    showMobileScrollChrome();

    if (isMobileSearchOpen) {
      setIsMobileSearchOpen(false);
      window.dispatchEvent(new CustomEvent(CLOSE_MOBILE_SEARCH_EVENT));
      const activeInput = document.activeElement;
      if (activeInput instanceof HTMLInputElement) activeInput.blur();
      return;
    }

    setIsMobileSearchOpen(true);

    if (
      window.matchMedia("(max-width: 767px)").matches &&
      currentPath === "/shop" &&
      !isMobileScrolledPastTop
    ) {
      const inlineInput = document.getElementById("shop-product-search-input");
      if (inlineInput instanceof HTMLInputElement) {
        inlineInput.focus({ preventScroll: true });
        return;
      }
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(OPEN_MOBILE_SEARCH_EVENT));
    }
  };

  return (
    <>
      {/* Floating cart teaser pill if cart has active overlay items and not currently on cart/checkout */}
      {isOverlayVisible && (
        <div
          className={`fixed ${
            currentPath === "/shop"
              ? "bottom-[calc(6rem+env(safe-area-inset-bottom))]"
              : "bottom-[calc(4.25rem+env(safe-area-inset-bottom))]"
          } left-0 right-0 z-40 px-4 md:hidden transition-all duration-300 ${
            isCollapsingIntoCart ? "pointer-events-none" : ""
          }`}
        >
          <Link
            ref={viewCartBarRef}
            to="/cart"
            data-testid="mobile-view-cart-bar"
            data-collapsing={isCollapsingIntoCart ? "true" : "false"}
            className={`flex items-center justify-between bg-primary text-on-primary px-4 py-3 rounded-2xl shadow-xl origin-bottom-right ${
              isCollapsingIntoCart ? "pointer-events-none" : "animate-fade-in"
            }`}
          >
            <div className={`flex items-center transition-[gap] duration-500 ${showCartSummary ? "gap-2" : "gap-0"}`}>
              <span ref={viewCartIconRef} className="relative inline-flex shrink-0">
                <ShoppingCart size={20} strokeWidth={2.2} aria-hidden="true" />
              </span>
              <span
                aria-hidden={!showCartSummary}
                className={`flex shrink-0 items-center gap-2 overflow-hidden whitespace-nowrap transition-[max-width,opacity,transform] duration-500 ease-out ${
                  showCartSummary ? "max-w-[190px] translate-x-0 opacity-100" : "max-w-0 translate-x-2 opacity-0"
                }`}
              >
                <span className="font-headline-sm text-sm font-bold">
                  {cartCount} item{cartCount > 1 ? "s" : ""}
                </span>
                <span className="opacity-80 text-xs">• ₹{cartSubtotal}</span>
              </span>
            </div>
            <div ref={viewCartActionRef} className="flex items-center gap-1 font-headline-sm text-sm font-bold">
              <span>View Cart</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </div>
          </Link>
        </div>
      )}

      {/* 5-Tab & Mobile Bottom Navigation */}
      <nav
        aria-label="Primary navigation"
        className={`fixed inset-x-0 bottom-0 z-50 border-t border-outline-variant/20 bg-surface-container-lowest px-2 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] md:px-6 md:pt-2 md:pb-[calc(0.5rem+env(safe-area-inset-bottom))] ${hideOnDesktop ? "md:hidden" : ""} ${
          isMobileScrollDirectionHidden
            ? "translate-y-full opacity-0 pointer-events-none md:translate-y-0 md:opacity-100 md:pointer-events-auto"
            : "translate-y-0 opacity-100"
        }`}
      >
        <div className="mx-auto grid w-full max-w-[960px] grid-cols-5 items-center">
          <Link
            to="/"
            className={`flex min-h-11 flex-col items-center py-1 transition-colors ${
              isActive("/") ? "text-primary font-bold" : "text-on-surface-variant hover:text-primary"
            }`}
          >
            <span
              className="material-symbols-outlined text-[22px]"
              style={isActive("/") ? { fontVariationSettings: "'FILL' 1" } : {}}
            >
              Home
            </span>
            <span className="text-[10px] font-medium mt-0.5">Home</span>
          </Link>

          <Link
            to="/shop"
            className={`flex min-h-11 flex-col items-center py-1 transition-colors ${
              isActive("/shop") ? "text-primary font-bold" : "text-on-surface-variant hover:text-primary"
            }`}
          >
            <span
              className="material-symbols-outlined text-[22px]"
              style={isActive("/shop") ? { fontVariationSettings: "'FILL' 1" } : {}}
            >
              storefront
            </span>
            <span className="text-[10px] font-medium mt-0.5">Categories</span>
          </Link>

          <button
            type="button"
            onClick={handleSearchClick}
            aria-label={isMobileSearchOpen ? "Cancel search" : currentPath === "/" ? "Search products" : "Browse all products"}
            aria-pressed={isMobileSearchOpen}
            className={`flex min-h-11 flex-col items-center py-1 transition-colors hover:text-primary ${isMobileSearchOpen ? "text-primary" : "text-on-surface-variant"}`}
          >
            <span className="material-symbols-outlined text-[22px]">{isMobileSearchOpen ? "close" : "search"}</span>
            <span className="mt-0.5 text-[10px] font-medium">{isMobileSearchOpen ? "Cancel" : "Search"}</span>
          </button>

          <Link
            to="/wishlist"
            search={{} as any}
            className={`flex min-h-11 flex-col items-center py-1 transition-colors ${
              isActive("/wishlist") ? "text-primary font-bold" : "text-on-surface-variant hover:text-primary"
            }`}
          >
            <span
              className="material-symbols-outlined text-[22px]"
              style={isActive("/wishlist") ? { fontVariationSettings: "'FILL' 1" } : {}}
            >
              favorite
            </span>
            <span className="text-[10px] font-medium mt-0.5">Wishlist</span>
          </Link>

          <Link
            to="/cart"
            className={`flex min-h-11 flex-col items-center py-1 transition-colors ${
              isActive("/cart") ? "text-primary font-bold" : "text-on-surface-variant hover:text-primary"
            }`}
          >
            <span ref={mobileCartTargetRef} className="relative inline-flex">
              <ShoppingCart
                size={22}
                strokeWidth={2}
                aria-hidden="true"
              />
              {showMobileCartAdded && (
                <span className="absolute -top-4 left-1/2 -translate-x-1/2 animate-fade-in text-[10px] font-black text-emerald-700">
                  +1
                </span>
              )}
              {cartCount > 0 && (
                <span className="absolute -right-2 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-bold text-on-primary ring-1 ring-surface-container-lowest">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </span>
            <span className="text-[10px] font-medium mt-0.5">Cart</span>
          </Link>

          

        </div>
      </nav>
    </>
  );
}

