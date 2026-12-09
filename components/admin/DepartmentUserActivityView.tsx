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
import { OperationsActivityPanel } from "./OperationsActivityPanel";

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
    <div className="space-y-5">
      {/* View Switcher: Operations Telemetry vs Department Units */}
      <div className="flex items-center justify-end">
        <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200/80 shrink-0">
          <button
            onClick={() => setActiveTab("operations")}
            className={cn(
              "px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer",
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
              "px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer",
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
        <OperationsActivityPanel />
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
