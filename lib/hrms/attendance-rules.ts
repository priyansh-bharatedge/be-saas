import {
  ApprovalStatus,
  AttendanceStatus,
  CalendarEventType,
  LeaveType,
  NotificationType,
  SystemRole,
} from "@prisma/client";
import { db } from "@/lib/db";
import { createNotification, notifyHRAdmins } from "@/lib/actions/notifications";
import {
  ArrivalCategory,
  computeShiftArrivalDecision,
  evaluateShiftEarlyLock,
  formatHHMMToIst12h,
  getMonthlyAttendanceQuotaSummary,
  MONTHLY_LATE_MARK_LIMIT,
  MONTHLY_SHORT_LEAVE_LIMIT,
  resolveEmployeeActiveShift,
} from "@/lib/hrms/shifts";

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
  blocked: boolean;
  blockError?: string;
  status: AttendanceStatus;
  isLateComing: boolean;
  isHalfDay: boolean;
  lateReason: string | null;
  autoShortLeaveId: string | null;
  lopDays: number;
  shiftId: string | null;
  shiftName: string | null;
  arrivalCategory: ArrivalCategory;
  compensationMinutesRequired: number;
  requiredShiftEndIST: string | null;
  leaveDeductedAmount: number;
  leaveDeductionApplied: boolean;
}

/**
 * Evaluates BharatEdge's shift-aware IST (Asia/Kolkata) clock-in, reporting flexibility,
 * Late Mark (3/mo), Short Leave (2/mo, 0.25d leave deduction), Auto Half-Day (0.5d leave deduction),
 * and automated notifications on the employee's first Clock-In of the day.
 */
