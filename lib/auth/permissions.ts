import { PermissionDataScope, Prisma, Role, SystemRole } from "@prisma/client";
import type { AuthUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { isSuperAdminUser, resolveEffectiveLegacyRole } from "@/lib/auth/role-utils";
import {
  getDefaultModulePermission,
  isSuperAdminOnlyCapability,
  ModulePermissionState,
  PERMISSION_CATALOG,
  PermissionAction,
  PermissionProduct,
} from "@/lib/auth/permission-defaults";
import {
  getDashboardDefinition,
  type DashboardKey,
} from "@/lib/auth/dashboard-registry";

export type PermissionSource = "SUPER_ADMIN" | "USER_OVERRIDE" | "ROLE_OVERRIDE" | "DEFAULT";

export interface ResolvedModulePermission extends ModulePermissionState {
  product: PermissionProduct;
  moduleKey: string;
  label: string;
  description: string;
  href?: string;
  routeBadge?: string;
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
 * Resolves the effective permissions matrix for a logged-in employee using live PostgreSQL state.
 * Deterministic Tri-State Precedence (strict `??` so explicit `false` overrides `true`):
 * 1. SUPER_ADMIN -> full unrestricted
 * 2. Hard Security Floor -> Permission Manager / AI Agent / Org Chat Audit / Passwords strictly SUPER_ADMIN
 * 3. UserPermissionOverride (`userOverride?.[action]`)
 * 4. RolePermissionOverride (`roleOverride?.[action]`, exact/base department -> "*" role-wide)
 * 5. Canonical Default Matrix (SystemRole + Department) -> fallback `false` / `OWN`
 */
export async function resolveUserPermissions(
  user: Pick<AuthUser, "id" | "role" | "systemRole" | "department">
): Promise<ResolvedUserPermissions> {
  // Fetch live employee record to eliminate stale JWT role/department claims
  const freshEmployee = user.id
    ? await db.employee.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          role: true,
          systemRole: true,
          department: true,
        },
      })
    : null;

  const systemRole = freshEmployee?.systemRole || user.systemRole || SystemRole.TEAM_MEMBER;
  const department = freshEmployee?.department ?? user.department ?? "";
  const effectiveRole = resolveEffectiveLegacyRole(
    freshEmployee?.role || user.role,
    systemRole,
    department
  );
  const isSuperAdmin = isSuperAdminUser({
    role: effectiveRole,
    systemRole,
    department,
  });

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
      effectiveRole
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
          canView: rOverride.canView ?? defaultState.canView ?? false,
          canCreate: rOverride.canCreate ?? defaultState.canCreate ?? false,
          canEdit: rOverride.canEdit ?? defaultState.canEdit ?? false,
          canDelete: rOverride.canDelete ?? defaultState.canDelete ?? false,
          canApprove: rOverride.canApprove ?? defaultState.canApprove ?? false,
          canImport: rOverride.canImport ?? defaultState.canImport ?? false,
          canExport: rOverride.canExport ?? defaultState.canExport ?? false,
          dataScope: rOverride.dataScope ?? defaultState.dataScope ?? PermissionDataScope.OWN,
        };
        source = "ROLE_OVERRIDE";
      }

      const uOverride = userOverrideMap.get(permissionCompositeKey(mod.product, mod.moduleKey));
      if (uOverride) {
        effective = {
          canView: uOverride.canView ?? effective.canView ?? false,
          canCreate: uOverride.canCreate ?? effective.canCreate ?? false,
          canEdit: uOverride.canEdit ?? effective.canEdit ?? false,
          canDelete: uOverride.canDelete ?? effective.canDelete ?? false,
          canApprove: uOverride.canApprove ?? effective.canApprove ?? false,
          canImport: uOverride.canImport ?? effective.canImport ?? false,
          canExport: uOverride.canExport ?? effective.canExport ?? false,
          dataScope: uOverride.dataScope ?? effective.dataScope ?? PermissionDataScope.OWN,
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
      routeBadge: mod.routeBadge,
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
 * Fetches live resolved permissions directly from PostgreSQL for a given employee ID.
 */
export async function getEffectivePermissions(
  employeeId: string
): Promise<ResolvedUserPermissions | null> {
  if (!employeeId) return null;
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      role: true,
      systemRole: true,
      department: true,
    },
  });
  if (!employee) return null;
  return resolveUserPermissions(employee);
}

