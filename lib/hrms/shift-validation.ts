/**
 * Pure client/server IST (Asia/Kolkata) shift window calculation & chronological validation helpers.
 * Intentionally free of Prisma/DB imports so client modals and server actions share one source of truth.
 */

export function parseShiftHHMMToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || typeof hhmm !== "string") return null;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (
    !Number.isInteger(h) ||
    !Number.isInteger(m) ||
    h < 0 ||
    h > 23 ||
    m < 0 ||
    m > 59
  ) {
    return null;
  }
  return h * 60 + m;
}

export function normalizeShiftHHMM(hhmm?: string | null): string | null {
  const mins = parseShiftHHMMToMinutes(hhmm);
  if (mins === null) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function minutesToShiftHHMM(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatShiftMinutesTo12h(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

export function formatShiftHHMMTo12h(hhmm?: string | null): string {
  const mins = parseShiftHHMMToMinutes(hhmm);
  if (mins === null) return hhmm || "--:--";
  return formatShiftMinutesTo12h(mins);
}

export function deriveDefaultShiftWindows(
  startTimeIST: string,
  options?: { isSaturdayOnly?: boolean }
) {
  const start = parseShiftHHMMToMinutes(startTimeIST) ?? 570;
  const isSat = Boolean(options?.isSaturdayOnly);
  return {
    earlyLockStartIST: minutesToShiftHHMM(start - 30),
    earlyClockInOpenIST: minutesToShiftHHMM(start - 10),
    flexEndIST: minutesToShiftHHMM(isSat ? start : start + 15),
    lateMarkEndIST: minutesToShiftHHMM(start + 30),
  };
}

export interface ShiftWindowValidationInput {
  startTimeIST: string;
  endTimeIST: string;
  earlyLockStartIST: string;
  earlyClockInOpenIST: string;
  flexEndIST: string;
  lateMarkEndIST: string;
}

/**
 * Validates IST enforcement thresholds in strict chronological order:
 * Early Lock Start <= Clock-In Open Time <= Start Time <= Reporting Flex End <= Late Mark Cutoff < End Time
 */
export function validateShiftWindowsChronology(
  input: ShiftWindowValidationInput
): { valid: true } | { valid: false; error: string } {
  const earlyLockMin = parseShiftHHMMToMinutes(input.earlyLockStartIST);
  const openMin = parseShiftHHMMToMinutes(input.earlyClockInOpenIST);
  const startMin = parseShiftHHMMToMinutes(input.startTimeIST);
  const flexEndMin = parseShiftHHMMToMinutes(input.flexEndIST);
  const lateMarkEndMin = parseShiftHHMMToMinutes(input.lateMarkEndIST);
  const endMin = parseShiftHHMMToMinutes(input.endTimeIST);

  if (
    earlyLockMin === null ||
    openMin === null ||
    startMin === null ||
    flexEndMin === null ||
    lateMarkEndMin === null ||
    endMin === null
  ) {
    return {
      valid: false,
      error: "All shift timings and enforcement windows must be valid HH:MM IST times.",
    };
  }

  if (endMin <= startMin) {
    return {
      valid: false,
      error: "Shift End Time (IST) must be strictly after Start Time (IST).",
    };
  }

  if (earlyLockMin > openMin) {
    return {
      valid: false,
      error: "Early Lock Start cannot be later than Clock-In Open Time.",
    };
  }

  if (openMin > startMin) {
    return {
      valid: false,
      error: "Clock-In Open Time cannot be later than Shift Start Time.",
    };
  }

  if (startMin > flexEndMin) {
    return {
      valid: false,
      error: "Reporting Flex End cannot be earlier than Shift Start Time.",
    };
  }

  if (flexEndMin > lateMarkEndMin) {
    return {
      valid: false,
      error: "Late Mark Cutoff cannot be earlier than Reporting Flex End.",
    };
  }

  if (lateMarkEndMin >= endMin) {
    return {
      valid: false,
      error: "Late Mark Cutoff must be earlier than Shift End Time.",
    };
  }

  return { valid: true };
}
