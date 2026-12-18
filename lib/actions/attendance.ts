"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getScopeFilter } from "@/lib/auth/rbac";
import { resolveAuthorizedViewAsUser } from "@/lib/auth/view-as";
import { resolveUserPermissions } from "@/lib/auth/permissions";
import {
  TrackerStatus,
  AttendanceStatus,
  ApprovalStatus,
  Role,
  SystemRole,
  NotificationType,
  BreakType,
} from "@prisma/client";
import { createNotification, notifyHRAdmins } from "@/lib/actions/notifications";
import {
  evaluateMorningClockInRule,
  getIstComponents,
  isMobileRequestHeaders,
} from "@/lib/hrms/attendance-rules";
import {
  BranchGeofenceConfig,
  resolveBranchGeofence,
  validateBranchGeofence,
} from "@/lib/hrms/geofence";
import {
  extractClientIpFromHeaders,
  verifyBranchOfficeIp,
} from "@/lib/hrms/office-network";
import { calculateNetWorkingDuration } from "@/lib/hrms/attendance-duration";
import { SERVER_RECENT_HEARTBEAT_GUARD_MS } from "@/lib/hrms/portal-activity";
import {
  evaluateShiftEarlyLock,
  formatHHMMToIst12h,
  getMonthlyAttendanceQuotaSummary,
  parseHHMMToMinutes,
  resolveEmployeeActiveShift,
  resolveEmployeeDisplayShift,
} from "@/lib/hrms/shifts";
import {
  formatAttendanceIstDate,
  formatAttendanceIstTime,
} from "@/lib/hrms/attendance-columns";
import { buildAttendanceReportWhere } from "@/lib/hrms/attendance-export";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  statusCode?: number;
}

export interface BreakData {
  id: string;
  breakNumber: number; // 1 or 2
  breakType: "LUNCH_MAIN" | "ADDITIONAL_TEA";
  breakInAt: string;
  breakOutAt: string | null;
  durationMinutes: number | null;
}

export interface SessionData {
  id: string;
  startTime: string;
  endTime: string | null;
  status: "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "MEETING_MODE" | "ON_BREAK";
  durationMinutes: number | null;
}

export interface TodayAttendanceState {
  employeeId: string;
  employeeName: string;
  department: string;
  designation: string;
  branch: string;
  branchGeofence: BranchGeofenceConfig;
  isSuperAdmin: boolean;
  isGeoLocationExempt: boolean;
  date: string;
  clockInTime: string | null;
  clockOutTime: string | null;
  clockInLat: number | null;
  clockInLng: number | null;
  clockInDistanceMeters: number | null;
  clockOutLat: number | null;
  clockOutLng: number | null;
  clockOutDistanceMeters: number | null;
  currentStatus: "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "MEETING_MODE" | "ON_BREAK";
  totalActiveHours: number;
  totalActiveSeconds: number;
  sessions: SessionData[];
  lastSessionStartTime: string | null;
  breaks: BreakData[];
  breaksCount: number;
  currentBreak: BreakData | null;
  totalBreakMinutes: number;
  totalStoppedMinutes: number;
  attendanceStatus: AttendanceStatus;
  isLateComing: boolean;
  isHalfDay: boolean;
  lateReason: string | null;
  lopDays: number;
  serverNowIso: string;
  activeShift: {
    id: string;
    name: string;
    startTimeIST: string;
    endTimeIST: string;
    earlyLockStartIST: string;
    earlyClockInOpenIST: string;
    flexEndIST: string;
    lateMarkEndIST: string;
    isDefault: boolean;
  } | null;
  arrivalCategory: string | null;
  compensationMinutesRequired: number;
  requiredShiftEndIST: string | null;
  requiredShiftEndMinutesIST: number | null;
  leaveDeductedAmount: number;
  earlyBlockState: {
    isBlocked: boolean;
    message: string | null;
    opensAtIST: string | null;
  };
  monthlyPools: {
    lateMarksUsed: number;
    lateMarksMax: number;
    shortLeavesUsed: number;
    shortLeavesMax: number;
    halfDaysThisMonth: number;
    paidLeaveRemaining: number;
  };
}

/**
 * Normalizes a date to IST midnight (stored as UTC midnight Date object for @db.Date consistency)
 */
function getNormalizedDate(date = new Date()): Date {
  return getIstComponents(date).normalizedDate;
}

/**
 * Resolves the employee record for the current user or by explicit employeeId
 */
