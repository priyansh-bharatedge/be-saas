export interface DurationSessionInput {
  startTime: Date | string;
  endTime: Date | string | null;
  status?: string | null;
  durationMinutes?: number | null;
}

export interface DurationBreakInput {
  breakInAt?: Date | string | null;
  breakOutAt?: Date | string | null;
  durationMinutes?: number | null;
}

export interface NetWorkingDurationInput {
  clockInTime?: Date | string | null;
  clockOutTime?: Date | string | null;
  currentStatus?: string | null;
  sessions?: DurationSessionInput[] | null;
  breaks?: DurationBreakInput[] | null;
  totalBreakMinutes?: number | null;
  storedTotalActiveHours?: number | null;
  now?: Date | number;
}

export interface NetWorkingDurationResult {
  shiftMs: number;
  breakMs: number;
  stoppedMs: number;
  stoppedMinutes: number;
  netMs: number;
  netSeconds: number;
  netMinutes: number;
  netHours: number;
}

/**
 * Formats minutes cleanly as `{X} min` (or `{X}m` in compact mode), switching to `{H}h {M}m` at >= 60 minutes.
 */
export function formatTrackerDuration(minutes: number, compact = false): string {
  const safeMins = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  if (safeMins >= 60) {
    const hrs = Math.floor(safeMins / 60);
    const rem = safeMins % 60;
    return `${hrs}h ${rem}m`;
  }
  return compact ? `${safeMins}m` : `${safeMins} min`;
}

function toTimestampMs(value?: Date | string | null): number | null {
  if (value === null || value === undefined) return null;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function sumMergedIntervalsMs(intervals: Array<{ start: number; end: number }>): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  let totalMs = 0;
  let currentStart = sorted[0].start;
  let currentEnd = sorted[0].end;

  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i];
    if (next.start <= currentEnd) {
      if (next.end > currentEnd) {
        currentEnd = next.end;
      }
    } else {
      totalMs += Math.max(0, currentEnd - currentStart);
      currentStart = next.start;
      currentEnd = next.end;
    }
  }

  totalMs += Math.max(0, currentEnd - currentStart);
  return totalMs;
}

/**
 * Single source of truth for net working duration:
 *   Total Elapsed Since First Clock-In − Total Break Duration − Verified Stopped Time
 * Merged intervals avoid double-subtracting overlapping break and stopped intervals.
 */
