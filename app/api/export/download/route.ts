import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  executeDynamicExportQuery,
  exportRequestSchema,
} from "@/lib/export/query-engine";
import {
  buildExportFileName,
  generateCsvBuffer,
  generateJsonBuffer,
  generatePdfBuffer,
  generateXlsxBuffer,
} from "@/lib/export/generators";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = await req.json();
    const parsed = exportRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid export download request.",
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const result = await executeDynamicExportQuery(user, payload);
    const format = payload.fileFormat || "xlsx";
    const fileName = buildExportFileName(payload.moduleKey, format);

    const meta = {
      moduleLabel: result.module.label,
      exportedBy: user.name || user.email || user.id,
      appliedScope: result.appliedDataScope,
      conditions: payload.scopeMode === "CONDITIONAL" ? payload.conditions : [],
      totalRows: result.totalMatchingRows,
    };

    let buffer: Buffer;
    let contentType: string;

    if (format === "csv") {
      buffer = generateCsvBuffer(result.columns, result.rows);
      contentType = "text/csv; charset=utf-8";
    } else if (format === "json") {
      buffer = generateJsonBuffer(result.columns, result.rows);
      contentType = "application/json; charset=utf-8";
    } else if (format === "pdf") {
      buffer = await generatePdfBuffer(result.columns, result.rows, meta);
      contentType = "application/pdf";
    } else {
      buffer = generateXlsxBuffer(result.columns, result.rows, meta);
      contentType =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    }

    // Record ExportAuditLog (non-blocking if anything fails)
    try {
      await db.exportAuditLog.create({
        data: {
          employeeId: user.id,
          moduleKey: payload.moduleKey,
          fileFormat: format,
          rowCount: result.totalMatchingRows,
          scopeApplied: result.appliedDataScope,
          conditions:
            payload.scopeMode === "CONDITIONAL" ? (payload.conditions as any) : undefined,
          selectedFields: payload.selectedFields as any,
          fileName,
        },
      });
    } catch (auditErr) {
      console.warn("[ExportAuditLog Warning]:", auditErr);
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "X-Export-Row-Count": String(result.totalMatchingRows),
        "X-Export-Scope": result.appliedDataScope,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to generate export.";
    const status = msg.startsWith("Forbidden:") ? 403 : msg.startsWith("Invalid") || msg.startsWith("Unknown") ? 400 : 500;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
