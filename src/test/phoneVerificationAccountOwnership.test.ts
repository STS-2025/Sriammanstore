import { afterEach, describe, expect, it, vi } from "vitest";
import type { Auth } from "firebase/auth";
import type { FirebaseApp } from "firebase/app";
import { authManager } from "../services/authAdapter";
import { phoneVerificationService } from "../services/phoneVerificationService";

const authMock = vi.hoisted(() => ({
  pendingPhone: "",
  user: {
    uid: "signed-in-customer-uid",
    phoneNumber: "+919811122233" as string | null,
    email: "customer@example.test",
    emailVerified: true,
    isAnonymous: false,
    providerData: [{ providerId: "phone" }],
  },
  auth: { currentUser: null as unknown },
  deliveryAuth: { currentUser: null as unknown, name: "delivery-otp-auth" },
  linkWithPhoneNumber: vi.fn(),
  linkWithCredential: vi.fn(),
  updatePhoneNumber: vi.fn(),
  signInWithPhoneNumber: vi.fn(),
  signOut: vi.fn(async () => undefined),
}));
authMock.auth.currentUser = authMock.user;

vi.mock("firebase/app", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase/app")>();
  return {
    ...actual,
    getApps: vi.fn(() => []),
    initializeApp: vi.fn((options, name) => ({ options, name })),
  };
});

vi.mock("firebase/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase/auth")>();
  class MockPhoneAuthProvider {
    constructor(_auth: unknown) {}
    async verifyPhoneNumber(phone: string) {
      authMock.pendingPhone = phone;
      return "verification-id";
    }
    static credential(_verificationId: string, code: string) {
      return { phoneNumber: authMock.pendingPhone, code };
    }
  }
  class MockEmailAuthProvider {
    static credential(email: string, password: string) {
      return { providerId: "password", email, password };
    }
  }
  return {
    ...actual,
    getAuth: () => authMock.deliveryAuth,
    initializeAuth: vi.fn(() => authMock.deliveryAuth),
    inMemoryPersistence: { type: "NONE" },
    EmailAuthProvider: MockEmailAuthProvider,
    PhoneAuthProvider: MockPhoneAuthProvider,
    linkWithPhoneNumber: authMock.linkWithPhoneNumber,
    linkWithCredential: authMock.linkWithCredential,
    updatePhoneNumber: authMock.updatePhoneNumber,
    signInWithPhoneNumber: authMock.signInWithPhoneNumber,
    signOut: authMock.signOut,
  };
});

