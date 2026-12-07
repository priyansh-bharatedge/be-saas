"use server";

import { revalidatePath } from "next/cache";
import { NotificationType } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { isHrAdminRole } from "@/lib/auth/rbac";
import { getIstComponents } from "@/lib/hrms/attendance-rules";
import {
  computeShiftDurationMinutes,
  deriveShiftWindows,
  ensureDefaultShifts,
  formatHHMMToIst12h,
  getMonthlyAttendanceQuotaSummary,
  parseHHMMToMinutes,
  resolveEmployeeDisplayShift,
  SHIFT_DAY_CODES,
  ShiftDayCode,
} from "@/lib/hrms/shifts";
import {
  normalizeShiftHHMM,
  validateShiftWindowsChronology,
} from "@/lib/hrms/shift-validation";

export interface ShiftConflictItem {
  assignmentId: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  existingShiftId: string;
  existingShiftName: string;
  overlappingDays: string[];
}

export interface SerializedShiftAssignment {
  id: string;
  shiftId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  department: string;
  branch: string;
  designation: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
}

export interface SerializedShiftItem {
  id: string;
  name: string;
  startTimeIST: string;
  endTimeIST: string;
  startTime12h: string;
  endTime12h: string;
  durationMinutes: number;
  earlyLockStartIST: string;
  earlyClockInOpenIST: string;
  flexEndIST: string;
  lateMarkEndIST: string;
  applicableDays: string[];
  applyToAll: boolean;
  isDefault: boolean;
  isActive: boolean;
  assignments: SerializedShiftAssignment[];
  createdAt: string;
  updatedAt: string;
}

export interface ShiftDirectoryEmployee {
  id: string;
  employeeId: string;
  name: string;
  workEmail: string;
  department: string;
  branch: string;
  designation: string;
}

export interface ShiftsWorkspaceData {
  canManageShifts: boolean;
  shifts: SerializedShiftItem[];
  employees: ShiftDirectoryEmployee[];
  myActiveShift: SerializedShiftItem | null;
  monthlyPools: {
    lateMarksUsed: number;
    lateMarksMax: number;
    shortLeavesUsed: number;
    shortLeavesMax: number;
    halfDaysThisMonth: number;
    paidLeaveRemaining: number;
  };
}

export interface ShiftActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  statusCode?: number;
  code?: string;
  conflicts?: ShiftConflictItem[];
}

