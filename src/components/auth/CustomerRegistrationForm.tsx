import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2, AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { useAuth } from "../../context/AuthContext";
import { authManager } from "../../services/authAdapter";
import { authService } from "../../services/authService";
import { customerIdentityService } from "../../services/customerIdentityService";
import { referralAttribution } from "../../services/referralAttribution";
import {
  customerRegistrationFormSchema,
  getCustomerRegistrationMethods,
} from "../../services/customerRegistration";
import {
  formatToE164,
  mapPhoneAuthError,
  phoneVerificationService,
  validatePhoneNumber,
  type SignupOtpPendingSession,
  type SignupVerifiedPhoneSession,
} from "../../services/phoneVerificationService";

const COUNTRY_CODES = [
  { code: "+91", label: "India (+91)" },
  { code: "+1", label: "USA/Canada (+1)" },
  { code: "+44", label: "UK (+44)" },
  { code: "+61", label: "Australia (+61)" },
  { code: "+971", label: "UAE (+971)" },
];

interface PartialAuthSession {
  uid: string;
  email: string;
  phoneVerified?: boolean;
  verifiedPhoneE164?: string | null;
}

interface FormFieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  phone?: string;
  dob?: string;
  gender?: string;
  referralCode?: string;
  termsAccepted?: string;
}

