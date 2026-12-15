import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { StoreLoadingScreen } from "./StoreLoadingScreen";

const ROUTE_TRANSITION_MIN_MS = 460;

/**
 * Full-screen branded loading overlay with per-route custom animations
 * whenever switching pages or waiting for TanStack Router to resolve a route.
 */
function buildNavigationTarget(location?: {
  pathname?: string;
  searchStr?: string;
  search?: Record<string, unknown>;
}): string {
  const pathname = location?.pathname || "";
  if (!pathname) return "";
  if (pathname === "/orders") {
    const rawSearchId =
      typeof location?.search?.["id"] === "string"
        ? location.search["id"].trim()
        : location?.searchStr
          ? new URLSearchParams(location.searchStr.replace(/^\?/, "")).get("id")?.trim() || ""
          : "";
    if (rawSearchId) {
      return `/orders?id=${encodeURIComponent(rawSearchId)}`;
    }
  }
  return pathname;
}

export function RouteNavigationProgress() {
  const navState = useRouterState({
    select: (state) => ({
      isPending: Boolean(state.isLoading || state.status === "pending"),
      locationPath: buildNavigationTarget(state.location as any),
      resolvedPath: buildNavigationTarget(state.resolvedLocation as any),
    }),
  });

  const prevPathRef = useRef<string | null>(null);
  const prevResolvedRef = useRef<string | null>(null);
  const activePendingTargetRef = useRef<string | null>(null);
  const [transitionPath, setTransitionPath] = useState<string | null>(null);

  if (navState.isPending) {
    if (navState.locationPath && navState.locationPath !== prevPathRef.current) {
      activePendingTargetRef.current = navState.locationPath;
    } else if (navState.resolvedPath && navState.resolvedPath !== prevResolvedRef.current) {
      activePendingTargetRef.current = navState.resolvedPath;
    } else if (!activePendingTargetRef.current) {
      activePendingTargetRef.current = navState.locationPath || navState.resolvedPath || "/";
    }
  } else {
    activePendingTargetRef.current = null;
  }

  useEffect(() => {
    prevResolvedRef.current = navState.resolvedPath || null;
  }, [navState.resolvedPath]);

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

  const activeRoutePath = navState.isPending
    ? activePendingTargetRef.current
    : transitionPath;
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
