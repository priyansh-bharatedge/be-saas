import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getSalesFunnelWorkspaceAction } from "@/lib/actions/sales-funnel";
import { resolveAuthorizedViewAsUser } from "@/lib/auth/view-as";
import ViewAsOversightBanner from "@/components/layout/ViewAsOversightBanner";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import SalesFunnelView from "@/components/crm/SalesFunnelView";

export const dynamic = "force-dynamic";

interface SalesFunnelPageProps {
  searchParams: Promise<{
    sheetId?: string;
    sheetOwnerId?: string;
    branch?: string;
    viewAsUserId?: string;
    followUp?: string;
    date?: string;
    from?: string;
    to?: string;
    ticketFilter?: string;
  }>;
}

export default async function SalesFunnelPage({
  searchParams,
}: SalesFunnelPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const resolvedParams = await searchParams;
  let viewAsContext = null;
  if (resolvedParams?.viewAsUserId) {
    try {
      viewAsContext = await resolveAuthorizedViewAsUser(user, resolvedParams.viewAsUserId);
    } catch {
      viewAsContext = null;
    }
  }
  const isInspecting = Boolean(viewAsContext?.isInspecting && viewAsContext?.inspectedEmployee);
  const inspectedEmployee = viewAsContext?.inspectedEmployee || null;

  const hasDrillDownParams = Boolean(
    resolvedParams?.ticketFilter ||
      resolvedParams?.date ||
      resolvedParams?.from ||
      resolvedParams?.to
  );
  const effectiveSheetOwnerId =
    resolvedParams?.sheetOwnerId ||
    (!resolvedParams?.sheetId && !isInspecting && hasDrillDownParams ? "ALL" : undefined);

  let res = await getSalesFunnelWorkspaceAction({
    sheetId: resolvedParams?.sheetId,
    sheetOwnerId: effectiveSheetOwnerId,
    branch: resolvedParams?.branch,
  });

  // Graceful fallback if a non-admin user opens a drill-down URL without ALL access
  if (!res.success && res.statusCode === 403 && effectiveSheetOwnerId === "ALL") {
    res = await getSalesFunnelWorkspaceAction({
      sheetId: resolvedParams?.sheetId,
    });
  }

  if (
    res.success &&
    res.data &&
    isInspecting &&
    inspectedEmployee &&
    !resolvedParams?.sheetId &&
    !resolvedParams?.sheetOwnerId &&
    res.data.activeSheet?.ownerBdmId !== inspectedEmployee.id
  ) {
    const targetSheet =
      res.data.sheets.find(
        (s) => s.ownerBdmId === inspectedEmployee.id && s.sheetType === "BDM_SHEET"
      ) || res.data.sheets.find((s) => s.ownerBdmId === inspectedEmployee.id);
    if (targetSheet) {
      res = await getSalesFunnelWorkspaceAction({ sheetId: targetSheet.id });
    }
  }

  const followUpParam = (resolvedParams?.followUp || "").toLowerCase();
  const initialFollowUpFilter =
    followUpParam === "due_today"
      ? "DUE_TODAY"
      : followUpParam === "missed"
      ? "MISSED"
      : "ALL";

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

      {isInspecting && inspectedEmployee && (
        <div className="mb-4">
          <ViewAsOversightBanner
            inspectedEmployee={inspectedEmployee}
            currentSurface="CRM"
          />
        </div>
      )}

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
          canEditActiveSheet={isInspecting ? false : d.canEditActiveSheet}
          canApproveExtendedFollowUp={d.canApproveExtendedFollowUp}
          initialPendingHodApprovals={d.pendingHodApprovals}
          userFunnelRole={d.userFunnelRole}
          currentUserId={d.currentUserId}
          initialHighValueCount={d.highValueCount}
          initialOpenPoolCount={d.openPoolCount}
          initialMissedCount={d.missedFollowUpCount}
          initialDueTodayCount={d.dueTodayCount}
          hasLinkedTeamMembers={d.hasLinkedTeamMembers}
          employees={d.employees}
          initialFollowUpFilter={initialFollowUpFilter}
        />
      </Suspense>
    </PageTransition>
  );
}
