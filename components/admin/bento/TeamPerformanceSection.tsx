"use client";

import { useState } from "react";
import {
  Award,
  AlertTriangle,
  TrendingUp,
  PhoneCall,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BentoTeamPerformanceSection } from "@/lib/actions/super-admin-bento";
import { formatCompactINR, formatINR } from "./bento-utils";

// Helper to format names and titles into proper Title Case (e.g. "ankesh kushwah" -> "Ankesh Kushwah")
function toTitleCase(str?: string | null): string {
  if (!str) return "";
  return str
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

// Deterministic monogram gradient palettes
const AVATAR_GRADIENTS = [
  "from-violet-600 to-indigo-700",
  "from-teal-500 to-emerald-700",
  "from-amber-500 to-orange-600",
  "from-sky-500 to-blue-700",
  "from-rose-500 to-pink-600",
  "from-indigo-500 to-purple-700",
  "from-cyan-600 to-teal-700",
  "from-fuchsia-600 to-rose-700",
];

function getGradientClass(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash << 5) - hash + key.charCodeAt(i);
    hash |= 0;
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function getInitials(name: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase();
}

function RosterAvatar({
  name,
  id,
  avatarUrl,
  attendanceStatus,
  isOnline,
}: {
  name: string;
  id: string;
  avatarUrl?: string | null;
  attendanceStatus?: string;
  isOnline?: boolean;
}) {
  const activeOnline = isOnline || attendanceStatus === "ACTIVE" || attendanceStatus === "MEETING_MODE";
  const isIdle = attendanceStatus === "IDLE";
  const initials = getInitials(name);
  const gradient = getGradientClass(name || id);

  const ringClass = activeOnline
    ? "ring-2 ring-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]"
    : isIdle
    ? "ring-2 ring-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.5)]"
    : "ring-2 ring-slate-200";

  return (
    <div className={cn("relative shrink-0 rounded-full w-8 h-8 text-[11px]", ringClass)}>
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={name}
          className="w-full h-full object-cover rounded-full"
        />
      ) : (
        <div
          className={cn(
            "w-full h-full rounded-full bg-gradient-to-tr text-white font-black flex items-center justify-center uppercase tracking-wider shadow-inner",
            gradient
          )}
        >
          {initials}
        </div>
      )}

      {/* Online Status Beacon */}
      <span
        className={cn(
          "absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white",
          activeOnline
            ? "bg-emerald-500"
            : isIdle
            ? "bg-amber-500"
            : "bg-slate-400"
        )}
      />
    </div>
  );
}

// Subtle city pill badges: Jaipur, Ahmedabad, Chennai
function renderBranchBadge(branch?: string | null) {
  const b = (branch || "").toLowerCase();
  if (b.includes("jaipur")) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-orange-50/90 text-orange-800 border border-orange-200/80 shadow-2xs">
        Jaipur
      </span>
    );
  }
  if (b.includes("ahmedabad")) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50/90 text-sky-800 border border-sky-200/80 shadow-2xs">
        Ahmedabad
      </span>
    );
  }
  if (b.includes("chennai")) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50/90 text-emerald-800 border border-emerald-200/80 shadow-2xs">
        Chennai
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100/90 text-slate-700 border border-slate-200/80 shadow-2xs">
      {toTitleCase(branch) || "Direct"}
    </span>
  );
}

interface TeamPerformanceSectionProps {
  performance: BentoTeamPerformanceSection;
  branchName?: string;
  className?: string;
}

