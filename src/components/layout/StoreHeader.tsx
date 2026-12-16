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
import { SearchLeadingAction } from "../search/SearchLeadingAction";
import { ScrollableListContainer } from "../ui/ScrollableListContainer";
import type { LocationCoordinates } from "../location/LocationPinPicker";
import {
  LocationPermissionDialog,
  isGeolocationPermissionDenied,
} from "../location/LocationPermissionDialog";
import type { Address, Category } from "../../types";
import { ChevronDown, Crown, Leaf, MapPin, X } from "lucide-react";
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
  const [showLocationPermissionModal, setShowLocationPermissionModal] = useState(false);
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
  const [isDesktopSearchFocused, setIsDesktopSearchFocused] = useState(false);
  const [mobileSearchFocusTick, setMobileSearchFocusTick] = useState(0);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dropdownButtonRef = useRef<HTMLButtonElement>(null);
  const desktopCartTargetRef = useRef<HTMLDivElement>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement>(null);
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
  const isMobileSearchOnlyMode =
    isHomePage && (isMobileSearchOpen || isMobileScrolledPastTop);
  const showMobileHeaderSearch =
    (isHomePage && isMobileScrolledPastTop) || isMobileSearchOpen;
  const isMobileScrollHidden = useMobileScrollHide({
    resetKey: currentPath,
    enabled: shouldEnableMobileScrollHide(currentPath),
    paused: isAddressPickerOpen || isMobileSearchFocused || isMobileSearchOpen,
    mode:
      currentPath === "/"
        ? "scroll-up"
        : currentPath === "/shop" || currentPath === "/product"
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
      setShowLocationPermissionModal(false);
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

  const requestCurrentLocation = () => {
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
          setShowLocationPermissionModal(false);
          setLiveLocation(coordinates);
          setLiveLocationAccuracyMeters(coords.accuracy);
          setIsTrackingLocation(false);
          queueLiveAddressLookup(coordinates);
        },
        (error) => {
          if (requestId !== locationRequestIdRef.current) return;
          stopLiveLocation();
          if (isGeolocationPermissionDenied(error)) {
            setShowLocationPermissionModal(true);
            return;
          }
          toast.error("Could not get your location. Please try again.");
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    } catch {
      stopLiveLocation();
      toast.error("Could not get your location. Try again from a secure connection.");
    }
  };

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
    requestCurrentLocation();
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
      // address.street,
      // address.landmark,
      address.city,
      address.estimatedDistanceKm ? (((address.estimatedDistanceKm)?.toFixed()?.toString())+" km") : "",
      address.estimatedTimeMinutes ? (((address.estimatedTimeMinutes/60)?.toFixed(1)?.toString())+" hr") : ""
      // address.pincode,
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
      className={`fixed top-0 left-0 w-full z-50 emerald-editorial-header text-white transition-[transform,opacity] duration-300 ease-out ${
        isMobileScrollHidden
          ? "-translate-y-full opacity-0 pointer-events-none md:translate-y-0 md:opacity-100 md:pointer-events-auto"
          : "translate-y-0 opacity-100"
      }`}
    >
      {/* Subtle ambient editorial botanical & light-arc backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <svg
          className="absolute -right-8 -top-10 h-44 w-64 text-white opacity-[0.07]"
          viewBox="0 0 260 180"
          fill="none"
        >
          <circle cx="195" cy="48" r="76" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="195" cy="48" r="50" stroke="currentColor" strokeWidth="1" strokeDasharray="4 6" />
          <path
            d="M42 150C78 96 138 66 218 60"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M84 162C112 118 158 92 224 88"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </svg>
        <div className="absolute -left-16 -top-16 h-40 w-40 rounded-full bg-emerald-300/15 blur-2xl" />
      </div>

      {/* Main Navigation Bar */}
      <div
        data-testid="mobile-store-header-bar"
        className={`relative z-10 w-full px-1.5 pt-1.5 pb-1.5 md:px-5 md:py-0 ${
          isMobileSearchOnlyMode ? "hidden md:flex" : "grid"
        } grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 gap-y-1 sm:gap-x-2 md:flex md:flex-row md:items-center md:justify-between md:gap-4 transition-[min-height] duration-300 ease-out ${
          isHeaderCompact ? "min-h-[78px] md:h-16" : "min-h-[80px] md:h-20"
        }`}
      >
        {/* Left Brand Zone: Back button + Emblem + Brand Title + Tagline + Divider */}
        <div className="col-start-1 row-start-1 row-span-2 flex shrink-0 items-center gap-1.5 self-stretch sm:gap-2 md:self-auto">
          {showBackButton && (
            <button
              type="button"
              onClick={handleBack}
              className="row-span-2 flex h-full w-8 shrink-0 self-stretch items-center justify-center rounded border border-white/25 bg-white/12 text-white backdrop-blur-sm transition-colors hover:bg-white/22 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer sm:w-9 md:h-10 md:w-10 md:self-auto md:rounded-full"
              aria-label="Go back to previous page"
              title="Back"
            >
              <span className="material-symbols-outlined text-[19px] sm:text-[20px]">arrow_back</span>
            </button>
          )}
          <Link to="/" className="flex shrink-0 items-center gap-1.5 sm:gap-2 group">
            <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-[#00593b] border border-white/25 p-0.5 flex items-center justify-center text-white shadow-[0_4px_12px_rgba(0,0,0,0.22)] group-hover:scale-105 transition-transform">
              <img
                src={logo}
                alt="Srimanstore.in"
                className="h-full w-full rounded-full object-contain"
              />
            </div>
            <div className="flex flex-col items-start justify-center leading-none">
              <span className="inline-flex items-center gap-0.5 font-headline-md text-[14.5px] sm:text-[15px] font-extrabold tracking-tight text-white leading-[1.02]">
                <span>Srimanstore.in</span>
                <Leaf className="h-2.5 w-2.5 -mt-1.5 text-[#c8eb20]" strokeWidth={2.5} />
              </span>
              {/* <span className="font-headline-md text-[12.5px] sm:text-[15px] font-extrabold tracking-tight text-[#d6f227] leading-[1.04]">
                Smart Store
              </span> */}
              <span className="mt-0.5 text-[8.5px] sm:text-[10px] italic font-medium text-white/85 leading-none">
                We care for your kitchen
              </span>
            </div>
          </Link>
          <span
            aria-hidden="true"
            className="ml-0.5 h-10 w-px shrink-0 bg-gradient-to-b from-white/10 via-white/35 to-white/10"
          />
        </div>

        {/* Greeting Capsule & Location Pill */}
        <div className="contents md:flex md:min-w-0 md:flex-col md:justify-center md:gap-1">
          <Link
            to={isLoading ? "/account" : user ? "/account" : "/login"}
            className="col-start-2 row-start-1 flex min-w-0 items-center gap-1.5 rounded-full border border-white/20 bg-black/15 px-1.5 py-1 pr-2.5 backdrop-blur-sm transition-colors hover:border-white/30 hover:bg-black/25 sm:px-2"
          >
            {/* <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#d6f227] bg-white/95 text-[#044d2a] sm:h-7 sm:w-7">
              {user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="material-symbols-outlined text-[18px] sm:text-[20px]">
                  {user?.name ? "Guest" : "account_circle"}
                </span>
              )}
            </div> */}
            <div className="flex min-w-0 flex-col justify-center leading-tight">
              <span className="truncate text-[10.5px] sm:text-[12px] font-bold text-white leading-tight">
                {isLoading ? "Hi there..." : `Hi, ${user?.name || "Guest"}`}{" "}
                <span aria-hidden="true">👋</span>
              </span>
              <span className="flex items-center gap-1 truncate text-[9px] sm:text-[10px] font-semibold text-[#eaf785] leading-tight">
                <Crown className="h-2.5 w-2.5 shrink-0 text-[#facc15]" />
                <span className="truncate">
                  {user?.isVIP
                    ? "Premium Shopper"
                    : user
                      ? "Smart Shopper"
                      : "Sign in for VIP"}
                </span>
              </span>
            </div>
          </Link>

          <div
            data-testid="header-address-field"
            className="col-start-2 col-span-2 row-start-2 min-w-0 md:max-w-[260px] xl:max-w-[300px]"
          >
            <button
              type="button"
              onClick={() => setIsAddressPickerOpen((open) => !open)}
              aria-haspopup="dialog"
              aria-expanded={isAddressPickerOpen}
              className="inline-flex max-w-full items-center rounded-full border border-white/15 bg-black/15 px-1 py-0.5 text-left font-body-sm text-[11px] sm:text-[11.5px] font-medium leading-tight text-white/95 backdrop-blur-sm transition-colors hover:border-white/25 hover:bg-black/25 cursor-pointer"
            >
              <MapPin
                className={`h-2.5 w-2.5 shrink-0 text-emerald-200 ${pinBounceActive ? "action-pin-bounce" : ""}`}
              /> 
              <span className="min-w-0 truncate whitespace-nowrap">
                <span className="text-yellow-200 font-normal">Deliver to: </span>
                <span className="font-bold text-white">{getFullAddressLine(defaultAddress)}</span>
              </span>
              {/* <ChevronDown size={13} className="shrink-0 text-white/85" /> */}
            </button>
          </div>
        </div>

        {/* Global Search Bar */}
        {isSearchEnabledPage && (
          <form onSubmit={handleSearch} className={`${isHeaderCompact ? "hidden md:flex" : "hidden lg:flex"} flex-1 min-w-0 max-w-xl mx-2`}>
            <div className="flex w-full items-center gap-1.5 rounded-full bg-white p-1 pl-3 shadow-[0_6px_20px_rgba(0,0,0,0.16)] ring-1 ring-white/80 focus-within:ring-2 focus-within:ring-emerald-200 transition-all">
              <SearchLeadingAction
                isActive={isDesktopSearchFocused || Boolean(searchQuery)}
                onFocusInput={() => desktopSearchInputRef.current?.focus()}
                onClear={() => {
                  if (searchQuery) {
                    setSearchQuery("");
                    desktopSearchInputRef.current?.focus();
                  } else {
                    desktopSearchInputRef.current?.blur();
                  }
                }}
              />
              <input
                ref={desktopSearchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setIsDesktopSearchFocused(true)}
                onBlur={() => setIsDesktopSearchFocused(false)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search rice, groceries, essentials..."
                className="w-full bg-transparent px-1 font-body-md text-sm text-on-surface placeholder:text-outline focus:outline-none"
              />
              <VoiceSearchButton language={language} onTranscript={setSearchQuery} />
              <button
                type="submit"
                disabled={!searchQuery.trim()}
                className="bg-[#005a3c] text-white hover:bg-[#00462e] px-5 py-2 rounded-full flex items-center gap-1.5 font-label-button text-xs font-bold transition-all shadow-sm ml-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[18px]">search</span>
                <span>Search</span>
              </button>
            </div>
          </form>
        )}

        {/* Right Actions & Navigation */}
        <div className="col-start-3 row-start-1 flex items-center gap-2 sm:gap-2.5 shrink-0">
          {/* Notifications Bell */}
          <Link
            to="/notifications"
            data-testid="header-notifications-link"
            aria-label="Notifications"
            className={`relative flex items-center justify-center rounded-full border border-white/20 bg-white/12 text-white backdrop-blur-sm transition-all hover:bg-white/22 ${
              isHomePage ? "min-h-11 min-w-11 h-9 w-9 p-2" : "h-9 w-9 p-1.75 sm:p-2"
            }`}
            title="Notifications & Store Alerts"
          >
            <span
              data-testid="header-notifications-icon"
              className={`material-symbols-outlined ${isHomePage ? "text-[25px] md:text-[24px]" : "text-[23px]"}`}
            >
              notifications
            </span>
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 bg-rose-500 text-white font-label-badge text-[10px] min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center font-bold ring-2 ring-[#025b3d] shadow-xs">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </Link>

          <Link
            to={isLoading ? "/account" : user ? "/account" : "/login"}
            aria-label={isLoading ? "Account" : user?.name ? "Account" : "Sign in"}
            className="hidden md:flex items-center justify-center cursor-pointer group"
          >
            <div className="w-11 h-11 rounded-full border border-white/20 bg-white/12 text-white backdrop-blur-sm flex items-center justify-center group-hover:bg-white/22 transition-all">
              <span className="material-symbols-outlined text-[22px]">
                {user?.name ? "account_circle" : "person"}
              </span>
            </div>
          </Link>

          <Link
            to={isLoading ? "/account" : user ? "/account" : "/login"}
            data-testid="header-mobile-account-link"
            aria-label={isLoading ? "Account" : user?.name ? "Account" : "Sign in"}
            className={`md:hidden flex items-center justify-center rounded-full border border-white/20 bg-white/12 text-white backdrop-blur-sm transition-all hover:bg-white/22 ${
              isHomePage ? "min-h-11 min-w-11 h-9 w-9 p-2" : "h-9 w-9 p-2"
            }`}
          >
            <span
              data-testid="header-mobile-account-icon"
              className={`material-symbols-outlined ${isHomePage ? "text-[29px]" : "text-[23px]"}`}
            >
              {user?.name ? "account_circle" : "person"}
            </span>
          </Link>

          <Link
            to="/cart"
            className="hidden md:flex items-center gap-2 bg-white text-[#004f34] hover:bg-emerald-50 px-3.5 py-1.5 rounded-full transition-all shadow-[0_4px_14px_rgba(0,0,0,0.18)]"
          >
            <div ref={desktopCartTargetRef} className="relative flex items-center">
              <span className="material-symbols-outlined text-[#005a3c] text-[22px]">
                shopping_bag
              </span>
              {showHeaderCartAdded && (
                <span className="absolute -top-5 left-1/2 -translate-x-1/2 animate-fade-in text-xs font-black text-emerald-700">
                  +1
                </span>
              )}
              {cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2 bg-[#005a3c] text-white font-label-badge text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-bold ring-1 ring-white">
                  {cartCount}
                </span>
              )}
            </div>
            <div className="hidden sm:flex flex-col items-start leading-tight pr-0.5">
              <span className="font-label-badge text-[10px] font-bold uppercase opacity-75">
                Cart
              </span>
              <span className="font-headline-sm text-xs font-extrabold">
                ₹{cartSubtotal}
              </span>
            </div>
          </Link>
        </div>
      </div>

      {showMobileHeaderSearch && (
        <div
          data-testid="mobile-header-search-row"
          className={`relative z-10 ${
            isMobileSearchOnlyMode ? "px-3 py-2.5" : "border-t border-white/12 px-3 pb-2.5 pt-2"
          } md:hidden`}
        >
          <form
            onSubmit={handleSearch}
            className="flex items-center gap-1.5 rounded-full bg-white py-1 pl-3 pr-1.5 shadow-[0_6px_18px_rgba(0,42,27,0.22)] ring-1 ring-white/80 focus-within:ring-2 focus-within:ring-emerald-200"
          >
            <SearchLeadingAction
              isActive={isMobileSearchFocused || Boolean(searchQuery)}
              onFocusInput={() => mobileSearchInputRef.current?.focus()}
              onClear={() => {
                if (searchQuery) {
                  setSearchQuery("");
                  mobileSearchInputRef.current?.focus();
                } else {
                  mobileSearchInputRef.current?.blur();
                }
              }}
              className="ml-0.5"
            />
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
              placeholder="Search rice, groceries, essentials..."
              aria-label="Search products"
              className="min-w-0 flex-1 bg-transparent px-1 py-1 text-sm text-on-surface placeholder:text-outline focus:outline-none"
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
              {/* <input
                autoFocus
                type="search"
                value={addressSearch}
                onChange={(event) => setAddressSearch(event.target.value)}
                placeholder="Search saved addresses"
                aria-label="Search saved addresses"
                className="w-full rounded-xl border border-outline-variant/40 bg-surface-container-lowest px-4 py-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              /> */}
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

            {/* <ScrollableListContainer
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
            </ScrollableListContainer> */}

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

      <LocationPermissionDialog
        isOpen={showLocationPermissionModal}
        onClose={() => setShowLocationPermissionModal(false)}
        onRetry={requestCurrentLocation}
        isRetrying={isTrackingLocation}
        fallbackActionLabel={addresses.length ? "Manage addresses" : "Enter manually"}
        onFallbackAction={() => {
          setShowLocationPermissionModal(false);
          setIsAddressPickerOpen(false);
          void navigate({ to: (user ? "/addresses" : "/login") as any });
        }}
      />
    </header>
  );
}
