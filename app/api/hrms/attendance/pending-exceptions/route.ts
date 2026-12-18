import { NextResponse } from "next/server";
import { ApprovalStatus, CalendarEventType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { doesEventApplyToBranch, getIstComponents } from "@/lib/hrms/attendance-rules";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const now = new Date();
    const istNow = getIstComponents(now);
    const todayDate = istNow.normalizedDate;
    const lookbackStart = new Date(todayDate.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [employee, priorAttendances, existingRegs, existingLeaves, holidays] =
      await Promise.all([
        db.employee.findUnique({
          where: { id: user.id },
          select: { id: true, branch: true },
        }),
        db.attendance.findMany({
          where: {
            employeeId: user.id,
            date: { gte: lookbackStart, lt: todayDate },
          },
          orderBy: { date: "desc" },
          select: {
            id: true,
            date: true,
            clockInTime: true,
            clockOutTime: true,
            status: true,
            arrivalCategory: true,
            attendanceFlag: true,
            regularizationStatus: true,
            isLateComing: true,
            isHalfDay: true,
            lateReason: true,
          },
        }),
        db.attendanceRegularization.findMany({
          where: {
            employeeId: user.id,
            date: { gte: lookbackStart, lt: todayDate },
            status: { in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED] },
          },
          select: { date: true },
        }),
        db.leaveRequest.findMany({
          where: {
            employeeId: user.id,
            startDate: { gte: lookbackStart, lt: todayDate },
            finalStatus: { in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED] },
          },
          select: { startDate: true, endDate: true },
        }),
        db.calendarEvent.findMany({
          where: {
            date: { gte: lookbackStart, lt: todayDate },
            type: CalendarEventType.HOLIDAY,
          },
          select: { date: true, targetBranches: true },
        }),
      ]);

    const regDateSet = new Set(
      existingRegs.map((r) => r.date.toISOString().slice(0, 10))
    );
    const holidayDateSet = new Set(
      holidays
        .filter((h) => doesEventApplyToBranch(h.targetBranches, employee?.branch))
        .map((h) => h.date.toISOString().slice(0, 10))
    );

    const hasApprovedOrPendingLeave = (dateKey: string) =>
      existingLeaves.some((l) => {
        const s = l.startDate.toISOString().slice(0, 10);
        const e = l.endDate.toISOString().slice(0, 10);
        return dateKey >= s && dateKey <= e;
      });

    // Count monthly LATE_MARK occurrences per YYYY-MM to know when >3/month was exceeded
    const lateCountByMonth = new Map<string, number>();
    for (const att of priorAttendances) {
      if (att.arrivalCategory === "LATE_MARK" || att.attendanceFlag === "LATE_LOGIN") {
        const ym = att.date.toISOString().slice(0, 7);
        lateCountByMonth.set(ym, (lateCountByMonth.get(ym) || 0) + 1);
      }
    }

    const exceptions = [];
    for (const att of priorAttendances) {
      const dateKey = att.date.toISOString().slice(0, 10);
      const dayOfWeek = att.date.getUTCDay();
      if (dayOfWeek === 0) continue; // Skip Sunday
      if (holidayDateSet.has(dateKey)) continue;
      if (
        att.regularizationStatus === "PENDING" ||
        att.regularizationStatus === "APPROVED"
      ) {
        continue;
      }
      if (regDateSet.has(dateKey) || hasApprovedOrPendingLeave(dateKey)) continue;

      const isMissedPunchOut = Boolean(att.clockInTime && !att.clockOutTime);
      const isShortLeaveReq =
        att.attendanceFlag === "SHORT_LEAVE_REQUIRED" ||
        att.arrivalCategory === "SHORT_LEAVE";
      const isHalfDayReq =
        att.attendanceFlag === "HALF_DAY_REQUIRED" ||
        att.arrivalCategory === "AUTO_HALF_DAY" ||
        att.isHalfDay;
      const ym = dateKey.slice(0, 7);
      const isExceededLateLogin =
        (att.attendanceFlag === "LATE_LOGIN" || att.arrivalCategory === "LATE_MARK") &&
        (lateCountByMonth.get(ym) || 0) > 3;

      if (!isMissedPunchOut && !isShortLeaveReq && !isHalfDayReq && !isExceededLateLogin) {
        continue;
      }

      const flag = isMissedPunchOut
        ? "MISSED_PUNCH_OUT"
        : isHalfDayReq
          ? "HALF_DAY_REQUIRED"
          : isShortLeaveReq
            ? "SHORT_LEAVE_REQUIRED"
            : "LATE_LOGIN";

      exceptions.push({
        id: att.id,
        date: dateKey,
        dateLabel: att.date.toLocaleDateString("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        clockInTime: att.clockInTime ? att.clockInTime.toISOString() : null,
        clockInLabel: att.clockInTime
          ? att.clockInTime.toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            })
          : null,
        clockOutTime: att.clockOutTime ? att.clockOutTime.toISOString() : null,
        flag,
        reason: att.lateReason || null,
      });
    }

    return NextResponse.json(
      { success: true, count: exceptions.length, exceptions },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to check pending exceptions.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
