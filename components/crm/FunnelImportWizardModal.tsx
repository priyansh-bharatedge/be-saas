"use client";

import { useState, useMemo } from "react";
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
  columns?: SerializedFunnelColumn[];
}

type SystemFieldKey =
  | "companyName"
  | "contactPersonName"
  | "phone"
  | "email"
  | "city"
  | "state"
  | "cityState"
  | "serviceInquired"
  | "ticketSize"
  | "firstStatus"
  | "talkTime"
  | "status"
  | "followUpDate"
  | "remark"
  | "bdmEmail";

const CORE_MAPPED_KEYS = new Set([
  "bdmEmail",
  "contactPersonName",
  "companyName",
  "phone",
  "email",
  "city",
  "state",
  "cityState",
  "serviceInquired",
  "ticketSize",
  "firstStatus",
  "talkTime",
  "status",
  "followUpDate",
  "remark",
]);

const SYSTEM_FIELDS: Array<{
  key: SystemFieldKey;
  label: string;
  required: boolean;
  aliases: string[];
}> = [
  {
    key: "bdmEmail",
    label: "BDM Email (Routing Key)",
    required: true,
    aliases: ["bdm email", "owner email", "sales email", "assignee email", "bdm work email"],
  },
  {
    key: "contactPersonName",
    label: "Name (Contact Person)",
    required: true,
    aliases: ["contact person name", "contact person", "contact name", "client name", "person name", "name"],
  },
  {
    key: "companyName",
    label: "Company Name",
    required: true,
    aliases: ["company name", "company", "organization", "firm", "business name"],
  },
  {
    key: "phone",
    label: "Number (Phone)",
    required: true,
    aliases: ["number", "phone", "phone number", "mobile", "contact number", "tel"],
  },
  {
    key: "email",
    label: "Email",
    required: false,
    aliases: ["email", "client email", "contact email", "mail"],
  },
  {
    key: "city",
    label: "City",
    required: false,
    aliases: ["city", "town"],
  },
  {
    key: "state",
    label: "State",
    required: false,
    aliases: ["state", "province", "region"],
  },
  {
    key: "cityState",
    label: "City / State (Combined Fallback)",
    required: false,
    aliases: ["city / state", "city/state", "city state", "location"],
  },
  {
    key: "serviceInquired",
    label: "Service Inquired",
    required: true,
    aliases: ["service inquired", "service", "product", "scheme", "requirement"],
  },
  {
    key: "ticketSize",
    label: "Ticket Size (₹)",
    required: false,
    aliases: ["ticket size", "ticket", "amount", "deal value", "budget", "value"],
  },
  {
    key: "firstStatus",
    label: "First Status",
    required: false,
    aliases: ["first status", "initial status", "call status", "dialer status"],
  },
  {
    key: "talkTime",
    label: "TT (Talk Time)",
    required: false,
    aliases: ["tt", "talk time", "talktime", "duration", "call duration", "talk time (mins)"],
  },
  {
    key: "status",
    label: "Funnel Status",
    required: false,
    aliases: ["status", "funnel status", "lead status"],
  },
  {
    key: "followUpDate",
    label: "Follow-Up Date",
    required: false,
    aliases: ["follow-up date", "follow up date", "followup date", "followupdate"],
  },
  {
    key: "remark",
    label: "Remark",
    required: false,
    aliases: ["remark", "remarks", "notes", "comment"],
  },
];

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

const EMPTY_MAPPING: Record<SystemFieldKey, string> = {
  companyName: "",
  contactPersonName: "",
  phone: "",
  email: "",
  city: "",
  state: "",
  cityState: "",
  serviceInquired: "",
  ticketSize: "",
  firstStatus: "",
  talkTime: "",
  status: "",
  followUpDate: "",
  remark: "",
  bdmEmail: "",
};

