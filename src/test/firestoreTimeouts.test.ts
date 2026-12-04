import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const firestoreMocks = {
  getDoc: vi.fn(),
  runTransaction: vi.fn(),
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({
    id: segments[segments.length - 1] ?? "mock-doc",
    path: segments.join("/"),
  })),
  collection: vi.fn((_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
  })),
  collectionGroup: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
  startAfter: vi.fn(),
  orderBy: vi.fn(),
  deleteField: vi.fn(),
  getFirestore: vi.fn(() => ({ __mockDb: true })),
  initializeFirestore: vi.fn(() => ({ __mockDb: true })),
  connectFirestoreEmulator: vi.fn(),
  serverTimestamp: vi.fn(() => "__SERVER_TIMESTAMP__"),
};

async function loadFreshAdapterModule() {
  vi.resetModules();
  vi.doMock("firebase/firestore", () => firestoreMocks);
  vi.doMock("../lib/firebaseEmulator", () => ({
    getEmulatorFirestore: vi.fn(() => ({ db: { __mockDb: true } })),
    assertEmulatorOnlyConfig: vi.fn(),
    resolveEmulatorConfig: vi.fn(),
  }));
  return import("../services/firestoreAdapter");
}

describe("SdkFirestoreDriver bounded operation timeouts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("firebase/firestore");
    vi.doUnmock("../lib/firebaseEmulator");
    vi.restoreAllMocks();
  });

  it("uses generous defaults for reads, writes, and order transactions while keeping health checks fast", async () => {
    const { FIRESTORE_OPERATION_TIMEOUT_MS } = await loadFreshAdapterModule();

    expect(FIRESTORE_OPERATION_TIMEOUT_MS.healthCheck).toBe(1200);
    expect(FIRESTORE_OPERATION_TIMEOUT_MS.read).toBeGreaterThanOrEqual(10_000);
    expect(FIRESTORE_OPERATION_TIMEOUT_MS.write).toBeGreaterThanOrEqual(10_000);
    expect(FIRESTORE_OPERATION_TIMEOUT_MS.orderTransaction).toBeGreaterThanOrEqual(15_000);
  });

  it("allows slow getDoc reads (e.g. 4021ms) that previously tripped the 2000ms timeout", async () => {
    const { SdkFirestoreDriver } = await loadFreshAdapterModule();

    firestoreMocks.getDoc.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              id: "businessSettings",
              exists: () => true,
              data: () => ({ storeName: "Sri Amman Smart Store", deliveryCharge: 40 }),
            });
          }, 4021);
        }),
    );

    const driver = new SdkFirestoreDriver();
    const readPromise = driver.getDoc("businessSettings", "businessSettings");

    await vi.advanceTimersByTimeAsync(4021);
    const result = await readPromise;

    expect(result).toMatchObject({
      id: "businessSettings",
      storeName: "Sri Amman Smart Store",
    });
  });

  it("allows slow order transactions (e.g. 8000ms) that previously tripped the 3000ms timeout", async () => {
    const { SdkFirestoreDriver } = await loadFreshAdapterModule();

    firestoreMocks.runTransaction.mockImplementation(
      (_db: unknown, updateFn: (tx: unknown) => Promise<unknown>) =>
        new Promise((resolve, reject) => {
          setTimeout(() => {
            const tx = {
              get: vi.fn().mockResolvedValue({
                exists: () => true,
                data: () => ({
                  count: 8349,
                  name: "Sakthi Sambar Powder",
                  stock: 20,
                  variants: [{ id: "var-1", name: "20g", stock: 20 }],
                }),
              }),
              set: vi.fn(),
              update: vi.fn(),
            };
            Promise.resolve(updateFn(tx)).then(resolve, reject);
          }, 8000);
        }),
    );

    const driver = new SdkFirestoreDriver();
    const txPromise = driver.runOrderCreationTransaction({
      userId: "ONCUS0000010",
      status: "pending",
      items: [
        {
          productId: "prod-1",
          variantId: "var-1",
          name: "Sakthi Sambar Powder",
          quantity: 1,
          price: 10,
        },
      ],
    });

    await vi.advanceTimersByTimeAsync(8000);
    const saved = await txPromise;

    expect(saved["userId"]).toBe("ONCUS0000010");
    expect(String(saved["orderId"])).toMatch(/^ORD-/);
  });

  it("still throws FIRESTORE_CONNECTIVITY_TIMEOUT when an order transaction hangs past the bounded limit", async () => {
    const { SdkFirestoreDriver, FIRESTORE_OPERATION_TIMEOUT_MS } = await loadFreshAdapterModule();

    firestoreMocks.runTransaction.mockImplementation(() => new Promise(() => {}));

    const driver = new SdkFirestoreDriver();
    const txPromise = driver.runOrderCreationTransaction({
      userId: "ONCUS0000010",
      status: "pending",
      items: [],
    });

    const rejectionExpectation = expect(txPromise).rejects.toMatchObject({
      name: "StorageAdapterError",
      category: "connectivity",
      message: expect.stringContaining(
        `FIRESTORE_CONNECTIVITY_TIMEOUT: Firestore timed out after ${FIRESTORE_OPERATION_TIMEOUT_MS.orderTransaction}ms during runOrderCreationTransaction`,
      ),
    });

    await vi.advanceTimersByTimeAsync(FIRESTORE_OPERATION_TIMEOUT_MS.orderTransaction + 10);
    await rejectionExpectation;
  });

  it("keeps checkHealth bounded at 1200ms so connectivity probes stay snappy", async () => {
    const { SdkFirestoreDriver, StorageAdapterError } = await loadFreshAdapterModule();

    firestoreMocks.getDoc.mockImplementation(() => new Promise(() => {}));

    const driver = new SdkFirestoreDriver();
    const healthPromise = driver.checkHealth();

    const rejectionExpectation = expect(healthPromise).rejects.toBeInstanceOf(StorageAdapterError);
    await vi.advanceTimersByTimeAsync(1205);
    await rejectionExpectation;
  });
});
