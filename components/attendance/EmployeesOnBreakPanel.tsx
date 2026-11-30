"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Coffee, RefreshCw, Clock, User, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActiveBreakItem, getActiveBreaksAction } from "@/lib/actions/attendance";

export default function EmployeesOnBreakPanel() {
  const [breaks, setBreaks] = useState<ActiveBreakItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState<number>(Date.now());

  const fetchBreaks = async (isManual = false) => {
    if (isManual) setIsRefreshing(true);
    try {
      const res = await getActiveBreaksAction();
      if (res.success && res.data) {
        setBreaks(res.data);
      }
    } catch (e) {
      console.error("Failed to load active breaks:", e);
    } finally {
      setIsLoading(false);
      if (isManual) setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchBreaks();
    // Poll every 15 seconds for new breaks / ended breaks
    const pollInterval = setInterval(() => {
      fetchBreaks();
    }, 15000);
    return () => clearInterval(pollInterval);
  }, []);

  // Live ticking counter every 1 second
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatElapsed = (isoTime: string) => {
    const startMs = new Date(isoTime).getTime();
    const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remMins = mins % 60;
      return `${hrs}h ${remMins}m ${secs}s`;
    }
    return `${mins}m ${secs.toString().padStart(2, "0")}s`;
  };

  const formatTimeStr = (isoTime: string) => {
    return new Date(isoTime).toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  return (
    <div className="relative overflow-hidden rounded-[28px] bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/80 dark:border-slate-800 shadow-[0_12px_36px_rgba(0,0,0,0.03)] p-6 mb-8 transition-all">
      {/* Background ambient warm glow */}
      <div className="absolute -right-20 -top-20 h-48 w-48 rounded-full bg-amber-400/15 blur-3xl pointer-events-none" />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-amber-400 shadow-2xs">
            <Coffee className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Staff Currently on Break
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100/80 dark:bg-amber-900/40 text-amber-900 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                </span>
                {breaks.length} Active
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Real-time monitor of staff taking their 2 daily breaks (Lunch & Tea)
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => fetchBreaks(true)}
          disabled={isRefreshing}
          className="self-start sm:self-auto rounded-xl border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Body List */}
      <div className="mt-4">
        {isLoading ? (
          <div className="py-8 flex flex-col items-center justify-center text-slate-400 gap-2">
            <RefreshCw className="h-5 w-5 animate-spin text-amber-500" />
            <span className="text-xs">Checking real-time breaks...</span>
          </div>
        ) : breaks.length === 0 ? (
          <div className="py-7 px-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700/60 flex items-center justify-center text-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              No staff members are currently on break. All active employees are clocked in and working.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <AnimatePresence>
              {breaks.map((b) => {
                const initials = b.employeeName
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase();

                const isLunch = b.breakNumber === 1;

                return (
                  <motion.div
                    key={b.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-white dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 shadow-2xs hover:shadow-xs transition-shadow"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {b.avatarUrl ? (
                        <img
                          src={b.avatarUrl}
                          alt={b.employeeName}
                          className="h-10 w-10 rounded-full object-cover border border-amber-300 dark:border-amber-700 shrink-0"
                        />
                      ) : (
                        <div className="h-10 w-10 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 font-bold text-xs flex items-center justify-center border border-amber-300/80 dark:border-amber-700/60 shrink-0">
                          {initials}
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
                          {b.employeeName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {b.department} • {b.designation}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                              isLunch
                                ? "bg-amber-50 dark:bg-amber-950/50 border-amber-300 text-amber-800 dark:text-amber-300"
                                : "bg-orange-50 dark:bg-orange-950/50 border-orange-300 text-orange-800 dark:text-orange-300"
                            }`}
                          >
                            {isLunch ? "Break 1: Lunch" : "Break 2: Tea"}
                          </span>
                          <span className="text-[10px] text-slate-400 flex items-center gap-0.5">
                            <Clock className="h-2.5 w-2.5" />
                            {formatTimeStr(b.breakInAt)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Live Ticking Elapsed Counter */}
                    <div className="text-right shrink-0 ml-3">
                      <div className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                        Elapsed
                      </div>
                      <div className="font-mono font-bold text-sm text-amber-700 dark:text-amber-400">
                        {formatElapsed(b.breakInAt)}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}
