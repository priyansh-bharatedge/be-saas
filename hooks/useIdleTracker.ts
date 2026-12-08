"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  PORTAL_ACTIVITY_CHANNEL,
  PORTAL_IDLE_TIMEOUT_MS,
  PORTAL_LAST_ACTIVITY_STORAGE_KEY,
  getSharedPortalLastActivityAt,
  recordSharedPortalActivity,
  startBackgroundSafeTicker,
} from "@/lib/hrms/portal-activity";

export interface UseIdleTrackerOptions {
  /**
   * Current tracker status: "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "MEETING_MODE" | "ON_BREAK"
   */
  status: "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "MEETING_MODE" | "ON_BREAK";
  /**
   * Portal-wide inactivity threshold in milliseconds (default: 20 minutes)
   */
  idleTimeoutMs?: number;
  /**
   * Callback fired when inactivity exceeds threshold across all portal tabs while ACTIVE
   */
  onIdle: () => void | Promise<void>;
  /**
   * Callback fired when user activity resumes while in IDLE state (Auto-Resume)
   */
  onAutoResume: () => void | Promise<void>;
  /**
   * Optional explicit simulation callback (bypasses server recent-heartbeat guard)
   */
  onSimulateIdle?: () => void | Promise<void>;
}

export function useIdleTracker({
  status,
  idleTimeoutMs = PORTAL_IDLE_TIMEOUT_MS, // 20 minutes
  onIdle,
  onAutoResume,
  onSimulateIdle,
}: UseIdleTrackerOptions) {
  const lastActivityRef = useRef<number>(Date.now());
  const idleDispatchedRef = useRef<boolean>(false);
  const [secondsUntilIdle, setSecondsUntilIdle] = useState<number>(
    Math.round(idleTimeoutMs / 1000)
  );
  const [isIdleState, setIsIdleState] = useState<boolean>(status === "IDLE");

  const onIdleRef = useRef(onIdle);
  onIdleRef.current = onIdle;

  const onAutoResumeRef = useRef(onAutoResume);
  onAutoResumeRef.current = onAutoResume;

  const onSimulateIdleRef = useRef(onSimulateIdle);
  onSimulateIdleRef.current = onSimulateIdle;

  const statusRef = useRef(status);
  statusRef.current = status;

  const handleActivity = useCallback(() => {
    const now = recordSharedPortalActivity(Date.now());
    lastActivityRef.current = now;
    idleDispatchedRef.current = false;

    if (statusRef.current === "IDLE") {
      setIsIdleState(false);
      onAutoResumeRef.current();
    }
  }, []);

  useEffect(() => {
    if (status === "CLOCKED_OUT" || status === "MEETING_MODE" || status === "ON_BREAK") {
      setSecondsUntilIdle(Math.round(idleTimeoutMs / 1000));
      idleDispatchedRef.current = false;
      return;
    }

    const now = Date.now();
    if (status === "ACTIVE") {
      const synced = recordSharedPortalActivity(now);
      lastActivityRef.current = synced;
      idleDispatchedRef.current = false;
    } else {
      lastActivityRef.current = getSharedPortalLastActivityAt();
    }
    setIsIdleState(status === "IDLE");

    const events: (keyof WindowEventMap)[] = [
      "mousemove",
      "keydown",
      "scroll",
      "click",
      "touchstart",
      "pointerdown",
      "focus",
    ];

    let lastHandled = 0;
    const throttledListener = () => {
      const t = Date.now();
      if (t - lastHandled > 300) {
        lastHandled = t;
        handleActivity();
      }
    };

    // Only treat visibilitychange === "visible" as active return; never mark hidden or external app work as idle
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        handleActivity();
      }
    };

    const onWindowBlur = () => {
      // Refresh activity timestamp when switching to external desktop apps (IDE/terminal/calls)
      const synced = recordSharedPortalActivity(Date.now());
      lastActivityRef.current = synced;
      idleDispatchedRef.current = false;
    };

    const onStorageSync = (e: StorageEvent) => {
      if (e.key === PORTAL_LAST_ACTIVITY_STORAGE_KEY && e.newValue) {
        const ts = Number(e.newValue);
        if (Number.isFinite(ts) && ts > lastActivityRef.current) {
          lastActivityRef.current = ts;
          idleDispatchedRef.current = false;
          if (statusRef.current === "IDLE") {
            setIsIdleState(false);
            onAutoResumeRef.current();
          }
        }
      }
    };

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(PORTAL_ACTIVITY_CHANNEL);
        channel.onmessage = (event) => {
          const ts = Number(event.data?.timestamp);
          if (Number.isFinite(ts) && ts > lastActivityRef.current) {
            lastActivityRef.current = ts;
            idleDispatchedRef.current = false;
            if (statusRef.current === "IDLE") {
              setIsIdleState(false);
              onAutoResumeRef.current();
            }
          }
        };
      } catch {
        channel = null;
      }
    }

    events.forEach((evt) => {
      window.addEventListener(evt, throttledListener, { passive: true });
    });
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("storage", onStorageSync);
    window.addEventListener("blur", onWindowBlur);

    // Web Worker-backed ticker avoids Chrome background tab timer throttling
    const stopTicker = startBackgroundSafeTicker(1000, (tickNowMs) => {
      if (statusRef.current !== "ACTIVE") {
        return;
      }

      const isTabVisible = document.visibilityState === "visible";
      const isWindowFocused =
        typeof document.hasFocus === "function" ? document.hasFocus() : true;

      // External app / background tab guard: keep session continuously active while working outside portal tab
      if (!isTabVisible || !isWindowFocused) {
        const refreshed = recordSharedPortalActivity(tickNowMs);
        lastActivityRef.current = refreshed;
        idleDispatchedRef.current = false;
        setSecondsUntilIdle(Math.round(idleTimeoutMs / 1000));
        return;
      }

      const sharedLatest = Math.max(lastActivityRef.current, getSharedPortalLastActivityAt());
      lastActivityRef.current = sharedLatest;

      const elapsedMs = tickNowMs - sharedLatest;
      const remainingSec = Math.max(0, Math.ceil((idleTimeoutMs - elapsedMs) / 1000));
      setSecondsUntilIdle(remainingSec);

      if (elapsedMs >= idleTimeoutMs && !idleDispatchedRef.current) {
        idleDispatchedRef.current = true;
        setIsIdleState(true);
        onIdleRef.current();
      }
    });

    return () => {
      events.forEach((evt) => {
        window.removeEventListener(evt, throttledListener);
      });
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("storage", onStorageSync);
      window.removeEventListener("blur", onWindowBlur);
      channel?.close();
      stopTicker();
    };
  }, [status, idleTimeoutMs, handleActivity]);

  const simulateIdle = useCallback(() => {
    if (statusRef.current === "ACTIVE") {
      idleDispatchedRef.current = true;
      setIsIdleState(true);
      if (onSimulateIdleRef.current) {
        onSimulateIdleRef.current();
      } else {
        onIdleRef.current();
      }
    }
  }, []);

  return {
    isIdle: isIdleState || status === "IDLE",
    secondsUntilIdle,
    simulateIdle,
  };
}
