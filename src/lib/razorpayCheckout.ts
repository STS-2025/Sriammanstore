export interface RazorpayCreateOrderResponse {
  order_id: string;
  amount: number;
  currency: string;
}

export interface RazorpaySuccessPayload {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

export interface RazorpayVerifyPaymentResponse {
  verified: boolean;
  order_id: string;
  payment_id: string;
}

export interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  handler: (response: RazorpaySuccessPayload) => void | Promise<void>;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  theme?: {
    color?: string;
  };
  modal?: {
    ondismiss?: () => void;
  };
}

export interface RazorpayInstance {
  open: () => void;
  on: (
    event: "payment.failed",
    callback: (response: {
      error?: {
        code?: string;
        description?: string;
        reason?: string;
      };
    }) => void,
  ) => void;
}

export type RazorpayConstructor = new (options: RazorpayCheckoutOptions) => RazorpayInstance;

const RAZORPAY_CHECKOUT_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

function readRazorpayGlobal(): RazorpayConstructor | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
}

export function loadRazorpayCheckoutScript(): Promise<RazorpayConstructor> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Razorpay Checkout is only available in the browser."));
  }

  const existing = readRazorpayGlobal();
  if (existing) {
    return Promise.resolve(existing);
  }

  return new Promise((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SCRIPT_SRC}"]`,
    );
    const script = existingScript ?? document.createElement("script");
    if (!existingScript) {
      script.src = RAZORPAY_CHECKOUT_SCRIPT_SRC;
      script.async = true;
    }

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
    };

    const onLoad = () => {
      cleanup();
      const loaded = readRazorpayGlobal();
      if (loaded) {
        resolve(loaded);
      } else {
        reject(new Error("Razorpay Checkout SDK failed to initialize."));
      }
    };

    const onError = () => {
      cleanup();
      reject(new Error("Failed to load Razorpay Checkout script. Check your network connection."));
    };

    const timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error("Timed out loading Razorpay Checkout. Please try again."));
    }, 12_000);

    script.addEventListener("load", onLoad);
    script.addEventListener("error", onError);

    if (!existingScript) {
      document.body.appendChild(script);
    }
  });
}

async function parseJsonSafe(response: Response): Promise<Record<string, unknown>> {
  try {
    const data = await response.json();
    return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function createRazorpayOrder(params: {
  amountPaise: number;
  currency?: string;
  receipt: string;
}): Promise<RazorpayCreateOrderResponse> {
  const response = await fetch("/api/create-order", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: params.currency ?? "INR",
      receipt: params.receipt,
    }),
  });

  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    const errMsg =
      typeof payload["error"] === "string" && payload["error"]
        ? payload["error"]
        : `Failed to initiate payment order (HTTP ${response.status}).`;
    throw new Error(errMsg);
  }

  const orderId = typeof payload["order_id"] === "string" ? payload["order_id"] : "";
  const amount = Number(payload["amount"]);
  const currency = typeof payload["currency"] === "string" ? payload["currency"] : "INR";
  if (!orderId || !Number.isFinite(amount)) {
    throw new Error("Payment server returned an invalid Razorpay order response.");
  }

  return { order_id: orderId, amount, currency };
}

export async function verifyRazorpayPayment(
  payload: RazorpaySuccessPayload,
): Promise<RazorpayVerifyPaymentResponse> {
  const response = await fetch("/api/verify-payment", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await parseJsonSafe(response);
  if (!response.ok || data["verified"] !== true) {
    const errMsg =
      typeof data["error"] === "string" && data["error"]
        ? data["error"]
        : "Payment signature verification failed. Order was not marked as paid.";
    throw new Error(errMsg);
  }

  return {
    verified: true,
    order_id:
      typeof data["order_id"] === "string" ? data["order_id"] : payload.razorpay_order_id,
    payment_id:
      typeof data["payment_id"] === "string" ? data["payment_id"] : payload.razorpay_payment_id,
  };
}
