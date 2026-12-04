import { useState, useEffect, useRef, useCallback } from "react";
import {
  RecaptchaVerifier,
  browserLocalPersistence,
  setPersistence,
  signInWithPhoneNumber,
  type AuthCredential,
  type ConfirmationResult,
} from "firebase/auth";
import { createFileRoute, useNavigate, useSearch, Link } from "@tanstack/react-router";
import { StoreHeader } from "../components/layout/StoreHeader";
import { BottomNav } from "../components/layout/BottomNav";
import { StoreFooter } from "../components/layout/StoreFooter";
import { PageLoadingScreen } from "../components/layout/PageLoadingScreen";
import { useAuth, describeIdentityResolutionState } from "../context/AuthContext";
import { authManager } from "../services/authAdapter";
import { authService, NO_PHONE_ACCOUNT_MESSAGE } from "../services/authService";
import { formatToE164, mapPhoneAuthError } from "../services/phoneVerificationService";
import { checkCustomerPhoneEligibility, mapPhoneEligibilityError } from "../services/phoneEligibilityService";
import { emailLinkAuthService, EmailLinkAuthError } from "../services/emailLinkAuthService";
import { addressService } from "../services/addressService";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/login")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    redirect?: string | undefined;
    ref?: string | undefined;
    mode?: string | undefined;
    oobCode?: string | undefined;
    apiKey?: string | undefined;
    emailLink?: string | undefined;
    authMode?: "emulator" | "production" | "mock" | undefined;
  } => {
    const rawAuthMode = (search["authMode"] as string | undefined)?.toLowerCase();
    const validAuthMode =
      rawAuthMode === "production" || rawAuthMode === "emulator" || rawAuthMode === "mock"
        ? (rawAuthMode as "emulator" | "production" | "mock")
        : undefined;

    return {
      redirect: (search["redirect"] as string) || undefined,
      ref: (search["ref"] as string) || undefined,
      mode: (search["mode"] as string) || undefined,
      oobCode: (search["oobCode"] as string) || undefined,
      apiKey: (search["apiKey"] as string) || undefined,
      emailLink: (search["emailLink"] as string) || undefined,
      authMode: validAuthMode,
    };
  },
  head: () => ({
    meta: [
      { title: "Sign In & OTP Verification — Sriman Smart Store" },
      {
        name: "description",
        content: "Sign in with your mobile number or email to access your account and rewards.",
      },
    ],
  }),
  component: LoginPage,
});

const COUNTRY_CODES = [
  { code: "+91", label: "India", flag: "🇮🇳" },
  { code: "+1", label: "USA", flag: "🇺🇸" },
  { code: "+44", label: "UK", flag: "🇬🇧" },
  { code: "+61", label: "Australia", flag: "🇦🇺" },
  { code: "+971", label: "UAE", flag: "🇦🇪" },
];

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Extracts up to 6 OTP digits from clipboard or SMS text, preferring a 6-digit code token. */
export function extractOtpDigits(raw: string): string {
  const standaloneSixDigit = raw.match(/\b(\d{6})\b/)?.[1];
  if (standaloneSixDigit) return standaloneSixDigit;

  const groupedSixDigit = raw.match(/\b(\d{3})[\s-](\d{3})\b/);
  if (groupedSixDigit) return `${groupedSixDigit[1]}${groupedSixDigit[2]}`;

  return raw.replace(/\D/g, "").slice(0, 6);
}

function getPendingGoogleCredential(error: unknown): AuthCredential | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { code?: unknown; pendingGoogleCredential?: unknown };
  return candidate.code === "auth/account-exists-with-different-credential" &&
    candidate.pendingGoogleCredential &&
    typeof candidate.pendingGoogleCredential === "object"
    ? candidate.pendingGoogleCredential as AuthCredential
    : null;
}

