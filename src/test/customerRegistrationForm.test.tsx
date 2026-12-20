import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerRegistrationForm } from "../components/auth/CustomerRegistrationForm";
import { authService } from "../services/authService";
import { customerIdentityService } from "../services/customerIdentityService";
import { phoneVerificationService } from "../services/phoneVerificationService";

const authState = vi.hoisted(() => ({
  mode: "production" as "emulator" | "production" | "mock",
  resolveFirebaseSession: vi.fn(),
  logout: vi.fn(),
}));

const mockNavigate = vi.fn();

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    authMode: authState.mode,
    resolveFirebaseSession: authState.resolveFirebaseSession,
    logout: authState.logout,
  }),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}));

function fillRequiredFormFields(phoneDigits = "9876543210") {
  fireEvent.change(screen.getByLabelText(/^full name/i), { target: { value: "Arun Kumar" } });
  fireEvent.change(screen.getByLabelText(/^email address/i), { target: { value: "arun@example.com" } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "securePassword123" } });
  fireEvent.change(screen.getByLabelText(/^confirm password/i), { target: { value: "securePassword123" } });
  fireEvent.change(screen.getByLabelText(/^mobile number/i), { target: { value: phoneDigits } });
  fireEvent.click(screen.getByLabelText(/terms and conditions/i));
}

