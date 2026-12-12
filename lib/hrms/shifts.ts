import { db } from "@/lib/db";
import { getIstComponents, IstDateTimeComponents } from "@/lib/hrms/attendance-rules";

export const SHIFT_DAY_CODES = [
  "MON",
  "TUE",
  "WED",
  "THU",
  "FRI",
  "SAT",
  "SUN",
] as const;

export type ShiftDayCode = (typeof SHIFT_DAY_CODES)[number];

export type ArrivalCategory =
  | "ON_TIME"
  | "FLEX_COMPENSATE"
  | "LATE_MARK"
  | "SHORT_LEAVE"
  | "AUTO_HALF_DAY";

export const MONTHLY_LATE_MARK_LIMIT = 3;
export const MONTHLY_SHORT_LEAVE_LIMIT = 2;
export const SHORT_LEAVE_DEDUCTION_DAYS = 0.25;
export const AUTO_HALF_DAY_DEDUCTION_DAYS = 0.5;

export interface ShiftScheduleInfo {
  id: string;
  name: string;
  startTimeIST: string;
  endTimeIST: string;
  earlyLockStartIST: string;
  earlyClockInOpenIST: string;
  flexEndIST: string;
  lateMarkEndIST: string;
  applicableDays: string[];
  applyToAll: boolean;
  isDefault: boolean;
  isActive: boolean;
}

export const DEFAULT_GENERAL_SHIFT_DEF = {
  name: "General Shift",
  startTimeIST: "09:30",
  endTimeIST: "18:30",
  earlyLockStartIST: "09:00",
  earlyClockInOpenIST: "09:20",
  flexEndIST: "09:45",
  lateMarkEndIST: "10:00",
  applicableDays: ["MON", "TUE", "WED", "THU", "FRI"],
  applyToAll: true,
  isDefault: true,
  isActive: true,
};

export const DEFAULT_SATURDAY_SHIFT_DEF = {
  name: "Saturday Shift",
  startTimeIST: "10:00",
  endTimeIST: "18:00",
  earlyLockStartIST: "09:30",
  earlyClockInOpenIST: "09:50",
  flexEndIST: "10:15",
  lateMarkEndIST: "10:30",
  applicableDays: ["SAT"],
  applyToAll: true,
  isDefault: true,
  isActive: true,
};

export function getIstDayCode(dayOfWeek: number): ShiftDayCode {
  switch (dayOfWeek) {
    case 0:
      return "SUN";
    case 1:
      return "MON";
    case 2:
      return "TUE";
    case 3:
      return "WED";
    case 4:
      return "THU";
    case 5:
      return "FRI";
    case 6:
    default:
      return "SAT";
  }
}