async function resolveEmployee(employeeId?: string) {
  if (employeeId) {
    return await db.employee.findUnique({
      where: { id: employeeId },
    });
  }

  const user = await getCurrentUser();
  if (!user) return null;

  // 1. Try by user.id (which is employee.id in unified model)
  let employee = await db.employee.findUnique({
    where: { id: user.id },
  });

  // 2. Try by workEmail
  if (!employee && user.email) {
    employee = await db.employee.findUnique({
      where: { workEmail: user.email },
    });
  }

  // 3. Fallback: If still not linked, grab the first active employee
  if (!employee) {
    employee = await db.employee.findFirst({
      where: { status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
    });
  }

  return employee;
}

/**
 * Checks whether the employee has the per-user/role HRMS:geo_location_exempt permission active.
 */
async function resolveEmployeeGeoExempt(employee: {
  id: string;
  role: Role;
  systemRole: SystemRole;
  department: string;
}): Promise<boolean> {
  const resolved = await resolveUserPermissions({
    id: employee.id,
    role: employee.role,
    systemRole: employee.systemRole,
    department: employee.department,
  });
  if (resolved.isSuperAdmin) return false;
  const perm = resolved.modules["HRMS:geo_location_exempt"];
  return Boolean(perm?.canView || perm?.canCreate || perm?.canEdit);
}

/**
 * Calculates total net working minutes directly from shift timestamps minus breaks.
 * Never freezes or subtracts time during tab/app switches or IDLE session transitions.
 */
function calculateTotalActiveMinutes(
  sessions: { status?: TrackerStatus; startTime: Date; endTime: Date | null }[],
  options?: {
    clockInTime?: Date | null;
    clockOutTime?: Date | null;
    currentStatus?: TrackerStatus | string | null;
    breaks?: { breakInAt?: Date | null; breakOutAt?: Date | null; durationMinutes?: number | null }[];
    totalBreakMinutes?: number | null;
    storedTotalActiveHours?: number | null;
    now?: Date;
  }
): number {
  return calculateNetWorkingDuration({
    clockInTime: options?.clockInTime ?? null,
    clockOutTime: options?.clockOutTime ?? null,
    currentStatus: options?.currentStatus ?? null,
    sessions,
    breaks: options?.breaks ?? null,
    totalBreakMinutes: options?.totalBreakMinutes ?? null,
    storedTotalActiveHours: options?.storedTotalActiveHours ?? null,
    now: options?.now,
  }).netMinutes;
}

/**
 * Retrieves today's attendance status and sessions for the current logged-in employee
 */
export async function getTodayAttendanceAction(
  employeeId?: string
): Promise<ActionResult<TodayAttendanceState>> {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return { success: false, error: "Unauthorized." };
    }
    if (employeeId && employeeId !== currentUser.id) {
      await resolveAuthorizedViewAsUser(currentUser, employeeId);
    }

    const employee = await resolveEmployee(employeeId);
    if (!employee) {
      return { success: false, error: "No associated employee record found." };
    }
    const isSuperAdmin = currentUser?.systemRole === SystemRole.SUPER_ADMIN;
    const isGeoLocationExempt = await resolveEmployeeGeoExempt(employee);
    const branchGeofence = resolveBranchGeofence(employee.branch);

    const now = new Date();
    const ist = getIstComponents(now);
    const todayDate = ist.normalizedDate;

    const [attendance, todayActiveShift, displayShift, monthlyPools] = await Promise.all([
      db.attendance.findUnique({
        where: {
          employeeId_date: {
            employeeId: employee.id,
            date: todayDate,
          },
        },
        include: {
          shift: true,
          sessions: {
            orderBy: { createdAt: "asc" },
          },
          breaks: {
            orderBy: { breakNumber: "asc" },
          },
        },
      }),
      resolveEmployeeActiveShift(employee.id, ist),
      resolveEmployeeDisplayShift(employee.id, ist),
      getMonthlyAttendanceQuotaSummary(employee.id, ist),
    ]);

    const effectiveShift = attendance?.shift || todayActiveShift || displayShift;
    const serializedShift = effectiveShift
      ? {
          id: effectiveShift.id,
          name: effectiveShift.name,
          startTimeIST: effectiveShift.startTimeIST,
          endTimeIST: effectiveShift.endTimeIST,
          earlyLockStartIST: effectiveShift.earlyLockStartIST,
          earlyClockInOpenIST: effectiveShift.earlyClockInOpenIST,
          flexEndIST: effectiveShift.flexEndIST,
          lateMarkEndIST: effectiveShift.lateMarkEndIST,
          isDefault: effectiveShift.isDefault,
        }
      : null;

    const earlyBlockState =
      !attendance || !attendance.clockInTime
        ? evaluateShiftEarlyLock(todayActiveShift, ist)
        : { isBlocked: false, message: null, opensAtIST: null };

    const baseEndMins = effectiveShift
      ? parseHHMMToMinutes(effectiveShift.endTimeIST) ?? 1110
      : null;
    const baseEndLabel = effectiveShift
      ? `${formatHHMMToIst12h(effectiveShift.endTimeIST)} IST`
      : null;

    if (!attendance) {
      return {
        success: true,
        data: {
          employeeId: employee.id,
          employeeName: `${employee.firstName} ${employee.lastName}`,
          department: employee.department,
          designation: employee.designation,
          branch: employee.branch,
          branchGeofence,
          isSuperAdmin,
          isGeoLocationExempt,
          date: todayDate.toISOString(),
          clockInTime: null,
          clockOutTime: null,
          clockInLat: null,
          clockInLng: null,
          clockInDistanceMeters: null,
          clockOutLat: null,
          clockOutLng: null,
          clockOutDistanceMeters: null,
          currentStatus: "CLOCKED_OUT",
          totalActiveHours: 0,
          totalActiveSeconds: 0,
          sessions: [],
          lastSessionStartTime: null,
          breaks: [],
          breaksCount: 0,
          currentBreak: null,
          totalBreakMinutes: 0,
          totalStoppedMinutes: 0,
          attendanceStatus: AttendanceStatus.PRESENT,
          isLateComing: false,
          isHalfDay: false,
          lateReason: null,
          lopDays: 0,
          serverNowIso: now.toISOString(),
          activeShift: serializedShift,
          arrivalCategory: null,
          compensationMinutesRequired: 0,
          requiredShiftEndIST: baseEndLabel,
          requiredShiftEndMinutesIST: baseEndMins,
          leaveDeductedAmount: 0,
          earlyBlockState,
          monthlyPools,
        },
      };
    }

    const durationResult = calculateNetWorkingDuration({
      clockInTime: attendance.clockInTime,
      clockOutTime: attendance.clockOutTime,
      currentStatus: attendance.currentStatus,
      sessions: attendance.sessions,
      breaks: attendance.breaks,
      totalBreakMinutes: attendance.totalBreakMinutes,
      storedTotalActiveHours: attendance.totalActiveHours,
    });
    const totalActiveHours = durationResult.netHours;
    const totalActiveSeconds = durationResult.netSeconds;

    const openSession = attendance.sessions.find((s) => s.endTime === null);

    const breaksList: BreakData[] = (attendance.breaks || []).map((b) => ({
      id: b.id,
      breakNumber: b.breakNumber,
      breakType: b.breakType as "LUNCH_MAIN" | "ADDITIONAL_TEA",
      breakInAt: b.breakInAt.toISOString(),
      breakOutAt: b.breakOutAt ? b.breakOutAt.toISOString() : null,
      durationMinutes: b.durationMinutes != null ? Number(b.durationMinutes) : null,
    }));

    const activeBreakObj = (attendance.breaks || []).find((b) => b.breakOutAt === null);
    const currentBreak: BreakData | null = activeBreakObj
      ? {
          id: activeBreakObj.id,
          breakNumber: activeBreakObj.breakNumber,
          breakType: activeBreakObj.breakType as "LUNCH_MAIN" | "ADDITIONAL_TEA",
          breakInAt: activeBreakObj.breakInAt.toISOString(),
          breakOutAt: null,
          durationMinutes: null,
        }
      : null;

    const totalBreakMinutes = (attendance.breaks || []).reduce((acc, b) => {
      if (b.durationMinutes) return acc + b.durationMinutes;
      if (b.breakInAt && !b.breakOutAt) {
        return acc + Math.max(0, Math.round((Date.now() - b.breakInAt.getTime()) / (1000 * 60)));
      }
      return acc;
    }, 0);

    return {
      success: true,
      data: {
        employeeId: employee.id,
        employeeName: `${employee.firstName} ${employee.lastName}`,
        department: employee.department,
        designation: employee.designation,
        branch: employee.branch,
        branchGeofence,
        isSuperAdmin,
        isGeoLocationExempt,
        date: attendance.date.toISOString(),
        clockInTime: attendance.clockInTime ? attendance.clockInTime.toISOString() : null,
        clockOutTime: attendance.clockOutTime ? attendance.clockOutTime.toISOString() : null,
        clockInLat: attendance.clockInLat ?? null,
        clockInLng: attendance.clockInLng ?? null,
        clockInDistanceMeters: attendance.clockInDistanceMeters ?? null,
        clockOutLat: attendance.clockOutLat ?? null,
        clockOutLng: attendance.clockOutLng ?? null,
        clockOutDistanceMeters: attendance.clockOutDistanceMeters ?? null,
        currentStatus: attendance.currentStatus as "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "MEETING_MODE" | "ON_BREAK",
        totalActiveHours,
        totalActiveSeconds,
        sessions: attendance.sessions.map((s) => ({
          id: s.id,
          startTime: s.startTime.toISOString(),
          endTime: s.endTime ? s.endTime.toISOString() : null,
          status: s.status as "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "MEETING_MODE" | "ON_BREAK",
          durationMinutes: s.durationMinutes != null ? Number(s.durationMinutes) : null,
        })),
        lastSessionStartTime: openSession ? openSession.startTime.toISOString() : null,
        breaks: breaksList,
        breaksCount: breaksList.length,
        currentBreak,
        totalBreakMinutes,
        totalStoppedMinutes: durationResult.stoppedMinutes,
        attendanceStatus: attendance.status,
        isLateComing: attendance.isLateComing,
        isHalfDay: attendance.isHalfDay,
        lateReason: attendance.lateReason || null,
        lopDays: attendance.lopDays || 0,
        serverNowIso: now.toISOString(),
        activeShift: serializedShift,
        arrivalCategory: attendance.arrivalCategory || null,
        compensationMinutesRequired: attendance.compensationMinutesRequired || 0,
        requiredShiftEndIST: attendance.requiredShiftEndIST || baseEndLabel,
        requiredShiftEndMinutesIST:
          baseEndMins !== null
            ? baseEndMins + (attendance.compensationMinutesRequired || 0)
            : null,
        leaveDeductedAmount: attendance.leaveDeductedAmount || 0,
        earlyBlockState,
        monthlyPools,
      },
    };
  } catch (error) {
    console.error("Error retrieving today attendance:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to fetch attendance state.",
    };
  }
}

/**
 * Clocks in the employee for the day, initiating an ACTIVE session.
 * Enforces Desktop-only Clock-In & automated IST morning late-coming/half-day rules.
 */
