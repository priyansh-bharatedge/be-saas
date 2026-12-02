"use client";

import { useState, useCallback } from "react";
import { toast } from "sonner";

export function useSuperAdminBulkSelect() {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectAllFiltered, setSelectAllFiltered] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const toggleOne = useCallback((id: string) => {
    setSelectAllFiltered(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const togglePageAll = useCallback((pageIds: string[]) => {
    setSelectAllFiltered(false);
    setSelectedIds((prev) => {
      const allSelected =
        pageIds.length > 0 && pageIds.every((id) => prev.includes(id));
      if (allSelected) {
        return prev.filter((id) => !pageIds.includes(id));
      }
      return Array.from(new Set([...prev, ...pageIds]));
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds([]);
    setSelectAllFiltered(false);
  }, []);

  const getPageSelectionState = useCallback(
    (pageIds: string[]) => {
      if (pageIds.length === 0) {
        return { isAllPageSelected: false, isIndeterminate: false };
      }
      if (selectAllFiltered) {
        return { isAllPageSelected: true, isIndeterminate: false };
      }
      const selectedOnPage = pageIds.filter((id) => selectedIds.includes(id)).length;
      return {
        isAllPageSelected: selectedOnPage === pageIds.length,
        isIndeterminate: selectedOnPage > 0 && selectedOnPage < pageIds.length,
      };
    },
    [selectedIds, selectAllFiltered]
  );

  const runBulkDelete = useCallback(
    async ({
      moduleKey,
      idsToDelete,
      filters,
      onDeleted,
    }: {
      moduleKey: string;
      idsToDelete?: string[];
      filters?: Record<string, unknown>;
      onDeleted?: (deletedIds: string[], deletedCount: number) => void;
    }) => {
      setIsDeleting(true);
      try {
        const payload = selectAllFiltered
          ? { selectAllFiltered: true, filters: filters || {}, ids: idsToDelete || [] }
          : { ids: idsToDelete || selectedIds };

        const endpoint =
          moduleKey === "employees"
            ? "/api/hrms/employees/bulk-delete"
            : `/api/bulk-delete/${moduleKey}`;

        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          toast.error(data.error || "Failed to delete selected records.");
          return false;
        }

        const deletedCount = Number(data.count ?? (idsToDelete || selectedIds).length);
        const deletedIds: string[] = Array.isArray(data.deletedIds)
          ? data.deletedIds
          : idsToDelete || selectedIds;

        toast.success(`Deleted ${deletedCount} records successfully`);
        clearSelection();
        onDeleted?.(deletedIds, deletedCount);
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Mass delete request failed.");
        return false;
      } finally {
        setIsDeleting(false);
      }
    },
    [selectedIds, selectAllFiltered, clearSelection]
  );

  return {
    selectedIds,
    setSelectedIds,
    selectAllFiltered,
    setSelectAllFiltered,
    isDeleting,
    toggleOne,
    togglePageAll,
    clearSelection,
    getPageSelectionState,
    runBulkDelete,
  };
}
