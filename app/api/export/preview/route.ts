import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  executeDynamicExportQuery,
  exportRequestSchema,
} from "@/lib/export/query-engine";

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
          error: parsed.error.issues[0]?.message || "Invalid export preview request.",
        },
        { status: 400 }
      );
    }

    const result = await executeDynamicExportQuery(user, parsed.data);

    return NextResponse.json({
      success: true,
      totalMatchingRows: result.totalMatchingRows,
      appliedDataScope: result.appliedDataScope,
      truncated: result.truncated,
      columns: result.columns.map((c) => ({
        key: c.key,
        label: c.label,
        dataType: c.dataType,
      })),
      previewRows: result.rows.slice(0, 10),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to preview export.";
    const status = msg.startsWith("Forbidden:") ? 403 : msg.startsWith("Invalid") || msg.startsWith("Unknown") ? 400 : 500;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