export function parseHHMMToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || typeof hhmm !== "string") return null;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function minutesToHHMM(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatMinutesToIst12h(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

export function formatHHMMToIst12h(hhmm?: string | null): string {
  const mins = parseHHMMToMinutes(hhmm);
  if (mins === null) return hhmm || "--:--";
  return formatMinutesToIst12h(mins);
}

export function computeShiftDurationMinutes(
  startTimeIST: string,
  endTimeIST: string
): number {
  const start = parseHHMMToMinutes(startTimeIST);
  const end = parseHHMMToMinutes(endTimeIST);
  if (start === null || end === null) return 540;
  return end > start ? end - start : end + 1440 - start;
}

export function deriveShiftWindows(
  startTimeIST: string,
  _options?: { isSaturdayOnly?: boolean }
) {
  const start = parseHHMMToMinutes(startTimeIST) ?? 570;
  return {
    earlyLockStartIST: minutesToHHMM(start - 30),
    earlyClockInOpenIST: minutesToHHMM(start - 10),
    flexEndIST: minutesToHHMM(start + 15),
    lateMarkEndIST: minutesToHHMM(start + 30),
  };
}

export function evaluateShiftEarlyLock(
  shift: Pick<
    ShiftScheduleInfo,
    "name" | "earlyLockStartIST" | "earlyClockInOpenIST"
  > | null,
  ist: Pick<IstDateTimeComponents, "minutesSinceMidnight">
): {
  isBlocked: boolean;
  message: string | null;
  opensAtIST: string | null;
} {
  if (!shift) {
    return { isBlocked: false, message: null, opensAtIST: null };
  }

  const lockStart = parseHHMMToMinutes(shift.earlyLockStartIST);
  const lockOpen = parseHHMMToMinutes(shift.earlyClockInOpenIST);
  if (lockStart === null || lockOpen === null || lockStart >= lockOpen) {
    return { isBlocked: false, message: null, opensAtIST: null };
  }

  if (
    ist.minutesSinceMidnight >= lockStart &&
    ist.minutesSinceMidnight < lockOpen
  ) {
    const opensLabel = `${formatMinutesToIst12h(lockOpen)} IST`;
    const isSat = shift.name.toLowerCase().includes("saturday");
    return {
      isBlocked: true,
      opensAtIST: opensLabel,
      message: isSat
        ? `Saturday clock-in opens at ${opensLabel}`
        : `Clock-in opens at ${opensLabel}`,
    };
  }

  return { isBlocked: false, message: null, opensAtIST: null };
}

export interface ComputedShiftArrival {
  arrivalCategory: ArrivalCategory;
  compensationMinutesRequired: number;
  requiredShiftEndMinutesIST: number;
  requiredShiftEndIST: string;
  leaveDeductedDays: number;
  isLateComing: boolean;
  isHalfDay: boolean;
  nextLateMarkNumber: number | null;
  nextShortLeaveNumber: number | null;
  escalatedFromLateMarks: boolean;
}

/**
 * Pure deterministic IST shift & monthly quota decision function.
 */
export function computeShiftArrivalDecision(params: {
  shift: Pick<
    ShiftScheduleInfo,
    | "name"
    | "startTimeIST"
    | "endTimeIST"
    | "earlyLockStartIST"
    | "earlyClockInOpenIST"
    | "flexEndIST"
    | "lateMarkEndIST"
  >;
  clockInMinutesIST: number;
  monthlyLateMarksUsed: number;
  monthlyShortLeavesUsed: number;
}): ComputedShiftArrival {
  const { shift, clockInMinutesIST, monthlyLateMarksUsed, monthlyShortLeavesUsed } =
    params;

  const startMins = parseHHMMToMinutes(shift.startTimeIST) ?? 570;
  const endMins = parseHHMMToMinutes(shift.endTimeIST) ?? 1110;
  const shiftDuration =
    endMins > startMins ? endMins - startMins : endMins + 1440 - startMins;
  const targetBaseEndMins = startMins + shiftDuration;

  const earlyOpenMins =
    parseHHMMToMinutes(shift.earlyClockInOpenIST) ?? startMins - 10;
  const flexEndMins = parseHHMMToMinutes(shift.flexEndIST) ?? startMins + 15;
  const lateMarkEndMins =
    parseHHMMToMinutes(shift.lateMarkEndIST) ?? startMins + 30;

  // Before early lock window (e.g. < 09:00 AM) -> On Time
  if (clockInMinutesIST < earlyOpenMins) {
    return {
      arrivalCategory: "ON_TIME",
      compensationMinutesRequired: 0,
      requiredShiftEndMinutesIST: targetBaseEndMins,
      requiredShiftEndIST: `${formatMinutesToIst12h(targetBaseEndMins)} IST`,
      leaveDeductedDays: 0,
      isLateComing: false,
      isHalfDay: false,
      nextLateMarkNumber: null,
      nextShortLeaveNumber: null,
      escalatedFromLateMarks: false,
    };
  }

  // Reporting Flexibility Window (e.g., 09:20-09:45 Mon-Fri, 09:50-10:00 Sat)
  if (clockInMinutesIST <= flexEndMins) {
    const compMins = Math.max(0, clockInMinutesIST - startMins);
    const reqEnd = targetBaseEndMins + compMins;
    return {
      arrivalCategory: "FLEX_COMPENSATE",
      compensationMinutesRequired: compMins,
      requiredShiftEndMinutesIST: reqEnd,
      requiredShiftEndIST: `${formatMinutesToIst12h(reqEnd)} IST`,
      leaveDeductedDays: 0,
      isLateComing: false,
      isHalfDay: false,
      nextLateMarkNumber: null,
      nextShortLeaveNumber: null,
      escalatedFromLateMarks: false,
    };
  }

  // Late Mark Window (e.g., 09:46-10:00 Mon-Fri, 10:01-10:30 Sat)
  if (clockInMinutesIST <= lateMarkEndMins) {
    if (monthlyLateMarksUsed < MONTHLY_LATE_MARK_LIMIT) {
      const compMins = Math.max(0, clockInMinutesIST - startMins);
      const reqEnd = targetBaseEndMins + compMins;
      return {
        arrivalCategory: "LATE_MARK",
        compensationMinutesRequired: compMins,
        requiredShiftEndMinutesIST: reqEnd,
        requiredShiftEndIST: `${formatMinutesToIst12h(reqEnd)} IST`,
        leaveDeductedDays: 0,
        isLateComing: true,
        isHalfDay: false,
        nextLateMarkNumber: monthlyLateMarksUsed + 1,
        nextShortLeaveNumber: null,
        escalatedFromLateMarks: false,
      };
    }

    // Monthly 3-Late-Mark pool exhausted -> escalate to Short Leave or Auto Half-Day
    if (monthlyShortLeavesUsed < MONTHLY_SHORT_LEAVE_LIMIT) {
      return {
        arrivalCategory: "SHORT_LEAVE",
        compensationMinutesRequired: 0,
        requiredShiftEndMinutesIST: targetBaseEndMins,
        requiredShiftEndIST: `${formatMinutesToIst12h(targetBaseEndMins)} IST`,
        leaveDeductedDays: SHORT_LEAVE_DEDUCTION_DAYS,
        isLateComing: true,
        isHalfDay: false,
        nextLateMarkNumber: null,
        nextShortLeaveNumber: monthlyShortLeavesUsed + 1,
        escalatedFromLateMarks: true,
      };
    }

    return {
      arrivalCategory: "AUTO_HALF_DAY",
      compensationMinutesRequired: 0,
      requiredShiftEndMinutesIST: targetBaseEndMins,
      requiredShiftEndIST: `${formatMinutesToIst12h(targetBaseEndMins)} IST`,
      leaveDeductedDays: AUTO_HALF_DAY_DEDUCTION_DAYS,
      isLateComing: true,
      isHalfDay: true,
      nextLateMarkNumber: null,
      nextShortLeaveNumber: null,
      escalatedFromLateMarks: true,
    };
  }

  // Short Leave & Auto Half-Day Window (> lateMarkEndMins, e.g. 10:01 AM+ Mon-Fri, 10:31 AM+ Sat)
  if (monthlyShortLeavesUsed < MONTHLY_SHORT_LEAVE_LIMIT) {
    return {
      arrivalCategory: "SHORT_LEAVE",
      compensationMinutesRequired: 0,
      requiredShiftEndMinutesIST: targetBaseEndMins,
      requiredShiftEndIST: `${formatMinutesToIst12h(targetBaseEndMins)} IST`,
      leaveDeductedDays: SHORT_LEAVE_DEDUCTION_DAYS,
      isLateComing: true,
      isHalfDay: false,
      nextLateMarkNumber: null,
      nextShortLeaveNumber: monthlyShortLeavesUsed + 1,
      escalatedFromLateMarks: false,
    };
  }

  return {
    arrivalCategory: "AUTO_HALF_DAY",
    compensationMinutesRequired: 0,
    requiredShiftEndMinutesIST: targetBaseEndMins,
    requiredShiftEndIST: `${formatMinutesToIst12h(targetBaseEndMins)} IST`,
    leaveDeductedDays: AUTO_HALF_DAY_DEDUCTION_DAYS,
    isLateComing: true,
    isHalfDay: true,
    nextLateMarkNumber: null,
    nextShortLeaveNumber: null,
    escalatedFromLateMarks: false,
  };
}

/**
 * Idempotently seeds General Shift (Mon-Fri 09:30-18:30 IST) and Saturday Shift (Sat 10:00-18:00 IST).
 */
export async function ensureDefaultShifts(createdById?: string | null) {
  const existing = await db.shift.findMany({
    where: {
      name: { in: [DEFAULT_GENERAL_SHIFT_DEF.name, DEFAULT_SATURDAY_SHIFT_DEF.name] },
    },
    select: { id: true, name: true },
  });
  const names = new Set(existing.map((s) => s.name));

  if (!names.has(DEFAULT_GENERAL_SHIFT_DEF.name)) {
    await db.shift.upsert({
      where: { name: DEFAULT_GENERAL_SHIFT_DEF.name },
      update: {},
      create: {
        ...DEFAULT_GENERAL_SHIFT_DEF,
        createdById: createdById || null,
      },
    });
  }

  if (!names.has(DEFAULT_SATURDAY_SHIFT_DEF.name)) {
    await db.shift.upsert({
      where: { name: DEFAULT_SATURDAY_SHIFT_DEF.name },
      update: {},
      create: {
        ...DEFAULT_SATURDAY_SHIFT_DEF,
        createdById: createdById || null,
      },
    });
  } else {
    await db.shift.updateMany({
      where: {
        name: DEFAULT_SATURDAY_SHIFT_DEF.name,
        startTimeIST: "10:00",
        flexEndIST: "10:00",
      },
      data: {
        flexEndIST: "10:15",
      },
    });
  }
}

/**
 * Resolves the employee's active shift for a given IST date:
 * 1) Active employee-specific ShiftAssignment matching today's day of week
 * 2) Active global custom shift (applyToAll: true, isDefault: false) matching today's day of week
 * 3) Default shift (General Shift Mon-Fri, Saturday Shift Sat) matching today's day of week
 */
export async function resolveEmployeeActiveShift(
  employeeId: string,
  ist: IstDateTimeComponents = getIstComponents()
): Promise<ShiftScheduleInfo | null> {
  await ensureDefaultShifts();
  const dayCode = getIstDayCode(ist.dayOfWeek);

  const assignment = await db.shiftAssignment.findFirst({
    where: {
      employeeId,
      isActive: true,
      effectiveFrom: { lte: ist.normalizedDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: ist.normalizedDate } }],
      shift: {
        isActive: true,
        applicableDays: { has: dayCode },
      },
    },
    include: { shift: true },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });

  if (assignment?.shift) {
    return assignment.shift;
  }

  const globalCustomShift = await db.shift.findFirst({
    where: {
      isDefault: false,
      isActive: true,
      applyToAll: true,
      applicableDays: { has: dayCode },
    },
    orderBy: { updatedAt: "desc" },
  });

  if (globalCustomShift) {
    return globalCustomShift;
  }

  const defaultShift = await db.shift.findFirst({
    where: {
      isDefault: true,
      isActive: true,
      applicableDays: { has: dayCode },
    },
    orderBy: { createdAt: "asc" },
  });

  return defaultShift;
}

