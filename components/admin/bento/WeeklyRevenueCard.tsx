"use client";

import { useState, useMemo } from "react";
import { ArrowUpRight, Calendar, IndianRupee } from "lucide-react";
import { cn } from "@/lib/utils";
import { BentoWeeklyRevenueDay } from "@/lib/actions/super-admin-bento";
import { formatCompactINR, formatINR } from "./bento-utils";

interface WeeklyRevenueCardProps {
  timeline: BentoWeeklyRevenueDay[];
  onDateRangeChange?: (from: string, to: string) => void;
  className?: string;
}

export function WeeklyRevenueCard({
  timeline,
  onDateRangeChange,
  className,
}: WeeklyRevenueCardProps) {
  // Local state for 7-day date inputs
  const defaultFrom = timeline.length > 0 ? timeline[0].date : new Date().toISOString().slice(0, 10);
  const defaultTo =
    timeline.length > 0
      ? timeline[timeline.length - 1].date
      : new Date().toISOString().slice(0, 10);

  const [fromDate, setFromDate] = useState(defaultFrom);
  const [toDate, setToDate] = useState(defaultTo);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Compute maximum allowed To date: From + 6 days (max 7-day range)
  const maxToDate = useMemo(() => {
    if (!fromDate) return "";
    const d = new Date(fromDate);
    d.setDate(d.getDate() + 6);
    return d.toISOString().slice(0, 10);
  }, [fromDate]);

  const handleFromChange = (newFrom: string) => {
    setFromDate(newFrom);
    // If current toDate is beyond newFrom + 6 or before newFrom, clamp it
    const dFrom = new Date(newFrom);
    const dMax = new Date(newFrom);
    dMax.setDate(dFrom.getDate() + 6);
    const maxStr = dMax.toISOString().slice(0, 10);

    let nextTo = toDate;
    if (toDate < newFrom || toDate > maxStr) {
      nextTo = maxStr;
      setToDate(maxStr);
    }
    if (onDateRangeChange) {
      onDateRangeChange(newFrom, nextTo);
    }
  };

  const handleToChange = (newTo: string) => {
    // Clamp to at most maxToDate
    let clampedTo = newTo;
    if (maxToDate && newTo > maxToDate) {
      clampedTo = maxToDate;
    }
    if (fromDate && clampedTo < fromDate) {
      clampedTo = fromDate;
    }
    setToDate(clampedTo);
    if (onDateRangeChange) {
      onDateRangeChange(fromDate, clampedTo);
    }
  };

  // Metrics
  const totalWeeklyRevenue = timeline.reduce((acc, d) => acc + d.amount, 0);
  const maxDayVal = Math.max(...timeline.map((d) => d.amount), 1);
  const peakIdx = timeline.findIndex((d) => d.isPeak);
  const activeIdx = hoveredIdx !== null ? hoveredIdx : peakIdx !== -1 ? peakIdx : 3;
  const activeDay = timeline[activeIdx] || timeline[0];

  return (
    <div
      className={cn(
        "rounded-3xl p-6 bg-white/60 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] flex flex-col justify-between min-h-[340px] relative select-none",
        className
      )}
    >
      {/* Header with Title & Compact 7-day Date Range Picker */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
              Weekly Revenue
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/60">
              Payment Records
            </span>
          </div>

          <div className="w-7 h-7 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-colors">
            <ArrowUpRight className="w-4 h-4" />
          </div>
        </div>

        {/* Dynamic Compact From - To Selector (enforces max 7-day range) */}
        <div className="mt-2 flex items-center gap-1.5 text-[11px] bg-slate-50/80 p-1.5 rounded-xl border border-slate-200/60">
          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase">From:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => handleFromChange(e.target.value)}
              className="bg-transparent text-slate-800 font-bold text-[10px] outline-none cursor-pointer p-0"
              title="From Date (starts 7-day range)"
            />
          </div>
          <span className="text-slate-300">→</span>
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase">To:</span>
            <input
              type="date"
              value={toDate}
              min={fromDate}
              max={maxToDate}
              onChange={(e) => handleToChange(e.target.value)}
              className="bg-transparent text-slate-800 font-bold text-[10px] outline-none cursor-pointer p-0"
              title="To Date (max 7 days from start)"
            />
          </div>
        </div>

        {/* Total Metric */}
        <div className="mt-3 flex items-baseline justify-between">
          <div>
            <div className="text-xl font-black text-slate-900 tracking-tight">
              {formatINR(totalWeeklyRevenue)}
            </div>
            <div className="text-[10px] text-slate-400 font-medium">
              Collected via live payment records
            </div>
          </div>
          <div className="text-[10px] font-extrabold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/50">
            {timeline.reduce((acc, d) => acc + d.paymentCount, 0)} Collections
          </div>
        </div>
      </div>

      {/* Visual Bar Area with 7 Vertical Tracks (Reference Image 3) */}
      <div className="relative mt-4 pt-10">
        {/* Floating Tooltip Card (Reference Image 3 styling) */}
        {activeDay && (
          <div className="absolute top-0 left-1/2 -translate-x-1/2 z-20 pointer-events-none transition-all duration-200">
            <div className="bg-white/95 backdrop-blur-xl border border-slate-200/90 shadow-[0_12px_30px_rgba(15,23,42,0.12)] rounded-2xl p-2.5 px-3 min-w-[170px] space-y-1">
              <div className="text-[10px] font-black text-slate-800 pb-1 border-b border-slate-100 flex items-center justify-between">
                <span>{activeDay.fullDateLabel}</span>
                {activeDay.isPeak && (
                  <span className="text-[8px] font-black uppercase text-indigo-600 bg-indigo-50 px-1 py-0.2 rounded">
                    Peak
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between text-[10px]">
                <div className="flex items-center gap-1.5 text-slate-500 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>Payments</span>
                </div>
                <span className="font-bold text-slate-800">{activeDay.paymentCount}</span>
              </div>
              <div className="flex items-center justify-between text-[10px]">
                <div className="flex items-center gap-1.5 text-indigo-600 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />
                  <span>Total Revenue</span>
                </div>
                <span className="font-black text-slate-900">{formatCompactINR(activeDay.amount)}</span>
              </div>
            </div>
          </div>
        )}

        {/* 7 Vertical Rounded Tracks (Taller Spacious Bars) */}
        <div className="flex items-end justify-between gap-2.5 h-36 pt-2">
          {timeline.map((day, idx) => {
            const isCurrentActive = idx === activeIdx;
            const heightPct =
              maxDayVal > 0 ? Math.max(12, Math.round((day.amount / maxDayVal) * 100)) : 12;

            return (
              <div
                key={day.date + idx}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end cursor-pointer group relative"
              >
                {/* Vertical Full-Height Background Track (bg-slate-100) */}
                <div className="w-full h-full rounded-2xl bg-slate-100/90 relative flex flex-col justify-end p-0.5 overflow-visible">
                  {/* Glowing Top Dot Marker for active day */}
                  {isCurrentActive && (
                    <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white ring-4 ring-indigo-400/90 shadow-[0_0_12px_rgba(99,102,241,0.9)] z-10 animate-pulse" />
                  )}

                  {/* Inner Bar Pill */}
                  <div
                    className={cn(
                      "w-full rounded-xl transition-all duration-500 ease-out",
                      isCurrentActive
                        ? "shadow-md shadow-blue-500/30"
                        : "bg-slate-200/80 group-hover:bg-slate-300"
                    )}
                    style={{
                      height: `${heightPct}%`,
                      backgroundImage: isCurrentActive
                        ? "repeating-linear-gradient(45deg, rgba(255,255,255,0.15), rgba(255,255,255,0.15) 4px, transparent 4px, transparent 8px), linear-gradient(to top, #2563eb, #6366f1)"
                        : undefined,
                    }}
                  />
                </div>

                {/* Day Label */}
                <span
                  className={cn(
                    "text-[10px] font-bold transition-colors",
                    isCurrentActive ? "text-indigo-600 font-black" : "text-slate-400 group-hover:text-slate-800"
                  )}
                >
                  {day.dayLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
