"use server";

import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getScopeFilter, requireDashboardAccess } from "@/lib/auth/rbac";
import { canImportSalesReports } from "@/lib/hrms/sales-reports";
import { getIstComponents } from "@/lib/hrms/attendance-rules";

export interface SerializedSalesCallReport {
  id: string;
  employeeDbId: string;
  employeeId: string;
  employeeName: string;
  workEmail: string;
  department: string;
  designation: string;
  branch: string;
  reportDate: string; // YYYY-MM-DD
  totalCalls: number;
  totalTalkTimeMinutes: number;
  importedByName: string | null;
  updatedAt: string;
}

export async function getSalesCallReportsAction(params: {
  month?: number;
  year?: number;
  date?: string; // Optional specific YYYY-MM-DD
} = {}) {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requireDashboardAccess(user, "crm_sales_reports");
    if (!perm.allowed) return { success: false, error: perm.error };

    const ist = getIstComponents(new Date());
    const month = params.month || ist.month + 1;
    const year = params.year || ist.year;

    const currentEmp = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });

    const scope = await getScopeFilter(user, "crm");
    const canImport = canImportSalesReports(user, currentEmp?.designation);

    const where: Record<string, unknown> = {};

    // RBAC Scoping: Super Admin, Admin, HR Admin, HOD see all; TL sees self + subordinates; BDM sees own
    if (!scope.canViewAll && !scope.isAdmin && !scope.isHrAdmin && !scope.isHod) {
      if (scope.isTl) {
        where.employeeId = { in: Array.from(new Set([user.id, ...scope.subordinateIds])) };
      } else {
        where.employeeId = user.id;
      }
    }

    if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
      const [y, m, d] = params.date.split("-").map(Number);
      where.reportDate = new Date(Date.UTC(y, m - 1, d));
    } else {
      const start = new Date(Date.UTC(year, month - 1, 1));
      const end = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
      where.reportDate = { gte: start, lte: end };
    }

    const [rawReports, todayReports] = await Promise.all([
      db.salesCallReport.findMany({
        where,
        orderBy: [{ reportDate: "desc" }, { totalTalkTimeMinutes: "desc" }],
        include: {
          employee: {
            select: {
              id: true,
              employeeId: true,
              firstName: true,
              lastName: true,
              workEmail: true,
              department: true,
              designation: true,
              branch: true,
            },
          },
          importedBy: {
            select: { firstName: true, lastName: true },
          },
        },
      }),
      db.salesCallReport.findMany({
        where: {
          reportDate: ist.normalizedDate,
          ...(where.employeeId ? { employeeId: where.employeeId } : {}),
        },
        select: {
          totalCalls: true,
          totalTalkTimeMinutes: true,
        },
      }),
    ]);

    const reports: SerializedSalesCallReport[] = rawReports.map((r) => ({
      id: r.id,
      employeeDbId: r.employee.id,
      employeeId: r.employee.employeeId,
      employeeName: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
      workEmail: r.employee.workEmail,
      department: r.employee.department,
      designation: r.employee.designation,
      branch: r.employee.branch,
      reportDate: r.reportDate.toISOString().split("T")[0],
      totalCalls: r.totalCalls,
      totalTalkTimeMinutes: Number(r.totalTalkTimeMinutes || 0),
      importedByName: r.importedBy
        ? `${r.importedBy.firstName} ${r.importedBy.lastName}`
        : null,
      updatedAt: r.updatedAt.toISOString(),
    }));

    const dailyTotalCalls = todayReports.reduce((s, r) => s + (r.totalCalls || 0), 0);
    const dailyTotalTtMinutes = Number(
      todayReports.reduce((s, r) => s + (r.totalTalkTimeMinutes || 0), 0).toFixed(2)
    );
    const monthlyTotalCalls = reports.reduce((s, r) => s + r.totalCalls, 0);
    const monthlyTotalTtMinutes = Number(
      reports.reduce((s, r) => s + r.totalTalkTimeMinutes, 0).toFixed(2)
    );

    return {
      success: true,
      data: {
        reports,
        canImport,
        month,
        year,
        todayStr: ist.normalizedDate.toISOString().split("T")[0],
        summary: {
          dailyTotalCalls,
          dailyTotalTtMinutes,
          monthlyTotalCalls,
          monthlyTotalTtMinutes,
        },
      },
    };
  } catch (error) {
    console.error("Error fetching sales call reports:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load sales reports.",
    };
  }
}

