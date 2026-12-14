import { apiClient } from "./apiClient";
import type { Product, Category, Banner } from "../types";
import {
  normalizeLegacyProduct,
  normalizeLegacyProductList,
  normalizeLegacyProductListWithMetadata,
} from "./legacySchemaMapper";
import {
  combineSkuVariantProducts,
  extractRawProductSku,
  parseSkuVariantGroup,
} from "../lib/skuVariantGrouping";
import {
  APPROVED_PRODUCTION_PRODUCT_IDS,
  EXPECTED_PRODUCTION_PROJECT_ID,
  fetchAllProductionProductPreviews,
  fetchProductionProductPreview,
  fetchFullProductionCatalogue,
  fetchProductionProductById,
  fetchProductionProductBarcodeById,
  getProductionCanonicalProductId,
  getProductionRawSku,
  getProductionSkuMemberIds,
  type ApprovedProductionProductId,
  type ProductionCatalogueResult,
} from "./productionPreviewService";
import { getProductBarcodeFromRawRecord } from "../lib/productBarcode";
import {
  resolveProductionCategories,
  type ProductionCategoryResolverResult,
} from "./productionCategoryResolver";
import { filterAndSortProducts, type ProductFilterState } from "../lib/filterUtils";
import { getSimilarProducts, getComplementaryProducts } from "../lib/recommendationUtils";

export type CatalogDataSourceMode = "local" | "production-preview" | "production-readonly";

export interface CatalogDataSourceStatus {
  mode: CatalogDataSourceMode;
  isProductionPreview: boolean;
  isProductionReadOnly: boolean;
  defaultMode: CatalogDataSourceMode;
  productionAllowlist: readonly string[];
  productionProjectId: string;
}

export interface ProductFilterParams {
  category?: string | undefined;
  categories?: string[] | undefined;
  subcategory?: string | undefined;
  subcategories?: string[] | undefined;
  search?: string | undefined;
  isFlashDeal?: boolean | undefined;
  onlyDeals?: boolean | undefined;
  inStockOnly?: boolean | undefined;
  minPrice?: number | undefined;
  maxPrice?: number | undefined;
  minRating?: number | undefined;
  minDiscount?: number | undefined;
  packSizes?: string[] | undefined;
  methods?: string[] | undefined;
  sort?: ("price_asc" | "price_desc" | "rating" | "popular" | "discount") | undefined;
  forceRefresh?: boolean | undefined;
}

export type CatalogUpdateEvent =
  | { type: "catalog-refreshed"; products: Product[] }
  | { type: "product-updated"; product: Product }
  | { type: "product-removed"; productId: string };

export type CatalogUpdateListener = (event: CatalogUpdateEvent) => void;

export function applyCatalogUpdateToProductList(
  currentProducts: Product[],
  event: CatalogUpdateEvent,
): Product[] {
  if (event.type === "catalog-refreshed") {
    return event.products;
  }
  if (event.type === "product-updated") {
    const exists = currentProducts.some((item) => item.id === event.product.id);
    if (!exists) return currentProducts;
    return currentProducts.map((item) =>
      item.id === event.product.id ? event.product : item,
    );
  }
  return currentProducts.filter((item) => item.id !== event.productId);
}

/**
 * The customer application uses the existing production Firebase catalogue.
 * Emulator and fixture modes are not selected by normal application startup.
 */
export function resolveDefaultCatalogMode(): CatalogDataSourceMode {
  return import.meta.env.MODE === "test" ? "local" : "production-readonly";
}

/**
 * Catalogue Data Source Abstraction.
 * Separates catalogue retrieval from customer profile/cart/order data sources.
 *
 * Supports three distinct modes:
 * - "local": reads from local Firestore Emulator (or JSON Server fallback). Default mode.
 * - "production-preview": reads strictly allowlisted documents from production Firestore.
 * - "production-readonly": reads the full production catalogue using verified Firestore query patterns.
 */
const CATALOG_CACHE_TTL_MS = 30_000;
const STALE_SNAPSHOT_FALLBACK_MAX_MS = 10 * 60_000;

function isFreshCacheTimestamp(timestamp: number, ttlMs = CATALOG_CACHE_TTL_MS): boolean {
  return timestamp > 0 && Date.now() - timestamp < ttlMs;
}

