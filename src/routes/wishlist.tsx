import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { createFileRoute, Link } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { OrderProductImage } from "../components/product/OrderProductImage";
import { ProductNameSlider } from "../components/product/ProductNameSlider";
import { WishlistHeartButton } from "../components/product/WishlistHeartButton";
import {
  WishlistImageAnimationOverlay,
  WISHLIST_IMAGE_ANIMATION_DURATION_MS,
} from "../components/product/WishlistImageAnimationOverlay";
import { useTransientValue } from "../hooks/useTransientAction";
import { ScrollableListContainer } from "../components/ui/ScrollableListContainer";
import { SmartImage } from "../components/ui/SmartImage";
import { productService } from "../services/productService";
import type { Wishlist, WishlistProduct, Product } from "../types";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { useWishlist } from "../context/WishlistContext";
import { calculateComplementaryScore, hasAvailableStock } from "../lib/recommendationUtils";
import { toast } from "sonner";
import { authManager } from "../services/authAdapter";

export const Route = createFileRoute("/wishlist")({
  head: () => ({
    meta: [
      { title: "Wishlist & Curated Collections — Sriman Smart Store" },
      {
        name: "description",
        content:
          "Save your favorite staples and seasonal produce for frictionless replenishment and rapid 60-min delivery.",
      },
    ],
  }),
  component: WishlistPage,
});

type SortOption = "recent" | "price_asc" | "price_desc" | "savings" | "name";

