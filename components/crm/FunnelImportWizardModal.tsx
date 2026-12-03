"use client";

import { useState, useMemo, useEffect } from "react";
import * as XLSX from "xlsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  UploadCloud,
  Download,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Loader2,
  FileSpreadsheet,
  Users,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import type { SerializedFunnelColumn } from "@/lib/actions/sales-funnel";

interface FunnelImportWizardModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImportSuccess: () => void;
  columns: SerializedFunnelColumn[];
}

const STANDARD_KEYS = new Set([
  "bdmEmail",
  "contactPersonName",
  "companyName",
  "phone",
  "email",
  "city",
  "state",
  "serviceInquired",
  "ticketSize",
  "status",
  "followUpDate",
  "remark",
]);

const ALIAS_BY_KEY: Record<string, string[]> = {
  bdmEmail: ["bdm email", "owner email", "sales email", "assignee email", "bdm work email"],
  contactPersonName: ["contact person name", "contact person", "contact name", "client name", "person name", "name"],
  companyName: ["company name", "company", "organization", "firm", "business name"],
  phone: ["number", "phone", "phone number", "mobile", "contact number", "tel"],
  email: ["email", "client email", "contact email", "mail"],
  city: ["city", "town"],
  state: ["state", "province", "region"],
  serviceInquired: ["service inquired", "service", "product", "scheme", "requirement"],
  ticketSize: ["ticket size", "ticket", "amount", "deal value", "budget", "value"],
  status: ["status", "funnel status", "lead status"],
  followUpDate: ["follow-up date", "follow up date", "followup date", "followupdate"],
  remark: ["remark", "remarks", "notes", "comment"],
};

const SAMPLE_VALUES_BY_KEY: Record<string, [string, string]> = {
  bdmEmail: ["bdm1@bharat-edge.com", "bdm2@bharat-edge.com"],
  contactPersonName: ["Rohan Mehta", "Priya Nair"],
  companyName: ["Apex Tech Ventures Pvt Ltd", "Sunrise Foods LLP"],
  phone: ["9876543210", "9811223344"],
  email: ["rohan@apextech.in", "priya@sunrisefoods.com"],
  city: ["Ahmedabad", "Jaipur"],
  state: ["Gujarat", "Rajasthan"],
  serviceInquired: ["Company Registration", "Trademark Registration"],
  ticketSize: ["25000", "120000"],
  status: ["Follow-Up", "Interested"],
  followUpDate: ["2026-12-08", "2026-12-10"],
  remark: ["Requested GST & incorporation quote", "High value retainer lead"],
};

interface PreviewResponse {
  success: boolean;
  summary: {
    totalRows: number;
    matchedRows: number;
    insertCount: number;
    updateCount: number;
    errorCount: number;
    groupedByBdm: Array<{
      bdmId: string;
      bdmName: string;
      bdmEmail: string;
      sheetExists: boolean;
      insertCount: number;
      updateCount: number;
    }>;
  };
  previewRows: Array<{
    rowIndex: number;
    companyName: string;
    contactPersonName: string;
    phone: string;
    serviceInquired: string;
    ticketSize: number;
    talkTimeMinutes: number;
    bdmEmail: string;
    matchedBdmName: string | null;
    sheetExists: boolean;
    action: "INSERT" | "UPDATE_CALL_STATS" | "ERROR";
    error?: string;
    rawRow: Record<string, unknown>;
  }>;
  errorRows: Array<{
    rowIndex: number;
    companyName: string;
    contactPersonName: string;
    phone: string;
    bdmEmail: string;
    error?: string;
  }>;
}

function autoMapColumns(
  activeCols: SerializedFunnelColumn[],
  detectedHeaders: string[]
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const col of activeCols) {
    const labelNorm = col.label.trim().toLowerCase();
    const keyNorm = col.key.trim().toLowerCase();
    const aliases = Array.from(
      new Set([labelNorm, keyNorm, ...(ALIAS_BY_KEY[col.key] || [])])
    );

    const exactMatch = detectedHeaders.find((h) =>
      aliases.includes(h.trim().toLowerCase())
    );
    if (exactMatch) {
      result[col.key] = exactMatch;
      continue;
    }

    const fuzzyMatch = detectedHeaders.find((h) => {
      const norm = h.trim().toLowerCase();
      return aliases.some((alias) => alias.length >= 3 && norm.includes(alias));
    });
    result[col.key] = fuzzyMatch || "";
  }
  return result;
}

