export const PORTAL_IDLE_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutes of zero portal activity
export const SERVER_RECENT_HEARTBEAT_GUARD_MS = 15 * 60 * 1000; // 15-minute server safety window
export const PORTAL_LAST_ACTIVITY_STORAGE_KEY = "be_portal_last_activity_at";
export const PORTAL_ACTIVITY_CHANNEL = "be_portal_activity";
export const ATTENDANCE_STATUS_UPDATED_EVENT = "attendance:status-updated";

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
 * Dispatches an in-window custom event so attendance widgets/tables refresh after heartbeat transitions.
 */
export function emitAttendanceStatusUpdated(detail?: { status?: string }) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ATTENDANCE_STATUS_UPDATED_EVENT, { detail }));
}
