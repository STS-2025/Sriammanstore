/* eslint-disable prettier/prettier */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
import { ProductCard } from "../components/product/ProductCard";
import { SmartImage } from "../components/ui/SmartImage";
import { productService } from "../services/productService";
import type { Announcement, Banner, Product, Category } from "../types";
import { useLanguage } from "../context/LanguageContext";
import { useIsKeepAliveHosted } from "../context/KeepAliveRoutesContext";
import { VoiceSearchButton } from "../components/search/VoiceSearchButton";
import { SearchLeadingAction } from "../components/search/SearchLeadingAction";
import { useMobileScrolledPastTop } from "../hooks/useMobileScrollHide";
import {
  consumeProductReturnTarget,
  peekProductReturnTarget,
  registerRouteStateCapturer,
  saveProductReturnTarget,
  scrollToRestoredProduct,
  type ProductReturnTarget,
} from "../lib/productScrollRestoration";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Sriman Smart Store" },
      {
        name: "description",
        content:
          "Shop South Indian groceries, heritage grains, and everyday essentials from Sriman Smart Store.",
      },
    ],
  }),
  component: HomeRouteComponent,
});

function HomeRouteComponent() {
  const isHosted = useIsKeepAliveHosted();
  return isHosted ? null : <HomePage />;
}

const INITIAL_CATEGORY_COUNT = 10;
const BANNER_INTERVAL_MS = 6000;
const BANNER_DATA_REFRESH_MS = 15_000;

export interface HostedRouteProps {
  isActive?: boolean;
}

function resolveInitialHomeCache() {
  const cachedCategories = productService.getCachedHomepageCategoriesSnapshot?.() ?? null;
  const cachedProductsRaw = productService.getCachedProductsSnapshot?.({ sort: "popular" }) ?? null;
  const cachedProducts = cachedProductsRaw
    ? cachedProductsRaw.filter((product) => product.isActive && product.options.length > 0)
    : null;
  const cachedBanners = productService.getCachedBannersSnapshot?.() ?? null;
  const cachedAnnouncements = productService.getCachedAnnouncementsSnapshot?.() ?? null;
  return {
    cachedCategories,
    cachedProducts,
    cachedBanners,
    cachedAnnouncements,
    hasCoreData: Boolean(cachedCategories && cachedProducts),
  };
}

