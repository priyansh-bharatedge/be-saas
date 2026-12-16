import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const conditionSchema = z.object({
  id: z.string().min(1),
  field: z.string().min(1),
  operator: z.string().min(1),
  value: z.union([z.string(), z.number(), z.array(z.string()), z.null()]).optional(),
  valueTo: z.union([z.string(), z.number(), z.null()]).optional(),
});

const patchFilterSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  logic: z.enum(["AND", "OR"]).optional(),
  conditions: z.array(conditionSchema).min(1).optional(),
  isPinned: z.boolean().optional(),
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

    const { id } = await context.params;
    const existing = await db.savedModuleFilter.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Saved filter not found." }, { status: 404 });
    }
    if (existing.userId !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Saved filters are strictly private." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = patchFilterSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const updated = await db.savedModuleFilter.update({
      where: { id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.logic !== undefined ? { logic: parsed.data.logic } : {}),
        ...(parsed.data.conditions !== undefined
          ? { conditions: parsed.data.conditions as any }
          : {}),
        ...(parsed.data.isPinned !== undefined ? { isPinned: parsed.data.isPinned } : {}),
      },
    });

    return NextResponse.json({ success: true, filter: updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update saved filter.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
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
    const existing = await db.savedModuleFilter.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Saved filter not found." }, { status: 404 });
    }
    if (existing.userId !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Saved filters are strictly private." },
        { status: 403 }
      );
    }

    await db.savedModuleFilter.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete saved filter.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
