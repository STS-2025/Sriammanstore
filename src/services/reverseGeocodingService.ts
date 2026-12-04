import { loadGoogleMapsApi } from "./googleMapsLoader";

export interface ReverseGeocodeCoordinates {
  lat: number;
  lng: number;
}

export interface ResolvedPostalAddress {
  houseNo: string;
  street: string;
  city: string;
  pincode: string;
  road?: string;
  area?: string;
  landmark?: string;
  formattedAddress?: string;
}

interface NominatimReverseResponse {
  display_name?: string;
  address?: Record<string, string | undefined>;
}

let nextRequestAt = 0;
const forwardGeocodeCache = new Map<string, Promise<ReverseGeocodeCoordinates | null>>();
const reverseGeocodeCache = new Map<string, Promise<ResolvedPostalAddress>>();

function getReverseCacheKey(coordinates: ReverseGeocodeCoordinates): string {
  return `${coordinates.lat.toFixed(5)},${coordinates.lng.toFixed(5)}`;
}

function firstDistinctSegment(
  formattedAddress: string | undefined,
  excludedValues: string[],
): string {
  if (!formattedAddress) return "";
  const normalizedExcluded = new Set(
    excludedValues.map((value) => value.trim().toLowerCase()).filter(Boolean),
  );
  const segments = formattedAddress
    .split(",")
    .map((segment) => segment.trim())
    .filter(Boolean);
  for (const segment of segments) {
    if (/^\d{5,6}$/.test(segment) || segment.toLowerCase() === "india") continue;
    if (!normalizedExcluded.has(segment.toLowerCase())) {
      return segment;
    }
  }
  return "";
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function waitForRequestSlot(): Promise<void> {
  const now = Date.now();
  const scheduledAt = Math.max(now, nextRequestAt);
  nextRequestAt = scheduledAt + 1100;
  const wait = scheduledAt - now;
  if (wait > 0) await delay(wait);
}

function getNominatimBaseUrl(): string {
  return (
    import.meta.env.VITE_NOMINATIM_BASE_URL?.trim().replace(/\/$/, "") ||
    "https://nominatim.openstreetmap.org"
  );
}

/** Reverse-geocodes a user-selected pin; calls are cached per coordinate and spaced to respect Nominatim's rate limit. */
export async function reverseGeocodeCoordinates(
  coordinates: ReverseGeocodeCoordinates,
): Promise<ResolvedPostalAddress> {
  const cacheKey = getReverseCacheKey(coordinates);
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) return cached;

  const lookupPromise = (async (): Promise<ResolvedPostalAddress> => {
    if (import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim()) {
      try {
        const google = await loadGoogleMapsApi();
        const result = await new Promise<ResolvedPostalAddress>((resolve, reject) => {
          const geocoder = new google.maps.Geocoder();
          geocoder.geocode({ location: coordinates }, (results, status) => {
            const bestResult = results?.[0];
            if (status !== "OK" || !bestResult) {
              reject(new Error(`Google address lookup failed (${status}).`));
              return;
            }

            const component = (type: string) =>
              bestResult.address_components.find((item) => item.types.includes(type))?.long_name || "";
            const road = component("route");
            const neighborhood =
              component("neighborhood") ||
              component("sublocality_level_1") ||
              component("sublocality");
            const city =
              component("locality") ||
              component("postal_town") ||
              component("administrative_area_level_2") ||
              component("administrative_area_level_1");
            const postalCode = component("postal_code");
            const landmark =
              component("point_of_interest") ||
              component("establishment") ||
              component("landmark") ||
              neighborhood;
            const street =
              [road, neighborhood].filter(Boolean).join(", ") || bestResult.formatted_address;
            const houseNo =
              component("street_number") ||
              component("premise") ||
              component("subpremise") ||
              firstDistinctSegment(bestResult.formatted_address, [road, neighborhood, city, postalCode]);

            resolve({
              houseNo,
              street,
              city,
              pincode: postalCode,
              road,
              area: neighborhood,
              landmark,
              formattedAddress: bestResult.formatted_address,
            });
          });
        });
        return result;
      } catch (error) {
        console.warn("Google reverse geocoding failed; falling back to OpenStreetMap:", error);
      }
    }

    await waitForRequestSlot();

    const url = new URL(`${getNominatimBaseUrl()}/reverse`);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("zoom", "18");
    url.searchParams.set("lat", String(coordinates.lat));
    url.searchParams.set("lon", String(coordinates.lng));

    const response = await fetch(url, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Address lookup failed. Please enter the address manually.");

    const result = (await response.json()) as NominatimReverseResponse;
    const address = result.address;
    if (!address)
      throw new Error("No street address was found at this pin. Please enter it manually.");

    const road =
      address["road"] ||
      address["residential"] ||
      address["pedestrian"] ||
      address["footway"] ||
      address["path"] ||
      "";
    const neighborhood =
      address["neighbourhood"] ||
      address["suburb"] ||
      address["quarter"] ||
      address["city_district"] ||
      address["hamlet"] ||
      address["village"] ||
      "";
    const city =
      address["city"] ||
      address["town"] ||
      address["village"] ||
      address["municipality"] ||
      address["state_district"] ||
      address["county"] ||
      "";
    const postcode = address["postcode"] || "";
    const landmark =
      address["amenity"] ||
      address["shop"] ||
      address["building"] ||
      address["office"] ||
      address["tourism"] ||
      address["leisure"] ||
      neighborhood;
    const street =
      [road, neighborhood].filter(Boolean).join(", ") ||
      (result.display_name
        ? result.display_name
            .split(",")
            .slice(0, 2)
            .map((part) => part.trim())
            .filter(Boolean)
            .join(", ")
        : "");
    const houseNo =
      address["house_number"] ||
      address["house_name"] ||
      address["building"] ||
      address["amenity"] ||
      address["shop"] ||
      address["office"] ||
      firstDistinctSegment(result.display_name, [road, neighborhood, city, postcode]);

    return {
      houseNo,
      street,
      city,
      pincode: postcode,
      road,
      area: neighborhood,
      landmark,
      formattedAddress: result.display_name || "",
    };
  })();

  reverseGeocodeCache.set(cacheKey, lookupPromise);
  try {
    return await lookupPromise;
  } catch (error) {
    reverseGeocodeCache.delete(cacheKey);
    throw error;
  }
}

/** Geocodes a configured store address once and reuses the result for distance checks. */
export async function geocodeStoreAddress(
  address: string,
): Promise<ReverseGeocodeCoordinates | null> {
  const query = address.trim();
  if (!query) return null;

  const cacheKey = query.toLowerCase();
  const cached = forwardGeocodeCache.get(cacheKey);
  if (cached) return cached;

  const request = (async (): Promise<ReverseGeocodeCoordinates | null> => {
    await waitForRequestSlot();
    const url = new URL(`${getNominatimBaseUrl()}/search`);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("q", query);

    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;

    const results = (await response.json()) as Array<{ lat?: string; lon?: string }>;
    const lat = Number(results[0]?.lat);
    const lng = Number(results[0]?.lon);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  })();

  forwardGeocodeCache.set(cacheKey, request);
  try {
    const result = await request;
    if (!result) forwardGeocodeCache.delete(cacheKey);
    return result;
  } catch {
    forwardGeocodeCache.delete(cacheKey);
    return null;
  }
}

