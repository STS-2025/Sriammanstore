import React, { Suspense, lazy } from "react";
import type { ResolvedPostalAddress } from "../../services/reverseGeocodingService";
import type { LocationCoordinates } from "./LocationPinPicker";

export type { LocationCoordinates };

const LocationPinPickerModule = lazy(() =>
  import("./LocationPinPicker").then((mod) => ({ default: mod.LocationPinPicker }))
);

interface LazyLocationPinPickerProps {
  position: LocationCoordinates | null;
  defaultCenter?: LocationCoordinates;
  onChange: (position: LocationCoordinates) => void;
  onAddressResolved?: (address: ResolvedPostalAddress) => void;
  onResolvingChange?: (resolving: boolean) => void;
  accuracyMeters?: number | null;
  allowPinMovement?: boolean;
  mapClassName?: string;
  showAddressPreview?: boolean;
}

/**
 * Dynamically loads the heavy Leaflet map picker only when an address pin dialog opens.
 */
export function LazyLocationPinPicker(props: LazyLocationPinPickerProps) {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className="flex h-[240px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-outline-variant/20 bg-surface-container-low/70 p-4 text-center animate-pulse"
        >
          <span className="material-symbols-outlined text-[28px] text-primary/70">map</span>
          <span className="text-xs font-semibold text-on-surface-variant">
            Loading interactive map picker…
          </span>
        </div>
      }
    >
      <LocationPinPickerModule {...props} />
    </Suspense>
  );
}
