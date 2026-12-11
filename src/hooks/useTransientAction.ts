import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Tracks a temporary boolean confirmation state (e.g., "Copied ✓", "Added ✓")
 * and automatically resets it after `durationMs`, cleaning up pending timers on unmount.
 */
export function useTransientFlag(durationMs = 1500): [boolean, () => void] {
  const [active, setActive] = useState(false);
  const timerRef = useRef<number | null>(null);

  const trigger = useCallback(() => {
    setActive(false);
    if (timerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (typeof window === "undefined") {
      setActive(true);
      return;
    }

    // Re-trigger on next animation frame so CSS keyframe classes restart cleanly
    window.requestAnimationFrame(() => {
      setActive(true);
    });

    timerRef.current = window.setTimeout(() => {
      setActive(false);
      timerRef.current = null;
    }, durationMs);
  }, [durationMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return [active, trigger];
}

/**
 * Tracks a temporary keyed value (e.g., highlighted address ID or recently rated order ID)
 * and clears it automatically after `durationMs`.
 */
export function useTransientValue<T>(
  durationMs = 1500,
): [T | null, (value: T) => void] {
  const [value, setValue] = useState<T | null>(null);
  const timerRef = useRef<number | null>(null);

  const trigger = useCallback(
    (nextValue: T) => {
      if (timerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      setValue(nextValue);

      if (typeof window !== "undefined") {
        timerRef.current = window.setTimeout(() => {
          setValue(null);
          timerRef.current = null;
        }, durationMs);
      }
    },
    [durationMs],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return [value, trigger];
}
