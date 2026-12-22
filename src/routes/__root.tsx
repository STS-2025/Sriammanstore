import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import favicon from "../assests//favicon.ico";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthProvider } from "../context/AuthContext";
import { CartProvider } from "../context/CartContext";
import { WishlistProvider } from "../context/WishlistContext";
import { NotificationProvider, notifyNotificationActivity } from "../context/NotificationContext";
import { LanguageProvider } from "../context/LanguageContext";
import { BackgroundPageHost } from "../components/layout/BackgroundPageHost";
import { RouteNavigationProgress } from "../components/layout/RouteNavigationProgress";
import { StartupLocationPrompt } from "../components/location/StartupLocationPrompt";
import { Toaster } from "sonner";
import logo from "../assests/logo.png";

const RETURN_VISIT_DELAY_MS = 30 * 60 * 1000;
const RETURN_VISIT_ANIMATION_MS = 2200;
const LAST_VISIT_STORAGE_KEY = "sriman-last-visit-at";

function ReturnVisitAnimation() {
  const [isVisible, setIsVisible] = useState(false);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    let shouldAnimate = false;
    try {
      const previousVisit = Number(window.localStorage.getItem(LAST_VISIT_STORAGE_KEY));
      shouldAnimate =
        Number.isFinite(previousVisit) &&
        previousVisit > 0 &&
        Date.now() - previousVisit >= RETURN_VISIT_DELAY_MS;
      window.localStorage.setItem(LAST_VISIT_STORAGE_KEY, String(Date.now()));
    } catch {
      // Storage can be unavailable in private browsing; skip the optional animation.
    }

    if (!shouldAnimate) return;

    setIsVisible(true);
    const animationDuration = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 80
      : RETURN_VISIT_ANIMATION_MS;
    const timeout = window.setTimeout(() => setIsVisible(false), animationDuration);
    return () => window.clearTimeout(timeout);
  }, []);

  if (!isVisible) return null;

  return (
    <div
      className="return-visit-splash"
      role="status"
      aria-label="Welcome back to Sriman Smart Store"
    >
      <div className="return-visit-mark">
        <span className="return-visit-orbit return-visit-orbit-one" aria-hidden="true" />
        <span className="return-visit-orbit return-visit-orbit-two" aria-hidden="true" />
        <img src={logo} alt="Sriman Smart Store" className="return-visit-logo" />
      </div>
      <p className="return-visit-title">Welcome back</p>
      <p className="return-visit-caption">Your everyday goodness, ready to go.</p>
      <span className="return-visit-progress" aria-hidden="true">
        <span />
      </span>
    </div>
  );
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Sriman Smart Store" },
      { name: "description", content: "Farm-fresh groceries and wood-pressed oils delivered in 60 minutes." },
      { name: "theme-color", content: "#0b7a53" },
            { property: "og:title", content: "Sriman Smart Store" },
      { property: "og:description", content: "Farm-fresh groceries delivered in 60 minutes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
          ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: favicon, type: "image/png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
function NotificationRouteActivityWatcher() {
  const locationHref = useRouterState({
    select: (state) => state.location.href,
  });
  const previousHrefRef = useRef<string | null>(null);

  useEffect(() => {
    if (previousHrefRef.current === null) {
      previousHrefRef.current = locationHref;
      return;
    }
    if (previousHrefRef.current !== locationHref) {
      previousHrefRef.current = locationHref;
      notifyNotificationActivity({ isRouteChange: true });
    }
  }, [locationHref]);

  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
      console.error("Service worker registration failed", error);
    });
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <CartProvider>
          <WishlistProvider>
            <NotificationProvider>
              <LanguageProvider>
                <NotificationRouteActivityWatcher />
                <RouteNavigationProgress />
                <ReturnVisitAnimation />
                <StartupLocationPrompt />
                <BackgroundPageHost>
                  <Outlet />
                </BackgroundPageHost>
                <Toaster position="top-center" richColors />
              </LanguageProvider>
            </NotificationProvider>
          </WishlistProvider>
        </CartProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
