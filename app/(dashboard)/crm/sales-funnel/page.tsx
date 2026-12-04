import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getSalesFunnelWorkspaceAction } from "@/lib/actions/sales-funnel";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import SalesFunnelView from "@/components/crm/SalesFunnelView";

export const dynamic = "force-dynamic";

interface SalesFunnelPageProps {
  searchParams: Promise<{ sheetId?: string }>;
}

export default async function SalesFunnelPage({
  searchParams,
}: SalesFunnelPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const resolvedParams = await searchParams;
  const res = await getSalesFunnelWorkspaceAction({
    sheetId: resolvedParams?.sheetId,
  });

  if (!res.success || !res.data) {
    return (
      <PageTransition>
        <DepartmentHeader
          title="Sales Funnel"
          description="BDM-wise sheet tabs, auto-routed daily dialer imports, and tiered missed follow-up escalations."
          departmentBadge="CRM PRE-SALES"
        />
        <div className="p-8 rounded-2xl bg-white/75 dark:bg-slate-900/60 border border-rose-200 dark:border-rose-900 text-center">
          <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
            {res.error || "Failed to load Sales Funnel workspace."}
          </p>
        </div>
      </PageTransition>
    );
  }

  const d = res.data;

  return (
    <PageTransition>
      <DepartmentHeader
        title="Sales Funnel"
        description="BDM-wise sheet tabs, auto-routed daily dialer imports, and tiered missed follow-up escalations."
        departmentBadge="CRM FUNNEL"
      />

      <Suspense
        fallback={
          <div className="p-10 text-center text-xs text-slate-400">
            Loading Sales Funnel sheets...
          </div>
        }
      >
        <SalesFunnelView
          initialSheets={d.sheets}
          initialColumns={d.columns}
          initialActiveSheet={d.activeSheet}
          initialEntries={d.entries}
          canManageWorkspace={d.canManageWorkspace}
          canMassDeleteFunnel={d.canMassDeleteFunnel}
          canRunEscalations={d.canRunEscalations}
          canEditActiveSheet={d.canEditActiveSheet}
          canApproveExtendedFollowUp={d.canApproveExtendedFollowUp}
          initialPendingHodApprovals={d.pendingHodApprovals}
          userFunnelRole={d.userFunnelRole}
          currentUserId={d.currentUserId}
          initialHighValueCount={d.highValueCount}
          initialOpenPoolCount={d.openPoolCount}
          initialMissedCount={d.missedFollowUpCount}
          initialDueTodayCount={d.dueTodayCount}
          employees={d.employees}
        />
      </Suspense>
    </PageTransition>
  );
}
