"use client";

import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Layers,
  Loader2,
  UploadCloud,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import type { SerializedSalesReportColumn } from "@/lib/hrms/sales-report-columns";

type ImportMode = "TT" | "DISPOSITION";

interface SalesReportImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: SerializedSalesReportColumn[];
  todayStr: string;
  onImportSuccess: () => void;
}

const ALIAS_BY_KEY: Record<string, string[]> = {
  bdmEmail: ["bdm email", "agent email", "user email", "email", "emp email", "work email", "bdm_email"],
  bdmName: ["bdm name", "agent name", "employee name", "name", "bdm", "agent"],
  reportDate: ["report date", "call date", "date", "created date"],
  totalCalls: ["total calls", "calls", "no. of calls", "call count", "total_calls"],
  totalTalkTimeMinutes: ["talk time", "total talk time", "tt", "duration", "talktime", "total_talk_time"],
  disposition: ["disposition", "call status", "status", "sub disposition", "call disposition", "outcome"],
};

const STANDARD_KEYS = new Set([
  "bdmEmail",
  "bdmName",
  "reportDate",
  "totalCalls",
  "totalTalkTimeMinutes",
  "disposition",
]);

function autoMapColumns(
  cols: SerializedSalesReportColumn[],
  headers: string[]
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const col of cols) {
    const labelNorm = col.label.trim().toLowerCase();
    const keyNorm = col.key.trim().toLowerCase();
    const aliases = Array.from(
      new Set([labelNorm, keyNorm, ...(ALIAS_BY_KEY[col.key] || [])])
    );

    const exact = headers.find((h) => aliases.includes(h.trim().toLowerCase()));
    if (exact) {
      out[col.key] = exact;
      continue;
    }

    const fuzzy = headers.find((h) => {
      const norm = h.trim().toLowerCase();
      return aliases.some((a) => a.length >= 3 && norm.includes(a));
    });
    out[col.key] = fuzzy || "";
  }
  return out;
}