export function LoginPage() {
  const {
    user,
    sessionType,
    authMode,
    setAuthMode,
    authStatus,
    firebaseUser,
    identityResolution,
    identityNotice,
    isResolvingIdentity,
    login,
    loginWithEmail,
    completeEmailLinkSignIn,
    resolveFirebaseSession,
    logout,
  } = useAuth();
  const navigate = useNavigate();
  const searchParams = useSearch({ from: "/login" });

  // Mobile OTP Form State
  const [countryCode, setCountryCode] = useState("+91");
  const [phone, setPhone] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpDigits, setOtpDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [resendTimer, setResendTimer] = useState(30);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [otpError, setOtpError] = useState("");
  const phoneConfirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaReadyRef = useRef<Promise<RecaptchaVerifier> | null>(null);
  const otpRequestInFlightRef = useRef(false);

  const clearLoginRecaptcha = useCallback(() => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // Ignore clear errors during teardown
      }
      recaptchaVerifierRef.current = null;
    }
    recaptchaReadyRef.current = null;
    if (typeof document !== "undefined") {
      document.getElementById("login-recaptcha-container")?.replaceChildren();
    }
  }, []);

  useEffect(() => {
    return () => {
      clearLoginRecaptcha();
    };
  }, [clearLoginRecaptcha]);

  // Email & Password Form State
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pendingGoogleCredential, setPendingGoogleCredential] = useState<AuthCredential | null>(null);
  const [pendingGoogleEmail, setPendingGoogleEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [isEmailSubmitting, setIsEmailSubmitting] = useState(false);
  const [unregisteredIdentity, setUnregisteredIdentity] = useState<"email" | "phone" | null>(null);
  const [googleSignupProfile, setGoogleSignupProfile] = useState<{ name?: string; phone?: string }>({});

  // Firebase Passwordless Email-Link Form & Completion State (Local Auth Emulator)
  const [emailLinkAddress, setEmailLinkAddress] = useState("");
  const [emailLinkSentMessage, setEmailLinkSentMessage] = useState("");
  const [emailLinkContinueUrl, setEmailLinkContinueUrl] = useState("");
  const [emailLinkError, setEmailLinkError] = useState("");
  const [isSendingEmailLink, setIsSendingEmailLink] = useState(false);
  const [isCompletingEmailLink, setIsCompletingEmailLink] = useState(false);
  const [isEmailLinkCallback, setIsEmailLinkCallback] = useState(false);
  const [emailLinkCallbackUrl, setEmailLinkCallbackUrl] = useState("");
  const [emailLinkNeedsConfirmation, setEmailLinkNeedsConfirmation] = useState(false);
  const [confirmationEmailInput, setConfirmationEmailInput] = useState("");
  const [emulatorGeneratedLink, setEmulatorGeneratedLink] = useState("");
  const hasAttemptedAutoCallbackRef = useRef(false);

  // Refs for 6-digit OTP inputs
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Phone validation helper
  const cleanPhoneDigits = phone.replace(/\D/g, "");
  const isPhoneValid = cleanPhoneDigits.length === 10;
  const getLoginFirebaseAuth = () => (
    authManager.getMode() === "production"
      ? authManager.getProductionAdapter().getAuthInstance().auth
      : authManager.getEmulatorAdapter().getAuthInstance().auth
  );

  const ensureRecaptchaVerifier = useCallback(() => {
    if (recaptchaReadyRef.current) return recaptchaReadyRef.current;

    const auth = getLoginFirebaseAuth();
    let verifier = recaptchaVerifierRef.current;
    if (!verifier) {
      const host = document.getElementById("login-recaptcha-container");
      if (!host) {
        return Promise.reject(new Error("reCAPTCHA container was not found in the DOM."));
      }
      host.replaceChildren();
      const mountNode = document.createElement("div");
      mountNode.setAttribute("data-recaptcha-instance", "true");
      host.appendChild(mountNode);
      verifier = new RecaptchaVerifier(auth, mountNode, { size: "invisible" });
      recaptchaVerifierRef.current = verifier;
    }

    const activeVerifier = verifier;
    const ready = activeVerifier
      .render()
      .then(() => activeVerifier)
      .catch((error: unknown) => {
        if (recaptchaVerifierRef.current === activeVerifier) {
          clearLoginRecaptcha();
        }
        throw error;
      });
    recaptchaReadyRef.current = ready;
    return ready;
  }, [clearLoginRecaptcha]);

  useEffect(() => {
    if (!isPhoneValid || authMode === "mock") return;
    try {
      void ensureRecaptchaVerifier().catch(() => undefined);
    } catch {
      // Keep setup errors for the OTP submit flow to report to the user.
    }
  }, [isPhoneValid, authMode, ensureRecaptchaVerifier]);

  // Countdown timer for OTP resend
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (otpSent && resendTimer > 0) {
      timer = setInterval(() => {
        setResendTimer((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [otpSent, resendTimer]);

  // Handle redirect navigation
  const navigatePostLogin = async (userId: string) => {
    if (searchParams.redirect?.startsWith("/addresses?")) {
      navigate({ to: searchParams.redirect as never });
      return;
    }

    try {
      const addresses = await addressService.getAddresses(userId);
      if (addresses.length === 0) {
        navigate({
          to: "/addresses",
          search: {
            action: "add",
            ...(searchParams.redirect ? { redirect: searchParams.redirect } : {}),
          },
        } as any);
        return;
      }
    } catch (error) {
      console.error("Could not check for a saved delivery address:", error);
    }
    navigate({ to: (searchParams.redirect || "/") as never });
  };

  const requestEligibleFirebaseOtp = async (): Promise<boolean> => {
    const e164PhoneNumber = formatToE164(countryCode, cleanPhoneDigits);
    const verifierReady = ensureRecaptchaVerifier();
    void verifierReady.catch(() => undefined);

    let eligible: boolean;
    try {
      eligible = await checkCustomerPhoneEligibility(e164PhoneNumber);
    } catch (error: unknown) {
      const message = mapPhoneEligibilityError(error);
      setOtpSent(false);
      setOtpDigits(["", "", "", "", "", ""]);
      phoneConfirmationRef.current = null;
      setOtpError(message);
      toast.error(message);
      return false;
    }
    if (!eligible) {
      setOtpSent(false);
      setOtpDigits(["", "", "", "", "", ""]);
      phoneConfirmationRef.current = null;
      setOtpError(NO_PHONE_ACCOUNT_MESSAGE);
      setUnregisteredIdentity("phone");
      return false;
    }

    const auth = getLoginFirebaseAuth();
    await setPersistence(auth, browserLocalPersistence);
    const verifier = await verifierReady;
    phoneConfirmationRef.current = await signInWithPhoneNumber(
      auth,
      e164PhoneNumber,
      verifier,
    );
    return true;
  };

  useEffect(() => {
    const targetMode = searchParams.authMode;
    if (targetMode === "production" || targetMode === "emulator" || targetMode === "mock") {
      setAuthMode(targetMode);
    }
  }, [searchParams.authMode, setAuthMode]);

  // 1. Send OTP Action
  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (otpRequestInFlightRef.current) return;
    if (!isPhoneValid) {
      setOtpError("Enter a valid 10-digit mobile number.");
      return;
    }
    setOtpError("");
    otpRequestInFlightRef.current = true;
    setIsSubmitting(true);

    if (authMode === "mock") {
      try {
        await authService.requestOtp(`${countryCode}${cleanPhoneDigits}`);
        toast.success("Verification code sent (Mock OTP: 123456).");
        setOtpSent(true);
        setResendTimer(30);
        setOtpDigits(["", "", "", "", "", ""]);
        setTimeout(() => {
          inputRefs.current[0]?.focus();
        }, 100);
        return;
      } catch (err: unknown) {
        const message = getErrorMessage(err, "Failed to send OTP");
        setOtpError(message);
        toast.error(message);
        return;
      } finally {
        otpRequestInFlightRef.current = false;
        setIsSubmitting(false);
      }
    }

    try {
      const sent = await requestEligibleFirebaseOtp();
      if (!sent) return;
      toast.success("Verification code requested from Firebase Auth.");
      setOtpSent(true);
      setResendTimer(30);
      setOtpDigits(["", "", "", "", "", ""]);
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 100);
    } catch (err: unknown) {
      const message = mapPhoneAuthError(err);
      setOtpError(message);
      toast.error(message);
    } finally {
      otpRequestInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  // 2. Resend OTP Action
  const handleResendOtp = async () => {
    if (resendTimer > 0 || otpRequestInFlightRef.current) return;
    setOtpError("");
    otpRequestInFlightRef.current = true;
    setIsSubmitting(true);

    if (authMode === "mock") {
      try {
        await authService.requestOtp(`${countryCode}${cleanPhoneDigits}`);
        toast.success("A new verification code was sent (Mock OTP: 123456).");
        setResendTimer(30);
        setOtpDigits(["", "", "", "", "", ""]);
        inputRefs.current[0]?.focus();
      } catch (err: unknown) {
        const message = getErrorMessage(err, "Failed to resend OTP");
        setOtpError(message);
        toast.error(message);
      } finally {
        otpRequestInFlightRef.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    try {
      clearLoginRecaptcha();
      const sent = await requestEligibleFirebaseOtp();
      if (!sent) return;
      toast.success("A new Firebase verification code was requested.");
      setResendTimer(30);
      setOtpDigits(["", "", "", "", "", ""]);
      inputRefs.current[0]?.focus();
    } catch (err: unknown) {
      const message = mapPhoneAuthError(err);
      setOtpError(message);
      toast.error(message);
    } finally {
      otpRequestInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  // 3. Verify OTP & Sign In Action
  const handleVerifyOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const fullOtp = otpDigits.join("");
    if (fullOtp.length < 6) {
      setOtpError("Please enter the complete 6-digit OTP.");
      return;
    }
    setOtpError("");
    setIsSubmitting(true);

    if (authMode === "mock") {
      try {
        const loggedIn = await login(
          `${countryCode}${cleanPhoneDigits}`,
          fullOtp,
        );
        toast.success(`Welcome back, ${loggedIn.name}!`);
        void navigatePostLogin(loggedIn.id);
        return;
      } catch (err: unknown) {
        const message = getErrorMessage(err, "Invalid OTP code");
        setOtpError(message);
        toast.error(message);
        return;
      } finally {
        setIsSubmitting(false);
      }
    }

    try {
      if (!phoneConfirmationRef.current)
        throw new Error("Request a fresh verification code first.");
      const credential = await phoneConfirmationRef.current.confirm(fullOtp);
      if (!credential.user.phoneNumber) {
        throw new Error("Firebase did not return a verified phone number. Sign-in was stopped.");
      }
      const identity = {
        uid: credential.user.uid,
        email: credential.user.email,
        emailVerified: credential.user.emailVerified,
        phoneNumber: credential.user.phoneNumber,
        providerId: "phone",
      };
      if (pendingGoogleCredential) {
        const initialResolution = await resolveFirebaseSession(identity);
        const linkedEmail = initialResolution.status === "resolved"
          ? initialResolution.profile.email
          : identity.email;
        if (!linkedEmail || linkedEmail.trim().toLowerCase() !== pendingGoogleEmail.trim().toLowerCase()) {
          throw new Error("That mobile number belongs to a different account. Verify the mobile number connected to the Google email, then try again.");
        }
        const linkedIdentity = await authManager.linkGoogleCredentialToCurrentUser(pendingGoogleCredential);
        const result = await resolveFirebaseSession(linkedIdentity, { force: true });
        if (result.status === "resolved") {
          setPendingGoogleCredential(null);
          setPendingGoogleEmail("");
          toast.success("Google is linked to your existing account.");
          toast.success(`Welcome back, ${result.profile.name}!`);
          void navigatePostLogin(result.profile.id);
        } else {
          setOtpError("Google was linked, but your customer profile could not be refreshed. Please reload and sign in again.");
        }
        return;
      }
      const result = await resolveFirebaseSession(identity);
      if (result.status === "resolved") {
        toast.success(`Welcome back, ${result.profile.name}!`);
        void navigatePostLogin(result.profile.id);
      } else {
        setOtpError(
          "Firebase verified your phone, but no linked customer profile was found. No SASS or ONCUS profile was created. Contact support or continue only after the approved registration flow is available.",
        );
      }
    } catch (err: unknown) {
      const message = getErrorMessage(err, "Invalid OTP code");
      setOtpError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setOtpError("");
    setEmailError("");
    setIsSubmitting(true);
    try {
      const identity = await authManager.signInWithGoogle();
      const result = await resolveFirebaseSession(identity);
      if (result.status === "resolved") {
        toast.success(`Welcome back, ${result.profile.name}!`);
        void navigatePostLogin(result.profile.id);
      } else {
        if (identity.email && (result.status === "unlinked" || result.status === "missing_profile")) {
          setEmail(identity.email);
          setUnregisteredIdentity("email");
          // Firebase exposes Google's basic profile name and any phone number already
          // linked to the Firebase identity. Birthday is not part of this profile.
          setGoogleSignupProfile({
            ...(identity.displayName ? { name: identity.displayName } : {}),
            ...(identity.phoneNumber ? { phone: identity.phoneNumber } : {}),
          });
        } else {
          const userMsg =
            describeIdentityResolutionState(result)?.userMessage ??
            "Google sign-in succeeded, but customer registration could not be completed. No customer profile or identity mapping was created.";
          setOtpError(userMsg);
        }
      }
    } catch (err: unknown) {
      const pendingCredential = getPendingGoogleCredential(err);
      if (pendingCredential) {
        const conflict = err as { email?: unknown };
        setPendingGoogleCredential(pendingCredential);
        if (typeof conflict.email === "string") {
          setEmail(conflict.email);
          setPendingGoogleEmail(conflict.email);
        }
        setEmailError("");
        toast.info("Sign in to your existing account below to link Google.");
        return;
      }
      const message = getErrorMessage(err, "Google sign-in failed.");
      setOtpError(message);
      if (!message.toLowerCase().includes("was cancelled")) toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // 4. Email Sign In Action
  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setEmailError("Please enter your email address.");
      return;
    }
    if (!password) {
      setEmailError("Please enter your password.");
      return;
    }
    setEmailError("");
    setIsEmailSubmitting(true);
    try {
      const loggedIn = await loginWithEmail(email, password);
      if (pendingGoogleCredential) {
        if (!pendingGoogleEmail || loggedIn.email.trim().toLowerCase() !== pendingGoogleEmail.trim().toLowerCase()) {
          throw new Error("Sign in with the same email account you selected for Google to link it.");
        }
        const identity = await authManager.linkGoogleCredentialToCurrentUser(pendingGoogleCredential);
        const resolution = await resolveFirebaseSession(identity, { force: true });
        if (resolution.status !== "resolved") {
          throw new Error("Google was linked, but your customer profile could not be refreshed. Please reload and sign in again.");
        }
        setPendingGoogleCredential(null);
        setPendingGoogleEmail("");
        toast.success("Google is linked to your existing account.");
        void navigatePostLogin(resolution.profile.id);
        return;
      }
      toast.success(`Welcome back, ${loggedIn.name}!`);
      void navigatePostLogin(loggedIn.id);
    } catch (err: unknown) {
      const message = getErrorMessage(err, "Invalid email or password");
      const code = typeof err === "object" && err !== null && "code" in err
        ? String((err as { code: unknown }).code)
        : "";
      if (code === "auth/user-not-found") {
        setUnregisteredIdentity("email");
      } else {
        setEmailError(message);
        toast.error(message || "Authentication failed");
      }
    } finally {
      setIsEmailSubmitting(false);
    }
  };

  // Clean one-time Firebase oobCode parameters from browser URL after consumption
  const clearConsumedEmailLinkSearchParams = () => {
    if (typeof window === "undefined" || !window.history?.replaceState) return;
    try {
      const url = new URL(window.location.href);
      const authParams = ["mode", "oobCode", "apiKey", "continueUrl", "lang", "emailLink"];
      let modified = false;
      for (const param of authParams) {
        if (url.searchParams.has(param)) {
          url.searchParams.delete(param);
          modified = true;
        }
      }
      if (modified) {
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore URL replacement errors
    }
  };

  // 5. Complete Firebase Email-Link Sign-In & Customer Profile Resolution Action
  const handleCompleteEmailLink = async (targetLinkUrl: string, emailOverride?: string) => {
    if (isCompletingEmailLink || isResolvingIdentity || emailLinkAuthService.isCompletingSignIn()) {
      return;
    }
    setEmailLinkError("");
    setIsCompletingEmailLink(true);
    try {
      const resolution = await completeEmailLinkSignIn(targetLinkUrl, emailOverride);
      setEmailLinkNeedsConfirmation(false);
      setIsEmailLinkCallback(false);
      clearConsumedEmailLinkSearchParams();

      if (resolution.status === "resolved") {
        toast.success(`Welcome back, ${resolution.profile.name}!`);
        void navigatePostLogin(resolution.profile.id);
      } else if (resolution.status === "unlinked") {
        toast.warning(
          "Email verified, but no linked Sriman Smart Store customer account was found.",
        );
      } else {
        const notice = describeIdentityResolutionState(resolution);
        toast.error(notice?.title || "Could not load your Sriman Smart Store customer profile.");
      }
    } catch (err: unknown) {
      if (err instanceof EmailLinkAuthError && err.requiresEmailInput) {
        setEmailLinkNeedsConfirmation(true);
        setEmailLinkError(err.message);
      } else {
        const msg = err instanceof Error ? err.message : "Could not complete email-link sign-in.";
        setEmailLinkError(msg);
        toast.error(msg);
      }
    } finally {
      setIsCompletingEmailLink(false);
    }
  };

  // Detect email-link sign-in callback on mount
  useEffect(() => {
    if (typeof window === "undefined" || authMode === "production") return;

    const existingAuthUser = emailLinkAuthService.getCurrentFirebaseAuthUser();
    const currentHref = window.location.href;
    const inspection = emailLinkAuthService.inspectCallbackUrl(currentHref);

    if (inspection.status === "valid_link") {
      if (existingAuthUser) {
        clearConsumedEmailLinkSearchParams();
        return;
      }

      setIsEmailLinkCallback(true);
      setEmailLinkCallbackUrl(currentHref);

      const storedPendingEmail = emailLinkAuthService.getPendingEmail();
      if (storedPendingEmail) {
        setConfirmationEmailInput(storedPendingEmail);
        if (!hasAttemptedAutoCallbackRef.current) {
          hasAttemptedAutoCallbackRef.current = true;
          void handleCompleteEmailLink(currentHref, storedPendingEmail);
        }
      } else {
        setEmailLinkNeedsConfirmation(true);
      }
    } else if (inspection.status === "invalid_or_incomplete_link") {
      setIsEmailLinkCallback(false);
      setEmailLinkError(
        inspection.message ||
          "This sign-in link is invalid, expired, or incomplete. Please request a new email sign-in link.",
      );
    }
  }, [authMode]);

  // Submit Email Confirmation for Cross-Browser / Manual Link Completion
  const handleConfirmEmailForLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUrl =
      emailLinkCallbackUrl ||
      emulatorGeneratedLink ||
      (typeof window !== "undefined" ? window.location.href : "");
    await handleCompleteEmailLink(targetUrl, confirmationEmailInput);
  };

  const applyOtpDigits = (index: number, rawValue: string): boolean => {
    const numeric = extractOtpDigits(rawValue);
    if (!numeric) return false;
    const startIdx = numeric.length >= 6 ? 0 : index;
    setOtpDigits((prev) => {
      const newArr = [...prev];
      for (let i = 0; i < numeric.length && startIdx + i < 6; i++) {
        newArr[startIdx + i] = numeric[i] ?? "";
      }
      return newArr;
    });
    const nextFocus = numeric.length >= 6 ? 5 : Math.min(startIdx + numeric.length, 5);
    inputRefs.current[nextFocus]?.focus();
    return true;
  };

  // Handle individual OTP digit change (including mobile autofill & IME multi-digit input)
  const handleDigitChange = (index: number, val: string, inputType?: string) => {
    const isPasteOrReplace =
      inputType === "insertFromPaste" || inputType === "insertReplacementText";
    const prevDigit = otpDigits[index] ?? "";

    if (val.length > 1) {
      if (!isPasteOrReplace && prevDigit && val.length === 2) {
        // Handle single-digit typing on mobile virtual keyboards where keyDown reports "Unidentified"
        const insertedChar = val.startsWith(prevDigit)
          ? val.slice(1)
          : val.endsWith(prevDigit)
            ? val.slice(0, 1)
            : val.slice(-1);
        const cleanSingle = insertedChar.replace(/\D/g, "").slice(0, 1);
        if (!cleanSingle) return;
        setOtpDigits((prev) => {
          const newArr = [...prev];
          newArr[index] = cleanSingle;
          return newArr;
        });
        if (index < 5) {
          inputRefs.current[index + 1]?.focus();
        }
        return;
      }

      let candidate = val;
      if (prevDigit && val.length > 6) {
        if (val.startsWith(prevDigit) && extractOtpDigits(val.slice(1)).length >= 6) {
          candidate = val.slice(1);
        } else if (val.endsWith(prevDigit) && extractOtpDigits(val.slice(0, -1)).length >= 6) {
          candidate = val.slice(0, -1);
        }
      }
      applyOtpDigits(index, candidate);
      return;
    }

    const single = val.replace(/\D/g, "");
    setOtpDigits((prev) => {
      const newArr = [...prev];
      newArr[index] = single;
      return newArr;
    });

    if (single && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  // Catch multi-character paste/autofill before maxLength/DOM selection alters the value
  const handleDigitBeforeInput = (index: number, e: React.FormEvent<HTMLInputElement>) => {
    const nativeEvent = e.nativeEvent as Partial<InputEvent>;
    const incoming = nativeEvent.data;
    if (!incoming || incoming.length <= 1) return;
    e.preventDefault();
    applyOtpDigits(index, incoming);
  };

  // Handle clipboard paste across all 6 OTP boxes
  const handleDigitPaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted =
      e.clipboardData?.getData("text/plain") ||
      e.clipboardData?.getData("text") ||
      "";
    if (!pasted) {
      // Allow empty-clipboard mobile IME paste events to fall through to beforeinput/change.
      return;
    }
    e.preventDefault();
    applyOtpDigits(index, pasted);
  };

  // Handle backspace / arrow key navigation
  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      if (otpDigits[index]) {
        e.preventDefault();
        const newArr = [...otpDigits];
        newArr[index] = "";
        setOtpDigits(newArr);
      } else if (index > 0) {
        e.preventDefault();
        const newArr = [...otpDigits];
        newArr[index - 1] = "";
        setOtpDigits(newArr);
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    } else if (/^\d$/.test(e.key) && otpDigits[index]) {
      e.preventDefault();
      const newArr = [...otpDigits];
      newArr[index] = e.key;
      setOtpDigits(newArr);
      if (index < 5) {
        inputRefs.current[index + 1]?.focus();
      }
    }
  };

  if ((isCompletingEmailLink || isResolvingIdentity) && !user) {
    return (
      <PageLoadingScreen
        variant="form"
        withChrome={false}
        label={isCompletingEmailLink ? "Completing email sign-in…" : "Checking your account…"}
      />
    );
  }

  return (
    <div className="min-h-screen bg-surface text-on-surface antialiased">
      {unregisteredIdentity && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="unregistered-title" className="w-full max-w-sm rounded-2xl bg-surface-container-lowest p-6 shadow-2xl">
            <h2 id="unregistered-title" className="text-lg font-bold text-on-surface">
              {unregisteredIdentity === "phone" ? "Phone number is not registered" : "Email is not registered"}
            </h2>
            <p className="mt-2 text-sm text-on-surface-variant">
              This {unregisteredIdentity} is not registered with Sriman Smart Store. Sign up to create an account.
            </p>
            <div className="mt-6 flex gap-3">
              <button type="button" onClick={() => setUnregisteredIdentity(null)} className="flex-1 rounded-xl border border-outline-variant/30 px-4 py-2.5 text-sm font-bold text-on-surface">Back to login</button>
              <button type="button" onClick={() => {
                if (unregisteredIdentity === "email") {
                  if (googleSignupProfile.name) sessionStorage.setItem("signup-google-name", googleSignupProfile.name);
                  if (googleSignupProfile.phone) sessionStorage.setItem("signup-google-phone", googleSignupProfile.phone);
                }
                const search = {
                  ...(searchParams.redirect ? { redirect: searchParams.redirect } : {}),
                  ...(searchParams.ref ? { ref: searchParams.ref } : {}),
                  ...(unregisteredIdentity === "email" && email.trim() ? { email: email.trim() } : {}),
                  ...(unregisteredIdentity === "phone" ? { phone: cleanPhoneDigits, countryCode } : {}),
                };
                navigate({ to: "/sign-up", search: search as any });
              }} className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white">Sign up</button>
            </div>
          </section>
        </div>
      )}
      <main className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4 py-4 sm:px-6 sm:py-12 lg:px-8">
        <div className="w-full max-w-xl rounded-[28px] border border-outline-variant/20 bg-surface-container-lowest p-4 shadow-[0_24px_60px_rgba(17,24,39,0.08)] sm:p-8">
          {/* Header */}
          <div className="mb-4 sm:mb-6">
            <div className="mb-5 grid grid-cols-2 rounded-xl bg-surface-container-low p-1">
              <Link
                to="/login"
                search={{ ...(searchParams.redirect ? { redirect: searchParams.redirect } : {}), ...(searchParams.ref ? { ref: searchParams.ref } : {}) } as any}
                aria-current="page"
                className="rounded-lg bg-surface-container-lowest px-4 py-2.5 text-center text-sm font-bold text-primary shadow-sm"
              >
                Login
              </Link>
              <Link
                to="/sign-up"
                search={{ ...(searchParams.redirect ? { redirect: searchParams.redirect } : {}), ...(searchParams.ref ? { ref: searchParams.ref } : {}) } as any}
                className="rounded-lg px-4 py-2.5 text-center text-sm font-bold text-on-surface-variant transition-colors hover:text-on-surface"
              >
                Sign up
              </Link>
            </div>
            <div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-on-surface sm:text-3xl">
                Login to Sriman
              </h1>
              <p className="mt-1 text-xs text-on-surface-variant">
                Continue with mobile OTP, email and password, or Google.
              </p>
            </div>
          </div>

          {searchParams.redirect?.startsWith("/checkout") && (
            <p
              role="status"
              className="mb-4 rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs leading-relaxed text-on-surface-variant sm:mb-6"
            >
              Sign in or create an account to continue checkout. The items in your cart are saved and will be ready when you return.
            </p>
          )}

          {/* Email-Link Callback / Cross-Browser Confirmation */}
          {(isEmailLinkCallback || emailLinkNeedsConfirmation) && !firebaseUser && (
            <form
              onSubmit={handleConfirmEmailForLink}
              className="mb-4 space-y-3 rounded-2xl border border-outline-variant/20 bg-surface-container-low p-3 sm:mb-6 sm:space-y-4 sm:p-4"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
                  Complete email sign-in
                </p>
                <p className="mt-1 text-[11px] text-on-surface-variant">
                  Confirm the email used to request this sign-in link.
                </p>
              </div>
              <input
                type="email"
                required
                value={confirmationEmailInput}
                onChange={(e) => setConfirmationEmailInput(e.target.value)}
                placeholder="Enter your email"
                className="w-full rounded-xl border border-outline-variant/20 bg-surface-container-lowest px-3 py-2 text-sm font-bold text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-2 focus:ring-primary sm:py-2.5"
              />
              {emailLinkError && (
                <div className="rounded-xl border border-error/20 bg-error/10 p-3 text-xs font-semibold text-error">
                  {emailLinkError}
                </div>
              )}
              <button
                type="submit"
                disabled={isCompletingEmailLink || !confirmationEmailInput.trim()}
                className="w-full rounded-xl bg-primary py-2.5 text-sm font-bold text-white transition-opacity hover:bg-primary-container disabled:opacity-50 sm:py-3"
              >
                {isCompletingEmailLink ? "Verifying sign-in link..." : "Complete email-link sign-in"}
              </button>
            </form>
          )}

          {emailLinkSentMessage && !firebaseUser && (
            <div className="mb-4 rounded-2xl border border-secondary/30 bg-secondary-fixed/25 p-3 text-xs sm:mb-6 sm:p-4">
              <p className="font-bold text-secondary">Link ready</p>
              <p className="mt-1 text-on-surface">{emailLinkSentMessage}</p>
            </div>
          )}

          {/* Phone number entry */}
          <div className="space-y-3 sm:space-y-4">
            <div id="login-recaptcha-container" aria-hidden="true" />

            {!otpSent && (
              <div className="rounded-2xl border border-outline-variant/20 bg-[#ffffff] p-3 space-y-1.5 sm:p-3.5 sm:space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-on-surface" htmlFor="phone-input">
                    Mobile number <span className="text-primary">*</span>
                  </label>
                  {/* <span className="text-[11px] font-bold text-primary">Instant OTP</span> */}
                </div>

                <div className="flex items-center rounded-xl border border-outline-variant/20 bg-surface-container-low px-2 py-1 focus-within:ring-2 focus-within:ring-primary sm:py-1.5">
                  <select
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="bg-transparent pr-2 text-xs font-bold text-on-surface focus:outline-none"
                    aria-label="Select country code"
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    id="phone-input"
                    type="tel"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Enter your phone number"
                    className="w-full bg-surface-container-low px-2 py-1 text-sm font-bold text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                  />
                </div>

              </div>
            )}

            {!otpSent && otpError && (
              <div className="rounded-xl border border-error/20 bg-error/10 p-3 text-xs font-semibold text-error">
                {otpError}
              </div>
            )}
          </div>

          {!otpSent && (
            <button
              type="button"
              onClick={() => void handleSendOtp()}
              disabled={isSubmitting || isEmailSubmitting || !isPhoneValid}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-sm font-bold text-white shadow-sm transition-opacity hover:bg-primary-container disabled:opacity-50 sm:py-3"
            >
              {isSubmitting && (
                <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white" />
              )}
              <span>{isSubmitting ? "Sending OTP..." : "Get OTP Passcode"}</span>
            </button>
          )}

          {otpSent && (
            <div className="mt-4 space-y-2 rounded-2xl border border-outline-variant/20 bg-surface-container-low p-3 sm:space-y-3 sm:p-4">
              <div className="flex items-center justify-between gap-3 text-xs text-on-surface-variant">
                <span>Enter the 6-digit SMS code sent to your mobile</span>
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpDigits(["", "", "", "", "", ""]);
                  }}
                  className="shrink-0 font-bold text-primary hover:underline"
                >
                  Change mobile number
                </button>
              </div>

              <div id="otp-container" className="mx-auto grid w-full max-w-md grid-cols-6 gap-2 box-border">
                {otpDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      inputRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={idx === 0 ? "one-time-code" : "off"}
                    size={1}
                    value={digit}
                    onFocus={(e) => e.currentTarget.select()}
                    onBeforeInput={(e) => handleDigitBeforeInput(idx, e)}
                    onChange={(e) =>
                      handleDigitChange(
                        idx,
                        e.target.value,
                        (e.nativeEvent as Partial<InputEvent>).inputType
                      )
                    }
                    onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                    onPaste={(e) => handleDigitPaste(idx, e)}
                    aria-label={`OTP Digit ${idx + 1}`}
                    className="h-10 w-full min-w-0 max-w-full box-border rounded-xl border border-outline-variant/20 bg-surface-container-lowest px-0 py-0 text-center text-lg font-black text-primary focus:outline-none focus:ring-2 focus:ring-primary sm:h-11"
                  />
                ))}
              </div>

              <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                <span>
                  Resend in <strong className="text-primary">00:{resendTimer < 10 ? `0${resendTimer}` : resendTimer}s</strong>
                </span>
                <button
                  type="button"
                  onClick={() => void handleResendOtp()}
                  disabled={resendTimer > 0 || isSubmitting}
                  className={`font-bold ${resendTimer > 0 ? "cursor-not-allowed text-on-surface-variant/60" : "text-primary hover:underline"}`}
                >
                  Resend code
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleVerifyOtp()}
                disabled={isSubmitting || otpDigits.join("").length < 6}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-bold text-white shadow-md transition-opacity hover:bg-primary-container disabled:opacity-50 sm:py-3.5"
              >
                {isSubmitting && (
                  <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white" />
                )}
                <span>{isSubmitting ? "Verifying..." : "Verify & Continue"}</span>
              </button>
            </div>
          )}
          {otpSent && otpError && (
            <div className="mt-3 rounded-xl border border-error/20 bg-error/10 p-3 text-xs font-semibold text-error">
              {otpError}
            </div>
          )}

          {/* Email sign-in always uses the account password. */}
          <form onSubmit={handleEmailLogin} className="mt-4 space-y-3 rounded-2xl border border-outline-variant/20 bg-white p-3 sm:space-y-4 sm:p-4">
            {pendingGoogleCredential && (
              <div role="status" className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs leading-relaxed text-on-surface">
                Google confirmed this email already has an account. Enter its current password here, or verify the account with the mobile OTP above. Google will then be linked to that same account.
              </div>
            )}
            {firebaseUser && identityResolution?.status === "unlinked" && identityNotice && (
              <div className="rounded-2xl border border-secondary/30 bg-secondary-fixed/25 p-4 text-xs">
                <p className="font-bold text-secondary">{identityNotice.title}</p>
                <p className="mt-1 text-on-surface">{identityNotice.userMessage}</p>
              </div>
            )}

            {/* Separator */}
          <div className="relative my-2 flex items-center justify-center sm:my-2">
            <div className="w-full border-t border-outline-variant/20" />
            <span className="absolute bg-surface-container-lowest px-4 text-xs font-bold uppercase tracking-wider text-on-surface-variant">
              OR
            </span>
          </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-on-surface" htmlFor="email-input">
                Email address <span className="text-primary">*</span>
              </label>
              <input
                id="email-input"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                className="w-full rounded-xl border bg-surface-container border-outline-variant/20 px-3.5 py-2 text-sm font-bold text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-2 focus:ring-primary sm:py-2.5"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-on-surface" htmlFor="pwd-input">
                  Password <span className="text-primary">*</span>
                </label>
                <Link
                  to="/reset-password"
                  className="text-xs font-bold text-primary hover:underline focus:outline-none"
                >
                  Forgot Password?
                </Link>
              </div>
              <div className="relative flex items-center rounded-xl border bg-surface-container border-outline-variant/20 px-3.5 py-2 focus-within:ring-2 focus-within:ring-primary sm:py-2.5">
                <input
                  id="pwd-input"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pr-10 text-sm font-bold text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 text-on-surface-variant hover:text-on-surface focus:outline-none"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {emailError && (
              <div className="rounded-xl border border-error/20 bg-error/10 p-3 text-xs font-semibold text-error">
                {emailError}
              </div>
            )}

            <button
              type="submit"
              disabled={isEmailSubmitting || isSubmitting || !email.trim() || password.length < 6}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-bold text-white shadow-md transition-opacity hover:bg-primary-container disabled:opacity-50 sm:py-3.5"
            >
              {isEmailSubmitting && (
                <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white" />
              )}
              <span>
                {isEmailSubmitting
                  ? pendingGoogleCredential ? "Linking Google..." : "Signing in..."
                  : pendingGoogleCredential ? "Sign in and link Google" : "Sign in with Email and Password"}
              </span>
            </button>
          </form>

          {/* Section C: Google Auth */}
          <div className="mt-4 sm:mt-5">
            <button
              type="button"
              onClick={() => void handleGoogleLogin()}
              disabled={isSubmitting || isEmailSubmitting || Boolean(pendingGoogleCredential)}
              className="flex w-full items-center justify-center gap-3 rounded-xl border border-outline-variant/85 bg-surface-container-lowest py-2.5 text-sm font-bold text-on-surface transition-all hover:bg-surface-container-low hover:border-outline-variant/50 disabled:opacity-50 sm:py-3"
            >
              {isSubmitting ? (
                <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              )}
              <span>{isSubmitting ? "Connecting to Google..." : "Continue with Google"}</span>
            </button>
          </div>

          {/* Account creation and referral codes are handled on the sign-up page. */}

          <p className="mt-4 text-center text-[11px] text-on-surface-variant sm:mt-6">
            By continuing, you agree to the Sriman Smart Store{" "}
            <Link to="/policies" className="font-bold text-primary underline-offset-4 hover:underline">
              Terms of Service
            </Link>{" "}
            &amp;{" "}
            <Link to="/policies" className="font-bold text-primary underline-offset-4 hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </main>
    </div>
  );
}
