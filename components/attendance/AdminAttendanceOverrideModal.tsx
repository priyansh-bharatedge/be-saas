"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AttendanceRecordRow } from "@/lib/actions/attendance";
import { Clock, Calendar, Coffee, Loader2, Pencil, UserCheck } from "lucide-react";
import { toast } from "sonner";

type StatusOption =
  | "PRESENT"
  | "ABSENT"
  | "HALF_DAY"
  | "SHORT_LEAVE"
  | "ON_LEAVE"
  | "WEEK_OFF"
  | "HOLIDAY";

interface EmployeeOption {
  id: string;
  employeeId: string;
  name: string;
  department: string;
  designation: string;
}

interface AdminAttendanceOverrideModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record: AttendanceRecordRow | null;
  defaultDate?: string;
  onSaved: () => void;
}

const STATUS_CHOICES: Array<{ value: StatusOption; label: string }> = [
  { value: "PRESENT", label: "Present" },
  { value: "ABSENT", label: "Absent" },
  { value: "HALF_DAY", label: "Half-Day" },
  { value: "SHORT_LEAVE", label: "Short Leave" },
  { value: "ON_LEAVE", label: "On Leave" },
  { value: "WEEK_OFF", label: "Week Off" },
  { value: "HOLIDAY", label: "Holiday" },
];

function toIstDateInput(iso: string | null | undefined, fallbackDate?: string): string {
  if (!iso) return fallbackDate || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return fallbackDate || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  }
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function toIstTimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // Format in 24-hour HH:MM in Asia/Kolkata
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const hh = parts.find((p) => p.type === "hour")?.value || "00";
  const mm = parts.find((p) => p.type === "minute")?.value || "00";
  return `${hh === "24" ? "00" : hh}:${mm}`;
}

function deriveStatusOption(record: AttendanceRecordRow | null): StatusOption {
  if (!record) return "PRESENT";
  if (record.arrivalCategory === "WEEK_OFF") return "WEEK_OFF";
  if (record.arrivalCategory === "HOLIDAY") return "HOLIDAY";
  if (record.arrivalCategory === "SHORT_LEAVE") return "SHORT_LEAVE";
  if (record.attendanceStatus === "ABSENT") return "ABSENT";
  if (record.attendanceStatus === "HALF_DAY" || record.isHalfDay) return "HALF_DAY";
  if (record.attendanceStatus === "ON_LEAVE") return "ON_LEAVE";
  return "PRESENT";
}

