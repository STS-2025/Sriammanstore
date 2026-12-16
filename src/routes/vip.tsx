import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Clock3,
  Coins,
  Crown,
  PackageCheck,
  RefreshCw,
  Tag,
  Truck,
} from "lucide-react";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { StoreHeader } from "../components/layout/StoreHeader";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
import { useAuth } from "../context/AuthContext";
import { coinService } from "../services/coinService";
import { orderService } from "../services/orderService";
import { settingsService } from "../services/settingsService";
import type { Order } from "../types";

export const Route = createFileRoute("/vip")({
  head: () => ({
    meta: [
      { title: "VIP Benefits — Sriman Smart Store" },
      {
        name: "description",
        content:
          "See your Sriman VIP status, rolling 30-day qualification progress, exclusive prices, express delivery, and Smart Coins benefits.",
      },
    ],
  }),
  component: VipPage,
});

export function VipPage() {
  const { user, isLoading: authLoading, isResolvingIdentity } = useAuth();
  const userId = user?.id;
  const legacySassId = user?.legacySassId;
  const [orders, setOrders] = useState<Order[]>([]);
  const [threshold, setThreshold] = useState(5000);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadVipData = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);

    const [ordersResult, storeInfoResult] = await Promise.allSettled([
      orderService.getOrders(userId, legacySassId),
      settingsService.getStoreInfo(),
    ]);

    if (ordersResult.status === "fulfilled") {
      setOrders(ordersResult.value || []);
    } else {
      setOrders([]);
      setError("We couldn't verify your recent delivered orders. Please try again.");
      console.error("Failed to load orders for VIP status:", ordersResult.reason);
    }

    if (storeInfoResult.status === "fulfilled") {
      setThreshold(storeInfoResult.value?.vipSpendingThreshold || 5000);
    } else {
      setThreshold(5000);
    }

    setLoading(false);
  }, [userId, legacySassId]);

  useEffect(() => {
    if (authLoading || isResolvingIdentity) return;
    if (!userId) {
      setLoading(false);
      return;
    }
    void loadVipData();
  }, [authLoading, isResolvingIdentity, loadVipData, userId]);

  const vipStats = useMemo(
    () => coinService.calculateVIPStatus(orders, threshold),
    [orders, threshold],
  );

  return (
    <div className="min-h-screen bg-surface font-body-md text-on-surface antialiased">
      {(loading || ((authLoading || isResolvingIdentity) && !user)) && (
        <StoreLoadingScreen routePath="/vip" label="Checking your VIP benefits…" />
      )}
      <StoreHeader />

      <main className="min-h-[calc(100dvh-5rem)] bg-surface px-3.5 pb-16 pt-20 sm:px-margin-desktop sm:pb-20 sm:pt-28">
        <div className="mx-auto max-w-[1120px]">
          {!user && !authLoading && !isResolvingIdentity ? (
            <section className="mx-auto max-w-xl rounded-3xl border border-outline-variant/20 bg-surface-container-lowest p-8 text-center shadow-sm sm:p-12">
              <div className="vip-icon-tile mx-auto mb-4 h-16 w-16 rounded-2xl bg-amber-100 text-amber-700">
                <Crown className="h-8 w-8" strokeWidth={1.8} aria-hidden="true" />
              </div>
              <h1 className="font-headline-lg text-2xl font-extrabold">Your VIP benefits</h1>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-on-surface-variant">
                Sign in to see your rolling spend, VIP qualification progress, and member benefits.
              </p>
              <Link
                to="/login"
                search={{ redirect: "/vip" } as any}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-white transition hover:bg-primary/90"
              >
                Sign in to continue
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </section>
          ) : (
            <>
              <nav className="mb-5 hidden items-center gap-2 text-xs text-on-surface-variant md:flex">
                <Link to="/" className="transition-colors hover:text-primary">Home</Link>
                <span aria-hidden="true">/</span>
                <Link to="/account" className="transition-colors hover:text-primary">My Account</Link>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-on-surface">VIP Benefits</span>
              </nav>

              <section className="relative mb-6 overflow-hidden rounded-3xl bg-[#102217] p-4 text-white shadow-xl sm:mb-8 sm:p-8 md:p-10">
                <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full bg-amber-400/10 blur-3xl" />
                <div className="relative grid gap-8 lg:grid-cols-[1.1fr_.9fr] lg:items-center">
                  <div>
                    <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-amber-300/20 bg-amber-300/10 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.16em] text-amber-300 sm:text-xs">
                      <Crown className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
                      Sriman VIP Prestige Club
                    </div>
                    <h1 className="max-w-xl font-headline-lg text-3xl font-black tracking-tight sm:text-4xl md:text-5xl">
                      More value in every basket.
                    </h1>
                    <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/70 sm:text-base">
                      Reach ₹{threshold.toLocaleString("en-IN")} in delivered orders during a rolling 30-day window to unlock member pricing and delivery perks.
                    </p>
                    <div className="mt-5 flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${vipStats.isVIP ? "bg-emerald-300/15 text-emerald-300" : "bg-white/10 text-white/80"}`}>
                        {vipStats.isVIP
                          ? <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                          : <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />}
                        {error ? "Status unavailable" : vipStats.isVIP ? "VIP member" : "Working toward VIP"}
                      </span>
                      {!error && vipStats.isVIP && (
                        <span className="text-xs text-white/60">Active within your rolling 30-day window</span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-white/[.06] p-4 sm:p-5">
                    {error ? (
                      <div className="py-2">
                        <p className="text-sm font-semibold text-white">Unable to check your VIP progress</p>
                        <p className="mt-1 text-xs leading-relaxed text-white/60">{error}</p>
                        <button
                          type="button"
                          onClick={() => void loadVipData()}
                          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-300 px-3 py-2 text-xs font-bold text-[#102217] transition hover:bg-amber-200"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          Try again
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="mb-3 flex items-end justify-between gap-3">
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/55">Delivered spend · last 30 days</p>
                            <p className="mt-1 font-headline-lg text-3xl font-black sm:text-4xl">₹{vipStats.rollingSpend.toLocaleString("en-IN")}</p>
                          </div>
                          <span className="pb-1 text-sm font-extrabold text-amber-300">{vipStats.percentage}%</span>
                        </div>
                        <div
                          className="h-3 overflow-hidden rounded-full bg-white/10"
                          role="progressbar"
                          aria-label="VIP qualification progress"
                          aria-valuemin={0}
                          aria-valuemax={threshold}
                          aria-valuenow={Math.min(vipStats.rollingSpend, threshold)}
                        >
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-200 transition-[width] duration-700"
                            style={{ width: `${vipStats.percentage}%` }}
                          />
                        </div>
                        <div className="mt-2 flex justify-between text-[10px] font-medium text-white/55 sm:text-xs">
                          <span>₹0</span>
                          <span>₹{threshold.toLocaleString("en-IN")} to qualify</span>
                        </div>
                        <p className="mt-4 text-xs leading-relaxed text-white/75">
                          {vipStats.isVIP
                            ? "You’ve unlocked VIP benefits. Keep enjoying them while your delivered spend stays above the threshold."
                            : `Spend ₹${Math.max(0, threshold - vipStats.rollingSpend).toLocaleString("en-IN")} more on delivered orders to qualify.`}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </section>

              <section className="mb-6 sm:mb-8">
                <div className="mb-4">
                  <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-primary">Member perks</p>
                  <h2 className="mt-1 font-headline-lg text-xl font-extrabold sm:text-2xl">VIP benefits that add up</h2>
                </div>
                <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
                  {[
                    { Icon: Truck, title: "Free express delivery", detail: "Enjoy 60-minute express delivery without express surge fees." },
                    { Icon: Tag, title: "Exclusive VIP prices", detail: "Get special member prices on eligible oils, ghee, and grocery staples." },
                    { Icon: Coins, title: "2× Smart Coins", detail: "Earn double Smart Coins on delivered orders while your VIP status is active." },
                    { Icon: PackageCheck, title: "Priority packing", detail: "Your orders receive priority express packing for a smoother delivery." },
                  ].map((benefit) => (
                    <article key={benefit.title} className="rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-3.5 shadow-sm sm:p-5">
                      <div className="flex gap-2">
                        <span className="vip-icon-tile h-10 w-10 rounded-xl bg-amber-100 text-amber-800">
                        <benefit.Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                      </span>
                        <h3 className="mt-3 font-headline-sm text-sm font-extrabold sm:mt-4">{benefit.title}</h3>
                      </div>
                      
                      <p className="mt-1.5 text-xs leading-relaxed text-on-surface-variant">{benefit.detail}</p>
                    </article>
                  ))}
                </div>
              </section>

              <section className="mb-6 grid gap-3 sm:mb-8 sm:gap-4 md:grid-cols-[1fr_1fr]">
                <article className="rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-5 sm:p-6">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                    <h2 className="font-headline-sm text-base font-extrabold">How qualification works</h2>
                  </div>
                  <ol className="mt-4 space-y-3 text-sm text-on-surface-variant">
                    <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-extrabold text-primary">1</span><span>Place orders for the groceries you need.</span></li>
                    <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-extrabold text-primary">2</span><span>Delivered orders count toward your rolling 30-day spend.</span></li>
                    <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-extrabold text-primary">3</span><span>Reach ₹{threshold.toLocaleString("en-IN")}; VIP benefits activate when you qualify.</span></li>
                  </ol>
                  <p className="mt-4 border-t border-outline-variant/15 pt-3 text-[11px] leading-relaxed text-on-surface-variant">
                    Spend is recalculated against delivered orders in the latest 30 calendar days. Orders outside that window no longer count toward qualification.
                  </p>
                </article>

                <article className="flex flex-col justify-between rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50 to-white p-5 sm:p-6">
                  <div className="flex gap-2">
                    <span className="vip-icon-tile h-10 w-10 rounded-xl bg-emerald-100 text-emerald-800">
                      <Tag className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <h2 className="mt-2 font-headline-sm text-base font-extrabold">See your member prices</h2>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-on-surface-variant">Browse the store to find eligible products with Sriman VIP pricing.</p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Link to="/shop" className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-white transition hover:bg-primary/90">
                      Shop now <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    <Link to="/rewards" className="inline-flex items-center gap-2 rounded-xl bg-surface-container px-4 py-2.5 text-xs font-bold text-on-surface transition hover:bg-surface-container-high">
                      View Smart Coins
                    </Link>
                  </div>
                </article>
              </section>

              <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-primary/10 bg-primary/5 p-4 sm:flex-row sm:items-center sm:p-5">
                <div>
                  <h2 className="font-headline-sm text-sm font-extrabold">Questions about VIP?</h2>
                  <p className="mt-1 text-xs text-on-surface-variant">Our customer care team is here to help.</p>
                </div>
                <Link to="/help" className="inline-flex items-center gap-1.5 rounded-xl border border-outline-variant/25 bg-surface-container-lowest px-4 py-2.5 text-xs font-bold text-primary transition hover:bg-white">
                  VIP guidelines & support <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </>
          )}
        </div>
      </main>

      <StoreFooter />
      <BottomNav />
    </div>
  );
}
