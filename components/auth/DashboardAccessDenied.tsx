import Link from "next/link";
import { ShieldAlert, ArrowLeft } from "lucide-react";

interface DashboardAccessDeniedProps {
  title?: string;
  routeBadge?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
}

export function DashboardAccessDenied({
  title = "Dashboard Access Restricted",
  routeBadge,
  description = "You do not have permission to view this dashboard. Contact Super Admin if you need access granted via User-Wise Overrides.",
  backHref = "/portal",
  backLabel = "Return to Central Hub",
}: DashboardAccessDeniedProps) {
  return (
    <div className="min-h-[460px] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-3xl bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-white/90 dark:border-slate-800 shadow-[0_12px_36px_rgba(15,23,42,0.08)] p-8 text-center space-y-4">
        <div className="h-14 w-14 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/50 text-rose-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{title}</h2>
          {routeBadge && (
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full font-mono text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                {routeBadge}
              </span>
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {description}
          </p>
        </div>
        {backHref !== "" && (
          <Link
            href={backHref}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </Link>
        )}
      </div>
    </div>
  );
}