/**
 * Checks a single permission action for a user against a product & module.
 * Always queries live DB overrides and enforces the SUPER_ADMIN hard security floor.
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

  const resolved = await resolveUserPermissions(user);
  const isSuperAdmin = resolved.isSuperAdmin;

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

  const perm = resolved.modules[permissionCompositeKey(product, moduleKey)] || null;
  if (!perm) {
    return { allowed: false, dataScope: PermissionDataScope.OWN, permission: null };
  }

  // If canView is explicitly false, write/delete actions cannot override view denial
  const allowed = action === "canView" ? Boolean(perm.canView) : Boolean(perm.canView && perm[action]);
  return {
    allowed,
    dataScope: perm.dataScope,
    permission: perm,
  };
}

/**
 * Standardized Server Action / API Route guard that checks live PostgreSQL
 * module permissions and returns a consistent Forbidden message when denied.
 */
export async function requirePermission(
  user: Pick<AuthUser, "id" | "role" | "systemRole" | "department"> | null,
  product: PermissionProduct | string,
  moduleKey: string,
  action: PermissionAction
): Promise<
  | { allowed: true; dataScope: PermissionDataScope; permission: ResolvedModulePermission | null }
  | { allowed: false; error: string; status: 401 | 403; dataScope: PermissionDataScope }
> {
  if (!user || !user.id) {
    return {
      allowed: false,
      error: "Unauthorized. Please log in.",
      status: 401,
      dataScope: PermissionDataScope.OWN,
    };
  }

  const check = await checkPermission(user, product, moduleKey, action);
  if (!check.allowed) {
    return {
      allowed: false,
      error: `Forbidden: You do not have '${action}' permission for ${product}:${moduleKey}.`,
      status: 403,
      dataScope: check.dataScope,
    };
  }

  return {
    allowed: true,
    dataScope: check.dataScope,
    permission: check.permission,
  };
}

/**
 * Checks whether a user (by employeeId string or AuthUser object) has access
 * to a registered dashboard in SYSTEM_DASHBOARDS.
 * Precedence: SUPER_ADMIN > User-Wise Override > Role-Wise Override > Default Matrix.
 */
export async function hasDashboardAccess(
  userOrId: string | Pick<AuthUser, "id" | "role" | "systemRole" | "department"> | null,
  dashboardKey: DashboardKey | string
): Promise<{
  allowed: boolean;
  dataScope: PermissionDataScope;
  source: PermissionSource;
  permission: ResolvedModulePermission | null;
}> {
  if (!userOrId) {
    return {
      allowed: false,
      dataScope: PermissionDataScope.OWN,
      source: "DEFAULT",
      permission: null,
    };
  }

  const resolved =
    typeof userOrId === "string"
      ? await getEffectivePermissions(userOrId)
      : userOrId.id
        ? await resolveUserPermissions(userOrId)
        : null;

  if (!resolved) {
    return {
      allowed: false,
      dataScope: PermissionDataScope.OWN,
      source: "DEFAULT",
      permission: null,
    };
  }

  const dashPerm = resolved.modules[permissionCompositeKey("DASHBOARDS", dashboardKey)] || null;
  if (resolved.isSuperAdmin) {
    return {
      allowed: true,
      dataScope: PermissionDataScope.ALL,
      source: "SUPER_ADMIN",
      permission: dashPerm,
    };
  }

  if (!dashPerm) {
    return {
      allowed: false,
      dataScope: PermissionDataScope.OWN,
      source: "DEFAULT",
      permission: null,
    };
  }

  // Explicit per-user override on the dashboard always wins
  if (dashPerm.source === "USER_OVERRIDE") {
    return {
      allowed: Boolean(dashPerm.canView),
      dataScope: dashPerm.dataScope,
      source: dashPerm.source,
      permission: dashPerm,
    };
  }

  // Preserve backward compatibility with explicit per-user overrides on linked modules
  const dashDef = getDashboardDefinition(dashboardKey);
  if (dashDef?.linkedModule) {
    const linkedPerm =
      resolved.modules[
        permissionCompositeKey(dashDef.linkedModule.product, dashDef.linkedModule.moduleKey)
      ] || null;
    if (linkedPerm && linkedPerm.source === "USER_OVERRIDE" && dashPerm.source !== "ROLE_OVERRIDE") {
      return {
        allowed: Boolean(linkedPerm.canView),
        dataScope: linkedPerm.dataScope,
        source: linkedPerm.source,
        permission: dashPerm,
      };
    }
  }

  return {
    allowed: Boolean(dashPerm.canView),
    dataScope: dashPerm.dataScope,
    source: dashPerm.source,
    permission: dashPerm,
  };
}

/**
 * Standardized Server Action / API Route guard for SYSTEM_DASHBOARDS.
 */
export async function requireDashboardAccess(
  userOrId: string | Pick<AuthUser, "id" | "role" | "systemRole" | "department"> | null,
  dashboardKey: DashboardKey | string
): Promise<
  | {
      allowed: true;
      dataScope: PermissionDataScope;
      source: PermissionSource;
      permission: ResolvedModulePermission | null;
    }
  | {
      allowed: false;
      error: string;
      status: 401 | 403;
      dataScope: PermissionDataScope;
    }
