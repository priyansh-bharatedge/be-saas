"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  FileText,
  RefreshCw,
  Users,
} from "lucide-react";
import { formatINR } from "./bento-utils";

interface EmployeeQuotationSummary {
  employeeId: string;
  name: string;
  email: string;
  branch: string;
  totalNetPayable: number;
  quotationCount: number;
}

interface QuotationExpectedResponse {
  success: boolean;
  period: string;
  todayIst: string;
  yesterdayIst: string;
  weekStartIst: string;
  totalAllNetPayable: number;
  totalAllCount: number;
  todayNetPayable: number;
  todayCount: number;
  yesterdayNetPayable: number;
  yesterdayCount: number;
  thisWeekNetPayable: number;
  thisWeekCount: number;
  customNetPayable: number;
  customCount: number;
  employees: EmployeeQuotationSummary[];
}

interface QuotationExpectedReceivableCardProps {
  selectedBranch?: string;
  employeeId?: string;
}

export function QuotationExpectedReceivableCard({
  selectedBranch = "ALL",
  employeeId,
}: QuotationExpectedReceivableCardProps) {
  const router = useRouter();
  const [period, setPeriod] = useState<
    "today" | "yesterday" | "this_week" | "all" | "custom"
  >("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [data, setData] = useState<QuotationExpectedResponse | null>(null);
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

      const res = await fetch(
        `/api/admin/quotation-expected-receivable?${params.toString()}`,
        {
          cache: "no-store",
          headers: { "Cache-Control": "no-cache" },
        }
      );
      if (!res.ok) return;
      const json = (await res.json()) as QuotationExpectedResponse;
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
    window.addEventListener("quotations-updated", onRefresh);
    return () => {
      window.removeEventListener("focus", onRefresh);
      window.removeEventListener("quotations-updated", onRefresh);
    };
  }, [fetchMetrics]);

  const totalAllNetPayable = data?.totalAllNetPayable ?? 0;
  const totalAllCount = data?.totalAllCount ?? 0;
  const todayNetPayable = data?.todayNetPayable ?? 0;
  const todayCount = data?.todayCount ?? 0;
  const yesterdayNetPayable = data?.yesterdayNetPayable ?? 0;
  const yesterdayCount = data?.yesterdayCount ?? 0;
  const thisWeekNetPayable = data?.thisWeekNetPayable ?? 0;
  const thisWeekCount = data?.thisWeekCount ?? 0;
  const customNetPayable = data?.customNetPayable ?? 0;
  const customCount = data?.customCount ?? 0;

  const hasBranch = Boolean(selectedBranch && selectedBranch !== "ALL");
  const buildQuotationsHref = (extra: Record<string, string>) => {
    const p = new URLSearchParams(extra);
    if (hasBranch) p.set("branch", selectedBranch);
    const qs = p.toString();
    return qs ? `/crm/quotations?${qs}` : "/crm/quotations";
  };

  const fourthTileAmount = period === "custom" ? customNetPayable : thisWeekNetPayable;
  const fourthTileCount = period === "custom" ? customCount : thisWeekCount;
  const fourthTileHref =
    period === "custom" && (fromDate || toDate)
      ? buildQuotationsHref({
          ...(fromDate ? { from: fromDate } : {}),
          ...(toDate ? { to: toDate } : {}),
        })
      : buildQuotationsHref({ date: "this_week" });

  const employees = data?.employees || [];

  return (
    <div className="rounded-3xl p-6 bg-white/75 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
      {/* Header & Period Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-orange-50 text-[#F0944D] border border-orange-200/70">
              <FileText className="w-3.5 h-3.5" />
            </span>
            <h3 className="text-base font-extrabold text-slate-900">
              Expected Receivable from Quotation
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
                { id: "this_week", label: "This Week" },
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
                aria-label="Custom quotation from date"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="text-xs text-slate-700 bg-transparent focus:outline-none"
                aria-label="Custom quotation to date"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => fetchMetrics()}
            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
            title="Refresh Quotation Expected Receivable"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* 4 Clickable Metric Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Total Net Payable (All) */}
        <button
          type="button"
          onClick={() => router.push(buildQuotationsHref({}))}
          className={`group text-left rounded-2xl p-4 bg-white border transition-all cursor-pointer ${
            period === "all"
              ? "border-[#F0944D] ring-1 ring-[#F0944D]/30 shadow-sm"
              : "border-slate-200/80 hover:border-[#F0944D]/60 hover:shadow-md"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Net Payable (All)
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#F0944D] transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-slate-900 tabular-nums">
            {formatINR(totalAllNetPayable)}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-500">
            {totalAllCount.toLocaleString("en-IN")} quotations
          </div>
        </button>

        {/* 2. Today's Quotations */}
        <button
          type="button"
          onClick={() => router.push(buildQuotationsHref({ date: "today" }))}
          className={`group text-left rounded-2xl p-4 bg-white border transition-all cursor-pointer ${
            period === "today"
              ? "border-[#F0944D] ring-1 ring-[#F0944D]/30 shadow-sm"
              : "border-slate-200/80 hover:border-[#F0944D]/60 hover:shadow-md"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Today&apos;s Quotations
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#F0944D] transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-slate-900 tabular-nums">
            {formatINR(todayNetPayable)}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-500">
            {todayCount.toLocaleString("en-IN")} created today (IST)
          </div>
        </button>

        {/* 3. Yesterday's Quotations */}
        <button
          type="button"
          onClick={() => router.push(buildQuotationsHref({ date: "yesterday" }))}
          className={`group text-left rounded-2xl p-4 bg-white border transition-all cursor-pointer ${
            period === "yesterday"
              ? "border-[#F0944D] ring-1 ring-[#F0944D]/30 shadow-sm"
              : "border-slate-200/80 hover:border-[#F0944D]/60 hover:shadow-md"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Yesterday&apos;s Quotations
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#F0944D] transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-slate-900 tabular-nums">
            {formatINR(yesterdayNetPayable)}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-500">
            {yesterdayCount.toLocaleString("en-IN")} from yesterday (IST)
          </div>
        </button>

        {/* 4. This Week's Quotations / Custom Range */}
        <button
          type="button"
          onClick={() => router.push(fourthTileHref)}
          className={`group text-left rounded-2xl p-4 bg-white border transition-all cursor-pointer ${
            period === "this_week" || period === "custom"
              ? "border-[#F0944D] ring-1 ring-[#F0944D]/30 shadow-sm"
              : "border-slate-200/80 hover:border-[#F0944D]/60 hover:shadow-md"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {period === "custom" ? "Custom Range" : "This Week's Quotations"}
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#F0944D] transition-colors" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-slate-900 tabular-nums">
            {formatINR(fourthTileAmount)}
          </div>
          <div className="mt-1 text-xs font-medium text-slate-500">
            {fourthTileCount.toLocaleString("en-IN")}{" "}
            {period === "custom" ? "in selected range" : "this week (Mon–Sun IST)"}
          </div>
        </button>
      </div>

      {/* Expandable Employee-Wise Quotation Breakdown */}
      <div className="pt-1">
        <button
          type="button"
          onClick={() => setShowEmployees((prev) => !prev)}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-slate-900 cursor-pointer"
        >
          <Users className="w-3.5 h-3.5 text-[#F0944D]" />
          <span>Employee-Wise Quotation Breakdown ({employees.length})</span>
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
                    <th className="py-2.5 px-4">Prepared By</th>
                    <th className="py-2.5 px-4 text-right">Total Net Payable (₹)</th>
                    <th className="py-2.5 px-4 text-right">Quotations</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-400">
                        No quotations found.
                      </td>
                    </tr>
                  ) : (
                    employees.map((emp) => (
                      <tr
                        key={emp.employeeId}
                        onClick={() => {
                          if (emp.employeeId !== "unassigned") {
                            router.push(
                              `/crm/quotations?preparedById=${emp.employeeId}`
                            );
                          }
                        }}
                        className="hover:bg-orange-50/50 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{emp.name}</div>
                          {emp.email && (
                            <div className="text-[11px] text-slate-400">{emp.email}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {formatINR(emp.totalNetPayable)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-medium text-slate-600 tabular-nums">
                          {emp.quotationCount.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E86C2C]">
                            View Quotations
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