export function SalesReportImportModal({
  open,
  onOpenChange,
  columns,
  todayStr,
  onImportSuccess,
}: SalesReportImportModalProps) {
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [mode, setMode] = useState<ImportMode>("TT");
  const [importDate, setImportDate] = useState(todayStr);

  const [fileName, setFileName] = useState("");
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [workbookRef, setWorkbookRef] = useState<XLSX.WorkBook | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRecords, setRawRecords] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});

  const [mergeMode, setMergeMode] = useState<"REPLACE" | "INCREMENT">("REPLACE");
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);

  const [ttPreview, setTtPreview] = useState<{
    reportDate: string;
    summary: {
      totalRows: number;
      matchedCount: number;
      overwriteCount: number;
      unmatchedCount: number;
      invalidCount: number;
    };
    previewRows: Array<{
      rowNumber: number;
      bdmName: string;
      bdmEmail: string;
      rawTalkTime: string;
      parsedTalkTimeMinutes: number;
      totalCalls: number;
      status: string;
      errorMessage: string | null;
      matchedEmployee: { name: string } | null;
    }>;
  } | null>(null);

  const [dispPreview, setDispPreview] = useState<{
    reportDate: string;
    summary: {
      totalRawRows: number;
      validRows: number;
      matchedBdms: number;
      uniqueDispositions: string[];
      skippedRows: number;
    };
    aggregatedRows: Array<{
      employeeDbId: string;
      bdmName: string;
      bdmEmail: string;
      reportDate: string;
      totalCalls: number;
      dispositionCounts: Record<string, number>;
    }>;
    errorRows: Array<{
      rowNumber: number;
      bdmEmail: string;
      disposition: string;
      error: string;
    }>;
  } | null>(null);

  const scopedColumns = useMemo(() => {
    const allowed =
      mode === "TT"
        ? new Set(["BOTH", "TT_ONLY"])
        : new Set(["BOTH", "DISPOSITION_ONLY"]);
    return [...columns]
      .filter((c) => allowed.has(c.importScope || "BOTH"))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [columns, mode]);

  useEffect(() => {
    if (headers.length > 0) {
      setMapping((prev) => {
        const auto = autoMapColumns(scopedColumns, headers);
        const next: Record<string, string> = {};
        for (const col of scopedColumns) {
          next[col.key] =
            prev[col.key] && headers.includes(prev[col.key])
              ? prev[col.key]
              : auto[col.key] || "";
        }
        return next;
      });
    }
  }, [scopedColumns, headers]);

  const resetAll = () => {
    setStep(0);
    setMode("TT");
    setImportDate(todayStr);
    setFileName("");
    setSheetNames([]);
    setSelectedSheet("");
    setWorkbookRef(null);
    setHeaders([]);
    setRawRecords([]);
    setMapping({});
    setMergeMode("REPLACE");
    setTtPreview(null);
    setDispPreview(null);
  };

  const loadSheetData = (wb: XLSX.WorkBook, sheetName: string) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: "",
    });
    if (rows.length === 0) {
      toast.error(`Sheet "${sheetName}" has no data rows.`);
      return;
    }
    const detectedHeaders = Object.keys(rows[0] || {});
    setSelectedSheet(sheetName);
    setHeaders(detectedHeaders);
    setRawRecords(rows);
    setMapping(autoMapColumns(scopedColumns, detectedHeaders));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      if (!wb.SheetNames.length) {
        toast.error("Workbook has no sheets.");
        return;
      }
      setFileName(file.name);
      setWorkbookRef(wb);
      setSheetNames(wb.SheetNames);
      loadSheetData(wb, wb.SheetNames[0]);
      setStep(2);
    } catch {
      toast.error("Failed to parse Excel/CSV file.");
    }
  };

  const handleDownloadSample = (sampleMode: ImportMode) => {
    const allowed =
      sampleMode === "TT"
        ? new Set(["BOTH", "TT_ONLY"])
        : new Set(["BOTH", "DISPOSITION_ONLY"]);
    const cols = [...columns]
      .filter((c) => allowed.has(c.importScope || "BOTH"))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const headerRow = cols.map((c) => c.label);
    const makeRow = (idx: number) =>
      cols.map((c) => {
        if (c.key === "bdmEmail") return idx === 0 ? "aakashg@bharat-edge.com" : "priya@bharat-edge.com";
        if (c.key === "bdmName") return idx === 0 ? "Aakash Goswami" : "Priya Sharma";
        if (c.key === "reportDate") return todayStr;
        if (c.key === "totalCalls") return idx === 0 ? 45 : 32;
        if (c.key === "totalTalkTimeMinutes") return idx === 0 ? "01:42:30" : "00:55:10";
        if (c.key === "disposition") return idx === 0 ? "Interested" : "RNR";
        return "";
      });

    const ws = XLSX.utils.aoa_to_sheet([headerRow, makeRow(0), makeRow(1)]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      ws,
      sampleMode === "TT" ? "TT_Template" : "Disposition_Template"
    );
    XLSX.writeFile(
      wb,
      sampleMode === "TT"
        ? "Sales_Report_TT_Sample.xlsx"
        : "Sales_Report_Dispositions_Sample.xlsx"
    );
  };

  const mappedRows = useMemo(() => {
    return rawRecords.map((row) => {
      const payload: Record<string, unknown> = {};
      const customFields: Record<string, unknown> = {};
      for (const col of scopedColumns) {
        const header = mapping[col.key];
        const val = header ? row[header] : undefined;
        if (STANDARD_KEYS.has(col.key)) {
          if (col.key === "totalTalkTimeMinutes") {
            payload.totalTalkTime = val ?? "";
          } else {
            payload[col.key] = val ?? "";
          }
        } else if (val !== undefined && val !== null && String(val).trim() !== "") {
          customFields[col.key] = val;
        }
      }
      payload.customFields = customFields;
      return payload;
    });
  }, [rawRecords, mapping, scopedColumns]);

  const missingRequiredCols = useMemo(() => {
    return scopedColumns.filter((c) => {
      const isReq =
        c.isRequired ||
        c.key === "bdmEmail" ||
        (mode === "DISPOSITION" && c.key === "disposition");
      return isReq && !mapping[c.key];
    });
  }, [scopedColumns, mapping, mode]);

  const handleRunPreview = async () => {
    if (missingRequiredCols.length > 0) {
      toast.error(
        `Please map required columns: ${missingRequiredCols.map((c) => c.label).join(", ")}`
      );
      return;
    }

    setIsPreviewing(true);
    try {
      const endpoint =
        mode === "TT"
          ? "/api/crm/sales-reports/preview"
          : "/api/crm/sales-reports/import-dispositions/preview";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: mappedRows, reportDate: importDate }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Preview failed.");
        return;
      }
      if (mode === "TT") {
        setTtPreview(data);
        setDispPreview(null);
      } else {
        setDispPreview(data);
        setTtPreview(null);
      }
      setStep(3);
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleCommitImport = async () => {
    setIsExecuting(true);
    try {
      const endpoint =
        mode === "TT"
          ? "/api/crm/sales-reports/import"
          : "/api/crm/sales-reports/import-dispositions/execute";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: mappedRows,
          reportDate: importDate,
          ...(mode === "DISPOSITION" ? { mergeMode } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Import failed.");
        return;
      }
      toast.success(
        mode === "TT"
          ? `Imported ${data.upsertedCount} TT & Call snapshot(s).`
          : `Aggregated ${data.validRowsCount} calls across ${data.upsertedCount} BDM report(s).`
      );
      resetAll();
      onOpenChange(false);
      onImportSuccess();
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (!val) resetAll();
        onOpenChange(val);
      }}
    >
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col overflow-hidden bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-2xl rounded-3xl">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#F0944D]" />
            Import Sales Report
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Choose Talk Time &amp; Calls snapshot or Disposition-wise call-log aggregation. Column rules sync live from Manage Columns.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto py-3 space-y-4 pr-1">
          {step === 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
              <button
                type="button"
                onClick={() => {
                  setMode("TT");
                  setStep(1);
                }}
                className="p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-[#ACCAD5] hover:shadow-md text-left transition-all space-y-2"
              >
                <div className="w-10 h-10 rounded-xl bg-[#EBF3F6] text-[#3D6472] flex items-center justify-center">
                  <Clock className="w-5 h-5" />
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Option 1: Talk Time (TT) &amp; Total Calls
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Import employee-wise cumulative Talk Time (HH:MM:SS or minutes) and Total Calls per BDM without overwriting existing disposition counts.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode("DISPOSITION");
                  setStep(1);
                }}
                className="p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-[#F0944D] hover:shadow-md text-left transition-all space-y-2"
              >
                <div className="w-10 h-10 rounded-xl bg-[#F0944D]/15 text-[#F0944D] flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Option 2: Disposition-Wise Call Counts
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Upload a raw multi-row dialer call log (1 row per call) and automatically aggregate per-BDM disposition counts (Interested, RNR, Call Back, etc.).
                </p>
              </button>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <div className="space-y-1">
                  <Label className="text-xs font-bold">
                    Default Report Date (IST)
                  </Label>
                  <p className="text-[11px] text-slate-500">
                    Used automatically if the sheet has no Date column or a row&apos;s date is blank.
                  </p>
                </div>
                <Input
                  type="date"
                  value={importDate}
                  onChange={(e) => setImportDate(e.target.value)}
                  className="w-44 h-8 text-xs bg-white dark:bg-slate-900"
                />
              </div>

              <div className="p-8 rounded-2xl border-2 border-dashed border-[#ACCAD5] dark:border-slate-700 bg-[#EBF3F6]/40 dark:bg-slate-900/40 text-center space-y-3">
                <UploadCloud className="w-8 h-8 text-[#F0944D] mx-auto" />
                <div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {mode === "TT"
                      ? "Upload Talk Time & Total Calls Sheet (.xlsx / .csv)"
                      : "Upload Raw Dialer Call-Log Sheet (.xlsx / .csv)"}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Active fields: {scopedColumns.map((c) => (c.isRequired ? `${c.label}*` : c.label)).join(", ")}
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F0944D] hover:bg-[#e08239] text-white text-xs font-semibold cursor-pointer">
                  <UploadCloud className="w-4 h-4" />
                  <span>Choose Excel / CSV File</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  Need a clean template matching your current Manage Columns setup?
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleDownloadSample("TT")}
                    className="h-8 text-xs gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    TT Sample (.xlsx)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleDownloadSample("DISPOSITION")}
                    className="h-8 text-xs gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Disposition Sample (.xlsx)
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 text-xs">
                <div>
                  <span className="font-bold">{fileName}</span>
                  <span className="ml-2 text-slate-500">
                    ({rawRecords.length} rows)
                  </span>
                </div>
                {sheetNames.length > 1 && (
                  <select
                    value={selectedSheet}
                    onChange={(e) =>
                      workbookRef && loadSheetData(workbookRef, e.target.value)
                    }
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    {sheetNames.map((s) => (
                      <option key={s} value={s}>
                        Sheet: {s}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {scopedColumns.map((col) => {
                  const isReq =
                    col.isRequired ||
                    col.key === "bdmEmail" ||
                    (mode === "DISPOSITION" && col.key === "disposition");
                  const selected = mapping[col.key] || "";
                  return (
                    <div
                      key={col.key}
                      className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">
                          {col.label}
                          {isReq && <span className="text-rose-500 ml-1">*</span>}
                        </span>
                        {selected && (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200"
                          >
                            Mapped
                          </Badge>
                        )}
                      </div>
                      <select
                        value={selected}
                        onChange={(e) =>
                          setMapping((prev) => ({
                            ...prev,
                            [col.key]: e.target.value,
                          }))
                        }
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                      >
                        <option value="">-- Skip / Not Mapped --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && mode === "TT" && ttPreview && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="outline">Rows: {ttPreview.summary.totalRows}</Badge>
                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                  New: {ttPreview.summary.matchedCount}
                </Badge>
                <Badge className="bg-amber-50 text-amber-700 border-amber-200">
                  Update/Merge: {ttPreview.summary.overwriteCount}
                </Badge>
                <Badge className="bg-rose-50 text-rose-700 border-rose-200">
                  Invalid/Unmatched:{" "}
                  {ttPreview.summary.unmatchedCount + ttPreview.summary.invalidCount}
                </Badge>
              </div>
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">BDM</th>
                      <th className="py-2 px-3">Calls</th>
                      <th className="py-2 px-3">Talk Time (m)</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ttPreview.previewRows.map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="py-2 px-3">{r.rowNumber}</td>
                        <td className="py-2 px-3">
                          {r.matchedEmployee?.name || r.bdmEmail}
                        </td>
                        <td className="py-2 px-3">{r.totalCalls}</td>
                        <td className="py-2 px-3">{r.parsedTalkTimeMinutes}m</td>
                        <td className="py-2 px-3">
                          {r.errorMessage ? (
                            <span className="text-rose-600">{r.errorMessage}</span>
                          ) : (
                            <span className="text-emerald-600 font-semibold">
                              {r.status}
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

          {step === 3 && mode === "DISPOSITION" && dispPreview && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="outline">
                  Raw Calls: {dispPreview.summary.totalRawRows}
                </Badge>
                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
                  Valid Calls: {dispPreview.summary.validRows}
                </Badge>
                <Badge className="bg-sky-50 text-sky-700 border-sky-200">
                  Matched BDMs: {dispPreview.summary.matchedBdms}
                </Badge>
                <Badge variant="outline">
                  Unique Dispositions: {dispPreview.summary.uniqueDispositions.length}
                </Badge>
                {dispPreview.summary.skippedRows > 0 && (
                  <Badge className="bg-rose-50 text-rose-700 border-rose-200">
                    Skipped/Invalid: {dispPreview.summary.skippedRows}
                  </Badge>
                )}
              </div>

              {/* Merge Mode Selector */}
              <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/50 space-y-2 text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  Re-Import Merge Mode (Preserves Existing Talk Time &amp; Total Calls)
                </span>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="dispMergeMode"
                      checked={mergeMode === "REPLACE"}
                      onChange={() => setMergeMode("REPLACE")}
                      className="accent-[#F0944D]"
                    />
                    <span>Replace Disposition Counts for Matching Date (Default)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="dispMergeMode"
                      checked={mergeMode === "INCREMENT"}
                      onChange={() => setMergeMode("INCREMENT")}
                      className="accent-[#F0944D]"
                    />
                    <span>Add / Increment to Existing Disposition Counts</span>
                  </label>
                </div>
              </div>

              {/* Aggregated BDM Preview Table */}
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">BDM</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Total Calls</th>
                      <th className="py-2 px-3">Disposition Breakdown</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {dispPreview.aggregatedRows.map((r) => (
                      <tr key={`${r.employeeDbId}-${r.reportDate}`}>
                        <td className="py-2 px-3">
                          <div className="font-semibold">{r.bdmName}</div>
                          <div className="text-[10px] text-slate-400">{r.bdmEmail}</div>
                        </td>
                        <td className="py-2 px-3 font-mono">{r.reportDate}</td>
                        <td className="py-2 px-3 font-bold">{r.totalCalls}</td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(r.dispositionCounts).map(([d, cnt]) => (
                              <span
                                key={d}
                                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium"
                              >
                                {d}: <strong>{cnt}</strong>
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {dispPreview.errorRows.length > 0 && (
                <div className="p-3 rounded-xl bg-rose-50/60 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-800 space-y-1.5 max-h-36 overflow-y-auto text-xs">
                  <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Skipped / Invalid Rows ({dispPreview.errorRows.length})
                  </div>
                  {dispPreview.errorRows.slice(0, 20).map((err) => (
                    <div key={err.rowNumber} className="text-[11px] text-rose-600">
                      Row {err.rowNumber} ({err.bdmEmail || "no email"}): {err.error}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            {step > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2) : 0))}
                className="text-xs gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                resetAll();
                onOpenChange(false);
              }}
              className="text-xs"
            >
              Cancel
            </Button>
            {step === 2 && (
              <Button
                type="button"
                size="sm"
                disabled={isPreviewing}
                onClick={handleRunPreview}
                className="text-xs bg-[#F0944D] hover:bg-[#e08239] text-white"
              >
                {isPreviewing && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                Validate &amp; Preview
              </Button>
            )}
            {step === 3 && (
              <Button
                type="button"
                size="sm"
                disabled={isExecuting}
                onClick={handleCommitImport}
                className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
              >
                {isExecuting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                Commit Import
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
