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
  ChevronDown,
  CopyX,
  CalendarClock,
} from "lucide-react";
import { toast } from "sonner";
import type { SerializedFunnelColumn } from "@/lib/actions/sales-funnel";
import { getFunnelStatusToneClass } from "@/lib/hrms/sales-funnel";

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
    duplicateCrmCount: number;
    duplicateFileCount: number;
    errorCount: number;
    extendedFollowUpCount: number;
    canAutoApproveExtended: boolean;
    groupedByBdm: Array<{
      bdmId: string;
      bdmName: string;
      bdmEmail: string;
      sheetExists: boolean;
      insertCount: number;
      updateCount: number;
      duplicateSkippedCount: number;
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
    status?: string;
    isExtendedFollowUp: boolean;
    action: "INSERT" | "DUPLICATE_IN_CRM" | "DUPLICATE_IN_FILE" | "ERROR";
    duplicateType?: "CRM" | "FILE";
    duplicateOwnerLabel?: string;
    duplicateExistingStatus?: string;
    error?: string;
    rawRow: Record<string, unknown>;
  }>;
  duplicateRows: Array<{
    rowIndex: number;
    phone: string;
    normalizedPhone: string;
    incomingBdmName: string;
    incomingBdmEmail: string;
    duplicateType: "CRM" | "FILE";
    alreadyExistsIn: string;
    existingStatus: string;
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
  const [importRequiredFields, setImportRequiredFields] = useState<Record<string, boolean>>({});
  const [autoCreateSheets, setAutoCreateSheets] = useState(true);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<PreviewResponse | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [showDuplicatesTable, setShowDuplicatesTable] = useState(true);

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
    setImportRequiredFields({});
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
      const initialRequired: Record<string, boolean> = {};
      for (const col of activeColumns) {
        initialRequired[col.key] = col.key === "bdmEmail" ? true : Boolean(col.isRequired);
      }

      setFileName(file.name);
      setHeaders(detectedHeaders);
      setRawRecords(rows);
      setMapping(autoMapped);
      setImportRequiredFields(initialRequired);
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
      activeColumns.filter((col) => {
        const isReq =
          col.key === "bdmEmail"
            ? true
            : (importRequiredFields[col.key] ?? col.isRequired);
        return isReq && !mapping[col.key];
      }),
    [activeColumns, mapping, importRequiredFields]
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
          requiredFields: importRequiredFields,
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
          fileName: fileName || "Sales_Funnel_Import.xlsx",
          rows: mappedPayloadRows,
          autoCreateSheets,
          requiredFields: importRequiredFields,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to import Sales Funnel entries.");
        return;
      }

      const dupSkipped =
        Number(data.duplicateCrmSkippedCount || 0) +
        Number(data.duplicateFileSkippedCount || 0);
      toast.success(
        `Imported ${data.insertedCount} new leads${
          dupSkipped > 0 ? `, skipped ${dupSkipped} duplicate phone(s)` : ""
        }${data.highValueRoutedCount ? ` (${data.highValueRoutedCount} high-value tiered)` : ""}.`
      );
      if (Number(data.extendedFollowUpPendingCount || 0) > 0) {
        toast.info(
          `${data.extendedFollowUpPendingCount} imported lead(s) have follow-up dates >14 days out and were sent to Sales HOD for verification.`
        );
      }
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

              <div className="px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/50 text-[11px] text-amber-800 dark:text-amber-300">
                Mandatory toggles here apply only to this import; post-import table rules in Manage Columns remain unchanged.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeColumns.map((col) => {
                  const isBdmRouting = col.key === "bdmEmail";
                  const isReq = isBdmRouting
                    ? true
                    : (importRequiredFields[col.key] ?? col.isRequired);
                  const selectedHeader = mapping[col.key] || "";
                  return (
                    <div
                      key={col.key}
                      className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {col.label}
                          {isBdmRouting ? " (Routing Key)" : ""}
                          {isReq && <span className="text-rose-500 ml-1">*</span>}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {!STANDARD_KEYS.has(col.key) && (
                            <Badge variant="outline" className="text-[9px] uppercase px-1 py-0">
                              Custom
                            </Badge>
                          )}
                          {isBdmRouting ? (
                            <span
                              title="BDM Email is locked as mandatory for routing"
                              className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold border bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 cursor-not-allowed opacity-90"
                            >
                              Mandatory *
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setImportRequiredFields((prev) => ({
                                  ...prev,
                                  [col.key]: !isReq,
                                }))
                              }
                              title={`Click to make ${col.label} ${isReq ? "Optional" : "Mandatory"} for this import`}
                              className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                                isReq
                                  ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800"
                                  : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                              }`}
                            >
                              {isReq ? "Mandatory *" : "Optional"}
                            </button>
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
              <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#ACCAD5]/20 via-white to-[#F0944D]/10 dark:from-slate-800/70 dark:to-slate-900 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <Users className="w-4 h-4 text-[#F0944D]" />
                    <span>Auto-Routing Summary by BDM</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge className="bg-emerald-600 text-white">
                      Ready to Import ({previewData.summary.insertCount})
                    </Badge>
                    {previewData.summary.duplicateCrmCount > 0 && (
                      <Badge className="bg-amber-600 text-white">
                        Skipped — Duplicate Phone in CRM ({previewData.summary.duplicateCrmCount})
                      </Badge>
                    )}
                    {previewData.summary.duplicateFileCount > 0 && (
                      <Badge className="bg-violet-600 text-white">
                        Skipped — Duplicate Phone in File ({previewData.summary.duplicateFileCount})
                      </Badge>
                    )}
                    {previewData.summary.errorCount > 0 && (
                      <Badge className="bg-rose-600 text-white">
                        Invalid Rows ({previewData.summary.errorCount})
                      </Badge>
                    )}
                  </div>
                </div>

                {previewData.summary.extendedFollowUpCount > 0 && (
                  <div className="px-3 py-2 rounded-lg bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-[11px] font-medium text-amber-800 dark:text-amber-200 flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      <strong>{previewData.summary.extendedFollowUpCount}</strong> row(s) have a Follow-Up Date more than 14 days away —{" "}
                      {previewData.summary.canAutoApproveExtended
                        ? "they will be auto-approved for Open Pool protection."
                        : "they will be routed as Pending HOD Approval and sent to Sales HOD for verification."}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {previewData.summary.groupedByBdm.map((g) => (
                    <div
                      key={g.bdmId}
                      className="px-2.5 py-1.5 rounded-lg bg-white/90 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs flex items-center gap-1.5"
                    >
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {g.insertCount} new
                      </span>
                      {g.duplicateSkippedCount > 0 && (
                        <span className="text-[10px] text-amber-600 dark:text-amber-400">
                          ({g.duplicateSkippedCount} dup skipped)
                        </span>
                      )}
                      <ArrowRight className="w-3 h-3 text-[#F0944D]" />
                      <span className="font-semibold text-[#C66318] dark:text-[#F0944D]">
                        {g.bdmName}
                      </span>
                      {!g.sheetExists && g.insertCount > 0 && (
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

              {previewData.duplicateRows && previewData.duplicateRows.length > 0 && (
                <div className="border border-amber-200/90 dark:border-amber-800/70 rounded-xl overflow-hidden bg-amber-50/40 dark:bg-amber-950/15">
                  <button
                    type="button"
                    onClick={() => setShowDuplicatesTable((v) => !v)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100/50 dark:hover:bg-amber-950/30 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <CopyX className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      Skipped Duplicate Phone Numbers ({previewData.duplicateRows.length})
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform ${
                        showDuplicatesTable ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {showDuplicatesTable && (
                    <div className="max-h-[180px] overflow-y-auto border-t border-amber-200/70 dark:border-amber-800/60">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-amber-100/60 dark:bg-amber-950/40 sticky top-0 text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                          <tr>
                            <th className="py-1.5 px-3">Row #</th>
                            <th className="py-1.5 px-3">Phone Number</th>
                            <th className="py-1.5 px-3">Incoming BDM</th>
                            <th className="py-1.5 px-3">Already Exists In</th>
                            <th className="py-1.5 px-3">Existing Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-amber-200/50 dark:divide-amber-900/40">
                          {previewData.duplicateRows.map((d) => (
                            <tr key={`${d.rowIndex}-${d.normalizedPhone}`}>
                              <td className="py-1.5 px-3 text-slate-500">#{d.rowIndex}</td>
                              <td className="py-1.5 px-3 font-mono font-semibold text-slate-800 dark:text-slate-100">
                                {d.phone}
                              </td>
                              <td className="py-1.5 px-3 text-slate-700 dark:text-slate-200">
                                {d.incomingBdmName}
                              </td>
                              <td className="py-1.5 px-3 font-medium text-amber-800 dark:text-amber-300">
                                {d.alreadyExistsIn}
                              </td>
                              <td className="py-1.5 px-3">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/80 dark:bg-slate-800 border border-amber-300/70 dark:border-amber-700 text-amber-900 dark:text-amber-200">
                                  {d.existingStatus}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              <div className="border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden max-h-[260px] overflow-y-auto">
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
                            : row.action === "DUPLICATE_IN_CRM" || row.action === "DUPLICATE_IN_FILE"
                              ? "bg-amber-50/50 dark:bg-amber-950/15"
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
                          ) : row.action === "DUPLICATE_IN_CRM" ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                              <CopyX className="w-3.5 h-3.5 shrink-0" />
                              Skipped: In {row.duplicateOwnerLabel} ({row.duplicateExistingStatus})
                            </span>
                          ) : row.action === "DUPLICATE_IN_FILE" ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                              Duplicate in File (Skipped)
                            </span>
                          ) : (
                            <div className="flex flex-col gap-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Route New Lead
                                </span>
                                {row.status && (
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${getFunnelStatusToneClass(
                                      row.status,
                                      "pill"
                                    )}`}
                                  >
                                    {row.status}
                                  </span>
                                )}
                              </div>
                              {row.isExtendedFollowUp && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                  <CalendarClock className="w-3 h-3" /> &gt;14d Follow-Up
                                </span>
                              )}
                            </div>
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
