import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { cartService } from "../services/cartService";
import { productService } from "../services/productService";
import { coinService, convertCoinsToRupees, getMaxRedeemableCoins } from "../services/coinService";
import { calculateLegacyPromoDiscount, fetchPromoByCode } from "../services/promoService";
import {
  calculateLegacyDeliveryCharge,
  isLegacyExpressAvailable,
  LEGACY_CHECKOUT_DEFAULTS,
  settingsService,
  type LegacyCheckoutSettings,
} from "../services/settingsService";
import { useAuth } from "./AuthContext";
import { activateMobileViewCartOverlay } from "../hooks/useMobileViewCartOverlay";
import { toast } from "sonner";
import type { Address, CartItem, Product } from "../types";

function getStored<T>(key: string, defaultValue: T): T {
  if (typeof window === "undefined") return defaultValue;
  try {
    const val = localStorage.getItem(key);
    return val !== null ? JSON.parse(val) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function setStored<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function removeStored(key: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {}
}

function removeSessionStored(key: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(key);
  } catch {}
}

export interface VerifiedOrderDeliveryPhoneState {
  verifiedPhone: string;
  forAddressPhone: string;
}

interface CartContextType {
  items: CartItem[];
  isLoading: boolean;
  cartError: string | null;
  isGuestCartSyncing: boolean;
  guestCartSyncError: string | null;
  syncGuestCart: () => Promise<boolean>;
  cartCount: number;
  cartTotalMrp: number;
  cartSubtotal: number;
  cartTotalSavings: number;
  totalSavings: number;
  totalSavingsPercent: number;
  appliedCoupon: { code: string; amount: number; type: string } | null;
  couponDiscount: number;
  redeemCoins: boolean;
  coinsRedeemed: number;
  coinsToRedeem: number;
  coinsAvailable: number;
  vaultCoins?: number;
  coinDiscount: number;
  coinValueInRupees: number;
  deliverySpeed: "standard" | "express";
  deliveryFee: number;
  standardDeliveryFee: number;
  expressDeliveryFee: number;
  deliverySettingsError: string | null;
  checkoutSettings: LegacyCheckoutSettings;
  isExpressDeliveryAvailable: boolean;
  setIsExpressAddressEligible: (eligible: boolean) => void;
  finalTotal: number;
  selectedAddressId: string;
  pinnedAddress: Address | null;
  recipientPhone?: string;
  recipientName?: string;
  verifiedOrderDeliveryPhone?: VerifiedOrderDeliveryPhoneState | null;
  selectedSlotId: string;
  paymentMethod: "upi" | "card" | "netbanking" | "cod" | null;
  selectedUpiId: string;
  setDeliverySpeed: (speed: "standard" | "express") => void;
  setSelectedAddressId: (id: string) => void;
  setPinnedAddress: (address: Address | null) => void;
  setRecipientPhone?: (phone: string) => void;
  setRecipientName?: (name: string) => void;
  setVerifiedOrderDeliveryPhone?: (value: VerifiedOrderDeliveryPhoneState | null) => void;
  setSelectedSlotId: (id: string) => void;
  setPaymentMethod: (method: "upi" | "card" | "netbanking" | "cod" | null) => void;
  setSelectedUpiId: (id: string) => void;
  applyCoupon: (code: string) => Promise<{ success: boolean; message: string; discount?: number }>;
  removeCoupon: () => void;
  setRedeemCoins: (redeem: boolean) => void;
  resetDiscounts: () => void;
  addToCart: (product: Product, optionIndex?: number, quantity?: number) => Promise<void>;
  updateQty: (cartKey: string, quantity: number) => Promise<void>;
  removeFromCart: (cartKey: string) => Promise<void>;
  clearCart: (options?: { skipRemote?: boolean }) => Promise<void>;
  refreshCart: () => Promise<void>;
  revalidateCartItems: () => Promise<CartItem[]>;
  getItemQuantity: (cartKey: string) => number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user, isLoading: authLoading } = useAuth();
  const [items, setItems] = useState<CartItem[]>([]);
  const itemsRef = useRef<CartItem[]>(items);
  const updateItemsState = useCallback(
    (nextOrUpdater: CartItem[] | ((prev: CartItem[]) => CartItem[])) => {
      setItems((prev) => {
        const next =
          typeof nextOrUpdater === "function"
            ? (nextOrUpdater as (prev: CartItem[]) => CartItem[])(prev)
            : nextOrUpdater;
        itemsRef.current = next;
        return next;
      });
    },
    [],
  );
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  const [isLoading, setIsLoading] = useState(true);
  const [cartError, setCartError] = useState<string | null>(null);
  const [isSyncingGuestCart, setIsSyncingGuestCart] = useState(false);
  const [cartSyncAttemptedCustomerId, setCartSyncAttemptedCustomerId] = useState<string | null>(null);
  const [guestCartSyncError, setGuestCartSyncError] = useState<string | null>(null);
  const cartMutationVersionRef = useRef(0);
  const quantityMutationVersionsRef = useRef(new Map<string, number>());
  const quantityWriteQueuesRef = useRef(new Map<string, Promise<void>>());

  // Scoped storage keys based on user ID
  const storageUserKey = user?.id || "guest";
  const coinsKey = `sri_amman_cart_coins_${storageUserKey}`;
  const speedKey = `sri_amman_cart_speed_${storageUserKey}`;
  const legacyAddressKey = `sri_amman_cart_address_${storageUserKey}`;
  const legacyPinnedAddressKey = `sri_amman_cart_pinned_address_${storageUserKey}`;
  const addressKey = `sri_amman_cart_session_address_${storageUserKey}`;
  const pinnedAddressKey = `sri_amman_cart_session_pinned_address_${storageUserKey}`;
  const recipientPhoneKey = `sri_amman_cart_session_recipient_phone_${storageUserKey}`;
  const recipientNameKey = `sri_amman_cart_session_recipient_name_${storageUserKey}`;
  const verifiedDeliveryPhoneKey = `sri_amman_cart_session_verified_delivery_phone_${storageUserKey}`;
  const slotKey = `sri_amman_cart_slot_${storageUserKey}`;
  const paymentKey = `sri_amman_cart_payment_${storageUserKey}`;
  const upiKey = `sri_amman_cart_upi_${storageUserKey}`;

  // Legacy promos were cart-page state; don't trust a cached promo without revalidation.
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    amount: number;
    type: string;
  } | null>(null);

  const [redeemCoins, setRedeemCoinsState] = useState<boolean>(() =>
    getStored(coinsKey, false)
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      setRedeemCoinsState(getStored(coinsKey, false));
    }
  }, [coinsKey]);

  const [deliverySpeed, setDeliverySpeedState] = useState<"standard" | "express">(() => {
    const saved = getStored<string | null>(speedKey, null);
    const legacy = getStored<string>("deliveryOption", "standard");
    const value = (saved ?? legacy).toLowerCase();
    return value === "express" || value === "fast" ? "express" : "standard";
  });
  const [legacyCheckoutSettings, setLegacyCheckoutSettings] =
    useState<LegacyCheckoutSettings>(LEGACY_CHECKOUT_DEFAULTS);
  const [deliverySettingsError, setDeliverySettingsError] = useState<string | null>(null);
  const [checkoutSettingsLoaded, setCheckoutSettingsLoaded] = useState(false);
  const [coinsAvailable, setCoinsAvailable] = useState(0);
  const [vaultCoins, setVaultCoins] = useState(0);
  const [isExpressAddressEligible, setIsExpressAddressEligible] = useState(true);
  const currentHour = new Date().getHours();
  const isExpressDeliveryAvailable =
    isLegacyExpressAvailable(currentHour, legacyCheckoutSettings) && isExpressAddressEligible;

  useEffect(() => {
    let active = true;
    settingsService
      .getLegacyCheckoutSettings()
      .then((settings) => {
        if (active) setLegacyCheckoutSettings(settings);
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : "Could not load delivery settings.";
        setDeliverySettingsError(message);
      })
      .finally(() => {
        if (active) setCheckoutSettingsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!user) {
      setCoinsAvailable(0);
      setVaultCoins(0);
      return () => { active = false; };
    }
    Promise.allSettled([
      coinService.getUserCoins(user.id, user.legacySassId),
      coinService.getVaultCoins(user.id, user.legacySassId),
    ]).then(([availRes, vaultRes]) => {
      if (!active) return;
      if (availRes.status === "fulfilled") {
        setCoinsAvailable(availRes.value);
      } else {
        setCoinsAvailable(user.smartCoins ?? user.coins ?? user.availableCoins ?? 0);
      }
      if (vaultRes.status === "fulfilled") {
        setVaultCoins(vaultRes.value);
      } else {
        setVaultCoins(user.vaultCoins ?? 0);
      }
    });
    return () => { active = false; };
  }, [
    user?.id,
    user?.legacySassId,
    user?.smartCoins,
    user?.coins,
    user?.availableCoins,
    user?.vaultCoins,
  ]);

  const [selectedAddressId, setSelectedAddressIdState] = useState<string>("");

  const [pinnedAddress, setPinnedAddressState] = useState<Address | null>(null);

  const [recipientPhone, setRecipientPhoneState] = useState<string>("");

  const [recipientName, setRecipientNameState] = useState<string>("");

  const [verifiedOrderDeliveryPhone, setVerifiedOrderDeliveryPhoneState] =
    useState<VerifiedOrderDeliveryPhoneState | null>(null);

  const [selectedSlotId, setSelectedSlotIdState] = useState<string>(() =>
    getStored(slotKey, "slot_exp")
  );

  const [paymentMethod, setPaymentMethodState] = useState<"upi" | "card" | "netbanking" | "cod" | null>(null);

  const [selectedUpiId, setSelectedUpiIdState] = useState<string>(() =>
    getStored(upiKey, "")
  );

  useEffect(() => {
    removeStored(legacyAddressKey);
    removeStored(legacyPinnedAddressKey);
    removeSessionStored(addressKey);
    removeSessionStored(pinnedAddressKey);
    removeSessionStored(recipientPhoneKey);
    removeSessionStored(recipientNameKey);
    removeSessionStored(verifiedDeliveryPhoneKey);
    setSelectedAddressIdState("");
    setPinnedAddressState(null);
    setRecipientPhoneState("");
    setRecipientNameState("");
    setVerifiedOrderDeliveryPhoneState(null);
    setSelectedSlotIdState(getStored(slotKey, "slot_exp"));
    setPaymentMethodState(null);
    removeStored(paymentKey);
    setSelectedUpiIdState(getStored(upiKey, ""));

    const saved = getStored<string | null>(speedKey, null);
    const legacy = getStored<string>("deliveryOption", "standard");
    const value = (saved ?? legacy).toLowerCase();
    setDeliverySpeedState(value === "express" || value === "fast" ? "express" : "standard");
  }, [
    addressKey,
    pinnedAddressKey,
    recipientPhoneKey,
    recipientNameKey,
    verifiedDeliveryPhoneKey,
    slotKey,
    paymentKey,
    upiKey,
    speedKey,
  ]);

  // Sync state with storage
  const setRedeemCoins = useCallback(
    (redeem: boolean) => {
      setRedeemCoinsState(redeem);
      setStored(coinsKey, redeem);
    },
    [coinsKey]
  );

  const setDeliverySpeed = useCallback(
    (speed: "standard" | "express") => {
      if (speed === "express" && !isExpressDeliveryAvailable) return;
      setDeliverySpeedState(speed);
      setStored(speedKey, speed);
    },
    [speedKey, isExpressDeliveryAvailable]
  );

  const setSelectedAddressId = useCallback(
    (id: string) => {
      setSelectedAddressIdState(id);
      removeSessionStored(addressKey);
    },
    [addressKey]
  );

  const setPinnedAddress = useCallback(
    (address: Address | null) => {
      setPinnedAddressState(address);
      removeSessionStored(pinnedAddressKey);
    },
    [pinnedAddressKey]
  );

  const setRecipientPhone = useCallback(
    (phone: string) => {
      setRecipientPhoneState(phone);
      removeSessionStored(recipientPhoneKey);
    },
    [recipientPhoneKey]
  );

  const setRecipientName = useCallback(
    (name: string) => {
      setRecipientNameState(name);
      removeSessionStored(recipientNameKey);
    },
    [recipientNameKey]
  );

  const setVerifiedOrderDeliveryPhone = useCallback(
    (value: VerifiedOrderDeliveryPhoneState | null) => {
      setVerifiedOrderDeliveryPhoneState(value);
      removeSessionStored(verifiedDeliveryPhoneKey);
    },
    [verifiedDeliveryPhoneKey]
  );

  const setSelectedSlotId = useCallback(
    (id: string) => {
      setSelectedSlotIdState(id);
      setStored(slotKey, id);
    },
    [slotKey]
  );

  const setPaymentMethod = useCallback(
    (method: "upi" | "card" | "netbanking" | "cod" | null) => {
      setPaymentMethodState(method);
      if (method) setStored(paymentKey, method);
      else removeStored(paymentKey);
    },
    [paymentKey]
  );

  const setSelectedUpiId = useCallback(
    (id: string) => {
      setSelectedUpiIdState(id);
      setStored(upiKey, id);
    },
    [upiKey]
  );

  const refreshCart = useCallback(async () => {
    const requestVersion = cartMutationVersionRef.current;
    setIsLoading(true);
    setCartError(null);
    try {
      const cartItems = await cartService.getCart(user?.id, user?.legacySassId);
      if (
        cartMutationVersionRef.current === requestVersion &&
        quantityWriteQueuesRef.current.size === 0
      ) {
        setItems(cartItems || []);
      }
    } catch (err: unknown) {
      console.error("Failed to load cart items:", err);
      const msg = err instanceof Error ? err.message : "Failed to load cart items";
      if (cartMutationVersionRef.current === requestVersion) setCartError(msg);
    } finally {
      if (cartMutationVersionRef.current === requestVersion) setIsLoading(false);
    }
  }, [user?.id, user?.legacySassId]);

  const syncGuestCart = useCallback(async () => {
    if (!user?.id) {
      await refreshCart();
      return true;
    }

    setIsSyncingGuestCart(true);
    setGuestCartSyncError(null);
    try {
      const mergedGuestItems = await cartService.mergeGuestCart(user.id, user.legacySassId, !!user.isVIP);
      await refreshCart();
      if (mergedGuestItems.length > 0) {
        toast.success("Your saved cart has been synced with your account.");
      }
      return true;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Could not sync your saved cart.";
      setGuestCartSyncError(message);
      // Keep the guest cart visible and recoverable if the authenticated sync fails.
      try {
        const guestItems = await cartService.getGuestCart(!!user.isVIP);
        if (guestItems.length > 0) setItems(guestItems);
        else await refreshCart();
      } catch {
        setCartError("Your saved guest cart could not be loaded. Please retry the cart sync.");
      }
      return false;
    } finally {
      setCartSyncAttemptedCustomerId(user.id);
      setIsSyncingGuestCart(false);
    }
  }, [user?.id, user?.legacySassId, user?.isVIP, refreshCart]);

  const isGuestCartSyncing =
    isSyncingGuestCart || (!!user?.id && cartSyncAttemptedCustomerId !== user.id);

  useEffect(() => {
    // Do not load the guest cart while Firebase is still restoring a signed-in
    // customer. Otherwise the cart briefly switches to the empty guest cart.
    if (authLoading) return;
    if (user?.id) void syncGuestCart();
    else void refreshCart();
  }, [authLoading, user?.id, refreshCart, syncGuestCart]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ownerId = guestCartSyncError ? "guest_session" : user?.id;
    const expireIfNeeded = () => {
      if (itemsRef.current.length === 0) return;
      if (!cartService.isCartCacheExpired?.(ownerId)) return;
      void refreshCart();
      toast.info("Your saved cart expired after 6 hours.");
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") expireIfNeeded();
    };
    window.addEventListener("focus", expireIfNeeded);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const interval = window.setInterval(expireIfNeeded, 60_000);
    return () => {
      window.removeEventListener("focus", expireIfNeeded);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [guestCartSyncError, refreshCart, user?.id]);

  const addToCart = async (
    product: Product,
    optionIndex: number = 0,
    quantity: number = 1
  ) => {
    const currentQuantity = itemsRef.current.reduce((sum, item) => sum + item.quantity, 0);
    if (currentQuantity + quantity > legacyCheckoutSettings.maxItemsPerOrder) {
      toast.error(
        `Your order can contain up to ${legacyCheckoutSettings.maxItemsPerOrder} items.`
      );
      return;
    }
    if (quantityWriteQueuesRef.current.size > 0) {
      await Promise.all([...quantityWriteQueuesRef.current.values()]).catch(() => undefined);
    }

    let liveProduct: Product | null = null;
    try {
      liveProduct = await productService.getProductById(product.id, { forceRefresh: true });
    } catch {
      throw new Error("Could not verify current stock. Please try again.");
    }
    if (!liveProduct || liveProduct.isActive === false) {
      throw new Error("This product is currently unavailable");
    }

    const isVIP = !!user?.isVIP;
    const cartOwnerId = guestCartSyncError ? "guest_session" : user?.id;
    const updatedItem = await cartService.addToCart(liveProduct, optionIndex, quantity, cartOwnerId, isVIP);
    cartMutationVersionRef.current += 1;
    updateItemsState((currentItems) => {
      const existingIndex = currentItems.findIndex(
        (item) => (item.cartKey || item.id) === (updatedItem.cartKey || updatedItem.id),
      );
      if (existingIndex < 0) return [...currentItems, updatedItem];
      return currentItems.map((item, index) =>
        index === existingIndex ? { ...item, ...updatedItem } : item,
      );
    });
    activateMobileViewCartOverlay();
    setCartError(null);
    setIsLoading(false);
  };

  const updateQty = async (cartKey: string, quantity: number) => {
    const latestItems = itemsRef.current;
    const previousItem = latestItems.find((item) => item.id === cartKey || item.cartKey === cartKey);
    const otherQuantity = latestItems.reduce(
      (sum, item) =>
        item.id === cartKey || item.cartKey === cartKey
          ? sum
          : sum + item.quantity,
      0
    );
    if (quantity > 0 && otherQuantity + quantity > legacyCheckoutSettings.maxItemsPerOrder) {
      toast.error(
        `Your order can contain up to ${legacyCheckoutSettings.maxItemsPerOrder} items.`
      );
      return;
    }

    if (!previousItem) return;

    if (quantity > previousItem.quantity) {
      let liveProduct: Product | null = null;
      try {
        liveProduct = await productService.getProductById(previousItem.productId, {
          forceRefresh: true,
        });
      } catch {
        toast.error("Could not verify current stock. Please try again.");
        return;
      }

      if (!liveProduct || liveProduct.isActive === false) {
        updateItemsState((currentItems) =>
          currentItems.map((item) =>
            item.id === cartKey || item.cartKey === cartKey ? { ...item, stock: 0 } : item,
          ),
        );
        toast.error("This product is currently out of stock");
        return;
      }

      const matchedOption =
        liveProduct.options.find(
          (opt) =>
            opt.unit.toLowerCase() === previousItem.unit.toLowerCase() &&
            String(opt.unitSize) === String(previousItem.unitSize),
        ) || liveProduct.options[previousItem.optionIndex || 0];
      const liveStock = matchedOption?.stock ?? 0;

      if (liveStock <= 0) {
        updateItemsState((currentItems) =>
          currentItems.map((item) =>
            item.id === cartKey || item.cartKey === cartKey ? { ...item, stock: 0 } : item,
          ),
        );
        toast.error("This product is currently out of stock");
        return;
      }

      if (quantity > liveStock) {
        updateItemsState((currentItems) =>
          currentItems.map((item) =>
            item.id === cartKey || item.cartKey === cartKey ? { ...item, stock: liveStock } : item,
          ),
        );
        toast.error(`Only ${liveStock} units available in stock`);
        return;
      }
    }

    const nextVersion = (quantityMutationVersionsRef.current.get(cartKey) || 0) + 1;
    quantityMutationVersionsRef.current.set(cartKey, nextVersion);
    cartMutationVersionRef.current += 1;
    updateItemsState((currentItems) => {
      if (quantity <= 0) return currentItems.filter((item) => item.id !== cartKey && item.cartKey !== cartKey);
      return currentItems.map((item) =>
        item.id === cartKey || item.cartKey === cartKey ? { ...item, quantity } : item,
      );
    });
    if (quantity > previousItem.quantity) {
      activateMobileViewCartOverlay();
    }
    setCartError(null);
    setIsLoading(false);

    const previousWrite = quantityWriteQueuesRef.current.get(cartKey) || Promise.resolve();
    const write = previousWrite.catch(() => undefined).then(async () => {
      try {
        const updatedItem = await cartService.updateQuantity(
          cartKey,
          quantity,
          guestCartSyncError ? "guest_session" : user?.id,
        );

        if (quantityMutationVersionsRef.current.get(cartKey) === nextVersion) {
          updateItemsState((currentItems) => {
            if (!updatedItem) {
              return currentItems.filter((item) => item.id !== cartKey && item.cartKey !== cartKey);
            }
            const updatedKey = updatedItem.cartKey || updatedItem.id;
            return currentItems.map((item) =>
              item.id === cartKey || item.cartKey === cartKey || item.id === updatedKey || item.cartKey === updatedKey
                ? { ...item, ...updatedItem }
                : item,
            );
          });
        }
      } catch (error) {
        if (quantityMutationVersionsRef.current.get(cartKey) === nextVersion) {
          updateItemsState((currentItems) => {
            const exists = currentItems.some(
              (item) => item.id === cartKey || item.cartKey === cartKey,
            );
            if (quantity <= 0) return exists ? currentItems : [...currentItems, previousItem];
            return exists
              ? currentItems.map((item) =>
                  item.id === cartKey || item.cartKey === cartKey
                    ? { ...item, quantity: previousItem.quantity }
                    : item,
                )
              : [...currentItems, previousItem];
          });
          toast.error(error instanceof Error ? error.message : "Could not save the cart quantity. Please try again.");
        }
      } finally {
        cartMutationVersionRef.current += 1;
        if (quantityMutationVersionsRef.current.get(cartKey) === nextVersion) {
          quantityWriteQueuesRef.current.delete(cartKey);
        }
      }
    });
    quantityWriteQueuesRef.current.set(cartKey, write);
    void write;
  };

  const removeFromCart = async (cartKey: string) => {
    const previousItem = items.find((item) => item.id === cartKey || item.cartKey === cartKey);
    if (!previousItem) return;

    const nextVersion = (quantityMutationVersionsRef.current.get(cartKey) || 0) + 1;
    quantityMutationVersionsRef.current.set(cartKey, nextVersion);
    cartMutationVersionRef.current += 1;
    setItems((currentItems) => currentItems.filter(
      (item) => item.id !== cartKey && item.cartKey !== cartKey,
    ));
    setIsLoading(false);

    const previousWrite = quantityWriteQueuesRef.current.get(cartKey) || Promise.resolve();
    const write = previousWrite.catch(() => undefined).then(async () => {
      try {
        await cartService.removeFromCart(
          cartKey,
          guestCartSyncError ? "guest_session" : user?.id,
        );
      } catch (error) {
        if (quantityMutationVersionsRef.current.get(cartKey) === nextVersion) {
          setItems((currentItems) => [...currentItems, previousItem]);
          toast.error(error instanceof Error ? error.message : "Could not remove this item from your cart.");
        }
      } finally {
        cartMutationVersionRef.current += 1;
        if (quantityMutationVersionsRef.current.get(cartKey) === nextVersion) {
          quantityWriteQueuesRef.current.delete(cartKey);
        }
      }
    });
    quantityWriteQueuesRef.current.set(cartKey, write);
    void write;
  };

  const clearCart = async (options: { skipRemote?: boolean } = {}) => {
    const previousItems = items;
    for (const item of previousItems) {
      const key = item.cartKey || item.id;
      quantityMutationVersionsRef.current.set(key, (quantityMutationVersionsRef.current.get(key) || 0) + 1);
    }
    cartMutationVersionRef.current += 1;
    setItems([]);
    setSelectedAddressIdState("");
    removeSessionStored(addressKey);
    setPinnedAddressState(null);
    removeSessionStored(pinnedAddressKey);
    setRecipientPhoneState("");
    removeSessionStored(recipientPhoneKey);
    setRecipientNameState("");
    removeSessionStored(recipientNameKey);
    setVerifiedOrderDeliveryPhoneState(null);
    removeSessionStored(verifiedDeliveryPhoneKey);
    setIsLoading(false);
    if (options.skipRemote) return;
    void (async () => {
      try {
        await Promise.all([...quantityWriteQueuesRef.current.values()]);
        quantityWriteQueuesRef.current.clear();
        await cartService.clearCart(guestCartSyncError ? "guest_session" : user?.id);
      } catch (error) {
        setItems(previousItems);
        toast.error(error instanceof Error ? error.message : "Could not clear your cart. Please try again.");
      } finally {
        cartMutationVersionRef.current += 1;
      }
    })();
  };

  const revalidateCartItems = async () => {
    const refreshedItems = await cartService.refreshCartItemDetails(items, !!user?.isVIP);
    setItems(refreshedItems);
    return refreshedItems;
  };

  const getItemQuantity = (cartKey: string): number => {
    const item = items.find((i) => i.id === cartKey || i.cartKey === cartKey);
    return item ? item.quantity : 0;
  };

  const cartCount = items.reduce((sum, item) => sum + item.quantity, 0);

  // Total Item MRP
  const cartTotalMrp = items.reduce(
    (sum, item) => sum + (item.mrp || item.price) * item.quantity,
    0
  );

  // Net item selling subtotal
  const cartSubtotal = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  // Product savings (MRP - selling price)
  const cartTotalSavings = items.reduce(
    (sum, item) => sum + Math.max(0, (item.mrp || item.price) - item.price) * item.quantity,
    0
  );

  // Delivery fee calculation
  const standardDeliveryFee = useMemo(() => {
    return calculateLegacyDeliveryCharge(cartSubtotal, "standard", items.length, legacyCheckoutSettings);
  }, [items.length, cartSubtotal, legacyCheckoutSettings]);
  const expressDeliveryFee = useMemo(() => {
    return calculateLegacyDeliveryCharge(cartSubtotal, "express", items.length, legacyCheckoutSettings);
  }, [items.length, cartSubtotal, legacyCheckoutSettings]);
  const deliveryFee = deliverySpeed === "express" ? expressDeliveryFee : standardDeliveryFee;

  useEffect(() => {
    if (!checkoutSettingsLoaded) return;
    const nextSpeed = !isExpressDeliveryAvailable
      ? "standard"
      : cartSubtotal >= legacyCheckoutSettings.expressAutoThreshold
        ? "express"
        : deliverySpeed;
    if (nextSpeed === deliverySpeed) return;
    setDeliverySpeedState(nextSpeed);
    setStored(speedKey, nextSpeed);
  }, [
    cartSubtotal,
    checkoutSettingsLoaded,
    deliverySpeed,
    isExpressDeliveryAvailable,
    legacyCheckoutSettings.expressAutoThreshold,
    speedKey,
  ]);

  // Coupon calculations
  const applyCoupon = useCallback(
    async (code: string): Promise<{ success: boolean; message: string; discount?: number }> => {
      try {
        const promo = await fetchPromoByCode(code);
        if (promo.minOrderAmount && cartSubtotal < promo.minOrderAmount) {
          return {
            success: false,
            message: `Minimum order of ₹${promo.minOrderAmount} required to apply ${promo.code}.`,
          };
        }
        const discount = calculateLegacyPromoDiscount(promo, cartSubtotal);
        const val = { code: promo.code, amount: promo.amount, type: promo.type };
        setAppliedCoupon(val);
        return {
          success: true,
          message: `Coupon ${promo.code} applied! You save ₹${discount}`,
          discount,
        };
      } catch (error: unknown) {
        return {
          success: false,
          message: error instanceof Error ? error.message : "Could not validate this promo code.",
        };
      }
    },
    [cartSubtotal]
  );

  const removeCoupon = useCallback(() => {
    setAppliedCoupon(null);
  }, []);

  const resetDiscounts = useCallback(() => {
    setAppliedCoupon(null);
    setRedeemCoinsState(false);
    removeStored(coinsKey);
  }, [coinsKey]);

  // Compute live coupon discount (adjusts dynamically if cart subtotal changes)
  const couponDiscount = useMemo(() => {
    if (!appliedCoupon) return 0;
    return calculateLegacyPromoDiscount(appliedCoupon, cartSubtotal);
  }, [appliedCoupon, cartSubtotal]);
  // Smart Coins calculations follow the admin-managed reward and redemption rules.
  const amountBeforeCoins = cartSubtotal;
  const coinsToRedeem = getMaxRedeemableCoins(
    coinsAvailable,
    amountBeforeCoins,
    legacyCheckoutSettings.coinValueInRupees,
    legacyCheckoutSettings.maxCoinRedemptionPercent,
    legacyCheckoutSettings.minCoinsToRedeem,
  );
  const coinsRedeemed = redeemCoins ? coinsToRedeem : 0;
  const coinDiscount = redeemCoins
    ? convertCoinsToRupees(coinsToRedeem, legacyCheckoutSettings.coinValueInRupees)
    : 0;

  // Effective combined discounts bounded by subtotal
  const totalDiscounts = couponDiscount + coinDiscount;
  const finalTotal = Math.max(0, cartSubtotal - totalDiscounts + deliveryFee);

  // Total savings across product discount, coupon, and coins
  const totalSavings = cartTotalSavings + totalDiscounts;
  const totalSavingsPercent =
    cartTotalMrp > 0 ? Math.round((totalSavings / cartTotalMrp) * 100) : 0;

  return (
    <CartContext.Provider
      value={{
        items,
        isLoading,
        cartError,
        isGuestCartSyncing,
        guestCartSyncError,
        syncGuestCart,
        cartCount,
        cartTotalMrp,
        cartSubtotal,
        cartTotalSavings,
        totalSavings,
        totalSavingsPercent,
        appliedCoupon,
        couponDiscount,
        redeemCoins,
        coinsRedeemed,
        coinsToRedeem,
        coinsAvailable,
        vaultCoins,
        coinDiscount,
        coinValueInRupees: legacyCheckoutSettings.coinValueInRupees,
        deliverySpeed,
        deliveryFee,
        deliverySettingsError,
        checkoutSettings: legacyCheckoutSettings,
        isExpressDeliveryAvailable,
        setIsExpressAddressEligible,
        standardDeliveryFee,
        expressDeliveryFee,
        finalTotal,
        selectedAddressId,
        pinnedAddress,
        recipientPhone,
        recipientName,
        verifiedOrderDeliveryPhone,
        selectedSlotId,
        paymentMethod,
        selectedUpiId,
        setDeliverySpeed,
        setSelectedAddressId,
        setPinnedAddress,
        setRecipientPhone,
        setRecipientName,
        setVerifiedOrderDeliveryPhone,
        setSelectedSlotId,
        setPaymentMethod,
        setSelectedUpiId,
        applyCoupon,
        removeCoupon,
        setRedeemCoins,
        resetDiscounts,
        addToCart,
        updateQty,
        removeFromCart,
        clearCart,
        refreshCart,
        revalidateCartItems,
        getItemQuantity,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