export class CatalogDataSource {
  private mode: CatalogDataSourceMode;
  private cachedProducts: Product[] | null = null;
  private cachedProductsAt = 0;
  private cachedCategories: Category[] | null = null;
  private cachedCategoriesAt = 0;
  private pendingCategoriesPromise: Promise<Category[]> | null = null;
  private cachedProductionCatalogueResult: ProductionCatalogueResult | null = null;
  private cachedProductionCataloguePromise: Promise<ProductionCatalogueResult> | null = null;
  private cachedProductsById = new Map<
    string,
    { product: Product | null; fetchedAt: number; seq: number }
  >();
  private inFlightProductRefreshes = new Map<string, Promise<Product | null>>();
  private mutationSeq = 0;
  private catalogListeners = new Set<CatalogUpdateListener>();
  private skuSiblingsByMemberId = new Map<string, string[]>();
  private canonicalIdByMemberId = new Map<string, string>();
  private rawSkuByMemberId = new Map<string, string>();

  constructor(initialMode?: CatalogDataSourceMode) {
    this.mode = initialMode ?? resolveDefaultCatalogMode();
  }

  public getMode(): CatalogDataSourceMode {
    return this.mode;
  }

  public setMode(mode: CatalogDataSourceMode): void {
    // The normal customer runtime is pinned to the configured Firebase catalogue.
    // Local fixtures remain available to source-level tests only.
    const nextMode: CatalogDataSourceMode =
      import.meta.env.MODE === "test" ? mode : "production-readonly";
    if (nextMode === this.mode) {
      return;
    }
    this.mode = nextMode;
    this.clearCache();
  }

  public resetMode(): void {
    this.mode = resolveDefaultCatalogMode();
    this.clearCache();
  }

  public clearCache(): void {
    this.cachedProducts = null;
    this.cachedProductsAt = 0;
    this.cachedCategories = null;
    this.cachedCategoriesAt = 0;
    this.pendingCategoriesPromise = null;
    this.cachedProductionCatalogueResult = null;
    this.cachedProductionCataloguePromise = null;
    this.cachedProductsById.clear();
    this.inFlightProductRefreshes.clear();
    this.skuSiblingsByMemberId.clear();
    this.canonicalIdByMemberId.clear();
    this.rawSkuByMemberId.clear();
  }

  public clearCategoryCache(): void {
    this.cachedCategories = null;
    this.cachedCategoriesAt = 0;
    this.pendingCategoriesPromise = null;
  }

  private buildFilterState(params?: ProductFilterParams): Partial<ProductFilterState> {
    const filterCategories: string[] = [];
    if (params?.categories && params.categories.length > 0) {
      filterCategories.push(...params.categories);
    } else if (params?.category && params.category !== "all") {
      filterCategories.push(params.category);
    }

    const filterSubcategories: string[] = [];
    if (params?.subcategories && params.subcategories.length > 0) {
      filterSubcategories.push(...params.subcategories);
    } else if (params?.subcategory && params.subcategory !== "all") {
      filterSubcategories.push(params.subcategory);
    }

    return {
      categories: filterCategories,
      ...(filterSubcategories.length > 0 ? { subcategories: filterSubcategories } : {}),
      ...(params?.search !== undefined ? { search: params.search } : {}),
      ...(params?.isFlashDeal || params?.onlyDeals ? { onlyDeals: true } : {}),
      ...(params?.inStockOnly !== undefined ? { inStockOnly: params.inStockOnly } : {}),
      ...(params?.minPrice !== undefined ? { minPrice: params.minPrice } : {}),
      ...(params?.maxPrice !== undefined ? { maxPrice: params.maxPrice } : {}),
      ...(params?.minRating !== undefined ? { minRating: params.minRating } : {}),
      ...(params?.minDiscount !== undefined ? { minDiscount: params.minDiscount } : {}),
      ...(params?.packSizes !== undefined ? { packSizes: params.packSizes } : {}),
      ...(params?.methods !== undefined ? { methods: params.methods } : {}),
      ...(params?.sort !== undefined ? { sort: params.sort } : {}),
    };
  }