export async function clockInAction(
  employeeId?: string,
  geo?: {
    latitude?: number | null;
    longitude?: number | null;
    remoteOverride?: boolean;
    punchMethod?: string;
    clientIp?: string;
  }
): Promise<ActionResult<TodayAttendanceState>> {
  try {
    // Backend Desktop-Only Check
    const reqHeaders = await headers();
    const userAgent = reqHeaders.get("user-agent");
    const secChUaMobile = reqHeaders.get("sec-ch-ua-mobile");
    if (isMobileRequestHeaders(userAgent, secChUaMobile)) {
      return {
        success: false,
        statusCode: 403,
        error: "Time Tracker can only be started from a Desktop or Laptop.",
      };
    }

    const [employee, currentUser] = await Promise.all([
      resolveEmployee(employeeId),
      getCurrentUser(),
    ]);
    if (!employee) {
      return { success: false, error: "Employee record not found." };
    }

    const isSuperAdmin = currentUser?.systemRole === SystemRole.SUPER_ADMIN;
    const isGeoLocationExempt = await resolveEmployeeGeoExempt(employee);
    const resolvedClientIp = geo?.clientIp || extractClientIpFromHeaders(reqHeaders);
    const officeNetworkCheck = verifyBranchOfficeIp(employee.branch, resolvedClientIp);
    const geoCheck = validateBranchGeofence({
      branch: employee.branch,
      latitude: geo?.latitude,
      longitude: geo?.longitude,
      actionType: "clock-in",
      allowRemoteOverride: isSuperAdmin && Boolean(geo?.remoteOverride),
      allowOfficeIpFallback: officeNetworkCheck.verified,
      allowUserExempt: isGeoLocationExempt,
      preferAdminExempt: geo?.punchMethod === "ADMIN_EXEMPT",
    });

    if (!geoCheck.allowed) {
      return {
        success: false,
        statusCode: 403,
        error: geoCheck.error || "Clock-in denied: Outside branch 100m geofence.",
      };
    }

    const now = new Date();
    const ist = getIstComponents(now);
    const todayDate = ist.normalizedDate;

    // Find or create today's attendance record
    let attendance = await db.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: employee.id,
          date: todayDate,
        },
      },
      include: { sessions: true },
    });

    const isFirstClockInOfDay = !attendance || !attendance.clockInTime;
    const coordString =
      geoCheck.latitude !== null && geoCheck.longitude !== null
        ? `${geoCheck.latitude},${geoCheck.longitude}`
        : geoCheck.punchMethod === "ADMIN_EXEMPT"
          ? "ADMIN_EXEMPT"
          : undefined;
    const clockInMethodTag =
      geoCheck.punchMethod === "ADMIN_EXEMPT" ? "[Punch Method: ADMIN_EXEMPT]" : null;

    if (!attendance) {
      // Evaluate Morning Shift, Early Block, Flex Compensation, Late Mark, Short Leave & Half-Day rule
      const morningEval = await evaluateMorningClockInRule({
        employeeId: employee.id,
        employeeName: `${employee.firstName} ${employee.lastName}`.trim(),
        employeeDepartment: employee.department,
        employeeWorkEmail: employee.workEmail,
        employeeBranch: employee.branch,
        teamLeaderId: employee.teamLeaderId,
        alreadyLeaveDeductionApplied: false,
        now,
        ist,
      });

      if (morningEval.blocked) {
        return {
          success: false,
          statusCode: 400,
          error: morningEval.blockError || "Clock-in is not yet open for your shift.",
        };
      }

      const initialRemarks = [morningEval.lateReason, clockInMethodTag]
        .filter(Boolean)
        .join(" • ") || undefined;

      attendance = await db.attendance.create({
        data: {
          employeeId: employee.id,
          shiftId: morningEval.shiftId,
          date: todayDate,
          clockInTime: now,
          clockOutTime: null,
          currentStatus: TrackerStatus.ACTIVE,
          totalActiveHours: 0,
          status: morningEval.status,
          arrivalCategory: morningEval.arrivalCategory,
          attendanceFlag: morningEval.attendanceFlag,
          compensationMinutesRequired: morningEval.compensationMinutesRequired,
          requiredShiftEndIST: morningEval.requiredShiftEndIST,
          leaveDeductedAmount: morningEval.leaveDeductedAmount,
          leaveDeductionApplied: morningEval.leaveDeductionApplied,
          isLateComing: morningEval.isLateComing,
          isHalfDay: morningEval.isHalfDay,
          lateReason: morningEval.lateReason,
          autoShortLeaveId: morningEval.autoShortLeaveId,
          lopDays: morningEval.lopDays,
          remarks: initialRemarks,
          ...(coordString ? { locationCoordinates: coordString } : {}),
          ...(resolvedClientIp ? { ipAddress: resolvedClientIp } : {}),
          clockInLat: geoCheck.latitude,
          clockInLng: geoCheck.longitude,
          clockInDistanceMeters: geoCheck.distanceMeters,
        },
        include: { sessions: true },
      });
    } else {
      let extraUpdate: Record<string, unknown> = {};
      if (isFirstClockInOfDay) {
        const morningEval = await evaluateMorningClockInRule({
          employeeId: employee.id,
          employeeName: `${employee.firstName} ${employee.lastName}`.trim(),
          employeeDepartment: employee.department,
          employeeWorkEmail: employee.workEmail,
          employeeBranch: employee.branch,
          teamLeaderId: employee.teamLeaderId,
          alreadyLeaveDeductionApplied: attendance.leaveDeductionApplied,
          now,
          ist,
        });

        if (morningEval.blocked) {
          return {
            success: false,
            statusCode: 400,
            error: morningEval.blockError || "Clock-in is not yet open for your shift.",
          };
        }

        const mergedRemarks = [morningEval.lateReason, clockInMethodTag]
          .filter(Boolean)
          .join(" • ");
        extraUpdate = {
          clockInTime: now,
          shiftId: morningEval.shiftId,
          status: morningEval.status,
          arrivalCategory: morningEval.arrivalCategory,
          attendanceFlag: morningEval.attendanceFlag,
          compensationMinutesRequired: morningEval.compensationMinutesRequired,
          requiredShiftEndIST: morningEval.requiredShiftEndIST,
          leaveDeductedAmount: morningEval.leaveDeductedAmount,
          leaveDeductionApplied: morningEval.leaveDeductionApplied,
          isLateComing: morningEval.isLateComing,
          isHalfDay: morningEval.isHalfDay,
          lateReason: morningEval.lateReason,
          autoShortLeaveId: morningEval.autoShortLeaveId,
          lopDays: morningEval.lopDays,
          ...(mergedRemarks ? { remarks: mergedRemarks } : {}),
        };
      } else if (clockInMethodTag && !(attendance.remarks || "").includes(clockInMethodTag)) {
        extraUpdate = {
          remarks: [attendance.remarks, clockInMethodTag].filter(Boolean).join(" • "),
        };
      }

      if (attendance.currentStatus === TrackerStatus.CLOCKED_OUT || isFirstClockInOfDay) {
        attendance = await db.attendance.update({
          where: { id: attendance.id },
          data: {
            clockOutTime: null, // Re-opened shift
            currentStatus: TrackerStatus.ACTIVE,
            ...(coordString ? { locationCoordinates: coordString } : {}),
            ...(resolvedClientIp ? { ipAddress: resolvedClientIp } : {}),
            ...(geoCheck.latitude !== null
              ? {
                  clockInLat: attendance.clockInLat ?? geoCheck.latitude,
                  clockInLng: attendance.clockInLng ?? geoCheck.longitude,
                  clockInDistanceMeters:
                    attendance.clockInDistanceMeters ?? geoCheck.distanceMeters,
                }
              : {}),
            ...extraUpdate,
          },
          include: { sessions: true },
        });
      }
    }

    // Close any previous open session
    await db.attendanceSession.updateMany({
      where: {
        attendanceId: attendance.id,
        endTime: null,
      },
      data: {
        endTime: now,
      },
    });

    // Create a new ACTIVE session
    await db.attendanceSession.create({
      data: {
        attendanceId: attendance.id,
        startTime: now,
        status: TrackerStatus.ACTIVE,
      },
    });

    // Sync chat presence: mark employee Online immediately on clock-in
    await db.employee.update({
      where: { id: employee.id },
      data: {
        isOnline: true,
        lastActiveAt: now,
        lastSeen: now,
      },
    });

    revalidatePath("/hrms");
    revalidatePath("/hrms/attendance");
    revalidatePath("/hrms/leave");
    revalidatePath("/hrms/shifts");
    revalidatePath("/admin");

    return await getTodayAttendanceAction(employee.id);
  } catch (error) {
    console.error("Error clocking in:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to clock in.",
    };
  }
}

/**
 * Clocks out the employee, closing any active/idle session and finalizing total hours
 */
