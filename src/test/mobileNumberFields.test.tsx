import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  extractIndianNationalDigits,
  formatStoredIndianPhone,
  sanitizeIndianPhoneInput,
} from "../services/phoneVerificationService";
import { PhoneVerificationModal } from "../components/auth/PhoneVerificationModal";
import { CustomerRegistrationForm } from "../components/auth/CustomerRegistrationForm";
import { Route as __LoginPageRoute } from "../routes/login";
const LoginPage = (__LoginPageRoute as any).options?.component ?? (__LoginPageRoute as any).component;
import { Route as __AddressesPageRoute } from "../routes/addresses";
const AddressesPage = (__AddressesPageRoute as any).options?.component ?? (__AddressesPageRoute as any).component;
import { addressService } from "../services/addressService";

const mocks = vi.hoisted(() => ({
  user: {
    id: "ONCUS0000104",
    userId: "ONCUS0000104",
    customerId: "ONCUS0000104",
    name: "Saravana Kumar",
    phone: "+918778441234",
    verifiedPhone: "+918778441234",
    phoneVerified: true,
    email: "saravana@example.com",
    smartCoins: 0,
    isVIP: false,
    referralCode: "REF104",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
}));

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router",
  );
  return {
    ...actual,
    createFileRoute: () => (opts: any) => opts,
    useNavigate: () => vi.fn(),
    useSearch: () => ({}),
    Link: ({ children, to, className, ...props }: any) => (
      <a href={typeof to === "string" ? to : "/"} className={className} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: mocks.user,
    sessionType: "guest",
    authMode: "mock",
    setAuthMode: vi.fn(),
    authStatus: "unauthenticated",
    firebaseUser: null,
    identityResolution: null,
    identityNotice: null,
    isLoading: false,
    isResolvingIdentity: false,
    login: vi.fn(),
    loginWithEmail: vi.fn(),
    completeEmailLinkSignIn: vi.fn(),
    resolveFirebaseSession: vi.fn(),
    refreshUser: vi.fn(),
    logout: vi.fn(),
  }),
  describeIdentityResolutionState: () => ({ kind: "idle", label: "", tone: "info" }),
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

vi.mock("../components/location/LazyLocationPinPicker", () => ({
  LazyLocationPinPicker: () => <div data-testid="mock-pin-picker" />,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

describe("Mobile number fields, +91 prefix lock, and 10-digit limit", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("extracts all 10 digits without cutting the first two digits from +91 numbers", () => {
    expect(extractIndianNationalDigits("+918778441234")).toBe("8778441234");
    expect(extractIndianNationalDigits("+91 87784 41234")).toBe("8778441234");
    expect(extractIndianNationalDigits("918778441234")).toBe("8778441234");
    expect(extractIndianNationalDigits("08778441234")).toBe("8778441234");
    expect(extractIndianNationalDigits("9123456789")).toBe("9123456789");

    expect(sanitizeIndianPhoneInput("+918778441234")).toBe("8778441234");
    expect(sanitizeIndianPhoneInput("98765abc4321099")).toBe("9876543210");

    expect(formatStoredIndianPhone("8778441234")).toBe("+918778441234");
    expect(formatStoredIndianPhone("+91 87784 41234")).toBe("+918778441234");
  });

  it("PhoneVerificationModal preserves all 10 digits of verified +91 numbers, locks +91, and limits to 10 digits", () => {
    render(
      <PhoneVerificationModal
        isOpen
        initialPhone="+918778441234"
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    );

    const input = screen.getByLabelText("Mobile Number") as HTMLInputElement;
    expect(input.value).toBe("8778441234");
    expect(input).toHaveAttribute("maxLength", "10");

    const prefix = screen.getByLabelText("Country code +91");
    expect(prefix.tagName).not.toBe("SELECT");
    expect(prefix).toHaveTextContent("+91");

    fireEvent.change(input, { target: { value: "9876543210123" } });
    expect(input.value).toBe("9876543210");
  });

  it("LoginPage locks +91 and limits mobile input to 10 digits", () => {
    render(<LoginPage />);

    const prefix = screen.getByLabelText("Country code +91");
    expect(prefix.tagName).not.toBe("SELECT");
    expect(prefix).toHaveTextContent("+91");

    const input = screen.getByPlaceholderText("Enter your phone number") as HTMLInputElement;
    expect(input).toHaveAttribute("maxLength", "10");

    fireEvent.change(input, { target: { value: "98400abc1234567" } });
    expect(input.value).toBe("9840012345");
  });

  it("CustomerRegistrationForm locks +91 and limits mobile input to 10 digits", () => {
    render(<CustomerRegistrationForm />);

    const prefix = screen.getByLabelText("Country code +91");
    expect(prefix.tagName).not.toBe("SELECT");
    expect(prefix).toHaveTextContent("+91");

    const input = screen.getByLabelText(/^mobile number/i) as HTMLInputElement;
    expect(input).toHaveAttribute("maxLength", "10");

    fireEvent.change(input, { target: { value: "+91 987654321099" } });
    expect(input.value).toBe("9876543210");
  });

  it("AddressesPage pre-fills 10 digits without +91, locks +91, limits to 10, and stores +91XXXXXXXXXX", async () => {
    vi.spyOn(addressService, "getAddresses").mockResolvedValue([]);
    const addSpy = vi.spyOn(addressService, "addAddress").mockResolvedValue({
      id: "addr_1",
      userId: "ONCUS0000104",
      tag: "Home",
      name: "Saravana Kumar",
      phone: "+919876543210",
      houseNo: "14/2",
      street: "Amman Kovil Street",
      city: "Gobichettipalayam",
      pincode: "638452",
      lat: 11.45,
      lng: 77.43,
      isDefault: true,
    });

    render(<AddressesPage />);

    const addBtn = await screen.findByRole("button", { name: /add new address/i });
    fireEvent.click(addBtn);

    const contactInput = await screen.findByLabelText("Contact Phone") as HTMLInputElement;
    expect(contactInput.value).toBe("8778441234");
    expect(contactInput).toHaveAttribute("maxLength", "10");

    const prefix = screen.getByLabelText("Country code +91");
    expect(prefix.tagName).not.toBe("SELECT");
    expect(prefix).toHaveTextContent("+91");

    fireEvent.change(contactInput, { target: { value: "9876543210999" } });
    expect(contactInput.value).toBe("9876543210");

    fireEvent.change(screen.getByPlaceholderText(/14\/2, Amman Kovil Street/i), {
      target: { value: "14/2" },
    });
    fireEvent.change(screen.getByLabelText("Street / Area"), {
      target: { value: "Amman Kovil Street" },
    });
    fireEvent.change(screen.getByLabelText("City"), {
      target: { value: "Gobichettipalayam" },
    });
    fireEvent.change(screen.getByLabelText("Pincode"), {
      target: { value: "638452" },
    });

    fireEvent.click(screen.getByRole("button", { name: /save location/i }));

    await waitFor(() => {
      expect(addSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          phone: "+919876543210",
        }),
      );
    });
  });
});
