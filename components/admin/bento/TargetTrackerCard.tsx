"use client";

import { ArrowUpRight, TrendingUp, AlertCircle, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { BentoTargetTracker } from "@/lib/actions/super-admin-bento";
import { formatCompactINR, formatINR } from "./bento-utils";

interface TargetTrackerCardProps {
  tracker: BentoTargetTracker;
  periodLabel?: string;
  className?: string;
}

export function TargetTrackerCard({ tracker, periodLabel, className }: TargetTrackerCardProps) {
  const { targetAmount, achievedRevenue, shortfallAmount, attainmentRate } = tracker;
  const isGoalReached = shortfallAmount === 0 && targetAmount > 0;

  // 360-degree SVG Circular Ring Geometry
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const clampedRate = Math.min(100, Math.max(0, attainmentRate));
  const achievedLength = (clampedRate / 100) * circumference;
  const shortfallLength = circumference - achievedLength;

  return (
    <div
      className={cn(
        "rounded-3xl p-6 bg-white/60 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] flex flex-col justify-between min-h-[340px] select-none",
        className
      )}
    >
      {/* Header */}
      <div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
              Target Tracker
            </span>
            <span
              className={cn(
                "text-[10px] font-bold px-2 py-0.5 rounded-full border",
                isGoalReached
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-orange-50 text-orange-700 border-orange-200"
              )}
            >
              {isGoalReached ? "Exceeded" : `${attainmentRate}% Achieved`}
            </span>
          </div>

          <div className="w-7 h-7 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 hover:text-slate-900 transition-colors">
            <ArrowUpRight className="w-4 h-4" />
          </div>
        </div>

        <div className="mt-2 flex items-baseline justify-between">
          <div className="text-xl font-black text-slate-900 tracking-tight">
            {formatINR(targetAmount)}
          </div>
          <span className="text-[10px] font-semibold text-slate-400">
            {periodLabel || "Period Target"}
          </span>
        </div>
      </div>

      {/* Complete 360° Circular Dual-Color Gauge (Green Achieved + Orange Shortfall) */}
      <div className="flex flex-col items-center justify-center my-3">
        <div className="relative w-36 h-36 flex items-center justify-center">
          <svg className="w-full h-full p-1" viewBox="0 0 120 120">
            {/* Background Base Ring Halo */}
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="#F1F5F9"
              strokeWidth="10"
            />

            {/* Shortfall Arc (BharatEdge Burnt Orange #E86C2C - Filling the Shortfall Gap) */}
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="#E86C2C"
              strokeWidth="10"
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={0}
              className="opacity-95"
            />

            {/* Achieved Arc (Emerald Green #10B981 - Clockwise from 12 o'clock) */}
            {clampedRate > 0 && (
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="#10B981"
                strokeWidth="10"
                strokeDasharray={`${achievedLength} ${circumference}`}
                strokeDashoffset={0}
                strokeLinecap={clampedRate >= 99 ? "butt" : "round"}
                transform="rotate(-90 60 60)"
                className="transition-all duration-1000 ease-out"
              />
            )}
          </svg>

          {/* Center Attainment Stat (3% ATTAINED) */}
          <div className="absolute text-center flex flex-col items-center justify-center">
            <div className="text-3xl font-black text-slate-900 tracking-tight leading-none">
              {attainmentRate}%
            </div>
            <div className="text-[10px] uppercase font-bold text-slate-400 mt-1 tracking-wider">
              {isGoalReached ? "Goal Met" : "Attained"}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Dual Comparison Cards (Target Achieved vs Shortfall) */}
      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
        {/* Left: Target Achieved */}
        <div className="p-2.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/60">
          <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-emerald-800">
            <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
            <span className="truncate">Achieved</span>
          </div>
          <div className="text-xs font-black text-emerald-950 mt-1 truncate">
            {formatCompactINR(achievedRevenue)}
          </div>
          <div className="text-[9px] text-emerald-700 font-semibold mt-0.5">
            {attainmentRate}% of goal
          </div>
        </div>

        {/* Right: Shortfall */}
        <div
          className={cn(
            "p-2.5 rounded-2xl border",
            isGoalReached
              ? "bg-slate-50/70 border-slate-200/60"
              : "bg-orange-50/70 border-orange-200/60"
          )}
        >
          <div
            className={cn(
              "flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider",
              isGoalReached ? "text-slate-600" : "text-orange-800"
            )}
          >
            <AlertCircle
              className={cn("w-3 h-3 shrink-0", isGoalReached ? "text-slate-400" : "text-[#E86C2C]")}
            />
            <span className="truncate">Shortfall</span>
          </div>
          <div
            className={cn(
              "text-xs font-black mt-1 truncate",
              isGoalReached ? "text-slate-700" : "text-orange-950"
            )}
          >
            {isGoalReached ? "₹0 (Reached)" : formatCompactINR(shortfallAmount)}
          </div>
          <div
            className={cn(
              "text-[9px] font-semibold mt-0.5",
              isGoalReached ? "text-slate-500" : "text-orange-700"
            )}
          >
            {isGoalReached ? "Target Achieved!" : "Remaining gap"}
          </div>
        </div>
      </div>
    </div>
  );
}
