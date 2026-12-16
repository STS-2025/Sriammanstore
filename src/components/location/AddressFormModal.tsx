import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import type { Address } from "../../types";
import type { StoreDeliverySettings } from "../../services/settingsService";
import {
  DEFAULT_INDIA_COUNTRY_CODE,
  extractIndianNationalDigits,
  formatStoredIndianPhone,
  sanitizeIndianPhoneInput,
  validatePhoneNumber,
} from "../../services/phoneVerificationService";
import {
  forwardGeocodeAddress,
  type ResolvedPostalAddress,
} from "../../services/reverseGeocodingService";
import { extractAddressFormPatch } from "../../lib/addressFormUtils";
import { LOW_ACCURACY_WARNING_THRESHOLD_METERS } from "../../lib/geolocationUtils";
import { ScrollableListContainer } from "../ui/ScrollableListContainer";
import { AddressAutocompleteInput } from "./AddressAutocompleteInput";
import { LazyLocationPinPicker, type LocationCoordinates } from "./LazyLocationPinPicker";
import { TrackLiveLocationButton } from "./TrackLiveLocationButton";

export interface AddressFormSubmission {
  tag: "Home" | "Work" | "Other";
  customLabel?: string;
  name: string;
  phone: string;
  alternatePhone?: string;
  houseNo: string;
  buildingFloor?: string;
  street: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  deliveryInstructions?: string;
  isDefault: boolean;
  lat: number;
  lng: number;
}

export interface AddressFormInitialValues {
  tag?: "Home" | "Work" | "Other";
  customLabel?: string;
  name?: string;
  phone?: string;
  alternatePhone?: string;
  houseNo?: string;
  buildingFloor?: string;
  street?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  deliveryInstructions?: string;
  isDefault?: boolean;
  lat?: number;
  lng?: number;
}

export interface AddressFormModalProps {
  isOpen: boolean;
  /** Optional identifier (e.g. editingAddress.id or "new") so switching targets re-initializes cleanly. */
  modalKey?: string;
  title: string;
  submitLabel: string;
  deliveryConfig: StoreDeliverySettings;
  initialValues: AddressFormInitialValues;
  /** Optional externally pre-resolved address (e.g. from StoreHeader URL params) synced into the form. */
  externalResolvedAddress?: ResolvedPostalAddress | null;
  housePlaceholder?: string;
  landmarkPlaceholder?: string;
  pincodePlaceholder?: string;
  showAlternatePhone?: boolean;
  closeAriaLabel?: string;
  footerSlot?: ReactNode;
  onClose: () => void;
  onSubmit: (data: AddressFormSubmission) => Promise<void> | void;
}

const PINCODE_RE = /^\d{6}$/;

function sanitizePincodeInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}

