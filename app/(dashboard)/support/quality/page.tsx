import { redirect } from "next/navigation";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import QualityDeskView from "@/components/support/QualityDeskView";
import { getQualityAuditDashboardAction } from "@/lib/actions/support";
import { getCurrentUser } from "@/lib/auth/session";
import { hasDashboardAccess } from "@/lib/auth/permissions";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Quality Supervision Desk | BharatEdge Support",
  description: "Independent audit oversight, SLA adherence verification, and escalation governance.",
};

export default async function SupportQualityDeskPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const dashAccess = await hasDashboardAccess(user, "support_quality");
  if (!dashAccess.allowed) {
    return (
      <DashboardAccessDenied
        title="Quality Audit Dashboard Restricted"
        routeBadge="/support/quality"
      />
    );
  }

  const result = await getQualityAuditDashboardAction();

  const initialData = result.success && result.data ? (result.data as any) : {
    totalTickets: 0,
    auditedCount: 0,
    unauditedCount: 0,
    escalatedCount: 0,
    averageScore: 0,
    recentAudits: [],
  };

  return (
    <PageTransition>
      <DepartmentHeader
        title="Quality Department Supervision Desk"
        description="Independent audit oversight, SLA adherence verification, and escalation governance."
        departmentBadge="QUALITY-DEPT"
      />
      <QualityDeskView initialData={initialData} />
    </PageTransition>
  );
}
