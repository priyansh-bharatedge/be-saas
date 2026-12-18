"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Filter,
  IndianRupee,
  RefreshCw,
  Users,
} from "lucide-react";
import { formatINR } from "./bento-utils";

interface PeriodBucket {
  totalTicketSize: number;
  rowCount: number;
  zeroTicketCount: number;
}

interface EmployeeTicketSummary {
  employeeId: string;
  name: string;
  email: string;
  branch: string;
  totalTicketSize: number;
  rowCount: number;
  zeroTicketCount: number;
}

interface FunnelPotentialResponse {
  success: boolean;
  todayIst: string;
  yesterdayIst: string;
  period: string;
  today: PeriodBucket;
  yesterday: PeriodBucket;
  custom: PeriodBucket;
  allTime: PeriodBucket;
  activeZeroTicketCount: number;
  employees: EmployeeTicketSummary[];
}

interface FunnelPotentialRevenueCardProps {
  selectedBranch?: string;
  employeeId?: string;
}

export function FunnelPotentialRevenueCard({
  selectedBranch = "ALL",
  employeeId,
}: FunnelPotentialRevenueCardProps) {
  const router = useRouter();
  const [period, setPeriod] = useState<"today" | "yesterday" | "all" | "custom">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [data, setData] = useState<FunnelPotentialResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [showEmployees, setShowEmployees] = useState(false);

  const fetchMetrics = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set("period", period);
      if (period === "custom") {
        if (fromDate) params.set("from", fromDate);
        if (toDate) params.set("to", toDate);
      }
      if (selectedBranch && selectedBranch !== "ALL") {
        params.set("branch", selectedBranch);
      }
      if (employeeId) params.set("employeeId", employeeId);

      const res = await fetch(`/api/admin/funnel-potential-revenue?${params.toString()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) return;
      const json = (await res.json()) as FunnelPotentialResponse;
      if (json?.success) {
        setData(json);
      }
    } catch {
      // Ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [period, fromDate, toDate, selectedBranch, employeeId]);

  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics]);

  useEffect(() => {
    const onRefresh = () => fetchMetrics();
    window.addEventListener("focus", onRefresh);
    window.addEventListener("sales-funnel-updated", onRefresh);
    return () => {
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener("sales-funnel-updated", onRefresh);
    };
  }, [fetchMetrics]);

  const allTime = data?.allTime || { totalTicketSize: 0, rowCount: 0, zeroTicketCount: 0 };
  const today = data?.today || { totalTicketSize: 0, rowCount: 0, zeroTicketCount: 0 };
  const yesterday = data?.yesterday || { totalTicketSize: 0, rowCount: 0, zeroTicketCount: 0 };
  const custom = data?.custom || { totalTicketSize: 0, rowCount: 0, zeroTicketCount: 0 };

  const activeZero =
    period === "today"
      ? today.zeroTicketCount
      : period === "yesterday"
      ? yesterday.zeroTicketCount
      : period === "custom"
      ? custom.zeroTicketCount
      : allTime.zeroTicketCount;

  const hasBranch = Boolean(selectedBranch && selectedBranch !== "ALL");
  const buildFunnelHref = (extra: Record<string, string>) => {
    const p = new URLSearchParams(extra);
    if (hasBranch) p.set("branch", selectedBranch);
    const qs = p.toString();
    return qs ? `/crm/sales-funnel?${qs}` : "/crm/sales-funnel";
  };

  const primaryTile = period === "custom" ? custom : allTime;
  const primaryHref =
    period === "custom" && (fromDate || toDate)
      ? buildFunnelHref({
          ...(fromDate ? { from: fromDate } : {}),
          ...(toDate ? { to: toDate } : {}),
        })
      : buildFunnelHref({});

  const zeroHref = buildFunnelHref({
    ticketFilter: "zero",
    ...(period === "today"
      ? { date: "today" }
      : period === "yesterday"
      ? { date: "yesterday" }
      : period === "custom"
      ? {
          ...(fromDate ? { from: fromDate } : {}),
          ...(toDate ? { to: toDate } : {}),
        }
      : {}),
  });

  const employees = data?.employees || [];

  return (
    <div className="rounded-3xl p-6 bg-white/75 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
      {/* Header & Period Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-orange-50 text-[#F0944D] border border-orange-200/70">
              <IndianRupee className="w-3.5 h-3.5" />
            </span>
            <h3 className="text-base font-extrabold text-slate-900">
              Potential Revenue from Sales Funnel
            </h3>
            <span
              className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                hasBranch
                  ? "bg-orange-50 text-[#E86C2C] border-orange-200/70"
                  : "bg-slate-100 text-slate-600 border-slate-200/80"
              }`}
            >
              {hasBranch ? `Branch: ${selectedBranch}` : "All Branches"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-slate-100/80 p-1 rounded-xl border border-slate-200/70">
            {(
              [
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "all", label: "All Time" },
                { id: "custom", label: "Custom" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPeriod(tab.id)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  period === tab.id
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {period === "custom" && (
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl px-2.5 py-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="text-xs text-slate-700 bg-transparent focus:outline-none"
                aria-label="Custom from date"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="text-xs text-slate-700 bg-transparent focus:outline-none"
                aria-label="Custom to date"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => fetchMetrics()}
            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
            title="Refresh Funnel Revenue"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* 4 Clickable Metric Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Total Ticket Size (All / Custom) */}
        <button
          type="button"
          onClick={() => router.push(primaryHref)}
          className="group text-left rounded-2xl p-4 bg-white border border-slate-200/80 hover:border-[#F0944D]/60 hover:shadow-md transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {period === "custom" ? "Custom Range Ticket Size" : "Total Ticket Size (All)"}
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#F0944D] transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-slate-900 tabular-nums">
            {formatINR(primaryTile.totalTicketSize)}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-500">
            {primaryTile.rowCount.toLocaleString("en-IN")} funnel rows
          </div>
        </button>

        {/* 2. Today's Ticket Size */}
        <button
          type="button"
          onClick={() => router.push(buildFunnelHref({ date: "today" }))}
          className={`group text-left rounded-2xl p-4 bg-white border transition-all cursor-pointer ${
            period === "today"
              ? "border-[#F0944D] ring-1 ring-[#F0944D]/30 shadow-sm"
              : "border-slate-200/80 hover:border-[#F0944D]/60 hover:shadow-md"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Today&apos;s Ticket Size
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#F0944D] transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-slate-900 tabular-nums">
            {formatINR(today.totalTicketSize)}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-500">
            {today.rowCount.toLocaleString("en-IN")} rows updated today (IST)
          </div>
        </button>

        {/* 3. Yesterday's Ticket Size */}
        <button
          type="button"
          onClick={() => router.push(buildFunnelHref({ date: "yesterday" }))}
          className={`group text-left rounded-2xl p-4 bg-white border transition-all cursor-pointer ${
            period === "yesterday"
              ? "border-[#F0944D] ring-1 ring-[#F0944D]/30 shadow-sm"
              : "border-slate-200/80 hover:border-[#F0944D]/60 hover:shadow-md"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Yesterday&apos;s Ticket Size
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#F0944D] transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-slate-900 tabular-nums">
            {formatINR(yesterday.totalTicketSize)}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-500">
            {yesterday.rowCount.toLocaleString("en-IN")} rows from yesterday (IST)
          </div>
        </button>

        {/* 4. Zero Ticket Size Count (₹0) */}
        <button
          type="button"
          onClick={() => router.push(zeroHref)}
          className="group text-left rounded-2xl p-4 bg-rose-50/70 border border-rose-200/80 hover:border-rose-400 hover:shadow-md transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-rose-700">
              <AlertCircle className="w-3.5 h-3.5" />
              Zero Ticket Size (₹0)
            </span>
            <Filter className="w-3.5 h-3.5 text-rose-400 group-hover:text-rose-600 transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-rose-900 tabular-nums">
            {activeZero.toLocaleString("en-IN")} rows
          </div>
          <div className="mt-1 text-xs font-medium text-rose-700/80">
            {period === "all"
              ? "Click to inspect & price ₹0 rows"
              : `${allTime.zeroTicketCount.toLocaleString("en-IN")} total ₹0 rows overall`}
          </div>
        </button>
      </div>

      {/* Expandable Employee-Wise Ticket Size Breakdown */}
      <div className="pt-1">
        <button
          type="button"
          onClick={() => setShowEmployees((prev) => !prev)}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-slate-900 cursor-pointer"
        >
          <Users className="w-3.5 h-3.5 text-[#F0944D]" />
          <span>Employee-Wise Ticket Size Breakdown ({employees.length})</span>
          {showEmployees ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>

        {showEmployees && (
          <div className="mt-3 rounded-2xl border border-slate-200/80 bg-white overflow-hidden">
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">BDM / Employee</th>
                    <th className="py-2.5 px-4 text-right">Total Ticket Size (₹)</th>
                    <th className="py-2.5 px-4 text-right">Row Count</th>
                    <th className="py-2.5 px-4 text-right">₹0 Rows</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        No Sales Funnel entries found.
                      </td>
                    </tr>
                  ) : (
                    employees.map((emp) => (
                      <tr
                        key={emp.employeeId}
                        onClick={() =>
                          router.push(`/crm/sales-funnel?sheetOwnerId=${emp.employeeId}`)
                        }
                        className="hover:bg-orange-50/50 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{emp.name}</div>
                          {emp.email && (
                            <div className="text-[11px] text-slate-400">{emp.email}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {formatINR(emp.totalTicketSize)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-medium text-slate-600 tabular-nums">
                          {emp.rowCount.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {emp.zeroTicketCount > 0 ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200/80">
                              {emp.zeroTicketCount}
                            </span>
                          ) : (
                            <span className="text-emerald-600 font-semibold">0</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E86C2C]">
                            Open Sheet
                            <ArrowUpRight className="w-3 h-3" />
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
