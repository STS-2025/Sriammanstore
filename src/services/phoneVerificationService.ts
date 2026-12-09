import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  RecaptchaVerifier,
  linkWithPhoneNumber,
  linkWithCredential,
  EmailAuthProvider,
  PhoneAuthProvider,
  updatePhoneNumber,
  signInWithPhoneNumber,
  signOut,
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  connectAuthEmulator,
  type ConfirmationResult,
  type ApplicationVerifier,
  type Auth,
  type User as FirebaseUser,
} from "firebase/auth";
import { doc, getDoc, getFirestore } from "firebase/firestore";
import { authManager } from "./authAdapter";
import { resolveEmulatorConfig } from "../lib/firebaseEmulator";
import { customerIdentityService } from "./customerIdentityService";
import type { User } from "../types";

export type PhoneVerificationPurpose = "account" | "delivery" | "signup";

const DELIVERY_OTP_PROD_APP_NAME = "[DELIVERY-PHONE-OTP]";
const DELIVERY_OTP_EMULATOR_APP_NAME = "[DELIVERY-PHONE-OTP-EMULATOR]";
const SIGNUP_OTP_PROD_APP_NAME = "[SIGNUP-PHONE-OTP]";
const SIGNUP_OTP_EMULATOR_APP_NAME = "[SIGNUP-PHONE-OTP-EMULATOR]";

let activeRecaptchaVerifier: RecaptchaVerifier | null = null;
let activeRecaptchaHost: HTMLElement | null = null;
let activeRecaptchaPurpose: PhoneVerificationPurpose | null = null;
const connectedIsolatedEmulatorApps = new Set<string>();

function isVerifierDestroyed(verifier: RecaptchaVerifier): boolean {
  return Boolean((verifier as unknown as { destroyed?: boolean }).destroyed);
}

async function safeSignOut(auth?: Auth | null): Promise<void> {
  if (!auth) return;
  try {
    await signOut(auth);
  } catch {
    // Ignore errors when tearing down an isolated or mocked Auth instance
  }
}

const BACKEND_ERROR_CODE_MAP: Record<string, string> = {
  INVALID_APP_CREDENTIAL: "auth/invalid-app-credential",
  TOO_MANY_ATTEMPTS_TRY_LATER: "auth/too-many-requests",
  QUOTA_EXCEEDED: "auth/quota-exceeded",
  CAPTCHA_CHECK_FAILED: "auth/captcha-check-failed",
  INVALID_RECAPTCHA_TOKEN: "auth/invalid-recaptcha-token",
  MISSING_RECAPTCHA_TOKEN: "auth/missing-recaptcha-token",
  INVALID_RECAPTCHA_ACTION: "auth/invalid-recaptcha-action",
  RECAPTCHA_NOT_ENABLED: "auth/recaptcha-not-enabled",
  MISSING_CLIENT_TYPE: "auth/missing-client-type",
  MISSING_RECAPTCHA_VERSION: "auth/missing-recaptcha-version",
  INVALID_RECAPTCHA_VERSION: "auth/invalid-recaptcha-version",
};

export type PhoneVerificationSession =
  | {
      kind: "link";
      uid: string;
      phoneNumber: string;
      auth: Auth;
      confirmation: ConfirmationResult;
    }
  | {
      kind: "update";
      uid: string;
      phoneNumber: string;
      verificationId: string;
      user: FirebaseUser;
      auth: Auth;
    }
  | {
      kind: "delivery";
      phoneNumber: string;
      auth: Auth;
      confirmation: ConfirmationResult;
    };

export interface SignupOtpPendingSession {
  phoneE164: string;
  auth: Auth;
  confirmation: ConfirmationResult;
}

export interface SignupVerifiedPhoneSession {
  phoneE164: string;
  uid: string;
  auth: Auth;
  firebaseUser: FirebaseUser;
}