function parseYmdToUtcDate(ymd?: string | null): Date | null {
  if (!ymd) return null;
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function normalizeDays(days?: string[]): ShiftDayCode[] {
  if (!Array.isArray(days)) return [];
  const validSet = new Set<string>(SHIFT_DAY_CODES);
  const seen = new Set<ShiftDayCode>();
  const out: ShiftDayCode[] = [];
  for (const d of days) {
    const up = String(d).trim().toUpperCase() as ShiftDayCode;
    if (validSet.has(up) && !seen.has(up)) {
      seen.add(up);
      out.push(up);
    }
  }
  return out;
}

function dateRangesOverlap(
  aStart: Date,
  aEnd: Date | null,
  bStart: Date,
  bEnd: Date | null
): boolean {
  const aS = aStart.getTime();
  const aE = aEnd ? aEnd.getTime() : Number.MAX_SAFE_INTEGER;
  const bS = bStart.getTime();
  const bE = bEnd ? bEnd.getTime() : Number.MAX_SAFE_INTEGER;
  return aS <= bE && bS <= aE;
}

export async function getShiftsWorkspaceAction(): Promise<
  ShiftActionResult<ShiftsWorkspaceData>
> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }

    const ist = getIstComponents();
    await ensureDefaultShifts(user.id);

    const [shiftsRaw, employeesRaw, myDisplayShift, monthlyPools] = await Promise.all([
      db.shift.findMany({
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        include: {
          assignments: {
            where: { isActive: true },
            include: {
              employee: {
                select: {
                  id: true,
                  employeeId: true,
                  firstName: true,
                  lastName: true,
                  department: true,
                  branch: true,
                  designation: true,
                },
              },
            },
            orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
          },
        },
      }),
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          department: true,
          branch: true,
          designation: true,
        },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      }),
      resolveEmployeeDisplayShift(user.id, ist),
      getMonthlyAttendanceQuotaSummary(user.id, ist),
    ]);

    const serialize = (s: (typeof shiftsRaw)[number]): SerializedShiftItem => ({
      id: s.id,
      name: s.name,
      startTimeIST: s.startTimeIST,
      endTimeIST: s.endTimeIST,
      startTime12h: formatHHMMToIst12h(s.startTimeIST),
      endTime12h: formatHHMMToIst12h(s.endTimeIST),
      durationMinutes: computeShiftDurationMinutes(s.startTimeIST, s.endTimeIST),
      earlyLockStartIST: s.earlyLockStartIST,
      earlyClockInOpenIST: s.earlyClockInOpenIST,
      flexEndIST: s.flexEndIST,
      lateMarkEndIST: s.lateMarkEndIST,
      applicableDays: s.applicableDays,
      applyToAll: s.applyToAll,
      isDefault: s.isDefault,
      isActive: s.isActive,
      assignments: s.assignments.map((a) => ({
        id: a.id,
        shiftId: a.shiftId,
        employeeId: a.employeeId,
        employeeCode: a.employee.employeeId,
        employeeName: `${a.employee.firstName} ${a.employee.lastName}`.trim(),
        department: a.employee.department,
        branch: a.employee.branch,
        designation: a.employee.designation,
        effectiveFrom: a.effectiveFrom.toISOString().slice(0, 10),
        effectiveTo: a.effectiveTo ? a.effectiveTo.toISOString().slice(0, 10) : null,
        isActive: a.isActive,
      })),
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    });

    const shifts = shiftsRaw.map(serialize);
    const myActiveShift = myDisplayShift
      ? shifts.find((s) => s.id === myDisplayShift.id) || null
      : null;

    return {
      success: true,
      data: {
        canManageShifts: isHrAdminRole(user),
        shifts,
        employees: employeesRaw.map((e) => ({
          id: e.id,
          employeeId: e.employeeId,
          name: `${e.firstName} ${e.lastName}`.trim(),
          workEmail: e.workEmail,
          department: e.department,
          branch: e.branch,
          designation: e.designation,
        })),
        myActiveShift,
        monthlyPools,
      },
    };
  } catch (err: unknown) {
    console.error("[getShiftsWorkspaceAction Error]:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to load Shifts workspace.",
    };
  }
}