export function calculateNetWorkingDuration(
  input: NetWorkingDurationInput
): NetWorkingDurationResult {
  const nowMs =
    typeof input.now === "number"
      ? input.now
      : input.now instanceof Date
      ? input.now.getTime()
      : Date.now();

  const isClockedOut = input.currentStatus === "CLOCKED_OUT";
  const clockInMs = toTimestampMs(input.clockInTime);
  const clockOutMs = toTimestampMs(input.clockOutTime);
  const endRefMs = isClockedOut && clockOutMs !== null ? clockOutMs : nowMs;

  let shiftMs = 0;
  const sessions = input.sessions ?? [];
  const sessionIntervals: Array<{ start: number; end: number }> = [];

  if (sessions.length > 0) {
    for (const session of sessions) {
      const sStart = toTimestampMs(session.startTime);
      const sEnd =
        toTimestampMs(session.endTime) ??
        (isClockedOut ? clockOutMs ?? nowMs : nowMs);

      if (sStart !== null && sEnd !== null && sEnd > sStart) {
        sessionIntervals.push({ start: sStart, end: sEnd });
      }
    }
    shiftMs = sumMergedIntervalsMs(sessionIntervals);
  } else if (
    isClockedOut &&
    typeof input.storedTotalActiveHours === "number" &&
    Number.isFinite(input.storedTotalActiveHours) &&
    input.storedTotalActiveHours > 0
  ) {
    const fallbackMs = Math.round(input.storedTotalActiveHours * 3_600_000);
    return {
      shiftMs: fallbackMs,
      breakMs: 0,
      stoppedMs: 0,
      stoppedMinutes: 0,
      netMs: fallbackMs,
      netSeconds: Math.floor(fallbackMs / 1000),
      netMinutes: fallbackMs / 60_000,
      netHours: Number(input.storedTotalActiveHours.toFixed(2)),
    };
  } else if (clockInMs !== null && (!isClockedOut || clockOutMs !== null)) {
    shiftMs = Math.max(0, endRefMs - clockInMs);
  } else if (
    typeof input.storedTotalActiveHours === "number" &&
    Number.isFinite(input.storedTotalActiveHours) &&
    input.storedTotalActiveHours > 0
  ) {
    const fallbackMs = Math.round(input.storedTotalActiveHours * 3_600_000);
    return {
      shiftMs: fallbackMs,
      breakMs: 0,
      stoppedMs: 0,
      stoppedMinutes: 0,
      netMs: fallbackMs,
      netSeconds: Math.floor(fallbackMs / 1000),
      netMinutes: fallbackMs / 60_000,
      netHours: Number(input.storedTotalActiveHours.toFixed(2)),
    };
  }

  const totalClockSpanMs =
    clockInMs !== null && (!isClockedOut || clockOutMs !== null)
      ? Math.max(0, endRefMs - clockInMs)
      : shiftMs;

  let breakMs = 0;
  const breakIntervals: Array<{ start: number; end: number }> = [];
  let breakFallbackMs = 0;
  const breaks = input.breaks ?? [];
  if (breaks.length > 0) {
    for (const b of breaks) {
      const bIn = toTimestampMs(b.breakInAt);
      const bOut = toTimestampMs(b.breakOutAt);
      if (bIn !== null) {
        const effectiveOut = bOut ?? endRefMs;
        if (effectiveOut > bIn) {
          breakIntervals.push({ start: bIn, end: effectiveOut });
        }
      } else if (typeof b.durationMinutes === "number" && b.durationMinutes > 0) {
        breakFallbackMs += b.durationMinutes * 60_000;
      }
    }

    breakMs = sumMergedIntervalsMs(breakIntervals) + breakFallbackMs;
  } else if (typeof input.totalBreakMinutes === "number" && input.totalBreakMinutes > 0) {
    breakMs = input.totalBreakMinutes * 60_000;
    breakFallbackMs = breakMs;
  }

  // Verified stopped intervals (IDLE sessions + genuinely unlogged gaps; breaks count as covered shift time)
  const idleIntervals: Array<{ start: number; end: number }> = [];
  let idleFallbackMs = 0;
  for (const session of sessions) {
    if (session.status !== "IDLE") continue;
    const sStart = toTimestampMs(session.startTime);
    const sEnd =
      toTimestampMs(session.endTime) ??
      (isClockedOut ? clockOutMs ?? nowMs : nowMs);
    if (sStart !== null && sEnd !== null && sEnd > sStart) {
      idleIntervals.push({ start: sStart, end: sEnd });
    } else if (typeof session.durationMinutes === "number" && session.durationMinutes > 0) {
      idleFallbackMs += session.durationMinutes * 60_000;
    }
  }
  const idleIntervalsMs = sumMergedIntervalsMs(idleIntervals) + idleFallbackMs;
  const coveredShiftMs = sumMergedIntervalsMs([...sessionIntervals, ...breakIntervals]);
  const unloggedShiftGapMs =
    sessions.length > 0 && totalClockSpanMs > coveredShiftMs
      ? Math.max(0, totalClockSpanMs - coveredShiftMs)
      : 0;
  const stoppedMs = idleIntervalsMs + unloggedShiftGapMs;
  const stoppedMinutes = Math.max(0, Math.round(stoppedMs / 60_000));

  // Net Working Time = Total Elapsed Since First Clock-In - Verified Stopped Time
  // (Scheduled/logged breaks are included in total shift hours and NOT deducted)
  const netMs = Math.max(0, totalClockSpanMs - stoppedMs);
  const netSeconds = Math.floor(netMs / 1000);
  const netMinutes = netMs / 60_000;
  const netHours = Number((netMs / 3_600_000).toFixed(2));

  return {
    shiftMs: totalClockSpanMs,
    breakMs,
    stoppedMs,
    stoppedMinutes,
    netMs,
    netSeconds,
    netMinutes,
    netHours,
  };
}
