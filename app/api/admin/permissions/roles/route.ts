import { NextRequest, NextResponse } from "next/server";
import { PermissionDataScope, Role, SystemRole } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  getDefaultModulePermission,
  isSuperAdminOnlyCapability,
  PERMISSION_CATALOG,
} from "@/lib/auth/permission-defaults";
import { normalizeOverrideDepartment } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

function isSuperAdminUser(user: { role?: Role; systemRole?: SystemRole } | null): boolean {
  return Boolean(user && (user.role === Role.Admin || user.systemRole === SystemRole.SUPER_ADMIN));
}

const roleOverrideItemSchema = z.object({
  product: z.enum(["CRM", "HRMS", "SUPPORT", "CHAT"]),
  moduleKey: z.string().min(1),
  canView: z.boolean(),
  canCreate: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  canApprove: z.boolean(),
  canImport: z.boolean(),
  canExport: z.boolean(),
  dataScope: z.nativeEnum(PermissionDataScope),
});

const putRoleOverridesSchema = z.object({
  systemRole: z.nativeEnum(SystemRole),
  department: z.string().optional().nullable(),
  items: z.array(roleOverrideItemSchema).min(1),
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
    const systemRoleParam = (searchParams.get("systemRole") || "TEAM_MEMBER") as SystemRole;
    const department = normalizeOverrideDepartment(searchParams.get("department"));

    if (!Object.values(SystemRole).includes(systemRoleParam)) {
      return NextResponse.json({ error: "Invalid systemRole parameter." }, { status: 400 });
    }

    const overrides = await db.rolePermissionOverride.findMany({
      where: { systemRole: systemRoleParam, department },
    });

    const overrideMap = new Map(overrides.map((o) => [`${o.product}:${o.moduleKey}`, o]));

    const matrix = PERMISSION_CATALOG.map((mod) => {
      const deptForDefault = department === "*" ? "" : department;
      const defaultState = getDefaultModulePermission(
        systemRoleParam,
        deptForDefault,
        mod.product,
        mod.moduleKey
      );
      const ov = overrideMap.get(`${mod.product}:${mod.moduleKey}`);

      return {
        product: mod.product,
        moduleKey: mod.moduleKey,
        label: mod.label,
        description: mod.description,
        isOverridden: Boolean(ov),
        defaultState,
        effective: ov
          ? {
              canView: ov.canView,
              canCreate: ov.canCreate,
              canEdit: ov.canEdit,
              canDelete: ov.canDelete,
              canApprove: ov.canApprove,
              canImport: ov.canImport,
              canExport: ov.canExport,
              dataScope: ov.dataScope,
            }
          : { ...defaultState },
      };
    });

    return NextResponse.json({
      success: true,
      systemRole: systemRoleParam,
      department,
      matrix,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load role permissions.";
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
    const parsed = putRoleOverridesSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payload." },
        { status: 400 }
      );
    }

    const { systemRole, items } = parsed.data;
    if (systemRole === SystemRole.SUPER_ADMIN) {
      return NextResponse.json(
        { error: "SUPER_ADMIN permissions are permanently unrestricted and cannot be downgraded." },
        { status: 400 }
      );
    }

    const department = normalizeOverrideDepartment(parsed.data.department);

    for (const item of items) {
      if (isSuperAdminOnlyCapability(item.product, item.moduleKey)) {
        return NextResponse.json(
          { error: `Security Floor: ${item.product}:${item.moduleKey} cannot be delegated.` },
          { status: 403 }
        );
      }
    }

    const existingList = await db.rolePermissionOverride.findMany({
      where: { systemRole, department },
    });
    const existingMap = new Map(existingList.map((e) => [`${e.product}:${e.moduleKey}`, e]));

    await db.$transaction(async (tx) => {
      for (const item of items) {
        const key = `${item.product}:${item.moduleKey}`;
        const prev = existingMap.get(key);
        const deptForDefault = department === "*" ? "" : department;
        const baseDefault = getDefaultModulePermission(
          systemRole,
          deptForDefault,
          item.product,
          item.moduleKey
        );

        await tx.rolePermissionOverride.upsert({
          where: {
            systemRole_department_product_moduleKey: {
              systemRole,
              department,
              product: item.product,
              moduleKey: item.moduleKey,
            },
          },
          create: {
            systemRole,
            department,
            product: item.product,
            moduleKey: item.moduleKey,
            canView: item.canView,
            canCreate: item.canCreate,
            canEdit: item.canEdit,
            canDelete: item.canDelete,
            canApprove: item.canApprove,
            canImport: item.canImport,
            canExport: item.canExport,
            dataScope: item.dataScope,
            updatedById: user.id,
          },
          update: {
            canView: item.canView,
            canCreate: item.canCreate,
            canEdit: item.canEdit,
            canDelete: item.canDelete,
            canApprove: item.canApprove,
            canImport: item.canImport,
            canExport: item.canExport,
            dataScope: item.dataScope,
            updatedById: user.id,
          },
        });

        await tx.permissionAuditLog.create({
          data: {
            targetType: "ROLE",
            targetRole: systemRole,
            targetDepartment: department,
            product: item.product,
            moduleKey: item.moduleKey,
            actionSummary: `Updated ${systemRole} (${department === "*" ? "All Departments" : department}) permissions for ${item.product}:${item.moduleKey}`,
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
              : (baseDefault as unknown as object),
            newState: {
              canView: item.canView,
              canCreate: item.canCreate,
              canEdit: item.canEdit,
              canDelete: item.canDelete,
              canApprove: item.canApprove,
              canImport: item.canImport,
              canExport: item.canExport,
              dataScope: item.dataScope,
            },
            changedById: user.id,
          },
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: `Saved ${items.length} role permission override(s).`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save role overrides.";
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
    const systemRoleParam = searchParams.get("systemRole") as SystemRole | null;
    const department = normalizeOverrideDepartment(searchParams.get("department"));
    const product = searchParams.get("product");
    const moduleKey = searchParams.get("moduleKey");

    if (!systemRoleParam || !Object.values(SystemRole).includes(systemRoleParam)) {
      return NextResponse.json({ error: "Invalid systemRole parameter." }, { status: 400 });
    }

    const whereClause: Record<string, unknown> = {
      systemRole: systemRoleParam,
      department,
    };
    if (product && moduleKey) {
      whereClause.product = product.toUpperCase();
      whereClause.moduleKey = moduleKey;
    }

    const deleted = await db.rolePermissionOverride.deleteMany({ where: whereClause });

    await db.permissionAuditLog.create({
      data: {
        targetType: "ROLE",
        targetRole: systemRoleParam,
        targetDepartment: department,
        product: product || "ALL",
        moduleKey: moduleKey || "ALL",
        actionSummary: `Reset ${systemRoleParam} (${department === "*" ? "All Departments" : department}) overrides to default (${deleted.count} removed)`,
        changedById: user.id,
      },
    });

    return NextResponse.json({ success: true, removed: deleted.count });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to reset role overrides.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
