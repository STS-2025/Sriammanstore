import { useState, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate, useSearch, Link } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
import { CheckoutProgressBar } from "../components/checkout/CheckoutProgressBar";
import { OrderBillSummary } from "../components/checkout/OrderBillSummary";
import { SmartImage } from "../components/ui/SmartImage";
import { CartDiscountControls } from "../components/checkout/CartDiscountControls";
import { useCart, type VerifiedOrderDeliveryPhoneState } from "../context/CartContext";
import { useAuth } from "../context/AuthContext";
import { useNotifications } from "../context/NotificationContext";
import { addressService } from "../services/addressService";
import {
  settingsService,
  DEFAULT_DELIVERY_SETTINGS,
  DEFAULT_PAYMENT_SETTINGS,
  isOrderCutoffPassed,
  type StoreDeliverySettings,
  type StorePaymentSettings,
} from "../services/settingsService";
import { orderService } from "../services/orderService";
import { apiClient } from "../services/apiClient";
import type { Address, DeliverySlot } from "../types";
import { toast } from "sonner";
import { PhoneVerificationModal } from "../components/auth/PhoneVerificationModal";
import { getBookableDeliverySlots } from "../lib/deliverySlots";
import { formatAddressLines, formatAddressTagLabel } from "../lib/addressFormUtils";
import { isValidIndianGstinFormat } from "../lib/gstinValidation";
import { useTransientFlag } from "../hooks/useTransientAction";
import {
  createRazorpayOrder,
  loadRazorpayCheckoutScript,
  verifyRazorpayPayment,
} from "../lib/razorpayCheckout";

/**
 * Safely normalizes and humanizes checkout errors so that internal Firestore
 * security rule exceptions, CEL null errors, or missing error objects do not
 * crash the UI with secondary exceptions or confusing technical traces.
 */
export function formatCheckoutError(err: unknown): string {
  if (err === null || err === undefined) {
    return "Order placement could not be completed. Your cart and selected address have been preserved.";
  }

  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === "object" && err && "message" in err
      ? String((err as { message: unknown }).message)
      : String(err);

  const rawCode =
    typeof err === "object" && err && "code" in err
      ? String((err as { code: unknown }).code)
      : "";

  const status =
    typeof err === "object" && err && "status" in err
      ? Number((err as { status: unknown }).status)
      : 0;

  // Check for Firestore permission-denied, 403, or CEL runtime errors
  const isPermissionOrRulesError =
    rawCode === "permission-denied" ||
    status === 403 ||
    rawMessage.includes("permission-denied") ||
    rawMessage.includes("Permission denied") ||
    rawMessage.includes("PERMISSION_DENIED") ||
    rawMessage.includes("Null value error") ||
    rawMessage.includes("evaluation error at L");

  if (isPermissionOrRulesError) {
    return "Order placement is currently disabled in read-only mode. Your cart and selected delivery details have been safely preserved.";
  }

  // Network and connectivity failures
  if (
    rawMessage.includes("Failed to fetch") ||
    rawMessage.includes("fetch failed") ||
    rawMessage.includes("ECONNREFUSED") ||
    rawMessage.includes("network")
  ) {
    return "Unable to connect to the store service. Please verify your connection. Your cart has been preserved.";
  }

  // Clean application-level validation messages
  if (
    rawMessage &&
    !rawMessage.includes("GrpcConnection") &&
    !rawMessage.includes("INTERNAL ASSERTION") &&
    !rawMessage.includes("@firebase") &&
    rawMessage.length < 200
  ) {
    return rawMessage;
  }

  return "Order placement failed. Your cart has been preserved.";
}