export async function createOrUpdateShiftAction(params: {
  id?: string;
  name: string;
  startTimeIST: string;
  endTimeIST: string;
  applicableDays: string[];
  applyToAll?: boolean;
  isActive?: boolean;
  assignEmployeeIds?: string[];
  effectiveFrom?: string;
  effectiveTo?: string | null;
  replaceOverlapping?: boolean;
  earlyLockStartIST?: string;
  earlyClockInOpenIST?: string;
  flexEndIST?: string;
  lateMarkEndIST?: string;
}): Promise<ShiftActionResult<SerializedShiftItem>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }
    if (!isHrAdminRole(user)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: Only HR Admin or Super Admin can create or edit shifts.",
      };
    }

    const name = (params.name || "").trim();
    if (!name || name.length < 2) {
      return {
        success: false,
        statusCode: 400,
        error: "Shift Name must be at least 2 characters.",
      };
    }

    const startMins = parseHHMMToMinutes(params.startTimeIST);
    const endMins = parseHHMMToMinutes(params.endTimeIST);
    if (startMins === null || endMins === null) {
      return {
        success: false,
        statusCode: 400,
        error: "From Time and To Time must be valid HH:MM IST values.",
      };
    }
    if (startMins === endMins) {
      return {
        success: false,
        statusCode: 400,
        error: "Shift From Time and To Time cannot be identical.",
      };
    }

    const normalizedDays = normalizeDays(params.applicableDays);
    if (normalizedDays.length === 0) {
      return {
        success: false,
        statusCode: 400,
        error: "Select at least one applicable day of the week.",
      };
    }

    const normalizedStart = normalizeShiftHHMM(params.startTimeIST)!;
    const normalizedEnd = normalizeShiftHHMM(params.endTimeIST)!;

    let existingShift = null;
    if (params.id) {
      existingShift = await db.shift.findUnique({ where: { id: params.id } });
      if (!existingShift) {
        return { success: false, statusCode: 404, error: "Shift not found." };
      }
    }

    const isSatOnly = normalizedDays.length === 1 && normalizedDays[0] === "SAT";
    const derived = deriveShiftWindows(normalizedStart, {
      isSaturdayOnly: isSatOnly,
    });

    const resolveThreshold = (
      rawVal: string | undefined,
      existingVal: string | undefined,
      derivedVal: string
    ): string | null => {
      if (rawVal === undefined) return existingVal || derivedVal;
      return normalizeShiftHHMM(rawVal);
    };

    const earlyLockStartIST = resolveThreshold(
      params.earlyLockStartIST,
      existingShift?.earlyLockStartIST,
      derived.earlyLockStartIST
    );
    const earlyClockInOpenIST = resolveThreshold(
      params.earlyClockInOpenIST,
      existingShift?.earlyClockInOpenIST,
      derived.earlyClockInOpenIST
    );
    const flexEndIST = resolveThreshold(
      params.flexEndIST,
      existingShift?.flexEndIST,
      derived.flexEndIST
    );
    const lateMarkEndIST = resolveThreshold(
      params.lateMarkEndIST,
      existingShift?.lateMarkEndIST,
      derived.lateMarkEndIST
    );

    if (
      !earlyLockStartIST ||
      !earlyClockInOpenIST ||
      !flexEndIST ||
      !lateMarkEndIST
    ) {
      return {
        success: false,
        statusCode: 400,
        error: "All enforcement window thresholds must be valid HH:MM IST times.",
      };
    }

    const chronologyCheck = validateShiftWindowsChronology({
      startTimeIST: normalizedStart,
      endTimeIST: normalizedEnd,
      earlyLockStartIST,
      earlyClockInOpenIST,
      flexEndIST,
      lateMarkEndIST,
    });
    if (!chronologyCheck.valid) {
      return {
        success: false,
        statusCode: 400,
        error: chronologyCheck.error,
      };
    }

    const existingSameName = await db.shift.findFirst({
      where: {
        name: { equals: name, mode: "insensitive" },
        ...(params.id ? { id: { not: params.id } } : {}),
      },
      select: { id: true },
    });
    if (existingSameName) {
      return {
        success: false,
        statusCode: 409,
        error: `A shift named "${name}" already exists.`,
      };
    }

    const ist = getIstComponents();
    const effectiveFromDate =
      parseYmdToUtcDate(params.effectiveFrom) || ist.normalizedDate;
    const effectiveToDate = params.effectiveTo
      ? parseYmdToUtcDate(params.effectiveTo)
      : null;

    if (
      effectiveToDate &&
      effectiveToDate.getTime() < effectiveFromDate.getTime()
    ) {
      return {
        success: false,
        statusCode: 400,
        error: "Effective To date cannot be earlier than Effective From date.",
      };
    }

    const assignIds = Array.from(
      new Set((params.assignEmployeeIds || []).filter(Boolean))
    );

    // Check overlapping active assignments on the same days
    let conflictIdsToDeactivate: string[] = [];
    if (assignIds.length > 0) {
      const existingAssignments = await db.shiftAssignment.findMany({
        where: {
          employeeId: { in: assignIds },
          isActive: true,
          ...(params.id ? { shiftId: { not: params.id } } : {}),
        },
        include: {
          shift: {
            select: { id: true, name: true, applicableDays: true },
          },
          employee: {
            select: {
              id: true,
              employeeId: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      });

      const daySet = new Set<string>(normalizedDays);
      const conflicts: ShiftConflictItem[] = [];

      for (const a of existingAssignments) {
        const overlappingDays = a.shift.applicableDays.filter((d) => daySet.has(d));
        if (overlappingDays.length === 0) continue;
        if (
          !dateRangesOverlap(
            a.effectiveFrom,
            a.effectiveTo,
            effectiveFromDate,
            effectiveToDate
          )
        ) {
          continue;
        }
        conflicts.push({
          assignmentId: a.id,
          employeeId: a.employeeId,
          employeeName: `${a.employee.firstName} ${a.employee.lastName}`.trim(),
          employeeCode: a.employee.employeeId,
          existingShiftId: a.shift.id,
          existingShiftName: a.shift.name,
          overlappingDays,
        });
      }

      if (conflicts.length > 0 && !params.replaceOverlapping) {
        return {
          success: false,
          statusCode: 409,
          code: "OVERLAPPING_ASSIGNMENT",
          conflicts,
          error: `${conflicts.length} employee(s) already have an overlapping active shift assignment (${conflicts
            .slice(0, 2)
            .map((c) => `${c.employeeName}: ${c.existingShiftName}`)
            .join(", ")}). Confirm to replace their existing shift.`,
        };
      }

      conflictIdsToDeactivate = conflicts.map((c) => c.assignmentId);
    }

    const saved = await db.$transaction(async (tx) => {
      const shiftRecord = existingShift
        ? await tx.shift.update({
            where: { id: existingShift.id },
            data: {
              name,
              startTimeIST: normalizedStart,
              endTimeIST: normalizedEnd,
              earlyLockStartIST,
              earlyClockInOpenIST,
              flexEndIST,
              lateMarkEndIST,
              applicableDays: normalizedDays,
              applyToAll: Boolean(params.applyToAll),
              ...(params.isActive !== undefined ? { isActive: params.isActive } : {}),
            },
          })
        : await tx.shift.create({
            data: {
              name,
              startTimeIST: normalizedStart,
              endTimeIST: normalizedEnd,
              earlyLockStartIST,
              earlyClockInOpenIST,
              flexEndIST,
              lateMarkEndIST,
              applicableDays: normalizedDays,
              applyToAll: Boolean(params.applyToAll),
              isDefault: false,
              isActive: params.isActive !== false,
              createdById: user.id,
            },
          });

      if (conflictIdsToDeactivate.length > 0) {
        await tx.shiftAssignment.updateMany({
          where: { id: { in: conflictIdsToDeactivate } },
          data: { isActive: false },
        });
      }

      const newlyAssignedEmpIds: string[] = [];
      if (assignIds.length > 0) {
        const alreadyOnThisShift = await tx.shiftAssignment.findMany({
          where: {
            shiftId: shiftRecord.id,
            employeeId: { in: assignIds },
            isActive: true,
          },
          select: { id: true, employeeId: true },
        });
        const existingEmpSet = new Set(alreadyOnThisShift.map((x) => x.employeeId));

        for (const empId of assignIds) {
          if (existingEmpSet.has(empId)) {
            await tx.shiftAssignment.updateMany({
              where: {
                shiftId: shiftRecord.id,
                employeeId: empId,
                isActive: true,
              },
              data: {
                effectiveFrom: effectiveFromDate,
                effectiveTo: effectiveToDate,
                assignedById: user.id,
              },
            });
          } else {
            await tx.shiftAssignment.create({
              data: {
                shiftId: shiftRecord.id,
                employeeId: empId,
                effectiveFrom: effectiveFromDate,
                effectiveTo: effectiveToDate,
                isActive: true,
                assignedById: user.id,
              },
            });
            newlyAssignedEmpIds.push(empId);
          }
        }
      }

      // Automated In-App Notifications
      const from12 = formatHHMMToIst12h(shiftRecord.startTimeIST);
      const to12 = formatHHMMToIst12h(shiftRecord.endTimeIST);
      const effLabel = effectiveFromDate.toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
      });

      let notifyRecipientIds: string[] = [...assignIds];
      if (shiftRecord.applyToAll && !shiftRecord.isDefault) {
        const activeEmps = await tx.employee.findMany({
          where: { status: "ACTIVE" },
          select: { id: true },
        });
        notifyRecipientIds = Array.from(
          new Set([...notifyRecipientIds, ...activeEmps.map((e) => e.id)])
        );
      } else if (existingShift && assignIds.length === 0) {
        const currentAssigned = await tx.shiftAssignment.findMany({
          where: { shiftId: shiftRecord.id, isActive: true },
          select: { employeeId: true },
        });
        notifyRecipientIds = currentAssigned.map((a) => a.employeeId);
      }

      if (notifyRecipientIds.length > 0) {
        await tx.notification.createMany({
          data: notifyRecipientIds.map((recipientId) => ({
            recipientId,
            title: newlyAssignedEmpIds.includes(recipientId)
              ? `Shift Assigned: ${shiftRecord.name}`
              : `Shift Schedule Updated: ${shiftRecord.name}`,
            message: `HR assigned you to ${shiftRecord.name} (${from12} – ${to12} IST) effective ${effLabel}.`,
            type: NotificationType.INFO,
            actionUrl: "/hrms/shifts",
          })),
        });
      }

      return tx.shift.findUniqueOrThrow({
        where: { id: shiftRecord.id },
        include: {
          assignments: {
            where: { isActive: true },
            include: {
              employee: {
                select: {
                  id: true,
                  employeeId: true,
                  firstName: true,
                  lastName: true,
                  department: true,
                  branch: true,
                  designation: true,
                },
              },
            },
          },
        },
      });
    });

    revalidatePath("/hrms/shifts");
    revalidatePath("/hrms/attendance");
    revalidatePath("/hrms");
    revalidatePath("/hrms/leave");

    return {
      success: true,
      data: {
        id: saved.id,
        name: saved.name,
        startTimeIST: saved.startTimeIST,
        endTimeIST: saved.endTimeIST,
        startTime12h: formatHHMMToIst12h(saved.startTimeIST),
        endTime12h: formatHHMMToIst12h(saved.endTimeIST),
        durationMinutes: computeShiftDurationMinutes(saved.startTimeIST, saved.endTimeIST),
        earlyLockStartIST: saved.earlyLockStartIST,
        earlyClockInOpenIST: saved.earlyClockInOpenIST,
        flexEndIST: saved.flexEndIST,
        lateMarkEndIST: saved.lateMarkEndIST,
        applicableDays: saved.applicableDays,
        applyToAll: saved.applyToAll,
        isDefault: saved.isDefault,
        isActive: saved.isActive,
        assignments: saved.assignments.map((a) => ({
          id: a.id,
          shiftId: a.shiftId,
          employeeId: a.employeeId,
          employeeCode: a.employee.employeeId,
          employeeName: `${a.employee.firstName} ${a.employee.lastName}`.trim(),
          department: a.employee.department,
          branch: a.employee.branch,
          designation: a.employee.designation,
          effectiveFrom: a.effectiveFrom.toISOString().slice(0, 10),
          effectiveTo: a.effectiveTo ? a.effectiveTo.toISOString().slice(0, 10) : null,
          isActive: a.isActive,
        })),
        createdAt: saved.createdAt.toISOString(),
        updatedAt: saved.updatedAt.toISOString(),
      },
    };
  } catch (err: unknown) {
    console.error("[createOrUpdateShiftAction Error]:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to save shift.",
    };
  }
}

