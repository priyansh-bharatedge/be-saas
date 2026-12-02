"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { ResolvedUserPermissions } from "@/lib/auth/permissions";

interface PermissionsContextValue {
  permissions: ResolvedUserPermissions | null;
  isLoading: boolean;
  refresh: () => Promise<void>;
}

const PermissionsContext = createContext<PermissionsContextValue | null>(null);

export function PermissionsProvider({
  initialPermissions,
  children,
}: {
  initialPermissions: ResolvedUserPermissions | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [permissions, setPermissions] = useState<ResolvedUserPermissions | null>(
    initialPermissions
  );
  const [isLoading, setIsLoading] = useState(!initialPermissions);

  useEffect(() => {
    setPermissions(initialPermissions);
    if (initialPermissions) setIsLoading(false);
  }, [initialPermissions]);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/my-permissions", {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success) {
        setPermissions(json);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Refresh live from DB on client navigation, window focus, tab visibility, or explicit save event
  useEffect(() => {
    refresh();
  }, [pathname, refresh]);

  useEffect(() => {
    const onFocus = () => {
      refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };
    const onCustomRefresh = () => {
      refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("be_permissions_updated", onCustomRefresh);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("be_permissions_updated", onCustomRefresh);
    };
  }, [refresh]);

  return (
    <PermissionsContext.Provider value={{ permissions, isLoading, refresh }}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissionsContext() {
  return useContext(PermissionsContext);
}