export function CustomerRegistrationForm({
  redirectTo,
  initialEmail,
  initialPhone,
  initialCountryCode,
  initialReferralCode,
}: {
  redirectTo?: string | undefined;
  initialEmail?: string;
  initialPhone?: string;
  initialCountryCode?: string;
  initialReferralCode?: string;
}) {
  const { authMode, resolveFirebaseSession, logout } = useAuth();
  const navigate = useNavigate();
  const methods = getCustomerRegistrationMethods(authMode);

  // Form fields
  const googleName = typeof window !== "undefined" ? sessionStorage.getItem("signup-google-name") || "" : "";
  const googlePhone = typeof window !== "undefined" ? sessionStorage.getItem("signup-google-phone") || "" : "";
  const [fullName, setFullName] = useState(googleName);
  const [email, setEmail] = useState(initialEmail ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const phonePrefill = initialPhone || googlePhone;
  const inferredCountry = COUNTRY_CODES.find((item) => phonePrefill.startsWith(item.code));
  const [countryCode, setCountryCode] = useState(
    COUNTRY_CODES.some((item) => item.code === initialCountryCode) ? initialCountryCode! : inferredCountry?.code ?? "+91",
  );
  const [phone, setPhone] = useState(() => {
    const digits = (phonePrefill || "").replace(/\D/g, "");
    const prefixDigits = (COUNTRY_CODES.find((item) => phonePrefill.startsWith(item.code))?.code || "").replace(/\D/g, "");
    const national = prefixDigits && digits.startsWith(prefixDigits) ? digits.slice(prefixDigits.length) : digits;
    return national.length === 10 ? national : "";
  });
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [referralCode, setReferralCode] = useState(
    referralAttribution.get() || initialReferralCode || "",
  );
  const [termsAccepted, setTermsAccepted] = useState(false);

  // UI state
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [referralFeedback, setReferralFeedback] = useState<string | null>(null);

  // Partial failure recovery state
  const [partialAuth, setPartialAuth] = useState<PartialAuthSession | null>(null);

  // Inline mobile OTP verification state on Sign-Up
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [phoneOtpError, setPhoneOtpError] = useState("");
  const [pendingOtpSession, setPendingOtpSession] = useState<SignupOtpPendingSession | null>(null);
  const [verifiedPhoneSession, setVerifiedPhoneSession] = useState<SignupVerifiedPhoneSession | null>(null);
  const [verifiedMockPhoneE164, setVerifiedMockPhoneE164] = useState<string | null>(null);

  const signupRecaptchaRef = useRef<HTMLDivElement | null>(null);
  const activeOtpSessionRef = useRef<{ auth?: SignupOtpPendingSession["auth"] } | null>(null);
  activeOtpSessionRef.current = verifiedPhoneSession || pendingOtpSession;

  const currentPhoneE164 = formatToE164(countryCode, phone);
  const isPhoneVerified =
    authMode === "mock"
      ? verifiedMockPhoneE164 === currentPhoneE164
      : Boolean(verifiedPhoneSession && verifiedPhoneSession.phoneE164 === currentPhoneE164);

  // The Google profile handoff is one-time and stays out of the signup URL.
  useEffect(() => {
    sessionStorage.removeItem("signup-google-name");
    sessionStorage.removeItem("signup-google-phone");
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    return () => {
      void phoneVerificationService.clearSignupPhoneSession(activeOtpSessionRef.current);
    };
  }, []);

  const resetPhoneOtpState = () => {
    void phoneVerificationService.clearSignupPhoneSession(
      verifiedPhoneSession || pendingOtpSession,
    );
    setPendingOtpSession(null);
    setVerifiedPhoneSession(null);
    setVerifiedMockPhoneE164(null);
    setOtpSent(false);
    setOtpCode("");
    setPhoneOtpError("");
    setResendCooldown(0);
  };

  const navigateAfterRegistration = () => {
    if (redirectTo?.startsWith("/addresses?")) {
      navigate({ to: redirectTo as never });
      return;
    }

    navigate({
      to: "/addresses",
      search: {
        action: "add",
        ...(redirectTo ? { redirect: redirectTo } : {}),
      },
    });
  };

  const clearFieldError = (field: keyof FormFieldErrors) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleReferralBlur = async () => {
    const clean = referralCode.trim().toUpperCase();
    if (!clean) {
      setReferralFeedback(null);
      return;
    }
    try {
      const res = await authService.validateReferralCode(clean);
      if (res.valid) {
        setReferralFeedback(`Valid code: +${res.bonusCoins} bonus Smart Coins on first order!`);
      } else {
        setReferralFeedback(res.message);
      }
    } catch {
      setReferralFeedback(null);
    }
  };

  /**
   * Completes customer profile creation and resolves the user's application session.
   */
  const createCustomerProfileAndFinish = async (
    uid: string,
    targetEmail: string,
    phoneState?: { phoneVerified: boolean; verifiedPhoneE164: string | null },
  ) => {
    const cleanName = fullName.trim();
    const cleanPhone = phone.replace(/\D/g, "");
    const cleanCountry = countryCode || "+91";
    const cleanDob = dob.trim() || null;
    const cleanGender = gender.trim() || null;
    const cleanReferral = referralCode.trim().toUpperCase() || null;
    const verifiedFlag = phoneState?.phoneVerified ?? isPhoneVerified;
    const verifiedE164 = phoneState?.verifiedPhoneE164 ?? (verifiedFlag ? currentPhoneE164 : null);

    setStatus("Setting up your customer profile…");

    const { profile } = await customerIdentityService.provisionCustomerAccount({
      uid,
      email: targetEmail,
      fullName: cleanName,
      number: cleanPhone,
      countryCode: cleanCountry,
      phoneVerified: verifiedFlag,
      dob: cleanDob,
      gender: cleanGender,
      referredBy: cleanReferral,
    });

    setStatus("Finalizing your account session…");

    await resolveFirebaseSession(
      {
        uid,
        email: targetEmail,
        emailVerified: false,
        phoneNumber: verifiedE164,
        providerId: "firebase-email",
      },
      { force: true },
    );

    referralAttribution.clear();

    setStatus(`Welcome, ${profile.name || cleanName}! Your customer account is ready.`);
    setPartialAuth(null);
    setTimeout(() => {
      navigateAfterRegistration();
    }, 800);
  };

  const handleSendSignupOtp = async () => {
    if (isSendingOtp || isSubmitting || partialAuth) return;
    setPhoneOtpError("");
    clearFieldError("phone");

    const phoneValidation = validatePhoneNumber(phone, countryCode);
    if (!phoneValidation.valid) {
      const msg = phoneValidation.error || "Enter a valid mobile number.";
      setFieldErrors((prev) => ({ ...prev, phone: msg }));
      return;
    }

    const e164 = formatToE164(countryCode, phone);
    setIsSendingOtp(true);
    try {
      if (authMode === "mock") {
        await authService.requestOtp(e164);
        setOtpSent(true);
        setOtpCode("");
        setResendCooldown(30);
        setStatus("Verification OTP sent (Mock OTP: 123456).");
        return;
      }

      const container = signupRecaptchaRef.current;
      if (!container) {
        throw new Error("Security verification is still initializing. Please wait and try again.");
      }
      const pending = await phoneVerificationService.sendSignupPhoneOtp(e164, container);
      setPendingOtpSession(pending);
      setOtpSent(true);
      setOtpCode("");
      setResendCooldown(30);
      setStatus(`Verification OTP sent to ${countryCode} ${phone}.`);
    } catch (cause: unknown) {
      const msg = mapPhoneAuthError(cause);
      setPhoneOtpError(msg);
      setFieldErrors((prev) => ({ ...prev, phone: msg }));
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleConfirmSignupOtp = async () => {
    if (isVerifyingOtp || isSendingOtp || isSubmitting) return;
    setPhoneOtpError("");

    const cleanCode = otpCode.trim().replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      setPhoneOtpError("Please enter the 6-digit OTP sent to your mobile number.");
      return;
    }

    setIsVerifyingOtp(true);
    try {
      if (authMode === "mock") {
        await authService.verifyOtp(currentPhoneE164, cleanCode);
        setVerifiedMockPhoneE164(currentPhoneE164);
        setOtpSent(false);
        setOtpCode("");
        clearFieldError("phone");
        setStatus("Mobile number verified. Click Create Account to finish signing up.");
        return;
      }

      if (!pendingOtpSession) {
        throw new Error("Please request an OTP first.");
      }
      const verified = await phoneVerificationService.confirmSignupPhoneOtp(
        pendingOtpSession,
        cleanCode,
      );
      setVerifiedPhoneSession(verified);
      setPendingOtpSession(null);
      setOtpSent(false);
      setOtpCode("");
      clearFieldError("phone");
      setStatus("Mobile number verified. Click Create Account to connect your email and phone.");
    } catch (cause: unknown) {
      const msg = mapPhoneAuthError(cause);
      setPhoneOtpError(msg);
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  /**
   * Main form submission handler.
   */
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setStatus("");
    setFieldErrors({});

    const formData = {
      fullName,
      email,
      password,
      confirmPassword,
      countryCode,
      phone,
      dob: dob || undefined,
      gender: gender || undefined,
      referralCode: referralCode.trim() || undefined,
      termsAccepted: termsAccepted as true,
    };

    const parsed = customerRegistrationFormSchema.safeParse(formData);
    if (!parsed.success) {
      const errors: FormFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const fieldName = String(issue.path[0]) as keyof FormFieldErrors;
        if (!errors[fieldName]) {
          errors[fieldName] = issue.message;
        }
      }
      setFieldErrors(errors);
      setError("Please correct the highlighted fields before submitting.");
      return;
    }

    if (!methods.emailPassword) {
      setError("Email and password registration is unavailable in this session.");
      return;
    }

    if (!partialAuth && !isPhoneVerified) {
      const msg = "Please verify your mobile number with OTP before creating your account.";
      setFieldErrors({ phone: msg });
      setError(msg);
      return;
    }

    setIsSubmitting(true);
    let createdUid = partialAuth?.uid;
    const verifiedE164 =
      partialAuth?.verifiedPhoneE164 ||
      (authMode === "mock" ? verifiedMockPhoneE164 : verifiedPhoneSession?.phoneE164) ||
      currentPhoneE164;

    try {
      // Step 1: Connect Email/Password Auth with the verified phone number (skip if partially created)
      if (!createdUid) {
        setStatus("Connecting your email and verified mobile number…");
        if (authMode === "mock") {
          const authIdentity = await authManager.createUserWithEmailAndPassword(
            parsed.data.email,
            parsed.data.password,
          );
          createdUid = authIdentity.uid;
        } else {
          if (!verifiedPhoneSession) {
            throw new Error("Please verify your mobile number with OTP before creating your account.");
          }
          const linkedIdentity =
            await phoneVerificationService.completeSignupWithVerifiedPhoneAndEmail(
              verifiedPhoneSession,
              parsed.data.email,
              parsed.data.password,
            );
          createdUid = linkedIdentity.uid;
          setVerifiedPhoneSession(null);
        }
        setPartialAuth({
          uid: createdUid,
          email: parsed.data.email,
          phoneVerified: true,
          verifiedPhoneE164: verifiedE164,
        });
      }

      // Step 2: Create Customer Profile and bind identity mapping
      await createCustomerProfileAndFinish(createdUid, parsed.data.email, {
        phoneVerified: true,
        verifiedPhoneE164: verifiedE164,
      });
    } catch (cause: unknown) {
      const msg = cause instanceof Error ? cause.message : "Registration could not be completed.";
      setError(msg);

      if (createdUid) {
        // Auth succeeded, but profile creation failed: keep partialAuth for retry
        setPartialAuth({
          uid: createdUid,
          email: parsed.data.email,
          phoneVerified: true,
          verifiedPhoneE164: verifiedE164,
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Retry handler for partial failure recovery.
   */
  const handleRetryProfileSetup = async () => {
    if (!partialAuth) return;
    setError("");
    setStatus("");
    setIsSubmitting(true);
    try {
      await createCustomerProfileAndFinish(partialAuth.uid, partialAuth.email, {
        phoneVerified: partialAuth.phoneVerified ?? true,
        verifiedPhoneE164: partialAuth.verifiedPhoneE164 ?? currentPhoneE164,
      });
    } catch (cause: unknown) {
      const msg = cause instanceof Error ? cause.message : "Profile setup could not be completed.";
      setError(`Profile setup failed: ${msg}. You can try again or contact support.`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetSession = async () => {
    await logout();
    resetPhoneOtpState();
    setPartialAuth(null);
    setError("");
    setStatus("");
  };

  return (
    <div className="space-y-6" aria-label="Customer sign up">
      {/* Status banner */}
      {status && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/10 p-3.5 text-sm text-primary"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
          <p className="font-medium">{status}</p>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/20 bg-destructive/10 p-3.5 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className="space-y-1">
            <p className="font-medium">{error}</p>
            {partialAuth && (
              <p className="text-xs opacity-90">
                Your login credentials exist for <strong>{partialAuth.email}</strong>. Use the button
                below to finish creating your customer profile without starting over.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Partial failure retry banner */}
      {partialAuth && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-3">
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
            Pending Profile Completion
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Your login account ({partialAuth.email}) is authenticated, but your profile needs to be
            completed in the database.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleRetryProfileSetup()}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Retrying Profile Setup…
                </>
              ) : (
                "Retry Profile Setup"
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => void handleResetSession()}
            >
              Start Over with Different Account
            </Button>
          </div>
        </div>
      )}

      {/* Main Registration Form */}
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {/* Full Name */}
        <div className="space-y-1.5">
          <Label htmlFor="reg-fullName">
            Full Name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="reg-fullName"
            name="fullName"
            type="text"
            autoComplete="name"
            placeholder="e.g. Arun Kumar"
            value={fullName}
            disabled={isSubmitting}
            onChange={(e) => {
              setFullName(e.target.value);
              clearFieldError("fullName");
            }}
            aria-invalid={Boolean(fieldErrors.fullName)}
            aria-describedby={fieldErrors.fullName ? "reg-fullName-error" : undefined}
          />
          {fieldErrors.fullName && (
            <p id="reg-fullName-error" className="text-xs text-destructive" role="alert">
              {fieldErrors.fullName}
            </p>
          )}
        </div>

        {/* Email Address */}
        <div className="space-y-1.5">
          <Label htmlFor="reg-email">
            Email Address <span className="text-destructive">*</span>
          </Label>
          <Input
            id="reg-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="e.g. arun@example.com"
            value={email}
            disabled={isSubmitting || Boolean(partialAuth)}
            onChange={(e) => {
              setEmail(e.target.value);
              clearFieldError("email");
            }}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "reg-email-error" : undefined}
          />
          {fieldErrors.email && (
            <p id="reg-email-error" className="text-xs text-destructive" role="alert">
              {fieldErrors.email}
            </p>
          )}
        </div>

        {/* Password & Confirm Password */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="reg-password">
              Password <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Input
                id="reg-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                value={password}
                disabled={isSubmitting || Boolean(partialAuth)}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearFieldError("password");
                  clearFieldError("confirmPassword");
                }}
                className="pr-10"
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? "reg-password-error" : undefined}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password visibility" : "Show password visibility"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {fieldErrors.password && (
              <p id="reg-password-error" className="text-xs text-destructive" role="alert">
                {fieldErrors.password}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-confirmPassword">
              Confirm Password <span className="text-destructive">*</span>
            </Label>
            <div className="relative">
              <Input
                id="reg-confirmPassword"
                name="confirmPassword"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={confirmPassword}
                disabled={isSubmitting || Boolean(partialAuth)}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  clearFieldError("confirmPassword");
                }}
                className="pr-10"
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={
                  fieldErrors.confirmPassword ? "reg-confirmPassword-error" : undefined
                }
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? "Hide confirm password visibility" : "Show confirm password visibility"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {fieldErrors.confirmPassword && (
              <p id="reg-confirmPassword-error" className="text-xs text-destructive" role="alert">
                {fieldErrors.confirmPassword}
              </p>
            )}
          </div>
        </div>

        {/* Mobile Number (with Country Code & Inline OTP Verification) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="reg-phone">
              Mobile Number <span className="text-destructive">*</span>
            </Label>
            {isPhoneVerified && (
              <span
                data-testid="signup-phone-verified-badge"
                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200/80"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Verified
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[8.5rem_1fr_auto]">
            <select
              id="reg-countryCode"
              aria-label="Country code"
              value={countryCode}
              disabled={isSubmitting || Boolean(partialAuth)}
              onChange={(e) => {
                setCountryCode(e.target.value);
                resetPhoneOtpState();
                clearFieldError("phone");
              }}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {COUNTRY_CODES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
            <Input
              id="reg-phone"
              name="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              placeholder="10-digit mobile number"
              value={phone}
              disabled={isSubmitting || Boolean(partialAuth)}
              onChange={(e) => {
                const nextDigits = e.target.value.replace(/\D/g, "").slice(0, 10);
                setPhone(nextDigits);
                resetPhoneOtpState();
                clearFieldError("phone");
              }}
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={fieldErrors.phone ? "reg-phone-error" : undefined}
            />
            {!isPhoneVerified && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleSendSignupOtp()}
                disabled={isSendingOtp || isSubmitting || Boolean(partialAuth) || resendCooldown > 0}
                className="h-10 shrink-0 whitespace-nowrap border-primary/40 text-primary hover:bg-primary/5"
              >
                {isSendingOtp ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    Sending…
                  </>
                ) : resendCooldown > 0 ? (
                  `Resend (${resendCooldown}s)`
                ) : otpSent ? (
                  <>
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Resend OTP
                  </>
                ) : (
                  "Verify Number"
                )}
              </Button>
            )}
          </div>

          {otpSent && !isPhoneVerified && (
            <div
              data-testid="signup-otp-box"
              className="rounded-xl border border-primary/20 bg-primary/5 p-3.5 space-y-2.5"
            >
              <Label htmlFor="reg-otp" className="text-xs font-bold text-on-surface">
                Enter 6-digit OTP sent to {countryCode} {phone}
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="reg-otp"
                  name="otpCode"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter 6-digit OTP"
                  value={otpCode}
                  disabled={isVerifyingOtp || isSubmitting}
                  onChange={(e) => {
                    setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                    setPhoneOtpError("");
                  }}
                  className="bg-background text-center font-mono text-base font-bold tracking-[0.35em]"
                />
                <Button
                  type="button"
                  onClick={() => void handleConfirmSignupOtp()}
                  disabled={isVerifyingOtp || isSubmitting || otpCode.trim().length !== 6}
                  className="h-10 shrink-0"
                >
                  {isVerifyingOtp ? (
                    <>
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      Verifying…
                    </>
                  ) : (
                    "Verify OTP"
                  )}
                </Button>
              </div>
              {phoneOtpError && (
                <p className="text-xs font-medium text-destructive" role="alert">
                  {phoneOtpError}
                </p>
              )}
            </div>
          )}

          {fieldErrors.phone && (
            <p id="reg-phone-error" className="text-xs text-destructive" role="alert">
              {fieldErrors.phone}
            </p>
          )}
          <p className="text-xs text-on-surface-variant">
            Verify your mobile number via OTP above. Your account will be connected and verified with both your email and this mobile number when you click Create Account.
          </p>
        </div>

        {/* Date of Birth & Gender (Optional) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="reg-dob">
              Date of Birth <span className="text-xs font-normal text-muted-foreground">(Optional)</span>
            </Label>
            <Input
              id="reg-dob"
              name="dob"
              type="date"
              value={dob}
              disabled={isSubmitting}
              onChange={(e) => {
                setDob(e.target.value);
                clearFieldError("dob");
              }}
              aria-invalid={Boolean(fieldErrors.dob)}
              aria-describedby={fieldErrors.dob ? "reg-dob-error" : undefined}
            />
            {fieldErrors.dob && (
              <p id="reg-dob-error" className="text-xs text-destructive" role="alert">
                {fieldErrors.dob}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-gender">
              Gender <span className="text-xs font-normal text-muted-foreground">(Optional)</span>
            </Label>
            <select
              id="reg-gender"
              name="gender"
              value={gender}
              disabled={isSubmitting}
              onChange={(e) => {
                setGender(e.target.value);
                clearFieldError("gender");
              }}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Select gender</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
              <option value="prefer_not_to_say">Prefer not to say</option>
            </select>
          </div>
        </div>

        {/* Referral Code (Optional) */}
        <div className="space-y-1.5">
          <Label htmlFor="reg-referralCode">
            Referral Code <span className="text-xs font-normal text-muted-foreground">(Optional)</span>
          </Label>
          <Input
            id="reg-referralCode"
            name="referralCode"
            type="text"
            placeholder="e.g. SASS0000104 or AMMAN50"
            value={referralCode}
            disabled={isSubmitting}
            onChange={(e) => {
              setReferralCode(e.target.value.toUpperCase());
              setReferralFeedback(null);
            }}
            onBlur={handleReferralBlur}
            className="font-mono uppercase"
          />
          {referralFeedback && (
            <p className="text-xs text-primary font-medium">{referralFeedback}</p>
          )}
        </div>

        {/* Terms and Conditions Checkbox */}
        <div className="space-y-1 pt-1">
          <label className="flex items-start gap-2.5 text-sm text-on-surface cursor-pointer">
            <input
              id="reg-terms"
              name="termsAccepted"
              type="checkbox"
              checked={termsAccepted}
              disabled={isSubmitting}
              onChange={(e) => {
                setTermsAccepted(e.target.checked);
                clearFieldError("termsAccepted");
              }}
              className="mt-1 h-4 w-4 rounded border-input text-primary focus:ring-primary"
            />
            <span className="leading-tight text-xs sm:text-sm text-on-surface-variant">
              I agree to the{" "}
              <a href="/help" target="_blank" rel="noreferrer" className="text-primary underline">
                Terms and Conditions
              </a>{" "}
              and Privacy Policy.
            </span>
          </label>
          {fieldErrors.termsAccepted && (
            <p id="reg-terms-error" className="text-xs text-destructive" role="alert">
              {fieldErrors.termsAccepted}
            </p>
          )}
        </div>

        {/* Submit Button */}
        <Button
          type="submit"
          className="w-full text-base font-semibold py-6 shadow-sm"
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Creating Account…
            </>
          ) : (
            "Create Account"
          )}
        </Button>
      </form>

      {/* Invisible reCAPTCHA anchor for inline mobile verification */}
      <div id="signup-recaptcha-container" ref={signupRecaptchaRef} aria-hidden="true" />
    </div>
  );
}
