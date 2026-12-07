import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { hasDashboardAccess } from "@/lib/auth/permissions";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";
import OperationsView from "@/components/crm/OperationsView";
import {
  getOperationsAction,
  getOperationMasterDataAction,
  getMyOperationsViewConfigAction,
} from "@/lib/actions/operations";
import { DEFAULT_OPERATIONS_VIEW_CONFIG } from "@/lib/validations/operation";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    tab?: "ALL" | "COMPLETED" | "PENDING";
    teamType?: string;
    search?: string;
  }>;
}

export default async function OperationsPage({ searchParams }: PageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const dashAccess = await hasDashboardAccess(user, "operations_handover");
  if (!dashAccess.allowed) {
    return (
      <DashboardAccessDenied
        title="Operations & Legal Handover Dashboard Restricted"
        routeBadge="/crm/operations"
        description="Internal Operations workflows and Legal handover tracking are restricted for your role unless granted by Super Admin."
      />
    );
  }

  const resolvedParams = await searchParams;

  const [opsRes, masterRes, viewRes] = await Promise.all([
    getOperationsAction({
      tab: resolvedParams.tab,
      teamType: resolvedParams.teamType,
      search: resolvedParams.search,
    }),
    getOperationMasterDataAction(),
    getMyOperationsViewConfigAction(),
  ]);

  const operations = opsRes.success && opsRes.data ? opsRes.data.operations : [];
  const isOperationHod = opsRes.success && opsRes.data ? opsRes.data.isOperationHod : false;
  const isOperationTl = opsRes.success && opsRes.data ? opsRes.data.isOperationTl : false;
  const isQualityUser = opsRes.success && opsRes.data ? opsRes.data.isQualityUser : false;
  const canManageAll = opsRes.success && opsRes.data ? opsRes.data.canManageAll : false;
  const canAssignStaff = opsRes.success && opsRes.data ? opsRes.data.canAssignStaff : false;
  const initialViewConfig =
    viewRes.success && viewRes.data ? viewRes.data : DEFAULT_OPERATIONS_VIEW_CONFIG;

  const masterData =
    masterRes.success && masterRes.data
      ? masterRes.data
      : { teamLeaders: [], teamMembers: [], qualityAuditors: [], allEmployees: [], caCsList: [] };

  return (
    <PageTransition>
      <DepartmentHeader
        title="Internal Operations & Quality Fulfillment"
        description="1-per-service task routing, stage workflows, and handover between Operations and Quality verification."
        departmentBadge="PHASE 5 ENGINE"
      />

      <OperationsView
        initialOperations={operations}
        masterData={masterData}
        currentUserId={user.id}
        initialViewConfig={initialViewConfig}
        isOperationHod={isOperationHod}
        isOperationTl={isOperationTl}
        isQualityUser={isQualityUser}
        canManageAll={canManageAll}
        canAssignStaff={canAssignStaff}
      />
    </PageTransition>
  );
}