function normalizePhoneForComparison(phone?: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

export const Route = createFileRoute("/checkout")({
  validateSearch: (
    search: Record<string, unknown>
  ): {
    step?: 2 | 3 | undefined;
  } => {
    const raw = search["step"];
    let step: 2 | 3 = 2;
    if (raw === 3 || raw === "3" || raw === 4 || raw === "4" || raw === "payment") {
      step = 3;
    }
    return {
      step,
    };
  },
  head: () => ({
    meta: [
      { title: "Checkout — Sriman Smart Store" },
      { name: "description", content: "Complete your farm grocery order safely." },
    ],
  }),
  component: CheckoutPage,
});

export function CheckoutPage() {
  const searchParams = useSearch({ from: "/checkout" });
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const {
    items,
    cartCount,
    cartSubtotal,
    cartTotalSavings,
    appliedCoupon,
    couponDiscount,
    redeemCoins,
    coinsRedeemed,
    coinsAvailable,
    coinDiscount,
    deliverySpeed,
    deliveryFee,
    deliverySettingsError,
    checkoutSettings,
    setDeliverySpeed,
    setIsExpressAddressEligible,
    finalTotal,
    selectedAddressId,
    pinnedAddress,
    recipientPhone: contextRecipientPhone,
    recipientName: contextRecipientName,
    verifiedOrderDeliveryPhone: contextVerifiedOrderDeliveryPhone,
    selectedSlotId,
    paymentMethod,
    selectedUpiId,
    isLoading: cartLoading,
    isGuestCartSyncing,
    guestCartSyncError,
    syncGuestCart,
    setSelectedAddressId,
    setRecipientPhone: setContextRecipientPhone,
    setRecipientName: setContextRecipientName,
    setVerifiedOrderDeliveryPhone: setContextVerifiedOrderDeliveryPhone,
    setSelectedSlotId,
    setPaymentMethod,
    setSelectedUpiId,
    clearCart,
    resetDiscounts,
    revalidateCartItems,
  } = useCart();
  const {
    user,
    firebaseUser,
    identityNotice,
    isLoading: authLoading,
    isResolvingIdentity,
    refreshUser,
  } = useAuth();
  const { refreshNotifications } = useNotifications();

  const currentStep: 2 | 3 = searchParams.step === 3 ? 3 : 2;
  const progressStep: 2 | 3 = currentStep;

  useEffect(() => {
    const rawStep = new URLSearchParams(window.location.search).get("step");
    if (rawStep === "4" || rawStep === "payment") {
      navigate({
        to: "/checkout",
        search: { step: 3 } as any,
        replace: true,
      });
    } else if (rawStep === "confirm") {
      navigate({
        to: "/checkout",
        search: { step: 2 } as any,
        replace: true,
      });
    }
  }, [navigate]);

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [configuredDeliverySlots, setConfiguredDeliverySlots] = useState<DeliverySlot[]>([]);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const deliverySlots = useMemo(
    () => getBookableDeliverySlots(configuredDeliverySlots, currentTime),
    [configuredDeliverySlots, currentTime],
  );
  const [deliveryConfig, setDeliveryConfig] = useState<StoreDeliverySettings>(DEFAULT_DELIVERY_SETTINGS);
  const [paymentConfig, setPaymentConfig] = useState<StorePaymentSettings>(DEFAULT_PAYMENT_SETTINGS);
  const codAmountLimit = paymentConfig.maxCodAmount ?? DEFAULT_PAYMENT_SETTINGS.maxCodAmount ?? 3000;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const [placedOrderEarnedCoins, setPlacedOrderEarnedCoins] = useState(0);
  const [orderAnimationStage, setOrderAnimationStage] = useState<"idle" | "processing" | "celebration">("idle");
  const [copiedUpiId, triggerCopiedUpiId] = useTransientFlag(1500);

  useEffect(() => {
    if (
      authLoading ||
      isResolvingIdentity ||
      cartLoading ||
      loading ||
      isGuestCartSyncing ||
      guestCartSyncError ||
      items.length > 0 ||
      placedOrderId
    ) {
      return;
    }

    navigate({ to: "/cart", replace: true });
  }, [
    authLoading,
    isResolvingIdentity,
    cartLoading,
    loading,
    isGuestCartSyncing,
    guestCartSyncError,
    items.length,
    placedOrderId,
    navigate,
  ]);

  useEffect(() => {
    if (placedOrderId && orderAnimationStage === "idle") {
      setOrderAnimationStage("celebration");
    }
  }, [orderAnimationStage, placedOrderId]);

  // Confirmation and payment form state
  const [includeGstin, setIncludeGstin] = useState(false);
  const [gstinNumber, setGstinNumber] = useState("");
  const isGstinFormatValid = isValidIndianGstinFormat(gstinNumber);
  const [cardCvv, setCardCvv] = useState("");
  const [upiVerified, setUpiVerified] = useState(true);
  const [showPhoneVerificationModal, setShowPhoneVerificationModal] = useState(false);
  const [localVerifiedOrderDeliveryPhone, setLocalVerifiedOrderDeliveryPhone] =
    useState<VerifiedOrderDeliveryPhoneState | null>(null);
  const verifiedOrderDeliveryPhone =
    contextVerifiedOrderDeliveryPhone !== undefined
      ? contextVerifiedOrderDeliveryPhone
      : localVerifiedOrderDeliveryPhone;
  const setVerifiedOrderDeliveryPhone = (
    value: VerifiedOrderDeliveryPhoneState | null
  ) => {
    setLocalVerifiedOrderDeliveryPhone(value);
    setContextVerifiedOrderDeliveryPhone?.(value);
  };

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    async function loadCheckoutData() {
      if (!user) {
        if (!authLoading && !isResolvingIdentity) {
          setLoading(false);
        }
        return;
      }
      try {
        const [addrList, slots, dConfig, pConfig] = await Promise.all([
          addressService.getAddresses(user.id),
          settingsService.getDeliverySlots(),
          settingsService.getDeliveryConfiguration(),
          settingsService.getPaymentConfiguration(),
        ]);
        setAddresses(addrList || []);
        if (dConfig) {
          setDeliveryConfig(dConfig);
        }
        if (pConfig) setPaymentConfig(pConfig);

        // Keep user's explicit selection only; never auto-select a default address behind their back.
        if (pinnedAddress?.id === selectedAddressId) {
          // Keep a pin-selected checkout location in place for this checkout session.
        } else if (selectedAddressId && addrList?.some((a) => a.id === selectedAddressId)) {
          // Keep current selected address
        }

        setConfiguredDeliverySlots(slots || []);
      } catch (err) {
        console.error("Failed to load checkout data:", err);
      } finally {
        setLoading(false);
      }
    }
    loadCheckoutData();
  }, [user, authLoading, isResolvingIdentity, selectedAddressId, selectedSlotId, pinnedAddress, setSelectedAddressId, setSelectedSlotId]);

  useEffect(() => {
    if (deliverySlots.length > 0 && !deliverySlots.some((slot) => slot.id === selectedSlotId)) {
      setSelectedSlotId(deliverySlots[0].id);
    }
  }, [deliverySlots, selectedSlotId, setSelectedSlotId]);

  useEffect(() => {
    if (
      paymentMethod === "cod" &&
      (!paymentConfig.codEnabled || finalTotal > codAmountLimit)
    ) {
      setPaymentMethod(null);
    }
  }, [paymentMethod, paymentConfig.codEnabled, codAmountLimit, finalTotal, setPaymentMethod]);

  const selectedAddress = useMemo(() => {
    if (pinnedAddress?.id === selectedAddressId) return pinnedAddress;
    return addresses.find((a) => a.id === selectedAddressId) || addresses[0] || null;
  }, [addresses, pinnedAddress, selectedAddressId]);
  const accountPhone = user?.verifiedPhone?.trim() || user?.phone?.trim() || "";
  const rawTargetDeliveryPhone =
    contextRecipientPhone?.trim() ||
    selectedAddress?.phone?.trim() ||
    accountPhone;
  const selectedAddressPhone = normalizePhoneForComparison(rawTargetDeliveryPhone);
  const matchesAccountPhone = Boolean(
    user?.phoneVerified &&
    selectedAddressPhone &&
    selectedAddressPhone === normalizePhoneForComparison(accountPhone)
  );
  const matchesOrderVerifiedPhone = Boolean(
    verifiedOrderDeliveryPhone &&
    selectedAddressPhone &&
    selectedAddressPhone === normalizePhoneForComparison(verifiedOrderDeliveryPhone.verifiedPhone)
  );
  const isDeliveryPhoneVerified = Boolean(
    selectedAddressPhone &&
    (matchesAccountPhone || matchesOrderVerifiedPhone)
  );
  const activeOrderPhone =
    (!matchesAccountPhone && matchesOrderVerifiedPhone && verifiedOrderDeliveryPhone?.verifiedPhone) ||
    rawTargetDeliveryPhone ||
    "";

  const selectedSlot = useMemo(() => {
    const todayDateKey = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, "0")}-${String(currentTime.getDate()).padStart(2, "0")}`;
    if (deliverySpeed === "express") {
      return {
        id: "slot_exp",
        type: "express" as const,
        title: "Express 60-Min Instant Dispatch",
        subtitle: "Express delivery",
        charge: deliveryFee,
        scheduledDate: todayDateKey,
      };
    }
    const standardSlot =
      deliverySlots.find((s) => s.id === selectedSlotId) ||
      deliverySlots[0] || {
        id: "slot_std_morning",
        type: "standard" as const,
        title: "Standard Morning (8:00 AM - 11:00 AM)",
        charge: 0,
        scheduledDate: todayDateKey,
      };
    return { ...standardSlot, charge: 0 };
  }, [deliverySlots, selectedSlotId, deliverySpeed, deliveryFee, currentTime]);

  // Dynamic geofence and serviceability check using store configuration (50km)
  const geofenceStatus = useMemo(() => {
    if (!selectedAddress) {
      return {
        eligible: false,
        distanceKm: 0,
        maxRadiusKm: deliveryConfig.deliveryRadiusKm,
        storeName: deliveryConfig.storeName,
        storeAddress: deliveryConfig.storeAddress,
      };
    }
    return addressService.validateDeliveryServiceability(selectedAddress, deliveryConfig);
  }, [selectedAddress, deliveryConfig]);

  const expressEligibility = useMemo(
    () => addressService.validateExpressDeliveryEligibility(selectedAddress, deliveryConfig),
    [selectedAddress, deliveryConfig]
  );

  useEffect(() => {
    if (loading || !user?.id) return;
    setIsExpressAddressEligible?.(expressEligibility.eligible);
    if (!expressEligibility.eligible && deliverySpeed === "express") {
      setDeliverySpeed?.("standard");
    }
  }, [
    loading,
    user?.id,
    expressEligibility.eligible,
    deliverySpeed,
    setIsExpressAddressEligible,
    setDeliverySpeed,
  ]);

  // Step 2 confirms delivery details and items; Step 3 completes payment.
  const canGoToPayment = useMemo(() => {
    return selectedAddress !== null && geofenceStatus.eligible && items.length > 0 && isDeliveryPhoneVerified;
  }, [selectedAddress, geofenceStatus.eligible, items.length, isDeliveryPhoneVerified]);

  const canContinueToPayment = useMemo(() => {
    return canGoToPayment &&
      paymentMethod !== null &&
      cartSubtotal >= checkoutSettings.minimumOrderAmount &&
      cartCount <= checkoutSettings.maxItemsPerOrder &&
      !isOrderCutoffPassed(checkoutSettings.orderCutoffTime);
  }, [canGoToPayment, paymentMethod, cartSubtotal, cartCount, checkoutSettings.minimumOrderAmount, checkoutSettings.maxItemsPerOrder, checkoutSettings.orderCutoffTime]);

  const scrollToCartSection = (sectionId: string) => {
    navigate({ to: "/cart" });
    let attempts = 0;
    const scrollToTarget = () => {
      const section = document.getElementById(sectionId);
      if (section) {
        section.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (attempts++ < 40) {
        window.setTimeout(scrollToTarget, 50);
      }
    };
    window.setTimeout(scrollToTarget, 100);
  };

  const handleChangeAddress = () => {
    scrollToCartSection("cart-delivery-address");
  };

  const handleChangeDeliverySlot = () => {
    scrollToCartSection("cart-delivery-slot");
  };

  const validateDeliveryDetails = () => {
    if (!selectedAddress) {
      toast.info("Please select or add a delivery address on the cart page.");
      handleChangeAddress();
      return false;
    }
    if (!geofenceStatus.eligible) {
      toast.error(
        geofenceStatus.reason ||
        `Selected address is outside our ${deliveryConfig.deliveryRadiusKm}km delivery zone (${geofenceStatus.distanceKm}km away)`
      );
      return false;
    }
    if (!isDeliveryPhoneVerified) {
      toast.info("Verify the delivery phone number to continue with checkout.");
      setShowPhoneVerificationModal(true);
      return false;
    }
    return true;
  };

  const validateOrderLimits = () => {
    if (cartSubtotal < checkoutSettings.minimumOrderAmount) {
      toast.error(`The minimum order amount is ${checkoutSettings.minimumOrderAmount}.`);
      return false;
    }
    if (cartCount > checkoutSettings.maxItemsPerOrder) {
      toast.error(`An order can contain up to ${checkoutSettings.maxItemsPerOrder} items.`);
      return false;
    }
    if (isOrderCutoffPassed(checkoutSettings.orderCutoffTime)) {
      toast.error(`Today's order cutoff (${checkoutSettings.orderCutoffTime}) has passed.`);
      return false;
    }
    return true;
  };

  const handleContinueToPayment = () => {
    if (includeGstin && !isGstinFormatValid) {
      toast.error(
        gstinNumber.trim()
          ? "Enter a valid 15-character Indian GSTIN."
          : "Enter a GSTIN or turn off the GST bill option."
      );
      return;
    }
    if (!validateDeliveryDetails() || !validateOrderLimits()) return;
    navigate({ to: "/checkout", search: { step: 3 } as any });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleStepNavigation = (targetStep: 1 | 2 | 3 | 4) => {
    if (targetStep === 1) {
      navigate({ to: "/cart" });
      return;
    }
    if (targetStep === 2) {
      navigate({ to: "/checkout", search: { step: 2 } as any });
      return;
    }
    if (targetStep === 3 || targetStep === 4) {
      void handleContinueToPayment();
      return;
    }
  };

  const handlePlaceOrder = async () => {
    if (isSubmitting) return;

    if (includeGstin && !isGstinFormatValid) {
      toast.error(
        gstinNumber.trim()
          ? "Enter a valid 15-character Indian GSTIN."
          : "Enter a GSTIN or turn off the GST bill option."
      );
      navigate({ to: "/checkout", search: { step: 2 } as any });
      return;
    }

    if (!user || authLoading || isResolvingIdentity) {
      toast.info("Sign in or create an account to continue checkout. Your cart is saved.");
      navigate({ to: "/login", search: { redirect: "/checkout" } as any });
      return;
    }

    if (isGuestCartSyncing || guestCartSyncError) {
      toast.error("Your cart must finish syncing before an order can be placed.");
      return;
    }

    if (!isDeliveryPhoneVerified) {
      toast.info("Verify the delivery phone number to continue with checkout.");
      setShowPhoneVerificationModal(true);
      return;
    }

    if (!selectedAddress) {
      toast.error("Please select a delivery address on the cart page");
      handleChangeAddress();
      return;
    }

    if (!geofenceStatus.eligible) {
      toast.error(
        geofenceStatus.reason ||
        `Selected address is outside our ${deliveryConfig.deliveryRadiusKm}km delivery boundary (${geofenceStatus.distanceKm}km away).`
      );
      handleChangeAddress();
      return;
    }

    if (items.length === 0) {
      toast.error("Your cart is empty");
      navigate({ to: "/shop" });
      return;
    }

    if (cartSubtotal < checkoutSettings.minimumOrderAmount) {
      toast.error(
        `The minimum order amount is ₹${checkoutSettings.minimumOrderAmount}.`
      );
      return;
    }
    if (cartCount > checkoutSettings.maxItemsPerOrder) {
      toast.error(
        `An order can contain up to ${checkoutSettings.maxItemsPerOrder} items.`
      );
      return;
    }
    if (isOrderCutoffPassed(checkoutSettings.orderCutoffTime)) {
      toast.error(
        `Today's order cutoff time (${checkoutSettings.orderCutoffTime}) has passed.`
      );
      return;
    }
    if (!paymentMethod) {
      toast.error("Select a payment method to continue.");
      return;
    }
    if (paymentMethod === "cod" && !paymentConfig.codEnabled) {
      toast.error("Cash on delivery is currently unavailable.");
      return;
    }
    if (paymentMethod === "cod" && finalTotal > codAmountLimit) {
      toast.error(
        `Cash on delivery is available for orders up to ₹${codAmountLimit}.`
      );
      return;
    }

    const placeOrderInternal = async (
      isPaidOnline = false,
      overrideMethod?: "online" | "cod" | "upi",
      paymentDetails?: Record<string, unknown>,
    ) => {
      const chosenMethod =
        overrideMethod ||
        (isPaidOnline
          ? "online"
          : paymentMethod === "cod"
          ? "cod"
          : paymentMethod === "upi"
          ? "upi"
          : "online");

      const order = await orderService.createOrder({
        userId: user!.id,
        customerName: contextRecipientName?.trim() || selectedAddress.name || user!.name || "Customer",
        phone: activeOrderPhone,
        address: selectedAddress,
        deliverySlot: selectedSlot as DeliverySlot,
        paymentMethod: chosenMethod,
        cartItems: items,
        subtotal: cartSubtotal,
        productSavings: cartTotalSavings,
        deliveryFee: deliveryFee,
        coinDiscount: coinDiscount,
        coinsRedeemed: coinsRedeemed,
        couponDiscount: couponDiscount,
        totalAmount: finalTotal,
        ...(includeGstin ? { buyerGstin: gstinNumber.trim().toUpperCase() } : {}),
        ...(paymentDetails ? { paymentDetails } : {}),
      });

      if (!order || !order.orderId) {
        throw new Error("Order creation did not return a valid order identifier.");
      }

      const earnedForOrder =
        typeof order.coinsEarned === "number" && Number.isFinite(order.coinsEarned)
          ? Math.max(0, Math.floor(order.coinsEarned))
          : Math.floor(Math.max(0, cartSubtotal));
      setPlacedOrderEarnedCoins(earnedForOrder);
      setPlacedOrderId(order.orderId);
      setOrderAnimationStage("celebration");
      setVerifiedOrderDeliveryPhone(null);
      setContextRecipientPhone?.("");
      setContextRecipientName?.("");
      void queryClient.invalidateQueries({ queryKey: ["customer-orders", user!.id] });
      void queryClient.invalidateQueries({ queryKey: ["account-summary", user!.id] });
      // Clear customer's cart only after confirmed successful order creation
      await clearCart({ skipRemote: true });
      resetDiscounts();
      await refreshNotifications();
      await refreshUser();
    };

    setIsSubmitting(true);
    setOrderAnimationStage("processing");
    try {
      const latestItems = await revalidateCartItems();
      const unavailableItems = latestItems.filter(
        (item) => item.stock <= 0 || item.quantity > item.stock
      );
      if (unavailableItems.length > 0) {
        throw new Error(
          `Review unavailable or low-stock items before placing your order: ${unavailableItems.map((item) => item.name).join(", ")}.`
        );
      }
      const pricesChanged = latestItems.some((item, index) =>
        item.price !== items[index]?.price || item.mrp !== items[index]?.mrp
      );
      if (pricesChanged) {
        setOrderAnimationStage("idle");
        toast.info("Product prices changed. Your saved cart was not altered; remove and add the item again to accept the current price.");
        return;
      }

      if (paymentMethod === "cod") {
        await placeOrderInternal(false, "cod");
      } else if (paymentMethod === "upi") {
        await placeOrderInternal(false, "upi");
      } else {
        // Online Payment via Razorpay Standard Checkout
        const razorpayKey =
          (import.meta.env["VITE_RAZORPAY_KEY_ID"] as string | undefined)?.trim() || "";
        if (!razorpayKey) {
          throw new Error(
            "Online payment is unavailable because VITE_RAZORPAY_KEY_ID is not configured.",
          );
        }

        const amountPaise = Math.round(finalTotal * 100);
        if (!Number.isFinite(amountPaise) || amountPaise < 100) {
          throw new Error("Online payment requires a payable amount of at least ₹1.00.");
        }

        const [RazorpayCtor, orderSession] = await Promise.all([
          loadRazorpayCheckoutScript(),
          createRazorpayOrder({
            amountPaise,
            currency: "INR",
            receipt: `rcpt_${user!.id.slice(-8)}_${Date.now()}`,
          }),
        ]);

        const rzp = new RazorpayCtor({
          key: razorpayKey,
          amount: orderSession.amount,
          currency: orderSession.currency,
          order_id: orderSession.order_id,
          name: "Sriman Smart Store",
          description: `Order Payment (${items.length} items)`,
          handler: async (response) => {
            setIsSubmitting(true);
            setOrderAnimationStage("processing");
            try {
              const verification = await verifyRazorpayPayment({
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature,
              });
              await placeOrderInternal(true, "online", {
                gateway: "razorpay",
                paymentId: verification.payment_id,
                transactionId: verification.payment_id,
                razorpayOrderId: verification.order_id,
                razorpaySignature: response.razorpay_signature,
                signatureVerified: true,
                paidAt: new Date().toISOString(),
              });
            } catch (err: unknown) {
                  setOrderAnimationStage((stage) =>
                    stage === "celebration" ? stage : "idle",
              );
              toast.error(formatCheckoutError(err));
            } finally {
              setIsSubmitting(false);
            }
          },
          prefill: {
            name: selectedAddress.name || user?.name || "",
            email: user?.email || "",
            contact: activeOrderPhone,
          },
          theme: { color: "#005f3f" },
          modal: {
            ondismiss: () => {
              setIsSubmitting(false);
              setOrderAnimationStage("idle");
              toast.info("Payment cancelled.");
            },
          },
        });

        rzp.on("payment.failed", (response) => {
          toast.error(
            response?.error?.description || "Payment failed. Please try again.",
          );
          setIsSubmitting(false);
          setOrderAnimationStage("idle");
        });
        // Let Razorpay own the screen while the customer completes payment.
        setOrderAnimationStage("idle");
        rzp.open();
        return;
      }
    } catch (err: unknown) {
      setOrderAnimationStage((stage) =>
        stage === "celebration" ? stage : "idle",
      );
      const userMessage = formatCheckoutError(err);
      toast.error(userMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderCheckoutLoadingShell = (statusLabel: string) => (
    <div data-testid="checkout-loading-skeleton">
      <StoreLoadingScreen routePath="/checkout" label={statusLabel} />
    </div>
  );

  if ((authLoading || isResolvingIdentity) && !user) {
    return renderCheckoutLoadingShell("Checking your saved session…");
  }

  if (user && isGuestCartSyncing) {
    return renderCheckoutLoadingShell("Syncing your saved cart with your account…");
  }

  if (cartLoading) {
    return renderCheckoutLoadingShell("Preparing your cart…");
  }

  if (user && !guestCartSyncError && loading && !placedOrderId) {
    return renderCheckoutLoadingShell("Preparing checkout…");
  }

  if (
    items.length === 0 &&
    !cartLoading &&
    !loading &&
    !isGuestCartSyncing &&
    !guestCartSyncError &&
    !placedOrderId &&
    !identityNotice
  ) {
    return renderCheckoutLoadingShell("Your cart is empty. Returning to your cart…");
  }

  if (user && guestCartSyncError) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="w-full pt-20 max-w-[800px] mx-auto px-margin-desktop py-16 text-center">
          <div role="alert" className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-6 sm:p-8">
            <span className="material-symbols-outlined mb-3 text-4xl text-amber-700">sync_problem</span>
            <h2 className="mb-2 text-xl font-bold">Your cart needs attention</h2>
            <p className="mb-6 text-sm text-on-surface-variant">{guestCartSyncError} Your guest cart is still saved on this device. Checkout will continue after the cart sync completes.</p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => void syncGuestCart()}
                disabled={isGuestCartSyncing}
                className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"
              >
                {isGuestCartSyncing ? "Syncing cart…" : "Retry cart sync"}
              </button>
              <Link to="/cart" className="rounded-xl border border-outline-variant/30 bg-white px-5 py-2.5 text-sm font-bold text-on-surface">
                Review cart
              </Link>
            </div>
          </div>
        </main>
        <StoreFooter />
        <BottomNav />
      </div>
    );
  }

  if (!user && firebaseUser && identityNotice && !authLoading && !isResolvingIdentity) {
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

  if (!user && !loading && !authLoading && !isResolvingIdentity) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="w-full pt-20 max-w-[1320px] mx-auto px-margin-desktop py-16 text-center">
          <div className="w-16 h-16 rounded-full bg-surface-container flex items-center justify-center text-3xl mx-auto mb-4">
            🔒
          </div>
          <h2 className="text-xl font-bold mb-2">Please Sign In to Complete Checkout</h2>
          <p className="text-xs text-on-surface-variant mb-6">
            Sign in or create an account to choose a delivery address and place your order. Your selected items will stay in your cart.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              to="/login"
              search={{ redirect: "/checkout" } as any}
              className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container"
            >
              Sign In
            </Link>
            <Link
              to="/sign-up"
              search={{ redirect: "/checkout" } as any}
              className="rounded-xl border border-primary/20 bg-primary/5 px-6 py-2.5 font-headline-sm text-xs font-bold text-primary"
            >
              Create Account
            </Link>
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

      <main className="w-full pt-20 pb-24 sm:pb-12 bg-surface min-h-[calc(100vh-80px)]">
        <div className="max-w-[1320px] mx-auto px-margin-desktop py-2 sm:py-6">
          {/* {deliverySettingsError && (
            <div role="status" className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900">
              Delivery settings could not be loaded. The legacy default charges are being shown. {deliverySettingsError}
            </div>
          )} */}
          {/* Combined cart/delivery and confirmation/payment progress */}
          <div className="mb-3">
            <CheckoutProgressBar
              currentStep={progressStep}
              cartItemCount={cartCount}
              selectedAddressText={
                selectedAddress
                  ? `${selectedAddress.city}, ${selectedAddress.pincode}`
                  : "No address selected"
              }
              hideCartStep
              combinedCheckout
              onStepClick={handleStepNavigation}
              canNavigateToStep={(s) => {
                if (s === 2) return true;
                return s === 3 && canContinueToPayment;
              }}
            />
          </div>

          {/* Single-column Stacked Checkout Flow (matching mobile & desktop order) */}
          <div className="mx-auto max-w-3xl space-y-6">
            {/* Step 2: Review & Confirm Details. Step 3: Payment. */}
            <div className="space-y-6">
              {/* Mandatory Phone Verification Banner */}
              {(!user?.phoneVerified || (selectedAddress && !isDeliveryPhoneVerified)) && (
                <div
                  data-testid="checkout-phone-verification-banner"
                  className="bg-amber-500/10 border border-amber-500/30 rounded-3xl p-5 shadow-sm flex flex-col sm:flex-row items-center sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-900 flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[22px]">verified_user</span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-headline-sm text-sm font-extrabold text-amber-950">
                          {user?.phoneVerified
                            ? "Verify the delivery phone number to continue with checkout."
                            : "Verify your mobile number to continue with checkout."}
                        </h3>
                        <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-500/20 text-amber-900">
                          REQUIRED
                        </span>
                      </div>
                      <p className="text-xs text-amber-900/80 mt-0.5">
                        {user?.phoneVerified
                          ? "This delivery contact differs from your verified number. Verify it with OTP before continuing."
                          : "Order updates, live doorstep dispatch, and delivery security require a verified contact number."}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPhoneVerificationModal(true)}
                    className="font-headline-sm text-xs font-bold px-4 py-2 rounded-xl bg-[#005f3f] text-white hover:bg-[#004d32] transition-colors shrink-0 shadow-sm cursor-pointer"
                  >
                    {user?.phoneVerified ? "Verify Delivery Number" : "Verify Mobile Number"}
                  </button>
                </div>
              )}

              {currentStep === 2 ? (
                /* ================= STEP 2: CONFIRM DETAILS ================= */
                <>
                  <section
                    data-testid="confirm-details-section"
                    className="bg-surface-container-lowest border border-outline-variant/15 rounded-3xl p-2 mb-2 sm:p-6 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <div className="flex items-center gap-1">
                        <span className="material-symbols-outlined text-primary text-[22px]">location_on</span>
                        <h3 className="font-headline-sm text-base font-extrabold text-on-surface">
                          Confirm Delivery Details
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={handleChangeAddress}
                        className="shrink-0 text-primary text-xs font-bold hover:underline cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                    {selectedAddress ? (
                      <div className="rounded-2xl border border-outline-variant/15 bg-surface-container-low/40 p-3 sm:p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-headline-sm text-[14px] font-bold text-on-surface">
                            {contextRecipientName?.trim() || selectedAddress.name}
                          </span>
                          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                            {formatAddressTagLabel(selectedAddress)}
                          </span>
                        </div>
                        <p className="mt-1 text-[14px] leading-relaxed text-on-surface-variant">
                          {formatAddressLines(selectedAddress)}
                        </p>
                        {selectedAddress.deliveryInstructions && (
                          <p className="mt-1 text-[11px] text-on-surface-variant">
                            Note: {selectedAddress.deliveryInstructions}
                          </p>
                        )}
                        {activeOrderPhone && (
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[14px] text-on-surface-variant">
                            <span>{activeOrderPhone}</span>
                            {matchesOrderVerifiedPhone && !matchesAccountPhone && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                Verified for this order
                              </span>
                            )}
                          </div>
                        )}
                        {!geofenceStatus.eligible && (
                          <div
                            data-testid="not-deliverable-banner"
                            className="mt-3 p-3 rounded-xl bg-error/10 border border-error/30 text-error text-[11px] flex items-start gap-2"
                          >
                            <span className="material-symbols-outlined text-[16px] shrink-0">error</span>
                            <span>
                              {geofenceStatus.reason ||
                                `Selected address is outside our ${deliveryConfig.deliveryRadiusKm} km delivery zone.`}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div
                        data-testid="no-address-empty-state"
                        className="rounded-2xl border border-dashed border-primary/30 bg-primary/5 p-4 text-center"
                      >
                        <p className="text-xs font-bold text-on-surface">No Delivery Address Selected</p>
                        <p className="mt-1 text-[11px] text-on-surface-variant">
                          Select or pin your delivery address on the cart page before payment.
                        </p>
                        <button
                          type="button"
                          onClick={handleChangeAddress}
                          className="mt-3 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-primary-container cursor-pointer"
                        >
                          Choose Address in Cart
                        </button>
                      </div>
                    )}
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-outline-variant/15 bg-surface-container-low/40 p-3 pl-1">
                      <div className="min-w-0">
                        <p className="font-headline-sm text-[12px] font-bold text-on-surface">{selectedSlot.title}</p>
                        <p className="mt-0.5 text-[11px] text-on-surface-variant">
                          {deliverySpeed === "express" ? "Express delivery" : "Standard delivery"} ·{" "}
                          {deliveryFee > 0 ? `Delivery fee ₹${deliveryFee}` : "Free delivery"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleChangeDeliverySlot}
                        className="shrink-0 text-primary text-xs font-bold hover:underline cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                  </section>

                  {/* 2. Order Summary with GST bill checkbox */}
                  <OrderBillSummary
                    mode="checkout"
                    hideCta
                    gstSection={
                      <div className="flex items-start justify-between gap-3 rounded-2xl border border-outline-variant/20 bg-surface-container-low/40 p-2">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <input
                            type="checkbox"
                            id="gstin_check"
                            checked={includeGstin}
                            onChange={(event) => setIncludeGstin(event.target.checked)}
                            className="mt-0.5 accent-primary cursor-pointer"
                          />
                          <div className="min-w-0">
                            <label
                              htmlFor="gstin_check"
                              className="font-headline-sm text-xs font-bold text-on-surface cursor-pointer"
                            >
                              Include GSTIN for Business Purchase (GST Bill)
                            </label>
                            {includeGstin && (
                              <>
                                <input
                                  type="text"
                                  value={gstinNumber}
                                  onChange={(event) => setGstinNumber(event.target.value.toUpperCase())}
                                  placeholder="Enter 15-digit GSTIN"
                                  maxLength={15}
                                  autoComplete="off"
                                  aria-invalid={gstinNumber.trim().length > 0 && !isGstinFormatValid}
                                  aria-describedby="gstin-format-help"
                                  className={`mt-2 w-full max-w-sm rounded-xl border bg-white px-3 py-2 text-xs font-bold uppercase focus:outline-none focus:ring-1 focus:ring-primary ${
                                    gstinNumber.trim().length > 0 && !isGstinFormatValid
                                      ? "border-red-500"
                                      : "border-outline-variant/20"
                                  }`}
                                />
                                <p
                                  id="gstin-format-help"
                                  className={`mt-1 text-[11px] ${
                                    gstinNumber.trim().length > 0 && !isGstinFormatValid
                                      ? "text-red-700"
                                      : "text-on-surface-variant"
                                  }`}
                                  aria-live="polite"
                                >
                                  {gstinNumber.trim().length > 0 && !isGstinFormatValid
                                    ? "Enter a valid Indian GSTIN (15 characters, including its check character)."
                                    : "GSTIN must match the Indian 15-character format."}
                                </p>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="material-symbols-outlined shrink-0 text-outline text-[20px]">
                          receipt_long
                        </span>
                      </div>
                    }
                  />

                  {/* 3. End of page: Continue to Payment option with bill amount */}
                  <div className="flex items-center justify-between gap-3 pt-2">
                    <Link
                      to="/cart"
                      className="shrink-0 whitespace-nowrap rounded-2xl border border-outline-variant/30 px-3 sm:px-5 py-3 text-xs font-bold text-on-surface hover:bg-surface-container transition-colors flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[16px]">arrow_back</span>
                      <span>Back to Cart</span>
                    </Link>
                    <button
                      type="button"
                      onClick={handleContinueToPayment}
                      className="flex-1 rounded-2xl bg-primary px-3 sm:px-6 py-3.5 text-xs font-bold text-white shadow-md transition-all hover:bg-primary-container cursor-pointer flex items-center justify-center gap-2"
                    >
                      <span>
                        Continue to Payment · ₹{finalTotal.toLocaleString("en-IN")}
                      </span>
                      <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                    </button>
                  </div>
                </>
              ) : (
                /* ================= STEP 3: COUPONS -> COINS -> ORDER SUMMARY -> PAYMENT -> PLACE ORDER ================= */
                <>
                  {/* 1 & 2. Discount Options dropdown (Apply Coupon & Use Smart Coins) */}
                  <CartDiscountControls defaultOpen={false} />

                  {/* 3. Order Summary (Total MRP, Delivery charges, Discounts & Smart Coins, Total Payable) */}
                  {cartSubtotal < checkoutSettings.minimumOrderAmount && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                      Minimum order: ₹{checkoutSettings.minimumOrderAmount}.
                      Add ₹{Math.ceil(checkoutSettings.minimumOrderAmount - cartSubtotal)} more to continue.
                    </p>
                  )}
                  {cartCount > checkoutSettings.maxItemsPerOrder && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                      Orders are limited to {checkoutSettings.maxItemsPerOrder} items. Remove some items to continue.
                    </p>
                  )}
                  {isOrderCutoffPassed(checkoutSettings.orderCutoffTime) && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                      Today's order cutoff ({checkoutSettings.orderCutoffTime}) has passed.
                    </p>
                  )}
                  <OrderBillSummary mode="checkout" hideCta />

                  {/* 4. Payment Method Section */}
                  <div className="bg-surface-container-lowest border border-outline-variant/15 rounded-3xl p-2 sm:p-6 mt-3 mb-3 shadow-sm space-y-2 sm:space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-primary !text-[20px]">
                          account_balance_wallet
                        </span>
                        <h3 className="font-headline-sm text-base font-extrabold text-on-surface">
                          Payment Method
                        </h3>
                      </div>
                      <span className="hidden sm:flex px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-black uppercase tracking-wider items-center gap-1">
                        <span className="material-symbols-outlined text-[13px]">verified</span>
                        PCI DSS Validated
                      </span>
                    </div>

                    {/* 1. UPI Option */}
                    <div
                      onClick={() => setPaymentMethod("upi")}
                      className={`p-3 sm:p-4 rounded-2xl border transition-all cursor-pointer ${
                        paymentMethod === "upi"
                          ? "border-primary bg-primary/5 shadow-sm"
                          : "border-outline-variant/20 hover:border-primary/40 bg-surface-container-low/30"
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <input
                            type="radio"
                            name="payment_method_group"
                            checked={paymentMethod === "upi"}
                            onChange={() => setPaymentMethod("upi")}
                            className="accent-primary cursor-pointer"
                          />
                          <span className="font-headline-sm text-xs font-bold text-on-surface">
                            UPI (Instant 0% Fee)
                          </span>
                          <span className="hidden sm:inline-flex px-2 py-0.5 rounded text-[10px] font-black uppercase bg-secondary/15 text-secondary">
                            Recommended
                          </span>
                        </div>
                        <div className="hidden sm:flex items-center gap-2 text-[11px] font-bold text-outline">
                          <span>GPay</span>
                          <span>•</span>
                          <span>PhonePe</span>
                          <span>•</span>
                          <span>Paytm</span>
                        </div>
                      </div>

                      {paymentMethod === "upi" && (
                        <div className="mt-3 sm:mt-4 pt-3 border-t border-outline-variant/15 space-y-3">
                          <div className="p-3 sm:p-4 rounded-2xl bg-surface-container-low/60 border border-outline-variant/20 space-y-3">
                            <div className="flex items-start sm:items-center justify-between gap-3">
                              <div>
                                <span className="text-[10px] uppercase tracking-wider font-extrabold text-on-surface-variant block">
                                  Pay to
                                </span>
                                <span className="font-headline-sm text-xs font-extrabold text-on-surface">
                                  {paymentConfig.merchantName}
                                </span>
                              </div>
                              <div className="text-right">
                                <span className="text-[10px] uppercase tracking-wider font-extrabold text-on-surface-variant block">
                                  Amount
                                </span>
                                <span className="font-headline-sm text-sm font-extrabold text-primary">
                                  ₹{finalTotal.toLocaleString("en-IN")}
                                </span>
                              </div>
                            </div>

                            {/* Merchant UPI ID & Copy Button */}
                            <div className="flex items-center justify-between gap-2 sm:gap-3 p-2.5 sm:p-3 rounded-xl bg-surface border border-outline-variant/25">
                              <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
                                <span className="material-symbols-outlined text-primary text-[20px]">
                                  qr_code_2
                                </span>
                                <div className="min-w-0">
                                  <span className="text-[10px] text-outline font-bold block">
                                    Merchant UPI ID
                                  </span>
                                  <span className="block break-all font-mono text-[10px] sm:text-xs font-black text-on-surface select-all">
                                    {paymentConfig.merchantUpiId}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (navigator?.clipboard?.writeText) {
                                    void navigator.clipboard.writeText(paymentConfig.merchantUpiId);
                                  }
                                  triggerCopiedUpiId();
                                  toast.success("Merchant UPI ID copied!");
                                }}
                                title="Copy UPI ID"
                                className={`shrink-0 px-2 sm:px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                  copiedUpiId
                                    ? "action-copy-confetti bg-emerald-100 text-emerald-800 ring-1 ring-emerald-400/50"
                                    : "bg-primary/10 text-primary hover:bg-primary/20"
                                }`}
                              >
                                <span className="material-symbols-outlined text-[14px]">
                                  {copiedUpiId ? "check" : "content_copy"}
                                </span>
                                <span className={copiedUpiId ? "inline" : "hidden sm:inline"}>
                                  {copiedUpiId ? "Copied" : "Copy"}
                                </span>
                              </button>
                            </div>

                            {/* Direct App Launch URI */}
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
                              <span className="hidden sm:inline text-[11px] text-on-surface-variant font-medium">
                                Pay using any installed UPI application
                              </span>
                              <a
                                href={`upi://pay?pa=${paymentConfig.merchantUpiId}&pn=${encodeURIComponent(paymentConfig.merchantName)}&am=${finalTotal}&cu=INR&tn=${encodeURIComponent(`Order by ${user?.name || "Customer"}`)}`}
                                className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-secondary/15 text-secondary font-bold text-xs hover:bg-secondary/25 transition-colors flex items-center gap-1 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                                <span>Open UPI App</span>
                              </a>
                            </div>

                            {/* Verification status note */}
                            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-primary/5 text-primary text-[10px] sm:text-[11px] leading-relaxed">
                              <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">info</span>
                              <span>
                                Pay to this UPI ID, then tap <strong>Place Order</strong>. The store will verify the payment.
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 2. Credit / Debit Cards Option */}
                    <div
                      onClick={() => setPaymentMethod("card")}
                      className={`p-3 sm:p-4 rounded-2xl border transition-all cursor-pointer ${
                        paymentMethod === "card"
                          ? "border-primary bg-primary/5 shadow-sm"
                          : "border-outline-variant/20 hover:border-primary/40 bg-surface-container-low/30"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <input
                            type="radio"
                            name="payment_method_group"
                            checked={paymentMethod === "card"}
                            onChange={() => setPaymentMethod("card")}
                            className="accent-primary cursor-pointer"
                          />
                          <span className="font-headline-sm text-xs font-bold text-on-surface">
                            Credit / Debit Cards
                          </span>
                        </div>
                        <span className="hidden sm:inline text-[11px] font-bold text-outline">
                          Visa, Mastercard, RuPay
                        </span>
                      </div>

                      {paymentMethod === "card" && (
                        <div className="mt-4 pt-3 border-t border-outline-variant/15 space-y-3">
                          <div className="p-3.5 rounded-xl bg-surface border border-outline-variant/20 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <span className="px-2 py-1 rounded bg-[#1a1f71] text-white font-black text-[10px] tracking-widest">
                                VISA
                              </span>
                              <div>
                                <span className="font-headline-sm text-xs font-bold text-on-surface block">
                                  Axis Bank Privilege •••• 4289
                                </span>
                                <span className="text-[10px] text-on-surface-variant font-medium">
                                  Expires 09/28 • {user?.name || "Cardholder"}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="password"
                                maxLength={3}
                                placeholder="CVV"
                                value={cardCvv}
                                onChange={(e) => setCardCvv(e.target.value)}
                                className="w-14 px-2.5 py-1.5 rounded-lg bg-surface-container text-xs font-bold text-center border border-outline-variant/30 focus:outline-none focus:ring-1 focus:ring-primary"
                              />
                              <span
                                className="material-symbols-outlined text-[15px] text-outline cursor-help"
                                title="3-digit security code on card back"
                              >
                                help
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => toast.info("Add new card drawer will open")}
                            className="text-primary font-bold text-xs flex items-center gap-1 cursor-pointer hover:underline"
                          >
                            <span className="material-symbols-outlined text-[15px]">add</span>
                            <span>Add New Card</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 3. Net Banking Option */}
                    <div
                      onClick={() => setPaymentMethod("netbanking")}
                      className={`p-3 sm:p-4 rounded-2xl border transition-all cursor-pointer ${
                        paymentMethod === "netbanking"
                          ? "border-primary bg-primary/5 shadow-sm"
                          : "border-outline-variant/20 hover:border-primary/40 bg-surface-container-low/30"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="radio"
                            name="payment_method_group"
                            checked={paymentMethod === "netbanking"}
                            onChange={() => setPaymentMethod("netbanking")}
                            className="accent-primary cursor-pointer"
                          />
                          <span className="font-headline-sm text-xs font-bold text-on-surface">
                            Net Banking
                          </span>
                        </div>
                        <span className="hidden sm:inline text-[11px] font-bold text-outline">
                          HDFC • ICICI • SBI • Axis
                        </span>
                      </div>
                    </div>

                    {/* Smart Coins Redemption Applied Banner (Screenshot 4) */}
                    {coinDiscount > 0 && (
                      <div className="hidden lg:flex p-4 rounded-2xl bg-secondary/10 border border-secondary/20 items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <span className="material-symbols-outlined text-secondary text-[22px]">
                            monetization_on
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-headline-sm text-xs font-extrabold text-on-surface">
                                Smart Coins Redemption
                              </span>
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-secondary text-white">
                                APPLIED
                              </span>
                            </div>
                            <p className="text-[11px] text-on-surface-variant font-medium mt-0.5">
                              {coinsRedeemed} Smart Coins redeemed for ₹{coinDiscount} instant
                              checkout saving • {coinsAvailable - coinsRedeemed} Smart Coins
                              Remaining
                            </p>
                          </div>
                        </div>
                        <span className="font-headline-sm text-sm font-extrabold text-secondary">
                          −₹{coinDiscount}
                        </span>
                      </div>
                    )}

                    {/* 4. Cash / Pay on Delivery Option */}
                    <div
                      onClick={() => {
                        if (!paymentConfig.codEnabled) {
                          toast.error("Cash on delivery is currently unavailable.");
                          return;
                        }
                        if (finalTotal > codAmountLimit) {
                          toast.error(
                            `Cash on delivery is available for orders up to ₹${codAmountLimit}.`
                          );
                          return;
                        }
                        setPaymentMethod("cod");
                      }}
                      className={`p-3 sm:p-4 rounded-2xl border transition-all cursor-pointer ${
                        paymentMethod === "cod"
                          ? "border-primary bg-primary/5 shadow-sm"
                          : "border-outline-variant/20 hover:border-primary/40 bg-surface-container-low/30"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <input
                            type="radio"
                            name="payment_method_group"
                            checked={paymentMethod === "cod"}
                            onChange={() => {
                              if (
                                paymentConfig.codEnabled &&
                                finalTotal <= codAmountLimit
                              ) {
                                setPaymentMethod("cod");
                              }
                            }}
                            className="accent-primary cursor-pointer"
                          />
                          <div className="min-w-0">
                            <span className="font-headline-sm text-xs font-bold text-on-surface block">
                              <span className="sm:hidden">Cash on Delivery</span>
                              <span className="hidden sm:inline">Cash / Pay on Delivery (UPI at doorstep)</span>
                            </span>
                          </div>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded text-[9px] sm:text-[10px] font-black uppercase bg-primary/10 text-primary">
                          {!paymentConfig.codEnabled
                            ? "Unavailable"
                            : `Up to ₹${codAmountLimit}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Step 3 Bottom Navigation Actions (End of Page: Place Order) */}
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => handleStepNavigation(2)}
                      className="shrink-0 whitespace-nowrap px-3 sm:px-5 py-3 rounded-2xl border border-outline-variant/30 text-xs font-bold text-on-surface hover:bg-surface-container transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">arrow_back</span>
                      <span className="sm:hidden">Back</span>
                      <span className="hidden sm:inline">Back to Confirm Details</span>
                    </button>

                    <button
                      type="button"
                      onClick={handlePlaceOrder}
                      disabled={isSubmitting || !canContinueToPayment}
                      className="min-w-0 flex-1 px-3 sm:px-7 py-3.5 rounded-2xl bg-primary text-white font-headline-sm text-xs font-bold hover:bg-primary-container transition-all flex items-center justify-center gap-2 shadow-md cursor-pointer active:scale-95"
                    >
                      {isSubmitting ? (
                        <span>Processing Order...</span>
                      ) : (
                        <>
                          <span className="sm:hidden">
                            {paymentMethod === "upi"
                              ? `Place Order · ₹${finalTotal.toLocaleString("en-IN")}`
                              : paymentMethod === "cod"
                              ? "Place Order"
                              : `Pay ₹${finalTotal.toLocaleString("en-IN")} & Place Order`}
                          </span>
                          <span className="hidden sm:inline">
                            {paymentMethod === "upi"
                              ? `Place Order (Awaiting UPI ₹${finalTotal.toLocaleString("en-IN")})`
                              : paymentMethod === "cod"
                              ? "Place Order (Cash on Delivery)"
                              : `Pay ₹${finalTotal.toLocaleString("en-IN")} & Place Order`}
                          </span>
                          <span className="material-symbols-outlined text-[16px]">
                            arrow_forward
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {orderAnimationStage === "processing" && !placedOrderId && (
          <div
            data-testid="order-progress-overlay"
            className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-5 backdrop-blur-md"
            role="status"
            aria-live="polite"
            aria-label="Placing your order"
          >
            <section className="order-progress-card relative w-full max-w-sm overflow-hidden rounded-[2rem] border border-white/60 bg-white p-8 text-center shadow-2xl">
              <div aria-hidden="true" className="order-progress-orbit order-progress-orbit-one" />
              <div aria-hidden="true" className="order-progress-orbit order-progress-orbit-two" />
              <div className="order-progress-icon-wrap mx-auto mb-5 flex h-24 w-24 items-center justify-center rounded-full bg-emerald-50 text-emerald-800">
                <svg className="order-progress-spinner" viewBox="0 0 64 64" aria-hidden="true">
                  <circle className="order-progress-spinner-track" cx="32" cy="32" r="27" />
                  <circle className="order-progress-spinner-value" cx="32" cy="32" r="27" />
                </svg>
                <span className="material-symbols-outlined text-[34px]">shopping_bag</span>
              </div>
              <p className="text-[11px] font-black uppercase tracking-[0.22em] text-emerald-700">Almost there</p>
              <h2 className="mt-2 text-xl font-extrabold text-slate-900">Placing your order</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">Confirming your items and preparing your delivery details.</p>
              <div aria-hidden="true" className="order-progress-steps mt-6 flex items-center justify-center gap-2">
                <span /><span /><span />
              </div>
              <p className="sr-only">Please wait while we securely place your order.</p>
            </section>
          </div>
        )}

        {placedOrderId && orderAnimationStage === "celebration" && (
          <div
            data-testid="order-placed-celebration"
            className="order-placed-celebration fixed inset-0 z-[120] flex min-h-[100svh] w-screen items-center justify-center overflow-hidden px-5 py-10"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-success-title"
          >
            <div aria-hidden="true" className="order-celebration-glow order-celebration-glow-one" />
            <div aria-hidden="true" className="order-celebration-glow order-celebration-glow-two" />
            <div aria-hidden="true" className="order-celebration-halo" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              {[
                { color: "#f59e0b", tx: "-180px", ty: "-220px", rot: "210deg", delay: "0s", w: "10px", h: "16px" },
                { color: "#10b981", tx: "170px", ty: "-240px", rot: "-190deg", delay: "0.05s", w: "12px", h: "8px" },
                { color: "#ec4899", tx: "-240px", ty: "-110px", rot: "310deg", delay: "0.08s", w: "9px", h: "15px" },
                { color: "#3b82f6", tx: "230px", ty: "-130px", rot: "-260deg", delay: "0.04s", w: "11px", h: "14px" },
                { color: "#8b5cf6", tx: "-120px", ty: "-280px", rot: "160deg", delay: "0.1s", w: "10px", h: "14px" },
                { color: "#ef4444", tx: "110px", ty: "-270px", rot: "-140deg", delay: "0.06s", w: "12px", h: "10px" },
                { color: "#14b8a6", tx: "-260px", ty: "20px", rot: "250deg", delay: "0.12s", w: "10px", h: "16px" },
                { color: "#f97316", tx: "260px", ty: "10px", rot: "-220deg", delay: "0.09s", w: "11px", h: "9px" },
                { color: "#eab308", tx: "-170px", ty: "140px", rot: "185deg", delay: "0.07s", w: "9px", h: "14px" },
                { color: "#06b6d4", tx: "180px", ty: "150px", rot: "-205deg", delay: "0.11s", w: "12px", h: "10px" },
                { color: "#f43f5e", tx: "-60px", ty: "-260px", rot: "290deg", delay: "0.03s", w: "10px", h: "15px" },
                { color: "#22c55e", tx: "65px", ty: "-250px", rot: "-300deg", delay: "0.14s", w: "11px", h: "11px" },
                { color: "#a855f7", tx: "-210px", ty: "-180px", rot: "240deg", delay: "0.16s", w: "8px", h: "14px" },
                { color: "#fb923c", tx: "215px", ty: "-185px", rot: "-245deg", delay: "0.13s", w: "10px", h: "13px" },
                { color: "#38bdf8", tx: "-145px", ty: "-150px", rot: "175deg", delay: "0.18s", w: "12px", h: "8px" },
                { color: "#fbbf24", tx: "140px", ty: "-160px", rot: "-165deg", delay: "0.15s", w: "9px", h: "15px" },
                { color: "#4ade80", tx: "-285px", ty: "-45px", rot: "275deg", delay: "0.2s", w: "11px", h: "9px" },
                { color: "#e879f9", tx: "285px", ty: "-50px", rot: "-280deg", delay: "0.19s", w: "10px", h: "14px" },
              ].map((piece, idx) => (
                <span
                  key={idx}
                  className="order-confetti-piece"
                  style={
                    {
                      backgroundColor: piece.color,
                      width: piece.w,
                      height: piece.h,
                      "--tx": piece.tx,
                      "--ty": piece.ty,
                      "--rot": piece.rot,
                      "--confetti-delay": piece.delay,
                      "--confetti-duration": "2.4s",
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>

            <section className="order-celebration-content relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center text-center">
              <div className="order-celebration-check mb-8 flex h-36 w-36 items-center justify-center rounded-full">
                <svg className="order-celebration-check-ring absolute inset-0 h-full w-full" viewBox="0 0 144 144" aria-hidden="true">
                  <circle cx="72" cy="72" r="64" />
                </svg>
                <svg className="order-celebration-checkmark relative z-10 h-20 w-20" viewBox="0 0 80 80" fill="none" aria-hidden="true">
                  <path d="M17 41.5 33 57l31-34" />
                </svg>
              </div>
              <p className="order-celebration-eyebrow">Sriman Smart Store</p>
              <h2 id="order-success-title" className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
                Order placed successfully!
              </h2>
              <p className="mt-4 text-base text-emerald-50/85 sm:text-lg">
                Your order <span className="font-bold text-white">#{placedOrderId}</span> is confirmed and on its way to our team.
              </p>

              {placedOrderEarnedCoins > 0 && (
                <div
                  data-testid="order-earned-coins-banner"
                  className="order-celebration-coins mt-7 w-full max-w-md rounded-2xl p-4 text-center"
                >
                  <div className="flex items-center justify-center gap-1.5 text-amber-100">
                    <span className="material-symbols-outlined text-[20px] text-amber-300">
                      monetization_on
                    </span>
                    <span className="font-headline-sm text-sm font-black sm:text-base">
                      You have earned {placedOrderEarnedCoins.toLocaleString("en-IN")} Smart Coins!
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-amber-100/70">
                    Added to your Vault · becomes redeemable once your order is delivered.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => navigate({ to: "/orders", search: { placed: placedOrderId } as any })}
                className="order-celebration-cta mt-9 inline-flex min-h-14 min-w-60 items-center justify-center gap-2 rounded-full px-8 py-4 text-base font-extrabold transition hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white cursor-pointer"
              >
                View my order
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">arrow_forward</span>
              </button>
              <p className="mt-5 text-xs font-medium tracking-wide text-emerald-100/60">Thank you for shopping with us</p>
            </section>
          </div>
        )}

        {/* Reusable Phone Verification Modal */}
        <PhoneVerificationModal
          isOpen={showPhoneVerificationModal}
          onClose={() => setShowPhoneVerificationModal(false)}
          purpose={user?.phoneVerified ? "delivery" : "account"}
          onSuccess={(verifiedPhone) => {
            setContextRecipientPhone?.(verifiedPhone);
            if (user?.phoneVerified) {
              setVerifiedOrderDeliveryPhone({
                verifiedPhone,
              });
              toast.success(`Delivery contact ${verifiedPhone} verified for this order!`);
            } else {
              toast.success(`Mobile number ${verifiedPhone} verified! You can now proceed.`);
            }
          }}
          initialPhone={rawTargetDeliveryPhone}
          title={user?.phoneVerified ? "Verify Delivery Phone Number" : "Verify Mobile Number"}
          subtitle={
            user?.phoneVerified
              ? "Your delivery address uses a different number. Verify it with the OTP sent to that phone (for this order only)."
              : "Verify your mobile number with OTP to continue checkout and receive delivery updates."
          }
        />
      </main>

      <StoreFooter />
      <BottomNav />
    </div>
  );
}
