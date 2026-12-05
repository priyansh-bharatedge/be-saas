import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getSuperAdminDashboardData } from "@/lib/actions/super-admin";
import { getSuperAdminHierarchyData } from "@/lib/actions/super-admin-hierarchy";
import { getSuperAdminBentoData } from "@/lib/actions/super-admin-bento";
import { UnifiedSuperAdminDashboard } from "@/components/admin/UnifiedSuperAdminDashboard";
import { hasDashboardAccess } from "@/lib/auth/rbac";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Super Admin Command Center | BharatEdge Enterprise",
  description: "Cross-platform executive command dashboard aggregating CRM, HRMS, and Support Desk analytics.",
};

interface AdminPageProps {
  searchParams: Promise<{
    range?: string;
    from?: string;
    to?: string;
    tab?: string;
  }>;
}

export default async function SuperAdminDashboardPage({
  searchParams,
}: AdminPageProps) {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const access = await hasDashboardAccess(user, "super_admin_command");

  if (!access.allowed) {
    return (
      <DashboardAccessDenied
        title="Executive Command Center Restricted"
        routeBadge="/admin"
        description="Super Admin Executive Command Center access requires SUPER_ADMIN or an explicit DASHBOARDS grant in Permissions Manager."
      />
    );
  }

  const resolvedParams = await searchParams;
  const range = (resolvedParams.range || "monthly") as
    | "daily"
    | "weekly"
    | "monthly"
    | "last_month"
    | "quarterly"
    | "yearly"
    | "custom";
  const from = resolvedParams.from;
  const to = resolvedParams.to;

  const [initialData, initialHierarchy, initialBento] = await Promise.all([
    getSuperAdminDashboardData({ range, from, to }),
    getSuperAdminHierarchyData({ range, from, to }),
    getSuperAdminBentoData({ range, from, to }),
  ]);

  return (
    <UnifiedSuperAdminDashboard
      initialData={initialData}
      initialHierarchy={initialHierarchy}
      initialBento={initialBento}
      user={user}
    />
  );
}
