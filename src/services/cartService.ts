import type { CartItem, Product } from "../types";
import { buildCartKey } from "../lib/productUtils";
import { authService } from "./authService";
import { authManager } from "./authAdapter";
import { resolveCustomerDataSource } from "./customerDataSourceResolver";
import { productService } from "./productService";

export const CART_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const GUEST_CART_KEY = "sri_amman_guest_cart_v1";
const USER_CART_KEY_PREFIX = "sri_amman_user_cart_v1_";
const GUEST_SESSION_KEY = "sass_guest_session_id";
const CART_UPDATED_AT_SUFFIX = "__updated_at";

const memoryCartFallback = new Map<string, { items: CartItem[]; updatedAt: number }>();

function updatedAtKeyFor(storageKey: string): string {
  return `${storageKey}${CART_UPDATED_AT_SUFFIX}`;
}

function isCartTimestampExpired(updatedAt: number, ttlMs = CART_CACHE_TTL_MS): boolean {
  return !Number.isFinite(updatedAt) || updatedAt <= 0 || Date.now() - updatedAt >= ttlMs;
}

function clearCartStorageKey(storageKey: string): void {
  memoryCartFallback.delete(storageKey);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(storageKey);
    window.localStorage.removeItem(updatedAtKeyFor(storageKey));
  } catch {
    // Ignore storage removal errors.
  }
}

function readCartSnapshot(storageKey: string): CartItem[] {
  if (typeof window === "undefined") {
    const entry = memoryCartFallback.get(storageKey);
    if (!entry) return [];
    if (isCartTimestampExpired(entry.updatedAt)) {
      memoryCartFallback.delete(storageKey);
      return [];
    }
    return entry.items.map((item) => ({ ...item }));
  }

  try {
    const rawItems = window.localStorage.getItem(storageKey);
    if (!rawItems) {
      window.localStorage.removeItem(updatedAtKeyFor(storageKey));
      return [];
    }

    const parsed = JSON.parse(rawItems);
    if (!Array.isArray(parsed)) {
      clearCartStorageKey(storageKey);
      return [];
    }

    const validItems = parsed.filter(
      (item): item is CartItem =>
        Boolean(item) && typeof item.productId === "string" && typeof item.quantity === "number",
    );

    if (validItems.length === 0) {
      clearCartStorageKey(storageKey);
      return [];
    }

    const rawUpdatedAt = window.localStorage.getItem(updatedAtKeyFor(storageKey));
    if (rawUpdatedAt !== null) {
      const updatedAt = Number(rawUpdatedAt);
      if (isCartTimestampExpired(updatedAt)) {
        clearCartStorageKey(storageKey);
        return [];
      }
    } else {
      // Seed missing timestamp cleanly for any pre-existing cart array in cache.
      window.localStorage.setItem(updatedAtKeyFor(storageKey), String(Date.now()));
    }

    return validItems;
  } catch {
    return [];
  }
}

function writeCartSnapshot(storageKey: string, items: CartItem[]): void {
  if (items.length === 0) {
    clearCartStorageKey(storageKey);
    return;
  }

  const now = Date.now();
  if (typeof window === "undefined") {
    memoryCartFallback.set(storageKey, {
      items: items.map((item) => ({ ...item })),
      updatedAt: now,
    });
    return;
  }

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(items));
    window.localStorage.setItem(updatedAtKeyFor(storageKey), String(now));
  } catch (error) {
    throw new Error(
      "Your browser could not save this cart. Check available storage and try again.",
      { cause: error },
    );
  }
}

function readGuestCartSnapshot(): CartItem[] {
  return readCartSnapshot(GUEST_CART_KEY);
}

function writeGuestCartSnapshot(items: CartItem[]): void {
  writeCartSnapshot(GUEST_CART_KEY, items);
}