export function FunnelImportWizardModal({
  open,
  onOpenChange,
  onImportSuccess,
  columns,
}: FunnelImportWizardModalProps) {
  const activeColumns = useMemo(
    () =>
      [...columns]
        .filter((col) => col.isVisible || col.key === "bdmEmail")
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [columns]
  );

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRecords, setRawRecords] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [autoCreateSheets, setAutoCreateSheets] = useState(true);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<PreviewResponse | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  // Sync mapping cleanly whenever activeColumns change in Manage Columns
  useEffect(() => {
    if (headers.length > 0) {
      setMapping((prev) => {
        const auto = autoMapColumns(activeColumns, headers);
        const next: Record<string, string> = {};
        for (const col of activeColumns) {
          next[col.key] =
            prev[col.key] && headers.includes(prev[col.key])
              ? prev[col.key]
              : auto[col.key] || "";
        }
        return next;
      });
    }
  }, [activeColumns, headers]);

  const resetWizard = () => {
    setStep(1);
    setFileName("");
    setHeaders([]);
    setRawRecords([]);
    setPreviewData(null);
    setMapping({});
  };

  const handleDownloadSampleTemplate = () => {
    const headerRow = activeColumns.map((col) => col.label);
    const sample1 = activeColumns.map((col) => {
      if (SAMPLE_VALUES_BY_KEY[col.key]) return SAMPLE_VALUES_BY_KEY[col.key][0];
      if (col.fieldType === "SELECT" && col.options?.length) return col.options[0];
      return "";
    });
    const sample2 = activeColumns.map((col) => {
      if (SAMPLE_VALUES_BY_KEY[col.key]) return SAMPLE_VALUES_BY_KEY[col.key][1];
      if (col.fieldType === "SELECT" && col.options?.length) return col.options[0];
      return "";
    });

    const ws = XLSX.utils.aoa_to_sheet([headerRow, sample1, sample2]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SalesFunnelTemplate");
    XLSX.writeFile(wb, "Sales_Funnel_Daily_Import_Template.xlsx");
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array" });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        toast.error("Uploaded workbook has no sheets.");
        return;
      }
      const ws = wb.Sheets[firstSheet];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
      if (rows.length === 0) {
        toast.error("Uploaded file has no data rows.");
        return;
      }

      const detectedHeaders = Object.keys(rows[0] || {});
      const autoMapped = autoMapColumns(activeColumns, detectedHeaders);

      setFileName(file.name);
      setHeaders(detectedHeaders);
      setRawRecords(rows);
      setMapping(autoMapped);
      setStep(2);
    } catch {
      toast.error("Failed to parse spreadsheet. Ensure valid CSV or XLSX format.");
    }
  };

  const mappedPayloadRows = useMemo(() => {
    return rawRecords.map((row) => {
      const payload: Record<string, unknown> = {};
      const customFields: Record<string, unknown> = {};

      for (const col of activeColumns) {
        const headerName = mapping[col.key];
        const rawVal = headerName ? row[headerName] : undefined;

        if (STANDARD_KEYS.has(col.key)) {
          payload[col.key] = rawVal ?? "";
        } else if (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== "") {
          customFields[col.key] = rawVal;
        }
      }

      payload.customFields = customFields;
      return payload;
    });
  }, [rawRecords, mapping, activeColumns]);

  const missingRequiredMappings = useMemo(
    () =>
      activeColumns.filter(
        (col) => (col.isRequired || col.key === "bdmEmail") && !mapping[col.key]
      ),
    [activeColumns, mapping]
  );

  const handleRunDryPreview = async () => {
    if (missingRequiredMappings.length > 0) {
      toast.error(
        `Please map required columns: ${missingRequiredMappings.map((m) => m.label).join(", ")}`
      );
      return;
    }

    setIsPreviewLoading(true);
    try {
      const res = await fetch("/api/crm/sales-funnel/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: mappedPayloadRows,
          autoCreateSheets,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to generate import preview.");
        return;
      }
      setPreviewData(data);
      setStep(3);
    } catch {
      toast.error("Network error while validating rows.");
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleDownloadErrorsCsv = () => {
    if (!previewData || previewData.errorRows.length === 0) return;
    const rows = previewData.errorRows.map((e) => ({
      Row: e.rowIndex,
      BdmEmail: e.bdmEmail,
      Company: e.companyName,
      ContactPerson: e.contactPersonName,
      Number: e.phone,
      Error: e.error || "Invalid row",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Sales_Funnel_Import_Errors.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExecuteImport = async () => {
    if (!previewData || previewData.summary.matchedRows === 0) {
      toast.error("No valid matched rows to import.");
      return;
    }

    setIsImporting(true);
    try {
      const res = await fetch("/api/crm/sales-funnel/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: mappedPayloadRows,
          autoCreateSheets,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to import Sales Funnel entries.");
        return;
      }

      toast.success(
        `Imported ${data.insertedCount} new leads, updated ${data.updatedCount} existing rows${data.highValueRoutedCount ? ` (${data.highValueRoutedCount} high-value tiered)` : ""
        }.`
      );
      resetWizard();
      onOpenChange(false);
      onImportSuccess();
    } catch {
      toast.error("Network error executing Sales Funnel import.");
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (!val) resetWizard();
        onOpenChange(val);
      }}
    >
      <DialogContent className="max-w-4xl bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/80 rounded-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            <FileSpreadsheet className="w-5 h-5 text-[#F0944D]" />
            Import Sales Funnel Sheet (Auto-Routed by BDM Email)
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
            Upload a multi-BDM CSV/XLSX sheet. Column mappings and required validations automatically sync with Manage Sales Funnel Columns.
          </DialogDescription>
        </DialogHeader>

        {/* Step Indicator */}
        <div className="flex items-center gap-2 text-xs font-semibold pb-3 border-b border-slate-200/70 dark:border-slate-800">
          {[
            { num: 1, label: "1. Upload Sheet" },
            { num: 2, label: "2. Map Columns" },
            { num: 3, label: "3. BDM Routing Preview" },
          ].map((s) => (
            <div
              key={s.num}
              className={`px-3 py-1 rounded-full border ${step === s.num
                ? "bg-[#F0944D] text-white border-[#F0944D]"
                : step > s.num
                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                    : "bg-slate-50 dark:bg-slate-800/60 text-slate-400 border-slate-200 dark:border-slate-700"
                }`}
            >
              {s.label}
            </div>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto py-3 space-y-4">
          {step === 1 && (
            <div className="space-y-4">
              <div className="p-8 rounded-2xl border-2 border-dashed border-[#ACCAD5] dark:border-slate-700 bg-[#EBF3F6]/40 dark:bg-slate-900/50 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[#F0944D]/15 text-[#F0944D] flex items-center justify-center mx-auto">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    Select Daily Sales Funnel Excel / CSV File
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Active columns: {activeColumns.map((c) => (c.isRequired ? `${c.label}*` : c.label)).join(", ")}
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F0944D] hover:bg-[#e08239] text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors">
                  <UploadCloud className="w-4 h-4" />
                  <span>Choose CSV / XLSX File</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                <div>
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Download Live Template ({activeColumns.length} columns)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Matches your current Manage Sales Funnel Columns layout &amp; custom fields.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadSampleTemplate}
                  className="text-xs gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Sample Template
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 text-xs">
                <div>
                  <span className="font-bold text-slate-800 dark:text-slate-100">{fileName}</span>
                  <span className="ml-2 text-slate-500">({rawRecords.length} rows detected)</span>
                </div>
                <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoCreateSheets}
                    onChange={(e) => setAutoCreateSheets(e.target.checked)}
                    className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D]"
                  />
                  Auto-create BDM tab if missing
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeColumns.map((col) => {
                  const isReq = col.isRequired || col.key === "bdmEmail";
                  const selectedHeader = mapping[col.key] || "";
                  return (
                    <div
                      key={col.key}
                      className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {col.label}
                          {col.key === "bdmEmail" ? " (Routing Key)" : ""}
                          {isReq && <span className="text-rose-500 ml-1">*</span>}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {!STANDARD_KEYS.has(col.key) && (
                            <Badge variant="outline" className="text-[9px] uppercase px-1 py-0">
                              Custom
                            </Badge>
                          )}
                          {selectedHeader && (
                            <Badge variant="outline" className="text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                              Mapped
                            </Badge>
                          )}
                        </div>
                      </div>
                      <select
                        value={selectedHeader}
                        onChange={(e) =>
                          setMapping((prev) => ({ ...prev, [col.key]: e.target.value }))
                        }
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100"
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

          {step === 3 && previewData && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#ACCAD5]/20 via-white to-[#F0944D]/10 dark:from-slate-800/70 dark:to-slate-900 border border-slate-200/80 dark:border-slate-700 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <Users className="w-4 h-4 text-[#F0944D]" />
                    <span>Auto-Routing Summary by BDM</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <Badge className="bg-emerald-600 text-white">
                      {previewData.summary.insertCount} New
                    </Badge>
                    <Badge className="bg-sky-600 text-white">
                      {previewData.summary.updateCount} Updated Stats
                    </Badge>
                    {previewData.summary.errorCount > 0 && (
                      <Badge className="bg-rose-600 text-white">
                        {previewData.summary.errorCount} Errors / Unmatched
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {previewData.summary.groupedByBdm.map((g) => (
                    <div
                      key={g.bdmId}
                      className="px-2.5 py-1.5 rounded-lg bg-white/90 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs flex items-center gap-1.5"
                    >
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {g.insertCount + g.updateCount} rows
                      </span>
                      <ArrowRight className="w-3 h-3 text-[#F0944D]" />
                      <span className="font-semibold text-[#C66318] dark:text-[#F0944D]">
                        {g.bdmName}
                      </span>
                      {!g.sheetExists && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                          Auto-Create Tab
                        </span>
                      )}
                    </div>
                  ))}
                  {previewData.summary.errorCount > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleDownloadErrorsCsv}
                      className="h-7 text-[11px] text-rose-600 border-rose-200 hover:bg-rose-50 gap-1"
                    >
                      <Download className="w-3 h-3" />
                      Download {previewData.summary.errorCount} Error Rows CSV
                    </Button>
                  )}
                </div>
              </div>

              <div className="border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden max-h-[300px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0 text-[11px] text-slate-500 uppercase">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">Prospect</th>
                      <th className="py-2 px-3">Service &amp; Ticket</th>
                      <th className="py-2 px-3">BDM Route</th>
                      <th className="py-2 px-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {previewData.previewRows.map((row) => (
                      <tr
                        key={row.rowIndex}
                        className={
                          row.action === "ERROR"
                            ? "bg-rose-50/60 dark:bg-rose-950/20"
                            : "bg-white dark:bg-transparent"
                        }
                      >
                        <td className="py-2 px-3 text-slate-400">{row.rowIndex}</td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            {row.companyName || row.contactPersonName || "—"}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {[row.contactPersonName, row.phone].filter(Boolean).join(" • ") || "—"}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="text-slate-700 dark:text-slate-200">
                            {row.serviceInquired || "—"}
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-600">
                            ₹{Number(row.ticketSize || 0).toLocaleString("en-IN")}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            {row.matchedBdmName || "Unmatched"}
                          </div>
                          <div className="text-[10px] text-slate-400">{row.bdmEmail}</div>
                        </td>
                        <td className="py-2 px-3">
                          {row.action === "ERROR" ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              {row.error}
                            </span>
                          ) : row.action === "UPDATE_CALL_STATS" ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600">
                              <RefreshCw className="w-3 h-3" /> Update / Dedupe
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Route New Lead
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
        </div>

        {/* Footer Actions */}
        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
          <div>
            {step > 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep(step === 3 ? 2 : 1)}
              >
                Back
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>

            {step === 2 && (
              <Button
                type="button"
                size="sm"
                disabled={isPreviewLoading}
                onClick={handleRunDryPreview}
                className="bg-[#F0944D] hover:bg-[#d87c35] text-white gap-1.5"
              >
                {isPreviewLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Validate &amp; Preview BDM Routing
              </Button>
            )}

            {step === 3 && (
              <Button
                type="button"
                size="sm"
                disabled={isImporting || !previewData || previewData.summary.matchedRows === 0}
                onClick={handleExecuteImport}
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              >
                {isImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Import {previewData?.summary.matchedRows || 0} Routed Rows
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
export default FunnelImportWizardModal;