> {
  if (!userOrId || (typeof userOrId !== "string" && !userOrId.id)) {
    return {
      allowed: false,
      error: "Unauthorized. Please log in.",
      status: 401,
      dataScope: PermissionDataScope.OWN,
    };
  }

  const check = await hasDashboardAccess(userOrId, dashboardKey);
  if (!check.allowed) {
    const def = getDashboardDefinition(dashboardKey);
    return {
      allowed: false,
      error: `Forbidden: You do not have view access to ${def?.label || dashboardKey} (${def?.routeBadge || dashboardKey}).`,
      status: 403,
      dataScope: check.dataScope,
    };
  }

  return {
    allowed: true,
    dataScope: check.dataScope,
    source: check.source,
    permission: check.permission,
  };
}

export interface ExecutiveScopeFilters {
  scopedIds: string[];
  employee: Prisma.EmployeeWhereInput;
  salesTarget: Prisma.SalesTargetWhereInput;
  deal: Prisma.DealWhereInput;
  payment: Prisma.PaymentRecordWhereInput;
  quotation: Prisma.QuotationWhereInput;
  operation: Prisma.InternalOperationWhereInput;
  lead: Prisma.LeadWhereInput;
  prospect: Prisma.ProspectRowWhereInput;
  ticket: Prisma.TicketWhereInput;
  auditLog: Prisma.AuditLogWhereInput;
  attendance: Prisma.AttendanceWhereInput;
  leave: Prisma.LeaveRequestWhereInput;
  leaveBalance: Prisma.LeaveBalanceWhereInput;
}

/**
 * Resolves the employee ID scope for Executive Command (/admin) queries.
 * Returns `null` when full enterprise visibility (`ALL`, `OWN` legacy default, or `SUPER_ADMIN`) applies,
 * or a non-empty array of scoped employee IDs when explicitly restricted to `DEPARTMENT` or `TEAM`.
 */
export async function resolveExecutiveScopeEmployeeIds(
  user: AuthUser,
  dataScope: PermissionDataScope
): Promise<string[] | null> {
  if (
    isSuperAdminUser(user) ||
    dataScope === PermissionDataScope.ALL ||
    dataScope === PermissionDataScope.OWN
  ) {
    return null;
  }

  const orConditions: Prisma.EmployeeWhereInput[] = [
    { id: user.id },
    { teamLeaderId: user.id },
    { reportingManagerId: user.id },
    { branchManagerId: user.id },
  ];

  const normalizedDept = user.department?.trim();
  if (normalizedDept) {
    orConditions.push({
      department: {
        equals: normalizedDept,
        mode: "insensitive",
      },
    });
  }

  const scopedEmployees = await db.employee.findMany({
    where: {
      OR: orConditions,
    },
    select: { id: true },
  });

  const ids = new Set<string>([user.id]);
  for (const row of scopedEmployees) {
    ids.add(row.id);
  }
  return Array.from(ids);
}

/**
 * Builds typed Prisma filter snippets for Executive Command queries when
 * `dataScope` restricts visibility to `DEPARTMENT`, `TEAM`, or `OWN`.
 */
export function buildExecutiveScopeFilters(
  scopedIds: string[] | null
): ExecutiveScopeFilters | null {
  if (!scopedIds) return null;

  const dealOwnerScope: Prisma.DealWhereInput = {
    OR: [
      { assignedEmployeeId: { in: scopedIds } },
      { partnerBdmId: { in: scopedIds } },
    ],
  };

  return {
    scopedIds,
    employee: { id: { in: scopedIds } },
    salesTarget: { bdmId: { in: scopedIds } },
    deal: dealOwnerScope,
    payment: {
      OR: [
        { recordedById: { in: scopedIds } },
        { deal: dealOwnerScope },
      ],
    },
    quotation: { preparedById: { in: scopedIds } },
    operation: {
      OR: [
        { assignedTlId: { in: scopedIds } },
        { assignedTmId: { in: scopedIds } },
        { caCs1Id: { in: scopedIds } },
        { caCs2Id: { in: scopedIds } },
        { assignedEmployeeIds: { hasSome: scopedIds } },
        { deal: dealOwnerScope },
      ],
    },
    lead: {
      OR: [
        { assignedEmployeeId: { in: scopedIds } },
        { createdById: { in: scopedIds } },
      ],
    },
    prospect: { assignedBdmId: { in: scopedIds } },
    ticket: { assignedEmployeeId: { in: scopedIds } },
    auditLog: { auditorId: { in: scopedIds } },
    attendance: { employeeId: { in: scopedIds } },
    leave: { employeeId: { in: scopedIds } },
    leaveBalance: { employeeId: { in: scopedIds } },
  };
}
