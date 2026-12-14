import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { SalesReportColumnFieldType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { checkPermission } from "@/lib/auth/rbac";
import {
  canManageSalesReportColumns,
  ensureSalesReportDefaultColumns,
  sanitizeReportSelectOptions,
  serializeSalesReportColumns,
} from "@/lib/hrms/sales-report-columns";

export const dynamic = "force-dynamic";

const createColumnSchema = z.object({
  label: z.string().trim().min(1, "Column label is required").max(60),
  fieldType: z
    .nativeEnum(SalesReportColumnFieldType)
    .default(SalesReportColumnFieldType.TEXT),
  options: z.array(z.string()).optional(),
  isRequired: z.boolean().default(false),
  isVisible: z.boolean().default(true),
  importScope: z.enum(["TT_ONLY", "DISPOSITION_ONLY", "BOTH"]).default("BOTH"),
});

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const cols = await ensureSalesReportDefaultColumns(user.id);
    return NextResponse.json(
      { success: true, data: serializeSalesReportColumns(cols) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to load columns.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const emp = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    const perm = await checkPermission(user, "CRM", "sales_reports", "canEdit");
    if (!canManageSalesReportColumns(user, emp?.designation) && !perm.allowed) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Insufficient permissions to manage columns." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = createColumnSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid column payload.",
        },
        { status: 400 }
      );
    }

    const { label, fieldType, options, isRequired, isVisible, importScope } = parsed.data;
    const baseSlug =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 32) || "custom_col";

    const existing = await ensureSalesReportDefaultColumns(user.id);
    let uniqueKey = `custom_${baseSlug}`;
    let counter = 2;
    const keySet = new Set(existing.map((c) => c.key));
    while (keySet.has(uniqueKey)) {
      uniqueKey = `custom_${baseSlug}_${counter++}`;
    }

    const cleanOptions =
      fieldType === SalesReportColumnFieldType.SELECT
        ? sanitizeReportSelectOptions(options)
        : undefined;

    if (
      fieldType === SalesReportColumnFieldType.SELECT &&
      (!cleanOptions || cleanOptions.length === 0)
    ) {
      return NextResponse.json(
        { success: false, error: "Dropdown columns require at least one option." },
        { status: 400 }
      );
    }

    const maxSort = existing.reduce((m, c) => Math.max(m, c.sortOrder), 0);

    const created = await db.salesReportColumn.create({
      data: {
        key: uniqueKey,
        label,
        fieldType,
        options: cleanOptions,
        isRequired,
        isSystem: false,
        isVisible,
        sortOrder: maxSort + 1,
        importScope,
        createdById: user.id,
      },
    });

    revalidatePath("/crm/sales-reports");
    return NextResponse.json(
      { success: true, data: serializeSalesReportColumns([created])[0] },
      { status: 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to create column.",
      },
      { status: 500 }
    );
  }
}
