"use client";

import React from "react";
import Link from "next/link";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import type { PermissionProduct } from "@/lib/auth/permission-defaults";
import type { DashboardKey } from "@/lib/auth/dashboard-registry";

interface PermissionGuardProps {
  product: PermissionProduct | string;
  moduleKey: string;
  dashboardKey?: DashboardKey;
  children: React.ReactNode;
}

export function PermissionGuard({
  product,
  moduleKey,
  dashboardKey,
  children,
}: PermissionGuardProps) {
  const { can, canViewDashboard, isLoading, permissions } = usePermissions();

  // Allow SSR/initial hydration to finish before gating unless permissions loaded
  if (isLoading && !permissions) {
    return <>{children}</>;
  }

  const allowed = dashboardKey
    ? canViewDashboard(dashboardKey)
    : can(product, moduleKey, "canView");

  if (!allowed) {
    return (
      <div className="min-h-[420px] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-white/75 dark:bg-slate-900/75 backdrop-blur-xl border border-white/90 dark:border-slate-800 shadow-[0_12px_36px_rgba(15,23,42,0.08)] p-8 text-center space-y-4">
          <div className="h-14 w-14 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Module Access Restricted
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Your account does not currently have view access to{" "}
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                {product}:{moduleKey}
              </span>
              . Contact Super Admin if you need access restored.
            </p>
          </div>
          <Link
            href="/portal"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Central Hub
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
