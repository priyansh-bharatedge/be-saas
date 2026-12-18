"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightCircle,
  Calendar,
  CalendarCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  ListTodo,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { PermissionGuard } from "@/components/auth/PermissionGuard";

interface PersonalTodoItem {
  id: string;
  title: string;
  notes: string | null;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  scheduledFor: string | null;
  isCompleted: boolean;
  completedAt: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

type TodoTab = "TODAY" | "UPCOMING" | "ALL" | "COMPLETED";

function getIstDateKey(iso?: string | null): string {
  const dt = iso ? new Date(iso) : new Date();
  return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function buildScheduledIso(dateStr: string, timeStr: string, todayKey: string): string | null {
  const d = dateStr.trim();
  const t = timeStr.trim();
  if (!d && !t) return null;
  const resolvedDate = d || todayKey;
  if (t) {
    return new Date(`${resolvedDate}T${t}:00+05:30`).toISOString();
  }
  // Date-only marker: :01 seconds distinguishes date-only from explicit 00:00 clock time
  return new Date(`${resolvedDate}T00:00:01+05:30`).toISOString();
}

function splitScheduledIso(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return { date: "", time: "" };
  const date = dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  if (dt.getUTCSeconds() === 1) {
    return { date, time: "" };
  }
  const time = dt.toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return { date, time };
}

function getTodoDeadlineMs(iso: string | null): number | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return null;
  if (dt.getUTCSeconds() === 1) {
    const dateKey = dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    return new Date(`${dateKey}T23:59:59+05:30`).getTime();
  }
  return dt.getTime();
}

function formatRemainingCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
}

