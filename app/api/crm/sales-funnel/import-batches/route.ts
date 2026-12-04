import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { canPerformFunnelMassDelete } from "@/lib/hrms/sales-funnel-mass-delete";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const allowed = await canPerformFunnelMassDelete(user);
    if (!allowed) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Forbidden: Only Super Admin, Admin, Sales HOD, or an authorized Lead Handler with Delete & Import permissions can view import batches.",
        },
        { status: 403 }
      );
    }

    const batches = await db.salesFunnelImportBatch.findMany({
      orderBy: { importedAt: "desc" },
      take: 50,
      include: {
        importedBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
          },
        },
        rolledBackBy: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
        _count: {
          select: {
            entries: true,
          },
        },
      },
    });

    const batchIds = batches.map((b) => b.id);
    const convertedCounts =
      batchIds.length > 0
        ? await db.salesFunnelEntry.groupBy({
            by: ["importBatchId"],
            where: {
              importBatchId: { in: batchIds },
              status: "Converted",
            },
            _count: { _all: true },
          })
        : [];

    const convertedCountMap = new Map(
      convertedCounts
        .filter((c) => Boolean(c.importBatchId))
        .map((c) => [c.importBatchId!, c._count._all])
    );

    const formatted = batches.map((b) => ({
      id: b.id,
      fileName: b.fileName,
      importedById: b.importedById,
      importedByName: `${b.importedBy.firstName} ${b.importedBy.lastName}`.trim(),
      importedByEmail: b.importedBy.workEmail,
      importedAt: b.importedAt.toISOString(),
      totalRows: b.totalRows,
      remainingRows: b._count.entries,
      convertedRemainingRows: convertedCountMap.get(b.id) || 0,
      affectedBdmCount: b.affectedBdmCount,
      status: b.status,
      rolledBackAt: b.rolledBackAt ? b.rolledBackAt.toISOString() : null,
      rolledBackByName: b.rolledBackBy
        ? `${b.rolledBackBy.firstName} ${b.rolledBackBy.lastName}`.trim()
        : null,
      metadata: b.metadata,
    }));

    return NextResponse.json({
      success: true,
      batches: formatted,
    });
  } catch (err: unknown) {
    console.error("[Sales Funnel Import Batches GET Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to fetch Sales Funnel import batches.",
      },
      { status: 500 }
    );
  }
}
