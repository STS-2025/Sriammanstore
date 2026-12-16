import { useCallback, useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { toast } from "sonner";
import {
  getSettledCurrentPosition,
  LOW_ACCURACY_WARNING_THRESHOLD_METERS,
} from "../../lib/geolocationUtils";
import { STORE_COORDINATES } from "../../lib/haversine";
import { reverseGeocodeCoordinates, type ResolvedPostalAddress } from "../../services/reverseGeocodingService";
import { ScrollableListContainer } from "../ui/ScrollableListContainer";
import { AddressAutocompleteInput } from "./AddressAutocompleteInput";
import {
  LocationPermissionDialog,
  isGeolocationPermissionDenied,
} from "./LocationPermissionDialog";
import {
  loadGoogleMapsApi,
  searchNearbyGooglePlaces,
  type GoogleMapInstance,
  type GoogleMapListener,
  type GoogleMarkerInstance,
  type GoogleNearbyPlace,
} from "../../services/googleMapsLoader";

export interface LocationCoordinates {
  lat: number;
  lng: number;
}

interface LocationPinPickerProps {
  position: LocationCoordinates | null;
  defaultCenter?: LocationCoordinates | undefined;
  onChange: (position: LocationCoordinates) => void;
  onAddressResolved?: (address: ResolvedPostalAddress) => void;
  onResolvingChange?: (resolving: boolean) => void;
  accuracyMeters?: number | null;
  allowPinMovement?: boolean;
  mapClassName?: string;
  showAddressPreview?: boolean;
}

const DEFAULT_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export function LocationPinPicker({
  position,
  defaultCenter,
  onChange,
  onAddressResolved,
  onResolvingChange,
  accuracyMeters,
  allowPinMovement = true,
  mapClassName,
  showAddressPreview = true,
}: LocationPinPickerProps) {
  const mapElementRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const googleMapRef = useRef<GoogleMapInstance | null>(null);
  const markerRef = useRef<Leaflet.Marker | null>(null);
  const googleMarkerRef = useRef<GoogleMarkerInstance | null>(null);
  const placePinRef = useRef<((position: LocationCoordinates) => void) | null>(null);
  const onChangeRef = useRef(onChange);
  const onAddressResolvedRef = useRef(onAddressResolved);
  const onResolvingChangeRef = useRef(onResolvingChange);
  const positionRef = useRef(position);
  const [isLocating, setIsLocating] = useState(false);
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [mapProvider, setMapProvider] = useState<"google" | "osm" | "osm-fallback" | null>(null);
  const [locationAccuracyMeters, setLocationAccuracyMeters] = useState<number | null>(accuracyMeters ?? null);
  const [addressPreview, setAddressPreview] = useState<ResolvedPostalAddress | null>(null);
  const [isResolvingPreview, setIsResolvingPreview] = useState(false);
  const [nearbyPlaces, setNearbyPlaces] = useState<GoogleNearbyPlace[]>([]);
  const [nearbyPlacesState, setNearbyPlacesState] = useState<"idle" | "loading" | "ready" | "unavailable">("idle");
  const [mapSearchQuery, setMapSearchQuery] = useState("");
  const nearbyPlacesRequestIdRef = useRef(0);
  const positionLat = position?.lat;
  const positionLng = position?.lng;

  positionRef.current = position;

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onAddressResolvedRef.current = onAddressResolved;
  }, [onAddressResolved]);

  useEffect(() => {
    onResolvingChangeRef.current = onResolvingChange;
  }, [onResolvingChange]);

  useEffect(() => {
    setLocationAccuracyMeters(accuracyMeters ?? null);
  }, [accuracyMeters]);

  const findNearbyPlaces = useCallback((coordinates: LocationCoordinates, provider: "google" | "osm" | "osm-fallback") => {
    const requestId = ++nearbyPlacesRequestIdRef.current;
    setNearbyPlaces([]);
    if (provider !== "google") {
      setNearbyPlacesState("unavailable");
      return;
    }

    setNearbyPlacesState("loading");
    void searchNearbyGooglePlaces(coordinates)
      .then((places) => {
        if (requestId !== nearbyPlacesRequestIdRef.current) return;
        setNearbyPlaces(places);
        setNearbyPlacesState("ready");
      })
      .catch(() => {
        // Nearby Search can return a transient 503; keep the map and address picker usable.
        if (requestId === nearbyPlacesRequestIdRef.current) {
          setNearbyPlacesState("unavailable");
        }
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let resizeFrame: number | undefined;
    let createdMap: Leaflet.Map | null = null;
    let googleListeners: GoogleMapListener[] = [];
    let googleMapFailed = false;

    const initializeMap = async () => {
      const initialPosition =
        positionRef.current ??
        (defaultCenter && (defaultCenter.lat !== 0 || defaultCenter.lng !== 0)
          ? defaultCenter
          : {
              lat: STORE_COORDINATES.lat,
              lng: STORE_COORDINATES.lng,
            });

      if (import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim()) {
        try {
          const google = await loadGoogleMapsApi();
          if (cancelled || !mapElementRef.current) return;

          const map = new google.maps.Map(mapElementRef.current, {
            center: initialPosition,
            zoom: 18,
            gestureHandling: "greedy",
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
            clickableIcons: true,
          });
          googleMapRef.current = map;

          const placePin = (nextPosition: LocationCoordinates) => {
            if (googleMarkerRef.current) {
              googleMarkerRef.current.setPosition(nextPosition);
            } else {
              googleMarkerRef.current = new google.maps.Marker({
                map,
                position: nextPosition,
                draggable: allowPinMovement,
                title: "Delivery location",
              });
              if (allowPinMovement) {
                googleListeners.push(googleMarkerRef.current.addListener("dragend", (event) => {
                  const point = event?.latLng;
                  if (point) {
                    const coordinates = { lat: point.lat(), lng: point.lng() };
                    onChangeRef.current(coordinates);
                    findNearbyPlaces(coordinates, "google");
                  }
                }));
              }
            }
          };
          placePinRef.current = placePin;

          if (positionRef.current) placePin(positionRef.current);
          if (allowPinMovement) googleListeners.push(
            google.maps.event.addListener(map, "click", (event) => {
              const point = event?.latLng;
              if (!point) return;
              const coordinates = { lat: point.lat(), lng: point.lng() };
              placePin(coordinates);
              onChangeRef.current(coordinates);
              findNearbyPlaces(coordinates, "google");
            }),
          );
          setMapProvider("google");
          return;
        } catch (error) {
          console.error("Google Maps failed to load; using OpenStreetMap:", error);
          if (cancelled) return;
          googleMapFailed = true;
        }
      }

      const L = await import("leaflet");
      if (cancelled || !mapElementRef.current) return;

      const map = L.map(mapElementRef.current, { scrollWheelZoom: false }).setView(
        [initialPosition.lat, initialPosition.lng],
        18,
      );
      createdMap = map;
      mapRef.current = map;

      const tileUrl = import.meta.env["VITE_OSM_TILE_URL"] || DEFAULT_TILE_URL;
      L.tileLayer(tileUrl, {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }).addTo(map);

      const markerIcon = L.divIcon({
        className: "location-pin-marker",
        html: '<span class="material-symbols-outlined" aria-hidden="true">location_on</span>',
        iconSize: [36, 42],
        iconAnchor: [18, 38],
      });
      const placePin = (position: LocationCoordinates) => {
        if (markerRef.current) {
          markerRef.current.setLatLng([position.lat, position.lng]);
        } else {
          markerRef.current = L.marker([position.lat, position.lng], {
            icon: markerIcon,
            draggable: allowPinMovement,
          }).addTo(map);
          if (allowPinMovement) {
            markerRef.current.on("dragend", () => {
              const coordinates = markerRef.current?.getLatLng();
              if (coordinates) {
                const selectedCoordinates = { lat: coordinates.lat, lng: coordinates.lng };
                onChangeRef.current(selectedCoordinates);
                findNearbyPlaces(selectedCoordinates, googleMapFailed ? "osm-fallback" : "osm");
              }
            });
          }
        }
      };
      placePinRef.current = placePin;

      if (positionRef.current) placePin(positionRef.current);
      if (allowPinMovement) map.on("click", (event: Leaflet.LeafletMouseEvent) => {
        const coordinates = { lat: event.latlng.lat, lng: event.latlng.lng };
        placePin(coordinates);
        onChangeRef.current(coordinates);
        findNearbyPlaces(coordinates, googleMapFailed ? "osm-fallback" : "osm");
      });

      resizeFrame = window.requestAnimationFrame(() => map.invalidateSize());
      setMapProvider(googleMapFailed ? "osm-fallback" : "osm");
    };

    void initializeMap().catch((error: unknown) => {
      if (!cancelled) {
        console.error("Failed to load the delivery location map:", error);
        toast.error("The map could not load. Please try again.");
      }
    });

    return () => {
      cancelled = true;
      nearbyPlacesRequestIdRef.current += 1;
      if (resizeFrame !== undefined) window.cancelAnimationFrame(resizeFrame);
      googleListeners.forEach((listener) => listener.remove());
      googleMarkerRef.current?.setMap(null);
      googleMapRef.current = null;
      googleMarkerRef.current = null;
      createdMap?.remove();
      mapRef.current = null;
      markerRef.current = null;
      placePinRef.current = null;
    };
  }, [allowPinMovement, findNearbyPlaces]);

  useEffect(() => {
    if (positionLat === undefined || positionLng === undefined || !mapProvider) {
      setAddressPreview(null);
      setIsResolvingPreview(false);
      onResolvingChangeRef.current?.(false);
      if (positionLat === undefined || positionLng === undefined) {
        nearbyPlacesRequestIdRef.current += 1;
        setNearbyPlaces([]);
        setNearbyPlacesState("idle");
      }
      return;
    }

    let cancelled = false;
    const pin = { lat: positionLat, lng: positionLng };
    setAddressPreview(null);
    setIsResolvingPreview(true);
    onResolvingChangeRef.current?.(true);

    const timer = window.setTimeout(() => {
      void reverseGeocodeCoordinates(pin)
        .then((address) => {
          if (!cancelled) {
            setAddressPreview(address);
            onAddressResolvedRef.current?.(address);
          }
        })
        .catch(() => {
          if (!cancelled) setAddressPreview(null);
        })
        .finally(() => {
          if (!cancelled) {
            setIsResolvingPreview(false);
            onResolvingChangeRef.current?.(false);
          }
        });

    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [positionLat, positionLng, mapProvider]);

  useEffect(() => {
    if (positionLat === undefined || positionLng === undefined) return;
    const nextPosition = { lat: positionLat, lng: positionLng };
    if (googleMapRef.current) {
      googleMapRef.current.setCenter(nextPosition);
      googleMapRef.current.setZoom(18);
    } else if (mapRef.current) {
      mapRef.current.setView([positionLat, positionLng]);
    }
    placePinRef.current?.(nextPosition);
  }, [positionLat, positionLng]);

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error("This browser does not provide location access.");
      return;
    }

    setIsLocating(true);
    void getSettledCurrentPosition()
      .then(({ coords }) => {
        setShowPermissionModal(false);
        const coordinates = { lat: coords.latitude, lng: coords.longitude };
        googleMapRef.current?.setCenter(coordinates);
        googleMapRef.current?.setZoom(18);
        mapRef.current?.setView([coordinates.lat, coordinates.lng], 18);
        placePinRef.current?.(coordinates);
        onChangeRef.current(coordinates);
        findNearbyPlaces(coordinates, mapProvider ?? "osm");
        setLocationAccuracyMeters(
          Number.isFinite(coords.accuracy) ? coords.accuracy : null,
        );
      })
      .catch((error: unknown) => {
        if (isGeolocationPermissionDenied(error as GeolocationPositionError)) {
          setShowPermissionModal(true);
          return;
        }
        toast.error("Could not get your location. Move the map pin to set it manually.");
      })
      .finally(() => {
        setIsLocating(false);
      });
  };

  const handleSearchPlaceSelect = (
    resolved: ResolvedPostalAddress & { lat?: number; lng?: number },
  ) => {
    const label = [resolved.street || resolved.area, resolved.city]
      .filter(Boolean)
      .join(", ");
    if (label) setMapSearchQuery(label);

    if (typeof resolved.lat === "number" && typeof resolved.lng === "number") {
      const coordinates = { lat: resolved.lat, lng: resolved.lng };
      googleMapRef.current?.setCenter(coordinates);
      googleMapRef.current?.setZoom(18);
      mapRef.current?.setView([coordinates.lat, coordinates.lng], 18);
      placePinRef.current?.(coordinates);
      setLocationAccuracyMeters(null);
      onChangeRef.current(coordinates);
      findNearbyPlaces(coordinates, mapProvider ?? "osm");
    }
  };

  return (
    <div className="space-y-2">
      {allowPinMovement && <div className="flex items-center justify-between gap-2">
        <div>
          {/* <p className="text-xs font-bold text-on-surface">Pin your delivery location</p> */}
          <p className="text-[12px] text-on-surface">
            Search your street/landmark, or tap and drag the pin.
          </p>
        </div>
        <button
          type="button"
          aria-busy={isLocating}
          onClick={useCurrentLocation}
          disabled={isLocating}
          className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-2 text-[10px] font-bold transition-colors disabled:cursor-wait ${
            isLocating
              ? "gps-track-button-active border border-primary/40 text-primary"
              : "bg-primary text-white"
          }`}
        >
          {isLocating ? (
            <span className="relative inline-flex h-3.5 w-3.5 items-center justify-center" aria-hidden="true">
              <span className="gps-radar-ring absolute inset-0 rounded-full border border-emerald-600/60 bg-emerald-400/20" />
              <span className="material-symbols-outlined relative z-10 text-[14px] animate-pulse">
                my_location
              </span>
            </span>
          ) : (
            <span className="material-symbols-outlined text-[15px]">my_location</span>
          )}
          {isLocating ? "Locating…" : "Use current location"}
        </button>
      </div>}
      {allowPinMovement && <AddressAutocompleteInput
        id="map-pin-search-input"
        mode="street"
        ariaLabel="Search street, area, or nearby landmark on map"
        value={mapSearchQuery}
        onChange={setMapSearchQuery}
        onSelectResolved={handleSearchPlaceSelect}
        biasCoordinates={
          position ??
          (defaultCenter && (defaultCenter.lat !== 0 || defaultCenter.lng !== 0)
            ? defaultCenter
            : STORE_COORDINATES)
        }
        placeholder="Search street, area, or nearby landmark..."
        className="w-full rounded-xl border border-outline-variant/25 bg-surface-container-low px-3 py-2 text-xs text-on-surface"
      />}
      <div
        ref={mapElementRef}
        role="application"
        aria-label="Map for selecting a delivery location"
        className={mapClassName || "h-56 w-full overflow-hidden rounded-xl border border-outline-variant/30"}
      />
      <p className="text-[10px] text-on-surface-variant">
        {mapProvider === "google"
          ? ""
        : mapProvider === "osm"
            ? "OpenStreetMap · Add VITE_GOOGLE_MAPS_API_KEY to enable Google Maps."
            : mapProvider === "osm-fallback"
              ? "Google Maps could not load; showing OpenStreetMap instead."
            : "Loading map…"}
      </p>
      {position ? (
        <p className="text-[10px] text-on-surface-variant">
          Pin: {position.lat.toFixed(6)}, {position.lng.toFixed(6)}
        </p>
      ) : (
        <p className="text-[10px] text-on-surface-variant hidden text-[500px]">
          Choose a point on the map to save exact coordinates.
        </p>
      )}
      {locationAccuracyMeters !== null && (
        <p className={`text-[10px] ${locationAccuracyMeters > LOW_ACCURACY_WARNING_THRESHOLD_METERS ? "font-semibold text-amber-700" : "text-on-surface-variant"}`}>
          Device reported accuracy: +/-{Math.round(locationAccuracyMeters)} m.
          {locationAccuracyMeters > LOW_ACCURACY_WARNING_THRESHOLD_METERS &&
            " This fix may be approximate; drag the pin or search your street above."}
        </p>
      )}
      {showAddressPreview && position && (
        <div className="rounded-lg border border-outline-variant/30 bg-surface-container-low p-2.5">
          <p className="mb-1 font-bold text-[14px]">Pinned address</p>
          {isResolvingPreview && !addressPreview ? (
            <p className="text-on-surface">Finding street and area...</p>
          ) : addressPreview ? (
            <div className="space-y-0.5 text-[12px] text-on-surface-variant">
              {addressPreview.formattedAddress && <p className="font-medium text-on-surface">{addressPreview.formattedAddress}</p>}
              {/* {(addressPreview.road || addressPreview.street) && <p><span className="font-semibold">Street:</span> {addressPreview.road || addressPreview.street}</p>}
              {addressPreview.area && <p><span className="font-semibold">Area:</span> {addressPreview.area}</p>}
              {addressPreview.city && <p><span className="font-semibold">City:</span> {addressPreview.city}</p>}
              {addressPreview.pincode && <p><span className="font-semibold">PIN:</span> {addressPreview.pincode}</p>} */}
            </div>
          ) : (
            <p className="text-on-surface-variant">Address details are unavailable for this pin.</p>
          )}
          {/* <div className="mt-2 border-t border-outline-variant/30 pt-2">
            <p className="font-bold text-on-surface">Nearby places <span className="font-normal text-on-surface-variant">(within 500 m)</span></p>
            {nearbyPlacesState === "loading" ? (
              <p className="mt-1 text-on-surface-variant">Searching nearby shops, temples and landmarks...</p>
            ) : nearbyPlacesState === "unavailable" ? (
              <p className="mt-1 text-on-surface-variant">
                {mapProvider === "google"
                  ? "Nearby place search is temporarily unavailable. The map pin and address still work."
                  : "Enable Google Maps and Places API (New) to search nearby places."}
              </p>
            ) : nearbyPlacesState === "idle" ? (
              <p className="mt-1 text-on-surface-variant">Tap or drag the pin on the map to search nearby places.</p>
            ) : nearbyPlaces.length ? (
              <ScrollableListContainer as="ul" wrapperClassName="mt-1" className="max-h-28 space-y-1">
                {nearbyPlaces.map((place, index) => {
                  const placeType = place.types?.find((type) => type !== "point_of_interest" && type !== "establishment");
                  const category = placeType === "hindu_temple" || placeType === "church" || placeType === "mosque"
                    ? "Place of worship"
                    : placeType === "corporate_office"
                      ? "Company"
                      : placeType === "store" || placeType === "supermarket"
                        ? "Shop"
                        : placeType?.replaceAll("_", " ") || "Nearby place";
                  return (
                    <li key={`${place.displayName || "place"}-${index}`}>
                      {place.googleMapsURI ? (
                        <a href={place.googleMapsURI} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">
                          {place.displayName || "Nearby place"}
                        </a>
                      ) : (
                        <span className="font-medium text-on-surface">{place.displayName || "Nearby place"}</span>
                      )}
                      <span className="text-on-surface-variant"> - {category}</span>
                      {place.formattedAddress && <p className="pl-2 text-on-surface-variant">{place.formattedAddress}</p>}
                    </li>
                  );
                })}
              </ScrollableListContainer>
            ) : (
              <p className="mt-1 text-on-surface-variant">No nearby places were found in Google Maps.</p>
            )}
            {mapProvider === "google" && <p className="mt-1 text-on-surface-variant">Nearby places provided by Google.</p>}
          </div> */}
        </div>
      )}
      <LocationPermissionDialog
        isOpen={showPermissionModal}
        onClose={() => setShowPermissionModal(false)}
        onRetry={useCurrentLocation}
        isRetrying={isLocating}
        fallbackActionLabel="Set pin on map"
        onFallbackAction={() => setShowPermissionModal(false)}
      />
    </div>
  );
}
