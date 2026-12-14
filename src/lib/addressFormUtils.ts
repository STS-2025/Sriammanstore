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

export function isPlusCodeSegment(value: string): boolean {
  return OLC_PLUS_CODE_ONLY_RE.test(value.trim());
}

export function stripLeadingPlusCode(value: string): string {
  return value.replace(OLC_LEADING_PLUS_CODE_RE, "").trim();
}

/**
 * Extracts up to 2 concise street/area segments from a full formatted address string,
 * excluding Plus Codes, door/house numbers, city, state, postal code, and country.
 */
export function extractStreetSegmentsFromFormatted(
  formattedAddress: string | undefined,
  excludedValues: Array<string | undefined>,
): string {
  if (!formattedAddress) return "";
  const normalizedExcluded = excludedValues
    .map((value) => (value || "").trim().toLowerCase())
    .filter(Boolean);
  const excludedSet = new Set(normalizedExcluded);
  const pincodeValue = excludedValues.find((value) => /^\d{5,6}$/.test((value || "").trim()))?.trim();

  const kept: string[] = [];
  const seen = new Set<string>();

  for (const rawSegment of formattedAddress.split(",")) {
    const cleaned = stripLeadingPlusCode(rawSegment.trim());
    if (!cleaned || isPlusCodeSegment(cleaned)) continue;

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

    // Drop trailing "State 641653" or "District 641653" combined segments
    const withoutTrailingPin = cleaned.replace(/\s+\d{5,6}$/, "").trim().toLowerCase();
    if (withoutTrailingPin !== lower && excludedSet.has(withoutTrailingPin)) {
      continue;
    }

    if (!seen.has(lower)) {
      seen.add(lower);
      kept.push(cleaned);
      if (kept.length >= 2) break;
    }
  }

  return kept.join(", ");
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

  let street = address.street?.trim() || "";
  if (!street || looksLikeFullFormattedAddress(street, address)) {
    const roadArea = [address.road?.trim(), address.area?.trim()]
      .filter((part): part is string => Boolean(part && part.toLowerCase() !== city.toLowerCase()))
      .join(", ");
    street =
      roadArea ||
      extractStreetSegmentsFromFormatted(street || address.formattedAddress, [
        houseNo,
        city,
        state,
        pincode,
      ]);
  }
  if (!street) {
    street =
      address.road?.trim() ||
      (address.area?.trim() && address.area.trim().toLowerCase() !== city.toLowerCase()
        ? address.area.trim()
        : "") ||
      "";
  }

  const rawLandmark = address.landmark?.trim() || address.area?.trim() || "";
  const landmark = rawLandmark && rawLandmark !== street && rawLandmark !== houseNo ? rawLandmark : "";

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
