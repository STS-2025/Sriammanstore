import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useCart } from "../../context/CartContext";
import { useCartFlyAnimation } from "../../hooks/useCartFlyAnimation";
import {
  OPEN_MOBILE_SEARCH_EVENT,
  CLOSE_MOBILE_SEARCH_EVENT,
  MOBILE_SEARCH_STATE_EVENT,
  shouldEnableMobileScrollHide,
  showMobileScrollChrome,
  useMobileScrollHide,
  useMobileScrolledPastTop,
} from "../../hooks/useMobileScrollHide";
import { useMobileViewCartOverlay } from "../../hooks/useMobileViewCartOverlay";

export function BottomNav() {
  const { cartCount, cartSubtotal } = useCart();
  const mobileCartTargetRef = useRef<HTMLSpanElement>(null);
  const viewCartBarRef = useRef<HTMLAnchorElement>(null);
  const showMobileCartAdded = useCartFlyAnimation(mobileCartTargetRef, "mobile");
  const routerState = useRouterState();
  const currentPath = routerState.location.pathname;
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const navigate = useNavigate();
  const isMobileScrolledPastTop = useMobileScrolledPastTop();
  const isMobileScrollHidden = useMobileScrollHide({
    resetKey: currentPath,
    enabled: shouldEnableMobileScrollHide(currentPath) && currentPath !== "/shop",
    mode: currentPath === "/shop" ? "scroll-up" : undefined,
  });
  const isOverlaySuppressed = currentPath.includes("/cart") || currentPath.includes("/checkout");
  const { isOverlayVisible, isCollapsingIntoCart } = useMobileViewCartOverlay({
    cartCount,
    isNavHidden: isMobileScrollHidden,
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

    if (currentPath === "/shop" && !isMobileScrolledPastTop) {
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
              ? isMobileScrollHidden
                ? "bottom-[calc(3.75rem+env(safe-area-inset-bottom))]"
                : "bottom-[calc(6rem+env(safe-area-inset-bottom))]"
              : isMobileScrollHidden
                ? "bottom-[calc(0.75rem+env(safe-area-inset-bottom))]"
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
            className={`flex items-center justify-between bg-primary text-on-primary px-4 py-3 rounded-2xl shadow-xl transition-all duration-500 origin-bottom-right ${
              isCollapsingIntoCart
                ? "scale-50 translate-y-6 rounded-full opacity-0"
                : "animate-fade-in"
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">shopping_bag</span>
              <span className="font-headline-sm text-sm font-bold">
                {cartCount} item{cartCount > 1 ? "s" : ""}
              </span>
              <span className="opacity-80 text-xs">• ₹{cartSubtotal}</span>
            </div>
            <div className="flex items-center gap-1 font-headline-sm text-sm font-bold">
              <span>View Cart</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </div>
          </Link>
        </div>
      )}

      {/* 5-Tab & Mobile Bottom Navigation */}
      <nav
        className={`fixed bottom-0 left-0 right-0 z-50 bg-surface-container-lowest border-t border-outline-variant/20 px-2 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] md:hidden shadow-[0_-4px_16px_rgba(0,0,0,0.06)] transition-all duration-300 ${
          isMobileScrollHidden
            ? "translate-y-full opacity-0 pointer-events-none"
            : "translate-y-0 opacity-100"
        }`}
      >
        <div className="grid grid-cols-5 items-center">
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
            className={`relative flex min-h-11 flex-col items-center py-1 transition-colors ${
              isActive("/cart") ? "text-primary font-bold" : "text-on-surface-variant hover:text-primary"
            }`}
          >
            <span ref={mobileCartTargetRef} className="relative inline-flex">
              <span
                className="material-symbols-outlined text-[22px]"
                style={isActive("/cart") ? { fontVariationSettings: "'FILL' 1" } : {}}
              >
                shopping_bag
              </span>
              {showMobileCartAdded && (
                <span className="absolute -top-4 left-1/2 -translate-x-1/2 animate-fade-in text-[10px] font-black text-primary">
                  +1
                </span>
              )}
            </span>
            {cartCount > 0 && (
              <span className="absolute top-1 right-3 bg-primary text-on-primary text-[9px] w-3.5 h-3.5 rounded-full flex items-center justify-center font-bold">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
            <span className="text-[10px] font-medium mt-0.5">Cart</span>
          </Link>

          

        </div>
      </nav>
    </>
  );
}

