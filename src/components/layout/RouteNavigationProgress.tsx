import { useRouterState } from "@tanstack/react-router";

/**
 * Slim top-edge animated loading indicator shown whenever TanStack Router is
 * resolving a route transition or pending route chunk/loader.
 */
export function RouteNavigationProgress() {
  const isNavigating = useRouterState({
    select: (state) => state.isLoading || state.status === "pending",
  });

  if (!isNavigating) {
    return null;
  }

  return (
    <div
      role="progressbar"
      aria-label="Loading page"
      aria-busy="true"
      data-testid="route-navigation-progress"
      className="pointer-events-none fixed inset-x-0 top-0 z-[120] h-1 overflow-hidden bg-primary/15"
    >
      <div className="route-progress-bar h-full w-2/5 rounded-full bg-gradient-to-r from-primary via-emerald-400 to-primary shadow-[0_0_10px_rgba(0,95,63,0.45)]" />
    </div>
  );
}
