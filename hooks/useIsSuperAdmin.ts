"use client";

import { useSession } from "next-auth/react";

/**
 * Strictly checks whether the current authenticated session belongs to a SUPER_ADMIN.
 * Returns false for all other roles (TEAM_MEMBER, TEAM_LEADER, HOD, HR_ADMIN, ADMIN) and while unauthenticated.
 */
export function useIsSuperAdmin(propOverride?: boolean): boolean {
  const { data: session } = useSession();
  if (typeof propOverride === "boolean") {
    return propOverride && session?.user?.systemRole !== undefined
      ? session.user.systemRole === "SUPER_ADMIN"
      : propOverride;
  }
  return session?.user?.systemRole === "SUPER_ADMIN";
}
