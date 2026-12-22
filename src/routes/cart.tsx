import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
import { WishlistHeartButton } from "../components/product/WishlistHeartButton";
import {
  WishlistImageAnimationOverlay,
  WISHLIST_IMAGE_ANIMATION_DURATION_MS,
} from "../components/product/WishlistImageAnimationOverlay";
import { ProductNameSlider } from "../components/product/ProductNameSlider";
import { ScrollableListContainer } from "../components/ui/ScrollableListContainer";
import { SmartImage } from "../components/ui/SmartImage";
import { CheckoutProgressBar } from "../components/checkout/CheckoutProgressBar";
import { useCart, type VerifiedOrderDeliveryPhoneState } from "../context/CartContext";
import { PhoneVerificationModal } from "../components/auth/PhoneVerificationModal";
import { useAuth } from "../context/AuthContext";
import { useWishlist } from "../context/WishlistContext";
import { useLanguage } from "../context/LanguageContext";
import { productService } from "../services/productService";
import { applyCatalogUpdateToProductList } from "../services/catalogDataSource";
import { addressService } from "../services/addressService";
import {
  DEFAULT_INDIA_COUNTRY_CODE,
  extractIndianNationalDigits,
  formatStoredIndianPhone,
  sanitizeIndianPhoneInput,
  validatePhoneNumber,
} from "../services/phoneVerificationService";
import { authManager } from "../services/authAdapter";
import { settingsService, DEFAULT_DELIVERY_SETTINGS, type StoreDeliverySettings } from "../services/settingsService";
import { getBookableDeliverySlots } from "../lib/deliverySlots";
import { getSettledCurrentPosition } from "../lib/geolocationUtils";
import { LazyLocationPinPicker, type LocationCoordinates } from "../components/location/LazyLocationPinPicker";
import {
  LocationPermissionDialog,
  isGeolocationPermissionDenied,
} from "../components/location/LocationPermissionDialog";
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
import type { Address, DeliverySlot, Product } from "../types";
import { toast } from "sonner";
import { useTransientValue } from "../hooks/useTransientAction";

export const Route = createFileRoute("/cart")({
  head: () => ({
    meta: [
      { title: "Review Cart — Sriman Smart Store" },
      { name: "description", content: "Review your farm fresh items before checkout." },
    ],
  }),
  component: CartPage,
});

