"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  Clock,
  FileCheck2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import AttendanceRegularizationModal from "./AttendanceRegularizationModal";

export interface PendingAttendanceException {
  id: string;
  date: string;
  dateLabel: string;
  clockInTime: string | null;
  clockInLabel: string | null;
  clockOutTime: string | null;
  flag:
    | "MISSED_PUNCH_OUT"
    | "SHORT_LEAVE_REQUIRED"
    | "HALF_DAY_REQUIRED"
    | "LATE_LOGIN";
  reason: string | null;
}

function getFlagBadge(flag: PendingAttendanceException["flag"]) {
  switch (flag) {
    case "MISSED_PUNCH_OUT":
      return {
        label: "Missed Punch-Out",
        cls: "bg-rose-50 text-rose-700 border-rose-200",
      };
    case "HALF_DAY_REQUIRED":
      return {
        label: "Half Day (>11:00 AM)",
        cls: "bg-rose-50 text-rose-700 border-rose-200",
      };
    case "SHORT_LEAVE_REQUIRED":
      return {
        label: "Short Leave (10:00–11:00 AM)",
        cls: "bg-amber-50 text-amber-800 border-amber-200",
      };
    default:
      return {
        label: "Late Login (>3/mo)",
        cls: "bg-amber-50 text-amber-800 border-amber-200",
      };
  }
}

export default function PendingAttendanceExceptionModal({
  externalOpen,
  onExternalOpenChange,
  onExceptionCountChange,
}: {
  externalOpen?: boolean;
  onExternalOpenChange?: (open: boolean) => void;
  onExceptionCountChange?: (count: number) => void;
}) {
  const router = useRouter();
  const [exceptions, setExceptions] = useState<PendingAttendanceException[]>([]);
  const [open, setOpen] = useState(false);
  const [arTarget, setArTarget] = useState<PendingAttendanceException | null>(null);

  const fetchExceptions = useCallback(async () => {
    try {
      const res = await fetch("/api/hrms/attendance/pending-exceptions", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && Array.isArray(json.exceptions)) {
        setExceptions(json.exceptions);
        onExceptionCountChange?.(json.exceptions.length);

        const todayKey = new Date().toLocaleDateString("en-CA", {
          timeZone: "Asia/Kolkata",
        });
        const snoozed =
          typeof window !== "undefined" &&
          sessionStorage.getItem(`ar_popup_snoozed_${todayKey}`) === "1";

        if (json.exceptions.length > 0 && !snoozed) {
          setOpen(true);
        }
      }
    } catch {
      // Ignore transient errors
    }
  }, [onExceptionCountChange]);

  useEffect(() => {
    fetchExceptions();
  }, [fetchExceptions]);

  useEffect(() => {
    if (externalOpen) {
      setOpen(true);
    }
  }, [externalOpen]);

  const handleClose = () => {
    const todayKey = new Date().toLocaleDateString("en-CA", {
      timeZone: "Asia/Kolkata",
    });
    if (typeof window !== "undefined") {
      sessionStorage.setItem(`ar_popup_snoozed_${todayKey}`, "1");
    }
    setOpen(false);
    onExternalOpenChange?.(false);
  };

  if (arTarget) {
    return (
      <AttendanceRegularizationModal
        isOpen={true}
        onClose={() => {
          setArTarget(null);
          fetchExceptions();
        }}
        defaultDate={arTarget.date}
        defaultType={
          arTarget.flag === "MISSED_PUNCH_OUT" ? "MISSED_PUNCH" : "LATE_COMING"
        }
        onSuccess={() => {
          setArTarget(null);
          fetchExceptions();
        }}
      />
    );
  }

  if (!open || exceptions.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl rounded-3xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-amber-50/70 dark:bg-amber-950/30">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Attendance Action Required ({exceptions.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Prior working-day attendance exceptions require Regularization or Leave submission.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-white/80 cursor-pointer"
            aria-label="Snooze for this session"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-5 space-y-3">
          {exceptions.map((ex) => {
            const badge = getFlagBadge(ex.flag);
            return (
              <div
                key={ex.id}
                className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <Calendar className="h-3.5 w-3.5 text-[#F0944D]" />
                    <span>{ex.dateLabel}</span>
                    {ex.clockInLabel && (
                      <span className="inline-flex items-center gap-1 font-medium text-slate-500">
                        <Clock className="h-3 w-3" />
                        In: {ex.clockInLabel}
                      </span>
                    )}
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {ex.reason && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {ex.reason}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setArTarget(ex)}
                    className="h-8 px-3 rounded-xl bg-[#F0944D] hover:bg-[#d87c35] text-white text-xs font-semibold cursor-pointer"
                  >
                    <FileCheck2 className="h-3.5 w-3.5 mr-1.5" />
                    Submit AR Correction
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      handleClose();
                      router.push(`/hrms/leave?date=${ex.date}&type=SHORT_LEAVE`);
                    }}
                    className="h-8 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Short Leave (1.5h)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      handleClose();
                      router.push(`/hrms/leave?date=${ex.date}&type=HALF_DAY`);
                    }}
                    className="h-8 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Half Day
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      handleClose();
                      router.push(`/hrms/leave?date=${ex.date}&type=PAID_LEAVE`);
                    }}
                    className="h-8 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    Full Day Leave
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-6 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end bg-slate-50/70 dark:bg-slate-900">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClose}
            className="text-xs font-semibold text-slate-500 cursor-pointer"
          >
            Remind Me Later
          </Button>
        </div>
      </div>
    </div>
  );
}
