import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getScopeFilter } from "@/lib/auth/rbac";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import { logUserActivity } from "@/lib/activityLogger";

export const dynamic = "force-dynamic";

const patchTaskSchema = z.object({
  action: z.enum(["START", "COMPLETE", "REOPEN", "RESET_PENDING", "EDIT"]).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  dueAt: z.string().optional().nullable(),
  assignedToId: z.string().min(1).optional(),
  startedAt: z.string().optional().nullable(),
  endedAt: z.string().optional().nullable(),
  completionRemark: z.string().trim().max(2000).optional().nullable(),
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
    const existing = await db.crmTask.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Task not found." }, { status: 404 });
    }

    const scope = await getScopeFilter(user, "crm");
    const isSuperAdmin = isSuperAdminUser(user);
    const isAssignee = existing.assignedToId === user.id;
    const isAssigner = existing.assignedById === user.id;
    const isLeader =
      isSuperAdmin ||
      isAssigner ||
      scope.canViewAll ||
      scope.isAdmin ||
      (scope.isTl && scope.subordinateIds.includes(existing.assignedToId)) ||
      scope.isHod;

    if (!isAssignee && !isLeader) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You do not have permission to update this task." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = patchTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid task update payload.",
        },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const action = d.action || "EDIT";

    if ((action === "REOPEN" || action === "RESET_PENDING" || d.title !== undefined || d.priority !== undefined || d.dueAt !== undefined || d.assignedToId !== undefined) && !isLeader) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Only the assigning TL, HOD, or Super Admin can edit or reopen this task." },
        { status: 403 }
      );
    }

    let nextStatus = existing.status;
    let nextStartedAt = existing.startedAt;
    let nextEndedAt = existing.endedAt;
    let nextDuration = existing.durationMinutes;

    if (d.startedAt !== undefined) {
      if (!d.startedAt) {
        nextStartedAt = null;
      } else {
        const dt = new Date(d.startedAt);
        if (isNaN(dt.getTime())) {
          return NextResponse.json({ success: false, error: "Invalid Start Date & Time." }, { status: 400 });
        }
        nextStartedAt = dt;
      }
    }

    if (d.endedAt !== undefined) {
      if (!d.endedAt) {
        nextEndedAt = null;
      } else {
        const dt = new Date(d.endedAt);
        if (isNaN(dt.getTime())) {
          return NextResponse.json({ success: false, error: "Invalid End Date & Time." }, { status: 400 });
        }
        nextEndedAt = dt;
      }
    }

    if (action === "START") {
      if (!nextStartedAt) {
        nextStartedAt = new Date();
      }
      nextStatus = "IN_PROGRESS";
      nextEndedAt = null;
      nextDuration = null;
    } else if (action === "COMPLETE") {
      if (!nextEndedAt) {
        nextEndedAt = new Date();
      }
      if (!nextStartedAt) {
        nextStartedAt = nextEndedAt;
      }
      if (nextEndedAt.getTime() < nextStartedAt.getTime()) {
        return NextResponse.json(
          {
            success: false,
            error: "End Date & Time cannot be earlier than Start Date & Time.",
          },
          { status: 400 }
        );
      }
      nextDuration = Math.max(
        0,
        Math.round((nextEndedAt.getTime() - nextStartedAt.getTime()) / 60000)
      );
      nextStatus = "COMPLETED";
    } else if (action === "REOPEN") {
      nextStatus = "REOPENED";
      nextEndedAt = null;
      nextDuration = null;
    } else if (action === "RESET_PENDING") {
      nextStatus = "PENDING";
      nextStartedAt = null;
      nextEndedAt = null;
      nextDuration = null;
    } else if (nextStartedAt && nextEndedAt) {
      if (nextEndedAt.getTime() < nextStartedAt.getTime()) {
        return NextResponse.json(
          {
            success: false,
            error: "End Date & Time cannot be earlier than Start Date & Time.",
          },
          { status: 400 }
        );
      }
      nextDuration = Math.max(
        0,
        Math.round((nextEndedAt.getTime() - nextStartedAt.getTime()) / 60000)
      );
    }

    const nextDueAt =
      d.dueAt !== undefined
        ? d.dueAt
          ? new Date(d.dueAt)
          : null
        : existing.dueAt;

    if (nextDueAt && isNaN(nextDueAt.getTime())) {
      return NextResponse.json({ success: false, error: "Invalid Due Date & Time." }, { status: 400 });
    }

    const updated = await db.crmTask.update({
      where: { id },
      data: {
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.priority !== undefined ? { priority: d.priority } : {}),
        ...(d.assignedToId !== undefined ? { assignedToId: d.assignedToId } : {}),
        ...(d.completionRemark !== undefined ? { completionRemark: d.completionRemark } : {}),
        dueAt: nextDueAt,
        startedAt: nextStartedAt,
        endedAt: nextEndedAt,
        durationMinutes: nextDuration,
        status: nextStatus,
      },
    });

    const activityAction =
      action === "START"
        ? "STARTED"
        : action === "COMPLETE"
        ? "COMPLETED"
        : nextStatus !== existing.status
        ? "STATUS_CHANGED"
        : "UPDATED";
    const activitySummary =
      action === "START"
        ? `Started CRM Task "${updated.title}"`
        : action === "COMPLETE"
        ? `Completed CRM Task "${updated.title}"`
        : nextStatus !== existing.status
        ? `Updated CRM Task "${updated.title}" status (${existing.status} → ${nextStatus})`
        : `Updated CRM Task "${updated.title}"`;

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "TASKS",
      action: activityAction,
      entityId: updated.id,
      entityRef: updated.title,
      summary: activitySummary,
      metadata: {
        ...(nextStatus !== existing.status
          ? { changes: [{ field: "Status", from: existing.status, to: nextStatus }] }
          : {}),
        href: "/crm/tasks",
      },
    });

    return NextResponse.json({ success: true, task: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to update task.",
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
    const existing = await db.crmTask.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Task not found." }, { status: 404 });
    }

    const isSuperAdmin = isSuperAdminUser(user);
    if (!isSuperAdmin && existing.assignedById !== user.id) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Only the assigning TL or Super Admin can delete this task." },
        { status: 403 }
      );
    }

    await db.crmTask.delete({ where: { id } });

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "TASKS",
      action: "DELETED",
      entityId: id,
      entityRef: existing.title,
      summary: `Deleted CRM Task "${existing.title}"`,
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to delete task.",
      },
      { status: 500 }
    );
  }
}
