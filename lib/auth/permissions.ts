import { PermissionDataScope, Role, SystemRole } from "@prisma/client";
import type { AuthUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  getDefaultModulePermission,
  isSuperAdminOnlyCapability,
  ModulePermissionState,
  PERMISSION_CATALOG,
  PermissionAction,
  PermissionProduct,
} from "@/lib/auth/permission-defaults";

export type PermissionSource = "SUPER_ADMIN" | "USER_OVERRIDE" | "ROLE_OVERRIDE" | "DEFAULT";

export interface ResolvedModulePermission extends ModulePermissionState {
  product: PermissionProduct;
  moduleKey: string;
  label: string;
  description: string;
  href?: string;
  source: PermissionSource;
  defaultState: ModulePermissionState;
}

export interface ResolvedUserPermissions {
  userId: string;
  systemRole: SystemRole;
  department: string;
  isSuperAdmin: boolean;
  capabilities: {
    canAccessPermissionManager: boolean;
    canUseAiAgent: boolean;
    canAuditOrgChats: boolean;
    canViewEmployeePasswords: boolean;
  };
  modules: Record<string, ResolvedModulePermission>; // key = `${product}:${moduleKey}`
  list: ResolvedModulePermission[];
}

export function permissionCompositeKey(product: PermissionProduct | string, moduleKey: string): string {
  return `${product.toUpperCase()}:${moduleKey}`;
}

export function normalizeOverrideDepartment(dept?: string | null): string {
  const clean = (dept || "").trim();
  if (!clean || clean === "*" || clean.toUpperCase() === "ALL") {
    return "*";
  }
  return clean;
}

function matchDepartmentOverride(
  userDept: string,
  overrides: Array<{
    department: string;
    product: string;
    moduleKey: string;
    canView: boolean;
    canCreate: boolean;
    canEdit: boolean;
    canDelete: boolean;
    canApprove: boolean;
    canImport: boolean;
    canExport: boolean;
    dataScope: PermissionDataScope;
  }>,
  product: string,
  moduleKey: string
) {
  const normUserDept = userDept.trim().toLowerCase();
  const baseUserDept = normUserDept.split("-")[0].trim();

  // 1. Exact department match
  const exact = overrides.find(
    (o) =>
      o.product.toUpperCase() === product &&
      o.moduleKey === moduleKey &&
      o.department !== "*" &&
      o.department.trim().toLowerCase() === normUserDept
  );
  if (exact) return exact;

  // 2. Prefix / base department match (e.g. "Sales - Team Sourav" inherits "Sales" override)
  if (baseUserDept && baseUserDept !== normUserDept) {
    const baseMatch = overrides.find(
      (o) =>
        o.product.toUpperCase() === product &&
        o.moduleKey === moduleKey &&
        o.department !== "*" &&
        o.department.trim().toLowerCase() === baseUserDept
    );
    if (baseMatch) return baseMatch;
  }

  // 3. Role-wide wildcard ("*")
  return overrides.find(
    (o) => o.product.toUpperCase() === product && o.moduleKey === moduleKey && o.department === "*"
  );
}

/**
 * Resolves the effective permissions matrix for a logged-in employee.
 * Deterministic Precedence:
 * 1. SUPER_ADMIN -> full unrestricted
 * 2. Hard Security Floor -> Permission Manager / AI Agent / Org Chat Audit / Passwords strictly SUPER_ADMIN
 * 3. UserPermissionOverride
 * 4. RolePermissionOverride (exact/base department -> "*" role-wide)
 * 5. Canonical Default Matrix (SystemRole + Department)
 */
