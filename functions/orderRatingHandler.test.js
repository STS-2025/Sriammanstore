"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createSubmitOrderRatingHandler,
  computeUpdatedProductRating,
  extractUniqueOrderProducts,
} = require("./orderRatingHandler");

class HttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function makeDb(initial = {}) {
  const docs = new Map(Object.entries(initial));
  const snapshot = (path, data) => ({
    exists: Boolean(data),
    id: path.split("/").pop(),
    ref: ref(path),
    data: () => (data ? { ...data } : undefined),
  });
  const ref = (path) => ({
    path,
    id: path.split("/").pop(),
    get: async () => snapshot(path, docs.get(path)),
  });
  const query = (collectionPath, filters = []) => ({
    where(field, _op, value) {
      return query(collectionPath, [...filters, [field, value]]);
    },
    limit() {
      return this;
    },
    async get() {
      const matched = [];
      for (const [docPath, data] of docs.entries()) {
        if (!docPath.startsWith(`${collectionPath}/`)) continue;
        const remainder = docPath.slice(collectionPath.length + 1);
        if (remainder.includes("/")) continue;
        if (filters.every(([f, v]) => data && data[f] === v)) {
          matched.push(snapshot(docPath, data));
        }
      }
      return {
        empty: matched.length === 0,
        docs: matched,
      };
    },
  });

  const db = {
    doc: ref,
    collection(collectionPath) {
      return {
        doc(id) {
          return ref(`${collectionPath}/${id}`);
        },
        where(field, op, value) {
          return query(collectionPath).where(field, op, value);
        },
        async get() {
          return query(collectionPath).get();
        },
      };
    },
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        get: async (documentRef) => snapshot(documentRef.path, docs.get(documentRef.path)),
        set: (documentRef, value, options = {}) =>
          writes.push(["set", documentRef.path, value, options]),
      };
      const result = await callback(tx);
      for (const [, docPath, value, options] of writes) {
        if (options && options.merge) {
          docs.set(docPath, { ...(docs.get(docPath) || {}), ...value });
        } else {
          docs.set(docPath, value);
        }
      }
      return result;
    },
  };

  return { db, docs };
}

test("computeUpdatedProductRating updates rating, reviewCount, and ratingSum accurately", () => {
  assert.deepEqual(computeUpdatedProductRating({ rating: 0, reviewCount: 0 }, 5), {
    rating: 5,
    reviewCount: 1,
    ratingSum: 5,
  });

  assert.deepEqual(computeUpdatedProductRating({ rating: 4.5, reviewCount: 2 }, 3), {
    rating: 4,
    reviewCount: 3,
    ratingSum: 12,
  });

  assert.deepEqual(
    computeUpdatedProductRating({ rating: 4.3, reviewCount: 3, ratingSum: 13 }, 5),
    {
      rating: 4.5,
      reviewCount: 4,
      ratingSum: 18,
    },
  );
});

test("extractUniqueOrderProducts deduplicates multiple pack variants of the same product", () => {
  const unique = extractUniqueOrderProducts([
    { productId: "prod-1", name: "Gingelly Oil", unitSize: "500", unit: "ml" },
    { productId: "prod-1", name: "Gingelly Oil", unitSize: "1", unit: "L" },
    { productId: "prod-2", name: "Turmeric", unitSize: "200", unit: "g" },
  ]);
  assert.equal(unique.length, 2);
  assert.deepEqual(unique[0].variants, ["500 ml", "1 L"]);
  assert.deepEqual(unique[1].variants, ["200 g"]);
});