export function HomePage({ isActive = true }: HostedRouteProps = {}) {
  const { language, t } = useLanguage();
  const isMobileScrolledPastTop = useMobileScrolledPastTop();
  const navigate = useNavigate();
  const initialCache = useMemo(() => resolveInitialHomeCache(), []);
  const initialReturnTarget = useMemo(() => peekProductReturnTarget(), []);
  const pendingRestoreTargetRef = useRef<ProductReturnTarget | null>(initialReturnTarget);
  const restoredTargetRef = useRef<ProductReturnTarget | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isHomeSearchFocused, setIsHomeSearchFocused] = useState(false);
  const [isSearchResultsOpen, setIsSearchResultsOpen] = useState(false);
  const homeSearchContainerRef = useRef<HTMLDivElement>(null);
  const homeSearchInputRef = useRef<HTMLInputElement>(null);
  const [categories, setCategories] = useState<Category[]>(
    () => initialCache.cachedCategories ?? [],
  );
  const [products, setProducts] = useState<Product[]>(
    () => initialCache.cachedProducts ?? [],
  );
  const [banners, setBanners] = useState<Banner[]>(() => initialCache.cachedBanners ?? []);
  const [bannersLoading, setBannersLoading] = useState(!initialCache.cachedBanners);
  const [announcements, setAnnouncements] = useState<Announcement[]>(
    () => initialCache.cachedAnnouncements ?? [],
  );
  const [loading, setLoading] = useState(!initialCache.hasCoreData);
  const [error, setError] = useState(false);
  const [showAllCategories, setShowAllCategories] = useState(
    initialReturnTarget?.homeState?.showAllCategories ?? false,
  );
  const categoryScroller = useRef<HTMLDivElement>(null);
  const hasCoreDataRef = useRef(initialCache.hasCoreData);

  useEffect(() => {
    if (!isActive) return;
    const latestTarget = peekProductReturnTarget();
    if (latestTarget) {
      pendingRestoreTargetRef.current = latestTarget;
      if (latestTarget.homeState) {
        setShowAllCategories(latestTarget.homeState.showAllCategories);
      }
    }
  }, [isActive]);

  useEffect(() => {
    if (!isActive) return;
    return registerRouteStateCapturer("/", () => ({
      homeState: { showAllCategories },
    }));
  }, [isActive, showAllCategories]);

  useEffect(() => {
    if (!isActive || loading) return;
    const target = pendingRestoreTargetRef.current;
    if (!target) return;

    let outerFrameId = 0;
    let innerFrameId = 0;
    outerFrameId = window.requestAnimationFrame(() => {
      innerFrameId = window.requestAnimationFrame(() => {
        const activeTarget = pendingRestoreTargetRef.current;
        if (!activeTarget) return;
        pendingRestoreTargetRef.current = null;
        consumeProductReturnTarget();
        restoredTargetRef.current = activeTarget;
        scrollToRestoredProduct(activeTarget, { behavior: "smooth" });
      });
    });

    return () => {
      window.cancelAnimationFrame(outerFrameId);
      window.cancelAnimationFrame(innerFrameId);
    };
  }, [loading, products.length]);

  useEffect(() => {
    if (loading || bannersLoading || banners.length > 0) return;
    const target = restoredTargetRef.current;
    if (!target) return;
    restoredTargetRef.current = null;
    const frameId = window.requestAnimationFrame(() => {
      scrollToRestoredProduct(target, { behavior: "auto" });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [loading, bannersLoading, banners.length]);
  const lastHomeRefreshAtRef = useRef(0);
  const homeRefreshingRef = useRef(false);

  const loadHomeData = useCallback(async (forceRefresh = false) => {
    if (homeRefreshingRef.current) return;
    homeRefreshingRef.current = true;
    try {
      const [categoryResult, productResult, announcementResult] = await Promise.all([
        productService.getHomepageCategories(),
        productService.getProducts(
          forceRefresh ? { sort: "popular", forceRefresh: true } : { sort: "popular" },
        ),
        productService.getAnnouncements().catch(() => [] as Announcement[]),
      ]);
      lastHomeRefreshAtRef.current = Date.now();
      setCategories(categoryResult || []);
      setProducts(
        (productResult || [])
          .map((item) => productService.getCachedProductByIdSnapshot?.(item.id) ?? item)
          .filter((product) => product.isActive && product.options.length > 0),
      );
      setAnnouncements(announcementResult || []);
      hasCoreDataRef.current = true;
    } catch (loadError) {
      console.error("Failed to load home page data:", loadError);
      if (!hasCoreDataRef.current) setError(true);
    } finally {
      homeRefreshingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isActive) return;
    const isStale = Date.now() - lastHomeRefreshAtRef.current >= 15_000;
    const shouldForceRefresh = initialCache.hasCoreData || (lastHomeRefreshAtRef.current > 0 && isStale);
    if (lastHomeRefreshAtRef.current === 0 || isStale) {
      void loadHomeData(shouldForceRefresh);
    }
  }, [isActive, initialCache.hasCoreData, loadHomeData]);

  useEffect(() => {
    if (!isActive || typeof window === "undefined") return;
    const refreshIfStale = () => {
      if (document.visibilityState === "hidden") return;
      if (Date.now() - lastHomeRefreshAtRef.current >= 15_000) {
        void loadHomeData(true);
      }
    };
    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => {
      window.removeEventListener("focus", refreshIfStale);
      document.removeEventListener("visibilitychange", refreshIfStale);
    };
  }, [isActive, loadHomeData]);

  useEffect(() => {
    return productService.subscribeCatalogUpdates?.((event) => {
      if (event.type === "catalog-refreshed") {
        const sortedPopular =
          productService.getCachedProductsSnapshot?.({ sort: "popular" }) ?? event.products;
        setProducts(
          sortedPopular.filter((product) => product.isActive && product.options.length > 0),
        );
        return;
      }
      if (event.type === "product-updated") {
        setProducts((prev) =>
          prev
            .map((product) => (product.id === event.product.id ? event.product : product))
            .filter((product) => product.isActive && product.options.length > 0),
        );
        return;
      }
      setProducts((prev) => prev.filter((product) => product.id !== event.productId));
    });
  }, []);

  useEffect(() => {
    if (!isActive) return;
    let cancelled = false;
    const refreshBanners = async (forceRefresh = false) => {
      try {
        const latestBanners = await productService.getBanners({ forceRefresh });
        if (!cancelled) {
          setBanners((latestBanners || []).filter((banner) => Boolean(banner.imageUrl)));
        }
      } catch (refreshError) {
        console.error("Failed to refresh homepage banners:", refreshError);
      } finally {
        if (!cancelled) setBannersLoading(false);
      }
    };

    void refreshBanners(false);
    const timer = window.setInterval(() => void refreshBanners(true), BANNER_DATA_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isActive]);

  const productsByCategory = useMemo(() => {
    const bySlug = new Map<string, Product[]>();
    for (const product of products) {
      const group = bySlug.get(product.categorySlug) || [];
      if (!group.some((item) => item.id === product.id)) group.push(product);
      bySlug.set(product.categorySlug, group);
    }
    return bySlug;
  }, [products]);

  const visibleCategories = showAllCategories
    ? categories
    : categories.slice(0, INITIAL_CATEGORY_COUNT);
  const matchingProducts = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!query) return [];

    return products
      .filter((product) => {
        if (!product.isActive) return false;
        const searchableText = [
          product.name,
          product.tamilName,
          product.brand,
          product.category,
          ...product.tags,
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase();
        return searchableText.includes(query);
      })
      .slice(0, 6);
  }, [products, searchQuery]);

  const handleSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    setIsSearchResultsOpen(false);
    homeSearchInputRef.current?.blur();
    navigate({ to: "/shop", search: { q: query } as any });
  };

  useEffect(() => {
    if (!isSearchResultsOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        homeSearchContainerRef.current &&
        !homeSearchContainerRef.current.contains(event.target as Node)
      ) {
        setIsSearchResultsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isSearchResultsOpen]);

  return (
    <div className="min-h-screen bg-surface font-body-md text-on-surface antialiased">
      {(loading || bannersLoading) && (
        <StoreLoadingScreen
          label={loading ? "Loading your store…" : "Getting the latest offers…"}
        />
      )}
      <StoreHeader isHomePage />
      <main className="home-page-main min-h-[calc(100vh-80px)] w-full overflow-hidden bg-surface pt-20">
        <div className="w-full pb-0 md:pb-10">
          {(!isMobileScrolledPastTop || isHomeSearchFocused || isSearchResultsOpen) && (
          <div className="emerald-editorial-hero-band relative z-30 px-3.5 pb-3 pt-2.5 lg:hidden">
            <div ref={homeSearchContainerRef} className="relative">
              <form
                onSubmit={handleSearch}
                className="flex items-center gap-1.5 rounded-full bg-white py-1 pl-3.5 pr-1 shadow-[0_8px_22px_rgba(0,42,27,0.22)] ring-1 ring-white/80 focus-within:ring-2 focus-within:ring-emerald-200"
              >
                <SearchLeadingAction
                  isActive={isHomeSearchFocused || Boolean(searchQuery)}
                  onFocusInput={() => homeSearchInputRef.current?.focus()}
                  onClear={() => {
                    if (searchQuery) {
                      setSearchQuery("");
                      setIsSearchResultsOpen(false);
                      homeSearchInputRef.current?.focus();
                    } else {
                      setIsSearchResultsOpen(false);
                      homeSearchInputRef.current?.blur();
                    }
                  }}
                />
                <input
                  ref={homeSearchInputRef}
                  id="home-product-search-input"
                  type="search"
                  value={searchQuery}
                  onFocus={() => {
                    setIsHomeSearchFocused(true);
                    if (searchQuery.trim()) setIsSearchResultsOpen(true);
                  }}
                  onBlur={() => setIsHomeSearchFocused(false)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setIsSearchResultsOpen(false);
                      homeSearchInputRef.current?.blur();
                    }
                  }}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setSearchQuery(nextValue);
                    setIsSearchResultsOpen(Boolean(nextValue.trim()));
                  }}
                  placeholder="Search products..."
                  aria-label="Search products"
                  aria-controls="home-product-search-results"
                  aria-expanded={Boolean(isSearchResultsOpen && searchQuery.trim())}
                  className="min-w-0 flex-1 bg-transparent px-1 py-1 text-sm text-on-surface placeholder:text-outline focus:outline-none"
                />
                <VoiceSearchButton
                  language={language}
                  onTranscript={(transcript) => {
                    setSearchQuery(transcript);
                    setIsSearchResultsOpen(Boolean(transcript.trim()));
                  }}
                />
                <button
                  type="submit"
                  aria-label="Submit search"
                  disabled={!searchQuery.trim()}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#066939] text-white shadow-xs transition-colors hover:bg-[#05522d] cursor-pointer disabled:cursor-not-allowed disabled:opacity-75"
                >
                  <span className="material-symbols-outlined text-[19px]">search</span>
                </button>
              </form>
            {isSearchResultsOpen && searchQuery.trim() && (
              <div
                id="home-product-search-results"
                role="listbox"
                aria-label="Matching products"
                className="absolute left-0 right-0 top-full z-50 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-outline-variant/30 bg-surface-container-lowest p-1 shadow-xl"
              >
                {matchingProducts.map((product) => (
                    <Link
                      key={product.id}
                      to="/product"
                      search={{ id: product.id } as any}
                      onClick={() => {
                        setIsSearchResultsOpen(false);
                        saveProductReturnTarget(product.id);
                      }}
                      role="option"
                      aria-selected="false"
                      className="flex items-center gap-3 rounded-xl p-2 text-left hover:bg-surface-container-low"
                    >
                      {product.imageUrl ? (
                        <SmartImage
                          src={product.imageUrl}
                          alt=""
                          wrapperClassName="h-12 w-12 shrink-0 rounded-lg bg-surface-container-low"
                          className="h-12 w-12 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="material-symbols-outlined flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-surface-container-low text-on-surface-variant">
                          image
                        </span>
                      )}
                      <span className="min-w-0 truncate text-sm font-semibold text-on-surface">
                        {t(product.name, product.tamilName)}
                      </span>
                    </Link>
                  ))}
                {matchingProducts.length === 0 && (
                  <p className="px-3 py-3 text-center text-sm text-on-surface-variant">
                    {loading ? "Loading products..." : "No results found."}
                  </p>
                )}
                <Link
                  to="/help"
                  search={{ tab: "request", product: searchQuery.trim() } as any}
                  className="flex items-center justify-between gap-3 rounded-xl border-t border-outline-variant/15 px-3 py-3 text-sm font-semibold text-primary hover:bg-surface-container-low"
                >
                  <span>Request a product</span>
                  <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                </Link>
              </div>
            )}
            </div>
          </div>
          )}
          <OffersScroller announcements={announcements} />
          <PromotionalBannerCarousel banners={banners} loading={bannersLoading} />
          <div className="mx-auto mt-3 flex w-full max-w-[1440px] flex-col gap-4 px-4 sm:px-6 md:mt-6 md:gap-6 lg:mt-9 lg:gap-9 lg:px-8">
            <section
              aria-label="Store benefits"
              className="-mx-4 overflow-hidden px-4 sm:mx-0 sm:overflow-visible sm:px-0"
            >
              <div className="benefits-track flex w-max sm:w-full">
                <div className="benefits-group flex w-max gap-2 pr-2 sm:grid sm:w-full sm:grid-cols-4 sm:gap-3 sm:pr-0">
                  <Benefit
                    icon="local_shipping"
                    title="Free Standard Delivery"
                    detail="Zero packaging or surge fees"
                  />
                  <Benefit
                    icon="timer"
                    title="60 Min Express Window"
                    detail="Quick dispatch from our hub"
                  />
                  <Benefit
                    icon="verified_user"
                    title="Best Quality Assured"
                    detail="Doorstep inspection support"
                  />
                  <Benefit
                    icon="monetization_on"
                    title="Earn Smart Coins"
                    detail="Redeem against your basket"
                  />
                </div>
                <div aria-hidden="true" className="benefits-group flex w-max gap-2 pr-2 sm:hidden">
                  <Benefit
                    icon="local_shipping"
                    title="Free Standard Delivery"
                    detail="Zero packaging or surge fees"
                  />
                  <Benefit
                    icon="timer"
                    title="60 Min Express Window"
                    detail="Quick dispatch from our hub"
                  />
                  <Benefit
                    icon="verified_user"
                    title="Quality Assured"
                    detail="Doorstep inspection support"
                  />
                  <Benefit
                    icon="monetization_on"
                    title="Earn Smart Coins"
                    detail="Redeem against your basket"
                  />
                </div>
              </div>
            </section>

            {/* Category Section */}
            <section aria-labelledby="shop-categories-heading">
              <div className="mb-2 flex items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-primary hidden text-[500px]">
                    Curated Aisles
                  </p>
                  <h2
                    id="shop-categories-heading"
                    className="mt-1 text-xl font-extrabold text-on-surface sm:text-2xl"
                  >
                    Shop by Category
                  </h2>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {categories.length > INITIAL_CATEGORY_COUNT && (
                    <button
                      type="button"
                      onClick={() => setShowAllCategories((value) => !value)}
                      className="shrink-0 text-sm font-bold text-primary hover:underline"
                    >
                      {showAllCategories ? "Show less" : "See all"}
                    </button>
                  )}
                  {/* {categories.length > 4 && (
                <button
                  type="button"
                  onClick={() => categoryScroller.current?.scrollBy({ left: 240, behavior: "smooth" })}
                  aria-label="Scroll categories right"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-outline-variant/40 bg-surface-container-lowest text-on-surface hover:border-primary/40 hover:text-primary"
                >
                  <ChevronRight size={18} />
                </button>
              )} */}
                </div>
              </div>
              {loading ? (
                <div className="flex gap-4 overflow-hidden">
                  {Array.from({ length: 10 }, (_, index) => (
                    <div
                      key={index}
                      className="h-20 w-20 shrink-0 animate-pulse rounded-full bg-surface-container"
                    />
                  ))}
                </div>
              ) : categories.length === 0 ? (
                <p className="py-6 text-sm text-on-surface-variant">
                  {error
                    ? "Categories are temporarily unavailable."
                    : "No categories are available right now."}
                </p>
              ) : (
                <div
                  ref={categoryScroller}
                  aria-label="Browse product categories"
                  className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 scrollbar-none sm:-mx-6 sm:px-6 md:mx-0 md:grid md:grid-cols-5 md:gap-x-3 md:gap-y-5 md:overflow-visible md:px-0 md:pb-0 lg:mx-0 lg:grid-cols-8 lg:px-0 xl:grid-cols-10"
                  style={{ overscrollBehaviorX: "contain" }}
                >
                  {visibleCategories.map((category) => (
                    <CategoryTile
                      key={category.id || category.slug}
                      category={category}
                      label={t(category.name, category.tamilName)}
                    />
                  ))}
                </div>
              )}
            </section>

            <section
              aria-label="Shop products by category"
              className="flex flex-col gap-5 md:gap-7 lg:gap-10"
            >
              {loading ? (
                <div className="space-y-3">
                  <div className="h-7 w-56 animate-pulse rounded bg-surface-container" />
                  <div className="flex gap-3 overflow-hidden">
                    {Array.from({ length: 5 }, (_, index) => (
                      <div
                        key={index}
                        className="h-72 w-44 shrink-0 animate-pulse rounded-2xl bg-surface-container"
                      />
                    ))}
                  </div>
                </div>
              ) : error ? (
                <p role="status" className="py-8 text-center text-sm text-on-surface-variant">
                  Products are temporarily unavailable. Please try again shortly.
                </p>
              ) : (
                categories.map((category, sectionIndex) => {
                  const categoryProducts = productsByCategory.get(category.slug) || [];
                  if (!categoryProducts.length) return null;
                  return (
                    <ProductCategorySection
                      key={category.id || category.slug}
                      category={category}
                      products={categoryProducts}
                      title={t(category.name, category.tamilName)}
                      deferPaint={sectionIndex >= 2}
                    />
                  );
                })
              )}
            </section>

            <section className="rounded-3xl bg-gradient-to-r from-[#2a1700] via-[#452700] to-[#1a0f00] p-6 text-[#ffddb8] shadow-xl sm:p-10">
              <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
                <div className="max-w-2xl">
                  <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-[#fea619]/20 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#fea619]">
                    <span className="material-symbols-outlined text-base">workspace_premium</span>
                    Sriman VIP Club
                  </div>
                  <h2 className="mb-2 text-xl font-extrabold text-white sm:text-3xl">
                    Unlock Exclusive Member Pricing on Every Order
                  </h2>
                  <p className="text-sm leading-relaxed opacity-90">
                    Enjoy exclusive lower pricing, 2X Smart Coins, and priority
                    express packing.
                  </p>
                </div>
                <Link
                  to="/vip"
                  className="flex shrink-0 items-center gap-2 rounded-2xl bg-[#fea619] px-2 py-2 font-bold text-[#2a1700] shadow-lg transition hover:bg-[#ffb95f]"
                >
                  Explore VIP Benefits{" "}
                  <span className="material-symbols-outlined text-lg">arrow_forward</span>
                </Link>
              </div>
            </section>
          </div>
        </div>
      </main>
      <StoreFooter />
      <BottomNav />
    </div>
  );
}

