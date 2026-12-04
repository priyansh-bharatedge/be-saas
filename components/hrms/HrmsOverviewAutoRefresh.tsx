"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ATTENDANCE_STATUS_UPDATED_EVENT } from "@/lib/hrms/portal-activity";

/**
 * Keeps /hrms Overview KPI cards and recent punches live via 30s polling and instant event sync.
 */
export default function HrmsOverviewAutoRefresh() {
  const router = useRouter();

  useEffect(() => {
    const refresh = () => {
      router.refresh();
    };

    window.addEventListener(ATTENDANCE_STATUS_UPDATED_EVENT, refresh);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    }, 30_000);

    return () => {
      window.removeEventListener(ATTENDANCE_STATUS_UPDATED_EVENT, refresh);
      clearInterval(interval);
    };
  }, [router]);

  return null;
}
