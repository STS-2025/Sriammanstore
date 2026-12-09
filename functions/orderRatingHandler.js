"use strict";

const DEFAULT_NESTED_CATEGORIES = [
  "Grocery",
  "Cooking Oil",
  "Spices",
  "cat-groceries",
];

function makeError(HttpsError, code, message) {
  return new HttpsError(code, message);
}

function normalizeCustomerId(value) {
  const clean = String(value || "").trim();
  if (/^SASS/i.test(clean)) {
    return `ONCUS${clean.slice(4)}`;
  }
  return clean;
}

function toLegacySassId(value) {
  const clean = String(value || "").trim();
  if (/^ONCUS/i.test(clean)) {
    return `SASS${clean.slice(5)}`;
  }
  return clean;
}

function isDeliveredStatus(orderData) {
  if (!orderData || typeof orderData !== "object") return false;
  const candidates = [
    orderData.operationalStatus,
    orderData.deliveryStatus,
    orderData.dispatchStatus,
    orderData.orderStatus,
    orderData.currentStage,
    orderData.stage,
    orderData.lifecycleStage,
    orderData.status,
    orderData.delivery && orderData.delivery.status,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      const norm = candidate.toLowerCase().replace(/[_-]+/g, " ").trim();
      return norm === "delivered" || norm === "completed";
    }
  }
  return false;
}

function isOrderAlreadyRated(orderData) {
  if (!orderData || typeof orderData !== "object") return false;
  if (orderData.orderRating && typeof orderData.orderRating === "object") {
    return true;
  }
  if (typeof orderData.ratedAt === "string" && orderData.ratedAt.trim()) {
    return true;
  }
  if (
    typeof orderData.rating === "number" &&
    Number.isFinite(orderData.rating) &&
    orderData.rating > 0
  ) {
    return true;
  }
  return false;
}

function computeUpdatedProductRating(currentData, submittedRating) {
  const data = currentData && typeof currentData === "object" ? currentData : {};
  const rawCount = Number(data.reviewCount ?? data.ratingCount ?? 0);
  const oldCount =
    Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;

  const rawRating = Number(
    data.rating ?? data.averageRating ?? data.avgRating ?? 0,
  );
  const oldRating =
    Number.isFinite(rawRating) && rawRating > 0 && rawRating <= 5
      ? rawRating
      : 0;

  const rawSum = Number(data.ratingSum);
  const oldSum =
    data.ratingSum !== undefined &&
    data.ratingSum !== null &&
    Number.isFinite(rawSum) &&
    rawSum >= 0
      ? rawSum
      : oldRating * oldCount;

  const newCount = oldCount + 1;
  const newSum = Number((oldSum + submittedRating).toFixed(4));
  const newRating = Math.round((newSum / newCount) * 10) / 10;

  return {
    rating: newRating,
    reviewCount: newCount,
    ratingSum: newSum,
  };
}

function extractUniqueOrderProducts(items) {
  const byProductId = new Map();
  if (!Array.isArray(items)) return [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const productId = String(
      item.productId || item.id || item.itemCode || "",
    ).trim();
    if (!productId) continue;

    const unitSize = String(item.unitSize ?? item.packSize ?? item.weight ?? "").trim();
    const unit = String(item.unit ?? "").trim();
    const variant = [unitSize, unit].filter(Boolean).join(" ").trim();

    if (!byProductId.has(productId)) {
      byProductId.set(productId, {
        productId,
        name: String(item.name || item.productName || item.title || "Item"),
        variants: variant ? [variant] : [],
      });
    } else if (variant) {
      const existing = byProductId.get(productId);
      if (!existing.variants.includes(variant)) {
        existing.variants.push(variant);
      }
    }
  }

  return Array.from(byProductId.values());
}

function profileOwnedByUid(data, uid) {
  if (!data || typeof data !== "object") return false;
  return (
    data.uid === uid ||
    (Array.isArray(data.linkedUids) && data.linkedUids.includes(uid))
  );
}

function isCustomerIdMatching(ownerId, callerIds) {
  if (!ownerId) return false;
  const normalizedOwner = normalizeCustomerId(ownerId);
  const legacyOwner = toLegacySassId(ownerId);
  return callerIds.some(
    (id) =>
      id &&
      (id === ownerId ||
        id === normalizedOwner ||
        id === legacyOwner ||
        normalizeCustomerId(id) === normalizedOwner),
  );
}

