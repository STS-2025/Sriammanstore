import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { ProductCard } from "../components/product/ProductCard";
import { SmartImage } from "../components/ui/SmartImage";
import { VoiceSearchButton } from "../components/search/VoiceSearchButton";
import { productService } from "../services/productService";
import { applyCatalogUpdateToProductList } from "../services/catalogDataSource";
import type { Product, Category } from "../types";
import { useLanguage } from "../context/LanguageContext";
import { useIsKeepAliveHosted } from "../context/KeepAliveRoutesContext";
import {
  filterAndSortProducts,
  getCatalogPriceBounds,
  formatPackSize,
} from "../lib/filterUtils";
import {
  consumeProductReturnTarget,
  peekProductReturnTarget,
  registerRouteStateCapturer,
  saveProductReturnTarget,
  scrollToRestoredProduct,
  type ProductReturnTarget,
} from "../lib/productScrollRestoration";
import { useMobileScrollHide } from "../hooks/useMobileScrollHide";

export const Route = createFileRoute("/shop")({
  validateSearch: (
    search: Record<string, unknown>
  ): {
    category?: string | undefined;
    subCategory?: string | undefined;
    q?: string | undefined;
    focusSearch?: boolean | undefined;
    deals?: boolean | undefined;
    sort?: "popular" | "rating" | "price_asc" | "price_desc" | "discount" | "newest" | "oldest" | undefined;
  } => ({
    category: (search["category"] as string) || undefined,
    subCategory: (search["subCategory"] as string) || undefined,
    q: (search["q"] as string) || undefined,
    focusSearch: search["focusSearch"] === true || search["focusSearch"] === "true" || undefined,
    deals: Boolean(search["deals"]) || undefined,
    sort: (search["sort"] as "popular" | "rating" | "price_asc" | "price_desc" | "discount" | "newest" | "oldest") || undefined,
  }),
  head: () => ({
    meta: [
      { title: "Shop Groceries & Wood Pressed Oils — Sriman Smart Store" },
      { name: "description", content: "Explore South Indian staples, grains, and oils." },
    ],
  }),
  component: ShopRouteComponent,
});

function ShopRouteComponent() {
  const isHosted = useIsKeepAliveHosted();
  return isHosted ? null : <ShopPage />;
}

type ShopSearchParams = {
  category?: string | undefined;
  subCategory?: string | undefined;
  q?: string | undefined;
  focusSearch?: boolean | undefined;
  deals?: boolean | undefined;
  sort?: "popular" | "rating" | "price_asc" | "price_desc" | "discount" | "newest" | "oldest" | undefined;
};

function resolveInitialShopCache() {
  const cachedCategories = productService.getCachedCategoriesSnapshot?.() ?? null;
  const cachedProducts = productService.getCachedProductsSnapshot?.() ?? null;
  const cachedFullResult = productService.getCachedProductionCatalogueResultSnapshot?.() ?? null;
  return {
    cachedCategories,
    cachedProducts,
    cachedFullResult,
    hasCoreData: Boolean(cachedCategories && cachedProducts),
  };
}

