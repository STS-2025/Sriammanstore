import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouterState } from "@tanstack/react-router";
import { LocateFixed, MapPin, X } from "lucide-react";
import {
  LocationPermissionDialog,
  isGeolocationPermissionDenied,
} from "./LocationPermissionDialog";

const NEW_CUSTOMER_LOCATION_ONBOARDING_KEY = "sriman-new-customer-location-onboarding";
export const START_LIVE_LOCATION_EVENT = "sriman:start-live-location";

export function StartupLocationPrompt() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [isOpen, setIsOpen] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);
  const [showDeniedDialog, setShowDeniedDialog] = useState(false);
  const [requestError, setRequestError] = useState("");
  const startLiveTrackingAfterPermissionRef = useRef(false);

  useEffect(() => {
    if (pathname !== "/" || typeof navigator === "undefined" || !navigator.geolocation) return;

    let active = true;
    const showPrompt = () => {
      if (active) setIsOpen(true);
    };

    let isNewCustomerOnboarding = false;
    try {
      isNewCustomerOnboarding =
        sessionStorage.getItem(NEW_CUSTOMER_LOCATION_ONBOARDING_KEY) === "pending";
      if (isNewCustomerOnboarding) {
        sessionStorage.removeItem(NEW_CUSTOMER_LOCATION_ONBOARDING_KEY);
      }
    } catch {
      // Session storage is optional; normal location prompting can still proceed.
    }
    startLiveTrackingAfterPermissionRef.current = isNewCustomerOnboarding;

    if (isNewCustomerOnboarding || !navigator.permissions?.query) {
      showPrompt();
      return () => {
        active = false;
      };
    }

    void navigator.permissions
      .query({ name: "geolocation" as PermissionName })
      .then((permission) => {
        if (active && permission.state !== "granted") setIsOpen(true);
      })
      .catch(showPrompt);

    return () => {
      active = false;
    };
  }, [pathname]);

  const requestLocation = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setRequestError("This browser does not support location access.");
      return;
    }

    setIsRequesting(true);
    setRequestError("");
    navigator.geolocation.getCurrentPosition(
      () => {
        setIsRequesting(false);
        setIsOpen(false);
        setShowDeniedDialog(false);
        if (startLiveTrackingAfterPermissionRef.current) {
          startLiveTrackingAfterPermissionRef.current = false;
          window.dispatchEvent(new Event(START_LIVE_LOCATION_EVENT));
        }
      },
      (error) => {
        setIsRequesting(false);
        if (isGeolocationPermissionDenied(error)) {
          setIsOpen(false);
          setShowDeniedDialog(true);
          return;
        }
        setIsOpen(false);
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 15_000 },
    );
  }, []);

  if (typeof document === "undefined") return null;

  return (
    <>
      {isOpen && createPortal(
        <div
          className="fixed inset-0 z-125 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          data-testid="startup-location-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isRequesting) setIsOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="startup-location-title"
            className="w-full max-w-sm overflow-hidden rounded-3xl border border-outline-variant/20 bg-surface-container-lowest text-on-surface shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-outline-variant/15 bg-surface-container-low px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="startup-location-title" className="text-base font-extrabold">
                    Turn on location access
                  </h2>
                  <p className="text-[11px] font-medium text-on-surface-variant">
                    Use your location while using this app
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close location prompt"
                disabled={isRequesting}
                onClick={() => setIsOpen(false)}
                className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-container-high disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <p className="text-sm leading-relaxed text-on-surface-variant">
                Allow location access to find nearby delivery options and estimate delivery times. Your location is only requested when you choose to allow it.
              </p>
              {requestError && (
                <p role="alert" className="text-xs font-semibold text-error">{requestError}</p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={requestLocation}
                  disabled={isRequesting}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-primary-container disabled:opacity-60"
                >
                  <LocateFixed className="h-4 w-4" />
                  {isRequesting ? "Waiting for permission…" : "Allow while using app"}
                </button>
                <button
                  type="button"
                  disabled={isRequesting}
                  onClick={() => setIsOpen(false)}
                  className="rounded-xl border border-outline-variant/35 px-4 py-3 text-sm font-bold text-on-surface-variant hover:bg-surface-container disabled:opacity-50"
                >
                  Not now
                </button>
              </div>
            </div>
          </section>
        </div>,
        document.body,
      )}
      <LocationPermissionDialog
        isOpen={showDeniedDialog}
        onClose={() => setShowDeniedDialog(false)}
        onRetry={requestLocation}
        isRetrying={isRequesting}
      />
    </>
  );
}
