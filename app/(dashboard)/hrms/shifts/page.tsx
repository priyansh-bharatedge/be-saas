import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getShiftsWorkspaceAction } from "@/lib/actions/shifts";
import PageTransition from "@/components/animations/PageTransition";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import ShiftsManagementView from "@/components/hrms/ShiftsManagementView";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Shifts & IST Attendance Rules • BharatEdge HRMS",
  description:
    "Configure IST shifts, employee shift rosters, reporting flexibility windows, and monthly attendance quotas.",
};

export default async function HRMSShiftsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const workspaceRes = await getShiftsWorkspaceAction();
  const workspaceData =
    workspaceRes.success && workspaceRes.data
      ? workspaceRes.data
      : {
          canManageShifts: false,
          shifts: [],
          employees: [],
          myActiveShift: null,
          monthlyPools: {
            lateMarksUsed: 0,
            lateMarksMax: 3,
            shortLeavesUsed: 0,
            shortLeavesMax: 2,
            halfDaysThisMonth: 0,
            paidLeaveRemaining: 0,
          },
        };

  return (
    <PermissionGuard product="HRMS" moduleKey="shifts">
      <PageTransition>
        <ShiftsManagementView initialData={workspaceData} />
      </PageTransition>
    </PermissionGuard>
  );
}
