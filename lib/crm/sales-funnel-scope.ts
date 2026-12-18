import { PermissionDataScope, SystemRole } from "@prisma/client";
import type { AuthUser } from "@/lib/auth/session";
import { checkPermission } from "@/lib/auth/permissions";
import { isItDepartment } from "@/lib/auth/rbac";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import {
  canManageFunnelWorkspace,
  isBranchManagerTitle,
  isSalesDepartmentEmployee,
  isSalesHodEmployee,
} from "@/lib/hrms/sales-funnel";
import { db } from "@/lib/db";

export type SalesFunnelTier = "ADMIN" | "HOD" | "BM" | "TL" | "BDM" | "NONE";

export interface SalesFunnelEmployeeNode {
  id: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  branch: string;
  department: string;
  designation: string;
  jobTitle?: string | null;
  systemRole: SystemRole;
  teamLeaderId: string | null;
  reportingManagerId: string | null;
  branchManagerId: string | null;
}

export interface SalesFunnelScopeResult {
  tier: SalesFunnelTier;
  canView: boolean;
  canViewAll: boolean;
  canManageWorkspace: boolean;
  isSuperAdmin: boolean;
  isLeadHandlerOrMarketing: boolean;
  isSalesHod: boolean;
  isBranchManager: boolean;
  isTeamLeader: boolean;
  allowedOwnerIds: string[]; // All employee IDs whose sheets/entries this user can access
  allowedOwnerIdSet: Set<string>;
  hasLinkedTeamMembers: boolean; // True if BM/TL has at least one downward TL/TM
  roleByOwnerId: Record<string, "BM" | "TL" | "TM" | "HOD" | "ADMIN">;
  tlNameByOwnerId: Record<string, string>;
}

/**
 * Centralized 4-tier Sales Funnel hierarchy resolver:
 * - TM (BDM): Own sheet and entries only
 * - TL: Own + all TMs under this TL (via teamLeaderId / reportingManagerId)
 * - BM: Own + all TLs & direct TMs linked via BRANCH MANAGER LINK (branchManagerId)
 *       OR reportingManagerId, PLUS all TMs under each of those TLs (multi-hop BFS)
 * - Sales HOD / ADMIN / SUPER_ADMIN: Unrestricted across Sales Funnel
 */
