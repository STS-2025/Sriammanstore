import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "@tanstack/react-router";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import { useNotifications } from "../../context/NotificationContext";
import { useLanguage } from "../../context/LanguageContext";
import { productService } from "../../services/productService";
import { addressService, STORE_ADDRESSES_UPDATED_EVENT } from "../../services/addressService";
import {
  settingsService,
  DEFAULT_DELIVERY_SETTINGS,
  type StoreDeliverySettings,
} from "../../services/settingsService";
import { calculateDistanceKm, STORE_COORDINATES } from "../../lib/haversine";
import { getDrivingRoute } from "../../services/routingService";
import {
  reverseGeocodeCoordinates,
  type ResolvedPostalAddress,
} from "../../services/reverseGeocodingService";
import { extractAddressFormPatch } from "../../lib/addressFormUtils";
import { useCartFlyAnimation } from "../../hooks/useCartFlyAnimation";
import { useTransientFlag } from "../../hooks/useTransientAction";
import {
  OPEN_MOBILE_SEARCH_EVENT,
  CLOSE_MOBILE_SEARCH_EVENT,
  MOBILE_SEARCH_STATE_EVENT,
  shouldEnableMobileScrollHide,
  showMobileScrollChrome,
  useMobileScrollHide,
  useMobileScrolledPastTop,
} from "../../hooks/useMobileScrollHide";
import { VoiceSearchButton } from "../search/VoiceSearchButton";
import { ScrollableListContainer } from "../ui/ScrollableListContainer";
import type { LocationCoordinates } from "../location/LocationPinPicker";
import type { Address, Category } from "../../types";
import { ChevronDown, MapPin, X } from "lucide-react";
import { toast } from "sonner";
import logo from "../../assests/logo.png";

let cachedGuestHeaderAddress: Address | null = null;

function resolveHeaderDefaultAddress(list: Address[]): Address | null {
  return list.find((address) => address.isDefault) || list[0] || null;
}

