"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Loader2,
  Check,
  X,
} from "lucide-react";
import { SalesReportColumnFieldType } from "@prisma/client";
import { toast } from "sonner";
import type {
  SalesReportImportScope,
  SerializedSalesReportColumn,
} from "@/lib/hrms/sales-report-columns";

interface SalesReportColumnsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: SerializedSalesReportColumn[];
  onColumnsUpdated: (nextColumns: SerializedSalesReportColumn[]) => void;
}

const CORE_LOCKED_KEYS = new Set(["bdmEmail", "disposition"]);

const FIELD_TYPE_OPTIONS: { value: SalesReportColumnFieldType; label: string }[] = [
  { value: SalesReportColumnFieldType.TEXT, label: "Text" },
  { value: SalesReportColumnFieldType.NUMBER, label: "Number" },
  { value: SalesReportColumnFieldType.DURATION, label: "Duration (HH:MM:SS)" },
  { value: SalesReportColumnFieldType.DATE, label: "Date" },
  { value: SalesReportColumnFieldType.SELECT, label: "Dropdown (Select)" },
  { value: SalesReportColumnFieldType.EMAIL, label: "Email" },
  { value: SalesReportColumnFieldType.TEXTAREA, label: "Long Text" },
];

const SCOPE_OPTIONS: { value: SalesReportImportScope; label: string }[] = [
  { value: "BOTH", label: "Both Imports" },
  { value: "TT_ONLY", label: "TT & Calls Only" },
  { value: "DISPOSITION_ONLY", label: "Disposition Only" },
];

