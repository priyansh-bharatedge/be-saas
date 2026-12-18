"use client";

import { useState, useEffect, useTransition, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Clock,
  Play,
  Square,
  Coffee,
  AlertTriangle,
  History,
  Timer,
  Zap,
  Briefcase,
  Users,
  Monitor,
  Smartphone,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  CalendarClock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import PendingAttendanceExceptionModal from "./PendingAttendanceExceptionModal";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function parseHHMMToMinutesClient(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

function formatHHMMTo12hClient(hhmm: string): string {
  const mins = parseHHMMToMinutesClient(hhmm);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function getServerAdjustedIstNowClient(
  serverNowIso: string | undefined,
  capturedAtMs: number
): { totalMinutesIST: number; label12h: string } {
  const baseMs = serverNowIso ? Date.parse(serverNowIso) : NaN;
  const effectiveMs = Number.isFinite(baseMs)
    ? baseMs + Math.max(0, Date.now() - capturedAtMs)
    : Date.now();
  const d = new Date(effectiveMs);
  const hhmm = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  const totalMinutesIST = h * 60 + m;
  return {
    totalMinutesIST,
    label12h: `${formatHHMMTo12hClient(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`)} IST`,
  };
}
import { useIdleTracker } from "@/hooks/useIdleTracker";
import {
  TodayAttendanceState,
  getTodayAttendanceAction,
  updateTrackerStatusAction,
  startMeetingModeAction,
  stopMeetingModeAction,
  breakInAction,
  breakOutAction,
} from "@/lib/actions/attendance";
import {
  calculateHaversineDistanceMeters,
  resolveBranchGeofence,
} from "@/lib/hrms/geofence";
import {
  calculateNetWorkingDuration,
  formatTrackerDuration,
} from "@/lib/hrms/attendance-duration";
import {
  ATTENDANCE_STATUS_UPDATED_EVENT,
  PORTAL_IDLE_TIMEOUT_MS,
  emitAttendanceStatusUpdated,
  getSharedPortalLastActivityAt,
  recordSharedPortalActivity,
  startBackgroundSafeTicker,
} from "@/lib/hrms/portal-activity";

interface ClockWidgetProps {
  initialData?: TodayAttendanceState | null;
  employeeId?: string;
  className?: string;
  readOnly?: boolean;
}

export default function ClockWidget({
  initialData,
  employeeId,
  className = "",
  readOnly = false,
}: ClockWidgetProps) {
  const [data, setData] = useState<TodayAttendanceState | null>(initialData || null);
  const [isPending, startTransition] = useTransition();
  const [liveActiveSeconds, setLiveActiveSeconds] = useState<number>(
    initialData ? initialData.totalActiveSeconds : 0
  );
  const [liveStoppedMinutes, setLiveStoppedMinutes] = useState<number>(
    initialData ? initialData.totalStoppedMinutes : 0
  );
  const [breakElapsedSeconds, setBreakElapsedSeconds] = useState<number>(0);
  const [showSessionLog, setShowSessionLog] = useState(false);
  const [isMobileOrTablet, setIsMobileOrTablet] = useState(false);

  // High-accuracy GPS geofence & office network IP fallback state
  const [gpsStatus, setGpsStatus] = useState<
    "LOADING" | "READY" | "OFFICE_NETWORK" | "DENIED" | "UNAVAILABLE"
  >("LOADING");
  const [gpsCoords, setGpsCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy?: number;
  } | null>(null);
  const [officeNetwork, setOfficeNetwork] = useState<{
    verified: boolean;
    branch: string;
    clientIp: string;
  } | null>(null);
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string | null>(null);
  const [remoteOverride, setRemoteOverride] = useState(false);
  const [serverSyncedAtMs, setServerSyncedAtMs] = useState<number>(() => Date.now());
  const [, setIstTickCounter] = useState(0);
  const [earlyOutModalOpen, setEarlyOutModalOpen] = useState(false);
  const [pendingExceptionCount, setPendingExceptionCount] = useState(0);
  const [exceptionModalOpen, setExceptionModalOpen] = useState(false);
  const [earlyOutWarning, setEarlyOutWarning] = useState<{
    remainingMinutes: number;
    requiredShiftEnd12h: string;
    currentIstLabel: string;
  } | null>(null);

  const checkOfficeNetworkFallback = useCallback(
    async (fallbackBranchLabel?: string) => {
      try {
        const res = await fetch("/api/hrms/attendance/verify-office-network", {
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.verified === true) {
          setOfficeNetwork({
            verified: true,
            branch: json.branch || fallbackBranchLabel || "Office",
            clientIp: json.clientIp || "",
          });
          setGpsStatus("OFFICE_NETWORK");
          setGpsErrorMsg(null);
          return true;
        }
        setOfficeNetwork(null);
        const branchLabel = json?.branch || fallbackBranchLabel || "Office";
        setGpsErrorMsg(
          `Outside ${branchLabel} office network and GPS unavailable. Enable Location Services or connect to office Wi-Fi/LAN.`
        );
        return false;
      } catch {
        setOfficeNetwork(null);
        return false;
      }
    },
    []
  );

  const attemptGetPosition = (options: PositionOptions) =>
    new Promise<
      | { ok: true; pos: GeolocationPosition }
      | { ok: false; err: GeolocationPositionError }
    >((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ ok: true, pos }),
        (err) => resolve({ ok: false, err }),
        options
      );
    });

  const requestGpsPosition = useCallback(async () => {
    const activeBranch =
      data?.branchGeofence || resolveBranchGeofence(data?.branch);

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("LOADING");
      setGpsCoords(null);
      const ipOk = await checkOfficeNetworkFallback(activeBranch.label);
      if (!ipOk) {
        setGpsStatus("UNAVAILABLE");
      }
      return null;
    }

    setGpsStatus("LOADING");
    setGpsErrorMsg(null);
    setOfficeNetwork(null);

    // Stage 1: High-accuracy GPS lookup (8s timeout, 15s cached max age)
    const highAccResult = await attemptGetPosition({
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 15000,
    });

    if (highAccResult.ok) {
      const coords = {
        latitude: highAccResult.pos.coords.latitude,
        longitude: highAccResult.pos.coords.longitude,
        accuracy: highAccResult.pos.coords.accuracy,
      };
      const dist = calculateHaversineDistanceMeters(
        coords.latitude,
        coords.longitude,
        activeBranch.latitude,
        activeBranch.longitude
      );
      setGpsCoords(coords);
      if (dist <= activeBranch.radiusMeters) {
        setGpsStatus("READY");
        setGpsErrorMsg(null);
        return { latitude: coords.latitude, longitude: coords.longitude };
      }
      // Desktop Wi-Fi/ISP geolocation may place user >100m away even inside office; verify office IP too
      const ipOk = await checkOfficeNetworkFallback(activeBranch.label);
      if (ipOk) {
        return { latitude: coords.latitude, longitude: coords.longitude };
      }
      setGpsStatus("READY");
      setGpsErrorMsg(null);
      return { latitude: coords.latitude, longitude: coords.longitude };
    }

    // Immediate office IP fallback if browser permission blocked (code === 1)
    if (highAccResult.err.code === 1) {
      setGpsCoords(null);
      const ipOk = await checkOfficeNetworkFallback(activeBranch.label);
      if (!ipOk) {
        setGpsStatus("DENIED");
      }
      return null;
    }

    // Stage 2: Automatic Wi-Fi / Network positioning fallback for office desktops (TIMEOUT code === 3 or POSITION_UNAVAILABLE code === 2)
    let finalErr = highAccResult.err;
    if (highAccResult.err.code === 2 || highAccResult.err.code === 3) {
      const fallbackResult = await attemptGetPosition({
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 30000,
      });

      if (fallbackResult.ok) {
        const coords = {
          latitude: fallbackResult.pos.coords.latitude,
          longitude: fallbackResult.pos.coords.longitude,
          accuracy: fallbackResult.pos.coords.accuracy,
        };
        const dist = calculateHaversineDistanceMeters(
          coords.latitude,
          coords.longitude,
          activeBranch.latitude,
          activeBranch.longitude
        );
        setGpsCoords(coords);
        if (dist <= activeBranch.radiusMeters) {
          setGpsStatus("READY");
          setGpsErrorMsg(null);
          return { latitude: coords.latitude, longitude: coords.longitude };
        }
        const ipOk = await checkOfficeNetworkFallback(activeBranch.label);
        if (ipOk) {
          return { latitude: coords.latitude, longitude: coords.longitude };
        }
        setGpsStatus("READY");
        setGpsErrorMsg(null);
        return { latitude: coords.latitude, longitude: coords.longitude };
      }

      finalErr = fallbackResult.err;
    }

    // Stage 3: Branch Office Public IP Fallback whenever geolocation fails
    setGpsCoords(null);
    const ipOk = await checkOfficeNetworkFallback(activeBranch.label);
    if (!ipOk) {
      setGpsStatus(finalErr.code === 1 ? "DENIED" : "UNAVAILABLE");
    }
    return null;
  }, [checkOfficeNetworkFallback, data?.branch, data?.branchGeofence]);

  useEffect(() => {
    if (!readOnly && !data?.isGeoLocationExempt) {
      requestGpsPosition();
    }
  }, [readOnly, requestGpsPosition, data?.isGeoLocationExempt]);

  // Detect mobile/tablet devices (viewport, coarse touch pointer, or mobile UA)
  useEffect(() => {
    const checkDevice = () => {
      const isSmallViewport = window.innerWidth < 1024;
      const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;
      const isMobileUA =
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet|Silk|Kindle/i.test(
          navigator.userAgent || ""
        );
      setIsMobileOrTablet(isSmallViewport || isCoarsePointer || isMobileUA);
    };

    checkDevice();
    window.addEventListener("resize", checkDevice);
    return () => window.removeEventListener("resize", checkDevice);
  }, []);

  const computeLiveDuration = useCallback((state: TodayAttendanceState | null) => {
    if (!state) {
      return { netSeconds: 0, stoppedMinutes: 0 };
    }
    const result = calculateNetWorkingDuration({
      clockInTime: state.clockInTime,
      clockOutTime: state.clockOutTime,
      currentStatus: state.currentStatus,
      sessions: state.sessions,
      breaks: state.breaks,
      totalBreakMinutes: state.totalBreakMinutes,
      storedTotalActiveHours: state.totalActiveHours,
      now: Date.now(),
    });
    return {
      netSeconds: result.netSeconds,
      stoppedMinutes: result.stoppedMinutes,
    };
  }, []);

  const computeLiveSeconds = useCallback(
    (state: TodayAttendanceState | null) => computeLiveDuration(state).netSeconds,
    [computeLiveDuration]
  );

  // Keep serverSyncedAtMs aligned whenever attendance state refreshes from server
  useEffect(() => {
    if (data?.serverNowIso) {
      setServerSyncedAtMs(Date.now());
    }
  }, [data?.serverNowIso]);

  // 15s lightweight IST ticker so Early Block unlocks cleanly at 09:20/09:50 AM IST
  useEffect(() => {
    const id = setInterval(() => {
      setIstTickCounter((n) => (n + 1) % 10000);
    }, 15000);
    return () => clearInterval(id);
  }, []);

  // Sync initialData changes
  useEffect(() => {
    if (initialData) {
      const live = computeLiveDuration(initialData);
      setData(initialData);
      setLiveActiveSeconds(live.netSeconds);
      setLiveStoppedMinutes(live.stoppedMinutes);
    }
  }, [initialData, computeLiveDuration]);

  // Fetch initial data if not provided
  useEffect(() => {
    if (!initialData) {
      startTransition(async () => {
        const res = await getTodayAttendanceAction(employeeId);
        if (res.success && res.data) {
          const live = computeLiveDuration(res.data);
          setData(res.data);
          setLiveActiveSeconds(live.netSeconds);
          setLiveStoppedMinutes(live.stoppedMinutes);
          emitAttendanceStatusUpdated({
            status: res.data.currentStatus,
            totalActiveSeconds: live.netSeconds,
            totalStoppedMinutes: live.stoppedMinutes,
            state: res.data,
          });
        }
      });
    }
  }, [employeeId, initialData, computeLiveDuration]);

  const currentStatus = data?.currentStatus || "CLOCKED_OUT";

  // Timestamp-driven Web Worker live ticker: immune to Chrome background tab throttling or app switches
  useEffect(() => {
    const initialLive = computeLiveDuration(data);
    setLiveActiveSeconds(initialLive.netSeconds);
    setLiveStoppedMinutes(initialLive.stoppedMinutes);
    if (currentStatus === "CLOCKED_OUT") {
      return;
    }

    const syncNow = () => {
      const live = computeLiveDuration(data);
      setLiveActiveSeconds(live.netSeconds);
      setLiveStoppedMinutes(live.stoppedMinutes);
    };

    const stopTicker = startBackgroundSafeTicker(1000, syncNow);
    window.addEventListener("focus", syncNow);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncNow();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stopTicker();
      window.removeEventListener("focus", syncNow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [currentStatus, data, computeLiveDuration]);

  // Sync widget state when global portal heartbeat updates attendance status or tab regains focus
  useEffect(() => {
    const refreshFromServer = async () => {
      const res = await getTodayAttendanceAction(employeeId);
      if (res.success && res.data) {
        const live = computeLiveDuration(res.data);
        setData(res.data);
        setLiveActiveSeconds(live.netSeconds);
        setLiveStoppedMinutes(live.stoppedMinutes);
        emitAttendanceStatusUpdated({
          status: res.data.currentStatus,
          totalActiveSeconds: live.netSeconds,
          totalStoppedMinutes: live.stoppedMinutes,
          state: res.data,
        });
      }
    };

    const onStatusUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ state?: unknown }>).detail;
      // Only re-fetch when an external component (like TopBarChatIcon) triggers a transition
      if (!detail?.state) {
        refreshFromServer();
      }
    };
    window.addEventListener(ATTENDANCE_STATUS_UPDATED_EVENT, onStatusUpdated);

    let lastVisibilityRefresh = Date.now();
    const onVisibilityRefresh = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastVisibilityRefresh >= 15_000
      ) {
        lastVisibilityRefresh = Date.now();
        refreshFromServer();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityRefresh);

    return () => {
      window.removeEventListener(ATTENDANCE_STATUS_UPDATED_EVENT, onStatusUpdated);
      document.removeEventListener("visibilitychange", onVisibilityRefresh);
    };
  }, [employeeId, computeLiveDuration]);

  // Real-time ticking break counter (when ON_BREAK)
  useEffect(() => {
    if (currentStatus !== "ON_BREAK" || !data?.currentBreak?.breakInAt) {
      setBreakElapsedSeconds(0);
      return;
    }

    const breakStart = new Date(data.currentBreak.breakInAt).getTime();
    const updateElapsed = () => {
      const sec = Math.max(0, Math.floor((Date.now() - breakStart) / 1000));
      setBreakElapsedSeconds(sec);
    };

    updateElapsed();
    const interval = setInterval(updateElapsed, 1000);
    return () => clearInterval(interval);
  }, [currentStatus, data?.currentBreak]);

  const applyUpdatedAttendanceState = useCallback(
    (nextState: TodayAttendanceState) => {
      const live = computeLiveDuration(nextState);
      setData(nextState);
      setLiveActiveSeconds(live.netSeconds);
      setLiveStoppedMinutes(live.stoppedMinutes);
      emitAttendanceStatusUpdated({
        status: nextState.currentStatus,
        totalActiveSeconds: live.netSeconds,
        totalStoppedMinutes: live.stoppedMinutes,
        state: nextState,
      });
    },
    [computeLiveDuration]
  );

  // Handle Idle Detection via custom hook (only after >= 30m zero focused portal activity)
  const handleIdleTransition = async () => {
    if (readOnly || !data || currentStatus !== "ACTIVE") return;

    startTransition(async () => {
      const res = await updateTrackerStatusAction(data.employeeId, "IDLE", {
        lastInteractionAtMs: getSharedPortalLastActivityAt(),
      });
      if (res.success && res.data) {
        applyUpdatedAttendanceState(res.data);
      }
    });
  };

  const handleSimulateIdle = async () => {
    if (readOnly || !data || currentStatus !== "ACTIVE") return;

    startTransition(async () => {
      const res = await updateTrackerStatusAction(data.employeeId, "IDLE", {
        force: true,
      });
      if (res.success && res.data) {
        applyUpdatedAttendanceState(res.data);
      }
    });
  };

  // Handle Auto-Resume via custom hook
  const handleAutoResume = async () => {
    if (readOnly || !data || currentStatus !== "IDLE") return;
    recordSharedPortalActivity(Date.now());

    startTransition(async () => {
      const res = await updateTrackerStatusAction(data.employeeId, "ACTIVE");
      if (res.success && res.data) {
        applyUpdatedAttendanceState(res.data);
      }
    });
  };

  // Handle Meeting Mode toggles
  const handleStartMeetingMode = () => {
    if (readOnly) return;
    startTransition(async () => {
      const res = await startMeetingModeAction(data?.employeeId || employeeId);
      if (res.success && res.data) {
        applyUpdatedAttendanceState(res.data);
      }
    });
  };

  const handleStopMeetingMode = () => {
    if (readOnly) return;
    startTransition(async () => {
      const res = await stopMeetingModeAction(data?.employeeId || employeeId);
      if (res.success && res.data) {
        applyUpdatedAttendanceState(res.data);
      }
    });
  };

  // Handle Break Mode toggles
  const handleBreakIn = () => {
    if (readOnly) return;
    startTransition(async () => {
      const res = await breakInAction(data?.employeeId || employeeId);
      if (res.success && res.data) {
        applyUpdatedAttendanceState(res.data);
      }
    });
  };

  const handleBreakOut = () => {
    if (readOnly) return;
    startTransition(async () => {
      const res = await breakOutAction(data?.employeeId || employeeId);
      if (res.success && res.data) {
        applyUpdatedAttendanceState(res.data);
      }
    });
  };

  const { simulateIdle } = useIdleTracker({
    status: readOnly ? "CLOCKED_OUT" : currentStatus,
    idleTimeoutMs: PORTAL_IDLE_TIMEOUT_MS, // 30 minutes of focused portal inactivity
    onIdle: handleIdleTransition,
    onAutoResume: handleAutoResume,
    onSimulateIdle: handleSimulateIdle,
  });

  const branchGeofence =
    data?.branchGeofence || resolveBranchGeofence(data?.branch);
  const distanceMeters = gpsCoords
    ? Number(
        calculateHaversineDistanceMeters(
          gpsCoords.latitude,
          gpsCoords.longitude,
          branchGeofence.latitude,
          branchGeofence.longitude
        ).toFixed(1)
      )
    : null;
  const isInsideGeofence =
    distanceMeters !== null && distanceMeters <= branchGeofence.radiusMeters;
  const isOfficeNetworkVerified =
    gpsStatus === "OFFICE_NETWORK" && Boolean(officeNetwork?.verified);
  const isSuperAdmin = Boolean(data?.isSuperAdmin);
  const isGeoLocationExempt = Boolean(data?.isGeoLocationExempt);
  const canPunchWithGeo =
    isGeoLocationExempt ||
    isInsideGeofence ||
    isOfficeNetworkVerified ||
    (isSuperAdmin && remoteOverride);

  const istNow = getServerAdjustedIstNowClient(
    data?.serverNowIso,
    serverSyncedAtMs
  );
  const shiftEarlyOpenMin = data?.activeShift
    ? parseHHMMToMinutesClient(data.activeShift.earlyClockInOpenIST)
    : null;
  const shiftEarlyLockMin = data?.activeShift
    ? parseHHMMToMinutesClient(data.activeShift.earlyLockStartIST)
    : null;

  // Early block strictly respects server earlyBlockState AND auto-unlocks once live IST time reaches opensAt
  const isLiveEarlyBlocked = Boolean(
    currentStatus === "CLOCKED_OUT" &&
      !data?.clockInTime &&
      data?.earlyBlockState?.isBlocked &&
      shiftEarlyOpenMin !== null &&
      shiftEarlyLockMin !== null &&
      istNow.totalMinutesIST >= shiftEarlyLockMin &&
      istNow.totalMinutesIST < shiftEarlyOpenMin
  );
  const earlyBlockMessage =
    data?.earlyBlockState?.message ||
    (data?.activeShift
      ? `Clock-in opens at ${formatHHMMTo12hClient(data.activeShift.earlyClockInOpenIST)} IST.`
      : "Clock-in is not open yet.");

  // Clock In handler (calls Desktop + 100m Geofence / Office IP / Admin Exempt enforced API endpoint)
  const handleClockIn = () => {
    if (isMobileOrTablet) {
      toast.error("Time Tracker can only be started from a Desktop or Laptop.");
      return;
    }

    if (isLiveEarlyBlocked) {
      toast.error(earlyBlockMessage);
      return;
    }

    if (!isGeoLocationExempt && (!isSuperAdmin || !remoteOverride)) {
      if (!isOfficeNetworkVerified) {
        if (gpsStatus !== "READY" || !gpsCoords) {
          toast.error(
            gpsErrorMsg ||
              `Outside ${branchGeofence.label} office network and GPS unavailable. Enable Location Services or connect to office Wi-Fi/LAN.`
          );
          return;
        }
        if (!isInsideGeofence && distanceMeters !== null) {
          toast.error(
            `Clock-in denied: You are ${Math.round(distanceMeters)}m away from the ${branchGeofence.label} office (${branchGeofence.radiusMeters}m limit).`
          );
          return;
        }
      }
    }

    startTransition(async () => {
      try {
        const punchMethod =
          isSuperAdmin && remoteOverride
            ? "SUPER_ADMIN_OVERRIDE"
            : isGeoLocationExempt
              ? "ADMIN_EXEMPT"
              : isOfficeNetworkVerified && !isInsideGeofence
                ? "OFFICE_IP"
                : "GPS";

        const freshCoords =
          punchMethod === "GPS" ? gpsCoords || (await requestGpsPosition()) : null;

        const response = await fetch("/api/hrms/attendance/clock-in", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: data?.employeeId || employeeId,
            latitude: freshCoords?.latitude ?? null,
            longitude: freshCoords?.longitude ?? null,
            punchMethod,
            remoteOverride: isSuperAdmin && remoteOverride,
          }),
        });
        const res = await response.json();
        if (response.ok && res.success && res.data) {
          recordSharedPortalActivity(Date.now());
          applyUpdatedAttendanceState(res.data);
          if (res.data.lateReason) {
            toast.warning(res.data.lateReason);
          } else {
            toast.success(
              isSuperAdmin && remoteOverride
                ? "Clocked in (Super Admin remote override)."
                : punchMethod === "ADMIN_EXEMPT"
                  ? "Clocked in via Admin/HR Location Exemption."
                  : punchMethod === "OFFICE_IP"
                    ? `Clocked in via ${officeNetwork?.branch || branchGeofence.label} Office Network.`
                    : `Clocked in within ${branchGeofence.label} geofence.`
            );
          }
        } else {
          toast.error(res.error || "Clock-in denied.");
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to clock in.");
      }
    });
  };

  const executeClockOut = () => {
    startTransition(async () => {
      try {
        const punchMethod =
          isSuperAdmin && remoteOverride
            ? "SUPER_ADMIN_OVERRIDE"
            : isGeoLocationExempt
              ? "ADMIN_EXEMPT"
              : isOfficeNetworkVerified && !isInsideGeofence
                ? "OFFICE_IP"
                : "GPS";

        const freshCoords =
          punchMethod === "GPS" ? gpsCoords || (await requestGpsPosition()) : null;

        const response = await fetch("/api/hrms/attendance/clock-out", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employeeId: data?.employeeId || employeeId,
            latitude: freshCoords?.latitude ?? null,
            longitude: freshCoords?.longitude ?? null,
            punchMethod,
            remoteOverride: isSuperAdmin && remoteOverride,
          }),
        });
        const res = await response.json();
        if (response.ok && res.success && res.data) {
          recordSharedPortalActivity(Date.now());
          applyUpdatedAttendanceState(res.data);
          setEarlyOutModalOpen(false);
          toast.success(
            isSuperAdmin && remoteOverride
              ? "Clocked out (Super Admin remote override)."
              : punchMethod === "ADMIN_EXEMPT"
                ? "Clocked out via Admin/HR Location Exemption."
                : punchMethod === "OFFICE_IP"
                  ? `Clocked out via ${officeNetwork?.branch || branchGeofence.label} Office Network.`
                  : `Clocked out within ${branchGeofence.label} geofence.`
          );
        } else {
          toast.error(res.error || "Clock-out denied.");
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to clock out.");
      }
    });
  };

  // Clock Out handler (enforces Geofence/Office IP + warns on Early Clock-Out before requiredShiftEndIST)
  const handleClockOut = () => {
    if (!isGeoLocationExempt && (!isSuperAdmin || !remoteOverride)) {
      if (!isOfficeNetworkVerified) {
        if (gpsStatus !== "READY" || !gpsCoords) {
          toast.error(
            gpsErrorMsg ||
              `Outside ${branchGeofence.label} office network and GPS unavailable. Enable Location Services or connect to office Wi-Fi/LAN.`
          );
          return;
        }
        if (!isInsideGeofence && distanceMeters !== null) {
          toast.error(
            `Clock-out denied: You are ${Math.round(distanceMeters)}m away from the ${branchGeofence.label} office (${branchGeofence.radiusMeters}m limit).`
          );
          return;
        }
      }
    }

    const reqEndMins = data?.requiredShiftEndMinutesIST ?? null;
    if (
      reqEndMins !== null &&
      istNow.totalMinutesIST < reqEndMins &&
      data?.requiredShiftEndIST
    ) {
      const remainingMinutes = reqEndMins - istNow.totalMinutesIST;
      setEarlyOutWarning({
        remainingMinutes,
        requiredShiftEnd12h: data.requiredShiftEndIST,
        currentIstLabel: istNow.label12h,
      });
      setEarlyOutModalOpen(true);
      return;
    }

    executeClockOut();
  };

  // Format seconds to HH:MM:SS
  const formatTimer = (totalSec: number) => {
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    return `${hours.toString().padStart(2, "0")}:${minutes
      .toString()
      .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  };

  // Format 12-hour timestamp
  const formatTimeStr = (isoString?: string | null) => {
    if (!isoString) return "--:--";
    const d = new Date(isoString);
    return d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  const shiftProgressPct = Math.min(
    100,
    Math.round((liveActiveSeconds / (8.5 * 3600)) * 100)
  );
  const ringRadius = 36;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference - (shiftProgressPct / 100) * ringCircumference;

  return (
    <div
      className={`relative overflow-hidden rounded-[28px] bg-white/65 dark:bg-slate-900/65 backdrop-blur-2xl border border-white/80 dark:border-slate-700/70 ring-1 ring-slate-900/5 dark:ring-white/5 shadow-[0_10px_35px_-10px_rgba(15,23,42,0.08)] hover:-translate-y-0.5 transition-all duration-200 p-6 sm:p-7 ${className}`}
    >
      {/* Background two-tone soft frosted glow */}
      <div
        className={`absolute -right-24 -top-24 h-72 w-72 rounded-full blur-3xl pointer-events-none transition-colors duration-700 ${currentStatus === "ACTIVE"
          ? "bg-[#ACCAD5]/30"
          : currentStatus === "MEETING_MODE"
            ? "bg-emerald-500/20"
            : currentStatus === "ON_BREAK"
              ? "bg-amber-400/25"
              : currentStatus === "IDLE"
                ? "bg-[#F0944D]/25"
                : "bg-[#ACCAD5]/20"
          }`}
      />
      <div className="pointer-events-none absolute -left-16 -bottom-24 h-60 w-60 rounded-full bg-[#E8EEF5]/70 dark:bg-slate-800/30 blur-3xl" />

      {/* Header section with employee info and live status badge */}
      <div className="relative flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-slate-200/60 dark:border-slate-800/70">
        <div className="flex items-center gap-3.5">
          <div className="h-11 w-11 rounded-2xl bg-white/80 dark:bg-slate-800/80 backdrop-blur-md border border-white/80 dark:border-slate-700 flex items-center justify-center text-[#588594] shadow-xs">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Time &amp; Attendance Tracker
            </h1>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {data?.employeeName || "Staff Member"}
              </p>
              {data?.activeShift && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50/90 border border-indigo-200/80 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                  <CalendarClock className="h-3 w-3" />
                  {data.activeShift.name} •{" "}
                  {formatHHMMTo12hClient(data.activeShift.startTimeIST)}–
                  {formatHHMMTo12hClient(data.activeShift.endTimeIST)} IST
                </span>
              )}
              {data?.requiredShiftEndIST && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  Target Out: {data.requiredShiftEndIST}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Status Pill Badge */}
        <AnimatePresence mode="wait">
          {currentStatus === "ACTIVE" && (
            <motion.div
              key="active-pill"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/80 dark:bg-slate-800/80 backdrop-blur-md border border-[#ACCAD5]/70 text-[#3D6472] dark:text-[#ACCAD5] text-xs font-semibold shadow-2xs"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#588594] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#588594]"></span>
              </span>
              ACTIVE SESSION
            </motion.div>
          )}

          {currentStatus === "ON_BREAK" && (
            <motion.div
              key="break-pill"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-50/90 border border-amber-300/80 text-amber-800 text-xs font-semibold shadow-2xs"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
              </span>
              <Coffee className="h-3.5 w-3.5 text-amber-600" />
              {data?.currentBreak?.breakNumber === 1 ? "ON LUNCH BREAK (1/2)" : "ON TEA BREAK (2/2)"}
            </motion.div>
          )}

          {currentStatus === "MEETING_MODE" && (
            <motion.div
              key="meeting-pill"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-50/90 border border-emerald-300/80 text-emerald-800 text-xs font-semibold shadow-2xs"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600"></span>
              </span>
              IN CLIENT MEETING
            </motion.div>
          )}

          {currentStatus === "IDLE" && (
            <motion.div
              key="idle-pill"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#FDEFE6] border border-[#F0944D]/50 text-[#C66318] text-xs font-semibold shadow-2xs"
            >
              <Coffee className="h-3.5 w-3.5 text-[#F0944D] animate-pulse" />
              IDLE (PAUSED)
            </motion.div>
          )}

          {currentStatus === "CLOCKED_OUT" && (
            <motion.div
              key="out-pill"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/80 dark:bg-slate-800/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold shadow-2xs"
            >
              <span className="h-2 w-2 rounded-full bg-slate-400" />
              CLOCKED OUT
            </motion.div>
          )}
        </AnimatePresence>
        {pendingExceptionCount > 0 && (
          <button
            type="button"
            onClick={() => setExceptionModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold shadow-2xs transition-colors cursor-pointer"
            title="View pending attendance exceptions requiring Regularization or Leave"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Action Required ({pendingExceptionCount})</span>
          </button>
        )}
      </div>

      {/* Centerpiece Bento Glass Grid: Left Timer Sub-Tile + Right Action Zone Sub-Tile */}
      <div className="relative my-5 grid grid-cols-1 xl:grid-cols-12 items-stretch gap-4">
        <div className="xl:col-span-6 min-w-0 overflow-hidden flex flex-col sm:flex-row items-center gap-5 p-5 rounded-2xl bg-white/55 dark:bg-slate-800/55 border border-white/85 dark:border-slate-700/70 ring-1 ring-slate-900/5 dark:ring-white/5 backdrop-blur-xl shadow-xs">
          {/* Circular Shift Progress Ring */}
          <div className="relative h-[88px] w-[88px] shrink-0 flex items-center justify-center">
            <svg className="h-full w-full -rotate-90" viewBox="0 0 88 88">
              <circle
                cx="44"
                cy="44"
                r={ringRadius}
                stroke="currentColor"
                strokeWidth="6"
                fill="none"
                className="text-slate-200/80 dark:text-slate-700/70"
              />
              <circle
                cx="44"
                cy="44"
                r={ringRadius}
                stroke="currentColor"
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="text-[#588594] dark:text-[#ACCAD5] transition-all duration-700"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-sm font-extrabold tabular-nums text-slate-800 dark:text-slate-100">
                {shiftProgressPct}%
              </span>
              <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                8.5h Goal
              </span>
            </div>
          </div>

          <div className="text-center sm:text-left">
            <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 mb-1 flex items-center justify-center sm:justify-start gap-1.5">
              <Timer className="h-3.5 w-3.5 text-[#588594]" />
              Active Time Logged Today
            </div>
            <div className="text-4xl sm:text-[44px] leading-none font-mono font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
              {formatTimer(liveActiveSeconds)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-900/70 border border-white/80 dark:border-slate-700 text-[11px]">
                Net Hours:{" "}
                <strong className="text-slate-800 dark:text-slate-100 font-bold">
                  {(liveActiveSeconds / 3600).toFixed(2)} hrs
                </strong>
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-900/70 border border-white/80 dark:border-slate-700 text-[11px]">
                Breaks Taken:{" "}
                <strong className="text-slate-800 dark:text-slate-100 font-bold">
                  {data?.breaksCount ?? 0}/2 ({data?.totalBreakMinutes ?? 0}m)
                </strong>
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-900/70 border border-white/80 dark:border-slate-700 text-[11px]">
                Tracker Stopped:{" "}
                <strong
                  className={
                    liveStoppedMinutes > 0
                      ? "text-amber-700 dark:text-amber-400 font-bold"
                      : "text-slate-800 dark:text-slate-100 font-bold"
                  }
                >
                  {formatTrackerDuration(liveStoppedMinutes, true)}
                </strong>
              </span>
              {data?.clockInTime && (
                <span className="px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-900/70 border border-white/80 dark:border-slate-700 text-[11px]">
                  First Clock-In:{" "}
                  <strong className="text-slate-800 dark:text-slate-100 font-bold">
                    {formatTimeStr(data.clockInTime)}
                  </strong>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Action Zone Bento Glass Sub-Tile */}
        <div className="xl:col-span-6 min-w-0 overflow-hidden flex flex-col justify-between items-stretch gap-3 p-5 rounded-2xl bg-white/50 dark:bg-slate-800/45 border border-white/80 dark:border-slate-700/70 ring-1 ring-slate-900/5 dark:ring-white/5 backdrop-blur-xl shadow-xs">
          {readOnly ? (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#F0944D] shrink-0" />
                <span>
                  <strong>Read-Only Oversight View</strong> — Viewing{" "}
                  {data?.employeeName || "employee"}&apos;s live attendance telemetry.
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Branch &amp; Dept</div>
                  <div className="font-semibold text-slate-800 dark:text-slate-100 truncate mt-0.5">
                    {data?.branch || "—"} • {data?.department || "—"}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Attendance Status</div>
                  <div className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5">
                    {(data?.attendanceStatus || "PRESENT").replace(/_/g, " ")}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
          {/* Live Branch 100m Geofence Status Indicator (hidden when Location Exemption is active) */}
          {!isGeoLocationExempt && (
            <div className="flex items-center justify-between gap-2 w-full">
              <div className="flex-1 min-w-0 flex flex-wrap items-center gap-2">
                {gpsStatus === "LOADING" && (
                  <div className="max-w-full px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-900/70 backdrop-blur-md border border-slate-200/80 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 shadow-2xs">
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#588594]" />
                    <span className="truncate">Acquiring {branchGeofence.label} GPS...</span>
                  </div>
                )}

                {gpsStatus === "READY" && distanceMeters !== null && isInsideGeofence && (
                  <div className="max-w-full px-3 py-1.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/40 backdrop-blur-md border border-emerald-200 dark:border-emerald-800/70 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 shadow-2xs">
                    <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>
                      Within {branchGeofence.label} Geofence ({Math.round(distanceMeters)}m away) • Ready to Punch
                    </span>
                  </div>
                )}

                {isOfficeNetworkVerified && officeNetwork && (
                  <div className="max-w-full px-3 py-1.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/40 backdrop-blur-md border border-emerald-200 dark:border-emerald-800/70 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 shadow-2xs">
                    <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>
                      Verified via {officeNetwork.branch} Office Network • Ready to Punch
                    </span>
                  </div>
                )}

                {gpsStatus === "READY" && distanceMeters !== null && !isInsideGeofence && (
                  <div className="max-w-full px-3 py-1.5 rounded-xl bg-rose-50/90 dark:bg-rose-950/40 backdrop-blur-md border border-rose-200 dark:border-rose-800/70 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 shadow-2xs">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                    <span>
                      Outside {branchGeofence.label} Geofence ({Math.round(distanceMeters)}m away — must be within {branchGeofence.radiusMeters}m)
                    </span>
                  </div>
                )}

                {(gpsStatus === "DENIED" || gpsStatus === "UNAVAILABLE") && (
                  <div className="max-w-full px-3 py-1.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 backdrop-blur-md border border-amber-200 dark:border-amber-800/70 text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center gap-1.5 shadow-2xs">
                    <MapPin className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>
                      {gpsErrorMsg ||
                        "Enable browser GPS/Location access to punch attendance."}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => requestGpsPosition()}
                title="Refresh Location"
                className="shrink-0 p-1.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-[#588594] hover:border-[#ACCAD5] transition-colors shadow-2xs cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${gpsStatus === "LOADING" ? "animate-spin text-[#588594]" : ""}`}
                />
              </button>
            </div>
          )}

          {!isGeoLocationExempt && isSuperAdmin && !isInsideGeofence && !isOfficeNetworkVerified && (
            <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={remoteOverride}
                onChange={(e) => setRemoteOverride(e.target.checked)}
                className="rounded border-slate-300 text-[#F0944D]"
              />
              <ShieldAlert className="h-3 w-3 text-[#F0944D]" />
              <span>Super Admin Remote Punch Override</span>
            </label>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 w-full">
          {currentStatus === "CLOCKED_OUT" ? (
            <div className="flex flex-col items-stretch sm:items-end gap-2">
              <Button
                onClick={handleClockIn}
                disabled={isPending || isMobileOrTablet || isLiveEarlyBlocked}
                aria-disabled={!canPunchWithGeo || isLiveEarlyBlocked}
                className={`${
                  !canPunchWithGeo || isLiveEarlyBlocked
                    ? "bg-slate-200/90 hover:bg-slate-200/90 text-slate-500 border border-slate-300/60 cursor-not-allowed shadow-none"
                    : "bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 shadow-lg shadow-slate-900/15 hover:scale-[1.02] active:scale-[0.98]"
                } disabled:bg-slate-200/90 disabled:text-slate-500 disabled:cursor-not-allowed font-semibold px-7 py-5 rounded-full flex items-center justify-center gap-2 text-xs tracking-wide transition-all`}
              >
                {isMobileOrTablet ? (
                  <Monitor className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
                {isPending
                  ? "Connecting..."
                  : isLiveEarlyBlocked && data?.activeShift
                    ? `Opens at ${formatHHMMTo12hClient(data.activeShift.earlyClockInOpenIST)} IST`
                    : "Clock In for Today"}
              </Button>
              {isLiveEarlyBlocked && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                  <span>{earlyBlockMessage}</span>
                </div>
              )}
              {isMobileOrTablet && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                  <Smartphone className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>Time Tracker can only be started from a Desktop or Laptop.</span>
                </div>
              )}
            </div>
          ) : (
            <>
              {currentStatus === "IDLE" && (
                <Button
                  onClick={handleAutoResume}
                  disabled={isPending}
                  className="bg-[#588594] hover:bg-[#466C78] text-white shadow-md shadow-[#588594]/20 font-semibold px-5 py-5 rounded-2xl flex items-center justify-center gap-2 text-xs transition-all hover:scale-[1.02]"
                >
                  <Zap className="h-4 w-4 fill-white" />
                  Resume Active Session
                </Button>
              )}

              {/* Prominent Meeting Mode Toggle Button */}
              {currentStatus === "MEETING_MODE" ? (
                <Button
                  onClick={handleStopMeetingMode}
                  disabled={isPending}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/25 font-semibold px-5 py-5 rounded-2xl flex items-center justify-center gap-2 text-xs transition-all hover:scale-[1.02] active:scale-[0.98]"
                >
                  <Briefcase className="h-4 w-4 fill-white text-white" />
                  {isPending ? "Ending Meeting..." : "End Meeting Mode"}
                </Button>
              ) : (
                <Button
                  onClick={handleStartMeetingMode}
                  disabled={isPending || currentStatus === "ON_BREAK"}
                  variant="outline"
                  title={
                    currentStatus === "ON_BREAK"
                      ? "Cannot start Meeting Mode while on break. End break first."
                      : "Enable Meeting Mode during client meetings to bypass 30m idle pause"
                  }
                  className="border border-emerald-300 bg-emerald-50/90 hover:bg-emerald-100/90 text-emerald-800 font-semibold text-xs px-4 py-5 rounded-2xl flex items-center gap-1.5 transition-all shadow-2xs disabled:opacity-40"
                >
                  <Users className="h-4 w-4 text-emerald-700" />
                  {isPending ? "Starting..." : "Meeting Mode"}
                </Button>
              )}

              {/* Break In / Break Out Action Button */}
              {currentStatus === "ON_BREAK" ? (
                <Button
                  onClick={handleBreakOut}
                  disabled={isPending}
                  className="bg-amber-500 hover:bg-amber-600 text-white shadow-md shadow-amber-500/25 font-semibold px-5 py-5 rounded-2xl flex items-center justify-center gap-2 text-xs transition-all hover:scale-[1.02] active:scale-[0.98]"
                >
                  <Coffee className="h-4 w-4 fill-white text-white" />
                  {isPending ? "Ending Break..." : "End Break (Break Out)"}
                </Button>
              ) : (data?.breaksCount ?? 0) >= 2 ? (
                <div
                  title="Daily limit of 2 breaks reached"
                  className="border border-slate-200 bg-slate-100/90 text-slate-400 font-semibold text-xs px-4 py-3 rounded-2xl flex items-center gap-1.5 cursor-not-allowed select-none"
                >
                  <Coffee className="h-4 w-4 text-slate-400" />
                  Breaks Used (2/2)
                </div>
              ) : (
                <Button
                  onClick={handleBreakIn}
                  disabled={isPending || currentStatus === "MEETING_MODE"}
                  variant="outline"
                  title={
                    currentStatus === "MEETING_MODE"
                      ? "Cannot take a break during Meeting Mode"
                      : `Take Break ${(data?.breaksCount ?? 0) + 1} of 2`
                  }
                  className="border border-amber-300 bg-amber-50/90 hover:bg-amber-100/90 text-amber-800 font-semibold text-xs px-4 py-5 rounded-2xl flex items-center gap-1.5 transition-all shadow-2xs disabled:opacity-40"
                >
                  <Coffee className="h-4 w-4 text-amber-600" />
                  {isPending
                    ? "Starting..."
                    : `Break In (${(data?.breaksCount ?? 0) === 0 ? "Lunch #1" : "Tea #2"})`}
                </Button>
              )}

              {process.env.NODE_ENV !== "production" && currentStatus === "ACTIVE" && (
                <Button
                  onClick={simulateIdle}
                  variant="outline"
                  title="Simulates 30-minute inactivity timeout immediately for testing"
                  className="border border-[#ACCAD5]/60 bg-[#EBF3F6]/80 hover:bg-[#EBF3F6] text-[#3D6472] font-medium text-xs px-4 py-5 rounded-2xl flex items-center gap-1.5 transition-all shadow-2xs"
                >
                  <Coffee className="h-3.5 w-3.5 text-[#588594]" />
                  Simulate Idle
                </Button>
              )}

              {/* Clock Out Button styled with BharatEdge Sunset Amber (#F0944D) */}
              <Button
                onClick={handleClockOut}
                disabled={isPending}
                aria-disabled={!canPunchWithGeo}
                className={`${
                  !canPunchWithGeo
                    ? "bg-slate-300 hover:bg-slate-300 text-slate-600 cursor-not-allowed shadow-none"
                    : "bg-[#F0944D] hover:bg-[#E07E32] text-white shadow-md shadow-[#F0944D]/25 hover:scale-[1.02] active:scale-[0.98]"
                } font-semibold px-6 py-5 rounded-2xl flex items-center justify-center gap-2 text-xs transition-all`}
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                {isPending ? "Finalizing..." : "Clock Out"}
              </Button>
            </>
          )}
          </div>
            </>
          )}
        </div>
      </div>

      {/* Live Shift Pools & Monthly IST Quotas Strip */}
      {data?.monthlyPools && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-slate-50/80 border border-slate-200/70 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            {data.arrivalCategory && (
              <span className="font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700">
                {data.arrivalCategory.replace(/_/g, " ")}
              </span>
            )}
            <span className="font-semibold text-amber-800">
              Late Marks: <strong>{data.monthlyPools.lateMarksUsed}/{data.monthlyPools.lateMarksMax}</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span className="font-semibold text-orange-800">
              Short Leaves: <strong>{data.monthlyPools.shortLeavesUsed}/{data.monthlyPools.shortLeavesMax}</strong>
            </span>
            {data.monthlyPools.halfDaysThisMonth > 0 && (
              <>
                <span className="text-slate-300">•</span>
                <span className="font-semibold text-rose-700">
                  Half-Days: <strong>{data.monthlyPools.halfDaysThisMonth}</strong>
                </span>
              </>
            )}
          </div>
          <span className="font-bold text-emerald-700">
            Paid Leave Balance: {data.monthlyPools.paidLeaveRemaining} day(s)
          </span>
        </div>
      )}

      {/* Morning Late-Coming / Half-Day Automated Evaluation Banner */}
      {data?.lateReason && (
        <div
          className={`mb-4 p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs ${
            data.isHalfDay
              ? "bg-rose-50/90 border-rose-200 text-rose-800"
              : "bg-amber-50/90 border-amber-200 text-amber-900"
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`h-4 w-4 shrink-0 ${data.isHalfDay ? "text-rose-600" : "text-amber-600"}`}
            />
            <div>
              <span className="font-bold uppercase tracking-wider text-[10px] mr-2 px-2 py-0.5 rounded-full bg-white/80 border border-current/20">
                {data.attendanceStatus.replace(/_/g, " ")}
              </span>
              <span className="font-medium">{data.lateReason}</span>
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Break Notice Banner */}
      <AnimatePresence>
        {currentStatus === "ON_BREAK" && (
          <motion.div
            initial={{ opacity: 0, height: 0, y: -10 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0, y: -10 }}
            className="mb-4 overflow-hidden"
          >
            <div className="p-4 rounded-2xl bg-amber-50/95 border border-amber-300 flex items-center justify-between text-amber-900 text-xs shadow-xs">
              <div className="flex items-center gap-2.5">
                <Coffee className="h-4 w-4 text-amber-600 shrink-0" />
                <div>
                  <div className="flex items-center gap-2">
                    <strong className="text-amber-950 font-semibold">
                      {data?.currentBreak?.breakNumber === 1
                        ? "Break #1: Lunch Break"
                        : "Break #2: Additional / Tea Break"}{" "}
                      Active:
                    </strong>
                    <span className="font-mono font-bold px-2 py-0.5 rounded-md bg-amber-200/90 text-amber-950">
                      {formatTimer(breakElapsedSeconds)}
                    </span>
                  </div>
                  <div className="text-[11px] text-amber-700 mt-0.5">
                    Working hours continue counting from First Clock-In minus break duration while 30-minute idle auto-pause is suppressed.
                  </div>
                </div>
              </div>
              {!readOnly && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleBreakOut}
                  disabled={isPending}
                  className="border-amber-400 bg-white hover:bg-amber-100 text-amber-900 font-semibold text-xs shrink-0 rounded-xl"
                >
                  End Break
                </Button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dynamic Meeting Mode Notice Banner */}
      <AnimatePresence>
        {currentStatus === "MEETING_MODE" && (
          <motion.div
            initial={{ opacity: 0, height: 0, y: -10 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0, y: -10 }}
            className="mb-4 overflow-hidden"
          >
            <div className="p-4 rounded-2xl bg-emerald-50/95 border border-emerald-300 flex items-center justify-between text-emerald-900 text-xs shadow-xs">
              <div className="flex items-center gap-2.5">
                <Briefcase className="h-4 w-4 text-emerald-600 shrink-0" />
                <div>
                  <strong className="text-emerald-950 font-semibold">Meeting Mode Active:</strong> In physical client meeting. The 30-minute idle pause is bypassed and working hours continue uninterrupted.
                  <div className="text-[11px] text-emerald-700 mt-0.5">
                    HR Admins and your assigned Team Leader have been notified.
                  </div>
                </div>
              </div>
              {!readOnly && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleStopMeetingMode}
                  disabled={isPending}
                  className="border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 font-semibold text-xs shrink-0 rounded-xl"
                >
                  End Meeting
                </Button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dynamic Idle Notice Banner (Shows when status is IDLE) */}
      <AnimatePresence>
        {currentStatus === "IDLE" && (
          <motion.div
            initial={{ opacity: 0, height: 0, y: -10 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0, y: -10 }}
            className="mb-4 overflow-hidden"
          >
            <div className="p-4 rounded-2xl bg-[#FDEFE6]/90 border border-[#F0944D]/35 flex items-center justify-between text-[#C66318] text-xs">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 text-[#F0944D] shrink-0" />
                <div>
                  <strong className="text-slate-900">Idle (Paused):</strong> No portal interaction heartbeat detected for 30 minutes while portal tab was active. Net working hours still track accurately from your shift timestamps.
                  <div className="text-[11px] text-[#A64F10] mt-0.5">
                    Move mouse, type on keyboard, or scroll anywhere to <strong className="text-[#C66318]">Auto-Resume</strong>.
                  </div>
                </div>
              </div>
              {!readOnly && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleAutoResume}
                  className="text-[#C66318] hover:bg-[#F0944D]/10 underline font-semibold text-xs shrink-0"
                >
                  Auto-Resume Now
                </Button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Activity listener status & Shift Session Link */}
      <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-100">
        <div className="flex items-center gap-1.5">
        </div>
        <div className="flex items-center gap-2">

          <button
            onClick={() => setShowSessionLog(!showSessionLog)}
            className="text-[#588594] hover:underline flex items-center gap-1 font-medium cursor-pointer"
          >
            <History className="h-3 w-3" />
            {showSessionLog ? "Hide Shift Sessions" : "View Shift Sessions"}
          </button>
        </div>
      </div>

      {/* Shift Sessions List Expandable */}
      <AnimatePresence>
        {showSessionLog && data?.sessions && data.sessions.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-4 pt-3 border-t border-slate-100"
          >
            <div className="text-xs font-semibold text-slate-800 mb-2 flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-[#588594]" />
              Today&apos;s Session Breakdown ({data.sessions.length} intervals)
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {data.sessions.map((sess, idx) => {
                const isOngoing = sess.endTime === null;
                const duration = sess.durationMinutes
                  ? `${sess.durationMinutes.toFixed(1)} mins`
                  : isOngoing
                    ? "Ongoing"
                    : "--";

                return (
                  <div
                    key={sess.id || idx}
                    className="flex items-center justify-between text-xs px-3.5 py-2 rounded-xl bg-white/70 border border-slate-150 shadow-2xs"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${sess.status === "ACTIVE"
                          ? "bg-[#588594]"
                          : sess.status === "MEETING_MODE"
                            ? "bg-emerald-500"
                            : sess.status === "ON_BREAK"
                              ? "bg-amber-500"
                              : "bg-[#F0944D]"
                          }`}
                      />
                      <span className="font-semibold text-slate-800">
                        {sess.status === "ACTIVE"
                          ? "Active Working"
                          : sess.status === "MEETING_MODE"
                            ? "Client Meeting"
                            : sess.status === "ON_BREAK"
                              ? "Scheduled Break"
                              : "Idle Break"}
                      </span>
                      <span className="text-slate-400 text-[11px]">
                        {formatTimeStr(sess.startTime)} -{" "}
                        {isOngoing ? "Now" : formatTimeStr(sess.endTime)}
                      </span>
                    </div>
                    <span className="font-mono font-medium text-slate-600 text-[11px]">
                      {duration}
                    </span>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Early Clock-Out Confirmation Dialog */}
      <Dialog open={earlyOutModalOpen} onOpenChange={setEarlyOutModalOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-amber-900">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              Early Clock-Out Warning (IST)
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-1">
              {earlyOutWarning ? (
                <>
                  Current IST time is{" "}
                  <strong>{earlyOutWarning.currentIstLabel}</strong>. Your
                  required shift completion time today is{" "}
                  <strong>{earlyOutWarning.requiredShiftEnd12h}</strong> (
                  <strong>{earlyOutWarning.remainingMinutes} min</strong>{" "}
                  remaining
                  {data?.compensationMinutesRequired
                    ? `, including ${data.compensationMinutesRequired}m reporting compensation`
                    : ""}
                  ).
                </>
              ) : (
                "You are clocking out before your scheduled shift end time."
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              variant="outline"
              onClick={() => setEarlyOutModalOpen(false)}
              disabled={isPending}
              className="rounded-xl text-xs"
            >
              Stay Clocked In
            </Button>
            <Button
              onClick={executeClockOut}
              disabled={isPending}
              className="rounded-xl text-xs bg-[#F0944D] hover:bg-[#E07E32] text-white font-bold"
            >
              {isPending ? "Finalizing..." : "Confirm Early Clock-Out"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PendingAttendanceExceptionModal
        externalOpen={exceptionModalOpen}
        onExternalOpenChange={setExceptionModalOpen}
        onExceptionCountChange={setPendingExceptionCount}
      />
    </div>
  );
}
