import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AttendanceStatus, SystemRole, TrackerStatus } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const StatusOptionEnum = z.enum([
  "PRESENT",
  "ABSENT",
  "HALF_DAY",
  "SHORT_LEAVE",
  "ON_LEAVE",
  "WEEK_OFF",
  "HOLIDAY",
]);

const OverrideSchema = z.object({
  attendanceId: z.string().min(1).optional().nullable(),
  employeeId: z.string().min(1, "Employee is required"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  statusOption: StatusOptionEnum,
  isLateComing: z.boolean().optional(),
  isShortLeave: z.boolean().optional(),
  clockInTime: z.string().nullable().optional(),
  clockOutTime: z.string().nullable().optional(),
  isShiftOngoing: z.boolean().optional().default(false),
  totalBreakMinutes: z.coerce.number().int().min(0).max(720).default(0),
  totalActiveHours: z.coerce.number().min(0).max(24).nullable().optional(),
  manualHoursOverride: z.boolean().optional().default(false),
});

function isStrictSuperAdmin(user: Awaited<ReturnType<typeof getCurrentUser>>): boolean {
  if (!user) return false;
  return user.systemRole === SystemRole.SUPER_ADMIN && isSuperAdminUser(user);
}

/**
 * Parses a YYYY-MM-DD calendar date into UTC midnight (@db.Date normalized date).
 */
function parseNormalizedIstDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/**
 * Parses either "HH:MM" (IST wall-clock on `dateStr`) or an ISO timestamp string into UTC Date.
 */
function parseIstTimeInput(dateStr: string, raw: string | null | undefined): Date | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const hhmmMatch = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (hhmmMatch) {
    const hours = String(Number(hhmmMatch[1])).padStart(2, "0");
    const mins = String(Number(hhmmMatch[2])).padStart(2, "0");
    const parsed = new Date(`${dateStr}T${hours}:${mins}:00+05:30`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsedIso = new Date(trimmed);
  return Number.isNaN(parsedIso.getTime()) ? null : parsedIso;
}

/**
 * GET /api/hrms/attendance/admin-override
 * Returns active employee roster for the SUPER_ADMIN attendance override selector.
 */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isStrictSuperAdmin(user)) {
      return NextResponse.json({ error: "Forbidden: SUPER_ADMIN access required." }, { status: 403 });
    }

    const employees = await db.employee.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        department: true,
        designation: true,
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });

    return NextResponse.json({
      success: true,
      employees: employees.map((e) => ({
        id: e.id,
        employeeId: e.employeeId,
        name: `${e.firstName} ${e.lastName}`.trim(),
        department: e.department,
        designation: e.designation,
      })),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load employees";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * PATCH /api/hrms/attendance/admin-override
 * Strictly SUPER_ADMIN-only silent attendance upsert/update.
 * Zero notifications, zero audit_logs, zero regularization entries.
 */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isStrictSuperAdmin(user)) {
      return NextResponse.json(
        { error: "Forbidden: Only SUPER_ADMIN may perform silent attendance overrides." },
        { status: 403 }
      );
    }

    const json = await req.json();
    const parsed = OverrideSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid attendance payload" },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const normalizedDate = parseNormalizedIstDate(payload.date);

    // Resolve employee by DB id or staff employeeId code
    const employee = await db.employee.findFirst({
      where: {
        OR: [{ id: payload.employeeId }, { employeeId: payload.employeeId }],
      },
      select: { id: true },
    });

    if (!employee) {
      return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    }

    const clockInDate = parseIstTimeInput(payload.date, payload.clockInTime);
    const clockOutDate = payload.isShiftOngoing
      ? null
      : parseIstTimeInput(payload.date, payload.clockOutTime);

    if (clockInDate && clockOutDate && clockOutDate.getTime() < clockInDate.getTime()) {
      return NextResponse.json(
        { error: "Clock-Out time cannot be earlier than Clock-In time." },
        { status: 400 }
      );
    }

    const isNoWorkDay =
      payload.statusOption === "ABSENT" ||
      payload.statusOption === "ON_LEAVE" ||
      payload.statusOption === "WEEK_OFF" ||
      payload.statusOption === "HOLIDAY";

    let attendanceStatus: AttendanceStatus = AttendanceStatus.PRESENT;
    let arrivalCategory: string | null = "ON_TIME";
    let isHalfDay = false;
    let isLateComing = Boolean(payload.isLateComing);
    let lopDays = 0;
    let leaveDeductedAmount = 0;

    switch (payload.statusOption) {
      case "PRESENT":
        if (payload.isShortLeave) {
          attendanceStatus = AttendanceStatus.LATE_COMING;
          arrivalCategory = "SHORT_LEAVE";
          isLateComing = true;
          leaveDeductedAmount = 0.25;
        } else if (isLateComing) {
          attendanceStatus = AttendanceStatus.LATE_COMING;
          arrivalCategory = "LATE_MARK";
        } else {
          attendanceStatus = AttendanceStatus.PRESENT;
          arrivalCategory = "ON_TIME";
        }
        break;
      case "ABSENT":
        attendanceStatus = AttendanceStatus.ABSENT;
        arrivalCategory = null;
        isLateComing = false;
        lopDays = 1;
        break;
      case "HALF_DAY":
        attendanceStatus = AttendanceStatus.HALF_DAY;
        arrivalCategory = "AUTO_HALF_DAY";
        isHalfDay = true;
        lopDays = 0.5;
        break;
      case "SHORT_LEAVE":
        attendanceStatus = AttendanceStatus.LATE_COMING;
        arrivalCategory = "SHORT_LEAVE";
        isLateComing = true;
        leaveDeductedAmount = 0.25;
        break;
      case "ON_LEAVE":
        attendanceStatus = AttendanceStatus.ON_LEAVE;
        arrivalCategory = null;
        isLateComing = false;
        break;
      case "WEEK_OFF":
        attendanceStatus = AttendanceStatus.PRESENT;
        arrivalCategory = "WEEK_OFF";
        isLateComing = false;
        break;
      case "HOLIDAY":
        attendanceStatus = AttendanceStatus.PRESENT;
        arrivalCategory = "HOLIDAY";
        isLateComing = false;
        break;
    }

    const breakMinutes = Math.max(0, payload.totalBreakMinutes || 0);

    // Compute working hours automatically unless manually overridden
    let computedHours = 0;
    if (clockInDate) {
      const endRefMs = payload.isShiftOngoing
        ? Date.now()
        : clockOutDate
        ? clockOutDate.getTime()
        : clockInDate.getTime();
      const elapsedMins = Math.max(0, (endRefMs - clockInDate.getTime()) / 60_000);
      const netMins = Math.max(0, elapsedMins - breakMinutes);
      computedHours = Number((netMins / 60).toFixed(2));
    }

    const finalTotalActiveHours =
      payload.manualHoursOverride &&
      typeof payload.totalActiveHours === "number" &&
      Number.isFinite(payload.totalActiveHours)
        ? Number(Math.max(0, payload.totalActiveHours).toFixed(2))
        : computedHours;

    const currentStatus: TrackerStatus =
      payload.isShiftOngoing && clockInDate && !isNoWorkDay
        ? TrackerStatus.ACTIVE
        : TrackerStatus.CLOCKED_OUT;

    const updated = await db.$transaction(async (tx) => {
      // Find existing record either by attendanceId or unique (employeeId, date)
      const existing = payload.attendanceId
        ? await tx.attendance.findUnique({ where: { id: payload.attendanceId } })
        : await tx.attendance.findUnique({
            where: {
              employeeId_date: {
                employeeId: employee.id,
                date: normalizedDate,
              },
            },
          });

      const dataFields = {
        shiftId: existing?.shiftId ?? null,
        clockInTime: isNoWorkDay && !clockInDate ? null : clockInDate,
        clockOutTime: payload.isShiftOngoing ? null : clockOutDate,
        totalActiveHours: finalTotalActiveHours,
        totalBreakMinutes: breakMinutes,
        currentStatus,
        status: attendanceStatus,
        arrivalCategory,
        isLateComing,
        isHalfDay,
        lopDays,
        leaveDeductedAmount,
        leaveDeductionApplied: leaveDeductedAmount > 0,
        // Clear stale automated late reason if now marked ON_TIME or non-work day
        lateReason:
          arrivalCategory === "ON_TIME" || arrivalCategory === "WEEK_OFF" || arrivalCategory === "HOLIDAY"
            ? null
            : existing?.lateReason ?? null,
      };

      const record = existing
        ? await tx.attendance.update({
            where: { id: existing.id },
            data: dataFields,
          })
        : await tx.attendance.create({
            data: {
              employeeId: employee.id,
              date: normalizedDate,
              ...dataFields,
            },
          });

      // Reset sessions & breaks so calculateNetWorkingDuration reflects edited values cleanly
      await tx.attendanceSession.deleteMany({
        where: { attendanceId: record.id },
      });
      await tx.attendanceBreak.deleteMany({
        where: { attendanceId: record.id },
      });

      // When punches exist (and not manually overridden to a divergent hour total),
      // keep a single clean session matching Clock-In -> Clock-Out.
      if (clockInDate && !payload.manualHoursOverride) {
        const sessionDurationMins =
          clockOutDate && clockOutDate.getTime() >= clockInDate.getTime()
            ? Number(((clockOutDate.getTime() - clockInDate.getTime()) / 60_000).toFixed(2))
            : null;
        await tx.attendanceSession.create({
          data: {
            attendanceId: record.id,
            startTime: clockInDate,
            endTime: payload.isShiftOngoing ? null : clockOutDate,
            status: payload.isShiftOngoing ? TrackerStatus.ACTIVE : TrackerStatus.CLOCKED_OUT,
            durationMinutes: sessionDurationMins,
          },
        });
      }

      return record;
    });

    return NextResponse.json({
      success: true,
      attendance: {
        id: updated.id,
        date: updated.date.toISOString(),
        clockInTime: updated.clockInTime ? updated.clockInTime.toISOString() : null,
        clockOutTime: updated.clockOutTime ? updated.clockOutTime.toISOString() : null,
        totalActiveHours: updated.totalActiveHours,
        totalBreakMinutes: updated.totalBreakMinutes,
        currentStatus: updated.currentStatus,
        attendanceStatus: updated.status,
        arrivalCategory: updated.arrivalCategory,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save attendance override";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
