"use client";

import { useState } from "react";
import {
  Activity,
  Layers,
  Clock,
  CheckCircle2,
  AlertTriangle,
  FolderOpen,
  Filter,
  UserCheck,
  TrendingUp,
  Building2,
  Calendar,
  FileText,
  Search,
  IndianRupee,
  ChevronRight,
  ShieldAlert,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import { SuperAdminDashboardData } from "@/lib/actions/super-admin";
import { cn } from "@/lib/utils";
import { formatINR, formatCompactINR } from "./RevenueFinanceView";

interface DepartmentUserActivityViewProps {
  departmentActivity: SuperAdminDashboardData["departmentActivity"];
  operationActivity?: SuperAdminDashboardData["operationActivity"];
  currentRange: string;
}

const WINGS = [
  "All Wings",
  "Funding",
  "Compliance",
  "Incorporation",
  "Certificate",
  "Digital Marketing",
];

const STAGE_LABELS: Record<string, string> = {
  DOC_COLLECTION: "Doc Collection",
  DRAFTING: "Drafting",
  FILING: "Filing",
  GOVT_PROCESSING: "Govt Processing",
  QUALITY_REVIEW: "Quality Review",
  COMPLETED: "Completed",
};

const BUCKET_LABELS: Record<string, string> = {
  "0_3": "0–3 Days",
  "4_7": "4–7 Days",
  "8_15": "8–15 Days",
  "15_PLUS": "15+ Days",
};

export function DepartmentUserActivityView({
  departmentActivity,
  operationActivity,
  currentRange,
}: DepartmentUserActivityViewProps) {
  const [selectedWing, setSelectedWing] = useState("All Wings");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [activeTab, setActiveTab] = useState<"operations" | "throughput">("operations");

  // Fallback defaults if operationActivity is undefined
  const ops = operationActivity || {
    selectedWing: "All Wings",
    wings: WINGS,
    summaryCounters: {
      totalActiveCases: 0,
      totalPendingCases: 0,
      totalTlCount: 0,
      totalTmCount: 0,
      allWingsActiveCount: 0,
      allWingsPendingCount: 0,
    },
    stageWiseCounts: [
      { stage: "DOC_COLLECTION", count: 0, color: "bg-blue-500" },
      { stage: "DRAFTING", count: 0, color: "bg-indigo-500" },
      { stage: "FILING", count: 0, color: "bg-amber-500" },
      { stage: "GOVT_PROCESSING", count: 0, color: "bg-purple-500" },
      { stage: "QUALITY_REVIEW", count: 0, color: "bg-teal-500" },
      { stage: "COMPLETED", count: 0, color: "bg-emerald-500" },
    ],
    ageingBuckets: [
      { bucket: "0_3", count: 0, color: "text-emerald-600 bg-emerald-50 border-emerald-200" },
      { bucket: "4_7", count: 0, color: "text-blue-600 bg-blue-50 border-blue-200" },
      { bucket: "8_15", count: 0, color: "text-amber-600 bg-amber-50 border-amber-200" },
      { bucket: "15_PLUS", count: 0, color: "text-rose-600 bg-rose-50 border-rose-200" },
    ],
    pendingCasesByEmployee: [],
    tmAgeingMatrix: [],
    pendingCasesByTlAndScheme: [],
    allOverPendingSchemeWise: [],
    monthlyTrend: [],
    currentMonthBookings: [],
  };

  // Filter pending cases by employee based on wing and search
  const filteredEmployees = ops.pendingCasesByEmployee.filter((emp) => {
    const matchesWing =
      selectedWing === "All Wings" ||
      emp.wing.toLowerCase().includes(selectedWing.toLowerCase());
    const matchesSearch =
      !employeeSearch ||
      emp.name.toLowerCase().includes(employeeSearch.toLowerCase()) ||
      emp.designation.toLowerCase().includes(employeeSearch.toLowerCase());
    return matchesWing && matchesSearch;
  });

  // Filter TM ageing matrix based on wing
  const filteredTmAgeing = ops.tmAgeingMatrix.filter((tm) => {
    return (
      selectedWing === "All Wings" ||
      tm.wing.toLowerCase().includes(selectedWing.toLowerCase())
    );
  });

  // Filter TL & Scheme pending cases
  const filteredTlScheme = ops.pendingCasesByTlAndScheme.filter((item) => {
    return (
      selectedWing === "All Wings" ||
      item.wing.toLowerCase().includes(selectedWing.toLowerCase())
    );
  });

  // Filter all-over scheme-wise
  const filteredSchemeWise = ops.allOverPendingSchemeWise.filter((item) => {
    return (
      selectedWing === "All Wings" ||
      item.wing.toLowerCase().includes(selectedWing.toLowerCase())
    );
  });

  // Recalculate summary counters for the selected wing
  const activeCasesFiltered =
    selectedWing === "All Wings"
      ? ops.summaryCounters.totalActiveCases
      : filteredEmployees.reduce((acc, curr) => acc + curr.activeCases, 0);

  const pendingCasesFiltered =
    selectedWing === "All Wings"
      ? ops.summaryCounters.totalPendingCases
      : filteredEmployees.reduce((acc, curr) => acc + curr.pendingCases, 0);

  return (
    <div className="space-y-6">
      {/* =========================================================================
          TOP TEAM TYPE / WING FILTER PILLS (All Wings, Funding, Compliance, etc.)
         ========================================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)]">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider mr-1 shrink-0 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#E86C2C]" />
            Wing:
          </span>
          {WINGS.map((wing) => {
            const isSelected = selectedWing === wing;
            return (
              <button
                key={wing}
                onClick={() => setSelectedWing(wing)}
                className={cn(
                  "px-3.5 py-1.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap shrink-0 shadow-xs",
                  isSelected
                    ? "bg-[#18181B] text-white shadow-md shadow-slate-900/20 scale-[1.02]"
                    : "bg-white/80 hover:bg-slate-100 text-slate-700 border border-slate-200/80"
                )}
              >
                {wing}
              </button>
            );
          })}
        </div>

        {/* View Switcher: Operations Telemetry vs Department Units */}
        <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200/80 shrink-0">
          <button
            onClick={() => setActiveTab("operations")}
            className={cn(
              "px-3 py-1 rounded-xl text-xs font-bold transition-all",
              activeTab === "operations"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-900"
            )}
          >
            Operation Activity
          </button>
          <button
            onClick={() => setActiveTab("throughput")}
            className={cn(
              "px-3 py-1 rounded-xl text-xs font-bold transition-all",
              activeTab === "throughput"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-900"
            )}
          >
            Unit Throughput (8)
          </button>
        </div>
      </div>

      {activeTab === "operations" ? (
        <>
          {/* =========================================================================
              1. TOP SUMMARY COUNTERS (Filtered by selected wing)
             ========================================================================= */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Counter 1: Total Active Cases */}
            <div className="relative overflow-hidden rounded-3xl bg-white/70 backdrop-blur-xl p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] border border-blue-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Total Active Cases
                </span>
                <div className="h-8 w-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                  <FolderOpen className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="text-3xl font-black tracking-tight tabular-nums text-slate-900">
                  {activeCasesFiltered}
                </div>
                <div className="text-[10px] text-blue-600 font-bold uppercase tracking-wider mt-1">
                  In-Flight Operations • {selectedWing}
                </div>
              </div>
            </div>

            {/* Counter 2: Total Pending Cases */}
            <div className="relative overflow-hidden rounded-3xl bg-white/70 backdrop-blur-xl p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] border border-amber-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Total Pending Cases
                </span>
                <div className="h-8 w-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                  <Clock className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="text-3xl font-black tracking-tight tabular-nums text-amber-600">
                  {pendingCasesFiltered}
                </div>
                <div className="text-[10px] text-amber-600 font-bold uppercase tracking-wider mt-1">
                  Awaiting Action / Docs / Govt Clearances
                </div>
              </div>
            </div>

            {/* Counter 3: Team Leaders Active */}
            <div className="relative overflow-hidden rounded-3xl bg-white/70 backdrop-blur-xl p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] border border-purple-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Operational Team Leads
                </span>
                <div className="h-8 w-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center">
                  <UserCheck className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="text-3xl font-black tracking-tight tabular-nums text-purple-900">
                  {ops.summaryCounters.totalTlCount}
                </div>
                <div className="text-[10px] text-purple-600 font-bold uppercase tracking-wider mt-1">
                  Leading Workflows & QA Audit
                </div>
              </div>
            </div>

            {/* Counter 4: Team Members Online */}
            <div className="relative overflow-hidden rounded-3xl bg-white/70 backdrop-blur-xl p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] border border-emerald-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Operations Staff (TMs)
                </span>
                <div className="h-8 w-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className="text-3xl font-black tracking-tight tabular-nums text-emerald-700">
                  {ops.summaryCounters.totalTmCount}
                </div>
                <div className="text-[10px] text-emerald-600 font-bold uppercase tracking-wider mt-1">
                  Active Execution Workforce
                </div>
              </div>
            </div>
          </div>

          {/* =========================================================================
              2. STAGE-WISE RECORD COUNTS & FILE AGEING BUCKETS
             ========================================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Stage-Wise Record Counts (7 cols) */}
            <div className="lg:col-span-7 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#E86C2C]" />
                    Stage-Wise Case Record Counts
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Distribution of active operations across sequential delivery stages
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-400">
                  {ops.stageWiseCounts.reduce((a, b) => a + b.count, 0)} Total Cases
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {ops.stageWiseCounts.map((stage) => {
                  const total = ops.stageWiseCounts.reduce((a, b) => a + b.count, 0) || 1;
                  const pct = Math.round((stage.count / total) * 100);
                  const displayLabel = STAGE_LABELS[stage.stage] || stage.stage;

                  return (
                    <div
                      key={stage.stage}
                      className="p-3.5 rounded-2xl bg-white/80 border border-slate-200/80 shadow-xs flex flex-col justify-between"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold text-slate-700 truncate">
                          {displayLabel}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">
                          {pct}%
                        </span>
                      </div>
                      <div className="text-2xl font-black text-slate-900 tabular-nums">
                        {stage.count}
                      </div>
                      <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${Math.max(pct, 5)}%` }}
                          className={cn("h-full rounded-full transition-all duration-500", stage.color)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: File Ageing Record Counts (5 cols) */}
            <div className="lg:col-span-5 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-500" />
                    File Ageing Backlog Counts
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Elapsed days from client onboarding to current in-flight stage
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-400">
                  {ops.ageingBuckets.reduce((a, b) => a + b.count, 0)} Pending
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {ops.ageingBuckets.map((bucket) => {
                  const displayLabel = BUCKET_LABELS[bucket.bucket] || bucket.bucket;
                  return (
                    <div
                      key={bucket.bucket}
                      className={cn(
                        "p-3.5 rounded-2xl border shadow-xs flex flex-col justify-between",
                        bucket.color
                      )}
                    >
                      <span className="text-xs font-bold uppercase tracking-wider">
                        {displayLabel}
                      </span>
                      <div className="text-2xl font-black tabular-nums mt-1">
                        {bucket.count}
                      </div>
                      <span className="text-[10px] font-semibold mt-1">
                        {bucket.bucket === "15_PLUS" ? "High SLA Risk" : "In Cycle"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* =========================================================================
              3. PENDING CASES BY EMPLOYEE & TM-WISE AGEING MATRIX
             ========================================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Table 1: Pending Cases by Employee (7 cols) */}
            <div className="lg:col-span-7 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-emerald-600" />
                    Pending Cases by Employee
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ranked caseload per operational executive and department wing
                  </p>
                </div>
                <div className="relative w-full sm:w-48">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={employeeSearch}
                    onChange={(e) => setEmployeeSearch(e.target.value)}
                    placeholder="Search staff..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200/80 bg-white/80 text-xs focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
              </div>

              {filteredEmployees.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No active operations staff found matching this wing.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-white/90 backdrop-blur-md z-10">
                      <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200/60 pb-2">
                        <th className="pb-2 font-bold">Staff Member</th>
                        <th className="pb-2 font-bold">Designation</th>
                        <th className="pb-2 font-bold text-center">Active</th>
                        <th className="pb-2 font-bold text-center">Pending</th>
                        <th className="pb-2 font-bold text-right">Wing</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredEmployees.map((emp) => (
                        <tr key={emp.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5">
                            <div className="font-bold text-slate-900">{emp.name}</div>
                            <div className="text-[10px] text-slate-400">{emp.wing}</div>
                          </td>
                          <td className="py-2.5 text-slate-700 font-medium">
                            {emp.designation}
                          </td>
                          <td className="py-2.5 text-center">
                            <span className="px-2 py-0.5 rounded-md font-bold bg-blue-50 text-blue-700">
                              {emp.activeCases}
                            </span>
                          </td>
                          <td className="py-2.5 text-center">
                            <span className="px-2 py-0.5 rounded-md font-bold bg-amber-50 text-amber-700">
                              {emp.pendingCases}
                            </span>
                          </td>
                          <td className="py-2.5 text-right font-medium text-slate-600">
                            {emp.wing}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Table 2: Ageing Counts — TM-Wise (5 cols) */}
            <div className="lg:col-span-5 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-purple-600" />
                  Ageing Counts — TM-Wise Matrix
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Backlog cross-tabulation across delivery ageing buckets
                </p>
              </div>

              {filteredTmAgeing.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No ageing matrix data recorded for this wing.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-white/90 backdrop-blur-md z-10">
                      <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200/60 pb-2">
                        <th className="pb-2 font-bold">Member</th>
                        <th className="pb-2 font-bold text-center text-emerald-600">0–3d</th>
                        <th className="pb-2 font-bold text-center text-blue-600">4–7d</th>
                        <th className="pb-2 font-bold text-center text-amber-600">8–15d</th>
                        <th className="pb-2 font-bold text-center text-rose-600">15+d</th>
                        <th className="pb-2 font-bold text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTmAgeing.map((tm) => (
                        <tr key={tm.tmId} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 font-bold text-slate-900 truncate max-w-[120px]">
                            {tm.name}
                          </td>
                          <td className="py-2.5 text-center font-bold text-slate-700">
                            {tm.bucket0to3}
                          </td>
                          <td className="py-2.5 text-center font-bold text-slate-700">
                            {tm.bucket4to7}
                          </td>
                          <td className="py-2.5 text-center font-bold text-amber-600">
                            {tm.bucket8to15}
                          </td>
                          <td className="py-2.5 text-center font-black text-rose-600">
                            {tm.bucket15Plus}
                          </td>
                          <td className="py-2.5 text-right font-black text-slate-900">
                            {tm.totalPending}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* =========================================================================
              4. PENDING CASES BY TL & SCHEME + ALL-OVER PENDING SCHEME-WISE
             ========================================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Table 3: Pending Cases by TL & Scheme (6 cols) */}
            <div className="lg:col-span-6 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-blue-600" />
                  Pending Cases by TL & Scheme
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cluster of pending operations mapped to supervising leads
                </p>
              </div>

              {filteredTlScheme.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400">
                  Zero pending cases under TL hierarchy.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200/60 pb-2">
                        <th className="pb-2 font-bold">Team Leader</th>
                        <th className="pb-2 font-bold">Scheme / Service</th>
                        <th className="pb-2 font-bold text-right">Pending Cases</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTlScheme.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2 font-bold text-slate-900">{item.tlName}</td>
                          <td className="py-2 text-slate-700">{item.schemeName}</td>
                          <td className="py-2 text-right font-black text-amber-700">
                            {item.count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Table 4: All-Over Pending Cases — Scheme-Wise (6 cols) */}
            <div className="lg:col-span-6 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-purple-600" />
                  All-Over Pending Cases — Scheme-Wise
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Aggregate scheme backlogs and completion breakdown
                </p>
              </div>

              {filteredSchemeWise.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400">
                  Zero pending scheme records.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200/60 pb-2">
                        <th className="pb-2 font-bold">Scheme Name</th>
                        <th className="pb-2 font-bold text-center">Wing</th>
                        <th className="pb-2 font-bold text-center">Completed</th>
                        <th className="pb-2 font-bold text-right">Pending Cases</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSchemeWise.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2 font-bold text-slate-900">{item.schemeName}</td>
                          <td className="py-2 text-center text-slate-500 text-[10px]">
                            {item.wing}
                          </td>
                          <td className="py-2 text-center font-bold text-emerald-600">
                            {item.completedCases}
                          </td>
                          <td className="py-2 text-right font-black text-rose-600">
                            {item.pendingCases}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* =========================================================================
              5. MONTHLY PENDING CASES TREND & SCHEME BOOKING CURRENT MONTH
             ========================================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Chart: Monthly Pending Cases Trend (7 cols) */}
            <div className="lg:col-span-7 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-[#F0944D]" />
                    Monthly Pending Cases Trend (YoY Comparison)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Current year backlog volume compared against previous year
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs font-semibold">
                  <div className="flex items-center gap-1.5 text-amber-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Current Year
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-500">
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-300" /> Previous Year
                  </div>
                </div>
              </div>

              <div className="h-56 w-full">
                {ops.monthlyTrend.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={ops.monthlyTrend}
                      margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="monthLabel" stroke="#94a3b8" fontSize={11} tickLine={false} />
                      <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "rgba(255, 255, 255, 0.95)",
                          borderRadius: "12px",
                          border: "1px solid #e2e8f0",
                          boxShadow: "0 4px 20px rgba(0,0,0,0.06)",
                          fontSize: "12px",
                        }}
                      />
                      <Bar dataKey="currentYearPending" name="Current Year Pending" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="previousYearPending" name="Previous Year Pending" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    No trend history available.
                  </div>
                )}
              </div>
            </div>

            {/* Grid: Scheme Booking — Current Month (5 cols) */}
            <div className="lg:col-span-5 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-emerald-600" />
                    Scheme Booking — Current Month
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Newly booked schemes entering operational intake this month
                  </p>
                </div>
              </div>

              {ops.currentMonthBookings.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No new scheme bookings recorded this month.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                  {ops.currentMonthBookings.map((b, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-2xl bg-slate-50/80 border border-slate-200/60 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-bold text-slate-900">{b.schemeName}</div>
                        <div className="text-[10px] text-slate-400 font-medium">
                          {b.dealsCount} Deals Booked
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-black text-slate-900">
                          {formatINR(b.bookedValue)}
                        </div>
                        <span className="text-[9px] uppercase font-bold text-emerald-600 block">
                          Intake Active
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        /* =========================================================================
            6. 8 OFFICIAL DEPARTMENTS THROUGHPUT GRID (Secondary Tab)
           ========================================================================= */
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {departmentActivity.departments.map((dept) => (
              <div
                key={dept.name}
                className="rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-4 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-900">{dept.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                      {dept.headcount} Staff
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-3 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <p className="text-[10px] text-slate-400 font-semibold uppercase">In Progress</p>
                      <p className="text-sm font-bold text-slate-800 tabular-nums">
                        {dept.activeThroughput}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400 font-semibold uppercase">Executed</p>
                      <p className="text-sm font-bold text-emerald-600 tabular-nums">
                        {dept.completedTasks}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Attendance</span>
                  <span className="font-bold text-slate-700">{dept.attendanceRate}%</span>
                </div>
              </div>
            ))}
          </div>

          {/* Activity Feed */}
          <div className="rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] space-y-3">
            <h4 className="text-sm font-bold text-slate-900">Recent Operational Feed</h4>
            <div className="space-y-2 max-h-[300px] overflow-y-auto">
              {departmentActivity.userActivityFeed.slice(0, 15).map((act) => (
                <div
                  key={act.id}
                  className="p-2.5 rounded-2xl bg-slate-50/70 border border-slate-200/60 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-900">{act.userName}</span>{" "}
                    <span className="text-slate-500">{act.action}</span>{" "}
                    <span className="font-semibold text-slate-800">{act.targetTitle}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono">{act.timestamp}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
