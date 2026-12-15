"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StickyHorizontalTable } from "@/components/ui/StickyHorizontalTable";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  ListTodo,
  Loader2,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  CalendarClock,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { PermissionGuard } from "@/components/auth/PermissionGuard";

export interface CrmTaskItem {
  id: string;
  title: string;
  description: string | null;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  status: string;
  rawStatus: string;
  isOverdue: boolean;
  completedLate: boolean;
  assignedById: string;
  assignedToId: string;
  assignedByName: string;
  assignedByDesignation: string;
  assignedByAvatar: string | null;
  assignedToName: string;
  assignedToEmpCode: string;
  assignedToDesignation: string;
  assignedToDepartment: string;
  assignedToBranch: string;
  assignedToAvatar: string | null;
  dueAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMinutes: number | null;
  completionRemark: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  relatedEntityLabel: string | null;
  createdAt: string;
  updatedAt: string;
}

interface AssignableEmployee {
  id: string;
  employeeId: string;
  name: string;
  designation: string;
  department: string;
  branch: string;
}

function getNowIstDateAndTime(): { date: string; time: string } {
  const now = new Date();
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const timeParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (parts: Intl.DateTimeFormatPart[], t: string) =>
    parts.find((p) => p.type === t)?.value || "00";
  return {
    date: `${get(dateParts, "year")}-${get(dateParts, "month")}-${get(dateParts, "day")}`,
    time: `${get(timeParts, "hour")}:${get(timeParts, "minute")}`,
  };
}

function combineIstDateTime(dateStr: string, timeStr: string): string | null {
  if (!dateStr || !timeStr) return null;
  const dt = new Date(`${dateStr}T${timeStr}:00+05:30`);
  return isNaN(dt.getTime()) ? null : dt.toISOString();
}

function formatIstDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "—";
  }
}

