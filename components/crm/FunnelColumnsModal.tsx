"use client";

import { useState } from "react";
import { FunnelColumnFieldType } from "@prisma/client";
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
  Plus,
  Trash2,
  Loader2,
  Columns3,
  Check,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import {
  SerializedFunnelColumn,
  createSalesFunnelColumnAction,
  updateSalesFunnelColumnAction,
  reorderSalesFunnelColumnsAction,
  deleteSalesFunnelColumnAction,
} from "@/lib/actions/sales-funnel";
import { sanitizeFunnelSelectOptions } from "@/lib/hrms/sales-funnel";

interface FunnelColumnsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: SerializedFunnelColumn[];
  onColumnsChanged: (updatedColumn?: SerializedFunnelColumn) => Promise<void> | void;
}

const FIELD_TYPES: Array<{ value: FunnelColumnFieldType; label: string }> = [
  { value: "TEXT", label: "Text" },
  { value: "NUMBER", label: "Number" },
  { value: "DATE", label: "Date" },
  { value: "SELECT", label: "Select (Dropdown)" },
  { value: "TEXTAREA", label: "Long Text / Notes" },
  { value: "EMAIL", label: "Email" },
  { value: "PHONE", label: "Phone" },
];

export default function FunnelColumnsModal({
  open,
  onOpenChange,
  columns,
  onColumnsChanged,
}: FunnelColumnsModalProps) {
  const [newLabel, setNewLabel] = useState("");
  const [newType, setNewType] = useState<FunnelColumnFieldType>("TEXT");
  const [newOptionsText, setNewOptionsText] = useState("");
  const [newRequired, setNewRequired] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editType, setEditType] = useState<FunnelColumnFieldType>("TEXT");
  const [editOptionsText, setEditOptionsText] = useState("");
  const [editRequired, setEditRequired] = useState(false);

  const handleCreateColumn = async () => {
    if (!newLabel.trim()) {
      toast.error("Please enter a column name.");
      return;
    }
    const parsedOptions =
      newType === "SELECT"
        ? sanitizeFunnelSelectOptions(newOptionsText)
        : undefined;
    if (newType === "SELECT" && (!parsedOptions || parsedOptions.length === 0)) {
      toast.error("Enter comma-separated options for Select columns.");
      return;
    }

    setIsCreating(true);
    try {
      const res = await createSalesFunnelColumnAction({
        label: newLabel.trim(),
        fieldType: newType,
        options: parsedOptions,
        isRequired: newRequired,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to create column.");
        return;
      }
      toast.success(`Column "${newLabel.trim()}" added.`);
      setNewLabel("");
      setNewType("TEXT");
      setNewOptionsText("");
      setNewRequired(false);
      await onColumnsChanged(res.data);
    } finally {
      setIsCreating(false);
    }
  };

  const startEdit = (col: SerializedFunnelColumn) => {
    setEditingColId(col.id);
    setEditLabel(col.label);
    setEditType(col.fieldType);
    setEditOptionsText((col.options || []).join(", "));
    setEditRequired(col.isRequired);
  };

  const handleSaveEdit = async (col: SerializedFunnelColumn) => {
    if (!editLabel.trim()) {
      toast.error("Column label cannot be empty.");
      return;
    }
    const effectiveType = col.isSystem ? col.fieldType : editType;
    const parsedOptions =
      effectiveType === "SELECT"
        ? sanitizeFunnelSelectOptions(editOptionsText)
        : null;

    if (effectiveType === "SELECT" && (!parsedOptions || parsedOptions.length === 0)) {
      toast.error("Enter at least one comma-separated option for Select columns.");
      return;
    }

    setBusyId(col.id);
    try {
      const res = await updateSalesFunnelColumnAction({
        id: col.id,
        label: editLabel.trim(),
        fieldType: col.isSystem ? undefined : editType,
        options: effectiveType === "SELECT" ? parsedOptions : undefined,
        isRequired: col.key !== "bdmEmail" ? editRequired : undefined,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to update column.");
        return;
      }
      toast.success(`Updated column "${editLabel.trim()}"`);
      setEditingColId(null);
      await onColumnsChanged(res.data);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleVisible = async (col: SerializedFunnelColumn) => {
    if (col.isSystem) return;
    setBusyId(col.id);
    try {
      const res = await updateSalesFunnelColumnAction({
        id: col.id,
        isVisible: !col.isVisible,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to toggle column visibility.");
        return;
      }
      await onColumnsChanged(res.data);
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= columns.length) return;
    const nextOrder = [...columns];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIdx, 0, moved);
    setBusyId(moved.id);
    try {
      const res = await reorderSalesFunnelColumnsAction(nextOrder.map((c) => c.id));
      if (!res.success) {
        toast.error(res.error || "Failed to reorder columns.");
        return;
      }
      await onColumnsChanged();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (col: SerializedFunnelColumn) => {
    if (col.isSystem) return;
    setBusyId(col.id);
    try {
      const res = await deleteSalesFunnelColumnAction(col.id);
      if (!res.success) {
        toast.error(res.error || "Failed to delete column.");
        return;
      }
      toast.success(`Column "${col.label}" removed.`);
      await onColumnsChanged();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/80 rounded-2xl max-h-[88vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Columns3 className="w-4 h-4 text-[#F0944D]" />
            Manage Sales Funnel Columns
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
            Add custom spreadsheet fields, rename headers, toggle visibility, or reorder columns. Core escalation workflow columns are lock-protected.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-4 py-1 pr-1">
          {/* Add New Custom Column Card */}
          <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Add New Custom Field
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-5">
                <Input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Column Name (e.g., Lead Source)"
                  className="h-8 text-xs bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-4">
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as FunnelColumnFieldType)}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  {FIELD_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3 flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRequired}
                    onChange={(e) => setNewRequired(e.target.checked)}
                    className="rounded border-slate-300 text-[#F0944D]"
                  />
                  Required
                </label>
                <Button
                  type="button"
                  size="sm"
                  disabled={isCreating}
                  onClick={handleCreateColumn}
                  className="h-8 text-xs bg-[#F0944D] hover:bg-[#d87c35] text-white gap-1"
                >
                  {isCreating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  Add
                </Button>
              </div>
            </div>

            {newType === "SELECT" && (
              <Input
                value={newOptionsText}
                onChange={(e) => setNewOptionsText(e.target.value)}
                placeholder="Dropdown Options (comma separated, e.g., Website, Referral, Cold Call)"
                className="h-8 text-xs bg-white dark:bg-slate-900"
              />
            )}
          </div>

          {/* Existing Columns List */}
          <div className="border border-slate-200/80 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
            {columns.map((col, idx) => {
              const isEditing = editingColId === col.id;
              const isBusy = busyId === col.id;
              return (
                <div
                  key={col.id}
                  className="p-3 bg-white dark:bg-slate-900/40 flex flex-col gap-2"
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <Input
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="h-8 text-xs sm:col-span-5"
                        />
                        <select
                          disabled={col.isSystem}
                          value={editType}
                          onChange={(e) =>
                            setEditType(e.target.value as FunnelColumnFieldType)
                          }
                          className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:col-span-4 disabled:opacity-60"
                        >
                          {FIELD_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <div className="sm:col-span-3 flex items-center justify-end gap-1">
                          {col.key !== "bdmEmail" && (
                            <label className="flex items-center gap-1 text-[11px] mr-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editRequired}
                                onChange={(e) => setEditRequired(e.target.checked)}
                              />
                              Req
                            </label>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleSaveEdit(col)}
                            className="h-7 px-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingColId(null)}
                            className="h-7 px-2 text-xs"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                      {editType === "SELECT" && (
                        <Input
                          value={editOptionsText}
                          onChange={(e) => setEditOptionsText(e.target.value)}
                          placeholder="Comma-separated options"
                          className="h-8 text-xs"
                        />
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-mono text-slate-400 w-5">
                            #{idx + 1}
                          </span>
                          <span
                            className={`text-xs font-semibold truncate ${
                              col.isVisible
                                ? "text-slate-800 dark:text-slate-100"
                                : "text-slate-400 line-through"
                            }`}
                          >
                            {col.label}
                          </span>
                          <Badge
                            variant="outline"
                            className="text-[10px] font-mono uppercase px-1.5 py-0"
                          >
                            {col.fieldType}
                          </Badge>
                          {col.isSystem && (
                            <Badge
                              variant="outline"
                              className="text-[10px] bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 gap-0.5 px-1.5 py-0"
                            >
                              <Lock className="w-2.5 h-2.5" /> Core
                            </Badge>
                          )}
                          {col.isRequired && (
                            <span className="text-[10px] text-rose-500 font-semibold">
                              Required
                            </span>
                          )}
                        </div>
                        {col.fieldType === "SELECT" &&
                          col.options &&
                          col.options.length > 0 && (
                            <p
                              className="text-[11px] text-slate-500 dark:text-slate-400 truncate pl-7"
                              title={col.options.join(", ")}
                            >
                              {col.options.join(", ")}
                            </p>
                          )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={idx === 0 || isBusy}
                          onClick={() => handleMove(idx, -1)}
                          title="Move Up"
                          className="h-7 w-7 p-0 text-slate-500"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={idx === columns.length - 1 || isBusy}
                          onClick={() => handleMove(idx, 1)}
                          title="Move Down"
                          className="h-7 w-7 p-0 text-slate-500"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={col.isSystem || isBusy}
                          onClick={() => handleToggleVisible(col)}
                          title={
                            col.isSystem
                              ? "Core workflow column cannot be hidden"
                              : col.isVisible
                              ? "Hide column"
                              : "Show column"
                          }
                          className="h-7 w-7 p-0 text-slate-500 disabled:opacity-30"
                        >
                          {col.isVisible ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => startEdit(col)}
                          title="Rename / Edit Column"
                          className="h-7 w-7 p-0 text-slate-500"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={col.isSystem || isBusy}
                          onClick={() => handleDelete(col)}
                          title={
                            col.isSystem
                              ? "Core system column cannot be deleted"
                              : "Delete custom column"
                          }
                          className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600 disabled:opacity-25"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
