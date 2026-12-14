"use client";

import { useState, useTransition } from "react";
import { StickyHorizontalTable } from "@/components/ui/StickyHorizontalTable";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import {
  PhoneCall,
  Clock,
  UploadCloud,
  Search,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Download,
  FileSpreadsheet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  SerializedSalesCallReport,
  getSalesCallReportsAction,
} from "@/lib/actions/sales-reports";
import { toast } from "sonner";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";

interface SalesReportsViewProps {
  initialReports: SerializedSalesCallReport[];
  canImport: boolean;
  initialMonth: number;
  initialYear: number;
  todayStr: string;
  initialSummary: {
    dailyTotalCalls: number;
    dailyTotalTtMinutes: number;
    monthlyTotalCalls: number;
    monthlyTotalTtMinutes: number;
  };
}

interface PreviewRow {
  rowNumber: number;
  bdmName: string;
  bdmEmail: string;
  rawTalkTime: string;
  parsedTalkTimeMinutes: number;
  totalCalls: number;
  status: "MATCHED" | "OVERWRITE" | "UNMATCHED" | "INVALID";
  errorMessage: string | null;
  matchedEmployee: {
    id: string;
    employeeId: string;
    name: string;
    department: string;
  } | null;
  previousSnapshot: {
    totalCalls: number;
    totalTalkTimeMinutes: number;
  } | null;
}