function getGuestSessionId(): string {
  if (typeof window === "undefined") return "guest_session";
  try {
    let guestId = window.localStorage.getItem(GUEST_SESSION_KEY);
    if (!guestId) {
      guestId = `guest_${crypto.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;
      window.localStorage.setItem(GUEST_SESSION_KEY, guestId);
    }
    return guestId;
  } catch {
    return "guest_session";
  }
}

function cartItemKey(item: CartItem): string {
  return item.cartKey || item.id;
}

function guestCartFingerprint(items: CartItem[]): string {
  return JSON.stringify(items.map((item) => [cartItemKey(item), item.quantity]).sort());
}

const inFlightGuestMerges = new Map<string, Promise<CartItem[]>>();

function resolveCartStorageTarget(userId?: string): {
  storageKey: string;
  isGuest: boolean;
  effectiveUser: string;
} {
  const explicitUserId = userId?.trim();
  const currentUserId = explicitUserId || authService.getCurrentUser()?.id?.trim();

  if (!currentUserId || currentUserId.startsWith("guest_") || currentUserId === "guest_session") {
    const guestId = getGuestSessionId();
    return {
      storageKey: GUEST_CART_KEY,
      isGuest: true,
      effectiveUser: explicitUserId || guestId,
    };
  }

  let effectiveUser = currentUserId;
  try {
    effectiveUser = resolveCustomerDataSource(currentUserId).canonicalCustomerId;
  } catch {
    effectiveUser = currentUserId;
  }

  return {
    storageKey: `${USER_CART_KEY_PREFIX}${effectiveUser}`,
    isGuest: false,
    effectiveUser,
  };
}

export const cartService = {
  getEffectiveUserId(userId?: string): string {
    if (userId && typeof userId === "string" && userId.trim()) {
      try {
        return resolveCustomerDataSource(userId).canonicalCustomerId;
      } catch {
        return userId.trim();
      }
    }
    const currentUser = authService.getCurrentUser();
    if (currentUser?.id && typeof currentUser.id === "string" && currentUser.id.trim()) {
      return currentUser.id.trim();
    }
    if (typeof window !== "undefined") {
      let guestId = localStorage.getItem("sass_guest_session_id");
      if (!guestId) {
        guestId = `guest_${Date.now()}`;
        localStorage.setItem("sass_guest_session_id", guestId);
      }
      return guestId;
    }
    return "guest_session";
  },

  isCartCacheExpired(userId?: string): boolean {
    const { storageKey } = resolveCartStorageTarget(userId);
    if (typeof window === "undefined") {
      const entry = memoryCartFallback.get(storageKey);
      return Boolean(entry && isCartTimestampExpired(entry.updatedAt));
    }
    try {
      const rawItems = window.localStorage.getItem(storageKey);
      if (!rawItems) return false;
      const rawUpdatedAt = window.localStorage.getItem(updatedAtKeyFor(storageKey));
      if (rawUpdatedAt === null) return false;
      return isCartTimestampExpired(Number(rawUpdatedAt));
    } catch {
      return false;
    }
  },

  async getGuestCart(isVIP = false): Promise<CartItem[]> {
    const snapshot = readGuestCartSnapshot();
    if (!snapshot.length) return [];

    const snapshotFingerprint = guestCartFingerprint(snapshot);
    const refreshed = await this.refreshCartItemDetails(snapshot, isVIP);
    const latestSnapshot = readGuestCartSnapshot();
    if (guestCartFingerprint(latestSnapshot) === snapshotFingerprint) {
      writeGuestCartSnapshot(refreshed);
      return refreshed;
    }

    // Preserve concurrent guest cart mutations written while product details were loading.
    const refreshedByKey = new Map(refreshed.map((item) => [cartItemKey(item), item]));
    return latestSnapshot.map((item) => {
      const updated = refreshedByKey.get(cartItemKey(item));
      return updated ? { ...updated, quantity: item.quantity } : item;
    });
  },

  async refreshCartItemDetails(items: CartItem[], isVIP = false): Promise<CartItem[]> {
    const products = await Promise.all(
      items.map((item) =>
        productService.getProductById(item.productId, { forceRefresh: true }).catch(() => null),
      ),
    );
    return items.map((item, index) => {
      const product = products[index];
      if (!product || product.isActive === false) {
        return { ...item, stock: 0 };
      }

      const optionIndex = product.options.findIndex(
        (option) =>
          option.unit.toLowerCase() === item.unit.toLowerCase() &&
          String(option.unitSize) === String(item.unitSize),
      );
      const matchedIndex = optionIndex >= 0 ? optionIndex : item.optionIndex;
      const option = product.options[matchedIndex];
      if (!option) return { ...item, name: product.name, image: product.imageUrl, stock: 0 };
      const optionImage = option.imageUrl || product.imageUrl;

      const cartKey = buildCartKey(product.id, matchedIndex, option.unit, option.unitSize);
      return {
        ...item,
        id: cartKey,
        cartKey,
        productId: product.id,
        optionIndex: matchedIndex,
        unit: option.unit,
        unitSize: option.unitSize,
        name: `${product.name} (${option.unitSize}${option.unit})`,
        price:
          isVIP && option.specialPrice && option.specialPrice > 0
            ? option.specialPrice
            : option.offerPrice || option.mrp,
        mrp: option.mrp,
        ...(option.specialPrice !== undefined ? { specialPrice: option.specialPrice } : {}),
        image: optionImage,
        stock: option.stock,
      };
    });
  },

  async getCart(userId?: string, _legacySassId?: string): Promise<CartItem[]> {
    const isProd = authManager.getMode() === "production";
    if (userId === "" && isProd) return [];

    const { storageKey, isGuest, effectiveUser } = resolveCartStorageTarget(userId);
    if (isGuest) {
      return this.getGuestCart();
    }

    const cachedItems = readCartSnapshot(storageKey);
    return cachedItems.map((item) => {
      const canonicalKey = cartItemKey(item);
      return {
        ...item,
        id: canonicalKey,
        cartKey: canonicalKey,
        userId: item.userId || effectiveUser,
      };
    });
  },

  async mergeGuestCart(
    userId: string,
    _legacySassId?: string,
    isVIP = false,
  ): Promise<CartItem[]> {
    const cleanUserId = userId.trim();
    if (!cleanUserId) {
      throw new Error("A verified customer identity is required to sync the cart.");
    }

    const existingMerge = inFlightGuestMerges.get(cleanUserId);
    if (existingMerge) return existingMerge;

    const mergePromise = (async () => {
      const rawGuestItems = readGuestCartSnapshot();
      if (!rawGuestItems.length) return [];

      const guestItems = await this.getGuestCart(isVIP);
      const unavailableItems = guestItems.filter((item) => item.stock <= 0);
      if (unavailableItems.length > 0) {
        throw new Error(
          `Some items are unavailable and were kept in your guest cart: ${unavailableItems.map((item) => item.name).join(", ")}. Remove them or try again after checking availability.`,
        );
      }

      const { storageKey, effectiveUser } = resolveCartStorageTarget(cleanUserId);
      const customerItems = readCartSnapshot(storageKey);
      const mergedByKey = new Map<string, CartItem>();

      for (const existing of customerItems) {
        const key = cartItemKey(existing);
        mergedByKey.set(key, {
          ...existing,
          id: key,
          cartKey: key,
          userId: effectiveUser,
        });
      }

      for (const guestItem of guestItems) {
        const key = cartItemKey(guestItem);
        const current = mergedByKey.get(key);
        const desiredQuantity = Math.min(
          (current?.quantity || 0) + guestItem.quantity,
          guestItem.stock,
        );
        mergedByKey.set(key, {
          ...(current || guestItem),
          ...guestItem,
          id: key,
          cartKey: key,
          userId: effectiveUser,
          quantity: desiredQuantity,
        });
      }

      writeCartSnapshot(storageKey, [...mergedByKey.values()]);

      if (guestCartFingerprint(readGuestCartSnapshot()) === guestCartFingerprint(rawGuestItems)) {
        writeGuestCartSnapshot([]);
      }

      return guestItems;
    })();

    inFlightGuestMerges.set(cleanUserId, mergePromise);
    try {
      return await mergePromise;
    } finally {
      if (inFlightGuestMerges.get(cleanUserId) === mergePromise) {
        inFlightGuestMerges.delete(cleanUserId);
      }
    }
  },

  async addToCart(
    product: Product,
    optionIndex: number = 0,
    quantity: number = 1,
    userId?: string,
    isVIP: boolean = false,
  ): Promise<CartItem> {
    const option = product.options[optionIndex] || product.options[0];
    if (!option) throw new Error("Product option not found");

    if (option.stock <= 0) {
      throw new Error("This product is currently out of stock");
    }

    const { storageKey, isGuest, effectiveUser } = resolveCartStorageTarget(userId);
    const optionImage = option.imageUrl || product.imageUrl;
    const cartKey = buildCartKey(product.id, optionIndex, option.unit, option.unitSize);
    const price =
      isVIP && option.specialPrice && option.specialPrice > 0
        ? option.specialPrice
        : option.offerPrice || option.mrp;

    const items = readCartSnapshot(storageKey);
    const existing = items.find((item) => cartItemKey(item) === cartKey);

    if (existing) {
      const nextQuantity = existing.quantity + quantity;
      if (nextQuantity > option.stock) {
        throw new Error(`Only ${option.stock} units available in stock`);
      }
      existing.quantity = nextQuantity;
      existing.stock = option.stock;
      existing.price = price;
      existing.mrp = option.mrp;
      if (option.specialPrice !== undefined) {
        existing.specialPrice = option.specialPrice;
      } else {
        delete existing.specialPrice;
      }
      existing.name = `${product.name} (${option.unitSize}${option.unit})`;
      existing.image = optionImage;
      if (!isGuest) existing.userId = effectiveUser;

      writeCartSnapshot(storageKey, items);
      return {
        ...existing,
        id: cartKey,
        cartKey,
        ...(isGuest ? {} : { userId: effectiveUser }),
      };
    }

    if (quantity > option.stock) {
      throw new Error(`Only ${option.stock} units available in stock`);
    }

    const newItem: CartItem = {
      id: cartKey,
      cartKey,
      ...(isGuest ? {} : { userId: effectiveUser }),
      productId: product.id,
      optionIndex,
      unit: option.unit,
      unitSize: option.unitSize,
      name: `${product.name} (${option.unitSize}${option.unit})`,
      price,
      mrp: option.mrp,
      ...(option.specialPrice !== undefined ? { specialPrice: option.specialPrice } : {}),
      quantity,
      image: optionImage,
      stock: option.stock,
    };

    items.push(newItem);
    writeCartSnapshot(storageKey, items);
    return { ...newItem };
  },

  async updateQuantity(
    cartKey: string,
    quantity: number,
    userId?: string,
  ): Promise<CartItem | null> {
    const { storageKey, isGuest, effectiveUser } = resolveCartStorageTarget(userId);
    const canonicalKey = cartKey.replace(new RegExp(`^${effectiveUser}__`), "");
    const items = readCartSnapshot(storageKey);
    const index = items.findIndex(
      (item) => cartItemKey(item) === cartKey || cartItemKey(item) === canonicalKey,
    );
    if (index < 0) return null;

    if (quantity <= 0) {
      items.splice(index, 1);
      writeCartSnapshot(storageKey, items);
      return null;
    }

    const item = items[index]!;
    if (item.stock <= 0) throw new Error("This product is currently unavailable");
    item.quantity = Math.min(quantity, item.stock);
    if (!isGuest) item.userId = effectiveUser;

    writeCartSnapshot(storageKey, items);
    return {
      ...item,
      id: cartItemKey(item),
      cartKey: cartItemKey(item),
      ...(isGuest ? {} : { userId: effectiveUser }),
    };
  },

  async removeFromCart(cartKey: string, userId?: string): Promise<void> {
    const { storageKey, effectiveUser } = resolveCartStorageTarget(userId);
    const canonicalKey = cartKey.replace(new RegExp(`^${effectiveUser}__`), "");
    const items = readCartSnapshot(storageKey).filter(
      (item) => cartItemKey(item) !== cartKey && cartItemKey(item) !== canonicalKey,
    );
    writeCartSnapshot(storageKey, items);
  },

  async clearCart(userId?: string): Promise<void> {
    const { storageKey } = resolveCartStorageTarget(userId);
    clearCartStorageKey(storageKey);
  },
};
