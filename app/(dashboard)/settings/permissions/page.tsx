import { redirect } from "next/navigation";
import { Role, SystemRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser } from "@/lib/auth/rbac";
import { PermissionsManagerClient } from "@/components/admin/PermissionsManagerClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Permissions Manager • BharatEdge Super Admin",
  description: "Dynamic role-wise and user-wise module RBAC control center.",
};

export default async function PermissionsManagerPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const isSuperAdmin = isSuperAdminUser(user);
  if (!isSuperAdmin) {
    redirect("/portal");
  }

  return (
    <div className="space-y-6 w-full max-w-[1440px] mx-auto">
      <PermissionsManagerClient />
    </div>
  );
}
