"use client";

import { useState, useTransition, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar as CalendarIcon,
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  UserX,
  Layers,
  Eye,
  UploadCloud,
  PauseCircle,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import AttendanceDetailModal from "@/components/attendance/AttendanceDetailModal";
import BulkImportWizard from "@/components/shared/BulkImportWizard";
import BulkExportMenu from "@/components/shared/BulkExportMenu";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";
import {
  AttendanceRecordRow,
  getAttendanceReportAction,
  exportAttendanceCSVAction,
} from "@/lib/actions/attendance";
import { DEPARTMENT_FILTER_TABS } from "@/lib/constants/departments";
import { ATTENDANCE_STATUS_UPDATED_EVENT } from "@/lib/hrms/portal-activity";
import { formatTrackerDuration } from "@/lib/hrms/attendance-duration";

function getIstDateString(date = new Date()): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

interface AttendanceReportViewProps {
  initialRecords: AttendanceRecordRow[];
  initialTotal: number;
  initialStats: {
    totalEmployees: number;
    activeNow: number;
    inMeetingNow?: number;
    onBreakNow?: number;
    idleNow: number;
    clockedOut: number;
    avgWorkingHours: number;
  };
  isSelfService?: boolean;
}

const DEPARTMENTS = DEPARTMENT_FILTER_TABS;

const STATUS_OPTIONS = [
  { value: "ALL", label: "All Statuses" },
  { value: "ACTIVE", label: "Active (Working)" },
  { value: "ON_BREAK", label: "On Break" },
  { value: "MEETING_MODE", label: "Meeting Mode" },
  { value: "IDLE", label: "Idle (Paused)" },
  { value: "CLOCKED_OUT", label: "Clocked Out" },
];

export default function AttendanceReportView({
  initialRecords,
  initialTotal,
  initialStats,
  isSelfService = false,
}: AttendanceReportViewProps) {
  const [records, setRecords] = useState<AttendanceRecordRow[]>(initialRecords);
  const [total, setTotal] = useState(initialTotal);
  const [stats, setStats] = useState(initialStats);

  // Filters state
  const [search, setSearch] = useState("");
  const [selectedDept, setSelectedDept] = useState("ALL");
  const [selectedStatus, setSelectedStatus] = useState("ALL");
  const [datePreset, setDatePreset] = useState<"today" | "yesterday" | "last7" | "all">("today");
  const [startDate, setStartDate] = useState(() => getIstDateString());
  const [endDate, setEndDate] = useState(() => getIstDateString());

  const router = useRouter();
  const isSuperAdmin = useIsSuperAdmin();
  const { can } = usePermissions();
  const canImportAttendance = can("HRMS", "attendance", "canImport");
  const canExportAttendance = can("HRMS", "attendance", "canExport");
  const canBulkDeleteAttendance = isSuperAdmin && can("HRMS", "attendance", "canDelete");
  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const {
    selectedIds: selectedRecordIds,
    setSelectedIds: setSelectedRecordIds,
    selectAllFiltered,
    setSelectAllFiltered,
    isDeleting: isBulkDeleting,
    toggleOne: toggleAttendanceOne,
    togglePageAll: toggleAttendanceAll,
    clearSelection: clearAttendanceSelection,
    getPageSelectionState: getAttendanceSelectionState,
    runBulkDelete: runAttendanceBulkDelete,
  } = useSuperAdminBulkSelect();
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [viewRecord, setViewRecord] = useState<AttendanceRecordRow | null>(null);
  const pageSize = 10;
  const [isPending, startTransition] = useTransition();
  const [isExporting, setIsExporting] = useState(false);

  // Fetch filtered data
  const refetchData = useCallback(
    (
      p = currentPage,
      dept = selectedDept,
      stat = selectedStatus,
      q = search,
      start = startDate,
      end = endDate
    ) => {
      startTransition(async () => {
        const res = await getAttendanceReportAction({
          page: p,
          pageSize,
          department: dept,
          status: stat,
          search: q,
          startDate: start || undefined,
          endDate: end || undefined,
        });

        if (res.success && res.data) {
          setRecords(res.data.records);
          setTotal(res.data.total);
          setStats(res.data.stats);
          setCurrentPage(res.data.page);
        }
      });
    },
    [currentPage, selectedDept, selectedStatus, search, startDate, endDate]
  );

  // Keep table & Total Working Hours synced live with tracker transitions and every 60s
  useEffect(() => {
    const handleSync = () => {
      refetchData(currentPage);
    };

    window.addEventListener(ATTENDANCE_STATUS_UPDATED_EVENT, handleSync);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        handleSync();
      }
    }, 30_000);

    return () => {
      window.removeEventListener(ATTENDANCE_STATUS_UPDATED_EVENT, handleSync);
      clearInterval(interval);
    };
  }, [refetchData, currentPage]);

  // Date preset handler (IST calendar boundaries)
  const handleDatePresetChange = (preset: "today" | "yesterday" | "last7" | "all") => {
    setDatePreset(preset);
    const today = new Date();
    let start = "";
    let end = getIstDateString(today);

    if (preset === "today") {
      start = end;
    } else if (preset === "yesterday") {
      const y = new Date(today.getTime() - 24 * 60 * 60 * 1000);
      start = getIstDateString(y);
      end = start;
    } else if (preset === "last7") {
      const d7 = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);
      start = getIstDateString(d7);
    } else if (preset === "all") {
      start = "";
      end = "";
    }

    setStartDate(start);
    setEndDate(end);
    refetchData(1, selectedDept, selectedStatus, search, start, end);
  };

  // CSV Export handler
  const handleExportCSV = async () => {
    try {
      setIsExporting(true);
      const res = await exportAttendanceCSVAction({
        department: selectedDept,
        status: selectedStatus,
        search,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });

      if (res.success && res.data) {
        const { csvContent, filename } = res.data;
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.setAttribute("download", filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      console.error("Export error:", e);
    } finally {
      setIsExporting(false);
    }
  };

  // Time format helper
  const formatTime = (isoString?: string | null) => {
    if (!isoString) return "--:--";
    const d = new Date(isoString);
    return d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  // Format hours & minutes
  const formatHoursDisplay = (hoursDecimal: number) => {
    const totalMinutes = Math.round(hoursDecimal * 60);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `${h}h ${m}m (${hoursDecimal.toFixed(1)} hrs)`;
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return dateStr;
    }
  };

  const totalPages = Math.ceil(total / pageSize) || 1;

  // Personal metrics for self-service view
  const totalPersonalHours = records.reduce((acc, r) => acc + (r.totalActiveHours || 0), 0);
  const avgPersonalHours = records.length > 0 ? (totalPersonalHours / records.length).toFixed(1) : "0.0";
  const activeMeetingsCount = records.filter((r) => r.currentStatus === "MEETING_MODE").length;

  return (
    <PermissionGuard product="HRMS" moduleKey="attendance">
    <div className="space-y-6">
      {/* 1. Light Glassmorphic Summary Statistic Cards */}
      {isSelfService ? (
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Days Logged */}
          <div className="p-5 rounded-[26px] bg-white/75 backdrop-blur-xl border border-white/80 shadow-[0_8px_30px_rgba(0,0,0,0.02)]">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Days Logged</span>
              <Layers className="h-4 w-4 text-[#588594]" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {total}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 font-medium">Recorded shift dates</p>
          </div>

          {/* Total Active Hours */}
          <div className="p-5 rounded-[26px] bg-[#EBF3F6]/85 backdrop-blur-xl border border-[#ACCAD5]/60 shadow-[0_8px_30px_rgba(0,0,0,0.02)]">
            <div className="flex items-center justify-between text-xs font-semibold text-[#3D6472] mb-1">
              <span>Total Active Hours</span>
              <Clock className="h-4 w-4 text-[#588594]" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#274854] tracking-tight">
              {totalPersonalHours.toFixed(1)}h
            </div>
            <p className="text-[11px] text-[#588594] mt-1 font-medium">Net logged working hours</p>
          </div>

          {/* Average Shift Hours */}
          <div className="p-5 rounded-[26px] bg-white/75 backdrop-blur-xl border border-white/80 shadow-[0_8px_30px_rgba(0,0,0,0.02)]">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Avg Shift Hours</span>
              <Clock className="h-4 w-4 text-slate-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              {avgPersonalHours}h
            </div>
            <p className="text-[11px] text-slate-400 mt-1 font-medium">Per logged shift date</p>
          </div>

          {/* Meeting Mode Sessions */}
          <div className="p-5 rounded-[26px] bg-emerald-50/85 backdrop-blur-xl border border-emerald-300 shadow-[0_8px_30px_rgba(0,0,0,0.02)]">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 mb-1">
              <span>Client Meeting Logs</span>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600"></span>
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-950 tracking-tight">
              {activeMeetingsCount}
            </div>
            <p className="text-[11px] text-emerald-700 mt-1 font-medium">Meeting Mode records</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {/* Total Staff */}
          <button
            type="button"
            onClick={() => {
              setSelectedStatus("ALL");
              refetchData(1, selectedDept, "ALL");
            }}
            className="text-left p-4 rounded-[24px] bg-white/75 backdrop-blur-xl border border-white/80 shadow-[0_8px_30px_rgba(0,0,0,0.02)] hover:border-slate-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Total Staff</span>
              <Layers className="h-4 w-4 text-[#588594]" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {stats.totalEmployees}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 font-medium">Configured workforce</p>
          </button>

          {/* Currently Active (Brand Cyan Accent #ACCAD5) */}
          <button
            type="button"
            onClick={() => {
              const next = selectedStatus === "ACTIVE" ? "ALL" : "ACTIVE";
              setSelectedStatus(next);
              refetchData(1, selectedDept, next);
            }}
            className="text-left p-4 rounded-[24px] bg-[#EBF3F6]/85 backdrop-blur-xl border border-[#ACCAD5]/60 shadow-[0_8px_30px_rgba(0,0,0,0.02)] hover:border-[#588594] transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#3D6472] mb-1">
              <span>Currently Active</span>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#588594] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#588594]"></span>
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#274854] tracking-tight tabular-nums">
              {stats.activeNow}
            </div>
            <p className="text-[11px] text-[#588594] mt-1 font-medium">Active (Working)</p>
          </button>

          {/* In Meeting (Meeting Mode) */}
          <button
            type="button"
            onClick={() => {
              const next = selectedStatus === "MEETING_MODE" ? "ALL" : "MEETING_MODE";
              setSelectedStatus(next);
              refetchData(1, selectedDept, next);
            }}
            className="text-left p-4 rounded-[24px] bg-emerald-50/85 backdrop-blur-xl border border-emerald-200/80 shadow-[0_8px_30px_rgba(0,0,0,0.02)] hover:border-emerald-400 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 mb-1">
              <span>In Meeting</span>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600"></span>
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-900 tracking-tight tabular-nums">
              {stats.inMeetingNow ?? 0}
            </div>
            <p className="text-[11px] text-emerald-700 mt-1 font-medium">
              {stats.inMeetingNow ?? 0} In Meeting
            </p>
          </button>

          {/* On Break */}
          <button
            type="button"
            onClick={() => {
              const next = selectedStatus === "ON_BREAK" ? "ALL" : "ON_BREAK";
              setSelectedStatus(next);
              refetchData(1, selectedDept, next);
            }}
            className="text-left p-4 rounded-[24px] bg-amber-50/85 backdrop-blur-xl border border-amber-200/80 shadow-[0_8px_30px_rgba(0,0,0,0.02)] hover:border-amber-400 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-amber-800 mb-1">
              <span>On Break</span>
              <Coffee className="h-4 w-4 text-amber-600" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-amber-900 tracking-tight tabular-nums">
              {stats.onBreakNow ?? 0}
            </div>
            <p className="text-[11px] text-amber-700 mt-1 font-medium">Scheduled break</p>
          </button>

          {/* Idle / Paused (Brand Sunset Amber Accent #F0944D) */}
          <button
            type="button"
            onClick={() => {
              const next = selectedStatus === "IDLE" ? "ALL" : "IDLE";
              setSelectedStatus(next);
              refetchData(1, selectedDept, next);
            }}
            className="text-left p-4 rounded-[24px] bg-[#FDEFE6]/85 backdrop-blur-xl border border-[#F0944D]/35 shadow-[0_8px_30px_rgba(0,0,0,0.02)] hover:border-[#F0944D] transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#C66318] mb-1">
              <span>Idle / Paused</span>
              <Coffee className="h-4 w-4 text-[#F0944D]" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#9C4206] tracking-tight tabular-nums">
              {stats.idleNow}
            </div>
            <p className="text-[11px] text-[#C66318] mt-1 font-medium">&gt; 20m inactivity</p>
          </button>

          {/* Clocked Out / Off */}
          <button
            type="button"
            onClick={() => {
              const next = selectedStatus === "CLOCKED_OUT" ? "ALL" : "CLOCKED_OUT";
              setSelectedStatus(next);
              refetchData(1, selectedDept, next);
            }}
            className="text-left p-4 rounded-[24px] bg-white/75 backdrop-blur-xl border border-white/80 shadow-[0_8px_30px_rgba(0,0,0,0.02)] hover:border-slate-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Clocked Out / Off</span>
              <UserX className="h-4 w-4 text-slate-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {stats.clockedOut}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 font-medium">Shift completed / off</p>
          </button>

          {/* Avg Working Hours */}
          <div className="p-4 rounded-[24px] bg-white/75 backdrop-blur-xl border border-white/80 shadow-[0_8px_30px_rgba(0,0,0,0.02)] col-span-2 sm:col-span-1">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Avg Working Hours</span>
              <Clock className="h-4 w-4 text-[#588594]" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {stats.avgWorkingHours}h
            </div>
            <p className="text-[11px] text-slate-400 mt-1 font-medium">Today&apos;s shift average</p>
          </div>
        </div>
      )}

      {/* 2. Main Light Glassmorphic Container matching Reference Aesthetic */}
      <div className="rounded-[36px] bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6 sm:p-8">
        {/* Top Controls: Department Filter Pills & Export Report Button */}
        <div className="relative z-50 flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6 pb-4 border-b border-slate-100/80">
          {/* Department Pills or Self-Service Header */}
          {!isSelfService ? (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              {DEPARTMENTS.map((dept) => {
                const isActive = selectedDept === dept;
                return (
                  <button
                    key={dept}
                    onClick={() => {
                      setSelectedDept(dept);
                      refetchData(1, dept, selectedStatus, search, startDate, endDate);
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? "text-slate-900 font-bold bg-white shadow-2xs border border-slate-200/70"
                        : "text-slate-500 hover:text-slate-900 font-medium"
                    }`}
                  >
                    {dept === "ALL" ? "All Departments" : dept}
                  </button>
                );
              })}
            </div>
          ) : (
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Personal Daily Attendance Log</h3>
              <p className="text-xs text-slate-500 mt-0.5">Filter by date range and view your complete shift history.</p>
            </div>
          )}

          {/* Export & Import Action Buttons */}
          <div className="flex items-center gap-2">
            {canBulkDeleteAttendance && selectedRecordIds.length > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-50 border border-orange-200 text-xs text-[#F0944D] font-semibold">
                <span>{selectAllFiltered ? total : selectedRecordIds.length} selected</span>
                <button
                  type="button"
                  onClick={clearAttendanceSelection}
                  className="text-[10px] underline hover:text-orange-700 ml-1 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}

            {canExportAttendance && (
              <BulkExportMenu
                moduleKey="attendance"
                selectedIds={canBulkDeleteAttendance ? selectedRecordIds : []}
                totalCount={total}
                searchQuery={search}
                filters={{ startDate, endDate }}
              />
            )}

            {canImportAttendance && !isSelfService && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsImportOpen(true)}
                className="rounded-full text-xs gap-1.5 h-9 border-slate-200 text-slate-700 bg-white/90 hover:bg-white shadow-2xs font-medium cursor-pointer"
              >
                <UploadCloud className="h-3.5 w-3.5 text-[#F0944D]" />
                Import Logs
              </Button>
            )}
          </div>
        </div>

        {/* Second Row: Search, Date Range Presets, Status Dropdown, Custom Date Picker */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-6 items-center">
          {/* Search Box (Only shown for Administration view) */}
          {!isSelfService && (
            <div className="md:col-span-4 relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                type="text"
                placeholder="Search staff, ID, designation..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  refetchData(1, selectedDept, selectedStatus, e.target.value, startDate, endDate);
                }}
                className="pl-10 h-10 rounded-2xl bg-white/80 border-slate-200/80 text-slate-800 placeholder:text-slate-400 text-xs shadow-none focus-visible:ring-1 focus-visible:ring-[#588594]"
              />
            </div>
          )}

          {/* Date Range Presets */}
          <div className={`${isSelfService ? "md:col-span-6" : "md:col-span-4"} flex items-center gap-1 bg-[#E7EAEF]/70 p-1 rounded-2xl border border-slate-200/50`}>
            {(
              [
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "last7", label: "Last 7 Days" },
                { id: "all", label: "All Time" },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                onClick={() => handleDatePresetChange(p.id)}
                className={`flex-1 py-1.5 text-[11px] font-medium rounded-xl transition-all cursor-pointer ${
                  datePreset === p.id
                    ? "bg-white text-slate-900 font-bold shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Status Dropdown */}
          <div className={`${isSelfService ? "md:col-span-3" : "md:col-span-2"}`}>
            <select
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value);
                refetchData(1, selectedDept, e.target.value, search, startDate, endDate);
              }}
              className="w-full h-10 px-3 rounded-2xl bg-white/80 border border-slate-200/80 text-xs text-slate-700 font-medium focus:outline-none focus:ring-1 focus:ring-[#588594] cursor-pointer"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Custom Date Input */}
          <div className={`${isSelfService ? "md:col-span-3" : "md:col-span-2"} flex items-center gap-1.5 text-xs text-slate-500`}>
            <CalendarIcon className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setDatePreset("today");
                refetchData(1, selectedDept, selectedStatus, search, e.target.value, endDate);
              }}
              className="w-full h-10 px-3 rounded-2xl bg-white/80 border border-slate-200/80 text-xs text-slate-700 font-medium cursor-pointer"
            />
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            {/* Table Header: shaded row matching reference aesthetic */}
            <thead>
              <tr className="bg-[#E7EAEF]/60 rounded-xl text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                {canBulkDeleteAttendance && (
                  <th className="py-3.5 px-3 w-10 text-center rounded-l-xl">
                    <input
                      ref={(el) => {
                        if (el) {
                          el.indeterminate = getAttendanceSelectionState(records.map((r) => r.id)).isIndeterminate;
                        }
                      }}
                      type="checkbox"
                      checked={getAttendanceSelectionState(records.map((r) => r.id)).isAllPageSelected}
                      onChange={() => toggleAttendanceAll(records.map((r) => r.id))}
                      className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                    />
                  </th>
                )}
                {isSelfService ? (
                  <>
                    <th className={`py-3.5 px-3 ${canBulkDeleteAttendance ? "" : "rounded-l-xl"}`}>Date</th>
                    <th className="py-3.5 px-3">Clock-In Time</th>
                    <th className="py-3.5 px-3">Clock-Out Time</th>
                    <th className="py-3.5 px-3">Total Working Hours</th>
                    <th className="py-3.5 px-3">Total Break Time</th>
                    <th className="py-3.5 px-3">Tracker Status</th>
                    <th className="py-3.5 px-3 rounded-r-xl text-right">Actions</th>
                  </>
                ) : (
                  <>
                    <th className={`py-3.5 px-3 ${canBulkDeleteAttendance ? "" : "rounded-l-xl"}`}>Employee ID</th>
                    <th className="py-3.5 px-3">Staff Name</th>
                    <th className="py-3.5 px-3">Department & Role</th>
                    <th className="py-3.5 px-3">Clock-In Time</th>
                    <th className="py-3.5 px-3">Clock-Out Time</th>
                    <th className="py-3.5 px-3">Total Working Hours</th>
                    <th className="py-3.5 px-3">Total Break Time</th>
                    <th className="py-3.5 px-3">Real-Time Status</th>
                    <th className="py-3.5 px-3 rounded-r-xl text-right">Actions</th>
                  </>
                )}
              </tr>
            </thead>

            {/* Table Rows */}
            <tbody className="divide-y divide-[#EAEFF4]/70">
              {records.length === 0 ? (
                <tr>
                  <td colSpan={isSelfService ? (canBulkDeleteAttendance ? 8 : 7) : canBulkDeleteAttendance ? 10 : 9} className="py-12 text-center text-sm text-slate-400">
                    {isPending ? "Filtering records..." : "No attendance logs found for this filter criteria."}
                  </td>
                </tr>
              ) : (
                records.map((r) => {
                  const isOngoing = r.currentStatus !== "CLOCKED_OUT";

                  return (
                    <tr
                      key={r.id}
                      className="hover:bg-white/50 transition-colors text-xs text-slate-800"
                    >
                      {canBulkDeleteAttendance && (
                        <td className="py-4 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectAllFiltered || selectedRecordIds.includes(r.id)}
                            onChange={() => toggleAttendanceOne(r.id)}
                            className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                          />
                        </td>
                      )}
                      {isSelfService ? (
                        /* Date for Self Service */
                        <td className="py-4 pl-4 pr-3 font-medium text-slate-900">
                          <div className="font-semibold text-slate-900">{formatDate(r.date)}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {r.sessionsCount} session{r.sessionsCount === 1 ? "" : "s"}
                          </div>
                        </td>
                      ) : (
                        <>
                          {/* Employee ID */}
                          <td className="py-4 pl-4 pr-3 font-mono font-medium text-slate-500">
                            {r.employeeId}
                          </td>

                          {/* Staff Name (no avatar initial circles, matching directory redesign) */}
                          <td className="py-4 px-3">
                            <div className="font-semibold text-slate-900">
                              {r.employeeName}
                            </div>
                            <div className="text-[11px] text-slate-400">{r.workEmail}</div>
                          </td>

                          {/* Department & Role */}
                          <td className="py-4 px-3">
                            <div className="text-slate-800 font-medium">
                              {r.designation}
                            </div>
                            <div className="text-[11px] text-slate-400">{r.department}</div>
                          </td>
                        </>
                      )}

                      {/* Clock-In Time */}
                      <td className="py-4 px-3 font-medium text-slate-700">
                        {r.clockInTime ? (
                          <div className="flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {formatTime(r.clockInTime)}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      {/* Clock-Out Time */}
                      <td className="py-4 px-3 font-medium text-slate-700">
                        {r.clockOutTime ? (
                          <div className="flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {formatTime(r.clockOutTime)}
                          </div>
                        ) : isOngoing ? (
                          <span className="text-[#3D6472] font-semibold text-[11px] bg-[#EBF3F6] border border-[#ACCAD5]/50 px-2.5 py-0.5 rounded-full">
                            Shift Ongoing
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      {/* Total Working Hours */}
                      <td className="py-4 px-3 font-bold text-slate-900">
                        <div>{formatHoursDisplay(r.totalActiveHours)}</div>
                        {r.attendanceStatus && r.attendanceStatus !== "PRESENT" && (
                          <div
                            className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              r.attendanceStatus === "HALF_DAY"
                                ? "bg-rose-50 text-rose-700 border border-rose-200"
                                : r.attendanceStatus === "LATE_COMING" || r.attendanceStatus === "LATE"
                                ? "bg-amber-50 text-amber-700 border border-amber-200"
                                : "bg-slate-100 text-slate-600 border border-slate-200"
                            }`}
                            title={r.lateReason || undefined}
                          >
                            {r.attendanceStatus.replace(/_/g, " ")}
                          </div>
                        )}
                        {r.lateReason && (
                          <div className="text-[10px] font-normal text-slate-500 mt-0.5 max-w-[220px] truncate" title={r.lateReason}>
                            {r.lateReason}
                          </div>
                        )}
                      </td>

                      {/* Total Break Time & Tracker Stopped */}
                      <td className="py-4 px-3 font-medium text-slate-700">
                        <div className="flex flex-col items-start gap-1">
                          {r.totalBreakMinutes > 0 ? (
                            <div className="flex items-center gap-1 text-amber-700 font-semibold">
                              <Coffee className="h-3 w-3 text-amber-500" />
                              <span>{r.totalBreakMinutes} min</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">0 min</span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                              (r.totalStoppedMinutes ?? 0) > 0
                                ? "bg-amber-50/90 text-amber-700 border-amber-200/80"
                                : "bg-slate-100/80 text-slate-500 border-slate-200/80"
                            }`}
                          >
                            <PauseCircle className="h-2.5 w-2.5 shrink-0" />
                            <span>
                              Tracker Stopped:{" "}
                              {formatTrackerDuration(r.totalStoppedMinutes ?? 0)}
                            </span>
                          </span>
                        </div>
                      </td>

                      {/* Real-Time Tracker Status (Aesthetic soft colored text matching reference) */}
                      <td className="py-4 px-3">
                        {r.currentStatus === "ACTIVE" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold text-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Active (Working)
                          </span>
                        )}

                        {r.currentStatus === "ON_BREAK" && (
                          <span className="text-amber-700 font-semibold flex items-center gap-1.5 text-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                            On Break
                          </span>
                        )}

                        {r.currentStatus === "MEETING_MODE" && (
                          <span className="text-emerald-700 font-semibold flex items-center gap-1.5 text-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                            Meeting Mode
                          </span>
                        )}

                        {r.currentStatus === "IDLE" && (
                          <span className="text-[#F0944D] font-semibold flex items-center gap-1.5 text-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                            Idle (Paused)
                          </span>
                        )}

                        {r.currentStatus === "CLOCKED_OUT" && (
                          <span className="text-slate-400 font-medium flex items-center gap-1.5 text-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                            Clocked Out
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-4 px-3 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setViewRecord(r)}
                          className="h-7 w-7 text-slate-400 hover:text-sky-600 hover:bg-sky-50 transition-colors"
                          title="View Attendance Details"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Left Pagination matching Reference Aesthetic */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-[#EAEFF4]/70">
          <div className="flex items-center gap-1.5 self-start sm:self-auto">
            {/* Previous Page */}
            <button
              onClick={() => {
                if (currentPage > 1) {
                  refetchData(currentPage - 1);
                }
              }}
              disabled={currentPage <= 1 || isPending}
              className="h-8 w-8 rounded-full border border-slate-200 bg-white flex items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            {/* Pagination Number Pills */}
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
              const isActive = p === currentPage;
              return (
                <button
                  key={p}
                  onClick={() => refetchData(p)}
                  disabled={isPending}
                  className={`h-8 w-8 rounded-full text-xs flex items-center justify-center transition-all cursor-pointer ${
                    isActive
                      ? "bg-[#E2F16D] text-slate-900 font-bold shadow-2xs scale-105"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 font-medium"
                  }`}
                >
                  {p}
                </button>
              );
            })}

            {/* Next Page */}
            <button
              onClick={() => {
                if (currentPage < totalPages) {
                  refetchData(currentPage + 1);
                }
              }}
              disabled={currentPage >= totalPages || isPending}
              className="h-8 w-8 rounded-full border border-slate-200 bg-white flex items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="text-xs text-slate-400 self-end sm:self-auto">
            Showing {records.length} of {total} attendance entries
          </div>
        </div>
      </div>

      <AttendanceDetailModal
        open={Boolean(viewRecord)}
        onOpenChange={(open) => !open && setViewRecord(null)}
        record={viewRecord}
      />

      {/* Bulk Import Attendance Logs */}
      {canImportAttendance && (
        <BulkImportWizard
          open={isImportOpen}
          onOpenChange={setIsImportOpen}
          moduleKey="attendance"
          onSuccess={() => window.location.reload()}
        />
      )}

      <SuperAdminBulkActionBar
        isSuperAdmin={canBulkDeleteAttendance}
        selectedCount={selectAllFiltered ? total : selectedRecordIds.length}
        pageCount={records.length}
        totalFilteredCount={total}
        isAllPageSelected={getAttendanceSelectionState(records.map((r) => r.id)).isAllPageSelected}
        selectAllFiltered={selectAllFiltered}
        onSelectAllFiltered={() => setSelectAllFiltered(true)}
        moduleName="Attendance Log"
        onClear={clearAttendanceSelection}
        isDeleting={isBulkDeleting}
        onConfirmDelete={() =>
          runAttendanceBulkDelete({
            moduleKey: "attendance",
            filters: {
              department: selectedDept,
              status: selectedStatus,
              search,
              startDate,
              endDate,
            },
            onDeleted: () => {
              refetchData(currentPage);
              router.refresh();
            },
          })
        }
      />
    </div>
    </PermissionGuard>
  );
}
