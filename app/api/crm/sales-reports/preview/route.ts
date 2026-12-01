import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  canImportSalesReports,
  normalizeReportDate,
  parseTalkTimeToMinutes,
  salesCallRowSchema,
} from "@/lib/hrms/sales-reports";

export const dynamic = "force-dynamic";

interface RawImportRow {
  bdmName?: unknown;
  bdmEmail?: unknown;
  totalCalls?: unknown;
  totalTalkTime?: unknown;
}

/**
 * POST /api/crm/sales-reports/preview
 * Dry-run preview matching uploaded BDM Emails case-insensitively against Employee records,
 * parsing HH:MM:SS / MM:SS / minutes, and indicating whether a same-day record will be overwritten.
 */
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

    if (!canImportSalesReports(user, currentEmp?.designation)) {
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
    const rawRows: RawImportRow[] = Array.isArray(body?.rows) ? body.rows : [];
    const reportDate = normalizeReportDate(body?.reportDate);

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided in upload." },
        { status: 400 }
      );
    }

    const employees = await db.employee.findMany({
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        department: true,
      },
    });

    const emailMap = new Map(
      employees.map((e) => [e.workEmail.toLowerCase().trim(), e])
    );

    const existingToday = await db.salesCallReport.findMany({
      where: { reportDate },
      select: { employeeId: true, totalCalls: true, totalTalkTimeMinutes: true },
    });
    const existingMap = new Map(existingToday.map((r) => [r.employeeId, r]));

    const previewRows = rawRows.map((raw, idx) => {
      const emailStr = String(raw.bdmEmail || "").toLowerCase().trim();
      const parsedMinutes = parseTalkTimeToMinutes(raw.totalTalkTime);
      const callsNum = Number(String(raw.totalCalls ?? "").replace(/[^0-9-]/g, ""));

      const zodRes = salesCallRowSchema.safeParse({
        bdmName: String(raw.bdmName || "").trim(),
        bdmEmail: emailStr,
        totalCalls: isNaN(callsNum) ? -1 : callsNum,
        totalTalkTimeMinutes: parsedMinutes ?? -1,
      });

      const matchedEmp = emailMap.get(emailStr);
      const existingRec = matchedEmp ? existingMap.get(matchedEmp.id) : undefined;

      let status: "MATCHED" | "OVERWRITE" | "UNMATCHED" | "INVALID" = "MATCHED";
      let errorMessage: string | null = null;

      if (!zodRes.success) {
        status = "INVALID";
        errorMessage = zodRes.error.issues[0]?.message || "Invalid row values";
      } else if (!matchedEmp) {
        status = "UNMATCHED";
        errorMessage = `No employee found with email "${emailStr}"`;
      } else if (existingRec) {
        status = "OVERWRITE";
      }

      return {
        rowNumber: idx + 1,
        bdmName: String(raw.bdmName || "").trim(),
        bdmEmail: emailStr,
        rawTalkTime: String(raw.totalTalkTime ?? ""),
        parsedTalkTimeMinutes: parsedMinutes ?? 0,
        totalCalls: !isNaN(callsNum) && callsNum >= 0 ? Math.floor(callsNum) : 0,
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
            }
          : null,
      };
    });

    const matchedCount = previewRows.filter(
      (r) => r.status === "MATCHED" || r.status === "OVERWRITE"
    ).length;
    const overwriteCount = previewRows.filter((r) => r.status === "OVERWRITE").length;
    const unmatchedCount = previewRows.filter((r) => r.status === "UNMATCHED").length;
    const invalidCount = previewRows.filter((r) => r.status === "INVALID").length;

    return NextResponse.json({
      success: true,
      reportDate: reportDate.toISOString().split("T")[0],
      summary: {
        totalRows: previewRows.length,
        matchedCount,
        overwriteCount,
        unmatchedCount,
        invalidCount,
      },
      rows: previewRows,
    });
  } catch (error) {
    console.error("[SalesReport Preview Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to preview sales call sheet.",
      },
      { status: 500 }
    );
  }
}