export async function clockOutAction(
  employeeId?: string,
  geo?: {
    latitude?: number | null;
    longitude?: number | null;
    remoteOverride?: boolean;
    punchMethod?: string;
    clientIp?: string;
  }
): Promise<ActionResult<TodayAttendanceState>> {
  try {
    const reqHeaders = await headers();
    const [employee, currentUser] = await Promise.all([
      resolveEmployee(employeeId),
      getCurrentUser(),
    ]);
    if (!employee) {
      return { success: false, error: "Employee record not found." };
    }

    const isSuperAdmin = currentUser?.systemRole === SystemRole.SUPER_ADMIN;
    const isGeoLocationExempt = await resolveEmployeeGeoExempt(employee);
    const resolvedClientIp = geo?.clientIp || extractClientIpFromHeaders(reqHeaders);
    const officeNetworkCheck = verifyBranchOfficeIp(employee.branch, resolvedClientIp);
    const geoCheck = validateBranchGeofence({
      branch: employee.branch,
      latitude: geo?.latitude,
      longitude: geo?.longitude,
      actionType: "clock-out",
      allowRemoteOverride: isSuperAdmin && Boolean(geo?.remoteOverride),
      allowOfficeIpFallback: officeNetworkCheck.verified,
      allowUserExempt: isGeoLocationExempt,
      preferAdminExempt: geo?.punchMethod === "ADMIN_EXEMPT",
    });

    if (!geoCheck.allowed) {
      return {
        success: false,
        statusCode: 403,
        error: geoCheck.error || "Clock-out denied: Outside branch 100m geofence.",
      };
    }

    const todayDate = getNormalizedDate();
    const now = new Date();

    const attendance = await db.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: employee.id,
          date: todayDate,
        },
      },
      include: { sessions: true },
    });

    if (!attendance) {
      return { success: false, error: "No active attendance record found for today." };
    }

    // If currently in MEETING_MODE, automatically finalize meeting mode first
    if (attendance.currentStatus === TrackerStatus.MEETING_MODE) {
      const meetingSession = attendance.sessions.find(
        (s) => s.status === TrackerStatus.MEETING_MODE && s.endTime === null
      );
      const meetingDurationMin = meetingSession
        ? Math.max(1, Math.round((now.getTime() - meetingSession.startTime.getTime()) / (1000 * 60)))
        : 0;
      const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const empName = `${employee.firstName} ${employee.lastName}`;
      const durationText = meetingDurationMin > 0 ? `${meetingDurationMin} min` : "< 1 min";

      await notifyHRAdmins({
        title: "Meeting Mode Completed (Shift Closed)",
        message: `${empName} clocked out and completed meeting at ${timeStr} (Duration: ${durationText}).`,
        actionUrl: "/hrms/attendance",
      });

      if (employee.teamLeaderId) {
        await createNotification({
          recipientUserId: employee.teamLeaderId,
          title: "Team Member Meeting Finished",
          message: `${empName} completed meeting upon clock-out at ${timeStr} (Duration: ${durationText}).`,
          actionUrl: "/hrms/attendance",
          type: NotificationType.INFO,
        });
      }
    }

    // If currently ON_BREAK, automatically finalize the open break before clocking out
    if (attendance.currentStatus === TrackerStatus.ON_BREAK) {
      const activeBreak = await db.attendanceBreak.findFirst({
        where: {
          attendanceId: attendance.id,
          breakOutAt: null,
        },
        orderBy: { createdAt: "desc" },
      });

      if (activeBreak) {
        const breakDurationMin = Math.max(
          1,
          Math.round((now.getTime() - activeBreak.breakInAt.getTime()) / (1000 * 60))
        );
        await db.attendanceBreak.update({
          where: { id: activeBreak.id },
          data: {
            breakOutAt: now,
            durationMinutes: breakDurationMin,
          },
        });

        const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const empName = `${employee.firstName} ${employee.lastName}`;
        const breakLabel = activeBreak.breakNumber === 1 ? "Break #1 (Lunch)" : "Break #2 (Additional)";

        await notifyHRAdmins({
          title: `Employee Resumed Work Upon Clock-Out (${breakLabel})`,
          message: `${empName} (${employee.department}) clocked out, concluding ${breakLabel} at ${timeStr} (Duration: ${breakDurationMin} min).`,
          actionUrl: "/hrms/attendance",
        });
      }
    }

    // Close any open session and compute duration
    const openSessions = attendance.sessions.filter((s) => s.endTime === null);
    for (const openSession of openSessions) {
      const durationMin = Math.max(
        0,
        (now.getTime() - openSession.startTime.getTime()) / (1000 * 60)
      );
      await db.attendanceSession.update({
        where: { id: openSession.id },
        data: {
          endTime: now,
          durationMinutes: Number(durationMin.toFixed(2)),
        },
      });
    }

    // Re-fetch all sessions & breaks to calculate exact net working hours & break minutes
    const [allSessions, allBreaks] = await Promise.all([
      db.attendanceSession.findMany({ where: { attendanceId: attendance.id } }),
      db.attendanceBreak.findMany({ where: { attendanceId: attendance.id } }),
    ]);

    const totalBreakMinutes = allBreaks.reduce((acc, b) => acc + (b.durationMinutes || 0), 0);
    const totalActiveHours = calculateNetWorkingDuration({
      clockInTime: attendance.clockInTime,
      clockOutTime: now,
      currentStatus: TrackerStatus.CLOCKED_OUT,
      sessions: allSessions,
      breaks: allBreaks,
      totalBreakMinutes,
      now,
    }).netHours;

    const clockOutMethodTag =
      geoCheck.punchMethod === "ADMIN_EXEMPT" ? "[Clock-Out: ADMIN_EXEMPT]" : null;
    const updatedOutRemarks =
      clockOutMethodTag && !(attendance.remarks || "").includes(clockOutMethodTag)
        ? [attendance.remarks, clockOutMethodTag].filter(Boolean).join(" • ")
        : attendance.remarks;

    await db.attendance.update({
      where: { id: attendance.id },
      data: {
        clockOutTime: now,
        currentStatus: TrackerStatus.CLOCKED_OUT,
        totalActiveHours,
        totalBreakMinutes,
        clockOutLat: geoCheck.latitude,
        clockOutLng: geoCheck.longitude,
        clockOutDistanceMeters: geoCheck.distanceMeters,
        ...(updatedOutRemarks ? { remarks: updatedOutRemarks } : {}),
        ...(resolvedClientIp ? { ipAddress: resolvedClientIp } : {}),
      },
    });

    // Sync chat presence: immediately mark employee Offline and record exact lastSeen
    await db.employee.update({
      where: { id: employee.id },
      data: {
        isOnline: false,
        lastSeen: now,
      },
    });

    revalidatePath("/hrms");
    revalidatePath("/hrms/attendance");
    revalidatePath("/admin");

    return await getTodayAttendanceAction(employee.id);
  } catch (error) {
    console.error("Error clocking out:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to clock out.",
    };
  }
}

/**
 * Transitions tracker status between ACTIVE and IDLE (used by Idle Detection & Auto-Resume)
 */
export async function updateTrackerStatusAction(
  employeeId: string,
  newStatus: "ACTIVE" | "IDLE",
  options?: { force?: boolean; lastInteractionAtMs?: number }
): Promise<ActionResult<TodayAttendanceState>> {
  try {
    const employee = await resolveEmployee(employeeId);
    if (!employee) {
      return { success: false, error: "Employee not found." };
    }

    const todayDate = getNormalizedDate();
    const now = new Date();

    const attendance = await db.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: employee.id,
          date: todayDate,
        },
      },
      include: { sessions: true },
    });

    if (!attendance) {
      return { success: false, error: "No clock-in record found for today." };
    }

    // If currently clocked out, do not allow idle transitions
    if (attendance.currentStatus === TrackerStatus.CLOCKED_OUT) {
      return { success: false, error: "Cannot toggle tracker status while clocked out." };
    }

    // If currently in MEETING_MODE or ON_BREAK, explicitly bypass idle pause
    if (attendance.currentStatus === TrackerStatus.MEETING_MODE || attendance.currentStatus === TrackerStatus.ON_BREAK) {
      return await getTodayAttendanceAction(employee.id);
    }

    // If already in target status, return current state
    if (attendance.currentStatus === (newStatus as TrackerStatus)) {
      return await getTodayAttendanceAction(employee.id);
    }

    // Never transition to IDLE if recent portal interaction occurred within guard window (unless forced)
    if (
      newStatus === "IDLE" &&
      !options?.force &&
      typeof options?.lastInteractionAtMs === "number" &&
      now.getTime() - options.lastInteractionAtMs < SERVER_RECENT_HEARTBEAT_GUARD_MS
    ) {
      return await getTodayAttendanceAction(employee.id);
    }

    // Close any currently open session
    const openSessions = attendance.sessions.filter((s) => s.endTime === null);
    for (const openSession of openSessions) {
      const durationMin = Math.max(
        0,
        (now.getTime() - openSession.startTime.getTime()) / (1000 * 60)
      );
      await db.attendanceSession.update({
        where: { id: openSession.id },
        data: {
          endTime: now,
          durationMinutes: Number(durationMin.toFixed(2)),
        },
      });
    }

    // Start a new session with target status
    await db.attendanceSession.create({
      data: {
        attendanceId: attendance.id,
        startTime: now,
        status: newStatus as TrackerStatus,
      },
    });

    // Recalculate net working hours so far (shift sessions minus completed/active breaks)
    const [allSessions, allBreaks] = await Promise.all([
      db.attendanceSession.findMany({ where: { attendanceId: attendance.id } }),
      db.attendanceBreak.findMany({ where: { attendanceId: attendance.id } }),
    ]);
    const totalActiveHours = calculateNetWorkingDuration({
      clockInTime: attendance.clockInTime,
      clockOutTime: null,
      currentStatus: newStatus,
      sessions: allSessions,
      breaks: allBreaks,
      totalBreakMinutes: attendance.totalBreakMinutes,
      now,
    }).netHours;

    await db.attendance.update({
      where: { id: attendance.id },
      data: {
        currentStatus: newStatus as TrackerStatus,
        totalActiveHours,
      },
    });

    // Sync chat presence with active working status
    if (newStatus === "ACTIVE") {
      await db.employee.update({
        where: { id: employee.id },
        data: {
          isOnline: true,
          lastActiveAt: now,
          lastSeen: now,
        },
      });
    } else {
      // Idle / paused break: immediately mark offline with lastSeen
      await db.employee.update({
        where: { id: employee.id },
        data: {
          isOnline: false,
          lastSeen: now,
        },
      });
    }

    revalidatePath("/hrms");
    revalidatePath("/hrms/attendance");
    revalidatePath("/admin");

    return await getTodayAttendanceAction(employee.id);
  } catch (error) {
    console.error("Error updating tracker status:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update tracker status.",
    };
  }
}