  public subscribeCatalogUpdates(listener: CatalogUpdateListener): () => void {
    this.catalogListeners.add(listener);
    return () => {
      this.catalogListeners.delete(listener);
    };
  }

  private emitCatalogUpdate(event: CatalogUpdateEvent): void {
    for (const listener of this.catalogListeners) {
      try {
        listener(event);
      } catch (err) {
        console.warn("[CatalogDataSource] Catalog subscriber failed:", err);
      }
    }
  }

  private upsertProductIntoCache(product: Product): void {
    const now = Date.now();
    const seq = ++this.mutationSeq;
    this.cachedProductsById.set(product.id, { product, fetchedAt: now, seq });

    if (this.cachedProducts) {
      const idx = this.cachedProducts.findIndex((item) => item.id === product.id);
      this.cachedProducts =
        idx >= 0
          ? this.cachedProducts.map((item, i) => (i === idx ? product : item))
          : [product, ...this.cachedProducts];
    }

    if (this.cachedProductionCatalogueResult) {
      const existing = this.cachedProductionCatalogueResult.products;
      const idx = existing.findIndex((item) => item.id === product.id);
      this.cachedProductionCatalogueResult = {
        ...this.cachedProductionCatalogueResult,
        products:
          idx >= 0
            ? existing.map((item, i) => (i === idx ? product : item))
            : [product, ...existing],
      };
    }

    this.emitCatalogUpdate({ type: "product-updated", product });
  }

  private removeProductFromCache(productId: string): void {
    const seq = ++this.mutationSeq;
    this.cachedProductsById.set(productId, { product: null, fetchedAt: Date.now(), seq });
    if (this.cachedProducts) {
      this.cachedProducts = this.cachedProducts.filter((item) => item.id !== productId);
    }
    if (this.cachedProductionCatalogueResult) {
      this.cachedProductionCatalogueResult = {
        ...this.cachedProductionCatalogueResult,
        products: this.cachedProductionCatalogueResult.products.filter(
          (item) => item.id !== productId,
        ),
      };
    }
    this.emitCatalogUpdate({ type: "product-removed", productId });
  }

  public applyProductRatingUpdates(
    updates: Array<{ productId: string; rating: number; reviewCount: number }>,
  ): void {
    if (!Array.isArray(updates) || updates.length === 0) return;

    for (const update of updates) {
      const cleanId = String(update.productId || "").trim();
      if (!cleanId) continue;

      const existing =
        this.cachedProductsById.get(cleanId)?.product ||
        this.cachedProducts?.find((p) => p.id === cleanId) ||
        this.cachedProductionCatalogueResult?.products.find((p) => p.id === cleanId) ||
        null;

      if (existing) {
        this.upsertProductIntoCache({
          ...existing,
          rating: update.rating,
          reviewCount: update.reviewCount,
        });
      } else {
        this.cachedProductsById.delete(cleanId);
      }
    }
  }

  public getCachedProductsSnapshot(params?: ProductFilterParams): Product[] | null {
    if (
      !this.cachedProducts ||
      !isFreshCacheTimestamp(this.cachedProductsAt, STALE_SNAPSHOT_FALLBACK_MAX_MS)
    ) {
      return null;
    }
    return filterAndSortProducts(this.cachedProducts, this.buildFilterState(params));
  }

  public getCachedCategoriesSnapshot(): Category[] | null {
    if (
      !this.cachedCategories ||
      !isFreshCacheTimestamp(this.cachedCategoriesAt, STALE_SNAPSHOT_FALLBACK_MAX_MS)
    ) {
      return null;
    }
    return this.cachedCategories;
  }

  public getCachedProductionCatalogueResultSnapshot(): ProductionCatalogueResult | null {
    if (
      !this.cachedProductionCatalogueResult ||
      !isFreshCacheTimestamp(this.cachedProductsAt, STALE_SNAPSHOT_FALLBACK_MAX_MS)
    ) {
      return null;
    }
    return this.cachedProductionCatalogueResult;
  }