function wishlistEntryTime(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") {
    return value.toMillis();
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function WishlistPage() {
  const { user, isLoading: authLoading, isResolvingIdentity } = useAuth();
  const { addToCart, refreshCart } = useCart();
  const {
    wishlistItems,
    wishlists,
    activeWishlistId,
    setActiveWishlistId,
    isLoading,
    error: wishlistError,
    isWishlisted,
    toggleWishlist,
    removeWishlistItem,
    moveAllInStockToCart,
    createCollection,
    renameCollection,
    deleteCollection,
    moveItemToCollection,
    refreshWishlist,
  } = useWishlist();

  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("recent");
  const [isFolderMenuOpen, setIsFolderMenuOpen] = useState(false);

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isCreatingCollection, setIsCreatingCollection] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createDesc, setCreateDesc] = useState("");

  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [renameDesc, setRenameDesc] = useState("");

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const [movingItemId, setMovingItemId] = useState<string | null>(null);
  const [justWishlistedProdId, triggerJustWishlistedProd] = useTransientValue<string>(
    WISHLIST_IMAGE_ANIMATION_DURATION_MS,
  );

  useEffect(() => {
    if (activeWishlistId === "all" && wishlists.length > 0) {
      setActiveWishlistId(wishlists[0].id);
    }
  }, [activeWishlistId, setActiveWishlistId, wishlists]);

  // Load catalog products for current stock status, variant options & recommendations
  useEffect(() => {
    let isMounted = true;
    async function loadCatalog() {
      try {
        const prods = await productService.getProducts();
        if (isMounted) {
          setAllProducts(prods || []);
        }
      } catch (err) {
        console.error("Failed to load catalog products:", err);
      } finally {
        if (isMounted) {
          setLoadingCatalog(false);
        }
      }
    }
    loadCatalog();
    return () => {
      isMounted = false;
    };
  }, []);

  // Filter items by active collection folder
  const currentFolderItems = useMemo(() => {
    if (activeWishlistId === "all") {
      return wishlistItems.filter((item) => item.wishlistId === "all");
    }
    return wishlistItems.filter((i) => i.wishlistId === activeWishlistId);
  }, [wishlistItems, activeWishlistId]);

  // Collection counts mapping for folder badges
  const collectionCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const wl of wishlists) {
      map[wl.id] = wishlistItems.filter((i) => i.wishlistId === wl.id).length;
    }
    return map;
  }, [wishlists, wishlistItems]);

  // Compute live stock & catalog metadata for each saved item
  const enrichedItems = useMemo(() => {
    return currentFolderItems.map((item) => {
      const catalogProd = allProducts.find((p) => p.id === item.productId);
      const savedVariant = item.variantName?.trim().toLowerCase();
      const matchingIndex = catalogProd?.options?.findIndex((candidate) =>
        `${candidate.unitSize} ${candidate.unit}`.trim().toLowerCase() === savedVariant
      ) ?? -1;
      const optionIndex = matchingIndex >= 0 ? matchingIndex : 0;
      const opt = catalogProd?.options?.[optionIndex] || catalogProd?.options?.[0];
      const stock = opt?.stock ?? 0;
      const inStock = stock > 0 && catalogProd?.isActive !== false && item.isActive !== false;
      const mrp = opt?.mrp ?? item.mrp;
      const price = user?.isVIP && opt?.specialPrice && opt.specialPrice > 0
        ? opt.specialPrice
        : (opt?.offerPrice ?? item.price);
      const savings = Math.max(0, mrp - price);
      const discountPercent = mrp > 0 && savings > 0 ? Math.round((savings / mrp) * 100) : 0;
      const tag = catalogProd?.tags?.[0] || catalogProd?.category || "STAPLE";

      return {
        ...item,
        id: item.productId,
        optionIndex,
        name: catalogProd?.name || item.name,
        image: catalogProd?.imageUrl || item.image,
        unit: opt?.unit || item.unit,
        unitSize: opt?.unitSize || item.unitSize,
        catalogProd,
        stock,
        inStock,
        mrp,
        price,
        savings,
        discountPercent,
        tag,
      };
    });
  }, [currentFolderItems, allProducts, user?.isVIP]);

  // Filter by search query
  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return enrichedItems;
    const q = searchQuery.toLowerCase().trim();
    return enrichedItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.unit.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q)
    );
  }, [enrichedItems, searchQuery]);

  // Sort items
  const sortedItems = useMemo(() => {
    const list = [...filteredItems];
    switch (sortBy) {
      case "price_asc":
        return list.sort((a, b) => a.price - b.price);
      case "price_desc":
        return list.sort((a, b) => b.price - a.price);
      case "savings":
        return list.sort((a, b) => b.savings - a.savings);
      case "name":
        return list.sort((a, b) => a.name.localeCompare(b.name));
      case "recent":
      default:
        return list.sort((a, b) => wishlistEntryTime(b.addedAt) - wishlistEntryTime(a.addedAt));
    }
  }, [filteredItems, sortBy]);

  // Active in-stock count for the batch cart CTA
  const inStockCount = useMemo(() => {
    return enrichedItems.filter((i) => i.inStock).length;
  }, [enrichedItems]);

  // VIP Savings Calculation across all in-stock saved items
  const totalVipSavings = useMemo(() => {
    let total = 0;
    for (const item of enrichedItems) {
      if (item.inStock && item.catalogProd) {
        const opt = item.catalogProd.options?.[item.optionIndex] || item.catalogProd.options?.[0];
        if (opt?.specialPrice && opt.offerPrice && opt.specialPrice < opt.offerPrice) {
          total += (opt.offerPrice - opt.specialPrice);
        }
      }
    }
    return total;
  }, [enrichedItems]);

  // Curated Recommendations Based on Saved Items
  const recommendations = useMemo(() => {
    if (allProducts.length === 0 || wishlistItems.length === 0) return [];

    const savedProductIds = new Set(wishlistItems.map((i) => i.productId));
    const scoredMap = new Map<string, { product: Product; score: number }>();

    // Score all non-saved catalog products against each saved item
    for (const savedItem of wishlistItems) {
      const targetProd = allProducts.find((p) => p.id === savedItem.productId);
      if (!targetProd) continue;

      for (const candidate of allProducts) {
        if (savedProductIds.has(candidate.id) || candidate.isActive === false) continue;
        const score = calculateComplementaryScore(targetProd, candidate, savedProductIds);
        if (score > 0) {
          const current = scoredMap.get(candidate.id);
          if (!current || score > current.score) {
            scoredMap.set(candidate.id, { product: candidate, score });
          }
        }
      }
    }

    const sortedCandidates = Array.from(scoredMap.values())
      .filter((entry) => hasAvailableStock(entry.product))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((entry) => entry.product);

    return sortedCandidates;
  }, [allProducts, wishlistItems]);

  // Handlers
  const handleAddToCart = async (item: (typeof enrichedItems)[0]) => {
    const prod = item.catalogProd || allProducts.find((p) => p.id === item.productId);
    if (!prod) {
      toast.error("Product details currently unavailable");
      return;
    }
    try {
      await addToCart(prod, item.optionIndex, 1);
      toast.success(`Added ${item.name} to cart`);
    } catch (err: any) {
      toast.error(err.message || "Could not add to cart");
    }
  };

  const handleMoveAllInStockToCart = async () => {
    if (inStockCount === 0) {
      toast.error("No in-stock items available to move");
      return;
    }
    try {
      const result = await moveAllInStockToCart(activeWishlistId, allProducts);
      await refreshCart();
      if (result.addedCount > 0) {
        if (result.skippedCount > 0) {
          toast.success(
            `Added ${result.addedCount} items to cart. Skipped ${result.skippedCount} out-of-stock items.`
          );
        } else {
          toast.success(`Added all ${result.addedCount} in-stock items to your cart!`);
        }
      } else {
        toast.error("Could not add items. Products may be currently out of stock.");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to batch move items to cart");
    }
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTitle.trim()) return;
    setIsCreatingCollection(true);
    try {
      const created = await createCollection(createTitle.trim(), createDesc.trim());
      setActiveWishlistId(created.id);
      setShowCreateModal(false);
      setCreateTitle("");
      setCreateDesc("");
      toast.success(`Created collection "${created.title}"!`);
    } catch (err: any) {
      toast.error(err.message || "Failed to create collection");
    } finally {
      setIsCreatingCollection(false);
    }
  };

  const handleRenameCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTargetId || !renameTitle.trim()) return;
    try {
      const updated = await renameCollection(renameTargetId, renameTitle.trim(), renameDesc.trim());
      setShowRenameModal(false);
      setRenameTargetId(null);
      setRenameTitle("");
      setRenameDesc("");
      toast.success(`Collection renamed to "${updated.title}"!`);
    } catch (err: any) {
      toast.error(err.message || "Failed to rename collection");
    }
  };

  const handleDeleteCollection = async () => {
    if (!deleteTargetId) return;
    try {
      await deleteCollection(deleteTargetId);
      setShowDeleteModal(false);
      setDeleteTargetId(null);
      toast.success("Collection deleted. Saved items moved to All Saved Items.");
    } catch (err: any) {
      toast.error(err.message || "Failed to delete collection");
    }
  };

  const handleMoveProduct = async (itemId: string, targetId: string) => {
    try {
      await moveItemToCollection(itemId, targetId, activeWishlistId);
      setMovingItemId(null);
      const targetName =
        targetId === "wl_default"
          ? "All Saved Staples"
          : wishlists.find((w) => w.id === targetId)?.title || "Collection";
      toast.success(`Moved item to ${targetName}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to move item");
    }
  };

  const handleRemoveItem = async (id: string, name: string): Promise<boolean> => {
    try {
      await removeWishlistItem(id, activeWishlistId);
      toast.info(`Removed ${name} from saved staples`);
      return false;
    } catch (err: any) {
      toast.error(err.message || "Failed to remove item");
      return false;
    }
  };

  // Loading & Session Restoration View
  if ((authLoading || isResolvingIdentity) && !user) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="mx-auto min-h-[calc(100dvh-5rem)] w-full max-w-[1320px] px-margin-desktop pb-16 pt-24">
          <div className="mb-6">
            <h1 className="font-headline-lg text-2xl font-extrabold text-on-surface">
              Wishlist &amp; Curated Collections
            </h1>
            <p className="mt-1 text-xs text-on-surface-variant">Loading your wishlist…</p>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 animate-pulse">
            {Array.from({ length: 4 }, (_, idx) => (
              <div
                key={idx}
                className="h-64 rounded-3xl border border-outline-variant/15 bg-surface-container-lowest p-4 space-y-3"
              >
                <div className="aspect-square rounded-2xl bg-surface-container-low" />
                <div className="h-3.5 w-3/4 rounded bg-surface-container-low" />
              </div>
            ))}
          </div>
        </main>
        <StoreFooter />
        <BottomNav />
      </div>
    );
  }

  // Unauthenticated Empty State
  if (!user) {
    return (
      <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
        <StoreHeader />
        <main className="w-full pt-20 max-w-[1000px] mx-auto px-margin-desktop py-16 text-center">
          <div className="w-20 h-20 rounded-full bg-surface-container flex items-center justify-center text-4xl mx-auto mb-4">
            ❤️
          </div>
          <h2 className="font-headline-lg text-xl font-bold text-on-surface mb-2">
            Please Sign In to Access Your Wishlist
          </h2>
          <p className="text-xs text-on-surface-variant mb-6 max-w-md mx-auto">
            Sign in with your mobile number to view and manage your saved items, curated monthly staples, and synchronized pantry lists.
          </p>
          <Link
            to="/login"
            search={{ redirect: "/wishlist" } as any}
            className="inline-flex items-center gap-2 bg-primary text-white px-6 py-3 rounded-2xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all"
          >
            <span>Sign In with Mobile OTP</span>
          </Link>
        </main>
        <StoreFooter />
        <BottomNav />
      </div>
    );
  }

  const activeCollectionObj = wishlists.find((w) => w.id === activeWishlistId);

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
      <StoreHeader />

      <main className="w-full pt-16 md:pt-20 bg-surface min-h-[calc(100vh-80px)]">
        <div className="max-w-[1320px] mx-auto px-margin-desktop py-8 md:py-space-xl">
          {/* Breadcrumb Navigation */}
          <nav className="hidden md:flex items-center gap-2 text-xs text-on-surface-variant mb-4">
            <Link to="/" className="hover:text-primary transition-colors flex items-center gap-1">
              <span className="material-symbols-outlined text-[14px]">home</span>
              <span>Home</span>
            </Link>
            <span className="text-outline-variant">›</span>
            <Link to="/account" className="hover:text-primary transition-colors">
              My Account
            </Link>
            <span className="text-outline-variant">›</span>
            <span className="text-on-surface font-semibold">My Wishlist</span>
          </nav>

          {/* Heading & VIP Callout Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
            <div>
              <div className="flex items-center gap-2 mb-2 flex-wrap">
              </div>
              <h1 className="font-headline-lg text-2xl md:text-3xl font-extrabold text-on-surface tracking-tight">
                My Wishlist
              </h1>
            </div>

            {/* VIP Member Savings Badge Card */}
            <div className="hidden sm:flex shrink-0 items-center gap-3 bg-amber-500/10 border border-amber-500/25 rounded-2xl px-4 py-2.5 shadow-sm">
              <div className="w-9 h-9 rounded-full bg-amber-500/20 flex items-center justify-center text-amber-700 text-lg font-bold">
                🪙
              </div>
              <div>
                <span className="font-headline-sm text-[10px] uppercase font-bold text-amber-800 tracking-wider block">
                  {user.isVIP ? "VIP Member Price" : "VIP Club Member"}
                </span>
                <span className="font-headline-sm text-xs font-extrabold text-emerald-800">
                  {user.isVIP
                    ? `Extra ₹${totalVipSavings > 0 ? totalVipSavings : 85} Savings Active`
                    : "Exclusive Club Savings Available"}
                </span>
              </div>
            </div>
          </div>

          {/* Folder picker and sort control */}
          <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-outline-variant/15">
            <div className="relative min-w-0 flex-1 sm:flex-none sm:w-72">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={isFolderMenuOpen}
                onClick={() => setIsFolderMenuOpen((open) => !open)}
                className="w-full flex items-center gap-2 rounded-xl border border-outline-variant/30 bg-surface-container-lowest px-3 py-2.5 text-left text-xs font-bold shadow-xs"
              >
                <span className="material-symbols-outlined text-[17px] text-primary">folder_open</span>
                <span className="min-w-0 flex-1 truncate">{activeCollectionObj?.title || "Choose a collection"}</span>
                <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px]">{collectionCounts[activeWishlistId] ?? 0}</span>
                <span className="material-symbols-outlined text-[18px]">{isFolderMenuOpen ? "expand_less" : "expand_more"}</span>
              </button>
              {isFolderMenuOpen && (
                <div role="menu" className="absolute left-0 top-full z-30 mt-2 w-full min-w-[240px] overflow-hidden rounded-2xl border border-outline-variant/30 bg-surface-container-lowest p-1.5 shadow-xl">
                  {wishlists.map((wl) => (
                    <div key={wl.id} className={`flex items-center gap-1 rounded-xl px-2 py-1 ${activeWishlistId === wl.id ? "bg-primary/5" : ""}`}>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setActiveWishlistId(wl.id); setIsFolderMenuOpen(false); }}
                        className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-xs font-semibold"
                      >
                        <span className="material-symbols-outlined text-[16px] text-primary">{wl.title.toLowerCase().includes("pantry") || wl.title.toLowerCase().includes("monthly") ? "event_note" : "inventory_2"}</span>
                        <span className="flex-1 truncate">{wl.title}</span>
                        <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px]">{collectionCounts[wl.id] ?? 0}</span>
                      </button>
                      {wl.id !== "all" && wl.id !== "wl_default" && wl.id !== "wl_default_collection" && (
                        <>
                          <button type="button" aria-label={`Rename ${wl.title}`} onClick={() => { setRenameTargetId(wl.id); setRenameTitle(wl.title); setRenameDesc(wl.description || ""); setShowRenameModal(true); setIsFolderMenuOpen(false); }} className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container hover:text-primary">
                            <span className="material-symbols-outlined text-[16px]">edit</span>
                          </button>
                          <button type="button" aria-label={`Delete ${wl.title}`} onClick={() => { setDeleteTargetId(wl.id); setShowDeleteModal(true); setIsFolderMenuOpen(false); }} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50">
                            <span className="material-symbols-outlined text-[16px]">delete</span>
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                  <button type="button" onClick={() => { setShowCreateModal(true); setIsFolderMenuOpen(false); }} className="mt-1 flex w-full items-center gap-2 rounded-xl border-t border-outline-variant/20 px-3 py-2.5 text-left text-xs font-bold text-primary">
                    <span className="material-symbols-outlined text-[16px]">create_new_folder</span>
                    <span>Create Collection</span>
                  </button>
                </div>
              )}
            </div>
            <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-on-surface-variant sm:text-xs">
              <span className="hidden sm:inline">Sort by:</span>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortOption)} className="max-w-[145px] rounded-xl border border-outline-variant/30 bg-surface-container-lowest px-2.5 py-2.5 text-[11px] font-bold text-on-surface shadow-xs focus:outline-none sm:max-w-none sm:text-xs">
                <option value="recent">Recently Added</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="savings">Biggest Savings</option>
                <option value="name">Name (A-Z)</option>
              </select>
            </label>
          </div>
          {activeCollectionObj?.description && (
            <p className="mb-4 hidden text-xs text-on-surface-variant sm:block">{activeCollectionObj.description}</p>
          )}
          {/* Search, Sort & Batch Action Control Bar */}
          <div className="flex flex-row items-center gap-2 sm:justify-between sm:gap-3 mb-5">
            {/* Search Input */}
            <div className="relative min-w-0 flex-1 sm:max-w-md">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-outline text-[16px] sm:left-3.5 sm:text-[18px]">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search your favourites..."
                className="w-full bg-surface-container-lowest border border-outline-variant/30 rounded-2xl pl-8 pr-7 py-2 text-[10px] text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary shadow-xs sm:py-2.5 sm:pl-10 sm:pr-9 sm:text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface"
                >
                  <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
              )}
            </div>

            {/* Move All CTA */}
            <div className="flex shrink-0 items-center justify-end">
              {/* Move All In-Stock to Cart Button */}
              <button
                type="button"
                onClick={handleMoveAllInStockToCart}
                disabled={inStockCount === 0}
                aria-label={`Move all ${inStockCount} in-stock items to cart`}
                className={`whitespace-nowrap rounded-full px-2.5 py-2 font-headline-sm text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer sm:gap-2 sm:px-5 sm:py-2.5 sm:text-xs ${
                  inStockCount > 0
                    ? "bg-[#005f3f] hover:bg-[#004e33] text-white shadow-sm"
                    : "bg-surface-container text-outline cursor-not-allowed"
                }`}
                title={inStockCount > 0 ? "Move all in-stock items to cart" : "No in-stock items to add"}
              >
                <span className="material-symbols-outlined text-[15px] sm:text-[17px]">shopping_cart</span>
                <span className="sm:hidden">Move All ({inStockCount})</span>
                <span className="hidden sm:inline">Move All In-Stock to Cart ({inStockCount} items)</span>
              </button>
            </div>
          </div>

          {/* Saved Items Product Grid */}
          {isLoading ? (
            <div className="space-y-4 py-4">
              <div className="flex items-center gap-2 text-xs font-medium text-on-surface-variant">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
                <span>Loading your saved items...</span>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 animate-pulse">
                {Array.from({ length: 4 }, (_, index) => (
                  <div key={index} className="h-64 rounded-2xl border border-outline-variant/15 bg-surface-container-low" />
                ))}
              </div>
            </div>
          ) : wishlistError ? (
            <div className="bg-surface-container-lowest rounded-3xl p-8 sm:p-12 text-center max-w-md mx-auto border border-red-200 my-12 shadow-sm">
              <div className="w-16 h-16 rounded-full bg-red-50 text-red-600 flex items-center justify-center text-3xl mx-auto mb-4">
                <span className="material-symbols-outlined text-[32px]">cloud_off</span>
              </div>
              <h3 className="font-headline-lg text-lg font-bold text-on-surface mb-2">
                Unable to Load Wishlist
              </h3>
              <p className="text-xs text-on-surface-variant mb-6 leading-relaxed">
                {wishlistError}
              </p>
              <button
                type="button"
                onClick={() => refreshWishlist()}
                className="bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all cursor-pointer inline-flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-[16px]">refresh</span>
                <span>Retry</span>
              </button>
            </div>
          ) : sortedItems.length === 0 ? (
            <div className="bg-surface-container-lowest rounded-3xl p-12 text-center max-w-md mx-auto border border-outline-variant/20 shadow-sm my-12">
              <div className="w-16 h-16 rounded-full bg-surface-container flex items-center justify-center text-3xl mx-auto mb-4">
                ❤️
              </div>
              <h3 className="font-headline-lg text-lg font-bold text-on-surface mb-2">
                {searchQuery ? "No Matching Saved Items" : "No Saved Items in this Collection"}
              </h3>
              <p className="text-xs text-on-surface-variant mb-6 leading-relaxed">
                {searchQuery
                  ? "Try clearing your search query or switching collections."
                  : "Tap the heart icon on any product in our farm-fresh catalog to save items for quick 60-min reordering."}
              </p>
              <Link
                to="/shop"
                className="inline-flex items-center gap-2 bg-primary text-white px-6 py-2.5 rounded-xl font-headline-sm text-xs font-bold shadow-md hover:bg-primary-container transition-all"
              >
                <span className="material-symbols-outlined text-[16px]">storefront</span>
                <span>Explore Catalog</span>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-space-md mb-16">
              {sortedItems.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl p-1.5 sm:rounded-3xl sm:p-4 border border-outline-variant/15 shadow-sm hover:shadow-md transition-all flex flex-col justify-between group relative"
                >
                  <div>
                    {/* Card Top: Image + Badges + Heart Button */}
                    <div className="relative aspect-square rounded-2xl overflow-hidden mb-2 sm:mb-3 flex items-center justify-center border border-outline-variant/10">
                      <OrderProductImage
                        item={{
                          productId: item.productId,
                          name: item.name,
                          unit: item.unit,
                          unitSize: item.unitSize,
                          price: item.price,
                          quantity: 1,
                          image: item.catalogProd?.imageUrl || item.image,
                          ...(item.catalogProd?.images ? { imageCandidates: item.catalogProd.images } : {}),
                        }}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 drop-shadow-sm select-none sm:max-h-full sm:max-w-full sm:object-contain"
                      />

                      {/* Top Left Badges */}
                      <div className="absolute top-2 left-2 flex flex-col gap-1 z-10">
                        {item.discountPercent > 0 && (
                          <span className="hidden sm:inline-flex bg-rose-600 text-white font-extrabold text-[10px] px-2 py-0.5 rounded-md shadow-xs">
                            {item.discountPercent}% OFF
                          </span>
                        )}
                        <span className="hidden sm:flex bg-[#005f3f] text-white font-bold text-[10px] px-2 py-0.5 rounded-md shadow-xs items-center gap-0.5">
                          <span>⚡</span>
                          <span>60M</span>
                        </span>
                        {item.tag && item.tag !== "STAPLE" && (
                          <span className="hidden sm:inline-flex bg-surface-container-lowest/90 text-on-surface font-extrabold text-[9px] uppercase px-2 py-0.5 rounded-md shadow-xs tracking-wider">
                            {item.tag}
                          </span>
                        )}
                      </div>

                      {/* Top Right Heart Wishlist Button */}
                      <WishlistHeartButton
                        active
                        onToggle={() => handleRemoveItem(item.id, item.name)}
                        className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-surface-container-lowest/95 text-rose-600 shadow-md hover:scale-110 transition-transform"
                        size="sm"
                      />
                    </div>

                    {/* Product Metadata */}
                    <div className="mb-2">
                      <span className="hidden sm:block text-[10px] uppercase font-bold text-primary tracking-wider mb-1">
                        {item.tag}
                      </span>
                      <h4 className="overflow-hidden font-headline-sm text-xs sm:text-sm font-bold text-on-surface leading-snug mb-1">
                        <ProductNameSlider name={item.name} />
                      </h4>
                      {(item.catalogProd?.brand || item.brandName) && (
                        <span className="hidden sm:block text-xs text-on-surface-variant mb-1">
                          {item.catalogProd?.brand || item.brandName}
                        </span>
                      )}
                      <span className="text-[10px] text-on-surface-variant block sm:text-xs">
                        Pack: {item.unitSize} {item.unit}
                      </span>
                    </div>

                    {/* Price & Savings Display */}
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mb-2">
                      <span className="font-headline-sm text-sm font-extrabold text-primary sm:text-base">
                        ₹{item.price}
                      </span>
                      {item.mrp > item.price && (
                        <span className="text-xs text-outline line-through">₹{item.mrp}</span>
                      )}
                      {item.savings > 0 && (
                        <span className="hidden sm:inline-flex text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                          Save ₹{item.savings}
                        </span>
                      )}
                    </div>

                    {/* Stock State Badge */}
                    <div className="flex items-center gap-1.5 text-[9px] mb-2 sm:mb-3 sm:text-[11px]">
                      {item.inStock ? (
                        <>
                          <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                          <span className="text-emerald-800 font-semibold">In Stock<span className="hidden sm:inline"> • Rapid Dispatch</span></span>
                        </>
                      ) : (
                        <>
                          <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                          <span className="text-rose-600 font-semibold">Temporarily Out of Stock</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Card Bottom: Add to Cart + Move to Collection Popup */}
                  <div className="space-y-1.5 pt-2 border-t border-outline-variant/10 sm:space-y-2">
                    <button
                      type="button"
                      onClick={() => handleAddToCart(item)}
                      disabled={!item.inStock}
                      className={`w-full py-1.5 sm:py-2.5 rounded-xl font-headline-sm text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        item.inStock
                          ? "bg-primary-fixed hover:bg-primary-fixed-dim text-on-primary-fixed shadow-xs"
                          : "bg-surface-container text-outline cursor-not-allowed"
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {item.inStock ? "add_shopping_cart" : "block"}
                      </span>
                      <span>{item.inStock ? "+ Add to Cart" : "Out of Stock"}</span>
                    </button>

                    {/* Move to another collection shortcut */}
                    {wishlists.length > 0 && (
                      <div className="relative">
                        {movingItemId === item.id ? (
                          typeof document !== "undefined" ? (
                            createPortal(
                              <div
                                className="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 p-4"
                                onClick={() => setMovingItemId(null)}
                              >
                                <div
                                  role="dialog"
                                  aria-modal="true"
                                  aria-label={`Move ${item.name} to a collection`}
                                  onClick={(event) => event.stopPropagation()}
                                  className="w-full max-w-sm rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-4 shadow-2xl"
                                >
                                  <div className="mb-3 flex items-center justify-between">
                                    <h3 className="text-sm font-bold text-on-surface">Move to Collection</h3>
                                    <button type="button" aria-label="Close" onClick={() => setMovingItemId(null)} className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container">
                                      <span className="material-symbols-outlined text-[18px]">close</span>
                                    </button>
                                  </div>
                                  <ScrollableListContainer containOverscroll className="flex max-h-64 flex-col gap-1">
                                    {wishlists.map((wl) => (
                                      <button
                                        key={wl.id}
                                        type="button"
                                        onClick={() => handleMoveProduct(item.id, wl.id)}
                                        className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-on-surface hover:bg-surface-container-low"
                                      >
                                        <span className="material-symbols-outlined text-[17px] text-primary">folder</span>
                                        <span className="truncate">{wl.title}</span>
                                      </button>
                                    ))}
                                  </ScrollableListContainer>
                                  <button
                                    type="button"
                                    onClick={() => setMovingItemId(null)}
                                    className="mt-3 w-full rounded-xl bg-surface-container px-3 py-2.5 text-xs font-bold text-on-surface-variant hover:bg-surface-container-highest"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>,
                              document.body
                            )
                          ) : null
                        ) : (
                          <button
                            type="button"
                            onClick={() => setMovingItemId(item.id)}
                            className="w-full text-center text-[10px] font-bold text-on-surface-variant hover:text-primary transition-colors py-1 cursor-pointer"
                          >
                            Move to Collection ▾
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Section: Recommendations Based on Your Saved Items (Matching Screenshot 2) */}
          {recommendations.length > 0 && (
            <section className="mb-14">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-6">
                <div>
                  <span className="font-headline-sm text-[11px] uppercase font-extrabold text-amber-700 tracking-wider block mb-1">
                    SUGGESTED FROM YOUR HABITS
                  </span>
                  <h2 className="font-headline-lg text-2xl font-extrabold text-on-surface">
                    Recommendations Based on Your Saved Items
                  </h2>
                  <p className="text-xs text-on-surface-variant mt-1">
                    Complementary staples frequently bought together with cold-pressed oils and organic grains.
                  </p>
                </div>
                <Link
                  to="/shop"
                  className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:text-primary-container transition-colors shrink-0"
                >
                  <span>Explore All Essentials</span>
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </Link>
              </div>

              {/* 4 Recommendations Product Cards Grid */}
              <div className="deferred-section grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-md">
                {recommendations.map((prod) => {
                  const opt = prod.options[0];
                  const wish = isWishlisted(prod.id);
                  const badgeText = prod.tags?.[0] || prod.category || "FRESH HARVEST";

                  return (
                    <div
                      key={prod.id}
                      className="rounded-3xl p-2.5 sm:p-4 border border-outline-variant/15 shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                    >
                      <div>
                        {/* Image + Wishlist Heart Toggle */}
                        <div className="relative aspect-square rounded-2xl overflow-hidden mb-2 sm:mb-3 flex items-center justify-center p-1 sm:p-3.5 border border-outline-variant/10">
                          <SmartImage
                            src={prod.imageUrl}
                            alt={prod.name}
                            className="h-full w-full scale-105 object-contain hover:scale-110 transition-transform duration-300 drop-shadow-sm select-none sm:scale-100 sm:hover:scale-105"
                            loading="lazy"
                          />
                          <WishlistImageAnimationOverlay active={justWishlistedProdId === prod.id} />
                          <WishlistHeartButton
                            active={wish}
                            onToggle={async () => {
                              try {
                                const added = await toggleWishlist(prod, 0);
                                if (added) {
                                  triggerJustWishlistedProd(prod.id);
                                  toast.success(`Added ${prod.name} to your wishlist`);
                                }
                                return added;
                              } catch (err: any) {
                                toast.error(err.message || "Failed to toggle wishlist");
                                return undefined;
                              }
                            }}
                            className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-surface-container-lowest/95 text-rose-600 shadow-md hover:scale-110 transition-transform"
                            size="sm"
                          />
                        </div>

                        {/* Product Metadata */}
                        <div className="mb-2">
                          <span className="hidden sm:block text-[10px] uppercase font-bold text-primary tracking-wider mb-1">
                            {prod.tags?.[0] || prod.category}
                          </span>
                          <h4 className="overflow-hidden font-headline-sm text-xs sm:text-sm font-bold text-on-surface leading-snug mb-1">
                            <ProductNameSlider name={prod.name} />
                          </h4>
                          {(prod.brandName) && (
                            <span className="hidden sm:block text-xs text-on-surface-variant mb-1">
                              {prod.brandName}
                            </span>
                          )}
                          <span className="text-[10px] text-on-surface-variant block sm:text-xs">
                            Pack: {opt.unitSize} {opt.unit}
                          </span>
                        </div>

                        {/* Price & Savings Display */}
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mb-2">
                          <span className="font-headline-sm text-sm font-extrabold text-primary sm:text-base">
                            ₹{opt.offerPrice}
                          </span>
                          {opt.mrp > opt.offerPrice && (
                            <span className="text-xs text-outline line-through">₹{opt.mrp}</span>
                          )}
                          {opt.savings > 0 && (
                            <span className="hidden sm:inline-flex text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                              Save ₹{opt.savings}
                            </span>
                          )}
                        </div>

                        {/* Stock State Badge */}
                        <div className="flex items-center gap-1.5 text-[9px] mb-2 sm:mb-3 sm:text-[11px]">
                          {prod.isActive ? (
                            <>
                              <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                              <span className="text-emerald-800 font-semibold">In Stock</span>
                            </>
                          ) : (
                            <>
                              <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                              <span className="text-rose-600 font-semibold">Out of Stock</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Add to Cart Button */}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await addToCart(prod, 0, 1);
                            toast.success(`Added ${prod.name} to cart`);
                          } catch (err: any) {
                            toast.error(err.message || "Could not add to cart");
                          }
                        }}
                        disabled={!prod.isActive}
                        className={`w-full py-2 rounded-xl font-headline-sm text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                          prod.isActive
                            ? "bg-primary-fixed hover:bg-primary-fixed-dim text-on-primary-fixed shadow-xs"
                            : "bg-surface-container text-outline cursor-not-allowed"
                        }`}
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          {prod.isActive ? "add_shopping_cart" : "block"}
                        </span>
                        <span>{prod.isActive ? "Add to Cart" : "Out of Stock"}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </main>

      <StoreFooter />
      <BottomNav />

      {/* Create Collection Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-on-surface mb-4">
              Create Wishlist Collection
            </h3>
            <form onSubmit={handleCreateCollection} className="space-y-4">
              <div>
                <label htmlFor="collection-title" className="block text-xs font-semibold text-on-surface-variant mb-1">
                  Collection Title
                </label>
                <input
                  id="collection-title"
                  type="text"
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  placeholder="e.g. Monthly Staples"
                  className="w-full rounded-xl border border-outline-variant/30 bg-surface-container-lowest px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary shadow-xs"
                  required
                />
              </div>
              <div>
                <label htmlFor="collection-desc" className="block text-xs font-semibold text-on-surface-variant mb-1">
                  Description (optional)
                </label>
                <textarea
                  id="collection-desc"
                  value={createDesc}
                  onChange={(e) => setCreateDesc(e.target.value)}
                  placeholder="e.g. Handpicked items for your monthly pantry"
                  className="w-full rounded-xl border border-outline-variant/30 bg-surface-container-lowest px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary shadow-xs"
                  rows={3}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="flex-1 rounded-xl bg-surface-container px-3 py-2 text-xs font-bold text-on-surface-variant hover:bg-surface-container-highest transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingCollection}
                  className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold shadow-md transition-all flex items-center justify-center gap-2 ${
                    isCreatingCollection
                      ? "cursor-not-allowed bg-primary/50 text-on-primary/50"
                      : "bg-primary text-white hover:bg-primary-container"
                  }`}
                >
                  {isCreatingCollection ? "Creating..." : "Create Collection"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename Collection Modal */}
      {showRenameModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-on-surface mb-4">
              Rename Collection
            </h3>
            <form onSubmit={handleRenameCollection} className="space-y-4">
              <div>
                <label htmlFor="rename-title" className="block text-xs font-semibold text-on-surface-variant mb-1">
                  New Collection Title
                </label>
                <input
                  id="rename-title"
                  type="text"
                  value={renameTitle}
                  onChange={(e) => setRenameTitle(e.target.value)}
                  placeholder="e.g. Summer Fruits"
                  className="w-full rounded-xl border border-outline-variant/30 bg-surface-container-lowest px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary shadow-xs"
                  required
                />
              </div>
              <div>
                <label htmlFor="rename-desc" className="block text-xs font-semibold text-on-surface-variant mb-1">
                  Description (optional)
                </label>
                <textarea
                  id="rename-desc"
                  value={renameDesc}
                  onChange={(e) => setRenameDesc(e.target.value)}
                  placeholder="e.g. Fresh and organic fruits for the summer"
                  className="w-full rounded-xl border border-outline-variant/30 bg-surface-container-lowest px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary shadow-xs"
                  rows={3}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRenameModal(false)}
                  className="flex-1 rounded-xl bg-surface-container px-3 py-2 text-xs font-bold text-on-surface-variant hover:bg-surface-container-highest transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-primary text-white px-3 py-2 text-xs font-bold shadow-md hover:bg-primary-container transition-all flex items-center justify-center gap-2"
                >
                  <span>Rename Collection</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Collection Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-outline-variant/20 bg-surface-container-lowest p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-on-surface mb-4">
              Confirm Deletion
            </h3>
            <p className="text-sm text-on-surface-variant mb-6">
              Are you sure you want to delete this collection? All saved items in this collection will be moved to "All Saved Items".
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 rounded-xl bg-surface-container px-3 py-2 text-xs font-bold text-on-surface-variant hover:bg-surface-container-highest transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteCollection}
                className="flex-1 rounded-xl bg-red-600 text-white px-3 py-2 text-xs font-bold shadow-md hover:bg-red-700 transition-all flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined text-[16px]">delete</span>
                <span>Delete Collection</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