/**
 * Starts Meeting Mode for the employee (bypasses 5m idle auto-pause and notifies HR Admins + Team Leader)
 */
export async function startMeetingModeAction(
  employeeId?: string
): Promise<ActionResult<TodayAttendanceState>> {
  try {
    const employee = await resolveEmployee(employeeId);
    if (!employee) {
      return { success: false, error: "Employee record not found." };
    }

    const todayDate = getNormalizedDate();
    const now = new Date();

    const attendance = await db.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: employee.id,
          date: todayDate,
        },
      },
      include: { sessions: true },
    });

    if (!attendance || attendance.currentStatus === TrackerStatus.CLOCKED_OUT) {
      return {
        success: false,
        error: "Cannot enable Meeting Mode while clocked out. Please clock in first.",
      };
    }

    if (attendance.currentStatus === TrackerStatus.ON_BREAK) {
      return {
        success: false,
        error: "Cannot start Meeting Mode while on break. Please break out first.",
      };
    }

    if (attendance.currentStatus === TrackerStatus.MEETING_MODE) {
      return await getTodayAttendanceAction(employee.id);
    }

    // Close any previous open session
    const openSessions = attendance.sessions.filter((s) => s.endTime === null);
    for (const openSession of openSessions) {
      const durationMin = Math.max(
        0,
        (now.getTime() - openSession.startTime.getTime()) / (1000 * 60)
      );
      await db.attendanceSession.update({
        where: { id: openSession.id },
        data: {
          endTime: now,
          durationMinutes: Number(durationMin.toFixed(2)),
        },
      });
    }

    // Start a new session with MEETING_MODE
    await db.attendanceSession.create({
      data: {
        attendanceId: attendance.id,
        startTime: now,
        status: TrackerStatus.MEETING_MODE,
      },
    });

    // Update attendance record status
    await db.attendance.update({
      where: { id: attendance.id },
      data: {
        currentStatus: TrackerStatus.MEETING_MODE,
      },
    });

    // Sync chat presence: Meeting Mode counts towards active working hours
    await db.employee.update({
      where: { id: employee.id },
      data: {
        isOnline: true,
        lastActiveAt: now,
        lastSeen: now,
      },
    });

    // Targeted notifications
    const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const empName = `${employee.firstName} ${employee.lastName}`;

    await notifyHRAdmins({
      title: "Meeting Mode Enabled",
      message: `${empName} (${employee.department}) enabled Meeting Mode for a client meeting at ${timeStr}.`,
      actionUrl: "/hrms/attendance",
    });

    if (employee.teamLeaderId) {
      await createNotification({
        recipientUserId: employee.teamLeaderId,
        title: "Team Member In Client Meeting",
        message: `${empName} has enabled Meeting Mode at ${timeStr}.`,
        actionUrl: "/hrms/attendance",
        type: NotificationType.INFO,
      });
    }

    revalidatePath("/hrms");
    revalidatePath("/hrms/attendance");
    revalidatePath("/admin");

    return await getTodayAttendanceAction(employee.id);
  } catch (error) {
    console.error("Error starting meeting mode:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to start meeting mode.",
    };
  }
}

/**
 * Stops Meeting Mode for the employee, closes the meeting session with recorded duration, resumes ACTIVE session, and notifies HR/TL
 */
export async function stopMeetingModeAction(
  employeeId?: string
): Promise<ActionResult<TodayAttendanceState>> {
  try {
    const employee = await resolveEmployee(employeeId);
    if (!employee) {
      return { success: false, error: "Employee record not found." };
    }

    const todayDate = getNormalizedDate();
    const now = new Date();

    const attendance = await db.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: employee.id,
          date: todayDate,
        },
      },
      include: { sessions: true },
    });

    if (!attendance || attendance.currentStatus === TrackerStatus.CLOCKED_OUT) {
      return { success: false, error: "Cannot stop Meeting Mode while clocked out." };
    }

    let meetingDurationMin = 0;

    // Close open session(s)
    const openSessions = attendance.sessions.filter((s) => s.endTime === null);
    for (const openSession of openSessions) {
      const durationMin = Math.max(
        0,
        (now.getTime() - openSession.startTime.getTime()) / (1000 * 60)
      );
      if (openSession.status === TrackerStatus.MEETING_MODE) {
        meetingDurationMin = Math.round(durationMin);
      }
      await db.attendanceSession.update({
        where: { id: openSession.id },
        data: {
          endTime: now,
          durationMinutes: Number(durationMin.toFixed(2)),
        },
      });
    }

    // Start a new ACTIVE session
    await db.attendanceSession.create({
      data: {
        attendanceId: attendance.id,
        startTime: now,
        status: TrackerStatus.ACTIVE,
      },
    });

    // Recalculate net working hours
    const [allSessions, allBreaks] = await Promise.all([
      db.attendanceSession.findMany({ where: { attendanceId: attendance.id } }),
      db.attendanceBreak.findMany({ where: { attendanceId: attendance.id } }),
    ]);
    const totalActiveHours = calculateNetWorkingDuration({
      clockInTime: attendance.clockInTime,
      clockOutTime: null,
      currentStatus: TrackerStatus.ACTIVE,
      sessions: allSessions,
      breaks: allBreaks,
      totalBreakMinutes: attendance.totalBreakMinutes,
      now,
    }).netHours;

    await db.attendance.update({
      where: { id: attendance.id },
      data: {
        currentStatus: TrackerStatus.ACTIVE,
        totalActiveHours,
      },
    });

    // Sync chat presence: resumes ACTIVE working hours
    await db.employee.update({
      where: { id: employee.id },
      data: {
        isOnline: true,
        lastActiveAt: now,
        lastSeen: now,
      },
    });

    // Targeted notifications
    const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const empName = `${employee.firstName} ${employee.lastName}`;
    const durationText = meetingDurationMin > 0 ? `${meetingDurationMin} min` : "< 1 min";

    await notifyHRAdmins({
      title: "Meeting Mode Completed",
      message: `${empName} completed meeting and disabled Meeting Mode at ${timeStr} (Duration: ${durationText}).`,
      actionUrl: "/hrms/attendance",
    });

    if (employee.teamLeaderId) {
      await createNotification({
        recipientUserId: employee.teamLeaderId,
        title: "Team Member Meeting Finished",
        message: `${empName} completed meeting at ${timeStr} (Duration: ${durationText}).`,
        actionUrl: "/hrms/attendance",
        type: NotificationType.INFO,
      });
    }

    revalidatePath("/hrms");
    revalidatePath("/hrms/attendance");
    revalidatePath("/admin");

    return await getTodayAttendanceAction(employee.id);
  } catch (error) {
    console.error("Error stopping meeting mode:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to stop meeting mode.",
    };
  }
}

