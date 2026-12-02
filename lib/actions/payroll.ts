"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getScopeFilter, requirePermission } from "@/lib/auth/rbac";
import {
  PayrollPaymentStatus,
  NotificationType,
} from "@prisma/client";
import { createNotification } from "@/lib/actions/notifications";
import {
  getOrCreatePayrollConfig,
  runMonthlyPayrollEngine,
} from "@/lib/hrms/payroll-engine";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

const payrollConfigSchema = z.object({
  minDailyTtMinutes: z.coerce.number().min(0).max(1440),
  minMonthlyTtMinutes: z.coerce.number().min(0).max(40000),
  ttPenaltyRatePerMinute: z.coerce.number().min(0).max(5000),
  shortfallDeductionPercentage: z.coerce.number().min(0).max(100),
  professionalTax: z.coerce.number().min(0).max(5000),
});

const employeeSalarySchema = z.object({
  employeeId: z.string().uuid(),
  fixedSalary: z.coerce.number().min(0),
  variableSalary: z.coerce.number().min(0),
});

function serializePayrollRecord(r: any) {
  return {
    id: r.id,
    employeeDbId: r.employeeId,
    employeeName: r.employee
      ? `${r.employee.firstName} ${r.employee.lastName}`
      : undefined,
    employeeId: r.employee?.employeeId,
    department: r.employee?.department,
    designation: r.employee?.designation,
    branch: r.employee?.branch,
    pfApplicable: r.employee?.pfApplicable,
    pfNumber: r.employee?.pfNumber,
    bankDetails: r.employee?.bankName
      ? `${r.employee.bankName} (${(r.employee.bankAccountNumber || "").slice(-4)})`
      : undefined,
    month: r.month,
    year: r.year,
    baseSalary: Number(r.baseSalary || 0),
    fixedPay: Number(r.fixedPay || 0),
    variablePay: Number(r.variablePay || 0),
    attendanceDeduction: Number(r.attendanceDeduction || 0),
    ttDeduction: Number(r.ttDeduction || 0),
    shortfallDeduction: Number(r.shortfallDeduction || 0),
    pfDeduction: Number(r.pfDeduction || 0),
    professionalTax: Number(r.professionalTax ?? 200),
    deductions: Number(r.deductions || 0),
    reimbursementsAdded: Number(r.reimbursementsAdded || 0),
    netPayable: Number(r.netPayable || 0),
    breakdown: r.breakdown || null,
    paymentStatus: r.paymentStatus,
    paidAt: r.paidAt?.toISOString() || null,
    paymentReference: r.remarks,
    payslipUrl: r.payslipUrl,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * Fetches personal monthly payslips for logged-in employee
 */
export async function getMyPayrollsAction(): Promise<ActionResult<any[]>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const records = await db.payrollRecord.findMany({
      where: { employeeId: user.id },
      orderBy: [{ year: "desc" }, { month: "desc" }],
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            employeeId: true,
            department: true,
            designation: true,
            branch: true,
            pfApplicable: true,
            pfNumber: true,
            bankName: true,
            bankAccountNumber: true,
          },
        },
      },
    });

    return {
      success: true,
      data: records.map(serializePayrollRecord),
    };
  } catch (error) {
    console.error("Error fetching my payroll:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load payroll.",
    };
  }
}

/**
 * Fetches company payroll records for HR Admin / Finance desk
 */
export async function getAllPayrollsAction(params: {
  month?: number;
  year?: number;
  status?: string;
  department?: string;
} = {}): Promise<ActionResult<any[]>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getScopeFilter(user, "hrms");
    if (!scope.isHrAdmin && !scope.isSuperAdmin) {
      return {
        success: false,
        error: "Access Denied: Only HR Admin and Super Admin can access payroll desk.",
      };
    }

    const where: Record<string, unknown> = {};
    if (params.month) where.month = Number(params.month);
    if (params.year) where.year = Number(params.year);
    if (params.status && params.status !== "ALL") {
      where.paymentStatus = params.status as PayrollPaymentStatus;
    }
    if (params.department && params.department !== "ALL") {
      where.employee = { department: { contains: params.department, mode: "insensitive" } };
    }

    const records = await db.payrollRecord.findMany({
      where,
      orderBy: [{ year: "desc" }, { month: "desc" }, { employee: { firstName: "asc" } }],
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            employeeId: true,
            department: true,
            designation: true,
            branch: true,
            pfApplicable: true,
            pfNumber: true,
            bankAccountNumber: true,
            bankName: true,
            ifscCode: true,
          },
        },
      },
    });

    return {
      success: true,
      data: records.map(serializePayrollRecord),
    };
  } catch (error) {
    console.error("Error fetching all payrolls:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load payroll records.",
    };
  }
}

