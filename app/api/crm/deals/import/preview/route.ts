import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireCrmImportAccess } from "@/lib/crm/import-helpers";
import { analyzeMainDealsImport, DuplicateHandlingMode } from "@/lib/crm/deals-import-engine";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    const access = await requireCrmImportAccess(user, "deals");
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const body = await req.json().catch(() => ({}));
    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const mapping = body?.mapping && typeof body.mapping === "object" ? body.mapping : {};
    const duplicateMode: DuplicateHandlingMode =
      body?.duplicateMode === "update" ? "update" : "skip";

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for preview." },
        { status: 400 }
      );
    }

    const analysis = await analyzeMainDealsImport({
      rawRows,
      mapping,
      duplicateMode,
    });

    return NextResponse.json({
      success: true,
      preview: {
        totalRows: analysis.totalRows,
        readyToCreate: analysis.readyToCreate,
        existingToSkip: analysis.existingToSkip,
        existingToUpdate: analysis.existingToUpdate,
        invalidCount: analysis.invalidCount,
        unmappedBdmCount: analysis.unmappedBdmCount,
        ambiguousBdmCount: analysis.ambiguousBdmCount,
        unmappedBdms: analysis.unmappedBdms,
        ambiguousBdms: analysis.ambiguousBdms,
        totals: analysis.totals,
        allValidTotals: analysis.allValidTotals,
        rows: analysis.previewRows,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to preview Main Deals import.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
