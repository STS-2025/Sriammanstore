import { StoreHeader } from "./StoreHeader";
import { StoreFooter } from "./StoreFooter";
import { BottomNav } from "./BottomNav";

interface PageLoadingScreenProps {
  label?: string;
  variant?: "spinner" | "cards" | "form";
  withChrome?: boolean;
}

/**
 * Consistent full-page loading state used across routes while auth or page data loads.
 */
export function PageLoadingScreen({
  label = "Loading page…",
  variant = "spinner",
  withChrome = true,
}: PageLoadingScreenProps) {
  const body =
    variant === "form" ? (
      <main
        data-testid="page-loading-screen"
        className="mx-auto flex min-h-[calc(100dvh-5rem)] w-full max-w-2xl flex-col items-center justify-center px-4 pb-16 pt-20 sm:px-6"
      >
        <div className="w-full rounded-[28px] border border-outline-variant/20 bg-surface-container-lowest p-6 shadow-sm sm:p-8">
          <div
            role="status"
            aria-live="polite"
            className="mb-6 flex items-center gap-3 text-sm font-medium text-on-surface-variant"
          >
            <span
              aria-hidden="true"
              className="h-5 w-5 animate-spin rounded-full border-2 border-primary/30 border-t-primary"
            />
            <span>{label}</span>
          </div>
          <div className="animate-pulse space-y-4">
            <div className="h-10 w-full rounded-xl bg-surface-container-low" />
            <div className="h-7 w-48 rounded-lg bg-surface-container-low" />
            <div className="h-4 w-72 max-w-full rounded bg-surface-container-low" />
            <div className="space-y-3 pt-2">
              <div className="h-12 w-full rounded-xl bg-surface-container-low" />
              <div className="h-12 w-full rounded-xl bg-surface-container-low" />
            </div>
            <div className="h-12 w-full rounded-xl bg-primary/20" />
          </div>
        </div>
      </main>
    ) : variant === "cards" ? (
      <main
        data-testid="page-loading-screen"
        className="mx-auto min-h-[calc(100dvh-5rem)] w-full max-w-4xl px-4 pb-20 pt-24 sm:px-6"
      >
        <div role="status" aria-live="polite" className="mb-6 flex items-center gap-3 text-sm font-medium text-on-surface-variant">
          <span
            aria-hidden="true"
            className="h-5 w-5 animate-spin rounded-full border-2 border-primary/30 border-t-primary"
          />
          <span>{label}</span>
        </div>
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-52 rounded-xl bg-surface-container-low" />
          <div className="h-4 w-72 max-w-full rounded-lg bg-surface-container-low" />
          <div className="grid gap-4 pt-2 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="h-28 rounded-3xl border border-outline-variant/15 bg-surface-container-lowest p-5 shadow-sm"
              >
                <div className="h-4 w-2/3 rounded bg-surface-container-low" />
                <div className="mt-4 h-5 w-1/2 rounded bg-surface-container-low" />
              </div>
            ))}
          </div>
        </div>
      </main>
    ) : (
      <main
        data-testid="page-loading-screen"
        className="mx-auto flex min-h-[calc(100dvh-5rem)] w-full max-w-[1320px] flex-col items-center justify-center px-4 pb-16 pt-20 text-center"
      >
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3"
        >
          <span
            aria-hidden="true"
            className="h-10 w-10 animate-spin rounded-full border-4 border-primary/25 border-t-primary"
          />
          <p className="text-sm font-medium text-on-surface-variant">{label}</p>
        </div>
      </main>
    );

  if (!withChrome) {
    return (
      <div className="min-h-screen bg-surface font-body-md text-on-surface antialiased">
        {body}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface font-body-md text-on-surface antialiased">
      <StoreHeader />
      {body}
      <StoreFooter />
      <BottomNav />
    </div>
  );
}
