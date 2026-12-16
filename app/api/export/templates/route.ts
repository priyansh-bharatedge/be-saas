import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveUserPermissions } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const createTemplateSchema = z.object({
  name: z.string().trim().min(1, "Template name is required.").max(120),
  moduleKey: z.string().min(1),
  scopeMode: z.enum(["ALL", "CONDITIONAL"]).default("ALL"),
  conditionLogic: z.enum(["AND", "OR"]).default("AND"),
  conditions: z.array(z.any()).default([]),
  selectedFields: z.array(z.string()).min(1),
  rowExpansionMode: z.enum(["SUMMARY", "EXPAND_CHILDREN"]).default("SUMMARY"),
  fileFormat: z.enum(["xlsx", "csv", "json", "pdf"]).default("xlsx"),
  isShared: z.boolean().optional().default(false),
});

export async function GET(req: NextRequest) {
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

    const { searchParams } = new URL(req.url);
    const moduleKey = searchParams.get("module")?.trim() || "";

    const templates = await db.exportTemplate.findMany({
      where: {
        ...(moduleKey ? { moduleKey } : {}),
        OR: [{ createdById: user.id }, { isShared: true }],
      },
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { updatedAt: "desc" },
    });

    return NextResponse.json({ success: true, templates });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to load templates." },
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
    const resolved = await resolveUserPermissions(user);
    const perm = resolved.modules["CRM:data_export"];
    if (!resolved.isSuperAdmin && !perm?.canView && !perm?.canExport) {
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }

    const body = await req.json();
    const parsed = createTemplateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid template." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const template = await db.exportTemplate.create({
      data: {
        name: d.name,
        moduleKey: d.moduleKey,
        scopeMode: d.scopeMode,
        conditionLogic: d.conditionLogic,
        conditions: d.conditions as any,
        selectedFields: d.selectedFields as any,
        rowExpansionMode: d.rowExpansionMode,
        fileFormat: d.fileFormat,
        isShared: resolved.isSuperAdmin ? Boolean(d.isShared) : false,
        createdById: user.id,
      },
    });

    return NextResponse.json({ success: true, template }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to save template." },
      { status: 500 }
    );
  }
}
