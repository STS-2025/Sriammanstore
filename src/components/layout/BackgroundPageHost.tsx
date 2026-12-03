import { Activity, useEffect, useState, type ReactNode } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { HomePage } from "../../routes/index";
import { ShopPage } from "../../routes/shop";
import { KeepAliveRoutesContext } from "../../context/KeepAliveRoutesContext";
import { scheduleBackgroundWarmup } from "../../lib/backgroundPreloader";

interface KeepAliveMountState {
  home: boolean;
  shop: boolean;
}

/**
 * Keeps primary storefront pages (`/` and `/shop`) rendered via React 19 `<Activity>`
 * and mounts inactive storefront pages in the background once the active page finishes
 * rendering and the browser enters idle time.
 */
export function BackgroundPageHost({ children }: { children: ReactNode }) {
  const router = useRouter();
  const activePathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  const [mounted, setMounted] = useState<KeepAliveMountState>(() => ({
    home: activePathname === "/",
    shop: activePathname === "/shop",
  }));

  useEffect(() => {
    if (activePathname === "/") {
      setMounted((prev) => (prev.home ? prev : { ...prev, home: true }));
    } else if (activePathname === "/shop") {
      setMounted((prev) => (prev.shop ? prev : { ...prev, shop: true }));
    }
  }, [activePathname]);

  useEffect(() => {
    return scheduleBackgroundWarmup(router, activePathname, () => {
      setMounted({ home: true, shop: true });
    });
  }, [router]);

  const isHomeActive = activePathname === "/";
  const isShopActive = activePathname === "/shop";

  return (
    <KeepAliveRoutesContext.Provider value={true}>
      {mounted.home && (
        <Activity mode={isHomeActive ? "visible" : "hidden"}>
          <HomePage isActive={isHomeActive} />
        </Activity>
      )}
      {mounted.shop && (
        <Activity mode={isShopActive ? "visible" : "hidden"}>
          <ShopPage isActive={isShopActive} />
        </Activity>
      )}
      {children}
    </KeepAliveRoutesContext.Provider>
  );
}
