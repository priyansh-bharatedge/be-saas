"use client";

import { useMemo, useRef, useState, ChangeEvent } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  Loader2,
  ShieldAlert,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import {
  autoMapImportHeaders,
  DEAL_IMPORT_FIELDS,
  ImportFieldDef,
  OPERATION_IMPORT_FIELDS,
  RelationalImportMode,
  SUBFORM_IMPORT_FIELDS,
} from "@/lib/crm/import-fields";

interface RelationalCrmImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: RelationalImportMode;
  onSuccess?: () => void;
  onProceedToSubform?: () => void;
}

type WizardStep = 1 | 2 | 3 | 4;

const MODE_META: Record<
  RelationalImportMode,
  {
    stepTag: string;
    title: string;
    subtitle: string;
    preferredSheets: string[];
    templateFilename: string;
    templateSheetName: string;
    fields: ImportFieldDef[];
    previewEndpoint: string;
    executeEndpoint: string;
  }
> = {
  deals: {
    stepTag: "STEP 1 • PARENT DEALS",
    title: "Import Main Parent Deals",
    subtitle:
      "Upload Excel/CSV of Parent Deals, map columns dynamically, validate IST dates & BDMs, and generate collision-proof Deal Numbers.",
    preferredSheets: ["1_parent_deals", "main_deals", "deals"],
    templateFilename: "Main_Deals_Sample_Template.xlsx",
    templateSheetName: "Main_Deals",
    fields: DEAL_IMPORT_FIELDS,
    previewEndpoint: "/api/crm/deals/import/preview",
    executeEndpoint: "/api/crm/deals/import/execute",
  },
  subform: {
    stepTag: "STEP 2 • DEAL SERVICES SUBFORM",
    title: "Import Deal Services Subform",
    subtitle:
      "Link service deliverables strictly to existing Parent Deals (zero orphans), deduplicate line items, and optionally sync Parent Deal totals.",
    preferredSheets: ["2_deal_services_subform", "deal_services_subform", "services_subform"],
    templateFilename: "Deal_Services_Subform_Template.xlsx",
    templateSheetName: "Deal_Services_Subform",
    fields: SUBFORM_IMPORT_FIELDS,
    previewEndpoint: "/api/crm/deals/subform/import/preview",
    executeEndpoint: "/api/crm/deals/subform/import/execute",
  },
  operations: {
    stepTag: "STEP 3 • CHILD INTERNAL OPERATIONS",
    title: "Import Internal Operations",
    subtitle:
      "Import per-service fulfillment tasks linked to Parent Deals, sync TL/TM/workflow staff RBAC, and populate Quality handover statuses.",
    preferredSheets: ["3_internal_operations", "internal_operations", "operations"],
    templateFilename: "Internal_Operations_Template.xlsx",
    templateSheetName: "Internal_Operations",
    fields: OPERATION_IMPORT_FIELDS,
    previewEndpoint: "/api/crm/operations/import/preview",
    executeEndpoint: "/api/crm/operations/import/execute",
  },
};

