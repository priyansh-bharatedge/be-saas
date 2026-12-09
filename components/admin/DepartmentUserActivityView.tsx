"use client";

import { SuperAdminDashboardData } from "@/lib/actions/super-admin";
import { OperationsActivityPanel } from "./OperationsActivityPanel";

interface DepartmentUserActivityViewProps {
  departmentActivity: SuperAdminDashboardData["departmentActivity"];
  operationActivity?: SuperAdminDashboardData["operationActivity"];
  currentRange: string;
}

export function DepartmentUserActivityView({
  departmentActivity: _departmentActivity,
  operationActivity: _operationActivity,
  currentRange: _currentRange,
}: DepartmentUserActivityViewProps) {
  return <OperationsActivityPanel />;
}
