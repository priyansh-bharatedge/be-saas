import { NextRequest, NextResponse } from "next/server";
import { NotificationType, PermissionDataScope, Role, SystemRole } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { createNotification } from "@/lib/actions/notifications";
import {
  isSuperAdminOnlyCapability,
} from "@/lib/auth/permission-defaults";
import { resolveUserPermissions } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

function isSuperAdminUser(user: { role?: Role; systemRole?: SystemRole } | null): boolean {
  return Boolean(user && (user.role === Role.Admin || user.systemRole === SystemRole.SUPER_ADMIN));
}

const userOverrideItemSchema = z.object({
  product: z.enum(["CRM", "HRMS", "SUPPORT", "CHAT"]),
  moduleKey: z.string().min(1),
  canView: z.boolean().nullable().optional(),
  canCreate: z.boolean().nullable().optional(),
  canEdit: z.boolean().nullable().optional(),
  canDelete: z.boolean().nullable().optional(),
  canApprove: z.boolean().nullable().optional(),
  canImport: z.boolean().nullable().optional(),
  canExport: z.boolean().nullable().optional(),
  dataScope: z.nativeEnum(PermissionDataScope).nullable().optional(),
});

const putUserOverridesSchema = z.object({
  employeeId: z.string().min(1),
  notifyEmployee: z.boolean().optional().default(true),
  items: z.array(userOverrideItemSchema).min(1),
});

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!isSuperAdminUser(user)) {
      return NextResponse.json(
        { error: "Forbidden: Permissions Manager is strictly restricted to Super Admin." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const employeeId = searchParams.get("employeeId");
    const q = (searchParams.get("q") || "").trim();

    if (!employeeId) {
      const employees = await db.employee.findMany({
        where: {
          status: { not: "TERMINATED" },
          ...(q
            ? {
                OR: [
                  { firstName: { contains: q, mode: "insensitive" } },
                  { lastName: { contains: q, mode: "insensitive" } },
                  { workEmail: { contains: q, mode: "insensitive" } },
                  { employeeId: { contains: q, mode: "insensitive" } },
                  { department: { contains: q, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          department: true,
          designation: true,
          systemRole: true,
          branch: true,
          _count: {
            select: { permissionOverrides: true },
          },
        },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      });

      return NextResponse.json({ success: true, employees });
    }

    const target = await db.employee.findUnique({
      where: { id: employeeId },
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        role: true,
        systemRole: true,
        department: true,
        designation: true,
        branch: true,
      },
    });

    if (!target) {
      return NextResponse.json({ error: "Employee not found." }, { status: 404 });
    }

    const resolved = await resolveUserPermissions({
      id: target.id,
      role: target.role,
      systemRole: target.systemRole,
      department: target.department,
    });

    return NextResponse.json(
      {
        success: true,
        employee: target,
        resolved,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load user permissions.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!isSuperAdminUser(user)) {
      return NextResponse.json(
        { error: "Forbidden: Permissions Manager is strictly restricted to Super Admin." },
        { status: 403 }
      );
    }

    const raw = await req.json().catch(() => ({}));
    const parsed = putUserOverridesSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payload." },
        { status: 400 }
      );
    }

    const { employeeId, notifyEmployee, items } = parsed.data;
    const target = await db.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, firstName: true, lastName: true, workEmail: true, systemRole: true },
    });

    if (!target) {
      return NextResponse.json({ error: "Employee not found." }, { status: 404 });
    }

    if (target.systemRole === SystemRole.SUPER_ADMIN) {
      return NextResponse.json(
        { error: "SUPER_ADMIN permissions are permanently unrestricted." },
        { status: 400 }
      );
    }

    for (const item of items) {
      if (isSuperAdminOnlyCapability(item.product, item.moduleKey)) {
        return NextResponse.json(
          { error: `Security Floor: ${item.product}:${item.moduleKey} cannot be delegated.` },
          { status: 403 }
        );
      }
    }

    const existingList = await db.userPermissionOverride.findMany({
      where: { employeeId },
    });
    const existingMap = new Map(existingList.map((e) => [`${e.product}:${e.moduleKey}`, e]));

    await db.$transaction(async (tx) => {
      const pickTriBool = (
        incoming: boolean | null | undefined,
        existing: boolean | null | undefined
      ): boolean | null => (incoming !== undefined ? incoming : (existing ?? null));
      const pickTriScope = (
        incoming: PermissionDataScope | null | undefined,
        existing: PermissionDataScope | null | undefined
      ): PermissionDataScope | null => (incoming !== undefined ? incoming : (existing ?? null));

      for (const item of items) {
        const key = `${item.product}:${item.moduleKey}`;
        const prev = existingMap.get(key);

        const nextCanView = pickTriBool(item.canView, prev?.canView);
        const nextCanCreate = pickTriBool(item.canCreate, prev?.canCreate);
        const nextCanEdit = pickTriBool(item.canEdit, prev?.canEdit);
        const nextCanDelete = pickTriBool(item.canDelete, prev?.canDelete);
        const nextCanApprove = pickTriBool(item.canApprove, prev?.canApprove);
        const nextCanImport = pickTriBool(item.canImport, prev?.canImport);
        const nextCanExport = pickTriBool(item.canExport, prev?.canExport);
        const nextDataScope = pickTriScope(item.dataScope, prev?.dataScope);

        await tx.userPermissionOverride.upsert({
          where: {
            employeeId_product_moduleKey: {
              employeeId,
              product: item.product,
              moduleKey: item.moduleKey,
            },
          },
          create: {
            employeeId,
            product: item.product,
            moduleKey: item.moduleKey,
            canView: nextCanView,
            canCreate: nextCanCreate,
            canEdit: nextCanEdit,
            canDelete: nextCanDelete,
            canApprove: nextCanApprove,
            canImport: nextCanImport,
            canExport: nextCanExport,
            dataScope: nextDataScope,
            updatedById: user.id,
          },
          update: {
            canView: nextCanView,
            canCreate: nextCanCreate,
            canEdit: nextCanEdit,
            canDelete: nextCanDelete,
            canApprove: nextCanApprove,
            canImport: nextCanImport,
            canExport: nextCanExport,
            dataScope: nextDataScope,
            updatedById: user.id,
          },
        });

        await tx.permissionAuditLog.create({
          data: {
            targetType: "USER",
            targetEmployeeId: employeeId,
            product: item.product,
            moduleKey: item.moduleKey,
            actionSummary: `Updated custom permissions for ${target.firstName} ${target.lastName} on ${item.product}:${item.moduleKey}`,
            previousState: prev
              ? {
                  canView: prev.canView,
                  canCreate: prev.canCreate,
                  canEdit: prev.canEdit,
                  canDelete: prev.canDelete,
                  canApprove: prev.canApprove,
                  canImport: prev.canImport,
                  canExport: prev.canExport,
                  dataScope: prev.dataScope,
                }
              : undefined,
            newState: {
              canView: nextCanView,
              canCreate: nextCanCreate,
              canEdit: nextCanEdit,
              canDelete: nextCanDelete,
              canApprove: nextCanApprove,
              canImport: nextCanImport,
              canExport: nextCanExport,
              dataScope: nextDataScope,
            },
            changedById: user.id,
          },
        });
      }
    });

    if (notifyEmployee) {
      await createNotification({
        recipientEmail: target.workEmail,
        title: "Access Permissions Updated",
        message: `Super Admin (${user.name}) updated your custom module access permissions.`,
        type: NotificationType.INFO,
        actionUrl: "/portal",
      });
    }

    return NextResponse.json({
      success: true,
      message: `Saved ${items.length} custom permission override(s) for ${target.firstName} ${target.lastName}.`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save user overrides.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!isSuperAdminUser(user)) {
      return NextResponse.json(
        { error: "Forbidden: Permissions Manager is strictly restricted to Super Admin." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const employeeId = searchParams.get("employeeId");
    const product = searchParams.get("product");
    const moduleKey = searchParams.get("moduleKey");

    if (!employeeId) {
      return NextResponse.json({ error: "Missing employeeId parameter." }, { status: 400 });
    }

    const whereClause: Record<string, unknown> = { employeeId };
    if (product && moduleKey) {
      whereClause.product = product.toUpperCase();
      whereClause.moduleKey = moduleKey;
    }

    const deleted = await db.userPermissionOverride.deleteMany({ where: whereClause });

    await db.permissionAuditLog.create({
      data: {
        targetType: "USER",
        targetEmployeeId: employeeId,
        product: product || "ALL",
        moduleKey: moduleKey || "ALL",
        actionSummary: `Reset user permission overrides to inherited defaults (${deleted.count} removed)`,
        changedById: user.id,
      },
    });

    return NextResponse.json({ success: true, removed: deleted.count });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to reset user overrides.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