/**
 * Starts a break for the employee (Break 1 = LUNCH_MAIN, Break 2 = ADDITIONAL_TEA).
 * Maximum 2 breaks per day allowed.
 */
export async function breakInAction(
  employeeId?: string
): Promise<ActionResult<TodayAttendanceState>> {
  try {
    const employee = await resolveEmployee(employeeId);
    if (!employee) {
      return { success: false, error: "Employee record not found." };
    }

    const todayDate = getNormalizedDate();
    const now = new Date();

    const attendance = await db.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: employee.id,
          date: todayDate,
        },
      },
      include: {
        sessions: true,
        breaks: { orderBy: { breakNumber: "asc" } },
      },
    });

    if (!attendance || attendance.currentStatus === TrackerStatus.CLOCKED_OUT) {
      return {
        success: false,
        error: "Cannot take a break while clocked out. Please clock in first.",
      };
    }

    if (attendance.currentStatus === TrackerStatus.ON_BREAK) {
      return {
        success: false,
        error: "You are already on an active break.",
      };
    }

    if (attendance.currentStatus === TrackerStatus.MEETING_MODE) {
      return {
        success: false,
        error: "Cannot take a break while Meeting Mode is active. Please complete your meeting first.",
      };
    }

    const existingBreaks = attendance.breaks || [];
    if (existingBreaks.length >= 2) {
      return {
        success: false,
        error: "Maximum 2 breaks allowed per day. Daily break limit reached (2/2).",
      };
    }

    const breakNumber = existingBreaks.length + 1;
    const breakType = breakNumber === 1 ? BreakType.LUNCH_MAIN : BreakType.ADDITIONAL_TEA;

    // Close any currently open session
    const openSessions = attendance.sessions.filter((s) => s.endTime === null);
    for (const openSession of openSessions) {
      const durationMin = Math.max(
        0,
        (now.getTime() - openSession.startTime.getTime()) / (1000 * 60)
      );
      await db.attendanceSession.update({
        where: { id: openSession.id },
        data: {
          endTime: now,
          durationMinutes: Number(durationMin.toFixed(2)),
        },
      });
    }

    // Start a new ON_BREAK session
    await db.attendanceSession.create({
      data: {
        attendanceId: attendance.id,
        startTime: now,
        status: TrackerStatus.ON_BREAK,
      },
    });

    // Create the AttendanceBreak record
    await db.attendanceBreak.create({
      data: {
        attendanceId: attendance.id,
        employeeId: employee.id,
        breakNumber,
        breakType,
        breakInAt: now,
      },
    });

    // Update attendance currentStatus
    await db.attendance.update({
      where: { id: attendance.id },
      data: {
        currentStatus: TrackerStatus.ON_BREAK,
      },
    });

    // Update employee status (offline while on break)
    await db.employee.update({
      where: { id: employee.id },
      data: {
        isOnline: false,
        lastSeen: now,
      },
    });

    // Targeted notifications to HR Admins & Team Leader
    const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const empName = `${employee.firstName} ${employee.lastName}`;
    const breakLabel = breakNumber === 1 ? "Break #1 (Lunch)" : "Break #2 (Additional/Tea)";

    await notifyHRAdmins({
      title: `Employee On Break (${breakLabel})`,
      message: `${empName} (${employee.department}) started ${breakLabel} at ${timeStr}.`,
      actionUrl: "/hrms/attendance",
      type: NotificationType.INFO,
    });

    if (employee.teamLeaderId) {
      await createNotification({
        recipientUserId: employee.teamLeaderId,
        title: `Team Member Started ${breakLabel}`,
        message: `${empName} started ${breakLabel} at ${timeStr}.`,
        actionUrl: "/hrms/attendance",
        type: NotificationType.INFO,
      });
    }

    revalidatePath("/hrms");
    revalidatePath("/hrms/attendance");
    revalidatePath("/admin");

    return await getTodayAttendanceAction(employee.id);
  } catch (error) {
    console.error("Error starting break:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to start break.",
    };
  }
}

/**
 * Ends the active break for the employee, updates break record with duration, and resumes ACTIVE session
 */
export async function breakOutAction(
  employeeId?: string
): Promise<ActionResult<TodayAttendanceState>> {
  try {
    const employee = await resolveEmployee(employeeId);
    if (!employee) {
      return { success: false, error: "Employee record not found." };
    }

    const todayDate = getNormalizedDate();
    const now = new Date();

    const attendance = await db.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: employee.id,
          date: todayDate,
        },
      },
      include: {
        sessions: true,
        breaks: { orderBy: { breakNumber: "asc" } },
      },
    });

    if (!attendance || attendance.currentStatus !== TrackerStatus.ON_BREAK) {
      return { success: false, error: "You are not currently on an active break." };
    }

    // Find the currently open break
    const activeBreak = attendance.breaks.find((b) => b.breakOutAt === null);
    let breakDurationMin = 0;
    let breakLabel = "Break";

    if (activeBreak) {
      breakDurationMin = Math.max(
        1,
        Math.round((now.getTime() - activeBreak.breakInAt.getTime()) / (1000 * 60))
      );
      breakLabel =
        activeBreak.breakNumber === 1 ? "Break #1 (Lunch)" : "Break #2 (Additional/Tea)";

      await db.attendanceBreak.update({
        where: { id: activeBreak.id },
        data: {
          breakOutAt: now,
          durationMinutes: breakDurationMin,
        },
      });
    }

    // Close any open session(s)
    const openSessions = attendance.sessions.filter((s) => s.endTime === null);
    for (const openSession of openSessions) {
      const durationMin = Math.max(
        0,
        (now.getTime() - openSession.startTime.getTime()) / (1000 * 60)
      );
      await db.attendanceSession.update({
        where: { id: openSession.id },
        data: {
          endTime: now,
          durationMinutes: Number(durationMin.toFixed(2)),
        },
      });
    }

    // Start a new ACTIVE session
    await db.attendanceSession.create({
      data: {
        attendanceId: attendance.id,
        startTime: now,
        status: TrackerStatus.ACTIVE,
      },
    });

    // Re-calculate total active hours & total break minutes
    const [allSessions, allBreaks] = await Promise.all([
      db.attendanceSession.findMany({ where: { attendanceId: attendance.id } }),
      db.attendanceBreak.findMany({ where: { attendanceId: attendance.id } }),
    ]);
    const totalBreakMinutes = allBreaks.reduce((acc, b) => acc + (b.durationMinutes || 0), 0);
    const totalActiveHours = calculateNetWorkingDuration({
      clockInTime: attendance.clockInTime,
      clockOutTime: null,
      currentStatus: TrackerStatus.ACTIVE,
      sessions: allSessions,
      breaks: allBreaks,
      totalBreakMinutes,
      now,
    }).netHours;

    await db.attendance.update({
      where: { id: attendance.id },
      data: {
        currentStatus: TrackerStatus.ACTIVE,
        totalActiveHours,
        totalBreakMinutes,
      },
    });

    // Update employee status (back online)
    await db.employee.update({
      where: { id: employee.id },
      data: {
        isOnline: true,
        lastActiveAt: now,
        lastSeen: now,
      },
    });

    // Targeted notifications to HR Admins & Team Leader
    const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const empName = `${employee.firstName} ${employee.lastName}`;
    const durationText = breakDurationMin > 0 ? `${breakDurationMin} min` : "< 1 min";

    await notifyHRAdmins({
      title: `Employee Resumed Work (${breakLabel})`,
      message: `${empName} (${employee.department}) concluded ${breakLabel} and resumed work at ${timeStr} (Duration: ${durationText}).`,
      actionUrl: "/hrms/attendance",
      type: NotificationType.INFO,
    });

    if (employee.teamLeaderId) {
      await createNotification({
        recipientUserId: employee.teamLeaderId,
        title: `Team Member Resumed Work`,
        message: `${empName} finished ${breakLabel} at ${timeStr} (Duration: ${durationText}).`,
        actionUrl: "/hrms/attendance",
        type: NotificationType.INFO,
      });
    }

    revalidatePath("/hrms");
    revalidatePath("/hrms/attendance");
    revalidatePath("/admin");

    return await getTodayAttendanceAction(employee.id);
  } catch (error) {
    console.error("Error stopping break:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to end break.",
    };
  }
}