export async function assignEmployeesToShiftAction(params: {
  shiftId: string;
  employeeIds: string[];
  effectiveFrom?: string;
  effectiveTo?: string | null;
  replaceOverlapping?: boolean;
}): Promise<ShiftActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, statusCode: 401, error: "Unauthorized." };
    if (!isHrAdminRole(user)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: Only HR Admin or Super Admin can assign shifts.",
      };
    }

    const shift = await db.shift.findUnique({ where: { id: params.shiftId } });
    if (!shift) {
      return { success: false, statusCode: 404, error: "Shift not found." };
    }

    const uniqueEmpIds = Array.from(new Set((params.employeeIds || []).filter(Boolean)));
    if (uniqueEmpIds.length === 0) {
      return {
        success: false,
        statusCode: 400,
        error: "Select at least one employee to assign.",
      };
    }

    const ist = getIstComponents();
    const effectiveFromDate =
      parseYmdToUtcDate(params.effectiveFrom) || ist.normalizedDate;
    const effectiveToDate = params.effectiveTo
      ? parseYmdToUtcDate(params.effectiveTo)
      : null;

    if (effectiveToDate && effectiveToDate.getTime() < effectiveFromDate.getTime()) {
      return {
        success: false,
        statusCode: 400,
        error: "Effective To date cannot be earlier than Effective From date.",
      };
    }

    const existingOthers = await db.shiftAssignment.findMany({
      where: {
        employeeId: { in: uniqueEmpIds },
        isActive: true,
        shiftId: { not: shift.id },
      },
      include: {
        shift: { select: { id: true, name: true, applicableDays: true } },
        employee: {
          select: { id: true, employeeId: true, firstName: true, lastName: true },
        },
      },
    });

    const daySet = new Set(shift.applicableDays);
    const conflicts: ShiftConflictItem[] = [];
    for (const a of existingOthers) {
      const overlappingDays = a.shift.applicableDays.filter((d) => daySet.has(d));
      if (overlappingDays.length === 0) continue;
      if (
        !dateRangesOverlap(
          a.effectiveFrom,
          a.effectiveTo,
          effectiveFromDate,
          effectiveToDate
        )
      ) {
        continue;
      }
      conflicts.push({
        assignmentId: a.id,
        employeeId: a.employeeId,
        employeeName: `${a.employee.firstName} ${a.employee.lastName}`.trim(),
        employeeCode: a.employee.employeeId,
        existingShiftId: a.shift.id,
        existingShiftName: a.shift.name,
        overlappingDays,
      });
    }

    if (conflicts.length > 0 && !params.replaceOverlapping) {
      return {
        success: false,
        statusCode: 409,
        code: "OVERLAPPING_ASSIGNMENT",
        conflicts,
        error: `${conflicts.length} employee(s) already have an overlapping active shift. Confirm to replace.`,
      };
    }

    const from12 = formatHHMMToIst12h(shift.startTimeIST);
    const to12 = formatHHMMToIst12h(shift.endTimeIST);
    const effLabel = effectiveFromDate.toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    await db.$transaction(async (tx) => {
      if (conflicts.length > 0) {
        await tx.shiftAssignment.updateMany({
          where: { id: { in: conflicts.map((c) => c.assignmentId) } },
          data: { isActive: false },
        });
      }

      const currentOnSame = await tx.shiftAssignment.findMany({
        where: {
          shiftId: shift.id,
          employeeId: { in: uniqueEmpIds },
          isActive: true,
        },
        select: { employeeId: true },
      });
      const existingSet = new Set(currentOnSame.map((c) => c.employeeId));

      for (const empId of uniqueEmpIds) {
        if (existingSet.has(empId)) {
          await tx.shiftAssignment.updateMany({
            where: { shiftId: shift.id, employeeId: empId, isActive: true },
            data: {
              effectiveFrom: effectiveFromDate,
              effectiveTo: effectiveToDate,
              assignedById: user.id,
            },
          });
        } else {
          await tx.shiftAssignment.create({
            data: {
              shiftId: shift.id,
              employeeId: empId,
              effectiveFrom: effectiveFromDate,
              effectiveTo: effectiveToDate,
              isActive: true,
              assignedById: user.id,
            },
          });
        }
      }

      await tx.notification.createMany({
        data: uniqueEmpIds.map((recipientId) => ({
          recipientId,
          title: `Shift Assigned: ${shift.name}`,
          message: `HR assigned you to ${shift.name} (${from12} – ${to12} IST) effective ${effLabel}.`,
          type: NotificationType.INFO,
          actionUrl: "/hrms/shifts",
        })),
      });
    });

    revalidatePath("/hrms/shifts");
    revalidatePath("/hrms/attendance");
    revalidatePath("/hrms");

    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to assign employees to shift.",
    };
  }
}

