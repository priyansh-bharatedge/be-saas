import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveUserPermissions } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const updateTemplateSchema = z.object({
  name: z.string().trim().min(1, "Template name is required.").max(120).optional(),
  moduleKey: z.string().min(1).optional(),
  scopeMode: z.enum(["ALL", "CONDITIONAL"]).optional(),
  conditionLogic: z.enum(["AND", "OR"]).optional(),
  conditions: z.array(z.any()).optional(),
  selectedFields: z.array(z.string()).min(1).optional(),
  rowExpansionMode: z.enum(["SUMMARY", "EXPAND_CHILDREN"]).optional(),
  fileFormat: z.enum(["xlsx", "csv", "json", "pdf"]).optional(),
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
    const resolved = await resolveUserPermissions(user);
    const perm = resolved.modules["CRM:data_export"];
    if (!resolved.isSuperAdmin && !perm?.canView && !perm?.canExport) {
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }

    const { id } = await context.params;
    const existing = await db.exportTemplate.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Template not found." }, { status: 404 });
    }
    if (existing.createdById !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You can only update your own saved templates." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = updateTemplateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid template update." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const updated = await db.exportTemplate.update({
      where: { id },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.moduleKey !== undefined ? { moduleKey: d.moduleKey } : {}),
        ...(d.scopeMode !== undefined ? { scopeMode: d.scopeMode } : {}),
        ...(d.conditionLogic !== undefined ? { conditionLogic: d.conditionLogic } : {}),
        ...(d.conditions !== undefined ? { conditions: d.conditions as any } : {}),
        ...(d.selectedFields !== undefined ? { selectedFields: d.selectedFields as any } : {}),
        ...(d.rowExpansionMode !== undefined ? { rowExpansionMode: d.rowExpansionMode } : {}),
        ...(d.fileFormat !== undefined ? { fileFormat: d.fileFormat } : {}),
        isShared: false,
      },
    });

    return NextResponse.json({ success: true, template: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to update template." },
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
    const { id } = await context.params;
    const existing = await db.exportTemplate.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Template not found." }, { status: 404 });
    }
    if (existing.createdById !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You can only delete your own saved templates." },
        { status: 403 }
      );
    }

    await db.exportTemplate.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to delete template." },
      { status: 500 }
    );
  }
}