async function resolveCallerIdentities(db, uid) {
  const ids = new Set([uid]);
  let primaryCustomerId = "";
  let legacySassId = "";

  const uidSnap = await db.doc(`usersByUid/${uid}`).get();
  if (uidSnap.exists) {
    const uidData = uidSnap.data() || {};
    const mappedIds = [
      uidData.customerId,
      uidData.userDocId,
      uidData.legacySassId,
    ];
    for (const candidate of mappedIds) {
      if (typeof candidate === "string" && candidate.trim()) {
        const clean = candidate.trim();
        ids.add(clean);
        ids.add(normalizeCustomerId(clean));
        ids.add(toLegacySassId(clean));
        if (/^ONCUS/i.test(clean) && !primaryCustomerId) {
          primaryCustomerId = clean;
        }
        if (/^SASS/i.test(clean) && !legacySassId) {
          legacySassId = clean;
        }
      }
    }
    if (!primaryCustomerId && legacySassId) {
      primaryCustomerId = normalizeCustomerId(legacySassId);
    }
  }

  return {
    ids: Array.from(ids).filter(Boolean),
    primaryCustomerId,
    legacySassId,
  };
}

async function findOrderRef(db, cleanOrderId, caller) {
  const directTopRef = db.doc(`orders/${cleanOrderId}`);
  const directTopSnap = await directTopRef.get();
  if (directTopSnap.exists) {
    return {
      primaryRef: directTopRef,
      initialData: directTopSnap.data() || {},
      topLevelRef: directTopRef,
    };
  }

  const topQuerySnap = await db
    .collection("orders")
    .where("orderId", "==", cleanOrderId)
    .limit(1)
    .get();
  if (!topQuerySnap.empty && topQuerySnap.docs[0]) {
    const docSnap = topQuerySnap.docs[0];
    return {
      primaryRef: docSnap.ref,
      initialData: docSnap.data() || {},
      topLevelRef: docSnap.ref,
    };
  }

  const candidateSubCollections = [];
  if (caller.primaryCustomerId) {
    candidateSubCollections.push(`onlineCustomers/${caller.primaryCustomerId}/orders`);
  }
  if (caller.legacySassId) {
    candidateSubCollections.push(`users/${caller.legacySassId}/orders`);
  }

  for (const subPath of candidateSubCollections) {
    const subRef = db.doc(`${subPath}/${cleanOrderId}`);
    const subSnap = await subRef.get();
    if (subSnap.exists) {
      return {
        primaryRef: subRef,
        initialData: subSnap.data() || {},
        topLevelRef: null,
      };
    }

    const subQuery = await db
      .collection(subPath)
      .where("orderId", "==", cleanOrderId)
      .limit(1)
      .get();
    if (!subQuery.empty && subQuery.docs[0]) {
      const docSnap = subQuery.docs[0];
      return {
        primaryRef: docSnap.ref,
        initialData: docSnap.data() || {},
        topLevelRef: null,
      };
    }
  }

  return null;
}

async function verifyOrderOwnership(db, orderData, uid, caller) {
  if (!orderData || typeof orderData !== "object") return false;
  if (
    orderData.buyerUid === uid ||
    (orderData.userProfile && orderData.userProfile.uid === uid)
  ) {
    return true;
  }

  const ownerCandidates = [
    orderData.customerId,
    orderData.userId,
    orderData.buyerId,
    orderData.userProfile && orderData.userProfile.userId,
  ]
    .map((v) => String(v || "").trim())
    .filter(Boolean);

  for (const ownerId of ownerCandidates) {
    if (isCustomerIdMatching(ownerId, caller.ids)) {
      return true;
    }
  }

  // Fallback check on onlineCustomers/users doc directly
  for (const ownerId of ownerCandidates) {
    const normalizedId = normalizeCustomerId(ownerId);
    const [onlineSnap, legacySnap] = await Promise.all([
      normalizedId
        ? db.doc(`onlineCustomers/${normalizedId}`).get()
        : Promise.resolve(null),
      db.doc(`users/${ownerId}`).get(),
    ]);
    if (
      (onlineSnap && onlineSnap.exists && profileOwnedByUid(onlineSnap.data(), uid)) ||
      (legacySnap && legacySnap.exists && profileOwnedByUid(legacySnap.data(), uid))
    ) {
      return true;
    }
  }

  return false;
}