  public getCachedProductByIdSnapshot(id: string): Product | null {
    const targetId =
      this.canonicalIdByMemberId.get(id) ?? getProductionCanonicalProductId(id) ?? id;
    const cachedEntry = this.cachedProductsById.get(targetId);
    if (
      cachedEntry &&
      isFreshCacheTimestamp(cachedEntry.fetchedAt, STALE_SNAPSHOT_FALLBACK_MAX_MS)
    ) {
      return cachedEntry.product;
    }
    if (
      this.cachedProducts &&
      isFreshCacheTimestamp(this.cachedProductsAt, STALE_SNAPSHOT_FALLBACK_MAX_MS)
    ) {
      const fromCatalog = this.cachedProducts.find((item) => item.id === targetId);
      if (fromCatalog) {
        return fromCatalog;
      }
    }
    return null;
  }

  private registerCombinedSkuGroups(products: Product[]): void {
    for (const product of products) {
      const memberIds = Array.from(
        new Set([
          product.id,
          ...product.options
            .map((opt) => opt.sourceProductId)
            .filter((sid): sid is string => Boolean(sid)),
        ]),
      );
      if (memberIds.length > 1) {
        for (const memberId of memberIds) {
          this.skuSiblingsByMemberId.set(memberId, memberIds);
          this.canonicalIdByMemberId.set(memberId, product.id);
        }
      }
    }
  }

  public getStatus(): CatalogDataSourceStatus {
    return {
      mode: this.mode,
      isProductionPreview: this.mode === "production-preview",
      isProductionReadOnly: this.mode === "production-readonly",
      defaultMode: resolveDefaultCatalogMode(),
      productionAllowlist: APPROVED_PRODUCTION_PRODUCT_IDS,
      productionProjectId: EXPECTED_PRODUCTION_PROJECT_ID,
    };
  }

  /**
   * Retrieves products based on the active catalogue mode and applies
   * the common filtering and sorting engine.
   */
  private mergeNewerProductOverrides(items: Product[], fetchStartSeq: number): Product[] {
    if (this.cachedProductsById.size === 0) return items;
    let changed = false;
    const merged: Product[] = [];
    for (const item of items) {
      const entry = this.cachedProductsById.get(item.id);
      if (entry && entry.seq > fetchStartSeq) {
        changed = true;
        if (entry.product) {
          merged.push(entry.product);
        }
      } else {
        merged.push(item);
      }
    }
    return changed ? merged : items;
  }

  public async getProducts(
    params?: ProductFilterParams & { fullCatalogue?: boolean },
  ): Promise<Product[]> {
    const forceRefresh = params?.forceRefresh ?? false;
    const fetchStartSeq = ++this.mutationSeq;
    let items: Product[] = [];

    if (
      this.mode === "production-readonly" ||
      (this.mode === "production-preview" && params?.fullCatalogue)
    ) {
      // Full production catalogue read-only query
      const result = await this.loadProductionCatalogue(forceRefresh);
      items = result.products;
    } else if (this.mode === "production-preview") {
      // Strictly read from allowlisted production product documents
      const previews = await fetchAllProductionProductPreviews({ optIn: true });
      items = this.mergeNewerProductOverrides(
        previews.map((p) => p.product),
        fetchStartSeq,
      );
      const now = Date.now();
      this.cachedProducts = items;
      this.cachedProductsAt = now;
      for (const prod of items) {
        const existingEntry = this.cachedProductsById.get(prod.id);
        if (!existingEntry || existingEntry.seq <= fetchStartSeq) {
          this.cachedProductsById.set(prod.id, { product: prod, fetchedAt: now, seq: ++this.mutationSeq });
        }
      }
      this.emitCatalogUpdate({ type: "catalog-refreshed", products: items });
    } else {
      // Test-only local catalogue. Normal runtime defaults to production-readonly above.
      const rawItems = await apiClient.get<unknown[]>("/products");
      this.skuSiblingsByMemberId.clear();
      this.canonicalIdByMemberId.clear();
      this.rawSkuByMemberId.clear();
      if (Array.isArray(rawItems)) {
        for (const rawItem of rawItems) {
          if (rawItem && typeof rawItem === "object" && !Array.isArray(rawItem)) {
            const record = rawItem as Record<string, unknown>;
            const rawId = typeof record["id"] === "string" ? record["id"].trim() : "";
            const rawSku = extractRawProductSku(record);
            if (rawId && rawSku) {
              this.rawSkuByMemberId.set(rawId, rawSku);
            }
          }
        }
      }
      const normalizedWithGroups = normalizeLegacyProductListWithMetadata(rawItems);
      this.registerCombinedSkuGroups(normalizedWithGroups.products);
      items = this.mergeNewerProductOverrides(
        normalizedWithGroups.products,
        fetchStartSeq,
      );
      const now = Date.now();
      this.cachedProducts = items;
      this.cachedProductsAt = now;
      for (const prod of items) {
        const existingEntry = this.cachedProductsById.get(prod.id);
        if (!existingEntry || existingEntry.seq <= fetchStartSeq) {
          this.cachedProductsById.set(prod.id, { product: prod, fetchedAt: now, seq: ++this.mutationSeq });
        }
      }
      this.emitCatalogUpdate({ type: "catalog-refreshed", products: items });
    }

    return filterAndSortProducts(items, this.buildFilterState(params));
  }

