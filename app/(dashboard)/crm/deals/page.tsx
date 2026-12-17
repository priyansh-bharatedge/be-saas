import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import DealsView from "@/components/crm/DealsView";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser } from "@/lib/auth/rbac";
import { getOperationRbacFlags } from "@/lib/crm/operations-helpers";
import { resolveAuthorizedViewAsUser } from "@/lib/auth/view-as";
import ViewAsOversightBanner from "@/components/layout/ViewAsOversightBanner";
import {
  getDealsAction,
  getDealMasterDataAction,
  getSingleDealForCrossModuleLookupAction,
} from "@/lib/actions/deals";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    dealId?: string;
    openDealId?: string;
    viewAsUserId?: string;
    stage?: string;
    from?: string;
    to?: string;
  }>;
}

export default async function CRMDealsPage({ searchParams }: PageProps) {
  const resolvedParams = await searchParams;
  const focusDealId = resolvedParams.dealId || resolvedParams.openDealId || null;

  const [user, dealsRes, masterDataRes] = await Promise.all([
    getCurrentUser(),
    getDealsAction(),
    getDealMasterDataAction(),
  ]);
  const { isOperationHod } = user ? getOperationRbacFlags(user) : { isOperationHod: false };
  const isStrictLegalUser = Boolean(
    user && ((user.department || "").trim().toLowerCase() === "legal" || isSuperAdminUser(user))
  );

  let viewAsContext = null;
  if (user && resolvedParams.viewAsUserId) {
    try {
      viewAsContext = await resolveAuthorizedViewAsUser(user, resolvedParams.viewAsUserId);
    } catch {
      viewAsContext = null;
    }
  }
  const isInspecting = Boolean(viewAsContext?.isInspecting && viewAsContext?.inspectedEmployee);
  const inspectedEmployee = viewAsContext?.inspectedEmployee || null;

  const rawDeals = dealsRes.data?.deals || [];
  const deals =
    isInspecting && inspectedEmployee
      ? rawDeals.filter(
          (d) =>
            d.assignedEmployeeId === inspectedEmployee.id ||
            d.partnerBdmId === inspectedEmployee.id
        )
      : rawDeals;
  let focusedDeal = focusDealId
    ? deals.find((d) => d.id === focusDealId || d.dealNumber === focusDealId) || null
    : null;
  let isCrossModuleInspect = false;

  if (focusDealId && !focusedDeal) {
    const crossRes = await getSingleDealForCrossModuleLookupAction(focusDealId);
    if (crossRes.success && crossRes.data?.deal) {
      focusedDeal = crossRes.data.deal;
      isCrossModuleInspect = !dealsRes.success;
    }
  }

  const isAccountsUser = dealsRes.data?.isAccountsUser ?? false;
  const isLegalUser = dealsRes.data?.isLegalUser ?? false;
  const isSalesUser = dealsRes.data?.isSalesUser ?? false;
  const canManageAll = dealsRes.data?.canManageAll ?? false;
  const currentUserId = dealsRes.data?.currentUserId ?? "";
  const initialViewConfig = dealsRes.data?.initialViewConfig;
  const masterData = masterDataRes.data || {
    services: [],
    clients: [],
    companies: [],
    employees: [],
  };

  return (
    <PageTransition>
      <DepartmentHeader
        title="Deals Pipeline & Commercial Agreements"
        description="Comprehensive deal lifecycle, 50-50 partner BDM revenue splits, master client/company record synchronization, and Accounts-to-Legal verification gates."
        departmentBadge="CRM COMMERCIAL"
      />

      {isInspecting && inspectedEmployee && (
        <div className="mb-4">
          <ViewAsOversightBanner
            inspectedEmployee={inspectedEmployee}
            currentSurface="CRM"
          />
        </div>
      )}

      <DealsView
        initialDeals={deals}
        masterData={masterData}
        focusedDeal={focusedDeal}
        isCrossModuleInspect={isCrossModuleInspect}
        isAccountsUser={isAccountsUser}
        isLegalUser={isLegalUser}
        isStrictLegalUser={isStrictLegalUser}
        isSalesUser={isSalesUser}
        isOperationHod={isOperationHod}
        canManageAll={canManageAll}
        currentUserId={currentUserId}
        initialViewConfig={initialViewConfig}
      />
    </PageTransition>
  );
}
