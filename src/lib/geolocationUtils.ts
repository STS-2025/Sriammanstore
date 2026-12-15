export const LOW_ACCURACY_WARNING_THRESHOLD_METERS = 150;
export const TARGET_GPS_ACCURACY_METERS = 30;
export const DEFAULT_GPS_SETTLE_WINDOW_MS = 2500;
export const DEFAULT_GPS_TIMEOUT_MS = 20000;

export interface SettledPositionOptions {
  targetAccuracyMeters?: number;
  settleWindowMs?: number;
  timeoutMs?: number;
}

/**
 * Watches browser geolocation briefly until GPS settles within `targetAccuracyMeters`
 * (or returns the most accurate reading captured before `settleWindowMs` expires).
 * Falls back cleanly to a single `getCurrentPosition` call when `watchPosition` is absent.
 */
export function getSettledCurrentPosition(
  options: SettledPositionOptions = {},
): Promise<GeolocationPosition> {
  const targetAccuracyMeters = options.targetAccuracyMeters ?? TARGET_GPS_ACCURACY_METERS;
  const settleWindowMs = options.settleWindowMs ?? DEFAULT_GPS_SETTLE_WINDOW_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_GPS_TIMEOUT_MS;

  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.reject(new Error("This browser does not provide location access."));
  }

  const geo = navigator.geolocation;
  const geoOptions: PositionOptions = {
    enableHighAccuracy: true,
    timeout: timeoutMs,
    maximumAge: 0,
  };

  if (typeof geo.watchPosition !== "function") {
    return new Promise<GeolocationPosition>((resolve, reject) => {
      geo.getCurrentPosition(resolve, reject, geoOptions);
    });
  }

  return new Promise<GeolocationPosition>((resolve, reject) => {
    let settled = false;
    let bestPosition: GeolocationPosition | null = null;
    let lastError: GeolocationPositionError | null = null;
    let watchId: number | undefined;
    let settleTimer: number | undefined;
    let maxTimer: number | undefined;

    const cleanup = () => {
      if (watchId !== undefined && typeof geo.clearWatch === "function") {
        geo.clearWatch(watchId);
        watchId = undefined;
      }
      if (settleTimer !== undefined) {
        window.clearTimeout(settleTimer);
        settleTimer = undefined;
      }
      if (maxTimer !== undefined) {
        window.clearTimeout(maxTimer);
        maxTimer = undefined;
      }
    };

    const finishSuccess = (position: GeolocationPosition) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(position);
    };

    const finishError = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    maxTimer = window.setTimeout(() => {
      if (bestPosition) {
        finishSuccess(bestPosition);
      } else {
        finishError(lastError ?? new Error("Timed out waiting for location fix."));
      }
    }, timeoutMs);

    watchId = geo.watchPosition(
      (position) => {
        if (settled) return;
        const incomingAccuracy = Number.isFinite(position.coords.accuracy)
          ? position.coords.accuracy
          : Number.POSITIVE_INFINITY;
        const bestAccuracy = bestPosition && Number.isFinite(bestPosition.coords.accuracy)
          ? bestPosition.coords.accuracy
          : Number.POSITIVE_INFINITY;

        if (!bestPosition || incomingAccuracy <= bestAccuracy) {
          bestPosition = position;
        }

        if (incomingAccuracy <= targetAccuracyMeters) {
          finishSuccess(bestPosition);
          return;
        }

        if (settleTimer === undefined) {
          settleTimer = window.setTimeout(() => {
            if (bestPosition) {
              finishSuccess(bestPosition);
            }
          }, settleWindowMs);
        }
      },
      (error) => {
        if (settled) return;
        lastError = error;
        if (error.code === 1) {
          finishError(error);
          return;
        }
        if (bestPosition) {
          finishSuccess(bestPosition);
          return;
        }
        // Fallback once to getCurrentPosition if watchPosition fails before producing a fix.
        cleanup();
        geo.getCurrentPosition(finishSuccess, finishError, geoOptions);
      },
      geoOptions,
    );
  });
}