/**
 * Resolves the employee's primary configured shift (even on Sunday when no shift runs today)
 * so UI badges can still show their active schedule.
 */
export async function resolveEmployeeDisplayShift(
  employeeId: string,
  ist: IstDateTimeComponents = getIstComponents()
): Promise<ShiftScheduleInfo | null> {
  const todayShift = await resolveEmployeeActiveShift(employeeId, ist);
  if (todayShift) return todayShift;

  const fallbackAssignment = await db.shiftAssignment.findFirst({
    where: {
      employeeId,
      isActive: true,
      effectiveFrom: { lte: ist.normalizedDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: ist.normalizedDate } }],
      shift: { isActive: true },
    },
    include: { shift: true },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
  if (fallbackAssignment?.shift) return fallbackAssignment.shift;

  return db.shift.findFirst({
    where: { isDefault: true, isActive: true },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Counts IST calendar-month Late Marks, Short Leaves, Auto Half-Days, and Paid Leave remaining.
 */
export async function getMonthlyAttendanceQuotaSummary(
  employeeId: string,
  ist: IstDateTimeComponents = getIstComponents(),
  excludeDate?: Date
) {
  const startOfMonth = new Date(Date.UTC(ist.year, ist.month, 1));
  const endOfMonth = new Date(Date.UTC(ist.year, ist.month + 1, 0, 23, 59, 59, 999));

  const [monthAttendances, monthShortLeaveRequests, paidLeaveBalance] =
    await Promise.all([
      db.attendance.findMany({
        where: {
          employeeId,
          date: {
            gte: startOfMonth,
            lte: endOfMonth,
            ...(excludeDate ? { not: excludeDate } : {}),
          },
        },
        select: {
          id: true,
          date: true,
          arrivalCategory: true,
          autoShortLeaveId: true,
          isHalfDay: true,
        },
      }),
      db.leaveRequest.findMany({
        where: {
          employeeId,
          leaveType: "SHORT_LEAVE",
          startDate: { gte: startOfMonth, lte: endOfMonth },
          finalStatus: { not: "REJECTED" },
        },
        select: {
          id: true,
          startDate: true,
          durationHours: true,
        },
      }),
      db.leaveBalance.findUnique({
        where: {
          employeeId_leaveType_year: {
            employeeId,
            leaveType: "PAID_LEAVE",
            year: ist.year,
          },
        },
        select: {
          allocatedDays: true,
          usedDays: true,
          remainingDays: true,
        },
      }),
    ]);

  const lateMarksUsed = monthAttendances.filter(
    (a) => a.arrivalCategory === "LATE_MARK"
  ).length;

  const autoShortAtts = monthAttendances.filter(
    (a) => a.arrivalCategory === "SHORT_LEAVE"
  );
  const linkedShortIds = new Set(
    autoShortAtts
      .map((a) => a.autoShortLeaveId)
      .filter((id): id is string => Boolean(id))
  );
  const unlinkedShortRequests = monthShortLeaveRequests.filter((r) => {
    if (linkedShortIds.has(r.id)) return false;
    if (excludeDate) {
      const rKey = r.startDate.toISOString().slice(0, 10);
      const exKey = excludeDate.toISOString().slice(0, 10);
      if (rKey === exKey) return false;
    }
    return true;
  });

  const shortLeavesUsed = autoShortAtts.length + unlinkedShortRequests.length;
  const halfDaysThisMonth = monthAttendances.filter(
    (a) => a.arrivalCategory === "AUTO_HALF_DAY" || a.isHalfDay
  ).length;

  return {
    lateMarksUsed,
    lateMarksMax: MONTHLY_LATE_MARK_LIMIT,
    shortLeavesUsed,
    shortLeavesMax: MONTHLY_SHORT_LEAVE_LIMIT,
    halfDaysThisMonth,
    paidLeaveRemaining: paidLeaveBalance?.remainingDays ?? 12,
    paidLeaveAllocated: paidLeaveBalance?.allocatedDays ?? 12,
    paidLeaveUsed: paidLeaveBalance?.usedDays ?? 0,
  };
}
