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
            "Access Denied: Only Leads Handler, Sales HOD, HR Admin, or Super Admin can import Disposition Call Reports.",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawRows: Record<string, unknown>[] = Array.isArray(body?.rows) ? body.rows : [];
    const fallbackDate = normalizeReportDate(body?.reportDate);
    const mergeMode: "REPLACE" | "INCREMENT" =
      body?.mergeMode === "INCREMENT" ? "INCREMENT" : "REPLACE";

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No call rows provided for disposition import." },
        { status: 400 }
      );
    }

    const [rawCols, employees] = await Promise.all([
      ensureSalesReportDefaultColumns(user.id),
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: { id: true, workEmail: true },
      }),
    ]);

    const columns = serializeSalesReportColumns(rawCols);
    const emailMap = new Map(
      employees.map((e) => [e.workEmail.toLowerCase().trim(), e.id])
    );

    const grouped = new Map<
      string,
      {
        employeeId: string;
        reportDate: Date;
        totalCalls: number;
        dispositionCounts: Record<string, number>;
        customFields: Record<string, unknown>;
      }
    >();

    let validRowsCount = 0;
    let skippedRowsCount = 0;

    for (const raw of rawRows) {
      const validation = validateSalesReportRowAgainstColumns({
        raw: raw || {},
        columns,
        mode: "DISPOSITION",
        fallbackDate,
      });

      if (!validation.valid) {
        skippedRowsCount += 1;
        continue;
      }

      const n = validation.normalized;
      const empId = emailMap.get(n.bdmEmail);
      if (!empId) {
        skippedRowsCount += 1;
        continue;
      }

      validRowsCount += 1;
      const dateKey = n.reportDate.toISOString().split("T")[0];
      const groupKey = `${empId}::${dateKey}`;
      const dispLabel = n.disposition || "Unspecified";

      const bucket = grouped.get(groupKey) || {
        employeeId: empId,
        reportDate: n.reportDate,
        totalCalls: 0,
        dispositionCounts: {},
        customFields: {},
      };

      bucket.totalCalls += 1;
      bucket.dispositionCounts[dispLabel] =
        (bucket.dispositionCounts[dispLabel] || 0) + 1;
      bucket.customFields = { ...bucket.customFields, ...n.customFields };
      grouped.set(groupKey, bucket);
    }

    let upsertedCount = 0;

    await db.$transaction(
      async (tx) => {
        for (const item of grouped.values()) {
          const existing = await tx.salesCallReport.findUnique({
            where: {
              employeeId_reportDate: {
                employeeId: item.employeeId,
                reportDate: item.reportDate,
              },
            },
            select: {
              dispositionCounts: true,
              dispositionTotalCalls: true,
              customFields: true,
            },
          });

          const existingCustom =
            existing?.customFields &&
            typeof existing.customFields === "object" &&
            !Array.isArray(existing.customFields)
              ? (existing.customFields as Record<string, unknown>)
              : {};
          const mergedCustom = { ...existingCustom, ...item.customFields };

          let finalCounts: Record<string, number> = { ...item.dispositionCounts };
          let finalTotal = item.totalCalls;

          if (mergeMode === "INCREMENT" && existing) {
            const prevCounts =
              existing.dispositionCounts &&
              typeof existing.dispositionCounts === "object" &&
              !Array.isArray(existing.dispositionCounts)
                ? (existing.dispositionCounts as Record<string, unknown>)
                : {};
            const combined: Record<string, number> = {};
            for (const [k, v] of Object.entries(prevCounts)) {
              combined[k] = Number(v || 0);
            }
            for (const [k, v] of Object.entries(item.dispositionCounts)) {
              combined[k] = (combined[k] || 0) + v;
            }
            finalCounts = combined;
            finalTotal = Object.values(combined).reduce((s, n) => s + n, 0);
          }

          // Strictly preserves existing totalCalls and totalTalkTimeMinutes
          await tx.salesCallReport.upsert({
            where: {
              employeeId_reportDate: {
                employeeId: item.employeeId,
                reportDate: item.reportDate,
              },
            },
            update: {
              dispositionCounts: finalCounts as Prisma.InputJsonValue,
              dispositionTotalCalls: finalTotal,
              customFields: mergedCustom as Prisma.InputJsonValue,
              importedById: user.id,
            },
            create: {
              employeeId: item.employeeId,
              reportDate: item.reportDate,
              totalCalls: 0,
              totalTalkTimeMinutes: 0,
              dispositionCounts: finalCounts as Prisma.InputJsonValue,
              dispositionTotalCalls: finalTotal,
              customFields: mergedCustom as Prisma.InputJsonValue,
              importedById: user.id,
            },
          });
          upsertedCount += 1;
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
      validRowsCount,
      skippedRowsCount,
      mergeMode,
      reportDate: fallbackDate.toISOString().split("T")[0],
    });
  } catch (error) {
    console.error("[SalesReport Disposition Import Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to import disposition call counts.",
      },
      { status: 500 }
    );
  }
}
