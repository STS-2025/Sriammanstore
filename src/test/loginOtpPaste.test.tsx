import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
  Link: ({ children, to, className, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("../components/layout/StoreHeader", () => ({
  StoreHeader: () => <header data-testid="mock-header" />,
}));

vi.mock("../components/layout/BottomNav", () => ({
  BottomNav: () => <nav data-testid="mock-bottom-nav" />,
}));

vi.mock("../components/layout/StoreFooter", () => ({
  StoreFooter: () => <footer data-testid="mock-footer" />,
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    sessionType: "guest",
    authMode: "mock",
    setAuthMode: vi.fn(),
    authStatus: "unauthenticated",
    firebaseUser: null,
    identityResolution: null,
    identityNotice: null,
    isResolvingIdentity: false,
    login: vi.fn(),
    loginWithEmail: vi.fn(),
    completeEmailLinkSignIn: vi.fn(),
    resolveFirebaseSession: vi.fn(),
    logout: vi.fn(),
  }),
  describeIdentityResolutionState: () => ({ kind: "idle", label: "", tone: "info" }),
}));

vi.mock("../services/authService", () => ({
  authService: {
    requestOtp: vi.fn().mockResolvedValue({ success: true, message: "OTP sent" }),
    verifyOtp: vi.fn(),
  },
  NO_PHONE_ACCOUNT_MESSAGE: "No account found",
}));

import { Route as __LoginPageRoute, extractOtpDigits } from "../routes/login";
const LoginPage = (__LoginPageRoute as any).options?.component ?? (__LoginPageRoute as any).component;

async function renderOtpBoxes() {
  render(<LoginPage />);
  fireEvent.change(screen.getByPlaceholderText("Enter your phone number"), {
    target: { value: "9876543210" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Get OTP Passcode" }));
  await screen.findByLabelText("OTP Digit 1");
  return [1, 2, 3, 4, 5, 6].map(
    (n) => screen.getByLabelText(`OTP Digit ${n}`) as HTMLInputElement
  );
}

describe("LoginPage OTP copy/paste and autofill handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("extracts 6-digit OTP cleanly from raw SMS messages and grouped codes", () => {
    expect(extractOtpDigits("123456")).toBe("123456");
    expect(extractOtpDigits("Your Sri Amman Store OTP is 482910. Valid for 10 mins.")).toBe("482910");
    expect(extractOtpDigits("[#] Valid for 10 min. Code: 654321")).toBe("654321");
    expect(extractOtpDigits("482 910")).toBe("482910");
    expect(extractOtpDigits("482-910")).toBe("482910");
  });

  it("fills all 6 OTP boxes on clipboard paste regardless of which box is focused", async () => {
    const boxes = await renderOtpBoxes();

    // Pasting into the first box populates all 6 boxes
    fireEvent.paste(boxes[0]!, {
      clipboardData: {
        getData: (type: string) => (type === "text/plain" || type === "text" ? "123456" : ""),
      },
    });
    expect(boxes.map((b) => b.value)).toEqual(["1", "2", "3", "4", "5", "6"]);

    // Pasting full SMS text into the 3rd box extracts the 6-digit OTP across all 6 boxes
    fireEvent.paste(boxes[2]!, {
      clipboardData: {
        getData: (type: string) =>
          type === "text/plain" ? "10 min validity. Use code 654321 to verify" : "",
      },
    });
    expect(boxes.map((b) => b.value)).toEqual(["6", "5", "4", "3", "2", "1"]);
  });

  it("fills all 6 boxes on mobile keyboard autofill / change without firing paste (no maxLength={1} truncation)", async () => {
    const boxes = await renderOtpBoxes();

    // Simulate OS/mobile autofill writing all 6 digits directly to input 0
    fireEvent.change(boxes[0]!, { target: { value: "482910" } });
    expect(boxes.map((b) => b.value)).toEqual(["4", "8", "2", "9", "1", "0"]);

    // Simulate mobile paste/autofill when box 0 already holds an existing digit ("4" + "908172")
    fireEvent.change(boxes[0]!, { target: { value: "4908172" } });
    expect(boxes.map((b) => b.value)).toEqual(["9", "0", "8", "1", "7", "2"]);
  });

  it("replaces only the focused box when a single digit is appended on a virtual keyboard", async () => {
    const boxes = await renderOtpBoxes();

    fireEvent.change(boxes[0]!, { target: { value: "9" } });
    expect(boxes.map((b) => b.value)).toEqual(["9", "", "", "", "", ""]);

    // Simulate mobile keyboard where keyDown reports Unidentified and appends "2" next to "9"
    fireEvent.change(boxes[0]!, { target: { value: "92" } });
    expect(boxes.map((b) => b.value)).toEqual(["2", "", "", "", "", ""]);
  });
});
