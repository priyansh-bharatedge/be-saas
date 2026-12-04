export interface DurationSessionInput {
  startTime: Date | string;
  endTime: Date | string | null;
  status?: string | null;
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
  netMs: number;
  netSeconds: number;
  netMinutes: number;
  netHours: number;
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
 * Computes net working duration from server shift timestamps minus completed/active breaks.
 * Never freezes or subtracts time when switching tabs/apps or passing through IDLE sessions.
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

  if (sessions.length > 0) {
    const sessionIntervals: Array<{ start: number; end: number }> = [];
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
      netMs: fallbackMs,
      netSeconds: Math.floor(fallbackMs / 1000),
      netMinutes: fallbackMs / 60_000,
      netHours: Number(input.storedTotalActiveHours.toFixed(2)),
    };
  }

  let breakMs = 0;
  const breaks = input.breaks ?? [];
  if (breaks.length > 0) {
    const breakIntervals: Array<{ start: number; end: number }> = [];
    let durationFallbackMs = 0;

    for (const b of breaks) {
      const bIn = toTimestampMs(b.breakInAt);
      const bOut = toTimestampMs(b.breakOutAt);
      if (bIn !== null) {
        const effectiveOut = bOut ?? endRefMs;
        if (effectiveOut > bIn) {
          breakIntervals.push({ start: bIn, end: effectiveOut });
        }
      } else if (typeof b.durationMinutes === "number" && b.durationMinutes > 0) {
        durationFallbackMs += b.durationMinutes * 60_000;
      }
    }

    breakMs = sumMergedIntervalsMs(breakIntervals) + durationFallbackMs;
  } else if (typeof input.totalBreakMinutes === "number" && input.totalBreakMinutes > 0) {
    breakMs = input.totalBreakMinutes * 60_000;
  }

  const netMs = Math.max(0, shiftMs - breakMs);
  const netSeconds = Math.floor(netMs / 1000);
  const netMinutes = netMs / 60_000;
  const netHours = Number((netMs / 3_600_000).toFixed(2));

  return {
    shiftMs,
    breakMs,
    netMs,
    netSeconds,
    netMinutes,
    netHours,
  };
}
