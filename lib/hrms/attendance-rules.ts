import {
  ApprovalStatus,
  AttendanceStatus,
  CalendarEventType,
  LeaveType,
  NotificationType,
} from "@prisma/client";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/actions/notifications";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface IstDateTimeComponents {
  year: number;
  month: number; // 0-indexed (0..11)
  day: number;
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  hours: number;
  minutes: number;
  minutesSinceMidnight: number;
  normalizedDate: Date; // UTC midnight representing IST calendar date
  timeStr24h: string; // "HH:MM"
  timeStr12h: string; // "hh:mm AM/PM"
}

/**
 * Extracts exact wall-clock date/time components in IST (Asia/Kolkata).
 */
export function getIstComponents(now: Date = new Date()): IstDateTimeComponents {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth();
  const day = ist.getUTCDate();
  const dayOfWeek = ist.getUTCDay();
  const hours = ist.getUTCHours();
  const minutes = ist.getUTCMinutes();
  const minutesSinceMidnight = hours * 60 + minutes;
  const normalizedDate = new Date(Date.UTC(year, month, day));

  const timeStr24h = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  const period = hours >= 12 ? "PM" : "AM";
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  const timeStr12h = `${String(h12).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${period}`;

  return {
    year,
    month,
    day,
    dayOfWeek,
    hours,
    minutes,
    minutesSinceMidnight,
    normalizedDate,
    timeStr24h,
    timeStr12h,
  };
}

/**
 * Detects mobile or tablet devices from HTTP request headers.
 */
export function isMobileRequestHeaders(
  userAgent: string | null | undefined,
  secChUaMobile: string | null | undefined
): boolean {
  if (secChUaMobile === "?1") {
    return true;
  }
  const ua = userAgent || "";
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet|Silk|Kindle/i.test(
    ua
  );
}

/**
 * Normalizes a branch string to match standardized branch names cleanly.
 */
export function normalizeBranchKey(branch?: string | null): string {
  const lower = (branch || "").toLowerCase();
  if (lower.includes("ahmedabad") || lower.includes("head")) return "ahmedabad";
  if (lower.includes("jaipur")) return "jaipur";
  if (lower.includes("chennai")) return "chennai";
  return lower.trim();
}

/**
 * Checks whether a calendar holiday applies to a specific employee's branch.
 */
export function doesEventApplyToBranch(
  targetBranches: string | null | undefined,
  employeeBranch: string | null | undefined
): boolean {
  const raw = (targetBranches || "ALL").trim();
  if (!raw || raw.toUpperCase() === "ALL") return true;

  const empKey = normalizeBranchKey(employeeBranch);
  if (!empKey) return true;

  const targets = raw.split(",").map((b) => normalizeBranchKey(b));
  return targets.some((t) => t === "all" || t === empKey);
}

export interface MorningClockInEvaluation {
  status: AttendanceStatus;
  isLateComing: boolean;
  isHalfDay: boolean;
  lateReason: string | null;
  autoShortLeaveId: string | null;
  lopDays: number;
}

/**
 * Evaluates BharatEdge's deterministic morning late-coming & half-day rule (IST / Asia/Kolkata)
 * on the employee's first Clock-In of the day.
 *
 * Rules:
 * - Skips if weekend (Sunday), branch holiday, or already overridden by approved Attendance Regularization.
 * - <= 09:45 AM IST: PRESENT
 * - 09:46 AM - 11:00 AM IST: LATE_COMING; auto-apply SHORT_LEAVE if monthly quota (max 2, max 3.0 hrs) allows;
 *   otherwise mark HALF_DAY and deduct 0.5 PAID_LEAVE (or 0.5 LOP if Paid Leave balance is 0).
 * - > 11:00 AM IST: Bypass Short Leave; mark HALF_DAY and deduct 0.5 PAID_LEAVE (or 0.5 LOP).
 */
