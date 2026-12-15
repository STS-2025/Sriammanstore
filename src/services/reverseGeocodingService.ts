import {
  loadGoogleMapsApi,
  type GooglePlaceAddressComponent,
  type GooglePlacesLibrary,
} from "./googleMapsLoader";
import {
  extractStreetSegmentsFromFormatted,
  isPlusCodeSegment,
  mergeUniqueStreetParts,
} from "../lib/addressFormUtils";

export interface ReverseGeocodeCoordinates {
  lat: number;
  lng: number;
}

export interface ResolvedPostalAddress {
  houseNo: string;
  street: string;
  city: string;
  state?: string;
  pincode: string;
  road?: string;
  area?: string;
  landmark?: string;
  formattedAddress?: string;
}

export interface AddressAutocompleteSuggestion {
  id: string;
  primaryText: string;
  secondaryText: string;
  street: string;
  city: string;
  state?: string;
  pincode: string;
  landmark?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
  source: "google" | "osm";
}

interface NominatimReverseResponse {
  place_id?: number | string;
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
  address?: Record<string, string | undefined>;
}

let nextRequestAt = 0;
const forwardGeocodeCache = new Map<string, Promise<ReverseGeocodeCoordinates | null>>();
const reverseGeocodeCache = new Map<string, Promise<ResolvedPostalAddress>>();
const autocompleteCache = new Map<string, AddressAutocompleteSuggestion[]>();
const suggestionDetailsCache = new Map<string, ResolvedPostalAddress & { lat?: number; lng?: number }>();

function getReverseCacheKey(coordinates: ReverseGeocodeCoordinates): string {
  return `${coordinates.lat.toFixed(5)},${coordinates.lng.toFixed(5)}`;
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
    import.meta.env["VITE_NOMINATIM_BASE_URL"]?.trim().replace(/\/$/, "") ||
    "https://nominatim.openstreetmap.org"
  );
}

function extractGoogleAddressFields(
  components: GooglePlaceAddressComponent[] | undefined,
  formattedAddress: string,
): ResolvedPostalAddress {
  const list = components ?? [];
  const component = (type: string) => {
    const match = list.find((item) => item.types.includes(type));
    return match?.longText || match?.long_name || "";
  };
  const rawRoad = component("route");
  const road = rawRoad.trim().toLowerCase() === "unnamed road" ? "" : rawRoad.trim();
  const city =
    component("locality") ||
    component("postal_town") ||
    component("administrative_area_level_2") ||
    component("administrative_area_level_1");
  const rawNeighborhood =
    component("neighborhood") ||
    component("sublocality_level_4") ||
    component("sublocality_level_3") ||
    component("sublocality_level_2") ||
    component("sublocality_level_1") ||
    component("sublocality");
  const neighborhood =
    rawNeighborhood.trim().toLowerCase() === city.trim().toLowerCase()
      ? ""
      : rawNeighborhood.trim();
  const state = component("administrative_area_level_1");
  const postalCode = component("postal_code");
  const landmark =
    component("point_of_interest") ||
    component("establishment") ||
    component("landmark") ||
    neighborhood;
  const rawHouseNo = (
    component("street_number") ||
    component("subpremise") ||
    component("premise")
  ).trim();
  const houseNo = isPlusCodeSegment(rawHouseNo) ? "" : rawHouseNo;
  const street =
    mergeUniqueStreetParts([road, neighborhood], [houseNo, city, state, postalCode]) ||
    extractStreetSegmentsFromFormatted(formattedAddress, [houseNo, city, state, postalCode]);

  return {
    houseNo,
    street,
    city,
    ...(state ? { state } : {}),
    pincode: postalCode,
    road,
    area: neighborhood,
    landmark,
    formattedAddress,
  };
}

const SPECIFIC_STREET_ONLY_TYPES = new Set([
  "route",
  "street_number",
  "subpremise",
  "premise",
  "point_of_interest",
  "establishment",
]);

type GoogleReverseResult = {
  address_components?: GooglePlaceAddressComponent[];
  formatted_address?: string;
  types?: string[];
  geometry?: { location_type?: string };
};

const LOCATION_TYPE_SCORE: Record<string, number> = {
  ROOFTOP: 40,
  RANGE_INTERPOLATED: 30,
  GEOMETRIC_CENTER: 15,
  APPROXIMATE: 0,
};

