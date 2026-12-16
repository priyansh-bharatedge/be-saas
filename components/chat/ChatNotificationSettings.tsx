"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, BellRing, CheckCircle2, Volume2, Eye, Monitor, Send } from "lucide-react";
import { useChatNotifications } from "./ChatNotificationProvider";

const POPOVER_WIDTH = 320;

export function ChatNotificationSettings({
  align = "right",
  compact = false,
}: {
  align?: "left" | "right";
  compact?: boolean;
}) {
  const {
    preferences,
    permissionState,
    updatePreferences,
    enableDesktopNotifications,
    sendTestNotification,
  } = useChatNotifications();

  const [open, setOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const rawLeft = align === "right" ? rect.right - POPOVER_WIDTH : rect.left;
    const clampedLeft = Math.max(
      16,
      Math.min(rawLeft, window.innerWidth - POPOVER_WIDTH - 16)
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceBelow < 320 && rect.top > 320) {
      setCoords({
        bottom: Math.max(16, window.innerHeight - rect.top + 8),
        left: clampedLeft,
      });
    } else {
      setCoords({
        top: rect.bottom + 8,
        left: clampedLeft,
      });
    }
  }, [align]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, updatePosition]);

  const handleEnableDesktop = async () => {
    setEnabling(true);
    try {
      await enableDesktopNotifications();
    } finally {
      setEnabling(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      await sendTestNotification();
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        title="Chat notification settings"
        className={`${
          compact ? "p-1.5 rounded-lg" : "h-8 w-8 rounded-xl border border-slate-200 bg-white dark:bg-slate-900 dark:border-slate-700"
        } flex items-center justify-center text-slate-500 hover:text-[#F0944D] dark:text-slate-400 dark:hover:text-[#F0944D] hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors relative cursor-pointer`}
      >
        {permissionState === "granted" ? (
          <BellRing className="w-3.5 h-3.5 text-[#3D6472] dark:text-[#ACCAD5]" />
        ) : (
          <Bell className="w-3.5 h-3.5" />
        )}
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              left: coords.left,
              ...(coords.top !== undefined ? { top: coords.top } : {}),
              ...(coords.bottom !== undefined ? { bottom: coords.bottom } : {}),
            }}
            className="w-80 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0E131F] shadow-xl p-4 z-50 text-left"
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Notification Settings
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                  permissionState === "granted"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                    : permissionState === "denied"
                    ? "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800"
                    : "bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800"
                }`}
              >
                {permissionState === "granted"
                  ? "Enabled"
                  : permissionState === "denied"
                  ? "Blocked"
                  : permissionState === "unsupported"
                  ? "Unsupported"
                  : "Not Enabled"}
              </span>
            </div>

            {permissionState === "default" && (
              <button
                type="button"
                disabled={enabling}
                onClick={handleEnableDesktop}
                className="w-full mb-3 py-2 px-3 rounded-xl bg-gradient-to-r from-[#588594] to-[#F0944D] text-white text-xs font-semibold shadow-xs hover:opacity-95 transition-opacity disabled:opacity-60 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{enabling ? "Enabling..." : "Enable Desktop Notifications"}</span>
              </button>
            )}

            {permissionState === "denied" && (
              <p className="mb-3 text-[11px] leading-snug text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60 rounded-xl p-2.5">
                Blocked in Chrome. Click the lock/tune icon in the address bar and allow Notifications for this site.
              </p>
            )}

            <div className="space-y-2.5 text-xs">
              <label className="flex items-center justify-between gap-3 cursor-pointer py-0.5">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Monitor className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Desktop / OS Alerts</span>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.desktopEnabled}
                  onChange={(e) =>
                    updatePreferences({ desktopEnabled: e.target.checked })
                  }
                  className="accent-[#F0944D] h-3.5 w-3.5 rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer py-0.5">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Bell className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>In-App Bottom-Right Popups</span>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.inAppPopupEnabled}
                  onChange={(e) =>
                    updatePreferences({ inAppPopupEnabled: e.target.checked })
                  }
                  className="accent-[#F0944D] h-3.5 w-3.5 rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer py-0.5">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Notification Sound</span>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.soundEnabled}
                  onChange={(e) =>
                    updatePreferences({ soundEnabled: e.target.checked })
                  }
                  className="accent-[#F0944D] h-3.5 w-3.5 rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer py-0.5">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Show Message Preview</span>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.showMessagePreview}
                  onChange={(e) =>
                    updatePreferences({ showMessagePreview: e.target.checked })
                  }
                  className="accent-[#F0944D] h-3.5 w-3.5 rounded cursor-pointer shrink-0"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="mt-3.5 w-full py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-[#EBF3F6] dark:bg-slate-800/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
            >
              <Send className="w-3 h-3 text-[#F0944D] shrink-0" />
              <span>{testing ? "Sending..." : "Send Test Notification"}</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
