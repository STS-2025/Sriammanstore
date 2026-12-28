import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { createFileRoute, useSearch, Link } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreLoadingScreen } from "../components/layout/StoreLoadingScreen";
import { WishlistHeartButton } from "../components/product/WishlistHeartButton";
import {
  WishlistImageAnimationOverlay,
  WISHLIST_IMAGE_ANIMATION_DURATION_MS,
} from "../components/product/WishlistImageAnimationOverlay";
import { SmartImage } from "../components/ui/SmartImage";
import { StoreFooter } from "../components/layout/StoreFooter";
import { productService } from "../services/productService";
import { applyCatalogUpdateToProductList } from "../services/catalogDataSource";
import type { Product, ProductReview } from "../types";
import { ProductCard } from "../components/product/ProductCard";
import { ProductShareDialog, ShareArrowIcon, buildProductShareUrl } from "../components/product/ProductShareDialog";
import { buildCartKey, resolveOptionDisplayDetails, sortProductOptions } from "../lib/productUtils";
import { getSimilarProducts, getComplementaryProducts } from "../lib/recommendationUtils";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useWishlist } from "../context/WishlistContext";
import { useLanguage } from "../context/LanguageContext";
import { toast } from "sonner";
import { referralAttribution } from "../services/referralAttribution";
import { useTransientFlag } from "../hooks/useTransientAction";

const LazyProductImageZoomModal = lazy(() =>
  import("../components/product/ProductImageZoomModal").then((mod) => ({
    default: mod.ProductImageZoomModal,
  }))
);

export const Route = createFileRoute("/product")({
  validateSearch: (
    search: Record<string, unknown>
  ): {
    id?: string | undefined;
    ref?: string | undefined;
  } => ({
    id: (search["id"] as string) || undefined,
    ref: (search["ref"] as string) || undefined,
  }),
  head: () => ({
    meta: [
      { title: "Product Details — Sriman Smart Store" },
      { name: "description", content: "Farm-fresh groceries and wood-pressed oils." },
    ],
  }),
  pendingComponent: () => <StoreLoadingScreen routePath="/product" />,
  component: ProductDetailsPage,
});

function buildProductRecommendations(item: Product | null, all: Product[]) {
  if (!item) {
    return { similar: [] as Product[], complementary: [] as Product[], other: [] as Product[] };
  }
  const similar = getSimilarProducts(item, all, { limit: 6 });
  const similarIds = similar.map((p) => p.id);
  const complementary = getComplementaryProducts(item, all, {
    limit: 4,
    excludeIds: similarIds,
  });
  const excludedIds = new Set([item.id, ...similarIds, ...complementary.map((p) => p.id)]);
  const other = all.filter((candidate) => !excludedIds.has(candidate.id)).slice(0, 12);
  return { similar, complementary, other };
}

function resolveInitialOptionIndex(item: Product | null | undefined, requestedProductId: string): number {
  if (!item || item.options.length === 0) return 0;
  const matchedMemberIndex = item.options.findIndex(
    (option) => option.sourceProductId === requestedProductId,
  );
  if (matchedMemberIndex >= 0) return matchedMemberIndex;
  const sorted = sortProductOptions(item.options);
  return sorted[0]?.originalIndex ?? 0;
}