function scoreGoogleReverseResult(result: GoogleReverseResult, index: number): number {
  const types = result.types ?? [];
  const locationType = result.geometry?.location_type ?? "";
  let score = LOCATION_TYPE_SCORE[locationType] ?? 0;

  if (types.length === 1 && types[0] === "plus_code") score -= 100;
  else if (types.includes("plus_code")) score -= 20;

  if (types.includes("street_address")) score += 35;
  else if (types.includes("premise")) score += 30;
  else if (types.includes("subpremise")) score += 28;
  else if (types.includes("point_of_interest") || types.includes("establishment")) score += 22;
  else if (types.includes("route")) score += 18;
  else if (types.includes("neighborhood") || types.includes("sublocality")) score += 8;

  // Prefer earlier result when precision scores tie.
  return score - index * 0.1;
}

function mergeGoogleReverseGeocodeResults(
  results: GoogleReverseResult[],
): {
  components: GooglePlaceAddressComponent[];
  formattedAddress: string;
} {
  const candidates = results.filter((r) => Boolean(r.address_components?.length));
  // Rank by ROOFTOP / RANGE_INTERPOLATED precision and specific street_address/premise/route types.
  const rankedCandidates = [...candidates].sort(
    (a, b) =>
      scoreGoogleReverseResult(b, results.indexOf(b)) -
      scoreGoogleReverseResult(a, results.indexOf(a)),
  );
  const primaryResult = rankedCandidates[0] ?? results[0];

  const mergedComponents: GooglePlaceAddressComponent[] = [];
  const seenTypes = new Set<string>();

  const addComponent = (item: GooglePlaceAddressComponent) => {
    const value = (item.longText || item.long_name || "").trim();
    if (!value || isPlusCodeSegment(value)) return;
    if (item.types.includes("route") && value.toLowerCase() === "unnamed road") return;
    const primaryType = item.types.find((t) => t !== "political");
    if (primaryType && !seenTypes.has(primaryType)) {
      seenTypes.add(primaryType);
      mergedComponents.push(item);
    }
  };

  // Take route/door/premise strictly from the most specific result so we never mix multiple streets.
  for (const item of primaryResult?.address_components ?? []) {
    addComponent(item);
  }

  // Only fill missing broader administrative hierarchy (area/city/state/PIN) from remaining results.
  for (const result of rankedCandidates) {
    if (result === primaryResult) continue;
    for (const item of result.address_components ?? []) {
      const primaryType = item.types.find((t) => t !== "political");
      if (!primaryType || SPECIFIC_STREET_ONLY_TYPES.has(primaryType)) continue;
      addComponent(item);
    }
  }

  const preferredFormatted =
    (primaryResult &&
      !(primaryResult.types?.length === 1 && primaryResult.types[0] === "plus_code") &&
      primaryResult.formatted_address?.trim()) ||
    rankedCandidates.find(
      (r) =>
        Boolean(r.formatted_address?.trim()) &&
        !r.types?.includes("plus_code"),
    )?.formatted_address ||
    results[0]?.formatted_address ||
    "";

  return {
    components: mergedComponents,
    formattedAddress: preferredFormatted,
  };
}

function extractOsmAddressFields(
  address: Record<string, string | undefined>,
  displayName: string,
): ResolvedPostalAddress {
  const road =
    address["road"] ||
    address["residential"] ||
    address["pedestrian"] ||
    address["footway"] ||
    address["path"] ||
    "";
  const city =
    address["city"] ||
    address["town"] ||
    address["village"] ||
    address["municipality"] ||
    address["state_district"] ||
    address["county"] ||
    "";
  const rawNeighborhood =
    address["neighbourhood"] ||
    address["suburb"] ||
    address["quarter"] ||
    address["city_district"] ||
    address["hamlet"] ||
    address["village"] ||
    "";
  const neighborhood =
    rawNeighborhood.trim().toLowerCase() === city.trim().toLowerCase()
      ? ""
      : rawNeighborhood.trim();
  const state = address["state"] || "";
  const postcode = address["postcode"] || "";
  const landmark =
    address["amenity"] ||
    address["shop"] ||
    address["building"] ||
    address["office"] ||
    address["tourism"] ||
    address["leisure"] ||
    neighborhood;
  const houseNo = (
    address["house_number"] ||
    address["house_name"] ||
    address["building"] ||
    ""
  ).trim();
  const street =
    mergeUniqueStreetParts([road, neighborhood], [houseNo, city, state, postcode]) ||
    extractStreetSegmentsFromFormatted(displayName, [houseNo, city, state, postcode]);

  return {
    houseNo,
    street,
    city,
    ...(state ? { state } : {}),
    pincode: postcode,
    road,
    area: neighborhood,
    landmark,
    formattedAddress: displayName,
  };
}

