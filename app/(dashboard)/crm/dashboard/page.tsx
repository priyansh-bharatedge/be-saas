import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { Role, SystemRole } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function CRMDashboardRedirectPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const isAdminOrSuperAdmin =
    user.role === Role.Admin || user.systemRole === SystemRole.SUPER_ADMIN;

  if (isAdminOrSuperAdmin) {
    redirect("/admin");
  }

  redirect("/crm/leads");
}