/**
 * Fetches Payroll Rules Configuration & Active Staff Salary Structure (HR Admin / Super Admin)
 */
export async function getPayrollRulesAndSalariesAction(): Promise<
  ActionResult<{
    config: {
      id: string;
      minDailyTtMinutes: number;
      minMonthlyTtMinutes: number;
      ttPenaltyRatePerMinute: number;
      shortfallDeductionPercentage: number;
      professionalTax: number;
    };
    staffSalaries: {
      id: string;
      employeeId: string;
      name: string;
      department: string;
      designation: string;
      branch: string;
      fixedSalary: number;
      variableSalary: number;
      pfApplicable: boolean;
      pfNumber: string | null;
    }[];
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getScopeFilter(user, "hrms");
    if (!scope.isHrAdmin && !scope.isSuperAdmin) {
      return { success: false, error: "Access Denied." };
    }

    const [config, staff] = await Promise.all([
      getOrCreatePayrollConfig(),
      db.employee.findMany({
        where: { status: "ACTIVE" },
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          department: true,
          designation: true,
          branch: true,
          fixedSalary: true,
          variableSalary: true,
          pfApplicable: true,
          pfNumber: true,
        },
        orderBy: [{ department: "asc" }, { firstName: "asc" }],
      }),
    ]);

    return {
      success: true,
      data: {
        config: {
          id: config.id,
          minDailyTtMinutes: config.minDailyTtMinutes,
          minMonthlyTtMinutes: config.minMonthlyTtMinutes,
          ttPenaltyRatePerMinute: config.ttPenaltyRatePerMinute,
          shortfallDeductionPercentage: config.shortfallDeductionPercentage,
          professionalTax: config.professionalTax,
        },
        staffSalaries: staff.map((s) => ({
          id: s.id,
          employeeId: s.employeeId,
          name: `${s.firstName} ${s.lastName}`.trim(),
          department: s.department,
          designation: s.designation,
          branch: s.branch,
          fixedSalary: Number(s.fixedSalary || 0),
          variableSalary: Number(s.variableSalary || 0),
          pfApplicable: s.pfApplicable,
          pfNumber: s.pfNumber,
        })),
      },
    };
  } catch (error) {
    console.error("Error fetching payroll rules:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load payroll configuration.",
    };
  }
}

/**
 * Updates HR Payroll Rules Configuration (TT thresholds, shortfall %, PT)
 */
export async function updatePayrollConfigAction(input: {
  minDailyTtMinutes: number;
  minMonthlyTtMinutes: number;
  ttPenaltyRatePerMinute: number;
  shortfallDeductionPercentage: number;
  professionalTax: number;
}): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "HRMS", "payroll", "canEdit");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getScopeFilter(user, "hrms");
    if (!scope.isHrAdmin && !scope.isSuperAdmin) {
      return { success: false, error: "Access Denied." };
    }

    const parsed = payrollConfigSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid payroll configuration.",
      };
    }

    const existing = await getOrCreatePayrollConfig();
    await db.payrollConfig.update({
      where: { id: existing.id },
      data: {
        ...parsed.data,
        updatedById: user.id,
      },
    });

    revalidatePath("/hrms/payroll");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error updating payroll config:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to save payroll rules.",
    };
  }
}

/**
 * Updates an employee's Fixed Salary & Variable Salary structure
 */