export async function unassignShiftAssignmentAction(
  assignmentId: string
): Promise<ShiftActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, statusCode: 401, error: "Unauthorized." };
    if (!isHrAdminRole(user)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: Only HR Admin or Super Admin can unassign shifts.",
      };
    }

    const existing = await db.shiftAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (!existing) {
      return { success: false, statusCode: 404, error: "Shift assignment not found." };
    }

    await db.shiftAssignment.update({
      where: { id: assignmentId },
      data: { isActive: false },
    });

    revalidatePath("/hrms/shifts");
    revalidatePath("/hrms/attendance");
    revalidatePath("/hrms");

    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to remove shift assignment.",
    };
  }
}

export async function deleteShiftAction(shiftId: string): Promise<ShiftActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, statusCode: 401, error: "Unauthorized." };
    if (!isHrAdminRole(user)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: Only HR Admin or Super Admin can delete shifts.",
      };
    }

    const existing = await db.shift.findUnique({ where: { id: shiftId } });
    if (!existing) {
      return { success: false, statusCode: 404, error: "Shift not found." };
    }
    if (existing.isDefault) {
      return {
        success: false,
        statusCode: 400,
        error: `Default shift "${existing.name}" cannot be deleted.`,
      };
    }

    await db.shift.delete({ where: { id: shiftId } });

    revalidatePath("/hrms/shifts");
    revalidatePath("/hrms/attendance");
    revalidatePath("/hrms");

    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete shift.",
    };
  }
}