export function TeamPerformanceSection({
  performance,
  branchName = "All Branches",
  className,
}: TeamPerformanceSectionProps) {
  // Toggle for Zero-Revenue report: Today | Weekly | Monthly
  const [zeroRevFilter, setZeroRevFilter] = useState<"today" | "weekly" | "monthly">("today");

  // Quick Filter: All vs Present Only
  const [attendanceFilter, setAttendanceFilter] = useState<"all" | "present">("all");

  // Filter zero revenue sales team based on active toggle + branch scoping + attendance filter
  const filteredEmployees = performance.zeroRevenueSalesTeam
    .filter((emp) => {
      if (zeroRevFilter === "today") return emp.todayRevenue === 0;
      if (zeroRevFilter === "weekly") return emp.weeklyRevenue === 0;
      return emp.monthlyRevenue === 0;
    })
    .filter((emp) => {
      if (!branchName || branchName === "All Branches") return true;
      const bLower = branchName.toLowerCase();
      const empBLower = emp.branch.toLowerCase();
      return empBLower.includes(bLower) || bLower.includes(empBLower);
    })
    .filter((emp) => {
      if (attendanceFilter === "all") return true;
      return (
        emp.attendanceStatus === "ACTIVE" ||
        emp.attendanceStatus === "MEETING_MODE" ||
        emp.isOnline
      );
    });

  return (
    <div className={cn("space-y-6 pt-2 select-none", className)}>
      {/* =========================================================================
          SECTION 1: ZERO-REVENUE SALES TEAM REPORT
         ========================================================================= */}
      <div className="rounded-3xl p-5 md:p-6 bg-gradient-to-r from-rose-50/60 via-white/80 to-amber-50/40 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200/60 shadow-2xs">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-slate-900 tracking-tight">
                  Zero-Revenue Sales Team Report
                </h3>
                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-rose-100/80 text-rose-800 border border-rose-200/80 shadow-2xs">
                  {filteredEmployees.length} Staff at ₹0
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium">
                Sales executives with no closed revenue in selected window ({branchName})
              </p>
            </div>
          </div>

          {/* Quick Filter Bar: Present Only / All + Today | Weekly | Monthly */}
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
            {/* Present Only / All Quick Filter Pill */}
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-white/90 border border-slate-200/80 shadow-2xs">
              <button
                onClick={() => setAttendanceFilter("all")}
                className={cn(
                  "px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer",
                  attendanceFilter === "all"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-500 hover:text-slate-900"
                )}
              >
                All
              </button>
              <button
                onClick={() => setAttendanceFilter("present")}
                className={cn(
                  "px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5",
                  attendanceFilter === "present"
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "text-slate-500 hover:text-slate-900"
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    attendanceFilter === "present" ? "bg-white animate-pulse" : "bg-emerald-500"
                  )}
                />
                <span>Present Only</span>
              </button>
            </div>

            {/* Inline Window Toggle: Today | Weekly | Monthly */}
            <div className="flex items-center p-1 rounded-2xl bg-white/90 border border-slate-200/80 shadow-2xs">
              {(["today", "weekly", "monthly"] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setZeroRevFilter(mode)}
                  className={cn(
                    "px-3 py-1 rounded-xl text-[11px] font-bold capitalize transition-all cursor-pointer",
                    zeroRevFilter === mode
                      ? "bg-[#E86C2C] text-white shadow-xs"
                      : "text-slate-500 hover:text-slate-900"
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Zero Revenue Table Container with Sticky Header & Spaced Floating Frosted Rows */}
        <div className="mt-4">
          {filteredEmployees.length === 0 ? (
            <div className="text-center py-10 px-4 text-xs font-semibold text-emerald-700 bg-emerald-50/60 rounded-2xl border border-emerald-200/70 shadow-xs">
              {attendanceFilter === "present"
                ? `Great news! Zero clocked-in sales staff are at ₹0 in the ${zeroRevFilter} window.`
                : `Great performance! Every sales team member recorded revenue in the ${zeroRevFilter} window.`}
            </div>
          ) : (
            <div className="max-h-[460px] overflow-y-auto overflow-x-auto pr-1">
              <div className="min-w-[960px]">
                {/* Sticky Header with Backdrop Blur */}
                <div className="sticky top-0 z-10 grid grid-cols-[minmax(240px,2fr)_minmax(110px,1fr)_minmax(150px,1.2fr)_minmax(150px,1.2fr)_minmax(125px,1fr)_minmax(125px,1fr)_minmax(110px,1fr)] gap-3 px-4 py-2.5 mb-2.5 bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/70 text-[10px] font-black text-slate-400 uppercase tracking-wider shadow-2xs">
                  <div className="pl-1">Sales Staff</div>
                  <div>Branch</div>
                  <div>Team Leader (TL)</div>
                  <div className="text-center">Live Attendance</div>
                  <div className="text-right">Yesterday's Revenue</div>
                  <div className="text-right">This Week Revenue</div>
                  <div className="text-right pr-1">Window Revenue</div>
                </div>

                {/* Spaced Floating Frosted-Glass Row Strips */}
                <div className="space-y-2">
                  {filteredEmployees.map((emp) => {
                    const isPresent = emp.attendanceStatus === "ACTIVE" || emp.isOnline;
                    const isMeeting = emp.attendanceStatus === "MEETING_MODE";
                    const isOnLeave = emp.attendanceStatus === "ON_LEAVE";

                    return (
                      <div
                        key={emp.id}
                        className="grid grid-cols-[minmax(240px,2fr)_minmax(110px,1fr)_minmax(150px,1.2fr)_minmax(150px,1.2fr)_minmax(125px,1fr)_minmax(125px,1fr)_minmax(110px,1fr)] gap-3 items-center px-4 py-3 rounded-2xl bg-white/75 hover:bg-white border border-slate-200/60 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 group"
                      >
                        {/* 1. Sales Staff */}
                        <div className="flex items-center gap-3 min-w-0 pl-1">
                          <RosterAvatar
                            name={toTitleCase(emp.name)}
                            id={emp.id}
                            avatarUrl={emp.avatarUrl}
                            attendanceStatus={emp.attendanceStatus}
                            isOnline={emp.isOnline}
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 group-hover:text-[#E86C2C] transition-colors truncate">
                              {toTitleCase(emp.name)}
                            </div>
                            <div className="text-[10px] text-slate-400 font-medium truncate">
                              {toTitleCase(emp.designation)}
                            </div>
                          </div>
                        </div>

                        {/* 2. Branch (Subtle City Pill Badge) */}
                        <div>{renderBranchBadge(emp.branch)}</div>

                        {/* 3. Team Leader (TL) */}
                        <div className="text-xs font-semibold text-slate-700 truncate">
                          {emp.tlName === "Direct Reporting" ? "Direct Reporting" : toTitleCase(emp.tlName)}
                        </div>

                        {/* 4. Live Attendance Badge */}
                        <div className="text-center">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-extrabold border shadow-2xs",
                              isPresent
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                                : isMeeting
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200/80"
                                : isOnLeave
                                ? "bg-amber-50 text-amber-700 border-amber-200/80"
                                : "bg-slate-100 text-slate-600 border-slate-200/80"
                            )}
                          >
                            <span
                              className={cn(
                                "w-1.5 h-1.5 rounded-full",
                                isPresent
                                  ? "bg-emerald-500 animate-pulse"
                                  : isMeeting
                                  ? "bg-indigo-500"
                                  : isOnLeave
                                  ? "bg-amber-500"
                                  : "bg-slate-400"
                              )}
                            />
                            <span>
                              {isPresent
                                ? "Present (Active)"
                                : isMeeting
                                ? "Meeting Mode"
                                : isOnLeave
                                ? "On Leave"
                                : "Absent / Off"}
                            </span>
                          </span>
                        </div>

                        {/* 5. Yesterday's Revenue (New) */}
                        <div className="text-right">
                          {emp.yesterdayRevenue > 0 ? (
                            <span className="inline-block font-black text-emerald-700 bg-emerald-50/90 px-2.5 py-1 rounded-xl border border-emerald-200/80 tabular-nums shadow-2xs">
                              {formatCompactINR(emp.yesterdayRevenue)}
                            </span>
                          ) : (
                            <span className="inline-block font-bold text-slate-400 bg-slate-50/80 px-2.5 py-1 rounded-xl border border-slate-200/50 tabular-nums">
                              ₹0.00
                            </span>
                          )}
                        </div>

                        {/* 6. This Week Revenue (New) */}
                        <div className="text-right">
                          {emp.thisWeekRevenue > 0 ? (
                            <span className="inline-block font-black text-indigo-700 bg-indigo-50/90 px-2.5 py-1 rounded-xl border border-indigo-200/80 tabular-nums shadow-2xs">
                              {formatCompactINR(emp.thisWeekRevenue)}
                            </span>
                          ) : (
                            <span className="inline-block font-bold text-slate-400 bg-slate-50/80 px-2.5 py-1 rounded-xl border border-slate-200/50 tabular-nums">
                              ₹0.00
                            </span>
                          )}
                        </div>

                        {/* 7. Window Revenue */}
                        <div className="text-right pr-1">
                          <span className="inline-block font-black text-rose-600 bg-rose-50/90 px-2.5 py-1 rounded-xl border border-rose-200/80 tabular-nums shadow-2xs">
                            ₹0.00
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* =========================================================================
          SECTION 2: BDM-WISE PERFORMANCE TABLE
         ========================================================================= */}
      <div className="rounded-3xl p-5 md:p-6 bg-white/60 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)]">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200/50">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 tracking-tight">
                BDM-Wise Performance & Attainment Tracker
              </h3>
              <p className="text-[11px] text-slate-400 font-medium">
                Target vs Achieved revenue comparison with shortfall telemetry ({branchName})
              </p>
            </div>
          </div>

          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
            {performance.bdmPerformanceTable.length} BDMs Tracked
          </span>
        </div>

        {/* Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-[10px] font-black text-slate-400 uppercase tracking-wider">
                <th className="pb-3 pl-2">BDM Name</th>
                <th className="pb-3">Branch</th>
                <th className="pb-3">Team Leader (TL)</th>
                <th className="pb-3">Monthly Target</th>
                <th className="pb-3">Achieved Revenue</th>
                <th className="pb-3 min-w-[170px]">Attainment & Shortfall</th>
                <th className="pb-3 text-center">Total Calls</th>
                <th className="pb-3 pr-2 text-center">Total TT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/70">
              {performance.bdmPerformanceTable.map((bdm) => {
                const attainPct = Math.min(100, Math.max(0, bdm.attainmentRate));
                const isMet = bdm.shortfallAmount === 0;

                return (
                  <tr key={bdm.id} className="hover:bg-slate-50/70 transition-colors group">
                    <td className="py-3 pl-2">
                      <div className="flex items-center gap-2.5">
                        <RosterAvatar
                          name={toTitleCase(bdm.name)}
                          id={bdm.id}
                          avatarUrl={bdm.avatarUrl}
                        />
                        <div className="font-bold text-slate-900 group-hover:text-[#E86C2C] transition-colors">
                          {toTitleCase(bdm.name)}
                        </div>
                      </div>
                    </td>
                    <td className="py-3">{renderBranchBadge(bdm.branch)}</td>
                    <td className="py-3 text-slate-700 font-semibold">{toTitleCase(bdm.tlName)}</td>
                    <td className="py-3 font-bold text-slate-800 tabular-nums">{formatCompactINR(bdm.targetAmount)}</td>
                    <td className="py-3 font-black text-slate-900 tabular-nums">{formatCompactINR(bdm.achievedRevenue)}</td>
                    <td className="py-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px]">
                          <span
                            className={cn(
                              "font-extrabold tabular-nums",
                              isMet ? "text-emerald-700" : "text-[#E86C2C]"
                            )}
                          >
                            {bdm.attainmentRate}%
                          </span>
                          <span className="text-slate-400 font-semibold tabular-nums">
                            {isMet ? "Goal Met" : `-${formatCompactINR(bdm.shortfallAmount)}`}
                          </span>
                        </div>
                        {/* Progress Bar */}
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden p-0.5 border border-slate-200/50">
                          <div
                            style={{ width: `${Math.max(attainPct, 4)}%` }}
                            className={cn(
                              "h-full rounded-full transition-all duration-500",
                              isMet ? "bg-emerald-500" : "bg-[#E86C2C]"
                            )}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 text-center">
                      <span className="inline-flex items-center gap-1 font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-lg tabular-nums">
                        <PhoneCall className="w-3 h-3 text-slate-400" />
                        <span>{bdm.totalCalls}</span>
                      </span>
                    </td>
                    <td className="py-3 pr-2 text-center text-slate-400 font-mono">—</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* =========================================================================
          SECTION 3: TOP REVENUE SERVICES & SCHEMES (Bottom-Most Section)
         ========================================================================= */}
      <div className="rounded-3xl p-5 md:p-6 bg-white/60 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-orange-50 text-[#E86C2C] flex items-center justify-center border border-orange-200/50">
              <Award className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 tracking-tight">
                Top Revenue Services & Schemes
              </h3>
              <p className="text-[11px] text-slate-400 font-medium">
                Ranked breakdown from booked deals & verified payment records ({branchName})
              </p>
            </div>
          </div>

          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 self-start sm:self-center">
            {performance.topRevenueServices.length} Top Performing Services
          </span>
        </div>

        {/* Services Grid (Pastel Frosted Glass Cards with Rank-Based Tinting & Accent Borders) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
          {performance.topRevenueServices.map((srv, idx) => {
            const isRank1 = idx === 0;
            const isRank2 = idx === 1;
            const isRank3 = idx === 2;

            const theme = isRank1
              ? {
                  cardBg:
                    "bg-gradient-to-br from-amber-50/90 via-white/85 to-orange-50/75 border-amber-200/80 shadow-[0_4px_20px_rgba(245,158,11,0.08)]",
                  rankPill:
                    "bg-amber-100/90 text-amber-900 border border-amber-300/80",
                  catPill:
                    "bg-amber-100/60 text-amber-900 border border-amber-200/60",
                  accentText: "text-amber-800",
                  trackBg: "bg-amber-100/80",
                  barBg: "bg-gradient-to-r from-amber-400 to-orange-500",
                }
              : isRank2
              ? {
                  cardBg:
                    "bg-gradient-to-br from-sky-50/90 via-white/85 to-indigo-50/75 border-sky-200/80 shadow-[0_4px_20px_rgba(56,189,248,0.08)]",
                  rankPill:
                    "bg-sky-100/90 text-sky-900 border border-sky-300/80",
                  catPill:
                    "bg-sky-100/60 text-sky-900 border border-sky-200/60",
                  accentText: "text-sky-800",
                  trackBg: "bg-sky-100/80",
                  barBg: "bg-gradient-to-r from-sky-400 to-indigo-500",
                }
              : isRank3
              ? {
                  cardBg:
                    "bg-gradient-to-br from-emerald-50/90 via-white/85 to-teal-50/75 border-emerald-200/80 shadow-[0_4px_20px_rgba(16,185,129,0.08)]",
                  rankPill:
                    "bg-emerald-100/90 text-emerald-900 border border-emerald-300/80",
                  catPill:
                    "bg-emerald-100/60 text-emerald-900 border border-emerald-200/60",
                  accentText: "text-emerald-800",
                  trackBg: "bg-emerald-100/80",
                  barBg: "bg-gradient-to-r from-emerald-400 to-teal-500",
                }
              : {
                  cardBg:
                    "bg-gradient-to-br from-violet-50/85 via-white/85 to-slate-50/80 border-violet-200/70 shadow-[0_4px_20px_rgba(139,92,246,0.06)]",
                  rankPill:
                    "bg-violet-100/90 text-violet-900 border border-violet-300/80",
                  catPill:
                    "bg-violet-100/60 text-violet-900 border border-violet-200/60",
                  accentText: "text-violet-800",
                  trackBg: "bg-violet-100/80",
                  barBg: "bg-gradient-to-r from-violet-400 to-purple-500",
                };

            return (
              <div
                key={srv.name}
                className={cn(
                  "p-5 rounded-2xl border backdrop-blur-xl transition-all duration-300 flex flex-col justify-between group hover:-translate-y-0.5 hover:shadow-md",
                  theme.cardBg
                )}
              >
                <div>
                  <div className="flex items-center justify-between text-xs mb-2.5">
                    <span
                      className={cn(
                        "font-mono text-[10px] font-black px-2 py-0.5 rounded-full shadow-2xs",
                        theme.rankPill
                      )}
                    >
                      #0{idx + 1}
                    </span>
                    <span
                      className={cn(
                        "text-[9px] font-extrabold uppercase px-2.5 py-0.5 rounded-full tracking-wider",
                        theme.catPill
                      )}
                    >
                      {srv.category}
                    </span>
                  </div>
                  <h4 className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug group-hover:text-[#E86C2C] transition-colors">
                    {srv.name}
                  </h4>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/60">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-wider">
                        Revenue
                      </span>
                      <span className="text-sm font-black text-slate-900 tabular-nums">
                        {formatCompactINR(srv.totalRevenue)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-wider">
                        Deals
                      </span>
                      <span className={cn("text-xs font-bold tabular-nums", theme.accentText)}>
                        {srv.dealCount} Won ({srv.sharePercentage}%)
                      </span>
                    </div>
                  </div>

                  {/* Revenue Share % Progress Bar */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[9px] font-bold text-slate-400 mb-1">
                      <span>Share</span>
                      <span className={theme.accentText}>{srv.sharePercentage}%</span>
                    </div>
                    <div className={cn("h-1.5 w-full rounded-full overflow-hidden", theme.trackBg)}>
                      <div
                        className={cn("h-full rounded-full transition-all duration-700", theme.barBg)}
                        style={{ width: `${Math.max(srv.sharePercentage, 4)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
