import { useState } from "react";
import { toast } from "sonner";
import {
  reverseGeocodeCoordinates,
  type ResolvedPostalAddress,
} from "../../services/reverseGeocodingService";
import {
  LocationPermissionDialog,
  isGeolocationPermissionDenied,
} from "./LocationPermissionDialog";

export interface TrackLiveLocationButtonProps {
  onLocationCaptured: (coordinates: { lat: number; lng: number }) => void;
  onAddressResolved?: (address: ResolvedPostalAddress) => void;
  hasCapturedLocation?: boolean;
}

/**
 * Captures the user's current browser geolocation and auto-fills address fields
 * without displaying an embedded map or pinned-address description card.
 */
export function TrackLiveLocationButton({
  onLocationCaptured,
  onAddressResolved,
  hasCapturedLocation = false,
}: TrackLiveLocationButtonProps) {
  const [isTracking, setIsTracking] = useState(false);
  const [showPermissionModal, setShowPermissionModal] = useState(false);

  const handleTrackLiveLocation = () => {
    if (!navigator.geolocation) {
      toast.error("This browser does not provide location access.");
      return;
    }

    setIsTracking(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setShowPermissionModal(false);
        const coordinates = { lat: coords.latitude, lng: coords.longitude };
        onLocationCaptured(coordinates);

        void reverseGeocodeCoordinates(coordinates)
          .then((resolved) => {
            onAddressResolved?.(resolved);
            toast.success("Live location detected and address details filled.");
          })
          .catch(() => {
            toast.info("Live location coordinates captured. Please verify your address above.");
          })
          .finally(() => {
            setIsTracking(false);
          });
      },
      (error) => {
        setIsTracking(false);
        if (isGeolocationPermissionDenied(error)) {
          setShowPermissionModal(true);
          return;
        }
        toast.error("Could not track your location. Please enter your address above.");
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={handleTrackLiveLocation}
        disabled={isTracking}
        className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-[11px] sm:text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 ${
          hasCapturedLocation
            ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
            : "border-primary/30 bg-primary/5 text-primary hover:bg-primary/10"
        }`}
      >
        <span className="material-symbols-outlined shrink-0 text-[15px] sm:text-[16px]">my_location</span>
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