export async function updateEmployeeSalaryStructureAction(input: {
  employeeId: string;
  fixedSalary: number;
  variableSalary: number;
}): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getScopeFilter(user, "hrms");
    if (!scope.isHrAdmin && !scope.isSuperAdmin) {
      return { success: false, error: "Access Denied." };
    }

    const parsed = employeeSalarySchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid salary structure.",
      };
    }

    await db.employee.update({
      where: { id: parsed.data.employeeId },
      data: {
        fixedSalary: parsed.data.fixedSalary,
        variableSalary: parsed.data.variableSalary,
      },
    });

    revalidatePath("/hrms/payroll");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error updating employee salary:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update employee salary.",
    };
  }
}

/**
 * Bulk Generates / Recalculates Monthly Payroll for all active employees using the Automated Engine
 */
export async function generateMonthlyPayrollAction(input: {
  month: number;
  year: number;
}): Promise<ActionResult<{ generatedCount: number }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "HRMS", "payroll", "canCreate");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getScopeFilter(user, "hrms");
    if (!scope.isHrAdmin && !scope.isSuperAdmin) {
      return { success: false, error: "Access Denied." };
    }

    const res = await runMonthlyPayrollEngine({
      month: Number(input.month),
      year: Number(input.year),
    });

    revalidatePath("/hrms/payroll");
    revalidatePath("/hrms/inbox");

    return { success: true, data: { generatedCount: res.generatedCount } };
  } catch (error) {
    console.error("Error generating monthly payroll:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to generate payroll.",
    };
  }
}

/**
 * Updates status of a payroll payout (PROCESSED or PAID)
 */
export async function updatePayrollStatusAction(input: {
  payrollId: string;
  status: PayrollPaymentStatus;
  paymentReference?: string;
}): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "HRMS", "payroll", "canApprove");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getScopeFilter(user, "hrms");
    if (!scope.isHrAdmin && !scope.isSuperAdmin) {
      return { success: false, error: "Access Denied." };
    }

    const record = await db.payrollRecord.findUnique({
      where: { id: input.payrollId },
      include: { employee: true },
    });

    if (!record) return { success: false, error: "Payroll record not found." };

    await db.payrollRecord.update({
      where: { id: input.payrollId },
      data: {
        paymentStatus: input.status,
        paidAt: input.status === PayrollPaymentStatus.PAID ? new Date() : undefined,
        remarks: input.paymentReference || null,
      },
    });

    if (input.status === PayrollPaymentStatus.PAID) {
      await createNotification({
        recipientUserId: record.employeeId,
        recipientEmail: record.employee.workEmail,
        title: `Salary Credited for ${record.month}/${record.year}`,
        message: `Your net salary of ₹${record.netPayable.toLocaleString("en-IN")} for ${record.month}/${record.year} has been credited.${
          input.paymentReference ? ` Ref: ${input.paymentReference}` : ""
        }`,
        type: NotificationType.SUCCESS,
        actionUrl: "/hrms/payroll",
      });
    }

    revalidatePath("/hrms/payroll");
    revalidatePath("/hrms/inbox");

    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error updating payroll status:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update payroll status.",
    };
  }
}

/**
 * Checks for unpaid prior-month salaries (used in HR Admin Inbox)
 */
export async function getPriorMonthPendingSalaryAction(): Promise<
  ActionResult<{ count: number; totalPending: number; records: any[] }>
> {
  try {
    const now = new Date();
    const priorMonth = now.getMonth() === 0 ? 12 : now.getMonth();
    const priorYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();

    const pending = await db.payrollRecord.findMany({
      where: {
        month: priorMonth,
        year: priorYear,
        paymentStatus: PayrollPaymentStatus.PENDING,
      },
      include: {
        employee: {
          select: { firstName: true, lastName: true, employeeId: true, department: true },
        },
      },
    });

    const total = pending.reduce((sum, p) => sum + p.netPayable, 0);

    return {
      success: true,
      data: {
        count: pending.length,
        totalPending: total,
        records: pending.map((p) => ({
          id: p.id,
          employeeName: `${p.employee.firstName} ${p.employee.lastName}`,
          employeeId: p.employee.employeeId,
          department: p.employee.department,
          netPayable: p.netPayable,
          month: p.month,
          year: p.year,
        })),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to check prior month salaries.",
    };
  }
}
