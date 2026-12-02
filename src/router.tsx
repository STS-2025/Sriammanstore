import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { PageLoadingScreen } from "./components/layout/PageLoadingScreen";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: true,
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: () => (
      <PageLoadingScreen label="Loading page…" withChrome={false} />
    ),
    defaultPendingComponent: () => (
      <PageLoadingScreen label="Loading page…" withChrome={false} />
    ),
  });

  return router;
};
