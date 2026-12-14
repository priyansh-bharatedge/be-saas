import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { hasDashboardAccess } from "@/lib/auth/permissions";
import { getSalesCallReportsAction } from "@/lib/actions/sales-reports";
import PageTransition from "@/components/animations/PageTransition";
import SalesReportsView from "@/components/crm/SalesReportsView";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Sales Call & Talk-Time Reports • BharatEdge CRM",
  description:
    "Daily cumulative Sales Talk-Time & Call count snapshot importer and analytics",
};

export default async function CRMSalesReportsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const access = await hasDashboardAccess(user, "crm_sales_reports");
  if (!access.allowed) {
    return (
      <DashboardAccessDenied
        title="CRM Sales Reports Restricted"
        routeBadge="/crm/sales-reports"
      />
    );
  }

  const res = await getSalesCallReportsAction();
  const data = res.success && res.data ? res.data : null;

  return (
    <PageTransition>
      <div className="space-y-6">
        <DepartmentHeader
          title="Sales Call & Talk-Time Reports"
          description="Daily cumulative Talk-Time (TT) & total calls tracking across BDM, Team Leader, Sales HOD, and Super Admin levels."
          departmentBadge="TELEMETRY"
        />

        <SalesReportsView
          initialReports={data?.reports || []}
          initialColumns={data?.columns || []}
          canImport={data?.canImport || false}
          canManageColumns={data?.canManageColumns || false}
          initialMonth={data?.month || new Date().getMonth() + 1}
          initialYear={data?.year || new Date().getFullYear()}
          todayStr={data?.todayStr || new Date().toISOString().split("T")[0]}
          initialSummary={
            data?.summary || {
              dailyTotalCalls: 0,
              dailyTotalTtMinutes: 0,
              monthlyTotalCalls: 0,
              monthlyTotalTtMinutes: 0,
              dailyDispositionCalls: 0,
              monthlyDispositionCalls: 0,
              topDispositions: [],
            }
          }
        />
      </div>
    </PageTransition>
  );
}

