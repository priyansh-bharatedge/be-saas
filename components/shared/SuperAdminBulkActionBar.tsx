"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Trash2, X } from "lucide-react";
import SuperAdminBulkDeleteModal from "./SuperAdminBulkDeleteModal";

interface SuperAdminBulkActionBarProps {
  isSuperAdmin: boolean;
  selectedCount: number;
  pageCount?: number;
  totalFilteredCount?: number;
  isAllPageSelected?: boolean;
  selectAllFiltered?: boolean;
  onSelectAllFiltered?: () => void;
  moduleName: string;
  onClear: () => void;
  onConfirmDelete: () => unknown | Promise<unknown>;
  isDeleting?: boolean;
  showInlineSelectAllBanner?: boolean;
}

export default function SuperAdminBulkActionBar({
  isSuperAdmin,
  selectedCount,
  pageCount = 0,
  totalFilteredCount = 0,
  isAllPageSelected = false,
  selectAllFiltered = false,
  onSelectAllFiltered,
  moduleName,
  onClear,
  onConfirmDelete,
  isDeleting = false,
  showInlineSelectAllBanner = true,
}: SuperAdminBulkActionBarProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (!isSuperAdmin || selectedCount <= 0) {
    return null;
  }

  const shouldShowBanner =
    showInlineSelectAllBanner &&
    onSelectAllFiltered &&
    isAllPageSelected &&
    totalFilteredCount > pageCount &&
    pageCount > 0;

  const handleConfirm = async () => {
    const result = await onConfirmDelete();
    if (result !== false) {
      setConfirmOpen(false);
    }
  };

  return (
    <>
      {/* Optional Inline Multi-Page / Filtered Selection Banner */}
      {shouldShowBanner && (
        <div className="mb-3 px-4 py-2.5 rounded-2xl bg-amber-50/85 dark:bg-amber-950/30 backdrop-blur-xl border border-amber-200/80 dark:border-amber-800/50 text-xs text-slate-700 dark:text-slate-200 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          {!selectAllFiltered ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span>All {pageCount} items on this page are selected.</span>
              <button
                type="button"
                onClick={onSelectAllFiltered}
                className="font-bold underline text-[#C66318] dark:text-[#F0944D] hover:opacity-80 cursor-pointer"
              >
                Select all {totalFilteredCount} matching records?
              </button>
            </div>
          ) : (
            <span className="font-semibold">
              All {totalFilteredCount} matching {moduleName} records are selected.
            </span>
          )}

          <button
            type="button"
            onClick={onClear}
            className="text-xs font-medium underline text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
          >
            Clear selection
          </button>
        </div>
      )}

      {/* Sleek Sticky / Floating Frosted-Glass Action Bar */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 sm:gap-3 px-4 py-2.5 rounded-full bg-white/85 dark:bg-slate-900/90 backdrop-blur-2xl border border-white/90 dark:border-slate-700/80 ring-1 ring-slate-900/10 dark:ring-white/10 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.28)]">
        <span className="px-3 py-1 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold tabular-nums shadow-2xs whitespace-nowrap">
          {selectedCount} selected
        </span>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClear}
          disabled={isDeleting}
          className="h-8 rounded-full text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 hover:bg-slate-100/80 dark:hover:bg-slate-800 px-3 gap-1 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
          Clear Selection
        </Button>

        <Button
          type="button"
          size="sm"
          onClick={() => setConfirmOpen(true)}
          disabled={isDeleting}
          className="h-8 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white px-4 gap-1.5 shadow-md shadow-rose-600/20 cursor-pointer whitespace-nowrap"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Mass Delete ({selectedCount})
        </Button>
      </div>

      <SuperAdminBulkDeleteModal
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        count={selectedCount}
        moduleName={moduleName}
        isPending={isDeleting}
        onConfirm={handleConfirm}
      />
    </>
  );
}