function formatDurationHm(minutes: number): string {
  const m = Math.round(minutes || 0);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}m`;
  return `${h}h ${rem}m`;
}

export default function SalesReportsView({
  initialReports,
  canImport,
  initialMonth,
  initialYear,
  todayStr,
  initialSummary,
}: SalesReportsViewProps) {
  const router = useRouter();
  const isSuperAdmin = useIsSuperAdmin();
  const { can } = usePermissions();
  const canImportReport = canImport && can("CRM", "sales_reports", "canImport");
  const canDeleteReport = can("CRM", "sales_reports", "canDelete");
  const canBulkDeleteReport = isSuperAdmin && canDeleteReport;
  const {
    selectedIds: selectedReportIds,
    isDeleting: isBulkDeleting,
    toggleOne: toggleReportOne,
    togglePageAll: toggleReportAll,
    clearSelection: clearReportSelection,
    getPageSelectionState: getReportSelectionState,
    runBulkDelete: runReportBulkDelete,
  } = useSuperAdminBulkSelect();

  const [reports, setReports] = useState<SerializedSalesCallReport[]>(initialReports);
  const [summary, setSummary] = useState(initialSummary);
  const [month, setMonth] = useState(initialMonth);
  const [year, setYear] = useState(initialYear);
  const [dateFilter, setDateFilter] = useState("");
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();

  // Importer Modal State
  const [importOpen, setImportOpen] = useState(false);
  const [importDate, setImportDate] = useState(todayStr);
  const [parsedPayloadRows, setParsedPayloadRows] = useState<
    { bdmName: string; bdmEmail: string; totalCalls: unknown; totalTalkTime: unknown }[]
  >([]);
  const [previewData, setPreviewData] = useState<{
    reportDate: string;
    summary: {
      totalRows: number;
      matchedCount: number;
      overwriteCount: number;
      unmatchedCount: number;
      invalidCount: number;
    };
    rows: PreviewRow[];
  } | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);

  const refetchReports = (m = month, y = year, d = dateFilter) => {
    startTransition(async () => {
      const res = await getSalesCallReportsAction({
        month: m,
        year: y,
        date: d || undefined,
      });
      if (res.success && res.data) {
        setReports(res.data.reports);
        setSummary(res.data.summary);
      }
    });
  };

  const handleDownloadSampleTemplate = () => {
    const csv = [
      "BDM Name,BDM Email,Total Calls,Total TT",
      "Rohan Mehta,rohan@bharatedge.com,28,01:15:30",
      "Aanya Singhania,aanya@bharatedge.com,19,42:15",
    ].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "BharatEdge_Sales_TT_Template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (file: File | null, targetDate = importDate) => {
    if (!file) return;
    setIsPreviewLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: "",
      });

      const mapped = rawJson.map((row) => {
        const keys = Object.keys(row);
        const findVal = (patterns: RegExp[]) => {
          const matchKey = keys.find((k) => patterns.some((p) => p.test(k.trim())));
          return matchKey ? row[matchKey] : "";
        };

        return {
          bdmName: String(
            findVal([/bdm\s*name/i, /^name$/i, /employee\s*name/i, /staff/i]) || ""
          ).trim(),
          bdmEmail: String(
            findVal([/bdm\s*email/i, /work\s*email/i, /^email$/i, /mail/i]) || ""
          ).trim(),
          totalCalls: findVal([/total\s*calls?/i, /^calls?$/i, /call\s*count/i]),
          totalTalkTime: findVal([
            /total\s*tt/i,
            /talk\s*time/i,
            /^tt$/i,
            /duration/i,
            /minutes?/i,
          ]),
        };
      });

      setParsedPayloadRows(mapped);

      const res = await fetch("/api/crm/sales-reports/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: mapped, reportDate: targetDate }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setPreviewData(data);
      } else {
        toast.error(data.error || "Failed to parse sales report file.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read uploaded spreadsheet.");
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleRePreviewForDate = async (newDate: string) => {
    setImportDate(newDate);
    if (parsedPayloadRows.length === 0) return;
    setIsPreviewLoading(true);
    try {
      const res = await fetch("/api/crm/sales-reports/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: parsedPayloadRows, reportDate: newDate }),
      });
      const data = await res.json();
      if (res.ok && data.success) setPreviewData(data);
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleCommitImport = async () => {
    if (!previewData || previewData.summary.matchedCount === 0) {
      toast.error("No matched rows available to import.");
      return;
    }

    setIsCommitting(true);
    try {
      const res = await fetch("/api/crm/sales-reports/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: parsedPayloadRows,
          reportDate: importDate,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(
          `Snapshot updated for ${data.upsertedCount} BDM(s) on ${data.reportDate}!`
        );
        setImportOpen(false);
        setPreviewData(null);
        setParsedPayloadRows([]);
        refetchReports();
      } else {
        toast.error(data.error || "Failed to import snapshot.");
      }
    } finally {
      setIsCommitting(false);
    }
  };

  const filteredReports = reports.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.employeeName.toLowerCase().includes(q) ||
      r.workEmail.toLowerCase().includes(q) ||
      r.employeeId.toLowerCase().includes(q) ||
      r.department.toLowerCase().includes(q)
    );
  });

  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];

  return (
    <PermissionGuard product="CRM" moduleKey="sales_reports">
    <div className="space-y-6">
      {/* KPI Strip: Today's Snapshot vs Monthly Cumulative */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-[26px] bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-white/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Today&apos;s Calls</span>
            <PhoneCall className="h-4 w-4 text-[#F0944D]" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-1">
            {summary.dailyTotalCalls.toLocaleString("en-IN")}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">Snapshot on {todayStr}</p>
        </div>

        <div className="p-5 rounded-[26px] bg-[#EBF3F6]/90 dark:bg-slate-900/80 backdrop-blur-xl border border-[#ACCAD5]/60 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-[#3D6472] dark:text-[#ACCAD5]">
            <span>Today&apos;s Talk Time</span>
            <Clock className="h-4 w-4 text-[#588594]" />
          </div>
          <div className="text-2xl font-extrabold text-[#274854] dark:text-white mt-1">
            {formatDurationHm(summary.dailyTotalTtMinutes)}
          </div>
          <p className="text-[11px] text-[#588594] mt-0.5">
            {summary.dailyTotalTtMinutes.toFixed(1)} total mins
          </p>
        </div>

        <div className="p-5 rounded-[26px] bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-white/80 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Monthly Total Calls</span>
            <PhoneCall className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-1">
            {summary.monthlyTotalCalls.toLocaleString("en-IN")}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {MONTH_NAMES[month - 1]} {year}
          </p>
        </div>

        <div className="p-5 rounded-[26px] bg-orange-50/80 dark:bg-slate-900/80 backdrop-blur-xl border border-[#F0944D]/35 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-[#C66318] dark:text-[#F0944D]">
            <span>Monthly Talk Time</span>
            <Clock className="h-4 w-4 text-[#F0944D]" />
          </div>
          <div className="text-2xl font-extrabold text-[#9C4206] dark:text-white mt-1">
            {formatDurationHm(summary.monthlyTotalTtMinutes)}
          </div>
          <p className="text-[11px] text-[#C66318] mt-0.5">
            {summary.monthlyTotalTtMinutes.toFixed(1)} total mins
          </p>
        </div>
      </div>

      {/* Main Controls & Snapshot Table */}
      <div className="rounded-[34px] bg-white/75 dark:bg-slate-900/75 backdrop-blur-2xl border border-white/80 dark:border-slate-800 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6 sm:p-8 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-56">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Search BDM name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 rounded-full bg-white dark:bg-slate-800 text-xs"
              />
            </div>

            <select
              value={month}
              onChange={(e) => {
                const m = Number(e.target.value);
                setMonth(m);
                setDateFilter("");
                refetchReports(m, year, "");
              }}
              className="h-9 px-3 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {MONTH_NAMES.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </select>

            <select
              value={year}
              onChange={(e) => {
                const y = Number(e.target.value);
                setYear(y);
                setDateFilter("");
                refetchReports(month, y, "");
              }}
              className="h-9 px-3 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {[2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <Input
              type="date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                refetchReports(month, year, e.target.value);
              }}
              className="h-9 w-40 rounded-full bg-white dark:bg-slate-800 text-xs font-medium"
            />
          </div>

          <div className="flex items-center gap-2">
            {canImportReport && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadSampleTemplate}
                  className="rounded-full text-xs gap-1.5"
                >
                  <Download className="h-3.5 w-3.5 text-[#588594]" />
                  Template
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setPreviewData(null);
                    setParsedPayloadRows([]);
                    setImportDate(todayStr);
                    setImportOpen(true);
                  }}
                  className="rounded-full bg-gradient-to-r from-[#588594] to-[#F0944D] text-white text-xs font-semibold px-5 shadow-xs gap-1.5 cursor-pointer"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  Import Daily TT Snapshot
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Table */}
        <StickyHorizontalTable>
          <table className="w-full min-w-[1060px] text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#E7EAEF]/70 dark:bg-slate-800 text-slate-500 uppercase text-[11px] font-semibold">
                {canBulkDeleteReport && (
                  <th className="py-3 px-3 w-10 text-center rounded-l-xl">
                    <input
                      ref={(el) => {
                        if (el) {
                          el.indeterminate = getReportSelectionState(filteredReports.map((r) => r.id)).isIndeterminate;
                        }
                      }}
                      type="checkbox"
                      checked={getReportSelectionState(filteredReports.map((r) => r.id)).isAllPageSelected}
                      onChange={() => toggleReportAll(filteredReports.map((r) => r.id))}
                      className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                    />
                  </th>
                )}
                <th className={`py-3 px-4 ${canBulkDeleteReport ? "" : "rounded-l-xl"}`}>Report Date</th>
                <th className="py-3 px-4">BDM Name</th>
                <th className="py-3 px-4">Work Email</th>
                <th className="py-3 px-4">Branch</th>
                <th className="py-3 px-4 text-right">Total Calls</th>
                <th className="py-3 px-4 text-right">Total Talk Time</th>
                <th className="py-3 px-4 rounded-r-xl text-right">Updated By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredReports.length === 0 ? (
                <tr>
                  <td colSpan={canBulkDeleteReport ? 8 : 7} className="py-12 text-center text-slate-400">
                    {isPending
                      ? "Loading call reports..."
                      : "No sales talk-time snapshots recorded for this period."}
                  </td>
                </tr>
              ) : (
                filteredReports.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {canBulkDeleteReport && (
                      <td className="py-3.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedReportIds.includes(r.id)}
                          onChange={() => toggleReportOne(r.id)}
                          className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="py-3.5 px-4 font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {r.reportDate}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {r.employeeName}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {r.employeeId} • {r.designation}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                      {r.workEmail}
                    </td>
                    <td className="py-3.5 px-4 text-slate-500">{r.branch}</td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                      {r.totalCalls}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <span className="font-mono font-bold text-[#588594] dark:text-[#ACCAD5]">
                        {formatDurationHm(r.totalTalkTimeMinutes)}
                      </span>
                      <span className="block text-[10px] text-slate-400">
                        ({r.totalTalkTimeMinutes.toFixed(1)} mins)
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right text-[11px] text-slate-400">
                      {r.importedByName || "System"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </StickyHorizontalTable>
      </div>

      {/* Snapshot Importer Modal with Dry-Run Preview & Overwrite Rule */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-[760px] max-h-[88vh] overflow-y-auto rounded-[32px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-white/80 dark:border-slate-800 p-6 sm:p-8">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-[#F0944D]" />
              Import Daily Talk-Time &amp; Calls Snapshot
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            <div className="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200">
              <strong>Cumulative Snapshot Overwrite Rule:</strong> Uploading multiple sheets on the
              same Report Date overwrites each matched BDM&apos;s record with the latest cumulative
              calls and talk time — values are never added twice.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Snapshot Report Date (IST)
                </Label>
                <Input
                  type="date"
                  value={importDate}
                  onChange={(e) => handleRePreviewForDate(e.target.value)}
                  className="mt-1 h-10 rounded-2xl text-xs font-semibold"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Upload CSV or Excel (.xlsx / .csv)
                </Label>
                <Input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                  className="mt-1 h-10 rounded-2xl text-xs cursor-pointer"
                />
              </div>
            </div>

            {isPreviewLoading && (
              <div className="py-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <RefreshCw className="h-4 w-4 animate-spin text-[#588594]" />
                Validating emails and parsing Talk Time durations...
              </div>
            )}

            {previewData && !isPreviewLoading && (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 block">Total Rows</span>
                    <strong className="text-sm">{previewData.summary.totalRows}</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                    <span className="text-[10px] text-emerald-700 block">Ready / Matched</span>
                    <strong className="text-sm text-emerald-800">
                      {previewData.summary.matchedCount}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
                    <span className="text-[10px] text-amber-700 block">Will Overwrite</span>
                    <strong className="text-sm text-amber-800">
                      {previewData.summary.overwriteCount}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800">
                    <span className="text-[10px] text-rose-700 block">Unmatched / Invalid</span>
                    <strong className="text-sm text-rose-800">
                      {previewData.summary.unmatchedCount + previewData.summary.invalidCount}
                    </strong>
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-3">#</th>
                        <th className="py-2 px-3">BDM Email</th>
                        <th className="py-2 px-3">Matched Staff</th>
                        <th className="py-2 px-3 text-right">Calls</th>
                        <th className="py-2 px-3 text-right">Parsed TT</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {previewData.rows.map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="py-2 px-3 font-mono text-slate-400">{r.rowNumber}</td>
                          <td className="py-2 px-3">{r.bdmEmail || "—"}</td>
                          <td className="py-2 px-3 font-medium">
                            {r.matchedEmployee ? (
                              <span>{r.matchedEmployee.name}</span>
                            ) : (
                              <span className="text-rose-500 text-[11px]">{r.errorMessage}</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold">
                            {r.totalCalls}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">
                            {r.parsedTalkTimeMinutes.toFixed(1)}m
                          </td>
                          <td className="py-2 px-3">
                            {r.status === "MATCHED" && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                                <CheckCircle2 className="h-3 w-3" /> New
                              </span>
                            )}
                            {r.status === "OVERWRITE" && (
                              <span
                                title={`Replaces ${r.previousSnapshot?.totalCalls} calls / ${r.previousSnapshot?.totalTalkTimeMinutes}m`}
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full"
                              >
                                <RefreshCw className="h-3 w-3" /> Overwrite
                              </span>
                            )}
                            {(r.status === "UNMATCHED" || r.status === "INVALID") && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full">
                                <AlertTriangle className="h-3 w-3" /> {r.status}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setImportOpen(false)}
                className="rounded-full text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={
                  !previewData || previewData.summary.matchedCount === 0 || isCommitting
                }
                onClick={handleCommitImport}
                className="rounded-full bg-[#588594] hover:bg-[#466C78] text-white text-xs font-semibold px-6"
              >
                {isCommitting
                  ? "Committing..."
                  : `Commit ${previewData?.summary.matchedCount || 0} Matched Snapshots`}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <SuperAdminBulkActionBar
        isSuperAdmin={canBulkDeleteReport}
        selectedCount={selectedReportIds.length}
        moduleName="Sales Call Report"
        onClear={clearReportSelection}
        isDeleting={isBulkDeleting}
        onConfirmDelete={() =>
          runReportBulkDelete({
            moduleKey: "sales-reports",
            onDeleted: (deletedIds) => {
              setReports((prev) => prev.filter((item) => !deletedIds.includes(item.id)));
              router.refresh();
            },
          })
        }
      />
    </div>
    </PermissionGuard>
  );
}

