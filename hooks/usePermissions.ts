"use client";

import { useState, useEffect, useCallback } from "react";
import type {
  PermissionAction,
  PermissionProduct,
} from "@/lib/auth/permission-defaults";
import type {
  ResolvedModulePermission,
  ResolvedUserPermissions,
} from "@/lib/auth/permissions";

export function usePermissions() {
  const [data, setData] = useState<ResolvedUserPermissions | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/my-permissions", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success) {
        setData(json);
      }
    } catch {
      // Silently ignore network interruptions during initial hydrate
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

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
      if (!mod) return true; // Avoid flashing disabled UI before initial load unless loaded
      return action === "canView" ? mod.canView : mod.canView && mod[action];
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
    refresh,
  };
}