function OffersScroller({ announcements }: { announcements: Announcement[] }) {
  if (announcements.length === 0) return null;
  const items = [...announcements, ...announcements];
  const primaryAnnouncement = announcements[0]!;
  return (
    <section
      aria-label="Store announcements"
      className="overflow-hidden bg-primary py-1.5 text-white"
      style={{
        backgroundColor: primaryAnnouncement.bgColor || undefined,
        color: primaryAnnouncement.textColor || undefined,
      }}
    >
      <Link to="/shop">
        <div className="announcement-track flex w-max items-center gap-8 px-3">
          {items.map((announcement, index) => (
            <span
              key={`${announcement.id}-${index}`}
              className="flex shrink-0 items-center gap-1.5 px-1 text-xs font-semibold sm:text-sm"
              style={{
                backgroundColor: announcement.bgColor || "transparent",
                color: announcement.textColor || "inherit",
              }}
            >
              <span
                className="material-symbols-outlined text-sm"
                style={{ color: announcement.textColor || "inherit" }}
              >
                sell
              </span>
              {announcement.text}
            </span>
          ))}
        </div>
      </Link>
    </section>
  );
}

function PromotionalBannerCarousel({ banners, loading }: { banners: Banner[]; loading: boolean }) {
  const { language } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(0);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const swipeGestureRef = useRef<{
    source: "touch" | "pointer";
    startX: number;
    startY: number;
    deltaX: number;
    lockedAxis: "x" | "y" | null;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);

  const safeActiveIndex = banners.length > 0 ? activeIndex % banners.length : 0;

  useEffect(() => {
    if (banners.length < 2 || isDragging) return;
    const timer = window.setInterval(
      () => setActiveIndex((current) => (current + 1) % banners.length),
      BANNER_INTERVAL_MS,
    );
    return () => window.clearInterval(timer);
  }, [banners.length, isDragging, safeActiveIndex]);

  const startSwipe = (source: "touch" | "pointer", x: number, y: number) => {
    if (banners.length < 2) return;
    swipeGestureRef.current = {
      source,
      startX: x,
      startY: y,
      deltaX: 0,
      lockedAxis: null,
    };
    setIsDragging(true);
    setDragOffsetX(0);
  };

  const moveSwipe = (source: "touch" | "pointer", x: number, y: number) => {
    const gesture = swipeGestureRef.current;
    if (!gesture || gesture.source !== source || banners.length < 2) return;

    const deltaX = x - gesture.startX;
    const deltaY = y - gesture.startY;

    if (!gesture.lockedAxis) {
      if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return;
      gesture.lockedAxis = Math.abs(deltaX) >= Math.abs(deltaY) ? "x" : "y";
    }

    if (gesture.lockedAxis === "y") {
      swipeGestureRef.current = null;
      setIsDragging(false);
      setDragOffsetX(0);
      return;
    }

    gesture.deltaX = deltaX;
    setDragOffsetX(deltaX);
  };

  const finishSwipe = (source: "touch" | "pointer", endX?: number, endY?: number) => {
    const gesture = swipeGestureRef.current;
    if (!gesture || gesture.source !== source) return;
    swipeGestureRef.current = null;
    setIsDragging(false);
    setDragOffsetX(0);

    if (banners.length < 2) return;

    const deltaX = endX !== undefined ? endX - gesture.startX : gesture.deltaX;
    const deltaY = endY !== undefined ? endY - gesture.startY : 0;
    const isHorizontalGesture =
      gesture.lockedAxis === "x" || Math.abs(deltaX) > Math.abs(deltaY);
    if (!isHorizontalGesture || Math.abs(deltaX) < 36) return;

    suppressClickUntilRef.current = Date.now() + 500;
    setActiveIndex((current) =>
      (current + (deltaX < 0 ? 1 : -1) + banners.length) % banners.length,
    );
  };

  const cancelSwipe = (source?: "touch" | "pointer") => {
    if (source && swipeGestureRef.current?.source !== source) return;
    swipeGestureRef.current = null;
    setIsDragging(false);
    setDragOffsetX(0);
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) {
      cancelSwipe("touch");
      return;
    }
    const touch = event.touches[0]!;
    startSwipe("touch", touch.clientX, touch.clientY);
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0]!;
    moveSwipe("touch", touch.clientX, touch.clientY);
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const touch = event.changedTouches[0];
    finishSwipe("touch", touch?.clientX, touch?.clientY);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    if (!event.isPrimary || event.button !== 0) return;
    startSwipe("pointer", event.clientX, event.clientY);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    moveSwipe("pointer", event.clientX, event.clientY);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    finishSwipe("pointer", event.clientX, event.clientY);
  };

  if (banners.length === 0) {
    if (!loading) return null;
    return (
      <section
        aria-label="Promotions loading"
        aria-busy="true"
        role="status"
        className="flex aspect-[1.7/1] min-h-[180px] max-h-[440px] w-full items-center justify-center bg-surface-container-low sm:aspect-[3.1/1]"
      >
        <span className="flex items-center gap-3 text-sm font-semibold text-on-surface-variant">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
          Loading banners…
        </span>
      </section>
    );
  }

  return (
    <section
      aria-label="Promotions"
      data-testid="home-banner-carousel"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => cancelSwipe("touch")}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => cancelSwipe("pointer")}
      className="relative w-full select-none touch-pan-y overflow-hidden bg-surface-container-lowest shadow-sm md:mx-auto md:max-w-[1440px] md:rounded-3xl md:shadow-md"
    >
      <div
        data-testid="home-banner-track"
        className={`flex w-full ${isDragging ? "transition-none" : "transition-transform duration-300 ease-out"}`}
        style={{
          transform: `translate3d(calc(-${safeActiveIndex * 100}% + ${dragOffsetX}px), 0, 0)`,
        }}
      >
        {banners.map((banner, index) => {
          const mobileImage = banner.mobileImageUrl;
          const categorySlug = banner.categorySlug;
          const title = banner.title
            ? language === "ta" && banner.tamilTitle
              ? banner.tamilTitle
              : banner.title
            : "";
          const subheading =
            language === "ta" && banner.tamilSubheading
              ? banner.tamilSubheading
              : banner.subheading || banner.subtitle;
          const description =
            language === "ta" && banner.tamilShortDescription
              ? banner.tamilShortDescription
              : banner.shortDescription;
          const textPosition = banner.textPosition?.toLowerCase();
          const verticalAlignment = banner.verticalAlignment?.toLowerCase();
          const textAlignment = banner.textAlignment?.toLowerCase();
          const horizontalAlignment =
            textPosition === "right" ? "flex-end" : textPosition === "center" ? "center" : "flex-start";
          const verticalJustification =
            verticalAlignment === "top"
              ? "flex-start"
              : verticalAlignment === "bottom"
                ? "flex-end"
                : "center";
          const alignment =
            textAlignment === "right" || textAlignment === "center" ? textAlignment : "left";
          const imageSrc = banner.desktopImageUrl || banner.imageUrl || "";
          const buttonText = banner.buttonText || "Shop Now";
          const configuredRedirect = banner.redirectUrl?.trim();
          const bannerHref =
            configuredRedirect === "/products"
              ? "/shop"
              : configuredRedirect ||
                (categorySlug ? `/shop?category=${encodeURIComponent(categorySlug)}` : "/shop");

          return (
            <a
              key={banner.id}
              href={bannerHref}
              draggable={false}
              aria-hidden={index !== safeActiveIndex}
              tabIndex={index === safeActiveIndex ? 0 : -1}
              onClick={(event) => {
                if (Date.now() < suppressClickUntilRef.current) {
                  event.preventDefault();
                  suppressClickUntilRef.current = 0;
                }
              }}
              aria-label={`View promotion: ${title || index + 1}`}
              className="relative block aspect-[1.7/1] max-h-[440px] min-h-[180px] w-full shrink-0 overflow-hidden sm:aspect-[3.1/1]"
              style={{ backgroundColor: banner.bannerBackgroundColor || "#f4f4f5" }}
            >
              {banner.videoUrl ? (
                <video
                  className="absolute inset-0 h-full w-full object-cover"
                  src={banner.videoUrl}
                  poster={imageSrc}
                  autoPlay
                  muted
                  loop
                  playsInline
                />
              ) : (
                <picture>
                  <source media="(max-width: 640px)" srcSet={mobileImage || imageSrc} />
                  <img
                    src={imageSrc}
                    alt={title || "Sriman Smart Store grocery collection"}
                    draggable={false}
                    className="h-full w-full object-cover"
                    decoding="async"
                    loading={index === 0 ? "eager" : "lazy"}
                    fetchPriority={index === 0 ? "high" : "auto"}
                  />
                </picture>
              )}
              {banner.imageOverlayEnabled && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0"
                  style={{
                    backgroundColor: banner.customOverlayColor || banner.overlayColor || "#000000",
                    opacity: Math.min(100, Math.max(0, banner.overlayOpacity ?? 40)) / 100,
                  }}
                />
              )}
              <span
                className="absolute inset-0 flex p-4 sm:p-10"
                style={{ alignItems: horizontalAlignment, justifyContent: verticalJustification }}
              >
                <span
                  className="flex max-h-full max-w-[92%] flex-col overflow-y-auto sm:max-w-[80%]"
                  style={{
                    maxWidth: banner.contentMaxWidth
                      ? `${Math.max(160, Math.min(1200, banner.contentMaxWidth))}px`
                      : undefined,
                    textAlign: alignment,
                    color: banner.headingColor || "#ffffff",
                    backgroundColor: banner.imageOverlayEnabled ? undefined : "rgba(0, 0, 0, 0.48)",
                    padding: banner.imageOverlayEnabled ? undefined : "clamp(12px, 2vw, 24px)",
                    borderRadius: banner.imageOverlayEnabled ? undefined : "16px",
                    textShadow: "0 1px 4px rgba(0, 0, 0, 0.65)",
                  }}
                >
                  {title && banner.showTitle !== false && (
                    <span
                      className="font-extrabold leading-tight tracking-tight drop-shadow"
                      style={{
                        color: banner.headingColor || "#ffffff",
                        fontSize: `clamp(20px, ${Math.min(8, Math.max(2.5, (banner.headingFontSize || 38) / 10))}vw, ${Math.min(96, Math.max(18, banner.headingFontSize || 38))}px)`,
                      }}
                    >
                      {title}
                    </span>
                  )}
                  {subheading && banner.showSubheading !== false && (
                    <span
                      className="mt-2 font-medium leading-relaxed drop-shadow"
                      style={{
                        color: banner.subheadingColor || "#ffffff",
                        fontSize: `clamp(13px, ${Math.min(5, Math.max(1.5, (banner.subheadingFontSize || 20) / 10))}vw, ${Math.min(56, Math.max(12, banner.subheadingFontSize || 20))}px)`,
                      }}
                    >
                      {subheading}
                    </span>
                  )}
                  {description && description !== subheading && banner.showDescription !== false && (
                    <span className="mt-2 text-sm leading-relaxed drop-shadow sm:text-base">
                      {description}
                    </span>
                  )}
                  {banner.promoDiscount && banner.showPromoDiscount !== false && (
                    <span className="mt-3 inline-flex w-fit rounded-full bg-primary px-4 py-1.5 text-xs font-bold text-white sm:text-sm">
                      {banner.promoDiscount}
                    </span>
                  )}
                  {banner.promoCode && banner.showPromoCode && (
                    <span className="mt-2 text-sm font-bold drop-shadow">Code: {banner.promoCode}</span>
                  )}
                  {banner.showButton !== false && (
                    <span
                      className="mt-4 inline-flex w-fit items-center rounded-full px-5 py-2.5 text-sm font-bold shadow-md sm:text-base"
                      style={{
                        backgroundColor: banner.buttonBackgroundColor || "#ffffff",
                        color: banner.buttonTextColor || "#005f3f",
                        alignSelf:
                          alignment === "center"
                            ? "center"
                            : alignment === "right"
                              ? "flex-end"
                              : "flex-start",
                      }}
                    >
                      {buttonText}
                    </span>
                  )}
                </span>
              </span>
            </a>
          );
        })}
      </div>
      {banners.length > 1 && (
        <div
          className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 gap-2"
          aria-label="Choose promotion"
        >
          {banners.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-label={`Show promotion ${index + 1}`}
              aria-current={index === safeActiveIndex}
              onClick={(event) => {
                if (Date.now() < suppressClickUntilRef.current) {
                  event.preventDefault();
                  suppressClickUntilRef.current = 0;
                  return;
                }
                setActiveIndex(index);
              }}
              className={`h-2 rounded-full transition-all shadow-xs ${index === safeActiveIndex ? "w-6 bg-primary" : "w-2 bg-white/85"}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function CategoryTile({ category, label }: { category: Category; label: string }) {
  const [fallbackToSvg, setFallbackToSvg] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const rawImage = category.image?.trim();
  const hasValidCustomImage = Boolean(
    rawImage && !rawImage.includes("/placeholders/") && !rawImage.endsWith("grocery.svg"),
  );
  const resolvedSrc = fallbackToSvg
    ? "/placeholders/grocery.svg"
    : hasValidCustomImage
      ? rawImage
      : "/placeholders/grocery.svg";

  return (
    <Link
      to="/shop"
      search={{ category: category.slug }}
      className="group flex w-[82px] shrink-0 snap-start flex-col items-center text-center sm:w-[92px] md:w-full md:max-w-[120px] md:justify-self-center"
      aria-label={`Shop ${label}`}
    >
      <span className="relative flex shrink-0 items-center justify-center rounded-full transition-all duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transform-none motion-reduce:transition-none">
        <span className="block h-[72px] w-[72px] overflow-hidden border border-primary/20 bg-surface-container-lowest shadow-sm transition-all duration-300 ease-out group-hover:border-primary group-hover:shadow-[0_10px_22px_rgba(24,92,54,0.18)] sm:h-[82px] sm:w-[82px] md:h-[88px] md:w-[88px] md:rounded-full lg:h-[92px] lg:w-[92px] xl:h-[96px] xl:w-[96px] motion-reduce:transition-none">
          {!imageFailed ? (
            <SmartImage
              src={resolvedSrc}
              alt=""
              className="h-full w-full object-cover object-center transition-transform duration-300 ease-out group-hover:scale-[1.08] motion-reduce:transform-none motion-reduce:transition-none"
              loading="lazy"
              onError={() => {
                if (hasValidCustomImage && !fallbackToSvg) {
                  setFallbackToSvg(true);
                } else {
                  setImageFailed(true);
                }
              }}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-primary/5 text-primary">
              <span className="material-symbols-outlined text-[32px] text-primary/80">
                shopping_basket
              </span>
            </div>
          )}
        </span>
      </span>
      <span className="mt-2 w-full max-w-[82px] whitespace-normal break-words text-[10px] font-bold leading-tight text-on-surface opacity-100 transition-all duration-300 ease-out sm:max-w-[92px] sm:text-[11px] group-hover:opacity-100 group-hover:text-primary motion-reduce:opacity-100 motion-reduce:transition-none sm:group-hover:translate-y-0 sm:opacity-0 sm:group-hover:opacity-100 md:max-w-full md:translate-y-0 md:opacity-100">
        {label}
      </span>
    </Link>
  );
}

function ProductCategorySection({
  category,
  products,
  title,
  deferPaint = false,
}: {
  category: Category;
  products: Product[];
  title: string;
  deferPaint?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const updateArrows = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    setCanScrollLeft(element.scrollLeft > 2);
    setCanScrollRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    updateArrows();
    const observer = new ResizeObserver(updateArrows);
    observer.observe(element);
    return () => observer.disconnect();
  }, [products.length, updateArrows]);

  const scroll = (direction: number) => {
    const element = scroller.current;
    if (!element) return;
    const card = element.querySelector<HTMLElement>("[data-product-card]");
    const distance = card ? (card.offsetWidth + 12) * 3 : element.clientWidth * 0.8;
    element.scrollBy({ left: direction * distance, behavior: "smooth" });
  };

  return (
    <div className={`min-w-0 ${deferPaint ? "deferred-section" : ""}`}>
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-lg font-extrabold text-on-surface sm:text-xl">
          {title}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => scroll(-1)}
            disabled={!canScrollLeft}
            aria-label={`Scroll ${title} products left`}
            className="hidden h-8 w-8 items-center justify-center rounded-full border border-outline-variant/40 bg-surface-container-lowest text-on-surface transition-colors hover:border-primary/50 hover:text-primary disabled:pointer-events-none disabled:opacity-35 md:flex"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scroll(1)}
            disabled={!canScrollRight}
            aria-label={`Scroll ${title} products right`}
            className="hidden h-8 w-8 items-center justify-center rounded-full border border-outline-variant/40 bg-surface-container-lowest text-on-surface transition-colors hover:border-primary/50 hover:text-primary disabled:pointer-events-none disabled:opacity-35 md:flex"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <Link
            to="/shop"
            search={{ category: category.slug }}
            className="text-xs font-bold text-primary hover:underline sm:text-sm"
          >
            See all
          </Link>
        </div>
      </div>
      <div
        ref={scroller}
        onScroll={updateArrows}
        className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 scrollbar-none"
        style={{ overscrollBehaviorX: "contain" }}
      >
        {products.map((product) => (
          <div
            data-product-card
            key={product.id}
            className="w-[min(39vw,160px)] shrink-0 snap-start sm:w-[190px] lg:w-[204px]"
          >
            <ProductCard product={product} className="h-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Benefit({ icon, title, detail }: { icon: string; title: string; detail: string }) {
  return (
    <div className="group flex w-[calc(42vw-1.0rem)] max-w-[280px] shrink-0 items-center justify-center rounded-xl border border-outline-variant/65 bg-surface-container-lowest p-1 shadow-sm transition-all duration-200 ease-out hover:-translate-y-1 hover:border-primary/65 hover:shadow-lg motion-reduce:transform-none motion-reduce:transition-none sm:w-auto sm:max-w-none sm:min-w-0 sm:shrink sm:gap-3 sm:p-3">
      <span className="material-symbols-outlined shrink-0 text-xl text-primary transition-transform duration-200 group-hover:scale-110 sm:text-2xl motion-reduce:transform-none motion-reduce:transition-none">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block whitespace-normal break-words text-[10px] font-bold leading-tight text-on-surface sm:text-xs sm:leading-snug">
          {title}
        </span>
        <span className="mt-1 hidden whitespace-normal break-words text-[8px] leading-snug text-on-surface-variant sm:block sm:text-[11px]">
          {detail}
        </span>
      </span>
    </div>
  );
}
