import { useState, useEffect, useCallback } from "react";
import { createFileRoute, Link, useSearch, useNavigate } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { addressService } from "../services/addressService";
import {
  DEFAULT_DELIVERY_SETTINGS,
  settingsService,
  type StoreDeliverySettings,
} from "../services/settingsService";
import { authManager } from "../services/authAdapter";
import type { Address } from "../types";
import { useAuth } from "../context/AuthContext";
import { toast } from "sonner";
import { AddressAutocompleteInput } from "../components/location/AddressAutocompleteInput";
import { LazyLocationPinPicker } from "../components/location/LazyLocationPinPicker";
import {
  reverseGeocodeCoordinates,
  type ResolvedPostalAddress,
} from "../services/reverseGeocodingService";
import { extractAddressFormPatch } from "../lib/addressFormUtils";
import { ScrollableListContainer } from "../components/ui/ScrollableListContainer";

export const Route = createFileRoute("/addresses")({
  validateSearch: (
    search: Record<string, unknown>
  ): {
    redirect?: string | undefined;
    action?: string | undefined;
    lat?: number | undefined;
    lng?: number | undefined;
    makeDefault?: boolean | undefined;
  } => ({
    redirect: typeof search["redirect"] === "string" ? search["redirect"] : undefined,
    action: typeof search["action"] === "string" ? search["action"] : undefined,
    lat:
      typeof search["lat"] === "number" && Number.isFinite(search["lat"])
        ? search["lat"]
        : typeof search["lat"] === "string" && Number.isFinite(Number(search["lat"]))
          ? Number(search["lat"])
          : undefined,
    lng:
      typeof search["lng"] === "number" && Number.isFinite(search["lng"])
        ? search["lng"]
        : typeof search["lng"] === "string" && Number.isFinite(Number(search["lng"]))
          ? Number(search["lng"])
          : undefined,
    makeDefault: search["makeDefault"] === true || search["makeDefault"] === "true",
  }),
  head: () => ({
    meta: [
      { title: "Saved Addresses — Sriman Smart Store" },
      { name: "description", content: "Manage delivery addresses and check geofence coverage." },
    ],
  }),
  component: AddressesPage,
});