export async function resolveUserPermissions(
  user: Pick<AuthUser, "id" | "role" | "systemRole" | "department">
): Promise<ResolvedUserPermissions> {
  const systemRole = user.systemRole || SystemRole.TEAM_MEMBER;
  const department = user.department || "";
  const isSuperAdmin = user.role === Role.Admin || systemRole === SystemRole.SUPER_ADMIN;

  const [roleOverrides, userOverrides] = isSuperAdmin
    ? [[], []]
    : await Promise.all([
        db.rolePermissionOverride.findMany({
          where: { systemRole },
        }),
        db.userPermissionOverride.findMany({
          where: { employeeId: user.id },
        }),
      ]);

  const userOverrideMap = new Map(
    userOverrides.map((u) => [permissionCompositeKey(u.product, u.moduleKey), u])
  );

  const modules: Record<string, ResolvedModulePermission> = {};
  const list: ResolvedModulePermission[] = [];

  for (const mod of PERMISSION_CATALOG) {
    const defaultState = getDefaultModulePermission(
      systemRole,
      department,
      mod.product,
      mod.moduleKey,
      user.role
    );

    let effective: ModulePermissionState = { ...defaultState };
    let source: PermissionSource = isSuperAdmin ? "SUPER_ADMIN" : "DEFAULT";

    if (!isSuperAdmin && !isSuperAdminOnlyCapability(mod.product, mod.moduleKey)) {
      const rOverride = matchDepartmentOverride(
        department,
        roleOverrides,
        mod.product,
        mod.moduleKey
      );
      if (rOverride) {
        effective = {
          canView: rOverride.canView,
          canCreate: rOverride.canCreate,
          canEdit: rOverride.canEdit,
          canDelete: rOverride.canDelete,
          canApprove: rOverride.canApprove,
          canImport: rOverride.canImport,
          canExport: rOverride.canExport,
          dataScope: rOverride.dataScope,
        };
        source = "ROLE_OVERRIDE";
      }

      const uOverride = userOverrideMap.get(permissionCompositeKey(mod.product, mod.moduleKey));
      if (uOverride) {
        effective = {
          canView: uOverride.canView ?? effective.canView,
          canCreate: uOverride.canCreate ?? effective.canCreate,
          canEdit: uOverride.canEdit ?? effective.canEdit,
          canDelete: uOverride.canDelete ?? effective.canDelete,
          canApprove: uOverride.canApprove ?? effective.canApprove,
          canImport: uOverride.canImport ?? effective.canImport,
          canExport: uOverride.canExport ?? effective.canExport,
          dataScope: uOverride.dataScope ?? effective.dataScope,
        };
        source = "USER_OVERRIDE";
      }
    }

    const resolved: ResolvedModulePermission = {
      ...effective,
      product: mod.product,
      moduleKey: mod.moduleKey,
      label: mod.label,
      description: mod.description,
      href: mod.href,
      source,
      defaultState,
    };

    const key = permissionCompositeKey(mod.product, mod.moduleKey);
    modules[key] = resolved;
    list.push(resolved);
  }

  return {
    userId: user.id,
    systemRole,
    department,
    isSuperAdmin,
    capabilities: {
      canAccessPermissionManager: isSuperAdmin,
      canUseAiAgent: isSuperAdmin,
      canAuditOrgChats: isSuperAdmin,
      canViewEmployeePasswords: isSuperAdmin,
    },
    modules,
    list,
  };
}

/**
 * Checks a single permission action for a user against a product & module.
 * Always enforces the SUPER_ADMIN hard security floor.
 */
export async function checkPermission(
  user: Pick<AuthUser, "id" | "role" | "systemRole" | "department"> | null,
  product: PermissionProduct | string,
  moduleKey: string,
  action: PermissionAction
): Promise<{
  allowed: boolean;
  dataScope: PermissionDataScope;
  permission: ResolvedModulePermission | null;
}> {
  if (!user || !user.id) {
    return { allowed: false, dataScope: PermissionDataScope.OWN, permission: null };
  }

  const isSuperAdmin =
    user.role === Role.Admin || user.systemRole === SystemRole.SUPER_ADMIN;

  // Hard security floor check
  if (isSuperAdminOnlyCapability(product, moduleKey)) {
    return {
      allowed: isSuperAdmin,
      dataScope: isSuperAdmin ? PermissionDataScope.ALL : PermissionDataScope.OWN,
      permission: null,
    };
  }

  if (isSuperAdmin) {
    return {
      allowed: true,
      dataScope: PermissionDataScope.ALL,
      permission: null,
    };
  }

  const resolved = await resolveUserPermissions(user);
  const perm = resolved.modules[permissionCompositeKey(product, moduleKey)] || null;
  if (!perm) {
    return { allowed: false, dataScope: PermissionDataScope.OWN, permission: null };
  }

  // If canView is explicitly false, write/delete actions cannot override view denial
  const allowed = action === "canView" ? perm.canView : perm.canView && perm[action];
  return {
    allowed,
    dataScope: perm.dataScope,
    permission: perm,
  };
}
