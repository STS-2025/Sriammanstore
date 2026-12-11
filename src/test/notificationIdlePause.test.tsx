import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, fireEvent, screen } from "@testing-library/react";
import {
  NotificationProvider,
  NOTIFICATION_INACTIVITY_TIMEOUT_MS,
  ORDER_STATUS_POLL_INTERVAL_MS,
  notifyNotificationActivity,
  useNotifications,
} from "../context/NotificationContext";
import { notificationService } from "../services/notificationService";

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "ONCUS0000104",
      userId: "ONCUS0000104",
      customerId: "ONCUS0000104",
      name: "Test Customer",
      phone: "+919876543210",
      email: "test@example.com",
      isVIP: false,
      referralCode: "REF104",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  }),
}));

function ConsumerProbe() {
  const { unreadCount } = useNotifications();
  return (
    <div>
      <span data-testid="unread-count">{unreadCount}</span>
      <button type="button">Action</button>
    </div>
  );
}

describe("NotificationContext idle & page-navigation gating", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T10:00:00.000Z"));
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("stops refreshing automatically when user stays idle without moving, clicking, or changing pages", async () => {
    const reconcileSpy = vi
      .spyOn(notificationService, "reconcileOrderStatuses")
      .mockResolvedValue([]);
    const getNotifsSpy = vi
      .spyOn(notificationService, "getNotifications")
      .mockResolvedValue([]);

    render(
      <NotificationProvider>
        <ConsumerProbe />
      </NotificationProvider>,
    );

    // Flush initial mount fetch (t = 0)
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(reconcileSpy).toHaveBeenCalledTimes(1);
    expect(getNotifsSpy).toHaveBeenCalledTimes(1);

    // Advance past the full inactivity timeout (30s)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOTIFICATION_INACTIVITY_TIMEOUT_MS + 100);
    });
    const callsAtIdleStop = getNotifsSpy.mock.calls.length;

    // Advance several more minutes with ZERO movement, clicks, or navigation -> ZERO extra refreshes
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180_000);
    });

    expect(reconcileSpy).toHaveBeenCalledTimes(callsAtIdleStop);
    expect(getNotifsSpy).toHaveBeenCalledTimes(callsAtIdleStop);
  });

  it("resumes refreshing on pointer move, button click, or page navigation, then stops again when idle", async () => {
    const reconcileSpy = vi
      .spyOn(notificationService, "reconcileOrderStatuses")
      .mockResolvedValue([]);
    const getNotifsSpy = vi
      .spyOn(notificationService, "getNotifications")
      .mockResolvedValue([]);

    render(
      <NotificationProvider>
        <ConsumerProbe />
      </NotificationProvider>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Become idle
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOTIFICATION_INACTIVITY_TIMEOUT_MS + 1_000);
    });
    const countAfterIdle1 = getNotifsSpy.mock.calls.length;

    // 1. User moves around (mousemove) -> wakes up & fetches once
    await act(async () => {
      window.dispatchEvent(new Event("mousemove"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(getNotifsSpy).toHaveBeenCalledTimes(countAfterIdle1 + 1);

    // Rapid repeated mouse movements inside cooldown should NOT spam refreshes
    await act(async () => {
      window.dispatchEvent(new Event("mousemove"));
      window.dispatchEvent(new Event("scroll"));
      await Promise.resolve();
    });
    expect(getNotifsSpy).toHaveBeenCalledTimes(countAfterIdle1 + 1);

    // Go idle again -> stops completely
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOTIFICATION_INACTIVITY_TIMEOUT_MS + 60_000);
    });
    const countAfterIdle2 = getNotifsSpy.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(getNotifsSpy).toHaveBeenCalledTimes(countAfterIdle2);

    // 2. User clicks a button -> wakes up & fetches once
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Action" }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(getNotifsSpy).toHaveBeenCalledTimes(countAfterIdle2 + 1);

    // Go idle again
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOTIFICATION_INACTIVITY_TIMEOUT_MS + 60_000);
    });
    const countAfterIdle3 = getNotifsSpy.mock.calls.length;

    // 3. User goes to another page (router navigation notification) -> wakes up & fetches once
    await act(async () => {
      notifyNotificationActivity({ isRouteChange: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(getNotifsSpy).toHaveBeenCalledTimes(countAfterIdle3 + 1);

    // Advance one active poll step (< inactivity timeout) -> still polling while recently active
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ORDER_STATUS_POLL_INTERVAL_MS);
    });
    expect(reconcileSpy.mock.calls.length).toBeGreaterThanOrEqual(countAfterIdle3 + 2);
  });

  it("stops polling immediately when page becomes hidden", async () => {
    const getNotifsSpy = vi
      .spyOn(notificationService, "getNotifications")
      .mockResolvedValue([]);
    vi.spyOn(notificationService, "reconcileOrderStatuses").mockResolvedValue([]);

    render(
      <NotificationProvider>
        <ConsumerProbe />
      </NotificationProvider>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const countBeforeHide = getNotifsSpy.mock.calls.length;

    await act(async () => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(120_000);
    });

    expect(getNotifsSpy).toHaveBeenCalledTimes(countBeforeHide);
  });
});