const formatInr = (n?: number | null) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function RelationalCrmImportModal({
  open,
  onOpenChange,
  mode,
  onSuccess,
  onProceedToSubform,
}: RelationalCrmImportModalProps) {
  const meta = MODE_META[mode];
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<WizardStep>(1);
  const [fileName, setFileName] = useState("");
  const [availableSheets, setAvailableSheets] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});

  // Options
  const [duplicateMode, setDuplicateMode] = useState<"skip" | "update">("skip");
  const [enableCompanyDateFallback, setEnableCompanyDateFallback] = useState(true);
  const [recalculateDealTotals, setRecalculateDealTotals] = useState(true);

  // Preview & Execution
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<any>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [executeResult, setExecuteResult] = useState<any>(null);

  const resetState = () => {
    setStep(1);
    setFileName("");
    setAvailableSheets([]);
    setSelectedSheet("");
    setWorkbook(null);
    setHeaders([]);
    setRows([]);
    setMapping({});
    setDuplicateMode("skip");
    setEnableCompanyDateFallback(true);
    setRecalculateDealTotals(true);
    setPreviewData(null);
    setExecuteResult(null);
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetState();
    }
    onOpenChange(nextOpen);
  };

  const loadSheetData = (wb: XLSX.WorkBook, sheetName: string) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const rawJson = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: "" });
    const trimmedRows = rawJson.map((r) => {
      const next: Record<string, any> = {};
      for (const [k, v] of Object.entries(r)) {
        next[k.trim()] = v;
      }
      return next;
    });
    const headerMatrix = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: "" });
    const rawHeaderRow = Array.isArray(headerMatrix[0]) ? headerMatrix[0] : [];
    const parsedHeaders = rawHeaderRow
      .map((h) => String(h ?? "").trim())
      .filter((h, idx, arr) => h && arr.indexOf(h) === idx);
    const effectiveHeaders =
      parsedHeaders.length > 0
        ? parsedHeaders
        : trimmedRows.length > 0
        ? Object.keys(trimmedRows[0])
        : [];

    setSelectedSheet(sheetName);
    setHeaders(effectiveHeaders);
    setRows(trimmedRows);
    setMapping(autoMapImportHeaders(effectiveHeaders, meta.fields));
    setPreviewData(null);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: false });
      if (!wb.SheetNames.length) {
        toast.error("The uploaded workbook contains no sheets.");
        return;
      }
      setWorkbook(wb);
      setFileName(file.name);
      setAvailableSheets(wb.SheetNames);

      const lowerPreferred = meta.preferredSheets;
      const autoSheet =
        wb.SheetNames.find((s) =>
          lowerPreferred.some((p) => s.trim().toLowerCase() === p || s.trim().toLowerCase().includes(p))
        ) || wb.SheetNames[0];

      loadSheetData(wb, autoSheet);
      toast.success(`Loaded ${file.name} (${autoSheet})`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to parse workbook.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDownloadTemplate = () => {
    const templateHeaders = meta.fields.map((f) => f.label);
    const sampleRow: Record<string, any> = {};
    for (const f of meta.fields) {
      sampleRow[f.label] = f.sampleValue ?? "";
    }
    const ws = XLSX.utils.json_to_sheet([sampleRow], { header: templateHeaders });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, meta.templateSheetName);
    XLSX.writeFile(wb, meta.templateFilename);
  };

  const handleDownloadDealMappings = () => {
    const mappings = executeResult?.importedMappings || [];
    if (!mappings.length) return;
    const exportRows = mappings.map((m: any) => ({
      "Deal ID": m.dealId,
      "Deal Number": m.dealNumber,
      "External Deal Ref": m.externalRefId || "",
      "Import Deal Ref": m.importRefCode || "",
      "Company Name": m.companyName,
      "Booking Date": m.bookingDate,
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Imported_Deals_Mapping");
    XLSX.writeFile(wb, `Imported_Deals_Mapping_${new Date().toISOString().split("T")[0]}.xlsx`);
  };

  const missingRequiredFields = useMemo(() => {
    const mappedKeys = new Set(Object.values(mapping));
    return meta.fields.filter((f) => f.required && !mappedKeys.has(f.key));
  }, [mapping, meta.fields]);

  const runPreview = async () => {
    if (rows.length === 0) {
      toast.error("Uploaded sheet has 0 data rows.");
      return;
    }
    if (missingRequiredFields.length > 0) {
      toast.error(
        `Map required field(s): ${missingRequiredFields.map((f) => f.label).join(", ")}`
      );
      return;
    }

    setIsPreviewLoading(true);
    try {
      const res = await fetch(meta.previewEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows,
          mapping,
          duplicateMode,
          enableCompanyDateFallback,
          recalculateDealTotals,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to generate import preview.");
        return;
      }
      setPreviewData(json.preview);
      setStep(3);
    } catch (err: any) {
      toast.error(err?.message || "Network error during validation preview.");
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const runExecute = async () => {
    setIsExecuting(true);
    try {
      const res = await fetch(meta.executeEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows,
          mapping,
          duplicateMode,
          enableCompanyDateFallback,
          recalculateDealTotals,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Import execution failed.");
        return;
      }
      setExecuteResult(json.result);
      setStep(4);
      if (mode === "deals") {
        const totalDeals = (json.result?.createdCount || 0) + (json.result?.updatedCount || 0);
        const newCompanies = json.result?.newCompaniesCount || 0;
        const newClients = json.result?.newClientsCount || 0;
        toast.success(
          `Imported ${totalDeals} Deals • Created ${newCompanies} New Companies & ${newClients} New Clients`
        );
      } else {
        toast.success("Import completed cleanly!");
      }
      onSuccess?.();
    } catch (err: any) {
      toast.error(err?.message || "Import execution failed.");
    } finally {
      setIsExecuting(false);
    }
  };

  const actionableCount =
    mode === "deals"
      ? (previewData?.readyToCreate || 0) + (previewData?.existingToUpdate || 0)
      : (previewData?.rowsReadyToCreate || 0) + (previewData?.rowsToUpdate || 0);

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-5xl max-h-[92vh] flex flex-col bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/90 dark:border-slate-800 shadow-2xl rounded-2xl p-0 overflow-hidden">
        {/* Header */}
        <DialogHeader className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-[#ACCAD5]/20 via-white to-[#F0944D]/15 dark:from-slate-900 dark:to-slate-900 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <Badge
                variant="outline"
                className="text-[10px] font-bold tracking-wider bg-white/80 text-slate-800 border-slate-300 mb-1"
              >
                {meta.stepTag}
              </Badge>
              <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-[#F0944D]" />
                {meta.title}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                {meta.subtitle}
              </DialogDescription>
            </div>

            {/* Step Indicator */}
            <div className="flex items-center gap-1.5 text-[11px] font-semibold">
              {[
                { num: 1, label: "1. Upload" },
                { num: 2, label: "2. Map" },
                { num: 3, label: "3. Preview" },
              ].map((s) => (
                <span
                  key={s.num}
                  className={`px-2.5 py-1 rounded-lg border ${
                    step === s.num
                      ? "bg-slate-900 text-white border-slate-900"
                      : step > s.num
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-white/80 text-slate-400 border-slate-200"
                  }`}
                >
                  {s.label}
                </span>
              ))}
            </div>
          </div>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs">
          {/* STEP 1: UPLOAD FILE */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/80">
                <div>
                  <p className="font-bold text-slate-800">Download Ready Sample Template</p>
                  <p className="text-[11px] text-slate-500">
                    Or upload any Zoho / BharatEdge Excel workbook directly — column auto-mapper detects matching headers.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleDownloadTemplate}
                  className="h-8 text-xs font-semibold gap-1.5 bg-white shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-[#F0944D]" />
                  Download {mode === "deals" ? "Main Deals" : mode === "subform" ? "Services Subform" : "Internal Operations"} Template (.xlsx)
                </Button>
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 hover:border-[#F0944D] rounded-2xl p-10 text-center bg-slate-50/50 hover:bg-orange-50/20 transition-all cursor-pointer space-y-2"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-[#ACCAD5]/40 to-[#F0944D]/30 mx-auto flex items-center justify-center">
                  <UploadCloud className="h-6 w-6 text-[#F0944D]" />
                </div>
                <p className="text-sm font-bold text-slate-800">
                  {fileName ? `Loaded: ${fileName}` : "Click to Upload Excel (.xlsx / .xls) or CSV"}
                </p>
                <p className="text-[11px] text-slate-500">
                  IST (Asia/Kolkata) calendar parsing • Zero DB writes until Step 3 Commit
                </p>
              </div>

              {workbook && availableSheets.length > 0 && (
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="font-bold text-slate-800">Workbook Sheet Selection</p>
                      <p className="text-[11px] text-slate-500">
                        Detected {availableSheets.length} sheet(s). Currently loaded:{" "}
                        <strong>{selectedSheet}</strong> ({rows.length} rows, {headers.length} columns)
                      </p>
                    </div>
                    <select
                      value={selectedSheet}
                      onChange={(e) => loadSheetData(workbook, e.target.value)}
                      className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
                    >
                      {availableSheets.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: DYNAMIC COLUMN MAPPING */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Duplicate Handling Mode
                  </label>
                  <select
                    value={duplicateMode}
                    onChange={(e) => setDuplicateMode(e.target.value as "skip" | "update")}
                    className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium"
                  >
                    <option value="skip">Skip Existing Records (Default — Safe Re-Import)</option>
                    <option value="update">Update Existing Matched Records (Upsert)</option>
                  </select>
                </div>

                <div className="flex flex-col justify-center gap-2 pt-1">
                  {mode !== "deals" && (
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enableCompanyDateFallback}
                        onChange={(e) => setEnableCompanyDateFallback(e.target.checked)}
                        className="rounded border-slate-300 text-[#F0944D]"
                      />
                      <span>Fallback match Parent Deal by unique (Company Name + Booking Date)</span>
                    </label>
                  )}
                  {mode === "subform" && (
                    <label className="flex items-center gap-2 text-xs font-semibold text-emerald-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={recalculateDealTotals}
                        onChange={(e) => setRecalculateDealTotals(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600"
                      />
                      <span>Recalculate &amp; Verify Parent Deal Totals from Subform Rows</span>
                    </label>
                  )}
                </div>
              </div>

              {missingRequiredFields.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    Required field(s) not yet mapped:{" "}
                    <strong>{missingRequiredFields.map((f) => f.label).join(", ")}</strong>
                  </span>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="py-2.5 px-3">Uploaded Column Header</th>
                      <th className="py-2.5 px-3">Sample Value (Row 1)</th>
                      <th className="py-2.5 px-3">Target System Field</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {headers.map((header) => (
                      <tr key={header} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-semibold text-slate-800">{header}</td>
                        <td className="py-2 px-3 text-slate-500 truncate max-w-[220px]">
                          {String(rows[0]?.[header] ?? "—")}
                        </td>
                        <td className="py-2 px-3">
                          <select
                            value={mapping[header] || "__SKIP__"}
                            onChange={(e) =>
                              setMapping((prev) => ({ ...prev, [header]: e.target.value }))
                            }
                            className={`w-full h-8 rounded-lg border px-2 text-xs ${
                              mapping[header] && mapping[header] !== "__SKIP__"
                                ? "border-[#588594] bg-sky-50/40 font-semibold text-slate-900"
                                : "border-slate-200 bg-white text-slate-500"
                            }`}
                          >
                            <option value="__SKIP__">-- Skip Column --</option>
                            {meta.fields.map((f) => (
                              <option key={f.key} value={f.key}>
                                {f.label} {f.required ? "*" : ""}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* STEP 3: VALIDATION PREVIEW */}
          {step === 3 && previewData && (
            <div className="space-y-4">
              {/* Summary Badges */}
              {mode === "deals" && (
                <>
                  <div className="p-2.5 rounded-xl bg-sky-50/80 border border-sky-200 text-sky-900 flex items-center gap-2 text-[11px] font-medium">
                    <AlertCircle className="h-4 w-4 text-sky-600 shrink-0" />
                    <span>
                      Created Date (<code className="font-mono font-semibold">createdAt</code>) will be synced to{" "}
                      <strong>Booking Date</strong> (<code className="font-mono font-semibold">bookingDate</code> in IST) on import.
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/60">
                      <p className="text-[10px] font-bold uppercase text-emerald-700">Ready to Create</p>
                      <p className="text-xl font-extrabold text-emerald-900">{previewData.readyToCreate}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/60">
                      <p className="text-[10px] font-bold uppercase text-amber-700">Existing (Skip / Update)</p>
                      <p className="text-xl font-extrabold text-amber-900">
                        {duplicateMode === "update" ? previewData.existingToUpdate : previewData.existingToSkip}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/60">
                      <p className="text-[10px] font-bold uppercase text-rose-700">Invalid Rows</p>
                      <p className="text-xl font-extrabold text-rose-900">{previewData.invalidCount}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Unmapped BDMs</p>
                      <p className="text-xl font-extrabold text-slate-900">{previewData.unmappedBdmCount}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Ambiguous BDMs</p>
                      <p className="text-xl font-extrabold text-slate-900">{previewData.ambiguousBdmCount}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/80">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400">Sheet Total Value</span>
                      <p className="font-extrabold text-slate-900">{formatInr(previewData.allValidTotals?.totalValue)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400">Without GST</span>
                      <p className="font-bold text-slate-700">{formatInr(previewData.allValidTotals?.amountWithoutGst)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400">GST</span>
                      <p className="font-bold text-slate-700">{formatInr(previewData.allValidTotals?.gstAmount)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-emerald-600">Received</span>
                      <p className="font-extrabold text-emerald-700">{formatInr(previewData.allValidTotals?.receivedAmount)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-amber-600">Pending</span>
                      <p className="font-extrabold text-amber-700">{formatInr(previewData.allValidTotals?.pendingAmount)}</p>
                    </div>
                  </div>
                </>
              )}

              {mode === "subform" && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/60">
                      <p className="text-[10px] font-bold uppercase text-sky-700">Matched Parent Deals</p>
                      <p className="text-xl font-extrabold text-sky-900">{previewData.matchedParentDealsCount}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/60">
                      <p className="text-[10px] font-bold uppercase text-emerald-700">Rows Ready</p>
                      <p className="text-xl font-extrabold text-emerald-900">
                        {previewData.rowsReadyToCreate + previewData.rowsToUpdate}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/60">
                      <p className="text-[10px] font-bold uppercase text-rose-700">Blocked Orphans</p>
                      <p className="text-xl font-extrabold text-rose-900">{previewData.orphanBlockedCount}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/60">
                      <p className="text-[10px] font-bold uppercase text-amber-700">Duplicates</p>
                      <p className="text-xl font-extrabold text-amber-900">{previewData.duplicateCount}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Invalid Rows</p>
                      <p className="text-xl font-extrabold text-slate-900">{previewData.invalidCount}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/80">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400">Subform Agreement Total</span>
                      <p className="font-extrabold text-slate-900">{formatInr(previewData.allValidTotals?.agreementAmount)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400">Without GST</span>
                      <p className="font-bold text-slate-700">{formatInr(previewData.allValidTotals?.withoutGst)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400">GST</span>
                      <p className="font-bold text-slate-700">{formatInr(previewData.allValidTotals?.gstAmount)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-emerald-600">Received</span>
                      <p className="font-extrabold text-emerald-700">{formatInr(previewData.allValidTotals?.receivedAmount)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-amber-600">Pending</span>
                      <p className="font-extrabold text-amber-700">{formatInr(previewData.allValidTotals?.pendingAmount)}</p>
                    </div>
                  </div>
                </>
              )}

              {mode === "operations" && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/60">
                    <p className="text-[10px] font-bold uppercase text-sky-700">Matched Parent Deals</p>
                    <p className="text-xl font-extrabold text-sky-900">{previewData.matchedParentDealsCount}</p>
                  </div>
                  <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/60">
                    <p className="text-[10px] font-bold uppercase text-emerald-700">Ops Ready</p>
                    <p className="text-xl font-extrabold text-emerald-900">
                      {previewData.rowsReadyToCreate + previewData.rowsToUpdate}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-purple-200 bg-purple-50/60">
                    <p className="text-[10px] font-bold uppercase text-purple-700">Sent To Quality</p>
                    <p className="text-xl font-extrabold text-purple-900">{previewData.sentToQualityCount}</p>
                  </div>
                  <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/60">
                    <p className="text-[10px] font-bold uppercase text-rose-700">Blocked Orphans</p>
                    <p className="text-xl font-extrabold text-rose-900">{previewData.orphanBlockedCount}</p>
                  </div>
                  <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/60">
                    <p className="text-[10px] font-bold uppercase text-amber-700">Duplicates / Unmapped</p>
                    <p className="text-xl font-extrabold text-amber-900">
                      {previewData.duplicateCount} / {previewData.unmappedStaffCount}
                    </p>
                  </div>
                </div>
              )}

              {/* Preview Rows Table */}
              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500 sticky top-0">
                      <tr>
                        <th className="py-2 px-3">Row</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Parent / Company</th>
                        <th className="py-2 px-3">
                          {mode === "deals" ? "Amount / BDM" : "Service / Details"}
                        </th>
                        <th className="py-2 px-3">Notes / Validation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(previewData.rows || []).slice(0, 250).map((r: any) => (
                        <tr key={r.rowNumber} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-mono text-slate-500">#{r.rowNumber}</td>
                          <td className="py-2 px-3">
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-bold ${
                                r.action === "CREATE"
                                  ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                  : r.action === "UPDATE"
                                  ? "bg-sky-50 text-sky-800 border-sky-300"
                                  : r.action === "SKIP"
                                  ? "bg-slate-100 text-slate-600 border-slate-300"
                                  : "bg-rose-50 text-rose-800 border-rose-300"
                              }`}
                            >
                              {r.action}
                            </Badge>
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-800">
                              {r.matchedCompanyName || r.companyName || r.parentLookupRaw}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500">
                              {r.matchedDealNumber || r.existingDealNumber || r.importRefCode || r.externalRefId || r.parentLookupRaw}
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            {mode === "deals" ? (
                              <div>
                                <div className="font-bold text-slate-800">{formatInr(r.totalValue)}</div>
                                <div className="text-[10px] text-slate-500">
                                  Booking Date: <strong className="text-slate-700 font-mono">{r.bookingDate}</strong> • BDM: {r.bdmName || "Unassigned"}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className="font-semibold text-slate-800">{r.serviceName}</div>
                                <div className="text-[10px] text-slate-500">
                                  {mode === "subform"
                                    ? `${formatInr(r.agreementAmount)} • ${r.paymentType || "Standard"}`
                                    : `${r.teamType} • ${r.internalStage} • TL: ${r.assignedTlName || "—"}`}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-[11px]">
                            {r.issues?.length > 0 ? (
                              <span className="text-rose-700 font-medium flex items-center gap-1">
                                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                                {r.issues.join("; ")}
                              </span>
                            ) : r.warnings?.length > 0 ? (
                              <span className="text-amber-700">{r.warnings.join("; ")}</span>
                            ) : (
                              <span className="text-emerald-700">Valid</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {(previewData.rows || []).length > 250 && (
                  <div className="p-2 text-center text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100">
                    Showing first 250 of {previewData.rows.length} rows in preview table (all rows will commit on Execute).
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: EXECUTION COMPLETE */}
          {step === 4 && executeResult && (
            <div className="py-6 text-center space-y-5">
              <div className="h-14 w-14 rounded-2xl bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">Import Executed Successfully</h3>
                <p className="text-xs text-slate-500 mt-1">
                  All validated rows were persisted inside an atomic PostgreSQL transaction.
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-3">
                <Badge className="bg-emerald-100 text-emerald-900 px-3 py-1 text-xs">
                  Created: {executeResult.createdCount || 0}
                </Badge>
                <Badge className="bg-sky-100 text-sky-900 px-3 py-1 text-xs">
                  Updated: {executeResult.updatedCount || 0}
                </Badge>
                <Badge className="bg-slate-100 text-slate-700 px-3 py-1 text-xs">
                  Skipped: {executeResult.skippedCount || 0}
                </Badge>
                {mode === "deals" && typeof executeResult.newCompaniesCount === "number" && (
                  <Badge className="bg-indigo-100 text-indigo-900 px-3 py-1 text-xs">
                    New Companies: {executeResult.newCompaniesCount}
                  </Badge>
                )}
                {mode === "deals" && typeof executeResult.newClientsCount === "number" && (
                  <Badge className="bg-amber-100 text-amber-900 px-3 py-1 text-xs">
                    New Clients: {executeResult.newClientsCount}
                  </Badge>
                )}
                {typeof executeResult.orphanBlockedCount === "number" && (
                  <Badge className="bg-rose-100 text-rose-900 px-3 py-1 text-xs">
                    Orphans Blocked: {executeResult.orphanBlockedCount}
                  </Badge>
                )}
                {typeof executeResult.sentToQualityCount === "number" && (
                  <Badge className="bg-purple-100 text-purple-900 px-3 py-1 text-xs">
                    Sent To Quality: {executeResult.sentToQualityCount}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {mode === "deals" && executeResult.importedMappings?.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleDownloadDealMappings}
                    className="h-9 text-xs font-semibold gap-1.5"
                  >
                    <Download className="h-4 w-4 text-[#F0944D]" />
                    Download Imported Deals Mapping (.xlsx)
                  </Button>
                )}

                {mode === "deals" && onProceedToSubform && (
                  <Button
                    type="button"
                    onClick={() => {
                      resetState();
                      onOpenChange(false);
                      onProceedToSubform();
                    }}
                    className="h-9 text-xs font-bold bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 gap-1.5"
                  >
                    <Layers className="h-4 w-4" />
                    Proceed to Step 2: Import Services Subform
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                )}

                {mode === "subform" && (
                  <Link
                    href="/crm/operations"
                    onClick={() => handleClose(false)}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 font-bold text-xs shadow-xs"
                  >
                    <span>Proceed to Step 3: Import Internal Operations</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between shrink-0">
          <div>
            {step === 2 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep(1)}
                className="h-8 text-xs gap-1"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </Button>
            )}
            {step === 3 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep(2)}
                className="h-8 text-xs gap-1"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Adjust Mapping
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleClose(false)}
              className="h-8 text-xs"
            >
              {step === 4 ? "Close" : "Cancel"}
            </Button>

            {step === 1 && (
              <Button
                type="button"
                size="sm"
                disabled={rows.length === 0}
                onClick={() => setStep(2)}
                className="h-8 text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 gap-1.5"
              >
                Next: Column Mapping
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}

            {step === 2 && (
              <Button
                type="button"
                size="sm"
                disabled={isPreviewLoading || missingRequiredFields.length > 0}
                onClick={runPreview}
                className="h-8 text-xs font-bold bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 gap-1.5"
              >
                {isPreviewLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5" />
                )}
                Run Validation Preview
              </Button>
            )}

            {step === 3 && (
              <Button
                type="button"
                size="sm"
                disabled={isExecuting || actionableCount === 0}
                onClick={runExecute}
                className="h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              >
                {isExecuting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Commit {actionableCount} Record{actionableCount === 1 ? "" : "s"}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