  /**
   * Retrieves a single product by identifier.
   */
  public async getProductById(
    id: string,
    options?: { forceRefresh?: boolean },
  ): Promise<Product | null> {
    const forceRefresh = options?.forceRefresh ?? false;
    if (!forceRefresh) {
      const cachedHit = this.getCachedProductByIdSnapshot(id);
      if (cachedHit) {
        return cachedHit;
      }
    }

    const inFlight = this.inFlightProductRefreshes.get(id);
    if (inFlight) {
      return inFlight;
    }

    const lookupPromise = this.fetchProductByIdUncached(id, forceRefresh);
    this.inFlightProductRefreshes.set(id, lookupPromise);
    try {
      return await lookupPromise;
    } finally {
      if (this.inFlightProductRefreshes.get(id) === lookupPromise) {
        this.inFlightProductRefreshes.delete(id);
      }
    }
  }

  private async fetchProductByIdUncached(
    id: string,
    forceRefresh: boolean,
  ): Promise<Product | null> {
    const canonicalId =
      this.canonicalIdByMemberId.get(id) ?? getProductionCanonicalProductId(id) ?? id;
    const knownSiblingIds =
      this.skuSiblingsByMemberId.get(id) ??
      this.skuSiblingsByMemberId.get(canonicalId) ??
      getProductionSkuMemberIds(id) ??
      getProductionSkuMemberIds(canonicalId);

    if (this.mode === "production-readonly") {
      if (knownSiblingIds && knownSiblingIds.length > 1) {
        const fetchedMembers = await Promise.all(
          knownSiblingIds.map((memberId) =>
            fetchProductionProductById(memberId, { optIn: true }).catch(() => null),
          ),
        );
        const validMembers = fetchedMembers.filter((item): item is Product => item !== null);
        if (validMembers.length > 0) {
          const combined = combineSkuVariantProducts(
            validMembers.map((member) => ({
              product: member,
              rawSku: this.rawSkuByMemberId.get(member.id) ?? getProductionRawSku(member.id),
              canCombineBySku: member.options.length === 1,
            })),
          );
          const targetProduct =
            combined.products.find((p) => p.id === canonicalId) ?? combined.products[0] ?? null;
          if (targetProduct) {
            this.registerCombinedSkuGroups([targetProduct]);
            this.upsertProductIntoCache(targetProduct);
            return targetProduct;
          }
        }
      }

      if (!forceRefresh && this.cachedProductionCataloguePromise) {
        const result = await this.loadProductionCatalogue();
        const resolvedId = getProductionCanonicalProductId(id) ?? id;
        const fromCatalog = result.products.find((item) => item.id === resolvedId);
        if (fromCatalog) {
          return fromCatalog;
        }
      }
      try {
        const product = await fetchProductionProductById(id, { optIn: true });
        if (product) {
          // On cold deep links to a single SKU document when full catalogue isn't loaded yet,
          // check the full catalogue so sibling SKU pack variants combine cleanly.
          const rawSku = getProductionRawSku(id);
          if (
            product.options.length === 1 &&
            parseSkuVariantGroup(rawSku) !== null &&
            !this.cachedProductionCatalogueResult
          ) {
            const fullCatalog = await this.loadProductionCatalogue(forceRefresh).catch(() => null);
            const resolvedId = getProductionCanonicalProductId(id) ?? id;
            const combinedMatch = fullCatalog?.products.find((item) => item.id === resolvedId);
            if (combinedMatch) {
              return combinedMatch;
            }
          }
          this.upsertProductIntoCache(product);
        } else {
          this.removeProductFromCache(id);
        }
        return product;
      } catch (err: any) {
        if (err.message?.includes("404") || err.message?.includes("not found")) {
          this.removeProductFromCache(id);
          return null;
        }
        throw err;
      }
    }

    if (this.mode === "production-preview") {
      // Enforce production allowlist: only approved products can be fetched
      if (!APPROVED_PRODUCTION_PRODUCT_IDS.includes(id as ApprovedProductionProductId)) {
        return null;
      }

      try {
        const preview = await fetchProductionProductPreview(id, {
          optIn: true,
        });
        if (preview.product) {
          this.upsertProductIntoCache(preview.product);
        }
        return preview.product;
      } catch (err: any) {
        if (err.message?.includes("404") || err.message?.includes("not found")) {
          this.removeProductFromCache(id);
          return null;
        }
        throw err;
      }
    }

    // Local mode: fetch from apiClient (Firestore Emulator / JSON Server)
    if (knownSiblingIds && knownSiblingIds.length > 1) {
      const rawMembers = await Promise.all(
        knownSiblingIds.map((memberId) =>
          apiClient.get<unknown>(`/products/${encodeURIComponent(memberId)}`).catch(() => null),
        ),
      );
      const validRaw = rawMembers.filter(Boolean);
      if (validRaw.length > 0) {
        const combined = normalizeLegacyProductListWithMetadata(validRaw);
        const targetProduct =
          combined.products.find((p) => p.id === canonicalId) ?? combined.products[0] ?? null;
        if (targetProduct) {
          this.registerCombinedSkuGroups([targetProduct]);
          this.upsertProductIntoCache(targetProduct);
          return targetProduct;
        }
      }
    }

    try {
      const rawProduct = await apiClient.get<unknown>(`/products/${id}`);
      const normalized = normalizeLegacyProduct(rawProduct, { docId: id });
      if (normalized) {
        this.upsertProductIntoCache(normalized);
      } else {
        this.removeProductFromCache(id);
      }
      return normalized;
    } catch (err: any) {
      if (err.message?.includes("404") || err.status === 404) {
        this.removeProductFromCache(id);
        return null;
      }
      throw err;
    }
  }

