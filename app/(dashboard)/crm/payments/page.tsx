import { redirect } from "next/navigation";
import DepartmentHeader from "@/components/layout/DepartmentHeader";
import PageTransition from "@/components/animations/PageTransition";
import PaymentsView from "@/components/crm/PaymentsView";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";
import { getCurrentUser } from "@/lib/auth/session";
import { hasDashboardAccess } from "@/lib/auth/permissions";
import {
  getPaymentRecordsAction,
  getPaymentMasterDataAction,
} from "@/lib/actions/payments";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const dashAccess = await hasDashboardAccess(user, "accounts_payments");
  if (!dashAccess.allowed) {
    return (
      <DashboardAccessDenied
        title="Accounts & Payment Verification Restricted"
        routeBadge="/crm/payments"
      />
    );
  }

  const [paymentsRes, masterDataRes] = await Promise.all([
    getPaymentRecordsAction(),
    getPaymentMasterDataAction(),
  ]);

  const payments = paymentsRes.data?.payments || [];
  const isAccountsUser = paymentsRes.data?.isAccountsUser ?? false;
  const canSwitchBankEntity = paymentsRes.data?.canSwitchBankEntity ?? false;
  const canManageAll = paymentsRes.data?.canManageAll ?? false;
  const currentUserId = paymentsRes.data?.currentUserId || "";
  const masterData = masterDataRes.data || { clients: [], deals: [] };

  return (
    <PageTransition>
      <DepartmentHeader
        title="Payment Records & Accounts Verification"
        description="Dual entity bank segregation (BSPL / BSAPL), first vs remaining payment tracking, Cloudflare R2 screenshot storage, and accounts verification queue."
        departmentBadge="CRM FINANCIAL"
      />

      <PaymentsView
        initialPayments={payments}
        masterData={masterData}
        isAccountsUser={isAccountsUser}
        canSwitchBankEntity={canSwitchBankEntity}
        canManageAll={canManageAll}
        currentUserId={currentUserId}
      />
    </PageTransition>
  );
}
