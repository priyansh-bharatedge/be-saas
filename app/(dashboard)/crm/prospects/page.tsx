import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import ProspectsSpreadsheetView from "@/components/crm/ProspectsSpreadsheetView";
import ViewAsOversightBanner from "@/components/layout/ViewAsOversightBanner";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveAuthorizedViewAsUser } from "@/lib/auth/view-as";
import { getProspectsDataAction } from "@/lib/actions/prospects";

export const dynamic = "force-dynamic";

interface ProspectsPageProps {
  searchParams: Promise<{
    bmId?: string;
    tabId?: string;
    sheetId?: string;
    viewAsUserId?: string;
    from?: string;
    to?: string;
  }>;
}

export default async function ProspectsPage({ searchParams }: ProspectsPageProps) {
  const [user, resolvedParams] = await Promise.all([getCurrentUser(), searchParams]);

  let viewAsContext = null;
  if (user && resolvedParams?.viewAsUserId) {
    try {
      viewAsContext = await resolveAuthorizedViewAsUser(user, resolvedParams.viewAsUserId);
    } catch {
      viewAsContext = null;
    }
  }
  const isInspecting = Boolean(viewAsContext?.isInspecting && viewAsContext?.inspectedEmployee);
  const inspectedEmployee = viewAsContext?.inspectedEmployee || null;

  const res = await getProspectsDataAction({
    selectedBmId: resolvedParams?.bmId,
    selectedTabId: resolvedParams?.tabId,
    selectedSheetId: resolvedParams?.sheetId,
  });

  if (!res.success || !res.data) {
    return (
      <PageTransition>
        <DepartmentHeader
          title="Prospect Master Sheets"
          description="Branch Manager → Team Leader → BDM/CDM sub-tabs with customizable column schemas and real-time cell tracking."
          departmentBadge="CRM PRE-SALES"
        />
        <div className="p-8 rounded-2xl bg-white/70 border border-red-200 text-center">
          <p className="text-sm font-medium text-rose-600">
            {res.error || "Failed to load prospect spreadsheets. Please contact system administrator."}
          </p>
        </div>
      </PageTransition>
    );
  }

  const {
    bmTabs,
    activeBmTab,
    tabs,
    activeTab,
    activeSheet,
    columns,
    rows,
    canManageSchema,
    canManageTabs,
    canManageBmTabs,
    userProspectRole,
    availableEmployees,
  } = res.data;

  const filteredRows = rows.filter((r) => {
    if (isInspecting && inspectedEmployee && r.assignedBdmId !== inspectedEmployee.id) {
      return false;
    }
    if (resolvedParams?.from || resolvedParams?.to) {
      const dateKey = new Date(r.updatedAt).toLocaleDateString("en-CA", {
        timeZone: "Asia/Kolkata",
      });
      if (resolvedParams.from && dateKey < resolvedParams.from) return false;
      if (resolvedParams.to && dateKey > resolvedParams.to) return false;
    }
    return true;
  });

  return (
    <PageTransition>
      <DepartmentHeader
        title="Prospect Master Sheets"
        description="Branch Manager → Team Leader → BDM/CDM sub-tabs with customizable column schemas and real-time cell tracking."
        departmentBadge="CRM PRE-SALES"
      />

      {isInspecting && inspectedEmployee && (
        <div className="mb-4">
          <ViewAsOversightBanner
            inspectedEmployee={inspectedEmployee}
            currentSurface="CRM"
          />
        </div>
      )}

      <ProspectsSpreadsheetView
        initialBmTabs={bmTabs}
        initialActiveBmTab={activeBmTab}
        initialTabs={tabs}
        initialActiveTab={activeTab}
        initialActiveSheet={activeSheet}
        initialColumns={columns}
        initialRows={filteredRows}
        canManageSchema={isInspecting ? false : canManageSchema}
        canManageTabs={isInspecting ? false : canManageTabs}
        canManageBmTabs={isInspecting ? false : canManageBmTabs}
        userProspectRole={userProspectRole}
        availableEmployees={availableEmployees}
      />
    </PageTransition>
  );
}
