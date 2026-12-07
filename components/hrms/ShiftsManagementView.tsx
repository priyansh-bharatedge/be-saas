"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CalendarClock,
  Clock,
  Plus,
  Pencil,
  Trash2,
  UserPlus,
  Users,
  Search,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  X,
  Calendar,
  Sparkles,
  UserMinus,
  RotateCcw,
} from "lucide-react";
import {
  deriveDefaultShiftWindows,
  validateShiftWindowsChronology,
} from "@/lib/hrms/shift-validation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  assignEmployeesToShiftAction,
  createOrUpdateShiftAction,
  deleteShiftAction,
  SerializedShiftAssignment,
  SerializedShiftItem,
  ShiftConflictItem,
  ShiftsWorkspaceData,
  unassignShiftAssignmentAction,
} from "@/lib/actions/shifts";

const ALL_DAY_CODES = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

const DAY_LABELS: Record<string, string> = {
  MON: "Mon",
  TUE: "Tue",
  WED: "Wed",
  THU: "Thu",
  FRI: "Fri",
  SAT: "Sat",
  SUN: "Sun",
};

function parseHHMM(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

function formatHHMMTo12h(hhmm: string): string {
  const mins = parseHHMM(hhmm);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h 00m` : `${h}h ${m}m`;
}

function todayYmdIST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

interface ShiftsManagementViewProps {
  initialData: ShiftsWorkspaceData;
}

export default function ShiftsManagementView({
  initialData,
}: ShiftsManagementViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const { canManageShifts, shifts, employees, myActiveShift, monthlyPools } =
    initialData;

  // Roster Search / Filter
  const [rosterSearch, setRosterSearch] = useState("");
  const [rosterShiftFilter, setRosterShiftFilter] = useState<string>("ALL");

  // Create / Edit Shift Modal state
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<SerializedShiftItem | null>(
    null
  );
  const [formName, setFormName] = useState("");
  const [formStartTime, setFormStartTime] = useState("09:30");
  const [formEndTime, setFormEndTime] = useState("18:30");
  const [formDays, setFormDays] = useState<string[]>([
    "MON",
    "TUE",
    "WED",
    "THU",
    "FRI",
  ]);
  const [formApplyToAll, setFormApplyToAll] = useState(false);
  const [formIsActive, setFormIsActive] = useState(true);
  const [formAssignIds, setFormAssignIds] = useState<string[]>([]);
  const [formEmployeeQuery, setFormEmployeeQuery] = useState("");
  const [formEarlyLockStart, setFormEarlyLockStart] = useState("09:00");
  const [formEarlyClockInOpen, setFormEarlyClockInOpen] = useState("09:20");
  const [formFlexEnd, setFormFlexEnd] = useState("09:45");
  const [formLateMarkEnd, setFormLateMarkEnd] = useState("10:00");
  const [hasCustomWindows, setHasCustomWindows] = useState(false);
  const [formEffectiveFrom, setFormEffectiveFrom] = useState(todayYmdIST);
  const [formEffectiveTo, setFormEffectiveTo] = useState("");
  const [formConflicts, setFormConflicts] = useState<ShiftConflictItem[]>([]);

  // Dedicated Assign Modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignTargetShift, setAssignTargetShift] =
    useState<SerializedShiftItem | null>(null);
  const [assignSelectedIds, setAssignSelectedIds] = useState<string[]>([]);
  const [assignSearch, setAssignSearch] = useState("");
  const [assignDeptFilter, setAssignDeptFilter] = useState("ALL");
  const [assignEffectiveFrom, setAssignEffectiveFrom] = useState(todayYmdIST);
  const [assignEffectiveTo, setAssignEffectiveTo] = useState("");
  const [assignConflicts, setAssignConflicts] = useState<ShiftConflictItem[]>(
    []
  );

  const windowValidation = useMemo(
    () =>
      validateShiftWindowsChronology({
        startTimeIST: formStartTime,
        endTimeIST: formEndTime,
        earlyLockStartIST: formEarlyLockStart,
        earlyClockInOpenIST: formEarlyClockInOpen,
        flexEndIST: formFlexEnd,
        lateMarkEndIST: formLateMarkEnd,
      }),
    [
      formStartTime,
      formEndTime,
      formEarlyLockStart,
      formEarlyClockInOpen,
      formFlexEnd,
      formLateMarkEnd,
    ]
  );

  const isSatOnlySelection = formDays.length === 1 && formDays[0] === "SAT";

  const applyAutoWindows = (startHHMM: string, daysList: string[]) => {
    const isSat = daysList.length === 1 && daysList[0] === "SAT";
    const derived = deriveDefaultShiftWindows(startHHMM, {
      isSaturdayOnly: isSat,
    });
    setFormEarlyLockStart(derived.earlyLockStartIST);
    setFormEarlyClockInOpen(derived.earlyClockInOpenIST);
    setFormFlexEnd(derived.flexEndIST);
    setFormLateMarkEnd(derived.lateMarkEndIST);
  };

  const handleStartTimeChange = (nextStart: string) => {
    setFormStartTime(nextStart);
    if (!hasCustomWindows && parseHHMM(nextStart) >= 0) {
      applyAutoWindows(nextStart, formDays);
    }
  };

  const handleResetWindowsToAuto = () => {
    applyAutoWindows(formStartTime, formDays);
    setHasCustomWindows(false);
    toast.success("Enforcement windows snapped to default IST offsets.");
  };

  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return ["ALL", ...Array.from(set).sort()];
  }, [employees]);

  // Flatten all assignments for roster table
  const allAssignments = useMemo(() => {
    const rows: Array<
      SerializedShiftAssignment & {
        shiftName: string;
        shiftStart12h: string;
        shiftEnd12h: string;
        shiftDays: string[];
      }
    > = [];
    for (const s of shifts) {
      for (const a of s.assignments) {
        rows.push({
          ...a,
          shiftName: s.name,
          shiftStart12h: s.startTime12h,
          shiftEnd12h: s.endTime12h,
          shiftDays: s.applicableDays,
        });
      }
    }
    return rows;
  }, [shifts]);

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return allAssignments.filter((row) => {
      if (rosterShiftFilter !== "ALL" && row.shiftId !== rosterShiftFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.employeeName.toLowerCase().includes(q) ||
        row.employeeCode.toLowerCase().includes(q) ||
        row.department.toLowerCase().includes(q) ||
        row.branch.toLowerCase().includes(q) ||
        row.shiftName.toLowerCase().includes(q)
      );
    });
  }, [allAssignments, rosterSearch, rosterShiftFilter]);

  const filteredFormEmployees = useMemo(() => {
    const q = formEmployeeQuery.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.employeeId.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.branch.toLowerCase().includes(q)
    );
  }, [employees, formEmployeeQuery]);

  const filteredAssignEmployees = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return employees.filter((e) => {
      if (assignDeptFilter !== "ALL" && e.department !== assignDeptFilter) {
        return false;
      }
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.employeeId.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.branch.toLowerCase().includes(q)
      );
    });
  }, [employees, assignSearch, assignDeptFilter]);

  const openCreateModal = () => {
    const defaultDays = ["MON", "TUE", "WED", "THU", "FRI"];
    const derived = deriveDefaultShiftWindows("10:30", {
      isSaturdayOnly: false,
    });
    setEditingShift(null);
    setFormName("");
    setFormStartTime("10:30");
    setFormEndTime("19:30");
    setFormDays(defaultDays);
    setFormEarlyLockStart(derived.earlyLockStartIST);
    setFormEarlyClockInOpen(derived.earlyClockInOpenIST);
    setFormFlexEnd(derived.flexEndIST);
    setFormLateMarkEnd(derived.lateMarkEndIST);
    setHasCustomWindows(false);
    setFormApplyToAll(false);
    setFormIsActive(true);
    setFormAssignIds([]);
    setFormEmployeeQuery("");
    setFormEffectiveFrom(todayYmdIST());
    setFormEffectiveTo("");
    setFormConflicts([]);
    setShiftModalOpen(true);
  };

  const openEditModal = (shift: SerializedShiftItem) => {
    const isSat =
      shift.applicableDays.length === 1 && shift.applicableDays[0] === "SAT";
    const derived = deriveDefaultShiftWindows(shift.startTimeIST, {
      isSaturdayOnly: isSat,
    });
    const differsFromAuto =
      shift.earlyLockStartIST !== derived.earlyLockStartIST ||
      shift.earlyClockInOpenIST !== derived.earlyClockInOpenIST ||
      shift.flexEndIST !== derived.flexEndIST ||
      shift.lateMarkEndIST !== derived.lateMarkEndIST;

    setEditingShift(shift);
    setFormName(shift.name);
    setFormStartTime(shift.startTimeIST);
    setFormEndTime(shift.endTimeIST);
    setFormDays([...shift.applicableDays]);
    setFormEarlyLockStart(shift.earlyLockStartIST);
    setFormEarlyClockInOpen(shift.earlyClockInOpenIST);
    setFormFlexEnd(shift.flexEndIST);
    setFormLateMarkEnd(shift.lateMarkEndIST);
    setHasCustomWindows(differsFromAuto);
    setFormApplyToAll(shift.applyToAll);
    setFormIsActive(shift.isActive);
    setFormAssignIds([]);
    setFormEmployeeQuery("");
    setFormEffectiveFrom(todayYmdIST());
    setFormEffectiveTo("");
    setFormConflicts([]);
    setShiftModalOpen(true);
  };

  const openAssignModal = (shift: SerializedShiftItem) => {
    setAssignTargetShift(shift);
    setAssignSelectedIds([]);
    setAssignSearch("");
    setAssignDeptFilter("ALL");
    setAssignEffectiveFrom(todayYmdIST());
    setAssignEffectiveTo("");
    setAssignConflicts([]);
    setAssignModalOpen(true);
  };

  const updateDaysWithAutoSync = (nextDays: string[]) => {
    setFormDays(nextDays);
    if (!hasCustomWindows) {
      applyAutoWindows(formStartTime, nextDays);
    }
  };

  const toggleDay = (day: string) => {
    const nextDays = formDays.includes(day)
      ? formDays.filter((d) => d !== day)
      : ALL_DAY_CODES.filter((d) => d === day || formDays.includes(d));
    updateDaysWithAutoSync(nextDays);
  };

  const toggleFormEmployee = (id: string) => {
    setFormAssignIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleAssignEmployee = (id: string) => {
    setAssignSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSaveShift = (replaceOverlapping = false) => {
    if (!formName.trim()) {
      toast.error("Please enter a shift name.");
      return;
    }
    if (formDays.length === 0) {
      toast.error("Select at least one applicable working day.");
      return;
    }
    if (!windowValidation.valid) {
      toast.error(windowValidation.error);
      return;
    }

    startTransition(async () => {
      const res = await createOrUpdateShiftAction({
        id: editingShift?.id,
        name: formName.trim(),
        startTimeIST: formStartTime,
        endTimeIST: formEndTime,
        applicableDays: formDays,
        applyToAll: formApplyToAll,
        isActive: formIsActive,
        earlyLockStartIST: formEarlyLockStart,
        earlyClockInOpenIST: formEarlyClockInOpen,
        flexEndIST: formFlexEnd,
        lateMarkEndIST: formLateMarkEnd,
        assignEmployeeIds:
          !formApplyToAll && formAssignIds.length > 0
            ? formAssignIds
            : undefined,
        effectiveFrom: formEffectiveFrom || todayYmdIST(),
        effectiveTo: formEffectiveTo ? formEffectiveTo : null,
        replaceOverlapping,
      });

      if (!res.success) {
        if (res.code === "OVERLAPPING_ASSIGNMENT" && res.conflicts) {
          setFormConflicts(res.conflicts);
          toast.warning(
            "Overlapping shift assignment detected. Review conflicts and click Replace & Assign if intended."
          );
          return;
        }
        toast.error(res.error || "Failed to save shift.");
        return;
      }

      toast.success(
        editingShift
          ? `Shift "${formName.trim()}" updated cleanly.`
          : `Shift "${formName.trim()}" created in IST.`
      );
      setShiftModalOpen(false);
      setFormConflicts([]);
      router.refresh();
    });
  };

  const handleAssignSubmit = (replaceOverlapping = false) => {
    if (!assignTargetShift) return;
    if (assignSelectedIds.length === 0) {
      toast.error("Select at least one employee to assign.");
      return;
    }

    startTransition(async () => {
      const res = await assignEmployeesToShiftAction({
        shiftId: assignTargetShift.id,
        employeeIds: assignSelectedIds,
        effectiveFrom: assignEffectiveFrom || todayYmdIST(),
        effectiveTo: assignEffectiveTo ? assignEffectiveTo : null,
        replaceOverlapping,
      });

      if (!res.success) {
        if (res.code === "OVERLAPPING_ASSIGNMENT" && res.conflicts) {
          setAssignConflicts(res.conflicts);
          toast.warning(
            "Selected employee(s) have an overlapping shift on matching days."
          );
          return;
        }
        toast.error(res.error || "Failed to assign shift.");
        return;
      }

      toast.success(
        `Assigned ${assignSelectedIds.length} employee(s) to ${assignTargetShift.name}.`
      );
      setAssignModalOpen(false);
      setAssignConflicts([]);
      router.refresh();
    });
  };

  const handleUnassign = (assignmentId: string, employeeName: string) => {
    startTransition(async () => {
      const res = await unassignShiftAssignmentAction(assignmentId);
      if (!res.success) {
        toast.error(res.error || "Could not remove assignment.");
        return;
      }
      toast.success(`Removed custom shift override for ${employeeName}.`);
      router.refresh();
    });
  };

  const handleDeleteShift = (shift: SerializedShiftItem) => {
    if (shift.isDefault) {
      toast.error("System default shifts cannot be deleted.");
      return;
    }
    if (
      !window.confirm(
        `Delete custom shift "${shift.name}"? Active assignments on this shift will be removed and employees will fall back to default shifts.`
      )
    ) {
      return;
    }
    startTransition(async () => {
      const res = await deleteShiftAction(shift.id);
      if (!res.success) {
        toast.error(res.error || "Failed to delete shift.");
        return;
      }
      toast.success(`Shift "${shift.name}" removed.`);
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Hero Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Shifts &amp; Attendance Timing Rules
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200/80 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">
              <Clock className="h-3 w-3" />
              IST (Asia/Kolkata)
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Dynamic shift timings, reporting flexibility compensation, 3/mo Late
            Mark pool, 2/mo Short Leave quota, and automated Half-Day
            deductions.
          </p>
        </div>

        {canManageShifts && (
          <Button
            onClick={openCreateModal}
            className="bg-slate-900 hover:bg-slate-800 text-white rounded-2xl px-5 py-5 text-xs font-bold shadow-lg shadow-slate-900/10 flex items-center gap-2 self-start md:self-auto"
          >
            <Plus className="h-4 w-4" />
            ADD SHIFT
          </Button>
        )}
      </div>

      {/* Personal Active Shift & Monthly IST Pools Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-[28px] bg-white/80 backdrop-blur-2xl border border-white/90 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-gradient-to-br from-[#F0944D] to-[#E07E32] text-white flex items-center justify-center shadow-md shadow-[#F0944D]/25 shrink-0">
                <CalendarClock className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Your Active Shift Today
                </p>
                <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                  {myActiveShift ? myActiveShift.name : "General Shift"}
                </h2>
                <p className="text-xs font-semibold text-slate-600 mt-0.5">
                  {myActiveShift
                    ? `${myActiveShift.startTime12h} – ${myActiveShift.endTime12h} IST`
                    : "09:30 AM – 06:30 PM IST"}
                </p>
              </div>
            </div>

            {myActiveShift && (
              <div className="flex flex-wrap gap-1 justify-end">
                {myActiveShift.applicableDays.map((d) => (
                  <span
                    key={d}
                    className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600"
                  >
                    {d}
                  </span>
                ))}
              </div>
            )}
          </div>

          {myActiveShift && (
            <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-2xl bg-slate-50/90 border border-slate-200/60 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase text-slate-400">
                  Clock-In Opens
                </p>
                <p className="text-xs font-bold text-slate-800 mt-0.5">
                  {formatHHMMTo12h(myActiveShift.earlyClockInOpenIST)}
                </p>
                <p className="text-[10px] text-slate-500">
                  Blocked {formatHHMMTo12h(myActiveShift.earlyLockStartIST)}–
                  {formatHHMMTo12h(myActiveShift.earlyClockInOpenIST)}
                </p>
              </div>
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/60 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase text-emerald-700">
                  Flex / On-Time
                </p>
                <p className="text-xs font-bold text-emerald-900 mt-0.5">
                  Until {formatHHMMTo12h(myActiveShift.flexEndIST)}
                </p>
                <p className="text-[10px] text-emerald-700">
                  {myActiveShift.flexEndIST === myActiveShift.startTimeIST
                    ? "Exact shift start"
                    : "Auto-compensates late mins"}
                </p>
              </div>
              <div className="rounded-2xl bg-amber-50/70 border border-amber-200/60 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase text-amber-700">
                  Late Mark
                </p>
                <p className="text-xs font-bold text-amber-900 mt-0.5">
                  Until {formatHHMMTo12h(myActiveShift.lateMarkEndIST)}
                </p>
                <p className="text-[10px] text-amber-700">
                  Max 3/month before SL
                </p>
              </div>
              <div className="rounded-2xl bg-rose-50/70 border border-rose-200/60 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase text-rose-700">
                  Short Leave / Half-Day
                </p>
                <p className="text-xs font-bold text-rose-900 mt-0.5">
                  After {formatHHMMTo12h(myActiveShift.lateMarkEndIST)}
                </p>
                <p className="text-[10px] text-rose-700">
                  2 SL (0.25d) → 0.5d HD
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Monthly Quota Tracker */}
        <div className="lg:col-span-5 rounded-[28px] bg-white/80 backdrop-blur-2xl border border-white/90 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Current IST Month Quotas
              </p>
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                {monthlyPools.paidLeaveRemaining} Paid Leaves Left
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 mt-4">
              <div className="rounded-2xl bg-amber-50/60 border border-amber-200/60 p-3">
                <p className="text-[10px] font-bold uppercase text-amber-700">
                  Late Marks
                </p>
                <p className="text-xl font-black text-amber-900 mt-1">
                  {monthlyPools.lateMarksUsed}
                  <span className="text-xs font-bold text-amber-600">
                    /{monthlyPools.lateMarksMax}
                  </span>
                </p>
                <p className="text-[10px] text-amber-700 mt-0.5">Free buffer</p>
              </div>

              <div className="rounded-2xl bg-orange-50/70 border border-orange-200/60 p-3">
                <p className="text-[10px] font-bold uppercase text-orange-700">
                  Short Leaves
                </p>
                <p className="text-xl font-black text-orange-900 mt-1">
                  {monthlyPools.shortLeavesUsed}
                  <span className="text-xs font-bold text-orange-600">
                    /{monthlyPools.shortLeavesMax}
                  </span>
                </p>
                <p className="text-[10px] text-orange-700 mt-0.5">
                  -0.25d PL each
                </p>
              </div>

              <div className="rounded-2xl bg-rose-50/70 border border-rose-200/60 p-3">
                <p className="text-[10px] font-bold uppercase text-rose-700">
                  Auto Half-Day
                </p>
                <p className="text-xl font-black text-rose-900 mt-1">
                  {monthlyPools.halfDaysThisMonth}
                </p>
                <p className="text-[10px] text-rose-700 mt-0.5">
                  -0.5d PL each
                </p>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 mt-4 leading-relaxed">
            Late Mark (3/mo) and Short Leave (2/mo) pools share a single monthly
            counter across weekday, Saturday, and custom shifts.
          </p>
        </div>
      </div>

      {/* Configured Shifts Cards Grid */}
      <div className="rounded-[32px] bg-white/75 backdrop-blur-2xl border border-white/90 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Configured Shift Templates
            </h3>
            <p className="text-xs text-slate-500">
              All times are validated in IST (Asia/Kolkata).{" "}
              {canManageShifts
                ? "Edit shifts or assign specific employees to custom schedules."
                : "Read-only schedule reference."}
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
            {shifts.length} Shift{shifts.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {shifts.map((shift) => (
            <div
              key={shift.id}
              className={`rounded-3xl border p-5 transition-all ${
                shift.isActive
                  ? "bg-white border-slate-200/80 shadow-sm hover:shadow-md"
                  : "bg-slate-50/80 border-slate-200/50 opacity-75"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="text-sm font-bold text-slate-900">
                      {shift.name}
                    </h4>
                    {shift.isDefault && (
                      <span className="rounded-full bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        Default
                      </span>
                    )}
                    {shift.applyToAll ? (
                      <span className="rounded-full bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        Org-Wide
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 border border-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                        Targeted ({shift.assignments.length})
                      </span>
                    )}
                    {!shift.isActive && (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        Inactive
                      </span>
                    )}
                  </div>

                  <p className="text-base font-extrabold text-slate-800 mt-2">
                    {shift.startTime12h} – {shift.endTime12h}
                    <span className="ml-2 text-xs font-semibold text-slate-400">
                      ({formatDuration(shift.durationMinutes)})
                    </span>
                  </p>
                </div>
              </div>

              {/* Day Pills */}
              <div className="flex flex-wrap gap-1 mt-3">
                {ALL_DAY_CODES.map((day) => {
                  const active = shift.applicableDays.includes(day);
                  return (
                    <span
                      key={day}
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                        active
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {DAY_LABELS[day]}
                    </span>
                  );
                })}
              </div>

              {/* Timing Windows Breakdown */}
              <div className="mt-4 rounded-2xl bg-slate-50/90 border border-slate-200/60 p-3 space-y-1.5 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Early Lock Window</span>
                  <span className="font-semibold text-rose-700">
                    {formatHHMMTo12h(shift.earlyLockStartIST)} –{" "}
                    {formatHHMMTo12h(shift.earlyClockInOpenIST)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Reporting Flex Window</span>
                  <span className="font-semibold text-emerald-700">
                    {formatHHMMTo12h(shift.earlyClockInOpenIST)} –{" "}
                    {formatHHMMTo12h(shift.flexEndIST)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Late Mark Window</span>
                  <span className="font-semibold text-amber-700">
                    Until {formatHHMMTo12h(shift.lateMarkEndIST)}
                  </span>
                </div>
              </div>

              {canManageShifts && (
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(shift)}
                      disabled={isPending}
                      className="rounded-xl text-[11px] font-semibold h-8 px-2.5"
                    >
                      <Pencil className="h-3 w-3 mr-1" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openAssignModal(shift)}
                      disabled={isPending}
                      className="rounded-xl text-[11px] font-semibold h-8 px-2.5 text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                    >
                      <UserPlus className="h-3 w-3 mr-1" />
                      Assign Staff
                    </Button>
                  </div>

                  {!shift.isDefault && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteShift(shift)}
                      disabled={isPending}
                      className="rounded-xl h-8 w-8 p-0 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                      title="Delete custom shift"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Assigned Employees Roster Table */}
      <div className="rounded-[32px] bg-white/75 backdrop-blur-2xl border border-white/90 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Custom Shift Assignments Roster
              </h3>
              <p className="text-xs text-slate-500">
                Employees without custom assignments automatically follow
                Org-Wide General Shift (Mon–Fri) &amp; Saturday Shift.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Search employee, ID, branch..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-400/40 w-56"
              />
            </div>

            <select
              value={rosterShiftFilter}
              onChange={(e) => setRosterShiftFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none"
            >
              <option value="ALL">All Shifts</option>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredRoster.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-10 text-center">
            <Calendar className="h-8 w-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-600">
              No custom shift overrides found
            </p>
            <p className="text-xs text-slate-400 mt-1">
              All active staff are currently governed by Org-Wide General Shift
              (Mon–Fri 09:30 AM) &amp; Saturday Shift (10:00 AM).
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-3">Employee</th>
                  <th className="py-3 px-3">Department &amp; Branch</th>
                  <th className="py-3 px-3">Assigned Shift</th>
                  <th className="py-3 px-3">Effective Period (IST)</th>
                  <th className="py-3 px-3">Status</th>
                  {canManageShifts && (
                    <th className="py-3 px-3 text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRoster.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3">
                      <p className="font-bold text-slate-900">
                        {row.employeeName}
                      </p>
                      <p className="text-[11px] text-slate-400 font-medium">
                        {row.employeeCode} • {row.designation}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-slate-700">
                        {row.department}
                      </p>
                      <p className="text-[11px] text-slate-400">{row.branch}</p>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-indigo-700">
                        {row.shiftName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {row.shiftStart12h} – {row.shiftEnd12h} (
                        {row.shiftDays.join(", ")})
                      </p>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-700">
                      {row.effectiveFrom} →{" "}
                      {row.effectiveTo ? row.effectiveTo : "Ongoing"}
                    </td>
                    <td className="py-3 px-3">
                      {row.isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500">
                          Scheduled / Ended
                        </span>
                      )}
                    </td>
                    {canManageShifts && (
                      <td className="py-3 px-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isPending}
                          onClick={() =>
                            handleUnassign(row.id, row.employeeName)
                          }
                          className="rounded-xl text-[11px] font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 h-8"
                        >
                          <UserMinus className="h-3.5 w-3.5 mr-1" />
                          Unassign
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Shift Dialog */}
      <Dialog open={shiftModalOpen} onOpenChange={setShiftModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <Sparkles className="h-5 w-5 text-[#F0944D]" />
              {editingShift
                ? `Edit Shift: ${editingShift.name}`
                : "Create New IST Shift"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure shift timings in IST (Asia/Kolkata). Early clock-in
              locks, reporting flexibility, and late thresholds calculate
              automatically from Start Time.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Shift Name & Status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Shift Name *
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g., Support Early Shift, Afternoon Ops"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#F0944D]/40"
                />
              </div>

              <div className="flex flex-col justify-end">
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 cursor-pointer bg-slate-50/70">
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="rounded accent-slate-900"
                  />
                  <span className="text-xs font-bold text-slate-700">
                    Shift Active
                  </span>
                </label>
              </div>
            </div>

            {/* Start / End Time IST */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Start Time (IST) • {formatHHMMTo12h(formStartTime)}
                </label>
                <input
                  type="time"
                  value={formStartTime}
                  onChange={(e) => handleStartTimeChange(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#F0944D]/40"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  End Time (IST) • {formatHHMMTo12h(formEndTime)}
                </label>
                <input
                  type="time"
                  value={formEndTime}
                  onChange={(e) => setFormEndTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#F0944D]/40"
                />
              </div>
            </div>

            {/* Working Days Selection */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-[11px] font-bold uppercase text-slate-500">
                  Applicable Days *
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateDaysWithAutoSync(["MON", "TUE", "WED", "THU", "FRI"])
                    }
                    className="rounded-lg bg-slate-100 hover:bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700"
                  >
                    Mon–Fri
                  </button>
                  <button
                    type="button"
                    onClick={() => updateDaysWithAutoSync(["SAT"])}
                    className="rounded-lg bg-slate-100 hover:bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700"
                  >
                    Saturday Only
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateDaysWithAutoSync([
                        "MON",
                        "TUE",
                        "WED",
                        "THU",
                        "FRI",
                        "SAT",
                      ])
                    }
                    className="rounded-lg bg-slate-100 hover:bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700"
                  >
                    Mon–Sat
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ALL_DAY_CODES.map((day) => {
                  const selected = formDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDay(day)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold border transition-all ${
                        selected
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {DAY_LABELS[day]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Editable IST Attendance Enforcement Windows */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  IST Attendance Enforcement Windows
                  <span
                    className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      hasCustomWindows
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    {hasCustomWindows ? "Custom" : "Auto"}
                  </span>
                </p>

                <button
                  type="button"
                  onClick={handleResetWindowsToAuto}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset to Auto
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                {/* 1. Early Block Window */}
                <div className="bg-white rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-rose-700">
                      1. Early Block Window
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {formatHHMMTo12h(formEarlyLockStart)} –{" "}
                      {formatHHMMTo12h(formEarlyClockInOpen)} IST
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="block text-[10px] text-slate-400 mb-0.5">
                        Early Lock Start
                      </span>
                      <input
                        type="time"
                        value={formEarlyLockStart}
                        onChange={(e) => {
                          setFormEarlyLockStart(e.target.value);
                          setHasCustomWindows(true);
                        }}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-300"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400 mb-0.5">
                        Clock-In Open Time
                      </span>
                      <input
                        type="time"
                        value={formEarlyClockInOpen}
                        onChange={(e) => {
                          setFormEarlyClockInOpen(e.target.value);
                          setHasCustomWindows(true);
                        }}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-300"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Reporting Flexibility Window */}
                <div className="bg-white rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-emerald-700">
                      2.{" "}
                      {isSatOnlySelection
                        ? "On-Time Window"
                        : "Reporting Flex Window"}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {formatHHMMTo12h(formEarlyClockInOpen)} –{" "}
                      {formatHHMMTo12h(formFlexEnd)} IST
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="block text-[10px] text-slate-400 mb-0.5">
                        Window Starts
                      </span>
                      <div className="rounded-lg border border-slate-100 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-500">
                        {formatHHMMTo12h(formEarlyClockInOpen)}
                      </div>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400 mb-0.5">
                        Reporting Flex End
                      </span>
                      <input
                        type="time"
                        value={formFlexEnd}
                        onChange={(e) => {
                          setFormFlexEnd(e.target.value);
                          setHasCustomWindows(true);
                        }}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-300"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Late Mark Window (3/month) */}
                <div className="bg-white rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-700">
                      3. Late Mark Window (3/mo)
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {formatHHMMTo12h(formFlexEnd)} –{" "}
                      {formatHHMMTo12h(formLateMarkEnd)} IST
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="block text-[10px] text-slate-400 mb-0.5">
                        Starts After Flex
                      </span>
                      <div className="rounded-lg border border-slate-100 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-500">
                        {formatHHMMTo12h(formFlexEnd)}
                      </div>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400 mb-0.5">
                        Late Mark Cutoff
                      </span>
                      <input
                        type="time"
                        value={formLateMarkEnd}
                        onChange={(e) => {
                          setFormLateMarkEnd(e.target.value);
                          setHasCustomWindows(true);
                        }}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-300"
                      />
                    </div>
                  </div>
                </div>

                {/* 4. Short Leave / Half-Day Threshold */}
                <div className="bg-white rounded-xl p-2.5 border border-slate-200/80 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-orange-700">
                      4. Short Leave / Half-Day
                    </span>
                    <span className="text-[10px] font-bold text-orange-800 bg-orange-50 px-2 py-0.5 rounded-full">
                      &gt; {formatHHMMTo12h(formLateMarkEnd)} IST
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-relaxed mt-1.5">
                    Clock-ins after{" "}
                    <strong className="text-slate-700">
                      {formatHHMMTo12h(formLateMarkEnd)} IST
                    </strong>{" "}
                    auto-use Short Leave (2/mo • -0.25d PL) and escalate to Auto
                    Half-Day (-0.5d PL) once exhausted.
                  </p>
                </div>
              </div>

              {!windowValidation.valid && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 flex items-center gap-2 text-xs font-semibold text-rose-800">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>{windowValidation.error}</span>
                </div>
              )}
            </div>

            {/* Apply To All Toggle */}
            <label className="flex items-start gap-2.5 rounded-2xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50/70">
              <input
                type="checkbox"
                checked={formApplyToAll}
                onChange={(e) => setFormApplyToAll(e.target.checked)}
                className="mt-0.5 rounded accent-slate-900"
              />
              <div>
                <p className="text-xs font-bold text-slate-800">
                  Apply to All Employees (Org-Wide Default on selected days)
                </p>
                <p className="text-[11px] text-slate-500">
                  Leave unchecked if this shift should only apply to specifically
                  assigned employees.
                </p>
              </div>
            </label>

            {/* Optional Direct Employee Assignment inside Modal */}
            {!formApplyToAll && (
              <div className="rounded-2xl border border-slate-200 p-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Assign Employees (Optional)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {formAssignIds.length} employee(s) selected for immediate
                      assignment.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div>
                      <span className="block text-[10px] font-bold text-slate-400">
                        Effective From
                      </span>
                      <input
                        type="date"
                        value={formEffectiveFrom}
                        onChange={(e) => setFormEffectiveFrom(e.target.value)}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold text-slate-400">
                        Effective To (Opt.)
                      </span>
                      <input
                        type="date"
                        value={formEffectiveTo}
                        onChange={(e) => setFormEffectiveTo(e.target.value)}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-[11px]"
                      />
                    </div>
                  </div>
                </div>

                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={formEmployeeQuery}
                    onChange={(e) => setFormEmployeeQuery(e.target.value)}
                    placeholder="Filter directory by name, ID, department, branch..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none"
                  />
                </div>

                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-100">
                  {filteredFormEmployees.map((emp) => {
                    const checked = formAssignIds.includes(emp.id);
                    return (
                      <label
                        key={emp.id}
                        className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleFormEmployee(emp.id)}
                            className="rounded accent-slate-900"
                          />
                          <div>
                            <span className="font-semibold text-slate-800">
                              {emp.name}
                            </span>
                            <span className="ml-1.5 text-[11px] text-slate-400">
                              ({emp.employeeId})
                            </span>
                          </div>
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {emp.department} • {emp.branch}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 409 Overlap Conflict Alert */}
            {formConflicts.length > 0 && (
              <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Overlapping Shift Assignments Detected ({formConflicts.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setFormConflicts([])}
                    className="text-amber-700 hover:text-amber-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <ul className="space-y-1 text-[11px] text-amber-800 max-h-28 overflow-y-auto">
                  {formConflicts.map((c) => (
                    <li key={c.assignmentId}>
                      • <strong>{c.employeeName}</strong> ({c.employeeCode}) is
                      currently assigned to <strong>{c.existingShiftName}</strong>{" "}
                      on overlapping day(s): {c.overlappingDays.join(", ")}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setShiftModalOpen(false)}
              disabled={isPending}
              className="rounded-xl text-xs"
            >
              Cancel
            </Button>
            {formConflicts.length > 0 ? (
              <Button
                onClick={() => handleSaveShift(true)}
                disabled={isPending || !windowValidation.valid}
                className="rounded-xl text-xs bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-50"
              >
                {isPending ? "Replacing..." : "Replace & Assign Shift"}
              </Button>
            ) : (
              <Button
                onClick={() => handleSaveShift(false)}
                disabled={isPending || !windowValidation.valid}
                className="rounded-xl text-xs bg-slate-900 hover:bg-slate-800 text-white font-bold disabled:opacity-50"
              >
                {isPending
                  ? "Saving..."
                  : editingShift
                    ? "Save Shift Changes"
                    : "Create Shift"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dedicated Assign Employees Dialog */}
      <Dialog open={assignModalOpen} onOpenChange={setAssignModalOpen}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <UserPlus className="h-4 w-4 text-indigo-600" />
              Assign Employees to{" "}
              {assignTargetShift ? assignTargetShift.name : "Shift"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {assignTargetShift
                ? `${assignTargetShift.startTime12h} – ${assignTargetShift.endTime12h} IST • Days: ${assignTargetShift.applicableDays.join(", ")}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Effective From (IST) *
                </label>
                <input
                  type="date"
                  value={assignEffectiveFrom}
                  onChange={(e) => setAssignEffectiveFrom(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Effective To (Optional)
                </label>
                <input
                  type="date"
                  value={assignEffectiveTo}
                  onChange={(e) => setAssignEffectiveTo(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={assignSearch}
                  onChange={(e) => setAssignSearch(e.target.value)}
                  placeholder="Search by name, code, or branch..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none"
                />
              </div>
              <select
                value={assignDeptFilter}
                onChange={(e) => setAssignDeptFilter(e.target.value)}
                className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d === "ALL" ? "All Depts" : d}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
              <span>
                Showing {filteredAssignEmployees.length} employee(s) •{" "}
                <strong>{assignSelectedIds.length}</strong> selected
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setAssignSelectedIds(
                      filteredAssignEmployees.map((e) => e.id)
                    )
                  }
                  className="font-bold text-indigo-600 hover:underline"
                >
                  Select Visible
                </button>
                <button
                  type="button"
                  onClick={() => setAssignSelectedIds([])}
                  className="font-bold text-slate-500 hover:underline"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-2xl border border-slate-200">
              {filteredAssignEmployees.map((emp) => {
                const checked = assignSelectedIds.includes(emp.id);
                return (
                  <label
                    key={emp.id}
                    className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAssignEmployee(emp.id)}
                        className="rounded accent-slate-900"
                      />
                      <div>
                        <p className="font-bold text-slate-800">{emp.name}</p>
                        <p className="text-[11px] text-slate-400">
                          {emp.employeeId} • {emp.workEmail}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {emp.department} ({emp.branch})
                    </span>
                  </label>
                );
              })}
            </div>

            {assignConflicts.length > 0 && (
              <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3 space-y-1.5">
                <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Overlapping Shift Conflicts ({assignConflicts.length})
                </p>
                <ul className="space-y-1 text-[11px] text-amber-800 max-h-28 overflow-y-auto">
                  {assignConflicts.map((c) => (
                    <li key={c.assignmentId}>
                      • <strong>{c.employeeName}</strong> ({c.employeeCode})
                      already has <strong>{c.existingShiftName}</strong> on{" "}
                      {c.overlappingDays.join(", ")}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setAssignModalOpen(false)}
              disabled={isPending}
              className="rounded-xl text-xs"
            >
              Cancel
            </Button>
            {assignConflicts.length > 0 ? (
              <Button
                onClick={() => handleAssignSubmit(true)}
                disabled={isPending}
                className="rounded-xl text-xs bg-amber-600 hover:bg-amber-700 text-white font-bold"
              >
                {isPending ? "Replacing..." : "Replace & Assign"}
              </Button>
            ) : (
              <Button
                onClick={() => handleAssignSubmit(false)}
                disabled={isPending}
                className="rounded-xl text-xs bg-slate-900 hover:bg-slate-800 text-white font-bold"
              >
                {isPending ? "Assigning..." : "Confirm Assignment"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
