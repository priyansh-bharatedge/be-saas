"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  History,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type { SerializedFunnelSheet } from "@/lib/actions/sales-funnel";
import type {
  MassDeletePreviewInput,
  MassDeletePreviewResponse,
} from "@/lib/hrms/sales-funnel-mass-delete";

interface FunnelImportBatchItem {
  id: string;
  fileName: string;
  importedById: string;
  importedByName: string;
  importedByEmail: string;
  importedAt: string;
  totalRows: number;
  remainingRows: number;
  convertedRemainingRows: number;
  affectedBdmCount: number;
  status: string;
  rolledBackAt: string | null;
  rolledBackByName: string | null;
}

interface FunnelUndoMassDeleteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sheets: SerializedFunnelSheet[];
  onDeleteSuccess: () => void;
}

function getIstYmd(daysOffset = 0): string {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000 + daysOffset * 86400 * 1000);
  return istNow.toISOString().slice(0, 10);
}

function formatIstDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export default function FunnelUndoMassDeleteModal({
  open,
  onOpenChange,
  sheets,
  onDeleteSuccess,
}: FunnelUndoMassDeleteModalProps) {
  const [activeTab, setActiveTab] = useState<"IMPORT_BATCH" | "DATE_RANGE">("IMPORT_BATCH");
  const [step, setStep] = useState<"SELECT" | "PREVIEW">("SELECT");

  // Shared safety toggle
  const [skipConverted, setSkipConverted] = useState(true);

  // Tab 1: Import batches
  const [batches, setBatches] = useState<FunnelImportBatchItem[]>([]);
  const [isLoadingBatches, setIsLoadingBatches] = useState(false);

  // Tab 2: Date range criteria
  const [datePreset, setDatePreset] = useState<"TODAY" | "YESTERDAY" | "CUSTOM">("TODAY");
  const [fromDate, setFromDate] = useState(() => getIstYmd(0));
  const [toDate, setToDate] = useState(() => getIstYmd(0));
  const [dateField, setDateField] = useState<"createdAt" | "followUpDate">("createdAt");
  const [sourceFilter, setSourceFilter] = useState<"IMPORT_ONLY" | "ALL">("IMPORT_ONLY");
  const [sheetScopeMode, setSheetScopeMode] = useState<"ALL" | "SPECIFIC">("ALL");
  const [selectedSheetIds, setSelectedSheetIds] = useState<Set<string>>(new Set());
  const [sheetFilterQuery, setSheetFilterQuery] = useState("");

  // Shared preview & execute state
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [activeCriteria, setActiveCriteria] = useState<MassDeletePreviewInput | null>(null);
  const [activeBatchLabel, setActiveBatchLabel] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<MassDeletePreviewResponse | null>(null);
  const [confirmationText, setConfirmationText] = useState("");
  const [isExecuting, setIsExecuting] = useState(false);

  const selectableSheets = useMemo(() => {
    const q = sheetFilterQuery.trim().toLowerCase();
    return sheets
      .filter((s) => s.sheetType === "BDM_SHEET" || s.sheetType === "OPEN_POOL")
      .filter((s) => {
        if (!q) return true;
        return `${s.name} ${s.ownerBdmEmail || ""} ${s.ownerBdmBranch || ""}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (a.sheetType === "OPEN_POOL") return -1;
        if (b.sheetType === "OPEN_POOL") return 1;
        return a.name.localeCompare(b.name);
      });
  }, [sheets, sheetFilterQuery]);

  const fetchBatches = async () => {
    setIsLoadingBatches(true);
    try {
      const res = await fetch("/api/crm/sales-funnel/import-batches", {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to load import batch history.");
        return;
      }
      setBatches(Array.isArray(data.batches) ? data.batches : []);
    } catch {
      toast.error("Network error loading import batch history.");
    } finally {
      setIsLoadingBatches(false);
    }
  };

  useEffect(() => {
    if (open) {
      setStep("SELECT");
      setPreviewData(null);
      setActiveCriteria(null);
      setActiveBatchLabel(null);
      setConfirmationText("");
      const today = getIstYmd(0);
      if (datePreset === "TODAY") {
        setFromDate(today);
        setToDate(today);
      }
      fetchBatches();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const applyPreset = (preset: "TODAY" | "YESTERDAY" | "CUSTOM") => {
    setDatePreset(preset);
    if (preset === "TODAY") {
      const t = getIstYmd(0);
      setFromDate(t);
      setToDate(t);
    } else if (preset === "YESTERDAY") {
      const y = getIstYmd(-1);
      setFromDate(y);
      setToDate(y);
    }
  };

  const toggleTargetSheet = (id: string) => {
    setSelectedSheetIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runDryPreview = async (
    payload: MassDeletePreviewInput,
    batchLabel?: string | null
  ) => {
    setIsLoadingPreview(true);
    try {
      const res = await fetch("/api/crm/sales-funnel/mass-delete/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to generate deletion preview.");
        return;
      }
      setActiveCriteria(payload);
      setActiveBatchLabel(batchLabel || null);
      setPreviewData({
        totalMatched: data.totalMatched,
        deletableCount: data.deletableCount,
        skippedConvertedCount: data.skippedConvertedCount,
        hasActiveWorkWarning: data.hasActiveWorkWarning,
        breakdownBySheet: data.breakdownBySheet || [],
        sampleRows: data.sampleRows || [],
      });
      setConfirmationText("");
      setStep("PREVIEW");
    } catch {
      toast.error("Network error while previewing deletion impact.");
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handlePreviewBatch = (batch: FunnelImportBatchItem) => {
    runDryPreview(
      {
        mode: "IMPORT_BATCH",
        importBatchId: batch.id,
        skipConverted,
      },
      `${batch.fileName} (${formatIstDateTime(batch.importedAt)})`
    );
  };

  const handlePreviewDateRange = () => {
    if (!fromDate || !toDate) {
      toast.error("Please select both From Date and To Date.");
      return;
    }
    if (fromDate > toDate) {
      toast.error("From Date cannot be later than To Date.");
      return;
    }
    if (sheetScopeMode === "SPECIFIC" && selectedSheetIds.size === 0) {
      toast.error("Select at least one target sheet or switch back to All Sales BDM Sheets.");
      return;
    }

    runDryPreview(
      {
        mode: "DATE_RANGE",
        fromDate,
        toDate,
        dateField,
        sourceFilter,
        bdmSheetIds:
          sheetScopeMode === "SPECIFIC" ? Array.from(selectedSheetIds) : [],
        skipConverted,
      },
      null
    );
  };

  const handleExecuteDelete = async () => {
    if (
      !activeCriteria ||
      !previewData ||
      previewData.deletableCount === 0 ||
      confirmationText.trim() !== "DELETE" ||
      isExecuting
    ) {
      return;
    }

    setIsExecuting(true);
    try {
      const res = await fetch("/api/crm/sales-funnel/mass-delete/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...activeCriteria,
          confirmationText: "DELETE",
          expectedCount: previewData.deletableCount,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Mass deletion failed.");
        if (res.status === 409) {
          // Re-run preview automatically so user sees refreshed counts
          await runDryPreview(activeCriteria, activeBatchLabel);
        }
        return;
      }

      const deletedCount = Number(data.deletedCount || 0);
      const affectedSheetsCount = Number(data.affectedSheetsCount || 0);
      const skippedConverted = Number(data.skippedConvertedCount || 0);

      toast.success(
        `Deleted ${deletedCount} lead${deletedCount === 1 ? "" : "s"} across ${affectedSheetsCount} BDM sheet${
          affectedSheetsCount === 1 ? "" : "s"
        }${
          skippedConverted > 0
            ? ` (${skippedConverted} Converted lead${skippedConverted === 1 ? "" : "s"} preserved)`
            : ""
        }.`
      );

      setStep("SELECT");
      setPreviewData(null);
      setActiveCriteria(null);
      setConfirmationText("");
      onOpenChange(false);
      onDeleteSuccess();
    } catch {
      toast.error("Network error executing mass deletion.");
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (isExecuting) return;
        onOpenChange(val);
      }}
    >
      <DialogContent className="max-w-4xl bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl border border-[#ACCAD5]/60 dark:border-slate-700/80 rounded-2xl max-h-[90vh] flex flex-col overflow-hidden p-0">
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-slate-200/80 dark:border-slate-800 bg-gradient-to-r from-[#EBF3F6]/80 via-white to-[#FFF4EC]/80 dark:from-[#0E131F] dark:via-[#111827] dark:to-[#1E1712]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0">
              <RotateCcw className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                Undo Import / Date-Wise Mass Delete
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
                Safely roll back an entire Sales Funnel import batch or delete leads by IST date range across all BDM sheets, High-Value Common Sheet, and Open Sheet.
              </DialogDescription>
            </div>
          </div>

          {step === "SELECT" && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-xl bg-slate-100/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab("IMPORT_BATCH")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    activeTab === "IMPORT_BATCH"
                      ? "bg-white dark:bg-slate-800 text-[#C66318] dark:text-[#F0944D] shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  Undo Import Batch
                  <Badge
                    variant="outline"
                    className="ml-1 text-[10px] px-1.5 py-0 border-[#F0944D]/40 bg-[#F0944D]/10 text-[#C66318] dark:text-[#F0944D]"
                  >
                    Recommended
                  </Badge>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("DATE_RANGE")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    activeTab === "DATE_RANGE"
                      ? "bg-white dark:bg-slate-800 text-[#C66318] dark:text-[#F0944D] shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Mass Delete by Date (IST)
                </button>
              </div>

              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={skipConverted}
                  onChange={(e) => setSkipConverted(e.target.checked)}
                  className="rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
                />
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Protect Converted Leads
                </span>
              </label>
            </div>
          )}
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {step === "SELECT" && activeTab === "IMPORT_BATCH" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Each bulk upload creates an isolated batch ID. Previewing Undo targets only leads from that upload, leaving other sheets untouched.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isLoadingBatches}
                  onClick={fetchBatches}
                  className="h-7 text-xs gap-1"
                >
                  {isLoadingBatches ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3 h-3" />
                  )}
                  Refresh
                </Button>
              </div>

              {isLoadingBatches ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-[#F0944D]" />
                  Loading recent bulk import batches...
                </div>
              ) : batches.length === 0 ? (
                <div className="py-12 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
                  <FileSpreadsheet className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    No tracked import batches yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                    New Excel/CSV uploads appear here automatically. For older imports without batch IDs, switch to the <strong>Mass Delete by Date (IST)</strong> tab.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50/90 dark:bg-slate-900/80 border-b border-slate-200/80 dark:border-slate-800 text-left text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        <th className="py-2.5 px-3">Date &amp; Time (IST)</th>
                        <th className="py-2.5 px-3">File Name</th>
                        <th className="py-2.5 px-3">Imported By</th>
                        <th className="py-2.5 px-3 text-center">Rows (Orig / Rem)</th>
                        <th className="py-2.5 px-3 text-center">BDMs</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {batches.map((b) => {
                        const isRolledBack = b.status === "ROLLED_BACK" || b.remainingRows === 0;
                        const isPartial = b.status === "PARTIALLY_DELETED" && b.remainingRows > 0;
                        return (
                          <tr
                            key={b.id}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-700 dark:text-slate-300">
                              {formatIstDateTime(b.importedAt)}
                            </td>
                            <td className="py-2.5 px-3 max-w-[210px]">
                              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100 truncate" title={b.fileName}>
                                <FileSpreadsheet className="w-3.5 h-3.5 text-[#F0944D] shrink-0" />
                                <span className="truncate">{b.fileName}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {b.importedByName}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-center tabular-nums">
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {b.totalRows}
                              </span>
                              <span className="text-slate-400 mx-1">/</span>
                              <span
                                className={`font-bold ${
                                  b.remainingRows > 0
                                    ? "text-[#C66318] dark:text-[#F0944D]"
                                    : "text-slate-400"
                                }`}
                              >
                                {b.remainingRows}
                              </span>
                              {b.convertedRemainingRows > 0 && (
                                <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                  {b.convertedRemainingRows} Converted
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center font-semibold text-slate-700 dark:text-slate-300">
                              {b.affectedBdmCount}
                            </td>
                            <td className="py-2.5 px-3">
                              {isRolledBack ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-300 dark:border-slate-700"
                                >
                                  Rolled Back
                                </Badge>
                              ) : isPartial ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800"
                                >
                                  Partially Deleted
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                                >
                                  Active
                                </Badge>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant={isRolledBack ? "ghost" : "outline"}
                                disabled={isRolledBack || isLoadingPreview}
                                onClick={() => handlePreviewBatch(b)}
                                className={`h-7 text-xs gap-1 ${
                                  !isRolledBack
                                    ? "border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                    : ""
                                }`}
                              >
                                {isLoadingPreview ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3 h-3" />
                                )}
                                Preview Undo
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {step === "SELECT" && activeTab === "DATE_RANGE" && (
            <div className="space-y-4">
              {/* Date range shortcuts & inputs */}
              <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    1. Select Date Range (IST — Asia/Kolkata)
                  </span>
                  <div className="inline-flex items-center gap-1.5">
                    {(
                      [
                        { key: "TODAY", label: "Today (IST)" },
                        { key: "YESTERDAY", label: "Yesterday (IST)" },
                        { key: "CUSTOM", label: "Custom Range" },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => applyPreset(item.key)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          datePreset === item.key
                            ? "bg-[#F0944D] text-white border-[#F0944D]"
                            : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#F0944D]"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      From Date (IST)
                    </label>
                    <Input
                      type="date"
                      value={fromDate}
                      onChange={(e) => {
                        setDatePreset("CUSTOM");
                        setFromDate(e.target.value);
                      }}
                      className="h-9 text-xs bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      To Date (IST)
                    </label>
                    <Input
                      type="date"
                      value={toDate}
                      onChange={(e) => {
                        setDatePreset("CUSTOM");
                        setToDate(e.target.value);
                      }}
                      className="h-9 text-xs bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Date Field
                    </label>
                    <select
                      value={dateField}
                      onChange={(e) =>
                        setDateField(e.target.value as "createdAt" | "followUpDate")
                      }
                      className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
                    >
                      <option value="createdAt">Import / Added Date (IST)</option>
                      <option value="followUpDate">Follow-Up Date</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Filter controls */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    2. Records to Delete
                  </div>
                  <div className="space-y-2">
                    <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer">
                      <input
                        type="radio"
                        name="sourceFilter"
                        checked={sourceFilter === "IMPORT_ONLY"}
                        onChange={() => setSourceFilter("IMPORT_ONLY")}
                        className="mt-0.5 text-[#F0944D]"
                      />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Imported Sheets Only{" "}
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            (Safe Default)
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Targets entries created via bulk Excel/CSV import and keeps manual BDM leads untouched.
                        </div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer">
                      <input
                        type="radio"
                        name="sourceFilter"
                        checked={sourceFilter === "ALL"}
                        onChange={() => setSourceFilter("ALL")}
                        className="mt-0.5 text-[#F0944D]"
                      />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          All Entries (Imported + Manual / Legacy)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Includes all leads in the IST date range, including manual entries &amp; legacy pre-batch imports.
                        </div>
                      </div>
                    </label>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    3. Target Sheets
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSheetScopeMode("ALL")}
                      className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        sheetScopeMode === "ALL"
                          ? "bg-[#EBF3F6] dark:bg-slate-800 border-[#ACCAD5] text-slate-900 dark:text-white"
                          : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      All Sales BDM Sheets (Global)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheetScopeMode("SPECIFIC")}
                      className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        sheetScopeMode === "SPECIFIC"
                          ? "bg-[#EBF3F6] dark:bg-slate-800 border-[#ACCAD5] text-slate-900 dark:text-white"
                          : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      Specific Sheets ({selectedSheetIds.size})
                    </button>
                  </div>

                  {sheetScopeMode === "ALL" ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      Applies across every BDM sheet, High-Value Common Sheet (&gt;₹10K), and Open Sheet.
                    </p>
                  ) : (
                    <div className="space-y-2 pt-1">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <Input
                          value={sheetFilterQuery}
                          onChange={(e) => setSheetFilterQuery(e.target.value)}
                          placeholder="Filter BDM sheets..."
                          className="h-7 pl-8 text-xs bg-white dark:bg-slate-950"
                        />
                      </div>
                      <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                        {selectableSheets.map((sheet) => (
                          <label
                            key={sheet.id}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-950 cursor-pointer text-xs"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={selectedSheetIds.has(sheet.id)}
                                onChange={() => toggleTargetSheet(sheet.id)}
                                className="rounded border-slate-300"
                              />
                              <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                {sheet.name}
                              </span>
                            </span>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {sheet.entriesCount}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="button"
                  disabled={isLoadingPreview}
                  onClick={handlePreviewDateRange}
                  className="bg-[#F0944D] hover:bg-[#d87c35] text-white text-xs font-semibold gap-1.5"
                >
                  {isLoadingPreview ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  Preview Impact
                </Button>
              </div>
            </div>
          )}

          {step === "PREVIEW" && previewData && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setStep("SELECT");
                    setPreviewData(null);
                    setConfirmationText("");
                  }}
                  className="h-7 text-xs gap-1 px-2"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Selection
                </Button>
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {activeCriteria?.mode === "IMPORT_BATCH"
                    ? `Batch: ${activeBatchLabel}`
                    : `IST Date Range: ${activeCriteria?.fromDate} to ${activeCriteria?.toDate} (${
                        activeCriteria?.sourceFilter === "IMPORT_ONLY"
                          ? "Imported Only"
                          : "All Sources"
                      })`}
                </div>
              </div>

              {/* KPI Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Total Matched
                  </div>
                  <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                    {previewData.totalMatched}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60">
                  <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    To Be Permanently Deleted
                  </div>
                  <div className="text-2xl font-extrabold text-rose-700 dark:text-rose-300 mt-0.5 tabular-nums">
                    {previewData.deletableCount}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60">
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Protected (Converted Leads)
                  </div>
                  <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                    {previewData.skippedConvertedCount}
                  </div>
                </div>
              </div>

              {/* Active Work Warning Banner */}
              {previewData.hasActiveWorkWarning > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800/70 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-900 dark:text-amber-200">
                    <span className="font-bold">
                      Active Follow-Up Work Warning:
                    </span>{" "}
                    {previewData.hasActiveWorkWarning} matching lead
                    {previewData.hasActiveWorkWarning === 1 ? " has" : "s have"}{" "}
                    remarks updated by a BDM, TL, BM, or HOD after import. Deleting them will permanently remove those follow-up notes.
                  </div>
                </div>
              )}

              {/* Per-BDM Sheet Count Badges */}
              {previewData.breakdownBySheet.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Affected Sheets ({previewData.breakdownBySheet.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {previewData.breakdownBySheet.map((s) => (
                      <Badge
                        key={s.sheetId}
                        variant="outline"
                        className={`text-xs py-1 px-2.5 gap-1.5 ${
                          s.isOpenPool
                            ? "bg-amber-50 dark:bg-amber-950/40 border-amber-300 text-amber-800 dark:text-amber-200"
                            : "bg-[#EBF3F6]/70 dark:bg-slate-800/80 border-[#ACCAD5] dark:border-slate-700 text-slate-800 dark:text-slate-200"
                        }`}
                      >
                        <span className="font-semibold">{s.sheetName}</span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white">
                          {s.count}
                        </span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {/* Sample Rows Table */}
              {previewData.sampleRows.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Sample Matching Rows (First {previewData.sampleRows.length} of{" "}
                    {previewData.deletableCount})
                  </div>
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50/90 dark:bg-slate-900/80 border-b border-slate-200/80 dark:border-slate-800 text-left text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-3">Company &amp; Contact</th>
                          <th className="py-2 px-3">Phone</th>
                          <th className="py-2 px-3">BDM / Sheet</th>
                          <th className="py-2 px-3">Ticket</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Imported (IST)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {previewData.sampleRows.map((row) => (
                          <tr key={row.id}>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {row.companyName}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {row.contactPersonName}
                                {row.hasPostImportRemark && (
                                  <span className="ml-1.5 text-amber-600 font-semibold">
                                    • Remark updated
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              {row.phone}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {row.sheetName}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {row.bdmEmail}
                              </div>
                            </td>
                            <td className="py-2 px-3 font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              ₹{row.ticketSize.toLocaleString("en-IN")}
                            </td>
                            <td className="py-2 px-3">
                              <Badge variant="outline" className="text-[10px]">
                                {row.status}
                              </Badge>
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                              {formatIstDateTime(row.importedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="py-8 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                  <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto mb-1.5" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    No deletable rows found for these criteria.
                  </p>
                  {previewData.skippedConvertedCount > 0 && (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">
                      All {previewData.skippedConvertedCount} matched Converted lead(s) are safely protected.
                    </p>
                  )}
                </div>
              )}

              {/* Explicit DELETE Confirmation */}
              {previewData.deletableCount > 0 && (
                <div className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200/80 dark:border-rose-900/60 space-y-2.5">
                  <div className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                    This will permanently delete{" "}
                    <span className="font-extrabold">
                      {previewData.deletableCount} lead
                      {previewData.deletableCount === 1 ? "" : "s"}
                    </span>{" "}
                    across{" "}
                    <span className="font-extrabold">
                      {previewData.breakdownBySheet.length} sheet
                      {previewData.breakdownBySheet.length === 1 ? "" : "s"}
                    </span>{" "}
                    and clear their Sales Funnel notifications. Type{" "}
                    <code className="px-1.5 py-0.5 rounded bg-rose-200/80 dark:bg-rose-900 font-mono text-[11px] font-bold">
                      DELETE
                    </code>{" "}
                    to confirm.
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <Input
                      value={confirmationText}
                      onChange={(e) => setConfirmationText(e.target.value)}
                      placeholder="Type DELETE to confirm"
                      disabled={isExecuting}
                      className="sm:max-w-[220px] h-9 text-xs font-mono bg-white dark:bg-slate-950 border-rose-300 dark:border-rose-800"
                    />
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={
                        isExecuting || confirmationText.trim() !== "DELETE"
                      }
                      onClick={handleExecuteDelete}
                      className="h-9 text-xs font-bold gap-1.5 bg-rose-600 hover:bg-rose-700 text-white"
                    >
                      {isExecuting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      Delete {previewData.deletableCount} Lead
                      {previewData.deletableCount === 1 ? "" : "s"} Across{" "}
                      {previewData.breakdownBySheet.length} Sheet
                      {previewData.breakdownBySheet.length === 1 ? "" : "s"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
