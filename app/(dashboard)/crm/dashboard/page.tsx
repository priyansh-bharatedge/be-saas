import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getDashboardDataAction } from "@/lib/actions/dashboard";
import { getScopedDispositionSummaryAction } from "@/lib/actions/sales-reports";
import { getTodayAttendanceAction } from "@/lib/actions/attendance";
import {
  resolveAuthorizedViewAsUser,
  ViewAsAuthorizationError,
} from "@/lib/auth/view-as";
import CrmDashboardClient from "@/components/crm/dashboard/CrmDashboardClient";
import ClockWidget from "@/components/attendance/ClockWidget";
import ViewAsOversightBanner from "@/components/layout/ViewAsOversightBanner";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";
import { hasDashboardAccess } from "@/lib/auth/permissions";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import { ExecutiveDateRange } from "@/lib/dashboard/revenue";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

interface CrmDashboardPageProps {
  searchParams: Promise<{
    range?: string;
    from?: string;
    to?: string;
    scopeMode?: string;
    dept?: string;
    tlId?: string;
    empId?: string;
    viewAsUserId?: string;
  }>;
}

export default async function CrmDashboardPage({ searchParams }: CrmDashboardPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  if (!isSuperAdminUser(user)) {
    const execDashAccess = await hasDashboardAccess(user, "super_admin_command");
    if (execDashAccess.allowed) {
      redirect("/admin");
    }
  }

  const crmDashAccess = await hasDashboardAccess(user, "crm_department");

  if (!crmDashAccess.allowed) {
    return (
      <DashboardAccessDenied
        title="CRM Department Dashboard Restricted"
        routeBadge="/crm/dashboard"
      />
    );
  }

  const sp = await searchParams;

  let viewAsContext;
  try {
    viewAsContext = await resolveAuthorizedViewAsUser(user, sp.viewAsUserId);
  } catch (err) {
    const message =
      err instanceof ViewAsAuthorizationError
        ? err.message
        : "Forbidden: You are not authorized to inspect this employee's dashboard.";
    return (
      <div className="p-8 rounded-2xl bg-white/80 dark:bg-slate-900/70 border border-rose-200 dark:border-rose-900/40 text-center space-y-3">
        <p className="text-sm font-bold text-rose-700 dark:text-rose-400">
          Inspection Access Denied
        </p>
        <p className="text-xs text-slate-500">{message}</p>
        <Link href="/admin">
          <Button variant="outline" size="sm" className="h-8 text-xs rounded-full mt-2">
            Back to Super Admin Command Center
          </Button>
        </Link>
      </div>
    );
  }

  const isInspecting = viewAsContext.isInspecting;
  const inspectedEmployee = viewAsContext.inspectedEmployee;

  const [res, viewedAttendanceRes, dispSummary] = await Promise.all([
    getDashboardDataAction({
      range: (sp.range as ExecutiveDateRange) || "monthly",
      from: sp.from,
      to: sp.to,
      scopeMode: (sp.scopeMode as "auto" | "own" | "team" | "dept" | "all") || "auto",
      targetDepartment: sp.dept,
      targetTlId: sp.tlId,
      targetEmployeeId: sp.empId,
      viewAsUserId: sp.viewAsUserId,
    }),
    isInspecting && inspectedEmployee
      ? getTodayAttendanceAction(inspectedEmployee.id)
      : Promise.resolve(null),
    getScopedDispositionSummaryAction(
      isInspecting && inspectedEmployee
        ? {
            id: inspectedEmployee.id,
            role: user.role,
            systemRole: user.systemRole,
            department: user.department,
            jobTitle: user.jobTitle,
          }
        : user
    ),
  ]);

  const viewedAttendance =
    viewedAttendanceRes && viewedAttendanceRes.success && viewedAttendanceRes.data
      ? viewedAttendanceRes.data
      : null;

  return (
    <PermissionGuard product="CRM" moduleKey="dashboard" dashboardKey="crm_department">
      <div className="space-y-6">
        {isInspecting && inspectedEmployee && (
          <ViewAsOversightBanner
            inspectedEmployee={inspectedEmployee}
            currentSurface="CRM"
          />
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {isInspecting && inspectedEmployee
                ? `${inspectedEmployee.name} — Dashboard Overview`
                : "CRM Department Telemetry"}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Role- &amp; hierarchy-scoped analytics across Sales, Operations, Legal, Accounts, and Quality (IST).
            </p>
          </div>
        </div>

        {res.success && res.data ? (
          <>
            <CrmDashboardClient
              initialData={res.data}
              viewAsUserId={inspectedEmployee?.id}
              readOnly={isInspecting}
            />
            {dispSummary.dispositions.length > 0 && (
              <div className="rounded-2xl bg-white/80 dark:bg-slate-900/75 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Call Dispositions Summary (This Month)
                  </h2>
                  <span className="text-xs font-bold text-[#C66318] dark:text-[#F0944D]">
                    Total: {dispSummary.totalCalls.toLocaleString("en-IN")} calls
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {dispSummary.dispositions.slice(0, 12).map((d) => (
                    <span
                      key={d.name}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#EBF3F6] dark:bg-slate-800 text-[#274854] dark:text-slate-200 border border-[#ACCAD5]/50 dark:border-slate-700"
                    >
                      <span>{d.name}</span>
                      <span className="px-1.5 rounded-full bg-white dark:bg-slate-900 text-[#C66318] dark:text-[#F0944D] font-bold text-[11px]">
                        {d.count.toLocaleString("en-IN")}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {isInspecting && inspectedEmployee && (
              <div className="space-y-2 pt-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Employee Time &amp; Attendance Snapshot (Read-Only)
                </h2>
                <ClockWidget
                  initialData={viewedAttendance}
                  employeeId={inspectedEmployee.id}
                  readOnly
                />
              </div>
            )}
          </>
        ) : (
          <div className="p-8 rounded-2xl bg-white/80 dark:bg-slate-900/70 border border-rose-200 dark:border-rose-900/40 text-center space-y-2">
            <p className="text-sm font-bold text-rose-700 dark:text-rose-400">
              Unable to load CRM Dashboard
            </p>
            <p className="text-xs text-slate-500">{res.error || "Access restricted or temporary error."}</p>
          </div>
        )}
      </div>
    </PermissionGuard>
  );
}
