"use client";

import { useState, useEffect, useCallback } from "react";
import { usePathname } from "next/navigation";
import type {
  PermissionAction,
  PermissionProduct,
} from "@/lib/auth/permission-defaults";
import type {
  ResolvedModulePermission,
  ResolvedUserPermissions,
} from "@/lib/auth/permissions";
import { getDashboardDefinition, type DashboardKey } from "@/lib/auth/dashboard-registry";
import { usePermissionsContext } from "@/components/providers/PermissionsProvider";

export function usePermissions() {
  const ctx = usePermissionsContext();
  const pathname = usePathname();
  const [localData, setLocalData] = useState<ResolvedUserPermissions | null>(null);
  const [localLoading, setLocalLoading] = useState(true);

  const localRefresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/my-permissions", {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success) {
        setLocalData(json);
      }
    } catch {
      // Silently ignore network interruptions during initial hydrate
    } finally {
      setLocalLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ctx) return;
    localRefresh();
  }, [ctx, pathname, localRefresh]);

  useEffect(() => {
    if (ctx) return;
    const onRefresh = () => {
      localRefresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") localRefresh();
    };
    window.addEventListener("focus", onRefresh);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("be_permissions_updated", onRefresh);
    return () => {
      window.removeEventListener("focus", onRefresh);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("be_permissions_updated", onRefresh);
    };
  }, [ctx, localRefresh]);

  const data = ctx ? ctx.permissions : localData;
  const isLoading = ctx ? ctx.isLoading : localLoading;
  const refresh = ctx ? ctx.refresh : localRefresh;

  const getModule = useCallback(
    (product: PermissionProduct | string, moduleKey: string): ResolvedModulePermission | null => {
      if (!data?.modules) return null;
      return data.modules[`${product.toUpperCase()}:${moduleKey}`] || null;
    },
    [data]
  );

  const can = useCallback(
    (
      product: PermissionProduct | string,
      moduleKey: string,
      action: PermissionAction
    ): boolean => {
      if (data?.isSuperAdmin) return true;
      const mod = getModule(product, moduleKey);
      if (!mod) {
        // Fail closed for write/destructive actions before permissions load
        return false;
      }
      return action === "canView"
        ? Boolean(mod.canView)
        : Boolean(mod.canView && mod[action]);
    },
    [data, getModule]
  );

  const canViewDashboard = useCallback(
    (dashboardKey: DashboardKey | string): boolean => {
      if (data?.isSuperAdmin) return true;
      const dashMod = getModule("DASHBOARDS", dashboardKey);
      if (!dashMod) return false;
      if (dashMod.source === "USER_OVERRIDE") {
        return Boolean(dashMod.canView);
      }
      const dashDef = getDashboardDefinition(dashboardKey);
      if (dashDef?.linkedModule) {
        const linked = getModule(
          dashDef.linkedModule.product,
          dashDef.linkedModule.moduleKey
        );
        if (linked && linked.source === "USER_OVERRIDE" && dashMod.source !== "ROLE_OVERRIDE") {
          return Boolean(linked.canView);
        }
      }
      return Boolean(dashMod.canView);
    },
    [data, getModule]
  );

  return {
    permissions: data,
    isLoading,
    isSuperAdmin: data?.isSuperAdmin ?? false,
    capabilities: data?.capabilities ?? {
      canAccessPermissionManager: false,
      canUseAiAgent: false,
      canAuditOrgChats: false,
      canViewEmployeePasswords: false,
    },
    getModule,
    can,
    canViewDashboard,
    refresh,
  };
}
