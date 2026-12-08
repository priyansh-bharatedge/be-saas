export const PORTAL_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes of focused portal inactivity
export const SERVER_RECENT_HEARTBEAT_GUARD_MS = 25 * 60 * 1000; // 25-minute server safety window
export const PORTAL_LAST_ACTIVITY_STORAGE_KEY = "be_portal_last_activity_at";
export const PORTAL_ACTIVITY_CHANNEL = "be_portal_activity";
export const ATTENDANCE_STATUS_UPDATED_EVENT = "attendance:status-updated";

export interface AttendanceStatusUpdatedDetail {
  status?: string;
  totalActiveSeconds?: number;
  totalStoppedMinutes?: number;
  state?: unknown;
}

/**
 * Reads the latest user interaction timestamp shared across all open BharatEdge portal tabs.
 */
export function getSharedPortalLastActivityAt(): number {
  if (typeof window === "undefined") return Date.now();
  try {
    const raw = window.localStorage.getItem(PORTAL_LAST_ACTIVITY_STORAGE_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  } catch {
    // Ignore storage access errors in restricted modes
  }
  return Date.now();
}

/**
 * Records fresh portal user activity and syncs it across open portal tabs.
 */
export function recordSharedPortalActivity(timestamp = Date.now()): number {
  if (typeof window === "undefined") return timestamp;
  try {
    const prev = getSharedPortalLastActivityAt();
    const next = Math.max(prev, timestamp);
    window.localStorage.setItem(PORTAL_LAST_ACTIVITY_STORAGE_KEY, String(next));
    if (typeof BroadcastChannel !== "undefined") {
      const bc = new BroadcastChannel(PORTAL_ACTIVITY_CHANNEL);
      bc.postMessage({ type: "activity", timestamp: next });
      bc.close();
    }
    return next;
  } catch {
    return timestamp;
  }
}

/**
 * Dispatches an in-window custom event so attendance widgets/KPI cards refresh simultaneously.
 */
export function emitAttendanceStatusUpdated(detail?: AttendanceStatusUpdatedDetail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ATTENDANCE_STATUS_UPDATED_EVENT, { detail }));
}

/**
 * Starts a background-safe periodic ticker backed by a dedicated Web Worker (via Blob URL)
 * so Chrome background tab timer throttling does not pause or drop attendance heartbeats.
 * Falls back transparently to window.setInterval if Web Workers are unavailable.
 */
export function startBackgroundSafeTicker(
  intervalMs: number,
  onTick: (nowMs: number) => void
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  let disposed = false;
  let worker: Worker | null = null;
  let workerUrl: string | null = null;
  let fallbackInterval: number | null = null;

  const safeIntervalMs = Math.max(500, Math.round(intervalMs));

  if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined") {
    try {
      const workerSource = `
        let timer = null;
        self.onmessage = function(e) {
          if (e.data && e.data.type === "start") {
            if (timer !== null) clearInterval(timer);
            const ms = Math.max(500, Number(e.data.intervalMs) || 1000);
            timer = setInterval(function() {
              self.postMessage({ type: "tick", now: Date.now() });
            }, ms);
          } else if (e.data && e.data.type === "stop") {
            if (timer !== null) clearInterval(timer);
            timer = null;
          }
        };
      `;
      const blob = new Blob([workerSource], { type: "application/javascript" });
      workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      worker.onmessage = (event) => {
        if (disposed) return;
        if (event.data?.type === "tick") {
          onTick(typeof event.data.now === "number" ? event.data.now : Date.now());
        }
      };
      worker.onerror = () => {
        // Fallback cleanly to window interval if CSP or worker runtime errors
        if (disposed) return;
        worker?.terminate();
        worker = null;
        if (fallbackInterval === null) {
          fallbackInterval = window.setInterval(() => {
            if (!disposed) onTick(Date.now());
          }, safeIntervalMs);
        }
      };
      worker.postMessage({ type: "start", intervalMs: safeIntervalMs });
    } catch {
      worker?.terminate();
      worker = null;
    }
  }

  if (!worker) {
    fallbackInterval = window.setInterval(() => {
      if (!disposed) onTick(Date.now());
    }, safeIntervalMs);
  }

  return () => {
    disposed = true;
    if (worker) {
      try {
        worker.postMessage({ type: "stop" });
      } catch {
        // Ignore
      }
      worker.terminate();
      worker = null;
    }
    if (workerUrl) {
      try {
        URL.revokeObjectURL(workerUrl);
      } catch {
        // Ignore
      }
      workerUrl = null;
    }
    if (fallbackInterval !== null) {
      window.clearInterval(fallbackInterval);
      fallbackInterval = null;
    }
  };
}
