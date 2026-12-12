import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Razorpay from "razorpay";

export interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
}

export interface CreateOrderResult {
  order_id: string;
  amount: number;
  currency: string;
}

export interface RazorpayClientLike {
  orders: {
    create(params: {
      amount: number;
      currency: string;
      receipt: string;
    }): Promise<{
      id: string;
      amount: number | string;
      currency: string;
    }>;
  };
}

let cachedDotEnv: Record<string, string> | null = null;

function readLocalDotEnv(): Record<string, string> {
  if (cachedDotEnv) return cachedDotEnv;
  const parsed: Record<string, string> = {};
  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf8");
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let value = line.slice(eqIdx + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        parsed[key] = value;
      }
    }
  } catch {
    // Ignore filesystem errors in restricted serverless runtimes.
  }
  cachedDotEnv = parsed;
  return parsed;
}

function readEnvValue(name: string, envOverride?: unknown): string {
  if (
    envOverride &&
    typeof envOverride === "object" &&
    Object.prototype.hasOwnProperty.call(envOverride, name)
  ) {
    const candidate = (envOverride as Record<string, unknown>)[name];
    return typeof candidate === "string" ? candidate.trim() : "";
  }
  const processVal = process.env[name];
  if (typeof processVal === "string" && processVal.trim()) {
    return processVal.trim();
  }
  const dotEnv = readLocalDotEnv();
  return (dotEnv[name] || "").trim();
}

export function resolveRazorpayCredentials(envOverride?: unknown): RazorpayCredentials {
  const keyId =
    readEnvValue("RAZORPAY_KEY_ID", envOverride) ||
    readEnvValue("VITE_RAZORPAY_KEY_ID", envOverride);
  const keySecret = readEnvValue("RAZORPAY_KEY_SECRET", envOverride);
  return { keyId, keySecret };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function isRazorpayAuthError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as {
    statusCode?: unknown;
    error?: { code?: unknown; description?: unknown; reason?: unknown };
    message?: unknown;
  };
  if (record.statusCode === 401) return true;
  const msg = String(
    record.error?.description || record.error?.code || record.message || "",
  ).toLowerCase();
  return msg.includes("authentication") || msg.includes("unauthorized") || msg.includes("invalid key");
}

function extractRazorpayErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object") {
    const record = err as {
      error?: { description?: unknown };
      message?: unknown;
    };
    if (typeof record.error?.description === "string" && record.error.description.trim()) {
      return record.error.description.trim();
    }
    if (typeof record.message === "string" && record.message.trim()) {
      return record.message.trim();
    }
  }
  return fallback;
}

export function verifyRazorpaySignatureHex(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string,
): boolean {
  const cleanOrderId = orderId.trim();
  const cleanPaymentId = paymentId.trim();
  const cleanSignature = signature.trim().toLowerCase();
  if (!cleanOrderId || !cleanPaymentId || !cleanSignature || !keySecret) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", keySecret)
    .update(`${cleanOrderId}|${cleanPaymentId}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const actualBuf = Buffer.from(cleanSignature, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export async function handleCreateOrderRequest(
  request: Request,
  options?: {
    env?: unknown;
    createClient?: (creds: RazorpayCredentials) => RazorpayClientLike;
  },
): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Invalid JSON request body." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON request body." }, 400);
  }

  const rawAmount = Number(body["amount"]);
  const amountPaise = Math.round(rawAmount);
  if (!Number.isFinite(rawAmount) || amountPaise < 100) {
    return jsonResponse(
      { error: "Amount must be at least 100 paise (₹1.00)." },
      400,
    );
  }

  const rawCurrency =
    typeof body["currency"] === "string" && body["currency"].trim()
      ? body["currency"].trim().toUpperCase()
      : "INR";
  const rawReceipt =
    typeof body["receipt"] === "string" && body["receipt"].trim()
      ? body["receipt"].trim().slice(0, 40)
      : `rcpt_${Date.now()}`;

  const creds = resolveRazorpayCredentials(options?.env);
  if (!creds.keyId || !creds.keySecret) {
    return jsonResponse(
      { error: "Razorpay server credentials are missing or unauthorized." },
      401,
    );
  }

  const client: RazorpayClientLike = options?.createClient
    ? options.createClient(creds)
    : new Razorpay({ key_id: creds.keyId, key_secret: creds.keySecret });

  try {
    const order = await client.orders.create({
      amount: amountPaise,
      currency: rawCurrency,
      receipt: rawReceipt,
    });

    const result: CreateOrderResult = {
      order_id: order.id,
      amount: Number(order.amount),
      currency: order.currency,
    };
    return jsonResponse(result, 200);
  } catch (err: unknown) {
    if (isRazorpayAuthError(err)) {
      return jsonResponse(
        { error: extractRazorpayErrorMessage(err, "Razorpay authentication failed.") },
        401,
      );
    }
    return jsonResponse(
      { error: extractRazorpayErrorMessage(err, "Failed to create Razorpay order.") },
      500,
    );
  }
}

export async function handleVerifyPaymentRequest(
  request: Request,
  options?: { env?: unknown },
): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ verified: false, error: "Invalid JSON request body." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ verified: false, error: "Invalid JSON request body." }, 400);
  }

  const paymentId =
    typeof body["razorpay_payment_id"] === "string"
      ? body["razorpay_payment_id"].trim()
      : "";
  const orderId =
    typeof body["razorpay_order_id"] === "string"
      ? body["razorpay_order_id"].trim()
      : "";
  const signature =
    typeof body["razorpay_signature"] === "string"
      ? body["razorpay_signature"].trim()
      : "";

  if (!paymentId || !orderId || !signature) {
    return jsonResponse(
      {
        verified: false,
        error: "Missing razorpay_payment_id, razorpay_order_id, or razorpay_signature.",
      },
      400,
    );
  }

  const { keySecret } = resolveRazorpayCredentials(options?.env);
  if (!keySecret) {
    return jsonResponse(
      { verified: false, error: "Razorpay server secret is not configured." },
      401,
    );
  }

  const isMatch = verifyRazorpaySignatureHex(orderId, paymentId, signature, keySecret);
  if (!isMatch) {
    return jsonResponse(
      {
        verified: false,
        error: "Payment signature verification failed. Order not marked as paid.",
      },
      400,
    );
  }

  return jsonResponse(
    {
      verified: true,
      order_id: orderId,
      payment_id: paymentId,
    },
    200,
  );
}
