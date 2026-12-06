import { useRouterState } from "@tanstack/react-router";
import { StoreLoadingScreen } from "./StoreLoadingScreen";

/**
 * Full-screen branded loading page shown while TanStack Router resolves a route.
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
      role="presentation"
      data-testid="route-navigation-progress"
    >
      <StoreLoadingScreen label="Loading page…" />
    </div>
  );
}