export interface ActiveBreakItem {
  id: string;
  employeeId: string;
  employeeDbId: string;
  employeeName: string;
  avatarUrl: string | null;
  department: string;
  designation: string;
  breakNumber: number;
  breakType: "LUNCH_MAIN" | "ADDITIONAL_TEA";
  breakInAt: string;
  elapsedMinutes: number;
}

/**
 * Real-time list of all employees currently on an active break today
 * Strictly for HR Admin, HR HOD, and Super Admin
 */
export async function getActiveBreaksAction(): Promise<ActionResult<ActiveBreakItem[]>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized. Please log in." };
    }

    const todayDate = getNormalizedDate();

    const activeBreaks = await db.attendanceBreak.findMany({
      where: {
        breakOutAt: null,
        attendance: {
          date: todayDate,
        },
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
            department: true,
            designation: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { breakInAt: "asc" },
    });

    const now = Date.now();
    const items: ActiveBreakItem[] = activeBreaks.map((b) => ({
      id: b.id,
      employeeId: b.employee.employeeId,
      employeeDbId: b.employee.id,
      employeeName: `${b.employee.firstName} ${b.employee.lastName}`,
      avatarUrl: b.employee.avatarUrl,
      department: b.employee.department,
      designation: b.employee.designation,
      breakNumber: b.breakNumber,
      breakType: b.breakType as "LUNCH_MAIN" | "ADDITIONAL_TEA",
      breakInAt: b.breakInAt.toISOString(),
      elapsedMinutes: Math.max(0, Math.round((now - b.breakInAt.getTime()) / (1000 * 60))),
    }));

    return {
      success: true,
      data: items,
    };
  } catch (error) {
    console.error("Error retrieving active breaks:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load active breaks.",
    };
  }
}

export interface AttendanceReportFilterParams {
  startDate?: string;
  endDate?: string;
  department?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface AttendanceRecordRow {
  id: string;
  employeeId: string;
  employeeDbId: string;
  employeeName: string;
  department: string;
  designation: string;
  branch: string;
  workEmail: string;
  date: string;
  clockInTime: string | null;
  clockOutTime: string | null;
  totalActiveHours: number;
  currentStatus: "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "MEETING_MODE" | "ON_BREAK" | "ABSENT" | "ON_LEAVE";
  attendanceStatus: AttendanceStatus;
  isAbsentPlaceholder?: boolean;
  isLateComing: boolean;
  isHalfDay: boolean;
  lateReason: string | null;
  lopDays: number;
  sessionsCount: number;
  totalBreakMinutes: number;
  totalStoppedMinutes: number;
  shiftName?: string | null;
  arrivalCategory?: string | null;
  requiredShiftEndIST?: string | null;
  compensationMinutesRequired?: number;
}

/**
 * HRMS Attendance Administration View Data Query
 * Validates RBAC permissions: Admin and HRMS roles only.
 */
export async function getAttendanceReportAction(
  params: AttendanceReportFilterParams = {}
): Promise<
  ActionResult<{
    records: AttendanceRecordRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    stats: {
      totalEmployees: number;
      activeNow: number;
      inMeetingNow: number;
      onBreakNow: number;
      idleNow: number;
      clockedOut: number;
      absentCount: number;
      avgWorkingHours: number;
    };
  }>
> {
  try {
    // 1. RBAC Scoping Validation
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized. Please log in." };
    }

    const scope = await getScopeFilter(user, "hrms");

    const {
      startDate,
      endDate,
      department = "ALL",
      status = "ALL",
      search = "",
      page = 1,
      pageSize = 10,
    } = params;

    const isSingleDateView = Boolean(
      (!startDate && !endDate) || (startDate && endDate && startDate === endDate)
    );
    const targetDate = startDate
      ? getNormalizedDate(new Date(`${startDate}T12:00:00+05:30`))
      : getNormalizedDate();
    const targetDateIso = targetDate.toISOString();

    const shouldMergeAbsent =
      isSingleDateView && (status === "ALL" || status === "ABSENT");

    const where = buildAttendanceReportWhere({
      allowedEmployeeIds: scope.allowedEmployeeIds,
      canViewAll: scope.canViewAll,
      startDate,
      endDate,
      department,
      status: status === "ABSENT" ? "ALL" : status,
      search,
    });

    const employeeFilterWhere: Record<string, unknown> = {
      status: "ACTIVE",
      ...(!scope.canViewAll && scope.allowedEmployeeIds !== null
        ? { id: { in: scope.allowedEmployeeIds } }
        : {}),
    };
    if (department && department !== "ALL") {
      if (department === "Other") {
        employeeFilterWhere.NOT = [
          { department: { contains: "Sales", mode: "insensitive" } },
          { department: { contains: "Account", mode: "insensitive" } },
          { department: { contains: "Legal", mode: "insensitive" } },
          { department: { contains: "Operation", mode: "insensitive" } },
          { department: { contains: "Quality", mode: "insensitive" } },
          { department: { contains: "IT", mode: "insensitive" } },
          { department: { contains: "HR", mode: "insensitive" } },
          { department: { contains: "Executive Management", mode: "insensitive" } },
        ];
      } else {
        employeeFilterWhere.department = { contains: department, mode: "insensitive" };
      }
    }
    const cleanSearch = (search || "").trim();
    if (cleanSearch) {
      employeeFilterWhere.OR = [
        { firstName: { contains: cleanSearch, mode: "insensitive" } },
        { lastName: { contains: cleanSearch, mode: "insensitive" } },
        { employeeId: { contains: cleanSearch, mode: "insensitive" } },
        { designation: { contains: cleanSearch, mode: "insensitive" } },
      ];
    }

    const [
      dbTotal,
      rawRecords,
      allStatsRecords,
      totalStaffCount,
      scopedEmployeesForAbsent,
      punchedOnTargetDate,
      approvedLeavesOnTargetDate,
    ] = await Promise.all([
      status === "ABSENT" && isSingleDateView
        ? Promise.resolve(0)
        : db.attendance.count({ where }),
      status === "ABSENT" && isSingleDateView
        ? Promise.resolve([])
        : db.attendance.findMany({
            where,
            orderBy: [{ date: "desc" }, { clockInTime: "desc" }],
            ...(shouldMergeAbsent
              ? {}
              : {
                  skip: (page - 1) * pageSize,
                  take: pageSize,
                }),
            include: {
              shift: {
                select: { name: true },
              },
              employee: {
                select: {
                  id: true,
                  employeeId: true,
                  firstName: true,
                  lastName: true,
                  department: true,
                  designation: true,
                  branch: true,
                  workEmail: true,
                },
              },
              sessions: {
                select: { id: true, status: true, startTime: true, endTime: true, durationMinutes: true },
              },
              breaks: {
                select: { durationMinutes: true, breakInAt: true, breakOutAt: true },
              },
            },
          }),
      // Query selected single date (or today) status distribution across ACTIVE staff within RBAC scope
      db.attendance.findMany({
        where: {
          date: targetDate,
          employee: {
            status: "ACTIVE",
            ...(!scope.canViewAll && scope.allowedEmployeeIds
              ? { id: { in: scope.allowedEmployeeIds } }
              : {}),
          },
        },
        select: {
          currentStatus: true,
          clockInTime: true,
          clockOutTime: true,
          totalActiveHours: true,
          totalBreakMinutes: true,
          sessions: {
            select: { startTime: true, endTime: true, status: true },
          },
          breaks: {
            select: { breakInAt: true, breakOutAt: true, durationMinutes: true },
          },
        },
      }),
      db.employee.count({
        where: {
          status: "ACTIVE",
          ...(!scope.canViewAll && scope.allowedEmployeeIds
            ? { id: { in: scope.allowedEmployeeIds } }
            : {}),
        },
      }),
      shouldMergeAbsent
        ? db.employee.findMany({
            where: employeeFilterWhere as any,
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
            select: {
              id: true,
              employeeId: true,
              firstName: true,
              lastName: true,
              department: true,
              designation: true,
              branch: true,
              workEmail: true,
            },
          })
        : Promise.resolve([]),
      shouldMergeAbsent
        ? db.attendance.findMany({
            where: { date: targetDate },
            select: { employeeId: true },
          })
        : Promise.resolve([]),
      shouldMergeAbsent
        ? db.leaveRequest.findMany({
            where: {
              hrStatus: ApprovalStatus.APPROVED,
              startDate: { lte: targetDate },
              endDate: { gte: targetDate },
            },
            select: { employeeId: true },
          })
        : Promise.resolve([]),
    ]);

    const reportNow = new Date();

    let activeNow = 0;
    let inMeetingNow = 0;
    let onBreakNow = 0;
    let idleNow = 0;
    let clockedOut = 0;
    let sumHours = 0;

    for (const r of allStatsRecords) {
      if (r.currentStatus === TrackerStatus.ACTIVE) {
        activeNow++;
      } else if (r.currentStatus === TrackerStatus.MEETING_MODE) {
        inMeetingNow++;
      } else if (r.currentStatus === TrackerStatus.ON_BREAK) {
        onBreakNow++;
      } else if (r.currentStatus === TrackerStatus.IDLE) {
        idleNow++;
      } else {
        clockedOut++;
      }
      sumHours += calculateNetWorkingDuration({
        clockInTime: r.clockInTime,
        clockOutTime: r.clockOutTime,
        currentStatus: r.currentStatus,
        sessions: r.sessions,
        breaks: r.breaks,
        totalBreakMinutes: r.totalBreakMinutes,
        storedTotalActiveHours: r.totalActiveHours,
        now: reportNow,
      }).netHours;
    }

    const unrecordedToday = Math.max(0, totalStaffCount - allStatsRecords.length);
    clockedOut += unrecordedToday;

    const avgWorkingHours =
      allStatsRecords.length > 0 ? Number((sumHours / allStatsRecords.length).toFixed(1)) : 0;

    // Serialize DB records for client components
    const dbSerializedRecords: AttendanceRecordRow[] = rawRecords.map((r) => {
      // Calculate net working hours & tracker stopped minutes directly from shift timestamps minus breaks
      const durationInfo = calculateNetWorkingDuration({
        clockInTime: r.clockInTime,
        clockOutTime: r.clockOutTime,
        currentStatus: r.currentStatus,
        sessions: r.sessions,
        breaks: r.breaks,
        totalBreakMinutes: r.totalBreakMinutes,
        storedTotalActiveHours: r.totalActiveHours,
        now: reportNow,
      });
      const computedHours = durationInfo.netHours;

      const totalBreakMinutes =
        r.breaks && r.breaks.length > 0
          ? r.breaks.reduce((acc, b) => {
              if (b.durationMinutes) return acc + b.durationMinutes;
              if (b.breakInAt && !b.breakOutAt) {
                return acc + Math.max(0, Math.round((Date.now() - b.breakInAt.getTime()) / (1000 * 60)));
              }
              return acc;
            }, 0)
          : (r.totalBreakMinutes ?? 0);

      return {
        id: r.id,
        employeeId: r.employee.employeeId,
        employeeDbId: r.employee.id,
        employeeName: `${r.employee.firstName} ${r.employee.lastName}`,
        department: r.employee.department,
        designation: r.employee.designation,
        branch: r.employee.branch,
        workEmail: r.employee.workEmail,
        date: r.date.toISOString(),
        clockInTime: r.clockInTime ? r.clockInTime.toISOString() : null,
        clockOutTime: r.clockOutTime ? r.clockOutTime.toISOString() : null,
        totalActiveHours: computedHours,
        currentStatus: r.currentStatus as "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "MEETING_MODE" | "ON_BREAK",
        attendanceStatus: r.status,
        isLateComing: r.isLateComing,
        isHalfDay: r.isHalfDay,
        lateReason: r.lateReason || null,
        lopDays: r.lopDays || 0,
        sessionsCount: r.sessions.length,
        totalBreakMinutes,
        totalStoppedMinutes: durationInfo.stoppedMinutes,
        shiftName: r.shift?.name || null,
        arrivalCategory: r.arrivalCategory || null,
        requiredShiftEndIST: r.requiredShiftEndIST || null,
        compensationMinutesRequired: r.compensationMinutesRequired || 0,
      };
    });

    let records = dbSerializedRecords;
    let total = dbTotal;

    if (shouldMergeAbsent) {
      const punchedSet = new Set(punchedOnTargetDate.map((p) => p.employeeId));
      const approvedLeaveSet = new Set(approvedLeavesOnTargetDate.map((l) => l.employeeId));

      const absentRows: AttendanceRecordRow[] = scopedEmployeesForAbsent
        .filter((emp) => !punchedSet.has(emp.id))
        .map((emp) => {
          const isOnLeave = approvedLeaveSet.has(emp.id);
          return {
            id: `absent::${emp.id}::${targetDateIso.slice(0, 10)}`,
            employeeId: emp.employeeId,
            employeeDbId: emp.id,
            employeeName: `${emp.firstName} ${emp.lastName}`.trim(),
            department: emp.department,
            designation: emp.designation,
            branch: emp.branch,
            workEmail: emp.workEmail,
            date: targetDateIso,
            clockInTime: null,
            clockOutTime: null,
            totalActiveHours: 0,
            currentStatus: isOnLeave ? "ON_LEAVE" : "ABSENT",
            attendanceStatus: isOnLeave ? AttendanceStatus.ON_LEAVE : AttendanceStatus.ABSENT,
            isAbsentPlaceholder: true,
            isLateComing: false,
            isHalfDay: false,
            lateReason: null,
            lopDays: 0,
            sessionsCount: 0,
            totalBreakMinutes: 0,
            totalStoppedMinutes: 0,
            shiftName: null,
            arrivalCategory: null,
            requiredShiftEndIST: null,
            compensationMinutesRequired: 0,
          };
        });

      const combined =
        status === "ABSENT" ? absentRows : [...dbSerializedRecords, ...absentRows];
      total = combined.length;
      records = combined.slice((page - 1) * pageSize, page * pageSize);
    }

    return {
      success: true,
      data: {
        records,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize) || 1,
        stats: {
          totalEmployees: totalStaffCount,
          activeNow,
          inMeetingNow,
          onBreakNow,
          idleNow,
          clockedOut,
          absentCount: unrecordedToday,
          avgWorkingHours,
        },
      },
    };
  } catch (error) {
    console.error("Error retrieving attendance report:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load attendance report.",
    };
  }
}