function getPrimaryVerificationAuthAndMode(): { auth: Auth; app: FirebaseApp; mode: "production" | "emulator" } {
  const mode = authManager.getMode();
  if (mode === "production") {
    const { auth, app } = authManager.getProductionAdapter().getAuthInstance();
    return { auth, app, mode: "production" };
  }
  if (mode === "emulator") {
    const { auth, app } = authManager.getEmulatorAdapter().getAuthInstance();
    return { auth, app, mode: "emulator" };
  }
  throw new Error("Phone verification requires a signed-in Firebase customer account.");
}

function getIsolatedInMemoryAuth(prodAppName: string, emulatorAppName: string): Auth {
  const { app: primaryApp, mode } = getPrimaryVerificationAuthAndMode();
  const appName = mode === "emulator" ? emulatorAppName : prodAppName;
  const isolatedApp =
    getApps().find((candidate) => candidate.name === appName) ??
    initializeApp(primaryApp.options, appName);

  let isolatedAuth: Auth;
  try {
    isolatedAuth = initializeAuth(isolatedApp, {
      persistence: inMemoryPersistence,
    });
  } catch {
    isolatedAuth = getAuth(isolatedApp);
  }

  if (mode === "emulator" && !connectedIsolatedEmulatorApps.has(appName)) {
    const cfg = resolveEmulatorConfig();
    const authHost = cfg.authHost || "127.0.0.1";
    const authPort = cfg.authPort || 9099;
    try {
      connectAuthEmulator(isolatedAuth, `http://${authHost}:${authPort}`, {
        disableWarnings: true,
      });
    } catch {
      // Ignore if already connected during HMR
    }
    connectedIsolatedEmulatorApps.add(appName);
  }

  return isolatedAuth;
}

function getPhoneVerificationAuth(purpose: PhoneVerificationPurpose = "account"): Auth {
  if (purpose === "delivery") {
    return getIsolatedInMemoryAuth(DELIVERY_OTP_PROD_APP_NAME, DELIVERY_OTP_EMULATOR_APP_NAME);
  }
  if (purpose === "signup") {
    return getIsolatedInMemoryAuth(SIGNUP_OTP_PROD_APP_NAME, SIGNUP_OTP_EMULATOR_APP_NAME);
  }
  return getPrimaryVerificationAuthAndMode().auth;
}

export const DEFAULT_INDIA_COUNTRY_CODE = "+91";

/**
 * Extracts the 10-digit Indian national mobile number from any formatted phone string
 * (e.g. "+919840012345", "+91 98400 12345", "919840012345", "09840012345", or "9840012345")
 * without accidentally cutting leading digits of a 10-digit number.
 */