function formatTime12hPreview(hhmm: string): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return "—";
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, "0")}:${mStr} ${period} IST`;
}

export default function AdminAttendanceOverrideModal({
  open,
  onOpenChange,
  record,
  defaultDate,
  onSaved,
}: AdminAttendanceOverrideModalProps) {
  const isCreateMode = !record;

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [dateStr, setDateStr] = useState("");
  const [statusOption, setStatusOption] = useState<StatusOption>("PRESENT");
  const [isLateComing, setIsLateComing] = useState(false);
  const [isShortLeave, setIsShortLeave] = useState(false);
  const [clockInTime, setClockInTime] = useState("");
  const [clockOutTime, setClockOutTime] = useState("");
  const [isShiftOngoing, setIsShiftOngoing] = useState(false);
  const [totalBreakMinutes, setTotalBreakMinutes] = useState<number>(0);
  const [manualHoursOverride, setManualHoursOverride] = useState(false);
  const [manualWorkingHours, setManualWorkingHours] = useState<string>("0");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingEmployees, setIsLoadingEmployees] = useState(false);

  // Initialize form state whenever modal opens or record changes
  useEffect(() => {
    if (!open) return;

    if (record) {
      setSelectedEmployeeId(record.employeeDbId || record.employeeId);
      setDateStr(toIstDateInput(record.date, defaultDate));
      const derived = deriveStatusOption(record);
      setStatusOption(derived);
      setIsLateComing(Boolean(record.isLateComing));
      setIsShortLeave(record.arrivalCategory === "SHORT_LEAVE");
      setClockInTime(toIstTimeInput(record.clockInTime));
      const ongoing = Boolean(record.clockInTime && !record.clockOutTime && record.currentStatus !== "CLOCKED_OUT");
      setIsShiftOngoing(ongoing);
      setClockOutTime(ongoing ? "" : toIstTimeInput(record.clockOutTime));
      setTotalBreakMinutes(record.totalBreakMinutes ?? 0);
      setManualHoursOverride(false);
      setManualWorkingHours(String(record.totalActiveHours ?? 0));
    } else {
      setSelectedEmployeeId("");
      setEmployeeSearch("");
      setDateStr(defaultDate || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
      setStatusOption("PRESENT");
      setIsLateComing(false);
      setIsShortLeave(false);
      setClockInTime("09:30");
      setClockOutTime("18:30");
      setIsShiftOngoing(false);
      setTotalBreakMinutes(0);
      setManualHoursOverride(false);
      setManualWorkingHours("9");
    }
  }, [open, record, defaultDate]);

  // Load active employees when creating/upserting for a missing date
  useEffect(() => {
    if (!open || !isCreateMode || employees.length > 0) return;
    let active = true;
    setIsLoadingEmployees(true);
    fetch("/api/hrms/attendance/admin-override")
      .then((res) => res.json())
      .then((data) => {
        if (active && data?.employees) {
          setEmployees(data.employees);
        }
      })
      .catch(() => {
        // Silent failure handled on submit
      })
      .finally(() => {
        if (active) setIsLoadingEmployees(false);
      });
    return () => {
      active = false;
    };
  }, [open, isCreateMode, employees.length]);

  const filteredEmployees = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.employeeId.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q)
    );
  }, [employees, employeeSearch]);

  // Auto-calculate working hours from IST Clock-In, Clock-Out, and Break Time
  const autoComputedHours = useMemo(() => {
    if (!clockInTime || !dateStr) return 0;
    const inDate = new Date(`${dateStr}T${clockInTime}:00+05:30`);
    if (Number.isNaN(inDate.getTime())) return 0;

    let outMs = inDate.getTime();
    if (isShiftOngoing) {
      outMs = Date.now();
    } else if (clockOutTime) {
      const outDate = new Date(`${dateStr}T${clockOutTime}:00+05:30`);
      if (!Number.isNaN(outDate.getTime())) {
        outMs = outDate.getTime();
      }
    } else {
      return 0;
    }

    const elapsedMins = Math.max(0, (outMs - inDate.getTime()) / 60_000);
    return Number((elapsedMins / 60).toFixed(2));
  }, [clockInTime, clockOutTime, dateStr, isShiftOngoing]);

  const displayedWorkingHours = manualHoursOverride
    ? Number(manualWorkingHours || 0)
    : autoComputedHours;

  const isNoWorkStatus =
    statusOption === "ABSENT" ||
    statusOption === "ON_LEAVE" ||
    statusOption === "WEEK_OFF" ||
    statusOption === "HOLIDAY";

  const previewRealtimeBadge = useMemo(() => {
    if (isShiftOngoing && clockInTime && !isNoWorkStatus) {
      return {
        label: "Active (Working)",
        className: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    }
    if (statusOption === "ABSENT") {
      return { label: "Absent", className: "bg-rose-50 text-rose-700 border-rose-200" };
    }
    if (statusOption === "HALF_DAY") {
      return { label: "Half-Day", className: "bg-amber-50 text-amber-700 border-amber-200" };
    }
    if (statusOption === "ON_LEAVE" || statusOption === "WEEK_OFF" || statusOption === "HOLIDAY") {
      return {
        label: statusOption.replace(/_/g, " "),
        className: "bg-slate-100 text-slate-700 border-slate-200",
      };
    }
    return {
      label: "Completed (Clocked Out)",
      className: "bg-slate-100 text-slate-700 border-slate-200",
    };
  }, [clockInTime, isNoWorkStatus, isShiftOngoing, statusOption]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployeeId) {
      toast.error("Please select an employee.");
      return;
    }
    if (!dateStr) {
      toast.error("Please select a date.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/hrms/attendance/admin-override", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attendanceId: record?.id || null,
          employeeId: selectedEmployeeId,
          date: dateStr,
          statusOption,
          isLateComing,
          isShortLeave: statusOption === "SHORT_LEAVE" || isShortLeave,
          clockInTime: isNoWorkStatus && !clockInTime ? null : clockInTime || null,
          clockOutTime: isShiftOngoing ? null : clockOutTime || null,
          isShiftOngoing: !isNoWorkStatus && isShiftOngoing,
          totalBreakMinutes: Number(totalBreakMinutes) || 0,
          totalActiveHours: manualHoursOverride ? Number(manualWorkingHours || 0) : autoComputedHours,
          manualHoursOverride,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data?.error || "Failed to update attendance record.");
        return;
      }

      toast.success("Attendance record saved.");
      onSaved();
      onOpenChange(false);
    } catch {
      toast.error("Network error while saving attendance.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto bg-white/95 backdrop-blur-xl border border-slate-200/80 shadow-2xl rounded-2xl p-6">
        <DialogHeader className="border-b border-slate-100 pb-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#F0944D]/20 to-[#ACCAD5]/30 flex items-center justify-center text-slate-800">
                <Pencil className="h-4 w-4 text-[#C66318]" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-slate-900">
                  {record ? `Edit Attendance — ${record.employeeName}` : "Edit / Log Attendance Record"}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  {record
                    ? `${record.employeeId} • ${record.designation} • ${record.department}`
                    : "Update or create an attendance entry for any employee and IST calendar date."}
                </DialogDescription>
              </div>
            </div>
            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border ${previewRealtimeBadge.className}`}
            >
              {previewRealtimeBadge.label}
            </span>
          </div>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-4 pt-3 text-xs">
          {/* Employee Selector (Create/Upsert mode only) */}
          {isCreateMode && (
            <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-[#588594]" />
                Select Employee
              </Label>
              <Input
                type="text"
                placeholder="Filter staff by name, ID, or department..."
                value={employeeSearch}
                onChange={(e) => setEmployeeSearch(e.target.value)}
                className="h-9 text-xs bg-white"
              />
              <select
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                required
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#588594]"
              >
                <option value="">
                  {isLoadingEmployees ? "Loading staff..." : "-- Choose an employee --"}
                </option>
                {filteredEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.employeeId}) — {emp.department}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Date & Attendance Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                Attendance Date (IST)
              </Label>
              <Input
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                required
                className="h-9 text-xs bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Attendance Status</Label>
              <select
                value={statusOption}
                onChange={(e) => {
                  const next = e.target.value as StatusOption;
                  setStatusOption(next);
                  if (next === "PRESENT") {
                    setIsShortLeave(false);
                    setIsLateComing(false);
                  } else if (next === "SHORT_LEAVE") {
                    setIsShortLeave(true);
                    setIsLateComing(true);
                  } else if (next === "HALF_DAY") {
                    setIsShortLeave(false);
                  } else if (
                    next === "ABSENT" ||
                    next === "ON_LEAVE" ||
                    next === "WEEK_OFF" ||
                    next === "HOLIDAY"
                  ) {
                    setIsShiftOngoing(false);
                    setIsLateComing(false);
                    setIsShortLeave(false);
                  }
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-[#588594]"
              >
                {STATUS_CHOICES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Late Mark / Short Leave Flag Overrides */}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-2.5">
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={isLateComing}
                onChange={(e) => setIsLateComing(e.target.checked)}
                className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D]"
              />
              Late Coming Flag
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={isShortLeave || statusOption === "SHORT_LEAVE"}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsShortLeave(checked);
                  if (checked && statusOption === "PRESENT") {
                    setStatusOption("SHORT_LEAVE");
                  } else if (!checked && statusOption === "SHORT_LEAVE") {
                    setStatusOption("PRESENT");
                  }
                }}
                className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D]"
              />
              Short Leave Flag
            </label>
          </div>

          {/* Clock-In & Clock-Out (IST) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                First Clock-In (IST)
              </Label>
              <Input
                type="time"
                value={clockInTime}
                onChange={(e) => setClockInTime(e.target.value)}
                className="h-9 text-xs bg-white"
              />
              <p className="text-[10px] text-slate-400">{formatTime12hPreview(clockInTime)}</p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  Last Clock-Out (IST)
                </Label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#3D6472] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isShiftOngoing}
                    onChange={(e) => {
                      setIsShiftOngoing(e.target.checked);
                      if (e.target.checked) setClockOutTime("");
                    }}
                    className="rounded border-slate-300 text-[#588594] focus:ring-[#588594]"
                  />
                  Shift Ongoing
                </label>
              </div>
              <Input
                type="time"
                value={isShiftOngoing ? "" : clockOutTime}
                disabled={isShiftOngoing}
                onChange={(e) => setClockOutTime(e.target.value)}
                className="h-9 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"
              />
              <p className="text-[10px] text-slate-400">
                {isShiftOngoing ? "Active ongoing session" : formatTime12hPreview(clockOutTime)}
              </p>
            </div>
          </div>

          {/* Break Duration & Working Hours */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Coffee className="h-3.5 w-3.5 text-amber-500" />
                Total Break Time (minutes)
              </Label>
              <Input
                type="number"
                min={0}
                max={720}
                value={totalBreakMinutes}
                onChange={(e) => setTotalBreakMinutes(Math.max(0, Number(e.target.value) || 0))}
                className="h-9 text-xs bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-slate-700">
                  Total Working Hours
                </Label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualHoursOverride}
                    onChange={(e) => {
                      setManualHoursOverride(e.target.checked);
                      if (e.target.checked) {
                        setManualWorkingHours(String(autoComputedHours));
                      }
                    }}
                    className="rounded border-slate-300 text-[#F0944D]"
                  />
                  Manual Override
                </label>
              </div>
              <Input
                type="number"
                step="0.01"
                min={0}
                max={24}
                disabled={!manualHoursOverride}
                value={manualHoursOverride ? manualWorkingHours : String(displayedWorkingHours)}
                onChange={(e) => setManualWorkingHours(e.target.value)}
                className="h-9 text-xs bg-white disabled:bg-slate-50 disabled:text-slate-800 font-semibold"
              />
              <p className="text-[10px] text-slate-400">
                {manualHoursOverride
                  ? "Custom working hours will be saved"
                  : `Auto-calculated: ${autoComputedHours} hrs`}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="text-xs text-slate-600"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="text-xs bg-slate-900 hover:bg-slate-800 text-white font-semibold gap-1.5"
            >
              {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Attendance
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