export function ShopPage({ isActive = true }: { isActive?: boolean } = {}) {
  const rawSearchParams = useSearch({ strict: false }) as ShopSearchParams;
  const searchParams = isActive ? rawSearchParams : {};
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchFormRef = useRef<HTMLFormElement>(null);
  const [isSearchResultsOpen, setIsSearchResultsOpen] = useState(false);

  const initialCache = useMemo(() => resolveInitialShopCache(), []);
  const initialReturnTarget = useMemo(() => peekProductReturnTarget(), []);
  const restoredShopState = initialReturnTarget?.shopState;
  const pendingRestoreTargetRef = useRef<ProductReturnTarget | null>(initialReturnTarget);
  const hasRestoredShopStateRef = useRef(Boolean(restoredShopState));
  const prevSearchParamsRef = useRef(searchParams);

  const [allProducts, setAllProducts] = useState<Product[]>(
    () => initialCache.cachedProducts ?? [],
  );
  const [categories, setCategories] = useState<Category[]>(
    () => initialCache.cachedCategories ?? [],
  );
  const [loading, setLoading] = useState(!initialCache.hasCoreData);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedOnceRef = useRef(initialCache.hasCoreData);

  // The customer runtime uses the configured Firebase catalogue. Fixture mode is test-only.
  const catalogMode = "production-readonly" as const;
  const [productionDiagnostics, setProductionDiagnostics] = useState<{
    uniqueProductCount: number;
    totalRawDocuments: number;
    duplicateCount: number;
    posFieldsFilteredCount: number;
    isPartial: boolean;
    isComplete: boolean;
    totalCategoryDocsRead?: number | undefined;
    fallbackCategoryCount?: number | undefined;
    missingDocCategoryIds?: string[] | undefined;
    conflictsCount?: number | undefined;
    dataQualityErrors?: number | undefined;
    dataQualityWarnings?: number | undefined;
  } | null>(null);

  // Category browsing, deals, search, and sorting state
  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    restoredShopState?.selectedCategories ??
      (searchParams.category && searchParams.category !== "all" ? [searchParams.category] : []),
  );
  const [selectedSubcategories, setSelectedSubcategories] = useState<string[]>(
    restoredShopState?.selectedSubcategories ??
      (searchParams.subCategory && searchParams.subCategory !== "all"
        ? [searchParams.subCategory]
        : []),
  );
  const [sortOption, setSortOption] = useState<
    "popular" | "rating" | "price_asc" | "price_desc" | "discount" | "newest" | "oldest"
  >(restoredShopState?.sortOption ?? searchParams.sort ?? "popular");
  const [onlyDeals, setOnlyDeals] = useState<boolean>(
    restoredShopState?.onlyDeals ?? !!searchParams.deals,
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    restoredShopState?.searchQuery ?? searchParams.q ?? "",
  );
  const [selectedBrands, setSelectedBrands] = useState<string[]>(
    restoredShopState?.selectedBrands ?? [],
  );
  const [selectedPackSizes, setSelectedPackSizes] = useState<string[]>(
    restoredShopState?.selectedPackSizes ?? [],
  );
  const [inStockOnly, setInStockOnly] = useState(restoredShopState?.inStockOnly ?? false);
  const [minRating, setMinRating] = useState(restoredShopState?.minRating ?? 0);
  const [minDiscount, setMinDiscount] = useState(restoredShopState?.minDiscount ?? 0);
  const [customPriceRange, setCustomPriceRange] = useState<{ min: number; max: number } | null>(
    restoredShopState?.customPriceRange ?? null,
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const mobileFiltersHistoryRef = useRef(false);
  const isMobileScrollHidden = useMobileScrollHide({
    resetKey: "/shop",
    enabled: isActive,
    paused: mobileFiltersOpen,
    mode: "top-end",
  });
  const isMobileScrollDirectionHidden = useMobileScrollHide({
    enabled: isActive,
    paused: mobileFiltersOpen,
    mode: "scroll-up",
  });
  const [isMobileRailCollapsed, setIsMobileRailCollapsed] = useState(
    restoredShopState?.isMobileRailCollapsed ?? false,
  );
  const [activeRailItem, setActiveRailItem] = useState(restoredShopState?.activeRailItem ?? "all");
  const [isAllItemsView, setIsAllItemsView] = useState(restoredShopState?.isAllItemsView ?? true);
  const [isOfferZoneSelected, setIsOfferZoneSelected] = useState(
    restoredShopState?.isOfferZoneSelected ?? false,
  );
  const productListRef = useRef<HTMLElement>(null);
  const mobileCategoryRailRef = useRef<HTMLElement>(null);
  const railOpenGuardUntilRef = useRef(0);
  const railOpenedScrollTopRef = useRef(0);
  const previousProductScrollTopRef = useRef(0);
  const pendingUserProductScrollRef = useRef(false);

  const closeMobileFilters = useCallback(() => {
    if (mobileFiltersHistoryRef.current) {
      mobileFiltersHistoryRef.current = false;
      window.history.back();
    }
    setMobileFiltersOpen(false);
  }, []);

  useEffect(() => {
    if (!isActive || !searchParams.focusSearch) return;
    const focusTimer = window.setTimeout(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
      searchInputRef.current?.focus({ preventScroll: true });
      void navigate({
        to: "/shop",
        search: (previous) => ({ ...previous, focusSearch: undefined }),
        replace: true,
      });
    }, 100);
    return () => window.clearTimeout(focusTimer);
  }, [isActive, searchParams.focusSearch, navigate]);

  // Refresh return target when an Activity-hosted ShopPage becomes active again
  useEffect(() => {
    if (!isActive) return;
    const latestTarget = peekProductReturnTarget();
    if (latestTarget) {
      pendingRestoreTargetRef.current = latestTarget;
    }
  }, [isActive]);

  // Sync query params from TanStack router when /shop is active
  useEffect(() => {
    if (!isActive) return;
    const previous = prevSearchParamsRef.current;
    if (
      hasRestoredShopStateRef.current &&
      previous.category === searchParams.category &&
      previous.subCategory === searchParams.subCategory &&
      previous.q === searchParams.q &&
      previous.deals === searchParams.deals &&
      previous.sort === searchParams.sort
    ) {
      return;
    }
    hasRestoredShopStateRef.current = false;
    prevSearchParamsRef.current = searchParams;

    if (searchParams.category) {
      if (searchParams.category === "all") {
        setSelectedCategories([]);
        setActiveRailItem("all");
        setIsAllItemsView(true);
      } else {
        setSelectedCategories([searchParams.category]);
        setActiveRailItem(searchParams.category);
        setIsAllItemsView(false);
      }
      setIsOfferZoneSelected(false);
    } else if (previous.category) {
      setSelectedCategories([]);
      setActiveRailItem("all");
      setIsAllItemsView(true);
      setIsOfferZoneSelected(false);
    }
    if (searchParams.subCategory) {
      if (searchParams.subCategory === "all") {
        setSelectedSubcategories([]);
      } else {
        setSelectedSubcategories([searchParams.subCategory]);
      }
    } else if (previous.subCategory) {
      setSelectedSubcategories([]);
    }
    if (searchParams.q !== undefined) {
      setSearchQuery(searchParams.q || "");
      setIsSearchResultsOpen(false);
    } else if (previous.q !== undefined) {
      setSearchQuery("");
      setIsSearchResultsOpen(false);
    }
    if (searchParams.deals !== undefined) {
      setOnlyDeals(Boolean(searchParams.deals));
    } else if (previous.deals !== undefined) {
      setOnlyDeals(false);
    }
    if (searchParams.sort) {
      setSortOption(searchParams.sort);
    }
  }, [
    isActive,
    searchParams.category,
    searchParams.subCategory,
    searchParams.q,
    searchParams.deals,
    searchParams.sort,
  ]);

  useEffect(() => {
    if (!isActive) return;
    return registerRouteStateCapturer("/shop", () => ({
      containerScrollTop: productListRef.current?.scrollTop ?? 0,
      shopState: {
        selectedCategories,
        selectedSubcategories,
        sortOption,
        onlyDeals,
        searchQuery,
        selectedBrands,
        selectedPackSizes,
        inStockOnly,
        minRating,
        minDiscount,
        customPriceRange,
        activeRailItem,
        isAllItemsView,
        isOfferZoneSelected,
        isMobileRailCollapsed,
      },
    }));
  }, [
    selectedCategories,
    selectedSubcategories,
    sortOption,
    onlyDeals,
    searchQuery,
    selectedBrands,
    selectedPackSizes,
    inStockOnly,
    minRating,
    minDiscount,
    customPriceRange,
    activeRailItem,
    isAllItemsView,
    isOfferZoneSelected,
    isMobileRailCollapsed,
  ]);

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
        scrollToRestoredProduct(activeTarget, {
          container: productListRef.current,
          behavior: "smooth",
        });
      });
    });

    return () => {
      window.cancelAnimationFrame(outerFrameId);
      window.cancelAnimationFrame(innerFrameId);
    };
  }, [loading, allProducts.length]);

  const lastCatalogRefreshAtRef = useRef(0);
  const isCatalogRefreshingRef = useRef(false);

  // Load products & categories from active data source
  const loadCatalog = useCallback(async (forceRefresh = false) => {
    if (isCatalogRefreshingRef.current) return;
    isCatalogRefreshingRef.current = true;
    if (!hasLoadedOnceRef.current) {
      setLoading(true);
    }
    setError(null);
    const targetMode = catalogMode;
    try {
      productService.setCatalogMode(targetMode);
      const [categoriesData, productsData] = await Promise.all([
        productService.getCategories(),
        productService.getProducts(forceRefresh ? { forceRefresh: true } : undefined),
      ]);
      lastCatalogRefreshAtRef.current = Date.now();
      setCategories(categoriesData || []);
      setAllProducts(
        (productsData || []).map(
          (item) => productService.getCachedProductByIdSnapshot?.(item.id) ?? item,
        ),
      );
      hasLoadedOnceRef.current = true;

      if (targetMode === "production-readonly") {
        const fullResult = await productService.getFullProductionCatalogueResult();
        if (fullResult?.diagnostics) {
          setProductionDiagnostics({
            uniqueProductCount: fullResult.diagnostics.uniqueProductCount,
            totalRawDocuments: fullResult.diagnostics.totalRawDocuments,
            duplicateCount: fullResult.diagnostics.duplicateCount,
            posFieldsFilteredCount: fullResult.diagnostics.posFieldsFilteredCount,
            isPartial: fullResult.diagnostics.isPartial,
            isComplete: fullResult.diagnostics.isComplete,
            totalCategoryDocsRead: fullResult.diagnostics.categoryResolution?.totalCategoryDocsRead,
            fallbackCategoryCount: fullResult.diagnostics.categoryResolution?.fallbackCategoryCount,
            missingDocCategoryIds: fullResult.diagnostics.categoryResolution?.missingDocCategoryIds,
            conflictsCount: fullResult.diagnostics.categoryResolution?.conflicts.length,
            dataQualityErrors: fullResult.diagnostics.dataQualityReport?.errorCount,
            dataQualityWarnings: fullResult.diagnostics.dataQualityReport?.warningCount,
          });
        }
      } else {
        setProductionDiagnostics(null);
      }

    } catch (err: any) {
      console.error("Failed to load catalog:", err);
      // NEVER silently switch modes on error. Retain active mode and surface failure clearly.
      if (!hasLoadedOnceRef.current) {
        setError(
          err?.message ||
            "Failed to load product catalog. Please verify your connection or service status."
        );
      }
    } finally {
      isCatalogRefreshingRef.current = false;
      setLoading(false);
    }
  }, [catalogMode]);

  useEffect(() => {
    if (!isActive) return;
    const isStale = Date.now() - lastCatalogRefreshAtRef.current >= 15_000;
    const shouldForceRefresh = hasLoadedOnceRef.current && isStale;
    if (lastCatalogRefreshAtRef.current === 0 || isStale) {
      void loadCatalog(shouldForceRefresh);
    }
  }, [isActive, loadCatalog]);

  useEffect(() => {
    if (!isActive || typeof window === "undefined") return;
    const refreshIfStale = () => {
      if (document.visibilityState === "hidden") return;
      if (Date.now() - lastCatalogRefreshAtRef.current >= 15_000) {
        void loadCatalog(true);
      }
    };
    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => {
      window.removeEventListener("focus", refreshIfStale);
      document.removeEventListener("visibilitychange", refreshIfStale);
    };
  }, [isActive, loadCatalog]);

  useEffect(() => {
    return productService.subscribeCatalogUpdates?.((event) => {
      setAllProducts((prev) => applyCatalogUpdateToProductList(prev, event));
    });
  }, []);

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMobileFilters();
    };
    const closeOnBack = () => {
      mobileFiltersHistoryRef.current = false;
      setMobileFiltersOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("popstate", closeOnBack);
    window.history.pushState(window.history.state, "", window.location.href);
    mobileFiltersHistoryRef.current = true;
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("popstate", closeOnBack);
    };
  }, [mobileFiltersOpen, closeMobileFilters]);

  const catalogPriceBounds = useMemo(() => getCatalogPriceBounds(allProducts), [allProducts]);
  const activePriceRange = customPriceRange || catalogPriceBounds;
  const brandOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of allProducts) {
      const brand = product.brand?.trim();
      if (brand) counts.set(brand, (counts.get(brand) || 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [allProducts]);
  const packSizeOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of allProducts) {
      const sizes = new Set(product.options.map((option) => formatPackSize(option.unitSize, option.unit)));
      for (const size of sizes) counts.set(size, (counts.get(size) || 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  }, [allProducts]);
  const categoryProductCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of allProducts) {
      counts.set(product.categorySlug, (counts.get(product.categorySlug) || 0) + 1);
    }
    return counts;
  }, [allProducts]);
  const railCategories = useMemo(() => {
    const items = categories
      .map((category) => ({
        slug: category.slug,
        name: category.name,
        tamilName: category.tamilName,
        image: category.image,
        count: categoryProductCounts.get(category.slug) || 0,
      }))
      .filter((category) => category.count > 0);
    const knownSlugs = new Set(items.map((category) => category.slug));
    for (const product of allProducts) {
      if (knownSlugs.has(product.categorySlug)) continue;
      knownSlugs.add(product.categorySlug);
      items.push({
        slug: product.categorySlug,
        name: product.category,
        tamilName: product.tamilName,
        image: product.imageUrl || "/placeholders/grocery.svg",
        count: categoryProductCounts.get(product.categorySlug) || 0,
      });
    }
    return items;
  }, [allProducts, categories, categoryProductCounts]);
  const offerProductCount = useMemo(
    () => allProducts.filter((product) => product.isOffer === true).length,
    [allProducts],
  );
  const filterCount = selectedCategories.length + selectedSubcategories.length + selectedBrands.length +
    selectedPackSizes.length + (onlyDeals ? 1 : 0) + (inStockOnly ? 1 : 0) +
    (minRating ? 1 : 0) + (minDiscount ? 1 : 0) + (customPriceRange ? 1 : 0);

  // Subcategory navigation for the active category scope
  const railSubcategories = useMemo(() => {
    const scopedCategories = selectedCategories.length
      ? categories.filter((category) => selectedCategories.includes(category.slug))
      : categories;
    const scopedProducts = selectedCategories.length
      ? allProducts.filter((product) => selectedCategories.includes(product.categorySlug))
      : allProducts;
    const names = new Map<string, string>();
    for (const category of scopedCategories) {
      for (const name of category.subcategories || []) {
        const cleanName = name.trim();
        if (cleanName) names.set(cleanName.toLocaleLowerCase(), cleanName);
      }
    }
    for (const product of scopedProducts) {
      const cleanName = product.subCategory?.trim();
      if (cleanName) names.set(cleanName.toLocaleLowerCase(), cleanName);
    }

    return [...names.values()]
      .map((name) => {
        const matchingProducts = scopedProducts.filter(
          (product) => product.subCategory?.trim().toLocaleLowerCase() === name.toLocaleLowerCase(),
        );
        const categoryImage = scopedCategories.find((category) =>
          category.subcategories?.some(
            (subcategory) => subcategory.trim().toLocaleLowerCase() === name.toLocaleLowerCase(),
          ),
        )?.image;
        return {
          name,
          count: matchingProducts.length,
          image: matchingProducts.find((product) => product.imageUrl)?.imageUrl || categoryImage || "/placeholders/grocery.svg",
        };
      })
      .filter((subcategory) => subcategory.count > 0);
  }, [allProducts, categories, selectedCategories]);
  const currentFilterState = useMemo(() => ({
    categories: selectedCategories,
    subcategories: selectedSubcategories,
    sort: sortOption,
    search: searchQuery,
    onlyDeals,
    brands: selectedBrands,
    packSizes: selectedPackSizes,
    inStockOnly,
    minPrice: activePriceRange.min,
    maxPrice: activePriceRange.max,
    minRating,
    minDiscount,
  }), [
    selectedCategories,
    selectedSubcategories,
    sortOption,
    searchQuery,
    onlyDeals,
    selectedBrands,
    selectedPackSizes,
    inStockOnly,
    activePriceRange,
    minRating,
    minDiscount,
  ]);

  // Apply category, subcategory, search, and deal selection before sorting.
  const filteredProducts = useMemo(() => {
    return filterAndSortProducts(allProducts, currentFilterState, catalogPriceBounds);
  }, [allProducts, currentFilterState, catalogPriceBounds]);
  const matchingProducts = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!query) return [];

    return allProducts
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
  }, [allProducts, searchQuery]);
  const offerZoneProducts = useMemo(
    () => filteredProducts.filter((product) => product.isOffer === true),
    [filteredProducts],
  );
  const visibleRailProducts = isOfferZoneSelected ? offerZoneProducts : filteredProducts;
  const productSections = useMemo(() => {
    if (isOfferZoneSelected) {
      return visibleRailProducts.length > 0
        ? [{ slug: "offers", name: "Offer Zone", tamilName: undefined, products: visibleRailProducts }]
        : [];
    }

    return railCategories
      .map((category) => ({
        slug: category.slug,
        name: category.name,
        tamilName: category.tamilName,
        products: visibleRailProducts.filter((product) => product.categorySlug === category.slug),
      }))
      .filter((section) => section.products.length > 0);
  }, [isOfferZoneSelected, railCategories, visibleRailProducts]);
  const mixedAllItemsProducts = useMemo(() => {
    if (sortOption !== "popular") return filteredProducts;

    const productsByCategory = railCategories
      .map((category) => filteredProducts.filter((product) => product.categorySlug === category.slug))
      .filter((products) => products.length > 0);
    const mixedProducts: Product[] = [];
    const longestCategory = Math.max(0, ...productsByCategory.map((products) => products.length));
    for (let productIndex = 0; productIndex < longestCategory; productIndex += 1) {
      for (const products of productsByCategory) {
        const product = products[productIndex];
        if (product) mixedProducts.push(product);
      }
    }
    return mixedProducts;
  }, [filteredProducts, railCategories, sortOption]);
  // Reset browse/search state when the current selection has no products.
  const handleResetCatalog = () => {
    setSelectedCategories([]);
    setSelectedSubcategories([]);
    setOnlyDeals(false);
    setSearchQuery("");
    setSortOption("popular");
    setSelectedBrands([]);
    setSelectedPackSizes([]);
    setInStockOnly(false);
    setMinRating(0);
    setMinDiscount(0);
    setCustomPriceRange(null);
    setIsOfferZoneSelected(false);
    setActiveRailItem("all");
    setIsAllItemsView(true);
    setIsMobileRailCollapsed(false);
  };

  const toggleSelection = (items: string[], item: string, setter: (next: string[]) => void) => {
    setter(items.includes(item) ? items.filter((value) => value !== item) : [...items, item]);
  };

  const handleSelectRailSubcategory = (subcategory?: string) => {
    setSelectedSubcategories(subcategory ? [subcategory] : []);
  };

  const scrollProductListTo = (sectionSlug?: string) => {
    const productList = productListRef.current;
    if (!productList) return;
    if (!sectionSlug) {
      productList.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const section = document.getElementById(`shop-category-${sectionSlug}`);
    if (!section) return;
    const targetTop = section.getBoundingClientRect().top - productList.getBoundingClientRect().top + productList.scrollTop;
    productList.scrollTo({ top: targetTop, behavior: "smooth" });
  };

  const handleSelectRailCategory = (categorySlug: string) => {
    setSelectedCategories([]);
    setSelectedSubcategories([]);
    setIsOfferZoneSelected(false);
    setIsAllItemsView(false);
    setActiveRailItem(categorySlug);
    window.requestAnimationFrame(() => scrollProductListTo(categorySlug));
  };

  const handleSelectDesktopCategory = (categorySlug: string) => {
    setSelectedCategories([categorySlug]);
    setSelectedSubcategories([]);
    setIsOfferZoneSelected(false);
    setIsAllItemsView(false);
    setActiveRailItem(categorySlug);
  };

  const handleSelectOfferZone = () => {
    setSelectedCategories([]);
    setSelectedSubcategories([]);
    setOnlyDeals(false);
    setIsOfferZoneSelected(true);
    setIsAllItemsView(false);
    setActiveRailItem("offers");
    scrollProductListTo();
  };

  const handleSelectAllItems = () => {
    setSelectedCategories([]);
    setSelectedSubcategories([]);
    setIsOfferZoneSelected(false);
    setIsAllItemsView(true);
    setActiveRailItem("all");
    scrollProductListTo();
  };

  useEffect(() => {
    if (isMobileRailCollapsed) return;

    const rail = mobileCategoryRailRef.current;
    const activeItem = Array.from(
      rail?.querySelectorAll<HTMLButtonElement>("[data-shop-rail-item]") || [],
    ).find((item) => item.dataset["shopRailItem"] === activeRailItem);
    if (!rail || !activeItem) return;

    const railBounds = rail.getBoundingClientRect();
    const itemBounds = activeItem.getBoundingClientRect();
    if (itemBounds.top < railBounds.top || itemBounds.bottom > railBounds.bottom) {
      rail.scrollTo({
        top: rail.scrollTop + itemBounds.top - railBounds.top - (rail.clientHeight - activeItem.offsetHeight) / 2,
        behavior: "smooth",
      });
    }
  }, [activeRailItem, isMobileRailCollapsed]);

  const handleOpenMobileCategoryRail = () => {
    railOpenedScrollTopRef.current = productListRef.current?.scrollTop ?? 0;
    railOpenGuardUntilRef.current = Date.now() + 250;
    setIsMobileRailCollapsed(false);
  };

  const handleProductListScroll = () => {
    const productList = productListRef.current;
    if (!productList) return;
    const currentScrollTop = productList.scrollTop;
    const isScrollingUp = currentScrollTop < previousProductScrollTopRef.current;
    previousProductScrollTopRef.current = currentScrollTop;

    if (
      isScrollingUp &&
      pendingUserProductScrollRef.current &&
      isAllItemsView &&
      isMobileRailCollapsed
    ) {
      railOpenGuardUntilRef.current = Date.now() + 250;
      setIsMobileRailCollapsed(false);
    }

    const isWithinOpenGuard =
      Date.now() < railOpenGuardUntilRef.current &&
      Math.abs(currentScrollTop - railOpenedScrollTopRef.current) < 40;
    if (
      !isScrollingUp &&
      !isWithinOpenGuard &&
      pendingUserProductScrollRef.current &&
      !isMobileRailCollapsed &&
      isAllItemsView
    ) {
      setIsMobileRailCollapsed(true);
    }
    pendingUserProductScrollRef.current = false;
    if (isOfferZoneSelected || isAllItemsView) return;

    const listTop = productList.getBoundingClientRect().top + 24;
    // Switch categories as the next heading and its first product enter the
    // visible reading area, instead of waiting for the heading to reach the top.
    const categoryActivationLine = listTop + productList.clientHeight * 0.5;
    const sections = Array.from(productList.querySelectorAll<HTMLElement>("[data-shop-category-section]"));
    let activeSlug = sections[0]?.dataset["shopCategorySection"];
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= categoryActivationLine) {
        activeSlug = section.dataset["shopCategorySection"];
      } else {
        break;
      }
    }
    if (activeSlug) setActiveRailItem(activeSlug);
  };

  // Active category display title
  const activeCategoryTitle = useMemo(() => {
    if (selectedCategories.length === 1) {
      const match = categories.find((c) => c.slug === selectedCategories[0]);
      return match ? t(match.name, match.tamilName) : "Shop Catalog";
    }
    if (selectedCategories.length > 1) {
      return `Filtered Catalog (${selectedCategories.length} Categories)`;
    }
    return "Explore All Aisles & Products";
  }, [selectedCategories, categories, t]);

  const renderFilterPanel = (mobile = false) => (
    <div className="shop-filter-panel bg-surface-container-lowest text-on-surface">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-outline-variant/75 bg-surface-container-lowest px-4 py-3">
        <div>
          <h2 className={`${mobile ? "text-base" : "text-sm"} font-extrabold`}>Filters</h2>
          <p className={`${mobile ? "text-xs" : "text-[11px]"} text-on-surface-variant`}>{filteredProducts.length} products</p>
        </div>
        <div className="flex items-center gap-3">
          {!mobile && filterCount > 0 && (
            <button type="button" onClick={handleResetCatalog} className={`${mobile ? "text-sm" : "text-xs"} font-bold text-primary hover:underline`}>
              Clear all
            </button>
          )}
          {mobile && (
            <button type="button" onClick={closeMobileFilters} aria-label="Close filters" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-container-low">
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-outline-variant/75">
        <details open className="py-2 px-3">
          <summary className={`cursor-pointer list-none ${mobile ? "text-sm" : "text-xs"} font-extrabold`}>Categories</summary>
          <div className="mt-3 space-y-2 ">
            {categories.map((category) => {
              const count = categoryProductCounts.get(category.slug) || 0;
              const checked = selectedCategories.includes(category.slug);
              return (
                <label key={category.slug} className={`flex cursor-pointer items-center gap-2 ${mobile ? "text-sm" : "text-xs"}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const nextCategories = selectedCategories.includes(category.slug)
                        ? selectedCategories.filter((value) => value !== category.slug)
                        : [...selectedCategories, category.slug];
                      toggleSelection(selectedCategories, category.slug, setSelectedCategories);
                      setSelectedSubcategories([]);
                      if (nextCategories.length === 0) {
                        setIsAllItemsView(true);
                        setIsOfferZoneSelected(false);
                        setActiveRailItem("all");
                      } else {
                        setIsAllItemsView(false);
                        setIsOfferZoneSelected(false);
                        setActiveRailItem(nextCategories.length === 1 ? (nextCategories[0] ?? "all") : "all");
                      }
                    }}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  <span className="min-w-0 flex-1">{t(category.name, category.tamilName)}</span>
                  <span className={`${mobile ? "text-xs" : "text-[10px]"} text-on-surface-variant`}>{count}</span>
                </label>
              );
            })}
          </div>
        </details>

        {railSubcategories.length > 0 && (
          <details open className="py-3 px-3">
            <summary className={`cursor-pointer list-none ${mobile ? "text-sm" : "text-xs"} font-extrabold`}>Subcategory</summary>
            <div className="mt-3 space-y-2">
              {railSubcategories.map((subcategory) => (
                <label key={subcategory.name} className={`flex cursor-pointer items-center gap-2 ${mobile ? "text-sm" : "text-xs"}`}>
                  <input
                    type="checkbox"
                    checked={selectedSubcategories.some((value) => value.toLocaleLowerCase() === subcategory.name.toLocaleLowerCase())}
                    onChange={() => toggleSelection(selectedSubcategories, subcategory.name, setSelectedSubcategories)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  <span className="min-w-0 flex-1">{subcategory.name}</span>
                  <span className={`${mobile ? "text-xs" : "text-[10px]"} text-on-surface-variant`}>{subcategory.count}</span>
                </label>
              ))}
            </div>
          </details>
        )}

        <details open className="py-3 px-3">
          <summary className={`cursor-pointer list-none ${mobile ? "text-sm" : "text-xs"} font-extrabold`}>Price range</summary>
          <div className="mt-3 space-y-3">
            <p className={`${mobile ? "text-sm" : "text-xs"} font-semibold text-on-surface`}>
              ₹{activePriceRange.min} – ₹{activePriceRange.max}
            </p>
            <label className={`block ${mobile ? "text-xs" : "text-[10px]"} font-semibold text-on-surface-variant`}>
              Minimum price
              <input
                type="range"
                min={catalogPriceBounds.min}
                max={catalogPriceBounds.max}
                step="1"
                value={activePriceRange.min}
                aria-label="Minimum price"
                onChange={(event) => setCustomPriceRange({
                  min: Math.min(Number(event.target.value), activePriceRange.max),
                  max: activePriceRange.max,
                })}
                className="mt-1 block h-5 w-full cursor-pointer accent-primary"
              />
            </label>
            <label className={`block ${mobile ? "text-xs" : "text-[10px]"} font-semibold text-on-surface-variant`}>
              Maximum price
              <input
                type="range"
                min={catalogPriceBounds.min}
                max={catalogPriceBounds.max}
                step="1"
                value={activePriceRange.max}
                aria-label="Maximum price"
                onChange={(event) => setCustomPriceRange({
                  min: activePriceRange.min,
                  max: Math.max(Number(event.target.value), activePriceRange.min),
                })}
                className="mt-1 block h-5 w-full cursor-pointer accent-primary"
              />
            </label>
          </div>
          <p className="mt-1 text-[10px] text-on-surface-variant">Prices shown in ₹</p>
        </details>

        {brandOptions.length > 0 && (
          <details open className="py-3 px-3">
            <summary className={`cursor-pointer list-none ${mobile ? "text-sm" : "text-xs"} font-extrabold`}>Brand</summary>
            <div className="mt-3 space-y-2">
              {brandOptions.map(([brand, count]) => (
                <label key={brand} className={`flex cursor-pointer items-center gap-2 ${mobile ? "text-sm" : "text-xs"}`}>
                  <input
                    type="checkbox"
                    checked={selectedBrands.includes(brand)}
                    onChange={() => toggleSelection(selectedBrands, brand, setSelectedBrands)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  <span className="min-w-0 flex-1">{brand}</span>
                  <span className={`${mobile ? "text-xs" : "text-[10px]"} text-on-surface-variant`}>{count}</span>
                </label>
              ))}
            </div>
          </details>
        )}

        <details open className="py-3 px-3">
          <summary className={`cursor-pointer list-none ${mobile ? "text-sm" : "text-xs"} font-extrabold`}>Customer rating</summary>
          <div className="mt-3 space-y-2">
            <p className={`${mobile ? "text-sm" : "text-xs"} font-semibold text-on-surface`}>
              {minRating === 0 ? "Any rating" : `${minRating}+ stars`}
            </p>
            <div className="flex items-center justify-between gap-1" role="radiogroup" aria-label="Minimum customer rating">
              <button
                type="button"
                role="radio"
                aria-checked={minRating === 0}
                aria-label="Any rating"
                onClick={() => setMinRating(0)}
                className={`shrink-0 rounded-lg border px-2 py-1.5 text-[10px] font-bold transition-colors ${minRating === 0 ? "border-primary bg-primary/10 text-primary" : "border-outline-variant/25 text-on-surface-variant hover:border-primary/40"}`}
              >
                Any
              </button>
              {[1, 2, 3, 4, 5].map((rating) => (
                <button
                  key={rating}
                  type="button"
                  role="radio"
                  aria-checked={minRating === rating}
                  aria-label={`${rating} stars and above`}
                  onClick={() => setMinRating(rating)}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${minRating >= rating && minRating > 0 ? "text-amber-500" : "text-on-surface-variant/45 hover:text-amber-500/70"}`}
                >
                  <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                    {minRating >= rating && minRating > 0 ? "star" : "star_border"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </details>

        <details open className="py-3 px-3">
          <summary className={`cursor-pointer list-none ${mobile ? "text-sm" : "text-xs"} font-extrabold`}>Offers & availability</summary>
          <div className="mt-3 space-y-2">
            <label className={`flex cursor-pointer items-center gap-2 ${mobile ? "text-sm" : "text-xs"}`}>
              <input type="checkbox" checked={onlyDeals} onChange={(event) => setOnlyDeals(event.target.checked)} className="h-3.5 w-3.5 accent-primary" />
              <span>Deals and special offers</span>
            </label>
            <label className={`flex cursor-pointer items-center gap-2 ${mobile ? "text-sm" : "text-xs"}`}>
              <input type="checkbox" checked={inStockOnly} onChange={(event) => setInStockOnly(event.target.checked)} className="h-3.5 w-3.5 accent-primary" />
              <span>In stock only</span>
            </label>
            <label className={`flex items-center gap-2 ${mobile ? "text-sm" : "text-xs"}`}>
              <span className="text-on-surface-variant">Minimum discount</span>
              <select value={minDiscount} onChange={(event) => setMinDiscount(Number(event.target.value))} className={`ml-auto rounded-md border border-outline-variant/20 bg-white px-1.5 py-1 ${mobile ? "text-xs" : "text-[11px]"}`}>
                <option value={0}>Any</option><option value={10}>10%+</option><option value={15}>15%+</option><option value={20}>20%+</option><option value={30}>30%+</option>
              </select>
            </label>
          </div>
        </details>

        {packSizeOptions.length > 0 && (
          <details className="py-3 px-3">
            <summary className={`cursor-pointer list-none ${mobile ? "text-sm" : "text-xs"} font-extrabold`}>Pack size</summary>
            <div className="mt-3 space-y-2">
              {packSizeOptions.map(([size, count]) => (
                <label key={size} className={`flex cursor-pointer items-center gap-2 ${mobile ? "text-sm" : "text-xs"}`}>
                  <input type="checkbox" checked={selectedPackSizes.includes(size)} onChange={() => toggleSelection(selectedPackSizes, size, setSelectedPackSizes)} className="h-3.5 w-3.5 accent-primary" />
                  <span className="min-w-0 flex-1">{size}</span><span className="text-[10px] text-on-surface-variant">{count}</span>
                </label>
              ))}
            </div>
          </details>
        )}
        
      </div>
      {mobile && (
        <div className="sticky bottom-0 flex items-center gap-2 border-t border-outline-variant/15 bg-surface-container-lowest p-3">
          {filterCount > 0 && (
            <button type="button" onClick={handleResetCatalog} className="shrink-0 rounded-xl border border-outline-variant/25 px-3 py-2.5 text-sm font-bold text-primary">
              Clear
            </button>
          )}
          <button type="button" onClick={closeMobileFilters} className="min-w-0 flex-1 rounded-xl bg-primary py-2.5 text-sm font-bold text-white">
            Show {filteredProducts.length} results
          </button>
        </div>
      )}
    </div>
  );

  useEffect(() => {
    if (!isSearchResultsOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (searchFormRef.current && !searchFormRef.current.contains(event.target as Node)) {
        setIsSearchResultsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isSearchResultsOpen]);

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
      {loading && <StoreLoadingScreen routePath="/shop" />}
      <StoreHeader />

      <main
        data-testid="shop-main-content"
        data-header-hidden={isMobileScrollHidden ? "true" : "false"}
        className={`w-full bg-surface transition-[padding,height] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isMobileScrollDirectionHidden
            ? "h-[calc(100dvh-env(safe-area-inset-bottom))]"
            : "h-[calc(100dvh-5.75rem-env(safe-area-inset-bottom))]"
        } flex flex-col overflow-hidden md:block md:h-auto md:min-h-[calc(100vh-80px)] md:overflow-visible md:pt-20 md:pb-0 ${
          isMobileScrollHidden ? "pt-[env(safe-area-inset-top)]" : "pt-20"
        }`}
      >
        <div
          data-testid="shop-inline-search-row"
          aria-hidden={isMobileScrollDirectionHidden}
          inert={isMobileScrollDirectionHidden}
          className={`shop-inline-search-row emerald-editorial-hero-band relative z-30 shrink-0 px-3.5 pb-3 pt-2.5 md:hidden ${
            isMobileScrollDirectionHidden ? "is-hidden" : ""
          }`}
        >
          <form
            ref={searchFormRef}
            onSubmit={(event) => {
              event.preventDefault();
              setIsSearchResultsOpen(false);
              searchInputRef.current?.blur();
              void navigate({
                to: "/shop",
                search: (previous) => ({ ...previous, q: searchQuery.trim() || undefined }),
              });
            }}
            className="relative flex items-center gap-1.5 rounded-full bg-white py-1 pl-3.5 pr-1 shadow-[0_8px_22px_rgba(0,42,27,0.22)] ring-1 ring-white/80 focus-within:ring-2 focus-within:ring-emerald-200"
          >
            <input
              id="shop-product-search-input"
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onFocus={() => {
                if (searchQuery.trim()) setIsSearchResultsOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setIsSearchResultsOpen(false);
                  searchInputRef.current?.blur();
                }
              }}
              onChange={(event) => {
                const nextValue = event.target.value;
                setSearchQuery(nextValue);
                setIsSearchResultsOpen(Boolean(nextValue.trim()));
              }}
              placeholder="Search products..."
              aria-label="Search products"
              aria-controls="shop-product-search-results"
              aria-expanded={Boolean(isSearchResultsOpen && searchQuery.trim())}
              className="min-w-0 flex-1 bg-transparent px-1 py-1 text-sm text-on-surface placeholder:text-outline focus:outline-none"
            />
            {searchQuery.trim() && (
              <button
                type="button"
                aria-label="Clear search"
                title="Clear search"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setSearchQuery("");
                  setIsSearchResultsOpen(false);
                  if (searchParams.q) {
                    void navigate({
                      to: "/shop",
                      search: (previous) => ({ ...previous, q: undefined }),
                    });
                  }
                  searchInputRef.current?.focus();
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
              </button>
            )}
            <VoiceSearchButton
              language={language}
              onTranscript={(transcript) => {
                setSearchQuery(transcript);
                setIsSearchResultsOpen(Boolean(transcript.trim()));
              }}
            />
            <button
              type="submit"
              aria-label="Search the shop"
              disabled={!searchQuery.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#066939] text-white shadow-xs transition-colors hover:bg-[#05522d] cursor-pointer disabled:cursor-not-allowed disabled:opacity-75"
            >
              <span className="material-symbols-outlined text-[19px]">search</span>
            </button>
            {isSearchResultsOpen && searchQuery.trim() && (
              <div
                id="shop-product-search-results"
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
          </form>
        </div>

        <div className="max-w-[1320px] w-full pl-2 pt-2 pb-0 mx-auto px-margin-desktop py-space-md min-h-0 flex-1 flex flex-col md:block">
          {/* 1. Breadcrumbs */}
          <nav
            aria-label="Breadcrumb"
            className="mb-3 hidden items-center gap-2 text-xs text-on-surface-variant md:flex"
          >
            <span className="hover:text-primary transition-colors flex items-center gap-1 cursor-pointer">
              <span className="material-symbols-outlined text-[15px]">home</span>
              <span>Home</span>
            </span>
            <span className="material-symbols-outlined text-[13px] text-outline-variant">
              chevron_right
            </span>
            <span className="hover:text-primary transition-colors cursor-pointer">
              Catalog
            </span>
            {selectedCategories.length === 1 && selectedCategories[0] && (
              <>
                <span className="material-symbols-outlined text-[13px] text-outline-variant">
                  chevron_right
                </span>
                <span className="font-bold text-on-surface capitalize">
                  {selectedCategories[0].replace("-", " ")}
                </span>
              </>
            )}
          </nav>

          {/* 2. Heading and advanced-filter access */}
          <header className="mb-4 hidden min-h-10 items-center justify-between gap-3 sm:mb-6 md:flex">
            <h1 className="min-w-0 font-headline-lg text-lg font-extrabold tracking-tight text-on-surface sm:text-xl md:text-2xl">
              {activeCategoryTitle}
            </h1>
            <div className="flex shrink-0 items-center gap-3">
              <span className="hidden text-xs text-on-surface-variant sm:inline">{filteredProducts.length} products</span>
              <button type="button" onClick={() => setMobileFiltersOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-outline-variant/25 bg-surface-container-lowest px-3 text-xs font-bold shadow-sm">
                <span className="material-symbols-outlined text-[18px]">tune</span>
                <span className="hidden sm:inline">Advanced filters</span>
                <span className="sm:hidden">Filters</span>
                {filterCount > 0 && <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] text-white">{filterCount}</span>}
              </button>
            </div>
          </header>

          {/* Category navigation and products scroll independently on mobile. */}
          <div className={`grid min-h-0 flex-1 items-stretch gap-1 overflow-hidden transition-[grid-template-columns] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] md:h-auto md:min-h-0 md:flex-none md:overflow-visible md:gap-4 lg:gap-5 ${isMobileRailCollapsed ? "grid-cols-[28px_minmax(0,1fr)] sm:grid-cols-[28px_minmax(0,1fr)] md:grid-cols-[160px_minmax(0,1fr)] lg:grid-cols-[176px_minmax(0,1fr)]" : "grid-cols-[96px_minmax(0,1fr)] sm:grid-cols-[112px_minmax(0,1fr)] md:grid-cols-[160px_minmax(0,1fr)] lg:grid-cols-[176px_minmax(0,1fr)]"}`}>
            <div className="relative h-full min-h-0 w-full md:hidden">
            {isMobileRailCollapsed && (
              <button
                type="button"
                aria-label="Open category menu"
                onClick={handleOpenMobileCategoryRail}
                className="absolute left-0 top-3 z-20 flex h-20 w-7 items-center justify-center rounded-full border border-outline-variant/25 bg-surface-container-lowest text-primary shadow-md transition-transform active:scale-95 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">chevron_right</span>
              </button>
            )}
            <aside
              ref={mobileCategoryRailRef}
              aria-label="Shop by category"
              aria-hidden={isMobileRailCollapsed}
              inert={isMobileRailCollapsed}
              className={`shop-mobile-category-rail absolute inset-y-0 left-0 flex h-full w-full min-h-0 flex-col gap-1 border-r-2 overflow-y-auto overscroll-auto pb-2 scrollbar-none ${isMobileRailCollapsed ? "is-collapsed" : "is-expanded"}`}
            >
              <button
                type="button"
                data-shop-rail-item="offers"
                aria-pressed={activeRailItem === "offers"}
                onClick={handleSelectOfferZone}
                className={`flex h-[85px] w-[90%] flex-col items-center justify-center gap-0.5 rounded-xl p-0.5 text-center transition-colors sm:h-[84px] md:gap-1.5 md:p-2 ${activeRailItem === "offers" ? "bg-primary/10 text-primary ring-1 ring-primary/25" : "text-on-surface-variant hover:bg-surface-container-low"}`}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-tertiary-container text-on-tertiary-container sm:h-12 sm:w-12 md:h-14 md:w-14">
                  <span className="material-symbols-outlined text-[20px] sm:text-[24px] md:text-[26px]">local_offer</span>
                </span>
                <span className="line-clamp-2 text-[10px] font-bold leading-tight sm:text-[9px] md:text-[11px]">Offer Zone</span>
                {/* <span className="text-[8px] leading-none text-on-surface-variant sm:text-[9px] md:text-[10px]">{offerProductCount}</span> */}
              </button>
              <button
                type="button"
                data-shop-rail-item="all"
                aria-pressed={activeRailItem === "all"}
                onClick={handleSelectAllItems}
                className={`flex h-[85px] w-[90%] flex-col items-center justify-center gap-0.5 rounded-xl p-0.5 text-center transition-colors sm:h-[84px] md:gap-1.5 md:p-2 ${activeRailItem === "all" ? "bg-primary/10 text-primary ring-1 ring-primary/25" : "text-on-surface-variant hover:bg-surface-container-low"}`}
              >
                <span className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg bg-surface-container-low sm:h-12 sm:w-12 md:h-14 md:w-14">
                  <SmartImage
                    src="/placeholders/all-items.svg"
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </span>
                <span className="line-clamp-2 text-[10px] font-bold leading-tight sm:text-[9px] md:text-[11px]">All items</span>
                {/* <span className="text-[8px] leading-none text-on-surface-variant sm:text-[9px] md:text-[10px]">{allProducts.length}</span> */}
              </button>
              {railCategories.map((category) => {
                const isActive = activeRailItem === category.slug;
                return (
                  <button
                    key={category.slug}
                    type="button"
                    data-shop-rail-item={category.slug}
                    aria-pressed={isActive}
                    onClick={() => handleSelectRailCategory(category.slug)}
                    className={`flex h-[85px] w-[90%] flex-col items-center justify-center gap-0.5 rounded-xl p-0.5 text-center transition-colors sm:h-[84px] md:gap-1.5 md:p-2 ${isActive ? "bg-primary/10 text-primary ring-1 ring-primary/25" : "text-on-surface-variant hover:bg-surface-container-low"}`}
                  >
                    <span className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg bg-surface-container-low sm:h-12 sm:w-12 md:h-14 md:w-14">
                      <SmartImage
                        src={category.image}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                        fallback={
                          <span className="material-symbols-outlined text-[18px] text-primary/70">
                            shopping_basket
                          </span>
                        }
                      />
                    </span>
                    <span className="line-clamp-2 max-w-full text-[10px] font-semibold leading-tight sm:text-[10px] md:text-[11px]">{t(category.name, category.tamilName)}</span>
                    {/* <span className="text-[8px] leading-none text-on-surface-variant sm:text-[9px] md:text-[10px]">{category.count}</span> */}
                  </button>
                );
              })}
            </aside>
            </div>

            <aside aria-label="Shop by category" className="hidden max-h-[calc(100dvh-112px)] w-full min-w-0 flex-col gap-2 overflow-y-auto overscroll-auto pb-2 pr-2 scrollbar-none md:sticky md:top-[100px] md:flex">
              <button
                type="button"
                aria-pressed={activeRailItem === "offers"}
                onClick={handleSelectOfferZone}
                className={`flex w-full flex-col items-center gap-1.5 rounded-xl p-2 text-center transition-colors ${activeRailItem === "offers" ? "bg-primary/10 text-primary ring-1 ring-primary/25" : "text-on-surface-variant hover:bg-surface-container-low"}`}
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-tertiary-container text-on-tertiary-container">
                  <span className="material-symbols-outlined text-[26px]">local_offer</span>
                </span>
                <span className="line-clamp-2 text-[11px] font-bold leading-tight">Offer Zone</span>
                <span className="text-[10px] text-on-surface-variant">{offerProductCount}</span>
              </button>
              <button
                type="button"
                aria-pressed={selectedCategories.length === 0 && !isOfferZoneSelected}
                onClick={handleSelectAllItems}
                className={`flex w-full flex-col items-center gap-1.5 rounded-xl p-2 text-center transition-colors ${selectedCategories.length === 0 && !isOfferZoneSelected ? "bg-primary/10 text-primary ring-1 ring-primary/25" : "text-on-surface-variant hover:bg-surface-container-low"}`}
              >
                <span className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl bg-surface-container-low">
                  <SmartImage src="/placeholders/all-items.svg" alt="" loading="lazy" className="h-full w-full object-cover" />
                </span>
                <span className="line-clamp-2 text-[11px] font-bold leading-tight">All items</span>
                <span className="text-[10px] text-on-surface-variant">{allProducts.length}</span>
              </button>
              {railCategories.map((category) => {
                const isActive = selectedCategories.length === 1 && selectedCategories[0] === category.slug;
                return (
                  <button
                    key={category.slug}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleSelectDesktopCategory(category.slug)}
                    className={`flex w-full flex-col items-center gap-1.5 rounded-xl p-2 text-center transition-colors ${isActive ? "bg-primary/10 text-primary ring-1 ring-primary/25" : "text-on-surface-variant hover:bg-surface-container-low"}`}
                  >
                    <span className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl bg-surface-container-low">
                      <SmartImage src={category.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </span>
                    <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{t(category.name, category.tamilName)}</span>
                    <span className="text-[10px] text-on-surface-variant">{category.count}</span>
                  </button>
                );
              })}
            </aside>

            {mobileFiltersOpen && (
              <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Product filters">
                <button type="button" aria-label="Close filters" onClick={closeMobileFilters} className="absolute inset-0 h-full w-full bg-black/40" />
                <aside className="absolute right-0 top-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] h-auto w-[min(60vw,320px)] overflow-y-auto overscroll-contain bg-surface-container-lowest shadow-2xl">
                  {renderFilterPanel(true)}
                </aside>
              </div>
            )}

            <section
              ref={productListRef}
              onScroll={handleProductListScroll}
              onTouchMove={() => {
                pendingUserProductScrollRef.current = true;
                railOpenGuardUntilRef.current = 0;
              }}
              onWheel={() => {
                pendingUserProductScrollRef.current = true;
                railOpenGuardUntilRef.current = 0;
              }}
              onKeyDown={(event) => {
                if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", " "].includes(event.key)) {
                  pendingUserProductScrollRef.current = true;
                }
              }}
              style={{ overflowAnchor: "none" }}
              className={`h-full min-h-0 min-w-0 overflow-y-auto overscroll-auto ${
                isMobileScrollDirectionHidden
                  ? "pb-[calc(1rem+env(safe-area-inset-bottom))]"
                  : "pb-[calc(7rem+env(safe-area-inset-bottom))]"
              } md:h-auto md:overflow-visible md:pb-0`}
            >
              {loading ? (
                <div
                  data-testid="shop-grid-skeleton"
                  className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
                >
                  {[...Array(6)].map((_, i) => (
                    <div
                      key={i}
                      className="flex flex-col justify-between rounded-2xl border border-outline-variant/15 bg-surface-container-lowest p-2 sm:p-4 animate-pulse"
                    >
                      <div className="aspect-square w-full rounded-2xl bg-surface-container-low mb-2.5" />
                      <div className="space-y-2">
                        <div className="h-3.5 w-4/5 rounded bg-surface-container-low" />
                        <div className="h-3 w-1/2 rounded bg-surface-container-low" />
                        <div className="h-8 w-full rounded-xl bg-surface-container-low mt-2" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="bg-surface-container-lowest rounded-3xl p-12 text-center max-w-lg mx-auto border border-error/30 my-8 shadow-sm">
                  <div className="w-16 h-16 rounded-full bg-error/10 text-error flex items-center justify-center text-3xl mx-auto mb-4">
                    <span className="material-symbols-outlined text-[32px]">error</span>
                  </div>
                  <h3 className="font-headline-lg text-lg font-bold text-on-surface mb-2">
                    Failed to Load Catalog
                  </h3>
                  <p className="font-body-sm text-xs text-on-surface-variant mb-6">
                    {error}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => loadCatalog()}
                      className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all cursor-pointer"
                    >
                      Retry Loading
                    </button>
                  </div>
                </div>
              ) : visibleRailProducts.length === 0 ? (
                <div className="bg-surface-container-lowest rounded-3xl p-12 text-center max-w-lg mx-auto border border-outline-variant/20 my-8 shadow-sm">
                  <div className="w-16 h-16 rounded-full bg-surface-container flex items-center justify-center text-3xl mx-auto mb-4">
                    🌾
                  </div>
                  <h3 className="font-headline-lg text-lg font-bold text-on-surface mb-2">
                    {isOfferZoneSelected ? "No Offers Available" : "No Items Found"}
                  </h3>
                  <p className="font-body-sm text-xs text-on-surface-variant mb-6">
                    {isOfferZoneSelected
                      ? "There are no offer zone products in this selection. Try another category or clear your filters."
                      : "We couldn't find products in this selection. Try another product or clear your search."}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={handleResetCatalog}
                      className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all cursor-pointer"
                    >
                      Clear selection
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-5 md:hidden">
                    {isAllItemsView ? (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {mixedAllItemsProducts.map((product, index) => (
                          <div
                            key={product.id}
                            className={index >= 6 ? "deferred-card h-full" : "h-full"}
                          >
                            <ProductCard
                              product={product}
                              readOnly={false}
                              className="h-full"
                            />
                          </div>
                        ))}
                      </div>
                    ) : (
                      productSections.map((section, sectionIndex) => (
                        <div
                          key={section.slug}
                          id={`shop-category-${section.slug}`}
                          data-shop-category-section={section.slug}
                          className={`scroll-mt-2 ${sectionIndex >= 2 ? "deferred-section" : ""}`}
                        >
                          <h2 className="mb-2 text-sm font-extrabold text-on-surface sm:text-base">
                            {t(section.name, section.tamilName)}
                          </h2>
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            {section.products.map((product) => (
                              <ProductCard
                                key={product.id}
                                product={product}
                                readOnly={false}
                                className="h-full"
                              />
                            ))}
                          </div>
                          <Link
                            to="/help"
                            search={{ tab: "request", category: section.name } as any}
                            className="mt-2 flex min-h-16 items-center justify-between gap-3 rounded-2xl border border-dashed border-primary/30 bg-primary/5 px-4 transition-colors hover:bg-primary/10"
                          >
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                              <span className="material-symbols-outlined">inventory_2</span>
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-bold text-on-surface">Can’t find something?</span>
                              <span className="mt-0.5 block text-xs text-on-surface-variant">
                                Request a product for {t(section.name, section.tamilName)}
                              </span>
                            </span>
                            <span className="material-symbols-outlined shrink-0 text-primary">arrow_forward</span>
                          </Link>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="hidden grid-cols-2 gap-3 md:grid lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                    {visibleRailProducts.map((product, index) => (
                      <div
                        key={product.id}
                        className={index >= 12 ? "deferred-card h-full" : "h-full"}
                      >
                        <ProductCard
                          product={product}
                          readOnly={false}
                          className="h-full"
                        />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>
        </div>

        <div
          data-testid="shop-mobile-sort-filter"
          aria-hidden={isMobileScrollDirectionHidden}
          inert={isMobileScrollDirectionHidden}
          className={`shop-mobile-sort-filter fixed bottom-[calc(3.25rem+env(safe-area-inset-bottom))] left-0 right-0 z-40 flex h-14 items-center bg-surface-container-lowest px-0.5 -pt-0.5 shadow-[0_-3px_12px_rgba(0,0,0,0.08)] md:hidden ${
            isMobileScrollDirectionHidden ? "is-hidden" : ""
          }`}
        >
          <label className="flex flex-1 h-full items-center gap-1 pr-2 border border-r-black/20">
            <span className="text-[14px] font-extrabold ml-1 mb-1">Sort By <span className="font-bold text-[14px]">:</span></span>
            <select
              aria-label="Sort products"
              value={sortOption}
              onChange={(event) => setSortOption(event.target.value as typeof sortOption)}
              className="h-9 min-w-0 flex-1 rounded-[11px] border px-2 mr-0.25 text-[14px] font-bold"
            >
              <option value="popular">Popularity</option>
              <option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="rating">Top rated</option>
              <option value="discount">Discount</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="inline-flex h-full w-[49%] shrink-0 items-center place-content-center gap-2 px-3 text-[14px] font-bold border"
          >
            <span className="material-symbols-outlined !text-[18px]">tune</span>
            Filter Options
            {filterCount > 0 && (
              <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px]">{filterCount}</span>
            )}
          </button>
        </div>
      </main>

      <div className="hidden md:block">
        <StoreFooter />
      </div>
      <BottomNav />
    </div>
  );
}
