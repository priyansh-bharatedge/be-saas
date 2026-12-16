import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import DealsView from "@/components/crm/DealsView";
import { getCurrentUser } from "@/lib/auth/session";
import { getOperationRbacFlags } from "@/lib/crm/operations-helpers";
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

  const deals = dealsRes.data?.deals || [];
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

      <DealsView
        initialDeals={deals}
        masterData={masterData}
        focusedDeal={focusedDeal}
        isCrossModuleInspect={isCrossModuleInspect}
        isAccountsUser={isAccountsUser}
        isLegalUser={isLegalUser}
        isSalesUser={isSalesUser}
        isOperationHod={isOperationHod}
        canManageAll={canManageAll}
        currentUserId={currentUserId}
        initialViewConfig={initialViewConfig}
      />
    </PageTransition>
  );
}