  /** Resolves a barcode for an order snapshot without exposing it on the storefront Product model. */
  public async getProductBarcodeById(id: string, optionIndex = 0): Promise<string | null> {
    const cachedProduct = this.getCachedProductByIdSnapshot(id);
    const sourceDocId = cachedProduct?.options[optionIndex]?.sourceProductId;
    const resolvedDocId = sourceDocId || id;
    const resolvedOptionIndex = sourceDocId && sourceDocId !== id ? 0 : optionIndex;

    if (this.mode === "production-readonly") {
      return fetchProductionProductBarcodeById(resolvedDocId, resolvedOptionIndex, { optIn: true });
    }

    if (this.mode === "production-preview") {
      if (!APPROVED_PRODUCTION_PRODUCT_IDS.includes(resolvedDocId as ApprovedProductionProductId)) {
        return null;
      }
      return fetchProductionProductBarcodeById(resolvedDocId, resolvedOptionIndex, { optIn: true });
    }

    try {
      const rawProduct = await apiClient.get<unknown>(
        `/products/${encodeURIComponent(resolvedDocId)}`,
      );
      if (!rawProduct || typeof rawProduct !== "object" || Array.isArray(rawProduct)) return null;
      return getProductBarcodeFromRawRecord(
        rawProduct as Record<string, unknown>,
        resolvedOptionIndex,
      );
    } catch (error: any) {
      if (error?.status === 404 || error?.message?.includes("404")) return null;
      throw error;
    }
  }

  /**
   * Retrieves full production catalogue diagnostic result when in production mode.
   */
  public async getFullProductionCatalogueResult(): Promise<ProductionCatalogueResult | null> {
    if (this.mode !== "production-readonly" && this.mode !== "production-preview") {
      return null;
    }
    return this.loadProductionCatalogue();
  }