export async function evaluateMorningClockInRule(params: {
  employeeId: string;
  employeeWorkEmail: string;
  employeeBranch: string;
  now: Date;
  ist: IstDateTimeComponents;
}): Promise<MorningClockInEvaluation> {
  const { employeeId, employeeWorkEmail, employeeBranch, now, ist } = params;

  // 1. Skip weekend (Sunday in IST, matching Mon-Sat working calendar)
  if (ist.dayOfWeek === 0) {
    return {
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
    };
  }

  // 2. Skip branch holiday
  const holidaysOnDate = await db.calendarEvent.findMany({
    where: {
      date: ist.normalizedDate,
      type: CalendarEventType.HOLIDAY,
    },
    select: { title: true, targetBranches: true },
  });

  const applicableHoliday = holidaysOnDate.find((h) =>
    doesEventApplyToBranch(h.targetBranches, employeeBranch)
  );
  if (applicableHoliday) {
    return {
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
    };
  }

  // 3. Skip if already overridden by an approved Attendance Regularization
  const approvedRegularization = await db.attendanceRegularization.findFirst({
    where: {
      employeeId,
      date: ist.normalizedDate,
      status: ApprovalStatus.APPROVED,
    },
    select: { id: true },
  });
  if (approvedRegularization) {
    return {
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
    };
  }

  // Thresholds in minutes since midnight IST
  const ON_TIME_CUTOFF = 9 * 60 + 45; // 09:45 AM = 585
  const SHORT_LEAVE_CUTOFF = 11 * 60; // 11:00 AM = 660

  // Up to 09:45 AM IST -> Normal PRESENT
  if (ist.minutesSinceMidnight <= ON_TIME_CUTOFF) {
    return {
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
    };
  }

  // Helper to apply 0.5 day Paid Leave deduction (or 0.5 LOP if Paid Leave balance is 0)
  const applyHalfDayDeduction = async (reasonPrefix: string) => {
    let balance = await db.leaveBalance.findUnique({
      where: {
        employeeId_leaveType_year: {
          employeeId,
          leaveType: LeaveType.PAID_LEAVE,
          year: ist.year,
        },
      },
    });

    if (!balance) {
      balance = await db.leaveBalance.create({
        data: {
          employeeId,
          leaveType: LeaveType.PAID_LEAVE,
          year: ist.year,
          allocatedDays: 12,
          usedDays: 0,
          remainingDays: 12,
          accruedDays: Math.min(12, ist.month + 1),
        },
      });
    }

    if (balance.remainingDays >= 0.5) {
      const prevRemaining = balance.remainingDays;
      const newRemaining = Number((balance.remainingDays - 0.5).toFixed(2));
      const newUsed = Number((balance.usedDays + 0.5).toFixed(2));

      await db.leaveBalance.update({
        where: { id: balance.id },
        data: {
          usedDays: newUsed,
          remainingDays: newRemaining,
          lastAdjustedAt: now,
          lastAdjustmentReason: reasonPrefix,
        },
      });

      await db.leaveAdjustmentLog.create({
        data: {
          employeeId,
          leaveType: LeaveType.PAID_LEAVE,
          previousBalance: prevRemaining,
          newBalance: newRemaining,
          adjustmentAmount: -0.5,
          unit: "DAYS",
          reason: reasonPrefix,
          adjustedById: employeeId,
        },
      });

      return { lopDays: 0, note: "0.5 Paid Leave deducted" };
    }

    return { lopDays: 0.5, note: "0.5 LOP recorded (Paid Leave balance 0)" };
  };

  // Between 09:46 AM and 11:00 AM IST -> Try Short Leave, else Half-Day
  if (ist.minutesSinceMidnight <= SHORT_LEAVE_CUTOFF) {
    const startOfMonth = new Date(Date.UTC(ist.year, ist.month, 1));
    const endOfMonth = new Date(Date.UTC(ist.year, ist.month + 1, 0, 23, 59, 59, 999));

    const monthShortLeaves = await db.leaveRequest.findMany({
      where: {
        employeeId,
        leaveType: LeaveType.SHORT_LEAVE,
        startDate: { gte: startOfMonth, lte: endOfMonth },
        finalStatus: { not: ApprovalStatus.REJECTED },
      },
    });

    const usedShortCount = monthShortLeaves.length;
    const usedShortHours = Number(
      monthShortLeaves.reduce((sum, r) => sum + (r.durationHours || 0), 0).toFixed(2)
    );
    const lateMinutes = ist.minutesSinceMidnight - ON_TIME_CUTOFF;
    const lateWindowHours = Math.max(0.05, Number((lateMinutes / 60).toFixed(2)));

    if (usedShortCount < 2 && usedShortHours + lateWindowHours <= 3.0) {
      const nextShortNumber = usedShortCount + 1;
      const reasonText = `Auto Short Leave #${nextShortNumber} — Late Clock-in at ${ist.timeStr12h}`;

      const autoShortLeave = await db.leaveRequest.create({
        data: {
          employeeId,
          leaveType: LeaveType.SHORT_LEAVE,
          startDate: ist.normalizedDate,
          endDate: ist.normalizedDate,
          totalDays: 0,
          startTime: "09:45",
          endTime: ist.timeStr24h,
          durationHours: lateWindowHours,
          reason: reasonText,
          tlStatus: ApprovalStatus.APPROVED,
          hrStatus: ApprovalStatus.APPROVED,
          finalStatus: ApprovalStatus.APPROVED,
        },
      });

      const newShortCount = nextShortNumber;
      const newShortHours = Number((usedShortHours + lateWindowHours).toFixed(2));

      await db.leaveBalance.upsert({
        where: {
          employeeId_leaveType_year: {
            employeeId,
            leaveType: LeaveType.SHORT_LEAVE,
            year: ist.year,
          },
        },
        update: {
          monthlyShortLeaves: newShortCount,
          monthlyShortHours: newShortHours,
        },
        create: {
          employeeId,
          leaveType: LeaveType.SHORT_LEAVE,
          year: ist.year,
          allocatedDays: 0,
          usedDays: 0,
          remainingDays: 0,
          monthlyShortLeaves: newShortCount,
          monthlyShortHours: newShortHours,
        },
      });

      await createNotification({
        recipientUserId: employeeId,
        recipientEmail: employeeWorkEmail,
        title: `Auto Short Leave #${nextShortNumber} Applied`,
        message: `${reasonText}. Remaining Short Leaves this month: ${Math.max(
          0,
          2 - newShortCount
        )} (${Math.max(0, Number((3.0 - newShortHours).toFixed(2)))} hrs).`,
        type: NotificationType.WARNING,
        actionUrl: "/hrms/attendance",
      });

      return {
        status: AttendanceStatus.LATE_COMING,
        isLateComing: true,
        isHalfDay: false,
        lateReason: reasonText,
        autoShortLeaveId: autoShortLeave.id,
        lopDays: 0,
      };
    }

    // Short Leaves exhausted or insufficient hours -> Mark HALF_DAY
    const baseReason = `Auto Half-Day — Late Clock-in at ${ist.timeStr12h} (Short Leaves exhausted)`;
    const { lopDays, note } = await applyHalfDayDeduction(baseReason);
    const fullReason = `${baseReason} • ${note}`;

    await createNotification({
      recipientUserId: employeeId,
      recipientEmail: employeeWorkEmail,
      title: "Auto Half-Day Marked (Late Arrival)",
      message: `${fullReason}.`,
      type: NotificationType.WARNING,
      actionUrl: "/hrms/attendance",
    });

    return {
      status: AttendanceStatus.HALF_DAY,
      isLateComing: true,
      isHalfDay: true,
      lateReason: fullReason,
      autoShortLeaveId: null,
      lopDays,
    };
  }

  // After 11:00 AM IST -> Always mark HALF_DAY (bypass Short Leave)
  const baseReason = `Auto Half-Day — Clock-in after 11:00 AM (${ist.timeStr12h})`;
  const { lopDays, note } = await applyHalfDayDeduction(baseReason);
  const fullReason = `${baseReason} • ${note}`;

  await createNotification({
    recipientUserId: employeeId,
    recipientEmail: employeeWorkEmail,
    title: "Auto Half-Day Marked (After 11:00 AM)",
    message: `${fullReason}.`,
    type: NotificationType.WARNING,
    actionUrl: "/hrms/attendance",
  });

  return {
    status: AttendanceStatus.HALF_DAY,
    isLateComing: true,
    isHalfDay: true,
    lateReason: fullReason,
    autoShortLeaveId: null,
    lopDays,
  };
}
