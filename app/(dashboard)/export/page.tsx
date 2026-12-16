import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveUserPermissions } from "@/lib/auth/permissions";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";
import { ExportCenterClient } from "@/components/export/ExportCenterClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Data Export Center • BharatEdge",
  description:
    "Dynamic self-service multi-module custom export builder with related-field conditions and audit history.",
};

interface ExportPageProps {
  searchParams: Promise<{ module?: string }>;
}

export default async function ExportCenterPage({ searchParams }: ExportPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const resolved = await resolveUserPermissions(user);
  const dataExportPerm = resolved.modules["CRM:data_export"];
  const hasAccess =
    resolved.isSuperAdmin ||
    Boolean(dataExportPerm?.canView) ||
    Boolean(dataExportPerm?.canExport);

  if (!hasAccess) {
    return (
      <DashboardAccessDenied
        title="Data Export Center Restricted"
        routeBadge="/export"
        description="You do not currently have permission to access the Data Export Center. Contact Super Admin to request access."
      />
    );
  }

  const sp = await searchParams;

  return (
    <PageTransition>
      <DepartmentHeader
        title="Dynamic Data Export Center"
        description="Self-service multi-module custom export builder with related-field conditions, column ordering, and audit history."
        departmentBadge="DATA EXPORT"
      />

      <ExportCenterClient
        initialModuleKey={sp.module || ""}
        isSuperAdmin={resolved.isSuperAdmin}
      />
    </PageTransition>
  );
}
