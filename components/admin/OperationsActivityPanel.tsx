"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  ClipboardCheck,
  Clock,
  FolderOpen,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  DAILY_REPORT_SUBSECTIONS,
  DailyReportEntry,
  OPERATIONS_TEAM_TYPES,
  OperationsActivityPayload,
  OperationsTeamType,
  SerializedOpActivityRecord,
} from "@/lib/admin/operations-activity-config";
import { cn } from "@/lib/utils";
import { OperationsCaseDrillDownModal } from "./OperationsCaseDrillDownModal";

const AGEING_SEVERITY_STYLES: Record<
  string,
  { card: string; badge: string; bar: string }
> = {
  Optimal: {
    card: "bg-emerald-50/70 border-emerald-200/80 hover:border-emerald-400",
    badge: "text-emerald-700 bg-emerald-100/80",
    bar: "#10B981",
  },
  Normal: {
    card: "bg-teal-50/70 border-teal-200/80 hover:border-teal-400",
    badge: "text-teal-700 bg-teal-100/80",
    bar: "#14B8A6",
  },
  Attention: {
    card: "bg-sky-50/70 border-sky-200/80 hover:border-sky-400",
    badge: "text-sky-700 bg-sky-100/80",
    bar: "#0EA5E9",
  },
  Elevated: {
    card: "bg-amber-50/70 border-amber-200/80 hover:border-amber-400",
    badge: "text-amber-700 bg-amber-100/80",
    bar: "#F59E0B",
  },
  High: {
    card: "bg-orange-50/70 border-orange-200/80 hover:border-orange-400",
    badge: "text-orange-700 bg-orange-100/80",
    bar: "#F97316",
  },
  Critical: {
    card: "bg-rose-50/70 border-rose-200/80 hover:border-rose-400",
    badge: "text-rose-700 bg-rose-100/80",
    bar: "#F43F5E",
  },
  Severe: {
    card: "bg-red-50/80 border-red-200/80 hover:border-red-400",
    badge: "text-red-700 bg-red-100/80",
    bar: "#EF4444",
  },
  Exceeded: {
    card: "bg-purple-50/80 border-purple-200/80 hover:border-purple-400",
    badge: "text-purple-800 bg-purple-100/80",
    bar: "#7C3AED",
  },
};

const STAGE_DONUT_PENDING_COLORS = ["#F59E0B", "#FB923C", "#F97316", "#D97706", "#EA580C"];
const STAGE_DONUT_ACTIVE_COLORS = ["#10B981", "#14B8A6", "#0EA5E9", "#059669", "#0D9488", "#0284C7"];

function normalizeSchemeKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toUpperCase();
}

