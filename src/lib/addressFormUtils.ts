import type { Address } from "../types";
import type { ResolvedPostalAddress } from "../services/reverseGeocodingService";

export interface AddressFormPatch {
  houseNo?: string;
  street?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
}

const OLC_PLUS_CODE_ONLY_RE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,4}$/i;
const OLC_LEADING_PLUS_CODE_RE =
  /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,4}[\s,]+/i;
const STREET_ORDINAL_RE = /^\d+(?:st|nd|rd|th)\b/i;
const STANDALONE_DOOR_RE =
  /^(?:#?\d+(?:[\/\-][a-z0-9]+)*(?:[a-z])?|(?:door|house|plot|flat|shop|d\.?\s*no|h\.?\s*no|s\.?\s*no|no)\.?\s*(?:no\.?\s*)?#?[a-z0-9\-\/]+)$/i;
const LEADING_INLINE_DOOR_RE =
  /^(?:(?:#?\d+\/\d+[a-z]?)|(?:(?:door|house|plot|flat|shop|d\.?\s*no|h\.?\s*no|s\.?\s*no)\.?\s*(?:no\.?\s*)?#?\d+[a-z0-9\-\/]*))\s*[,:\s]+(?=[a-z])/i;

const DEDUP_SUFFIX_MAP: Record<string, string> = {
  st: "street",
  rd: "road",
  ave: "avenue",
  ln: "lane",
  ext: "extension",
  extn: "extension",
  ngr: "nagar",
  clny: "colony",
};

export function isPlusCodeSegment(value: string): boolean {
  return OLC_PLUS_CODE_ONLY_RE.test(value.trim());
}

export function stripLeadingPlusCode(value: string): string {
  return value.replace(OLC_LEADING_PLUS_CODE_RE, "").trim();
}

export function isDoorOrPlotSegment(value: string): boolean {
  const clean = value.trim();
  if (!clean || STREET_ORDINAL_RE.test(clean)) return false;
  return STANDALONE_DOOR_RE.test(clean);
}

export function stripLeadingDoorPrefix(value: string): string {
  const clean = value.trim();
  if (!clean || STREET_ORDINAL_RE.test(clean)) return clean;
  const stripped = clean.replace(LEADING_INLINE_DOOR_RE, "").trim();
  return stripped || "";
}

function normalizeStreetForComparison(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => DEDUP_SUFFIX_MAP[word] ?? word)
    .join(" ");
}

function containsWholeWords(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

/**
 * Merges candidate street/area parts into a concise, non-overlapping string (max 2 segments),
 * stripping Plus Codes, door/plot numbers, city/state/PIN tokens, and overlapping substrings.
 */
export function mergeUniqueStreetParts(
  candidates: Array<string | undefined>,
  excludedValues: Array<string | undefined> = [],
  maxParts = 2,
): string {
  const normalizedExcluded = excludedValues
    .map((value) => (value || "").trim().toLowerCase())
    .filter(Boolean);
  const excludedSet = new Set(normalizedExcluded);
  const normalizedExcludedWords = new Set(
    normalizedExcluded.map((value) => normalizeStreetForComparison(value)).filter(Boolean),
  );
  const pincodeValue = excludedValues.find((value) => /^\d{5,6}$/.test((value || "").trim()))?.trim();

  const kept: Array<{ text: string; norm: string }> = [];

  for (const candidate of candidates) {
    if (!candidate) continue;
    for (const rawSegment of candidate.split(",")) {
      const noPlus = stripLeadingPlusCode(rawSegment.trim());
      if (!noPlus || isPlusCodeSegment(noPlus) || isDoorOrPlotSegment(noPlus)) continue;

      const cleaned = stripLeadingDoorPrefix(noPlus);
      if (!cleaned || isPlusCodeSegment(cleaned) || isDoorOrPlotSegment(cleaned)) continue;

      const lower = cleaned.toLowerCase();
      if (
        lower === "india" ||
        lower === "unnamed road" ||
        /^\d{5,6}$/.test(cleaned) ||
        excludedSet.has(lower) ||
        (pincodeValue && lower.includes(pincodeValue.toLowerCase()))
      ) {
        continue;
      }

      const withoutTrailingPin = cleaned.replace(/\s+\d{5,6}$/, "").trim().toLowerCase();
      if (withoutTrailingPin !== lower && excludedSet.has(withoutTrailingPin)) {
        continue;
      }

      const norm = normalizeStreetForComparison(cleaned);
      if (!norm || normalizedExcludedWords.has(norm)) continue;

      let skipIncoming = false;
      let replacedIndex = -1;
      for (let i = 0; i < kept.length; i++) {
        const existing = kept[i]!;
        if (existing.norm === norm || containsWholeWords(existing.norm, norm)) {
          skipIncoming = true;
          break;
        }
        if (containsWholeWords(norm, existing.norm)) {
          replacedIndex = i;
          break;
        }
      }

      if (skipIncoming) continue;
      if (replacedIndex >= 0) {
        kept[replacedIndex] = { text: cleaned, norm };
      } else if (kept.length < maxParts) {
        kept.push({ text: cleaned, norm });
      }
    }
  }

  return kept.map((item) => item.text).join(", ");
}

/**
 * Extracts up to 2 concise street/area segments from a full formatted address string,
 * excluding Plus Codes, door/house numbers, city, state, postal code, and country.
 */
export function extractStreetSegmentsFromFormatted(
  formattedAddress: string | undefined,
  excludedValues: Array<string | undefined>,
): string {
  return mergeUniqueStreetParts([formattedAddress], excludedValues, 2);
}

function looksLikeFullFormattedAddress(
  street: string,
  address: ResolvedPostalAddress,
): boolean {
  const trimmed = street.trim();
  if (!trimmed) return false;
  if (address.formattedAddress && trimmed === address.formattedAddress.trim()) {
    return true;
  }
  if (isPlusCodeSegment(trimmed) || OLC_LEADING_PLUS_CODE_RE.test(trimmed)) {
    return true;
  }
  const hasTrailingCountry = /,\s*india\s*$/i.test(trimmed);
  const pincode = address.pincode?.trim();
  const hasPincode = Boolean(pincode && trimmed.includes(pincode));
  const city = address.city?.trim().toLowerCase();
  const state = address.state?.trim().toLowerCase();
  const segments = trimmed.split(",").map((s) => s.trim()).filter(Boolean);
  const containsCityOrState = Boolean(
    (city && segments.some((s) => s.toLowerCase() === city)) ||
      (state && segments.some((s) => s.toLowerCase().startsWith(state))),
  );

  return hasTrailingCountry || (segments.length >= 3 && (hasPincode || containsCityOrState));
}

/**
 * Extracts normalized, editable form field values from a resolved pin or live-location lookup.
 */
export function extractAddressFormPatch(address: ResolvedPostalAddress): AddressFormPatch {
  const patch: AddressFormPatch = {};
  const houseNo = address.houseNo?.trim() || "";
  const city = address.city?.trim() || "";
  const state = address.state?.trim() || "";
  const pincode = address.pincode?.trim() || "";
  const excluded = [houseNo, city, state, pincode];

  const rawStreet = address.street?.trim() || "";
  let street =
    !rawStreet || looksLikeFullFormattedAddress(rawStreet, address)
      ? mergeUniqueStreetParts([address.road, address.area], excluded) ||
        extractStreetSegmentsFromFormatted(rawStreet || address.formattedAddress, excluded)
      : mergeUniqueStreetParts([rawStreet, address.road, address.area], excluded);

  if (!street) {
    street = mergeUniqueStreetParts([address.road, address.area], excluded);
  }

  const rawLandmark = address.landmark?.trim() || address.area?.trim() || "";
  const streetNorm = normalizeStreetForComparison(street);
  const landmarkNorm = normalizeStreetForComparison(rawLandmark);
  const landmark =
    rawLandmark &&
    rawLandmark !== houseNo &&
    (!landmarkNorm || !streetNorm || !containsWholeWords(streetNorm, landmarkNorm))
      ? rawLandmark
      : "";

  if (houseNo) patch.houseNo = houseNo;
  if (street) patch.street = street;
  if (landmark) patch.landmark = landmark;
  if (city) patch.city = city;
  if (state) patch.state = state;
  if (pincode) patch.pincode = pincode;

  return patch;
}

/** Formats an address tag for UI display, including any custom label when tag is "Other". */
export function formatAddressTagLabel(
  addr: Pick<Address, "tag" | "customLabel">,
): string {
  const baseTag = addr.tag || "Home";
  const custom = addr.customLabel?.trim();
  if (baseTag === "Other" && custom) {
    return custom;
  }
  return baseTag;
}

/** Formats full customer address segments cleanly for display cards and checkout summary. */
export function formatAddressLines(
  addr: Pick<
    Address,
    "houseNo" | "buildingFloor" | "street" | "landmark" | "city" | "state" | "pincode"
  >,
): string {
  const cityState = [addr.city?.trim(), addr.state?.trim()].filter(Boolean).join(", ");
  const cityPin = [cityState, addr.pincode?.trim()].filter(Boolean).join(" – ");
  return [
    addr.houseNo?.trim(),
    addr.buildingFloor?.trim(),
    addr.street?.trim(),
    addr.landmark?.trim(),
    cityPin,
  ]
    .filter(Boolean)
    .join(", ");
}