export function CartPage() {
  const {
    items,
    isLoading,
    cartError,
    isGuestCartSyncing,
    guestCartSyncError,
    syncGuestCart,
    cartCount,
    cartSubtotal,
    cartTotalSavings,
    deliverySpeed,
    finalTotal,
    standardDeliveryFee,
    expressDeliveryFee,
    isExpressDeliveryAvailable,
    setIsExpressAddressEligible,
    checkoutSettings,
    selectedAddressId,
    pinnedAddress,
    recipientPhone: contextRecipientPhone,
    recipientName: contextRecipientName,
    verifiedOrderDeliveryPhone: contextVerifiedDeliveryPhone,
    selectedSlotId,
    setDeliverySpeed,
    setSelectedAddressId,
    setPinnedAddress,
    setRecipientPhone: setContextRecipientPhone,
    setRecipientName: setContextRecipientName,
    setVerifiedOrderDeliveryPhone: setContextVerifiedDeliveryPhone,
    setSelectedSlotId,
    updateQty,
    removeFromCart,
    clearCart,
    addToCart,
    refreshCart,
  } = useCart();
  const {
    user,
    firebaseUser,
    identityNotice,
    isLoading: authLoading,
    isResolvingIdentity,
    refreshUser,
  } = useAuth();
  const { addToWishlist, isWishlisted } = useWishlist();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [quickAddProducts, setQuickAddProducts] = useState<Product[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [isAddressesLoading, setIsAddressesLoading] = useState(false);
  const [addressesLoadedForUser, setAddressesLoadedForUser] = useState<string | null>(null);
  const [configuredDeliverySlots, setConfiguredDeliverySlots] = useState<DeliverySlot[]>([]);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [deliveryConfig, setDeliveryConfig] = useState<StoreDeliverySettings>(DEFAULT_DELIVERY_SETTINGS);
  const deliverySlots = useMemo(
    () => getBookableDeliverySlots(configuredDeliverySlots, currentTime),
    [configuredDeliverySlots, currentTime],
  );
  const activeStandardSlot = useMemo(
    () => deliverySlots.find((slot) => slot.id === selectedSlotId) ?? deliverySlots[0] ?? null,
    [deliverySlots, selectedSlotId],
  );
  const [isDeliverySlotMenuOpen, setIsDeliverySlotMenuOpen] = useState(false);
  const deliverySlotMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isDeliverySlotMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        deliverySlotMenuRef.current &&
        !deliverySlotMenuRef.current.contains(event.target as Node)
      ) {
        setIsDeliverySlotMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsDeliverySlotMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDeliverySlotMenuOpen]);

  // Add/Edit Address & Pin-Pointed Location Modal State
  const [showPinnedAddressPicker, setShowPinnedAddressPicker] = useState(false);
  const [showCurrentLocationAddressNotice, setShowCurrentLocationAddressNotice] = useState(false);
  const [pinnedAddressStage, setPinnedAddressStage] = useState<"tracking" | "choice" | "map" | "details">("choice");
  const [savePinnedLocationAsAddress, setSavePinnedLocationAsAddress] = useState(false);
  const [editingSavedAddress, setEditingSavedAddress] = useState<Address | null>(null);
  const [isSavingPinnedAddress, setIsSavingPinnedAddress] = useState(false);
  const [pinnedCoordinates, setPinnedCoordinates] = useState<LocationCoordinates | null>(null);
  const [resolvedPinnedAddress, setResolvedPinnedAddress] = useState<ResolvedPostalAddress | null>(null);
  const [pinnedLocationAccuracyMeters, setPinnedLocationAccuracyMeters] = useState<number | null>(null);
  const [isPreparingPinnedAddress, setIsPreparingPinnedAddress] = useState(false);
  const [pinnedHouseRoomNo, setPinnedHouseRoomNo] = useState("");
  const [pinnedApartmentNo, setPinnedApartmentNo] = useState("");
  const [pinnedFloor, setPinnedFloor] = useState("");
  const [pinnedLandmarkInput, setPinnedLandmarkInput] = useState("");
  const [pinnedAddressPhone, setPinnedAddressPhone] = useState(() =>
    extractIndianNationalDigits(user?.verifiedPhone || user?.phone),
  );
  const [isGettingPinnedLocation, setIsGettingPinnedLocation] = useState(false);
  const [showLocationPermissionModal, setShowLocationPermissionModal] = useState(false);
  const [highlightedCartAddressId, triggerHighlightedCartAddress] = useTransientValue<string>(1300);
  const [movedQuickProductId, triggerMovedQuickProduct] = useTransientValue<string>(1300);
  const [poppedCartQtyItemId, triggerPoppedCartQty] = useTransientValue<string>(340);
  const [justWishlistedCartItemId, triggerJustWishlistedCartItem] = useTransientValue<string>(
    WISHLIST_IMAGE_ANIMATION_DURATION_MS,
  );

  // Recipient phone verification state (Cart -> Checkout)
  const [localVerifiedDeliveryPhone, setLocalVerifiedDeliveryPhone] =
    useState<VerifiedOrderDeliveryPhoneState | null>(null);
  const accountPhoneDigits = useMemo(
    () => extractIndianNationalDigits(user?.verifiedPhone || user?.phone),
    [user?.phone, user?.verifiedPhone]
  );
  const accountVerifiedDigits = useMemo(
    () => (user?.phoneVerified ? extractIndianNationalDigits(user.verifiedPhone || user.phone) : ""),
    [user?.phone, user?.phoneVerified, user?.verifiedPhone]
  );
  const [useDifferentRecipient, setUseDifferentRecipient] = useState<boolean>(() => {
    const contextDigits = extractIndianNationalDigits(contextRecipientPhone);
    const savedAccountDigits = extractIndianNationalDigits(user?.verifiedPhone || user?.phone);
    return Boolean(
      contextRecipientName?.trim() ||
        (contextDigits && contextDigits !== savedAccountDigits),
    );
  });
  const [recipientNameInput, setRecipientNameInput] = useState(() => contextRecipientName || "");
  const [recipientDigitsInput, setRecipientDigitsInput] = useState(() => {
    const contextDigits = extractIndianNationalDigits(contextRecipientPhone);
    const savedAccountDigits = extractIndianNationalDigits(user?.verifiedPhone || user?.phone);
    if (contextRecipientName?.trim()) return contextDigits;
    return contextDigits && contextDigits !== savedAccountDigits ? contextDigits : "";
  });
  const [showRecipientOtpModal, setShowRecipientOtpModal] = useState(false);
  const hasEditedRecipientPhoneRef = useRef(false);
  const prevRecipientUserIdRef = useRef<string | undefined>(user?.id);

  useEffect(() => {
    if (prevRecipientUserIdRef.current !== user?.id) {
      prevRecipientUserIdRef.current = user?.id;
      hasEditedRecipientPhoneRef.current = false;
      const contextDigits = extractIndianNationalDigits(contextRecipientPhone);
      const nextDifferent = Boolean(
        contextRecipientName?.trim() ||
          (contextDigits && contextDigits !== accountPhoneDigits),
      );
      setUseDifferentRecipient(nextDifferent);
      setRecipientNameInput(nextDifferent ? contextRecipientName || "" : "");
      setRecipientDigitsInput(nextDifferent ? contextDigits : "");
      return;
    }

    if (!useDifferentRecipient) {
      const targetPhone =
        accountPhoneDigits.length === 10 ? formatStoredIndianPhone(accountPhoneDigits) : "";
      if ((contextRecipientPhone || "") !== targetPhone) {
        setContextRecipientPhone?.(targetPhone);
      }
      if (contextRecipientName) {
        setContextRecipientName?.("");
      }
      return;
    }

    if (hasEditedRecipientPhoneRef.current) return;

    const fromContext = extractIndianNationalDigits(contextRecipientPhone);
    if (fromContext && fromContext !== accountPhoneDigits) {
      setRecipientDigitsInput(fromContext);
    }
    if (contextRecipientName) {
      setRecipientNameInput(contextRecipientName);
    }
  }, [
    accountPhoneDigits,
    contextRecipientName,
    contextRecipientPhone,
    setContextRecipientName,
    setContextRecipientPhone,
    useDifferentRecipient,
    user?.id,
  ]);

  const verifiedOrderDeliveryPhone =
    contextVerifiedDeliveryPhone !== undefined
      ? contextVerifiedDeliveryPhone
      : localVerifiedDeliveryPhone;
  const activeRecipientDigits = useDifferentRecipient ? recipientDigitsInput : accountPhoneDigits;
  const recipientPhoneValidation = useMemo(
    () => validatePhoneNumber(activeRecipientDigits, DEFAULT_INDIA_COUNTRY_CODE),
    [activeRecipientDigits]
  );
  const hasValidRecipientDigits =
    activeRecipientDigits.length === 10 && recipientPhoneValidation.valid;
  const matchesAccountVerifiedPhone = Boolean(
    user?.phoneVerified &&
      hasValidRecipientDigits &&
      accountVerifiedDigits &&
      activeRecipientDigits === accountVerifiedDigits
  );
  const matchesOtpVerifiedDeliveryPhone = Boolean(
    hasValidRecipientDigits &&
      verifiedOrderDeliveryPhone &&
      activeRecipientDigits ===
        extractIndianNationalDigits(verifiedOrderDeliveryPhone.verifiedPhone)
  );
  const isRecipientPhoneVerified = Boolean(
    hasValidRecipientDigits && (matchesAccountVerifiedPhone || matchesOtpVerifiedDeliveryPhone)
  );

  const handleToggleDifferentRecipient = useCallback(
    (checked: boolean) => {
      hasEditedRecipientPhoneRef.current = true;
      setUseDifferentRecipient(checked);
      setRecipientNameInput("");
      setRecipientDigitsInput("");
      setContextRecipientName?.("");
      setLocalVerifiedDeliveryPhone(null);
      setContextVerifiedDeliveryPhone?.(null);
      if (checked) {
        setContextRecipientPhone?.("");
      } else {
        setContextRecipientPhone?.(
          accountPhoneDigits.length === 10 ? formatStoredIndianPhone(accountPhoneDigits) : "",
        );
      }
    },
    [
      accountPhoneDigits,
      setContextRecipientName,
      setContextRecipientPhone,
      setContextVerifiedDeliveryPhone,
    ]
  );

  const handleRecipientNameChange = useCallback(
    (rawValue: string) => {
      hasEditedRecipientPhoneRef.current = true;
      setRecipientNameInput(rawValue);
      setContextRecipientName?.(rawValue);
    },
    [setContextRecipientName]
  );

  const handleRecipientPhoneChange = useCallback(
    (rawValue: string) => {
      hasEditedRecipientPhoneRef.current = true;
      const nextDigits = sanitizeIndianPhoneInput(rawValue);
      setRecipientDigitsInput(nextDigits);
      const formatted = nextDigits.length === 10 ? formatStoredIndianPhone(nextDigits) : "";
      setContextRecipientPhone?.(formatted);
      if (
        verifiedOrderDeliveryPhone &&
        nextDigits !== extractIndianNationalDigits(verifiedOrderDeliveryPhone.verifiedPhone)
      ) {
        setLocalVerifiedDeliveryPhone(null);
        setContextVerifiedDeliveryPhone?.(null);
      }
    },
    [setContextRecipientPhone, setContextVerifiedDeliveryPhone, verifiedOrderDeliveryPhone]
  );

  useEffect(() => {
    let active = true;
    if (authLoading || isResolvingIdentity) return () => { active = false; };
    if (!user?.id) {
      setAddresses([]);
      setIsAddressesLoading(false);
      setAddressesLoadedForUser(null);
      return () => { active = false; };
    }
    setIsAddressesLoading(true);
    addressService
      .getAddresses(user.id, user.legacySassId)
      .then((addrList) => {
        if (!active) return;
        setAddresses(addrList || []);
        setAddressesLoadedForUser(user.id);
      })
      .catch((error) => {
        console.error("Failed to load saved delivery addresses for cart:", error);
        if (!active) return;
        setAddresses([]);
        setAddressesLoadedForUser(user.id);
      })
      .finally(() => {
        if (active) setIsAddressesLoading(false);
      });
    return () => { active = false; };
  }, [user?.id, user?.legacySassId, authLoading, isResolvingIdentity]);

  useEffect(() => {
    if (!selectedAddressId) return;
    if (pinnedAddress && selectedAddressId === pinnedAddress.id) return;
    if (!user?.id || isAddressesLoading || addressesLoadedForUser !== user.id) return;
    if (!addresses.some((addr) => addr.id === selectedAddressId)) {
      setSelectedAddressId?.("");
    }
  }, [
    addresses,
    addressesLoadedForUser,
    isAddressesLoading,
    pinnedAddress,
    selectedAddressId,
    setSelectedAddressId,
    user?.id,
  ]);

  const validAddresses = useMemo(
    () =>
      addresses.filter(
        (addr) => addressService.validateDeliveryServiceability(addr, deliveryConfig).eligible,
      ),
    [addresses, deliveryConfig],
  );

  const visibleValidAddresses = useMemo(() => {
    if (validAddresses.length <= 3) return validAddresses;
    if (!selectedAddressId) return validAddresses.slice(0, 3);
    const selectedIndex = validAddresses.findIndex((addr) => addr.id === selectedAddressId);
    if (selectedIndex === -1 || selectedIndex < 3) {
      return validAddresses.slice(0, 3);
    }
    const selectedItem = validAddresses[selectedIndex]!;
    return [selectedItem, ...validAddresses.slice(0, 2)];
  }, [validAddresses, selectedAddressId]);

  const selectedAddress = useMemo(() => {
    if (!selectedAddressId) return null;
    if (pinnedAddress && selectedAddressId === pinnedAddress.id) {
      return pinnedAddress;
    }
    return addresses.find((addr) => addr.id === selectedAddressId) || null;
  }, [addresses, pinnedAddress, selectedAddressId]);

  const addressServiceability = useMemo(() => {
    if (!selectedAddress) return null;
    return addressService.validateDeliveryServiceability(selectedAddress, deliveryConfig);
  }, [selectedAddress, deliveryConfig]);

  const expressEligibility = useMemo(
    () => addressService.validateExpressDeliveryEligibility(selectedAddress, deliveryConfig),
    [selectedAddress, deliveryConfig]
  );

  const isAddressStateSettled = user?.id
    ? !isAddressesLoading && addressesLoadedForUser === user.id
    : !authLoading && !isResolvingIdentity;

  useEffect(() => {
    if (!isAddressStateSettled) return;
    setIsExpressAddressEligible?.(expressEligibility.eligible);
    if (!expressEligibility.eligible && deliverySpeed === "express") {
      setDeliverySpeed?.("standard");
    }
  }, [
    isAddressStateSettled,
    expressEligibility.eligible,
    deliverySpeed,
    setIsExpressAddressEligible,
    setDeliverySpeed,
  ]);

  const isExpressOptionAvailable =
    (isExpressDeliveryAvailable ?? true) && expressEligibility.eligible;

  const pinnedLocationServiceability = useMemo(() => {
    if (!pinnedCoordinates) return null;
    return addressService.validateDeliveryServiceability(pinnedCoordinates, deliveryConfig);
  }, [pinnedCoordinates, deliveryConfig]);

  const pinnedLocationExpressEligibility = useMemo(() => {
    if (!pinnedCoordinates) return null;
    return addressService.validateExpressDeliveryEligibility(pinnedCoordinates, deliveryConfig);
  }, [pinnedCoordinates, deliveryConfig]);

  const handleAddSavedAddress = () => {
    setEditingSavedAddress(null);
    setSavePinnedLocationAsAddress(true);
    setPinnedCoordinates(null);
    setResolvedPinnedAddress(null);
    setPinnedLocationAccuracyMeters(null);
    setPinnedHouseRoomNo("");
    setPinnedApartmentNo("");
    setPinnedFloor("");
    setPinnedLandmarkInput("");
    setPinnedAddressPhone(extractIndianNationalDigits(user?.verifiedPhone || user?.phone));
    setPinnedAddressStage("map");
    setShowPinnedAddressPicker(false);
  };

  const handleEditAddress = (address: Address) => {
    setEditingSavedAddress(address);
    setSavePinnedLocationAsAddress(true);
    setPinnedLocationAccuracyMeters(null);
    setPinnedCoordinates({ lat: address.lat || 0, lng: address.lng || 0 });
    setResolvedPinnedAddress({
      houseNo: address.houseNo,
      street: address.street,
      city: address.city,
      state: address.state || deliveryConfig.serviceAreaState,
      pincode: address.pincode,
      landmark: address.landmark ?? "",
      formattedAddress: formatAddressLines(address),
    });
    setPinnedHouseRoomNo(address.houseNo);
    setPinnedApartmentNo(address.buildingFloor ?? "");
    setPinnedFloor("");
    setPinnedLandmarkInput(address.landmark ?? "");
    setPinnedAddressPhone(extractIndianNationalDigits(address.phone));
    setPinnedAddressStage("details");
    setShowPinnedAddressPicker(false);
  };

  const openPinnedAddressPicker = () => {
    if (selectedAddress) {
      setShowCurrentLocationAddressNotice(true);
      return;
    }

    setPinnedCoordinates(null);
    setResolvedPinnedAddress(null);
    setPinnedLocationAccuracyMeters(null);
    setEditingSavedAddress(null);
    setSavePinnedLocationAsAddress(false);
    setPinnedAddressStage("tracking");
    setShowPinnedAddressPicker(true);
    chooseCurrentPinnedLocation();
  };

  const chooseCurrentPinnedLocation = () => {
    if (!navigator.geolocation) {
      toast.error("This browser does not provide location access.");
      setPinnedAddressStage("choice");
      return;
    }

    setIsGettingPinnedLocation(true);
    void getSettledCurrentPosition()
      .then(({ coords }) => {
        setShowLocationPermissionModal(false);
        const nextCoords = { lat: coords.latitude, lng: coords.longitude };
        setPinnedCoordinates(nextCoords);
        setResolvedPinnedAddress(null);
        setPinnedLocationAccuracyMeters(
          Number.isFinite(coords.accuracy) ? coords.accuracy : null,
        );
        setShowPinnedAddressPicker(false);
        setPinnedAddressStage("map");
        void reverseGeocodeCoordinates(nextCoords)
          .then((address) => setResolvedPinnedAddress(address))
          .catch(() => {});
      })
      .catch((error: unknown) => {
        if (isGeolocationPermissionDenied(error as GeolocationPositionError)) {
          setShowLocationPermissionModal(true);
          setPinnedAddressStage("choice");
          return;
        }
        toast.error("Could not get your location. You can mark it on the map instead.");
        setPinnedAddressStage("choice");
      })
      .finally(() => {
        setIsGettingPinnedLocation(false);
      });
  };

  const openPinMap = () => {
    setPinnedCoordinates(null);
    setResolvedPinnedAddress(null);
    setPinnedLocationAccuracyMeters(null);
    setShowPinnedAddressPicker(false);
    setPinnedAddressStage("map");
  };

  const closePinnedLocationFlow = () => {
    setShowPinnedAddressPicker(false);
    setPinnedAddressStage("choice");
    setPinnedCoordinates(null);
    setResolvedPinnedAddress(null);
    setPinnedLocationAccuracyMeters(null);
    setEditingSavedAddress(null);
    setSavePinnedLocationAsAddress(false);
  };

  const handlePinnedCoordinatesChange = (coordinates: LocationCoordinates) => {
    setPinnedCoordinates(coordinates);
    setResolvedPinnedAddress(null);
    setPinnedLocationAccuracyMeters(null);
  };

  const acceptPinnedLocation = async () => {
    if (!pinnedCoordinates) {
      toast.info("Choose your delivery point on the map first.");
      return;
    }

    setIsPreparingPinnedAddress(true);
    let postalAddress: ResolvedPostalAddress | null = resolvedPinnedAddress;
    if (!postalAddress) {
      try {
        postalAddress = await reverseGeocodeCoordinates(pinnedCoordinates);
      } catch {
        toast.info("We could not find the full address. You can complete it in the next step.");
      }
    }

    const patch = postalAddress ? extractAddressFormPatch(postalAddress) : {};
    if (!postalAddress) {
      setIsPreparingPinnedAddress(false);
      toast.error("Could not find the address for this pin. Move the pin or try again.");
      return;
    }
    if (!editingSavedAddress) {
      setPinnedHouseRoomNo(patch.houseNo || "");
      setPinnedApartmentNo("");
      setPinnedFloor("");
      setPinnedLandmarkInput(patch.landmark || "");
      setPinnedAddressPhone(extractIndianNationalDigits(user?.verifiedPhone || user?.phone));
    }
    setPinnedAddressStage("details");
    setIsPreparingPinnedAddress(false);
  };

  const usePinnedDeliveryAddress = async () => {
    if (!pinnedCoordinates || !resolvedPinnedAddress) return;
    if (!editingSavedAddress) {
      const phoneValidation = validatePhoneNumber(pinnedAddressPhone);
      if (!phoneValidation.valid) {
        toast.error(phoneValidation.error || "Please enter a valid phone number.");
        return;
      }
    }

    const patch = extractAddressFormPatch(resolvedPinnedAddress);
    const houseNo = pinnedHouseRoomNo.trim();
    const street = mergeUniqueStreetParts(
      [patch.street, resolvedPinnedAddress.formattedAddress],
      [houseNo, patch.city, patch.state, patch.pincode],
    );
    const landmark = mergeUniqueStreetParts(
      [pinnedLandmarkInput],
      [houseNo, patch.street, patch.city, patch.state, patch.pincode],
      1,
    );
    const buildingFloor = mergeUniqueStreetParts(
      [pinnedApartmentNo, pinnedFloor],
      [houseNo, street, landmark, patch.city, patch.state, patch.pincode],
      4,
    );
    if (!street && !patch.city) {
      toast.error("The selected location did not return enough address details. Please choose another point.");
      return;
    }

    if (savePinnedLocationAsAddress) {
      if (!user?.id) {
        toast.info("Please sign in to save delivery addresses.");
        return;
      }
      const addressData: Omit<Address, "id" | "userId"> = {
        tag: editingSavedAddress?.tag ?? "Home",
        customLabel: editingSavedAddress?.customLabel ?? "",
        name: editingSavedAddress?.name || user.name || "Customer",
        phone: editingSavedAddress?.phone || formatStoredIndianPhone(pinnedAddressPhone),
        alternatePhone: editingSavedAddress?.alternatePhone ?? "",
        houseNo: houseNo || editingSavedAddress?.houseNo || "Pinned location",
        buildingFloor,
        street: street || "Pinned map location",
        landmark,
        city: patch.city || deliveryConfig.serviceAreaDistrict,
        state: patch.state || deliveryConfig.serviceAreaState,
        pincode: patch.pincode || "",
        deliveryInstructions: editingSavedAddress?.deliveryInstructions ?? "",
        lat: pinnedCoordinates.lat,
        lng: pinnedCoordinates.lng,
        isDefault: editingSavedAddress?.isDefault ?? addresses.length === 0,
      };

      setIsSavingPinnedAddress(true);
      try {
        let savedAddress: Address;
        if (editingSavedAddress) {
          savedAddress = await addressService.updateAddress(editingSavedAddress.id, {
            ...addressData,
            userId: user.id,
          });
          toast.success("Delivery address updated!");
        } else {
          savedAddress = await addressService.addAddress({
            ...addressData,
            userId: user.id,
          });
          toast.success("New delivery address saved!");
        }
        const cachedAddresses = addressService.getCachedAddressesSnapshot?.(user.id, user.legacySassId);
        setAddresses(
          cachedAddresses?.length
            ? cachedAddresses
            : (current) => {
                const remaining = current.filter((address) => address.id !== savedAddress.id);
                return [
                  savedAddress,
                  ...(savedAddress.isDefault
                    ? remaining.map((address) => ({ ...address, isDefault: false }))
                    : remaining),
                ];
              },
        );
        setPinnedAddress?.(null);
        setSelectedAddressId?.(savedAddress.id);
        setEditingSavedAddress(null);
        setSavePinnedLocationAsAddress(false);
        setPinnedAddressStage("choice");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to save address.");
      } finally {
        setIsSavingPinnedAddress(false);
      }
      return;
    }

    const pinnedDeliveryAddress: Address = {
      id: `pinned-${Date.now()}`,
      userId: user?.id ?? "guest",
      tag: "Home",
      name: user?.name || "",
      phone: formatStoredIndianPhone(pinnedAddressPhone),
      houseNo: houseNo || "Pinned location",
      buildingFloor,
      street: street || "Pinned map location",
      landmark,
      city: patch.city || deliveryConfig.serviceAreaDistrict,
      state: patch.state || deliveryConfig.serviceAreaState,
      pincode: patch.pincode || "",
      deliveryInstructions: "",
      lat: pinnedCoordinates.lat,
      lng: pinnedCoordinates.lng,
      isDefault: false,
    };

    setPinnedAddress?.(pinnedDeliveryAddress);
    setSelectedAddressId?.(pinnedDeliveryAddress.id);
    setPinnedAddressStage("choice");
    toast.success("Current location selected for this delivery.");
  };

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      settingsService.getDeliverySlots(),
      settingsService.getDeliveryConfiguration({ forceRefresh: true }),
    ]).then(([slots, config]) => {
      if (!active) return;
      setConfiguredDeliverySlots(slots || []);
      if (config) setDeliveryConfig(config);
    }).catch((error) => {
      console.error("Failed to load delivery slot options:", error);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const firstSlot = deliverySlots[0];
    if (firstSlot && !deliverySlots.some((slot) => slot.id === selectedSlotId)) {
      setSelectedSlotId(firstSlot.id);
    }
  }, [deliverySlots, selectedSlotId, setSelectedSlotId]);

  // Load quick-add staples
  useEffect(() => {
    async function loadQuickAddStaples() {
      try {
        const prods = await productService.getProducts();
        // Pick 2 active in-stock staples for quick add
        const staples = prods.filter(
          (p) =>
            p.isActive !== false &&
            (p.options[0]?.stock ?? 0) > 0 &&
            !items.some((i) => i.productId === p.id) &&
            (p.categorySlug === "staples-grains" || p.categorySlug === "organic-spices")
        );
        setQuickAddProducts(staples.slice(0, 2));
      } catch {
        // Best effort
      }
    }
    loadQuickAddStaples();
  }, [items]);

  useEffect(() => {
    return productService.subscribeCatalogUpdates?.((event) => {
      setQuickAddProducts((prev) =>
        applyCatalogUpdateToProductList(prev, event).filter(
          (p) => p.isActive !== false && (p.options[0]?.stock ?? 0) > 0,
        ),
      );
    });
  }, []);

  const handleSaveToWishlist = async (item: (typeof items)[0]): Promise<boolean> => {
    try {
      // Find underlying product and save to wishlist
      const p = await productService.getProductById(item.productId);
      if (p) {
        const added = await addToWishlist(p, item.optionIndex || 0);
        if (added === undefined) return false;
        if (added) {
          triggerJustWishlistedCartItem(item.id);
          toast.success(`Saved ${item.name} to your wishlist`);
        } else toast.info(`Removed ${item.name} from your wishlist`);
        return added;
      }
      return false;
    } catch (err: any) {
      toast.error(err.message || "Could not update wishlist");
      return false;
    }
  };

  const handleClearCart = async () => {
    if (items.length === 0) return;
    if (window.confirm("Are you sure you want to remove all items from your cart?")) {
      await clearCart();
      toast.info("Cart cleared");
    }
  };

  const handleProceedToCheckout = async () => {
    if (items.length === 0) {
      toast.error("Your cart is empty");
      return;
    }
    if (!user) {
      toast.info("Sign in or create an account to continue checkout. Your cart is saved.");
      navigate({ to: "/login", search: { redirect: "/checkout" } as any } as any);
      return;
    }
    if (isGuestCartSyncing) {
      toast.info("Your saved cart is still syncing. Please wait a moment.");
      return;
    }
    if (guestCartSyncError && !(await syncGuestCart())) return;
    if (!selectedAddress) {
      toast.info("Please select or add a delivery address to proceed.");
      document.getElementById("cart-delivery-address")?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
      return;
    }
    if (!addressServiceability?.eligible) {
      toast.error(
        addressServiceability?.reason ||
          `Selected address is outside our ${deliveryConfig.deliveryRadiusKm}km delivery boundary.`
      );
      return;
    }
    if (useDifferentRecipient && !recipientNameInput.trim()) {
      toast.error("Please enter the recipient's name to proceed.");
      document.getElementById("cart-recipient-phone")?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
      return;
    }
    if (!hasValidRecipientDigits) {
      if (!useDifferentRecipient) {
        setUseDifferentRecipient(true);
      }
      toast.error(
        recipientPhoneValidation.error ||
          "Please enter a valid 10-digit recipient phone number to proceed."
      );
      document.getElementById("cart-recipient-phone")?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
      return;
    }
    if (!isRecipientPhoneVerified) {
      toast.info("Please verify the recipient phone number with OTP to continue.");
      document.getElementById("cart-recipient-phone")?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
      setShowRecipientOtpModal(true);
      return;
    }
    navigate({
      to: "/checkout",
      search: { step: 2 } as any,
    } as any);
  };

  const mobileSectionSteps = useMemo(
    () => [
      { id: "cart-delivery-address", label: "Delivery Address" },
      { id: "cart-recipient-phone", label: "Delivery Contact" },
      { id: "cart-delivery-slot", label: "Delivery Speed & Slot" },
      { id: "cart-proceed-cta", label: "Proceed to Checkout" },
    ],
    []
  );
  const [nextMobileSectionId, setNextMobileSectionId] = useState<string | null>(
    "cart-delivery-address"
  );
  const fallbackSectionIndexRef = useRef(0);

  const computeNextMobileSectionId = useCallback((): string | null => {
    if (typeof window === "undefined" || items.length === 0) return null;

    const proceedEl = document.getElementById("cart-proceed-cta");
    const sectionRects = mobileSectionSteps.map((step) => {
      const el = document.getElementById(step.id);
      return {
        id: step.id,
        rect: el?.getBoundingClientRect() ?? null,
      };
    });

    const hasMeasuredLayout = sectionRects.some(
      (entry) => entry.rect && (entry.rect.height > 0 || entry.rect.top > 0)
    );
    if (!hasMeasuredLayout) {
      return mobileSectionSteps[fallbackSectionIndexRef.current]?.id ?? null;
    }

    if (proceedEl) {
      const proceedRect = proceedEl.getBoundingClientRect();
      if (proceedRect.height > 0 && proceedRect.top <= window.innerHeight - 90) {
        return null;
      }
    }

    const docEl = document.documentElement;
    if (
      docEl.scrollHeight > window.innerHeight &&
      window.scrollY + window.innerHeight >= docEl.scrollHeight - 24
    ) {
      return null;
    }

    const nextEntry = sectionRects.find(
      (entry) => entry.rect && entry.rect.top > 130
    );
    return nextEntry?.id ?? null;
  }, [items.length, mobileSectionSteps]);

  useEffect(() => {
    if (typeof window === "undefined" || isLoading || cartError || items.length === 0) {
      return;
    }

    const syncNextSection = () => {
      const nextId = computeNextMobileSectionId();
      if (nextId) {
        const idx = mobileSectionSteps.findIndex((step) => step.id === nextId);
        if (idx >= 0) fallbackSectionIndexRef.current = idx;
      }
      setNextMobileSectionId(nextId);
    };

    const rafId = window.requestAnimationFrame(syncNextSection);
    window.addEventListener("scroll", syncNextSection, { passive: true });
    window.addEventListener("resize", syncNextSection, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", syncNextSection);
      window.removeEventListener("resize", syncNextSection);
    };
  }, [
    cartError,
    computeNextMobileSectionId,
    isLoading,
    items.length,
    mobileSectionSteps,
    useDifferentRecipient,
  ]);

  const handleMoveToNextMobileSection = useCallback(() => {
    const targetId = nextMobileSectionId ?? computeNextMobileSectionId();
    if (!targetId) return;

    const targetEl = document.getElementById(targetId);
    targetEl?.scrollIntoView?.({ behavior: "smooth", block: "start" });

    const currentIdx = mobileSectionSteps.findIndex((step) => step.id === targetId);
    if (currentIdx >= 0) {
      fallbackSectionIndexRef.current = currentIdx + 1;
      const nextFallbackId = mobileSectionSteps[fallbackSectionIndexRef.current]?.id ?? null;
      const measuredNext = computeNextMobileSectionId();
      setNextMobileSectionId(measuredNext === targetId ? nextFallbackId : measuredNext);
    }
  }, [computeNextMobileSectionId, mobileSectionSteps, nextMobileSectionId]);

  const nextMobileSection = useMemo(
    () => mobileSectionSteps.find((step) => step.id === nextMobileSectionId) ?? null,
    [mobileSectionSteps, nextMobileSectionId]
  );

  if (isLoading || ((!user) && (authLoading || isResolvingIdentity))) {
    return (
      <StoreLoadingScreen
        routePath="/cart"
        label={authLoading || isResolvingIdentity ? "Restoring your session…" : "Preparing your cart…"}
      />
    );
  }

  if (!user && firebaseUser && identityNotice) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="mx-auto w-full max-w-2xl px-4 py-24 text-center">
          <div role="alert" className="rounded-3xl border border-amber-500/30 bg-surface-container-lowest p-6 shadow-sm sm:p-8">
            <h1 className="text-xl font-extrabold">{identityNotice.title}</h1>
            <p className="mt-2 text-sm text-on-surface-variant">{identityNotice.userMessage}</p>
            {identityNotice.isRetryable && (
              <button
                type="button"
                onClick={() => void refreshUser()}
                disabled={isResolvingIdentity}
                className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"
              >
                {isResolvingIdentity ? "Restoring account…" : "Try again"}
              </button>
            )}
          </div>
        </main>
        <StoreFooter />
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
      <StoreHeader />

      <main className="w-full pt-20 bg-surface min-h-[calc(100vh-80px)]">
        <div className="max-w-[1320px] mx-auto px-margin-desktop pt-1 pb-space-xl sm:py-space-xl">
          {guestCartSyncError && (
            <div role="alert" className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between">
              <p>{guestCartSyncError} Your saved guest cart has not been deleted.</p>
              <button
                type="button"
                onClick={() => void syncGuestCart()}
                disabled={isGuestCartSyncing}
                className="shrink-0 rounded-xl bg-amber-700 px-4 py-2 font-bold text-white disabled:opacity-60"
              >
                {isGuestCartSyncing ? "Syncing cart…" : "Retry cart sync"}
              </button>
            </div>
          )}
          {/* Top Bar: Cart Title & Checkout Progress */}
          <div className="flex flex-col md:flex-row md:items-center justify-between mb-3 md:mb-8">
            <div className="flex items-center gap-3 w-full">
              <div className="w-10 h-10 rounded-2xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
                <span className="material-symbols-outlined text-[24px]">shopping_bag</span>
              </div>
              <div className="w-full">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="min-w-0 font-headline-lg text-lg font-extrabold tracking-tight text-on-surface sm:text-xl md:text-2xl">
                    Your Cart
                  </h1>
                  {cartCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-black uppercase tracking-wider">
                      {cartCount} ITEMS
                    </span>
                  )}
                  {items.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearCart}
                  className="inline-flex justify-end items-center gap-1 self-end rounded-lg px-2 py-1 ml-auto text-xs font-bold text-error hover:bg-error/10 transition-colors cursor-pointer md:self-auto"
                >
                  <span className="material-symbols-outlined text-[16px]">delete_sweep</span>
                  <span>Clear Cart</span>
                </button>
              )}
                </div>
                <p className="text-xs text-on-surface-variant hidden min-[500px]:block mt-0.5">
                  Carefully packed from Gobichettipalayam Hub
                </p>
              </div>
            </div>

            {/* Checkout Progress Bar (Cart Step) */}
            <div className="flex w-full h-3.75 flex-col items-end hidden md:block md:w-auto md:flex-row md:items-center md:gap-4">
              {items.length > 0 && (
                <div className="hidden md:block">
                  <CheckoutProgressBar
                    currentStep={1}
                    combinedCheckout
                    cartItemCount={cartCount}
                    selectedAddressText={
                      selectedAddress
                        ? `${selectedAddress.city}, ${selectedAddress.pincode}`
                        : "Choose delivery address below"
                    }
                    onStepClick={(step) => {
                      if (step === 2) void handleProceedToCheckout();
                    }}
                    canNavigateToStep={(step) =>
                      step === 1 ||
                      (step === 2 &&
                        items.length > 0 &&
                        !!user &&
                        !!selectedAddress &&
                        !!addressServiceability?.eligible &&
                        !isGuestCartSyncing &&
                        !guestCartSyncError)
                    }
                  />
                </div>
              )}
            </div>
          </div>

          {/* Distinct Cart Loading States: Failure vs Genuinely Empty vs Populated */}
          {cartError ? (
            /* Cart Read Failure View: Explicitly distinguishes errors from empty carts */
            <div
              data-testid="cart-error-banner"
              className="bg-surface-container-lowest border border-error/25 rounded-3xl p-12 text-center max-w-lg mx-auto shadow-sm my-8"
            >
              <div className="w-16 h-16 rounded-full bg-error/10 text-error flex items-center justify-center text-3xl mx-auto mb-4">
                <span className="material-symbols-outlined text-[32px]">cloud_off</span>
              </div>
              <h2 className="font-headline-lg text-xl font-bold mb-2 text-on-surface">
                Unable to Load Your Cart
              </h2>
              <p className="text-xs text-on-surface-variant mb-6 leading-relaxed">
                {cartError}
              </p>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => refreshCart()}
                  className="inline-flex items-center gap-2 bg-primary text-white px-6 py-2.5 rounded-2xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">refresh</span>
                  <span>Try Again</span>
                </button>
                <Link
                  to="/shop"
                  className="inline-flex items-center gap-2 bg-surface-container text-on-surface px-5 py-2.5 rounded-2xl font-headline-sm text-xs font-bold hover:bg-surface-container-high transition-all"
                >
                  <span>Browse Catalog</span>
                </Link>
              </div>
            </div>
          ) : items.length === 0 ? (
            /* Genuinely Empty Cart View */
            <div
              data-testid="empty-cart-view"
              className="bg-surface-container-lowest border border-outline-variant/15 rounded-3xl p-12 text-center max-w-lg mx-auto shadow-sm my-38"
            >
              <div className="w-20 h-20 rounded-full bg-surface-container-low flex items-center justify-center text-4xl mx-auto mb-4 text-primary">
                🛒
              </div>
              <h2 className="font-headline-lg text-xl font-bold mb-2">
                Your Shopping Cart is Empty
              </h2>
              {/* <p className="text-xs text-on-surface-variant mb-6 leading-relaxed">
                Explore our wide range of daily essentials, kitchen staples, and favorite household items.
              </p> */}
              <Link
                to="/shop"
                className="inline-flex items-center gap-2 bg-primary text-white px-6 py-3 mt-3 rounded-2xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all"
              >
                <span>Browse Catalog</span>
                <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </Link>
            </div>
          ) : (
            /* Desktop Two-Column Layout */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Cart Items and Quick Add */}
              <div className="contents lg:block lg:col-span-8 lg:space-y-6">
                {/* Step 1: Cart Items */}
                <div className="order-1 bg-surface-container-lowest border border-outline-variant/15 rounded-3xl p-1 pr-2 sm:p-6 shadow-sm">
                  {/* Cart Items List (scrollable on mobile after ~6 products, chaining page scroll at ends) */}
                  <ScrollableListContainer
                    data-testid="cart-items-scroll-list"
                    className="divide-y divide-outline-variant/15 max-h-[400px] pr-1 sm:max-h-none sm:overflow-visible sm:pr-0"
                  >
                    {items.map((item) => {
                      const itemMrp = item.mrp || item.price;
                      const hasDiscount = itemMrp > item.price;
                      const discountPct = hasDiscount
                        ? Math.round(((itemMrp - item.price) / itemMrp) * 100)
                        : 0;

                      return (
                        <div
                          key={item.id}
                          data-testid={`cart-item-${item.id}`}
                          className="grid grid-cols-[64px_minmax(70px,1fr)_136px] items-center py-2 sm:grid-cols-[80px_minmax(0,1fr)_180px] sm:gap-4 sm:py-5 first:pt-0 last:pb-0"
                        >
                          {/* Item image */}
                          <Link
                            to="/product"
                            search={{ id: item.productId } as any}
                            className="relative h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-white overflow-hidden shrink-0 flex items-center justify-center p-1.5 sm:p-2 border border-outline-variant/15 group"
                          >
                            <SmartImage
                              src={item.image}
                              alt={item.name}
                              className="h-full w-full object-contain group-hover:scale-105 transition-transform drop-shadow-xs"
                              loading="lazy"
                            />
                            <WishlistImageAnimationOverlay
                              active={justWishlistedCartItemId === item.id}
                              compact
                            />
                          </Link>

                          {/* Product name and price */}
                          <div className="min-w-0">
                            <Link
                              to="/product"
                              search={{ id: item.productId } as any}
                              title={item.name}
                              className="block line-clamp-2 wrap-break-word font-headline-sm text-xs sm:text-sm font-bold leading-snug text-on-surface hover:text-primary transition-colors"
                            >
                              {item.name}
                            </Link>
                            <p className="mt-0.5 truncate text-xs text-on-surface-variant font-medium">
                              {item.unitSize} {item.unit} Pack
                            </p>

                            <div className="flex items-baseline gap-2 mt-1.5">
                              <span className="font-price-card text-base font-extrabold text-on-surface">
                                ₹{item.price}
                                {hasDiscount && (
                                <>
                                  <span className="font-price-mrp text-[12px] text-outline line-through ml-0.5">
                                    ₹{itemMrp}
                                  </span>
                                </>
                              )}
                              </span>
                            </div>
                            {hasDiscount && (
                                <>
                                  <span className="text-[11px] font-bold text-secondary ml-1">
                                    {discountPct}% OFF
                                  </span>
                                </>
                              )}
                          </div>

                          {/* Third column: quantity + total on one line, wishlist + bin below */}
                          <div className="col-start-3 row-start-1 flex w-31 flex-col items-end gap-2 sm:w-45 sm:gap-3">
                            <div className="flex w-full items-center justify-end gap-1.5 sm:gap-3 text-xs font-semibold text-outline">
                              <WishlistHeartButton
                                active={isWishlisted(item.productId)}
                                onToggle={() => handleSaveToWishlist(item)}
                                size="sm"
                                label=""
                                activeLabel=""
                                labelClassName="hidden"
                                className="min-h-8 min-w-8 justify-center rounded-lg p-1.5 gap-0 text-xs font-semibold text-outline hover:text-primary transition-colors sm:min-h-0 sm:min-w-0 sm:rounded-none sm:p-0"
                              />
                              <button
                                type="button"
                                onClick={() => removeFromCart(item.id)}
                                aria-label={`Remove ${item.name} from cart`}
                                title={`Remove ${item.name} from cart`}
                                className="min-h-8 min-w-8 rounded-lg p-1.5 flex items-center justify-center hover:text-error transition-colors cursor-pointer sm:min-h-0 sm:min-w-0 sm:rounded-none sm:p-0 sm:justify-start"
                              >
                                <span className="material-symbols-outlined text-[18px] sm:text-[14px]">delete</span>
                                <span className="hidden sm:inline">Remove</span>
                              </button>
                            </div>
                            <div className="flex w-[30px] items-center justify-end gap-1.5 sm:justify-end sm:gap-3">
                              <div className="flex shrink-0 items-center bg-surface-container-low rounded-lg p-0.5 border border-outline-variant/20">
                                <button
                                  type="button"
                                  onClick={() => {
                                    triggerPoppedCartQty(item.id);
                                    void updateQty(item.id, item.quantity - 1);
                                  }}
                                  className="h-9 w-7 rounded-md flex items-center justify-center font-bold text-sm transition-colors bg-primary-container hover:bg-surface text-white cursor-pointer"
                                  title="Decrease quantity"
                                >
                                  −
                                </button>
                                <span
                                  className={`px-1.5 sm:px-3 font-headline-sm text-[11px] sm:text-xs font-black text-on-surface ${
                                    poppedCartQtyItemId === item.id ? "action-qty-pop" : ""
                                  }`}
                                >
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    triggerPoppedCartQty(item.id);
                                    void updateQty(item.id, item.quantity + 1);
                                  }}
                                  className="h-9 w-7 rounded-md sm:rounded-lg flex items-center justify-center font-bold text-sm transition-colors bg-primary-container text-white hover:bg-primary-container cursor-pointer shadow-sm"
                                  title="Increase quantity"
                                >
                                  +
                                </button>
                              </div>

                              <div className="font-price-card text-lg sm:text-base font-black text-on-surface text-right min-w-9 sm:min-w-17.5">
                                ₹{item.price * item.quantity}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </ScrollableListContainer>

                  <Link
                    to="/shop"
                    className="mt-3 flex w-full h-8 items-center justify-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-2.5 text-sm font-bold text-primary transition-colors hover:bg-primary/10 sm:w-fit"
                  >
                    <span className="material-symbols-outlined text-[14px]">add_shopping_cart</span>
                    <span>Add more</span>
                  </Link>

                  {/* Subtotal Banner inside Cart Card */}
                  <div className="pt-4 border-t border-outline-variant/15 flex flex-col items-start justify-between gap-2 text-xs bg-surface-container-low/50 p-3.5 rounded-2xl sm:flex-row sm:items-center">
                    <span className="w-full font-headline-sm font-bold text-on-surface flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-primary text-[18px]">
                        shopping_bag
                      </span>
                      <div className="flex flex-row w-full items-center ml-1">
                          <span className="text-sm">Items Subtotal:</span>
                          <span className="text-xl ml-auto">₹{(cartSubtotal ?? 0).toLocaleString("en-IN")}</span>
                      </div>
                    </span>
                    {(cartTotalSavings ?? 0) > 0 && (
                      <span className="px-2.5 py-1 rounded-full bg-primary/10 text-primary font-black text-[11px]">
                        Catalog Savings: ₹{(cartTotalSavings ?? 0).toLocaleString("en-IN")} saved
                      </span>
                    )}
                  </div>
                </div>

                {/* 4. Saved for Later & Quick Add */}
                {quickAddProducts.length > 0 && (
                  <div className="hidden lg:block order-7 bg-surface-container-lowest border border-outline-variant/15 rounded-3xl p-6 shadow-sm">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h3 className="font-headline-sm text-sm font-extrabold text-on-surface">
                          Saved for Later & Quick Add
                        </h3>
                        <p className="text-[11px] text-on-surface-variant">
                          Frequent staples you may need before finishing this order
                        </p>
                      </div>
                      <Link
                        to="/wishlist"
                        className="text-primary hover:underline text-xs font-bold flex items-center gap-0.5"
                      >
                        <span>View All Wishlist</span>
                        <span className="material-symbols-outlined text-[15px]">
                          arrow_forward
                        </span>
                      </Link>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {quickAddProducts.map((p) => {
                        const opt = p.options[0];
                        if (!opt) return null;
                        return (
                          <div
                            key={p.id}
                            className="p-3.5 rounded-2xl border border-outline-variant/15 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3">
                              <div className="h-14 w-14 rounded-xl shrink-0 flex items-center justify-center p-0.5 border border-outline-variant/15 overflow-hidden">
                                <SmartImage
                                  src={p.imageUrl}
                                  alt={p.name}
                                  className="h-full w-full scale-105 object-contain"
                                  loading="lazy"
                                />
                              </div>
                              <div className="min-w-0">
                                <h4 className="overflow-hidden font-headline-sm text-xs font-bold text-on-surface">
                                  <ProductNameSlider name={p.name} />
                                </h4>
                                <span className="text-[11px] text-on-surface-variant">
                                  {opt.unitSize} {opt.unit} Pack
                                </span>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <span className="font-price-card text-xs font-extrabold text-on-surface">
                                    ₹{opt.offerPrice}
                                  </span>
                                  {opt.mrp > opt.offerPrice && (
                                    <span className="text-[10px] text-outline line-through">
                                      ₹{opt.mrp}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              aria-label={`Move ${p.name} to Cart`}
                              onClick={async () => {
                                try {
                                  await addToCart(p, 0, 1);
                                  triggerMovedQuickProduct(p.id);
                                  toast.success(`Added ${p.name} to cart`);
                                } catch (err: any) {
                                  toast.error(err?.message || "Failed to add to cart");
                                }
                              }}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 shadow-sm cursor-pointer ${
                                movedQuickProductId === p.id
                                  ? "action-pop-sparkle bg-emerald-600 text-white"
                                  : "bg-primary text-white hover:bg-primary-container"
                              }`}
                            >
                              {movedQuickProductId === p.id ? "Moved ✓" : "+ Move to Cart"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* RIGHT COLUMN: Delivery Address, Recipient Phone, Delivery Slot, Bill Summary */}
              <div className="contents lg:block lg:col-span-4 lg:space-y-6">
                {/* Delivery address sits immediately before delivery speed & slot so express availability reflects the address. */}
                <section id="cart-delivery-address" className="scroll-mt-24 order-2 rounded-3xl border border-outline-variant/15 bg-surface-container-lowest p-4 pt-2 shadow-sm sm:p-6">
                  <div className="mb-3 flex items-center justify-between gap-2 sm:mb-4">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="material-symbols-outlined text-[20px] text-primary shrink-0">location_on</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-headline-sm text-[15px] font-extrabold text-on-surface sm:text-base">
                            Select Delivery Address
                          </h3>
                          {/* {selectedAddress && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-primary/10 text-primary">
                              {selectedAddress.tag || "HOME"}
                            </span>
                          )} */}
                        </div>
                        <p className="hidden sm:block text-[11px] text-on-surface-variant truncate">
                          {selectedAddress && addressServiceability ? (
                            deliveryConfig.deliveryZones.length > 0
                              ? `${deliveryConfig.storeName} · ${addressServiceability.eligible ? "inside service area" : "outside service area"}`
                              : `Delivering from ${deliveryConfig.storeName} (${addressServiceability.distanceKm} km)`
                          ) : (
                            deliveryConfig.deliveryZones.length > 0
                              ? `Service zones: ${deliveryConfig.deliveryZones.join(", ")}`
                              : `${deliveryConfig.storeName} · Service Radius: ${deliveryConfig.deliveryRadiusKm} KM`
                          )}
                        </p>
                      </div>
                    </div>
                  </div>

                  {!user ? (
                    <div className="space-y-2.5">
                      <div
                        data-testid="guest-address-cart-banner"
                        className="flex flex-col gap-3 rounded-2xl border border-dashed border-outline-variant/30 bg-surface-container-low/50 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                      >
                        <p className="text-[11px] leading-relaxed text-on-surface-variant">
                          Sign in to select a saved address or pin your delivery location below to check Express 60-Min eligibility.
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              to: "/login",
                              search: { redirect: "/cart" } as any,
                            } as any)
                          }
                          className="shrink-0 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-primary-container cursor-pointer"
                        >
                          Sign In
                        </button>
                      </div>

                      {pinnedAddress && (
                        <div
                          data-testid="pinned-address-cart-card"
                          className="rounded-2xl border border-primary bg-primary/5 p-3.5 text-xs shadow-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-on-surface flex items-center gap-1.5">
                              <span className="material-symbols-outlined text-[16px] text-primary">location_on</span>
                              Pinned delivery location
                            </span>
                            <span
                              data-testid="cart-address-delivery-badge"
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                !addressServiceability?.eligible
                                  ? "bg-error/10 text-error"
                                  : expressEligibility.eligible
                                    ? "bg-primary/10 text-primary"
                                    : "bg-amber-500/15 text-amber-800"
                              }`}
                            >
                              {!addressServiceability?.eligible
                                ? "Outside Delivery Area"
                                : expressEligibility.eligible
                                  ? "Express & Standard"
                                  : "Standard Delivery Only"}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-on-surface-variant">
                            {[
                              pinnedAddress.houseNo && pinnedAddress.houseNo !== "Pinned location"
                                ? pinnedAddress.houseNo
                                : "",
                              pinnedAddress.buildingFloor,
                              pinnedAddress.street,
                              pinnedAddress.city,
                            ]
                              .filter(Boolean)
                              .join(", ")}{" "}
                            {pinnedAddress.pincode}
                          </p>
                          <p className="mt-0.5 text-[10px] text-on-surface-variant">
                            {pinnedAddress.landmark}
                          </p>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={openPinnedAddressPicker}
                        className="flex w-full items-start gap-3 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-3.5 text-left transition-colors hover:bg-primary/10 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-primary text-[20px]">pin_drop</span>
                        <span>
                          <span className="block text-xs font-bold text-primary">
                            Use pin pointed address for delivery
                          </span>
                          <span className="mt-0.5 block text-[11px] text-on-surface-variant">
                            Use your current location or mark the delivery point on a map.
                          </span>
                        </span>
                      </button>
                    </div>
                  ) : isAddressesLoading ? (
                    <div
                      data-testid="cart-addresses-loading-skeleton"
                      className="space-y-2.5 rounded-2xl border border-outline-variant/15 bg-surface-container-low/40 p-3.5"
                    >
                      <div className="flex items-center gap-2 text-xs font-medium text-on-surface-variant">
                        <span
                          aria-hidden="true"
                          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary/30 border-t-primary"
                        />
                        <span>Checking saved delivery addresses…</span>
                      </div>
                      <div className="animate-pulse space-y-2">
                        <div className="h-12 rounded-xl bg-surface-container" />
                        <div className="h-12 rounded-xl bg-surface-container" />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {addresses.length === 0 && !pinnedAddress ? (
                        <div
                          data-testid="no-address-cart-banner"
                          className="rounded-2xl border border-dashed border-primary/30 bg-primary/5 p-4 text-center flex flex-col items-center justify-center gap-2.5"
                        >
                          <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                            <span className="material-symbols-outlined text-[20px]">add_location_alt</span>
                          </div>
                          <div>
                            <p className="text-xs font-bold text-on-surface">No Delivery Address Found</p>
                            <p className="mt-0.5 text-[11px] text-on-surface-variant">
                              Please add a delivery address or pin your location to continue.
                            </p>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap justify-center">
                            <button
                              type="button"
                              onClick={handleAddSavedAddress}
                              className="bg-primary hover:bg-primary-container text-white px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer flex items-center gap-1"
                            >
                              <span className="material-symbols-outlined text-[15px]">add</span>
                              <span>Add New Address</span>
                            </button>
                            <Link
                              to="/addresses"
                              search={{ redirect: "/cart", action: "new" } as any}
                              className="bg-surface-container-low text-on-surface border border-outline-variant/30 hover:bg-surface-container px-3.5 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-1"
                            >
                              <span>Saved Addresses</span>
                              <span className="material-symbols-outlined text-[13px]">open_in_new</span>
                            </Link>
                          </div>
                        </div>
                      ) : (
                        <>
                          {selectedAddress && (
                            <div
                              data-testid="select-address-cart-prompt"
                              className="rounded-2xl border border-amber-500/30 bg-amber-500/5 px-3 text-xs flex items-center gap-2 text-on-surface"
                            >
                              <span className="material-symbols-outlined text-amber-700 text-[12px]">touch_app</span>
                              <div>
                                <p className="font-bold">Click again to unselect</p>
                              </div>
                            </div>
                          )}

                          {visibleValidAddresses.length > 0 ? (
                            <>
                              <ScrollableListContainer className="max-h-86 overflow-y-auto space-y-2 mt-2">
                                {visibleValidAddresses.map((addr) => {
                                  const addrExpress = addressService.validateExpressDeliveryEligibility(
                                    addr,
                                    deliveryConfig
                                  );
                                  const isSelected = selectedAddress?.id === addr.id;
                                  return (
                                    <label
                                      key={addr.id}
                                      data-testid={`address-card-${addr.id}`}
                                      className={`flex cursor-pointer items-start gap-1 rounded-2xl border p-2 mb-2 text-[13px] transition-all ${
                                        highlightedCartAddressId === addr.id ? "action-card-flash " : ""
                                      }${
                                        isSelected
                                          ? "border-primary bg-primary/5 shadow-xs"
                                          : "border-outline-variant/70 bg-surface-container-low/40 hover:border-primary/40"
                                      }`}
                                    >
                                      <input
                                        type="radio"
                                        name="cart_delivery_address"
                                        aria-label={`${addr.tag || "Home"} - ${addr.city} ${addr.pincode}`}
                                        checked={isSelected}
                                        onClick={(event) => {
                                          if (isSelected) {
                                            event.preventDefault();
                                            setSelectedAddressId?.("");
                                          }
                                        }}
                                        onChange={() => {
                                          setPinnedAddress?.(null);
                                          setSelectedAddressId?.(addr.id);
                                          triggerHighlightedCartAddress(addr.id);
                                        }}
                                        className="mt-1 size-3 accent-primary cursor-pointer"
                                      />
                                      <span className="min-w-0 flex-1">
                                        <span className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-bold text-on-surface">
                                            {formatAddressTagLabel(addr)}
                                          </span>
                                          <span className="flex flex-wrap items-center gap-1.5">
                                          {addr.isDefault && (
                                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[9px] font-black text-primary">
                                              Saved Default
                                            </span>
                                          )}
                                          <span
                                            className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                              addrExpress.eligible
                                                ? "bg-primary/10 text-primary"
                                                : "bg-amber-500/15 text-amber-800"
                                            }`}
                                          >
                                            {addrExpress.eligible
                                              ? "Express eligible"
                                              : "Standard only"}
                                          </span>
                                        </span>
                                          {isSelected && (
                                            <button
                                              type="button"
                                              aria-label="Edit selected delivery address"
                                              onClick={(event) => {
                                                event.preventDefault();
                                                event.stopPropagation();
                                                handleEditAddress(addr);
                                              }}
                                              className="inline-flex items-center ml-auto gap-0.5 rounded-lg px-1.5 text-[12px] font-bold text-primary hover:bg-primary/10"
                                            >
                                              <span className="material-symbols-outlined !text-[16px]">edit</span>
                                              Edit
                                            </button>
                                          )}
                                        </span>
                                        <span className="mt-0.5 block text-[12px] text-on-surface-variant">
                                          #{formatAddressLines(addr)}
                                        </span>
                                        {/* <span className="mt-0.5 block text-[12px] text-on-surface-variant">
                                          {addr.phone}
                                          {addr.alternatePhone ? ` · Alt: ${addr.alternatePhone}` : ""}
                                        </span> */}
                                        {addr.deliveryInstructions && (
                                          <span className="mt-0.5 block text-[11px] text-on-surface-variant">
                                            Note: {addr.deliveryInstructions}
                                          </span>
                                        )}
                                        
                                      </span>
                                    </label>
                                  );
                                })}
                              </ScrollableListContainer>
                              {validAddresses.length > 3 && (
                                <p
                                  data-testid="cart-valid-address-limit-note"
                                  className="text-[11px] text-on-surface-variant px-1"
                                >
                                  Showing 3 of {validAddresses.length} valid delivery addresses.{" "}
                                  <Link
                                    to="/addresses"
                                    search={{ redirect: "/cart" } as any}
                                    className="font-bold text-primary hover:underline"
                                  >
                                    Manage all
                                  </Link>
                                </p>
                              )}
                            </>
                          ) : addresses.length > 0 && !pinnedAddress ? (
                            <div
                              data-testid="no-valid-address-cart-banner"
                              className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5 text-xs text-on-surface space-y-2"
                            >
                              <p className="font-bold text-amber-900">
                                None of your saved addresses are within our {deliveryConfig.deliveryRadiusKm} km delivery area.
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={handleAddSavedAddress}
                                  className="rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                                >
                                  + Add Valid Address
                                </button>
                                <Link
                                  to="/addresses"
                                  search={{ redirect: "/cart" } as any}
                                  className="rounded-xl border border-outline-variant/30 bg-white px-3 py-1.5 text-xs font-bold text-on-surface"
                                >
                                  Saved Addresses
                                </Link>
                              </div>
                            </div>
                          ) : null}
                        </>
                      )}

                      {pinnedAddress && (
                        <label
                          data-testid="pinned-address-cart-card"
                          className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border p-3 text-xs transition-all ${
                            selectedAddress?.id === pinnedAddress.id
                              ? "border-primary bg-primary/5 shadow-xs"
                              : "border-outline-variant/20 bg-surface-container-low/40 hover:border-primary/40"
                          }`}
                        >
                          <input
                            type="radio"
                            name="cart_delivery_address"
                            aria-label="Pinned delivery location"
                            checked={selectedAddress?.id === pinnedAddress.id}
                            onClick={(event) => {
                              if (selectedAddress?.id === pinnedAddress.id) {
                                event.preventDefault();
                                setSelectedAddressId?.("");
                              }
                            }}
                            onChange={() => {
                              setSelectedAddressId?.(pinnedAddress.id);
                              triggerHighlightedCartAddress(pinnedAddress.id);
                            }}
                            className="mt-0.5 accent-primary cursor-pointer"
                          />
                          {/* <span className="material-symbols-outlined text-primary text-[18px]">location_on</span> */}
                          <span className="min-w-0 flex-1">
                            <span className="block font-bold text-[13px] text-on-surface">
                              Pinned delivery location
                            </span>
                            <span className="mt-0.5 block text-[12px] leading-relaxed text-on-surface-variant">
                              {[
                                pinnedAddress.houseNo && pinnedAddress.houseNo !== "Pinned location"
                                  ? pinnedAddress.houseNo
                                  : "",
                                pinnedAddress.buildingFloor,
                                pinnedAddress.street,
                                pinnedAddress.city,
                              ]
                                .filter(Boolean)
                                .join(", ")}{" "}
                              {pinnedAddress.pincode}
                            </span>
                            <span className="mt-0.5 block text-[12px] text-on-surface-variant">
                              {pinnedAddress.landmark}
                            </span>
                            {selectedAddress?.id === pinnedAddress.id && addressServiceability && (
                              <span
                                className={`mt-1 block text-[10px] font-semibold ${
                                  addressServiceability.eligible ? "text-primary" : "text-error"
                                }`}
                              >
                                {addressServiceability.eligible
                                  ? `${addressServiceability.distanceKm} km from ${deliveryConfig.storeName} · ${
                                      expressEligibility.eligible
                                        ? "Express & Standard eligible"
                                        : "Standard delivery only"
                                    }`
                                  : addressServiceability.reason}
                              </span>
                            )}
                          </span>
                        </label>
                      )}

                      <div className="mt-1 border-t border-outline-variant pt-3">
                        <h4 className="text-xs font-extrabold text-on-surface sm:text-sm">
                          Or Deliver to Current Location?
                        </h4>
                        <p className="mt-1 text-[11px] text-on-surface-variant">
                          Use your current location or choose the exact point on a map.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={openPinnedAddressPicker}
                        className="flex w-full items-center justify-center gap-3 mt-2 rounded-lg border border-primary/40 bg-primary p-1.5 text-left transition-colors hover:bg-primary/90 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-white text-[15px]">pin_drop</span>
                        <span>
                          <span className="block text-xs font-bold text-white">
                            Track Live Location
                          </span>
                          {/* <span className="mt-0.5 block text-[9px] text-on-surface-variant">
                            Use your current location or mark the delivery point on a map.
                          </span> */}
                        </span>
                      </button>

                      {selectedAddress && addressServiceability && !addressServiceability.eligible && (
                        <div
                          data-testid="not-deliverable-banner"
                          className="p-3.5 rounded-2xl bg-error/10 border border-error/30 text-error flex items-start gap-2.5 shadow-xs"
                        >
                          <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">error</span>
                          <div>
                            <h4 className="font-headline-sm text-xs font-bold">Address Not Deliverable</h4>
                            <p className="text-[11px] mt-0.5 leading-relaxed text-error/90">
                              {addressServiceability.reason ||
                                (deliveryConfig.deliveryZones.length > 0
                                  ? `Delivery is available in ${deliveryConfig.deliveryZones.join(", ")}. Please include your neighborhood in the address.`
                                  : `Delivery is unavailable outside ${deliveryConfig.deliveryRadiusKm} km of ${deliveryConfig.storeAddress}.`)}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Delivery Contact shows current verified/account phone with an option to set a recipient name and alternate phone. */}
                <section id="cart-recipient-phone" className="scroll-mt-24 order-3 rounded-3xl border border-outline-variant/15 bg-surface-container-lowest p-3 shadow-sm sm:p-6">
                  <div className="mb-2.5 flex items-center justify-between gap-2 sm:mb-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="material-symbols-outlined text-[18px] text-primary shrink-0">call</span>
                      <h3 className="font-headline-sm text-[15px] font-extrabold text-on-surface sm:text-base">
                        Select Delivery Contact
                      </h3>
                    </div>
                    {isRecipientPhoneVerified ? (
                      <span className="action-badge-stamp inline-flex items-center justify-between gap-1 rounded-full bg-emerald-500/15 px-1 py-0.5 text-[8px] font-black uppercase text-emerald-700">
                        <span className="material-symbols-outlined !text-[16px]">verified</span>
                        {matchesAccountVerifiedPhone ? "Account Verified" : "OTP Verified"}
                      </span>
                    ) : (
                      hasValidRecipientDigits && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase text-amber-700">
                          <span className="material-symbols-outlined text-[12px]">sms</span>
                          OTP Required
                        </span>
                      )
                    )}
                  </div>

                  <div className="mb-2.5 px-3 py-1 text-xs">
                    {accountPhoneDigits.length === 10 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[10px] font-bold uppercase tracking-wide text-on-surface-variant">
                            Current Phone Number
                          </span>
                          <p className="mt-0.5 text-[13px] font-extrabold text-on-surface">
                            {DEFAULT_INDIA_COUNTRY_CODE} {accountPhoneDigits}
                          </p>
                        </div>
                        {!useDifferentRecipient && hasValidRecipientDigits && !isRecipientPhoneVerified && (
                          <button
                            type="button"
                            onClick={() => setShowRecipientOtpModal(true)}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-extrabold text-white transition-colors hover:bg-amber-700 cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[15px]">verified_user</span>
                            Verify OTP
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] font-medium text-on-surface-variant">
                        No mobile number saved on your account. Set a recipient name and alternate phone below.
                      </p>
                    )}
                  </div>

                  <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-outline-variant/70 bg-surface-container-low/40 px-3 py-2.5 text-xs font-bold text-on-surface transition-colors hover:border-primary/40">
                    <input
                      id="cart-different-recipient-checkbox"
                      type="checkbox"
                      checked={useDifferentRecipient}
                      onChange={(event) => handleToggleDifferentRecipient(event.target.checked)}
                      className="size-4 shrink-0 rounded accent-primary cursor-pointer"
                    />
                    <span>Set recipient name &amp; alternate phone</span>
                    <span className="material-symbols-outlined ml-auto text-[18px] text-on-surface-variant transition-transform">
                      {useDifferentRecipient ? "expand_less" : "expand_more"}
                    </span>
                  </label>

                  {useDifferentRecipient && (
                    <div
                      data-testid="recipient-details-dropdown"
                      className="mt-3 space-y-3 rounded-2xl border border-outline-variant/20 bg-surface-container-low/40 p-3 sm:p-4 animate-in fade-in slide-in-from-top-1 duration-200"
                    >
                      <div>
                        <label
                          htmlFor="cart-recipient-name-input"
                          className="mb-1 block text-[11px] font-bold text-on-surface"
                        >
                          Recipient Name
                        </label>
                        <div className="flex items-center overflow-hidden rounded-xl border border-outline-variant/30 bg-white focus-within:border-primary focus-within:ring-1 focus-within:ring-primary/30">
                          <span className="pl-3 text-on-surface-variant">
                            <span className="material-symbols-outlined text-[16px]">person</span>
                          </span>
                          <input
                            id="cart-recipient-name-input"
                            type="text"
                            aria-label="Recipient name"
                            value={recipientNameInput}
                            onChange={(event) => handleRecipientNameChange(event.target.value)}
                            placeholder="Enter recipient full name"
                            className="w-full bg-transparent px-2.5 py-2.5 text-[14px] font-semibold text-on-surface outline-none placeholder:font-normal placeholder:text-outline"
                          />
                          {recipientNameInput && (
                            <button
                              type="button"
                              onClick={() => handleRecipientNameChange("")}
                              aria-label="Clear recipient name"
                              className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[15px]">close</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="cart-recipient-phone-input"
                          className="mb-1 block text-[11px] font-bold text-on-surface"
                        >
                          Alternate Phone
                        </label>
                        <div className="flex flex-row gap-2 sm:items-stretch">
                          <div className="flex flex-1 items-center overflow-hidden rounded-xl border border-outline-variant/30 bg-white focus-within:border-primary focus-within:ring-1 focus-within:ring-primary/30">
                            <span
                              aria-label="Country code +91"
                              className="select-none border-r border-outline-variant/25 bg-surface-container-low/70 px-3 py-2.5 text-[14px] font-extrabold text-on-surface"
                            >
                              {DEFAULT_INDIA_COUNTRY_CODE}
                            </span>
                            <input
                              id="cart-recipient-phone-input"
                              type="tel"
                              inputMode="numeric"
                              maxLength={10}
                              aria-label="Recipient 10-digit mobile number"
                              value={recipientDigitsInput}
                              onChange={(event) => handleRecipientPhoneChange(event.target.value)}
                              placeholder="Enter 10-digit alternate number"
                              className="w-full bg-transparent px-3 py-2.5 text-[14px] font-bold text-on-surface outline-none placeholder:font-normal placeholder:text-outline"
                            />
                            {recipientDigitsInput && (
                              <button
                                type="button"
                                onClick={() => handleRecipientPhoneChange("")}
                                aria-label="Clear recipient phone number"
                                className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[15px]">close</span>
                              </button>
                            )}
                          </div>
                          {!isRecipientPhoneVerified && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!hasValidRecipientDigits) {
                                  toast.error(
                                    recipientPhoneValidation.error ||
                                      "Please enter a valid 10-digit alternate mobile number first."
                                  );
                                  return;
                                }
                                setShowRecipientOtpModal(true);
                              }}
                              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-extrabold text-white transition-colors hover:bg-amber-700 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[15px]">verified_user</span>
                              Verify OTP
                            </button>
                          )}
                        </div>
                        {isRecipientPhoneVerified ? (
                          <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                            <span className="material-symbols-outlined text-[14px]">check_circle</span>
                            {matchesAccountVerifiedPhone
                              ? `Matches your verified account number (${DEFAULT_INDIA_COUNTRY_CODE} ${recipientDigitsInput}). Ready to continue.`
                              : `Verified via OTP (${DEFAULT_INDIA_COUNTRY_CODE} ${recipientDigitsInput}) for this order.`}
                          </p>
                        ) : hasValidRecipientDigits ? (
                          <p className="mt-2 text-[11px] font-semibold text-amber-700">
                            {user?.phoneVerified
                              ? "This differs from your account number. Verify via OTP to continue."
                              : "Verify this number via OTP to continue to checkout."}
                          </p>
                        ) : (
                          <p className="mt-2 text-[11px] font-medium text-on-surface-variant">
                            Enter all 10 digits to verify via OTP ({recipientDigitsInput.length}/10).
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {/* Delivery selection sits immediately before the bill summary. */}
                <section id="cart-delivery-slot" className="scroll-mt-24 order-4 rounded-3xl border border-outline-variant/15 bg-surface-container-lowest p-2 pt-0 shadow-sm sm:p-6">
                  <div className="mb-1 p-1 py-2 flex items-center gap-2 sm:mb-4">
                    <span className="material-symbols-outlined text-[20px] text-secondary">bolt</span>
                    <h3 className="font-headline-sm text-[15px] font-extrabold text-on-surface sm:text-base">
                      Delivery Speed &amp; Slot
                    </h3>
                  </div>
                  <p className="mb-3 hidden text-[11px] font-semibold text-on-surface-variant sm:block">
                    Orders for today must be placed by {checkoutSettings?.orderCutoffTime ?? "20:00"}.
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
                    <label className={`flex cursor-pointer items-start gap-2 rounded-2xl border p-3 transition-colors ${deliverySpeed === "express" && isExpressOptionAvailable ? "border-primary bg-primary/5" : "border-outline-variant/20 bg-surface-container-low/40"} ${!isExpressOptionAvailable ? "cursor-not-allowed opacity-50" : ""}`}>
                      <input
                        type="radio"
                        name="cart_delivery_speed"
                        checked={deliverySpeed === "express" && isExpressOptionAvailable}
                        disabled={!isExpressOptionAvailable}
                        onChange={() => setDeliverySpeed("express")}
                        className="mt-1 accent-primary"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2 text-xs font-bold text-on-surface">
                          <span>Express 45-60 Mins</span>
                          <span>{expressDeliveryFee > 0 ? `₹${expressDeliveryFee}` : "FREE"}</span>
                        </span>
                        <span className="mt-1 block text-[11px] text-on-surface-variant">
                          {isExpressOptionAvailable ? (
                            "Arrives in 45–60 min"
                          ) : !expressEligibility.eligible ? (
                            expressEligibility.reason
                          ) : (
                            <>
                              Available daily from {checkoutSettings?.expressStartHour ?? 6}:00 to{" "}
                              {checkoutSettings?.expressEndHour ?? 21}:00
                            </>
                          )}
                        </span>
                      </span>
                    </label>

                    <div
                      onClick={() => setDeliverySpeed("standard")}
                      className={`flex cursor-pointer flex-col rounded-2xl border p-3 transition-colors ${deliverySpeed === "standard" ? "border-primary bg-primary/5" : "border-outline-variant/20 bg-surface-container-low/40"}`}
                    >
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="radio"
                          name="cart_delivery_speed"
                          checked={deliverySpeed === "standard"}
                          onChange={() => setDeliverySpeed("standard")}
                          className="mt-1 accent-primary"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2 text-xs font-bold text-on-surface">
                            <span>Standard Delivery</span>
                            <span>{standardDeliveryFee > 0 ? `₹${standardDeliveryFee}` : "FREE"}</span>
                          </span>
                          <span className="mt-1 block text-[11px] text-on-surface-variant">Configured delivery window</span>
                        </span>
                      </label>
                      {deliverySlots.length > 0 && (
                        <div
                          ref={deliverySlotMenuRef}
                          onClick={(event) => event.stopPropagation()}
                          className="relative mt-2 pl-5"
                        >
                          <button
                            type="button"
                            aria-label="Delivery time"
                            aria-haspopup="listbox"
                            aria-expanded={isDeliverySlotMenuOpen}
                            onClick={() => {
                              setDeliverySpeed("standard");
                              setIsDeliverySlotMenuOpen((prev) => !prev);
                            }}
                            className="flex w-full items-center justify-between rounded-lg border border-outline-variant/30 bg-white px-1 py-1 text-left text-xs font-semibold text-on-surface transition-colors hover:border-primary/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30 cursor-pointer"
                          >
                            <span className="">
                              {activeStandardSlot?.title ?? "Select delivery slot"}
                            </span>
                            <span
                              className={`material-symbols-outlined shrink-0 !text-[14px] !font-extrabold text-black transition-transform duration-200 ${
                                isDeliverySlotMenuOpen ? "rotate-180" : ""
                              }`}
                            >
                              expand_more
                            </span>
                          </button>

                          {isDeliverySlotMenuOpen && (
                            <div
                              role="listbox"
                              aria-label="Standard delivery slots"
                              data-testid="standard-slot-dropdown-menu"
                              className="mt-1.5 h-56 overflow-y-auto overscroll-auto rounded-xl border border-outline-variant/25 bg-white p-1 shadow-md animate-in fade-in slide-in-from-top-1 duration-150"
                            >
                              {deliverySlots.map((slot) => {
                                const isSlotSelected = activeStandardSlot?.id === slot.id;
                                return (
                                  <button
                                    key={slot.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isSlotSelected}
                                    onClick={() => {
                                      setDeliverySpeed("standard");
                                      setSelectedSlotId(slot.id);
                                      setIsDeliverySlotMenuOpen(false);
                                    }}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                                      isSlotSelected
                                        ? "bg-primary/10 font-bold text-primary"
                                        : "font-medium text-on-surface hover:bg-surface-container-low"
                                    }`}
                                  >
                                    <span className="min-w-0 flex-1">{slot.title}</span>
                                    {isSlotSelected && (
                                      <span className="material-symbols-outlined shrink-0 text-[16px] text-primary">
                                        check
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="mt-3 font-semibold text-on-surface-variant hidden text-[500px]">
                    Fulfilled by {deliveryConfig.storeName}
                  </p>
                </section>

                <button
                    id="cart-proceed-cta"
                    type="button"
                    onClick={handleProceedToCheckout}
                    disabled={items.length === 0}
                    className={`scroll-mt-24 order-5 w-full py-3.5 px-6 rounded-2xl font-headline-sm text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98] ${
                      items.length === 0
                        ? "bg-surface-container-high text-outline cursor-not-allowed shadow-none"
                        : "bg-primary text-white hover:bg-primary-container hover:shadow-lg cursor-pointer"
                    }`}
                  >
                    <span>{`Proceed to Checkout · ₹${Number(finalTotal ?? 0).toLocaleString("en-IN")}`}</span>
                    <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                  </button>

                {/* Proceed to Checkout CTA (Bill Summary intentionally omitted from Cart) */}
                <div className="order-5 hidden size-lvh rounded-3xl border border-outline-variant/15 bg-surface-container-lowest p-4 shadow-sm sm:p-6">
                  <button
                    type="button"
                    onClick={handleProceedToCheckout}
                    disabled={items.length === 0}
                    className={`w-full py-3.5 px-6 rounded-2xl font-headline-sm text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98] ${
                      items.length === 0
                        ? "bg-surface-container-high text-outline cursor-not-allowed shadow-none"
                        : "bg-primary text-white hover:bg-primary-container hover:shadow-lg cursor-pointer"
                    }`}
                  >
                    <span>{`Proceed to Checkout · ₹${Number(finalTotal ?? 0).toLocaleString("en-IN")}`}</span>
                    <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                  </button>
                  <div className="hidden sm:flex items-center justify-center gap-4 mt-4 pt-1 text-[11px] text-on-surface-variant font-medium">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[14px] text-primary">lock</span>
                      100% Safe Payments
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[14px] text-primary">replay</span>
                      Easy 24h Returns
                    </span>
                  </div>
                </div>

              </div>
            </div>
          )}
        </div>

        {/* {showPinnedAddressPicker &&
          (pinnedAddressStage === "tracking" || pinnedAddressStage === "choice") && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="pinned-delivery-title"
              className="w-full max-w-lg overflow-hidden rounded-3xl bg-surface-container-lowest shadow-2xl"
            >
              <ScrollableListContainer containOverscroll className="max-h-[90vh] p-5 sm:p-6">
                <div className="flex items-center justify-between border-b border-outline-variant/15 pb-3">
                  <div>
                    <h3 id="pinned-delivery-title" className="font-headline-sm text-base font-extrabold text-on-surface">
                      Deliver to your current location
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPinnedAddressPicker(false)}
                    aria-label="Close pinned delivery location"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-outline hover:bg-surface-container"
                  >
                    <span className="material-symbols-outlined">close</span>
                  </button>
                </div>

                {pinnedAddressStage === "tracking" ? (
                  <div className="flex min-h-64 flex-col items-center justify-center px-4 py-8 text-center">
                    <span
                      data-testid="cart-track-location-spinner"
                      className="relative mb-5 inline-flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary"
                      aria-hidden="true"
                    >
                      <span className="gps-radar-ring absolute inset-0 rounded-full border border-emerald-600/60 bg-emerald-400/20" />
                      <span className="gps-radar-ring-delayed absolute inset-0 rounded-full border border-primary/50" />
                      <span className="material-symbols-outlined relative z-10 text-[30px] animate-pulse">my_location</span>
                    </span>
                    <h4 className="text-base font-extrabold text-on-surface">Tracking your location</h4>
                    <p className="mt-2 max-w-xs text-sm leading-6 text-on-surface-variant">
                      Please allow location access. We’ll pinpoint your position on the map next.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowPinnedAddressPicker(false)}
                      className="mt-6 rounded-xl border border-outline-variant/30 px-4 py-2 text-xs font-bold text-on-surface-variant hover:bg-surface-container-low"
                    >
                      Cancel
                    </button>
                  </div>
                ) : pinnedAddressStage === "choice" ? (
                  <div className="space-y-3 pt-4">
                    <button
                      type="button"
                      aria-busy={isGettingPinnedLocation}
                      onClick={chooseCurrentPinnedLocation}
                      disabled={isGettingPinnedLocation}
                      className={`flex w-full items-center gap-3 rounded-2xl border p-4 text-left transition-colors cursor-pointer disabled:cursor-wait ${
                        isGettingPinnedLocation
                          ? "gps-track-button-active border-primary/50"
                          : "border-primary/30 bg-primary/5 hover:bg-primary/10"
                      }`}
                    >
                      {isGettingPinnedLocation ? (
                        <span
                          data-testid="cart-track-location-spinner"
                          className="relative inline-flex h-6 w-6 shrink-0 items-center justify-center text-primary"
                          aria-hidden="true"
                        >
                          <span className="gps-radar-ring absolute inset-0 rounded-full border border-emerald-600/60 bg-emerald-400/20" />
                          <span className="gps-radar-ring-delayed absolute inset-0 rounded-full border border-primary/50" />
                          <span className="material-symbols-outlined relative z-10 text-primary animate-pulse">
                            my_location
                          </span>
                        </span>
                      ) : (
                        <span className="material-symbols-outlined text-primary">my_location</span>
                      )}
                      <span>
                        <span className="block text-sm font-bold text-on-surface">
                          {isGettingPinnedLocation ? "Finding your location…" : "Track current location"}
                        </span>
                        <span className="mt-1 block text-xs text-on-surface-variant">
                          Allow location access, then review the pin on the map.
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={openPinMap}
                      className="flex w-full items-center gap-3 rounded-2xl border border-outline-variant/30 p-4 text-left hover:border-primary/40 hover:bg-surface-container-low cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-primary">add_location_alt</span>
                      <span>
                        <span className="block text-sm font-bold text-on-surface">Mark your area with a pin</span>
                        <span className="mt-1 block text-xs text-on-surface-variant">
                          Tap the map or drag the marker to the delivery point.
                        </span>
                      </span>
                    </button>
                  </div>
                ) : null}
              </ScrollableListContainer>
            </section>
          </div>
        )} */}

        {showCurrentLocationAddressNotice && (
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
            onClick={() => setShowCurrentLocationAddressNotice(false)}
          >
            <section
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="cart-current-location-notice-title"
              aria-describedby="cart-current-location-notice-message"
              className="w-full max-w-sm rounded-3xl border border-outline-variant/20 bg-surface-container-lowest p-5 text-center shadow-2xl sm:p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/10" aria-hidden="true">
                <span className="material-symbols-outlined inline-flex text-amber-700" aria-hidden="true">
                  location_on
                </span>
              </div>
              
              <h2 id="cart-current-location-notice-title" className="text-base font-extrabold text-on-surface">
                Delivery address already selected
              </h2>
              <p id="cart-current-location-notice-message" className="mt-2 text-sm leading-relaxed text-on-surface-variant">
                To use this option, unselect the selected address before
              </p>
              <button
                type="button"
                autoFocus
                onClick={() => setShowCurrentLocationAddressNotice(false)}
                className="mt-5 min-h-11 w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-container"
              >
                OK
              </button>
            </section>
          </div>
        )}

        {pinnedAddressStage === "map" && (
          <section
            className="fixed inset-0 z-[110] flex h-dvh flex-col bg-white"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cart-pinned-map-title"
          >
            <header className="flex shrink-0 items-center gap-3 border-b border-gray-200 px-4 py-3 sm:px-6">
              <button
                type="button"
                aria-label={editingSavedAddress ? "Back to address details" : "Close location map"}
                onClick={() => {
                  if (editingSavedAddress) {
                    setPinnedAddressStage("details");
                  } else {
                    closePinnedLocationFlow();
                    setSavePinnedLocationAsAddress(false);
                  }
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100"
              >
                <span className="material-symbols-outlined">arrow_back</span>
              </button>
              <div className="min-w-0 flex-1">
                <h2 id="cart-pinned-map-title" className="font-extrabold text-gray-950">Choose your location</h2>
                <p className="text-xs text-gray-600">Move the pin until it marks your delivery point.</p>
              </div>
              <button
                type="button"
                aria-label="Close map"
                onClick={() => {
                  closePinnedLocationFlow();
                  setSavePinnedLocationAsAddress(false);
                  setEditingSavedAddress(null);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-6">
              <div className="mx-auto max-w-4xl">
                <LazyLocationPinPicker
                  position={pinnedCoordinates}
                  allowPinMovement
                  defaultCenter={deliveryConfig.storeCoordinates}
                  onChange={handlePinnedCoordinatesChange}
                  onAddressResolved={setResolvedPinnedAddress}
                  accuracyMeters={pinnedLocationAccuracyMeters}
                  mapClassName="h-[62vh] min-h-[360px] w-full overflow-hidden rounded-2xl border border-gray-200 sm:h-[64vh]"
                  showAddressPreview={false}
                />
              </div>
            </div>
            <div className="shrink-0 border-t border-gray-200 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(0,0,0,0.06)] sm:px-6">
              <div className="mx-auto max-w-4xl">
                {pinnedLocationServiceability && (
                  <div className="mb-2">
                    <p className={`text-xs font-semibold ${pinnedLocationServiceability.eligible ? "text-green-800" : "text-red-700"}`}>
                      {pinnedLocationServiceability.eligible
                        ? `${pinnedLocationServiceability.distanceKm} km from ${deliveryConfig.storeName} · within delivery area`
                        : pinnedLocationServiceability.reason}
                    </p>
                    {pinnedLocationServiceability.eligible && pinnedLocationExpressEligibility && (
                      <p className="mt-1 text-[11px] font-medium text-gray-600">
                        {pinnedLocationExpressEligibility.eligible
                          ? "Express and standard delivery available at this pin"
                          : pinnedLocationExpressEligibility.reason}
                      </p>
                    )}
                  </div>
                )}
                <p className="mb-3 min-h-10 text-sm font-semibold leading-5 text-gray-900" aria-live="polite">
                  {resolvedPinnedAddress?.formattedAddress ||
                    (pinnedCoordinates
                      ? "Finding the address for this pin…"
                      : "Use current location or tap the map to select a point.")}
                </p>
                <button
                  type="button"
                  onClick={() => void acceptPinnedLocation()}
                  disabled={
                    !pinnedCoordinates ||
                    !resolvedPinnedAddress ||
                    !pinnedLocationServiceability?.eligible ||
                    isPreparingPinnedAddress
                  }
                  className="w-full rounded-xl bg-green-800 px-5 py-3 font-bold text-white transition hover:bg-green-900 disabled:cursor-not-allowed disabled:bg-gray-300"
                >
                  {isPreparingPinnedAddress ? "Preparing address…" : "Choose this location"}
                </button>
              </div>
            </div>
          </section>
        )}

        {pinnedAddressStage === "details" && pinnedCoordinates && resolvedPinnedAddress && (
          <section
            className="fixed inset-0 z-[110] flex h-dvh flex-col bg-[#fbfcf9]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cart-pinned-details-title"
          >
            <header className="flex shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-4 py-3 sm:px-6">
              <button
                type="button"
                aria-label={editingSavedAddress ? "Back to address selection" : "Back to map"}
                onClick={() => {
                  if (editingSavedAddress) {
                    setPinnedAddressStage("choice");
                    setEditingSavedAddress(null);
                    setSavePinnedLocationAsAddress(false);
                  } else {
                    setPinnedAddressStage("map");
                  }
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100"
              >
                <span className="material-symbols-outlined">arrow_back</span>
              </button>
              <div className="min-w-0 flex-1">
                <h2 id="cart-pinned-details-title" className="font-extrabold text-gray-950">
                  {editingSavedAddress ? "Edit address details" : "Add address details"}
                </h2>
                <p className="text-xs text-gray-600">
                  {editingSavedAddress ? "Update your delivery details and location." : "Your location pin and coordinates are included."}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close address details"
                onClick={() => {
                  setPinnedAddressStage("choice");
                  setEditingSavedAddress(null);
                  setSavePinnedLocationAsAddress(false);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-gray-100"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6">
              <form
                id="cart-pinned-address-details-form"
                className="mx-auto max-w-xl space-y-3 sm:space-y-5"
                onSubmit={(event) => {
                  event.preventDefault();
                  usePinnedDeliveryAddress();
                }}
              >
                <div className="border-b border-gray-200 pb-1">
                  <h3 className="text-sm font-extrabold text-gray-900 sm:text-base">Address details</h3>
                </div>
                <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="cart-pinned-house-no">
                  House / door number
                  <input
                    id="cart-pinned-house-no"
                    value={pinnedHouseRoomNo}
                    onChange={(event) => setPinnedHouseRoomNo(event.target.value)}
                    placeholder="e.g. 14/2, Door 3B"
                    autoComplete="address-line1"
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-normal outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-700/15 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="cart-pinned-building">
                  Apartment / Building No <span className="font-normal text-gray-500">(Optional)</span>
                  <input
                    id="cart-pinned-building"
                    value={pinnedApartmentNo}
                    onChange={(event) => setPinnedApartmentNo(event.target.value)}
                    placeholder="e.g. Amman Apartments, Block B"
                    autoComplete="address-line2"
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-normal outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-700/15 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="cart-pinned-floor">
                  Floor No <span className="font-normal text-gray-500">(Optional)</span>
                  <input
                    id="cart-pinned-floor"
                    value={pinnedFloor}
                    onChange={(event) => setPinnedFloor(event.target.value)}
                    placeholder="e.g. 2nd Floor"
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-normal outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-700/15 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm"
                  />
                </label>
                <div>
                  <p className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm">Full address</p>
                  <div className="mt-1 min-h-16 rounded-lg border border-gray-300 bg-gray-100 px-3 py-2 text-xs leading-4 text-gray-700 sm:mt-2 sm:min-h-20 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm sm:leading-6">
                    {resolvedPinnedAddress.formattedAddress ||
                      [resolvedPinnedAddress.street, resolvedPinnedAddress.area, resolvedPinnedAddress.city, resolvedPinnedAddress.state, resolvedPinnedAddress.pincode]
                        .filter(Boolean)
                        .join(", ")}
                  </div>
                </div>
                <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="cart-pinned-landmark">
                  Landmark / Nearby Places <span className="font-normal text-gray-500">(Optional)</span>
                  <input
                    id="cart-pinned-landmark"
                    value={pinnedLandmarkInput}
                    onChange={(event) => setPinnedLandmarkInput(event.target.value)}
                    placeholder="e.g. Near the bus stand"
                    className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-normal outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-700/15 sm:mt-2 sm:rounded-xl sm:px-4 sm:py-3 sm:text-sm"
                  />
                </label>
                <p className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-[11px] text-green-900 sm:rounded-xl sm:text-xs">
                  <span className="material-symbols-outlined text-[16px]">location_on</span>
                  Coordinates: {pinnedCoordinates.lat.toFixed(6)}, {pinnedCoordinates.lng.toFixed(6)}
                </p>
                {!editingSavedAddress && (
                  <>
                    <div className="border-b border-gray-200 pb-1 pt-1">
                      <h3 className="text-sm font-extrabold text-gray-900 sm:text-base">Contact details</h3>
                    </div>
                    <label className="block text-xs font-bold leading-4 text-gray-800 sm:text-sm" htmlFor="cart-pinned-phone">
                      Phone number
                      <div className="mt-1 flex overflow-hidden rounded-lg border border-gray-300 bg-white focus-within:border-green-700 focus-within:ring-2 focus-within:ring-green-700/15 sm:mt-2 sm:rounded-xl">
                        <span className="flex items-center border-r border-gray-200 px-3 text-xs text-gray-600 sm:px-4 sm:text-sm">+91</span>
                        <input
                          id="cart-pinned-phone"
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel-national"
                          value={pinnedAddressPhone}
                          onChange={(event) => setPinnedAddressPhone(sanitizeIndianPhoneInput(event.target.value))}
                          className="min-w-0 flex-1 px-3 py-2 text-xs font-normal outline-none sm:px-4 sm:py-3 sm:text-sm"
                        />
                      </div>
                    </label>
                  </>
                )}
              </form>
            </div>
            <div className="shrink-0 border-t border-gray-200 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
              <button
                type="submit"
                form="cart-pinned-address-details-form"
                disabled={isSavingPinnedAddress}
                className="mx-auto block w-full max-w-xl rounded-xl bg-green-800 px-5 py-3 font-bold text-white transition hover:bg-green-900 disabled:cursor-wait disabled:opacity-60"
              >
                {isSavingPinnedAddress
                  ? "Saving address…"
                  : savePinnedLocationAsAddress
                    ? editingSavedAddress ? "Save changes" : "Save address"
                    : "Use this delivery address"}
              </button>
            </div>
          </section>
        )}

      </main>

      <LocationPermissionDialog
        isOpen={showLocationPermissionModal}
        onClose={() => setShowLocationPermissionModal(false)}
        onRetry={chooseCurrentPinnedLocation}
        isRetrying={isGettingPinnedLocation}
        fallbackActionLabel="Mark on map"
        onFallbackAction={() => {
          setShowLocationPermissionModal(false);
          openPinMap();
        }}
      />

      <PhoneVerificationModal
        isOpen={showRecipientOtpModal}
        onClose={() => setShowRecipientOtpModal(false)}
        initialPhone={formatStoredIndianPhone(activeRecipientDigits)}
        initialCountryCode={DEFAULT_INDIA_COUNTRY_CODE}
        purpose={
          user &&
          !user.phoneVerified &&
          (!useDifferentRecipient || activeRecipientDigits === accountPhoneDigits)
            ? "account"
            : "delivery"
        }
        title={
          user &&
          !user.phoneVerified &&
          (!useDifferentRecipient || activeRecipientDigits === accountPhoneDigits)
            ? "Verify Recipient Phone Number"
            : "Verify Delivery Phone Number"
        }
        subtitle={
          user &&
          !user.phoneVerified &&
          (!useDifferentRecipient || activeRecipientDigits === accountPhoneDigits)
            ? "Verify this phone number with a one-time OTP to continue checkout and save it to your account."
            : "Verify this recipient phone number with a one-time OTP for this delivery."
        }
        onSuccess={(verifiedPhone) => {
          const verifiedDigits = extractIndianNationalDigits(verifiedPhone);
          const storedPhone = formatStoredIndianPhone(verifiedDigits);
          hasEditedRecipientPhoneRef.current = true;
          if (useDifferentRecipient) {
            setRecipientDigitsInput(verifiedDigits);
          }
          setContextRecipientPhone?.(storedPhone);
          const verifiedRecord: VerifiedOrderDeliveryPhoneState = {
            verifiedPhone: storedPhone,
          };
          setLocalVerifiedDeliveryPhone(verifiedRecord);
          setContextVerifiedDeliveryPhone?.(verifiedRecord);
          setShowRecipientOtpModal(false);
          if (
            user &&
            !user.phoneVerified &&
            (!useDifferentRecipient || verifiedDigits === accountPhoneDigits)
          ) {
            void refreshUser?.();
          }
          toast.success(`Recipient number ${storedPhone} verified!`);
        }}
      />

      {!isLoading &&
        !cartError &&
        items.length > 0 &&
        nextMobileSection &&
        !showPinnedAddressPicker &&
        !showRecipientOtpModal &&
        !showLocationPermissionModal && (
          <button
            type="button"
            data-testid="mobile-next-section-btn"
            data-next-section={nextMobileSection.id}
            onClick={handleMoveToNextMobileSection}
            aria-label={`Move to next section: ${nextMobileSection.label}`}
            title={`Move to ${nextMobileSection.label}`}
            className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 flex h-10 w-10 items-center justify-center rounded-full border border-white/30 bg-primary text-white shadow-lg transition-all hover:bg-primary-container active:scale-95 md:hidden cursor-pointer"
          >
            <span className="material-symbols-outlined text-[22px]">arrow_downward</span>
          </button>
        )}

      <StoreFooter />
      <BottomNav />
    </div>
  );
}
