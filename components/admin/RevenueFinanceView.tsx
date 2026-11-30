"use client";

import { useState } from "react";
import {
  IndianRupee,
  TrendingUp,
  CreditCard,
  Clock,
  Building,
  ArrowUpRight,
  ShieldCheck,
  CheckCircle2,
  Wallet,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  AlertCircle,
  UserCheck,
  Building2,
  FileText,
  BadgeAlert,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { SuperAdminDashboardData } from "@/lib/actions/super-admin";
import { cn } from "@/lib/utils";

interface RevenueFinanceViewProps {
  financials: SuperAdminDashboardData["financials"];
}

// Format numbers in Indian Rupee format (e.g. ₹1,25,000)
export function formatINR(amount: number): string {
  return "₹" + Math.round(amount).toLocaleString("en-IN");
}

export function formatCompactINR(amount: number): string {
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)} L`;
  if (amount >= 1000) return `₹${(amount / 1000).toFixed(1)} K`;
  return `₹${Math.round(amount)}`;
}

export function RevenueFinanceView({ financials }: RevenueFinanceViewProps) {
  const [expandPayments, setExpandPayments] = useState(false);
  const [expandDeals, setExpandDeals] = useState(false);

  const collectionRate =
    financials.bookedWithGst > 0
      ? Math.min(
          100,
          Math.round((financials.receivedWithGst / financials.bookedWithGst) * 100)
        )
      : 0;

  return (
    <div className="space-y-6">
      {/* =========================================================================
          1. TOP 4 DUAL-METRIC KPI COMMAND CARDS (With GST & Without GST)
         ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Deal Booked Value */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white p-5 shadow-lg border border-slate-700/60 flex flex-col justify-between min-h-[160px]">
          <div className="pointer-events-none absolute -top-8 -right-8 w-32 h-32 bg-[#E86C2C]/20 rounded-full blur-2xl" />
          <div className="relative z-10 flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
              Total Deal Booked Value
            </span>
            <div className="h-8 w-8 rounded-xl bg-white/10 flex items-center justify-center text-[#F0944D]">
              <IndianRupee className="h-4 w-4" />
            </div>
          </div>
          <div className="relative z-10 mt-3">
            <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-white">
              {formatINR(financials.bookedWithGst)}
            </div>
            <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider mt-0.5">
              With 18% GST • {financials.totalDealsCount} Deals
            </div>
            <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between text-xs">
              <span className="text-slate-300">Without GST:</span>
              <span className="font-bold text-amber-300 tabular-nums">
                {formatINR(financials.bookedWithoutGst)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: Total Received Value */}
        <div className="relative overflow-hidden rounded-3xl bg-white/70 backdrop-blur-xl p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] border border-emerald-200/80 flex flex-col justify-between min-h-[160px]">
          <div className="pointer-events-none absolute -top-8 -right-8 w-32 h-32 bg-emerald-400/15 rounded-full blur-2xl" />
          <div className="relative z-10 flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              Total Received Value
            </span>
            <div className="h-8 w-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <div className="relative z-10 mt-3">
            <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-emerald-700">
              {formatINR(financials.receivedWithGst)}
            </div>
            <div className="text-[10px] text-emerald-600 font-bold uppercase tracking-wider mt-0.5">
              With GST • {collectionRate}% Realized ({financials.verifiedPaymentsCount} verified)
            </div>
            <div className="mt-2.5 pt-2 border-t border-emerald-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">Without GST:</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {formatINR(financials.receivedWithoutGst)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: Pending Amount */}
        <div className="relative overflow-hidden rounded-3xl bg-white/70 backdrop-blur-xl p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] border border-amber-200/80 flex flex-col justify-between min-h-[160px]">
          <div className="pointer-events-none absolute -top-8 -right-8 w-32 h-32 bg-amber-400/15 rounded-full blur-2xl" />
          <div className="relative z-10 flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              Pending Amount
            </span>
            <div className="h-8 w-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="relative z-10 mt-3">
            <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-amber-700">
              {formatINR(financials.pendingWithGst)}
            </div>
            <div className="text-[10px] text-amber-600 font-bold uppercase tracking-wider mt-0.5">
              With GST (Booked - Received)
            </div>
            <div className="mt-2.5 pt-2 border-t border-amber-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">Without GST:</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {formatINR(financials.pendingWithoutGst)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 4: Total Outsource Amount */}
        <div className="relative overflow-hidden rounded-3xl bg-white/70 backdrop-blur-xl p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_24px_rgba(15,23,42,0.05)] border border-rose-200/80 flex flex-col justify-between min-h-[160px]">
          <div className="pointer-events-none absolute -top-8 -right-8 w-32 h-32 bg-rose-400/15 rounded-full blur-2xl" />
          <div className="relative z-10 flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              Total Outsource Cost
            </span>
            <div className="h-8 w-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="relative z-10 mt-3">
            <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-rose-600">
              {formatINR(financials.totalOutsourceAmount)}
            </div>
            <div className="text-[10px] text-rose-500 font-bold uppercase tracking-wider mt-0.5">
              Vendor Fulfillment Payables
            </div>
            <div className="mt-2.5 pt-2 border-t border-rose-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">Net Margin:</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {formatINR(Math.max(0, financials.receivedWithGst - financials.totalOutsourceAmount))}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          2. REVENUE TREND TIMELINE & BANK-WISE BREAKDOWN
         ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Recharts Revenue Performance Timeline (7 cols) */}
        <div className="lg:col-span-7 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[#F0944D]" />
                Revenue Trajectory (Booked vs. Realized Cash)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Periodic booked deal volume contrasted against verified payment inflow
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-semibold">
              <div className="flex items-center gap-1.5 text-slate-700">
                <span className="h-2.5 w-2.5 rounded-full bg-[#1e293b]" /> Booked Deals
              </div>
              <div className="flex items-center gap-1.5 text-emerald-700">
                <span className="h-2.5 w-2.5 rounded-full bg-[#10b981]" /> Realized Cash
              </div>
            </div>
          </div>

          <div className="h-64 sm:h-72 w-full">
            {financials.revenueTimeline.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={financials.revenueTimeline}
                  margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="colorBooked" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1e293b" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#1e293b" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="colorReceived" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis
                    dataKey="label"
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: "#e2e8f0" }}
                  />
                  <YAxis
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) => `₹${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "rgba(255, 255, 255, 0.95)",
                      borderRadius: "12px",
                      border: "1px solid #e2e8f0",
                      boxShadow: "0 4px 20px rgba(0,0,0,0.06)",
                      fontSize: "12px",
                    }}
                    formatter={(val: any) => [formatINR(Number(val)), ""]}
                  />
                  <Area
                    type="monotone"
                    dataKey="booked"
                    name="Booked Revenue"
                    stroke="#1e293b"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorBooked)"
                  />
                  <Area
                    type="monotone"
                    dataKey="received"
                    name="Realized Cash"
                    stroke="#10b981"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorReceived)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No revenue records in the selected period.
              </div>
            )}
          </div>
        </div>

        {/* Right: Bank-Wise Breakdown (BSPL Kotak vs BSAPL ICICI) (5 cols) */}
        <div className="lg:col-span-5 rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-[#ACCAD5]" />
                Bank-Wise Amount Breakdown
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Distribution between BSPL (Kotak) & BSAPL (ICICI) corporate bank accounts
              </p>
            </div>

            {/* Entity Split Bar */}
            <div className="mb-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1.5">
                <span>BSPL ({financials.bspl.percentage}%)</span>
                <span>BSAPL ({financials.bsapl.percentage}%)</span>
              </div>
              <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden flex p-0.5 border border-slate-200/70">
                <div
                  className="h-full bg-gradient-to-r from-sky-500 to-sky-600 rounded-l-full transition-all duration-500"
                  style={{ width: `${financials.bspl.percentage}%` }}
                />
                <div
                  className="h-full bg-gradient-to-r from-amber-500 to-[#F0944D] rounded-r-full transition-all duration-500"
                  style={{ width: `${financials.bsapl.percentage}%` }}
                />
              </div>
            </div>

            {/* Entity Cards */}
            <div className="space-y-3">
              {/* BSPL Entity */}
              <div className="p-3.5 rounded-2xl bg-sky-50/70 border border-sky-200/80">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-sky-700" />
                    <span className="text-xs font-bold text-sky-950">
                      BSPL (Kotak Mahindra Bank)
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-200/70 text-sky-800">
                    {financials.bspl.count} Receipts
                  </span>
                </div>
                <div className="text-lg font-black text-sky-950 tabular-nums">
                  {formatINR(financials.bspl.receivedAmount)}
                </div>
                <div className="text-[11px] text-sky-700 mt-0.5 flex items-center justify-between">
                  <span>Unverified Queue:</span>
                  <span className="font-bold">{formatINR(financials.bspl.pendingAmount)}</span>
                </div>
              </div>

              {/* BSAPL Entity */}
              <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-amber-700" />
                    <span className="text-xs font-bold text-amber-950">
                      BSAPL (ICICI Bank)
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200/70 text-amber-800">
                    {financials.bsapl.count} Receipts
                  </span>
                </div>
                <div className="text-lg font-black text-amber-950 tabular-nums">
                  {formatINR(financials.bsapl.receivedAmount)}
                </div>
                <div className="text-[11px] text-amber-700 mt-0.5 flex items-center justify-between">
                  <span>Unverified Queue:</span>
                  <span className="font-bold">{formatINR(financials.bsapl.pendingAmount)}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Verified Collections Total</span>
            <span className="font-bold text-slate-900">
              {formatINR(financials.receivedWithGst)}
            </span>
          </div>
        </div>
      </div>

      {/* =========================================================================
          3. PENDING FROM ACCOUNTS (Dual Split Counters & Expandable Tables)
         ========================================================================= */}
      <div className="rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <BadgeAlert className="h-5 w-5 text-amber-500" />
              Pending From Accounts Desk
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live audit queues awaiting Accounts Department sign-off
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500">
            Total Unverified: {formatINR(financials.pendingFromAccounts.pendingPaymentsAmount + financials.pendingFromAccounts.pendingDealsAmount)}
          </span>
        </div>

        {/* Dual Split Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Desk 1: Pending Payment Records */}
          <div className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-xs">
                  {financials.pendingFromAccounts.pendingPaymentsCount}
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    Pending Payment Records (Unverified)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Awaiting payment screenshot / bank reconciliation
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-base font-black text-amber-900">
                  {formatINR(financials.pendingFromAccounts.pendingPaymentsAmount)}
                </div>
                <button
                  onClick={() => setExpandPayments(!expandPayments)}
                  className="text-[11px] font-bold text-[#E86C2C] hover:underline flex items-center gap-1 justify-end mt-0.5"
                >
                  {expandPayments ? "Hide List" : "View List"}
                  {expandPayments ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
            </div>

            {/* Expandable Payments Table */}
            {expandPayments && (
              <div className="pt-3 border-t border-amber-200/60 overflow-x-auto">
                {financials.pendingFromAccounts.pendingPaymentsList.length === 0 ? (
                  <div className="text-center py-4 text-xs text-slate-500">
                    Zero unverified payment records. All receipts cleared!
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[10px] font-bold text-slate-400 uppercase border-b border-amber-200/50">
                        <th className="pb-1.5 font-bold">Receipt / Client</th>
                        <th className="pb-1.5 font-bold">Deal</th>
                        <th className="pb-1.5 font-bold">Bank / Mode</th>
                        <th className="pb-1.5 font-bold text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100">
                      {financials.pendingFromAccounts.pendingPaymentsList.map((p) => (
                        <tr key={p.id} className="hover:bg-amber-100/40 transition-colors">
                          <td className="py-2">
                            <div className="font-bold text-slate-900">{p.clientName}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{p.receiptNumber}</div>
                          </td>
                          <td className="py-2 text-slate-700 truncate max-w-[150px]">
                            {p.dealTitle}
                          </td>
                          <td className="py-2">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-white text-slate-700 border border-slate-200">
                              {p.bankType} • {p.paymentMode}
                            </span>
                          </td>
                          <td className="py-2 text-right font-black text-amber-900">
                            {formatINR(p.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>

          {/* Desk 2: Pending Deals */}
          <div className="rounded-2xl border border-sky-200/80 bg-sky-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-sky-100 text-sky-800 flex items-center justify-center font-bold text-xs">
                  {financials.pendingFromAccounts.pendingDealsCount}
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    Pending Deals (Accounts Approval)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Awaiting commercial terms & GST clearance
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-base font-black text-sky-950">
                  {formatINR(financials.pendingFromAccounts.pendingDealsAmount)}
                </div>
                <button
                  onClick={() => setExpandDeals(!expandDeals)}
                  className="text-[11px] font-bold text-sky-700 hover:underline flex items-center gap-1 justify-end mt-0.5"
                >
                  {expandDeals ? "Hide List" : "View List"}
                  {expandDeals ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              </div>
            </div>

            {/* Expandable Deals Table */}
            {expandDeals && (
              <div className="pt-3 border-t border-sky-200/60 overflow-x-auto">
                {financials.pendingFromAccounts.pendingDealsList.length === 0 ? (
                  <div className="text-center py-4 text-xs text-slate-500">
                    Zero pending deals in Accounts queue.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[10px] font-bold text-slate-400 uppercase border-b border-sky-200/50">
                        <th className="pb-1.5 font-bold">Deal / Company</th>
                        <th className="pb-1.5 font-bold">BDM</th>
                        <th className="pb-1.5 font-bold">Status</th>
                        <th className="pb-1.5 font-bold text-right">Total Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100">
                      {financials.pendingFromAccounts.pendingDealsList.map((d) => (
                        <tr key={d.id} className="hover:bg-sky-100/40 transition-colors">
                          <td className="py-2">
                            <div className="font-bold text-slate-900">{d.title}</div>
                            <div className="text-[10px] text-slate-500">{d.companyName}</div>
                          </td>
                          <td className="py-2 text-slate-700">
                            {d.assignedEmployeeName}
                          </td>
                          <td className="py-2">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                              {d.accountsStatus}
                            </span>
                          </td>
                          <td className="py-2 text-right font-black text-sky-950">
                            {formatINR(d.totalValue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* =========================================================================
          4. ACCOUNTS TEAM VERIFICATION SUMMARY TABLE
         ========================================================================= */}
      <div className="rounded-3xl bg-white/70 backdrop-blur-xl border border-white/90 p-5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-emerald-600" />
              Accounts Team Verification Summary
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified collections performance by Accounts Department officers
            </p>
          </div>
          <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
            {financials.accountsTeamSummary.length} Active Accountants
          </span>
        </div>

        {financials.accountsTeamSummary.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-400">
            No verification records attributed to accounts staff in this period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-[11px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200/60 pb-2">
                  <th className="pb-2.5 font-bold">Accountant</th>
                  <th className="pb-2.5 font-bold">Email</th>
                  <th className="pb-2.5 font-bold text-center">Verified Count</th>
                  <th className="pb-2.5 font-bold text-right">Verified Revenue</th>
                  <th className="pb-2.5 font-bold text-right">Revenue Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {financials.accountsTeamSummary.map((acc) => {
                  const totalRev = financials.receivedWithGst || 1;
                  const sharePct = Math.min(100, Math.round((acc.verifiedAmount / totalRev) * 100));

                  return (
                    <tr key={acc.employeeId} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-xs ring-2 ring-white shadow-xs">
                            {acc.name.charAt(0)}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900">{acc.name}</div>
                            <div className="text-[10px] text-slate-400">Accounts Executive</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-slate-600 font-mono text-[11px]">
                        {acc.email}
                      </td>
                      <td className="py-3 text-center">
                        <span className="px-2 py-0.5 rounded-full font-bold bg-slate-100 text-slate-700">
                          {acc.verifiedCount} receipts
                        </span>
                      </td>
                      <td className="py-3 text-right font-black text-slate-900 tabular-nums">
                        {formatINR(acc.verifiedAmount)}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5 font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-100 text-[11px]">
                          <span>{sharePct}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
