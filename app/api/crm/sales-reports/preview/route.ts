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
            "Access Denied: Only Leads Handler, Sales HOD, HR Admin, or Super Admin can import Sales Call Reports.",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawRows: Record<string, unknown>[] = Array.isArray(body?.rows) ? body.rows : [];
    const fallbackDate = normalizeReportDate(body?.reportDate);

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided in upload." },
        { status: 400 }
      );
    }

    const [rawCols, employees] = await Promise.all([
      ensureSalesReportDefaultColumns(user.id),
      db.employee.findMany({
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

    const existingReports = await db.salesCallReport.findMany({
      where: { reportDate: fallbackDate },
      select: {
        employeeId: true,
        totalCalls: true,
        totalTalkTimeMinutes: true,
        dispositionTotalCalls: true,
      },
    });
    const existingMap = new Map(existingReports.map((r) => [r.employeeId, r]));

    const previewRows = rawRows.map((raw, idx) => {
      const validation = validateSalesReportRowAgainstColumns({
        raw: raw || {},
        columns,
        mode: "TT",
        fallbackDate,
      });

      const n = validation.normalized;
      const matchedEmp = emailMap.get(n.bdmEmail);
      const existingRec = matchedEmp ? existingMap.get(matchedEmp.id) : undefined;

      let status: "MATCHED" | "OVERWRITE" | "UNMATCHED" | "INVALID" = "MATCHED";
      let errorMessage: string | null = null;

      if (!validation.valid) {
        status = "INVALID";
        errorMessage = validation.firstError || "Invalid row values";
      } else if (!matchedEmp) {
        status = "UNMATCHED";
        errorMessage = `No employee found with email "${n.bdmEmail}"`;
      } else if (existingRec) {
        status = "OVERWRITE";
      }

      return {
        rowNumber: idx + 1,
        bdmName: n.bdmName,
        bdmEmail: n.bdmEmail,
        reportDate: n.reportDate.toISOString().split("T")[0],
        rawTalkTime: String(raw?.totalTalkTime ?? raw?.totalTalkTimeMinutes ?? ""),
        parsedTalkTimeMinutes: n.totalTalkTimeMinutes,
        totalCalls: n.totalCalls,
        customFields: n.customFields,
        status,
        errorMessage,
        matchedEmployee: matchedEmp
          ? {
              id: matchedEmp.id,
              employeeId: matchedEmp.employeeId,
              name: `${matchedEmp.firstName} ${matchedEmp.lastName}`,
              department: matchedEmp.department,
            }
          : null,
        previousSnapshot: existingRec
          ? {
              totalCalls: existingRec.totalCalls,
              totalTalkTimeMinutes: existingRec.totalTalkTimeMinutes,
              dispositionTotalCalls: existingRec.dispositionTotalCalls,
            }
          : null,
      };
    });

    const summary = {
      totalRows: previewRows.length,
      matchedCount: previewRows.filter((r) => r.status === "MATCHED").length,
      overwriteCount: previewRows.filter((r) => r.status === "OVERWRITE").length,
      unmatchedCount: previewRows.filter((r) => r.status === "UNMATCHED").length,
      invalidCount: previewRows.filter((r) => r.status === "INVALID").length,
    };

    return NextResponse.json({
      success: true,
      reportDate: fallbackDate.toISOString().split("T")[0],
      summary,
      previewRows,
    });
  } catch (error) {
    console.error("[SalesReport Preview Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to preview sales call report.",
      },
      { status: 500 }
    );
  }
}
