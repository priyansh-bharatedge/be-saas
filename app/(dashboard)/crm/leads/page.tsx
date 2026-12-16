import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import LeadsView from "@/components/crm/LeadsView";
import ViewAsOversightBanner from "@/components/layout/ViewAsOversightBanner";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveAuthorizedViewAsUser } from "@/lib/auth/view-as";
import { getLeadsAction, getCrmOptionsAction } from "@/lib/actions/crm";

export const dynamic = "force-dynamic";

interface LeadsPageProps {
  searchParams: Promise<{ viewAsUserId?: string; from?: string; to?: string }>;
}

export default async function CRMLeadsPage({ searchParams }: LeadsPageProps) {
  const [user, sp, leadsRes, optionsRes] = await Promise.all([
    getCurrentUser(),
    searchParams,
    getLeadsAction(),
    getCrmOptionsAction(),
  ]);

  let viewAsContext = null;
  if (user && sp.viewAsUserId) {
    try {
      viewAsContext = await resolveAuthorizedViewAsUser(user, sp.viewAsUserId);
    } catch {
      viewAsContext = null;
    }
  }
  const isInspecting = Boolean(viewAsContext?.isInspecting && viewAsContext?.inspectedEmployee);
  const inspectedEmployee = viewAsContext?.inspectedEmployee || null;

  let leads = leadsRes.data?.leads || [];
  if (isInspecting && inspectedEmployee) {
    leads = leads.filter(
      (l) => l.assignedEmployeeId === inspectedEmployee.id
    );
  }
  if (sp.from || sp.to) {
    leads = leads.filter((l) => {
      const dateKey = new Date(l.createdAt).toLocaleDateString("en-CA", {
        timeZone: "Asia/Kolkata",
      });
      if (sp.from && dateKey < sp.from) return false;
      if (sp.to && dateKey > sp.to) return false;
      return true;
    });
  }

  const canManageAll = leadsRes.data?.canManageAll ?? false;
  const employees = optionsRes.data?.employees || [];

  return (
    <PageTransition>
      <DepartmentHeader
        title="Leads Registry & Opportunities"
        description="Omnichannel lead capture, qualification stages, and sales executive assignment."
        departmentBadge="CRM MASTER"
      />

      {isInspecting && inspectedEmployee && (
        <div className="mb-4">
          <ViewAsOversightBanner
            inspectedEmployee={inspectedEmployee}
            currentSurface="CRM"
          />
        </div>
      )}

      <LeadsView
        initialLeads={leads}
        employees={employees}
        canManageAll={isInspecting ? false : canManageAll}
      />
    </PageTransition>
  );
}