function formatDurationMinutes(mins: number | null): string {
  if (mins === null || mins === undefined) return "—";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

function getPriorityBadge(priority: string) {
  switch (priority) {
    case "URGENT":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "HIGH":
      return "bg-orange-50 text-[#C66318] border-[#F0944D]/40";
    case "LOW":
      return "bg-slate-100 text-slate-600 border-slate-200";
    default:
      return "bg-sky-50 text-sky-700 border-sky-200";
  }
}

function getStatusBadge(status: string, isOverdue: boolean) {
  if (status === "COMPLETED") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (status === "IN_PROGRESS") return "bg-sky-50 text-sky-700 border-sky-200";
  if (status === "REOPENED") return "bg-purple-50 text-purple-700 border-purple-200";
  if (status === "OVERDUE" || isOverdue) return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-amber-50 text-amber-700 border-amber-200";
}

export default function TasksView({ currentUserId }: { currentUserId: string }) {
  const [tasks, setTasks] = useState<CrmTaskItem[]>([]);
  const [employees, setEmployees] = useState<AssignableEmployee[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
  const [canAssign, setCanAssign] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [assigneeFilter, setAssigneeFilter] = useState("ALL");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Assign / Edit Modal
  const [assignOpen, setAssignOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<CrmTaskItem | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDesc, setTaskDesc] = useState("");
  const [taskPriority, setTaskPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">("MEDIUM");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [taskDueTime, setTaskDueTime] = useState("");
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [empSearch, setEmpSearch] = useState("");
  const [assignDropdownOpen, setAssignDropdownOpen] = useState(false);
  const assignDropdownRef = useRef<HTMLDivElement>(null);
  const [savingAssign, setSavingAssign] = useState(false);

  useEffect(() => {
    if (!assignDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        assignDropdownRef.current &&
        !assignDropdownRef.current.contains(e.target as Node)
      ) {
        setAssignDropdownOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAssignDropdownOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [assignDropdownOpen]);

  // Quick Start / End row state
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  // Start Task Modal
  const [startTarget, setStartTarget] = useState<CrmTaskItem | null>(null);
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [savingStart, setSavingStart] = useState(false);

  // Complete Task Modal
  const [completeTarget, setCompleteTarget] = useState<CrmTaskItem | null>(null);
  const [completeStartDate, setCompleteStartDate] = useState("");
  const [completeStartTime, setCompleteStartTime] = useState("");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("");
  const [completionRemark, setCompletionRemark] = useState("");
  const [savingComplete, setSavingComplete] = useState(false);

  // Details Modal
  const [detailTask, setDetailTask] = useState<CrmTaskItem | null>(null);

  const fetchTasks = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (priorityFilter !== "ALL") qs.set("priority", priorityFilter);
      if (assigneeFilter !== "ALL") qs.set("assignedToId", assigneeFilter);
      if (branchFilter !== "ALL") qs.set("branch", branchFilter);
      if (search.trim()) qs.set("search", search.trim());
      if (dateFrom) qs.set("from", dateFrom);
      if (dateTo) qs.set("to", dateTo);

      const res = await fetch(`/api/crm/tasks?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.success) {
        setTasks(data.tasks || []);
        setEmployees(data.assignableEmployees || []);
        setBranches(data.branches || []);
        setCanAssign(Boolean(data.canAssign));
        setIsSuperAdmin(Boolean(data.isSuperAdmin));
      } else {
        toast.error(data.error || "Failed to load tasks.");
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, assigneeFilter, branchFilter, search, dateFrom, dateTo]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const kpis = useMemo(() => {
    const total = tasks.length;
    const pending = tasks.filter((t) => t.rawStatus === "PENDING" && !t.isOverdue).length;
    const inProgress = tasks.filter((t) => t.rawStatus === "IN_PROGRESS" || t.rawStatus === "REOPENED").length;
    const completed = tasks.filter((t) => t.rawStatus === "COMPLETED").length;
    const overdue = tasks.filter((t) => t.isOverdue).length;
    return { total, pending, inProgress, completed, overdue };
  }, [tasks]);

  const filteredModalEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.employeeId.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        e.branch.toLowerCase().includes(q)
    );
  }, [employees, empSearch]);

  const openNewAssignModal = () => {
    setEditingTask(null);
    setTaskTitle("");
    setTaskDesc("");
    setTaskPriority("MEDIUM");
    setTaskDueDate("");
    setTaskDueTime("");
    setSelectedAssignees([]);
    setEmpSearch("");
    setAssignDropdownOpen(false);
    setAssignOpen(true);
  };

  const openEditModal = (t: CrmTaskItem) => {
    setEditingTask(t);
    setTaskTitle(t.title);
    setTaskDesc(t.description || "");
    setTaskPriority(t.priority);
    if (t.dueAt) {
      const dt = new Date(t.dueAt);
      setTaskDueDate(
        dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
      );
      setTaskDueTime(
        dt.toLocaleTimeString("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
      );
    } else {
      setTaskDueDate("");
      setTaskDueTime("");
    }
    setSelectedAssignees([t.assignedToId]);
    setEmpSearch("");
    setAssignDropdownOpen(false);
    setAssignOpen(true);
  };

  const handleSaveTask = async () => {
    setSavingAssign(true);
    try {
      const dueIso =
        taskDueDate && taskDueTime
          ? new Date(`${taskDueDate}T${taskDueTime}:00+05:30`).toISOString()
          : taskDueDate
            ? new Date(`${taskDueDate}T23:59:00+05:30`).toISOString()
            : null;
      if (editingTask) {
        const res = await fetch(`/api/crm/tasks/${editingTask.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "EDIT",
            title: taskTitle.trim() || "Untitled Task",
            description: taskDesc.trim() || null,
            priority: taskPriority,
            dueAt: dueIso,
            assignedToId: selectedAssignees[0] || editingTask.assignedToId,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          toast.error(data.error || "Failed to update task.");
          return;
        }
        toast.success("Task updated.");
      } else {
        const res = await fetch("/api/crm/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: taskTitle.trim(),
            description: taskDesc.trim() || null,
            priority: taskPriority,
            dueDate: taskDueDate,
            dueTime: taskDueTime,
            dueAt: dueIso,
            assignedToIds: selectedAssignees,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          toast.error(data.error || "Failed to assign task.");
          return;
        }
        toast.success(`Assigned task to ${data.count} team member(s).`);
      }
      setAssignOpen(false);
      fetchTasks();
    } finally {
      setSavingAssign(false);
    }
  };

  const openStartModal = (t: CrmTaskItem) => {
    const nowIst = getNowIstDateAndTime();
    setStartTarget(t);
    setStartDate(nowIst.date);
    setStartTime(nowIst.time);
  };

  const openCompleteModal = (t: CrmTaskItem) => {
    const nowIst = getNowIstDateAndTime();
    setCompleteTarget(t);
    if (!t.startedAt) {
      setCompleteStartDate(nowIst.date);
      setCompleteStartTime(nowIst.time);
    } else {
      setCompleteStartDate("");
      setCompleteStartTime("");
    }
    setEndDate(nowIst.date);
    setEndTime(nowIst.time);
    setCompletionRemark(t.completionRemark || "");
  };

  const handleConfirmStart = async () => {
    const startedIso = combineIstDateTime(startDate, startTime);
    if (!startTarget || !startedIso) {
      toast.error("Please enter both Start Date and Start Time.");
      return;
    }
    setSavingStart(true);
    try {
      const res = await fetch(`/api/crm/tasks/${startTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "START",
          startedAt: startedIso,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to start task.");
        return;
      }
      toast.success("Task started — timer logged.");
      setStartTarget(null);
      fetchTasks();
    } finally {
      setSavingStart(false);
    }
  };

  const handleConfirmComplete = async () => {
    if (!completeTarget) return;
    const endedIso = combineIstDateTime(endDate, endTime);
    if (!endedIso) {
      toast.error("Please enter both End Date and End Time.");
      return;
    }
    const startedIso =
      completeTarget.startedAt ||
      combineIstDateTime(completeStartDate, completeStartTime);
    if (!startedIso) {
      toast.error("Please enter both Start Date and Start Time.");
      return;
    }
    const startMs = new Date(startedIso).getTime();
    const endMs = new Date(endedIso).getTime();
    if (endMs < startMs) {
      toast.error("End Date & Time cannot be earlier than Start Date & Time.");
      return;
    }

    setSavingComplete(true);
    try {
      const res = await fetch(`/api/crm/tasks/${completeTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "COMPLETE",
          ...(completeTarget.startedAt ? {} : { startedAt: startedIso }),
          endedAt: endedIso,
          completionRemark: completionRemark.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to complete task.");
        return;
      }
      toast.success("Task completed!");
      setCompleteTarget(null);
      fetchTasks();
    } finally {
      setSavingComplete(false);
    }
  };

  const handleQuickStart = async (t: CrmTaskItem) => {
    setBusyTaskId(t.id);
    try {
      const res = await fetch(`/api/crm/tasks/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "START" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to start task.");
        return;
      }
      toast.success("Task started — Start Date & Time captured.");
      fetchTasks();
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleQuickComplete = async (t: CrmTaskItem) => {
    setBusyTaskId(t.id);
    try {
      const res = await fetch(`/api/crm/tasks/${t.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "COMPLETE" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to complete task.");
        return;
      }
      toast.success("Task completed — End Date & Time captured.");
      fetchTasks();
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleInlineStatusChange = async (
    t: CrmTaskItem,
    nextVal: string,
    isLeaderForRow: boolean
  ) => {
    if (nextVal === t.rawStatus) return;
    if (nextVal === "IN_PROGRESS") {
      await handleQuickStart(t);
      return;
    }
    if (nextVal === "COMPLETED") {
      await handleQuickComplete(t);
      return;
    }
    if (nextVal === "REOPENED") {
      await handleReopen(t);
      return;
    }
    if (nextVal === "PENDING" && isLeaderForRow) {
      setBusyTaskId(t.id);
      try {
        const res = await fetch(`/api/crm/tasks/${t.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "RESET_PENDING" }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          toast.error(data.error || "Failed to reset task to Pending.");
          return;
        }
        toast.success("Task reset to Pending.");
        fetchTasks();
      } finally {
        setBusyTaskId(null);
      }
    }
  };

  const handleReopen = async (t: CrmTaskItem) => {
    const res = await fetch(`/api/crm/tasks/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "REOPEN" }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      toast.error(data.error || "Failed to reopen task.");
      return;
    }
    toast.success("Task reopened.");
    setDetailTask(null);
    fetchTasks();
  };

  const handleDelete = async (t: CrmTaskItem) => {
    if (!confirm(`Delete task "${t.title}"?`)) return;
    const res = await fetch(`/api/crm/tasks/${t.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok || !data.success) {
      toast.error(data.error || "Failed to delete task.");
      return;
    }
    toast.success("Task deleted.");
    fetchTasks();
  };

  return (
    <PermissionGuard product="CRM" moduleKey="tasks">
      <div className="space-y-5 min-w-0 max-w-full overflow-x-hidden">
        {/* Top KPI Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {[
            {
              key: "ALL",
              label: "Total Tasks",
              value: kpis.total,
              icon: ListTodo,
              iconWrap: "bg-slate-100 text-slate-600",
            },
            {
              key: "PENDING",
              label: "Pending",
              value: kpis.pending,
              icon: Clock,
              iconWrap: "bg-amber-50 text-amber-600",
            },
            {
              key: "IN_PROGRESS",
              label: "In Progress",
              value: kpis.inProgress,
              icon: PlayCircle,
              iconWrap: "bg-sky-50 text-sky-600",
            },
            {
              key: "COMPLETED",
              label: "Completed",
              value: kpis.completed,
              icon: CheckCircle2,
              iconWrap: "bg-emerald-50 text-emerald-600",
            },
            {
              key: "OVERDUE",
              label: "Overdue",
              value: kpis.overdue,
              icon: AlertTriangle,
              iconWrap: "bg-rose-50 text-rose-600",
            },
          ].map((card) => {
            const Icon = card.icon;
            const active = statusFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setStatusFilter(card.key)}
                className={`rounded-xl border px-4 py-3.5 text-left transition-all flex items-center justify-between gap-3 shadow-xs hover:shadow-sm ${
                  active
                    ? "border-orange-400 bg-orange-50/30 ring-1 ring-orange-400/30"
                    : "bg-white border-slate-200/80 hover:border-slate-300"
                }`}
              >
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {card.label}
                  </div>
                  <div className="text-2xl font-bold text-slate-900 mt-0.5 tabular-nums">
                    {card.value}
                  </div>
                </div>
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${card.iconWrap}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
              </button>
            );
          })}
        </div>

        {/* Streamlined Filter & Action Toolbar */}
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-xs p-3.5">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
              <Input
                placeholder="Search task or team member..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 text-xs bg-[#FCFAF7] border-slate-200"
              />
            </div>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 shrink-0"
            >
              <option value="ALL">All Priorities</option>
              <option value="URGENT">Urgent</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>

            {canAssign && employees.length > 1 && (
              <select
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 max-w-[180px] shrink-0"
              >
                <option value="ALL">All Members</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
            )}

            {canAssign && (
              <Button
                type="button"
                size="sm"
                onClick={openNewAssignModal}
                className="h-9 px-4 rounded-xl bg-[#F0944D] hover:bg-[#e08239] text-white text-xs font-semibold gap-1.5 shadow-xs shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Assign Task
              </Button>
            )}
          </div>
        </div>

        {/* Tasks Table (7 Clean Columns) */}
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4">Task</th>
                  <th className="py-3.5 px-3">Priority</th>
                  <th className="py-3.5 px-3">Status</th>
                  <th className="py-3.5 px-3">Assignee</th>
                  <th className="py-3.5 px-3">Target Due</th>
                  <th className="py-3.5 px-3">Start / End</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin inline mr-2 text-[#F0944D]" />
                      Loading tasks...
                    </td>
                  </tr>
                ) : tasks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-14 text-center">
                      <div className="flex flex-col items-center justify-center space-y-2">
                        <CheckCircle2 className="w-9 h-9 text-[#ACCAD5]" />
                        <p className="text-sm font-bold text-slate-700">
                          {statusFilter === "ALL"
                            ? "No tasks found"
                            : `No ${statusFilter.replace("_", " ").toLowerCase()} tasks`}
                        </p>
                        <p className="text-xs text-slate-400">
                          {statusFilter === "ALL"
                            ? "Assign a new task or adjust your search and priority filters."
                            : "Try switching to Total Tasks or another status card above."}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  tasks.map((t) => {
                    const isLeaderForRow =
                      isSuperAdmin || t.assignedById === currentUserId || canAssign;
                    const canMutateRow = t.assignedToId === currentUserId || isLeaderForRow;

                    return (
                      <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 max-w-[260px]">
                          <button
                            type="button"
                            onClick={() => setDetailTask(t)}
                            className="text-left group/title focus:outline-none w-full"
                            title="View task details"
                          >
                            <div className="font-bold text-slate-900 group-hover/title:text-[#D97724] transition-colors truncate">
                              {t.title}
                            </div>
                            {t.description && (
                              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                {t.description}
                              </div>
                            )}
                          </button>
                        </td>

                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getPriorityBadge(
                              t.priority
                            )}`}
                          >
                            {t.priority}
                          </span>
                        </td>

                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="flex flex-col gap-1 items-start">
                            {canMutateRow ? (
                              <select
                                aria-label="Change task status"
                                disabled={busyTaskId === t.id}
                                value={t.rawStatus}
                                onChange={(e) =>
                                  handleInlineStatusChange(t, e.target.value, isLeaderForRow)
                                }
                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#F0944D]/40 transition-colors disabled:opacity-60 ${getStatusBadge(
                                  t.status,
                                  t.isOverdue
                                )}`}
                              >
                                {(t.rawStatus === "PENDING" || isLeaderForRow) && (
                                  <option value="PENDING" className="bg-white text-slate-800">
                                    {t.isOverdue && t.rawStatus === "PENDING"
                                      ? "Overdue"
                                      : "Pending"}
                                  </option>
                                )}
                                <option value="IN_PROGRESS" className="bg-white text-slate-800">
                                  In Progress
                                </option>
                                <option value="COMPLETED" className="bg-white text-slate-800">
                                  Completed
                                </option>
                                {(isLeaderForRow || t.rawStatus === "REOPENED") && (
                                  <option value="REOPENED" className="bg-white text-slate-800">
                                    Reopened
                                  </option>
                                )}
                              </select>
                            ) : (
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadge(
                                  t.status,
                                  t.isOverdue
                                )}`}
                              >
                                {t.status.replace("_", " ")}
                              </span>
                            )}
                            {t.rawStatus === "COMPLETED" && t.dueAt && (
                              <span
                                className={`text-[10px] font-semibold ${
                                  t.completedLate ? "text-rose-600" : "text-emerald-600"
                                }`}
                              >
                                {t.completedLate ? "Late" : "On Time"}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                              {t.assignedToName.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900">
                                {t.assignedToName}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {t.assignedToDesignation} • {t.assignedToBranch}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-700">
                          {formatIstDateTime(t.dueAt)}
                        </td>

                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="flex flex-col gap-1 items-start">
                            {t.startedAt ? (
                              <div className="text-[11px] text-slate-600 font-mono">
                                <span className="font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-400 mr-1">
                                  Start:
                                </span>
                                {formatIstDateTime(t.startedAt)}
                              </div>
                            ) : (t.rawStatus === "PENDING" || t.rawStatus === "REOPENED") &&
                              canMutateRow ? (
                              <button
                                type="button"
                                disabled={busyTaskId === t.id}
                                onClick={() => handleQuickStart(t)}
                                className="inline-flex items-center gap-1 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                              >
                                {busyTaskId === t.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Play className="w-3 h-3 fill-current" />
                                )}
                                Start
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">—</span>
                            )}

                            {t.endedAt ? (
                              <div className="text-[11px] text-slate-600 font-mono">
                                <span className="font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-400 mr-1">
                                  End:
                                </span>
                                {formatIstDateTime(t.endedAt)}
                              </div>
                            ) : t.rawStatus === "IN_PROGRESS" && canMutateRow ? (
                              <button
                                type="button"
                                disabled={busyTaskId === t.id}
                                onClick={() => handleQuickComplete(t)}
                                className="inline-flex items-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                              >
                                {busyTaskId === t.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Check className="w-3 h-3 stroke-[2.5]" />
                                )}
                                End
                              </button>
                            ) : null}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1">
                            {isLeaderForRow && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() => openEditModal(t)}
                                className="h-7 w-7 text-slate-500 hover:text-slate-800"
                                title="Edit Task"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            {(isSuperAdmin || t.assignedById === currentUserId) && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() => handleDelete(t)}
                                className="h-7 w-7 text-rose-500 hover:bg-rose-50"
                                title="Delete Task"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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
        </div>

        {/* Assign / Edit Task Modal */}
        <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
          <DialogContent className="max-w-xl bg-white rounded-2xl p-0 overflow-visible border border-slate-200/90 shadow-2xl">
            <DialogHeader className="px-6 pt-5 pb-3 border-b border-slate-100">
              <DialogTitle className="text-base font-bold text-slate-900">
                {editingTask ? "Edit Task" : "Assign New Task"}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Delegate tasks to reporting team members with priority and target deadline.
              </DialogDescription>
            </DialogHeader>

            <div className="px-6 py-4 space-y-4 text-xs max-h-[68vh] overflow-y-auto">
              <div>
                <Label className="text-xs font-semibold text-slate-800">
                  Task Title
                </Label>
                <Input
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g., Follow up with Gujarat Innovator leads"
                  className="h-9 text-xs mt-1.5 bg-[#FCFAF7]"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-800">
                  Description / Instructions
                </Label>
                <textarea
                  rows={3}
                  value={taskDesc}
                  onChange={(e) => setTaskDesc(e.target.value)}
                  placeholder="Clear execution instructions..."
                  className="w-full mt-1.5 p-2.5 rounded-xl border border-slate-200 bg-[#FCFAF7] text-xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/30 focus:border-[#F0944D]"
                />
              </div>

              <div className="pt-1 border-t border-slate-100 space-y-3">
                <div>
                  <Label className="text-xs font-semibold text-slate-800">Priority</Label>
                  <select
                    value={taskPriority}
                    onChange={(e) =>
                      setTaskPriority(
                        e.target.value as "LOW" | "MEDIUM" | "HIGH" | "URGENT"
                      )
                    }
                    className="w-full h-9 px-2.5 mt-1.5 rounded-xl border border-slate-200 bg-[#FCFAF7] text-xs font-medium text-slate-800"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-semibold text-slate-800">
                      Target Due Date
                    </Label>
                    <Input
                      type="date"
                      value={taskDueDate}
                      onChange={(e) => setTaskDueDate(e.target.value)}
                      className="h-9 text-xs mt-1.5 bg-[#FCFAF7]"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold text-slate-800">
                      Target Due Time
                    </Label>
                    <Input
                      type="time"
                      value={taskDueTime}
                      onChange={(e) => setTaskDueTime(e.target.value)}
                      className="h-9 text-xs mt-1.5 bg-[#FCFAF7]"
                    />
                  </div>
                </div>
              </div>

              {/* Closed Click-to-Open Multi-Select Dropdown */}
              <div className="pt-1 border-t border-slate-100 relative" ref={assignDropdownRef}>
                <Label className="text-xs font-semibold text-slate-800">
                  {editingTask
                    ? "Assignee"
                    : `Assign To (${selectedAssignees.length} selected)`}
                </Label>

                <button
                  type="button"
                  onClick={() => setAssignDropdownOpen((prev) => !prev)}
                  className="w-full mt-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-[#FCFAF7] hover:border-[#F0944D]/70 flex items-center justify-between text-xs text-slate-700 transition-colors"
                >
                  <span className={selectedAssignees.length === 0 ? "text-slate-400" : "font-medium text-slate-800"}>
                    {selectedAssignees.length === 0
                      ? "Select team members..."
                      : `${selectedAssignees.length} team member${selectedAssignees.length > 1 ? "s" : ""} selected`}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform ${
                      assignDropdownOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {/* Removable Pill Chips for Selected Assignees */}
                {selectedAssignees.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {selectedAssignees.map((empId) => {
                      const emp = employees.find((e) => e.id === empId);
                      if (!emp) return null;
                      return (
                        <span
                          key={emp.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 text-[#C66318] border border-[#F0944D]/40 text-[11px] font-semibold"
                        >
                          <span>{emp.name}</span>
                          {!editingTask && (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedAssignees((prev) =>
                                  prev.filter((id) => id !== emp.id)
                                )
                              }
                              className="hover:text-rose-600"
                              aria-label={`Remove ${emp.name}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}

                {assignDropdownOpen && (
                  <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
                    <div className="p-2 border-b border-slate-100 bg-slate-50/80 space-y-1.5 sticky top-0">
                      <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                        <Input
                          autoFocus
                          placeholder="Search by name, role, or branch..."
                          value={empSearch}
                          onChange={(e) => setEmpSearch(e.target.value)}
                          className="pl-8 h-8 text-xs bg-white"
                        />
                      </div>
                      {!editingTask && (
                        <div className="flex items-center justify-between px-1 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedAssignees(filteredModalEmployees.map((e) => e.id))
                            }
                            className="font-semibold text-[#C66318] hover:underline"
                          >
                            Select All ({filteredModalEmployees.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedAssignees([])}
                            className="text-slate-500 hover:text-slate-800"
                          >
                            Clear
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                      {filteredModalEmployees.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-400">
                          No matching team members.
                        </div>
                      ) : (
                        filteredModalEmployees.map((emp) => {
                          const checked = selectedAssignees.includes(emp.id);
                          return (
                            <div
                              key={emp.id}
                              onClick={() => {
                                if (editingTask) {
                                  setSelectedAssignees([emp.id]);
                                  setAssignDropdownOpen(false);
                                } else {
                                  setSelectedAssignees((prev) =>
                                    prev.includes(emp.id)
                                      ? prev.filter((id) => id !== emp.id)
                                      : [...prev, emp.id]
                                  );
                                }
                              }}
                              className={`flex items-center justify-between px-3 py-2 cursor-pointer transition-colors ${
                                checked ? "bg-orange-50/50" : "hover:bg-slate-50"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                                  {emp.name.slice(0, 2).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 truncate">
                                    {emp.name}
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {emp.designation} • {emp.branch}
                                  </div>
                                </div>
                              </div>
                              <div
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                  checked
                                    ? "bg-[#F0944D] border-[#F0944D] text-white"
                                    : "border-slate-300 bg-white"
                                }`}
                              >
                                {checked && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="sticky bottom-0 px-6 py-3.5 bg-[#FCFAF7] border-t border-slate-100 rounded-b-2xl flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAssignOpen(false)}
                className="text-xs font-semibold uppercase tracking-wide"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={savingAssign}
                onClick={handleSaveTask}
                className="bg-[#F0944D] hover:bg-[#e08239] text-white text-xs font-semibold uppercase tracking-wide px-4"
              >
                {savingAssign && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                {editingTask ? "Save Changes" : "Assign Task"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Start Task Modal */}
        <Dialog open={Boolean(startTarget)} onOpenChange={(v) => !v && setStartTarget(null)}>
          <DialogContent className="max-w-md bg-white rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-sky-600" />
                Start Task
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Confirm your exact Start Date &amp; Time for &ldquo;{startTarget?.title}&rdquo;.
              </DialogDescription>
            </DialogHeader>
            <div className="py-2 grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Start Date <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Start Time <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setStartTarget(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={savingStart}
                onClick={handleConfirmStart}
                className="bg-sky-600 hover:bg-sky-700 text-white"
              >
                {savingStart && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                Confirm Start
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Complete Task Modal */}
        <Dialog
          open={Boolean(completeTarget)}
          onOpenChange={(v) => !v && setCompleteTarget(null)}
        >
          <DialogContent className="max-w-md bg-white rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Complete Task
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                {completeTarget?.startedAt
                  ? `Started at: ${formatIstDateTime(completeTarget.startedAt)}`
                  : `Log Start & End Date/Time for "${completeTarget?.title}".`}
              </DialogDescription>
            </DialogHeader>
            <div className="py-2 space-y-3 text-xs">
              {!completeTarget?.startedAt && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">
                      Start Date <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      type="date"
                      value={completeStartDate}
                      onChange={(e) => setCompleteStartDate(e.target.value)}
                      className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">
                      Start Time <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      type="time"
                      value={completeStartTime}
                      onChange={(e) => setCompleteStartTime(e.target.value)}
                      className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                    />
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    End Date <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    End Time <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="h-9 text-xs mt-1 bg-[#FCFAF7]"
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Work / Completion Remark (Optional)
                </Label>
                <textarea
                  rows={3}
                  value={completionRemark}
                  onChange={(e) => setCompletionRemark(e.target.value)}
                  placeholder="Summary of work completed..."
                  className="w-full mt-1 p-2.5 rounded-lg border border-slate-200 text-xs bg-[#FCFAF7]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setCompleteTarget(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={savingComplete}
                onClick={handleConfirmComplete}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {savingComplete && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                Mark Completed
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Task Details Modal */}
        <Dialog open={Boolean(detailTask)} onOpenChange={(v) => !v && setDetailTask(null)}>
          <DialogContent className="max-w-lg bg-white rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">{detailTask?.title}</DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Assigned to {detailTask?.assignedToName} by {detailTask?.assignedByName}
              </DialogDescription>
            </DialogHeader>
            {detailTask && (
              <div className="space-y-3 py-2 text-xs">
                <div className="flex flex-wrap gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getPriorityBadge(
                      detailTask.priority
                    )}`}
                  >
                    {detailTask.priority}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadge(
                      detailTask.status,
                      detailTask.isOverdue
                    )}`}
                  >
                    {detailTask.status.replace("_", " ")}
                  </span>
                </div>
                {detailTask.description && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 whitespace-pre-wrap">
                    {detailTask.description}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                  <div className="p-2.5 rounded-xl bg-slate-50">
                    <div className="text-slate-400">Target Due</div>
                    <div className="font-semibold">{formatIstDateTime(detailTask.dueAt)}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50">
                    <div className="text-slate-400">Time Taken</div>
                    <div className="font-bold text-[#3D6472]">
                      {formatDurationMinutes(detailTask.durationMinutes)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50">
                    <div className="text-slate-400">Started At</div>
                    <div className="font-semibold">{formatIstDateTime(detailTask.startedAt)}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50">
                    <div className="text-slate-400">Ended At</div>
                    <div className="font-semibold">{formatIstDateTime(detailTask.endedAt)}</div>
                  </div>
                </div>
                {detailTask.completionRemark && (
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
                    <div className="font-bold text-emerald-800 mb-1">Completion Remark</div>
                    <div className="text-slate-700 whitespace-pre-wrap">
                      {detailTask.completionRemark}
                    </div>
                  </div>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </PermissionGuard>
  );
}