export async function resolveSalesFunnelScope(
  user: AuthUser,
  preloadedEmployees?: SalesFunnelEmployeeNode[]
): Promise<SalesFunnelScopeResult> {
  const [perm, allEmployees] = await Promise.all([
    checkPermission(user, "CRM", "sales_funnel", "canView"),
    preloadedEmployees
      ? Promise.resolve(preloadedEmployees)
      : db.employee.findMany({
          where: { status: { not: "TERMINATED" } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            branch: true,
            department: true,
            designation: true,
            jobTitle: true,
            systemRole: true,
            teamLeaderId: true,
            reportingManagerId: true,
            branchManagerId: true,
          },
        }),
  ]);

  const currentEmp = allEmployees.find((e) => e.id === user.id) || null;
  const effectiveDept = currentEmp?.department || user.department || "";
  const isItDept = isItDepartment(effectiveDept);

  if (!perm.allowed) {
    return {
      tier: "NONE",
      canView: false,
      canViewAll: false,
      canManageWorkspace: false,
      isSuperAdmin: false,
      isLeadHandlerOrMarketing: false,
      isSalesHod: false,
      isBranchManager: false,
      isTeamLeader: false,
      allowedOwnerIds: [],
      allowedOwnerIdSet: new Set(),
      hasLinkedTeamMembers: false,
      roleByOwnerId: {},
      tlNameByOwnerId: {},
    };
  }

  const canManage = canManageFunnelWorkspace(user, currentEmp?.designation);
  const isSuperAdmin =
    isSuperAdminUser(user) ||
    (user.systemRole === SystemRole.ADMIN && !isItDept);
  const isLeadHandlerOrMarketing =
    /lead\s*handler|leads\s*handler|marketing/i.test(
      `${user.jobTitle || ""} ${currentEmp?.designation || ""}`
    ) ||
    effectiveDept.toLowerCase().includes("lead") ||
    effectiveDept.toLowerCase().includes("marketing");

  const isFullAdminOrLeadHandler = isSuperAdmin || isLeadHandlerOrMarketing;
  const isSalesHod = currentEmp ? isSalesHodEmployee(currentEmp) : false;

  const effectiveSystemRole = currentEmp?.systemRole || user.systemRole;
  const isBranchManager =
    !isFullAdminOrLeadHandler &&
    !isSalesHod &&
    !isItDept &&
    (effectiveSystemRole === SystemRole.BRANCH_MANAGER ||
      (currentEmp
        ? isBranchManagerTitle(currentEmp.designation, currentEmp.jobTitle)
        : false));

  const isTeamLeader =
    !isFullAdminOrLeadHandler &&
    !isSalesHod &&
    !isBranchManager &&
    !isItDept &&
    effectiveSystemRole === SystemRole.TEAM_LEADER;

  const tier: SalesFunnelTier = isFullAdminOrLeadHandler
    ? "ADMIN"
    : isSalesHod
      ? "HOD"
      : isBranchManager
        ? "BM"
        : isTeamLeader
          ? "TL"
          : "BDM";

  // Build role & TL lookup maps for all employees
  const empById = new Map(allEmployees.map((e) => [e.id, e]));
  const roleByOwnerId: Record<string, "BM" | "TL" | "TM" | "HOD" | "ADMIN"> = {};
  const tlNameByOwnerId: Record<string, string> = {};

  for (const e of allEmployees) {
    if (e.systemRole === SystemRole.SUPER_ADMIN || e.systemRole === SystemRole.ADMIN) {
      roleByOwnerId[e.id] = "ADMIN";
    } else if (isSalesHodEmployee(e)) {
      roleByOwnerId[e.id] = "HOD";
    } else if (
      e.systemRole === SystemRole.BRANCH_MANAGER ||
      isBranchManagerTitle(e.designation, e.jobTitle)
    ) {
      roleByOwnerId[e.id] = "BM";
    } else if (e.systemRole === SystemRole.TEAM_LEADER) {
      roleByOwnerId[e.id] = "TL";
    } else {
      roleByOwnerId[e.id] = "TM";
    }

    const tlRefId = e.teamLeaderId || e.reportingManagerId;
    if (tlRefId && empById.has(tlRefId)) {
      const tlEmp = empById.get(tlRefId)!;
      if (tlEmp.systemRole === SystemRole.TEAM_LEADER) {
        tlNameByOwnerId[e.id] = `${tlEmp.firstName} ${tlEmp.lastName}`.trim();
      }
    }
  }

  // Respect explicit USER_OVERRIDE OWN restriction for non-admins
  const hasExplicitOwnOverride =
    !isFullAdminOrLeadHandler &&
    perm.permission?.source === "USER_OVERRIDE" &&
    perm.dataScope === PermissionDataScope.OWN;

  const canViewAll =
    !hasExplicitOwnOverride &&
    (isFullAdminOrLeadHandler ||
      isSalesHod ||
      canManage ||
      (!isItDept && perm.dataScope === PermissionDataScope.ALL));

  if (canViewAll) {
    const allIds = allEmployees.map((e) => e.id);
    return {
      tier,
      canView: true,
      canViewAll: true,
      canManageWorkspace: canManage,
      isSuperAdmin,
      isLeadHandlerOrMarketing,
      isSalesHod,
      isBranchManager,
      isTeamLeader,
      allowedOwnerIds: allIds,
      allowedOwnerIdSet: new Set(allIds),
      hasLinkedTeamMembers: true,
      roleByOwnerId,
      tlNameByOwnerId,
    };
  }

  // Non-Sales (e.g. IT TL/TM) without explicit ALL override stays strictly OWN
  if (isItDept || hasExplicitOwnOverride || tier === "BDM") {
    return {
      tier,
      canView: true,
      canViewAll: false,
      canManageWorkspace: canManage,
      isSuperAdmin,
      isLeadHandlerOrMarketing,
      isSalesHod,
      isBranchManager,
      isTeamLeader,
      allowedOwnerIds: [user.id],
      allowedOwnerIdSet: new Set([user.id]),
      hasLinkedTeamMembers: false,
      roleByOwnerId,
      tlNameByOwnerId,
    };
  }

  // Multi-hop BFS downward expansion with visited cycle guard
  const visited = new Set<string>([user.id]);
  const queue: string[] = [user.id];

  while (queue.length > 0) {
    const managerId = queue.shift()!;
    for (const candidate of allEmployees) {
      if (visited.has(candidate.id)) continue;

      // Only expand into Sales department employees (or explicitly linked subordinates)
      const isSalesOrLinked =
        isSalesDepartmentEmployee(candidate) ||
        candidate.branchManagerId === user.id ||
        candidate.teamLeaderId === user.id;
      if (!isSalesOrLinked) continue;

      const isDirectChild =
        tier === "BM"
          ? candidate.branchManagerId === managerId ||
            candidate.reportingManagerId === managerId ||
            candidate.teamLeaderId === managerId
          : candidate.teamLeaderId === managerId ||
            candidate.reportingManagerId === managerId;

      if (isDirectChild) {
        visited.add(candidate.id);
        queue.push(candidate.id);
      }
    }
  }

  const allowedOwnerIds = Array.from(visited);
  return {
    tier,
    canView: true,
    canViewAll: false,
    canManageWorkspace: canManage,
    isSuperAdmin,
    isLeadHandlerOrMarketing,
    isSalesHod,
    isBranchManager,
    isTeamLeader,
    allowedOwnerIds,
    allowedOwnerIdSet: visited,
    hasLinkedTeamMembers: allowedOwnerIds.length > 1,
    roleByOwnerId,
    tlNameByOwnerId,
  };
}
