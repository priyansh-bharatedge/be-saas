import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { checkPermission } from "@/lib/auth/rbac";
import { canImportSalesReports, normalizeReportDate } from "@/lib/hrms/sales-reports";
import {
  ensureSalesReportDefaultColumns,
  serializeSalesReportColumns,
  validateSalesReportRowAgainstColumns,
} from "@/lib/hrms/sales-report-columns";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const currentEmp = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    const perm = await checkPermission(user, "CRM", "sales_reports", "canImport");
    if (!canImportSalesReports(user, currentEmp?.designation) && !perm.allowed) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Access Denied: Only Leads Handler, Sales HOD, HR Admin, or Super Admin can import Disposition Call Reports.",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawRows: Record<string, unknown>[] = Array.isArray(body?.rows) ? body.rows : [];
    const fallbackDate = normalizeReportDate(body?.reportDate);

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No call rows provided for disposition preview." },
        { status: 400 }
      );
    }

    const [rawCols, employees] = await Promise.all([
      ensureSalesReportDefaultColumns(user.id),
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          department: true,
        },
      }),
    ]);

    const columns = serializeSalesReportColumns(rawCols);
    const emailMap = new Map(
      employees.map((e) => [e.workEmail.toLowerCase().trim(), e])
    );

    const uniqueDispositions = new Set<string>();
    let validRowsCount = 0;

    const errorRows: Array<{
      rowNumber: number;
      bdmEmail: string;
      disposition: string;
      error: string;
    }> = [];

    const aggregatedMap = new Map<
      string,
      {
        employeeDbId: string;
        employeeId: string;
        bdmName: string;
        bdmEmail: string;
        department: string;
        reportDate: string;
        totalCalls: number;
        dispositionCounts: Record<string, number>;
        customFields: Record<string, unknown>;
      }
    >();

    for (let idx = 0; idx < rawRows.length; idx++) {
      const validation = validateSalesReportRowAgainstColumns({
        raw: rawRows[idx] || {},
        columns,
        mode: "DISPOSITION",
        fallbackDate,
      });

      const n = validation.normalized;
      if (!validation.valid) {
        errorRows.push({
          rowNumber: idx + 1,
          bdmEmail: n.bdmEmail,
          disposition: n.disposition,
          error: validation.firstError || "Invalid call row",
        });
        continue;
      }

      const matchedEmp = emailMap.get(n.bdmEmail);
      if (!matchedEmp) {
        errorRows.push({
          rowNumber: idx + 1,
          bdmEmail: n.bdmEmail,
          disposition: n.disposition,
          error: `No active employee found for "${n.bdmEmail}"`,
        });
        continue;
      }

      validRowsCount += 1;
      const dateStr = n.reportDate.toISOString().split("T")[0];
      const groupKey = `${matchedEmp.id}::${dateStr}`;
      const dispLabel = n.disposition || "Unspecified";
      uniqueDispositions.add(dispLabel);

      const existing = aggregatedMap.get(groupKey) || {
        employeeDbId: matchedEmp.id,
        employeeId: matchedEmp.employeeId,
        bdmName: `${matchedEmp.firstName} ${matchedEmp.lastName}`.trim(),
        bdmEmail: matchedEmp.workEmail,
        department: matchedEmp.department,
        reportDate: dateStr,
        totalCalls: 0,
        dispositionCounts: {},
        customFields: {},
      };

      existing.totalCalls += 1;
      existing.dispositionCounts[dispLabel] =
        (existing.dispositionCounts[dispLabel] || 0) + 1;
      existing.customFields = { ...existing.customFields, ...n.customFields };
      aggregatedMap.set(groupKey, existing);
    }

    const aggregatedRows = Array.from(aggregatedMap.values()).sort(
      (a, b) => b.totalCalls - a.totalCalls
    );

    return NextResponse.json({
      success: true,
      reportDate: fallbackDate.toISOString().split("T")[0],
      summary: {
        totalRawRows: rawRows.length,
        validRows: validRowsCount,
        matchedBdms: new Set(aggregatedRows.map((r) => r.employeeDbId)).size,
        uniqueDispositions: Array.from(uniqueDispositions).sort(),
        skippedRows: errorRows.length,
      },
      aggregatedRows,
      errorRows,
    });
  } catch (error) {
    console.error("[SalesReport Disposition Preview Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to preview disposition call counts.",
      },
      { status: 500 }
    );
  }
}