test("submitOrderRating applies common rating to all unique products in a delivered order", async () => {
  const fake = makeDb({
    "usersByUid/uid-1": { customerId: "ONCUS0000010", userDocId: "ONCUS0000010" },
    "categories/Cooking Oil": { id: "cat-oil", name: "Cooking Oil", slug: "cooking-oil" },
    "orders/ORD-101": {
      id: "ORD-101",
      orderId: "ORD-101",
      userId: "ONCUS0000010",
      customerName: "Anand Kumar",
      status: "delivered",
      deliveryAddress: { city: "Gobichettipalayam" },
      items: [
        { productId: "prod-oil-1", name: "Groundnut Oil", unitSize: "500", unit: "ml" },
        { productId: "prod-oil-1", name: "Groundnut Oil", unitSize: "1", unit: "L" },
        { productId: "prod-spice-1", name: "Turmeric Powder", unitSize: "200", unit: "g" },
      ],
    },
    "onlineCustomers/ONCUS0000010/orders/ORD-101": {
      id: "ORD-101",
      orderId: "ORD-101",
      userId: "ONCUS0000010",
      status: "delivered",
      items: [],
    },
    "products/prod-oil-1": { id: "prod-oil-1", name: "Groundnut Oil", rating: 4, reviewCount: 1 },
    "products/Cooking Oil/items/prod-oil-1": { id: "prod-oil-1", name: "Groundnut Oil", rating: 4, reviewCount: 1 },
    "products/Spices/items/prod-spice-1": { id: "prod-spice-1", name: "Turmeric Powder", rating: 0, reviewCount: 0 },
  });

  const handler = createSubmitOrderRatingHandler({ db: fake.db, HttpsError });
  const res = await handler({
    auth: { uid: "uid-1" },
    data: { orderId: "ORD-101", rating: 5, comment: "Fresh and on time!" },
  });

  assert.equal(res.ok, true);
  assert.equal(res.rating, 5);
  assert.deepEqual(res.ratedProductIds, ["prod-oil-1", "prod-spice-1"]);

  // Both top-level and nested copies of prod-oil-1 get (4*1 + 5)/2 = 4.5 (counted once despite 2 variants)
  assert.equal(fake.docs.get("products/prod-oil-1").rating, 4.5);
  assert.equal(fake.docs.get("products/prod-oil-1").reviewCount, 2);
  assert.equal(fake.docs.get("products/Cooking Oil/items/prod-oil-1").rating, 4.5);
  assert.equal(fake.docs.get("products/Cooking Oil/items/prod-oil-1").reviewCount, 2);

  // Nested-only prod-spice-1 gets 5 (1 review)
  assert.equal(fake.docs.get("products/Spices/items/prod-spice-1").rating, 5);
  assert.equal(fake.docs.get("products/Spices/items/prod-spice-1").reviewCount, 1);

  // Both order doc copies get orderRating
  assert.equal(fake.docs.get("orders/ORD-101").orderRating.rating, 5);
  assert.equal(fake.docs.get("onlineCustomers/ONCUS0000010/orders/ORD-101").rating, 5);

  // Verified reviews created per unique product
  assert.equal(fake.docs.get("productReviews/ORD-101_prod-oil-1").rating, 5);
  assert.equal(fake.docs.get("productReviews/ORD-101_prod-oil-1").variantLabel, "500 ml, 1 L");
  assert.equal(fake.docs.get("productReviews/ORD-101_prod-spice-1").city, "Gobichettipalayam");

  // Duplicate rating attempt is rejected
  await assert.rejects(
    handler({ auth: { uid: "uid-1" }, data: { orderId: "ORD-101", rating: 4 } }),
    (err) => err.code === "already-exists",
  );
});

test("rejects unauthenticated, non-owner, and non-delivered orders", async () => {
  const fake = makeDb({
    "usersByUid/uid-2": { customerId: "ONCUS0000020" },
    "orders/ORD-202": {
      id: "ORD-202",
      orderId: "ORD-202",
      userId: "ONCUS0000010",
      status: "in transit",
      items: [{ productId: "prod-1", name: "Item" }],
    },
    "orders/ORD-203": {
      id: "ORD-203",
      orderId: "ORD-203",
      userId: "ONCUS0000020",
      status: "in transit",
      items: [{ productId: "prod-1", name: "Item" }],
    },
  });

  const handler = createSubmitOrderRatingHandler({ db: fake.db, HttpsError });

  await assert.rejects(
    handler({ auth: null, data: { orderId: "ORD-203", rating: 5 } }),
    (err) => err.code === "unauthenticated",
  );

  await assert.rejects(
    handler({ auth: { uid: "uid-2" }, data: { orderId: "ORD-202", rating: 5 } }),
    (err) => err.code === "permission-denied",
  );

  await assert.rejects(
    handler({ auth: { uid: "uid-2" }, data: { orderId: "ORD-203", rating: 5 } }),
    (err) => err.code === "failed-precondition",
  );
});