async function resolveCategorySegments(db) {
  const segments = new Set(DEFAULT_NESTED_CATEGORIES);
  try {
    const catSnap = await db.collection("categories").get();
    const docs = catSnap && Array.isArray(catSnap.docs) ? catSnap.docs : [];
    for (const docSnap of docs) {
      const data = typeof docSnap.data === "function" ? docSnap.data() : {};
      for (const candidate of [docSnap.id, data.name, data.slug]) {
        if (typeof candidate === "string" && candidate.trim()) {
          segments.add(candidate.trim());
        }
      }
    }
  } catch {
    // Default nested category candidates remain active
  }
  return Array.from(segments);
}

function createSubmitOrderRatingHandler({ db, HttpsError }) {
  return async function submitOrderRating(request) {
    if (!request.auth || typeof request.auth.uid !== "string" || !request.auth.uid) {
      throw makeError(HttpsError, "unauthenticated", "Authentication is required.");
    }
    const uid = request.auth.uid;
    const payload = request.data && typeof request.data === "object" ? request.data : {};

    const cleanOrderId =
      typeof payload.orderId === "string" ? payload.orderId.trim() : "";
    if (!cleanOrderId || cleanOrderId.length > 128) {
      throw makeError(
        HttpsError,
        "invalid-argument",
        "A valid orderId is required.",
      );
    }

    const numericRating = Number(payload.rating);
    if (
      !Number.isFinite(numericRating) ||
      !Number.isInteger(numericRating) ||
      numericRating < 1 ||
      numericRating > 5
    ) {
      throw makeError(
        HttpsError,
        "invalid-argument",
        "Rating must be a whole number between 1 and 5.",
      );
    }

    const cleanComment =
      typeof payload.comment === "string" ? payload.comment.trim() : "";
    if (cleanComment.length > 1000) {
      throw makeError(
        HttpsError,
        "invalid-argument",
        "Feedback comment must be 1000 characters or fewer.",
      );
    }

    const caller = await resolveCallerIdentities(db, uid);
    const locatedOrder = await findOrderRef(db, cleanOrderId, caller);
    if (!locatedOrder) {
      throw makeError(HttpsError, "not-found", "Order not found.");
    }

    const isOwner = await verifyOrderOwnership(
      db,
      locatedOrder.initialData,
      uid,
      caller,
    );
    if (!isOwner) {
      throw makeError(
        HttpsError,
        "permission-denied",
        "You are not authorized to rate this order.",
      );
    }

    if (!isDeliveredStatus(locatedOrder.initialData)) {
      throw makeError(
        HttpsError,
        "failed-precondition",
        "Only delivered orders can be rated.",
      );
    }

    if (isOrderAlreadyRated(locatedOrder.initialData)) {
      throw makeError(
        HttpsError,
        "already-exists",
        "This order has already been rated.",
      );
    }

    const uniqueProducts = extractUniqueOrderProducts(
      locatedOrder.initialData.items,
    );
    const categorySegments = await resolveCategorySegments(db);

    const rawOwnerId = String(
      locatedOrder.initialData.customerId ||
        locatedOrder.initialData.userId ||
        locatedOrder.initialData.buyerId ||
        caller.primaryCustomerId ||
        uid,
    ).trim();
    const canonicalCustomerId = /^ONCUS|^SASS/i.test(rawOwnerId)
      ? normalizeCustomerId(rawOwnerId)
      : caller.primaryCustomerId;
    const legacyOwnerId =
      caller.legacySassId ||
      (/^SASS/i.test(rawOwnerId) ? rawOwnerId : "");

    const orderDocId = locatedOrder.primaryRef.id;
    const mirrorRefs = [];
    if (
      canonicalCustomerId &&
      locatedOrder.primaryRef.path !==
        `onlineCustomers/${canonicalCustomerId}/orders/${orderDocId}`
    ) {
      mirrorRefs.push(
        db.doc(`onlineCustomers/${canonicalCustomerId}/orders/${orderDocId}`),
      );
    }
    if (
      legacyOwnerId &&
      locatedOrder.primaryRef.path !== `users/${legacyOwnerId}/orders/${orderDocId}`
    ) {
      mirrorRefs.push(db.doc(`users/${legacyOwnerId}/orders/${orderDocId}`));
    }

    const nowIso = new Date().toISOString();

    return db.runTransaction(async (transaction) => {
      // 1. All reads MUST happen before any writes in Firestore transactions
      const primaryOrderSnap = await transaction.get(locatedOrder.primaryRef);
      if (!primaryOrderSnap.exists) {
        throw makeError(HttpsError, "not-found", "Order not found.");
      }
      const orderData = primaryOrderSnap.data() || {};

      if (!isDeliveredStatus(orderData)) {
        throw makeError(
          HttpsError,
          "failed-precondition",
          "Only delivered orders can be rated.",
        );
      }
      if (isOrderAlreadyRated(orderData)) {
        throw makeError(
          HttpsError,
          "already-exists",
          "This order has already been rated.",
        );
      }

      const mirrorSnaps = await Promise.all(
        mirrorRefs.map((ref) => transaction.get(ref)),
      );

      const productRefSets = uniqueProducts.map((product) => {
        const topRef = db.doc(`products/${product.productId}`);
        const nestedRefs = categorySegments.map((segment) =>
          db.doc(`products/${segment}/items/${product.productId}`),
        );
        return { product, topRef, nestedRefs };
      });

      const productReadResults = await Promise.all(
        productRefSets.map(async ({ product, topRef, nestedRefs }) => {
          const [topSnap, ...nestedSnaps] = await Promise.all([
            transaction.get(topRef),
            ...nestedRefs.map((ref) => transaction.get(ref)),
          ]);
          return { product, topRef, topSnap, nestedRefs, nestedSnaps };
        }),
      );

      // 2. Prepare writes
      const canonicalOrderId = String(orderData.orderId || orderDocId).trim();
      const ratedProductIds = uniqueProducts.map((p) => p.productId);
      const customerName = String(
        orderData.customerName ||
          orderData.buyerName ||
          (orderData.userProfile && orderData.userProfile.fullName) ||
          "Verified Customer",
      ).trim();
      const city = String(
        (orderData.deliveryAddress && orderData.deliveryAddress.city) ||
          (orderData.address && orderData.address.city) ||
          "",
      ).trim();

      const orderRating = {
        rating: numericRating,
        ...(cleanComment ? { comment: cleanComment } : {}),
        submittedAt: nowIso,
        ratedProductIds,
        userId: rawOwnerId,
      };

      const orderPatch = {
        orderRating,
        rating: numericRating,
        ratedAt: nowIso,
        updatedAt: nowIso,
      };

      transaction.set(locatedOrder.primaryRef, orderPatch, { merge: true });
      mirrorSnaps.forEach((snap, idx) => {
        if (snap && snap.exists) {
          transaction.set(mirrorRefs[idx], orderPatch, { merge: true });
        }
      });

      const updatedProducts = [];

      for (const entry of productReadResults) {
        const existingNestedRefs = [];
        entry.nestedSnaps.forEach((snap, idx) => {
          if (snap && snap.exists) {
            existingNestedRefs.push({
              ref: entry.nestedRefs[idx],
              snap,
            });
          }
        });

        const primaryProdSnap = entry.topSnap.exists
          ? entry.topSnap
          : existingNestedRefs[0]
            ? existingNestedRefs[0].snap
            : null;

        if (primaryProdSnap) {
          const nextMetrics = computeUpdatedProductRating(
            primaryProdSnap.data(),
            numericRating,
          );
          const productPatch = {
            ...nextMetrics,
            updatedAt: nowIso,
          };

          if (entry.topSnap.exists) {
            transaction.set(entry.topRef, productPatch, { merge: true });
          }
          for (const nested of existingNestedRefs) {
            transaction.set(nested.ref, productPatch, { merge: true });
          }

          updatedProducts.push({
            productId: entry.product.productId,
            rating: nextMetrics.rating,
            reviewCount: nextMetrics.reviewCount,
          });
        }

        const reviewId = `${canonicalOrderId}_${entry.product.productId}`;
        const reviewRef = db.doc(`productReviews/${reviewId}`);
        const variantLabel = entry.product.variants.join(", ");
        transaction.set(
          reviewRef,
          {
            id: reviewId,
            productId: entry.product.productId,
            orderId: canonicalOrderId,
            userId: rawOwnerId,
            customerName: customerName || "Verified Customer",
            ...(city ? { city } : {}),
            rating: numericRating,
            ...(cleanComment ? { comment: cleanComment } : {}),
            ...(variantLabel ? { variantLabel } : {}),
            verifiedPurchase: true,
            source: "order_rating",
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true },
        );
      }

      return {
        ok: true,
        orderId: canonicalOrderId,
        orderRating,
        rating: numericRating,
        ...(cleanComment ? { comment: cleanComment } : {}),
        submittedAt: nowIso,
        ratedProductIds,
        updatedProducts,
      };
    });
  };
}

module.exports = {
  createSubmitOrderRatingHandler,
  computeUpdatedProductRating,
  extractUniqueOrderProducts,
};
