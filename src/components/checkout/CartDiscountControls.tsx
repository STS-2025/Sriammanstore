import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useCart } from "../../context/CartContext";
import { DEFAULT_PROMO_COUPONS } from "../../services/promoService";
import { useTransientFlag } from "../../hooks/useTransientAction";

interface CartDiscountControlsProps {
  className?: string;
  accordionOnMobile?: boolean;
  /** Optional custom render order / layout helpers when embedded in Step 3. */
  defaultOpen?: boolean;
}

export function CartDiscountControls({
  className = "",
  accordionOnMobile = false,
  defaultOpen = true,
}: CartDiscountControlsProps) {
  const {
    appliedCoupon,
    couponDiscount,
    applyCoupon,
    removeCoupon,
    redeemCoins,
    coinsToRedeem,
    coinsAvailable,
    vaultCoins = 0,
    checkoutSettings,
    coinValueInRupees,
    setRedeemCoins,
  } = useCart();
  const [couponCode, setCouponCode] = useState("");
  const [isCouponChecking, setIsCouponChecking] = useState(false);
  const [couponOpen, setCouponOpen] = useState(defaultOpen);
  const [coinsOpen, setCoinsOpen] = useState(defaultOpen);
  const [showCouponDropdown, setShowCouponDropdown] = useState(false);
  const [couponJustApplied, triggerCouponJustApplied] = useTransientFlag(1200);
  const [coinJustRedeemed, triggerCoinJustRedeemed] = useTransientFlag(1000);

  const applySelectedCouponCode = async (targetCode: string) => {
    const cleanCode = targetCode.trim();
    if (!cleanCode) {
      toast.error("Please enter a coupon code");
      return;
    }

    setIsCouponChecking(true);
    try {
      const result = await applyCoupon(cleanCode);
      if (result.success) {
        toast.success(result.message);
        setCouponCode("");
        setShowCouponDropdown(false);
        triggerCouponJustApplied();
      } else {
        toast.error(result.message);
      }
    } finally {
      setIsCouponChecking(false);
    }
  };

  const handleApplyCoupon = async (event: FormEvent) => {
    event.preventDefault();
    await applySelectedCouponCode(couponCode);
  };

  const handleRemoveCoupon = () => {
    removeCoupon();
    setCouponCode("");
    toast.info("Coupon removed");
  };

  return (
    <div className={`space-y-3 mb-3 sm:space-y-4 ${className}`}>
      {/* 1. Apply Coupon Dropdown Card */}
      <div
        data-testid="payment-apply-coupon-card"
        className="bg-surface-container-lowest border border-outline-variant/15 rounded-3xl p-2 sm:p-5 shadow-sm"
      >
        <button
          type="button"
          data-testid="apply-coupon-card-toggle"
          aria-expanded={couponOpen}
          onClick={() => setCouponOpen((open) => !open)}
          className="flex w-full items-center justify-between gap-2 rounded-2xl px-2 py-1.5 text-left transition-colors hover:bg-surface-container-low/50 cursor-pointer"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[20px]">sell</span>
            <span className="font-headline-sm text-sm font-extrabold text-on-surface">
              Apply Coupon
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {appliedCoupon ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800">
                {appliedCoupon.code} (-₹{couponDiscount})
              </span>
            ) : (
              <span className="text-[11px] font-bold text-secondary">
                {DEFAULT_PROMO_COUPONS.length} Offers
              </span>
            )}
            <span
              className={`material-symbols-outlined text-[20px] text-outline transition-transform duration-200 ${
                couponOpen ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            >
              expand_more
            </span>
          </span>
        </button>

        {couponOpen && (
          <div className="mt-2 border-t border-outline-variant/15 pt-3 sm:mt-3 sm:pt-4">
          <form onSubmit={handleApplyCoupon} className="flex gap-2 mb-3">
            <input
              type="text"
              value={couponCode}
              onChange={(event) => setCouponCode(event.target.value)}
              placeholder="Enter a promo code"
              className="flex-1 px-4 py-2.5 rounded-xl bg-surface-container-low text-xs font-bold text-on-surface uppercase placeholder:normal-case placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-primary/40 border border-outline-variant/15"
            />
            <button
              type="submit"
              disabled={isCouponChecking}
              className="px-5 py-2.5 rounded-xl bg-primary text-white font-headline-sm text-xs font-bold hover:bg-primary-container transition-colors shadow-sm cursor-pointer disabled:opacity-60"
            >
              Apply
            </button>
          </form>

          {/* Default Available Coupons Dropdown */}
          <div className="mb-1">
            <button
              type="button"
              data-testid="coupon-dropdown-toggle"
              aria-expanded={showCouponDropdown}
              onClick={() => setShowCouponDropdown((open) => !open)}
              className="flex w-full items-center justify-between rounded-xl border border-outline-variant/25 bg-surface-container-low/50 px-3.5 py-2.5 text-left text-xs font-bold text-on-surface transition-colors hover:border-primary/40 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[16px]">
                  confirmation_number
                </span>
                <span>Available Coupons &amp; Discount Details ({DEFAULT_PROMO_COUPONS.length})</span>
              </span>
              <span
                className={`material-symbols-outlined text-[18px] text-outline transition-transform ${
                  showCouponDropdown ? "rotate-180" : ""
                }`}
              >
                expand_more
              </span>
            </button>

            {showCouponDropdown && (
              <div
                data-testid="coupon-dropdown-list"
                className="mt-2 divide-y divide-outline-variant/15 overflow-hidden rounded-2xl border border-outline-variant/20 bg-white shadow-sm"
              >
                {DEFAULT_PROMO_COUPONS.map((coupon) => {
                  const isApplied = appliedCoupon?.code === coupon.code;
                  return (
                    <div
                      key={coupon.code}
                      className={`flex items-center justify-between gap-3 p-3 transition-colors ${
                        isApplied ? "bg-primary/5" : "hover:bg-surface-container-low/40"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md border border-dashed border-primary/50 bg-primary/10 px-2 py-0.5 text-[11px] font-black tracking-wide text-primary">
                            {coupon.code}
                          </span>
                          <span className="text-xs font-extrabold text-on-surface">
                            {coupon.title}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-on-surface-variant">
                          {coupon.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isCouponChecking || isApplied}
                        onClick={() => void applySelectedCouponCode(coupon.code)}
                        className={`shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-extrabold transition-colors cursor-pointer ${
                          isApplied
                            ? "bg-emerald-100 text-emerald-800 cursor-default"
                            : "bg-primary/10 text-primary hover:bg-primary hover:text-white"
                        }`}
                      >
                        {isApplied ? "Applied" : "Apply"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {appliedCoupon && (
            <div
              data-testid="applied-coupon-banner"
              className={`rounded-2xl p-3 flex items-center justify-between gap-2 border transition-colors ${
                couponJustApplied
                  ? "action-pop-sparkle bg-emerald-50 border-emerald-400/60 shadow-sm"
                  : "bg-primary/10 border-primary/20"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[18px]">
                  check_circle
                </span>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-headline-sm text-xs font-black text-primary">
                      {appliedCoupon.code}
                    </span>
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-primary text-white">
                      APPLIED
                    </span>
                  </div>
                  <p className="text-[11px] text-primary/90 font-medium">
                    Promo discount: ₹{couponDiscount}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRemoveCoupon}
                className="text-xs font-bold text-error hover:underline shrink-0 cursor-pointer"
              >
                Remove
              </button>
            </div>
          )}
          </div>
        )}
      </div>

      {/* 2. Use Smart Coins Dropdown Card (Redeemable vs Vault separated) */}
      <div
        data-testid="payment-smart-coins-card"
        className="bg-surface-container-lowest border border-outline-variant/15 rounded-3xl p-2 sm:p-5 shadow-sm"
      >
        <button
          type="button"
          data-testid="smart-coins-card-toggle"
          aria-expanded={coinsOpen}
          onClick={() => setCoinsOpen((open) => !open)}
          className="flex w-full items-center justify-between gap-2 rounded-2xl px-2 py-1.5 text-left transition-colors hover:bg-surface-container-low/50 cursor-pointer"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="material-symbols-outlined text-secondary text-[20px]">
              monetization_on
            </span>
            <span className="font-headline-sm text-sm font-extrabold text-on-surface">
              Use Smart Coins
            </span>
          </span>
          <span className="flex shrink-0 items-center justify-end gap-1.5">
            {redeemCoins && coinsToRedeem > 0 && (
              <span className="rounded-full bg-secondary/15 px-2 py-0.5 text-[10px] font-black text-secondary">
                Applied
              </span>
            )}
            <span
              className={`material-symbols-outlined text-[20px] text-outline transition-transform duration-200 ${
                coinsOpen ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            >
              expand_more
            </span>
          </span>
        </button>

        {coinsOpen && (
          <div className="mt-2 border-t border-outline-variant/15 pt-3 sm:mt-3 sm:pt-4">
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <span
                data-testid="redeemable-coins-badge"
                className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-black text-emerald-800"
              >
                {coinsAvailable} Redeemable
              </span>
              {vaultCoins > 0 && (
                <span
                  data-testid="vault-coins-badge"
                  className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-black text-amber-800"
                >
                  <span className="material-symbols-outlined text-[12px]">lock</span>
                  {vaultCoins} in Vault
                </span>
              )}
            </div>
          {/* <div className="mb-3 grid grid-cols-2 gap-2 rounded-2xl border border-outline-variant/15 bg-surface-container-low/40 p-2.5 text-[11px]">
            <div>
              <span className="block font-semibold text-on-surface-variant">
                Redeemable Coins
              </span>
              <span className="font-extrabold text-emerald-700">
                {coinsAvailable} Coins
              </span>
            </div>
            <div>
              <span className="block font-semibold text-on-surface-variant">
                Coins in Vault
              </span>
              <span className="font-extrabold text-amber-700">
                {vaultCoins} Coins
              </span>
            </div>
          </div>

          <p className="text-[11px] text-on-surface-variant mb-3 leading-relaxed">
            Coins earned on pending orders stay in your Vault and become redeemable only after delivery. Minimum {checkoutSettings.minCoinsToRedeem} redeemable coins required, up to {checkoutSettings.maxCoinRedemptionPercent}% of subtotal.
          </p> */}

          <div
            onClick={() => {
              if (coinsToRedeem > 0) {
                const nextChecked = !redeemCoins;
                setRedeemCoins(nextChecked);
                if (nextChecked) triggerCoinJustRedeemed();
              } else {
                toast.info(
                  `You need at least ${checkoutSettings.minCoinsToRedeem} redeemable Smart Coins to redeem.`
                );
              }
            }}
            className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
              coinJustRedeemed && redeemCoins ? "action-coin-shimmer " : ""
            }${
              redeemCoins
                ? "border-secondary bg-secondary/10 shadow-sm"
                : "border-outline-variant/20 hover:border-secondary/40 bg-surface-container-low/40"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={redeemCoins}
                onChange={(event) => {
                  const nextChecked = event.target.checked;
                  setRedeemCoins(nextChecked);
                  if (nextChecked) triggerCoinJustRedeemed();
                }}
                onClick={(event) => event.stopPropagation()}
                disabled={coinsToRedeem <= 0}
                className="accent-secondary cursor-pointer"
              />
              <div>
                <span className="font-headline-sm text-xs font-bold text-on-surface block">
                  Redeem {coinsToRedeem} Coins
                </span>
                <span className="text-[10px] text-on-surface-variant font-medium">
                  Instant ₹
                  {(coinsToRedeem * coinValueInRupees)
                    .toFixed(2)
                    .replace(/\.00$/, "")}{" "}
                  direct checkout discount
                </span>
              </div>
            </div>
            <span
              className={`material-symbols-outlined text-secondary text-[20px] ${
                coinJustRedeemed && redeemCoins ? "action-coin-flip" : ""
              }`}
            >
              military_tech
            </span>
          </div>
          </div>
        )}
      </div>
    </div>
  );
}
