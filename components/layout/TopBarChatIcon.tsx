"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import {
  PORTAL_IDLE_TIMEOUT_MS,
  emitAttendanceStatusUpdated,
  getSharedPortalLastActivityAt,
  recordSharedPortalActivity,
  startBackgroundSafeTicker,
} from "@/lib/hrms/portal-activity";

const ACTIVE_HEARTBEAT_THROTTLE_MS = 15_000;

export function TopBarChatIcon() {
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const lastActivePingSentAtRef = useRef<number>(0);
  const idleNotifiedForActivityTsRef = useRef<number>(0);

  const fetchUnread = useCallback(async () => {
    try {
      const res = await fetch("/api/chat/unread");
      const data = await res.json();
      if (data.success && typeof data.unreadCount === "number") {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // Ignore network errors in polling
    }
  }, []);

  // Send presence & attendance activity heartbeat across all portal pages
  const pingPresence = useCallback(
    async (
      status: "online" | "offline" | "idle_timeout" = "online",
      options?: { activeInteraction?: boolean; lastInteractionAtMs?: number }
    ) => {
      try {
        if (status === "offline" && typeof navigator !== "undefined" && navigator.sendBeacon) {
          navigator.sendBeacon("/api/chat/presence", JSON.stringify({ status: "offline" }));
          return;
        }

        const res = await fetch("/api/chat/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status,
            activeInteraction: options?.activeInteraction ?? false,
            lastInteractionAtMs: options?.lastInteractionAtMs,
          }),
          keepalive: status === "offline",
        });

        const json = await res.json().catch(() => null);
        if (json?.statusChanged) {
          emitAttendanceStatusUpdated({ status: json.trackerStatus });
        }
      } catch {
        // Ignore presence ping errors
      }
    },
    []
  );

  useEffect(() => {
    // 1. Initial unread check & initial active portal heartbeat
    const initialTs = recordSharedPortalActivity(Date.now());
    lastActivePingSentAtRef.current = initialTs;
    fetchUnread();
    pingPresence("online", { activeInteraction: true, lastInteractionAtMs: initialTs });

    // 2. Poll unread messages every 8 seconds
    const unreadInterval = setInterval(fetchUnread, 8000);

    // 3. Background-safe Web Worker heartbeat every 25s; suppresses idle while working in external apps or other tabs
    const stopPresenceTicker = startBackgroundSafeTicker(25000, (tickNowMs) => {
      const isTabVisible = document.visibilityState === "visible";
      const isWindowFocused =
        typeof document.hasFocus === "function" ? document.hasFocus() : true;

      if (!isTabVisible || !isWindowFocused) {
        const refreshedTs = recordSharedPortalActivity(tickNowMs);
        idleNotifiedForActivityTsRef.current = 0;
        lastActivePingSentAtRef.current = refreshedTs;
        pingPresence("online", {
          activeInteraction: false,
          lastInteractionAtMs: refreshedTs,
        });
        return;
      }

      const lastActivityTs = getSharedPortalLastActivityAt();
      const idleElapsedMs = tickNowMs - lastActivityTs;

      if (idleElapsedMs >= PORTAL_IDLE_TIMEOUT_MS) {
        if (idleNotifiedForActivityTsRef.current !== lastActivityTs) {
          idleNotifiedForActivityTsRef.current = lastActivityTs;
          pingPresence("idle_timeout", { lastInteractionAtMs: lastActivityTs });
        }
        return;
      }

      pingPresence("online", {
        activeInteraction: false,
        lastInteractionAtMs: lastActivityTs,
      });
    });

    // 4. Send an immediate active heartbeat whenever the user clicks, types, scrolls, moves, or focuses
    const handlePortalInteraction = (forceImmediate = false) => {
      const now = recordSharedPortalActivity(Date.now());
      idleNotifiedForActivityTsRef.current = 0;

      if (
        forceImmediate ||
        now - lastActivePingSentAtRef.current >= ACTIVE_HEARTBEAT_THROTTLE_MS
      ) {
        lastActivePingSentAtRef.current = now;
        pingPresence("online", { activeInteraction: true, lastInteractionAtMs: now });
      }
    };

    const onPassiveInteraction = () => handlePortalInteraction(false);

    const onFocus = () => {
      fetchUnread();
      handlePortalInteraction(true);
    };

    // Never trigger IDLE on hidden tab switches; immediately resume/heartbeat when returning visible
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchUnread();
        handlePortalInteraction(true);
      }
    };

    const interactionEvents: (keyof WindowEventMap)[] = [
      "click",
      "keydown",
      "scroll",
      "mousemove",
      "touchstart",
      "pointerdown",
    ];
    interactionEvents.forEach((evt) => {
      window.addEventListener(evt, onPassiveInteraction, { passive: true });
    });
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    // 5. On tab close / navigate away
    const onBeforeUnload = () => {
      pingPresence("offline");
    };
    window.addEventListener("beforeunload", onBeforeUnload);

    // 6. Custom immediate update event from ChatClient
    const onChatUpdate = (e: CustomEvent<{ unreadCount?: number }>) => {
      if (typeof e.detail?.unreadCount === "number") {
        setUnreadCount(e.detail.unreadCount);
      } else {
        fetchUnread();
      }
    };
    window.addEventListener(
      "chat:unread-updated" as unknown as keyof WindowEventMap,
      onChatUpdate as EventListener
    );

    return () => {
      clearInterval(unreadInterval);
      stopPresenceTicker();
      interactionEvents.forEach((evt) => {
        window.removeEventListener(evt, onPassiveInteraction);
      });
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener(
        "chat:unread-updated" as unknown as keyof WindowEventMap,
        onChatUpdate as EventListener
      );
    };
  }, [fetchUnread, pingPresence]);

  return (
    <Link
      href="/chat"
      aria-label="Team Chat"
      className="relative flex items-center justify-center w-9 h-9 rounded-full bg-white/75 border border-white/60 text-slate-600 hover:text-slate-900 hover:bg-white shadow-xs transition-all cursor-pointer"
      title="Team Chat"
    >
      <MessageSquare className="h-4 w-4" />
      {unreadCount > 0 && (
        <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#F0944D] px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-white">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </Link>
  );
}

export default TopBarChatIcon;
