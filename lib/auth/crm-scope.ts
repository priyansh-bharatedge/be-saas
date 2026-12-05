import { AuthUser } from "@/lib/auth/session";
import { getScopeFilter, checkPermission } from "@/lib/auth/rbac";
import { PermissionDataScope } from "@prisma/client";

export interface CrmScopeResult {
  canViewAll: boolean;
  canManageAll: boolean;
  isHod: boolean;
  isBranchManager: boolean;
  isTeamLeader: boolean;
  currentUserId: string;
  allowedUserIds: string[] | null; // null means unrestricted / all records
}

/**
 * Calculates the exact RBAC visibility and management scope for a user across CRM modules,
 * respecting both organizational hierarchy and live Permission Manager dataScope overrides.
 */
export async function getCrmUserScope(
  user: AuthUser | null,
  moduleKey?: string
): Promise<CrmScopeResult> {
  const scope = await getScopeFilter(user, "crm");

  let canViewAll = scope.canViewAll;
  let allowedUserIds = scope.allowedEmployeeIds;

  if (moduleKey && user && !scope.isAdmin) {
    const perm = await checkPermission(user, "CRM", moduleKey, "canView");
    if (!perm.allowed) {
      return {
        canViewAll: false,
        canManageAll: false,
        isHod: scope.isHod,
        isBranchManager: scope.isBranchManager,
        isTeamLeader: scope.isTl,
        currentUserId: scope.currentUserId,
        allowedUserIds: [],
      };
    }

    if (perm.dataScope === PermissionDataScope.ALL) {
      canViewAll = true;
      allowedUserIds = null;
    } else if (perm.dataScope === PermissionDataScope.DEPARTMENT) {
      canViewAll = false;
      allowedUserIds = Array.from(
        new Set([scope.currentUserId, ...scope.departmentEmployeeIds])
      );
    } else if (perm.dataScope === PermissionDataScope.TEAM) {
      canViewAll = false;
      allowedUserIds = Array.from(
        new Set([scope.currentUserId, ...scope.subordinateIds])
      );
    } else if (perm.dataScope === PermissionDataScope.OWN) {
      canViewAll = false;
      allowedUserIds = [scope.currentUserId];
    }
  }

  return {
    canViewAll,
    canManageAll: scope.canManageAll,
    isHod: scope.isHod,
    isBranchManager: scope.isBranchManager,
    isTeamLeader: scope.isTl,
    currentUserId: scope.currentUserId,
    allowedUserIds,
  };
}

/**
 * Validates whether the user has permission to modify or delete a CRM record based on creator/assignee.
 */
export function canUserModifyRecord(
  scope: CrmScopeResult,
  recordCreatedById?: string | null,
  recordAssignedId?: string | null
): boolean {
  if (scope.canManageAll) return true;
  if (!scope.allowedUserIds) return true;

  if (recordCreatedById && scope.allowedUserIds.includes(recordCreatedById)) {
    return true;
  }
  if (recordAssignedId && scope.allowedUserIds.includes(recordAssignedId)) {
    return true;
  }

  return false;
}
