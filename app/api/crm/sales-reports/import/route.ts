import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  canImportSalesReports,
  normalizeReportDate,
  parseTalkTimeToMinutes,
  salesCallRowSchema,
} from "@/lib/hrms/sales-reports";
import { checkPermission } from "@/lib/auth/rbac";

export const dynamic = "force-dynamic";

/**
 * POST /api/crm/sales-reports/import
 * Commits daily cumulative Sales Talk-Time & Calls snapshot.
 * Strictly OVERWRITES same-day records via @@unique([employeeId, reportDate]) upsert.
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
    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const reportDate = normalizeReportDate(body?.reportDate);

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for import." },
        { status: 400 }
      );
    }

    const employees = await db.employee.findMany({
      select: { id: true, workEmail: true },
    });
    const emailMap = new Map(
      employees.map((e) => [e.workEmail.toLowerCase().trim(), e.id])
    );

    let upsertedCount = 0;
    const skippedUnmatched: string[] = [];

    // Deduplicate within the same sheet by taking the last occurrence per employeeId
    const dedupedUpserts = new Map<
      string,
      { employeeId: string; totalCalls: number; totalTalkTimeMinutes: number }
    >();

    for (const raw of rawRows) {
      const emailStr = String(raw?.bdmEmail || "").toLowerCase().trim();
      const parsedMinutes = parseTalkTimeToMinutes(raw?.totalTalkTime);
      const callsNum = Number(String(raw?.totalCalls ?? "").replace(/[^0-9-]/g, ""));

      const zodRes = salesCallRowSchema.safeParse({
        bdmName: String(raw?.bdmName || "").trim(),
        bdmEmail: emailStr,
        totalCalls: isNaN(callsNum) ? -1 : Math.floor(callsNum),
        totalTalkTimeMinutes: parsedMinutes ?? -1,
      });

      if (!zodRes.success) continue;

      const empId = emailMap.get(zodRes.data.bdmEmail);
      if (!empId) {
        if (zodRes.data.bdmEmail) skippedUnmatched.push(zodRes.data.bdmEmail);
        continue;
      }

      dedupedUpserts.set(empId, {
        employeeId: empId,
        totalCalls: zodRes.data.totalCalls,
        totalTalkTimeMinutes: zodRes.data.totalTalkTimeMinutes,
      });
    }

    await db.$transaction(async (tx) => {
      for (const item of dedupedUpserts.values()) {
        // CRITICAL: Cumulative Snapshot Overwrite Rule (update replaces values cleanly, never adds)
        await tx.salesCallReport.upsert({
          where: {
            employeeId_reportDate: {
              employeeId: item.employeeId,
              reportDate,
            },
          },
          update: {
            totalCalls: item.totalCalls,
            totalTalkTimeMinutes: item.totalTalkTimeMinutes,
            importedById: user.id,
          },
          create: {
            employeeId: item.employeeId,
            reportDate,
            totalCalls: item.totalCalls,
            totalTalkTimeMinutes: item.totalTalkTimeMinutes,
            importedById: user.id,
          },
        });
        upsertedCount++;
      }
    });

    revalidatePath("/crm/sales-reports");
    revalidatePath("/crm");
    revalidatePath("/admin");

    return NextResponse.json({
      success: true,
      upsertedCount,
      skippedUnmatched,
      reportDate: reportDate.toISOString().split("T")[0],
    });
  } catch (error) {
    console.error("[SalesReport Import Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to import sales call report.",
      },
      { status: 500 }
    );
  }
}