/** Reverse-geocodes a user-selected pin; calls are cached per coordinate and spaced to respect Nominatim's rate limit. */
export async function reverseGeocodeCoordinates(
  coordinates: ReverseGeocodeCoordinates,
): Promise<ResolvedPostalAddress> {
  const cacheKey = getReverseCacheKey(coordinates);
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) return cached;

  const lookupPromise = (async (): Promise<ResolvedPostalAddress> => {
    if (import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim()) {
      try {
        const google = await loadGoogleMapsApi();
        const result = await new Promise<ResolvedPostalAddress>((resolve, reject) => {
          const geocoder = new google.maps.Geocoder();
          geocoder.geocode(
            { location: coordinates, language: "en", region: "IN" },
            (results, status) => {
            const bestResult = results?.[0];
            if (status !== "OK" || !bestResult || !results?.length) {
              reject(new Error(`Google address lookup failed (${status}).`));
              return;
            }
            const merged = mergeGoogleReverseGeocodeResults(results);
            resolve(
              extractGoogleAddressFields(
                merged.components,
                merged.formattedAddress || bestResult.formatted_address,
              ),
            );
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

    return extractOsmAddressFields(address, result.display_name || "");
  })();

  reverseGeocodeCache.set(cacheKey, lookupPromise);
  try {
    return await lookupPromise;
  } catch (error) {
    reverseGeocodeCache.delete(cacheKey);
    throw error;
  }
}

/** Geocodes a manual/store address string into coordinates and reuses cached lookups. */
export async function forwardGeocodeAddress(
  address: string,
): Promise<ReverseGeocodeCoordinates | null> {
  const query = address.trim();
  if (!query) return null;

  const lookupSingleQuery = async (candidateQuery: string): Promise<ReverseGeocodeCoordinates | null> => {
    const cleanQuery = candidateQuery.trim();
    if (!cleanQuery) return null;

    const cacheKey = cleanQuery.toLowerCase();
    const cached = forwardGeocodeCache.get(cacheKey);
    if (cached) return cached;

    const request = (async (): Promise<ReverseGeocodeCoordinates | null> => {
      if (import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim()) {
        try {
          const google = await loadGoogleMapsApi();
          const result = await new Promise<ReverseGeocodeCoordinates | null>((resolve) => {
            const geocoder = new google.maps.Geocoder();
            geocoder.geocode(
              { address: cleanQuery, language: "en", region: "IN" },
              (results, status) => {
              const loc = status === "OK" ? results?.[0]?.geometry?.location : undefined;
              if (!loc) {
                resolve(null);
                return;
              }
              resolve({ lat: loc.lat(), lng: loc.lng() });
            });
          });
          if (result) return result;
        } catch {
          // Fall through to Nominatim when Google forward geocoding is unavailable.
        }
      }

      await waitForRequestSlot();
      const url = new URL(`${getNominatimBaseUrl()}/search`);
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("limit", "1");
      url.searchParams.set("q", cleanQuery);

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
  };

  const direct = await lookupSingleQuery(query);
  if (direct) return direct;

  // Retry without leading house/door prefix or narrow down to locality + PIN
  const parts = query.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const withoutDoor = parts.slice(1).join(", ");
    const relaxed = await lookupSingleQuery(withoutDoor);
    if (relaxed) return relaxed;
  }
  const pinMatch = query.match(/\b\d{6}\b/);
  if (pinMatch) {
    const byPin = await lookupSingleQuery(`${pinMatch[0]}, India`);
    if (byPin) return byPin;
  }

  return null;
}

/** Geocodes a configured store address once and reuses the result for distance checks. */
export const geocodeStoreAddress = forwardGeocodeAddress;

/**
 * Fetches live street/area/city autocomplete suggestions using Google Places
 * when configured, falling back to OpenStreetMap Nominatim search.
 */
export async function searchAddressSuggestions(params: {
  query: string;
  mode: "street" | "city";
  biasCoordinates?: ReverseGeocodeCoordinates | null;
  signal?: AbortSignal;
}): Promise<AddressAutocompleteSuggestion[]> {
  const cleanQuery = params.query.trim();
  if (cleanQuery.length < 2) return [];

  const biasKey = params.biasCoordinates
    ? `${params.biasCoordinates.lat.toFixed(2)},${params.biasCoordinates.lng.toFixed(2)}`
    : "none";
  const cacheKey = `${params.mode}|${biasKey}|${cleanQuery.toLowerCase()}`;
  const cached = autocompleteCache.get(cacheKey);
  if (cached) return cached;

  if (import.meta.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim()) {
    try {
      const google = await loadGoogleMapsApi();
      const placesLibrary = (await google.maps.importLibrary("places")) as GooglePlacesLibrary;
      if (params.signal?.aborted) return [];

      if (placesLibrary.AutocompleteSuggestion?.fetchAutocompleteSuggestions) {
        const { suggestions } =
          await placesLibrary.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: cleanQuery,
            includedRegionCodes: ["in"],
            ...(params.mode === "city" ? { includedPrimaryTypes: ["(cities)"] } : {}),
            ...(params.biasCoordinates &&
            (params.biasCoordinates.lat !== 0 || params.biasCoordinates.lng !== 0)
              ? {
                  locationBias: {
                    center: params.biasCoordinates,
                    radius: 50_000,
                  },
                }
              : {}),
            language: "en",
            region: "IN",
          });
        if (params.signal?.aborted) return [];

        const mapped = (suggestions || [])
          .map((item, index): AddressAutocompleteSuggestion | null => {
            const pred = item.placePrediction;
            if (!pred?.placeId) return null;
            const main = pred.mainText?.text ?? pred.mainText?.toString() ?? "";
            const secondary = pred.secondaryText?.text ?? pred.secondaryText?.toString() ?? "";
            const full = pred.text?.text ?? pred.text?.toString() ?? main;
            const primaryText = main || full;
            const cityGuess =
              params.mode === "city"
                ? primaryText
                : secondary.split(",")[0]?.trim() || "";
            return {
              id: `gplace-${pred.placeId}-${index}`,
              primaryText,
              secondaryText: secondary || full,
              street: params.mode === "street" ? primaryText : "",
              city: cityGuess,
              pincode: "",
              placeId: pred.placeId,
              source: "google",
            };
          })
          .filter((item): item is AddressAutocompleteSuggestion => item !== null)
          .slice(0, 6);

        if (mapped.length > 0) {
          autocompleteCache.set(cacheKey, mapped);
          return mapped;
        }
      }

      if (placesLibrary.AutocompleteService) {
        const service = new placesLibrary.AutocompleteService();
        const predictions = await new Promise<AddressAutocompleteSuggestion[]>((resolve) => {
          service.getPlacePredictions(
            {
              input: cleanQuery,
              componentRestrictions: { country: "in" },
              ...(params.mode === "city" ? { types: ["(cities)"] } : {}),
            },
            (items, status) => {
              if (status !== "OK" || !items) {
                resolve([]);
                return;
              }
              resolve(
                items.slice(0, 6).map((pred, index) => {
                  const main = pred.structured_formatting?.main_text || pred.description;
                  const secondary = pred.structured_formatting?.secondary_text || pred.description;
                  return {
                    id: `gplace-svc-${pred.place_id}-${index}`,
                    primaryText: main,
                    secondaryText: secondary,
                    street: params.mode === "street" ? main : "",
                    city:
                      params.mode === "city" ? main : secondary.split(",")[0]?.trim() || "",
                    pincode: "",
                    placeId: pred.place_id,
                    source: "google",
                  };
                }),
              );
            },
          );
        });
        if (predictions.length > 0) {
          autocompleteCache.set(cacheKey, predictions);
          return predictions;
        }
      }
    } catch (error) {
      console.warn("Google Places autocomplete failed; falling back to OpenStreetMap:", error);
    }
  }

  if (params.signal?.aborted) return [];

  try {
    await waitForRequestSlot();
    if (params.signal?.aborted) return [];

    const url = new URL(`${getNominatimBaseUrl()}/search`);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("countrycodes", "in");
    url.searchParams.set("limit", "6");
    url.searchParams.set("q", cleanQuery);
    if (
      params.biasCoordinates &&
      (params.biasCoordinates.lat !== 0 || params.biasCoordinates.lng !== 0)
    ) {
      const { lat, lng } = params.biasCoordinates;
      const delta = 0.5;
      url.searchParams.set(
        "viewbox",
        `${(lng - delta).toFixed(4)},${(lat + delta).toFixed(4)},${(lng + delta).toFixed(4)},${(lat - delta).toFixed(4)}`,
      );
    }

    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      ...(params.signal ? { signal: params.signal } : {}),
    });
    if (!response.ok) return [];

    const items = (await response.json()) as NominatimReverseResponse[];
    const mapped = (items || [])
      .map((item, index): AddressAutocompleteSuggestion | null => {
        const display = item.display_name || "";
        const extracted = item.address
          ? extractOsmAddressFields(item.address, display)
          : {
              houseNo: "",
              street: display.split(",")[0]?.trim() || cleanQuery,
              city: display.split(",")[1]?.trim() || "",
              pincode: "",
              formattedAddress: display,
            };
        const latNum = Number(item.lat);
        const lngNum = Number(item.lon);
        const primaryText =
          params.mode === "city"
            ? extracted.city || item.name || display.split(",")[0]?.trim() || cleanQuery
            : extracted.street || item.name || display.split(",")[0]?.trim() || cleanQuery;
        const secondaryParts =
          params.mode === "city"
            ? [
                item.address?.["state_district"],
                item.address?.["state"],
                extracted.pincode,
              ]
            : [
                extracted.city,
                item.address?.["state"],
                extracted.pincode,
              ];
        const secondaryText =
          secondaryParts.filter(Boolean).join(", ") || display;

        return {
          id: `osm-${item.place_id ?? index}-${index}`,
          primaryText,
          secondaryText,
          street: extracted.street || primaryText,
          city: extracted.city,
          ...(extracted.state ? { state: extracted.state } : {}),
          pincode: extracted.pincode,
          ...(extracted.landmark ? { landmark: extracted.landmark } : {}),
          ...(Number.isFinite(latNum) && Number.isFinite(lngNum)
            ? { lat: latNum, lng: lngNum }
            : {}),
          source: "osm",
        };
      })
      .filter((item): item is AddressAutocompleteSuggestion => item !== null);

    autocompleteCache.set(cacheKey, mapped);
    return mapped;
  } catch {
    return [];
  }
}

/** Resolves full address fields & coordinates when a user selects an autocomplete suggestion. */
export async function resolveAddressSuggestion(
  suggestion: AddressAutocompleteSuggestion,
): Promise<ResolvedPostalAddress & { lat?: number; lng?: number }> {
  if (suggestion.source === "osm" || !suggestion.placeId) {
    const cleanStreet = mergeUniqueStreetParts(
      [suggestion.street || suggestion.primaryText],
      [suggestion.city, suggestion.state, suggestion.pincode],
    );
    return {
      houseNo: "",
      street: cleanStreet || suggestion.street || suggestion.primaryText,
      city: suggestion.city,
      ...(suggestion.state ? { state: suggestion.state } : {}),
      pincode: suggestion.pincode,
      ...(suggestion.landmark ? { landmark: suggestion.landmark } : {}),
      ...(typeof suggestion.lat === "number" && typeof suggestion.lng === "number"
        ? { lat: suggestion.lat, lng: suggestion.lng }
        : {}),
    };
  }

  const cached = suggestionDetailsCache.get(suggestion.placeId);
  if (cached) return cached;

  try {
    const google = await loadGoogleMapsApi();
    const placesLibrary = (await google.maps.importLibrary("places")) as GooglePlacesLibrary;
    if (placesLibrary.Place) {
      const place = new placesLibrary.Place({ id: suggestion.placeId });
      const fetched = await place.fetchFields({
        fields: ["location", "addressComponents", "formattedAddress", "displayName"],
      });
      const details = fetched?.place ?? place;
      const resolved = extractGoogleAddressFields(
        details.addressComponents,
        details.formattedAddress || suggestion.secondaryText,
      );
      const latNum = details.location?.lat();
      const lngNum = details.location?.lng();
      const fullResult = {
        ...resolved,
        houseNo: "",
        street: resolved.street || suggestion.street || suggestion.primaryText,
        city: resolved.city || suggestion.city,
        ...(typeof latNum === "number" && typeof lngNum === "number"
          ? { lat: latNum, lng: lngNum }
          : {}),
      };
      suggestionDetailsCache.set(suggestion.placeId, fullResult);
      return fullResult;
    }

    const geocoded = await new Promise<ResolvedPostalAddress & { lat?: number; lng?: number }>(
      (resolve, reject) => {
        const geocoder = new google.maps.Geocoder();
        geocoder.geocode({ placeId: suggestion.placeId! }, (results, status) => {
          const best = results?.[0];
          if (status !== "OK" || !best) {
            reject(new Error(`Google place lookup failed (${status}).`));
            return;
          }
          const extracted = extractGoogleAddressFields(
            best.address_components,
            best.formatted_address,
          );
          const latNum = best.geometry?.location?.lat();
          const lngNum = best.geometry?.location?.lng();
          resolve({
            ...extracted,
            houseNo: "",
            ...(typeof latNum === "number" && typeof lngNum === "number"
              ? { lat: latNum, lng: lngNum }
              : {}),
          });
        });
      },
    );
    suggestionDetailsCache.set(suggestion.placeId, geocoded);
    return geocoded;
  } catch {
    return {
      houseNo: "",
      street: suggestion.street || suggestion.primaryText,
      city: suggestion.city,
      pincode: suggestion.pincode,
      ...(suggestion.landmark ? { landmark: suggestion.landmark } : {}),
    };
  }
}

