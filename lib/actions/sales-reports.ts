"use server";

import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getScopeFilter, requireDashboardAccess } from "@/lib/auth/rbac";
import { canImportSalesReports } from "@/lib/hrms/sales-reports";
import {
  canManageSalesReportColumns,
  ensureSalesReportDefaultColumns,
  SerializedSalesReportColumn,
  serializeSalesReportColumns,
} from "@/lib/hrms/sales-report-columns";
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
  dispositionCounts: Record<string, number>;
  dispositionTotalCalls: number;
  customFields: Record<string, unknown>;
  importedByName: string | null;
  updatedAt: string;
}

export interface SalesReportsSummaryData {
  dailyTotalCalls: number;
  dailyTotalTtMinutes: number;
  monthlyTotalCalls: number;
  monthlyTotalTtMinutes: number;
  dailyDispositionCalls: number;
  monthlyDispositionCalls: number;
  topDispositions: Array<{ name: string; count: number }>;
}

function normalizeCountsJson(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v || 0);
    if (!isNaN(n) && n > 0) {
      out[k] = Math.floor(n);
    }
  }
  return out;
}

function normalizeCustomJson(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, unknown>;
}

export async function getSalesCallReportsAction(params: {
  month?: number;
  year?: number;
  date?: string;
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
    const canManageColumns = canManageSalesReportColumns(user, currentEmp?.designation);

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

    const [rawColumns, rawReports, todayReports] = await Promise.all([
      ensureSalesReportDefaultColumns(user.id),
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
          dispositionTotalCalls: true,
        },
      }),
    ]);

    const columns: SerializedSalesReportColumn[] = serializeSalesReportColumns(rawColumns);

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
      dispositionCounts: normalizeCountsJson(r.dispositionCounts),
      dispositionTotalCalls: r.dispositionTotalCalls || 0,
      customFields: normalizeCustomJson(r.customFields),
      importedByName: r.importedBy
        ? `${r.importedBy.firstName} ${r.importedBy.lastName}`
        : null,
      updatedAt: r.updatedAt.toISOString(),
    }));

    const dispAggMap = new Map<string, number>();
    for (const r of reports) {
      for (const [k, v] of Object.entries(r.dispositionCounts)) {
        dispAggMap.set(k, (dispAggMap.get(k) || 0) + v);
      }
    }

    const topDispositions = Array.from(dispAggMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    const dailyTotalCalls = todayReports.reduce((s, r) => s + (r.totalCalls || 0), 0);
    const dailyTotalTtMinutes = Number(
      todayReports.reduce((s, r) => s + (r.totalTalkTimeMinutes || 0), 0).toFixed(2)
    );
    const dailyDispositionCalls = todayReports.reduce(
      (s, r) => s + (r.dispositionTotalCalls || 0),
      0
    );
    const monthlyTotalCalls = reports.reduce((s, r) => s + r.totalCalls, 0);
    const monthlyTotalTtMinutes = Number(
      reports.reduce((s, r) => s + r.totalTalkTimeMinutes, 0).toFixed(2)
    );
    const monthlyDispositionCalls = reports.reduce(
      (s, r) => s + (r.dispositionTotalCalls || 0),
      0
    );

    const summary: SalesReportsSummaryData = {
      dailyTotalCalls,
      dailyTotalTtMinutes,
      monthlyTotalCalls,
      monthlyTotalTtMinutes,
      dailyDispositionCalls,
      monthlyDispositionCalls,
      topDispositions,
    };

    return {
      success: true,
      data: {
        reports,
        columns,
        canImport,
        canManageColumns,
        month,
        year,
        todayStr: ist.normalizedDate.toISOString().split("T")[0],
        summary,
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

export async function getScopedDispositionSummaryAction(targetUser?: {
  id: string;
  role: string;
  systemRole?: string | null;
  department?: string | null;
  jobTitle?: string | null;
}) {
  try {
    const user = targetUser || (await getCurrentUser());
    if (!user) return { totalCalls: 0, dispositions: [] as Array<{ name: string; count: number }> };

    const ist = getIstComponents(new Date());
    const start = new Date(Date.UTC(ist.year, ist.month, 1));
    const end = new Date(Date.UTC(ist.year, ist.month + 1, 0, 23, 59, 59, 999));

    const scope = await getScopeFilter(user as Parameters<typeof getScopeFilter>[0], "crm");
    const where: Record<string, unknown> = {
      reportDate: { gte: start, lte: end },
      dispositionTotalCalls: { gt: 0 },
    };
    if (!scope.canViewAll && !scope.isAdmin && !scope.isHrAdmin && !scope.isHod) {
      if (scope.isTl) {
        where.employeeId = { in: Array.from(new Set([user.id, ...scope.subordinateIds])) };
      } else {
        where.employeeId = user.id;
      }
    }

    const rows = await db.salesCallReport.findMany({
      where,
      select: { dispositionCounts: true, dispositionTotalCalls: true },
    });

    const agg = new Map<string, number>();
    let totalCalls = 0;
    for (const r of rows) {
      totalCalls += r.dispositionTotalCalls || 0;
      const counts = normalizeCountsJson(r.dispositionCounts);
      for (const [k, v] of Object.entries(counts)) {
        agg.set(k, (agg.get(k) || 0) + v);
      }
    }

    return {
      totalCalls,
      dispositions: Array.from(agg.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
    };
  } catch {
    return { totalCalls: 0, dispositions: [] as Array<{ name: string; count: number }> };
  }
}