describe("authenticated phone number replacement", () => {
  function useMockProductionAuth() {
    vi.spyOn(authManager.getProductionAdapter(), "getAuthInstance").mockReturnValue({
      auth: authMock.auth as unknown as Auth,
      app: {} as FirebaseApp,
      projectId: "sri-amman-smart-store",
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
    authManager.resetMode();
    authMock.user.phoneNumber = "+919811122233";
    authMock.user.providerData = [{ providerId: "phone" }];
    authMock.auth.currentUser = authMock.user;
    authMock.pendingPhone = "";
    authMock.linkWithPhoneNumber.mockReset();
    authMock.linkWithCredential.mockReset();
    authMock.updatePhoneNumber.mockReset();
    authMock.signInWithPhoneNumber.mockReset();
    authMock.signOut.mockClear();
  });

  it("updates the current Firebase UID with a different verified number", async () => {
    authManager.setMode("production");
    useMockProductionAuth();
    authMock.updatePhoneNumber.mockImplementation(
      async (user: typeof authMock.user, credential: { phoneNumber: string }) => {
        user.phoneNumber = credential.phoneNumber;
      },
    );

    const session = await phoneVerificationService.sendVerificationOtp(
      "+919876543210",
      {} as never,
    );
    expect(session.kind).toBe("update");
    expect(authMock.linkWithPhoneNumber).not.toHaveBeenCalled();
    const result = await phoneVerificationService.confirmVerificationOtp(session, "123456");

    expect(result).toEqual({ success: true, phoneNumber: "+919876543210" });
    expect(authMock.auth.currentUser).toBe(authMock.user);
    expect(authMock.user.uid).toBe("signed-in-customer-uid");
    expect(authMock.user.phoneNumber).toBe("+919876543210");
  });

  it("rejects a phone already owned by another Firebase Auth account without switching users", async () => {
    authManager.setMode("production");
    useMockProductionAuth();
    authMock.updatePhoneNumber.mockRejectedValue({ code: "auth/credential-already-in-use" });
    const session = await phoneVerificationService.sendVerificationOtp(
      "+919876543210",
      {} as never,
    );

    await expect(
      phoneVerificationService.confirmVerificationOtp(session, "123456"),
    ).rejects.toMatchObject({ code: "auth/credential-already-in-use" });
    expect(authMock.auth.currentUser).toBe(authMock.user);
    expect(authMock.user.uid).toBe("signed-in-customer-uid");
    expect(authMock.user.phoneNumber).toBe("+919811122233");
  });

  it("leaves the existing phone unchanged when OTP verification fails", async () => {
    authManager.setMode("production");
    useMockProductionAuth();
    authMock.updatePhoneNumber.mockRejectedValue({ code: "auth/invalid-verification-code" });
    const session = await phoneVerificationService.sendVerificationOtp(
      "+919876543210",
      {} as never,
    );

    await expect(
      phoneVerificationService.confirmVerificationOtp(session, "000000"),
    ).rejects.toMatchObject({ code: "auth/invalid-verification-code" });
    expect(authMock.user.phoneNumber).toBe("+919811122233");
  });

  it("links a phone credential when the current account has no phone provider", async () => {
    authManager.setMode("production");
    useMockProductionAuth();
    authMock.user.phoneNumber = null;
    authMock.user.providerData = [];
    const confirmation = {
      confirm: vi.fn(async () => {
        authMock.user.phoneNumber = "+919876543210";
        return { user: authMock.user };
      }),
    };
    authMock.linkWithPhoneNumber.mockResolvedValue(confirmation);

    const session = await phoneVerificationService.sendVerificationOtp(
      "+919876543210",
      {} as never,
    );
    expect(session.kind).toBe("link");
    expect(authMock.updatePhoneNumber).not.toHaveBeenCalled();
    const result = await phoneVerificationService.confirmVerificationOtp(session, "123456");

    expect(result).toEqual({ success: true, phoneNumber: "+919876543210" });
    expect(authMock.auth.currentUser).toBe(authMock.user);
  });

  it("rejects a phone already linked to another Auth account without signing into it", async () => {
    authManager.setMode("production");
    useMockProductionAuth();
    authMock.user.phoneNumber = null;
    authMock.user.providerData = [];
    authMock.linkWithPhoneNumber.mockRejectedValue({
      code: "auth/credential-already-in-use",
    });

    await expect(
      phoneVerificationService.sendVerificationOtp("+919876543210", {} as never),
    ).rejects.toMatchObject({ code: "auth/credential-already-in-use" });
    expect(authMock.auth.currentUser).toBe(authMock.user);
    expect(authMock.user.uid).toBe("signed-in-customer-uid");
  });

  it("rejects if the active UID changes while the linking OTP is being confirmed", async () => {
    authManager.setMode("production");
    useMockProductionAuth();
    authMock.user.phoneNumber = null;
    authMock.user.providerData = [];
    const otherUser = { ...authMock.user, uid: "different-uid", phoneNumber: "+919876543210" };
    authMock.linkWithPhoneNumber.mockResolvedValue({
      confirm: vi.fn(async () => {
        authMock.auth.currentUser = otherUser;
        return { user: authMock.user };
      }),
    });

    const session = await phoneVerificationService.sendVerificationOtp(
      "+919876543210",
      {} as never,
    );
    await expect(
      phoneVerificationService.confirmVerificationOtp(session, "123456"),
    ).rejects.toThrow(/different account/);
    expect(authMock.auth.currentUser).toBe(otherUser);
  });

  it("verifies a relative's already-registered phone via isolated delivery OTP without updating or conflicting with the ordering user's account", async () => {
    authManager.setMode("production");
    useMockProductionAuth();
    const confirmMock = vi.fn(async () => ({
      user: { uid: "relative-b-uid", phoneNumber: "+918778445125" },
    }));
    authMock.signInWithPhoneNumber.mockResolvedValue({ confirm: confirmMock });

    const session = await phoneVerificationService.sendVerificationOtp(
      "+918778445125",
      {} as never,
      "delivery",
    );
    expect(session.kind).toBe("delivery");
    expect(authMock.signInWithPhoneNumber).toHaveBeenCalledWith(
      authMock.deliveryAuth,
      "+918778445125",
      expect.anything(),
    );
    expect(authMock.linkWithPhoneNumber).not.toHaveBeenCalled();
    expect(authMock.updatePhoneNumber).not.toHaveBeenCalled();

    const result = await phoneVerificationService.confirmVerificationOtp(session, "123456");
    expect(result).toEqual({ success: true, phoneNumber: "+918778445125" });
    expect(authMock.signOut).toHaveBeenCalledWith(authMock.deliveryAuth);
    // Ordering user's primary Firebase Auth account remains untouched
    expect(authMock.auth.currentUser).toBe(authMock.user);
    expect(authMock.user.phoneNumber).toBe("+919811122233");
  });

  it("verifies signup mobile via OTP, rejects already-linked phone numbers, and connects Email+Password on Create Account", async () => {
    authManager.setMode("production");
    useMockProductionAuth();
    vi.spyOn(phoneVerificationService, "initInvisibleRecaptcha").mockResolvedValue({} as never);
    vi.spyOn(phoneVerificationService, "getActiveVerifier").mockReturnValue({} as never);

    // 1. Existing phone already linked to email should be rejected cleanly
    authMock.signInWithPhoneNumber.mockResolvedValueOnce({
      confirm: vi.fn(async () => ({
        user: {
          uid: "existing-uid-1",
          phoneNumber: "+919876500001",
          providerData: [{ providerId: "phone" }, { providerId: "password" }],
        },
      })),
    });
    const existingPending = await phoneVerificationService.sendSignupPhoneOtp(
      "+919876500001",
      document.createElement("div"),
    );
    await expect(
      phoneVerificationService.confirmSignupPhoneOtp(existingPending, "123456"),
    ).rejects.toThrow(/already linked to an existing account/i);
    expect(authMock.signOut).toHaveBeenCalled();

    // 2. Fresh mobile number passes OTP, then connects Email+Password on Create Account
    const freshUser = {
      uid: "new-signup-uid-2",
      phoneNumber: "+919876500002",
      providerData: [{ providerId: "phone" }],
    };
    authMock.signInWithPhoneNumber.mockResolvedValueOnce({
      confirm: vi.fn(async () => ({ user: freshUser })),
    });
    const loginSpy = vi.spyOn(authManager, "loginWithEmail").mockResolvedValue({
      uid: "new-signup-uid-2",
      email: "newuser@example.com",
      emailVerified: false,
      phoneNumber: "+919876500002",
      providerId: "firebase-email",
    });

    const pending = await phoneVerificationService.sendSignupPhoneOtp(
      "+919876500002",
      document.createElement("div"),
    );
    const verifiedSession = await phoneVerificationService.confirmSignupPhoneOtp(pending, "654321");
    expect(verifiedSession.phoneE164).toBe("+919876500002");

    const linked = await phoneVerificationService.completeSignupWithVerifiedPhoneAndEmail(
      verifiedSession,
      "NewUser@Example.com",
      "secretPass123",
    );
    expect(authMock.linkWithCredential).toHaveBeenCalledWith(
      freshUser,
      expect.objectContaining({ email: "newuser@example.com", password: "secretPass123" }),
    );
    expect(loginSpy).toHaveBeenCalledWith("newuser@example.com", "secretPass123");
    expect(linked).toEqual({
      uid: "new-signup-uid-2",
      email: "newuser@example.com",
      phoneNumber: "+919876500002",
    });
  });
});
