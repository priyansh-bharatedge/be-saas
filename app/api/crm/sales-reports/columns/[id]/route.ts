import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma, SalesReportColumnFieldType } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { checkPermission } from "@/lib/auth/rbac";
import {
  canManageSalesReportColumns,
  CORE_LOCKED_REPORT_KEYS,
  sanitizeReportSelectOptions,
  serializeSalesReportColumns,
} from "@/lib/hrms/sales-report-columns";

export const dynamic = "force-dynamic";

const updateColumnSchema = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  fieldType: z.nativeEnum(SalesReportColumnFieldType).optional(),
  options: z.array(z.string()).nullable().optional(),
  isRequired: z.boolean().optional(),
  isVisible: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
  importScope: z.enum(["TT_ONLY", "DISPOSITION_ONLY", "BOTH"]).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }

    const { id } = await context.params;
    const existing = await db.salesReportColumn.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Column not found." }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = updateColumnSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid update payload.",
        },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const isCoreLocked = CORE_LOCKED_REPORT_KEYS.has(existing.key);
    const nextFieldType =
      !existing.isSystem && d.fieldType ? d.fieldType : existing.fieldType;

    let nextOptions: string[] | typeof Prisma.JsonNull | undefined = undefined;
    if (d.options !== undefined) {
      if (nextFieldType === SalesReportColumnFieldType.SELECT) {
        const cleaned = sanitizeReportSelectOptions(d.options);
        if (cleaned.length === 0) {
          return NextResponse.json(
            { success: false, error: "Dropdown columns require at least one option." },
            { status: 400 }
          );
        }
        nextOptions = cleaned;
      } else {
        nextOptions = Prisma.JsonNull;
      }
    }

    const updated = await db.salesReportColumn.update({
      where: { id },
      data: {
        ...(d.label !== undefined ? { label: d.label } : {}),
        ...(!existing.isSystem && d.fieldType !== undefined
          ? { fieldType: d.fieldType }
          : {}),
        ...(nextOptions !== undefined ? { options: nextOptions } : {}),
        ...(!isCoreLocked && d.isRequired !== undefined
          ? { isRequired: d.isRequired }
          : {}),
        ...(d.isVisible !== undefined ? { isVisible: d.isVisible } : {}),
        ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}),
        ...(!isCoreLocked && d.importScope !== undefined
          ? { importScope: d.importScope }
          : {}),
      },
    });

    revalidatePath("/crm/sales-reports");
    return NextResponse.json({
      success: true,
      data: serializeSalesReportColumns([updated])[0],
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to update column.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }

    const { id } = await context.params;
    const existing = await db.salesReportColumn.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Column not found." }, { status: 404 });
    }

    if (existing.isSystem || CORE_LOCKED_REPORT_KEYS.has(existing.key)) {
      return NextResponse.json(
        { success: false, error: `System column "${existing.label}" cannot be deleted.` },
        { status: 400 }
      );
    }

    await db.salesReportColumn.delete({ where: { id } });
    revalidatePath("/crm/sales-reports");
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to delete column.",
      },
      { status: 500 }
    );
  }
}
