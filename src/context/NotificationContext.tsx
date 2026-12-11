import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import {
  notificationService,
  type NotificationPreferences,
} from "../services/notificationService";
import { useAuth } from "./AuthContext";
import type { NotificationItem } from "../types";

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  isLoading: boolean;
  error: string | null;
  preferences: NotificationPreferences;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  updatePreferences: (prefs: Partial<NotificationPreferences>) => void;
  refreshNotifications: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(
  undefined
);

export const ORDER_STATUS_POLL_INTERVAL_MS = 10_000;
export const NOTIFICATION_INACTIVITY_TIMEOUT_MS = 30_000;
export const NOTIFICATION_ACTIVITY_EVENT = "sriman:notification-activity";
const ACTIVITY_THROTTLE_MS = 1_000;

export function notifyNotificationActivity(options?: { isRouteChange?: boolean }): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(NOTIFICATION_ACTIVITY_EVENT, {
      detail: { isRouteChange: Boolean(options?.isRouteChange) },
    }),
  );
}

export function NotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const customerId = (user?.userId || user?.id || "").trim();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences>(
    notificationService.getPreferences(customerId || "SASS0000104")
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const activeCustomerRef = useRef<string>(customerId);
  activeCustomerRef.current = customerId;
  const legacySassId = user?.legacySassId;
  const lastRefreshAtRef = useRef<number>(0);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);

  const loadCustomerNotifications = useCallback(
    async (reconcileOrders = true) => {
      if (!customerId) {
        setNotifications([]);
        setError(null);
        setIsLoading(false);
        return;
      }

      if (inFlightRefreshRef.current) {
        return inFlightRefreshRef.current;
      }

      const task = (async () => {
        lastRefreshAtRef.current = Date.now();
        try {
          if (reconcileOrders) {
            await notificationService
              .reconcileOrderStatuses(customerId)
              .catch((reconcileErr) => {
                console.error(
                  "Order status reconciliation warning:",
                  reconcileErr
                );
              });
          }

          const list = await notificationService.getNotifications(
            customerId,
            legacySassId
          );
          // Guard against stale response if customer switched or logged out mid-flight
          if (activeCustomerRef.current !== customerId) {
            return;
          }
          lastRefreshAtRef.current = Date.now();
          setNotifications(list || []);
          setError(null);
        } catch (err: any) {
          console.error("Failed to load notifications:", err);
          if (activeCustomerRef.current === customerId) {
            setError(
              err?.message || "Unable to load notifications from the server."
            );
          }
        } finally {
          inFlightRefreshRef.current = null;
          if (activeCustomerRef.current === customerId) {
            setIsLoading(false);
          }
        }
      })();

      inFlightRefreshRef.current = task;
      return task;
    },
    [customerId, legacySassId]
  );

  const refreshNotifications = useCallback(async () => {
    await loadCustomerNotifications(true);
  }, [loadCustomerNotifications]);

  // Initial load and session switch cleanup
  useEffect(() => {
    if (!customerId) {
      setNotifications([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setPreferences(notificationService.getPreferences(customerId));
    loadCustomerNotifications(true);
  }, [customerId, loadCustomerNotifications]);

  // Subscribe to in-process notification events (order creation, status transitions, read updates)
  useEffect(() => {
    if (!customerId) return;

    const unsubscribe = notificationService.subscribe(() => {
      loadCustomerNotifications(false);
    });

    return () => {
      unsubscribe();
    };
  }, [customerId, loadCustomerNotifications]);

  // Activity- & route-aware polling: stops refreshing once the user is idle
  // (no pointer/scroll movement, no button/key clicks, and no page navigation).
  useEffect(() => {
    if (!customerId || typeof window === "undefined") return;

    let intervalId: number | null = null;
    let idleTimeoutId: number | null = null;
    let lastActivityAt = Date.now();
    let lastSignalHandledAt = 0;
    let isIdle = false;

    const isPageVisible = () =>
      typeof document === "undefined" || document.visibilityState === "visible";

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      if (idleTimeoutId !== null) {
        window.clearTimeout(idleTimeoutId);
        idleTimeoutId = null;
      }
      isIdle = true;
    };

    const scheduleIdleStop = () => {
      if (idleTimeoutId !== null) {
        window.clearTimeout(idleTimeoutId);
      }
      idleTimeoutId = window.setTimeout(() => {
        stopPolling();
      }, NOTIFICATION_INACTIVITY_TIMEOUT_MS);
    };

    const pollIfActiveAndVisible = () => {
      if (!isPageVisible()) {
        stopPolling();
        return;
      }
      if (Date.now() - lastActivityAt >= NOTIFICATION_INACTIVITY_TIMEOUT_MS) {
        stopPolling();
        return;
      }
      void loadCustomerNotifications(true);
    };

    const startPolling = () => {
      if (!isPageVisible() || intervalId !== null) return;
      isIdle = false;
      intervalId = window.setInterval(
        pollIfActiveAndVisible,
        ORDER_STATUS_POLL_INTERVAL_MS
      );
      scheduleIdleStop();
    };

    const recordUserActivity = (options?: {
      bypassThrottle?: boolean;
      refreshIfStale?: boolean;
    }) => {
      const now = Date.now();
      if (
        !options?.bypassThrottle &&
        !isIdle &&
        now - lastSignalHandledAt < ACTIVITY_THROTTLE_MS
      ) {
        return;
      }

      lastSignalHandledAt = now;
      lastActivityAt = now;
      const wasIdle = isIdle;

      if (!isPageVisible()) return;

      if (wasIdle || intervalId === null) {
        startPolling();
      } else {
        scheduleIdleStop();
      }

      if (
        (wasIdle || options?.refreshIfStale) &&
        now - lastRefreshAtRef.current >= ORDER_STATUS_POLL_INTERVAL_MS
      ) {
        void loadCustomerNotifications(true);
      }
    };

    const handleMoveOrScrollActivity = () => {
      recordUserActivity();
    };

    const handleClickOrKeyActivity = () => {
      recordUserActivity({ bypassThrottle: true });
    };

    const handleNavigationActivity = () => {
      recordUserActivity({ bypassThrottle: true, refreshIfStale: true });
    };

    const handleCustomActivity = (event: Event) => {
      const detail = (event as CustomEvent<{ isRouteChange?: boolean }>).detail;
      recordUserActivity({
        bypassThrottle: true,
        refreshIfStale: Boolean(detail?.isRouteChange),
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        recordUserActivity({ bypassThrottle: true, refreshIfStale: true });
      } else {
        stopPolling();
      }
    };

    // Start polling & idle timeout only if page is visible at mount
    if (isPageVisible()) {
      startPolling();
    } else {
      isIdle = true;
    }

    const moveEvents = [
      "mousemove",
      "pointermove",
      "touchmove",
      "scroll",
      "wheel",
    ] as const;
    const interactionEvents = [
      "click",
      "pointerdown",
      "touchstart",
      "keydown",
    ] as const;

    moveEvents.forEach((evt) =>
      window.addEventListener(evt, handleMoveOrScrollActivity, { passive: true })
    );
    interactionEvents.forEach((evt) =>
      window.addEventListener(evt, handleClickOrKeyActivity, { passive: true })
    );
    window.addEventListener("popstate", handleNavigationActivity);
    window.addEventListener("hashchange", handleNavigationActivity);
    window.addEventListener(NOTIFICATION_ACTIVITY_EVENT, handleCustomActivity);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopPolling();
      moveEvents.forEach((evt) =>
        window.removeEventListener(evt, handleMoveOrScrollActivity)
      );
      interactionEvents.forEach((evt) =>
        window.removeEventListener(evt, handleClickOrKeyActivity)
      );
      window.removeEventListener("popstate", handleNavigationActivity);
      window.removeEventListener("hashchange", handleNavigationActivity);
      window.removeEventListener(NOTIFICATION_ACTIVITY_EVENT, handleCustomActivity);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [customerId, loadCustomerNotifications]);

  const markAsRead = async (id: string) => {
    if (!customerId) return;

    // Optimistic local state update scoped to current customer
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );

    try {
      await notificationService.markAsRead(id, customerId, user?.legacySassId);
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
      await loadCustomerNotifications(false);
      throw err;
    }
  };

  const markAllAsRead = async () => {
    if (!customerId) return;

    setNotifications((prev) =>
      prev.map((n) => ({ ...n, read: true }))
    );

    try {
      await notificationService.markAllAsRead(customerId, user?.legacySassId);
    } catch (err) {
      console.error("Failed to mark all notifications as read:", err);
      await loadCustomerNotifications(false);
      throw err;
    }
  };

  const handleUpdatePreferences = (prefs: Partial<NotificationPreferences>) => {
    if (!customerId) return;
    const updated = notificationService.updatePreferences(customerId, prefs);
    setPreferences(updated);
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isLoading,
        error,
        preferences,
        markAsRead,
        markAllAsRead,
        updatePreferences: handleUpdatePreferences,
        refreshNotifications,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error(
      "useNotifications must be used within a NotificationProvider"
    );
  }
  return context;
}