export function extractIndianNationalDigits(raw?: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (/^\+91(?:[^\d]|\d)/.test(trimmed)) {
    return trimmed.slice(3).replace(/\D/g, "").slice(0, 10);
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits.slice(0, 10);
}

/**
 * Sanitizes live mobile input edits and pastes (including +91 / 91 / 0 prefixes)
 * strictly into at most 10 numeric digits.
 */
export function sanitizeIndianPhoneInput(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (/^\+91/.test(trimmed)) {
    return trimmed.slice(3).replace(/\D/g, "").slice(0, 10);
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits.slice(0, 10);
}

/**
 * Formats an Indian mobile number with the canonical "+91" country code for storage.
 */
export function formatStoredIndianPhone(raw?: string): string {
  const digits = extractIndianNationalDigits(raw);
  return digits ? `${DEFAULT_INDIA_COUNTRY_CODE}${digits}` : "";
}

/**
 * Normalizes a country code and national number into standard E.164 format.
 * Example: ("+91", "98400 12345") -> "+919840012345"
 */
export function formatToE164(countryCode: string, nationalNumber: string): string {
  const input = (nationalNumber || "").trim();
  const codeDigits = (countryCode || "+91").replace(/\D/g, "");
  let digits = input.replace(/\D/g, "");
  if (input.startsWith("+")) return `+${digits}`;
  if (digits.startsWith(codeDigits) && digits.length > codeDigits.length + 5)
    digits = digits.slice(codeDigits.length);
  return `+${codeDigits}${digits}`;
}

/**
 * Validates a national phone number according to country code rules.
 */
export function validatePhoneNumber(
  nationalNumber: string,
  countryCode: string = "+91",
): { valid: boolean; error?: string } {
  const digits = nationalNumber.replace(/\D/g, "");
  if (!digits) {
    return { valid: false, error: "Please enter your mobile number." };
  }

  if (countryCode === "+91") {
    if (digits.length !== 10) {
      return { valid: false, error: "Please enter a valid 10-digit Indian mobile number." };
    }
    if (!/^[6-9]/.test(digits)) {
      return { valid: false, error: "Indian mobile numbers must start with 6, 7, 8, or 9." };
    }
  } else {
    if (digits.length < 6 || digits.length > 15) {
      return { valid: false, error: "Please enter a valid mobile number (6 to 15 digits)." };
    }
  }

  return { valid: true };
}

/**
 * Extracts a normalized Firebase Phone Authentication error code from various error shapes:
 * - FirebaseError instance (error.code, e.g. "auth/invalid-app-credential")
 * - Plain error with code (e.g. { code: "auth/invalid-app-credential" } or { code: "invalid-app-credential" })
 * - Direct backend JSON error (e.g. { error: { message: "INVALID_APP_CREDENTIAL" } })
 * - Error with string message containing Firebase code or backend string
 * - Raw string code
 */
export function extractPhoneAuthErrorCode(error: unknown): string {
  if (!error) return "";

  if (typeof error === "string") {
    const trimmed = error.trim();
    if (trimmed.startsWith("auth/")) return trimmed.toLowerCase();
    if (BACKEND_ERROR_CODE_MAP[trimmed]) return BACKEND_ERROR_CODE_MAP[trimmed];
    const authMatch = trimmed.match(/auth\/[a-z0-9-]+/i);
    if (authMatch) return authMatch[0].toLowerCase();
    return trimmed;
  }

  const errObj = error as Record<string, unknown>;
  const rawCode = typeof errObj["code"] === "string" ? errObj["code"].trim() : "";
  if (rawCode) {
    if (rawCode.startsWith("auth/")) return rawCode.toLowerCase();
    return `auth/${rawCode.toLowerCase()}`;
  }

  // Nested backend error structures from Identity Toolkit: { error: { code: 400, message: "INVALID_APP_CREDENTIAL" } }
  const nestedError = errObj["error"] as Record<string, unknown> | undefined;
  const backendMsg =
    typeof nestedError?.["message"] === "string"
      ? nestedError["message"].trim()
      : typeof errObj["message"] === "string"
        ? errObj["message"].trim()
        : "";

  if (BACKEND_ERROR_CODE_MAP[backendMsg]) return BACKEND_ERROR_CODE_MAP[backendMsg];

  const match = backendMsg.match(/auth\/[a-z0-9-]+/i);
  if (match) return match[0].toLowerCase();

  return "";
}

/**
 * Maps Firebase Phone Authentication errors to clear, customer-friendly messages.
 */
export function mapPhoneAuthError(error: unknown): string {
  const errCode = extractPhoneAuthErrorCode(error);
  const rawMessage = error instanceof Error ? error.message : String(error);

  switch (errCode) {
    case "auth/invalid-app-credential":
      return "Security verification failed (invalid app credential). Please try again.";
    case "auth/missing-app-credential":
      return "Security verification token is missing. Please try again.";
    case "auth/captcha-check-failed":
      return "Security verification (reCAPTCHA) failed. Please retry sending the OTP.";
    case "auth/invalid-recaptcha-token":
      return "Security verification (reCAPTCHA token invalid) failed. Disable strict tracker blockers or spoofed browser device emulation and try again.";
    case "auth/missing-recaptcha-token":
      return "Security verification token was missing. Please wait a moment and try sending the OTP again.";
    case "auth/recaptcha-not-enabled":
    case "auth/invalid-recaptcha-action":
    case "auth/missing-client-type":
    case "auth/missing-recaptcha-version":
    case "auth/invalid-recaptcha-version":
      return `Security verification configuration error (${errCode}). Please retry or contact support.`;
    case "auth/operation-not-allowed":
      return "Phone OTP verification is not enabled for this Firebase project.";
    case "auth/invalid-phone-number":
      return "The phone number entered is invalid. Please check the digits and try again.";
    case "auth/missing-phone-number":
      return "Please enter your mobile number before requesting an OTP.";
    case "auth/quota-exceeded":
      return "SMS quota exceeded for today. Please try again later or contact customer support.";
    case "auth/too-many-requests":
      return "Firebase temporarily blocked OTP requests. Please wait before trying again. Repeated attempts may remain blocked for a while.";
    case "auth/invalid-verification-code":
      return "Invalid verification code. Please enter the correct 6-digit OTP sent to your phone.";
    case "auth/code-expired":
      return "The verification code has expired. Please request a new OTP.";
    case "auth/credential-already-in-use":
      return "This mobile number is already associated with an account. Sign in to the account that owns it or contact support for safe account recovery.";
    case "auth/provider-already-linked":
      return "A mobile number is already linked to this account.";
    case "auth/requires-recent-login":
      return "For your security, please sign in again before linking a new mobile number.";
    case "auth/unauthorized-domain":
      return "This domain is not authorized for SMS verification. Please access the application via http://localhost:5173.";
    case "auth/network-request-failed":
      return "Network connection error. Please verify your internet connection and try again.";
    default:
      if (rawMessage.toLowerCase().includes("recaptcha")) {
        return "Security verification failed. Please try again.";
      }
      return rawMessage || "Failed to process phone verification. Please try again.";
  }
}

export const phoneVerificationService = {
  /**
   * Initializes an invisible RecaptchaVerifier instance on the specified container and renders it.
   * If an active verifier already exists, clears it first using the Firebase SDK clear() lifecycle.
   */
  async initInvisibleRecaptcha(
    container: HTMLElement | string,
    options: {
      purpose?: PhoneVerificationPurpose;
      onSolved?: (token: string) => void;
      onExpired?: () => void;
      onError?: (error?: unknown) => void;
    } = {},
  ): Promise<RecaptchaVerifier> {
    if (typeof window === "undefined") {
      throw new Error("RecaptchaVerifier requires a browser window environment.");
    }

    this.clearRecaptcha();

    const targetEl = typeof container === "string" ? document.getElementById(container) : container;

    if (!targetEl) {
      throw new Error(
        `reCAPTCHA target container "${typeof container === "string" ? container : "element"}" was not found in the DOM.`,
      );
    }

    const purpose = options.purpose ?? "account";
    const authInstance = getPhoneVerificationAuth(purpose);
    // Firebase Auth's RecaptchaVerifier.clear() does not remove rendered child nodes
    // when size is "invisible". Mounting inside a fresh child node prevents
    // "reCAPTCHA has already been rendered in this element" across retries or reopens.
    targetEl.replaceChildren();
    const mountNode = document.createElement("div");
    mountNode.setAttribute("data-recaptcha-instance", "true");
    targetEl.appendChild(mountNode);
    activeRecaptchaHost = targetEl;

    const verifier = new RecaptchaVerifier(authInstance, mountNode, {
      size: "invisible",
      callback: (token: string) => {
        if (options.onSolved) options.onSolved(token);
      },
      "expired-callback": () => {
        if (options.onExpired) options.onExpired();
      },
      "error-callback": (err: unknown) => {
        if (options.onError) options.onError(err);
      },
    });

    try {
      await verifier.render();
    } catch (renderErr) {
      try {
        if (!isVerifierDestroyed(verifier)) {
          verifier.clear();
        }
      } catch {
        // Safe cleanup after render failure
      }
      targetEl.replaceChildren();
      activeRecaptchaHost = null;
      activeRecaptchaVerifier = null;
      activeRecaptchaPurpose = null;
      console.warn("[PhoneVerificationService] Recaptcha render error:", renderErr);
      throw renderErr;
    }

    activeRecaptchaVerifier = verifier;
    activeRecaptchaPurpose = purpose;
    return verifier;
  },

  /**
   * Returns the currently active RecaptchaVerifier if already initialized, matching purpose, and not destroyed.
   */
  getActiveVerifier(purpose: PhoneVerificationPurpose = "account"): RecaptchaVerifier | null {
    if (
      activeRecaptchaVerifier &&
      !isVerifierDestroyed(activeRecaptchaVerifier) &&
      (activeRecaptchaPurpose === null || activeRecaptchaPurpose === purpose)
    ) {
      return activeRecaptchaVerifier;
    }
    return null;
  },

  /**
   * Cleans up the active RecaptchaVerifier using the official SDK clear() method
   * and empties the host container so invisible reCAPTCHA widgets can be re-rendered cleanly.
   */
  clearRecaptcha(): void {
    if (activeRecaptchaVerifier) {
      try {
        if (!isVerifierDestroyed(activeRecaptchaVerifier)) {
          activeRecaptchaVerifier.clear();
        }
      } catch {
        // Safe clear
      }
      activeRecaptchaVerifier = null;
    }
    activeRecaptchaPurpose = null;
    if (activeRecaptchaHost) {
      try {
        activeRecaptchaHost.replaceChildren();
      } catch {
        // Safe DOM clear
      }
      activeRecaptchaHost = null;
    }
  },

  /**
   * Sends an OTP either for account linking/updating ("account" mode) or for
   * one-time delivery contact confirmation ("delivery" mode) using an isolated
   * in-memory Auth instance that leaves the signed-in customer's account untouched.
   */
  async sendVerificationOtp(
    e164PhoneNumber: string,
    appVerifier: ApplicationVerifier,
    purpose: PhoneVerificationPurpose = "account",
  ): Promise<PhoneVerificationSession> {
    if (!/^\+[1-9]\d{6,14}$/.test(e164PhoneNumber)) {
      throw new Error("Invalid phone number format. Must be E.164 (e.g. +919840012345).");
    }

    const primaryAuth = getPhoneVerificationAuth("account");
    const currentUser = primaryAuth.currentUser;
    if (!currentUser)
      throw new Error("Sign in to your customer account before verifying a mobile number.");

    if (purpose === "delivery") {
      const deliveryAuth = getPhoneVerificationAuth("delivery");
      const confirmation = await signInWithPhoneNumber(deliveryAuth, e164PhoneNumber, appVerifier);
      return {
        kind: "delivery",
        phoneNumber: e164PhoneNumber,
        auth: deliveryAuth,
        confirmation,
      };
    }

    const authInstance = primaryAuth;
    const hasPhoneProvider = currentUser.providerData.some(
      (provider) => provider.providerId === "phone",
    );
    if (hasPhoneProvider && !currentUser.phoneNumber) {
      throw new Error(
        "Your Firebase phone provider is inconsistent. Sign in again or contact support.",
      );
    }

    if (hasPhoneProvider) {
      const verificationId = await new PhoneAuthProvider(authInstance).verifyPhoneNumber(
        e164PhoneNumber,
        appVerifier,
      );
      return {
        kind: "update",
        uid: currentUser.uid,
        phoneNumber: e164PhoneNumber,
        verificationId,
        user: currentUser,
        auth: authInstance,
      };
    }

    return {
      kind: "link",
      uid: currentUser.uid,
      phoneNumber: e164PhoneNumber,
      auth: authInstance,
      confirmation: await linkWithPhoneNumber(currentUser, e164PhoneNumber, appVerifier),
    };
  },

  /**
   * Verifies the 6-digit OTP code against the Firebase ConfirmationResult.
   */
  async confirmVerificationOtp(
    session: PhoneVerificationSession,
    otpCode: string,
  ): Promise<{ success: boolean; phoneNumber: string }> {
    const cleanCode = (otpCode || "").trim().replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      throw new Error("Please enter a valid 6-digit verification code.");
    }

    let verifiedPhone = "";
    if (session.kind === "delivery") {
      try {
        const credentialResult = await session.confirmation.confirm(cleanCode);
        verifiedPhone = credentialResult.user.phoneNumber || "";
      } finally {
        await safeSignOut(session.auth);
      }
    } else if (session.kind === "update") {
      if (session.auth.currentUser?.uid !== session.uid) {
        throw new Error(
          "Your signed-in account changed during phone verification. Please sign in again.",
        );
      }
      const credential = PhoneAuthProvider.credential(session.verificationId, cleanCode);
      await updatePhoneNumber(session.user, credential);
      if (session.auth.currentUser?.uid !== session.uid) {
        throw new Error(
          "Your signed-in account changed during phone verification. Please sign in again.",
        );
      }
      verifiedPhone = session.user.phoneNumber || "";
    } else {
      if (session.auth.currentUser?.uid !== session.uid) {
        throw new Error(
          "Your signed-in account changed during phone verification. Please sign in again.",
        );
      }
      const credentialResult = await session.confirmation.confirm(cleanCode);
      if (
        credentialResult.user.uid !== session.uid ||
        session.auth.currentUser?.uid !== session.uid
      ) {
        throw new Error(
          "Phone verification resolved to a different account. Sign in to the account that owns this number.",
        );
      }
      verifiedPhone = credentialResult.user.phoneNumber || "";
    }
    if (!verifiedPhone || verifiedPhone !== session.phoneNumber) {
      throw new Error("Firebase did not confirm the requested phone number.");
    }

    return {
      success: true,
      phoneNumber: verifiedPhone,
    };
  },

  /**
   * Persists the verified phone number to the customer's canonical profile.
   * Updates `phoneVerified: true` and the E.164 phone number.
   */
  async persistVerifiedPhone(params: {
    userId: string;
    verifiedPhone: string;
    uid?: string | undefined;
  }): Promise<User> {
    const { userId, verifiedPhone, uid } = params;
    const cleanPhone = (verifiedPhone || "").trim();
    if (!cleanPhone || !/^\+\d{7,15}$/.test(cleanPhone)) {
      throw new Error("Invalid verified phone number format.");
    }

    const mode = authManager.getMode();
    if (mode !== "production") {
      throw new Error(
        "Trusted phone synchronization is available only for the configured customer account. Sign in again and retry without requesting another OTP.",
      );
    }
    const activeUid = authManager.getProductionAdapter().getCurrentUser()?.uid;
    if (!activeUid || (uid && activeUid !== uid)) {
      throw new Error(
        "The authenticated customer identity is unavailable. Sign in again, then retry synchronization without requesting another OTP.",
      );
    }
    return await customerIdentityService.updateVerifiedPhoneNumber({
      uid: activeUid,
      customerId: userId,
      verifiedE164Phone: cleanPhone,
    });
  },

  /**
   * Sends an OTP on the Sign-Up page using an isolated in-memory Firebase Auth instance
   * so unsubmitted registrations never overwrite the primary browser session.
   */
  async sendSignupPhoneOtp(
    e164PhoneNumber: string,
    container: HTMLElement | string,
  ): Promise<SignupOtpPendingSession> {
    if (!/^\+[1-9]\d{6,14}$/.test(e164PhoneNumber)) {
      throw new Error("Invalid phone number format. Must be E.164 (e.g. +919840012345).");
    }

    const signupAuth = getPhoneVerificationAuth("signup");
    const verifier =
      this.getActiveVerifier("signup") ??
      (await this.initInvisibleRecaptcha(container, { purpose: "signup" }));

    try {
      const confirmation = await signInWithPhoneNumber(signupAuth, e164PhoneNumber, verifier);
      return {
        phoneE164: e164PhoneNumber,
        auth: signupAuth,
        confirmation,
      };
    } catch (error) {
      this.clearRecaptcha();
      throw error;
    }
  },

  /**
   * Confirms the 6-digit OTP on the Sign-Up page and ensures the verified phone number
   * does not already belong to an existing customer account.
   */
  async confirmSignupPhoneOtp(
    session: SignupOtpPendingSession,
    otpCode: string,
  ): Promise<SignupVerifiedPhoneSession> {
    const cleanCode = (otpCode || "").trim().replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      throw new Error("Please enter a valid 6-digit verification code.");
    }

    const credentialResult = await session.confirmation.confirm(cleanCode);
    const verifiedUser = credentialResult.user;
    const confirmedPhone = verifiedUser.phoneNumber || "";

    if (!confirmedPhone || confirmedPhone !== session.phoneE164) {
      await safeSignOut(session.auth);
      throw new Error("Firebase did not confirm the requested phone number.");
    }

    const hasExistingEmailOrGoogle = verifiedUser.providerData.some(
      (provider) => provider.providerId === "password" || provider.providerId === "google.com",
    );
    if (hasExistingEmailOrGoogle) {
      await safeSignOut(session.auth);
      throw new Error(
        "This mobile number is already linked to an existing account. Please log in instead.",
      );
    }

    try {
      const signupDb = getFirestore(session.auth.app);
      const mappingSnap = await getDoc(doc(signupDb, "usersByUid", verifiedUser.uid));
      if (mappingSnap.exists()) {
        await safeSignOut(session.auth);
        throw new Error(
          "This mobile number is already registered with a customer account. Please log in instead.",
        );
      }
    } catch (lookupErr) {
      if (
        lookupErr instanceof Error &&
        lookupErr.message.includes("already registered with a customer account")
      ) {
        throw lookupErr;
      }
      // Best-effort uniqueness pre-check when Firestore is accessible
    }

    this.clearRecaptcha();
    return {
      phoneE164: confirmedPhone,
      uid: verifiedUser.uid,
      auth: session.auth,
      firebaseUser: verifiedUser,
    };
  },

  /**
   * Connects the customer's Email/Password login to the verified phone Firebase UID
   * when clicking Create Account, then persists the active session on the primary Auth app.
   */
  async completeSignupWithVerifiedPhoneAndEmail(
    verifiedSession: SignupVerifiedPhoneSession,
    email: string,
    password: string,
  ): Promise<{ uid: string; email: string; phoneNumber: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      throw new Error("Enter a valid email address and password.");
    }

    const alreadyLinkedEmail = verifiedSession.firebaseUser.providerData.some(
      (provider) => provider.providerId === "password",
    );
    if (!alreadyLinkedEmail) {
      const emailCredential = EmailAuthProvider.credential(cleanEmail, password);
      try {
        await linkWithCredential(verifiedSession.firebaseUser, emailCredential);
      } catch (err: unknown) {
        const code =
          typeof err === "object" && err !== null && "code" in err
            ? String((err as { code: unknown }).code)
            : "";
        if (code === "auth/email-already-in-use") {
          throw new Error(
            "An account already exists with this email address. Please log in or use a different email.",
          );
        }
        throw err instanceof Error ? err : new Error("Could not connect email to verified mobile number.");
      }
    }

    const primaryIdentity = await authManager.loginWithEmail(cleanEmail, password);
    await safeSignOut(verifiedSession.auth);
    this.clearRecaptcha();

    return {
      uid: primaryIdentity.uid,
      email: primaryIdentity.email || cleanEmail,
      phoneNumber: verifiedSession.phoneE164,
    };
  },

  /**
   * Clears any in-progress Sign-Up phone OTP session without affecting the primary app.
   */
  async clearSignupPhoneSession(session?: { auth?: Auth } | null): Promise<void> {
    this.clearRecaptcha();
    await safeSignOut(session?.auth);
  },
};
