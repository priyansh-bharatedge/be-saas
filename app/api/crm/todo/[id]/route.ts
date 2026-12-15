import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const patchTodoSchema = z.object({
  title: z.string().trim().min(1).max(250).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  scheduledFor: z.string().optional().nullable(),
  isCompleted: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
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
    const existing = await db.personalTodo.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "To-Do item not found." }, { status: 404 });
    }
    if (existing.userId !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Personal To-Dos are strictly private." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = patchTodoSchema.safeParse(body);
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
    let nextScheduled = existing.scheduledFor;
    if (d.scheduledFor !== undefined) {
      if (!d.scheduledFor) {
        nextScheduled = null;
      } else {
        const dt = new Date(d.scheduledFor);
        if (isNaN(dt.getTime())) {
          return NextResponse.json(
            { success: false, error: "Invalid scheduled date & time." },
            { status: 400 }
          );
        }
        nextScheduled = dt;
      }
    }

    let nextCompletedAt = existing.completedAt;
    if (d.isCompleted !== undefined) {
      nextCompletedAt = d.isCompleted ? new Date() : null;
    }

    const updated = await db.personalTodo.update({
      where: { id },
      data: {
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.notes !== undefined ? { notes: d.notes } : {}),
        ...(d.priority !== undefined ? { priority: d.priority } : {}),
        ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}),
        ...(d.isCompleted !== undefined ? { isCompleted: d.isCompleted } : {}),
        scheduledFor: nextScheduled,
        completedAt: nextCompletedAt,
      },
    });

    return NextResponse.json({ success: true, todo: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to update to-do.",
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

    const { id } = await context.params;
    const existing = await db.personalTodo.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "To-Do item not found." }, { status: 404 });
    }
    if (existing.userId !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Personal To-Dos are strictly private." },
        { status: 403 }
      );
    }

    await db.personalTodo.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to delete to-do.",
      },
      { status: 500 }
    );
  }
}