async function resolveManualCoordinatesFallback(params: {
  houseNo: string;
  street: string;
  city: string;
  state: string;
  pincode: string;
}): Promise<{ lat: number; lng: number } | null> {
  const query = [
    params.houseNo.trim(),
    params.street.trim(),
    params.city.trim(),
    params.state.trim(),
    params.pincode.trim(),
    "India",
  ]
    .filter(Boolean)
    .join(", ");
  if (!query) return null;

  let timeoutId: number | undefined;
  try {
    return await Promise.race([
      forwardGeocodeAddress(query).catch(() => null),
      new Promise<null>((resolve) => {
        timeoutId = window.setTimeout(() => resolve(null), 3500);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

/**
 * Shared form-first delivery address modal used by both Address Book (`/addresses`)
 * and Cart (`/cart`) with tag pills on top, validation, live location button, and Save controls.
 */
export function AddressFormModal({
  isOpen,
  modalKey,
  title,
  submitLabel,
  deliveryConfig,
  initialValues,
  externalResolvedAddress,
  housePlaceholder = "e.g. 14/2, Amman Kovil Street",
  landmarkPlaceholder = "e.g. Near Water Tank",
  pincodePlaceholder = "PIN is suggested from area",
  showAlternatePhone = true,
  closeAriaLabel = "Close delivery location popup",
  footerSlot,
  onClose,
  onSubmit,
}: AddressFormModalProps) {
  const [tag, setTag] = useState<"Home" | "Work" | "Other">(initialValues.tag ?? "Home");
  const [customLabel, setCustomLabel] = useState(initialValues.customLabel ?? "");
  const [name, setName] = useState(initialValues.name ?? "");
  const [phone, setPhone] = useState(() => extractIndianNationalDigits(initialValues.phone));
  const [alternatePhone, setAlternatePhone] = useState(() =>
    extractIndianNationalDigits(initialValues.alternatePhone),
  );
  const [houseNo, setHouseNo] = useState(initialValues.houseNo ?? "");
  const [buildingFloor, setBuildingFloor] = useState(initialValues.buildingFloor ?? "");
  const [street, setStreet] = useState(initialValues.street ?? "");
  const [landmark, setLandmark] = useState(initialValues.landmark ?? "");
  const [city, setCity] = useState(initialValues.city ?? "");
  const [state, setState] = useState(initialValues.state ?? deliveryConfig.serviceAreaState);
  const [pincode, setPincode] = useState(() => sanitizePincodeInput(initialValues.pincode ?? ""));
  const [deliveryInstructions, setDeliveryInstructions] = useState(
    initialValues.deliveryInstructions ?? "",
  );
  const [isDefault, setIsDefault] = useState(Boolean(initialValues.isDefault));
  const [lat, setLat] = useState(initialValues.lat ?? 0);
  const [lng, setLng] = useState(initialValues.lng ?? 0);
  const [capturedAccuracyMeters, setCapturedAccuracyMeters] = useState<number | null>(null);
  const [isTrackingLiveLocation, setIsTrackingLiveLocation] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showMapPickerPopup, setShowMapPickerPopup] = useState(false);
  const [draftMapPin, setDraftMapPin] = useState<LocationCoordinates | null>(null);
  const [draftMapAddress, setDraftMapAddress] = useState<ResolvedPostalAddress | null>(null);
  const [isResolvingMapPin, setIsResolvingMapPin] = useState(false);
  const lastInitKeyRef = useRef<string | null>(null);

  // Sync local draft state only when opening the modal or switching the edited target
  useEffect(() => {
    if (!isOpen) {
      lastInitKeyRef.current = null;
      setShowMapPickerPopup(false);
      return;
    }
    const nextKey = modalKey ?? "open";
    if (lastInitKeyRef.current === nextKey) return;
    lastInitKeyRef.current = nextKey;

    setTag(initialValues.tag ?? "Home");
    setCustomLabel(initialValues.customLabel ?? "");
    setName(initialValues.name ?? "");
    setPhone(extractIndianNationalDigits(initialValues.phone));
    setAlternatePhone(extractIndianNationalDigits(initialValues.alternatePhone));
    setHouseNo(initialValues.houseNo ?? "");
    setBuildingFloor(initialValues.buildingFloor ?? "");
    setStreet(initialValues.street ?? "");
    setLandmark(initialValues.landmark ?? "");
    setCity(initialValues.city ?? "");
    setState(initialValues.state ?? deliveryConfig.serviceAreaState);
    setPincode(sanitizePincodeInput(initialValues.pincode ?? ""));
    setDeliveryInstructions(initialValues.deliveryInstructions ?? "");
    setIsDefault(Boolean(initialValues.isDefault));
    setLat(initialValues.lat ?? 0);
    setLng(initialValues.lng ?? 0);
    setCapturedAccuracyMeters(null);
    setIsTrackingLiveLocation(false);
    setIsSubmitting(false);
  }, [
    isOpen,
    modalKey,
    initialValues,
    deliveryConfig.serviceAreaState,
  ]);

  const applyResolvedAddress = useCallback((resolved: ResolvedPostalAddress) => {
    const patch = extractAddressFormPatch(resolved);
    if (patch.street) setStreet(patch.street);
    if (patch.city) setCity(patch.city);
    if (patch.state) setState(patch.state);
    if (patch.pincode) setPincode(sanitizePincodeInput(patch.pincode));
  }, []);

  useEffect(() => {
    if (isOpen && externalResolvedAddress) {
      applyResolvedAddress(externalResolvedAddress);
    }
  }, [isOpen, externalResolvedAddress, applyResolvedAddress]);

  const handleAutocompleteSelect = (
    resolved: ResolvedPostalAddress & { lat?: number; lng?: number },
    mode: "street" | "city",
  ) => {
    if (mode === "street" && resolved.street) {
      setStreet(resolved.street);
    }
    if (resolved.city) {
      setCity(resolved.city);
    }
    if (resolved.state) {
      setState(resolved.state);
    }
    if (resolved.pincode) {
      setPincode(sanitizePincodeInput(resolved.pincode));
    }
    if (resolved.landmark && !landmark.trim()) {
      setLandmark(resolved.landmark);
    }
    if (typeof resolved.lat === "number" && typeof resolved.lng === "number") {
      setLat(resolved.lat);
      setLng(resolved.lng);
    }
  };

  const openPortraitMapPicker = () => {
    setDraftMapPin(lat !== 0 || lng !== 0 ? { lat, lng } : null);
    setDraftMapAddress(null);
    setIsResolvingMapPin(false);
    setShowMapPickerPopup(true);
  };

  const handleAcceptMapAddress = () => {
    if (!draftMapPin) return;
    setLat(draftMapPin.lat);
    setLng(draftMapPin.lng);
    setCapturedAccuracyMeters(null);
    if (draftMapAddress) {
      applyResolvedAddress(draftMapAddress);
      toast.success("Pinned location address filled into the form.");
    } else {
      toast.info("Pinned coordinates captured. You can verify the form fields above.");
    }
    setShowMapPickerPopup(false);
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanName = name.trim();
    const cleanHouseNo = houseNo.trim();
    const cleanStreet = street.trim();
    const cleanCity = city.trim();
    const cleanState = state.trim();
    const cleanPincode = sanitizePincodeInput(pincode);
    const cleanCustomLabel = tag === "Other" ? customLabel.trim() : "";

    if (!cleanName) {
      toast.error("Please enter the recipient name.");
      return;
    }
    const phoneValidation = validatePhoneNumber(phone, DEFAULT_INDIA_COUNTRY_CODE);
    if (!phoneValidation.valid) {
      toast.error(phoneValidation.error || "Please enter a valid 10-digit mobile number.");
      return;
    }
    const cleanAltDigits = sanitizeIndianPhoneInput(alternatePhone);
    if (cleanAltDigits.length > 0) {
      const altValidation = validatePhoneNumber(cleanAltDigits, DEFAULT_INDIA_COUNTRY_CODE);
      if (!altValidation.valid) {
        toast.error(
          altValidation.error || "Please enter a valid 10-digit alternate mobile number.",
        );
        return;
      }
    }
    if (!cleanHouseNo || !cleanStreet) {
      toast.error("Please enter house number and street name.");
      return;
    }
    if (!cleanCity || !cleanState) {
      toast.error("Please enter both city and state.");
      return;
    }
    if (!PINCODE_RE.test(cleanPincode)) {
      toast.error("Please enter a valid 6-digit PIN code.");
      return;
    }

    setIsSubmitting(true);
    try {
      let resolvedLat = lat;
      let resolvedLng = lng;
      if (resolvedLat === 0 && resolvedLng === 0) {
        const manualCoords = await resolveManualCoordinatesFallback({
          houseNo: cleanHouseNo,
          street: cleanStreet,
          city: cleanCity,
          state: cleanState,
          pincode: cleanPincode,
        });
        if (manualCoords) {
          resolvedLat = manualCoords.lat;
          resolvedLng = manualCoords.lng;
        }
      }

      const payload: AddressFormSubmission = {
        tag,
        ...(cleanCustomLabel ? { customLabel: cleanCustomLabel } : { customLabel: "" }),
        name: cleanName,
        phone: formatStoredIndianPhone(phone),
        ...(cleanAltDigits
          ? { alternatePhone: formatStoredIndianPhone(cleanAltDigits) }
          : { alternatePhone: "" }),
        houseNo: cleanHouseNo,
        buildingFloor: buildingFloor.trim(),
        street: cleanStreet,
        landmark: landmark.trim(),
        city: cleanCity,
        state: cleanState,
        pincode: cleanPincode,
        deliveryInstructions: deliveryInstructions.trim(),
        isDefault,
        lat: resolvedLat,
        lng: resolvedLng,
      };

      await onSubmit(payload);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[110] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-outline-variant/20 bg-surface-container-lowest shadow-2xl">
        <ScrollableListContainer containOverscroll className="max-h-[90vh] p-5 sm:p-6">

          <h3 className="font-headline-lg text-base font-bold text-on-surface mb-4">
            {title}
          </h3>

          <div className="flex items-center justify-between gap-3 mb-3">
            <div role="group" aria-label="Address tag" className="flex flex-1 gap-2 text-xs">
              {(["Home", "Work", "Other"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setTag(option)}
                  className={`flex-1 py-2 rounded-xl font-bold cursor-pointer transition-colors ${
                    tag === option
                      ? "bg-primary text-white shadow-xs"
                      : "bg-surface-container text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label={closeAriaLabel}
              onClick={onClose}
              className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center hover:bg-surface-container cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <form onSubmit={handleFormSubmit} className="space-y-3 text-xs">
            {tag === "Other" && (
              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-custom-label">
                  Custom Label (Optional)
                </label>
                <input
                  id="address-custom-label"
                  type="text"
                  maxLength={32}
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="e.g. Parents' Home, Hostel"
                  className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-recipient-name">
                  Recipient Name
                </label>
                <input
                  id="address-recipient-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Recipient full name"
                  className="read-only:cursor-not-allowed text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>
              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-contact-phone">
                  Contact Phone
                </label>
                <div className="flex items-center rounded-xl border border-outline-variant/20 bg-surface-container-low focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
                  <span
                    aria-label="Country code +91"
                    className="shrink-0 border-r border-outline-variant/20 px-2.5 py-2 text-xs font-bold text-on-surface select-none"
                  >
                    +91
                  </span>
                  <input
                    id="address-contact-phone"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    value={phone}
                    onChange={(e) => setPhone(sanitizeIndianPhoneInput(e.target.value))}
                    placeholder="10-digit mobile number"
                    className="text-[12px] w-full min-w-0 bg-transparent px-2.5 py-2 text-xs text-on-surface focus:outline-none"
                  />
                </div>
              </div>

              {showAlternatePhone && (
                <div>
                  <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-alt-phone">
                    Alternate Phone<span className="font-normal text-[10px] text-on-surface mb-1">(Optional)</span>
                  </label>
                  <div className="flex items-center rounded-xl border border-outline-variant/20 bg-surface-container-low focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
                    <span
                      aria-label="Alternate phone country code +91"
                      className="shrink-0 border-r border-outline-variant/20 px-2.5 py-2 text-xs font-bold text-on-surface select-none"
                    >
                      +91
                    </span>
                    <input
                      id="address-alt-phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={alternatePhone}
                      onChange={(e) => setAlternatePhone(sanitizeIndianPhoneInput(e.target.value))}
                      placeholder="Optional 10-digit number"
                      className="text-[12px] w-full min-w-0 bg-transparent px-2.5 py-2 text-xs text-on-surface focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-house-no">
                  House / Flat / Door No
                </label>
                <input
                  id="address-house-no"
                  type="text"
                  required
                  value={houseNo}
                  onChange={(e) => setHouseNo(e.target.value)}
                  placeholder={housePlaceholder}
                  className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>

              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-building-floor">
                  Building / Floor<span className="font-normal text-[10px] text-on-surface mb-1">(Optional)</span>
                </label>
                <input
                  id="address-building-floor"
                  type="text"
                  value={buildingFloor}
                  onChange={(e) => setBuildingFloor(e.target.value)}
                  placeholder="e.g. Block B, 2nd Floor"
                  className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1">
                  Street / Area
                </label>
                <AddressAutocompleteInput
                  mode="street"
                  required
                  ariaLabel="Street / Area"
                  value={street}
                  onChange={setStreet}
                  onSelectResolved={(resolved) => handleAutocompleteSelect(resolved, "street")}
                  biasCoordinates={
                    lat !== 0 || lng !== 0 ? { lat, lng } : deliveryConfig.storeCoordinates
                  }
                  placeholder="Type or choose a nearby area"
                  className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>
              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1">City</label>
                <AddressAutocompleteInput
                  mode="city"
                  required
                  ariaLabel="City"
                  value={city}
                  onChange={(value) => {
                    setCity(value);
                    setPincode("");
                  }}
                  onSelectResolved={(resolved) => handleAutocompleteSelect(resolved, "city")}
                  biasCoordinates={
                    lat !== 0 || lng !== 0 ? { lat, lng } : deliveryConfig.storeCoordinates
                  }
                  placeholder="Enter your City"
                  className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>
            </div>

            <div>
              <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-landmark">
                Landmark / Nearby Places<span className="font-normal text-[10px] text-on-surface mb-1">(Optional)</span>
              </label>
              <input
                id="address-landmark"
                type="text"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
                placeholder={landmarkPlaceholder}
                className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-state">
                  State
                </label>
                <input
                  id="address-state"
                  type="text"
                  required
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder={deliveryConfig.serviceAreaState || "Tamil Nadu"}
                  className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>
              <div>
                <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-pincode">
                  Pincode
                </label>
                <input
                  id="address-pincode"
                  type="text"
                  required
                  value={pincode}
                  onChange={(e) => setPincode(sanitizePincodeInput(e.target.value))}
                  inputMode="numeric"
                  maxLength={6}
                  placeholder={pincodePlaceholder}
                  className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>
            </div>

            <div>
              <label className="font-bold text-[12px] text-on-surface block mb-1" htmlFor="address-delivery-instructions">
                Delivery Instructions<span className="font-normal text-[10px] text-on-surface mb-1">(Optional)</span>
              </label>
              <input
                id="address-delivery-instructions"
                type="text"
                maxLength={120}
                value={deliveryInstructions}
                onChange={(e) => setDeliveryInstructions(e.target.value)}
                placeholder="e.g. Leave at gate, call on arrival"
                className="text-[12px] w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
              />
            </div>

            <label className="flex items-center gap-2 pt-0.5 text-xs font-semibold text-on-surface cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 rounded accent-primary cursor-pointer"
              />
              <span>Set as default delivery address</span>
            </label>

            <div className="pt-2 space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <TrackLiveLocationButton
                  hasCapturedLocation={lat !== 0 || lng !== 0}
                  onLocationCaptured={(coords, accuracy) => {
                    setLat(coords.lat);
                    setLng(coords.lng);
                    setCapturedAccuracyMeters(accuracy ?? null);
                  }}
                  onAddressResolved={applyResolvedAddress}
                  onTrackingChange={setIsTrackingLiveLocation}
                />
                <button
                  type="button"
                  onClick={openPortraitMapPicker}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-2.5 text-[11px] sm:text-xs font-bold text-primary transition-colors hover:bg-primary/10 cursor-pointer"
                >
                  <span className="material-symbols-outlined shrink-0 text-[15px] sm:text-[16px]">
                    pin_drop
                  </span>
                  <span className="truncate">Pin on Map</span>
                </button>
              </div>
              {isTrackingLiveLocation && (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="live-location-loading-banner"
                  className="overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/85 px-3 py-2 text-[11px] font-medium text-emerald-900"
                >
                  <div className="flex items-center gap-2">
                    <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                      <span className="gps-radar-ring absolute inset-0 rounded-full border border-emerald-500/70 bg-emerald-400/20" />
                      <span className="h-2 w-2 rounded-full bg-emerald-600 animate-pulse" />
                    </span>
                    <span>Locking GPS signal &amp; detecting your street details…</span>
                  </div>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-emerald-200/70">
                    <div className="gps-live-scan-bar h-full w-full rounded-full" />
                  </div>
                </div>
              )}
              {capturedAccuracyMeters !== null &&
                capturedAccuracyMeters > LOW_ACCURACY_WARNING_THRESHOLD_METERS && (
                  <p
                    role="status"
                    data-testid="live-location-accuracy-warning"
                    className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800"
                  >
                    Live GPS fix is approximate (~{Math.round(capturedAccuracyMeters)} m). Tap{" "}
                    <span className="font-bold">Pin on Map</span> to pinpoint your exact house or street.
                  </p>
                )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 rounded-xl font-bold bg-surface-container text-on-surface cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 rounded-xl font-bold bg-primary text-white shadow-md hover:bg-primary-container cursor-pointer disabled:opacity-60"
                >
                  {isSubmitting ? "Saving…" : submitLabel}
                </button>
              </div>
            </div>

            {footerSlot}
          </form>
        </ScrollableListContainer>
      </div>

      {showMapPickerPopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pin point address on map"
          className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div className="w-full max-w-[380px] overflow-hidden rounded-3xl border border-outline-variant/20 bg-surface-container-lowest shadow-2xl">
            <ScrollableListContainer containOverscroll className="max-h-[90dvh] p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-outline-variant/15">
                <h3 className="font-headline-sm text-sm font-bold text-on-surface">
                  Pin Address on Map
                </h3>
                <button
                  type="button"
                  aria-label="Close map pin popup"
                  onClick={() => setShowMapPickerPopup(false)}
                  className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center hover:bg-surface-container cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

              <LazyLocationPinPicker
                position={draftMapPin}
                defaultCenter={deliveryConfig.storeCoordinates}
                accuracyMeters={capturedAccuracyMeters}
                onChange={(coords) => {
                  setDraftMapPin(coords);
                  setDraftMapAddress(null);
                  setCapturedAccuracyMeters(null);
                }}
                onAddressResolved={setDraftMapAddress}
                onResolvingChange={setIsResolvingMapPin}
                mapClassName="h-[340px] sm:h-[380px] w-full overflow-hidden rounded-xl border border-outline-variant/30"
              />

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowMapPickerPopup(false)}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-surface-container text-on-surface cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!draftMapPin || isResolvingMapPin}
                  onClick={handleAcceptMapAddress}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-primary text-white shadow-md hover:bg-primary-container cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isResolvingMapPin ? "Finding Address…" : "Use This Address"}
                </button>
              </div>
            </ScrollableListContainer>
          </div>
        </div>
      )}
    </div>
  );
}
