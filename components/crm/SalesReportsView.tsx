"use client";

import { useMemo, useState, useTransition } from "react";
import { StickyHorizontalTable } from "@/components/ui/StickyHorizontalTable";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import {
  PhoneCall,
  Clock,
  UploadCloud,
  Search,
  RefreshCw,
  Download,
  Columns3,
  Layers,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SalesReportsSummaryData,
  SerializedSalesCallReport,
  getSalesCallReportsAction,
} from "@/lib/actions/sales-reports";
import type { SerializedSalesReportColumn } from "@/lib/hrms/sales-report-columns";
import { SalesReportColumnsModal } from "./SalesReportColumnsModal";
import { SalesReportImportModal } from "./SalesReportImportModal";
import { toast } from "sonner";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";

interface SalesReportsViewProps {
  initialReports: SerializedSalesCallReport[];
  initialColumns: SerializedSalesReportColumn[];
  canImport: boolean;
  canManageColumns: boolean;
  initialMonth: number;
  initialYear: number;
  todayStr: string;
  initialSummary: SalesReportsSummaryData;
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
  initialColumns,
  canImport,
  canManageColumns,
  initialMonth,
  initialYear,
  todayStr,
  initialSummary,
}: SalesReportsViewProps) {
  const router = useRouter();
  const isSuperAdmin = useIsSuperAdmin();
  const { can } = usePermissions();
  const canImportReport = canImport && can("CRM", "sales_reports", "canImport");
  const canManageCols =
    canManageColumns || can("CRM", "sales_reports", "canEdit");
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
  const [columns, setColumns] = useState<SerializedSalesReportColumn[]>(initialColumns);
  const [summary, setSummary] = useState<SalesReportsSummaryData>(initialSummary);
  const [month, setMonth] = useState(initialMonth);
  const [year, setYear] = useState(initialYear);
  const [dateFilter, setDateFilter] = useState("");
  const [search, setSearch] = useState("");
  const [dispViewMode, setDispViewMode] = useState<"PILLS" | "EXPANDED">("PILLS");
  const [isPending, startTransition] = useTransition();

  const [importOpen, setImportOpen] = useState(false);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);

  const refetchReports = (m = month, y = year, d = dateFilter) => {
    startTransition(async () => {
      const res = await getSalesCallReportsAction({
        month: m,
        year: y,
        date: d || undefined,
      });
      if (res.success && res.data) {
        setReports(res.data.reports);
        setColumns(res.data.columns);
        setSummary(res.data.summary);
      }
    });
  };

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(
      (r) =>
        r.employeeName.toLowerCase().includes(q) ||
        r.workEmail.toLowerCase().includes(q) ||
        r.employeeId.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        Object.keys(r.dispositionCounts || {}).some((d) =>
          d.toLowerCase().includes(q)
        )
    );
  }, [reports, search]);

  const visibleColumns = useMemo(
    () =>
      [...columns]
        .filter((c) => c.isVisible && c.key !== "disposition")
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [columns]
  );

  const allDispositionKeys = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of filteredReports) {
      for (const [k, v] of Object.entries(r.dispositionCounts || {})) {
        counts.set(k, (counts.get(k) || 0) + v);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);
  }, [filteredReports]);

  const handleExportFiltered = () => {
    if (filteredReports.length === 0) {
      toast.error("No rows to export.");
      return;
    }

    const exportRows = filteredReports.map((r) => {
      const row: Record<string, unknown> = {};
      for (const col of visibleColumns) {
        if (col.key === "reportDate") row[col.label] = r.reportDate;
        else if (col.key === "bdmName") row[col.label] = r.employeeName;
        else if (col.key === "bdmEmail") row[col.label] = r.workEmail;
        else if (col.key === "totalCalls") row[col.label] = r.totalCalls;
        else if (col.key === "totalTalkTimeMinutes") {
          row[col.label] = formatDurationHm(r.totalTalkTimeMinutes);
          row["Talk Time (Minutes)"] = r.totalTalkTimeMinutes;
        } else {
          row[col.label] = r.customFields?.[col.key] ?? "";
        }
      }
      row["Branch"] = r.branch;
      row["Total Dispositions"] = r.dispositionTotalCalls || 0;
      for (const disp of allDispositionKeys) {
        row[`Disp: ${disp}`] = r.dispositionCounts?.[disp] || 0;
      }
      row["Imported By"] = r.importedByName || "System";
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SalesReports");
    XLSX.writeFile(
      wb,
      `Sales_Reports_${dateFilter || `${year}-${String(month).padStart(2, "0")}`}.xlsx`
    );
  };

  const MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];

  const colSpanCount =
    visibleColumns.length +
    3 + // Branch + Disposition Total/Pills + Imported By
    (dispViewMode === "EXPANDED" ? allDispositionKeys.length : 0) +
    (canBulkDeleteReport ? 1 : 0);

  return (
    <PermissionGuard product="CRM" moduleKey="sales_reports">
      <div className="space-y-6 min-w-0 max-w-full overflow-x-hidden">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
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

          <div className="col-span-2 lg:col-span-1 p-5 rounded-[26px] bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-white/80 dark:border-slate-800 shadow-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Disposition Calls</span>
              <Layers className="h-4 w-4 text-[#588594]" />
            </div>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-1">
              {summary.monthlyDispositionCalls.toLocaleString("en-IN")}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Today: {summary.dailyDispositionCalls.toLocaleString("en-IN")}
            </p>
          </div>
        </div>

        {/* Top Dispositions Breakdown Strip */}
        {summary.topDispositions.length > 0 && (
          <div className="p-4 rounded-2xl bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border border-white/80 dark:border-slate-800 shadow-xs flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 mr-1">
              Top Dispositions:
            </span>
            {summary.topDispositions.slice(0, 10).map((d) => (
              <span
                key={d.name}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#EBF3F6] dark:bg-slate-800 text-[#274854] dark:text-slate-200 border border-[#ACCAD5]/50 dark:border-slate-700"
              >
                <span>{d.name}</span>
                <span className="px-1.5 py-0.2 rounded-full bg-white dark:bg-slate-900 text-[#C66318] dark:text-[#F0944D] font-bold text-[11px]">
                  {d.count.toLocaleString("en-IN")}
                </span>
              </span>
            ))}
          </div>
        )}

        {/* Main Controls & Snapshot Table */}
        <div className="rounded-[34px] bg-white/75 dark:bg-slate-900/75 backdrop-blur-2xl border border-white/80 dark:border-slate-800 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6 sm:p-8 space-y-5 overflow-x-clip">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-56">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <Input
                  placeholder="Search BDM, email, disposition..."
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

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => refetchReports()}
                disabled={isPending}
                className="h-9 rounded-full text-xs gap-1"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} />
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {allDispositionKeys.length > 0 && (
                <div className="inline-flex rounded-full p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setDispViewMode("PILLS")}
                    className={`px-2.5 py-1 rounded-full transition-colors ${
                      dispViewMode === "PILLS"
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                        : "text-slate-500"
                    }`}
                  >
                    Compact Pills
                  </button>
                  <button
                    type="button"
                    onClick={() => setDispViewMode("EXPANDED")}
                    className={`px-2.5 py-1 rounded-full transition-colors ${
                      dispViewMode === "EXPANDED"
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                        : "text-slate-500"
                    }`}
                  >
                    Expanded Columns
                  </button>
                </div>
              )}

              {canManageCols && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setColumnsModalOpen(true)}
                  className="rounded-full text-xs gap-1.5"
                >
                  <Columns3 className="h-3.5 w-3.5 text-[#588594]" />
                  Manage Columns
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportFiltered}
                className="rounded-full text-xs gap-1.5"
              >
                <Download className="h-3.5 w-3.5 text-[#588594]" />
                Export ({filteredReports.length})
              </Button>

              {canImportReport && (
                <Button
                  size="sm"
                  onClick={() => setImportOpen(true)}
                  className="rounded-full bg-gradient-to-r from-[#588594] to-[#F0944D] text-white text-xs font-semibold px-5 shadow-xs gap-1.5 cursor-pointer"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  Import Sales Report
                </Button>
              )}
            </div>
          </div>

          {/* Dynamic Table */}
          <StickyHorizontalTable>
            <table className="w-full min-w-[1120px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#E7EAEF]/70 dark:bg-slate-800 text-slate-500 uppercase text-[11px] font-semibold">
                  {canBulkDeleteReport && (
                    <th className="py-3 px-3 w-10 text-center rounded-l-xl">
                      <input
                        type="checkbox"
                        ref={(el) => {
                          if (el) {
                            el.indeterminate = getReportSelectionState(
                              filteredReports.map((r) => r.id)
                            ).isIndeterminate;
                          }
                        }}
                        checked={
                          getReportSelectionState(filteredReports.map((r) => r.id))
                            .isAllPageSelected
                        }
                        onChange={() =>
                          toggleReportAll(filteredReports.map((r) => r.id))
                        }
                        className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                      />
                    </th>
                  )}
                  {visibleColumns.map((col) => (
                    <th
                      key={col.id}
                      className={`py-3 px-4 whitespace-nowrap ${
                        col.key === "totalCalls" || col.key === "totalTalkTimeMinutes"
                          ? "text-right"
                          : ""
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                  <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                  <th className="py-3 px-4 whitespace-nowrap">
                    {dispViewMode === "EXPANDED"
                      ? "Total Dispositions"
                      : "Disposition Breakdown"}
                  </th>
                  {dispViewMode === "EXPANDED" &&
                    allDispositionKeys.map((disp) => (
                      <th
                        key={disp}
                        className="py-3 px-3 text-right whitespace-nowrap"
                      >
                        {disp}
                      </th>
                    ))}
                  <th className="py-3 px-4 text-right rounded-r-xl whitespace-nowrap">
                    Imported By
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredReports.length === 0 ? (
                  <tr>
                    <td
                      colSpan={colSpanCount}
                      className="py-12 text-center text-slate-400 text-sm"
                    >
                      No Sales Reports found for this filter.
                    </td>
                  </tr>
                ) : (
                  filteredReports.map((r) => (
                    <tr
                      key={r.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      {canBulkDeleteReport && (
                        <td
                          className="py-3.5 px-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={selectedReportIds.includes(r.id)}
                            onChange={() => toggleReportOne(r.id)}
                            className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                          />
                        </td>
                      )}
                      {visibleColumns.map((col) => {
                        if (col.key === "reportDate") {
                          return (
                            <td
                              key={col.id}
                              className="py-3.5 px-4 font-mono font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                            >
                              {r.reportDate}
                            </td>
                          );
                        }
                        if (col.key === "bdmName") {
                          return (
                            <td key={col.id} className="py-3.5 px-4 whitespace-nowrap">
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {r.employeeName}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {r.employeeId} • {r.designation}
                              </div>
                            </td>
                          );
                        }
                        if (col.key === "bdmEmail") {
                          return (
                            <td
                              key={col.id}
                              className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap"
                            >
                              {r.workEmail}
                            </td>
                          );
                        }
                        if (col.key === "totalCalls") {
                          return (
                            <td
                              key={col.id}
                              className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap"
                            >
                              {r.totalCalls}
                            </td>
                          );
                        }
                        if (col.key === "totalTalkTimeMinutes") {
                          return (
                            <td key={col.id} className="py-3.5 px-4 text-right whitespace-nowrap">
                              <span className="font-mono font-bold text-[#588594] dark:text-[#ACCAD5]">
                                {formatDurationHm(r.totalTalkTimeMinutes)}
                              </span>
                              <span className="block text-[10px] text-slate-400">
                                ({r.totalTalkTimeMinutes.toFixed(1)} mins)
                              </span>
                            </td>
                          );
                        }
                        const customVal = r.customFields?.[col.key];
                        return (
                          <td
                            key={col.id}
                            className="py-3.5 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap"
                          >
                            {customVal !== undefined && customVal !== null && customVal !== ""
                              ? String(customVal)
                              : "—"}
                          </td>
                        );
                      })}
                      <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                        {r.branch}
                      </td>
                      <td className="py-3.5 px-4 min-w-[220px]">
                        {dispViewMode === "EXPANDED" ? (
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                            {r.dispositionTotalCalls || 0}
                          </span>
                        ) : Object.keys(r.dispositionCounts || {}).length === 0 ? (
                          <span className="text-slate-400 text-[11px]">—</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-[10px] font-bold">
                              Total: {r.dispositionTotalCalls}
                            </span>
                            {Object.entries(r.dispositionCounts).map(([d, cnt]) => (
                              <span
                                key={d}
                                className="px-1.5 py-0.5 rounded bg-[#EBF3F6] dark:bg-slate-800 text-[#274854] dark:text-slate-200 text-[10px] font-medium"
                              >
                                {d}: <strong>{cnt}</strong>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      {dispViewMode === "EXPANDED" &&
                        allDispositionKeys.map((disp) => (
                          <td
                            key={disp}
                            className="py-3.5 px-3 text-right font-mono font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
                          >
                            {r.dispositionCounts?.[disp] || 0}
                          </td>
                        ))}
                      <td className="py-3.5 px-4 text-right text-[11px] text-slate-400 whitespace-nowrap">
                        {r.importedByName || "System"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </StickyHorizontalTable>
        </div>

        <SalesReportColumnsModal
          open={columnsModalOpen}
          onOpenChange={setColumnsModalOpen}
          columns={columns}
          onColumnsUpdated={(nextCols) => {
            setColumns(nextCols);
            router.refresh();
          }}
        />

        <SalesReportImportModal
          open={importOpen}
          onOpenChange={setImportOpen}
          columns={columns}
          todayStr={todayStr}
          onImportSuccess={() => refetchReports()}
        />

        <SuperAdminBulkActionBar
          isSuperAdmin={isSuperAdmin}
          selectedCount={selectedReportIds.length}
          moduleName="Sales Reports"
          onClear={clearReportSelection}
          isDeleting={isBulkDeleting}
          onConfirmDelete={() =>
            runReportBulkDelete({
              moduleKey: "sales-reports",
              idsToDelete: selectedReportIds,
              onDeleted: (deletedIds) => {
                setReports((prev) =>
                  prev.filter((item) => !deletedIds.includes(item.id))
                );
                clearReportSelection();
                router.refresh();
              },
            })
          }
        />
      </div>
    </PermissionGuard>
  );
}
