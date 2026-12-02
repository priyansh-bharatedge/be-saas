import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getDashboardDataAction } from "@/lib/actions/dashboard";
import CrmDashboardClient from "@/components/crm/dashboard/CrmDashboardClient";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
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
  }>;
}

export default async function CrmDashboardPage({ searchParams }: CrmDashboardPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const sp = await searchParams;
  const res = await getDashboardDataAction({
    range: (sp.range as ExecutiveDateRange) || "monthly",
    from: sp.from,
    to: sp.to,
    scopeMode: (sp.scopeMode as "auto" | "own" | "team" | "dept" | "all") || "auto",
    targetDepartment: sp.dept,
    targetTlId: sp.tlId,
    targetEmployeeId: sp.empId,
  });

  return (
    <PermissionGuard product="CRM" moduleKey="dashboard">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              CRM Department Telemetry
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Role- &amp; hierarchy-scoped analytics across Sales, Operations, Legal, Accounts, and Quality (IST).
            </p>
          </div>
          {user.systemRole === "SUPER_ADMIN" || user.systemRole === "ADMIN" ? (
            <Link href="/admin">
              <Button variant="outline" size="sm" className="h-8 text-xs rounded-full">
                Open Executive Command Center
              </Button>
            </Link>
          ) : null}
        </div>

        {res.success && res.data ? (
          <CrmDashboardClient initialData={res.data} />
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
