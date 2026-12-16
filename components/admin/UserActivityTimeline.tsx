"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  History,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Undo2,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export interface ActivityEmployeeOption {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  designation: string;
  status?: string;
}

interface ActivityChange {
  field: string;
  from: unknown;
  to: unknown;
}

interface TimelineEvent {
  id: string;
  actorId?: string | null;
  actorName: string;
  actorDepartment?: string | null;
  actorRole?: string | null;
  suite: string;
  module: string;
  action: string;
  entityId: string | null;
  entityRef: string | null;
  summary: string;
  metadata: {
    changes?: ActivityChange[];
    href?: string;
    amount?: number;
    clientName?: string;
    [key: string]: unknown;
  } | null;
  createdAt: string;
  source: "LIVE_LOG" | "HISTORICAL";
}

interface SuiteCounts {
  ALL: number;
  CRM: number;
  HRMS: number;
  CHAT_AUTH: number;
}

const CRM_MODULES = [
  { key: "DEALS", label: "Deals" },
  { key: "LEADS", label: "Leads" },
  { key: "PROSPECTS", label: "Prospects" },
  { key: "SALES_FUNNEL", label: "Sales Funnel" },
  { key: "QUOTATIONS", label: "Quotations" },
  { key: "PAYMENTS", label: "Payment Records" },
  { key: "OPERATIONS", label: "Internal Operations" },
  { key: "TASKS", label: "Tasks" },
  { key: "CLIENTS", label: "Clients" },
  { key: "COMPANIES", label: "Companies" },
];

const HRMS_MODULES = [
  { key: "ATTENDANCE", label: "Attendance" },
  { key: "LEAVE", label: "Leave" },
  { key: "DIRECTORY", label: "Directory & Profile" },
  { key: "REIMBURSEMENTS", label: "Reimbursements" },
  { key: "HELPDESK", label: "Helpdesk" },
  { key: "RESIGNATIONS", label: "Resignations" },
];

