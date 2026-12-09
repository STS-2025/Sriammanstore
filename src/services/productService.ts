import { apiClient } from "./apiClient";
import type { Product, Category, Banner, Announcement, ProductReview } from "../types";
import {
  catalogDataSource,
  type CatalogDataSourceMode,
  type CatalogDataSourceStatus,
  type CatalogUpdateListener,
  type ProductFilterParams,
} from "./catalogDataSource";
import {
  getHomepageCategories,
  getCachedHomepageCategoriesSnapshot,
} from "./categoryService";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../firebase-config.jsx";
import { getIsolatedProductionFirestore } from "./productionPreviewService";

export type { ProductFilterParams };

const BANNERS_CACHE_TTL_MS = 60_000;
const ANNOUNCEMENTS_CACHE_TTL_MS = 2 * 60_000;

let cachedBanners: Banner[] | null = null;
let cachedBannersAt = 0;
let pendingBannersPromise: Promise<Banner[]> | null = null;

let cachedAnnouncements: Announcement[] | null = null;
let cachedAnnouncementsAt = 0;
let pendingAnnouncementsPromise: Promise<Announcement[]> | null = null;

export const productService = {
  /**
   * Retrieves products using the configured catalog data source ("local" by default).
   */
  async getProducts(params?: ProductFilterParams): Promise<Product[]> {
    return catalogDataSource.getProducts(params);
  },

  /**
   * Retrieves a single product by identifier.
   */
  async getProductById(
    id: string,
    options?: { forceRefresh?: boolean },
  ): Promise<Product | null> {
    return catalogDataSource.getProductById(id, options);
  },

  subscribeCatalogUpdates(listener: CatalogUpdateListener): () => void {
    return catalogDataSource.subscribeCatalogUpdates(listener);
  },

  /** Reads barcode metadata only for an order line snapshot. */
  async getProductBarcodeById(id: string, optionIndex = 0): Promise<string | null> {
    return catalogDataSource.getProductBarcodeById(id, optionIndex);
  },

  /**
   * Retrieves product categories from the configured Firebase categories collection.
   */
  async getHomepageCategories(): Promise<Category[]> {
    return getHomepageCategories();
  },

  /**
   * Retrieves product categories.
   */
  async getCategories(forceRefresh?: boolean): Promise<Category[]> {
    return catalogDataSource.getCategories(forceRefresh);
  },

  /**
   * Retrieves promotional banners with short-lived in-memory cache + in-flight dedupe.
   */
  async getBanners(options?: { forceRefresh?: boolean }): Promise<Banner[]> {
    const forceRefresh = options?.forceRefresh ?? false;
    if (!forceRefresh) {
      if (cachedBanners && Date.now() - cachedBannersAt < BANNERS_CACHE_TTL_MS) {
        return cachedBanners;
      }
      if (pendingBannersPromise) {
        return pendingBannersPromise;
      }
    }

    pendingBannersPromise = (async () => {
      try {
        const snapshot = await getDocs(collection(db, "banners"));
        const today = new Date();
        const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
        const parsed = snapshot.docs
          .map((document) => {
            const data = document.data();
            const stringField = (key: string) =>
              typeof data[key] === "string" ? (data[key] as string).trim() : "";
            const numberField = (key: string) =>
              typeof data[key] === "number" && Number.isFinite(data[key])
                ? (data[key] as number)
                : undefined;
            const booleanField = (key: string) =>
              typeof data[key] === "boolean" ? (data[key] as boolean) : undefined;
            const startDate = stringField("startDate");
            const endDate = stringField("endDate");
            return {
              id: document.id,
              title: stringField("title"),
              subtitle: stringField("subtitle"),
              subheading: stringField("subheading"),
              shortDescription: stringField("shortDescription"),
              tamilTitle: stringField("tamilTitle"),
              tamilSubheading: stringField("tamilSubheading"),
              tamilShortDescription: stringField("tamilShortDescription"),
              promoCode: stringField("promoCode"),
              promoDiscount: stringField("promoDiscount"),
              buttonText: stringField("buttonText"),
              imageUrl:
                stringField("desktopImageUrl") || stringField("imageUrl") || stringField("image"),
              desktopImageUrl: stringField("desktopImageUrl"),
              mobileImageUrl: stringField("mobileImageUrl"),
              videoUrl: stringField("videoUrl"),
              redirectUrl: stringField("redirectUrl"),
              placement: stringField("placement"),
              status: stringField("status"),
              startDate,
              endDate,
              priority: numberField("priority"),
              contentMaxWidth: numberField("contentMaxWidth"),
              textPosition: stringField("textPosition"),
              textAlignment: stringField("textAlignment"),
              verticalAlignment: stringField("verticalAlignment"),
              headingFontSize: numberField("headingFontSize"),
              subheadingFontSize: numberField("subheadingFontSize"),
              headingColor: stringField("headingColor"),
              subheadingColor: stringField("subheadingColor"),
              buttonTextColor: stringField("buttonTextColor"),
              buttonBackgroundColor: stringField("buttonBackgroundColor"),
              bannerBackgroundColor: stringField("bannerBackgroundColor"),
              overlayColor: stringField("overlayColor"),
              customOverlayColor: stringField("customOverlayColor"),
              overlayOpacity: numberField("overlayOpacity"),
              imageOverlayEnabled: booleanField("imageOverlayEnabled"),
              showTitle: booleanField("showTitle"),
              showSubheading: booleanField("showSubheading"),
              showDescription: booleanField("showDescription"),
              showButton: booleanField("showButton"),
              showPromoCode: booleanField("showPromoCode"),
              showPromoDiscount: booleanField("showPromoDiscount"),
              ...(stringField("categorySlug") ? { categorySlug: stringField("categorySlug") } : {}),
            };
          })
          .filter((banner) => {
            const activeStatus =
              !banner.status ||
              ["active", "published", "scheduled"].includes(banner.status.toLowerCase());
            const homepagePlacement =
              !banner.placement ||
              ["homepage_slider", "homepage", "home"].includes(banner.placement.toLowerCase());
            const started = !banner.startDate || banner.startDate <= todayKey;
            const notExpired = !banner.endDate || banner.endDate >= todayKey;
            return (
              Boolean(banner.imageUrl) && activeStatus && homepagePlacement && started && notExpired
            );
          })
          .sort(
            (left, right) =>
              (left.priority ?? Number.MAX_SAFE_INTEGER) -
              (right.priority ?? Number.MAX_SAFE_INTEGER),
          );
        cachedBanners = parsed;
        cachedBannersAt = Date.now();
        return parsed;
      } finally {
        pendingBannersPromise = null;
      }
    })();

    return pendingBannersPromise;
  },

  async getAnnouncements(options?: { forceRefresh?: boolean }): Promise<Announcement[]> {
    const forceRefresh = options?.forceRefresh ?? false;
    if (!forceRefresh) {
      if (cachedAnnouncements && Date.now() - cachedAnnouncementsAt < ANNOUNCEMENTS_CACHE_TTL_MS) {
        return cachedAnnouncements;
      }
      if (pendingAnnouncementsPromise) {
        return pendingAnnouncementsPromise;
      }
    }

    pendingAnnouncementsPromise = (async () => {
      try {
        const snapshot = await getDocs(collection(db, "announcements"));
        const parsed = snapshot.docs
          .map((document) => {
            const data = document.data();
            const text = [data["text"], data["message"], data["title"], data["announcement"]].find(
              (value) => typeof value === "string" && value.trim(),
            ) as string | undefined;
            return {
              id: document.id,
              text: text?.trim() || "",
              ...(typeof data["bgColor"] === "string" && data["bgColor"].trim()
                ? { bgColor: data["bgColor"].trim() }
                : {}),
              ...(typeof data["textColor"] === "string" && data["textColor"].trim()
                ? { textColor: data["textColor"].trim() }
                : {}),
              ...(typeof data["displayOrder"] === "number"
                ? { displayOrder: data["displayOrder"] }
                : {}),
              isActive: data["isActive"] !== false && data["active"] !== false,
            };
          })
          .filter((announcement) => announcement.text && announcement.isActive)
          .sort(
            (a, b) =>
              (a.displayOrder ?? Number.MAX_SAFE_INTEGER) -
              (b.displayOrder ?? Number.MAX_SAFE_INTEGER),
          );
        cachedAnnouncements = parsed;
        cachedAnnouncementsAt = Date.now();
        return parsed;
      } finally {
        pendingAnnouncementsPromise = null;
      }
    })();

    return pendingAnnouncementsPromise;
  },

  getCachedProductsSnapshot(params?: ProductFilterParams): Product[] | null {
    return catalogDataSource.getCachedProductsSnapshot(params);
  },

  getCachedCategoriesSnapshot(): Category[] | null {
    return catalogDataSource.getCachedCategoriesSnapshot();
  },

  getCachedHomepageCategoriesSnapshot(): Category[] | null {
    return getCachedHomepageCategoriesSnapshot();
  },

  getCachedProductByIdSnapshot(id: string): Product | null {
    return catalogDataSource.getCachedProductByIdSnapshot(id);
  },

  getCachedBannersSnapshot(): Banner[] | null {
    if (!cachedBanners || Date.now() - cachedBannersAt >= BANNERS_CACHE_TTL_MS) {
      return null;
    }
    return cachedBanners;
  },

  getCachedAnnouncementsSnapshot(): Announcement[] | null {
    if (!cachedAnnouncements || Date.now() - cachedAnnouncementsAt >= ANNOUNCEMENTS_CACHE_TTL_MS) {
      return null;
    }
    return cachedAnnouncements;
  },

  getCachedProductionCatalogueResultSnapshot() {
    return catalogDataSource.getCachedProductionCatalogueResultSnapshot();
  },

  /**
   * Retrieves similar product recommendations.
   */
  async getSimilarProducts(productId: string, limit = 4): Promise<Product[]> {
    return catalogDataSource.getSimilarProducts(productId, limit);
  },

  /**
   * Retrieves complementary product recommendations.
   */
  async getComplementaryProducts(
    productId: string,
    limit = 4,
    excludeIds: string[] = []
  ): Promise<Product[]> {
    return catalogDataSource.getComplementaryProducts(productId, limit, excludeIds);
  },

  /**
   * Gets the active catalog mode ("local" | "production-preview").
   */
  getCatalogMode(): CatalogDataSourceMode {
    return catalogDataSource.getMode();
  },

  /**
   * Sets the active catalog mode explicitly.
   */
  setCatalogMode(mode: CatalogDataSourceMode): void {
    catalogDataSource.setMode(mode);
  },

  /**
   * Resets the catalog mode back to the default ("local").
   */
  resetCatalogMode(): void {
    catalogDataSource.resetMode();
  },

  /**
   * Gets catalog status diagnostic snapshot.
   */
  getCatalogStatus(): CatalogDataSourceStatus {
    return catalogDataSource.getStatus();
  },

  /**
   * Fetches full production catalogue diagnostic result when in production mode.
   */
  async getFullProductionCatalogueResult() {
    return catalogDataSource.getFullProductionCatalogueResult();
  },

  /**
   * Synchronizes updated aggregate ratings into in-memory catalog caches immediately.
   */
  applyProductRatingUpdates(
    updates: Array<{ productId: string; rating: number; reviewCount: number }>,
  ): void {
    catalogDataSource.applyProductRatingUpdates(updates);
  },

  /**
   * Retrieves verified customer reviews for a product, sorted newest-first.
   */
  async getProductReviews(productId: string): Promise<ProductReview[]> {
    const cleanId = String(productId || "").trim();
    if (!cleanId) return [];

    const sortReviews = (items: ProductReview[]) =>
      [...items].sort(
        (a, b) =>
          new Date(b.createdAt || 0).getTime() -
          new Date(a.createdAt || 0).getTime(),
      );

    try {
      const mode = catalogDataSource.getMode();
      if (mode === "production-readonly" || mode === "production-preview") {
        const { db: prodDb } = getIsolatedProductionFirestore();
        const snap = await getDocs(
          query(
            collection(prodDb, "productReviews"),
            where("productId", "==", cleanId),
            limit(25),
          ),
        );
        const docs = snap.docs.map((docSnap) => {
          const data = docSnap.data() as Record<string, unknown>;
          return {
            id: String(data["id"] || docSnap.id),
            productId: String(data["productId"] || cleanId),
            orderId: String(data["orderId"] || ""),
            userId: String(data["userId"] || ""),
            customerName: String(data["customerName"] || "Verified Customer"),
            ...(typeof data["city"] === "string" && data["city"].trim()
              ? { city: data["city"].trim() }
              : {}),
            rating: Number(data["rating"] || 0),
            ...(typeof data["comment"] === "string" && data["comment"].trim()
              ? { comment: data["comment"].trim() }
              : {}),
            ...(typeof data["variantLabel"] === "string" &&
            data["variantLabel"].trim()
              ? { variantLabel: data["variantLabel"].trim() }
              : {}),
            verifiedPurchase: data["verifiedPurchase"] !== false,
            ...(typeof data["source"] === "string"
              ? { source: data["source"] }
              : {}),
            createdAt: String(data["createdAt"] || new Date().toISOString()),
          } satisfies ProductReview;
        });
        return sortReviews(docs.filter((r) => r.rating >= 1 && r.rating <= 5));
      }

      const raw = await apiClient.get<ProductReview[]>("/productReviews", {
        productId: cleanId,
      });
      return sortReviews(
        (raw || []).filter(
          (r) =>
            r &&
            r.productId === cleanId &&
            typeof r.rating === "number" &&
            r.rating >= 1 &&
            r.rating <= 5,
        ),
      );
    } catch {
      return [];
    }
  },
};
