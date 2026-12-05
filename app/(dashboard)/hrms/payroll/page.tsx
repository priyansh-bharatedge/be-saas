import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getScopeFilter } from "@/lib/auth/rbac";
import { hasDashboardAccess } from "@/lib/auth/permissions";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";
import PageTransition from "@/components/animations/PageTransition";
import PayrollView from "@/components/payroll/PayrollView";
import {
  getMyPayrollsAction,
  getAllPayrollsAction,
  getPayrollRulesAndSalariesAction,
} from "@/lib/actions/payroll";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Payroll & Salaries • BharatEdge HRMS",
  description:
    "Automated monthly payroll calculation, configurable TT/Target/PF rules, and itemized payslips",
};

export default async function HRMSPayrollPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const dashAccess = await hasDashboardAccess(user, "hrms_payroll");
  if (!dashAccess.allowed) {
    return (
      <DashboardAccessDenied
        title="Payroll & Disbursal Dashboard Restricted"
        routeBadge="/hrms/payroll"
      />
    );
  }

  const scope = await getScopeFilter(user, "hrms");
  const isHrAdmin = scope.isHrAdmin || scope.isSuperAdmin;

  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const [myRes, allRes, rulesRes] = await Promise.all([
    getMyPayrollsAction(),
    isHrAdmin
      ? getAllPayrollsAction({ month: currentMonth, year: currentYear })
      : Promise.resolve({ success: true, data: [] }),
    isHrAdmin
      ? getPayrollRulesAndSalariesAction()
      : Promise.resolve({ success: true, data: undefined }),
  ]);

  const initialMyRecords = myRes.success && myRes.data ? myRes.data : [];
  const initialAllRecords = allRes.success && allRes.data ? allRes.data : [];

  return (
    <PageTransition>
      <PayrollView
        initialMyRecords={initialMyRecords}
        initialAllRecords={initialAllRecords}
        initialConfig={rulesRes.success && rulesRes.data ? rulesRes.data.config : null}
        initialStaffSalaries={
          rulesRes.success && rulesRes.data ? rulesRes.data.staffSalaries : []
        }
        isHrAdmin={isHrAdmin}
        currentMonth={currentMonth}
        currentYear={currentYear}
      />
    </PageTransition>
  );
}
