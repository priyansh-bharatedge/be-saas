import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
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
        { success: false, error: "No rows provided for import." },
        { status: 400 }
      );
    }

    const [rawCols, employees] = await Promise.all([
      ensureSalesReportDefaultColumns(user.id),
      db.employee.findMany({ select: { id: true, workEmail: true } }),
    ]);

    const columns = serializeSalesReportColumns(rawCols);
    const emailMap = new Map(
      employees.map((e) => [e.workEmail.toLowerCase().trim(), e.id])
    );

    let upsertedCount = 0;
    const skippedUnmatched: string[] = [];

    const dedupedUpserts = new Map<
      string,
      {
        employeeId: string;
        reportDate: Date;
        totalCalls: number;
        totalTalkTimeMinutes: number;
        customFields: Record<string, unknown>;
      }
    >();

    for (const raw of rawRows) {
      const validation = validateSalesReportRowAgainstColumns({
        raw: raw || {},
        columns,
        mode: "TT",
        fallbackDate,
      });

      if (!validation.valid) continue;

      const n = validation.normalized;
      const empId = emailMap.get(n.bdmEmail);
      if (!empId) {
        if (n.bdmEmail) skippedUnmatched.push(n.bdmEmail);
        continue;
      }

      const dateKey = n.reportDate.toISOString().split("T")[0];
      dedupedUpserts.set(`${empId}::${dateKey}`, {
        employeeId: empId,
        reportDate: n.reportDate,
        totalCalls: n.totalCalls,
        totalTalkTimeMinutes: n.totalTalkTimeMinutes,
        customFields: n.customFields,
      });
    }

    await db.$transaction(
      async (tx) => {
        for (const item of dedupedUpserts.values()) {
          const existing = await tx.salesCallReport.findUnique({
            where: {
              employeeId_reportDate: {
                employeeId: item.employeeId,
                reportDate: item.reportDate,
              },
            },
            select: { customFields: true },
          });

          const existingCustom =
            existing?.customFields &&
            typeof existing.customFields === "object" &&
            !Array.isArray(existing.customFields)
              ? (existing.customFields as Record<string, unknown>)
              : {};

          const mergedCustom = { ...existingCustom, ...item.customFields };

          // Non-destructive merge: updates TT, Calls, and customFields without wiping dispositionCounts
          await tx.salesCallReport.upsert({
            where: {
              employeeId_reportDate: {
                employeeId: item.employeeId,
                reportDate: item.reportDate,
              },
            },
            update: {
              totalCalls: item.totalCalls,
              totalTalkTimeMinutes: item.totalTalkTimeMinutes,
              customFields: mergedCustom as Prisma.InputJsonValue,
              importedById: user.id,
            },
            create: {
              employeeId: item.employeeId,
              reportDate: item.reportDate,
              totalCalls: item.totalCalls,
              totalTalkTimeMinutes: item.totalTalkTimeMinutes,
              customFields: mergedCustom as Prisma.InputJsonValue,
              importedById: user.id,
            },
          });
          upsertedCount++;
        }
      },
      { timeout: 60000 }
    );

    revalidatePath("/crm/sales-reports");
    revalidatePath("/crm");
    revalidatePath("/admin");

    return NextResponse.json({
      success: true,
      upsertedCount,
      skippedUnmatched,
      reportDate: fallbackDate.toISOString().split("T")[0],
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
