"use client";

import { useState, useTransition, useEffect, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar as CalendarIcon,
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
  Columns3,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  CheckSquare,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import AttendanceDetailModal from "@/components/attendance/AttendanceDetailModal";
import AdminAttendanceOverrideModal from "@/components/attendance/AdminAttendanceOverrideModal";
import BulkImportWizard from "@/components/shared/BulkImportWizard";
import BulkExportMenu from "@/components/shared/BulkExportMenu";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { SuperAdminDeleteDialog } from "@/components/shared/SuperAdminDeleteDialog";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";
import {
  AttendanceRecordRow,
  getAttendanceReportAction,
} from "@/lib/actions/attendance";
import { DEPARTMENT_FILTER_TABS } from "@/lib/constants/departments";
import { ATTENDANCE_STATUS_UPDATED_EVENT } from "@/lib/hrms/portal-activity";
import { formatTrackerDuration } from "@/lib/hrms/attendance-duration";
import {
  ALL_ATTENDANCE_COLUMN_KEYS,
  ATTENDANCE_COLUMN_MAP,
  AttendanceColumnKey,
  DEFAULT_ADMIN_ATTENDANCE_COLUMNS,
  DEFAULT_SELF_ATTENDANCE_COLUMNS,
  formatAttendanceHoursDisplay,
  formatAttendanceIstDate,
  formatAttendanceIstTime,
  sanitizeAttendanceColumnKeys,
} from "@/lib/hrms/attendance-columns";
import { toast } from "sonner";

function getAttendanceStatusBadge(r: AttendanceRecordRow): {
  label: string;
  className: string;
  isDefaultPresent: boolean;
} {
  if (r.arrivalCategory === "WEEK_OFF") {
    return {
      label: "WEEK OFF",
      className: "bg-slate-100 text-slate-700 border border-slate-200",
      isDefaultPresent: false,
    };
  }
  if (r.arrivalCategory === "HOLIDAY") {
    return {
      label: "HOLIDAY",
      className: "bg-indigo-50 text-indigo-700 border border-indigo-200",
      isDefaultPresent: false,
    };
  }
  if (r.arrivalCategory === "SHORT_LEAVE") {
    return {
      label: "SHORT LEAVE",
      className: "bg-amber-50 text-amber-700 border border-amber-200",
      isDefaultPresent: false,
    };
  }
  if (r.attendanceStatus && r.attendanceStatus !== "PRESENT") {
    return {
      label: r.attendanceStatus.replace(/_/g, " "),
      className:
        r.attendanceStatus === "HALF_DAY"
          ? "bg-rose-50 text-rose-700 border border-rose-200"
          : r.attendanceStatus === "LATE_COMING" || r.attendanceStatus === "LATE"
          ? "bg-amber-50 text-amber-700 border border-amber-200"
          : "bg-slate-100 text-slate-600 border border-slate-200",
      isDefaultPresent: false,
    };
  }
  return {
    label: "Present",
    className: "bg-emerald-50 text-emerald-700 border border-emerald-200/80",
    isDefaultPresent: true,
  };
}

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
  const [selectedMonth, setSelectedMonth] = useState("");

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
  const [editRecord, setEditRecord] = useState<AttendanceRecordRow | null>(null);
  const [isOverrideModalOpen, setIsOverrideModalOpen] = useState(false);
  const [deleteTargetRecord, setDeleteTargetRecord] = useState<AttendanceRecordRow | null>(null);
  const [isDeletingRecord, setIsDeletingRecord] = useState(false);

  const handleConfirmDeleteRecord = async () => {
    if (!deleteTargetRecord) return;
    setIsDeletingRecord(true);
    try {
      const res = await fetch("/api/bulk-delete/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [deleteTargetRecord.id] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to delete attendance record.");
        return;
      }
      setDeleteTargetRecord(null);
      toast.success("Record deleted successfully");
      refetchData(currentPage);
      router.refresh();
    } catch {
      toast.error("Failed to delete attendance record.");
    } finally {
      setIsDeletingRecord(false);
    }
  };
  const pageSize = 10;
  const [isPending, startTransition] = useTransition();

  // Dynamic Manage Columns state (persisted in localStorage)
  const columnStorageKey = isSelfService
    ? "bharatedge_attendance_columns_self_v1"
    : "bharatedge_attendance_columns_admin_v1";
  const defaultSelectedCols = useMemo(
    () => (isSelfService ? DEFAULT_SELF_ATTENDANCE_COLUMNS : DEFAULT_ADMIN_ATTENDANCE_COLUMNS),
    [isSelfService]
  );
  const [columnOrder, setColumnOrder] = useState<AttendanceColumnKey[]>(
    () => [...ALL_ATTENDANCE_COLUMN_KEYS]
  );
  const [selectedColumns, setSelectedColumns] = useState<AttendanceColumnKey[]>(
    () => [...defaultSelectedCols]
  );
  const [isColumnsOpen, setIsColumnsOpen] = useState(false);
  const columnsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(columnStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const sanitized = sanitizeAttendanceColumnKeys(parsed, defaultSelectedCols);
        setSelectedColumns(sanitized);
        const remaining = ALL_ATTENDANCE_COLUMN_KEYS.filter((k) => !sanitized.includes(k));
        setColumnOrder([...sanitized, ...remaining]);
      } else if (parsed && typeof parsed === "object") {
        const orderList = sanitizeAttendanceColumnKeys(
          parsed.order,
          ALL_ATTENDANCE_COLUMN_KEYS
        );
        const fullOrder = [
          ...orderList,
          ...ALL_ATTENDANCE_COLUMN_KEYS.filter((k) => !orderList.includes(k)),
        ];
        const selList = sanitizeAttendanceColumnKeys(
          parsed.selected,
          defaultSelectedCols
        );
        setColumnOrder(fullOrder);
        setSelectedColumns(selList);
      }
    } catch {
      // Ignore corrupt localStorage payload
    }
  }, [columnStorageKey, defaultSelectedCols]);

  const persistColumnPreferences = useCallback(
    (nextOrder: AttendanceColumnKey[], nextSelected: AttendanceColumnKey[]) => {
      try {
        window.localStorage.setItem(
          columnStorageKey,
          JSON.stringify({ order: nextOrder, selected: nextSelected })
        );
      } catch {
        // Ignore storage quota errors
      }
    },
    [columnStorageKey]
  );

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (
        columnsMenuRef.current &&
        !columnsMenuRef.current.contains(event.target as Node)
      ) {
        setIsColumnsOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsColumnsOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, []);

  const visibleColumnKeys = useMemo(() => {
    const selectedSet = new Set(selectedColumns);
    const ordered = columnOrder.filter((k) => selectedSet.has(k));
    return ordered.length > 0 ? ordered : defaultSelectedCols;
  }, [columnOrder, selectedColumns, defaultSelectedCols]);

  const visibleColumnSet = useMemo(
    () => new Set(visibleColumnKeys),
    [visibleColumnKeys]
  );

  const toggleColumnVisibility = (key: AttendanceColumnKey) => {
    setSelectedColumns((prev) => {
      const exists = prev.includes(key);
      if (exists && prev.length <= 1) {
        toast.warning("Keep at least one column selected.");
        return prev;
      }
      const next = exists ? prev.filter((k) => k !== key) : [...prev, key];
      persistColumnPreferences(columnOrder, next);
      return next;
    });
  };

  const moveColumnOrder = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= columnOrder.length) return;
    const nextOrder = [...columnOrder];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIdx, 0, moved);
    setColumnOrder(nextOrder);
    persistColumnPreferences(nextOrder, selectedColumns);
  };

  const handleSelectAllColumns = () => {
    const nextSelected = [...columnOrder];
    setSelectedColumns(nextSelected);
    persistColumnPreferences(columnOrder, nextSelected);
  };

  const handleResetDefaultColumns = () => {
    const nextOrder = [...ALL_ATTENDANCE_COLUMN_KEYS];
    const nextSelected = [...defaultSelectedCols];
    setColumnOrder(nextOrder);
    setSelectedColumns(nextSelected);
    persistColumnPreferences(nextOrder, nextSelected);
  };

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
    setSelectedMonth("");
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

  const handleMonthChange = (monthVal: string) => {
    setSelectedMonth(monthVal);
    if (!monthVal || !/^\d{4}-\d{2}$/.test(monthVal)) return;
    const [yStr, mStr] = monthVal.split("-");
    const year = Number(yStr);
    const month = Number(mStr);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const start = `${yStr}-${mStr}-01`;
    const end = `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`;
    setDatePreset("all");
    setStartDate(start);
    setEndDate(end);
    refetchData(1, selectedDept, selectedStatus, search, start, end);
  };

  // Time format helper explicitly anchored to Asia/Kolkata (IST)
  const formatTime = (isoString?: string | null) => {
    if (!isoString) return "--:--";
    return formatAttendanceIstTime(isoString, { includeSeconds: false });
  };

  const formatHoursDisplay = formatAttendanceHoursDisplay;
  const formatDate = formatAttendanceIstDate;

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

            {/* Dynamic Manage Columns Picker */}
            <div className="relative inline-block text-left z-50" ref={columnsMenuRef}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsColumnsOpen((prev) => !prev)}
                className="rounded-full text-xs gap-1.5 h-9 border-slate-200 bg-white/90 hover:bg-white text-slate-700 hover:text-slate-900 shadow-2xs font-medium cursor-pointer"
              >
                <Columns3 className="h-3.5 w-3.5 text-[#588594]" />
                <span>Manage Columns</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[#EBF3F6] text-[#3D6472] border border-[#ACCAD5]/60">
                  {visibleColumnKeys.length}/{columnOrder.length}
                </span>
              </Button>

              {isColumnsOpen && (
                <div className="absolute top-full right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white/95 backdrop-blur-xl border border-slate-200/90 shadow-xl z-50 overflow-hidden text-xs">
                  <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                    <div>
                      <p className="font-bold text-slate-800 text-xs">Manage Attendance Columns</p>
                      <p className="text-[10px] text-slate-500">
                        {visibleColumnKeys.length} of {columnOrder.length} selected • synced with Export
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handleSelectAllColumns}
                        className="px-2 py-1 rounded-lg text-[10px] font-semibold text-[#3D6472] hover:bg-[#EBF3F6] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckSquare className="h-3 w-3" />
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={handleResetDefaultColumns}
                        className="px-2 py-1 rounded-lg text-[10px] font-semibold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset Default
                      </button>
                    </div>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {columnOrder.map((key, idx) => {
                      const def = ATTENDANCE_COLUMN_MAP.get(key);
                      if (!def) return null;
                      const isChecked = selectedColumns.includes(key);
                      return (
                        <div
                          key={key}
                          className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/80 transition-colors"
                        >
                          <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleColumnVisibility(key)}
                              className="mt-0.5 rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 truncate">
                                {def.label}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {def.description}
                              </div>
                            </div>
                          </label>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveColumnOrder(idx, -1)}
                              title="Move Up"
                              className="h-6 w-6 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === columnOrder.length - 1}
                              onClick={() => moveColumnOrder(idx, 1)}
                              title="Move Down"
                              className="h-6 w-6 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="px-3.5 py-2 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between">
                    <span className="text-[10px] text-slate-400">
                      Saved locally for this browser
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setIsColumnsOpen(false)}
                      className="h-7 px-2.5 text-[11px] font-semibold text-slate-700"
                    >
                      Done
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {canExportAttendance && (
              <BulkExportMenu
                moduleKey="attendance"
                exportEndpoint="/api/hrms/attendance/export"
                selectedIds={canBulkDeleteAttendance ? selectedRecordIds : []}
                selectedColumns={visibleColumnKeys}
                totalCount={total}
                searchQuery={search}
                filters={{
                  startDate,
                  endDate,
                  department: selectedDept,
                  status: selectedStatus,
                }}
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

            {isSuperAdmin && !isSelfService && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditRecord(null);
                  setIsOverrideModalOpen(true);
                }}
                className="rounded-full text-xs gap-1.5 h-9 border-slate-900/15 text-slate-900 bg-white/90 hover:bg-slate-900 hover:text-white shadow-2xs font-semibold cursor-pointer transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Log / Edit Attendance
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

          {/* Custom Date & Month Picker */}
          <div className={`${isSelfService ? "md:col-span-3" : "md:col-span-2"} flex items-center gap-1.5 text-xs text-slate-500`}>
            <CalendarIcon className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="date"
              value={startDate}
              title="Filter by Date (IST)"
              onChange={(e) => {
                const val = e.target.value;
                setStartDate(val);
                setEndDate(val);
                setSelectedMonth("");
                setDatePreset(val === getIstDateString() ? "today" : "all");
                refetchData(1, selectedDept, selectedStatus, search, val, val);
              }}
              className="w-full h-10 px-2.5 rounded-2xl bg-white/80 border border-slate-200/80 text-xs text-slate-700 font-medium cursor-pointer"
            />
            {isSuperAdmin && !isSelfService && (
              <input
                type="month"
                value={selectedMonth}
                title="Filter by Month & Year"
                onChange={(e) => handleMonthChange(e.target.value)}
                className="w-28 h-10 px-2 rounded-2xl bg-white/80 border border-slate-200/80 text-[11px] text-slate-700 font-medium cursor-pointer shrink-0"
              />
            )}
          </div>
        </div>

        {/* Data Table */}
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[1100px] text-left border-collapse">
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
                {visibleColumnKeys.map((colKey, idx) => {
                  const def = ATTENDANCE_COLUMN_MAP.get(colKey);
                  const headerLabel =
                    isSelfService && colKey === "currentStatus"
                      ? "Tracker Status"
                      : def?.label || colKey;
                  const roundLeft = idx === 0 && !canBulkDeleteAttendance ? "rounded-l-xl" : "";
                  return (
                    <th key={colKey} className={`py-3.5 px-3 whitespace-nowrap ${roundLeft}`}>
                      {headerLabel}
                    </th>
                  );
                })}
                <th className="py-3.5 px-3 rounded-r-xl text-right">Actions</th>
              </tr>
            </thead>

            {/* Table Rows */}
            <tbody className="divide-y divide-[#EAEFF4]/70">
              {records.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColumnKeys.length + 1 + (canBulkDeleteAttendance ? 1 : 0)}
                    className="py-12 text-center text-sm text-slate-400"
                  >
                    {isPending ? "Filtering records..." : "No attendance logs found for this filter criteria."}
                  </td>
                </tr>
              ) : (
                records.map((r) => {
                  const isOngoing = r.currentStatus !== "CLOCKED_OUT";

                  const renderCell = (colKey: AttendanceColumnKey) => {
                    switch (colKey) {
                      case "employeeId":
                        return (
                          <td key={colKey} className="py-4 pl-4 pr-3 font-mono font-medium text-slate-500 whitespace-nowrap">
                            {r.employeeId}
                          </td>
                        );
                      case "employeeName":
                        return (
                          <td key={colKey} className="py-4 px-3">
                            <div className="font-semibold text-slate-900">{r.employeeName}</div>
                            {!visibleColumnSet.has("workEmail") && (
                              <div className="text-[11px] text-slate-400">{r.workEmail}</div>
                            )}
                          </td>
                        );
                      case "workEmail":
                        return (
                          <td key={colKey} className="py-4 px-3 text-slate-600 whitespace-nowrap">
                            {r.workEmail}
                          </td>
                        );
                      case "departmentRole":
                        return (
                          <td key={colKey} className="py-4 px-3">
                            <div className="text-slate-800 font-medium">{r.designation}</div>
                            <div className="text-[11px] text-slate-400">{r.department}</div>
                          </td>
                        );
                      case "branch":
                        return (
                          <td key={colKey} className="py-4 px-3 text-slate-700 font-medium whitespace-nowrap">
                            {r.branch || "—"}
                          </td>
                        );
                      case "date":
                        return (
                          <td key={colKey} className="py-4 px-3 font-medium text-slate-900 whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{formatDate(r.date)}</div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {r.sessionsCount} session{r.sessionsCount === 1 ? "" : "s"}
                            </div>
                          </td>
                        );
                      case "clockInTime":
                        return (
                          <td key={colKey} className="py-4 px-3 font-medium text-slate-700 whitespace-nowrap">
                            {r.clockInTime ? (
                              <div className="flex items-center gap-1.5">
                                <Clock className="h-3.5 w-3.5 text-slate-400" />
                                {formatTime(r.clockInTime)}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        );
                      case "clockOutTime":
                        return (
                          <td key={colKey} className="py-4 px-3 font-medium text-slate-700 whitespace-nowrap">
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
                        );
                      case "totalWorkingHours": {
                        const statusBadge = getAttendanceStatusBadge(r);
                        return (
                          <td key={colKey} className="py-4 px-3 font-bold text-slate-900">
                            <div>{formatHoursDisplay(r.totalActiveHours)}</div>
                            {!visibleColumnSet.has("lateStatus") && (
                              <>
                                {!statusBadge.isDefaultPresent && (
                                  <div
                                    className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge.className}`}
                                    title={r.lateReason || undefined}
                                  >
                                    {statusBadge.label}
                                  </div>
                                )}
                                {r.lateReason && (
                                  <div
                                    className="text-[10px] font-normal text-slate-500 mt-0.5 max-w-[220px] truncate"
                                    title={r.lateReason}
                                  >
                                    {r.lateReason}
                                  </div>
                                )}
                                {r.shiftName && (
                                  <div className="text-[10px] font-semibold text-indigo-600/90 mt-0.5 truncate max-w-[220px]">
                                    {r.shiftName}
                                    {r.requiredShiftEndIST
                                      ? ` • Out ${r.requiredShiftEndIST}`
                                      : ""}
                                  </div>
                                )}
                              </>
                            )}
                          </td>
                        );
                      }
                      case "lateStatus": {
                        const statusBadge = getAttendanceStatusBadge(r);
                        return (
                          <td key={colKey} className="py-4 px-3">
                            {!statusBadge.isDefaultPresent ? (
                              <div className="space-y-0.5">
                                <div
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge.className}`}
                                  title={r.lateReason || undefined}
                                >
                                  {statusBadge.label}
                                </div>
                                {r.lateReason && (
                                  <div
                                    className="text-[10px] text-slate-500 max-w-[200px] truncate"
                                    title={r.lateReason}
                                  >
                                    {r.lateReason}
                                  </div>
                                )}
                                {r.shiftName && (
                                  <div className="text-[10px] font-semibold text-indigo-600/90 max-w-[200px] truncate">
                                    {r.shiftName}
                                    {r.requiredShiftEndIST
                                      ? ` • Out ${r.requiredShiftEndIST}`
                                      : ""}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusBadge.className}`}>
                                  {statusBadge.label}
                                </span>
                                {r.shiftName && (
                                  <div className="text-[10px] font-semibold text-indigo-600/90 max-w-[200px] truncate">
                                    {r.shiftName}
                                    {r.requiredShiftEndIST
                                      ? ` • Out ${r.requiredShiftEndIST}`
                                      : ""}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      }
                      case "totalBreakMinutes":
                        return (
                          <td key={colKey} className="py-4 px-3 font-medium text-slate-700">
                            <div className="flex flex-col items-start gap-1">
                              {r.totalBreakMinutes > 0 ? (
                                <div className="flex items-center gap-1 text-amber-700 font-semibold">
                                  <Coffee className="h-3 w-3 text-amber-500" />
                                  <span>{r.totalBreakMinutes} min</span>
                                </div>
                              ) : (
                                <span className="text-slate-400">0 min</span>
                              )}
                              {!visibleColumnSet.has("totalStoppedMinutes") && (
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
                              )}
                            </div>
                          </td>
                        );
                      case "totalStoppedMinutes":
                        return (
                          <td key={colKey} className="py-4 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                (r.totalStoppedMinutes ?? 0) > 0
                                  ? "bg-amber-50/90 text-amber-700 border-amber-200/80"
                                  : "bg-slate-100/80 text-slate-500 border-slate-200/80"
                              }`}
                            >
                              <PauseCircle className="h-2.5 w-2.5 shrink-0" />
                              <span>{formatTrackerDuration(r.totalStoppedMinutes ?? 0)}</span>
                            </span>
                          </td>
                        );
                      case "currentStatus":
                        return (
                          <td key={colKey} className="py-4 px-3 whitespace-nowrap">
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
                        );
                    }
                  };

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
                      {visibleColumnKeys.map((colKey) => renderCell(colKey))}

                      {/* Actions */}
                      <td className="py-4 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {isSuperAdmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setEditRecord(r);
                                setIsOverrideModalOpen(true);
                              }}
                              className="h-7 w-7 text-slate-400 hover:text-[#C66318] hover:bg-amber-50 transition-colors"
                              title="Edit Attendance"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setViewRecord(r)}
                            className="h-7 w-7 text-slate-400 hover:text-sky-600 hover:bg-sky-50 transition-colors"
                            title="View Attendance Details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          {isSuperAdmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setDeleteTargetRecord(r)}
                              className="h-7 w-7 text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors"
                              title="Delete Attendance Record (Super Admin Only)"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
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
        isSuperAdmin={isSuperAdmin}
        onEdit={
          isSuperAdmin && viewRecord
            ? () => {
                const target = viewRecord;
                setViewRecord(null);
                setEditRecord(target);
                setIsOverrideModalOpen(true);
              }
            : undefined
        }
      />

      {isSuperAdmin && (
        <AdminAttendanceOverrideModal
          open={isOverrideModalOpen}
          onOpenChange={(open) => {
            setIsOverrideModalOpen(open);
            if (!open) setEditRecord(null);
          }}
          record={editRecord}
          defaultDate={startDate || getIstDateString()}
          onSaved={() => {
            refetchData(currentPage);
            router.refresh();
          }}
        />
      )}

      {/* Bulk Import Attendance Logs */}
      {canImportAttendance && (
        <BulkImportWizard
          open={isImportOpen}
          onOpenChange={setIsImportOpen}
          moduleKey="attendance"
          onSuccess={() => window.location.reload()}
        />
      )}

      <SuperAdminDeleteDialog
        open={Boolean(deleteTargetRecord)}
        onOpenChange={(open) => {
          if (!open) setDeleteTargetRecord(null);
        }}
        entityName="Attendance Record"
        recordLabel={
          deleteTargetRecord
            ? `${deleteTargetRecord.employeeName} — ${deleteTargetRecord.date}`
            : ""
        }
        isDeleting={isDeletingRecord}
        onConfirm={handleConfirmDeleteRecord}
      />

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