  private loadProductionCatalogue(forceRefresh = false): Promise<ProductionCatalogueResult> {
    if (
      !forceRefresh &&
      this.cachedProductionCatalogueResult &&
      isFreshCacheTimestamp(this.cachedProductsAt)
    ) {
      return Promise.resolve(this.cachedProductionCatalogueResult);
    }
    if (!this.cachedProductionCataloguePromise) {
      const fetchStartSeq = ++this.mutationSeq;
      this.cachedProductionCataloguePromise = fetchFullProductionCatalogue({ optIn: true })
        .then((result) => {
          const now = Date.now();
          const mergedProducts = this.mergeNewerProductOverrides(result.products, fetchStartSeq);
          const finalResult =
            mergedProducts === result.products
              ? result
              : { ...result, products: mergedProducts };
          this.cachedProductionCatalogueResult = finalResult;
          this.cachedProducts = mergedProducts;
          this.cachedProductsAt = now;
          this.registerCombinedSkuGroups(mergedProducts);
          for (const prod of mergedProducts) {
            const existingEntry = this.cachedProductsById.get(prod.id);
            if (!existingEntry || existingEntry.seq <= fetchStartSeq) {
              this.cachedProductsById.set(prod.id, { product: prod, fetchedAt: now, seq: ++this.mutationSeq });
            }
          }
          if (finalResult.categoryResult?.categories && finalResult.categoryResult.categories.length > 0) {
            this.cachedCategories = finalResult.categoryResult.categories;
            this.cachedCategoriesAt = now;
          }
          this.emitCatalogUpdate({ type: "catalog-refreshed", products: mergedProducts });
          return finalResult;
        })
        .finally(() => {
          this.cachedProductionCataloguePromise = null;
        });
    }
    return this.cachedProductionCataloguePromise;
  }

  /**
   * Retrieves product categories.
   * In "production-readonly" mode, derives database-driven categories from live production Firestore.
   * In "local" mode, strictly queries the local apiClient without touching production.
   * Supports in-memory caching to avoid duplicate queries across components.
   */
  public async getCategories(forceRefresh = false): Promise<Category[]> {
    if (!forceRefresh && this.cachedCategories && isFreshCacheTimestamp(this.cachedCategoriesAt)) {
      return this.cachedCategories;
    }
    if (!forceRefresh && this.pendingCategoriesPromise) {
      return this.pendingCategoriesPromise;
    }

    this.pendingCategoriesPromise = (async () => {
      try {
        let categories: Category[] = [];
        if (this.mode === "production-readonly") {
          const fullResult = await this.getFullProductionCatalogueResult();
          if (
            fullResult?.categoryResult?.categories &&
            fullResult.categoryResult.categories.length > 0
          ) {
            categories = fullResult.categoryResult.categories;
          } else {
            const resolverResult = await resolveProductionCategories({ optIn: true });
            categories = resolverResult.categories;
          }
        } else {
          categories = await apiClient.get<Category[]>("/categories");
        }
        this.cachedCategories = categories;
        this.cachedCategoriesAt = Date.now();
        return categories;
      } finally {
        this.pendingCategoriesPromise = null;
      }
    })();

    return this.pendingCategoriesPromise;
  }

  /**
   * Retrieves promotional banners.
   */
  public async getBanners(): Promise<Banner[]> {
    return apiClient.get<Banner[]>("/banners");
  }

  /**
   * Retrieves similar product recommendations.
   */
  public async getSimilarProducts(productId: string, limit = 4): Promise<Product[]> {
    const allProducts = await this.getProducts();
    const currentProduct = allProducts.find((p) => p.id === productId);
    if (!currentProduct) return [];
    return getSimilarProducts(currentProduct, allProducts, { limit });
  }

  /**
   * Retrieves complementary product recommendations.
   */
  public async getComplementaryProducts(
    productId: string,
    limit = 4,
    excludeIds: string[] = [],
  ): Promise<Product[]> {
    const allProducts = await this.getProducts();
    const currentProduct = allProducts.find((p) => p.id === productId);
    if (!currentProduct) return [];
    return getComplementaryProducts(currentProduct, allProducts, {
      limit,
      excludeIds,
    });
  }
}

export const catalogDataSource = new CatalogDataSource();
