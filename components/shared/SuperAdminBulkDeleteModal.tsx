"use client";

import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertTriangle, Trash2, Loader2 } from "lucide-react";

interface SuperAdminBulkDeleteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  count: number;
  moduleName: string;
  isPending?: boolean;
  onConfirm: () => unknown | Promise<unknown>;
}

export default function SuperAdminBulkDeleteModal({
  open,
  onOpenChange,
  count,
  moduleName,
  isPending = false,
  onConfirm,
}: SuperAdminBulkDeleteModalProps) {
  const [confirmText, setConfirmText] = useState("");

  useEffect(() => {
    if (!open) {
      setConfirmText("");
    }
  }, [open]);

  const isConfirmed = confirmText.trim() === "DELETE";

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-[460px] rounded-[28px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-white/80 dark:border-slate-700/80 shadow-2xl p-6 sm:p-7">
        <DialogHeader>
          <div className="flex items-start gap-3.5">
            <div className="h-11 w-11 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                Permanent Mass Delete
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                You are about to permanently delete{" "}
                <strong className="text-rose-600 dark:text-rose-400 font-bold">{count}</strong>{" "}
                {moduleName} record(s). This action cannot be undone.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="mt-4 space-y-2 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/50 p-4">
          <label
            htmlFor="bulk-delete-confirm-input"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            Type <span className="font-mono font-bold text-rose-600 dark:text-rose-400">DELETE</span> to confirm permanent removal:
          </label>
          <Input
            id="bulk-delete-confirm-input"
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="Type DELETE here"
            disabled={isPending}
            autoComplete="off"
            className="h-9 rounded-xl bg-white dark:bg-slate-900 border-rose-200 dark:border-rose-800 text-xs font-mono tracking-wider focus-visible:ring-rose-500"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100 dark:border-slate-800 mt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
            className="rounded-full text-xs px-4 cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!isConfirmed || isPending}
            onClick={onConfirm}
            className="rounded-full text-xs font-semibold px-5 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white shadow-sm gap-1.5 cursor-pointer"
          >
            {isPending ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Deleting...
              </>
            ) : (
              <>
                <Trash2 className="h-3.5 w-3.5" />
                Confirm Permanent Delete ({count})
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