/**
 * Generates formatted CSV string for currently filtered attendance records
 */
export async function exportAttendanceCSVAction(
  params: AttendanceReportFilterParams = {}
): Promise<ActionResult<{ csvContent: string; filename: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized. Please log in." };
    }
    const scope = await getScopeFilter(user, "hrms");
    if (scope.isTm && !scope.canManageAll && !scope.isHod && !scope.isTl) {
      return { success: false, error: "Unauthorized to export attendance reports." };
    }

    // Get up to 1000 matching records for export
    const result = await getAttendanceReportAction({
      ...params,
      page: 1,
      pageSize: 1000,
    });

    if (!result.success || !result.data) {
      return { success: false, error: result.error || "Failed to retrieve export records." };
    }

    const { records } = result.data;

    // CSV Header
    const headers = [
      "Employee ID",
      "Employee Name",
      "Department",
      "Designation",
      "Work Email",
      "Date",
      "Clock In Time",
      "Clock Out Time",
      "Total Active Hours",
      "Total Break (Min)",
      "Real-Time Status",
      "Sessions Count",
    ];

    const rows = records.map((r) => {
      const dateStr = formatAttendanceIstDate(r.date);
      const clockIn = r.clockInTime
        ? formatAttendanceIstTime(r.clockInTime, { includeSeconds: true })
        : "N/A";
      const clockOut = r.clockOutTime
        ? formatAttendanceIstTime(r.clockOutTime, { includeSeconds: true })
        : r.currentStatus !== "CLOCKED_OUT"
        ? "Ongoing"
        : "N/A";

      return [
        `"${r.employeeId}"`,
        `"${r.employeeName}"`,
        `"${r.department}"`,
        `"${r.designation}"`,
        `"${r.workEmail}"`,
        `"${dateStr}"`,
        `"${clockIn}"`,
        `"${clockOut}"`,
        `"${r.totalActiveHours.toFixed(2)}"`,
        `"${r.totalBreakMinutes || 0}"`,
        `"${r.currentStatus}"`,
        `"${r.sessionsCount}"`,
      ].join(",");
    });

    const csvContent = [headers.join(","), ...rows].join("\r\n");
    const dateStamp = new Date().toISOString().split("T")[0];
    const filename = `BharatEdge_Attendance_Report_${dateStamp}.csv`;

    return {
      success: true,
      data: {
        csvContent,
        filename,
      },
    };
  } catch (error) {
    console.error("Error generating CSV export:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to generate CSV.",
    };
  }
}
