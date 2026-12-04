import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const renderedElements = new WeakSet<HTMLElement>();

async function loadFreshPhoneVerificationService(options?: { failNextRender?: boolean }) {
  vi.resetModules();

  let failRender = Boolean(options?.failNextRender);

  class MockRecaptchaVerifier {
    public destroyed = false;
    public readonly targetEl: HTMLElement;
    public clear = vi.fn(() => {
      this.destroyed = true;
    });
    public render = vi.fn(async () => {
      if (failRender) {
        failRender = false;
        throw new Error("Simulated render failure");
      }
      if (renderedElements.has(this.targetEl)) {
        throw new Error("reCAPTCHA has already been rendered in this element");
      }
      renderedElements.add(this.targetEl);
      return 1;
    });

    constructor(_auth: unknown, container: HTMLElement | string) {
      if (typeof container === "string") {
        const el = document.getElementById(container);
        if (!el) throw new Error("Missing container");
        this.targetEl = el;
      } else {
        this.targetEl = container;
      }
    }
  }

  vi.doMock("firebase/auth", async (importOriginal) => {
    const actual = await importOriginal<typeof import("firebase/auth")>();
    return {
      ...actual,
      RecaptchaVerifier: MockRecaptchaVerifier,
    };
  });

  const authMod = await import("../services/authAdapter");
  vi.spyOn(authMod.authManager, "getMode").mockReturnValue("production");
  vi.spyOn(authMod.authManager.getProductionAdapter(), "getAuthInstance").mockReturnValue({
    auth: { currentUser: { uid: "uid-test" } } as never,
    app: {} as never,
    projectId: "sri-amman-smart-store",
  });

  return import("../services/phoneVerificationService");
}

describe("PhoneVerificationService invisible reCAPTCHA DOM lifecycle", () => {
  let hostEl: HTMLDivElement;

  beforeEach(() => {
    hostEl = document.createElement("div");
    hostEl.id = "recaptcha-phone-verification";
    document.body.appendChild(hostEl);
  });

  afterEach(() => {
    hostEl.remove();
    vi.doUnmock("firebase/auth");
    vi.restoreAllMocks();
  });

  it("mounts each invisible RecaptchaVerifier in a fresh child node so repeated retries never trigger 'already been rendered'", async () => {
    const { phoneVerificationService } = await loadFreshPhoneVerificationService();

    const first = await phoneVerificationService.initInvisibleRecaptcha(hostEl);
    expect(phoneVerificationService.getActiveVerifier()).toBe(first);
    const firstMountNode = hostEl.firstElementChild as HTMLElement | null;
    expect(firstMountNode).not.toBeNull();

    // Re-initialize on the exact same host container (retry / reopen scenario)
    const second = await phoneVerificationService.initInvisibleRecaptcha(hostEl);
    expect(second).not.toBe(first);
    expect((first as unknown as { destroyed: boolean }).destroyed).toBe(true);
    expect(phoneVerificationService.getActiveVerifier()).toBe(second);

    const secondMountNode = hostEl.firstElementChild as HTMLElement | null;
    expect(secondMountNode).not.toBeNull();
    expect(secondMountNode).not.toBe(firstMountNode);
    expect(hostEl.childElementCount).toBe(1);

    phoneVerificationService.clearRecaptcha();
    expect(phoneVerificationService.getActiveVerifier()).toBeNull();
    expect(hostEl.childElementCount).toBe(0);
  });

  it("does not keep a broken active verifier if render() rejects and allows immediate recovery on next attempt", async () => {
    const { phoneVerificationService } = await loadFreshPhoneVerificationService({
      failNextRender: true,
    });

    await expect(
      phoneVerificationService.initInvisibleRecaptcha(hostEl),
    ).rejects.toThrow(/Simulated render failure/);

    expect(phoneVerificationService.getActiveVerifier()).toBeNull();
    expect(hostEl.childElementCount).toBe(0);

    const recovered = await phoneVerificationService.initInvisibleRecaptcha(hostEl);
    expect(phoneVerificationService.getActiveVerifier()).toBe(recovered);
    expect(hostEl.childElementCount).toBe(1);
  });
});