describe("CustomerRegistrationForm Component", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    authState.mode = "production";
    authState.resolveFirebaseSession.mockResolvedValue({
      status: "resolved",
      ok: true,
      profile: {
        id: "ONCUS0000104",
        userId: "ONCUS0000104",
        name: "Arun Kumar",
        email: "arun@example.com",
        phone: "+91 9876543210",
        phoneVerified: true,
      },
    });
    mockNavigate.mockReset();
    sessionStorage.clear();
  });

  it("renders all registration fields along with the inline Verify Number button", () => {
    render(<CustomerRegistrationForm />);

    expect(screen.getByLabelText(/^full name/i)).toBeTruthy();
    expect(screen.getByLabelText(/^email address/i)).toBeTruthy();
    expect(screen.getByLabelText(/^password/i)).toBeTruthy();
    expect(screen.getByLabelText(/^confirm password/i)).toBeTruthy();
    expect(screen.getByLabelText(/^mobile number/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /verify number/i })).toBeTruthy();
    expect(screen.getByLabelText(/^date of birth/i)).toBeTruthy();
    expect(screen.getByLabelText(/^gender/i)).toBeTruthy();
    expect(screen.getByLabelText(/^referral code/i)).toBeTruthy();
    expect(screen.getByLabelText(/terms and conditions/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeTruthy();
  });

  it("shows inline errors when required fields are missing", async () => {
    render(<CustomerRegistrationForm />);

    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    expect(await screen.findByText(/full name must be at least 2 characters/i)).toBeTruthy();
    expect(screen.getByText(/enter a valid email address/i)).toBeTruthy();
    expect(screen.getByText(/password must be at least 6 characters/i)).toBeTruthy();
    expect(screen.getByText(/enter a valid 10-digit mobile number/i)).toBeTruthy();
    expect(screen.getByText(/you must accept the terms and conditions/i)).toBeTruthy();
  });

  it("shows error when password and confirm password do not match", async () => {
    render(<CustomerRegistrationForm />);

    fireEvent.change(screen.getByLabelText(/^full name/i), { target: { value: "Arun Kumar" } });
    fireEvent.change(screen.getByLabelText(/^email address/i), { target: { value: "arun@example.com" } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "securePassword1" } });
    fireEvent.change(screen.getByLabelText(/^confirm password/i), { target: { value: "mismatchedPass" } });
    fireEvent.change(screen.getByLabelText(/^mobile number/i), { target: { value: "9876543210" } });
    fireEvent.click(screen.getByLabelText(/terms and conditions/i));

    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    expect(await screen.findByText(/passwords do not match/i)).toBeTruthy();
  });

  it("requires verifying mobile OTP inline on Sign-Up and resets verification when the number changes", async () => {
    const sendOtpSpy = vi.spyOn(phoneVerificationService, "sendSignupPhoneOtp").mockResolvedValue({
      phoneE164: "+919876543210",
      auth: {} as never,
      confirmation: {} as never,
    });
    const confirmOtpSpy = vi.spyOn(phoneVerificationService, "confirmSignupPhoneOtp").mockResolvedValue({
      phoneE164: "+919876543210",
      uid: "firebase-uid-phone-1",
      auth: {} as never,
      firebaseUser: {} as never,
    });
    const clearSpy = vi.spyOn(phoneVerificationService, "clearSignupPhoneSession").mockResolvedValue(undefined);

    render(<CustomerRegistrationForm />);
    fillRequiredFormFields("9876543210");

    // Clicking Create Account before verifying phone prompts inline verification
    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));
    expect(
      await screen.findAllByText(/verify your mobile number with otp before creating your account/i),
    ).toHaveLength(2);

    // Verify phone inline via OTP
    fireEvent.click(screen.getByRole("button", { name: /verify number/i }));
    await waitFor(() => {
      expect(sendOtpSpy).toHaveBeenCalledWith("+919876543210", expect.anything());
    });

    const otpInput = await screen.findByLabelText(/enter 6-digit otp/i);
    fireEvent.change(otpInput, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /verify otp/i }));

    await waitFor(() => {
      expect(confirmOtpSpy).toHaveBeenCalled();
      expect(screen.getByTestId("signup-phone-verified-badge")).toBeInTheDocument();
    });

    // Editing the phone number invalidates previous OTP verification
    fireEvent.change(screen.getByLabelText(/^mobile number/i), { target: { value: "9876500000" } });
    expect(screen.queryByTestId("signup-phone-verified-badge")).toBeNull();
    expect(clearSpy).toHaveBeenCalled();
  });

  it("verifies phone inline then connects Email + verified phone and provisions onlineCustomers with phoneVerified: true", async () => {
    vi.spyOn(phoneVerificationService, "sendSignupPhoneOtp").mockResolvedValue({
      phoneE164: "+919876543210",
      auth: {} as never,
      confirmation: {} as never,
    });
    vi.spyOn(phoneVerificationService, "confirmSignupPhoneOtp").mockResolvedValue({
      phoneE164: "+919876543210",
      uid: "firebase-uid-new-123",
      auth: {} as never,
      firebaseUser: {} as never,
    });
    const completeSignupSpy = vi
      .spyOn(phoneVerificationService, "completeSignupWithVerifiedPhoneAndEmail")
      .mockResolvedValue({
        uid: "firebase-uid-new-123",
        email: "arun@example.com",
        phoneNumber: "+919876543210",
      });

    const provisionSpy = vi.spyOn(customerIdentityService, "provisionCustomerAccount").mockResolvedValue({
      userDocId: "ONCUS0000105",
      profile: {
        id: "ONCUS0000105",
        userId: "ONCUS0000105",
        uid: "firebase-uid-new-123",
        name: "Arun Kumar",
        email: "arun@example.com",
        phone: "+91 9876543210",
        phoneVerified: true,
        smartCoins: 0,
        coins: 0,
        availableCoins: 0,
        earnedCoins: 0,
        isVIP: false,
        referralCode: "ONCUS0000105",
        createdAt: "2026-10-28T00:00:00.000Z",
        dob: "1994-08-15",
        gender: "male",
      },
    });

    render(<CustomerRegistrationForm />);
    fillRequiredFormFields("9876543210");
    fireEvent.change(screen.getByLabelText(/^date of birth/i), { target: { value: "1994-08-15" } });
    fireEvent.change(screen.getByLabelText(/^gender/i), { target: { value: "male" } });
    fireEvent.change(screen.getByLabelText(/^referral code/i), { target: { value: "ONCUS0000010" } });

    // Inline mobile OTP verification
    fireEvent.click(screen.getByRole("button", { name: /verify number/i }));
    const otpInput = await screen.findByLabelText(/enter 6-digit otp/i);
    fireEvent.change(otpInput, { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: /verify otp/i }));
    expect(await screen.findByTestId("signup-phone-verified-badge")).toBeInTheDocument();

    // Submit registration
    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    await waitFor(() => {
      expect(completeSignupSpy).toHaveBeenCalledWith(
        expect.objectContaining({ phoneE164: "+919876543210" }),
        "arun@example.com",
        "securePassword123",
      );
    });

    await waitFor(() => {
      expect(provisionSpy).toHaveBeenCalledWith({
        uid: "firebase-uid-new-123",
        email: "arun@example.com",
        fullName: "Arun Kumar",
        number: "9876543210",
        countryCode: "+91",
        phoneVerified: true,
        dob: "1994-08-15",
        gender: "male",
        referredBy: "ONCUS0000010",
      });
    });

    await waitFor(() => {
      expect(authState.resolveFirebaseSession).toHaveBeenCalledWith(
        {
          uid: "firebase-uid-new-123",
          email: "arun@example.com",
          emailVerified: false,
          phoneNumber: "+919876543210",
          providerId: "firebase-email",
        },
        { force: true },
      );
    });

    expect(await screen.findByText(/Welcome, Arun Kumar! Your customer account is ready\./i)).toBeTruthy();
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({ to: "/" });
    }, { timeout: 2000 });
    expect(sessionStorage.getItem("sriman-new-customer-location-onboarding")).toBe("pending");
  });

  it("handles duplicate email error gracefully when connecting email to verified phone", async () => {
    vi.spyOn(phoneVerificationService, "sendSignupPhoneOtp").mockResolvedValue({
      phoneE164: "+919876543210",
      auth: {} as never,
      confirmation: {} as never,
    });
    vi.spyOn(phoneVerificationService, "confirmSignupPhoneOtp").mockResolvedValue({
      phoneE164: "+919876543210",
      uid: "firebase-uid-new-123",
      auth: {} as never,
      firebaseUser: {} as never,
    });
    vi.spyOn(phoneVerificationService, "completeSignupWithVerifiedPhoneAndEmail").mockRejectedValue(
      new Error("An account already exists with this email address. Please log in or use a different email."),
    );

    render(<CustomerRegistrationForm />);
    fillRequiredFormFields("9876543210");

    fireEvent.click(screen.getByRole("button", { name: /verify number/i }));
    fireEvent.change(await screen.findByLabelText(/enter 6-digit otp/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /verify otp/i }));
    expect(await screen.findByTestId("signup-phone-verified-badge")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    expect(
      await screen.findByText(/an account already exists with this email address/i),
    ).toBeTruthy();
  });

  it("provides partial failure recovery when auth account succeeds but profile creation fails", async () => {
    vi.spyOn(phoneVerificationService, "sendSignupPhoneOtp").mockResolvedValue({
      phoneE164: "+919876543210",
      auth: {} as never,
      confirmation: {} as never,
    });
    vi.spyOn(phoneVerificationService, "confirmSignupPhoneOtp").mockResolvedValue({
      phoneE164: "+919876543210",
      uid: "firebase-uid-partial-999",
      auth: {} as never,
      firebaseUser: {} as never,
    });
    vi.spyOn(phoneVerificationService, "completeSignupWithVerifiedPhoneAndEmail").mockResolvedValue({
      uid: "firebase-uid-partial-999",
      email: "arun@example.com",
      phoneNumber: "+919876543210",
    });

    const provisionSpy = vi
      .spyOn(customerIdentityService, "provisionCustomerAccount")
      .mockRejectedValueOnce(new Error("Missing or insufficient permissions."))
      .mockResolvedValueOnce({
        userDocId: "ONCUS0000106",
        profile: {
          id: "ONCUS0000106",
          userId: "ONCUS0000106",
          uid: "firebase-uid-partial-999",
          name: "Retry Customer",
          email: "arun@example.com",
          phone: "+91 9876543210",
          phoneVerified: true,
          coins: 0,
          availableCoins: 0,
          earnedCoins: 0,
          isVIP: false,
          referralCode: "ONCUS0000106",
          createdAt: "2026-10-28T00:00:00.000Z",
        },
      });

    render(<CustomerRegistrationForm />);
    fillRequiredFormFields("9876543210");

    fireEvent.click(screen.getByRole("button", { name: /verify number/i }));
    fireEvent.change(await screen.findByLabelText(/enter 6-digit otp/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /verify otp/i }));
    expect(await screen.findByTestId("signup-phone-verified-badge")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    expect(await screen.findByText(/missing or insufficient permissions/i)).toBeTruthy();
    const retryBtn = await screen.findByRole("button", { name: "Retry Profile Setup" });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(provisionSpy).toHaveBeenCalledTimes(2);
    });

    expect(await screen.findByText(/Welcome, Retry Customer!/i)).toBeTruthy();
  });

  it("validates referral code on blur", async () => {
    vi.spyOn(authService, "validateReferralCode").mockResolvedValue({
      valid: true,
      bonusCoins: 50,
      message: "Valid referral code! +50 bonus coins on first order.",
    });

    render(<CustomerRegistrationForm />);

    const refInput = screen.getByLabelText(/^referral code/i);
    fireEvent.change(refInput, { target: { value: "ONCUS0000010" } });
    fireEvent.blur(refInput);

    expect(await screen.findByText(/Valid code: \+50 bonus Smart Coins on first order!/i)).toBeTruthy();
  });
});
