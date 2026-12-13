import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LocateFixed, MapPinOff, Settings2, X } from "lucide-react";

export function isGeolocationPermissionDenied(error: GeolocationPositionError | { code?: number; PERMISSION_DENIED?: number }): boolean {
  const deniedCode = typeof error.PERMISSION_DENIED === "number" ? error.PERMISSION_DENIED : 1;
  return error.code === deniedCode || error.code === 1;
}

interface LocationPermissionDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onRetry: () => void;
  fallbackActionLabel?: string;
  onFallbackAction?: () => void;
  isRetrying?: boolean;
}

/**
 * Guided permission modal shown whenever browser location access is denied or blocked,
 * explaining how to re-enable site location permission and letting the user retry.
 */
export function LocationPermissionDialog({
  isOpen,
  onClose,
  onRetry,
  fallbackActionLabel,
  onFallbackAction,
  isRetrying = false,
}: LocationPermissionDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const [retryFeedback, setRetryFeedback] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setRetryFeedback(false);
      return;
    }
    retryButtonRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || typeof navigator === "undefined" || !navigator.permissions?.query) return;
    let active = true;
    let permissionStatus: PermissionStatus | null = null;

    void navigator.permissions
      .query({ name: "geolocation" as PermissionName })
      .then((status) => {
        if (!active) return;
        permissionStatus = status;
        status.onchange = () => {
          if (active && status.state === "granted") {
            setRetryFeedback(false);
            onRetry();
          }
        };
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (permissionStatus) {
        permissionStatus.onchange = null;
      }
    };
  }, [isOpen, onRetry]);

  if (!isOpen || typeof document === "undefined") return null;

  const handleRetryClick = () => {
    setRetryFeedback(true);
    onRetry();
  };

  return createPortal(
    <div
      data-testid="location-permission-backdrop"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid="location-permission-dialog"
        className="w-full max-w-md overflow-hidden rounded-3xl border border-outline-variant/20 bg-surface-container-lowest text-on-surface shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant/15 bg-surface-container-low px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-700">
              <MapPinOff className="h-5 w-5" />
            </div>
            <div>
              <h2 id={titleId} className="text-base font-extrabold text-on-surface">
                Allow location access
              </h2>
              <p className="text-[11px] font-medium text-on-surface-variant">
                Location permission is currently turned off
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location permission popup"
            className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-container-high cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <p id={descriptionId} className="text-xs leading-relaxed text-on-surface-variant">
            You denied location access earlier, so your browser blocks showing the permission prompt automatically. Allow Location for this site in your browser settings to fetch your current location:
          </p>

          <ol className="space-y-2 rounded-2xl border border-outline-variant/25 bg-surface-container-low p-3.5 text-xs text-on-surface">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-[11px] font-bold text-primary">
                1
              </span>
              <span>
                Tap the <strong className="inline-flex items-center gap-0.5"><Settings2 className="inline h-3.5 w-3.5" /> lock or site-settings</strong> icon next to the address bar at the top of your browser.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-[11px] font-bold text-primary">
                2
              </span>
              <span>
                Open <strong>Permissions</strong> (or <strong>Site settings</strong>) and set <strong>Location</strong> to <strong>Allow</strong> or <strong>Ask</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-[11px] font-bold text-primary">
                3
              </span>
              <span>Tap <strong>Retry location access</strong> below (and ensure device GPS is turned on).</span>
            </li>
          </ol>

          {retryFeedback && !isRetrying && (
            <p
              role="status"
              aria-live="polite"
              className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-800"
            >
              Location access is still blocked in your browser. Enable Location in site settings above, then tap Retry.
            </p>
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <button
              ref={retryButtonRef}
              type="button"
              onClick={handleRetryClick}
              disabled={isRetrying}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-primary-container disabled:opacity-60 cursor-pointer"
            >
              <LocateFixed className="h-4 w-4" />
              {isRetrying ? "Checking access…" : "Retry location access"}
            </button>
            {fallbackActionLabel && onFallbackAction ? (
              <button
                type="button"
                onClick={onFallbackAction}
                className="flex-1 rounded-xl border border-outline-variant/35 px-4 py-2.5 text-xs font-bold text-on-surface-variant transition hover:bg-surface-container cursor-pointer"
              >
                {fallbackActionLabel}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-outline-variant/35 px-4 py-2.5 text-xs font-bold text-on-surface-variant transition hover:bg-surface-container cursor-pointer"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