export function AddressesPage() {
  const searchParams = useSearch({ from: "/addresses" });
  const navigate = useNavigate();
  const { user, isLoading: authLoading, isResolvingIdentity } = useAuth();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressesError, setAddressesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [deliveryConfig, setDeliveryConfig] =
    useState<StoreDeliverySettings>(DEFAULT_DELIVERY_SETTINGS);

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [tag, setTag] = useState<"Home" | "Work" | "Other">("Home");
  const [name, setName] = useState(user?.name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [houseNo, setHouseNo] = useState("");
  const [street, setStreet] = useState("");
  const [landmark, setLandmark] = useState("");
  const [city, setCity] = useState("");
  const [pincode, setPincode] = useState("");
  const [lat, setLat] = useState(0);
  const [lng, setLng] = useState(0);
  const [reverseGeocodeRequest, setReverseGeocodeRequest] = useState(0);
  const [isResolvingAddress, setIsResolvingAddress] = useState(false);

  const handleOpenAddModal = (position?: { lat: number; lng: number }) => {
    setEditingAddress(null);
    setName(user?.name || "");
    setPhone(user?.phone || "");
    setHouseNo("");
    setStreet("");
    setLandmark("");
    setCity(deliveryConfig.serviceAreaDistrict);
    setPincode("");
    setLat(position?.lat ?? 0);
    setLng(position?.lng ?? 0);
    if (position) setReverseGeocodeRequest((request) => request + 1);
    setTag("Home");
    setShowModal(true);
  };

  const handleOpenEditModal = (address: Address) => {
    setEditingAddress(address);
    setTag(address.tag);
    setName(address.name);
    setPhone(address.phone);
    setHouseNo(address.houseNo);
    setStreet(address.street);
    setLandmark(address.landmark || "");
    setCity(address.city);
    setPincode(address.pincode);
    setLat(address.lat || 0);
    setLng(address.lng || 0);
    setReverseGeocodeRequest(0);
    setShowModal(true);
  };

  const applyResolvedAddressToForm = useCallback((address: ResolvedPostalAddress) => {
    const patch = extractAddressFormPatch(address);
    if (patch.houseNo) setHouseNo(patch.houseNo);
    if (patch.street) setStreet(patch.street);
    if (patch.landmark) setLandmark(patch.landmark);
    if (patch.city) setCity(patch.city);
    if (patch.pincode) setPincode(patch.pincode);
  }, []);

  const handleStreetChange = (value: string) => {
    setStreet(value);
  };

  const applyAutocompleteSelection = useCallback(
    (resolved: ResolvedPostalAddress & { lat?: number; lng?: number }, mode: "street" | "city") => {
      if (mode === "street" && resolved.street) {
        setStreet(resolved.street);
      }
      if (resolved.city) {
        setCity(resolved.city);
      }
      if (resolved.pincode) {
        setPincode(resolved.pincode);
      }
      if (resolved.landmark && !landmark.trim()) {
        setLandmark(resolved.landmark);
      }
      if (typeof resolved.lat === "number" && typeof resolved.lng === "number") {
        setLat(resolved.lat);
        setLng(resolved.lng);
      }
    },
    [landmark],
  );

  useEffect(() => {
    if (searchParams.action === "add" || searchParams.action === "new") {
      const position =
        searchParams.lat !== undefined && searchParams.lng !== undefined
          ? { lat: searchParams.lat, lng: searchParams.lng }
          : undefined;
      handleOpenAddModal(position);
    }
  }, [searchParams.action, searchParams.lat, searchParams.lng]);

  useEffect(() => {
    if (reverseGeocodeRequest === 0 || (lat === 0 && lng === 0)) return;

    let active = true;
    const timer = window.setTimeout(() => {
      setIsResolvingAddress(true);
      void reverseGeocodeCoordinates({ lat, lng })
        .then((address) => {
          if (!active) return;
          applyResolvedAddressToForm(address);
        })
        .catch((error: unknown) => {
          if (active) {
            toast.error(error instanceof Error ? error.message : "Could not look up this address.");
          }
        })
        .finally(() => {
          if (active) setIsResolvingAddress(false);
        });
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [reverseGeocodeRequest, lat, lng, applyResolvedAddressToForm]);

  const loadAddresses = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setAddressesError(null);
      const [list, config] = await Promise.all([
        addressService.getAddresses(user.id),
        settingsService.getDeliveryConfiguration(),
      ]);
      setAddresses(list || []);
      setDeliveryConfig(config);
      setCity((current) => current || config.serviceAreaDistrict);
    } catch (err: any) {
      console.error("Failed to load addresses:", err);
      const msg =
        err?.message ||
        "Failed to load saved addresses from store database. Please check your connection.";
      setAddressesError(msg);
      setAddresses([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadAddresses();
    } else if (!authLoading && !isResolvingIdentity) {
      setLoading(false);
    }
  }, [user, authLoading, isResolvingIdentity]);

  const handleSetDefault = async (id: string) => {
    if (!user) return;
    try {
      await addressService.setDefaultAddress(id, user.id);
      toast.success("Default delivery address updated");
      await loadAddresses();
    } catch (err: any) {
      toast.error(err.message || "Failed to set default address");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this address?")) return;
    try {
      await addressService.deleteAddress(id, user?.id);
      toast.info("Address deleted");
      await loadAddresses();
    } catch (err: any) {
      toast.error(err.message || "Failed to delete address");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!houseNo.trim() || !street.trim()) {
      toast.error("Please enter house number and street");
      return;
    }
    try {
      const addressData = {
        tag,
        name,
        phone,
        houseNo,
        street,
        landmark,
        city,
        pincode,
        lat,
        lng,
      };

      if (editingAddress) {
        const updated = await addressService.updateAddress(editingAddress.id, {
          ...addressData,
          userId: user.id,
        });
        setAddresses((current) => current.map((address) => address.id === updated.id ? updated : address));
        toast.success("Address updated successfully!");
      } else {
        await addressService.addAddress({
          ...addressData,
          userId: user.id,
          isDefault: addresses.length === 0 || searchParams.makeDefault === true,
        });
        toast.success("Address added successfully!");
      }

      setShowModal(false);
      setEditingAddress(null);
      setHouseNo("");
      setStreet("");
      setLandmark("");
      if (!editingAddress && searchParams.redirect) {
        navigate({ to: searchParams.redirect as any });
        return;
      }
      if (!editingAddress) await loadAddresses();
    } catch (err: any) {
      toast.error(err.message || "Failed to add address");
    }
  };

  if (!user && !loading && !authLoading && !isResolvingIdentity) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="w-full pt-20 max-w-[1000px] mx-auto px-margin-desktop py-16 text-center">
          <div className="w-20 h-20 rounded-full bg-surface-container flex items-center justify-center text-4xl mx-auto mb-4">
            📍
          </div>
          <h2 className="font-headline-lg text-xl font-bold text-on-surface mb-2">
            Please Sign In to Manage Saved Addresses
          </h2>
          <p className="text-xs text-on-surface-variant mb-6">
            Sign in with your mobile number to view and save home and work delivery locations.
          </p>
          <Link
            to="/login"
            search={{ redirect: "/addresses" } as any}
            className="inline-flex items-center gap-2 bg-primary text-white px-6 py-3 rounded-2xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all"
          >
            <span>Sign In with Phone OTP</span>
          </Link>
        </main>
        <StoreFooter />
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
      <StoreHeader />

      <main className="w-full pt-15 bg-surface min-h-[calc(100vh-80px)]">
        <div className="max-w-[1000px] mx-auto px-margin-desktop py-space-xl">
          {searchParams.redirect && (
            <div className="mb-4">
              <Link
                to={searchParams.redirect as any}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline bg-primary/5 px-3 py-1.5 rounded-xl border border-primary/20 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">arrow_back</span>
                <span>Return to Checkout</span>
              </Link>
            </div>
          )}
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <h1 className="font-headline-lg text-2xl md:text-3xl font-extrabold text-on-surface">
                Saved Delivery Addresses
              </h1>
              <div className="flex items-center gap-3 mt-1 flex-wrap">
                <p className="hidden text-xs text-on-surface-variant sm:block">
                  {deliveryConfig.storeName}: {deliveryConfig.storeAddress}
                  {deliveryConfig.deliveryZones.length > 0
                    ? ` • Zones: ${deliveryConfig.deliveryZones.join(", ")}`
                    : ` • Service Radius: ${deliveryConfig.deliveryRadiusKm} KM`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenAddModal}
              className="bg-primary hover:bg-primary-container text-white px-5 py-2.5 rounded-2xl font-headline-sm text-xs font-bold flex items-center gap-2 shadow-md transition-all self-start sm:self-auto cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">add_location_alt</span>
              <span>Add New Address</span>
            </button>
          </div>

          {/* Addresses Grid */}
          {loading || ((authLoading || isResolvingIdentity) && !user) ? (
            <div data-testid="addresses-grid-skeleton" className="grid grid-cols-1 gap-4 sm:grid-cols-2 animate-pulse">
              {[...Array(2)].map((_, idx) => (
                <div
                  key={idx}
                  className="h-44 rounded-3xl border border-outline-variant/15 bg-surface-container-lowest p-5 shadow-xs space-y-3"
                >
                  <div className="h-4 w-24 rounded bg-surface-container-low" />
                  <div className="h-4 w-40 rounded bg-surface-container-low" />
                  <div className="h-3 w-full rounded bg-surface-container-low" />
                  <div className="h-3 w-2/3 rounded bg-surface-container-low" />
                </div>
              ))}
            </div>
          ) : addressesError ? (
            <div className="bg-surface-container-lowest rounded-3xl p-8 sm:p-12 text-center max-w-md mx-auto border border-red-200 my-12 shadow-sm">
              <div className="w-16 h-16 rounded-full bg-red-50 text-red-600 flex items-center justify-center text-3xl mx-auto mb-4">
                <span className="material-symbols-outlined text-[32px]">cloud_off</span>
              </div>
              <h3 className="font-headline-lg text-lg font-bold text-on-surface mb-2">
                Unable to Load Saved Addresses
              </h3>
              <p className="text-xs text-on-surface-variant mb-6 leading-relaxed">
                {addressesError}
              </p>
              <button
                type="button"
                onClick={() => loadAddresses()}
                className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all cursor-pointer inline-flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-[16px]">refresh</span>
                <span>Retry</span>
              </button>
            </div>
          ) : addresses.length === 0 ? (
            <div className="bg-surface-container-lowest rounded-3xl p-12 text-center max-w-md mx-auto border border-outline-variant/20 shadow-sm my-12">
              <div className="w-16 h-16 rounded-full bg-surface-container flex items-center justify-center text-3xl mx-auto mb-4">
                📍
              </div>
              <h3 className="font-headline-lg text-lg font-bold text-on-surface mb-2">
                No Addresses Saved
              </h3>
              <p className="text-xs text-on-surface-variant mb-6">
                Add your home or work address to unlock 60-minute express doorstep delivery.
              </p>
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-xs font-bold shadow-md cursor-pointer hover:bg-primary-container transition-all"
              >
                Add First Address
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
              {addresses.map((addr) => {
                const geo = addressService.validateDeliveryServiceability(
                  addr,
                  deliveryConfig
                );
                return (
                  <div
                    key={addr.id}
                    className="flex flex-col justify-between rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-4 shadow-sm sm:rounded-3xl sm:p-6"
                  >
                    <div>
                      <div className="mb-2 flex items-center justify-between sm:mb-3">
                        <span className="font-headline-sm text-xs font-bold bg-surface-container px-2.5 py-1 rounded-lg text-on-surface">
                          {addr.tag}
                        </span>
                        {addr.isDefault ? (
                          <span className="font-label-badge text-[10px] uppercase font-bold text-primary bg-primary-fixed/40 px-2 py-0.5 rounded">
                            Primary Address
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetDefault(addr.id)}
                            className="text-xs text-primary font-bold hover:underline cursor-pointer"
                          >
                            Set as Default
                          </button>
                        )}
                      </div>

                      <h4 className="font-headline-sm text-sm font-bold text-on-surface sm:text-base">
                        {addr.name}
                      </h4>
                      <p className="text-xs text-on-surface-variant font-medium mt-0.5">
                        {addr.phone}
                      </p>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-on-surface-variant sm:mt-2 sm:text-xs">
                        {addr.houseNo}, {addr.street}, {addr.landmark && `${addr.landmark}, `}
                        {addr.city} - {addr.pincode}
                      </p>

                      {/* Geofence Eligibility Pill */}
                      <div className="mt-3 flex items-center justify-between border-t border-outline-variant/15 pt-2 text-xs sm:mt-4 sm:pt-3">
                        <span
                          className={`font-semibold flex items-center gap-1 text-[11px] ${
                            geo.eligible ? "text-primary" : "text-tertiary"
                          }`}
                        >
                          <span className="material-symbols-outlined text-[16px]">
                            {geo.eligible ? "verified" : "error"}
                          </span>
                          {geo.eligible ? "In service area" : "Outside service area"}
                        </span>
                        <span className="text-on-surface-variant font-mono text-[11px]">
                          {deliveryConfig.deliveryZones.length > 0
                            ? "Zone match"
                            : `${geo.distanceKm} km`}
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-outline-variant/15 pt-2 sm:mt-6 sm:pt-3">
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(addr)}
                        aria-label={`Edit ${addr.tag.toLowerCase()} address`}
                        className="flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                      >
                        <span className="material-symbols-outlined text-[16px]">edit</span>
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(addr.id)}
                        className="text-xs text-tertiary font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[16px]">delete</span>
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Add New Address Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-outline-variant/20 bg-surface-container-lowest shadow-2xl">
            <ScrollableListContainer className="max-h-[90vh] p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div role="group" aria-label="Address tag" className="flex flex-1 gap-2 text-xs">
                {(["Home", "Work", "Other"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTag(t)}
                    className={`flex-1 py-2 rounded-xl font-bold cursor-pointer transition-colors ${
                      tag === t
                        ? "bg-primary text-white shadow-xs"
                        : "bg-surface-container text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="Close delivery location popup"
                onClick={() => setShowModal(false)}
                className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center hover:bg-surface-container cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <LazyLocationPinPicker
              position={lat !== 0 || lng !== 0 ? { lat, lng } : null}
              onChange={(position) => {
                setLat(position.lat);
                setLng(position.lng);
                setReverseGeocodeRequest((request) => request + 1);
              }}
              onAddressResolved={applyResolvedAddressToForm}
              onResolvingChange={setIsResolvingAddress}
            />
            <p aria-live="polite" className="mt-1.5 mb-3 text-[10px] leading-snug text-on-surface-variant">
              {isResolvingAddress
                ? "Looking up street and area details…"
                : ""}
            </p>

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <h4 className="font-headline-lg text-base font-bold text-on-surface">
                {editingAddress ? "Edit Delivery Address" : "Add New Delivery Location"}
              </h4>

              <div>
                <label className="font-bold text-on-surface block mb-1">Recipient Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Recipient full name"
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>

              <div>
                <label className="font-bold text-on-surface block mb-1">Contact Phone</label>
                <input
                  type="text"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98400 12345"
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>

              <div>
                <label className="font-bold text-on-surface block mb-1">House / Flat / Door No</label>
                <input
                  type="text"
                  required
                  value={houseNo}
                  onChange={(e) => setHouseNo(e.target.value)}
                  placeholder="e.g. 14/2, Amman Kovil Street"
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>

              <div>
                <label className="font-bold text-on-surface block mb-1">Street / Area</label>
                <AddressAutocompleteInput
                  mode="street"
                  required
                  ariaLabel="Street / Area"
                  value={street}
                  onChange={handleStreetChange}
                  onSelectResolved={(resolved) => applyAutocompleteSelection(resolved, "street")}
                  biasCoordinates={
                    lat !== 0 || lng !== 0 ? { lat, lng } : deliveryConfig.storeCoordinates
                  }
                  placeholder="Type or choose a nearby area"
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>

              <div>
                <label className="font-bold text-on-surface block mb-1">Landmark (Optional)</label>
                <input
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="e.g. Near Water Tank"
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-on-surface block mb-1">City</label>
                  <AddressAutocompleteInput
                    mode="city"
                    required
                    ariaLabel="City"
                    value={city}
                    onChange={setCity}
                    onSelectResolved={(resolved) => applyAutocompleteSelection(resolved, "city")}
                    biasCoordinates={
                      lat !== 0 || lng !== 0 ? { lat, lng } : deliveryConfig.storeCoordinates
                    }
                    placeholder={deliveryConfig.serviceAreaDistrict}
                    className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                  />
                </div>
                <div>
                  <label className="font-bold text-on-surface block mb-1">Pincode</label>
                  <input
                    type="text"
                    required
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="PIN is suggested from area"
                    className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/20"
                  />
                </div>
              </div>

              <div className="pt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 py-2.5 rounded-xl font-bold bg-surface-container text-on-surface cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl font-bold bg-primary text-white shadow-md hover:bg-primary-container cursor-pointer"
                >
                  {editingAddress ? "Save Changes" : "Save Location"}
                </button>
              </div>
            </form>
            </ScrollableListContainer>
          </div>
        </div>
      )}

      <StoreFooter />
      <BottomNav />
    </div>
  );
}
