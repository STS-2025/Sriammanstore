import { useState, useEffect, useRef } from "react";
import { createFileRoute, Link, useSearch, useNavigate, useRouterState } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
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
import { LazyLocationPinPicker, type LocationCoordinates } from "../components/location/LazyLocationPinPicker";
import { useTransientValue } from "../hooks/useTransientAction";
import {
  reverseGeocodeCoordinates,
  type ResolvedPostalAddress,
} from "../services/reverseGeocodingService";
import {
  extractAddressFormPatch,
  formatAddressLines,
  formatAddressTagLabel,
  mergeUniqueStreetParts,
} from "../lib/addressFormUtils";
import { getSettledCurrentPosition } from "../lib/geolocationUtils";
import {
  extractIndianNationalDigits,
  formatStoredIndianPhone,
  validatePhoneNumber,
} from "../services/phoneVerificationService";
import {
  ArrowLeft,
  BriefcaseBusiness,
  CheckCircle2,
  Circle,
  CircleAlert,
  Home,
  LocateFixed,
  MapPin,
  MapPinned,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";

export const Route = createFileRoute("/addresses")({
  validateSearch: (
    search: Record<string, unknown>
  ): {
    redirect?: string | undefined;
    action?: string | undefined;
    addressId?: string | undefined;
    lat?: number | undefined;
    lng?: number | undefined;
    makeDefault?: boolean | undefined;
  } => ({
    redirect: typeof search["redirect"] === "string" ? search["redirect"] : undefined,
    action: typeof search["action"] === "string" ? search["action"] : undefined,
    addressId: typeof search["addressId"] === "string" ? search["addressId"] : undefined,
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
  const currentPath = useRouterState({ select: (state) => state.location.pathname });
  const { user, isLoading: authLoading, isResolvingIdentity } = useAuth();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressesError, setAddressesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [deliveryConfig, setDeliveryConfig] =
    useState<StoreDeliverySettings>(DEFAULT_DELIVERY_SETTINGS);
  const [highlightedAddressId, triggerHighlightedAddress] = useTransientValue<string>(1400);
  const handledAddressActionRef = useRef("");

  // Modal state
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [addFlowStep, setAddFlowStep] = useState<"closed" | "choice" | "map" | "details">("closed");
  const [selectedLocation, setSelectedLocation] = useState<LocationCoordinates | null>(null);
  const [resolvedLocationAddress, setResolvedLocationAddress] = useState<ResolvedPostalAddress | null>(null);
  const [isLocatingForAdd, setIsLocatingForAdd] = useState(false);
  const [allowAddPinMovement, setAllowAddPinMovement] = useState(true);
  const [newAddressHouseNo, setNewAddressHouseNo] = useState("");
  const [newAddressLandmark, setNewAddressLandmark] = useState("");
  const [newAddressBuilding, setNewAddressBuilding] = useState("");
  const [newAddressFloor, setNewAddressFloor] = useState("");
  const [newAddressPhone, setNewAddressPhone] = useState(() =>
    extractIndianNationalDigits(user?.verifiedPhone || user?.phone),
  );
  const [isSavingNewAddress, setIsSavingNewAddress] = useState(false);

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
    setSelectedLocation(validPosition);
    setAllowAddPinMovement(true);
    setResolvedLocationAddress(null);
    setNewAddressHouseNo("");
    setNewAddressLandmark("");
    setNewAddressBuilding("");
    setNewAddressFloor("");
    setNewAddressPhone(extractIndianNationalDigits(user?.verifiedPhone || user?.phone));
    setAddFlowStep(validPosition ? "map" : "choice");
    void settingsService
      .getDeliveryConfiguration({ forceRefresh: true })
      .then((freshConfig) => {
        setDeliveryConfig(freshConfig);
      })
      .catch(() => {});
  };

  const handleOpenEditModal = (address: Address) => {
    setEditingAddress(address);
    setAllowAddPinMovement(true);
    setSelectedLocation({ lat: address.lat || 0, lng: address.lng || 0 });
    setResolvedLocationAddress({
      houseNo: address.houseNo,
      street: address.street,
      city: address.city,
      state: address.state || deliveryConfig.serviceAreaState,
      pincode: address.pincode,
      landmark: address.landmark ?? "",
      formattedAddress: formatAddressLines(address),
    });
    setNewAddressHouseNo(address.houseNo);
    setNewAddressBuilding(address.buildingFloor ?? "");
    setNewAddressFloor("");
    setNewAddressLandmark(address.landmark ?? "");
    setNewAddressPhone(extractIndianNationalDigits(address.phone));
    setAddFlowStep("details");
    void settingsService
      .getDeliveryConfiguration({ forceRefresh: true })
      .then((freshConfig) => {
        setDeliveryConfig(freshConfig);
      })
      .catch(() => {});
  };

  const handleTrackCurrentLocation = async () => {
    setAllowAddPinMovement(false);
    setSelectedLocation(null);
    setResolvedLocationAddress(null);
    setAddFlowStep("map");
    setIsLocatingForAdd(true);
    try {
      const { coords } = await getSettledCurrentPosition();
      setSelectedLocation({ lat: coords.latitude, lng: coords.longitude });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not get your location. You can still pin it on the map.",
      );
    } finally {
      setIsLocatingForAdd(false);
    }
  };

  const handleAcceptSelectedLocation = () => {
    if (!selectedLocation) {
      toast.error("Choose a point on the map first.");
      return;
    }
    if (!resolvedLocationAddress) {
      toast.error("Please wait while we find the address for this location.");
      return;
    }
    const addressPatch = extractAddressFormPatch(resolvedLocationAddress);
    if (!editingAddress) {
      setNewAddressHouseNo("");
      setNewAddressLandmark(addressPatch.landmark ?? "");
      setNewAddressBuilding("");
      setNewAddressFloor("");
      setNewAddressPhone(extractIndianNationalDigits(user?.verifiedPhone || user?.phone));
    }
    setAddFlowStep("details");
  };

  const handleSaveTrackedAddress = async () => {
    if (!user || !selectedLocation || !resolvedLocationAddress) return;
    const phoneValidation = validatePhoneNumber(newAddressPhone);
    if (!phoneValidation.valid) {
      toast.error(phoneValidation.error || "Please enter a valid phone number.");
      return;
    }

    const addressPatch = extractAddressFormPatch(resolvedLocationAddress);
    const houseNo = newAddressHouseNo.trim();
    const street = mergeUniqueStreetParts(
      [addressPatch.street, resolvedLocationAddress.formattedAddress],
      [houseNo, addressPatch.city, addressPatch.state, addressPatch.pincode],
    );
    const landmark = mergeUniqueStreetParts(
      [newAddressLandmark],
      [houseNo, addressPatch.street, addressPatch.city, addressPatch.state, addressPatch.pincode],
      1,
    );
    const buildingFloor = mergeUniqueStreetParts(
      [newAddressBuilding, newAddressFloor],
      [houseNo, street, landmark, addressPatch.city, addressPatch.state, addressPatch.pincode],
      4,
    );
    if (!street && !addressPatch.city) {
      toast.error("The selected location did not return enough address details. Please choose another point.");
      return;
    }

    setIsSavingNewAddress(true);
    try {
      let savedAddressId = "";
      const addressData: Omit<Address, "id" | "userId"> = {
        tag: editingAddress?.tag ?? "Home",
        customLabel: editingAddress?.customLabel ?? "",
        name: editingAddress?.name || user.name || "",
        phone: formatStoredIndianPhone(newAddressPhone),
        alternatePhone: editingAddress?.alternatePhone ?? "",
        houseNo,
        buildingFloor,
        street,
        landmark,
        city: addressPatch.city ?? "",
        state: addressPatch.state || deliveryConfig.serviceAreaState,
        pincode: addressPatch.pincode ?? "",
        deliveryInstructions: editingAddress?.deliveryInstructions ?? "",
        lat: selectedLocation.lat,
        lng: selectedLocation.lng,
        isDefault: editingAddress?.isDefault ?? (addresses.length === 0 || searchParams.makeDefault === true),
      };

      if (editingAddress) {
        const updated = await addressService.updateAddress(editingAddress.id, {
          ...addressData,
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
        savedAddressId = updated.id;
        triggerHighlightedAddress(updated.id);
        toast.success("Address updated successfully!");
      } else {
        const created = await addressService.addAddress({
          ...addressData,
          userId: user.id,
        });
        savedAddressId = created.id;
        if (created?.id) triggerHighlightedAddress(created.id);
        toast.success("Address added successfully!");
      }

      setAddFlowStep("closed");
      setEditingAddress(null);
      if (searchParams.redirect) {
        navigate({
          to: searchParams.redirect as any,
          ...(searchParams.redirect === "/cart" && savedAddressId
            ? { search: { savedAddressId } as any }
            : {}),
        });
      } else {
        await loadAddresses();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to add address.");
    } finally {
      setIsSavingNewAddress(false);
    }
  };

  useEffect(() => {
    if (currentPath !== "/addresses") {
      handledAddressActionRef.current = "";
      return;
    }
    if (searchParams.action === "edit" && searchParams.addressId) {
      const actionKey = `edit:${searchParams.addressId}`;
      const address = addresses.find((item) => item.id === searchParams.addressId);
      if (address && handledAddressActionRef.current !== actionKey) {
        handledAddressActionRef.current = actionKey;
        handleOpenEditModal(address);
      }
      return;
    }

    if (searchParams.action === "add" || searchParams.action === "new") {
      const actionKey = `new:${searchParams.lat ?? ""}:${searchParams.lng ?? ""}`;
      if (handledAddressActionRef.current === actionKey) return;
      handledAddressActionRef.current = actionKey;
      const position =
        searchParams.lat !== undefined && searchParams.lng !== undefined
          ? { lat: searchParams.lat, lng: searchParams.lng }
          : undefined;
      handleOpenAddModal(position);
    }
  }, [currentPath, searchParams.action, searchParams.addressId, searchParams.lat, searchParams.lng, addresses]);

  useEffect(() => {
    if (
      addFlowStep !== "map" ||
      !selectedLocation ||
      !Number.isFinite(selectedLocation.lat) ||
      !Number.isFinite(selectedLocation.lng) ||
      (selectedLocation.lat === 0 && selectedLocation.lng === 0)
    ) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      void reverseGeocodeCoordinates(selectedLocation)
        .then((address) => {
          if (active) setResolvedLocationAddress(address);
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
  }, [addFlowStep, selectedLocation]);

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

  if ((authLoading || isResolvingIdentity) && !user) {
    return <StoreLoadingScreen routePath="/addresses" label="Restoring your session…" />;
  }

  if (user && loading) {
    return <StoreLoadingScreen routePath="/addresses" />;
  }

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
        <div className="max-w-[1200px] mx-auto px-4 pt-3 sm:px-6 lg:px-8 py-6 md:py-10">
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
              className="inline-flex w-[45%] h-7 gap-1 ml-auto items-center justify-center rounded-xl bg-primary text-sm font-bold text-white shadow-md transition hover:bg-green-900 sm:w-auto md:px-7 md:py-4 md:text-lg"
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

      {addFlowStep === "choice" && (
        <div className="fixed inset-0 z-100 flex items-center justify-center bg-black/50 p-4" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-address-method-title"
            className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl sm:p-7"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="add-address-method-title" className="text-xl font-extrabold text-gray-950">
                  Add a delivery location
                </h2>
                <p className="mt-1 text-sm text-gray-600">Choose how you want to set your location.</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setAddFlowStep("closed")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
              >
                <X size={20} />
              </button>
            </div>
            <div className="grid gap-3">
              <button
                type="button"
                onClick={() => void handleTrackCurrentLocation()}
                className="flex items-center gap-4 rounded-2xl border border-green-200 bg-green-50 p-4 text-left transition hover:border-green-400 hover:bg-green-100"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-green-700 text-white">
                  <LocateFixed size={24} />
                </span>
                <span>
                  <span className="block font-bold text-gray-950">Track current location</span>
                  <span className="mt-0.5 block text-sm text-gray-600">Use your device location and confirm it on a map.</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAllowAddPinMovement(true);
                  setSelectedLocation(null);
                  setResolvedLocationAddress(null);
                  setAddFlowStep("map");
                }}
                className="flex items-center gap-4 rounded-2xl border border-gray-200 bg-white p-4 text-left transition hover:border-green-400 hover:bg-green-50"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gray-100 text-green-800">
                  <MapPinned size={24} />
                </span>
                <span>
                  <span className="block font-bold text-gray-950">Pin on map</span>
                  <span className="mt-0.5 block text-sm text-gray-600">Search or move the pin to your delivery location.</span>
                </span>
              </button>
            </div>
          </section>
        </div>
      )}

      {addFlowStep === "map" && (
        <section
          className="fixed inset-0 z-110 flex h-dvh flex-col bg-white"
          role="dialog"
          aria-modal="true"
          aria-labelledby="address-map-title"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-gray-200 px-4 py-3 sm:px-6">
            <button
              type="button"
              aria-label="Back"
              onClick={() => setAddFlowStep(editingAddress ? "details" : "choice")}
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100"
            >
              <ArrowLeft size={21} />
            </button>
            <div className="min-w-0 flex-1">
              <h2 id="address-map-title" className="font-extrabold text-gray-950">Choose your location</h2>
              <p className="text-xs text-gray-600">
                {allowAddPinMovement
                  ? "Move the pin until it marks your delivery point."
                  : "Your current location is marked on the map."}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close map"
              onClick={() => {
                setAddFlowStep("closed");
                setEditingAddress(null);
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100"
            >
              <X size={21} />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-6">
            <div className="mx-auto max-w-4xl">
              {isLocatingForAdd && (
                <p className="mb-2 flex items-center gap-2 text-sm font-medium text-green-800" role="status">
                  <LocateFixed size={16} className="animate-pulse" /> Finding your current location…
                </p>
              )}
              <LazyLocationPinPicker
                position={selectedLocation}
                allowPinMovement={allowAddPinMovement}
                defaultCenter={deliveryConfig.storeCoordinates}
                onChange={(position) => {
                  setSelectedLocation(position);
                  setResolvedLocationAddress(null);
                }}
                onAddressResolved={setResolvedLocationAddress}
                mapClassName="h-[68vh] min-h-[380px] w-full overflow-hidden rounded-2xl border border-gray-200 sm:h-[64vh]"
                showAddressPreview={false}
              />
            </div>
          </div>
          <div className="shrink-0 border-t border-gray-200 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(0,0,0,0.06)] sm:px-6">
            <div className="mx-auto max-w-4xl">
              <p className="mb-1 text-xl font-bold uppercase tracking-wide text-gray-600">
              {resolvedLocationAddress ?
                  "Selected address" : ""
              }</p>
              <p className="mb-3 min-h-10 text-xl font-semibold leading-5 text-gray-900" aria-live="polite">
                {resolvedLocationAddress?.formattedAddress ||
                  (resolvedLocationAddress
                    ? [resolvedLocationAddress.street, resolvedLocationAddress.area, resolvedLocationAddress.city, resolvedLocationAddress.state, resolvedLocationAddress.pincode]
                        .filter(Boolean)
                        .join(", ")
                    : selectedLocation
                      ? "Finding the address for this pin…"
                      : "Use current location or tap the map to select a point.")}
              </p>
              <button
                type="button"
                onClick={handleAcceptSelectedLocation}
                disabled={!selectedLocation || !resolvedLocationAddress || isLocatingForAdd}
                className="w-full rounded-xl bg-green-800 px-5 py-3 font-bold text-white transition hover:bg-green-900 disabled:cursor-not-allowed disabled:bg-gray-300"
              >
                Accept this location
              </button>
            </div>
          </div>
        </section>
      )}

      {addFlowStep === "details" && resolvedLocationAddress && selectedLocation && (
        <section
          className="fixed inset-0 z-110 flex h-dvh flex-col bg-[#fbfcf9]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="address-details-title"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-4 py-3 sm:px-6">
            <button
              type="button"
              aria-label={editingAddress ? "Back to addresses" : "Back to map"}
              onClick={() => {
                if (editingAddress) {
                  setAddFlowStep("closed");
                  setEditingAddress(null);
                } else {
                  setAddFlowStep("map");
                }
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100"
            >
              <ArrowLeft size={21} />
            </button>
            <div className="min-w-0 flex-1">
              <h2 id="address-details-title" className="font-extrabold text-gray-950">
                {editingAddress ? "Edit address details" : "Add address details"}
              </h2>
              <p className="text-xs text-gray-600">
                {editingAddress ? "Update your delivery details and location." : "Your location pin and coordinates are included."}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close address details"
              onClick={() => {
                setAddFlowStep("closed");
                setEditingAddress(null);
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100"
            >
              <X size={21} />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6">
            <form
              id="tracked-address-details-form"
              className="mx-auto max-w-xl space-y-3 sm:space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                void handleSaveTrackedAddress();
              }}
            >
              <div className="border-b border-gray-200 pb-1">
                <h3 className="text-sm font-extrabold text-gray-900 sm:text-base">Address details</h3>
              </div>
              <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="new-address-house-no">
                House / door number
                <input
                  id="new-address-house-no"
                  value={newAddressHouseNo}
                  onChange={(event) => setNewAddressHouseNo(event.target.value)}
                  placeholder="e.g. 14/2, Door 3B"
                  autoComplete="address-line1"
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-normal outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-700/15 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm"
                />
              </label>
              
              <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="new-address-building">
                Apartment / Building No <span className="font-normal text-gray-500">(Optional)</span>
                <input
                  id="new-address-building"
                  value={newAddressBuilding}
                  onChange={(event) => setNewAddressBuilding(event.target.value)}
                  placeholder="e.g. Amman Apartments, Block B"
                  autoComplete="address-line2"
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-normal outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-700/15 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm"
                />
              </label>
              <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="new-address-floor">
                Floor No <span className="font-normal text-gray-500">(Optional)</span>
                <input
                  id="new-address-floor"
                  value={newAddressFloor}
                  onChange={(event) => setNewAddressFloor(event.target.value)}
                  placeholder="e.g. 2nd Floor"
                  autoComplete="off"
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-normal outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-700/15 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm"
                />
              </label>
              <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="new-address-full-line">
                Full address
                <textarea
                  id="new-address-full-line"
                  value={resolvedLocationAddress.formattedAddress || formatAddressLines({
                    houseNo: resolvedLocationAddress.houseNo,
                    street: extractAddressFormPatch(resolvedLocationAddress).street ?? resolvedLocationAddress.street,
                    landmark: resolvedLocationAddress.landmark ?? "",
                    city: resolvedLocationAddress.city,
                    state: resolvedLocationAddress.state ?? "",
                    pincode: resolvedLocationAddress.pincode,
                  })}
                  readOnly
                  rows={2}
                  className="mt-1 w-full resize-none rounded-lg border border-gray-300 bg-gray-100 px-3 py-2 text-xs font-normal leading-4 text-gray-700 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm sm:leading-6"
                />
              </label>
              <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="new-address-landmark">
                Landmark / Nearby Places <span className="font-normal text-gray-500">(Optional)</span>
                <input
                  id="new-address-landmark"
                  value={newAddressLandmark}
                  onChange={(event) => setNewAddressLandmark(event.target.value)}
                  placeholder="e.g. Near the bus stand"
                  autoComplete="off"
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-normal outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-700/15 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm"
                />
              </label>
              <p className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-[11px] text-green-900 sm:rounded-xl sm:text-xs">
                <MapPin size={13} className="shrink-0" />
                Coordinates: {selectedLocation.lat.toFixed(6)}, {selectedLocation.lng.toFixed(6)}
              </p>
              <div className="border-b border-gray-200 pb-1 pt-1">
                <h3 className="text-sm font-extrabold text-gray-900 sm:text-base">Contact details</h3>
              </div>
              <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="new-address-phone">
                Phone number
                <div className="mt-1 flex items-center rounded-lg border border-gray-300 bg-white focus-within:border-green-700 focus-within:ring-2 focus-within:ring-green-700/15 sm:mt-2 sm:rounded-xl">
                  <span className="border-r border-gray-200 px-3 py-2 text-xs text-gray-500 sm:py-3 sm:text-sm">+91</span>
                  <input
                    id="new-address-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={newAddressPhone}
                    onChange={(event) => setNewAddressPhone(extractIndianNationalDigits(event.target.value))}
                    className="min-w-0 flex-1 rounded-r-lg px-3 py-2 text-xs font-normal outline-none sm:rounded-r-xl sm:py-3 sm:text-sm"
                  />
                </div>
              </label>
            </form>
          </div>
          <footer className="shrink-0 border-t border-gray-200 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
            <div className="mx-auto max-w-xl">
              <button
                type="submit"
                form="tracked-address-details-form"
                disabled={isSavingNewAddress}
                className="w-full rounded-xl bg-green-800 px-5 py-3 font-bold text-white transition hover:bg-green-900 disabled:cursor-wait disabled:opacity-60"
              >
                {isSavingNewAddress ? "Saving address…" : editingAddress ? "Save changes" : "Save address"}
              </button>
            </div>
          </footer>
        </section>
      )}

      <StoreFooter />
      <BottomNav />
    </div>
  );
}
