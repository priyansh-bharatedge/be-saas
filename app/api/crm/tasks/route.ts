import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { SystemRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getScopeFilter } from "@/lib/auth/rbac";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import { AI_AGENT_EMAIL } from "@/lib/ai/agent";
import { logUserActivity } from "@/lib/activityLogger";

export const dynamic = "force-dynamic";

const createTaskSchema = z.object({
  title: z.string().trim().max(200).optional().default(""),
  description: z.string().trim().max(2000).optional().nullable(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  dueAt: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  dueTime: z.string().optional().nullable(),
  assignedToIds: z.array(z.string().min(1)).optional().default([]),
});

function serializeTask(t: {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  assignedById: string;
  assignedToId: string;
  dueAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  durationMinutes: number | null;
  completionRemark: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  relatedEntityLabel: string | null;
  createdAt: Date;
  updatedAt: Date;
  assignedBy: {
    id: string;
    employeeId: string;
    firstName: string;
    lastName: string;
    designation: string;
    branch: string;
    avatarUrl: string | null;
  };
  assignedTo: {
    id: string;
    employeeId: string;
    firstName: string;
    lastName: string;
    designation: string;
    department: string;
    branch: string;
    avatarUrl: string | null;
  };
}) {
  const now = Date.now();
  const isOverdue =
    Boolean(t.dueAt) &&
    t.status !== "COMPLETED" &&
    new Date(t.dueAt!).getTime() < now;
  const completedLate =
    Boolean(t.dueAt) &&
    t.status === "COMPLETED" &&
    Boolean(t.endedAt) &&
    new Date(t.endedAt!).getTime() > new Date(t.dueAt!).getTime();

  return {
    id: t.id,
    title: t.title,
    description: t.description,
    priority: t.priority,
    status: isOverdue && t.status === "PENDING" ? "OVERDUE" : t.status,
    rawStatus: t.status,
    isOverdue,
    completedLate,
    assignedById: t.assignedById,
    assignedToId: t.assignedToId,
    assignedByName: `${t.assignedBy.firstName} ${t.assignedBy.lastName}`.trim(),
    assignedByDesignation: t.assignedBy.designation,
    assignedByAvatar: t.assignedBy.avatarUrl,
    assignedToName: `${t.assignedTo.firstName} ${t.assignedTo.lastName}`.trim(),
    assignedToEmpCode: t.assignedTo.employeeId,
    assignedToDesignation: t.assignedTo.designation,
    assignedToDepartment: t.assignedTo.department,
    assignedToBranch: t.assignedTo.branch,
    assignedToAvatar: t.assignedTo.avatarUrl,
    dueAt: t.dueAt ? t.dueAt.toISOString() : null,
    startedAt: t.startedAt ? t.startedAt.toISOString() : null,
    endedAt: t.endedAt ? t.endedAt.toISOString() : null,
    durationMinutes: t.durationMinutes,
    completionRemark: t.completionRemark,
    relatedEntityType: t.relatedEntityType,
    relatedEntityId: t.relatedEntityId,
    relatedEntityLabel: t.relatedEntityLabel,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const scope = await getScopeFilter(user, "crm");
    const isSuperAdmin = isSuperAdminUser(user);
    const canAssign =
      isSuperAdmin ||
      scope.canViewAll ||
      scope.isAdmin ||
      scope.isHod ||
      scope.isTl ||
      user.systemRole === SystemRole.BRANCH_MANAGER;

    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get("status")?.trim() || "";
    const priorityFilter = searchParams.get("priority")?.trim() || "";
    const assigneeFilter = searchParams.get("assignedToId")?.trim() || "";
    const branchFilter = searchParams.get("branch")?.trim() || "";
    const search = searchParams.get("search")?.trim().toLowerCase() || "";
    const fromStr = searchParams.get("from")?.trim() || "";
    const toStr = searchParams.get("to")?.trim() || "";

    const where: Record<string, unknown> = {};

    if (!isSuperAdmin && !scope.canViewAll && !scope.isAdmin) {
      if (scope.isHod) {
        const deptEmployees = await db.employee.findMany({
          where: { department: user.department, status: "ACTIVE" },
          select: { id: true },
        });
        const ids = Array.from(new Set([user.id, ...deptEmployees.map((e) => e.id)]));
        where.OR = [{ assignedById: user.id }, { assignedToId: { in: ids } }];
      } else if (scope.isTl || user.systemRole === SystemRole.BRANCH_MANAGER) {
        const teamIds = Array.from(new Set([user.id, ...scope.subordinateIds]));
        where.OR = [{ assignedById: user.id }, { assignedToId: { in: teamIds } }];
      } else {
        where.assignedToId = user.id;
      }
    }

    if (priorityFilter && priorityFilter !== "ALL") {
      where.priority = priorityFilter;
    }
    if (assigneeFilter && assigneeFilter !== "ALL") {
      where.assignedToId = assigneeFilter;
    }
    if (branchFilter && branchFilter !== "ALL") {
      where.assignedTo = { branch: branchFilter };
    }
    if (fromStr || toStr) {
      const range: Record<string, Date> = {};
      if (fromStr) range.gte = new Date(`${fromStr}T00:00:00+05:30`);
      if (toStr) range.lte = new Date(`${toStr}T23:59:59+05:30`);
      where.createdAt = range;
    }

    const rawTasks = await db.crmTask.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      include: {
        assignedBy: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
            designation: true,
            branch: true,
            avatarUrl: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            employeeId: true,
            firstName: true,
            lastName: true,
            designation: true,
            department: true,
            branch: true,
            avatarUrl: true,
          },
        },
      },
    });

    let tasks = rawTasks.map(serializeTask);

    if (statusFilter && statusFilter !== "ALL") {
      if (statusFilter === "OVERDUE") {
        tasks = tasks.filter((t) => t.isOverdue);
      } else {
        tasks = tasks.filter((t) => t.status === statusFilter || t.rawStatus === statusFilter);
      }
    }

    if (search) {
      tasks = tasks.filter(
        (t) =>
          t.title.toLowerCase().includes(search) ||
          (t.description || "").toLowerCase().includes(search) ||
          t.assignedToName.toLowerCase().includes(search) ||
          t.assignedByName.toLowerCase().includes(search) ||
          (t.relatedEntityLabel || "").toLowerCase().includes(search)
      );
    }

    let assignableEmployees: Array<{
      id: string;
      employeeId: string;
      name: string;
      designation: string;
      department: string;
      branch: string;
    }> = [];

    if (canAssign) {
      const empWhere: Record<string, unknown> = {
        status: "ACTIVE",
        workEmail: { not: AI_AGENT_EMAIL },
      };
      if (!isSuperAdmin && !scope.canViewAll && !scope.isAdmin && !scope.isHod) {
        const allowedIds = Array.from(new Set([user.id, ...scope.subordinateIds]));
        empWhere.id = { in: allowedIds };
      }
      const emps = await db.employee.findMany({
        where: empWhere,
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          designation: true,
          department: true,
          branch: true,
        },
      });
      assignableEmployees = emps
        .filter(
          (e) =>
            e.workEmail.toLowerCase() !== AI_AGENT_EMAIL.toLowerCase() &&
            !`${e.firstName} ${e.lastName}`.toLowerCase().includes("bharatedge ai")
        )
        .map((e) => ({
          id: e.id,
          employeeId: e.employeeId,
          name: `${e.firstName} ${e.lastName}`.trim(),
          designation: e.designation,
          department: e.department,
          branch: e.branch,
        }));
    }

    const branches = Array.from(
      new Set(assignableEmployees.map((e) => e.branch).filter(Boolean))
    ).sort();

    return NextResponse.json({
      success: true,
      tasks,
      assignableEmployees,
      branches,
      canAssign,
      isSuperAdmin,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to load tasks.",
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

    const scope = await getScopeFilter(user, "crm");
    const isSuperAdmin = isSuperAdminUser(user);
    const canAssign =
      isSuperAdmin ||
      scope.canViewAll ||
      scope.isAdmin ||
      scope.isHod ||
      scope.isTl ||
      user.systemRole === SystemRole.BRANCH_MANAGER;

    if (!canAssign) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Forbidden: Only Team Leaders, Branch Managers, HODs, or Super Admins can assign tasks.",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid task payload.",
        },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const rawDueIso =
      d.dueDate && d.dueTime
        ? `${d.dueDate.trim()}T${d.dueTime.trim()}:00+05:30`
        : d.dueDate
          ? `${d.dueDate.trim()}T23:59:00+05:30`
          : d.dueAt || null;

    const dueDate = rawDueIso ? new Date(rawDueIso) : null;
    if (dueDate && isNaN(dueDate.getTime())) {
      return NextResponse.json(
        { success: false, error: "Invalid due date & time." },
        { status: 400 }
      );
    }

    const finalTitle = d.title.trim() || "Untitled Task";
    const uniqueAssignees =
      d.assignedToIds.length > 0 ? Array.from(new Set(d.assignedToIds)) : [user.id];
    if (!isSuperAdmin && !scope.canViewAll && !scope.isAdmin && !scope.isHod) {
      const allowedSet = new Set([user.id, ...scope.subordinateIds]);
      const unauthorized = uniqueAssignees.find((id) => !allowedSet.has(id));
      if (unauthorized) {
        return NextResponse.json(
          {
            success: false,
            error: "Forbidden: You can only assign tasks to your reporting team members.",
          },
          { status: 403 }
        );
      }
    }

    const createdTasks = await db.$transaction(async (tx) => {
      const created = [];
      for (const assigneeId of uniqueAssignees) {
        const task = await tx.crmTask.create({
          data: {
            title: finalTitle,
            description: d.description || null,
            priority: d.priority,
            status: "PENDING",
            startedAt: null,
            endedAt: null,
            durationMinutes: null,
            assignedById: user.id,
            assignedToId: assigneeId,
            dueAt: dueDate,
          },
        });
        created.push(task);

        if (assigneeId !== user.id) {
          await tx.notification.create({
            data: {
              recipientId: assigneeId,
              title: `New ${d.priority} Task Assigned`,
              message: `${user.name || "Your Team Leader"} assigned: ${finalTitle}`,
              type: "INFO",
              actionUrl: "/crm/tasks",
            },
          });
        }
      }
      return created;
    });

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "TASKS",
      action: "CREATED",
      entityId: createdTasks[0]?.id ?? null,
      entityRef: finalTitle,
      summary: `Assigned CRM Task "${finalTitle}" (${d.priority}) to ${createdTasks.length} member${createdTasks.length === 1 ? "" : "s"}`,
      metadata: { href: "/crm/tasks" },
    });

    return NextResponse.json(
      { success: true, count: createdTasks.length },
      { status: 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to create task.",
      },
      { status: 500 }
    );
  }
}