function formatOverdueAgo(ms: number): string {
  const totalMin = Math.max(1, Math.floor(ms / 60000));
  if (totalMin < 60) return `Overdue by ${totalMin}m`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hrs < 24) return mins > 0 ? `Overdue by ${hrs}h ${mins}m` : `Overdue by ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `Overdue by ${days}d`;
}

function formatTodoSchedule(iso: string | null): { dateLabel: string; timeLabel: string | null } {
  if (!iso) return { dateLabel: "", timeLabel: null };
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return { dateLabel: "", timeLabel: null };

  const dateLabel = dt.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  if (dt.getUTCSeconds() === 1) {
    return { dateLabel, timeLabel: null };
  }

  const timeLabel = dt.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return { dateLabel, timeLabel };
}

function formatCompletedTime(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "";
  }
}

function getPriorityTone(priority: string) {
  switch (priority) {
    case "URGENT":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "HIGH":
      return "bg-amber-50 text-[#C66318] border-[#F0944D]/40";
    case "LOW":
      return "bg-slate-100 text-slate-600 border-slate-200";
    default:
      return "bg-sky-50 text-sky-700 border-sky-200";
  }
}

export default function TodoView() {
  const [todos, setTodos] = useState<PersonalTodoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TodoTab>("TODAY");

  // Quick-Add Bar State
  const [quickTitle, setQuickTitle] = useState("");
  const [quickDate, setQuickDate] = useState("");
  const [adding, setAdding] = useState(false);

  // Inline Edit State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editPriority, setEditPriority] = useState<"LOW" | "MEDIUM" | "HIGH" | "URGENT">("MEDIUM");
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [carryingForward, setCarryingForward] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const warnedTodoIdsRef = useRef<Set<string>>(new Set());

  const todayKey = useMemo(
    () => getIstDateKey(new Date(nowMs).toISOString()),
    [nowMs]
  );

  const hasImminentWarning = useMemo(() => {
    return todos.some((t) => {
      if (t.isCompleted) return false;
      const dl = getTodoDeadlineMs(t.scheduledFor);
      if (dl === null) return false;
      const diff = dl - nowMs;
      return diff > 0 && diff <= 15 * 60 * 1000;
    });
  }, [todos, nowMs]);

  useEffect(() => {
    const intervalMs = hasImminentWarning ? 1000 : 10000;
    const id = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [hasImminentWarning]);

  useEffect(() => {
    for (const t of todos) {
      if (t.isCompleted) continue;
      const dl = getTodoDeadlineMs(t.scheduledFor);
      if (dl === null) continue;
      const diff = dl - nowMs;
      if (diff > 0 && diff <= 15 * 60 * 1000 && !warnedTodoIdsRef.current.has(t.id)) {
        warnedTodoIdsRef.current.add(t.id);
        toast.warning(`Hurry up! "${t.title}" is due in ${formatRemainingCountdown(diff)}.`);
      }
    }
  }, [todos, nowMs]);

  const fetchTodos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/crm/todo", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.success) {
        setTodos(data.todos || []);
      } else {
        toast.error(data.error || "Failed to load personal to-dos.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTodos();
  }, [fetchTodos]);

  const overdueCount = useMemo(() => {
    return todos.filter((t) => {
      if (t.isCompleted) return false;
      const dl = getTodoDeadlineMs(t.scheduledFor);
      return dl !== null && dl <= nowMs;
    }).length;
  }, [todos, nowMs]);

  const tabCounts = useMemo(() => {
    const today = todos.filter(
      (t) =>
        !t.isCompleted &&
        (!t.scheduledFor || getIstDateKey(t.scheduledFor) <= todayKey)
    ).length;
    const upcoming = todos.filter(
      (t) => !t.isCompleted && t.scheduledFor && getIstDateKey(t.scheduledFor) > todayKey
    ).length;
    const allActive = todos.filter((t) => !t.isCompleted).length;
    const completed = todos.filter((t) => t.isCompleted).length;
    return { today, upcoming, allActive, completed };
  }, [todos, todayKey]);

  const visibleTodos = useMemo(() => {
    switch (activeTab) {
      case "TODAY":
        return todos.filter(
          (t) =>
            !t.isCompleted &&
            (!t.scheduledFor || getIstDateKey(t.scheduledFor) <= todayKey)
        );
      case "UPCOMING":
        return todos.filter(
          (t) => !t.isCompleted && t.scheduledFor && getIstDateKey(t.scheduledFor) > todayKey
        );
      case "COMPLETED":
        return todos.filter((t) => t.isCompleted);
      default:
        return todos.filter((t) => !t.isCompleted);
    }
  }, [todos, activeTab, todayKey]);

  const handleQuickAdd = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!quickTitle.trim()) {
      toast.error("Please enter a to-do title.");
      return;
    }

    setAdding(true);
    try {
      const scheduledFor = buildScheduledIso(quickDate, "", todayKey);
      const res = await fetch("/api/crm/todo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: quickTitle.trim(),
          notes: null,
          priority: "MEDIUM",
          scheduledFor,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to add to-do.");
        return;
      }
      setQuickTitle("");
      setQuickDate("");
      toast.success("Added to your personal to-do list.");
      fetchTodos();
    } finally {
      setAdding(false);
    }
  };

  const handleToggleComplete = async (todo: PersonalTodoItem) => {
    const next = !todo.isCompleted;
    setTodos((prev) =>
      prev.map((t) =>
        t.id === todo.id
          ? {
              ...t,
              isCompleted: next,
              completedAt: next ? new Date().toISOString() : null,
            }
          : t
      )
    );

    const res = await fetch(`/api/crm/todo/${todo.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isCompleted: next }),
    });
    if (!res.ok) {
      toast.error("Failed to update to-do.");
    }
    fetchTodos();
  };

  const handleSaveInlineEdit = async (id: string) => {
    if (!editTitle.trim()) {
      toast.error("Title cannot be empty.");
      return;
    }
    const scheduledFor = buildScheduledIso(editDate, editTime, todayKey);
    const res = await fetch(`/api/crm/todo/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: editTitle.trim(),
        notes: editNotes.trim() || null,
        priority: editPriority,
        scheduledFor,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      toast.error(data.error || "Failed to save changes.");
      return;
    }
    setEditingId(null);
    toast.success("To-do updated.");
    fetchTodos();
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/crm/todo/${id}`, { method: "DELETE" });
    if (res.ok) {
      setTodos((prev) => prev.filter((t) => t.id !== id));
      toast.success("To-do removed.");
    } else {
      toast.error("Failed to delete to-do.");
    }
  };

  const handleCarryForward = async () => {
    setCarryingForward(true);
    try {
      const res = await fetch("/api/crm/todo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CARRY_FORWARD" }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Moved ${data.movedCount} overdue item(s) to Today.`);
        fetchTodos();
      } else {
        toast.error(data.error || "Failed to carry forward overdue items.");
      }
    } finally {
      setCarryingForward(false);
    }
  };

  return (
    <PermissionGuard product="CRM" moduleKey="todo">
      <div className="space-y-5 w-full">
        {/* Top Summary Metric Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { key: "TODAY" as const, label: "Due Today", value: tabCounts.today, tone: "bg-white border-slate-200/80 text-slate-900" },
            { key: "UPCOMING" as const, label: "Upcoming", value: tabCounts.upcoming, tone: "bg-sky-50/70 border-sky-200/70 text-sky-900" },
            { key: "TODAY" as const, label: "Overdue", value: overdueCount, tone: "bg-rose-50/70 border-rose-200/70 text-rose-800" },
            { key: "COMPLETED" as const, label: "Completed", value: tabCounts.completed, tone: "bg-emerald-50/70 border-emerald-200/70 text-emerald-800" },
          ].map((m) => (
            <button
              key={m.label}
              type="button"
              onClick={() => setActiveTab(m.key)}
              className={`p-4 rounded-2xl border text-left transition-all shadow-2xs hover:shadow-sm ${m.tone}`}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                {m.label}
              </div>
              <div className="text-2xl font-extrabold mt-1 tabular-nums">{m.value}</div>
            </button>
          ))}
        </div>

        {/* Simplified Single-Row Quick-Add Bar */}
        <form
          onSubmit={handleQuickAdd}
          className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 min-w-0">
              <Label className="text-xs font-semibold text-slate-700">
                Task Title <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Add a personal task for today..."
                className="h-10 text-sm bg-[#FCFAF7] mt-1"
              />
            </div>

            <div className="w-full sm:w-44 shrink-0">
              <Label className="text-xs font-semibold text-slate-700">Due Date</Label>
              <Input
                type="date"
                value={quickDate}
                onChange={(e) => setQuickDate(e.target.value)}
                className="h-10 text-xs bg-[#FCFAF7] mt-1"
              />
            </div>

            <Button
              type="submit"
              disabled={adding}
              className="h-10 px-5 bg-[#F0944D] hover:bg-[#e08239] text-white text-xs font-bold uppercase tracking-wide gap-1.5 shrink-0"
            >
              {adding ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              Add
            </Button>
          </div>
        </form>

        {/* 2-Column Workspace: Left Filter Rail + Right Task List */}
        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-start">
          <div className="space-y-3 w-full lg:w-60">
            <div className="w-full bg-white border border-slate-200/80 rounded-2xl p-3 shadow-xs">
              <div className="text-[11px] font-semibold tracking-wider text-slate-400 px-3 pt-1 pb-2 uppercase">
                Views
              </div>
              <div className="space-y-1">
                {(
                  [
                    { key: "TODAY", label: "Today", count: tabCounts.today, icon: CalendarCheck },
                    { key: "UPCOMING", label: "Upcoming", count: tabCounts.upcoming, icon: CalendarClock },
                    { key: "ALL", label: "All Active", count: tabCounts.allActive, icon: ListTodo },
                    { key: "COMPLETED", label: "Completed", count: tabCounts.completed, icon: CheckCircle2 },
                  ] as const
                ).map((tab) => {
                  const isActive = activeTab === tab.key;
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTab(tab.key)}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                        isActive
                          ? "bg-orange-50/90 text-[#D97724] font-semibold border border-orange-200/80"
                          : "text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900 border border-transparent"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        {isActive && (
                          <span className="w-1 h-4 rounded-full bg-[#F0944D] shrink-0" />
                        )}
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? "text-[#F0944D]" : "text-slate-400"
                          }`}
                        />
                        <span className="truncate">{tab.label}</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs tabular-nums shrink-0 ${
                          isActive
                            ? "bg-[#F0944D] text-white font-semibold"
                            : "bg-slate-100 text-slate-600 font-medium"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-slate-100 my-2.5" />
              <div className="px-2 pb-1 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                  <span>Completed</span>
                  <span className="font-semibold text-slate-700 tabular-nums">
                    {tabCounts.completed} / {todos.length}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#F0944D] transition-all duration-300"
                    style={{
                      width: `${
                        todos.length > 0
                          ? Math.round((tabCounts.completed / todos.length) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {overdueCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={carryingForward}
                onClick={handleCarryForward}
                className="w-full h-9 px-3 rounded-xl bg-white text-[#C66318] border-[#F0944D]/50 text-[11px] font-semibold gap-1.5 justify-center"
              >
                <ArrowRightCircle className="w-3.5 h-3.5" />
                Carry Forward Overdue ({overdueCount})
              </Button>
            )}
          </div>

          {/* Right Main Panel: To-Do Cards */}
          <div className="min-w-0 space-y-2.5">
          {loading ? (
            <div className="p-12 rounded-2xl bg-white border border-slate-200/80 text-center text-xs text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin inline mr-2 text-[#F0944D]" />
              Loading your personal to-dos...
            </div>
          ) : visibleTodos.length === 0 ? (
            <div className="p-12 rounded-2xl bg-white border border-slate-200/80 text-center space-y-2">
              <CheckCircle2 className="w-9 h-9 text-[#ACCAD5] mx-auto" />
              <p className="text-sm font-bold text-slate-700">
                {activeTab === "COMPLETED"
                  ? "No completed items yet"
                  : "You're all caught up!"}
              </p>
              <p className="text-xs text-slate-400">
                Add a personal task above with an optional due date.
              </p>
            </div>
          ) : (
            visibleTodos.map((todo) => {
              const isEditing = editingId === todo.id;
              const deadlineMs = getTodoDeadlineMs(todo.scheduledFor);
              const remainingMs =
                !todo.isCompleted && deadlineMs !== null ? deadlineMs - nowMs : null;
              const isOverdue = remainingMs !== null && remainingMs <= 0;
              const isWarning =
                remainingMs !== null && remainingMs > 0 && remainingMs <= 15 * 60 * 1000;
              const sched = formatTodoSchedule(todo.scheduledFor);

              return (
                <div
                  key={todo.id}
                  className={`group border rounded-xl p-4 transition-all shadow-2xs flex items-start justify-between gap-3 ${
                    isOverdue
                      ? "border-rose-300 bg-rose-50/50"
                      : isWarning
                        ? "border-amber-300 bg-amber-50/40"
                        : "bg-white border-slate-200/80 hover:border-orange-200"
                  }`}
                >
                  <div className="flex items-start gap-3.5 flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleToggleComplete(todo)}
                      className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                        todo.isCompleted
                          ? "bg-emerald-600 border-emerald-600 text-white"
                          : "border-slate-300 bg-white hover:border-[#F0944D]"
                      }`}
                      aria-label={todo.isCompleted ? "Mark incomplete" : "Mark complete"}
                    >
                      {todo.isCompleted && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>

                    {isEditing ? (
                      <div className="flex-1 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <Input
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="sm:col-span-5 h-8 text-xs bg-[#FCFAF7]"
                          />
                          <select
                            value={editPriority}
                            onChange={(e) =>
                              setEditPriority(
                                e.target.value as "LOW" | "MEDIUM" | "HIGH" | "URGENT"
                              )
                            }
                            className="sm:col-span-2 h-8 px-2 rounded-lg border border-slate-200 bg-[#FCFAF7] text-xs"
                          >
                            <option value="LOW">Low</option>
                            <option value="MEDIUM">Medium</option>
                            <option value="HIGH">High</option>
                            <option value="URGENT">Urgent</option>
                          </select>
                          <Input
                            type="date"
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                            className="sm:col-span-3 h-8 text-xs bg-[#FCFAF7]"
                          />
                          <Input
                            type="time"
                            value={editTime}
                            onChange={(e) => setEditTime(e.target.value)}
                            className="sm:col-span-2 h-8 text-xs bg-[#FCFAF7]"
                          />
                        </div>
                        <Input
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          placeholder="Optional note..."
                          className="h-8 text-xs bg-[#FCFAF7]"
                        />
                      </div>
                    ) : (
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-bold transition-all ${
                              todo.isCompleted
                                ? "line-through text-slate-400"
                                : "text-slate-900"
                            }`}
                          >
                            {todo.title}
                          </span>
                          {isWarning && remainingMs !== null && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300 animate-pulse tabular-nums">
                              ⏳ Hurry up! Complete on time — {formatRemainingCountdown(remainingMs)} left
                            </span>
                          )}
                          {isOverdue && remainingMs !== null && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 border border-rose-300">
                              <AlertTriangle className="w-3 h-3" />
                              ⚠ Overdue — Time is up! ({formatOverdueAgo(Math.abs(remainingMs))})
                            </span>
                          )}
                        </div>
                        {(sched.dateLabel || sched.timeLabel || (todo.isCompleted && todo.completedAt)) && (
                          <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px]">
                            {sched.dateLabel && (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
                                  isOverdue
                                    ? "bg-rose-50/70 text-rose-600 font-semibold border-rose-200"
                                    : isWarning
                                      ? "bg-amber-50 text-amber-800 font-semibold border-amber-200"
                                      : "bg-slate-50 text-slate-600 border-slate-200/80"
                                }`}
                              >
                                <Calendar className="w-3 h-3" />
                                {sched.dateLabel}
                                {sched.timeLabel ? ` • ${sched.timeLabel}` : ""}
                              </span>
                            )}
                            {todo.isCompleted && todo.completedAt && (
                              <span className="text-emerald-600 font-medium">
                                Completed {formatCompletedTime(todo.completedAt)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0 opacity-85 group-hover:opacity-100 transition-opacity">
                    {isEditing ? (
                      <>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => handleSaveInlineEdit(todo.id)}
                          className="h-7 w-7 text-emerald-600"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                          className="h-7 w-7 text-slate-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => {
                            const split = splitScheduledIso(todo.scheduledFor);
                            setEditingId(todo.id);
                            setEditTitle(todo.title);
                            setEditNotes(todo.notes || "");
                            setEditPriority(todo.priority);
                            setEditDate(split.date);
                            setEditTime(split.time);
                          }}
                          className="h-7 w-7 text-slate-400 hover:text-slate-700"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => handleDelete(todo.id)}
                          className="h-7 w-7 text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
          </div>
        </div>
      </div>
    </PermissionGuard>
  );
}
