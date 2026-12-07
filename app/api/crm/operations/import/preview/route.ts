import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireCrmImportAccess } from "@/lib/crm/import-helpers";
import { DuplicateHandlingMode } from "@/lib/crm/deals-import-engine";
import { analyzeOperationsImport } from "@/lib/crm/operations-import-engine";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    const access = await requireCrmImportAccess(user, "operations");
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const body = await req.json().catch(() => ({}));
    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const mapping = body?.mapping && typeof body.mapping === "object" ? body.mapping : {};
    const duplicateMode: DuplicateHandlingMode =
      body?.duplicateMode === "update" ? "update" : "skip";
    const enableCompanyDateFallback = Boolean(body?.enableCompanyDateFallback);

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for preview." },
        { status: 400 }
      );
    }

    const analysis = await analyzeOperationsImport({
      rawRows,
      mapping,
      duplicateMode,
      enableCompanyDateFallback,
    });

    return NextResponse.json({
      success: true,
      preview: {
        totalRows: analysis.totalRows,
        matchedParentDealsCount: analysis.matchedParentDealsCount,
        rowsReadyToCreate: analysis.rowsReadyToCreate,
        rowsToUpdate: analysis.rowsToUpdate,
        duplicateCount: analysis.duplicateCount,
        orphanBlockedCount: analysis.orphanBlockedCount,
        invalidCount: analysis.invalidCount,
        sentToQualityCount: analysis.sentToQualityCount,
        unmappedStaffCount: analysis.unmappedStaffCount,
        ambiguousStaffCount: analysis.ambiguousStaffCount,
        unmappedStaffNames: analysis.unmappedStaffNames,
        ambiguousStaff: analysis.ambiguousStaff,
        rows: analysis.previewRows,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to preview Internal Operations import.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
