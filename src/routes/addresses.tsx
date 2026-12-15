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
import {
  AddressFormModal,
  type AddressFormInitialValues,
  type AddressFormSubmission,
} from "../components/location/AddressFormModal";
import { useTransientValue } from "../hooks/useTransientAction";
import {
  reverseGeocodeCoordinates,
  type ResolvedPostalAddress,
} from "../services/reverseGeocodingService";
import { formatAddressLines, formatAddressTagLabel } from "../lib/addressFormUtils";
import {
  BriefcaseBusiness,
  CheckCircle2,
  Circle,
  CircleAlert,
  Home,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  Truck,
} from "lucide-react";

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
  const [highlightedAddressId, triggerHighlightedAddress] = useTransientValue<string>(1400);

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [modalInitialValues, setModalInitialValues] = useState<AddressFormInitialValues>({});
  const [urlResolvedAddress, setUrlResolvedAddress] = useState<ResolvedPostalAddress | null>(null);
  const [pendingUrlCoords, setPendingUrlCoords] = useState<{ lat: number; lng: number } | null>(null);

  const handleOpenAddModal = (position?: { lat: number; lng: number }) => {
    const validPosition =
      position &&
      typeof position.lat === "number" &&
      typeof position.lng === "number" &&
      Number.isFinite(position.lat) &&
      Number.isFinite(position.lng)
        ? { lat: position.lat, lng: position.lng }
        : null;
    setEditingAddress(null);
    setUrlResolvedAddress(null);
    setPendingUrlCoords(validPosition);
    setModalInitialValues({
      tag: "Home",
      customLabel: "",
      name: user?.name || "",
      phone: user?.verifiedPhone || user?.phone || "",
      alternatePhone: "",
      houseNo: "",
      buildingFloor: "",
      street: "",
      landmark: "",
      city: "",
      state: deliveryConfig.serviceAreaState,
      pincode: "",
      deliveryInstructions: "",
      isDefault: addresses.length === 0 || searchParams.makeDefault === true,
      lat: validPosition?.lat ?? 0,
      lng: validPosition?.lng ?? 0,
    });
    setShowModal(true);
    void settingsService
      .getDeliveryConfiguration({ forceRefresh: true })
      .then((freshConfig) => {
        setDeliveryConfig(freshConfig);
      })
      .catch(() => {});
  };

  const handleOpenEditModal = (address: Address) => {
    setEditingAddress(address);
    setUrlResolvedAddress(null);
    setPendingUrlCoords(null);
    setModalInitialValues({
      tag: address.tag,
      customLabel: address.customLabel ?? "",
      name: address.name,
      phone: address.phone,
      alternatePhone: address.alternatePhone ?? "",
      houseNo: address.houseNo,
      buildingFloor: address.buildingFloor ?? "",
      street: address.street,
      landmark: address.landmark ?? "",
      city: address.city,
      state: address.state || deliveryConfig.serviceAreaState,
      pincode: address.pincode,
      deliveryInstructions: address.deliveryInstructions ?? "",
      isDefault: address.isDefault,
      lat: address.lat || 0,
      lng: address.lng || 0,
    });
    setShowModal(true);
    void settingsService
      .getDeliveryConfiguration({ forceRefresh: true })
      .then((freshConfig) => {
        setDeliveryConfig(freshConfig);
      })
      .catch(() => {});
  };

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
    if (
      !showModal ||
      !pendingUrlCoords ||
      !Number.isFinite(pendingUrlCoords.lat) ||
      !Number.isFinite(pendingUrlCoords.lng) ||
      (pendingUrlCoords.lat === 0 && pendingUrlCoords.lng === 0)
    ) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      void reverseGeocodeCoordinates(pendingUrlCoords)
        .then((address) => {
          if (active) setUrlResolvedAddress(address);
        })
        .catch((error: unknown) => {
          if (active) {
            toast.error(error instanceof Error ? error.message : "Could not look up this address.");
          }
        });
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [showModal, pendingUrlCoords]);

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
        settingsService.getDeliveryConfiguration({ forceRefresh: true }),
      ]);
      setAddresses(list || []);
      setDeliveryConfig(config);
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
      triggerHighlightedAddress(id);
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

  const handleSave = async (formData: AddressFormSubmission) => {
    if (!user) return;
    try {
      const { isDefault: requestedDefault, ...addressData } = formData;

      if (editingAddress) {
        const updated = await addressService.updateAddress(editingAddress.id, {
          ...addressData,
          isDefault: requestedDefault,
          userId: user.id,
        });
        setAddresses((current) =>
          current.map((address) =>
            address.id === updated.id
              ? updated
              : updated.isDefault
                ? { ...address, isDefault: false }
                : address,
          ),
        );
        triggerHighlightedAddress(updated.id);
        toast.success("Address updated successfully!");
      } else {
        const created = await addressService.addAddress({
          ...addressData,
          userId: user.id,
          isDefault: requestedDefault || addresses.length === 0 || searchParams.makeDefault === true,
        });
        if (created?.id) triggerHighlightedAddress(created.id);
        toast.success("Address added successfully!");
      }

      setShowModal(false);
      setEditingAddress(null);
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

      <main className="w-full bg-[#fbfcf9] min-h-[calc(100vh-80px)] pt-16 md:pt-20">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-10">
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
          <div className="mb-4 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between md:mb-10">
            <div className="flex items-center gap-4">
              <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-green-100 text-green-700 sm:flex"><MapPin size={30} strokeWidth={2.5} /></span>
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight text-gray-950 md:text-4xl">My Addresses</h1>
              </div>
              <button
              type="button"
              onClick={() => handleOpenAddModal()}
              className="inline-flex w-[45%] h-7 gap-1 ml-auto items-center justify-center rounded-xl bg-green-800 text-sm font-bold text-white shadow-md transition hover:bg-green-900 sm:w-auto md:px-7 md:py-4 md:text-lg"
            >
              <Plus size={20} strokeWidth={2.5} />
              <span>Add New Address</span>
            </button>
            </div>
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
                onClick={() => handleOpenAddModal()}
                className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-xs font-bold shadow-md cursor-pointer hover:bg-primary-container transition-all"
              >
                Add First Address
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:gap-5">
              {addresses.map((addr) => {
                const geo = addressService.validateDeliveryServiceability(
                  addr,
                  deliveryConfig
                );
                return (
                  <div
                    key={addr.id}
                    data-testid={`saved-address-card-${addr.id}`}
                    className={`grid grid-cols-[32px_minmax(0,1fr)] gap-2.5 rounded-2xl border p-3 shadow-sm transition-colors sm:grid-cols-[76px_minmax(0,1fr)] sm:gap-5 sm:p-6 ${
                      highlightedAddressId === addr.id ? "action-card-flash ring-2 ring-emerald-400/50 " : ""
                    }${addr.isDefault ? "border-green-200 bg-green-50/70" : "border-gray-200 bg-white"}`}
                  >
                    <span className={`flex h-7 w-7 mt-0.5 items-center justify-center self-start rounded-xl sm:h-16 sm:w-16 sm:rounded-2xl ${addr.tag === "Home" ? "bg-green-100 text-green-700" : addr.tag === "Work" ? "bg-amber-100 text-amber-700" : "bg-violet-100 text-violet-700"}`}>
                      {addr.tag === "Home" ? (
                        <Home className="h-4 w-4 sm:h-6 sm:w-6" />
                      ) : addr.tag === "Work" ? (
                        <BriefcaseBusiness className="h-4 w-4 sm:h-6 sm:w-6" />
                      ) : (
                        <MapPin className="h-4 w-4 sm:h-6 sm:w-6" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="mb-1 flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <h3 className="text-lg font-extrabold text-gray-950 sm:text-xl leading-tight">
                            {formatAddressTagLabel(addr)}
                          </h3>
                          {addr.tag === "Other" && addr.customLabel && (
                            <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                              Other
                            </span>
                          )}
                          {addr.isDefault && (
                            <span
                              className={`rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-bold text-green-800 ${
                                highlightedAddressId === addr.id ? "action-badge-stamp" : ""
                              }`}
                            >
                              Default
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(addr)}
                            aria-label={`Edit ${addr.tag.toLowerCase()} address`}
                            className="flex h-7 w-7 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-700 shadow-sm hover:bg-gray-50 cursor-pointer"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(addr.id)}
                            aria-label={`Delete ${addr.tag.toLowerCase()} address`}
                            className="flex h-7 w-7 items-center justify-center rounded-xl border border-gray-200 bg-white text-red-600 shadow-sm hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                      <p className="text-sm leading-relaxed text-gray-700 sm:text-base">
                        {formatAddressLines(addr)}
                      </p>
                      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-gray-700">
                        <span className="inline-flex items-center gap-2">
                          <Phone size={16} />
                          {addr.phone}
                        </span>
                        {addr.alternatePhone && (
                          <span className="text-xs text-gray-500">
                            Alt: {addr.alternatePhone}
                          </span>
                        )}
                      </p>
                      {addr.deliveryInstructions && (
                        <p className="mt-1 text-xs text-gray-600">
                          Note: {addr.deliveryInstructions}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className={`flex items-center gap-1.5 text-xs font-semibold ${geo.eligible ? "text-green-700" : "text-red-700"}`}>
                          {geo.eligible ? <ShieldCheck size={16} /> : <CircleAlert size={16} />}
                          {geo.eligible ? "In service area" : "Outside service area"}
                          <span className="ml-1 font-normal text-gray-500">{deliveryConfig.deliveryZones.length > 0 ? "" : `· ${geo.distanceKm} km`}</span>
                        </p>
                        {addr.isDefault ? (
                          <span className="hidden items-center gap-1.5 text-xs font-bold text-green-800 sm:inline-flex sm:text-sm">
                            <CheckCircle2 size={17} />
                            Default Address
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetDefault(addr.id)}
                            className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-gray-700 hover:text-green-700 sm:text-sm cursor-pointer"
                          >
                            <Circle size={14} />
                            <span>Set as Default</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      <AddressFormModal
        isOpen={showModal}
        modalKey={editingAddress ? `edit-${editingAddress.id}` : `add-${pendingUrlCoords?.lat ?? 0}-${pendingUrlCoords?.lng ?? 0}`}
        title={editingAddress ? "Edit Delivery Address" : "Add New Delivery Location"}
        submitLabel={editingAddress ? "Save Changes" : "Save Location"}
        deliveryConfig={deliveryConfig}
        initialValues={modalInitialValues}
        externalResolvedAddress={urlResolvedAddress}
        onClose={() => setShowModal(false)}
        onSubmit={handleSave}
      />

      <StoreFooter />
      <BottomNav />
    </div>
  );
}
