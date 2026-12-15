import { useState } from "react";
import { toast } from "sonner";
import {
  getSettledCurrentPosition,
  LOW_ACCURACY_WARNING_THRESHOLD_METERS,
} from "../../lib/geolocationUtils";
import {
  reverseGeocodeCoordinates,
  type ResolvedPostalAddress,
} from "../../services/reverseGeocodingService";
import {
  LocationPermissionDialog,
  isGeolocationPermissionDenied,
} from "./LocationPermissionDialog";

export interface TrackLiveLocationButtonProps {
  onLocationCaptured: (
    coordinates: { lat: number; lng: number },
    accuracyMeters?: number,
  ) => void;
  onAddressResolved?: (address: ResolvedPostalAddress) => void;
  onTrackingChange?: (isTracking: boolean) => void;
  hasCapturedLocation?: boolean;
}

/**
 * Captures the user's current browser geolocation (waiting briefly for GPS to settle)
 * and auto-fills address fields without displaying an embedded map.
 */
export function TrackLiveLocationButton({
  onLocationCaptured,
  onAddressResolved,
  onTrackingChange,
  hasCapturedLocation = false,
}: TrackLiveLocationButtonProps) {
  const [isTracking, setIsTracking] = useState(false);
  const [showPermissionModal, setShowPermissionModal] = useState(false);

  const setTrackingState = (tracking: boolean) => {
    setIsTracking(tracking);
    onTrackingChange?.(tracking);
  };

  const handleTrackLiveLocation = () => {
    if (!navigator.geolocation) {
      toast.error("This browser does not provide location access.");
      return;
    }

    setTrackingState(true);
    void getSettledCurrentPosition()
      .then(({ coords }) => {
        setShowPermissionModal(false);
        const coordinates = { lat: coords.latitude, lng: coords.longitude };
        const accuracy = Number.isFinite(coords.accuracy) ? coords.accuracy : undefined;
        const isLowAccuracy =
          accuracy !== undefined && accuracy > LOW_ACCURACY_WARNING_THRESHOLD_METERS;
        onLocationCaptured(coordinates, accuracy);

        return reverseGeocodeCoordinates(coordinates)
          .then((resolved) => {
            onAddressResolved?.(resolved);
            if (isLowAccuracy) {
              toast.info(
                `Approximate location (~${Math.round(accuracy)} m). Use Pin on Map to fine-tune.`,
              );
            } else {
              toast.success("Live location detected and address details filled.");
            }
          })
          .catch(() => {
            toast.info("Live location coordinates captured. Please verify your address above.");
          });
      })
      .catch((error: unknown) => {
        if (isGeolocationPermissionDenied(error as GeolocationPositionError)) {
          setShowPermissionModal(true);
          return;
        }
        toast.error("Could not track your location. Please enter your address above.");
      })
      .finally(() => {
        setTrackingState(false);
      });
  };

  return (
    <>
      <button
        type="button"
        aria-busy={isTracking}
        onClick={handleTrackLiveLocation}
        disabled={isTracking}
        className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-[11px] sm:text-xs font-bold transition-colors cursor-pointer disabled:cursor-wait ${
          isTracking
            ? "gps-track-button-active text-primary"
            : hasCapturedLocation
              ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
              : "border-primary/30 bg-primary/5 text-primary hover:bg-primary/10"
        }`}
      >
        {isTracking ? (
          <span
            data-testid="track-live-location-spinner"
            className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center"
            aria-hidden="true"
          >
            <span className="gps-radar-ring absolute inset-0 rounded-full border border-emerald-600/60 bg-emerald-400/20" />
            <span className="gps-radar-ring-delayed absolute inset-0 rounded-full border border-primary/50" />
            <span className="material-symbols-outlined relative z-10 text-[15px] sm:text-[16px] animate-pulse">
              my_location
            </span>
          </span>
        ) : (
          <span className="material-symbols-outlined shrink-0 text-[15px] sm:text-[16px]">
            my_location
          </span>
        )}
        <span className="truncate">
          {isTracking ? "Tracking Live…" : "Track Live Location"}
        </span>
      </button>

      <LocationPermissionDialog
        isOpen={showPermissionModal}
        onClose={() => setShowPermissionModal(false)}
        onRetry={handleTrackLiveLocation}
        isRetrying={isTracking}
        fallbackActionLabel="Enter address manually"
        onFallbackAction={() => setShowPermissionModal(false)}
      />
    </>
  );
}
