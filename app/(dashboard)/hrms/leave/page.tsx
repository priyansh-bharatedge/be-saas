import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getMyLeaveDataAction, getApprovalsQueueAction } from "@/lib/actions/leave";
import { canManageHrEmployeeFields } from "@/lib/auth/profile-policy";
import { db } from "@/lib/db";
import PageTransition from "@/components/animations/PageTransition";
import LeaveBalanceCards from "@/components/leave/LeaveBalanceCards";
import ApplyLeaveModal from "@/components/leave/ApplyLeaveModal";
import MyLeaveRequestsTable from "@/components/leave/MyLeaveRequestsTable";
import HrApprovalsSection from "@/components/hrms/HrApprovalsSection";
import { CalendarCheck } from "lucide-react";
import { PermissionGuard } from "@/components/auth/PermissionGuard";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Leave Management & Approvals • BharatEdge HRMS",
  description: "2-Tier leave approval workflow, dynamic balances, and employee time-off logging.",
};

export default async function HRMSLeavePage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const canApproveProfileUpdates = canManageHrEmployeeFields(user);

  // Fetch personal leave data
  const leaveDataRes = await getMyLeaveDataAction();
  const leaveData = leaveDataRes.success && leaveDataRes.data ? leaveDataRes.data : null;

  // Fetch approval queue (for TLs and HR Admins)
  const queueRes = await getApprovalsQueueAction();
  const queueData = queueRes.success && queueRes.data ? queueRes.data : null;

  const initialProfilePendingCount = canApproveProfileUpdates
    ? await (db as any).profileUpdateRequest?.count?.({ where: { status: "PENDING" } }).catch(() => 0) ?? 0
    : 0;

  const balances = leaveData?.balances || [];
  const personalRequests = leaveData?.requests || [];
  const employeeInfo = leaveData?.employeeInfo;

  const tlQueue = queueData?.tlQueue || [];
  const hrQueue = queueData?.hrQueue || [];
  const hasReviewDuties =
    (queueData?.isTL && tlQueue.length > 0) ||
    (queueData?.isHR && hrQueue.length > 0) ||
    canApproveProfileUpdates;

  return (
    <PermissionGuard product="HRMS" moduleKey="leaves">
    <PageTransition>
      <div className="space-y-6">
        {/* Header with Title & Apply Action */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Leave Management &amp; Approvals
              </h1>

            </div>

          </div>

          <div className="flex items-center gap-3">
            <ApplyLeaveModal
              balances={balances}
              paidLeaveAccrual={leaveData?.paidLeaveAccrual}
              shortLeaveMonthly={leaveData?.shortLeaveMonthly}
            />
          </div>
        </div>

        {/* 1. Leave Balance Cards (Strictly 2 Categories: Paid Leave & Short Leave) */}
        <LeaveBalanceCards
          balances={balances}
          paidLeaveAccrual={leaveData?.paidLeaveAccrual}
          shortLeaveMonthly={leaveData?.shortLeaveMonthly}
          shiftTelemetry={leaveData?.shiftTelemetry}
        />

        {/* 2. Review Queue Banner for Team Leaders & HR Admins */}
        {hasReviewDuties && (
          <HrApprovalsSection
            tlQueue={tlQueue}
            hrQueue={hrQueue}
            isHR={queueData?.isHR || false}
            isTL={queueData?.isTL || false}
            canApproveProfileUpdates={canApproveProfileUpdates}
            initialTab={resolvedSearchParams?.tab}
            initialProfilePendingCount={initialProfilePendingCount}
          />
        )}

        {/* 3. My Leave Applications Table (Light Glassmorphic Container) */}
        <div className="rounded-[36px] bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6 sm:p-8">
          <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-100/80">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-[#EBF3F6] border border-[#ACCAD5]/50 flex items-center justify-center text-[#588594]">
                <CalendarCheck className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">My Leave Applications</h3>
                <p className="text-xs text-slate-500">
                  Staff: {employeeInfo?.name} ({employeeInfo?.employeeId}) • TL: {employeeInfo?.teamLeaderName || "Direct / Executive"}
                </p>
              </div>
            </div>
          </div>

          <MyLeaveRequestsTable requests={personalRequests} />
        </div>
      </div>
    </PageTransition>
    </PermissionGuard>
  );
}
