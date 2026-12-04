import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { Role, SystemRole } from "@prisma/client";
import { isSuperAdminUser } from "@/lib/auth/rbac";

export const dynamic = "force-dynamic";

export default async function CRMOverviewRedirectPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const isAdminOrSuperAdmin = isSuperAdminUser(user);

  if (isAdminOrSuperAdmin) {
    redirect("/admin");
  }

  redirect("/crm/leads");
}