export function StoreHeader({ isHomePage: isHomePageProp }: { isHomePage?: boolean } = {}) {
  const { user, isLoading } = useAuth();
  const { cartCount, cartSubtotal } = useCart();
  const { unreadCount } = useNotifications();
  const { language, toggleLanguage, t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [categories, setCategories] = useState<Category[]>([]);
  const initialCachedAddresses =
    addressService.getCachedAddressesSnapshot?.(user?.id, user?.legacySassId) ?? null;
  const [addresses, setAddresses] = useState<Address[]>(() => initialCachedAddresses ?? []);
  const [defaultAddress, setDefaultAddress] = useState<Address | null>(() =>
    user?.id
      ? initialCachedAddresses
        ? resolveHeaderDefaultAddress(initialCachedAddresses)
        : null
      : cachedGuestHeaderAddress
  );
  const [deliveryConfig, setDeliveryConfig] =
    useState<StoreDeliverySettings>(DEFAULT_DELIVERY_SETTINGS);
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const [routeEtaMinutes, setRouteEtaMinutes] = useState<number | null>(null);
  const [isAddressPickerOpen, setIsAddressPickerOpen] = useState(false);
  const [addressSearch, setAddressSearch] = useState("");
  const [isTrackingLocation, setIsTrackingLocation] = useState(false);
  const [pinBounceActive, triggerPinBounce] = useTransientFlag(700);
  const [liveLocation, setLiveLocation] = useState<LocationCoordinates | null>(null);
  const [liveLocationAccuracyMeters, setLiveLocationAccuracyMeters] = useState<number | null>(null);
  const [resolvedLiveAddress, setResolvedLiveAddress] =
    useState<ResolvedPostalAddress | null>(null);
  const [isResolvingLiveAddress, setIsResolvingLiveAddress] = useState(false);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);
  const [isHeaderCompact, setIsHeaderCompact] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isMobileSearchFocused, setIsMobileSearchFocused] = useState(false);
  const [mobileSearchFocusTick, setMobileSearchFocusTick] = useState(0);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dropdownButtonRef = useRef<HTMLButtonElement>(null);
  const desktopCartTargetRef = useRef<HTMLDivElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const locationRequestIdRef = useRef(0);
  const liveAddressLookupTimerRef = useRef<number | null>(null);
  const isLiveAddressLookupRunningRef = useRef(false);
  const liveAddressLookupRequestIdRef = useRef(0);
  const latestLiveLocationRef = useRef<LocationCoordinates | null>(null);
  const lastLiveAddressLookupAtRef = useRef(0);
  const showHeaderCartAdded = useCartFlyAnimation(desktopCartTargetRef, "desktop");
  const navigate = useNavigate();
  const currentPath = typeof window !== "undefined" ? window.location.pathname : "/";
  const isHomePage = isHomePageProp ?? currentPath === "/";
  const isSearchEnabledPage = currentPath === "/" || currentPath === "/shop";
  const showBackButton = currentPath !== "/";
  const isMobileScrolledPastTop = useMobileScrolledPastTop();
  const isMobileSearchOnlyMode = isHomePage && isMobileSearchOpen;
  const showMobileHeaderSearch =
    (isHomePage && isMobileScrolledPastTop) || isMobileSearchOpen;
  const isMobileScrollHidden = useMobileScrollHide({
    resetKey: currentPath,
    enabled: shouldEnableMobileScrollHide(currentPath),
    paused: isAddressPickerOpen || isMobileSearchFocused || isMobileSearchOpen,
    mode:
      currentPath === "/"
        ? "scroll-up"
        : currentPath === "/shop"
          ? "top-end"
          : "idle",
  });

  const handleBack = () => {
    if (typeof window === "undefined") return;
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    void navigate({ to: "/" as any });
  };
  const liveLocationServiceability = liveLocation
    ? addressService.validateDeliveryServiceability(liveLocation, deliveryConfig)
    : null;

  const stopLiveLocation = useCallback(() => {
    locationRequestIdRef.current += 1;
    setIsTrackingLocation(false);
  }, []);

  const queueLiveAddressLookup = useCallback((coordinates: LocationCoordinates) => {
    latestLiveLocationRef.current = coordinates;
    if (liveAddressLookupTimerRef.current !== null) {
      window.clearTimeout(liveAddressLookupTimerRef.current);
    }

    const lookup = () => {
      liveAddressLookupTimerRef.current = null;
      if (isLiveAddressLookupRunningRef.current) return;

      const latestCoordinates = latestLiveLocationRef.current;
      if (!latestCoordinates) return;
      const waitForRateLimit = Math.max(
        0,
        10_000 - (Date.now() - lastLiveAddressLookupAtRef.current),
      );
      if (waitForRateLimit > 0) {
        liveAddressLookupTimerRef.current = window.setTimeout(lookup, waitForRateLimit);
        return;
      }

      isLiveAddressLookupRunningRef.current = true;
      const requestId = ++liveAddressLookupRequestIdRef.current;
      lastLiveAddressLookupAtRef.current = Date.now();
      setIsResolvingLiveAddress(true);
      void reverseGeocodeCoordinates(latestCoordinates)
        .then((address) => {
          if (requestId === liveAddressLookupRequestIdRef.current) {
            setResolvedLiveAddress(address);
          }
        })
        .catch((error) => {
          if (requestId === liveAddressLookupRequestIdRef.current) {
            toast.error(
              error instanceof Error
                ? error.message
                : "Could not find the address for this location.",
            );
          }
        })
        .finally(() => {
          isLiveAddressLookupRunningRef.current = false;
          if (requestId === liveAddressLookupRequestIdRef.current) {
            setIsResolvingLiveAddress(false);
          }
          const newestCoordinates = latestLiveLocationRef.current;
          if (
            newestCoordinates &&
            (requestId !== liveAddressLookupRequestIdRef.current ||
              newestCoordinates.lat !== latestCoordinates.lat ||
              newestCoordinates.lng !== latestCoordinates.lng)
          ) {
            queueLiveAddressLookup(newestCoordinates);
          }
        });
    };

    liveAddressLookupTimerRef.current = window.setTimeout(lookup, 500);
  }, []);

  useEffect(() => {
    if (!isAddressPickerOpen) {
      stopLiveLocation();
      liveAddressLookupRequestIdRef.current += 1;
      if (liveAddressLookupTimerRef.current !== null) {
        window.clearTimeout(liveAddressLookupTimerRef.current);
        liveAddressLookupTimerRef.current = null;
      }
      latestLiveLocationRef.current = null;
      setLiveLocation(null);
      setLiveLocationAccuracyMeters(null);
      setResolvedLiveAddress(null);
    }
  }, [isAddressPickerOpen, stopLiveLocation]);

  useEffect(
    () => () => {
      locationRequestIdRef.current += 1;
      if (liveAddressLookupTimerRef.current !== null) {
        window.clearTimeout(liveAddressLookupTimerRef.current);
      }
    },
    [],
  );

  const toggleLiveLocation = () => {
    if (isTrackingLocation) {
      stopLiveLocation();
      liveAddressLookupRequestIdRef.current += 1;
      if (liveAddressLookupTimerRef.current !== null) {
        window.clearTimeout(liveAddressLookupTimerRef.current);
        liveAddressLookupTimerRef.current = null;
      }
      latestLiveLocationRef.current = null;
      setLiveLocation(null);
      setLiveLocationAccuracyMeters(null);
      setResolvedLiveAddress(null);
      setIsResolvingLiveAddress(false);
      return;
    }
    if (!navigator.geolocation) {
      toast.error("This browser does not provide location tracking.");
      return;
    }

    setLiveLocation(null);
    setLiveLocationAccuracyMeters(null);
    setResolvedLiveAddress(null);
    setIsTrackingLocation(true);
    const requestId = ++locationRequestIdRef.current;
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (requestId !== locationRequestIdRef.current) return;
          const coordinates = { lat: coords.latitude, lng: coords.longitude };
          setLiveLocation(coordinates);
          setLiveLocationAccuracyMeters(coords.accuracy);
          setIsTrackingLocation(false);
          queueLiveAddressLookup(coordinates);
        },
        (error) => {
          if (requestId !== locationRequestIdRef.current) return;
          stopLiveLocation();
          toast.error(
            error.code === error.PERMISSION_DENIED
              ? "Allow location access to use your current location."
              : "Could not get your location. Please try again.",
          );
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    } catch {
      stopLiveLocation();
      toast.error("Could not get your location. Try again from a secure connection.");
    }
  };

  const setLiveLocationAsAddress = async () => {
    if (!liveLocation) return;
    const position = liveLocation;
    const serviceability = addressService.validateDeliveryServiceability(position, deliveryConfig);
    if (!serviceability.eligible) {
      toast.error(
        serviceability.reason ||
          `This location is approximately ${serviceability.distanceKm} km from ${deliveryConfig.storeName}, beyond the delivery radius.`,
      );
      return;
    }
    setIsSavingAddress(true);
    try {
      const resolved = resolvedLiveAddress || (await reverseGeocodeCoordinates(position));
      const patch = extractAddressFormPatch(resolved);
      const addressData = {
        tag: "Other" as const,
        name: "Current location",
        phone: user?.phone || "",
        houseNo: patch.houseNo || "Current location",
        street: patch.street || "Pinned location",
        ...(patch.landmark ? { landmark: patch.landmark } : {}),
        city: patch.city || "",
        pincode: patch.pincode || "",
        lat: position.lat,
        lng: position.lng,
        isDefault: true,
      };

      if (user?.id) {
        const savedAddress = await addressService.addAddress({ ...addressData, userId: user.id });
        setAddresses((current) => [
          ...current.map((address) => ({ ...address, isDefault: false })),
          savedAddress,
        ]);
        setDefaultAddress(savedAddress);
      } else {
        const liveGuestAddress = { ...addressData, id: "live-location", userId: "" };
        cachedGuestHeaderAddress = liveGuestAddress;
        setDefaultAddress(liveGuestAddress);
      }

      stopLiveLocation();
      setIsAddressPickerOpen(false);
      triggerPinBounce();
      toast.success("Delivery location updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not set this delivery location.");
    } finally {
      setIsSavingAddress(false);
    }
  };

  const fetchCategories = useCallback(async (forceRefresh = false) => {
    setCategoriesLoading(true);
    setCategoriesError(null);
    try {
      const data = await productService.getCategories(forceRefresh);
      setCategories(data || []);
    } catch (err: any) {
      console.error("Failed to load categories from Firebase:", err);
      setCategoriesError(err?.message || "Failed to load categories from Firebase database.");
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  // Fetch categories once on mount
  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  useEffect(() => {
    let cancelled = false;
    settingsService
      .getDeliveryConfiguration()
      .then((config) => {
        if (!cancelled) setDeliveryConfig(config);
      })
      .catch((error) => console.error("Failed to load delivery settings for the header:", error));
    return () => {
      cancelled = true;
    };
  }, []);

  const prevHeaderUserIdRef = useRef<string | undefined>(user?.id);

  useEffect(() => {
    let cancelled = false;
    const userChanged = prevHeaderUserIdRef.current !== user?.id;
    prevHeaderUserIdRef.current = user?.id;

    if (!user?.id) {
      setAddresses([]);
      setDefaultAddress(cachedGuestHeaderAddress);
      return;
    }

    const cached =
      addressService.getCachedAddressesSnapshot?.(user.id, user.legacySassId) ?? null;
    if (cached !== null) {
      setAddresses(cached);
      setDefaultAddress(resolveHeaderDefaultAddress(cached));
    } else if (userChanged) {
      setAddresses([]);
      setDefaultAddress(null);
    }

    addressService
      .getAddresses(user.id, user.legacySassId)
      .then((fetched) => {
        if (!cancelled) {
          setAddresses(fetched);
          setDefaultAddress(resolveHeaderDefaultAddress(fetched));
        }
      })
      .catch((error) => console.error("Failed to load delivery addresses:", error));

    const handleAddressesUpdated = () => {
      if (cancelled) return;
      const latest =
        addressService.getCachedAddressesSnapshot?.(user.id, user.legacySassId) ?? null;
      if (latest !== null) {
        setAddresses(latest);
        setDefaultAddress(resolveHeaderDefaultAddress(latest));
        triggerPinBounce();
      }
    };

    window.addEventListener(STORE_ADDRESSES_UPDATED_EVENT, handleAddressesUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(STORE_ADDRESSES_UPDATED_EVENT, handleAddressesUpdated);
    };
  }, [user?.id, user?.legacySassId]);

  useEffect(() => {
    let cancelled = false;
    const address = defaultAddress;
    if (!address || (address.lat === 0 && address.lng === 0)) {
      setRouteDistanceKm(null);
      setRouteEtaMinutes(null);
      return;
    }

    const store = deliveryConfig.storeCoordinates;
    const directDistance = calculateDistanceKm(address.lat, address.lng, store.lat, store.lng);
    setRouteDistanceKm(directDistance);
    setRouteEtaMinutes(null);
    void getDrivingRoute(store, address)
      .then((route) => {
        if (!cancelled && route) {
          setRouteDistanceKm(route.distanceKm);
          setRouteEtaMinutes(route.durationMinutes + 12);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [defaultAddress, deliveryConfig]);

  const filteredAddresses = addresses.filter((address) =>
    [address.name, address.houseNo, address.street, address.landmark, address.city, address.pincode]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(addressSearch.trim().toLowerCase()),
  );

  const chooseAddress = async (address: Address) => {
    if (!user?.id || isSavingAddress) return;
    setIsSavingAddress(true);
    try {
      await addressService.setDefaultAddress(address.id, user.id);
      setAddresses((current) =>
        current.map((item) => ({ ...item, isDefault: item.id === address.id })),
      );
      setDefaultAddress({ ...address, isDefault: true });
      setIsAddressPickerOpen(false);
      setAddressSearch("");
      triggerPinBounce();
    } catch (error) {
      console.error("Failed to update default delivery address:", error);
    } finally {
      setIsSavingAddress(false);
    }
  };

  const getFullAddressLine = (address: Address | null) => {
    if (!address) return "Add address";

    const parts = [
      // address.houseNo,
      address.street,
      // address.landmark,
      address.city,
      address.pincode,
    ]
      .map((part) => part?.trim())
      .filter((part, index, values): part is string => Boolean(part) && values.indexOf(part) === index);

    return parts.join(", ") || "Add address";
  };

  // Click outside listener to dismiss category dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsCategoriesOpen(false);
      }
    }
    if (isCategoriesOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isCategoriesOpen]);

  const toggleCategoriesDropdown = () => {
    const nextState = !isCategoriesOpen;
    setIsCategoriesOpen(nextState);
    if (nextState && categories.length === 0 && !categoriesLoading && !categoriesError) {
      fetchCategories();
    }
  };

  const handleDropdownKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setIsCategoriesOpen(false);
      dropdownButtonRef.current?.focus();
    }
  };

  const handleSelectCategory = (slug: string) => {
    setIsCategoriesOpen(false);
    if (slug === "all") {
      navigate({ to: "/shop" } as any);
    } else {
      navigate({
        to: "/shop",
        search: { category: slug },
      } as any);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    setIsMobileSearchOpen(false);
    setIsMobileSearchFocused(false);
    mobileSearchInputRef.current?.blur();
    navigate({
      to: "/shop",
      search: { q: query, category: selectedCategory !== "all" ? selectedCategory : undefined },
    } as any);
  };

  useEffect(() => {
    setIsMobileSearchOpen(false);
    setIsMobileSearchFocused(false);
  }, [currentPath]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent(MOBILE_SEARCH_STATE_EVENT, { detail: isMobileSearchOpen }));
  }, [isMobileSearchOpen]);

  useEffect(() => {
    if (mobileSearchFocusTick > 0) {
      mobileSearchInputRef.current?.focus({ preventScroll: true });
    }
  }, [mobileSearchFocusTick]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOpenMobileSearch = () => {
      const activePath = window.location.pathname;
      if (isHomePageProp && activePath !== "/") return;
      showMobileScrollChrome();
      setIsMobileSearchOpen(true);
      setMobileSearchFocusTick((tick) => tick + 1);
    };
    const handleCloseMobileSearch = () => {
      setIsMobileSearchOpen(false);
      setIsMobileSearchFocused(false);
      mobileSearchInputRef.current?.blur();
    };
    window.addEventListener(OPEN_MOBILE_SEARCH_EVENT, handleOpenMobileSearch);
    window.addEventListener(CLOSE_MOBILE_SEARCH_EVENT, handleCloseMobileSearch);
    return () => {
      window.removeEventListener(OPEN_MOBILE_SEARCH_EVENT, handleOpenMobileSearch);
      window.removeEventListener(CLOSE_MOBILE_SEARCH_EVENT, handleCloseMobileSearch);
    };
  }, [isHomePageProp]);

  const getLocalAreaName = (address: Address | null) => {
    if (!address) return "Add delivery address";
    return address.landmark?.trim() || address.city?.trim() || "Add delivery address";
  };

  useEffect(() => {
    const handleScroll = () => {
      setIsHeaderCompact(isSearchEnabledPage && window.scrollY > 72);
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [isSearchEnabledPage]);

  return (
    <header
      className={`fixed top-0 left-0 w-full z-50 bg-surface-container-lowest/95 backdrop-blur-md shadow-[0_10px_25px_-5px_rgba(11,122,83,0.06),0_4px_6px_-2px_rgba(15,23,42,0.02)] transition-all duration-300 ${
        isMobileScrollHidden
          ? "-translate-y-full opacity-0 pointer-events-none md:translate-y-0 md:opacity-100 md:pointer-events-auto"
          : "translate-y-0 opacity-100"
      }`}
    >
      {/* Main Navigation Bar */}
      <div
        data-testid="mobile-store-header-bar"
        className={`w-full px-2 sm:px-4 ${
          isMobileSearchOnlyMode ? "hidden md:flex" : "flex"
        } items-start pt-2 md:items-center md:pt-0 justify-between gap-2 sm:gap-space-md transition-all duration-300 ${
          isHeaderCompact ? "h-20 md:h-14" : "h-22"
        }`}
      >
        {/* Brand & Location */}
        <div className={`${isHeaderCompact ? "relative flex md:hidden" : "relative flex"} min-w-0 -translate-y-1 items-center gap-2 sm:gap-space-sm`}>
          {showBackButton && (
            <button
              type="button"
              onClick={handleBack}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-outline-variant/25 bg-surface-container-low text-on-surface transition-colors hover:border-primary/40 hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer sm:h-10 sm:w-10"
              aria-label="Go back to previous page"
              title="Back"
            >
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </button>
          )}
          <Link to="/" className="flex shrink-0 items-center group">
            <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center text-white font-black text-xl shadow-md group-hover:scale-105 transition-transform">
              <img
                src={logo}
                alt="Srimanstore.in"
                className="h-full w-full rounded-xl object-contain"
              />
            </div>
          </Link>

          <div className="flex h-10 min-w-0 flex-col items-start justify-center">
            <span className="truncate font-headline-md text-[17px] tracking-tight text-primary font-bold sm:text-[15px]">
              Srimanstore.in
            </span>
            <span className="truncate max-w-full h-6 font-body-sm text-[15px] font-semibold leading-tight text-on-surface sm:text-[11px]">
              {isLoading ? "Restoring..." : user?.name || "Guest"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsAddressPickerOpen((open) => !open)}
            aria-haspopup="dialog"
            aria-expanded={isAddressPickerOpen}
            className="absolute left-0 top-12.5 flex w-70 items-center gap-1 rounded-lg px-1 py-0.5 text-left font-body-sm text-[13px] font-medium leading-tight text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-primary sm:left-0 sm:top-12.25 sm:w-55 sm:text-[10px]"
          >
            <MapPin className={`w-3 h-2.5 text-green-700 ${pinBounceActive ? "action-pin-bounce" : ""}`}/>
            <span className="min-w-0 truncate whitespace-nowrap">
              {getFullAddressLine(defaultAddress)}
            </span>
            <ChevronDown size={12} className="shrink-0 text-on-surface-variant" />
          </button>
        </div>

        {/* Global Search Bar */}
        {isSearchEnabledPage && (
        <form onSubmit={handleSearch} className={`${isHeaderCompact ? "hidden md:flex" : "hidden lg:flex"} flex-1 min-w-0 max-w-2xl mx-0 sm:mx-3`}>
          <div className="flex items-center bg-surface-container-lowest rounded-full p-1 pl-space-md shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)] ring-1 ring-outline-variant/30 focus-within:ring-2 focus-within:ring-primary transition-all">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search 2,000+ groceries & daily essentials..."
              className="w-full bg-transparent px-space-sm font-body-md text-body-md text-on-surface placeholder:text-outline focus:outline-none"
            />
            <VoiceSearchButton language={language} onTranscript={setSearchQuery} />
            <button
              type="submit"
              disabled={!searchQuery.trim()}
              className="bg-primary text-on-primary hover:bg-primary-container px-space-lg py-2.5 rounded-full flex items-center gap-space-xs font-label-button text-label-button transition-all shadow-[0_2px_6px_rgba(0,95,63,0.3)] ml-space-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">search</span>
              <span>Search</span>
            </button>
          </div>
        </form>
        )}

        {/* Right Actions & Navigation */}
        <div className={`${isHeaderCompact ? "flex md:hidden" : "flex"} items-center gap-0.5 sm:gap-space-md shrink-0`}>
          {/* Notifications Bell */}
          <Link
            to="/notifications"
            data-testid="header-notifications-link"
            aria-label="Notifications"
            className={`relative flex items-center justify-center rounded-full text-on-surface-variant hover:text-primary transition-colors hover:bg-surface-container-low ${
              isHomePage ? "min-h-11 min-w-11 p-2" : "p-1.75 sm:p-2"
            }`}
            title="Notifications & Store Alerts"
          >
            <span
              data-testid="header-notifications-icon"
              className={`material-symbols-outlined ${isHomePage ? "text-[29px] md:text-[24px]" : "text-[24px]"}`}
            >
              notifications
            </span>
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 bg-rose-600 text-white font-label-badge text-[10px] min-w-4 h-4 px-1 rounded-full flex items-center justify-center font-bold ring-2 ring-surface-container-lowest">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </Link>

          <Link
            to={isLoading ? "/account" : user ? "/account" : "/login"}
            aria-label={isLoading ? "Account" : user?.name ? "Account" : "Sign in"}
            className="hidden md:flex items-center justify-center pl-space-xs cursor-pointer group"
          >
            <div className="w-8 h-8 rounded-full bg-primary/20 text-primary flex items-center justify-center ring-2 ring-primary/20 group-hover:ring-primary transition-all">
              <span className="material-symbols-outlined text-[21px]">
                {user?.name ? "account_circle" : "person"}
              </span>
            </div>
          </Link>

          <Link
            to={isLoading ? "/account" : user ? "/account" : "/login"}
            data-testid="header-mobile-account-link"
            aria-label={isLoading ? "Account" : user?.name ? "Account" : "Sign in"}
            className={`md:hidden flex items-center justify-center rounded-xl text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-primary ${
              isHomePage ? "min-h-11 min-w-11 p-2" : "p-2"
            }`}
          >
            <span
              data-testid="header-mobile-account-icon"
              className={`material-symbols-outlined ${isHomePage ? "text-[29px]" : "text-[24px]"}`}
            >
              {user?.name ? "account_circle" : "person"}
            </span>
          </Link>

          <Link
            to="/cart"
            className="hidden md:flex items-center gap-1 sm:gap-space-sm bg-primary-fixed text-on-primary-fixed hover:bg-primary-fixed-dim px-2 sm:px-space-md py-2 rounded-full transition-all shadow-[0_2px_6px_rgba(11,122,83,0.12)]"
          >
            <div ref={desktopCartTargetRef} className="relative flex items-center">
              <span className="material-symbols-outlined text-primary text-[22px]">
                shopping_bag
              </span>
              {showHeaderCartAdded && (
                <span className="absolute -top-5 left-1/2 -translate-x-1/2 animate-fade-in text-xs font-black text-primary">
                  +1
                </span>
              )}
              {cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2 bg-primary text-on-primary font-label-badge text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-bold ring-1 ring-surface-container-lowest">
                  {cartCount}
                </span>
              )}
            </div>
            <div className="hidden sm:flex flex-col items-start leading-tight pr-0.5">
              <span className="font-label-badge text-[10px] font-bold uppercase opacity-80">
                Cart
              </span>
              <span className="font-headline-sm text-label-button font-extrabold">
                ₹{cartSubtotal}
              </span>
            </div>
          </Link>
        </div>
      </div>

      {showMobileHeaderSearch && (
        <div
          data-testid="mobile-header-search-row"
          className={`${
            isMobileSearchOnlyMode ? "px-3 py-2.5" : "border-t border-outline-variant/15 px-3 py-2"
          } md:hidden`}
        >
          <form
            onSubmit={handleSearch}
            className="flex items-center gap-1 rounded-full bg-surface-container-low px-2 py-1 ring-1 ring-outline-variant/30 focus-within:ring-2 focus-within:ring-primary"
          >
            <input
              ref={mobileSearchInputRef}
              id="store-header-mobile-search-input"
              type="search"
              value={searchQuery}
              onFocus={() => setIsMobileSearchFocused(true)}
              onBlur={() => setIsMobileSearchFocused(false)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setIsMobileSearchOpen(false);
                  setIsMobileSearchFocused(false);
                  mobileSearchInputRef.current?.blur();
                }
              }}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products..."
              aria-label="Search products"
              className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-sm text-on-surface placeholder:text-outline focus:outline-none"
            />
            <VoiceSearchButton language={language} onTranscript={setSearchQuery} />
            <button
              type="submit"
              aria-label="Submit search"
              disabled={!searchQuery.trim()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="material-symbols-outlined text-[18px]">search</span>
            </button>
            {isMobileSearchOpen && (
              <button
                type="button"
                aria-label="Close mobile search"
                onClick={() => {
                  setIsMobileSearchOpen(false);
                  setIsMobileSearchFocused(false);
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container"
              >
                <X size={16} />
              </button>
            )}
          </form>
        </div>
      )}

      {isAddressPickerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-testid="address-picker-backdrop"
            className="fixed inset-0 z-[110] flex items-start justify-center bg-black/45 p-0 md:items-center md:p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setIsAddressPickerOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setIsAddressPickerOpen(false);
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="address-picker-title"
              data-testid="address-picker-dialog"
              className="mobile-top-dropdown flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-b-3xl bg-surface-container-lowest text-on-surface shadow-2xl md:max-h-[calc(100dvh-2rem)] md:max-w-lg md:rounded-2xl"
            >
            <div className="bg-surface-container-low px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 md:py-4">
              <div className="mb-4 flex items-center justify-between">
                <h2 id="address-picker-title" className="text-lg font-bold">
                  Change delivery location
                </h2>
                <button
                  type="button"
                  onClick={() => setIsAddressPickerOpen(false)}
                  aria-label="Close address picker"
                  className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-container-high"
                >
                  <X size={20} />
                </button>
              </div>
              <input
                autoFocus
                type="search"
                value={addressSearch}
                onChange={(event) => setAddressSearch(event.target.value)}
                placeholder="Search saved addresses"
                aria-label="Search saved addresses"
                className="w-full rounded-xl border border-outline-variant/40 bg-surface-container-lowest px-4 py-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="border-b border-outline-variant/15 p-4 sm:px-6">
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined mt-0.5 text-[22px] text-primary">
                  my_location
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">Use current location</p>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    Use your device location once to find a nearby delivery address.
                  </p>
                  {isTrackingLocation && (
                    <p aria-live="polite" className="mt-1 text-[11px] font-medium text-primary">
                      Getting your current location…
                    </p>
                  )}
                  {liveLocation && liveLocationAccuracyMeters !== null && (
                    <p className={`mt-1 text-[11px] ${liveLocationAccuracyMeters > 1000 ? "font-semibold text-error" : "text-on-surface-variant"}`}>
                      Device reports +/-{Math.round(liveLocationAccuracyMeters)} m accuracy; coordinates: {liveLocation.lat.toFixed(5)}, {liveLocation.lng.toFixed(5)}
                      {liveLocationAccuracyMeters > 1000 && " This fix may be approximate; enable precise location or set the pin manually."}
                    </p>
                  )}
                  {isResolvingLiveAddress && (
                    <p aria-live="polite" className="mt-1 text-[11px] text-on-surface-variant">
                      Finding your address…
                    </p>
                  )}
                  {!isResolvingLiveAddress && resolvedLiveAddress && (
                    <p aria-live="polite" className="mt-1 text-[11px] font-medium text-primary">
                      {[resolvedLiveAddress.houseNo, resolvedLiveAddress.street, resolvedLiveAddress.city, resolvedLiveAddress.pincode]
                        .filter(Boolean)
                        .join(", ") || "Address details unavailable"}
                    </p>
                  )}
                  {liveLocationServiceability && (
                    <p
                      aria-live="polite"
                      className={`mt-1 text-[11px] font-medium ${
                        liveLocationServiceability.eligible ? "text-primary" : "text-error"
                      }`}
                    >
                      {liveLocationServiceability.eligible
                        ? `${liveLocationServiceability.distanceKm} km from ${deliveryConfig.storeName} · within delivery area`
                        : liveLocationServiceability.reason}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={toggleLiveLocation}
                  className={`shrink-0 rounded-lg px-3 py-2 text-xs font-bold ${
                    isTrackingLocation
                      ? "bg-surface-container text-on-surface-variant"
                      : "bg-primary text-white"
                  }`}
                >
                  {isTrackingLocation ? "Cancel" : "Get location"}
                </button>
              </div>
              {liveLocation && (
                <button
                  type="button"
                  onClick={() => void setLiveLocationAsAddress()}
                  disabled={
                    !liveLocation ||
                    !liveLocationServiceability?.eligible ||
                    isSavingAddress ||
                    isResolvingLiveAddress
                  }
                  className="mt-3 w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSavingAddress ? "Finding address…" : "Use this location"}
                </button>
              )}
            </div>

            <ScrollableListContainer
              wrapperClassName="min-h-0 flex-1 flex flex-col"
              className="min-h-0 flex-1"
            >
              {filteredAddresses.length > 0 ? (
                filteredAddresses.map((address) => (
                  <button
                    key={address.id}
                    type="button"
                    onClick={() => void chooseAddress(address)}
                    disabled={isSavingAddress}
                    className="flex w-full items-start gap-3 border-b border-outline-variant/15 px-5 py-4 text-left transition hover:bg-surface-container-low disabled:opacity-60 sm:px-6"
                  >
                    <MapPin size={18} className="mt-0.5 shrink-0 text-on-surface-variant" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        {address.tag} {address.name ? `· ${address.name}` : ""}
                        {address.isDefault && (
                          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
                            Default
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-on-surface-variant">
                        {[
                          address.houseNo,
                          address.street,
                          address.landmark,
                          address.city,
                          address.pincode,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-6 py-8 text-center text-sm text-on-surface-variant">
                  {addresses.length
                    ? "No saved addresses match your search."
                    : "You have no saved addresses yet."}
                </p>
              )}
            </ScrollableListContainer>

            <div className="border-t border-outline-variant/15 px-5 py-3 sm:px-6">
              <Link
                to={user ? "/addresses" : "/login"}
                onClick={() => setIsAddressPickerOpen(false)}
                className="text-sm font-bold text-primary hover:underline"
              >
                {addresses.length ? "Manage addresses" : "Sign in or add an address"}
              </Link>
            </div>
          </section>
        </div>,
          document.body
        )}
    </header>
  );
}
