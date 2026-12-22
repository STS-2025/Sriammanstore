import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { PageLoadingScreen } from "../components/layout/PageLoadingScreen";
import { Route as __HelpPageRoute } from "../routes/help";
const HelpPage = (__HelpPageRoute as any).options?.component ?? (__HelpPageRoute as any).component;
import { Route as __ProfilePageRoute } from "../routes/profile";
const ProfilePage = (__ProfilePageRoute as any).options?.component ?? (__ProfilePageRoute as any).component;
import { Route as __AccountSettingsPageRoute } from "../routes/settings";
const AccountSettingsPage = (__AccountSettingsPageRoute as any).options?.component ?? (__AccountSettingsPageRoute as any).component;
import { Route as __LoginPageRoute } from "../routes/login";
const LoginPage = (__LoginPageRoute as any).options?.component ?? (__LoginPageRoute as any).component;
import { Route as __SignUpPageRoute } from "../routes/sign-up";
const SignUpPage = (__SignUpPageRoute as any).options?.component ?? (__SignUpPageRoute as any).component;
import { Route as __ResetPasswordPageRoute } from "../routes/reset-password";
const ResetPasswordPage = (__ResetPasswordPageRoute as any).options?.component ?? (__ResetPasswordPageRoute as any).component;

const mockAuthState = {
  user: null as any,
  firebaseUser: null as any,
  identityNotice: null as any,
  identityResolution: null as any,
  sessionType: null as any,
  authMode: "emulator" as const,
  setAuthMode: vi.fn(),
  authStatus: { mode: "emulator", isProduction: false, isEmulator: true, isMock: false, projectId: "demo" },
  isLoading: true,
  isResolvingIdentity: false,
  login: vi.fn(),
  loginWithEmail: vi.fn(),
  completeEmailLinkSignIn: vi.fn(),
  resolveFirebaseSession: vi.fn(),
  logout: vi.fn(),
  updateProfile: vi.fn(),
};

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => opts,
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
  Link: ({ children, to, ...props }: any) => (
    <a href={typeof to === "string" ? to : "/"} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => mockAuthState,
  describeIdentityResolutionState: () => null,
}));

vi.mock("../context/LanguageContext", () => ({
  useLanguage: () => ({ language: "en", t: (en: string) => en }),
}));

vi.mock("../components/layout/StoreHeader", () => ({
  StoreHeader: () => <header data-testid="mock-header" />,
}));

vi.mock("../components/layout/StoreFooter", () => ({
  StoreFooter: () => <footer data-testid="mock-footer" />,
}));

vi.mock("../components/layout/BottomNav", () => ({
  BottomNav: () => <nav data-testid="mock-bottom-nav" />,
}));

describe("Page loading screens across routes", () => {
  beforeEach(() => {
    mockAuthState.user = null;
    mockAuthState.isLoading = true;
    mockAuthState.isResolvingIdentity = false;
  });

  it("renders chrome-free PageLoadingScreen safely during SSR outside AuthProvider", () => {
    const html = renderToString(<PageLoadingScreen label="Loading page…" withChrome={false} />);
    expect(html).toContain("Loading page…");
  });

  it("shows loading screen on HelpPage while auth/records resolve", () => {
    render(<HelpPage />);
    expect(screen.getByTestId("page-loading-screen")).toBeInTheDocument();
    expect(screen.getByText("Loading support center…")).toBeInTheDocument();
  });

  it("shows loading screen on ProfilePage while profile auth loads", () => {
    render(<ProfilePage />);
    expect(screen.getByTestId("page-loading-screen")).toBeInTheDocument();
    expect(screen.getByText("Loading profile…")).toBeInTheDocument();
  });

  it("shows loading screen on AccountSettingsPage while settings auth loads", () => {
    render(<AccountSettingsPage />);
    expect(screen.getByTestId("page-loading-screen")).toBeInTheDocument();
    expect(screen.getByText("Loading account settings…")).toBeInTheDocument();
  });

  it("shows loading screen on SignUpPage while auth initializes", () => {
    render(<SignUpPage />);
    expect(screen.getByTestId("page-loading-screen")).toBeInTheDocument();
    expect(screen.getByText("Preparing registration…")).toBeInTheDocument();
  });

  it("shows loading screen on ResetPasswordPage while auth initializes", () => {
    render(<ResetPasswordPage />);
    expect(screen.getByTestId("page-loading-screen")).toBeInTheDocument();
    expect(screen.getByText("Loading password reset…")).toBeInTheDocument();
  });

  it("shows loading screen on LoginPage when resolving Firebase identity", () => {
    mockAuthState.isLoading = false;
    mockAuthState.isResolvingIdentity = true;
    render(<LoginPage />);
    expect(screen.getByTestId("page-loading-screen")).toBeInTheDocument();
    expect(screen.getByText("Checking your account…")).toBeInTheDocument();
  });
});