function ProductDetailsPage() {
  const searchParams = useSearch({ from: "/product" });
  const productId = searchParams.id || "prod_groundnut_oil";

  useEffect(() => {
    if (searchParams.ref) referralAttribution.capture(searchParams.ref);
  }, [searchParams.ref]);

  const { user } = useAuth();
  const { addToCart, cartCount, items: cartItems = [], getItemQuantity } = useCart();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const { t } = useLanguage();

  const initialProduct = productService.getCachedProductByIdSnapshot?.(productId) ?? null;
  const initialAllProducts = productService.getCachedProductsSnapshot?.() ?? null;
  const initialRecommendations = buildProductRecommendations(
    initialProduct,
    initialAllProducts ?? [],
  );

  const [product, setProduct] = useState<Product | null>(() => initialProduct);
  const [similarProducts, setSimilarProducts] = useState<Product[]>(
    () => initialRecommendations.similar,
  );
  const [complementaryProducts, setComplementaryProducts] = useState<Product[]>(
    () => initialRecommendations.complementary,
  );
  const [otherProducts, setOtherProducts] = useState<Product[]>(
    () => initialRecommendations.other,
  );
  const [selectedOptIndex, setSelectedOptIndex] = useState(() =>
    resolveInitialOptionIndex(initialProduct, productId),
  );
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [imageError, setImageError] = useState(false);
  const [isImageZoomOpen, setIsImageZoomOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const inlineTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const imageSwipeRef = useRef(false);
  const [quantity, setQuantity] = useState(1);
  const [justAddedToCart, triggerJustAddedToCart] = useTransientFlag(1300);
  const [qtyJustPopped, triggerQtyJustPopped] = useTransientFlag(320);
  const [showWishlistAnimation, triggerWishlistAnimation] = useTransientFlag(
    WISHLIST_IMAGE_ANIMATION_DURATION_MS,
  );
  const [activeTab, setActiveTab] = useState<"specs" | "reviews">("specs");
  const [isSpecsOpen, setIsSpecsOpen] = useState(true);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [loading, setLoading] = useState(() => !initialProduct);
  const [error, setError] = useState<string | null>(null);

  const loadProduct = async (options?: { skipScroll?: boolean }) => {
    if (!options?.skipScroll) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    const cachedItem = productService.getCachedProductByIdSnapshot?.(productId) ?? null;
    const cachedAll = productService.getCachedProductsSnapshot?.() ?? null;
    if (cachedItem) {
      setProduct(cachedItem);
      setSelectedOptIndex(resolveInitialOptionIndex(cachedItem, productId));
      setActiveImageIndex(0);
      setQuantity(1);
      setError(null);
      setImageError(false);
      setLoading(false);
      if (cachedAll) {
        const recs = buildProductRecommendations(cachedItem, cachedAll);
        setSimilarProducts(recs.similar);
        setComplementaryProducts(recs.complementary);
        setOtherProducts(recs.other);
      }
    } else {
      setLoading(true);
    }

    setError(null);
    setImageError(false);
    try {
      const freshItem = await productService.getProductById(productId, { forceRefresh: true });
      setProduct(freshItem);
      if (!cachedItem) {
        setSelectedOptIndex(resolveInitialOptionIndex(freshItem, productId));
        setActiveImageIndex(0);
        setQuantity(1);
      } else if (freshItem) {
        const activeOption =
          freshItem.options[selectedOptIndex] ?? sortProductOptions(freshItem.options)[0];
        const maxStock = activeOption && "stock" in activeOption ? activeOption.stock : undefined;
        if (typeof maxStock === "number" && maxStock > 0) {
          setQuantity((prev) => Math.min(prev, maxStock));
        }
      }

      if (freshItem) {
        const all = cachedAll ?? (await productService.getProducts());
        const recs = buildProductRecommendations(freshItem, all);
        setSimilarProducts(recs.similar);
        setComplementaryProducts(recs.complementary);
        setOtherProducts(recs.other);
      } else {
        setSimilarProducts([]);
        setComplementaryProducts([]);
        setOtherProducts([]);
      }
    } catch (err: any) {
      console.error("Failed to load product details:", err);
      if (!cachedItem) {
        setError(err?.message || "Failed to load product details. Please check your connection.");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProduct();
  }, [productId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const refreshActiveProduct = () => {
      if (document.visibilityState === "hidden") return;
      void loadProduct({ skipScroll: true });
    };
    window.addEventListener("focus", refreshActiveProduct);
    document.addEventListener("visibilitychange", refreshActiveProduct);
    return () => {
      window.removeEventListener("focus", refreshActiveProduct);
      document.removeEventListener("visibilitychange", refreshActiveProduct);
    };
  }, [productId]);

  useEffect(() => {
    return productService.subscribeCatalogUpdates?.((event) => {
      if (event.type === "product-updated" && event.product.id === productId) {
        setProduct(event.product);
      } else if (event.type === "product-removed" && event.productId === productId) {
        setProduct(null);
      }
      setSimilarProducts((prev) => applyCatalogUpdateToProductList(prev, event));
      setComplementaryProducts((prev) => applyCatalogUpdateToProductList(prev, event));
      setOtherProducts((prev) => applyCatalogUpdateToProductList(prev, event));
    });
  }, [productId]);

  const selectedOptionSnapshot = product
    ? (product.options[selectedOptIndex] ?? product.options[0])
    : undefined;
  const activeDetails = product
    ? resolveOptionDisplayDetails(product, selectedOptionSnapshot)
    : null;
  const activeReviewProductId = activeDetails?.reviewProductId;
  const activeReviewCount = activeDetails?.reviewCount ?? 0;
  const effectiveTab = activeTab === "reviews" && activeReviewCount > 0 ? "reviews" : "specs";

  useEffect(() => {
    setReviews([]);
  }, [productId, activeReviewProductId]);

  useEffect(() => {
    if (effectiveTab !== "reviews" || !activeReviewProductId) return;
    let cancelled = false;
    setReviewsLoading(true);
    void (productService.getProductReviews?.(activeReviewProductId) ?? Promise.resolve([]))
      .then((items) => {
        if (!cancelled) {
          setReviews(items);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setReviewsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveTab, activeReviewProductId, activeReviewCount]);

  if (loading) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreLoadingScreen routePath="/product" />
        <StoreHeader />
        <main className="mx-auto flex min-h-[calc(100dvh-5rem)] w-full max-w-[1320px] items-center px-margin-desktop pb-16 pt-20">
          <div className="animate-pulse flex w-full flex-col md:flex-row gap-8">
            <div className="md:w-1/2 aspect-square bg-surface-container-low rounded-3xl"></div>
            <div className="md:w-1/2 space-y-4">
              <div className="h-8 bg-surface-container-low rounded w-3/4"></div>
              <div className="h-4 bg-surface-container-low rounded w-1/2"></div>
              <div className="h-12 bg-surface-container-low rounded w-1/3"></div>
            </div>
          </div>
        </main>
        <StoreFooter />
        <BottomNav hideOnDesktop />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="w-full pt-20 max-w-[1320px] mx-auto px-margin-desktop py-16 text-center">
          <div className="w-16 h-16 rounded-full bg-error/10 text-error flex items-center justify-center text-3xl mx-auto mb-4">
            <span className="material-symbols-outlined text-[32px]">error</span>
          </div>
          <h2 className="text-2xl font-bold mb-2">Error Loading Product</h2>
          <p className="text-on-surface-variant mb-6 text-sm">{error}</p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void loadProduct()}
              className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-sm font-bold shadow-md cursor-pointer"
            >
              Retry
            </button>
            <Link
              to="/shop"
              className="bg-surface-container text-on-surface px-6 py-2.5 rounded-xl font-headline-sm text-sm font-bold shadow-sm"
            >
              Back to Catalog
            </Link>
          </div>
        </main>
        <StoreFooter />
        <BottomNav hideOnDesktop />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="w-full pt-20 max-w-[1320px] mx-auto px-margin-desktop py-16 text-center">
          <h2 className="text-2xl font-bold mb-4">Product Not Found</h2>
          <p className="text-on-surface-variant mb-6 text-sm">
            We couldn't locate the requested product in our harvest database.
          </p>
          <Link
            to="/shop"
            className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-sm font-bold shadow-md"
          >
            Back to Catalog
          </Link>
        </main>
        <StoreFooter />
        <BottomNav hideOnDesktop />
      </div>
    );
  }

  const currentOption = product.options[selectedOptIndex] || product.options[0];
  if (!currentOption || !activeDetails) return null;
  const images =
    currentOption.images && currentOption.images.length > 0
      ? currentOption.images
      : currentOption.imageUrl
        ? [currentOption.imageUrl]
        : product.images?.length > 0
          ? product.images
          : [product.imageUrl];
  const activeImage = images[activeImageIndex] || images[0] || product.imageUrl;
  const wishlisted = isWishlisted(product.id);
  const isVip = !!user?.isVIP;

  const currentPrice =
    isVip && currentOption.specialPrice ? currentOption.specialPrice : currentOption.offerPrice;

  const discountPercent =
    currentOption.mrp > currentPrice
      ? Math.round(((currentOption.mrp - currentPrice) / currentOption.mrp) * 100)
      : 0;

  const selectedOptionCartKey = buildCartKey(
    product.id,
    selectedOptIndex,
    currentOption.unit,
    currentOption.unitSize
  );
  const selectedVariantCartQty = (() => {
    const directQty = getItemQuantity?.(selectedOptionCartKey) ?? 0;
    if (directQty > 0) return directQty;

    const matchingItem = cartItems.find((item) => {
      if ((item.cartKey || item.id) === selectedOptionCartKey) return true;
      const matchesSourceProduct =
        Boolean(currentOption.sourceProductId) && item.productId === currentOption.sourceProductId;
      if (item.productId !== product.id && !matchesSourceProduct) return false;
      return (
        item.optionIndex === selectedOptIndex ||
        (item.unit === currentOption.unit &&
          String(item.unitSize) === String(currentOption.unitSize))
      );
    });
    return matchingItem?.quantity ?? 0;
  })();

  const totalProductCartQty = (() => {
    const relatedProductIds = new Set<string>([product.id]);
    for (const opt of product.options) {
      if (opt.sourceProductId) relatedProductIds.add(opt.sourceProductId);
    }
    return cartItems.reduce((sum, item) => {
      return relatedProductIds.has(item.productId) ? sum + item.quantity : sum;
    }, 0);
  })();

  const productInCartCount =
    selectedVariantCartQty > 0 ? selectedVariantCartQty : totalProductCartQty;

  const handleAddToCart = async () => {
    try {
      await addToCart(product, selectedOptIndex, quantity);
      triggerJustAddedToCart();
      toast.success(
        `Added ${quantity}x ${activeDetails.name} (${currentOption.unitSize}${currentOption.unit}) to cart`
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to add to cart");
    }
  };

  const handleToggleWishlist = async () => {
    try {
      const added = await toggleWishlist(product, selectedOptIndex);
      if (added === undefined) return false;
      if (added) {
        triggerWishlistAnimation();
        toast.success("Saved to your wishlist");
      } else {
        toast.info("Removed from wishlist");
      }
      return added;
    } catch (err: any) {
      toast.error(err.message || "Could not update wishlist");
      return false;
    }
  };

  const handleShareProduct = () => {
    setShareUrl(
      buildProductShareUrl({
        productId: selectedOptionSnapshot?.sourceProductId || product.id,
        origin: window.location.origin,
        referralCode: user?.referralCode || user?.id,
      })
    );
  };

  const openImageZoom = () => {
    if (!activeImage || imageError) return;
    setIsImageZoomOpen(true);
  };

  const sortedOptions = sortProductOptions(product.options);
  const normalizedProductType = activeDetails.productType?.trim().toLowerCase();
  const showNutrition =
    normalizedProductType === "veg" || normalizedProductType === "non-veg";
  const nutritionLabelMap: Record<string, string> = {
    energy: "Energy",
    mufa: "MUFA",
    pufa: "PUFA",
    cholesterol: "Trans Fats & Cholesterol",
    vitaminE: "Vitamin E",
    carbs: "Carbohydrates",
    protein: "Protein",
    fiber: "Dietary Fiber",
    fat: "Total Fat",
    vitamins: "Vitamins",
  };
  const activeNutritionEntries = activeDetails.nutrition
    ? Object.entries(activeDetails.nutrition).filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === "string" && entry[1].trim().length > 0
      )
    : [];
  const hasValidHsn =
    Boolean(activeDetails.hsnCode) && activeDetails.hsnCode!.trim() !== "0";

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
      <StoreHeader />

      <main className="w-full pt-20 bg-surface min-h-[calc(100vh-80px)]">
        {/* Breadcrumb Bar */}
        <div className="hidden w-full bg-surface-container-low border-b border-outline-variant/15 md:block">
          <div className="max-w-[1320px] mx-auto px-margin-desktop py-space-sm flex flex-wrap items-center justify-between gap-space-sm text-xs">
            <nav className="flex flex-wrap items-center gap-x-2 gap-y-1 text-on-surface-variant">
              <Link to="/" className="hover:text-primary transition-colors flex items-center gap-1">
                <span className="material-symbols-outlined text-[16px]">home</span>
                <span>Home</span>
              </Link>
              <span className="text-outline-variant font-bold">/</span>
              <Link
                to="/shop"
                search={{
                  category: activeDetails.categorySlug,
                } as any}
                className="hover:text-primary transition-colors"
              >
                {activeDetails.category}
              </Link>
              {activeDetails.subCategory &&
                activeDetails.subCategory !== activeDetails.category && (
                  <>
                    <span className="text-outline-variant font-bold">/</span>
                    <span className="text-on-surface-variant font-medium">
                      {activeDetails.subCategory}
                    </span>
                  </>
                )}
            </nav>
          </div>
        </div>

        {/* Product Showcase Section */}
        <section
          data-testid="product-hero-section"
          className="max-w-[1240px] w-full mx-auto px-margin-desktop pt-1.5 pb-3 md:py-6"
        >
          <div className="grid grid-cols-1 gap-2 md:gap-4 lg:grid-cols-12 lg:gap-5 items-start">
            {/* Gallery Column (Top half of mobile viewport) */}
            <div className="relative lg:col-span-5 flex flex-col lg:flex-row items-stretch lg:items-start gap-2 sm:gap-3">
              <div className="order-1 lg:order-2 relative min-w-0 w-full lg:flex-1 bg-surface-container-lowest rounded-3xl shadow-sm overflow-hidden group border border-outline-variant/20">
                <div
                  data-testid="product-hero-actions"
                  className="absolute right-2 top-2 z-20 flex flex-col items-center gap-1.5 sm:right-4 sm:top-4 sm:gap-2"
                >
                  <WishlistHeartButton
                    active={wishlisted}
                    onToggle={handleToggleWishlist}
                    size="md"
                    ariaLabel="Add to wishlist"
                    activeAriaLabel="Remove from wishlist"
                    className="flex h-8 w-8 sm:h-11 sm:w-11 items-center justify-center rounded-full border border-outline-variant/20 bg-surface-container-lowest/95 text-on-surface shadow-md transition-colors hover:bg-surface-container-low"
                  />
                  <button
                    type="button"
                    data-testid="product-hero-share-btn"
                    onClick={handleShareProduct}
                    aria-label={`Share ${activeDetails.name}`}
                    title="Share product"
                    className="flex h-8 w-8 sm:h-11 sm:w-11 items-center justify-center rounded-full border border-outline-variant/20 bg-surface-container-lowest/95 text-on-surface-variant shadow-md transition-colors hover:bg-surface-container-low hover:text-primary cursor-pointer"
                  >
                    <ShareArrowIcon className="h-[22px] w-[22px] sm:h-5 sm:w-5" />
                  </button>
                </div>

                {/* Main Large Image */}
                <div
                  data-testid="product-main-image-trigger"
                  className={`relative w-full ${
                    cartCount > 0
                      ? "h-[calc((100dvh-11rem)/2)] min-h-[180px] max-h-[340px]"
                      : "h-[calc((100dvh-8.75rem)/2)] min-h-[210px] max-h-[430px]"
                  } md:h-auto md:max-h-none md:aspect-square flex items-center justify-center p-2 sm:p-6 bg-white transition-all overflow-hidden cursor-zoom-in [touch-action:pan-y]`}
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${activeDetails.name} image zoom`}
                  onClick={() => {
                    if (imageSwipeRef.current) {
                      imageSwipeRef.current = false;
                      return;
                    }
                    openImageZoom();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openImageZoom();
                    }
                  }}
                  onTouchStart={(event) => {
                    imageSwipeRef.current = false;
                    if (event.touches.length !== 1) {
                      inlineTouchStartRef.current = null;
                      return;
                    }
                    const touch = event.changedTouches[0];
                    if (!touch) return;
                    inlineTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
                  }}
                  onTouchEnd={(event) => {
                    const start = inlineTouchStartRef.current;
                    inlineTouchStartRef.current = null;
                    if (!start || images.length < 2) return;

                    const touch = event.changedTouches[0];
                    if (!touch) return;
                    const deltaX = touch.clientX - start.x;
                    const deltaY = touch.clientY - start.y;
                    if (Math.abs(deltaX) < 40 || Math.abs(deltaX) <= Math.abs(deltaY)) return;

                    imageSwipeRef.current = true;
                    setActiveImageIndex((currentIndex) =>
                      (currentIndex + (deltaX < 0 ? 1 : -1) + images.length) % images.length
                    );
                    setImageError(false);
                  }}
                >
                  {activeImage && !imageError ? (
                    <SmartImage
                      src={activeImage}
                      alt={activeDetails.name}
                      priority="high"
                      wrapperClassName="w-full h-full flex items-center justify-center pointer-events-none"
                      className="w-full h-full object-contain transition-transform duration-300 ease-out drop-shadow-md select-none pointer-events-none lg:w-[96%] lg:h-[96%]"
                      onError={() => setImageError(true)}
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-outline gap-2 p-6 select-none">
                      <span className="material-symbols-outlined text-[64px] text-outline-variant">
                        inventory_2
                      </span>
                      <span className="text-xs font-semibold text-on-surface-variant font-mono">
                        {activeDetails.name}
                      </span>
                    </div>
                  )}
                  <WishlistImageAnimationOverlay active={showWishlistAnimation} />
                </div>
              </div>

              {/* Front/back and alternate image dot navigation */}
              {images.length > 1 && (
                <div
                  role="group"
                  aria-label="Product images"
                  className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full bg-surface-container-lowest/20 shadow-sm backdrop-blur-sm"
                >
                  {images.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setActiveImageIndex(idx);
                        setImageError(false);
                      }}
                      aria-label={`Show ${idx === 0 ? "front" : idx === 1 ? "back" : `image ${idx + 1}`}`}
                      aria-pressed={activeImageIndex === idx}
                      className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full transition-all ${
                          activeImageIndex === idx
                            ? "scale-110 bg-primary"
                            : "bg-outline-variant hover:bg-primary/60"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Product Meta Column (Bottom half on mobile) */}
            <div className="flex min-w-0 flex-col gap-1.5 sm:gap-3 lg:col-span-7">
              {/* Brand & Title */}
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  {activeDetails.brand && (
                    <span className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-0.5 sm:py-1 rounded-full bg-primary/10 text-primary font-headline-sm text-[10px] sm:text-xs font-bold uppercase tracking-wider">
                      {activeDetails.brand}
                    </span>
                  )}
                  {currentOption.stock > 0 ? (
                    <span className="text-[10px] sm:text-xs font-semibold text-primary flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-primary animate-pulse"></span>
                      In Stock
                    </span>
                  ) : (
                    <span className="text-[10px] sm:text-xs font-semibold text-outline flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-outline"></span>
                      Out of Stock
                    </span>
                  )}
                </div>

                <h1 className="font-headline-lg text-lg sm:text-xl md:text-2xl text-on-surface font-extrabold tracking-tight leading-tight">
                  {t(activeDetails.name, activeDetails.tamilName)}
                </h1>
                <MobileExpandableDescription description={activeDetails.description} />

                {/* Rating Badge (Hidden when unverified) */}
                {typeof activeDetails.rating === "number" &&
                  typeof activeDetails.reviewCount === "number" &&
                  activeDetails.rating > 0 &&
                  activeDetails.reviewCount > 0 &&
                  !Number.isNaN(activeDetails.rating) &&
                  !Number.isNaN(activeDetails.reviewCount) && (
                  <div data-testid="product-details-rating" className="flex items-center gap-3 pt-0.5">
                    <div className="inline-flex items-center gap-1 bg-primary text-on-primary px-2.5 py-0.5 sm:py-1 rounded-lg font-headline-sm text-xs font-bold shadow-sm">
                      <span>{activeDetails.rating}</span>
                      <span
                        className="material-symbols-outlined text-[14px]"
                        style={{ fontVariationSettings: "'FILL' 1" }}
                      >
                        star
                      </span>
                    </div>
                    <span className="text-xs text-on-surface-variant font-medium">
                      <strong className="text-on-surface font-semibold">
                        {activeDetails.reviewCount}
                      </strong>{" "}
                      Verified Ratings
                    </span>
                  </div>
                )}
              </div>

              {/* Pack Size / Variant Selector */}
              <div className="flex flex-col gap-1.5 sm:gap-2">
                <div className="flex items-center justify-between">
                  <label className="font-headline-sm text-[11px] sm:text-xs font-bold text-on-surface uppercase tracking-wider">
                    Selected Pack Size:{" "}
                    <span className="text-[11px] sm:text-xs text-primary font-bold lowercase">
                      {currentOption.unitSize}{currentOption.unit}
                    </span>
                  </label>
                </div>
                <div
                  data-testid="pack-size-selector"
                  className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-none sm:flex-wrap"
                >
                  {sortedOptions.map(({ option: opt, originalIndex }) => {
                    const optionPrice =
                      isVip && opt.specialPrice ? opt.specialPrice : opt.offerPrice;
                    return (
                      <button
                        key={`${originalIndex}-${opt.unitSize}-${opt.unit}`}
                        type="button"
                        onClick={() => {
                          setSelectedOptIndex(originalIndex);
                          setActiveImageIndex(0);
                          setImageError(false);
                          setQuantity((prev) =>
                            opt.stock > 0 ? Math.max(1, Math.min(prev, opt.stock)) : 1
                          );
                        }}
                        className={`min-w-[102px] sm:min-w-[120px] shrink-0 text-center px-2.5 py-1 sm:p-2.5 rounded-xl transition-all flex flex-col justify-center shadow-sm cursor-pointer border ${
                          selectedOptIndex === originalIndex
                            ? "bg-primary/10 border-2 border-primary"
                            : "bg-surface-container-lowest border-outline-variant hover:bg-surface-container"
                        }`}
                      >
                        <span className="font-headline-sm text-[14px] sm:text-sm font-bold text-on-surface leading-tight mb-1">
                          {opt.unitSize}{opt.unit}
                        </span>
                        <span className="font-headline-sm text-[14px] sm:text-sm font-bold text-green-900 leading-tight whitespace-nowrap">
                          ₹{optionPrice}
                          {/* {opt.mrp > optionPrice && (
                            <span className="ml-1 text-[10px] font-medium text-outline line-through">
                              ₹{opt.mrp}
                            </span>
                          )} */}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Price Card */}
              <div className="flex flex-col gap-1.5 rounded-2xl border border-outline-variant/20 bg-surface-container-lowest px-3 py-1.5 shadow-sm sm:rounded-3xl sm:p-5">
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                    {currentOption.mrp > currentPrice && (
                      <span className="font-price-mrp text-[18px] sm:text-sm text-outline line-through">
                        MRP ₹{currentOption.mrp}
                      </span>
                    )}
                    <span className="font-price-hero text-xl sm:text-2xl font-extrabold text-on-surface tracking-tight">
                      ₹{currentPrice}
                    </span>
                  </div>
                  {discountPercent > 0 && (
                    <span className="inline-flex w-fit items-center rounded-full bg-tertiary-container px-2 py-0.5 font-label-badge text-[10px] font-bold text-on-tertiary-container sm:px-2.5 sm:text-xs">
                      {discountPercent}% OFF (Save ₹{currentOption.mrp - currentPrice})
                    </span>
                  )}
                </div>

                {/* VIP Price Highlight Box */}
                {currentOption.specialPrice && (
                  <div className="flex items-center justify-between p-2 sm:p-3 rounded-xl sm:rounded-2xl bg-secondary-fixed/30 text-on-secondary-fixed border border-secondary-fixed/50">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-secondary text-on-secondary flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-[16px] sm:text-[18px]">
                          workspace_premium
                        </span>
                      </div>
                      <div>
                        <div className="font-headline-sm text-[11px] sm:text-xs font-bold leading-tight">
                          Sriman VIP Price: ₹{currentOption.specialPrice}
                        </div>
                        <div className="text-[10px] sm:text-[11px] text-on-secondary-fixed-variant">
                          {isVip
                            ? "Active VIP discount applied to your account"
                            : "Unlock extra savings + 2X Smart Coins"}
                        </div>
                      </div>
                    </div>
                    {!isVip && (
                      <Link
                        to="/vip"
                        className="px-2.5 py-1 bg-secondary text-on-secondary rounded-lg font-headline-sm text-[10px] sm:text-[11px] font-bold shrink-0"
                      >
                        Join VIP
                      </Link>
                    )}
                  </div>
                )}
              </div>

              {/* Delivery ETA Pill */}
              <div className="hidden sm:flex p-2.5 sm:p-3 rounded-2xl bg-primary-fixed/20 items-center justify-between gap-2 border border-primary/10">
                <div className="flex items-center gap-2 text-on-primary-fixed">
                  <span className="material-symbols-outlined text-primary text-[20px] sm:text-[22px]">
                    electric_moped
                  </span>
                  <div>
                    <span className="font-headline-sm text-[10px] sm:text-xs font-bold block">
                      Express Delivery in 60 Minutes
                    </span>
                    <span className="text-[10px] sm:text-[11px] text-on-surface-variant">
                      Gobichettipalayam & Kasipalayam local hub
                    </span>
                  </div>
                </div>
                <span className="font-label-badge text-[10px] sm:text-xs bg-primary text-on-primary px-2 sm:px-2.5 py-1 rounded-md font-bold shrink-0">
                  FREE on ₹499+
                </span>
              </div>

              {/* Quantity Stepper & Add to Cart Buttons */}
              <div className="flex flex-row items-center gap-2 pt-0.5 sm:flex-col sm:items-stretch sm:gap-2">
                <div className="flex w-full items-center gap-2">
                  {/* Stepper (only when in stock) */}
                  {currentOption.stock > 0 && (
                    <div className="flex h-10 shrink-0 items-center rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-0.5 shadow-sm sm:h-auto sm:rounded-2xl sm:p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setQuantity((q) => Math.max(1, q - 1));
                          triggerQtyJustPopped();
                        }}
                        aria-label="Decrease quantity"
                        className="w-9 h-9 rounded-xl bg-primary hover:bg-surface-container text-on-surface font-extrabold text-lg flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-white text-[18px]">remove</span>
                      </button>
                      <span
                        data-testid="product-quantity-value"
                        className={`w-8 sm:w-9 text-center font-headline-sm text-sm font-extrabold text-on-surface ${
                          qtyJustPopped ? "action-qty-pop" : ""
                        }`}
                      >
                        {quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setQuantity((q) => Math.min(currentOption.stock, q + 1));
                          triggerQtyJustPopped();
                        }}
                        aria-label="Increase quantity"
                        className="w-9 h-9 rounded-xl bg-primary hover:bg-surface-container text-on-surface font-extrabold text-lg flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-white text-[18px]">add</span>
                      </button>
                    </div>
                  )}

                  {/* Primary Add to Cart Button */}
                  {currentOption.stock > 0 ? (
                    <button
                      type="button"
                      onClick={handleAddToCart}
                      aria-label={
                        productInCartCount > 0
                          ? `Add to Cart • ₹${currentPrice * quantity} (${productInCartCount} in cart)`
                          : `Add to Cart • ₹${currentPrice * quantity}`
                      }
                      className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2.5 font-headline-sm text-xs font-bold shadow-md transition-all hover:shadow-lg active:scale-[0.98] cursor-pointer sm:rounded-2xl sm:px-4 sm:py-2.5 sm:text-sm sm:gap-2 ${
                        justAddedToCart
                          ? "action-pop-sparkle bg-emerald-600 text-white hover:bg-emerald-700"
                          : "bg-primary text-on-primary hover:bg-primary-container"
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px] sm:text-[20px]">
                        {justAddedToCart ? "check_circle" : "shopping_bag"}
                      </span>
                      <span>
                        {justAddedToCart
                          ? "Added to Cart ✓"
                          : `Add to Cart • ₹${currentPrice * quantity}`}
                      </span>
                      {!justAddedToCart && productInCartCount > 0 && (
                        <span
                          data-testid="product-in-cart-count"
                          className="ml-0.5 inline-flex items-center rounded-xs bg-white/20 px-1.5 py-0.5 text-[14px] font-black leading-none text-white sm:px-2 sm:text-[11px]"
                        >
                          {productInCartCount} in cart
                        </span>
                      )}
                    </button>
                  ) : (
                    <button
                      disabled
                      className="flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-outline-variant/30 bg-surface-container px-3 py-2.5 font-headline-sm text-xs font-bold text-outline cursor-not-allowed select-none sm:rounded-2xl sm:px-4 sm:py-2.5 sm:text-sm sm:gap-2"
                    >
                      <span className="material-symbols-outlined text-[18px] sm:text-[20px]">block</span>
                      <span>Currently Out of Stock</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Deep Details Tabs (Specs, Reviews) */}
        <section className="w-full py-4 sm:py-10 border-t border-outline-variant/15 mt-2">
          <div className="max-w-[1320px] mx-auto px-margin-desktop">
            <div className="rounded-3xl border border-primary/15 sm:p-6 lg:p-8 shadow-sm">
            {/* Specifications dropdown and reviews tab */}
            <div className="flex flex-col items-stretch gap-2 pb-5">
              <button
                type="button"
                aria-expanded={effectiveTab === "specs" && isSpecsOpen}
                aria-controls="product-specifications-panel"
                onClick={() => {
                  if (effectiveTab !== "specs") {
                    setActiveTab("specs");
                    setIsSpecsOpen(true);
                  } else {
                    setIsSpecsOpen((open) => !open);
                  }
                }}
                className="w-full flex items-center justify-between gap-3 rounded-2xl bg-surface-container-lowest px-4 py-3 text-left font-headline-sm text-sm sm:text-base font-bold text-on-surface shadow-sm border border-primary/20 transition-colors hover:bg-surface-container-low cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="material-symbols-outlined shrink-0 text-primary text-[20px]">inventory_2</span>
                  <span>
                    {showNutrition
                      ? "Product Specifications & Nutrition"
                      : "Product Specifications"}
                  </span>
                </span>
                <span className="material-symbols-outlined shrink-0 text-primary transition-transform duration-200">
                  {effectiveTab === "specs" && isSpecsOpen ? "expand_less" : "expand_more"}
                </span>
              </button>
              {typeof activeDetails.reviewCount === "number" &&
                activeDetails.reviewCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("reviews")}
                    className={`self-start max-w-full px-4 py-2 rounded-full font-headline-sm text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                      effectiveTab === "reviews"
                        ? "bg-primary text-white shadow-sm"
                        : "bg-surface-container-low text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    Verified Customer Reviews ({activeDetails.reviewCount})
                  </button>
                )}
            </div>

            {/* Specifications & Nutrition Content */}
            <div
              id="product-specifications-panel"
              aria-hidden={effectiveTab !== "specs" || !isSpecsOpen}
              className={
                effectiveTab === "specs" && isSpecsOpen
                  ? `grid grid-cols-1 ${showNutrition ? "md:grid-cols-2 " : ""}gap-4`
                  : "hidden"
              }
            >
                <div
                  data-testid="product-specifications-details"
                  className="bg-surface-container-lowest p-4 sm:p-5 rounded-2xl border border-primary/15 shadow-sm"
                >
                  <h3 className="flex items-center gap-2 mb-3 font-headline-sm text-sm sm:text-base font-bold text-on-surface">
                    <span className="material-symbols-outlined text-primary text-[20px]">inventory_2</span>
                    Product Details
                  </h3>
                  <div className="space-y-2 text-xs sm:text-sm">
                    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                      <span className="text-on-surface-variant">Pack Size</span>
                      <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                        {currentOption.unitSize} {currentOption.unit}
                      </span>
                    </div>
                    {activeDetails.brand && (
                      <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                        <span className="text-on-surface-variant">Brand</span>
                        <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                          {activeDetails.brand}
                        </span>
                      </div>
                    )}
                    {activeDetails.subCategory && (
                      <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                        <span className="text-on-surface-variant">Subcategory</span>
                        <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                          {activeDetails.subCategory}
                        </span>
                      </div>
                    )}
                    {activeDetails.productType && (
                      <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                        <span className="text-on-surface-variant">Dietary Type</span>
                        <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                          {activeDetails.productType === "non-veg" ? "Non-Veg" : "Veg"}
                        </span>
                      </div>
                    )}
                    {activeDetails.origin && (
                      <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                        <span className="text-on-surface-variant">Origin</span>
                        <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                          {activeDetails.origin}
                        </span>
                      </div>
                    )}
                    {activeDetails.extraction && (
                      <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                        <span className="text-on-surface-variant">Method</span>
                        <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                          {activeDetails.extraction}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                      <span className="text-on-surface-variant">Shelf Life</span>
                      <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                        {activeDetails.shelfLife || "6 Months from Press Date"}
                      </span>
                    </div>
                    <div
                      className={`flex items-center justify-between gap-3 py-1.5 ${
                        hasValidHsn ||
                        typeof activeDetails.gstRate === "number" ||
                        activeDetails.ingredients ||
                        activeDetails.benefits ||
                        activeDetails.usage
                          ? "border-b border-outline-variant/15"
                          : ""
                      }`}
                    >
                      <span className="text-on-surface-variant">FSSAI Certified</span>
                      <span className="max-w-[60%] break-words font-bold text-primary font-mono text-right">
                        {activeDetails.fssaiNumber || "#12421008000412"}
                      </span>
                    </div>
                    {hasValidHsn && (
                      <div
                        className={`flex items-center justify-between gap-3 py-1.5 ${
                          typeof activeDetails.gstRate === "number" ||
                          activeDetails.ingredients ||
                          activeDetails.benefits ||
                          activeDetails.usage
                            ? "border-b border-outline-variant/15"
                            : ""
                        }`}
                      >
                        <span className="text-on-surface-variant">HSN Code</span>
                        <span className="max-w-[60%] break-words font-bold text-on-surface font-mono text-right">
                          {activeDetails.hsnCode}
                        </span>
                      </div>
                    )}
                    {typeof activeDetails.gstRate === "number" && (
                      <div
                        className={`flex items-center justify-between gap-3 py-1.5 ${
                          activeDetails.ingredients ||
                          activeDetails.benefits ||
                          activeDetails.usage
                            ? "border-b border-outline-variant/15"
                            : ""
                        }`}
                      >
                        <span className="text-on-surface-variant">GST Rate</span>
                        <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                          {activeDetails.gstRate}%
                        </span>
                      </div>
                    )}
                    {activeDetails.ingredients && (
                      <div className="py-1.5 border-b border-outline-variant/15 last:border-b-0">
                        <span className="block text-on-surface-variant mb-0.5">Ingredients</span>
                        <p className="font-medium text-on-surface leading-relaxed break-words">
                          {activeDetails.ingredients}
                        </p>
                      </div>
                    )}
                    {activeDetails.benefits && (
                      <div className="py-1.5 border-b border-outline-variant/15 last:border-b-0">
                        <span className="block text-on-surface-variant mb-0.5">Benefits</span>
                        <p className="font-medium text-on-surface leading-relaxed break-words">
                          {activeDetails.benefits}
                        </p>
                      </div>
                    )}
                    {activeDetails.usage && (
                      <div className="py-1.5">
                        <span className="block text-on-surface-variant mb-0.5">Usage</span>
                        <p className="font-medium text-on-surface leading-relaxed break-words">
                          {activeDetails.usage}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {showNutrition && (
                  <div
                    data-testid="product-specifications-nutrition"
                    className="bg-surface-container-lowest p-4 sm:p-5 rounded-2xl border border-primary/15 shadow-sm"
                  >
                    <h3 className="flex items-center gap-2 mb-3 font-headline-sm text-sm sm:text-base font-bold text-on-surface">
                      <span className="material-symbols-outlined text-secondary text-[20px]">nutrition</span>
                      Nutrition Facts
                    </h3>
                    <div className="space-y-2 text-xs sm:text-sm">
                      {activeNutritionEntries.length > 0 ? (
                        activeNutritionEntries.map(([key, value], idx) => (
                          <div
                            key={key}
                            className={`flex items-center justify-between gap-3 py-1.5 ${
                              idx < activeNutritionEntries.length - 1
                                ? "border-b border-outline-variant/15"
                                : ""
                            }`}
                          >
                            <span className="text-on-surface-variant">
                              {nutritionLabelMap[key] ||
                                key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}
                            </span>
                            <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                              {value}
                            </span>
                          </div>
                        ))
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                            <span className="text-on-surface-variant">Energy</span>
                            <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                              900 kcal
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                            <span className="text-on-surface-variant">MUFA</span>
                            <span className="max-w-[60%] break-words font-bold text-primary text-right">
                              48.2 g (Heart Healthy)
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 py-1.5 border-b border-outline-variant/15">
                            <span className="text-on-surface-variant">Trans Fats & Cholesterol</span>
                            <span className="max-w-[60%] break-words font-bold text-primary text-right">
                              0.00 mg (Zero)
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 py-1.5">
                            <span className="text-on-surface-variant">Vitamin E</span>
                            <span className="max-w-[60%] break-words font-bold text-on-surface text-right">
                              15.7 mg
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
            </div>

            {/* Tab 3: Reviews */}
            {effectiveTab === "reviews" &&
              typeof activeDetails.reviewCount === "number" &&
              activeDetails.reviewCount > 0 && (
                <div className="space-y-4 max-w-3xl" data-testid="product-reviews-list">
                  {reviewsLoading && reviews.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-surface-container-low border border-outline-variant/20 text-xs text-on-surface-variant">
                      Loading verified customer reviews…
                    </div>
                  ) : reviews.length > 0 ? (
                    reviews.map((review) => {
                      const initials = review.customerName
                        .split(/\s+/)
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase() || "")
                        .join("") || "VC";
                      const parsedDate = review.createdAt ? new Date(review.createdAt) : null;
                      const dateText =
                        parsedDate && !Number.isNaN(parsedDate.getTime())
                          ? parsedDate.toLocaleDateString("en-IN", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })
                          : "";
                      return (
                        <div
                          key={review.id}
                          className="p-4 rounded-2xl bg-surface-container-low border border-outline-variant/20"
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-full bg-primary text-white font-bold flex items-center justify-center text-xs">
                                {initials}
                              </div>
                              <div>
                                <span className="font-headline-sm text-xs font-bold block">
                                  {review.customerName}
                                </span>
                                <span className="text-[11px] text-primary flex items-center gap-1 font-semibold">
                                  <span className="material-symbols-outlined text-[13px]">verified</span>
                                  Verified Buyer
                                  {review.city ? ` • ${review.city}` : ""}
                                  {review.variantLabel ? ` • ${review.variantLabel}` : ""}
                                </span>
                              </div>
                            </div>
                            {dateText && (
                              <span className="text-[11px] text-on-surface-variant">{dateText}</span>
                            )}
                          </div>
                          <div className="flex text-[#fea619] mb-2">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <span
                                key={star}
                                className={`material-symbols-outlined text-[16px] ${
                                  star <= review.rating ? "text-[#fea619]" : "text-outline-variant"
                                }`}
                                style={{
                                  fontVariationSettings:
                                    star <= review.rating ? "'FILL' 1" : "'FILL' 0",
                                }}
                              >
                                star
                              </span>
                            ))}
                          </div>
                          <p className="text-xs text-on-surface-variant leading-relaxed">
                            {review.comment ||
                              `Rated ${review.rating} out of 5 on delivered Order #${review.orderId}.`}
                          </p>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-4 rounded-2xl bg-surface-container-low border border-outline-variant/20 text-xs text-on-surface-variant">
                      Rated <strong className="text-on-surface">{activeDetails.rating}★</strong> across{" "}
                      <strong className="text-on-surface">{activeDetails.reviewCount}</strong> verified delivered order
                      {activeDetails.reviewCount === 1 ? "" : "s"}.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Section 1: Similar Products (Traditional Alternatives) */}
        {similarProducts.length > 0 && (
          <section className="deferred-section max-w-[1320px] w-full mx-auto px-margin-desktop mt-2">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-2">
              <div className="flex flex-col">
                <h3 className="font-headline-lg text-2xl font-extrabold text-on-surface tracking-tight">
                  Similar Products
                </h3>
              </div>
              <Link
                to="/shop"
                search={{ category: product.categorySlug } as any}
                className="font-label-button text-primary hover:underline font-bold flex items-center gap-1 text-sm"
              >
                <span>View all {product.category}</span>
                <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </Link>
            </div>
            <div
              className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-3 scrollbar-none"
              style={{ overscrollBehaviorX: "contain" }}
            >
              {similarProducts.map((p) => (
                <div
                  key={p.id}
                  data-product-card
                  className="w-[min(44vw,190px)] shrink-0 snap-start sm:w-[190px] lg:w-[180px]"
                >
                  <ProductCard product={p} className="h-full" readOnly={false} />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Section 2: Frequently Bundled / Complete Your Traditional Kitchen Basket */}
        {complementaryProducts.length > 0 && (
          <section className="deferred-section max-w-[1320px] w-full mx-auto px-margin-desktop py-space-2xl border-t border-outline-variant/15">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-space-sm mb-space-lg">
              <div className="flex flex-col">
                <span className="font-label-badge uppercase tracking-wider text-secondary font-bold text-xs">
                  Frequently Bundled
                </span>
                <h3 className="font-headline-lg text-2xl font-extrabold text-on-surface tracking-tight">
                  Complete Your Kitchen Basket
                </h3>
              </div>
              <Link
                to="/shop"
                className="font-label-button text-primary hover:underline font-bold flex items-center gap-1 text-sm"
              >
                <span>View all Staples</span>
                <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </Link>
            </div>
            <div
              className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-3 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-space-md sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5 xl:grid-cols-6"
              style={{ overscrollBehaviorX: "contain" }}
            >
              {complementaryProducts.map((p) => (
                <div
                  key={p.id}
                  data-product-card
                  className="w-[min(44vw,190px)] shrink-0 snap-start sm:w-auto"
                >
                  <ProductCard product={p} className="h-full" readOnly={false} />
                </div>
              ))}
            </div>
          </section>
        )}

        

        {otherProducts.length > 0 && (
          <section className="deferred-section max-w-[1320px] w-full mx-auto px-margin-desktop mt-2 sm:py-8">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="min-w-0 text-xl sm:text-2xl font-extrabold text-on-surface tracking-tight">
                Other Products
              </h2>
              <Link
                to="/shop"
                className="shrink-0 text-xs sm:text-sm font-bold text-primary hover:underline"
              >
                Browse all
              </Link>
            </div>
            <div
              className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-3 scrollbar-none"
              style={{ overscrollBehaviorX: "contain" }}
            >
              {otherProducts.map((otherProduct) => (
                <div
                  key={otherProduct.id}
                  className="w-[min(44vw,190px)] shrink-0 snap-start sm:w-[190px] lg:w-[180px]"
                >
                  <ProductCard
                    product={otherProduct}
                    className="h-full"
                    readOnly={false}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

      </main>

      {isImageZoomOpen && Boolean(activeImage) && !imageError && (
        <Suspense fallback={null}>
          <LazyProductImageZoomModal
            isOpen
            images={images}
            activeIndex={activeImageIndex}
            productName={activeDetails.name}
            onChangeIndex={(nextIndex) => {
              setActiveImageIndex(nextIndex);
              setImageError(false);
            }}
            onClose={() => setIsImageZoomOpen(false)}
          />
        </Suspense>
      )}

      <ProductShareDialog
        isOpen={Boolean(shareUrl)}
        productName={activeDetails.name}
        shareUrl={shareUrl}
        onClose={() => setShareUrl("")}
      />

      <StoreFooter />
      <BottomNav hideOnDesktop />
    </div>
  );
}

function MobileExpandableDescription({ description }: { description: string }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);
  const descriptionRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    setIsExpanded(false);
  }, [description]);

  useEffect(() => {
    const el = descriptionRef.current;
    const trimmed = (description || "").trim();
    if (!trimmed) {
      setIsTruncated(false);
      return;
    }

    const measure = () => {
      if (!el || isExpanded) return;
      const overflows =
        el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
      setIsTruncated(overflows || trimmed.length > 48);
    };

    measure();
    if (typeof ResizeObserver === "undefined" || !el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [description, isExpanded]);

  const trimmedDescription = (description || "").trim();
  if (!trimmedDescription) return null;

  const showToggle = isExpanded || isTruncated || trimmedDescription.length > 48;

  return (
    <>
      <div className="sm:hidden">
        <div className={isExpanded ? "space-y-1" : "flex items-baseline gap-1.5"}>
          <p
            ref={descriptionRef}
            className={`font-body-md text-xs text-on-surface-variant leading-relaxed ${
              isExpanded ? "" : "min-w-0 flex-1 line-clamp-1"
            }`}
          >
            {description}
          </p>
          {showToggle && (
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={() => setIsExpanded((expanded) => !expanded)}
              className="shrink-0 text-xs font-bold text-primary cursor-pointer"
            >
              {isExpanded ? "Show less" : "More"}
            </button>
          )}
        </div>
      </div>
      <p className="hidden font-body-md text-sm text-on-surface-variant leading-relaxed sm:block">
        {description}
      </p>
    </>
  );
}
