import type { ResolvedPostalAddress } from "../services/reverseGeocodingService";

export interface AddressFormPatch {
  houseNo?: string;
  street?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
}

/**
 * Extracts normalized, editable form field values from a resolved pin or live-location lookup.
 */
export function extractAddressFormPatch(address: ResolvedPostalAddress): AddressFormPatch {
  const patch: AddressFormPatch = {};
  const street = address.street?.trim() || address.road?.trim() || address.area?.trim() || "";
  const houseNo = address.houseNo?.trim() || address.road?.trim() || "";
  const rawLandmark = address.landmark?.trim() || address.area?.trim() || "";
  const landmark = rawLandmark && rawLandmark !== street && rawLandmark !== houseNo ? rawLandmark : "";
  const city = address.city?.trim() || "";
  const pincode = address.pincode?.trim() || "";

  if (houseNo) patch.houseNo = houseNo;
  if (street) patch.street = street;
  if (landmark) patch.landmark = landmark;
  if (city) patch.city = city;
  if (pincode) patch.pincode = pincode;

  return patch;
}
