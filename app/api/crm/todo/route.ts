import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getIstComponents } from "@/lib/hrms/attendance-rules";

export const dynamic = "force-dynamic";

const createTodoSchema = z.object({
  title: z.string().trim().min(1, "To-Do title is required").max(250),
  notes: z.string().trim().max(1000).optional().nullable(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  scheduledFor: z.string().optional().nullable(),
  userId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const requestedUserId = searchParams.get("userId");
    if (requestedUserId && requestedUserId !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Personal To-Dos are strictly private." },
        { status: 403 }
      );
    }

    const todos = await db.personalTodo.findMany({
      where: { userId: user.id },
      orderBy: [{ isCompleted: "asc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
    });

    return NextResponse.json({
      success: true,
      todos: todos.map((t) => ({
        id: t.id,
        title: t.title,
        notes: t.notes,
        priority: t.priority,
        scheduledFor: t.scheduledFor ? t.scheduledFor.toISOString() : null,
        isCompleted: t.isCompleted,
        completedAt: t.completedAt ? t.completedAt.toISOString() : null,
        sortOrder: t.sortOrder,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to load to-dos.",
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

    const body = await req.json().catch(() => ({}));
    if (typeof body?.userId === "string" && body.userId !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Cannot create to-dos for another user." },
        { status: 403 }
      );
    }

    // Carry forward overdue personal to-dos to today
    if (body?.action === "CARRY_FORWARD") {
      const ist = getIstComponents(new Date());
      const todayKey = ist.normalizedDate.toISOString().slice(0, 10);
      const todayStart = new Date(`${todayKey}T00:00:00+05:30`);
      const todayMid = new Date(`${todayKey}T09:30:00+05:30`);

      const res = await db.personalTodo.updateMany({
        where: {
          userId: user.id,
          isCompleted: false,
          scheduledFor: { lt: todayStart },
        },
        data: { scheduledFor: todayMid },
      });

      return NextResponse.json({ success: true, movedCount: res.count });
    }

    const parsed = createTodoSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid to-do payload.",
        },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const scheduled = d.scheduledFor ? new Date(d.scheduledFor) : null;
    if (scheduled && isNaN(scheduled.getTime())) {
      return NextResponse.json(
        { success: false, error: "Invalid scheduled date & time." },
        { status: 400 }
      );
    }

    const created = await db.personalTodo.create({
      data: {
        userId: user.id,
        title: d.title,
        notes: d.notes || null,
        priority: d.priority,
        scheduledFor: scheduled,
      },
    });

    return NextResponse.json({ success: true, todo: created }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to create to-do.",
      },
      { status: 500 }
    );
  }
}