export async function evaluateMorningClockInRule(params: {
  employeeId: string;
  employeeName?: string;
  employeeDepartment?: string;
  employeeWorkEmail: string;
  employeeBranch: string;
  teamLeaderId?: string | null;
  alreadyLeaveDeductionApplied?: boolean;
  now: Date;
  ist: IstDateTimeComponents;
}): Promise<MorningClockInEvaluation> {
  const {
    employeeId,
    employeeName = "Staff Member",
    employeeDepartment = "",
    employeeWorkEmail,
    employeeBranch,
    teamLeaderId,
    alreadyLeaveDeductionApplied = false,
    now,
    ist,
  } = params;

  const activeShift = await resolveEmployeeActiveShift(employeeId, ist);

  // 0. Enforce Early Block window BEFORE checking holidays/anything else for active shifts
  const earlyLock = evaluateShiftEarlyLock(activeShift, ist);
  if (earlyLock.isBlocked && earlyLock.message) {
    return {
      blocked: true,
      blockError: earlyLock.message,
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
      shiftId: activeShift?.id || null,
      shiftName: activeShift?.name || null,
      arrivalCategory: "ON_TIME",
      compensationMinutesRequired: 0,
      requiredShiftEndIST: activeShift
        ? `${formatHHMMToIst12h(activeShift.endTimeIST)} IST`
        : null,
      leaveDeductedAmount: 0,
      leaveDeductionApplied: false,
    };
  }

  const baseShiftEndIST = activeShift
    ? `${formatHHMMToIst12h(activeShift.endTimeIST)} IST`
    : "06:30 PM IST";

  // 1. Skip if no shift applies today (e.g. Sunday unless custom Sunday shift is assigned)
  if (!activeShift) {
    return {
      blocked: false,
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
      shiftId: null,
      shiftName: null,
      arrivalCategory: "ON_TIME",
      compensationMinutesRequired: 0,
      requiredShiftEndIST: null,
      leaveDeductedAmount: 0,
      leaveDeductionApplied: false,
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
      blocked: false,
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
      shiftId: activeShift.id,
      shiftName: activeShift.name,
      arrivalCategory: "ON_TIME",
      compensationMinutesRequired: 0,
      requiredShiftEndIST: baseShiftEndIST,
      leaveDeductedAmount: 0,
      leaveDeductionApplied: false,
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
      blocked: false,
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
      shiftId: activeShift.id,
      shiftName: activeShift.name,
      arrivalCategory: "ON_TIME",
      compensationMinutesRequired: 0,
      requiredShiftEndIST: baseShiftEndIST,
      leaveDeductedAmount: 0,
      leaveDeductionApplied: false,
    };
  }

  // 4. Evaluate IST shift arrival rules + monthly pools (excluding today's record if re-evaluating)
  const monthlySummary = await getMonthlyAttendanceQuotaSummary(
    employeeId,
    ist,
    ist.normalizedDate
  );

  const decision = computeShiftArrivalDecision({
    shift: activeShift,
    clockInMinutesIST: ist.minutesSinceMidnight,
    monthlyLateMarksUsed: monthlySummary.lateMarksUsed,
    monthlyShortLeavesUsed: monthlySummary.shortLeavesUsed,
  });

  const dateLabel = ist.normalizedDate.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  // Case A: ON_TIME
  if (decision.arrivalCategory === "ON_TIME") {
    return {
      blocked: false,
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: null,
      autoShortLeaveId: null,
      lopDays: 0,
      shiftId: activeShift.id,
      shiftName: activeShift.name,
      arrivalCategory: "ON_TIME",
      compensationMinutesRequired: 0,
      requiredShiftEndIST: decision.requiredShiftEndIST,
      leaveDeductedAmount: 0,
      leaveDeductionApplied: false,
    };
  }

  // Case B: FLEX_COMPENSATE (Reporting Flexibility Window)
  if (decision.arrivalCategory === "FLEX_COMPENSATE") {
    const flexNote =
      decision.compensationMinutesRequired > 0
        ? `Flex Arrival (+${decision.compensationMinutesRequired}m compensation until ${decision.requiredShiftEndIST})`
        : null;
    return {
      blocked: false,
      status: AttendanceStatus.PRESENT,
      isLateComing: false,
      isHalfDay: false,
      lateReason: flexNote,
      autoShortLeaveId: null,
      lopDays: 0,
      shiftId: activeShift.id,
      shiftName: activeShift.name,
      arrivalCategory: "FLEX_COMPENSATE",
      compensationMinutesRequired: decision.compensationMinutesRequired,
      requiredShiftEndIST: decision.requiredShiftEndIST,
      leaveDeductedAmount: 0,
      leaveDeductionApplied: false,
    };
  }

  // Case C: LATE_MARK (Monthly Pool: 3 Late Marks per month, zero leave deduction)
  if (decision.arrivalCategory === "LATE_MARK") {
    const markNum = decision.nextLateMarkNumber ?? 1;
    const reasonText = `Late Mark (${markNum}/${MONTHLY_LATE_MARK_LIMIT} this month) — Clock-in at ${ist.timeStr12h} IST • Complete shift until ${decision.requiredShiftEndIST}`;

    await createNotification({
      recipientUserId: employeeId,
      recipientEmail: employeeWorkEmail,
      title: `Late Mark (${markNum}/${MONTHLY_LATE_MARK_LIMIT}) Recorded`,
      message: `Late Mark (${markNum}/${MONTHLY_LATE_MARK_LIMIT} this month) recorded for ${dateLabel} at ${ist.timeStr12h} IST. Please complete your shift until ${decision.requiredShiftEndIST}.`,
      type: NotificationType.WARNING,
      actionUrl: "/hrms/attendance",
    });

    return {
      blocked: false,
      status: AttendanceStatus.LATE_COMING,
      isLateComing: true,
      isHalfDay: false,
      lateReason: reasonText,
      autoShortLeaveId: null,
      lopDays: 0,
      shiftId: activeShift.id,
      shiftName: activeShift.name,
      arrivalCategory: "LATE_MARK",
      compensationMinutesRequired: decision.compensationMinutesRequired,
      requiredShiftEndIST: decision.requiredShiftEndIST,
      leaveDeductedAmount: 0,
      leaveDeductionApplied: false,
    };
  }

  // Atomic Leave Deduction Helper (Idempotency guard prevents double deduction on same date)
  const runLeaveDeductionTx = async (amount: number, reasonPrefix: string) => {
    if (alreadyLeaveDeductionApplied) {
      return {
        lopDays: 0,
        deducted: 0,
        remainingAfter: monthlySummary.paidLeaveRemaining,
        note: "Leave balance already synced for today",
      };
    }

    return db.$transaction(async (tx) => {
      let balance = await tx.leaveBalance.findUnique({
        where: {
          employeeId_leaveType_year: {
            employeeId,
            leaveType: LeaveType.PAID_LEAVE,
            year: ist.year,
          },
        },
      });

      if (!balance) {
        balance = await tx.leaveBalance.create({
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

      if (balance.remainingDays >= amount) {
        const prevRemaining = balance.remainingDays;
        const newRemaining = Number((balance.remainingDays - amount).toFixed(2));
        const newUsed = Number((balance.usedDays + amount).toFixed(2));

        await tx.leaveBalance.update({
          where: { id: balance.id },
          data: {
            usedDays: newUsed,
            remainingDays: newRemaining,
            lastAdjustedAt: now,
            lastAdjustmentReason: reasonPrefix,
          },
        });

        await tx.leaveAdjustmentLog.create({
          data: {
            employeeId,
            leaveType: LeaveType.PAID_LEAVE,
            previousBalance: prevRemaining,
            newBalance: newRemaining,
            adjustmentAmount: -amount,
            unit: "DAYS",
            reason: reasonPrefix,
            adjustedById: employeeId,
          },
        });

        return {
          lopDays: 0,
          deducted: amount,
          remainingAfter: newRemaining,
          note: `${amount} day deducted from Leave Balance (Remaining: ${newRemaining})`,
        };
      }

      return {
        lopDays: amount,
        deducted: 0,
        remainingAfter: balance.remainingDays,
        note: `${amount} LOP recorded (Paid Leave balance ${balance.remainingDays})`,
      };
    });
  };

  // Case D: SHORT_LEAVE (0.25 day leave deduction, Monthly Pool: 2 Short Leaves/month)
  if (decision.arrivalCategory === "SHORT_LEAVE") {
    const shortNum = decision.nextShortLeaveNumber ?? 1;
    const escalatedTag = decision.escalatedFromLateMarks
      ? " (3/3 Late Marks exhausted)"
      : "";
    const baseReason = `Auto Short Leave (${shortNum}/${MONTHLY_SHORT_LEAVE_LIMIT} this month)${escalatedTag} — Clock-in at ${ist.timeStr12h} IST`;

    const lateMinutes = Math.max(
      1,
      ist.minutesSinceMidnight - (Math.round(Number(activeShift.flexEndIST.split(":")[0]) * 60 + Number(activeShift.flexEndIST.split(":")[1])) || 585)
    );
    const lateWindowHours = Math.max(0.05, Number((lateMinutes / 60).toFixed(2)));

    const deduction = await runLeaveDeductionTx(0.25, baseReason);

    let autoShortLeaveId: string | null = null;
    if (!alreadyLeaveDeductionApplied) {
      const autoShortLeave = await db.$transaction(async (tx) => {
        const req = await tx.leaveRequest.create({
          data: {
            employeeId,
            leaveType: LeaveType.SHORT_LEAVE,
            startDate: ist.normalizedDate,
            endDate: ist.normalizedDate,
            totalDays: 0.25,
            startTime: activeShift.flexEndIST,
            endTime: ist.timeStr24h,
            durationHours: lateWindowHours,
            reason: `${baseReason} • ${deduction.note}`,
            tlStatus: ApprovalStatus.APPROVED,
            hrStatus: ApprovalStatus.APPROVED,
            finalStatus: ApprovalStatus.APPROVED,
          },
        });

        const existingShortBal = await tx.leaveBalance.findUnique({
          where: {
            employeeId_leaveType_year: {
              employeeId,
              leaveType: LeaveType.SHORT_LEAVE,
              year: ist.year,
            },
          },
        });
        const prevHours = existingShortBal?.monthlyShortHours ?? 0;

        await tx.leaveBalance.upsert({
          where: {
            employeeId_leaveType_year: {
              employeeId,
              leaveType: LeaveType.SHORT_LEAVE,
              year: ist.year,
            },
          },
          update: {
            monthlyShortLeaves: shortNum,
            monthlyShortHours: Number((prevHours + lateWindowHours).toFixed(2)),
          },
          create: {
            employeeId,
            leaveType: LeaveType.SHORT_LEAVE,
            year: ist.year,
            allocatedDays: 0,
            usedDays: 0,
            remainingDays: 0,
            monthlyShortLeaves: shortNum,
            monthlyShortHours: Number(lateWindowHours.toFixed(2)),
          },
        });

        return req;
      });
      autoShortLeaveId = autoShortLeave.id;
    }

    const fullReason = `${baseReason} • ${deduction.note}`;

    await Promise.all([
      createNotification({
        recipientUserId: employeeId,
        recipientEmail: employeeWorkEmail,
        title: `Auto Short Leave (${shortNum}/${MONTHLY_SHORT_LEAVE_LIMIT}) Applied`,
        message: `Auto Short Leave (${shortNum}/${MONTHLY_SHORT_LEAVE_LIMIT} this month) recorded for ${dateLabel} at ${ist.timeStr12h} IST. ${
          deduction.deducted > 0
            ? `0.25 day deducted from your Leave Balance (Remaining: ${deduction.remainingAfter}).`
            : deduction.note
        }`,
        type: NotificationType.WARNING,
        actionUrl: "/hrms/leave",
      }),
      notifyHRAdmins({
        title: `Auto Short Leave (${shortNum}/${MONTHLY_SHORT_LEAVE_LIMIT}): ${employeeName}`,
        message: `${employeeName}${
          employeeDepartment ? ` (${employeeDepartment})` : ""
        } clocked in at ${ist.timeStr12h} IST on ${dateLabel} (${activeShift.name}). ${baseReason}. ${deduction.note}.`,
        type: NotificationType.WARNING,
        actionUrl: "/hrms/attendance",
      }),
    ]);

    return {
      blocked: false,
      status: AttendanceStatus.LATE_COMING,
      isLateComing: true,
      isHalfDay: false,
      lateReason: fullReason,
      autoShortLeaveId,
      lopDays: deduction.lopDays,
      shiftId: activeShift.id,
      shiftName: activeShift.name,
      arrivalCategory: "SHORT_LEAVE",
      compensationMinutesRequired: 0,
      requiredShiftEndIST: decision.requiredShiftEndIST,
      leaveDeductedAmount: deduction.deducted,
      leaveDeductionApplied: true,
    };
  }

  // Case E: AUTO_HALF_DAY (0.5 day leave deduction, 2/2 monthly Short Leaves exhausted)
  const baseHalfDayReason = `Auto Half-Day recorded for ${dateLabel} (${MONTHLY_SHORT_LEAVE_LIMIT}/${MONTHLY_SHORT_LEAVE_LIMIT} monthly Short Leaves exhausted) — Clock-in at ${ist.timeStr12h} IST`;
  const halfDayDeduction = await runLeaveDeductionTx(0.5, baseHalfDayReason);
  const fullHalfDayReason = `${baseHalfDayReason} • ${halfDayDeduction.note}`;

  const hodRecipients = employeeDepartment
    ? await db.employee.findMany({
        where: {
          status: "ACTIVE",
          systemRole: SystemRole.HOD,
          department: { equals: employeeDepartment, mode: "insensitive" },
          id: { not: employeeId },
        },
        select: { id: true },
      })
    : [];

  const notifTasks: Promise<unknown>[] = [
    createNotification({
      recipientUserId: employeeId,
      recipientEmail: employeeWorkEmail,
      title: "Auto Half-Day Recorded",
      message: `Auto Half-Day recorded for ${dateLabel} (2/2 monthly Short Leaves exhausted). ${
        halfDayDeduction.deducted > 0
          ? `0.5 day deducted from your Leave Balance (Remaining: ${halfDayDeduction.remainingAfter}).`
          : halfDayDeduction.note
      }`,
      type: NotificationType.WARNING,
      actionUrl: "/hrms/leave",
    }),
    notifyHRAdmins({
      title: `Auto Half-Day Recorded: ${employeeName}`,
      message: `${employeeName}${
        employeeDepartment ? ` (${employeeDepartment})` : ""
      } received an Auto Half-Day on ${dateLabel} at ${ist.timeStr12h} IST (2/2 monthly Short Leaves exhausted). ${halfDayDeduction.note}.`,
      type: NotificationType.WARNING,
      actionUrl: "/hrms/attendance",
    }),
  ];

  if (teamLeaderId && teamLeaderId !== employeeId) {
    notifTasks.push(
      createNotification({
        recipientUserId: teamLeaderId,
        title: `Team Auto Half-Day Alert: ${employeeName}`,
        message: `${employeeName} received an Auto Half-Day for ${dateLabel} at ${ist.timeStr12h} IST (2/2 monthly Short Leaves exhausted). ${halfDayDeduction.note}.`,
        type: NotificationType.WARNING,
        actionUrl: "/hrms/attendance",
      })
    );
  }

  for (const hod of hodRecipients) {
    if (hod.id !== teamLeaderId) {
      notifTasks.push(
        createNotification({
          recipientUserId: hod.id,
          title: `Dept Auto Half-Day Alert: ${employeeName}`,
          message: `${employeeName} (${employeeDepartment}) received an Auto Half-Day for ${dateLabel} at ${ist.timeStr12h} IST (2/2 monthly Short Leaves exhausted). ${halfDayDeduction.note}.`,
          type: NotificationType.WARNING,
          actionUrl: "/hrms/attendance",
        })
      );
    }
  }

  await Promise.all(notifTasks);

  return {
    blocked: false,
    status: AttendanceStatus.HALF_DAY,
    isLateComing: true,
    isHalfDay: true,
    lateReason: fullHalfDayReason,
    autoShortLeaveId: null,
    lopDays: halfDayDeduction.lopDays,
    shiftId: activeShift.id,
    shiftName: activeShift.name,
    arrivalCategory: "AUTO_HALF_DAY",
    compensationMinutesRequired: 0,
    requiredShiftEndIST: decision.requiredShiftEndIST,
    leaveDeductedAmount: halfDayDeduction.deducted,
    leaveDeductionApplied: true,
  };
}