function getIstOffsetDateStr(offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  return target.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

const IST_MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatWorkDateDisplay(yyyyMmDd: string): string {
  const parts = yyyyMmDd.split("-");
  if (parts.length !== 3) return yyyyMmDd;
  const [y, m, d] = parts;
  const monthIdx = Number(m) - 1;
  return `${d} ${IST_MONTH_SHORT[monthIdx] || m} ${y}`;
}

export function OperationsActivityPanel() {
  const [teamType, setTeamType] = useState<OperationsTeamType>("Incorporation");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("");
  const [employeeSearchInput, setEmployeeSearchInput] = useState("");
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState("");
  const [isEmpDropdownOpen, setIsEmpDropdownOpen] = useState(false);
  const empSearchContainerRef = useRef<HTMLDivElement | null>(null);
  const [empCaseSearch, setEmpCaseSearch] = useState("");
  const [empCaseStageFilter, setEmpCaseStageFilter] = useState<string>("ALL");
  const [stageScope, setStageScope] = useState<"all" | "active">("all");
  const [stageFrom, setStageFrom] = useState("");
  const [stageTo, setStageTo] = useState("");
  const [ageingFrom, setAgeingFrom] = useState("");
  const [ageingTo, setAgeingTo] = useState("");

  // Daily Report filters (defaults to Today IST)
  const [dailyDatePreset, setDailyDatePreset] = useState<
    "today" | "yesterday" | "last7" | "custom"
  >("today");
  const [dailyFrom, setDailyFrom] = useState(() => getIstOffsetDateStr(0));
  const [dailyTo, setDailyTo] = useState(() => getIstOffsetDateStr(0));
  const [dailyEmployeeFilter, setDailyEmployeeFilter] = useState<string>("ALL");

  const [data, setData] = useState<OperationsActivityPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Drill-down modal state
  const [drillModal, setDrillModal] = useState<{
    open: boolean;
    title: string;
    subtitle?: string;
    records: SerializedOpActivityRecord[];
  }>({
    open: false,
    title: "",
    subtitle: "",
    records: [],
  });

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        empSearchContainerRef.current &&
        !empSearchContainerRef.current.contains(e.target as Node)
      ) {
        setIsEmpDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Debounce employee search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setEmployeeSearchQuery(employeeSearchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [employeeSearchInput]);

  const fetchOperationsActivity = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      params.set("teamType", teamType);
      if (selectedEmployeeId) params.set("selectedEmployeeId", selectedEmployeeId);
      else if (employeeSearchQuery) params.set("employeeSearch", employeeSearchQuery);
      params.set("stageScope", stageScope);
      if (stageFrom) params.set("stageFrom", stageFrom);
      if (stageTo) params.set("stageTo", stageTo);
      if (ageingFrom) params.set("ageingFrom", ageingFrom);
      if (ageingTo) params.set("ageingTo", ageingTo);

      const res = await fetch(`/api/admin/operations-activity?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || "Failed to load operations activity.");
        return;
      }
      setData(json.data as OperationsActivityPayload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error loading operations activity.");
    } finally {
      setIsLoading(false);
    }
  }, [teamType, selectedEmployeeId, employeeSearchQuery, stageScope, stageFrom, stageTo, ageingFrom, ageingTo]);

  useEffect(() => {
    fetchOperationsActivity();
  }, [fetchOperationsActivity]);

  const openDrillDown = (
    title: string,
    subtitle: string,
    predicate: (r: SerializedOpActivityRecord) => boolean
  ) => {
    const allRecords = data?.records || [];
    setDrillModal({
      open: true,
      title,
      subtitle,
      records: allRecords.filter(predicate),
    });
  };

  // Records scoped to Section 1 (Stage-Wise) filters
  const stageScopedPredicate = (r: SerializedOpActivityRecord) => {
    if (stageScope === "active" && !r.isPending) return false;
    if (stageFrom && r.projectAssignDate < stageFrom) return false;
    if (stageTo && r.projectAssignDate > stageTo) return false;
    return true;
  };

  // Records scoped to Section 2 & 4 (Ageing) filters
  const ageingScopedPredicate = (r: SerializedOpActivityRecord) => {
    if (ageingFrom && r.projectAssignDate < ageingFrom) return false;
    if (ageingTo && r.projectAssignDate > ageingTo) return false;
    return true;
  };

  const stageChartData = useMemo(() => {
    let pendingIdx = 0;
    let activeIdx = 0;
    return (data?.stageCounts || [])
      .filter((s) => s.count > 0)
      .map((s) => {
        const fill = s.isPendingStage
          ? STAGE_DONUT_PENDING_COLORS[pendingIdx++ % STAGE_DONUT_PENDING_COLORS.length]
          : STAGE_DONUT_ACTIVE_COLORS[activeIdx++ % STAGE_DONUT_ACTIVE_COLORS.length];
        return {
          name: s.stage,
          count: s.count,
          isPendingStage: s.isPendingStage,
          fill,
        };
      });
  }, [data?.stageCounts]);

  const stageSummaryMetrics = useMemo(() => {
    const all = data?.stageCounts || [];
    const total = all.reduce((sum, s) => sum + s.count, 0);
    const pending = all.filter((s) => s.isPendingStage).reduce((sum, s) => sum + s.count, 0);
    const pendingPct = total > 0 ? Math.round((pending / total) * 100) : 0;
    const activePct = total > 0 ? 100 - pendingPct : 0;
    return { total, pending, pendingPct, activePct };
  }, [data?.stageCounts]);

  const ageingSummaryMetrics = useMemo(() => {
    const buckets = data?.ageingBuckets || [];
    const total = buckets.reduce((sum, b) => sum + b.count, 0);
    const optimalCount = buckets.find((b) => b.key === "0_31")?.count ?? 0;
    const optimalPct = total > 0 ? Math.round((optimalCount / total) * 100) : 100;
    return { total, optimalCount, optimalPct };
  }, [data?.ageingBuckets]);

  const schemeChartData = useMemo(
    () =>
      (data?.schemeSummary || []).slice(0, 12).map((s) => ({
        schemeKey: s.schemeKey,
        schemeName: s.schemeName,
        Completed: s.completedCount,
        Pending: s.pendingCount,
        Total: s.totalCount,
      })),
    [data?.schemeSummary]
  );

  // Daily Report filtering & employee summary pills
  const handleDailyPreset = (preset: "today" | "yesterday" | "last7") => {
    setDailyDatePreset(preset);
    const today = getIstOffsetDateStr(0);
    if (preset === "today") {
      setDailyFrom(today);
      setDailyTo(today);
    } else if (preset === "yesterday") {
      const y = getIstOffsetDateStr(-1);
      setDailyFrom(y);
      setDailyTo(y);
    } else {
      setDailyFrom(getIstOffsetDateStr(-6));
      setDailyTo(today);
    }
  };

  const dateAndStatusFilteredDailyEntries = useMemo(() => {
    const entries = data?.dailyReportEntries || [];
    return entries.filter((entry) => {
      if (dailyFrom && entry.workDate < dailyFrom) return false;
      if (dailyTo && entry.workDate > dailyTo) return false;
      return true;
    });
  }, [data?.dailyReportEntries, dailyFrom, dailyTo]);

  const dailyEmployeeSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        assigneeId: string;
        assigneeName: string;
        total: number;
        approved: number;
        inProcess: number;
        pending: number;
      }
    >();
    for (const entry of dateAndStatusFilteredDailyEntries) {
      let curr = map.get(entry.assigneeId);
      if (!curr) {
        curr = {
          assigneeId: entry.assigneeId,
          assigneeName: entry.assigneeName,
          total: 0,
          approved: 0,
          inProcess: 0,
          pending: 0,
        };
        map.set(entry.assigneeId, curr);
      }
      curr.total++;
      if (entry.statusCategory === "APPROVED") curr.approved++;
      else if (entry.statusCategory === "IN_PROCESS") curr.inProcess++;
      else curr.pending++;
    }
    return Array.from(map.values()).sort(
      (a, b) => b.total - a.total || a.assigneeName.localeCompare(b.assigneeName)
    );
  }, [dateAndStatusFilteredDailyEntries]);

  const visibleDailyEntries = useMemo(() => {
    if (dailyEmployeeFilter === "ALL") return dateAndStatusFilteredDailyEntries;
    return dateAndStatusFilteredDailyEntries.filter(
      (e) => e.assigneeId === dailyEmployeeFilter
    );
  }, [dateAndStatusFilteredDailyEntries, dailyEmployeeFilter]);

  const handleInspectDailyEntry = (entry: DailyReportEntry) => {
    openDrillDown(
      `${entry.operationNumber} — ${entry.sectionTitle}`,
      `${entry.companyName} • Assigned to ${entry.assigneeName} (${entry.status})`,
      (r) => r.id === entry.operationId
    );
  };

  const selectedEmp = data?.selectedEmployee || null;

  const empDropdownSuggestions = useMemo(() => {
    const dir = data?.employeeDirectory || [];
    const q = employeeSearchInput.trim().toLowerCase();
    const list = q
      ? dir.filter(
          (e) =>
            e.name.toLowerCase().includes(q) ||
            e.employeeId.toLowerCase().includes(q) ||
            e.designation.toLowerCase().includes(q) ||
            e.teams.some((t) => t.toLowerCase().includes(q))
        )
      : dir;
    return list.slice(0, 12);
  }, [data?.employeeDirectory, employeeSearchInput]);

  const clearSelectedEmployee = () => {
    setSelectedEmployeeId("");
    setEmployeeSearchInput("");
    setEmployeeSearchQuery("");
    setEmpCaseSearch("");
    setEmpCaseStageFilter("ALL");
    setIsEmpDropdownOpen(false);
  };

  const filteredEmployeeCases = useMemo(() => {
    if (!selectedEmp) return [];
    const q = empCaseSearch.trim().toLowerCase();
    return (data?.records || []).filter((r) => {
      if (empCaseStageFilter !== "ALL" && r.operationStage !== empCaseStageFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.operationNumber.toLowerCase().includes(q) ||
        r.companyName.toLowerCase().includes(q) ||
        r.dealNumber.toLowerCase().includes(q) ||
        r.serviceName.toLowerCase().includes(q) ||
        r.operationStage.toLowerCase().includes(q)
      );
    });
  }, [selectedEmp, data?.records, empCaseSearch, empCaseStageFilter]);

  return (
    <div className="space-y-6">
      {/* =========================================================================
          TOP TEAM SELECTOR (5 OPERATIONS TEAMS ONLY) + GLOBAL EMPLOYEE SEARCH
         ========================================================================= */}
      <div className="relative z-40 flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-3xl bg-white/80 backdrop-blur-xl p-3.5 border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-2">
            Operations Team:
          </span>
          {OPERATIONS_TEAM_TYPES.map((team) => {
            const active = teamType === team;
            return (
              <button
                key={team}
                type="button"
                onClick={() => {
                  setTeamType(team);
                  setDailyEmployeeFilter("ALL");
                }}
                className={cn(
                  "px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer",
                  active
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                )}
              >
                {team}
              </button>
            );
          })}
        </div>

        <div ref={empSearchContainerRef} className="relative w-full lg:w-80">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={employeeSearchInput}
            onFocus={() => setIsEmpDropdownOpen(true)}
            onChange={(e) => {
              setEmployeeSearchInput(e.target.value);
              setIsEmpDropdownOpen(true);
              if (selectedEmployeeId && e.target.value.trim() === "") {
                setSelectedEmployeeId("");
              }
            }}
            placeholder="Search employee by name or ID..."
            className="w-full h-9 pl-10 pr-8 rounded-full bg-slate-50 border border-slate-200/80 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
          {(employeeSearchInput || selectedEmployeeId) && (
            <button
              type="button"
              onClick={clearSelectedEmployee}
              title="Clear employee search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          {isEmpDropdownOpen && empDropdownSuggestions.length > 0 && (
            <div className="absolute right-0 mt-1.5 w-full min-w-[300px] max-h-72 overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-xl z-[9999] p-1.5 space-y-0.5">
              {empDropdownSuggestions.map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => {
                    setSelectedEmployeeId(emp.id);
                    setEmployeeSearchInput(emp.name);
                    setIsEmpDropdownOpen(false);
                    setEmpCaseSearch("");
                    setEmpCaseStageFilter("ALL");
                    if (emp.teams.length > 0 && !emp.teams.includes(teamType)) {
                      setTeamType(emp.teams[0]);
                    }
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100/90 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {emp.name}
                      {emp.employeeId && (
                        <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                          {emp.employeeId}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {emp.primaryRole}
                      {emp.designation ? ` • ${emp.designation}` : ""}
                      {emp.teams.length > 0 ? ` • ${emp.teams.join(", ")}` : ""}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-slate-900/5 text-slate-700 text-[10px] font-bold shrink-0 tabular-nums">
                    {emp.totalCases} cases
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedEmp && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-900 text-white px-4 py-2.5 text-xs shadow-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-300 font-medium">Filtered by Employee:</span>
            <span className="font-bold">
              {selectedEmp.name} ({selectedEmp.primaryRole}
              {selectedEmp.teams.length > 0 ? ` • ${selectedEmp.teams.join(", ")}` : ""})
            </span>
            {selectedEmp.employeeId && (
              <span className="px-2 py-0.5 rounded-full bg-white/15 font-mono text-[10px]">
                {selectedEmp.employeeId}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={clearSelectedEmployee}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold transition-colors cursor-pointer"
          >
            Clear Filter <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-700 font-medium flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={fetchOperationsActivity}
            className="underline font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* =========================================================================
          TOP 4 KPI CARDS (DYNAMIC & CLICKABLE)
         ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Active Cases */}
        <button
          type="button"
          onClick={() =>
            openDrillDown(
              `${teamType} — Total Active Cases`,
              "All active / in-flight internal operations cases for current filters",
              (r) => r.isActiveCase
            )
          }
          className="text-left relative overflow-hidden rounded-3xl bg-white/85 backdrop-blur-xl p-5 border border-blue-200/80 shadow-xs hover:border-blue-400 hover:shadow-md transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              Total Active Cases
            </span>
            <div className="h-8 w-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center group-hover:scale-105 transition-transform">
              <FolderOpen className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-black tracking-tight tabular-nums text-slate-900">
            {isLoading && !data ? "—" : data?.kpis.totalActiveCases ?? 0}
          </div>
          <div className="text-[10px] text-blue-600 font-bold uppercase tracking-wider mt-1">
            {teamType} • Click to inspect cases
          </div>
        </button>

        {/* Card 2: Total Pending Cases */}
        <button
          type="button"
          onClick={() =>
            openDrillDown(
              `${teamType} — Total Pending Cases`,
              "All pending cases matching team-specific pending stages",
              (r) => r.isPending
            )
          }
          className="text-left relative overflow-hidden rounded-3xl bg-white/85 backdrop-blur-xl p-5 border border-amber-200/80 shadow-xs hover:border-amber-400 hover:shadow-md transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              Total Pending Cases
            </span>
            <div className="h-8 w-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="text-3xl font-black tracking-tight tabular-nums text-amber-600">
            {isLoading && !data ? "—" : data?.kpis.totalPendingCases ?? 0}
          </div>
          <div className="text-[10px] text-amber-700 font-bold uppercase tracking-wider mt-1">
            Stage-based pending • Click to inspect
          </div>
        </button>

        {/* Card 3: Team Leaders OR Role & Team Breakdown */}
        {selectedEmp ? (
          <div className="text-left relative overflow-hidden rounded-3xl bg-white/85 backdrop-blur-xl p-5 border border-purple-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                Role & Team Breakdown
              </span>
              <div className="h-8 w-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <div className="text-xl font-black tracking-tight text-purple-700 truncate">
              {selectedEmp.primaryRole} • {selectedEmp.teams.join(", ") || teamType}
            </div>
            <div className="text-[10px] text-purple-600 font-bold uppercase tracking-wider mt-1.5 truncate">
              {selectedEmp.reportingTlName
                ? `Reports to TL: ${selectedEmp.reportingTlName}`
                : selectedEmp.assignedTmNames.length > 0
                ? `Manages ${selectedEmp.assignedTmNames.length} TM(s)`
                : selectedEmp.designation || "Operations Staff"}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() =>
              openDrillDown(
                `${teamType} — Team Leaders Cases`,
                `Cases assigned across ${data?.kpis.teamLeadersCount ?? 0} active Team Leaders`,
                (r) => r.tlId !== "__UNASSIGNED_TL__"
              )
            }
            className="text-left relative overflow-hidden rounded-3xl bg-white/85 backdrop-blur-xl p-5 border border-purple-200/80 shadow-xs hover:border-purple-400 hover:shadow-md transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                Team Leaders
              </span>
              <div className="h-8 w-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <div className="text-3xl font-black tracking-tight tabular-nums text-purple-700">
              {isLoading && !data ? "—" : data?.kpis.teamLeadersCount ?? 0}
            </div>
            <div className="text-[10px] text-purple-600 font-bold uppercase tracking-wider mt-1">
              Distinct active TLs • Click to inspect
            </div>
          </button>
        )}

        {/* Card 4: Team Members OR Completed / Quality Handover Cases */}
        {selectedEmp ? (
          <button
            type="button"
            onClick={() =>
              openDrillDown(
                `${selectedEmp.name} — Completed / Quality Cases`,
                "Cases moved to Quality or completed for this employee",
                (r) => Boolean(r.isQualityCompleted)
              )
            }
            className="text-left relative overflow-hidden rounded-3xl bg-white/85 backdrop-blur-xl p-5 border border-emerald-200/80 shadow-xs hover:border-emerald-400 hover:shadow-md transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                Completed / Quality
              </span>
              <div className="h-8 w-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                <ShieldCheck className="h-4 w-4" />
              </div>
            </div>
            <div className="text-3xl font-black tracking-tight tabular-nums text-emerald-700">
              {selectedEmp.qualityCompletedCount}
            </div>
            <div className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider mt-1">
              Quality / Completed • Click to inspect
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() =>
              openDrillDown(
                `${teamType} — Team Members Cases`,
                `Cases assigned across ${data?.kpis.teamMembersCount ?? 0} active Team Members`,
                (r) => r.tmId !== "__UNASSIGNED_TM__"
              )
            }
            className="text-left relative overflow-hidden rounded-3xl bg-white/85 backdrop-blur-xl p-5 border border-emerald-200/80 shadow-xs hover:border-emerald-400 hover:shadow-md transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                Team Members
              </span>
              <div className="h-8 w-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center group-hover:scale-105 transition-transform">
                <UserCheck className="h-4 w-4" />
              </div>
            </div>
            <div className="text-3xl font-black tracking-tight tabular-nums text-emerald-700">
              {isLoading && !data ? "—" : data?.kpis.teamMembersCount ?? 0}
            </div>
            <div className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider mt-1">
              Distinct active TMs • Click to inspect
            </div>
          </button>
        )}
      </div>

      {/* =========================================================================
          SELECTED EMPLOYEE OPERATIONS PROFILE & CASE TABLE
         ========================================================================= */}
      {selectedEmp && (
        <div className="rounded-3xl bg-white/90 backdrop-blur-xl p-6 border border-slate-200/90 shadow-xs space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-2xl bg-slate-900 text-white font-black text-sm flex items-center justify-center shrink-0">
                {selectedEmp.name
                  .split(" ")
                  .map((p) => p[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-slate-900">{selectedEmp.name}</h3>
                  {selectedEmp.employeeId && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                      {selectedEmp.employeeId}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                    {selectedEmp.primaryRole}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedEmp.designation || "Operations Executive"}
                  {selectedEmp.teams.length > 0
                    ? ` • Teams: ${selectedEmp.teams.join(", ")}`
                    : ""}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-2xl bg-slate-50 border border-slate-200/70 px-3.5 py-2">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Total Handled</p>
                <p className="text-lg font-black text-slate-900 tabular-nums">
                  {selectedEmp.totalCases}
                </p>
              </div>
              <div className="rounded-2xl bg-amber-50/70 border border-amber-200/70 px-3.5 py-2">
                <p className="text-[10px] font-bold text-amber-700 uppercase">In Progress</p>
                <p className="text-lg font-black text-amber-700 tabular-nums">
                  {selectedEmp.inProgressCount}
                </p>
              </div>
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 px-3.5 py-2">
                <p className="text-[10px] font-bold text-emerald-700 uppercase">Sent to Quality</p>
                <p className="text-lg font-black text-emerald-700 tabular-nums">
                  {selectedEmp.qualityCompletedCount}
                </p>
              </div>
              <div className="rounded-2xl bg-sky-50/70 border border-sky-200/70 px-3.5 py-2">
                <p className="text-[10px] font-bold text-sky-700 uppercase">Approved Sub-Tasks</p>
                <p className="text-lg font-black text-sky-700 tabular-nums">
                  {selectedEmp.approvedSubTasksCount}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={empCaseSearch}
                onChange={(e) => setEmpCaseSearch(e.target.value)}
                placeholder="Filter employee cases..."
                className="w-full h-8 pl-8 pr-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <select
              value={empCaseStageFilter}
              onChange={(e) => setEmpCaseStageFilter(e.target.value)}
              className="h-8 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none"
            >
              <option value="ALL">All Stages ({(data?.records || []).length})</option>
              {Array.from(new Set((data?.records || []).map((r) => r.operationStage))).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full overflow-x-auto scrollbar-thin rounded-2xl border border-slate-200/80">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Operation # & Date</th>
                  <th className="py-3 px-4">Parent Deal & Company</th>
                  <th className="py-3 px-4">Service Name & Team Type</th>
                  <th className="py-3 px-4">Role on Case</th>
                  <th className="py-3 px-4">Current Operation Stage & Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredEmployeeCases.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No matching operation cases found for {selectedEmp.name}.
                    </td>
                  </tr>
                ) : (
                  filteredEmployeeCases.map((rec) => (
                    <tr
                      key={rec.id}
                      onClick={() =>
                        openDrillDown(
                          `${rec.operationNumber} — ${rec.serviceName}`,
                          `${rec.companyName} (${rec.teamType})`,
                          (r) => r.id === rec.id
                        )
                      }
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900">{rec.operationNumber}</div>
                        <div className="text-[11px] text-slate-400">
                          {formatWorkDateDisplay(rec.projectAssignDate)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{rec.companyName}</div>
                        {rec.dealNumber && (
                          <div className="text-[11px] text-slate-500 font-mono">
                            {rec.dealNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{rec.serviceName}</div>
                        <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/70 text-[10px] font-semibold">
                          {rec.teamType}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          {(rec.rolesOnCase && rec.rolesOnCase.length > 0
                            ? rec.rolesOnCase
                            : ["Assigned"]
                          ).map((roleLabel) => (
                            <span
                              key={roleLabel}
                              className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/60 text-[10px] font-bold"
                            >
                              {roleLabel}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{rec.operationStage}</div>
                        <span
                          className={cn(
                            "inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold",
                            rec.isQualityCompleted
                              ? "bg-emerald-50 text-emerald-700"
                              : rec.isPending
                              ? "bg-amber-50 text-amber-700"
                              : "bg-sky-50 text-sky-700"
                          )}
                        >
                          {rec.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          DAILY REPORT (APPROVED FULFILLMENT SUBSECTION LOGS — 3 CLEAN COLUMNS)
         ========================================================================= */}
      <div className="rounded-3xl bg-white/85 backdrop-blur-xl p-6 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <ClipboardCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Daily Report — {selectedEmp ? selectedEmp.name : teamType}
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold tabular-nums">
                  {visibleDailyEntries.length} Approved
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                {selectedEmp
                  ? `Approved fulfillment entries for ${selectedEmp.name} across ${selectedEmp.teams.join(", ") || teamType} • Click any row to inspect`
                  : teamType === "Incorporation"
                  ? "Approved entries in DSC Creation & Registration or Final Filing • Click any row to inspect"
                  : teamType === "Funding"
                  ? "Approved entries in Application Submission • Click any row to inspect"
                  : teamType === "Certification"
                  ? "Approved entries in Final Application & Certificate Issuance • Click any row to inspect"
                  : `Daily Report subsection rules for ${teamType} are not configured yet`}
              </p>
            </div>
          </div>

          {(selectedEmp || DAILY_REPORT_SUBSECTIONS[teamType].length > 0) && (
            <div className="flex items-center gap-2 flex-wrap">
              {/* Quick Date Pills */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-full">
                {(
                  [
                    { id: "today", label: "Today" },
                    { id: "yesterday", label: "Yesterday" },
                    { id: "last7", label: "Last 7 Days" },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleDailyPreset(p.id)}
                    className={cn(
                      "px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer",
                      dailyDatePreset === p.id
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-500 hover:text-slate-900"
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Custom Date Range */}
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="date"
                  value={dailyFrom}
                  onChange={(e) => {
                    setDailyDatePreset("custom");
                    setDailyFrom(e.target.value);
                  }}
                  className="h-8 px-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
                />
                <span>to</span>
                <input
                  type="date"
                  value={dailyTo}
                  onChange={(e) => {
                    setDailyDatePreset("custom");
                    setDailyTo(e.target.value);
                  }}
                  className="h-8 px-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
                />
              </div>

              {/* Employee Filter Dropdown */}
              <select
                value={dailyEmployeeFilter}
                onChange={(e) => setDailyEmployeeFilter(e.target.value)}
                className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer max-w-[180px]"
              >
                <option value="ALL">All Employees</option>
                {dailyEmployeeSummary.map((emp) => (
                  <option key={emp.assigneeId} value={emp.assigneeId}>
                    {emp.assigneeName} ({emp.total})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {DAILY_REPORT_SUBSECTIONS[teamType].length === 0 ? (
          <div className="py-8 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-500">
            Daily Report rules are not configured for {teamType} yet.
          </div>
        ) : (
          <>
            {/* Employee Daily Summary Pills */}
            {dailyEmployeeSummary.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {dailyEmployeeSummary.map((emp) => {
                  const isSelected = dailyEmployeeFilter === emp.assigneeId;
                  return (
                    <button
                      key={emp.assigneeId}
                      type="button"
                      onClick={() =>
                        setDailyEmployeeFilter((prev) =>
                          prev === emp.assigneeId ? "ALL" : emp.assigneeId
                        )
                      }
                      className={cn(
                        "inline-flex items-center gap-2 px-3 py-1.5 rounded-2xl border text-xs transition-all cursor-pointer",
                        isSelected
                          ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                          : "bg-slate-50/80 hover:bg-slate-100 text-slate-800 border-slate-200/80"
                      )}
                    >
                      <span className="font-bold">{emp.assigneeName}</span>
                      <span
                        className={cn(
                          "px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums",
                          isSelected ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800"
                        )}
                      >
                        {emp.total} Approved
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 3-Column Daily Report Table */}
            <div className="w-full overflow-x-auto rounded-2xl border border-slate-200/80">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50/90 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Employee Name</th>
                    <th className="py-3 px-4">Service Name</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {visibleDailyEntries.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-10 text-center text-slate-400">
                        No approved entries found for {teamType} in the selected date range.
                      </td>
                    </tr>
                  ) : (
                    visibleDailyEntries.map((entry) => (
                      <tr
                        key={entry.id}
                        onClick={() => handleInspectDailyEntry(entry)}
                        className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4 font-bold text-slate-900">
                          {entry.assigneeName}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700">
                          {entry.serviceName}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                            Approved
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* =========================================================================
          SECTION 1: STAGE-WISE CASE RECORD COUNTS (DYNAMIC BY TEAM TYPE)
         ========================================================================= */}
      <div className="rounded-3xl bg-white/85 backdrop-blur-xl p-6 border border-slate-200/80 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Stage-Wise Case Record Counts — {teamType}
              </h3>
              <p className="text-[11px] text-slate-500">
                Live counts from internal_operations • Click any stage card or bar to inspect records
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Active / All Toggle */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-full">
              {(["all", "active"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setStageScope(mode)}
                  className={cn(
                    "px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer",
                    stageScope === mode
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  )}
                >
                  {mode === "all" ? "All Cases" : "Active / Pending"}
                </button>
              ))}
            </div>

            {/* Date Range Filter */}
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <input
                type="date"
                value={stageFrom}
                onChange={(e) => setStageFrom(e.target.value)}
                title="Assign Date From"
                className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
              />
              <span>to</span>
              <input
                type="date"
                value={stageTo}
                onChange={(e) => setStageTo(e.target.value)}
                title="Assign Date To"
                className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
              />
              {(stageFrom || stageTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setStageFrom("");
                    setStageTo("");
                  }}
                  title="Reset stage date range"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2-Column Layout: 70% Compact Stage Cards | 30% Executive Stage Donut */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Compact Stage Cards (8 cols) */}
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {(data?.stageCounts || []).map((st) => {
              const pct =
                stageSummaryMetrics.total > 0
                  ? Math.round((st.count / stageSummaryMetrics.total) * 100)
                  : 0;
              return (
                <button
                  key={st.stage}
                  type="button"
                  onClick={() =>
                    openDrillDown(
                      `${teamType} — ${st.stage}`,
                      `${st.count} matching records in stage "${st.stage}"`,
                      (r) =>
                        stageScopedPredicate(r) &&
                        r.operationStage.toLowerCase() === st.stage.toLowerCase()
                    )
                  }
                  className={cn(
                    "text-left rounded-2xl border p-3 transition-all cursor-pointer hover:shadow-sm flex flex-col justify-between",
                    st.count > 0
                      ? st.isPendingStage
                        ? "bg-amber-50/50 border-amber-200/80 hover:border-amber-400"
                        : "bg-slate-50/70 border-slate-200/80 hover:border-slate-400"
                      : "bg-white border-slate-100 hover:border-slate-300 opacity-75"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={cn(
                          "text-[10px] font-bold px-2 py-0.5 rounded-full",
                          st.isPendingStage
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-700"
                        )}
                      >
                        {st.isPendingStage ? "Pending" : "Completed / Other"}
                      </span>
                      {st.count > 0 && (
                        <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                          {pct}%
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-black tabular-nums text-slate-900">
                      {st.count}
                    </div>
                    <div
                      className="text-[11px] font-semibold text-slate-700 mt-0.5 line-clamp-2 min-h-[2rem]"
                      title={st.stage}
                    >
                      {st.stage}
                    </div>
                  </div>
                  {st.count > 0 && (
                    <div className="w-full h-1 rounded-full bg-slate-200/70 overflow-hidden mt-2">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          st.isPendingStage ? "bg-amber-500" : "bg-emerald-500"
                        )}
                        style={{ width: `${Math.max(8, pct)}%` }}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right: Executive Stage Donut (4 cols) */}
          <div className="lg:col-span-4 rounded-2xl border border-slate-200/80 bg-slate-50/40 p-4 flex flex-col justify-between min-h-[300px]">
            <div className="flex items-center justify-between border-b border-slate-200/60 pb-2.5">
              <span className="text-xs font-bold text-slate-800">Stage Distribution</span>
              <span className="text-[10px] font-semibold text-slate-500">
                {stageSummaryMetrics.pendingPct}% Pending • {stageSummaryMetrics.activePct}% Active
              </span>
            </div>

            {stageChartData.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-12">
                No cases match current filters.
              </div>
            ) : (
              <>
                <div className="relative h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stageChartData}
                        dataKey="count"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={84}
                        cornerRadius={6}
                        paddingAngle={3}
                        stroke="none"
                        cursor="pointer"
                        onClick={(entry) => {
                          if (entry?.name) {
                            openDrillDown(
                              `${teamType} — ${entry.name}`,
                              `Cases in stage "${entry.name}"`,
                              (r) =>
                                stageScopedPredicate(r) &&
                                r.operationStage.toLowerCase() === String(entry.name).toLowerCase()
                            );
                          }
                        }}
                      >
                        {stageChartData.map((entry, idx) => (
                          <Cell key={`donut-${idx}`} fill={entry.fill} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          borderRadius: 12,
                          borderColor: "#E2E8F0",
                          backgroundColor: "rgba(255,255,255,0.96)",
                          backdropFilter: "blur(8px)",
                          fontSize: 12,
                          boxShadow: "0 10px 25px rgba(15,23,42,0.08)",
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  {/* Center Callout */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-2xl font-black text-slate-900 tabular-nums leading-none">
                      {stageSummaryMetrics.total}
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mt-1">
                      Total Cases
                    </span>
                  </div>
                </div>

                {/* Compact Legend Pills */}
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200/60">
                  {stageChartData.map((entry) => (
                    <button
                      key={entry.name}
                      type="button"
                      onClick={() =>
                        openDrillDown(
                          `${teamType} — ${entry.name}`,
                          `Cases in stage "${entry.name}"`,
                          (r) =>
                            stageScopedPredicate(r) &&
                            r.operationStage.toLowerCase() === entry.name.toLowerCase()
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-white border border-slate-200/80 hover:border-slate-400 text-[10px] font-semibold text-slate-700 cursor-pointer"
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: entry.fill }}
                      />
                      <span className="truncate max-w-[130px]">{entry.name}</span>
                      <span className="font-bold text-slate-900 tabular-nums">{entry.count}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* =========================================================================
          SECTION 2: FILE AGEING RECORD COUNTS (8 BUCKETS)
         ========================================================================= */}
      <div className="rounded-3xl bg-white/85 backdrop-blur-xl p-6 border border-slate-200/80 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                File Ageing Record Counts
              </h3>
              <p className="text-[11px] text-slate-500">
                Current IST Date − Project Assign Date • Click any bucket card or bar to inspect files
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <input
              type="date"
              value={ageingFrom}
              onChange={(e) => setAgeingFrom(e.target.value)}
              title="Assign Date From"
              className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
            />
            <span>to</span>
            <input
              type="date"
              value={ageingTo}
              onChange={(e) => setAgeingTo(e.target.value)}
              title="Assign Date To"
              className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
            />
            {(ageingFrom || ageingTo) && (
              <button
                type="button"
                onClick={() => {
                  setAgeingFrom("");
                  setAgeingTo("");
                }}
                title="Reset ageing date range"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {(data?.ageingBuckets || []).map((b) => {
            const st = AGEING_SEVERITY_STYLES[b.severity] || AGEING_SEVERITY_STYLES.Optimal;
            return (
              <button
                key={b.key}
                type="button"
                onClick={() =>
                  openDrillDown(
                    `Ageing: ${b.label} (${b.severity})`,
                    `${teamType} files aged ${b.label}`,
                    (r) => ageingScopedPredicate(r) && r.ageingBucketKey === b.key
                  )
                }
                className={cn(
                  "text-left rounded-2xl border p-3.5 transition-all cursor-pointer hover:shadow-sm",
                  st.card
                )}
              >
                <span className={cn("inline-block text-[10px] font-bold px-2 py-0.5 rounded-full", st.badge)}>
                  {b.severity}
                </span>
                <div className="text-2xl font-black tabular-nums text-slate-900 mt-2">
                  {b.count}
                </div>
                <div className="text-[11px] font-semibold text-slate-700 mt-0.5">
                  {b.label}
                </div>
              </button>
            );
          })}
        </div>

        {/* Sleek Horizontal Segmented Ageing Strip + Compact SLA Health Pill */}
        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                {ageingSummaryMetrics.optimalPct}% Optimal (0–31d)
              </span>
              <span className="text-xs font-semibold text-slate-500">
                {ageingSummaryMetrics.total} Total Files Evaluated
              </span>
            </div>
            <span className="text-[11px] text-slate-400">
              Click any segment below to inspect matching files
            </span>
          </div>

          <div className="w-full h-3.5 rounded-full bg-slate-200/70 p-0.5 flex items-center gap-0.5 overflow-hidden">
            {ageingSummaryMetrics.total === 0 ? (
              <div className="w-full h-full rounded-full bg-slate-200" />
            ) : (
              (data?.ageingBuckets || [])
                .filter((b) => b.count > 0)
                .map((b) => {
                  const st = AGEING_SEVERITY_STYLES[b.severity] || AGEING_SEVERITY_STYLES.Optimal;
                  const widthPct = (b.count / ageingSummaryMetrics.total) * 100;
                  return (
                    <button
                      key={`seg-${b.key}`}
                      type="button"
                      onClick={() =>
                        openDrillDown(
                          `Ageing: ${b.label} (${b.severity})`,
                          `${teamType} files aged ${b.label}`,
                          (r) => ageingScopedPredicate(r) && r.ageingBucketKey === b.key
                        )
                      }
                      title={`${b.label} (${b.severity}): ${b.count} files (${Math.round(widthPct)}%)`}
                      className="h-full rounded-full transition-all hover:opacity-85 cursor-pointer"
                      style={{
                        width: `${Math.max(widthPct, 2)}%`,
                        backgroundColor: st.bar,
                      }}
                    />
                  );
                })
            )}
          </div>
        </div>
      </div>

      {/* =========================================================================
          SECTION 3: PENDING CASE BY EMPLOYEE (HIERARCHICAL TL -> TM CARDS)
         ========================================================================= */}
      <div className="rounded-3xl bg-white/85 backdrop-blur-xl p-6 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Pending Cases by Employee
              </h3>
              <p className="text-[11px] text-slate-500">
                Team Leader → Team Member pending caseload • Click any TL badge or TM chip to inspect cases
              </p>
            </div>
          </div>
          {isLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
        </div>

        {(data?.pendingByTl.groups || []).length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No pending cases found for {teamType}.
          </div>
        ) : (
          <div className="max-h-[460px] overflow-y-auto space-y-3 pr-1">
            {(data?.pendingByTl.groups || []).map((tlGroup) => (
              <div
                key={tlGroup.tlId}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/40 p-4 space-y-3"
              >
                {/* TL Header Row */}
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/60">
                  <button
                    type="button"
                    onClick={() =>
                      openDrillDown(
                        `${tlGroup.tlName} — Pending Cases`,
                        `All pending ${teamType} cases under Team Leader ${tlGroup.tlName}`,
                        (r) => r.isPending && r.tlId === tlGroup.tlId
                      )
                    }
                    className="flex items-center gap-2.5 text-left hover:opacity-80 cursor-pointer"
                  >
                    <span className="h-7 w-7 rounded-lg bg-purple-100 border border-purple-200 text-purple-700 font-bold text-[11px] flex items-center justify-center">
                      TL
                    </span>
                    <span className="text-xs font-bold text-slate-900">
                      {tlGroup.tlName}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openDrillDown(
                        `${tlGroup.tlName} — Pending Cases`,
                        `All pending ${teamType} cases under Team Leader ${tlGroup.tlName}`,
                        (r) => r.isPending && r.tlId === tlGroup.tlId
                      )
                    }
                    className="px-3 py-1 rounded-full bg-purple-100/80 hover:bg-purple-200/80 border border-purple-200 text-purple-800 text-[11px] font-bold cursor-pointer transition-colors"
                  >
                    {tlGroup.pendingCount} Pending
                  </button>
                </div>

                {/* TM Chips */}
                <div className="flex flex-wrap gap-2">
                  {tlGroup.teamMembers.map((tm) => (
                    <button
                      key={`${tlGroup.tlId}-${tm.tmId}`}
                      type="button"
                      onClick={() =>
                        openDrillDown(
                          `${tm.tmName} — Pending Cases (TL: ${tlGroup.tlName})`,
                          `Pending ${teamType} cases assigned to ${tm.tmName}`,
                          (r) =>
                            r.isPending &&
                            r.tlId === tlGroup.tlId &&
                            r.tmId === tm.tmId
                        )
                      }
                      className="inline-flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl bg-white border border-slate-200/90 hover:border-[#F0944D] hover:bg-orange-50/40 text-xs transition-all cursor-pointer shadow-2xs"
                    >
                      <span className="font-medium text-slate-800">{tm.tmName}</span>
                      <span className="font-bold text-[#C66318] tabular-nums">
                        {tm.pendingCount}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Footer Summary */}
        <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs font-mono">
          <span className="text-slate-500">
            {data?.pendingByTl.tlCount ?? 0} team leaders
          </span>
          <span className="font-bold text-purple-700">
            {data?.pendingByTl.totalPending ?? 0} total pending
          </span>
        </div>
      </div>

      {/* =========================================================================
          SECTION 4: AGEING COUNT TEAM MEMBER WISE MATRIX (ALL CELLS CLICKABLE)
         ========================================================================= */}
      <div className="rounded-3xl bg-white/85 backdrop-blur-xl p-6 border border-slate-200/80 shadow-xs space-y-4">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-sm font-bold text-slate-900">
            Ageing Count Team Member Wise
          </h3>
          <p className="text-[11px] text-slate-500">
            Grouped by Team Leader (TL) → Team Member (TM) across all 8 ageing buckets • Click any non-zero cell or row total
          </p>
        </div>

        {(data?.ageingMatrix.tlGroups || []).length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No operations data found for the current filters.
          </div>
        ) : (
          <div className="w-full overflow-x-auto rounded-2xl border border-slate-200/80">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50/90 border-b border-slate-200 text-[11px]">
                {/* Row 1: TL Group Headers */}
                <tr className="border-b border-slate-200/80">
                  <th
                    rowSpan={2}
                    className="py-3 px-4 font-bold text-slate-700 uppercase tracking-wider sticky left-0 bg-slate-50 z-10 border-r border-slate-200 whitespace-nowrap"
                  >
                    Ageing
                  </th>
                  {(data?.ageingMatrix.tlGroups || []).map((tl) => (
                    <th
                      key={tl.tlId}
                      colSpan={tl.teamMembers.length}
                      className="py-2 px-3 text-center font-bold text-purple-800 bg-purple-50/60 border-r border-slate-200 whitespace-nowrap"
                    >
                      TL: {tl.tlName}
                    </th>
                  ))}
                  <th
                    rowSpan={2}
                    className="py-3 px-4 text-right font-bold text-slate-900 uppercase tracking-wider bg-slate-100/80 whitespace-nowrap"
                  >
                    Total Counts
                  </th>
                </tr>
                {/* Row 2: TM Sub-Columns */}
                <tr>
                  {(data?.ageingMatrix.tlGroups || []).flatMap((tl) =>
                    tl.teamMembers.map((tm) => (
                      <th
                        key={tm.cellKey}
                        className="py-2 px-3 text-center font-semibold text-slate-600 border-r border-slate-200/70 whitespace-nowrap"
                      >
                        {tm.tmName}
                      </th>
                    ))
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {(data?.ageingMatrix.rows || []).map((row) => (
                  <tr key={row.bucketKey} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-semibold text-slate-800 sticky left-0 bg-white z-10 border-r border-slate-200 whitespace-nowrap">
                      {row.label}
                    </td>
                    {(data?.ageingMatrix.tlGroups || []).flatMap((tl) =>
                      tl.teamMembers.map((tm) => {
                        const count = row.cells[tm.cellKey] || 0;
                        return (
                          <td
                            key={`${row.bucketKey}-${tm.cellKey}`}
                            className="py-2.5 px-3 text-center border-r border-slate-100 tabular-nums"
                          >
                            {count > 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openDrillDown(
                                    `${tm.tmName} • ${row.label}`,
                                    `TL: ${tl.tlName} | Ageing: ${row.label} (${row.severity})`,
                                    (r) =>
                                      ageingScopedPredicate(r) &&
                                      r.ageingBucketKey === row.bucketKey &&
                                      r.tlId === tl.tlId &&
                                      r.tmId === tm.tmId
                                  )
                                }
                                className="inline-flex items-center justify-center min-w-[28px] h-6 px-2 rounded-lg bg-sky-50 hover:bg-sky-600 text-sky-800 hover:text-white font-bold transition-colors cursor-pointer"
                              >
                                {count}
                              </button>
                            ) : (
                              <span className="text-slate-300">0</span>
                            )}
                          </td>
                        );
                      })
                    )}
                    <td className="py-2.5 px-4 text-right font-bold bg-slate-50/60 tabular-nums">
                      {row.rowTotal > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            openDrillDown(
                              `Total • ${row.label}`,
                              `All ${teamType} cases aged ${row.label}`,
                              (r) => ageingScopedPredicate(r) && r.ageingBucketKey === row.bucketKey
                            )
                          }
                          className="inline-flex items-center justify-center min-w-[32px] h-6 px-2 rounded-lg bg-slate-900 text-white hover:bg-slate-700 font-bold cursor-pointer"
                        >
                          {row.rowTotal}
                        </button>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                  </tr>
                ))}

                {/* Bottom Grand Total Row */}
                <tr className="bg-slate-100/90 font-bold border-t-2 border-slate-200">
                  <td className="py-3 px-4 text-slate-900 sticky left-0 bg-slate-100 z-10 border-r border-slate-200 whitespace-nowrap">
                    Grand Total
                  </td>
                  {(data?.ageingMatrix.tlGroups || []).flatMap((tl) =>
                    tl.teamMembers.map((tm) => {
                      const colTot = data?.ageingMatrix.columnTotals[tm.cellKey] || 0;
                      return (
                        <td
                          key={`total-${tm.cellKey}`}
                          className="py-3 px-3 text-center border-r border-slate-200/70 tabular-nums"
                        >
                          {colTot > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                openDrillDown(
                                  `${tm.tmName} — All Ageing Buckets`,
                                  `TL: ${tl.tlName} | All ${teamType} cases`,
                                  (r) =>
                                    ageingScopedPredicate(r) &&
                                    r.tlId === tl.tlId &&
                                    r.tmId === tm.tmId
                                )
                              }
                              className="text-slate-900 hover:text-sky-700 underline cursor-pointer"
                            >
                              {colTot}
                            </button>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                      );
                    })
                  )}
                  <td className="py-3 px-4 text-right tabular-nums text-slate-900">
                    {data?.ageingMatrix.grandTotal ?? 0}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* =========================================================================
          SECTION 5: ALL-OVER PENDING CASES SCHEME-WISE (STAGE-BASED RULES)
         ========================================================================= */}
      <div className="rounded-3xl bg-white/85 backdrop-blur-xl p-6 border border-slate-200/80 shadow-xs space-y-5">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-sm font-bold text-slate-900">
            All-Over Pending Cases — Scheme-Wise ({teamType})
          </h3>
          <p className="text-[11px] text-slate-500">
            Exact stage-based Pending vs. Completed classification • Click any Completed or Pending count to inspect records
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Scheme Table (7 cols) */}
          <div className="lg:col-span-7 overflow-x-auto rounded-2xl border border-slate-200/80 max-h-[380px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-50/95 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4">Scheme Name</th>
                  <th className="py-3 px-4 text-right">Completed</th>
                  <th className="py-3 px-4 text-right">Pending Cases</th>
                  <th className="py-3 px-4 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {(data?.schemeSummary || []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-400">
                      No schemes found for {teamType}.
                    </td>
                  </tr>
                ) : (
                  (data?.schemeSummary || []).map((row) => (
                    <tr key={row.schemeKey} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 font-semibold text-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            openDrillDown(
                              `${row.schemeName} — All Cases`,
                              `${teamType} • ${row.totalCount} total cases`,
                              (r) => normalizeSchemeKey(r.serviceName) === row.schemeKey
                            )
                          }
                          className="text-left hover:text-sky-700 hover:underline cursor-pointer"
                        >
                          {row.schemeName}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {row.completedCount > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              openDrillDown(
                                `${row.schemeName} — Completed Cases`,
                                `${teamType} • Stage-classified as Completed`,
                                (r) =>
                                  normalizeSchemeKey(r.serviceName) === row.schemeKey && !r.isPending
                              )
                            }
                            className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white font-bold transition-colors cursor-pointer"
                          >
                            {row.completedCount}
                          </button>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {row.pendingCount > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              openDrillDown(
                                `${row.schemeName} — Pending Cases`,
                                `${teamType} • Stage-classified as Pending`,
                                (r) =>
                                  normalizeSchemeKey(r.serviceName) === row.schemeKey && r.isPending
                              )
                            }
                            className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white font-bold transition-colors cursor-pointer"
                          >
                            {row.pendingCount}
                          </button>
                        ) : (
                          <span className="text-slate-300">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-slate-700 tabular-nums">
                        {row.totalCount}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Slim Pill Stacked Bar Chart (5 cols) */}
          <div className="lg:col-span-5 h-[380px] rounded-2xl border border-slate-200/80 bg-slate-50/40 p-3">
            {schemeChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No chart data available.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={schemeChartData}
                  layout="vertical"
                  barSize={12}
                  margin={{ top: 8, right: 28, left: 8, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id="schemeCompletedGrad" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#34D399" />
                      <stop offset="100%" stopColor="#059669" />
                    </linearGradient>
                    <linearGradient id="schemePendingGrad" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#FB7185" />
                      <stop offset="100%" stopColor="#E11D48" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10, fill: "#64748B" }} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="schemeName"
                    width={160}
                    tick={{ fontSize: 10, fill: "#334155", fontWeight: 500 }}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      borderColor: "#E2E8F0",
                      backgroundColor: "rgba(255,255,255,0.96)",
                      backdropFilter: "blur(8px)",
                      fontSize: 12,
                      boxShadow: "0 10px 25px rgba(15,23,42,0.08)",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="Completed"
                    stackId="a"
                    fill="url(#schemeCompletedGrad)"
                    radius={[6, 0, 0, 6]}
                    cursor="pointer"
                    onClick={(entry) => {
                      const row = (entry as unknown as {
                        payload?: { schemeKey?: string; schemeName?: string };
                      })?.payload;
                      if (row?.schemeKey) {
                        openDrillDown(
                          `${row.schemeName} — Completed Cases`,
                          `${teamType} • Stage-classified as Completed`,
                          (r) =>
                            normalizeSchemeKey(r.serviceName) === row.schemeKey && !r.isPending
                        );
                      }
                    }}
                  />
                  <Bar
                    dataKey="Pending"
                    stackId="a"
                    fill="url(#schemePendingGrad)"
                    radius={[0, 6, 6, 0]}
                    cursor="pointer"
                    onClick={(entry) => {
                      const row = (entry as unknown as {
                        payload?: { schemeKey?: string; schemeName?: string };
                      })?.payload;
                      if (row?.schemeKey) {
                        openDrillDown(
                          `${row.schemeName} — Pending Cases`,
                          `${teamType} • Stage-classified as Pending`,
                          (r) =>
                            normalizeSchemeKey(r.serviceName) === row.schemeKey && r.isPending
                        );
                      }
                    }}
                  >
                    <LabelList
                      dataKey="Total"
                      position="right"
                      style={{ fontSize: 10, fontWeight: 700, fill: "#334155" }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Universal Clickable Case Records Drill-Down Modal */}
      <OperationsCaseDrillDownModal
        open={drillModal.open}
        onOpenChange={(open) => setDrillModal((prev) => ({ ...prev, open }))}
        title={drillModal.title}
        subtitle={drillModal.subtitle}
        records={drillModal.records}
      />
    </div>
  );
}
