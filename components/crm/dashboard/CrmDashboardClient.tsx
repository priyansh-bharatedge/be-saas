"use client";

import { useState, useTransition } from "react";
import {
  TrendingUp,
  Landmark,
  GitBranch,
  FileText,
  Award,
  Target,
  Filter,
  Users,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { DashboardData, SalesTargetFormData } from "@/lib/validations/dashboard";
import {
  getDashboardDataAction,
  upsertSalesTargetAction,
} from "@/lib/actions/dashboard";
import { ExecutiveDateRange } from "@/lib/dashboard/revenue";
import { ExecutiveDateFilterBar } from "@/components/admin/ExecutiveDateFilterBar";
import SalesDashboardView from "@/components/crm/dashboard/SalesDashboardView";
import AccountsDashboardView from "@/components/crm/dashboard/AccountsDashboardView";
import LegalDashboardView from "@/components/crm/dashboard/LegalDashboardView";
import OperationsDashboardView from "@/components/crm/dashboard/OperationsDashboardView";
import QualityDashboardView from "@/components/crm/dashboard/QualityDashboardView";
import SalesTargetModal from "@/components/crm/dashboard/SalesTargetModal";

interface CrmDashboardClientProps {
  initialData: DashboardData;
  viewAsUserId?: string;
  readOnly?: boolean;
}

type DashboardTab = "SALES" | "ACCOUNTS" | "OPERATIONS" | "LEGAL" | "QUALITY";

function deptToTab(dept?: string | null): DashboardTab {
  const lower = (dept || "").toLowerCase();
  if (lower.includes("account")) return "ACCOUNTS";
  if (
    lower.includes("operation") ||
    lower.includes("digital") ||
    lower.includes("marketing") ||
    lower.includes("certif") ||
    lower.includes("fund") ||
    lower.includes("incorporation") ||
    lower.includes("compliance")
  ) {
    return "OPERATIONS";
  }
  if (lower.includes("legal")) return "LEGAL";
  if (lower.includes("quality")) return "QUALITY";
  return "SALES";
}

export default function CrmDashboardClient({
  initialData,
  viewAsUserId,
  readOnly = false,
}: CrmDashboardClientProps) {
  const [data, setData] = useState<DashboardData>(initialData);
  const [isPending, startTransition] = useTransition();

  const [activeTab, setActiveTab] = useState<DashboardTab>(() =>
    deptToTab(
      initialData.scopeInfo?.selectedDepartment !== "ALL"
        ? initialData.scopeInfo?.selectedDepartment
        : initialData.userDepartment
    )
  );

  // Filter state
  const [rangeState, setRangeState] = useState<{
    range: string;
    from?: string;
    to?: string;
  }>({
    range: initialData.dateRange.range,
    from: initialData.dateRange.startDate,
    to: initialData.dateRange.endDate,
  });
  const [scopeMode, setScopeMode] = useState<"auto" | "own" | "team" | "dept" | "all">("auto");
  const [targetDepartment, setTargetDepartment] = useState<string>(
    initialData.scopeInfo.selectedDepartment || "ALL"
  );
  const [targetTlId, setTargetTlId] = useState<string>(
    initialData.scopeInfo.selectedTlId || "ALL"
  );
  const [targetEmployeeId, setTargetEmployeeId] = useState<string>(
    initialData.scopeInfo.selectedEmployeeId || "ALL"
  );

  const [isTargetModalOpen, setIsTargetModalOpen] = useState(false);
  const [isSubmittingTarget, setIsSubmittingTarget] = useState(false);

  const runFetch = (overrides: {
    range?: string;
    from?: string;
    to?: string;
    scopeMode?: "auto" | "own" | "team" | "dept" | "all";
    targetDepartment?: string;
    targetTlId?: string;
    targetEmployeeId?: string;
  } = {}) => {
    const nextRange = overrides.range ?? rangeState.range;
    const nextFrom = overrides.from ?? rangeState.from;
    const nextTo = overrides.to ?? rangeState.to;
    const nextScope = overrides.scopeMode ?? scopeMode;
    const nextDept = overrides.targetDepartment ?? targetDepartment;
    const nextTl = overrides.targetTlId ?? targetTlId;
    const nextEmp = overrides.targetEmployeeId ?? targetEmployeeId;

    setRangeState({ range: nextRange, from: nextFrom, to: nextTo });
    setScopeMode(nextScope);
    setTargetDepartment(nextDept);
    setTargetTlId(nextTl);
    setTargetEmployeeId(nextEmp);

    startTransition(async () => {
      const res = await getDashboardDataAction({
        range: nextRange as ExecutiveDateRange,
        from: nextRange === "custom" ? nextFrom : undefined,
        to: nextRange === "custom" ? nextTo : undefined,
        scopeMode: nextScope,
        targetDepartment: nextDept,
        targetTlId: nextTl,
        targetEmployeeId: nextEmp,
        viewAsUserId,
      });
      if (res.success && res.data) {
        setData(res.data);
      } else {
        toast.error(res.error || "Failed to refresh dashboard metrics.");
      }
    });
  };

  const handleTargetSubmit = async (formData: SalesTargetFormData) => {
    setIsSubmittingTarget(true);
    try {
      const res = await upsertSalesTargetAction(formData);
      if (res.success) {
        toast.success("Sales target assigned successfully!");
        setIsTargetModalOpen(false);
        runFetch();
      } else {
        toast.error(res.error || "Failed to assign sales target.");
      }
    } catch (err: any) {
      toast.error(err.message || "An unexpected error occurred.");
    } finally {
      setIsSubmittingTarget(false);
    }
  };

  const { scopeInfo } = data;
  const userDeptLower = (data.userDepartment || "").toLowerCase();
  const canSwitchDepartments = scopeInfo.canSwitchDepartment;

  return (
    <div className="space-y-5">
      {/* 1. SHARED IST DATE RANGE TOOLBAR */}
      <ExecutiveDateFilterBar
        currentRange={data.dateRange.range}
        startDate={data.dateRange.startDate}
        endDate={data.dateRange.endDate}
        label={data.dateRange.label}
        isLoading={isPending}
        onFilterChange={({ range, from, to }) => runFetch({ range, from, to })}
        onRefresh={() => runFetch()}
      />

      {/* 2. HIERARCHY SCOPE & DEPARTMENT SWITCHER BAR */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white/75 dark:bg-slate-900/75 backdrop-blur-xl p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
        {/* Department Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
          {(canSwitchDepartments || userDeptLower.includes("sales")) && (
            <button
              type="button"
              onClick={() => setActiveTab("SALES")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${activeTab === "SALES"
                ? "bg-slate-900 text-white shadow-2xs dark:bg-white dark:text-slate-900"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
            >
              <TrendingUp className="h-3.5 w-3.5 text-[#F0944D]" />
              Sales &amp; Targets
            </button>
          )}

          {(canSwitchDepartments ||
            userDeptLower.includes("operation") ||
            userDeptLower.includes("digital") ||
            userDeptLower.includes("marketing") ||
            userDeptLower.includes("certif") ||
            userDeptLower.includes("fund") ||
            userDeptLower.includes("incorporation") ||
            userDeptLower.includes("compliance")) && (
              <button
                type="button"
                onClick={() => setActiveTab("OPERATIONS")}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${activeTab === "OPERATIONS"
                  ? "bg-slate-900 text-white shadow-2xs dark:bg-white dark:text-slate-900"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
              >
                <GitBranch className="h-3.5 w-3.5 text-[#ACCAD5]" />
                Operations &amp; Delivery
              </button>
            )}

          {(canSwitchDepartments || userDeptLower.includes("legal")) && (
            <button
              type="button"
              onClick={() => setActiveTab("LEGAL")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${activeTab === "LEGAL"
                ? "bg-slate-900 text-white shadow-2xs dark:bg-white dark:text-slate-900"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
            >
              <FileText className="h-3.5 w-3.5 text-sky-400" />
              Legal Handover
            </button>
          )}

          {(canSwitchDepartments || userDeptLower.includes("account")) && (
            <button
              type="button"
              onClick={() => setActiveTab("ACCOUNTS")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${activeTab === "ACCOUNTS"
                ? "bg-slate-900 text-white shadow-2xs dark:bg-white dark:text-slate-900"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
            >
              <Landmark className="h-3.5 w-3.5 text-emerald-400" />
              Accounts &amp; Cashflow
            </button>
          )}

          {(canSwitchDepartments || userDeptLower.includes("quality")) && (
            <button
              type="button"
              onClick={() => setActiveTab("QUALITY")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${activeTab === "QUALITY"
                ? "bg-slate-900 text-white shadow-2xs dark:bg-white dark:text-slate-900"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
            >
              <Award className="h-3.5 w-3.5 text-purple-400" />
              Quality Audits
            </button>
          )}
        </div>

        {/* Hierarchy Scope Selectors (Role-Gated) */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="h-8 px-2.5 text-[11px] font-semibold bg-[#ACCAD5]/15 border-[#ACCAD5]/40 text-slate-700 dark:text-slate-200 gap-1.5"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#F0944D]" />
            <span>{scopeInfo.activeScopeLabel}</span>
          </Badge>

          {scopeInfo.canSwitchDepartment && (
            <div className="flex items-center gap-1.5 bg-slate-100/80 dark:bg-slate-800/80 px-2.5 h-8 rounded-xl border border-slate-200/70 dark:border-slate-700">
              <Filter className="h-3 w-3 text-slate-500" />
              <select
                value={targetDepartment}
                onChange={(e) => {
                  const dept = e.target.value;
                  if (dept !== "ALL") {
                    setActiveTab(deptToTab(dept));
                  }
                  runFetch({
                    scopeMode: "auto",
                    targetDepartment: dept,
                    targetTlId: "ALL",
                    targetEmployeeId: "ALL",
                  });
                }}
                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-hidden cursor-pointer"
              >
                <option value="ALL">All Departments</option>
                {scopeInfo.availableDepartments
                  .filter((d) => d !== "ALL")
                  .map((dept) => (
                    <option key={dept} value={dept}>
                      {dept} Dept
                    </option>
                  ))}
              </select>
            </div>
          )}

          {scopeInfo.canSwitchScope && (
            <div className="flex items-center bg-slate-100/80 dark:bg-slate-800/80 p-0.5 rounded-xl border border-slate-200/70 dark:border-slate-700">
              <button
                type="button"
                onClick={() =>
                  runFetch({
                    scopeMode: "auto",
                    targetTlId: "ALL",
                    targetEmployeeId: "ALL",
                  })
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-all ${scopeMode !== "own" && targetEmployeeId === "ALL" && targetTlId === "ALL"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                  : "text-slate-600 dark:text-slate-400"
                  }`}
              >
                {data.userSystemRole === "TEAM_LEADER"
                  ? "All My Team"
                  : data.userSystemRole === "HOD"
                    ? "Entire Dept"
                    : "All Scoped"}
              </button>
              <button
                type="button"
                onClick={() =>
                  runFetch({
                    scopeMode: "own",
                    targetTlId: "ALL",
                    targetEmployeeId: "ALL",
                  })
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-all ${scopeMode === "own"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                  : "text-slate-600 dark:text-slate-400"
                  }`}
              >
                My Own Data Only
              </button>
            </div>
          )}

          {scopeInfo.canSelectTl && scopeInfo.availableTls.length > 0 && (
            <div className="flex items-center gap-1.5 bg-slate-100/80 dark:bg-slate-800/80 px-2.5 h-8 rounded-xl border border-slate-200/70 dark:border-slate-700">
              <Users className="h-3 w-3 text-[#588594]" />
              <select
                value={targetTlId}
                onChange={(e) =>
                  runFetch({
                    scopeMode: "auto",
                    targetTlId: e.target.value,
                    targetEmployeeId: "ALL",
                  })
                }
                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-hidden cursor-pointer max-w-[160px]"
              >
                <option value="ALL">All Team Leaders</option>
                {scopeInfo.availableTls.map((tl) => (
                  <option key={tl.id} value={tl.id}>
                    TL: {tl.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {scopeInfo.canSelectEmployee && scopeInfo.availableEmployees.length > 1 && (
            <div className="flex items-center gap-1.5 bg-slate-100/80 dark:bg-slate-800/80 px-2.5 h-8 rounded-xl border border-slate-200/70 dark:border-slate-700">
              <UserCheck className="h-3 w-3 text-[#F0944D]" />
              <select
                value={targetEmployeeId}
                onChange={(e) =>
                  runFetch({
                    scopeMode: "auto",
                    targetEmployeeId: e.target.value,
                  })
                }
                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-hidden cursor-pointer max-w-[170px]"
              >
                <option value="ALL">All Employees ({scopeInfo.availableEmployees.length})</option>
                {scopeInfo.availableEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!readOnly && (data.isSalesHod || data.isSuperAdmin) && activeTab === "SALES" && (
            <Button
              size="sm"
              onClick={() => setIsTargetModalOpen(true)}
              className="h-8 text-xs font-semibold bg-[#F0944D] hover:bg-[#d87c35] text-white shadow-xs gap-1.5 cursor-pointer"
            >
              <Target className="h-3.5 w-3.5" />
              Set Targets
            </Button>
          )}
        </div>
      </div>

      {/* 3. ACTIVE DEPARTMENT TELEMETRY PANEL */}
      <div>
        {activeTab === "SALES" && (
          <SalesDashboardView
            isSalesHod={data.isSalesHod}
            isSalesTl={data.isSalesTl}
            isSalesTm={data.isSalesTm}
            isSuperAdmin={data.isSuperAdmin}
            selectedMonth={data.selectedMonth}
            selectedYear={data.selectedYear}
            dateRangeLabel={data.dateRange.label}
            viewAsUserId={viewAsUserId}
            dateFrom={data.dateRange.startDate}
            dateTo={data.dateRange.endDate}
            scopeMode={scopeInfo.mode}
            scopedSummary={data.salesData.scopedSummary}
            topServices={data.salesData.topServices}
            pipeline={data.salesData.pipeline}
            personalMetrics={data.salesData.personalMetrics}
            teamPerformance={data.salesData.teamPerformance}
            orgPerformance={data.salesData.orgPerformance}
            onOpenTargetModal={readOnly ? undefined : () => setIsTargetModalOpen(true)}
          />
        )}

        {activeTab === "ACCOUNTS" && (
          <AccountsDashboardView metrics={data.accountsData} />
        )}

        {activeTab === "OPERATIONS" && (
          <OperationsDashboardView
            metrics={data.operationsData}
            showMemberBreakdown={scopeInfo.canSwitchScope}
          />
        )}

        {activeTab === "LEGAL" && (
          <LegalDashboardView metrics={data.legalData} />
        )}

        {activeTab === "QUALITY" && (
          <QualityDashboardView metrics={data.qualityData} />
        )}
      </div>

      {/* 4. SALES TARGET MODAL */}
      {!readOnly && (
        <SalesTargetModal
          open={isTargetModalOpen}
          onOpenChange={setIsTargetModalOpen}
          bdmsList={data.salesData.activeBdmsList}
          defaultMonth={data.selectedMonth}
          defaultYear={data.selectedYear}
          onSubmit={handleTargetSubmit}
          isSubmitting={isSubmittingTarget}
        />
      )}
    </div>
  );
}
