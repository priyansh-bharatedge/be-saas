import { db } from "@/lib/db";
import { AuthUser } from "@/lib/auth/session";
import { isItDepartment } from "@/lib/auth/rbac";
import {
  isSuperAdminUser,
  resolveEffectiveLegacyRole,
} from "@/lib/auth/role-utils";
import { normalizeCrmDepartment } from "@/lib/dashboard/crm-department-metrics";
import { SystemRole } from "@prisma/client";

export interface InspectedEmployeeMeta {
  id: string;
  name: string;
  role: SystemRole;
  designation: string;
  department: string;
  branch: string;
}

export class ViewAsAuthorizationError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function collectBfsSubordinates(
  rootId: string,
  employees: Array<{
    id: string;
    teamLeaderId: string | null;
    reportingManagerId: string | null;
  }>
): Set<string> {
  const visited = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const emp of employees) {
      if (emp.id === rootId || visited.has(emp.id)) continue;
      if (emp.teamLeaderId === curr || emp.reportingManagerId === curr) {
        visited.add(emp.id);
        queue.push(emp.id);
      }
    }
  }
  return visited;
}

function doesDepartmentMatchForHod(
  viewerDept?: string | null,
  targetDept?: string | null
): boolean {
  const v = (viewerDept || "").trim().toLowerCase();
  const t = (targetDept || "").trim().toLowerCase();
  if (!v || !t) return false;
  if (v === t) return true;
  const vBase = v.split("-")[0].trim();
  const tBase = t.split("-")[0].trim();
  if (vBase && vBase === tBase) return true;
  const vCrm = normalizeCrmDepartment(viewerDept);
  const tCrm = normalizeCrmDepartment(targetDept);
  return (
    !v.includes("hr") &&
    !v.includes("it") &&
    !t.includes("hr") &&
    !t.includes("it") &&
    vCrm === tCrm
  );
}

/**
 * Authorizes read-only `viewAsUserId` inspection strictly for:
 * - SUPER_ADMIN (any employee)
 * - HOD (non-IT, only employees in their department or reporting hierarchy)
 * - TEAM_LEADER (non-IT, only their direct or indirect BFS subordinates)
 */
export async function resolveAuthorizedViewAsUser(
  viewer: AuthUser,
  viewAsUserId?: string | null
): Promise<
  | {
      isInspecting: false;
      effectiveUser: AuthUser;
      inspectedEmployee: null;
    }
  | {
      isInspecting: true;
      effectiveUser: AuthUser;
      inspectedEmployee: InspectedEmployeeMeta;
    }
> {
  const cleanTargetId = (viewAsUserId || "").trim();
  if (!cleanTargetId || cleanTargetId === viewer.id) {
    return {
      isInspecting: false,
      effectiveUser: viewer,
      inspectedEmployee: null,
    };
  }

  const target = await db.employee.findUnique({
    where: { id: cleanTargetId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      workEmail: true,
      role: true,
      systemRole: true,
      department: true,
      designation: true,
      jobTitle: true,
      branch: true,
    },
  });

  if (!target) {
    throw new ViewAsAuthorizationError("Inspected employee not found.", 404);
  }

  const isViewerSuperAdmin = isSuperAdminUser(viewer);
  const isViewerIt = isItDepartment(viewer.department);

  let authorized = isViewerSuperAdmin;

  if (
    !authorized &&
    !isViewerIt &&
    (viewer.systemRole === SystemRole.HOD ||
      viewer.systemRole === SystemRole.TEAM_LEADER)
  ) {
    const allEmployees = await db.employee.findMany({
      where: { status: { not: "TERMINATED" } },
      select: {
        id: true,
        department: true,
        teamLeaderId: true,
        reportingManagerId: true,
      },
    });
    const subordinates = collectBfsSubordinates(viewer.id, allEmployees);
    if (subordinates.has(target.id)) {
      authorized = true;
    } else if (
      viewer.systemRole === SystemRole.HOD &&
      doesDepartmentMatchForHod(viewer.department, target.department)
    ) {
      authorized = true;
    }
  }

  if (!authorized) {
    throw new ViewAsAuthorizationError(
      "Forbidden: Only Super Admin, or an authorized HOD/TL viewing their subordinate, can inspect another employee's dashboard.",
      403
    );
  }

  const targetName = `${target.firstName} ${target.lastName}`.trim() || "Employee";
  const effectiveRole = resolveEffectiveLegacyRole(
    target.role,
    target.systemRole,
    target.department
  );

  return {
    isInspecting: true,
    effectiveUser: {
      id: target.id,
      email: target.workEmail,
      name: targetName,
      role: effectiveRole,
      systemRole: target.systemRole,
      department: target.department,
      jobTitle: target.jobTitle || target.designation,
    },
    inspectedEmployee: {
      id: target.id,
      name: targetName,
      role: target.systemRole,
      designation: target.designation,
      department: target.department,
      branch: target.branch,
    },
  };
}
