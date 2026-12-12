import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  handleCreateOrderRequest,
  handleVerifyPaymentRequest,
  verifyRazorpaySignatureHex,
} from "../server/razorpay";
import {
  createRazorpayOrder,
  verifyRazorpayPayment,
} from "../lib/razorpayCheckout";

const TEST_ENV = {
  RAZORPAY_KEY_ID: "rzp_test_unit_key",
  RAZORPAY_KEY_SECRET: "unit_test_secret_123",
};

describe("Razorpay Standard Checkout integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe("Backend POST /api/create-order", () => {
    it("returns 400 when amount is below 100 paise", async () => {
      const req = new Request("http://localhost/api/create-order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount: 99, currency: "INR", receipt: "rcpt_low" }),
      });

      const res = await handleCreateOrderRequest(req, { env: TEST_ENV });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toMatch(/100 paise/i);
    });

    it("returns 401 when Razorpay credentials are missing or auth fails", async () => {
      const missingRes = await handleCreateOrderRequest(
        new Request("http://localhost/api/create-order", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ amount: 5000, currency: "INR" }),
        }),
        { env: { RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "" } },
      );
      expect(missingRes.status).toBe(401);

      const authErrRes = await handleCreateOrderRequest(
        new Request("http://localhost/api/create-order", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ amount: 5000, currency: "INR" }),
        }),
        {
          env: TEST_ENV,
          createClient: () => ({
            orders: {
              create: vi.fn().mockRejectedValue({
                statusCode: 401,
                error: { description: "Authentication failed" },
              }),
            },
          }),
        },
      );
      expect(authErrRes.status).toBe(401);
    });

    it("returns 500 when Razorpay API throws a server/gateway error", async () => {
      const res = await handleCreateOrderRequest(
        new Request("http://localhost/api/create-order", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ amount: 25000, currency: "INR", receipt: "rcpt_err" }),
        }),
        {
          env: TEST_ENV,
          createClient: () => ({
            orders: {
              create: vi.fn().mockRejectedValue(new Error("Gateway timeout")),
            },
          }),
        },
      );

      expect(res.status).toBe(500);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toMatch(/Gateway timeout/i);
    });

    it("creates a Razorpay order and returns { order_id, amount, currency }", async () => {
      const createSpy = vi.fn().mockResolvedValue({
        id: "order_test_999",
        amount: 42500,
        currency: "INR",
      });

      const res = await handleCreateOrderRequest(
        new Request("http://localhost/api/create-order", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ amount: 42500, currency: "inr", receipt: "rcpt_ok" }),
        }),
        {
          env: TEST_ENV,
          createClient: () => ({ orders: { create: createSpy } }),
        },
      );

      expect(res.status).toBe(200);
      expect(createSpy).toHaveBeenCalledWith({
        amount: 42500,
        currency: "INR",
        receipt: "rcpt_ok",
      });
      const body = await res.json();
      expect(body).toEqual({
        order_id: "order_test_999",
        amount: 42500,
        currency: "INR",
      });
    });
  });

  describe("Backend POST /api/verify-payment", () => {
    it("returns 400 when required fields are missing or signature does not match", async () => {
      const missingRes = await handleVerifyPaymentRequest(
        new Request("http://localhost/api/verify-payment", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ razorpay_order_id: "order_1" }),
        }),
        { env: TEST_ENV },
      );
      expect(missingRes.status).toBe(400);

      const mismatchRes = await handleVerifyPaymentRequest(
        new Request("http://localhost/api/verify-payment", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_1",
            razorpay_payment_id: "pay_1",
            razorpay_signature: "0".repeat(64),
          }),
        }),
        { env: TEST_ENV },
      );
      expect(mismatchRes.status).toBe(400);
      const body = (await mismatchRes.json()) as { verified: boolean };
      expect(body.verified).toBe(false);
    });

    it("returns 200 verified=true when HMAC-SHA256(order_id|payment_id, KEY_SECRET) matches", async () => {
      const orderId = "order_Live123";
      const paymentId = "pay_Live456";
      const validSignature = crypto
        .createHmac("sha256", TEST_ENV.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest("hex");

      expect(
        verifyRazorpaySignatureHex(
          orderId,
          paymentId,
          validSignature,
          TEST_ENV.RAZORPAY_KEY_SECRET,
        ),
      ).toBe(true);

      const res = await handleVerifyPaymentRequest(
        new Request("http://localhost/api/verify-payment", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: orderId,
            razorpay_payment_id: paymentId,
            razorpay_signature: validSignature,
          }),
        }),
        { env: TEST_ENV },
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        verified: true,
        order_id: orderId,
        payment_id: paymentId,
      });
    });
  });

  describe("Frontend helpers and secret isolation", () => {
    it("calls /api/create-order and /api/verify-payment and surfaces server errors", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ order_id: "order_abc", amount: 15000, currency: "INR" }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ verified: false, error: "Signature mismatch" }), {
            status: 400,
            headers: { "content-type": "application/json" },
          }),
        );

      const created = await createRazorpayOrder({
        amountPaise: 15000,
        receipt: "rcpt_fe",
      });
      expect(created.order_id).toBe("order_abc");
      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        "/api/create-order",
        expect.objectContaining({ method: "POST" }),
      );

      await expect(
        verifyRazorpayPayment({
          razorpay_order_id: "order_abc",
          razorpay_payment_id: "pay_xyz",
          razorpay_signature: "bad",
        }),
      ).rejects.toThrow(/Signature mismatch/i);
    });

    it("ensures RAZORPAY_KEY_SECRET and raw credentials never appear in client files", () => {
      const checkoutCode = fs.readFileSync(
        path.resolve(process.cwd(), "src/routes/checkout.tsx"),
        "utf8",
      );
      const clientHelperCode = fs.readFileSync(
        path.resolve(process.cwd(), "src/lib/razorpayCheckout.ts"),
        "utf8",
      );

      for (const content of [checkoutCode, clientHelperCode]) {
        expect(content).not.toContain("RAZORPAY_KEY_SECRET");
        expect(content).not.toContain("VzVcenQCA0V6X4PCAINY0z9i");
        expect(content).not.toContain("rzp_test_UB3TH1PmdVz51Y");
      }
    });
  });
});