export function SalesReportColumnsModal({
  open,
  onOpenChange,
  columns,
  onColumnsUpdated,
}: SalesReportColumnsModalProps) {
  const [newLabel, setNewLabel] = useState("");
  const [newType, setNewType] = useState<SalesReportColumnFieldType>(
    SalesReportColumnFieldType.TEXT
  );
  const [newOptionsText, setNewOptionsText] = useState("");
  const [newRequired, setNewRequired] = useState(false);
  const [newScope, setNewScope] = useState<SalesReportImportScope>("BOTH");
  const [isCreating, setIsCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editType, setEditType] = useState<SalesReportColumnFieldType>(
    SalesReportColumnFieldType.TEXT
  );
  const [editOptionsText, setEditOptionsText] = useState("");
  const [editRequired, setEditRequired] = useState(false);
  const [editScope, setEditScope] = useState<SalesReportImportScope>("BOTH");
  const [busyId, setBusyId] = useState<string | null>(null);

  const refreshColumnsFromServer = async () => {
    const res = await fetch("/api/crm/sales-reports/columns", { cache: "no-store" });
    const data = await res.json();
    if (res.ok && data?.success && Array.isArray(data.data)) {
      onColumnsUpdated(data.data);
    }
  };

  const handleCreate = async () => {
    if (!newLabel.trim()) {
      toast.error("Please enter a column name.");
      return;
    }
    const parsedOptions =
      newType === SalesReportColumnFieldType.SELECT
        ? newOptionsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    if (
      newType === SalesReportColumnFieldType.SELECT &&
      (!parsedOptions || parsedOptions.length === 0)
    ) {
      toast.error("Enter comma-separated options for Dropdown columns.");
      return;
    }

    setIsCreating(true);
    try {
      const res = await fetch("/api/crm/sales-reports/columns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: newLabel.trim(),
          fieldType: newType,
          options: parsedOptions,
          isRequired: newRequired,
          importScope: newScope,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to add column.");
        return;
      }
      setNewLabel("");
      setNewOptionsText("");
      setNewRequired(false);
      setNewScope("BOTH");
      await refreshColumnsFromServer();
      toast.success(`Column "${data.data.label}" added.`);
    } finally {
      setIsCreating(false);
    }
  };

  const handlePatch = async (
    col: SerializedSalesReportColumn,
    patch: Record<string, unknown>,
    successMsg?: string
  ) => {
    setBusyId(col.id);
    try {
      const res = await fetch(`/api/crm/sales-reports/columns/${col.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to update column.");
        return;
      }
      await refreshColumnsFromServer();
      if (successMsg) toast.success(successMsg);
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, dir: -1 | 1) => {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= columns.length) return;
    const a = columns[index];
    const b = columns[targetIdx];
    setBusyId(a.id);
    try {
      await Promise.all([
        fetch(`/api/crm/sales-reports/columns/${a.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sortOrder: b.sortOrder }),
        }),
        fetch(`/api/crm/sales-reports/columns/${b.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sortOrder: a.sortOrder }),
        }),
      ]);
      await refreshColumnsFromServer();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (col: SerializedSalesReportColumn) => {
    if (!confirm(`Delete custom column "${col.label}"?`)) return;
    setBusyId(col.id);
    try {
      const res = await fetch(`/api/crm/sales-reports/columns/${col.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to delete column.");
        return;
      }
      await refreshColumnsFromServer();
      toast.success(`Column "${col.label}" deleted.`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[88vh] flex flex-col overflow-hidden bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-2xl rounded-3xl">
        <DialogHeader>
          <DialogTitle className="text-base font-bold">
            Manage Sales Report Columns
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Single source of truth for the Sales Reports table, Option 1 (TT &amp; Calls) import, Option 2 (Disposition) import, and exports.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-4 py-2 pr-1">
          {/* Add New Custom Column */}
          <div className="p-3.5 rounded-2xl border border-[#ACCAD5]/50 bg-[#EBF3F6]/40 dark:bg-slate-900/60 dark:border-slate-800 space-y-3">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
              + Add Custom Column
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <Input
                placeholder="Column label (e.g., Dialer Campaign)"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="h-8 text-xs bg-white dark:bg-slate-900"
              />
              <select
                value={newType}
                onChange={(e) =>
                  setNewType(e.target.value as SalesReportColumnFieldType)
                }
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                {FIELD_TYPE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                value={newScope}
                onChange={(e) =>
                  setNewScope(e.target.value as SalesReportImportScope)
                }
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                {SCOPE_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            {newType === SalesReportColumnFieldType.SELECT && (
              <Input
                placeholder="Comma-separated options (e.g., Morning, Evening, Outbound)"
                value={newOptionsText}
                onChange={(e) => setNewOptionsText(e.target.value)}
                className="h-8 text-xs bg-white dark:bg-slate-900"
              />
            )}

            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newRequired}
                  onChange={(e) => setNewRequired(e.target.checked)}
                  className="rounded border-slate-300 accent-[#F0944D]"
                />
                Mandatory during import
              </label>
              <Button
                type="button"
                size="sm"
                disabled={isCreating}
                onClick={handleCreate}
                className="h-8 text-xs bg-[#F0944D] hover:bg-[#e08239] text-white gap-1.5"
              >
                {isCreating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                Add Column
              </Button>
            </div>
          </div>

          {/* Existing Columns List */}
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/40 overflow-hidden">
            {columns.map((col, idx) => {
              const isCore = CORE_LOCKED_KEYS.has(col.key);
              const isEditing = editingId === col.id;
              const isBusy = busyId === col.id;

              return (
                <div
                  key={col.id}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                >
                  {isEditing ? (
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <Input
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        className="h-8 text-xs"
                      />
                      <select
                        disabled={col.isSystem}
                        value={editType}
                        onChange={(e) =>
                          setEditType(e.target.value as SalesReportColumnFieldType)
                        }
                        className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs disabled:opacity-60"
                      >
                        {FIELD_TYPE_OPTIONS.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      <select
                        disabled={isCore}
                        value={editScope}
                        onChange={(e) =>
                          setEditScope(e.target.value as SalesReportImportScope)
                        }
                        className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs disabled:opacity-60"
                      >
                        {SCOPE_OPTIONS.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                      {editType === SalesReportColumnFieldType.SELECT && (
                        <Input
                          value={editOptionsText}
                          onChange={(e) => setEditOptionsText(e.target.value)}
                          placeholder="Comma-separated options"
                          className="h-8 text-xs sm:col-span-2"
                        />
                      )}
                      {!isCore && (
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={editRequired}
                            onChange={(e) => setEditRequired(e.target.checked)}
                            className="accent-[#F0944D]"
                          />
                          Required
                        </label>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        {col.label}
                        {col.isRequired && (
                          <span className="text-rose-500 ml-0.5">*</span>
                        )}
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[10px] font-mono px-1.5 py-0"
                      >
                        {col.fieldType}
                      </Badge>
                      <Badge
                        variant="outline"
                        className="text-[10px] px-1.5 py-0 bg-slate-50 dark:bg-slate-800"
                      >
                        {SCOPE_OPTIONS.find((s) => s.value === col.importScope)?.label ||
                          col.importScope}
                      </Badge>
                      {isCore && (
                        <Lock
                          className="w-3 h-3 text-slate-400 shrink-0"
                          aria-label="Core routing column"
                        />
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-1 shrink-0">
                    {isEditing ? (
                      <>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={async () => {
                            await handlePatch(
                              col,
                              {
                                label: editLabel.trim(),
                                fieldType: editType,
                                options:
                                  editType === SalesReportColumnFieldType.SELECT
                                    ? editOptionsText
                                        .split(",")
                                        .map((s) => s.trim())
                                        .filter(Boolean)
                                    : null,
                                isRequired: isCore ? true : editRequired,
                                importScope: isCore ? col.importScope : editScope,
                              },
                              `Updated "${editLabel.trim()}".`
                            );
                            setEditingId(null);
                          }}
                          className="h-7 w-7 text-emerald-600"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => setEditingId(null)}
                          className="h-7 w-7 text-slate-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    ) : (
                      <>
                        {!isCore && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handlePatch(col, { isRequired: !col.isRequired })
                            }
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                              col.isRequired
                                ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800"
                                : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                            }`}
                          >
                            {col.isRequired ? "Required" : "Optional"}
                          </button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={isBusy}
                          title={col.isVisible ? "Hide in table" : "Show in table"}
                          onClick={() =>
                            handlePatch(col, { isVisible: !col.isVisible })
                          }
                          className="h-7 w-7 text-slate-500"
                        >
                          {col.isVisible ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5 text-slate-300" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={isBusy || idx === 0}
                          onClick={() => handleMove(idx, -1)}
                          className="h-7 w-7 text-slate-400"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={isBusy || idx === columns.length - 1}
                          onClick={() => handleMove(idx, 1)}
                          className="h-7 w-7 text-slate-400"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingId(col.id);
                            setEditLabel(col.label);
                            setEditType(col.fieldType);
                            setEditOptionsText((col.options || []).join(", "));
                            setEditRequired(col.isRequired);
                            setEditScope(
                              (col.importScope as SalesReportImportScope) || "BOTH"
                            );
                          }}
                          className="h-7 w-7 text-slate-500"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        {!col.isSystem && !isCore && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => handleDelete(col)}
                            className="h-7 w-7 text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
