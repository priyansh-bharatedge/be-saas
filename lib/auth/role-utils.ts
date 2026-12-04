import { Role, SystemRole } from "@prisma/client";

/**
 * Strictly checks whether a department label belongs to the IT department
 * using token matching (so "IT" and "IT - Infra" match, while "Quality" does not).
 */
export function isItDepartmentName(department?: string | null): boolean {
  const tokens = (department || "")
    .trim()
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return tokens.includes("it");
}

/**
 * Normalizes stale legacy `Role.Admin` claims so non-admin hierarchy roles
 * (TEAM_MEMBER, TEAM_LEADER, HOD, HR_ADMIN) and IT department staff never inherit
 * Super Admin access from a legacy `role = "Admin"` database value or JWT cookie.
 */
export function resolveEffectiveLegacyRole(
  rawRole?: Role | string | null,
  systemRole?: SystemRole | string | null,
  department?: string | null
): Role {
  const role = (rawRole as Role) || Role.HRMS;
  if (role !== Role.Admin) {
    return role;
  }
  if (systemRole === SystemRole.SUPER_ADMIN) {
    return Role.Admin;
  }
  if (isItDepartmentName(department)) {
    return Role.HRMS;
  }
  if (systemRole && systemRole !== SystemRole.ADMIN) {
    return Role.HRMS;
  }
  return Role.Admin;
}

/**
 * Canonical Super Admin authority check safe for Edge middleware, server actions,
 * API routes, and client components. Never grants Super Admin access to IT staff
 * or non-SUPER_ADMIN hierarchy roles even if legacy `role === "Admin"` is present.
 */
export function isSuperAdminUser(user?: {
  role?: Role | string | null;
  systemRole?: SystemRole | string | null;
  department?: string | null;
  isSuperAdmin?: boolean;
} | null): boolean {
  if (!user) return false;
  if (user.systemRole === SystemRole.SUPER_ADMIN) {
    return true;
  }
  if (isItDepartmentName(user.department)) {
    return false;
  }
  if (user.systemRole && user.systemRole !== SystemRole.SUPER_ADMIN) {
    return false;
  }
  if (user.isSuperAdmin === true) {
    return true;
  }
  return user.role === Role.Admin;
}