export function FunnelImportWizardModal({
  open,
  onOpenChange,
  onImportSuccess,
  columns = [],
}: FunnelImportWizardModalProps) {
  const customColumns = useMemo(
    () => columns.filter((col) => !CORE_MAPPED_KEYS.has(col.key)),
    [columns]
  );

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRecords, setRawRecords] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<SystemFieldKey, string>>({
    ...EMPTY_MAPPING,
  });
  const [customMapping, setCustomMapping] = useState<Record<string, string>>({});
  const [autoCreateSheets, setAutoCreateSheets] = useState(true);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<PreviewResponse | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const resetWizard = () => {
    setStep(1);
    setFileName("");
    setHeaders([]);
    setRawRecords([]);
    setPreviewData(null);
    setMapping({ ...EMPTY_MAPPING });
    setCustomMapping({});
  };

  const handleDownloadSampleTemplate = () => {
    const customHeaders = customColumns.map((c) => c.label);
    const csvRows = [
      [
        "BDM Email",
        "Name",
        "Company Name",
        "Number",
        "Email",
        "City",
        "State",
        "Service Inquired",
        "Ticket Size",
        "First Status",
        "TT",
        "Status",
        "Follow-Up Date",
        "Remark",
        ...customHeaders,
      ],
      [
        "bdm1@bharat-edge.com",
        "Rohan Mehta",
        "Apex Tech Ventures Pvt Ltd",
        "9876543210",
        "rohan@apextech.in",
        "Ahmedabad",
        "Gujarat",
        "Company Registration",
        "25000",
        "Connected - Interested",
        "00:12:45",
        "Follow-Up",
        "2026-12-08",
        "Requested GST & incorporation quote",
        ...customColumns.map(() => ""),
      ],
      [
        "bdm2@bharat-edge.com",
        "Priya Nair",
        "Sunrise Foods LLP",
        "9811223344",
        "priya@sunrisefoods.com",
        "Jaipur",
        "Rajasthan",
        "Trademark Registration",
        "120000",
        "Asked Proposal",
        "18:30",
        "Interested",
        "2026-12-10",
        "High value retainer lead",
        ...customColumns.map(() => ""),
      ],
    ];
    const ws = XLSX.utils.aoa_to_sheet(csvRows);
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
      const autoMapped: Record<SystemFieldKey, string> = { ...EMPTY_MAPPING };

      for (const field of SYSTEM_FIELDS) {
        const exactMatch = detectedHeaders.find((h) => {
          const norm = h.trim().toLowerCase();
          return field.aliases.includes(norm);
        });
        if (exactMatch) {
          autoMapped[field.key] = exactMatch;
        } else {
          const fuzzyMatch = detectedHeaders.find((h) => {
            const norm = h.trim().toLowerCase();
            return field.aliases.some((alias) => norm.includes(alias));
          });
          if (fuzzyMatch) autoMapped[field.key] = fuzzyMatch;
        }
      }

      const autoCustomMap: Record<string, string> = {};
      for (const col of customColumns) {
        const labelLower = col.label.trim().toLowerCase();
        const keyLower = col.key.trim().toLowerCase();
        const matchedHeader = detectedHeaders.find((h) => {
          const norm = h.trim().toLowerCase();
          return norm === labelLower || norm === keyLower;
        });
        if (matchedHeader) {
          autoCustomMap[col.key] = matchedHeader;
        }
      }

      setFileName(file.name);
      setHeaders(detectedHeaders);
      setRawRecords(rows);
      setMapping(autoMapped);
      setCustomMapping(autoCustomMap);
      setStep(2);
    } catch {
      toast.error("Failed to parse spreadsheet. Ensure valid CSV or XLSX format.");
    }
  };

  const mappedPayloadRows = useMemo(() => {
    return rawRecords.map((row) => {
      const customFields: Record<string, unknown> = {};
      for (const col of customColumns) {
        const headerName = customMapping[col.key];
        if (headerName) {
          const val = row[headerName];
          if (val !== undefined && val !== null && String(val).trim() !== "") {
            customFields[col.key] = val;
          }
        }
      }

      return {
        companyName: mapping.companyName ? String(row[mapping.companyName] ?? "") : "",
        contactPersonName: mapping.contactPersonName
          ? String(row[mapping.contactPersonName] ?? "")
          : "",
        phone: mapping.phone ? String(row[mapping.phone] ?? "") : "",
        email: mapping.email ? String(row[mapping.email] ?? "") : "",
        city: mapping.city ? String(row[mapping.city] ?? "") : "",
        state: mapping.state ? String(row[mapping.state] ?? "") : "",
        cityState: mapping.cityState ? String(row[mapping.cityState] ?? "") : "",
        serviceInquired: mapping.serviceInquired
          ? String(row[mapping.serviceInquired] ?? "")
          : "",
        ticketSize: mapping.ticketSize ? row[mapping.ticketSize] : 0,
        firstStatus: mapping.firstStatus ? String(row[mapping.firstStatus] ?? "") : "",
        talkTime: mapping.talkTime ? row[mapping.talkTime] : 0,
        status: mapping.status ? String(row[mapping.status] ?? "") : "",
        followUpDate: mapping.followUpDate ? String(row[mapping.followUpDate] ?? "") : "",
        remark: mapping.remark ? String(row[mapping.remark] ?? "") : "",
        bdmEmail: mapping.bdmEmail ? String(row[mapping.bdmEmail] ?? "") : "",
        customFields,
      };
    });
  }, [rawRecords, mapping, customColumns, customMapping]);

  const missingRequiredMappings = SYSTEM_FIELDS.filter(
    (f) => f.required && !mapping[f.key]
  );

  const handleRunDryPreview = async () => {
    if (missingRequiredMappings.length > 0) {
      toast.error(
        `Please map required fields: ${missingRequiredMappings.map((m) => m.label).join(", ")}`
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
      CompanyName: e.companyName,
      ContactPerson: e.contactPersonName,
      Number: e.phone,
      BdmEmail: e.bdmEmail,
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
        `Imported ${data.insertedCount} new leads, updated ${data.updatedCount} existing rows${
          data.highValueRoutedCount ? ` (${data.highValueRoutedCount} high-value tiered)` : ""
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
            Upload a daily multi-BDM CSV/XLSX sheet. Rows automatically route into each BDM&apos;s sheet tab via their work email with safe same-day deduplication.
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
              className={`px-3 py-1 rounded-full border ${
                step === s.num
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
                    Includes Company Name, Contact Person Name, Number, Email, City / State, Service Inquired, Ticket Size, First Status, TT, and BDM Email.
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
                    Need the standard multi-BDM upload format?
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Download the ready-to-use Excel template with sample HH:MM:SS Talk Time &amp; BDM Email routing.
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

              {customColumns.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Dynamic Custom Columns
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {customColumns.map((col) => (
                      <div
                        key={col.key}
                        className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {col.label}
                          </span>
                          {customMapping[col.key] && (
                            <Badge variant="outline" className="text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                              Mapped
                            </Badge>
                          )}
                        </div>
                        <select
                          value={customMapping[col.key] || ""}
                          onChange={(e) =>
                            setCustomMapping((prev) => ({
                              ...prev,
                              [col.key]: e.target.value,
                            }))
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
                    ))}
                  </div>
                </div>
              )}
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
                {SYSTEM_FIELDS.map((field) => (
                  <div
                    key={field.key}
                    className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {field.label}
                        {field.required && <span className="text-rose-500 ml-1">*</span>}
                      </span>
                      {mapping[field.key] && (
                        <Badge variant="outline" className="text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                          Mapped
                        </Badge>
                      )}
                    </div>
                    <select
                      value={mapping[field.key]}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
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
                ))}
              </div>

              {customColumns.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Dynamic Custom Columns
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {customColumns.map((col) => (
                      <div
                        key={col.key}
                        className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {col.label}
                          </span>
                          {customMapping[col.key] && (
                            <Badge variant="outline" className="text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                              Mapped
                            </Badge>
                          )}
                        </div>
                        <select
                          value={customMapping[col.key] || ""}
                          onChange={(e) =>
                            setCustomMapping((prev) => ({
                              ...prev,
                              [col.key]: e.target.value,
                            }))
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
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 3 && previewData && (
            <div className="space-y-4">
              {/* Grouped BDM Summary */}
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

              {/* Row-level Preview Table */}
              <div className="border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden max-h-[300px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0 text-[11px] text-slate-500 uppercase">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">Company &amp; Contact</th>
                      <th className="py-2 px-3">Service &amp; Ticket</th>
                      <th className="py-2 px-3">TT</th>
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
                            {row.companyName || "—"}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {row.contactPersonName} • {row.phone}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="text-slate-700 dark:text-slate-200">
                            {row.serviceInquired}
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-600">
                            ₹{Number(row.ticketSize || 0).toLocaleString("en-IN")}
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px]">
                          {row.talkTimeMinutes}m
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
                              <RefreshCw className="w-3 h-3" /> Update TT/Status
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

              {customColumns.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Dynamic Custom Columns
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {customColumns.map((col) => (
                      <div
                        key={col.key}
                        className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {col.label}
                          </span>
                          {customMapping[col.key] && (
                            <Badge variant="outline" className="text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                              Mapped
                            </Badge>
                          )}
                        </div>
                        <select
                          value={customMapping[col.key] || ""}
                          onChange={(e) =>
                            setCustomMapping((prev) => ({
                              ...prev,
                              [col.key]: e.target.value,
                            }))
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
                    ))}
                  </div>
                </div>
              )}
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