function getIstDateKey(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function formatDateHeader(dateKey: string): string {
  if (!dateKey) return "Unknown Date";
  const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const yesterdayDt = new Date(Date.now() - 86400_000);
  const yesterdayKey = yesterdayDt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  const [y, m, d] = dateKey.split("-").map(Number);
  const displayDate = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  if (dateKey === todayKey) return `Today — ${displayDate}`;
  if (dateKey === yesterdayKey) return `Yesterday — ${displayDate}`;
  return displayDate;
}

function formatIstTime(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function getActionStyle(action: string): {
  dotBg: string;
  badgeClass: string;
  Icon: typeof Plus;
} {
  const a = action.toUpperCase();
  if (a === "CREATED" || a === "VERIFIED" || a === "COMPLETED") {
    return {
      dotBg: "bg-emerald-500 text-white ring-4 ring-emerald-50",
      badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      Icon: a === "CREATED" ? Plus : CheckCircle2,
    };
  }
  if (a === "BACK_TO_LEGAL" || a === "DELETED") {
    return {
      dotBg: "bg-rose-500 text-white ring-4 ring-rose-50",
      badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
      Icon: a === "DELETED" ? Trash2 : Undo2,
    };
  }
  if (a === "STARTED" || a === "CLOCKED_IN" || a === "CLOCKED_OUT" || a === "LOGIN") {
    return {
      dotBg: "bg-sky-500 text-white ring-4 ring-sky-50",
      badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
      Icon: a === "STARTED" ? Play : Clock,
    };
  }
  return {
    dotBg: "bg-[#F0944D] text-white ring-4 ring-orange-50",
    badgeClass: "bg-orange-50 text-[#C66318] border-orange-200",
    Icon: a === "UPDATED" ? Pencil : ArrowRight,
  };
}

function getSuiteBadgeClass(suite: string): string {
  if (suite === "CRM") return "bg-orange-50 text-[#C66318] border-orange-200";
  if (suite === "HRMS") return "bg-sky-50 text-sky-700 border-sky-200";
  return "bg-violet-50 text-violet-700 border-violet-200";
}

interface UserActivityTimelineProps {
  employees: ActivityEmployeeOption[];
}

export function UserActivityTimeline({ employees }: UserActivityTimelineProps) {
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("ALL");
  const [empDropdownOpen, setEmpDropdownOpen] = useState(false);
  const [empSearch, setEmpSearch] = useState("");
  const empDropdownRef = useRef<HTMLDivElement>(null);
  const empSearchInputRef = useRef<HTMLInputElement>(null);

  const [suiteFilter, setSuiteFilter] = useState<"ALL" | "CRM" | "HRMS" | "CHAT_AUTH">("ALL");
  const [moduleFilter, setModuleFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");

  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [suiteCounts, setSuiteCounts] = useState<SuiteCounts>({
    ALL: 0,
    CRM: 0,
    HRMS: 0,
    CHAT_AUTH: 0,
  });
  const [moduleCounts, setModuleCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [expandedDiffIds, setExpandedDiffIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!empDropdownOpen) return;
    requestAnimationFrame(() => empSearchInputRef.current?.focus());
    const handleOutside = (e: MouseEvent) => {
      if (empDropdownRef.current && !empDropdownRef.current.contains(e.target as Node)) {
        setEmpDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEmpDropdownOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [empDropdownOpen]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) => {
      const fullName = `${e.firstName} ${e.lastName}`.toLowerCase();
      return (
        fullName.includes(q) ||
        e.employeeId.toLowerCase().includes(q) ||
        e.workEmail.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q)
      );
    });
  }, [employees, empSearch]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmployeeId) || null,
    [employees, selectedEmployeeId]
  );

  const fetchActivity = useCallback(async () => {
    if (!selectedEmployeeId) {
      setEvents([]);
      setSuiteCounts({ ALL: 0, CRM: 0, HRMS: 0, CHAT_AUTH: 0 });
      setModuleCounts({});
      return;
    }

    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("userId", selectedEmployeeId);
      params.set("suite", suiteFilter);
      params.set("module", moduleFilter);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());

      const res = await fetch(`/api/settings/user-activity?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to load user activity.");
        return;
      }
      setEvents(json.events || []);
      setSuiteCounts(json.suiteCounts || { ALL: 0, CRM: 0, HRMS: 0, CHAT_AUTH: 0 });
      setModuleCounts(json.moduleCounts || {});
    } catch {
      toast.error("Network error loading user activity timeline.");
    } finally {
      setLoading(false);
    }
  }, [selectedEmployeeId, suiteFilter, moduleFilter, fromDate, toDate, searchQuery]);

  useEffect(() => {
    fetchActivity();
  }, [fetchActivity]);

  const groupedByDate = useMemo(() => {
    const groups: { dateKey: string; label: string; items: TimelineEvent[] }[] = [];
    const indexByDate = new Map<string, number>();
    for (const evt of events) {
      const key = getIstDateKey(evt.createdAt);
      const existingIdx = indexByDate.get(key);
      if (existingIdx !== undefined) {
        groups[existingIdx].items.push(evt);
      } else {
        indexByDate.set(key, groups.length);
        groups.push({ dateKey: key, label: formatDateHeader(key), items: [evt] });
      }
    }
    return groups;
  }, [events]);

  const toggleDiff = (id: string) => {
    setExpandedDiffIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      {/* Top Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center gap-3">
          {/* Searchable Employee Selector */}
          <div className="relative min-w-[280px] flex-1 max-w-md" ref={empDropdownRef}>
            <button
              type="button"
              onClick={() => setEmpDropdownOpen((p) => !p)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-[#FCFAF7] hover:border-[#F0944D]/60 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              {selectedEmployeeId === "ALL" ? (
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-6 h-6 rounded-full bg-slate-900 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                    ALL
                  </div>
                  <div className="min-w-0 truncate">
                    <span className="text-xs font-semibold text-slate-900">
                      All Employees
                    </span>
                    <span className="text-[11px] text-slate-500 ml-1.5">
                      • Whole Team ({employees.length})
                    </span>
                  </div>
                </div>
              ) : selectedEmployee ? (
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-6 h-6 rounded-full bg-orange-100 text-[#C66318] text-[10px] font-bold flex items-center justify-center shrink-0">
                    {selectedEmployee.firstName[0]}
                    {selectedEmployee.lastName[0]}
                  </div>
                  <div className="min-w-0 truncate">
                    <span className="text-xs font-semibold text-slate-900">
                      {selectedEmployee.firstName} {selectedEmployee.lastName}
                    </span>
                    <span className="text-[11px] text-slate-500 ml-1.5">
                      • {selectedEmployee.department} • {selectedEmployee.designation}
                    </span>
                  </div>
                </div>
              ) : (
                <span className="text-xs text-slate-500 flex items-center gap-2">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  Select Employee...
                </span>
              )}
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            </button>

            {empDropdownOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-full min-w-[320px] rounded-2xl bg-white border border-slate-200 shadow-xl z-50 overflow-hidden">
                <div className="p-2 border-b border-slate-100 bg-[#FCFAF7]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      ref={empSearchInputRef}
                      type="text"
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                      placeholder="Search employee by name, ID, dept..."
                      className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#F0944D]/30"
                    />
                    {empSearch && (
                      <button
                        type="button"
                        onClick={() => setEmpSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedEmployeeId("ALL");
                      setEmpDropdownOpen(false);
                      setEmpSearch("");
                    }}
                    className={`w-full px-3 py-2.5 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                      selectedEmployeeId === "ALL" ? "bg-orange-50/80" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="w-7 h-7 rounded-full bg-slate-900 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                      ALL
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-900">
                        All Employees
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Unified chronological timeline across all staff
                      </div>
                    </div>
                  </button>
                  {filteredEmployees.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No matching employees found.
                    </div>
                  ) : (
                    filteredEmployees.map((emp) => {
                      const isSelected = emp.id === selectedEmployeeId;
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          onClick={() => {
                            setSelectedEmployeeId(emp.id);
                            setEmpDropdownOpen(false);
                            setEmpSearch("");
                          }}
                          className={`w-full px-3 py-2 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                            isSelected ? "bg-orange-50/80" : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="w-7 h-7 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold flex items-center justify-center shrink-0">
                            {emp.firstName[0]}
                            {emp.lastName[0]}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 truncate">
                                {emp.firstName} {emp.lastName}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                {emp.employeeId}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {emp.department} • {emp.designation}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Search box */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search deal #, receipt #, client, or action..."
              className="h-10 pl-8 text-xs rounded-xl bg-white border-slate-200"
            />
          </div>

          {/* Date Range */}
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-10 px-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
              aria-label="From date"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-10 px-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
              aria-label="To date"
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fetchActivity}
            disabled={loading || !selectedEmployeeId}
            className="h-10 px-3.5 rounded-xl text-xs font-semibold gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            REFRESH
          </Button>
        </div>

        {/* Suite Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          {[
            { key: "ALL" as const, label: "All Activity", count: suiteCounts.ALL },
            { key: "CRM" as const, label: "CRM", count: suiteCounts.CRM },
            { key: "HRMS" as const, label: "HRMS", count: suiteCounts.HRMS },
            { key: "CHAT_AUTH" as const, label: "Chat & Auth", count: suiteCounts.CHAT_AUTH },
          ].map((tab) => {
            const active = suiteFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setSuiteFilter(tab.key);
                  setModuleFilter("ALL");
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-[#FCFAF7] text-slate-600 border border-slate-200 hover:bg-slate-100"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                    active ? "bg-white/20 text-white" : "bg-slate-200/70 text-slate-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Module Sub-Pills */}
        {(suiteFilter === "ALL" || suiteFilter === "CRM") && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setModuleFilter("ALL")}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                moduleFilter === "ALL"
                  ? "bg-[#F0944D] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              All {suiteFilter === "CRM" ? "CRM" : "Modules"}
            </button>
            {CRM_MODULES.map((m) => {
              const cnt = moduleCounts[m.key] || 0;
              const active = moduleFilter === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setModuleFilter(m.key)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-[#F0944D] text-white font-semibold"
                      : "bg-slate-100 text-slate-700 hover:bg-orange-50 hover:text-[#C66318]"
                  }`}
                >
                  {m.label} ({cnt})
                </button>
              );
            })}
          </div>
        )}

        {suiteFilter === "HRMS" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setModuleFilter("ALL")}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                moduleFilter === "ALL"
                  ? "bg-[#F0944D] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              All HRMS
            </button>
            {HRMS_MODULES.map((m) => {
              const cnt = moduleCounts[m.key] || 0;
              const active = moduleFilter === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setModuleFilter(m.key)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-[#F0944D] text-white font-semibold"
                      : "bg-slate-100 text-slate-700 hover:bg-sky-50 hover:text-sky-700"
                  }`}
                >
                  {m.label} ({cnt})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Chronological Timeline Feed */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
        {!selectedEmployeeId ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-orange-50 text-[#F0944D] flex items-center justify-center mx-auto">
              <Activity className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-800">
              Select an employee to inspect their chronological activity timeline
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              View every Deal, Lead, Payment, Operation, Task, Attendance punch, Leave request, and Chat action performed by an employee across BharatEdge.
            </p>
          </div>
        ) : loading ? (
          <div className="py-16 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#F0944D]" />
            Loading chronological timeline...
          </div>
        ) : groupedByDate.length === 0 ? (
          <div className="py-14 text-center space-y-1.5">
            <History className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              No activity found for the selected filters
            </p>
            <p className="text-xs text-slate-400">
              Try switching to All Activity or clearing the search/date range.
            </p>
          </div>
        ) : (
          <div className="space-y-7">
            {groupedByDate.map((group) => (
              <div key={group.dateKey} className="space-y-3">
                {/* Date Divider */}
                <div className="sticky top-0 z-10 py-1 bg-white/95 backdrop-blur-xs">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700">
                    <Clock className="w-3 h-3 text-[#F0944D]" />
                    {group.label}
                  </span>
                </div>

                {/* Vertical Connector Rail */}
                <div className="border-l-2 border-slate-200 ml-4 pl-6 space-y-4">
                  {group.items.map((evt) => {
                    const { dotBg, badgeClass, Icon } = getActionStyle(evt.action);
                    const changes = Array.isArray(evt.metadata?.changes)
                      ? evt.metadata.changes
                      : [];
                    const isDiffOpen = expandedDiffIds.has(evt.id);
                    const href =
                      typeof evt.metadata?.href === "string" ? evt.metadata.href : null;

                    return (
                      <div key={evt.id} className="relative">
                        {/* Timeline Node Dot */}
                        <div
                          className={`absolute -left-[33px] top-4 w-4 h-4 rounded-full flex items-center justify-center ${dotBg}`}
                        >
                          <Icon className="w-2.5 h-2.5" />
                        </div>

                        {/* Timeline Event Card */}
                        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-2xs hover:border-slate-300 transition-colors space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {evt.actorName && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (evt.actorId) setSelectedEmployeeId(evt.actorId);
                                  }}
                                  title={
                                    evt.actorId
                                      ? `Filter timeline to ${evt.actorName}`
                                      : evt.actorName
                                  }
                                  className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-[#C66318] font-medium px-2.5 py-0.5 rounded-full text-xs transition-colors cursor-pointer"
                                >
                                  <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold inline-flex items-center justify-center">
                                    {evt.actorName
                                      .split(" ")
                                      .map((p) => p[0])
                                      .slice(0, 2)
                                      .join("")
                                      .toUpperCase()}
                                  </span>
                                  <span>{evt.actorName}</span>
                                </button>
                              )}
                              <Badge
                                variant="outline"
                                className={`text-[10px] font-bold uppercase ${getSuiteBadgeClass(evt.suite)}`}
                              >
                                {evt.suite} • {evt.module.replace(/_/g, " ")}
                              </Badge>
                              <Badge
                                variant="outline"
                                className={`text-[10px] font-semibold uppercase ${badgeClass}`}
                              >
                                {evt.action.replace(/_/g, " ")}
                              </Badge>
                            </div>
                            <span className="text-[11px] font-medium text-slate-500">
                              {formatIstTime(evt.createdAt)} IST
                            </span>
                          </div>

                          <div className="text-xs text-slate-800 leading-relaxed flex flex-wrap items-center gap-2">
                            <span>{evt.summary}</span>
                            {evt.entityRef &&
                              (href ? (
                                <Link
                                  href={href}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FCFAF7] border border-slate-200 text-[11px] font-semibold text-slate-700 hover:border-[#F0944D] hover:text-[#C66318] transition-colors"
                                >
                                  <span>{evt.entityRef}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </Link>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700">
                                  {evt.entityRef}
                                </span>
                              ))}
                          </div>

                          {changes.length > 0 && (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() => toggleDiff(evt.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                {isDiffOpen ? (
                                  <ChevronDown className="w-3 h-3" />
                                ) : (
                                  <ChevronRight className="w-3 h-3" />
                                )}
                                View Field Changes ({changes.length})
                              </button>
                              {isDiffOpen && (
                                <div className="mt-2 rounded-lg bg-[#FCFAF7] border border-slate-200/80 p-2.5 space-y-1">
                                  {changes.map((ch, idx) => (
                                    <div
                                      key={idx}
                                      className="text-[11px] flex flex-wrap items-center gap-1.5 text-slate-700"
                                    >
                                      <span className="font-semibold">{ch.field}:</span>
                                      <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 line-through">
                                        {String(ch.from ?? "—")}
                                      </span>
                                      <span className="text-slate-400">→</span>
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium">
                                        {String(ch.to ?? "—")}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
