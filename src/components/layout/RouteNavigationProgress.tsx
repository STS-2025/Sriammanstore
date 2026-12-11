import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { StoreLoadingScreen } from "./StoreLoadingScreen";

const ROUTE_TRANSITION_MIN_MS = 460;

/**
 * Full-screen branded loading overlay with per-route custom animations
 * whenever switching pages or waiting for TanStack Router to resolve a route.
 */
export function RouteNavigationProgress() {
  const navState = useRouterState({
    select: (state) => ({
      isPending: Boolean(state.isLoading || state.status === "pending"),
      locationPath: state.location?.pathname || "",
      resolvedPath: state.resolvedLocation?.pathname || "",
    }),
  });

  const targetPath = navState.resolvedPath || navState.locationPath || "/";
  const prevPathRef = useRef<string | null>(null);
  const [transitionPath, setTransitionPath] = useState<string | null>(null);

  useEffect(() => {
    if (!navState.locationPath) return undefined;

    if (prevPathRef.current === null) {
      prevPathRef.current = navState.locationPath;
      return undefined;
    }

    if (prevPathRef.current !== navState.locationPath) {
      prevPathRef.current = navState.locationPath;
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      if (reducedMotion) return undefined;

      setTransitionPath(navState.locationPath);
      const timer = window.setTimeout(() => {
        setTransitionPath(null);
      }, ROUTE_TRANSITION_MIN_MS);
      return () => window.clearTimeout(timer);
    }

    return undefined;
  }, [navState.locationPath]);

  const activeRoutePath = navState.isPending ? targetPath : transitionPath;
  if (!activeRoutePath) {
    return null;
  }

  return (
    <div
      role="presentation"
      data-testid="route-navigation-progress"
      data-route-path={activeRoutePath}
    >
      <StoreLoadingScreen routePath={activeRoutePath} />
    </div>
  );
}
