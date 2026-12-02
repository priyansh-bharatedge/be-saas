"use client";

import { useState, useMemo, useTransition, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import * as XLSX from "xlsx";
import {
  Plus,
  Search,
  UploadCloud,
  Download,
  BellRing,
  Share2,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Users,
  Trash2,
  Pencil,
  Loader2,
  Building2,
  Phone,
  ShieldCheck,
  Filter,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import FunnelImportWizardModal from "@/components/crm/FunnelImportWizardModal";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";
import {
  FUNNEL_ENTRY_STATUSES,
  FunnelEntryStatus,
  getMissedEscalationTier,
} from "@/lib/hrms/sales-funnel";
import {
  SerializedFunnelSheet,
  SerializedFunnelEntry,
  FunnelEmployeeOption,
  getSalesFunnelWorkspaceAction,
  createBdmFunnelSheetAction,
  updateFunnelSheetSharesAction,
  deleteFunnelSheetAction,
  updateFunnelEntryAction,
  createManualFunnelEntryAction,
  deleteFunnelEntryAction,
  assignBdmBranchManagerAction,
  runSalesFunnelEscalationsAction,
} from "@/lib/actions/sales-funnel";

interface SalesFunnelViewProps {
  initialSheets: SerializedFunnelSheet[];
  initialActiveSheet: SerializedFunnelSheet | null;
  initialEntries: SerializedFunnelEntry[];
  canManageWorkspace: boolean;
  canRunEscalations: boolean;
  canEditActiveSheet: boolean;
  currentUserId: string;
  initialMissedCount: number;
  initialDueTodayCount: number;
  employees: FunnelEmployeeOption[];
}

function formatTt(mins?: number): string {
  const m = Math.round(mins || 0);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h === 0 ? `${rem}m` : `${h}h ${rem}m`;
}

function getTodayIstKey(): string {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

interface RowDraftState {
  status: FunnelEntryStatus;
  notInterestedReason: string;
  followUpDate: string;
  remark: string;
  dirty: boolean;
  errorMsg?: string;
}

export default function SalesFunnelView({
  initialSheets,
  initialActiveSheet,
  initialEntries,
  canManageWorkspace,
  canRunEscalations,
  canEditActiveSheet: initialCanEdit,
  initialMissedCount,
  initialDueTodayCount,
  employees,
}: SalesFunnelViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const highlightedEntryId = searchParams.get("entryId");

  const [sheets, setSheets] = useState<SerializedFunnelSheet[]>(initialSheets);
  const [activeSheet, setActiveSheet] = useState<SerializedFunnelSheet | null>(
    initialActiveSheet
  );
  const [entries, setEntries] = useState<SerializedFunnelEntry[]>(initialEntries);
  const [canEditActiveSheet, setCanEditActiveSheet] = useState(initialCanEdit);
  const [missedCount, setMissedCount] = useState(initialMissedCount);
  const [dueTodayCount, setDueTodayCount] = useState(initialDueTodayCount);
  const [isPending, startTransition] = useTransition();

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [tierFilter, setTierFilter] = useState<string>("ALL");
  const [followUpFilter, setFollowUpFilter] = useState<string>("ALL");
  const [bdmFilter, setBdmFilter] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  // Selection for Bulk Export & Super Admin Mass Delete
  const isSuperAdmin = useIsSuperAdmin();
  const { can } = usePermissions();
  const canCreateFunnel = can("CRM", "sales_funnel", "canCreate");
  const canEditFunnel = can("CRM", "sales_funnel", "canEdit");
  const canDeleteFunnel = can("CRM", "sales_funnel", "canDelete");
  const canImportFunnel = can("CRM", "sales_funnel", "canImport");
  const canExportFunnel = can("CRM", "sales_funnel", "canExport");
  const canBulkDeleteFunnel = isSuperAdmin && canDeleteFunnel;
  const effectiveCanEditSheet = canEditActiveSheet && canEditFunnel;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const { isDeleting: isBulkDeleting, runBulkDelete: runFunnelBulkDelete } =
    useSuperAdminBulkSelect();

  // Inline editing drafts per rowId
  const [drafts, setDrafts] = useState<Record<string, RowDraftState>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);

  // Modals
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isAddSheetOpen, setIsAddSheetOpen] = useState(false);
  const [newSheetBdmId, setNewSheetBdmId] = useState("");
  const [newSheetName, setNewSheetName] = useState("");
  const [isCreatingSheet, setIsCreatingSheet] = useState(false);

  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareSearch, setShareSearch] = useState("");
  const [shareEmployeeIds, setShareEmployeeIds] = useState<Set<string>>(new Set());
  const [isSavingShares, setIsSavingShares] = useState(false);

  const [isAddRowOpen, setIsAddRowOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    companyName: "",
    contactPersonName: "",
    phone: "",
    email: "",
    cityState: "",
    serviceInquired: "",
    ticketSize: "",
    firstStatus: "Dialed",
    talkTimeMinutes: "0",
    followUpDate: "",
    remark: "",
  });
  const [isCreatingRow, setIsCreatingRow] = useState(false);

  // Drawer / Modal for Quick Edit or Conditional Not Interested prompt
  const [editingEntry, setEditingEntry] = useState<SerializedFunnelEntry | null>(null);
  const [modalForm, setModalForm] = useState<{
    status: FunnelEntryStatus;
    notInterestedReason: string;
    followUpDate: string;
    remark: string;
  }>({
    status: "Pending",
    notInterestedReason: "",
    followUpDate: "",
    remark: "",
  });
  const [modalError, setModalError] = useState<string | null>(null);

  // Branch Manager Link modal
  const [isBmModalOpen, setIsBmModalOpen] = useState(false);
  const [bmTargetBdmId, setBmTargetBdmId] = useState("");
  const [bmManagerId, setBmManagerId] = useState("");
  const [isSavingBm, setIsSavingBm] = useState(false);

  const [isRunningEscalations, setIsRunningEscalations] = useState(false);

  // Sync URL ?sheetId= switches cleanly
  const reloadWorkspace = (sheetId?: string) => {
    startTransition(async () => {
      const targetId = sheetId || activeSheet?.id;
      const res = await getSalesFunnelWorkspaceAction({ sheetId: targetId });
      if (res.success && res.data) {
        setSheets(res.data.sheets);
        setActiveSheet(res.data.activeSheet);
        setEntries(res.data.entries);
        setCanEditActiveSheet(res.data.canEditActiveSheet);
        setMissedCount(res.data.missedFollowUpCount);
        setDueTodayCount(res.data.dueTodayCount);
        setSelectedIds(new Set());
        setDrafts({});
        if (res.data.activeSheet) {
          router.replace(`/crm/sales-funnel?sheetId=${res.data.activeSheet.id}`, {
            scroll: false,
          });
        }
      } else {
        toast.error(res.error || "Failed to refresh Sales Funnel workspace.");
      }
    });
  };

  useEffect(() => {
    setDrafts({});
  }, [activeSheet?.id]);

  const todayKey = useMemo(() => getTodayIstKey(), []);

  // Filtered entries
  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (q) {
        const hay = `${entry.companyName} ${entry.contactPersonName} ${entry.phone} ${entry.email || ""
          } ${entry.serviceInquired} ${entry.remark || ""} ${entry.bdmName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (statusFilter !== "ALL" && entry.status !== statusFilter) return false;

      if (tierFilter !== "ALL") {
        const tier = getMissedEscalationTier(entry.ticketSize).tier;
        if (tier !== tierFilter) return false;
      }

      if (bdmFilter !== "ALL" && entry.bdmId !== bdmFilter) return false;

      if (followUpFilter !== "ALL") {
        const fKey = entry.followUpDate;
        const isClosed =
          entry.status === "Converted" || entry.status === "Not Interested";
        if (followUpFilter === "DUE_TODAY") {
          if (isClosed || fKey !== todayKey) return false;
        } else if (followUpFilter === "MISSED") {
          if (!entry.isMissedFollowUp && !(fKey && fKey < todayKey && !isClosed)) {
            return false;
          }
        } else if (followUpFilter === "UPCOMING") {
          if (isClosed || !fKey || fKey <= todayKey) return false;
        }
      }

      if (dateFrom) {
        const cmpDate = entry.followUpDate || entry.importedAt.slice(0, 10);
        if (cmpDate < dateFrom) return false;
      }
      if (dateTo) {
        const cmpDate = entry.followUpDate || entry.importedAt.slice(0, 10);
        if (cmpDate > dateTo) return false;
      }

      return true;
    });
  }, [
    entries,
    searchQuery,
    statusFilter,
    tierFilter,
    bdmFilter,
    followUpFilter,
    dateFrom,
    dateTo,
    todayKey,
  ]);

  const bdmFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      map.set(e.bdmId, e.bdmName);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [entries]);

  const getDraft = (entry: SerializedFunnelEntry): RowDraftState => {
    if (drafts[entry.id]) return drafts[entry.id];
    return {
      status: (FUNNEL_ENTRY_STATUSES.includes(entry.status as FunnelEntryStatus)
        ? entry.status
        : "Pending") as FunnelEntryStatus,
      notInterestedReason: entry.notInterestedReason || "",
      followUpDate: entry.followUpDate || "",
      remark: entry.remark || "",
      dirty: false,
    };
  };

  const updateRowDraft = (
    entry: SerializedFunnelEntry,
    patch: Partial<RowDraftState>
  ) => {
    const current = getDraft(entry);
    const next: RowDraftState = {
      ...current,
      ...patch,
      dirty: true,
      errorMsg: undefined,
    };
    setDrafts((prev) => ({ ...prev, [entry.id]: next }));
  };

  const handleSaveRowDraft = async (entry: SerializedFunnelEntry) => {
    const draft = getDraft(entry);

    // Frontend Conditional Validation for "Not Interested"
    if (draft.status === "Not Interested") {
      if (!draft.notInterestedReason.trim() || draft.notInterestedReason.trim().length < 2) {
        setDrafts((prev) => ({
          ...prev,
          [entry.id]: {
            ...draft,
            errorMsg: "Not Interested Reason is required before saving.",
          },
        }));
        toast.error("Not Interested Reason is required when Status is Not Interested.");
        return;
      }
      if (!draft.remark.trim() || draft.remark.trim().length < 2) {
        setDrafts((prev) => ({
          ...prev,
          [entry.id]: {
            ...draft,
            errorMsg: "Remark is required along with Not Interested Reason.",
          },
        }));
        toast.error("Remark is mandatory when marking a prospect Not Interested.");
        return;
      }
    }

    setSavingRowId(entry.id);
    try {
      const res = await updateFunnelEntryAction({
        entryId: entry.id,
        status: draft.status,
        notInterestedReason:
          draft.status === "Not Interested" ? draft.notInterestedReason.trim() : null,
        followUpDate: draft.followUpDate || null,
        remark: draft.remark.trim() || null,
      });

      if (!res.success || !res.data) {
        toast.error(res.error || "Failed to save changes.");
        return;
      }

      toast.success(`Updated ${entry.companyName}`);
      reloadWorkspace(activeSheet?.id);
    } catch {
      toast.error("Network error saving entry.");
    } finally {
      setSavingRowId(null);
    }
  };

  const openEntryModal = (entry: SerializedFunnelEntry) => {
    const draft = getDraft(entry);
    setEditingEntry(entry);
    setModalForm({
      status: draft.status,
      notInterestedReason: draft.notInterestedReason,
      followUpDate: draft.followUpDate,
      remark: draft.remark,
    });
    setModalError(null);
  };

  const handleSaveModal = async () => {
    if (!editingEntry) return;
    if (modalForm.status === "Not Interested") {
      if (modalForm.notInterestedReason.trim().length < 2) {
        setModalError("Not Interested Reason is mandatory.");
        return;
      }
      if (modalForm.remark.trim().length < 2) {
        setModalError("Remark is mandatory when Status is Not Interested.");
        return;
      }
    }

    setSavingRowId(editingEntry.id);
    try {
      const res = await updateFunnelEntryAction({
        entryId: editingEntry.id,
        status: modalForm.status,
        notInterestedReason:
          modalForm.status === "Not Interested"
            ? modalForm.notInterestedReason.trim()
            : null,
        followUpDate: modalForm.followUpDate || null,
        remark: modalForm.remark.trim() || null,
      });
      if (!res.success) {
        setModalError(res.error || "Failed to update entry.");
        return;
      }
      toast.success("Prospect updated successfully.");
      setEditingEntry(null);
      reloadWorkspace(activeSheet?.id);
    } finally {
      setSavingRowId(null);
    }
  };

  const handleRunEscalationCheck = async () => {
    setIsRunningEscalations(true);
    try {
      const res = await runSalesFunnelEscalationsAction();
      if (!res.success || !res.data) {
        toast.error(res.error || "Failed to run escalation check.");
        return;
      }
      const s = res.data;
      toast.success(
        `Checked ${s.checkedEntries} active rows • ${s.remindersSent} due-today reminders • ${s.missedDetected} missed follow-ups detected (${s.notificationsCreated} alerts dispatched).`
      );
      reloadWorkspace(activeSheet?.id);
    } finally {
      setIsRunningEscalations(false);
    }
  };

  const handleCreateBdmSheet = async () => {
    if (!newSheetBdmId) {
      toast.error("Please select a BDM.");
      return;
    }
    setIsCreatingSheet(true);
    try {
      const res = await createBdmFunnelSheetAction({
        ownerBdmId: newSheetBdmId,
        name: newSheetName.trim() || undefined,
      });
      if (!res.success || !res.data) {
        toast.error(res.error || "Failed to create BDM funnel sheet.");
        return;
      }
      toast.success(`Tab "${res.data.name}" ready!`);
      setIsAddSheetOpen(false);
      setNewSheetBdmId("");
      setNewSheetName("");
      reloadWorkspace(res.data.id);
    } finally {
      setIsCreatingSheet(false);
    }
  };

  const handleOpenShareModal = () => {
    if (!activeSheet) return;
    setShareEmployeeIds(new Set(activeSheet.sharedWithEmployeeIds));
    setShareSearch("");
    setIsShareModalOpen(true);
  };

  const handleSaveShares = async () => {
    if (!activeSheet) return;
    setIsSavingShares(true);
    try {
      const res = await updateFunnelSheetSharesAction({
        sheetId: activeSheet.id,
        sharedWithEmployeeIds: Array.from(shareEmployeeIds),
      });
      if (!res.success) {
        toast.error(res.error || "Failed to update sharing.");
        return;
      }
      toast.success("Sheet sharing permissions updated!");
      setIsShareModalOpen(false);
      reloadWorkspace(activeSheet.id);
    } finally {
      setIsSavingShares(false);
    }
  };

  const handleExport = (onlySelected: boolean) => {
    const source = onlySelected
      ? filteredEntries.filter((e) => selectedIds.has(e.id))
      : filteredEntries;
    if (source.length === 0) {
      toast.error("No rows available to export.");
      return;
    }

    const exportRows = source.map((e) => ({
      "BDM Name": e.bdmName,
      "BDM Email": e.bdmEmail,
      "Company Name": e.companyName,
      "Contact Person": e.contactPersonName,
      Number: e.phone,
      Email: e.email || "",
      "City / State": e.cityState || "",
      "Service Inquired": e.serviceInquired,
      "Ticket Size (INR)": e.ticketSize,
      "Escalation Tier": getMissedEscalationTier(e.ticketSize).badge,
      "First Status": e.firstStatus || "",
      "Talk Time (mins)": e.talkTimeMinutes,
      Status: e.status,
      "Not Interested Reason": e.notInterestedReason || "",
      "Follow-Up Date": e.followUpDate || "",
      "Missed Follow-Up": e.isMissedFollowUp ? "Yes" : "No",
      Remark: e.remark || "",
    }));

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SalesFunnel");
    XLSX.writeFile(
      wb,
      `${(activeSheet?.name || "Sales_Funnel").replace(/[^a-zA-Z0-9_-]/g, "_")}_Export.xlsx`
    );
  };

  const handleCreateManualEntry = async () => {
    if (!activeSheet || activeSheet.sheetType !== "BDM_SHEET") return;
    setIsCreatingRow(true);
    try {
      const res = await createManualFunnelEntryAction({
        sheetId: activeSheet.id,
        companyName: manualForm.companyName,
        contactPersonName: manualForm.contactPersonName,
        phone: manualForm.phone,
        email: manualForm.email,
        cityState: manualForm.cityState,
        serviceInquired: manualForm.serviceInquired,
        ticketSize: Number(manualForm.ticketSize || 0),
        firstStatus: manualForm.firstStatus,
        talkTimeMinutes: Number(manualForm.talkTimeMinutes || 0),
        followUpDate: manualForm.followUpDate,
        remark: manualForm.remark,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to add funnel prospect.");
        return;
      }
      toast.success("Prospect added to sheet.");
      setIsAddRowOpen(false);
      setManualForm({
        companyName: "",
        contactPersonName: "",
        phone: "",
        email: "",
        cityState: "",
        serviceInquired: "",
        ticketSize: "",
        firstStatus: "Dialed",
        talkTimeMinutes: "0",
        followUpDate: "",
        remark: "",
      });
      reloadWorkspace(activeSheet.id);
    } finally {
      setIsCreatingRow(false);
    }
  };

  const handleAssignBranchManager = async () => {
    if (!bmTargetBdmId) {
      toast.error("Please select a BDM.");
      return;
    }
    setIsSavingBm(true);
    try {
      const res = await assignBdmBranchManagerAction({
        bdmId: bmTargetBdmId,
        branchManagerId: bmManagerId || null,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to link Branch Manager.");
        return;
      }
      toast.success("Branch Manager assignment updated for escalations.");
      setIsBmModalOpen(false);
      reloadWorkspace(activeSheet?.id);
    } finally {
      setIsSavingBm(false);
    }
  };

  const bdmSheets = sheets.filter((s) => s.sheetType === "BDM_SHEET");
  const commonSheet = sheets.find((s) => s.sheetType === "MISSED_FOLLOWUP_COMMON");
  const isCommonView = activeSheet?.sheetType === "MISSED_FOLLOWUP_COMMON";

  const toggleSelectAll = () => {
    if (
      filteredEntries.length > 0 &&
      filteredEntries.every((e) => selectedIds.has(e.id))
    ) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredEntries.map((e) => e.id)));
    }
  };

  return (
    <PermissionGuard product="CRM" moduleKey="sales_funnel">
      <div className="space-y-4">
        {/* Top Action & Stats Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 p-4 rounded-2xl bg-white/80 dark:bg-[#0E131F]/90 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800/80 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 flex items-center gap-1.5 text-xs">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span className="font-semibold text-amber-800 dark:text-amber-300">
                Due Today: {dueTodayCount}
              </span>
            </div>

            <div className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-800/60 flex items-center gap-1.5 text-xs">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
              <span className="font-semibold text-rose-800 dark:text-rose-300">
                Missed Follow-Ups: {missedCount}
              </span>
            </div>

            {isPending && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F0944D]" /> Syncing...
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageWorkspace && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setIsAddSheetOpen(true)}
                  className="h-8 text-xs gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New BDM Tab
                </Button>

                {activeSheet && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleOpenShareModal}
                    className="h-8 text-xs gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#588594]" />
                    Share Tab ({activeSheet.sharedWithEmployeeIds.length})
                  </Button>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setBmTargetBdmId(activeSheet?.ownerBdmId || "");
                    setBmManagerId("");
                    setIsBmModalOpen(true);
                  }}
                  className="h-8 text-xs gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
                  Branch Manager Link
                </Button>

                {canImportFunnel && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setIsImportOpen(true)}
                    className="h-8 text-xs font-semibold bg-[#F0944D] hover:bg-[#d87c35] text-white gap-1.5 shadow-xs"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    Import Funnel Sheet
                  </Button>
                )}
              </>
            )}

            {canRunEscalations && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isRunningEscalations}
                onClick={handleRunEscalationCheck}
                className="h-8 text-xs gap-1.5 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                {isRunningEscalations ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BellRing className="w-3.5 h-3.5" />
                )}
                Run Escalation Check Now
              </Button>
            )}
          </div>
        </div>

        {/* Spreadsheet-Style Sheet Tabs Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {bdmSheets.map((sheet) => {
            const isActive = activeSheet?.id === sheet.id;
            return (
              <button
                key={sheet.id}
                type="button"
                onClick={() => reloadWorkspace(sheet.id)}
                className={`shrink-0 px-3.5 py-2 rounded-t-xl border text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${isActive
                  ? "bg-white dark:bg-[#0E131F] text-slate-950 dark:text-white border-slate-200 dark:border-slate-700 border-b-[#F0944D] border-b-2 shadow-xs"
                  : "bg-slate-100/70 dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 border-slate-200/70 dark:border-slate-800 hover:bg-white/80 dark:hover:bg-slate-800/80"
                  }`}
              >
                <Users className="w-3.5 h-3.5 text-[#F0944D]" />
                <span>{sheet.name}</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {sheet.entriesCount}
                </span>
              </button>
            );
          })}

          {commonSheet && (
            <button
              type="button"
              onClick={() => reloadWorkspace(commonSheet.id)}
              className={`shrink-0 px-3.5 py-2 rounded-t-xl border text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${activeSheet?.id === commonSheet.id
                ? "bg-rose-50/90 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-700 border-b-2 border-b-rose-600 shadow-xs"
                : "bg-rose-50/50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-900/50 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
            <span>{commonSheet.name}</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-rose-600 text-white">
              {missedCount}
            </span>
          </button>
        )}
      </div>

      {/* Main Sheet Container */}
      <div className="rounded-2xl rounded-tl-none bg-white/85 dark:bg-[#0E131F]/90 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800/80 shadow-xs">
        {/* Toolbar Filters & Export */}
        <div className="relative z-30 p-3.5 border-b border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/60 dark:bg-slate-900/40 rounded-tr-2xl">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search company, phone, remark..."
                  className="h-8 pl-8 text-xs bg-white dark:bg-slate-900"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="ALL">All Statuses</option>
                {FUNNEL_ENTRY_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="ALL">All Ticket Tiers</option>
                <option value="UP_TO_10K">Up to ₹10,000</option>
                <option value="10K_TO_50K">₹10,001 – ₹50,000</option>
                <option value="50K_TO_1L">₹50,001 – ₹1,00,000</option>
                <option value="ABOVE_1L">Above ₹1,00,000</option>
              </select>

              <select
                value={followUpFilter}
                onChange={(e) => setFollowUpFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="ALL">All Follow-Ups</option>
                <option value="DUE_TODAY">Due Today</option>
                <option value="MISSED">Missed</option>
                <option value="UPCOMING">Upcoming</option>
              </select>

              {bdmFilterOptions.length > 1 && (
                <select
                  value={bdmFilter}
                  onChange={(e) => setBdmFilter(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="ALL">All BDMs</option>
                  {bdmFilterOptions.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex items-center gap-1 text-xs">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  title="From Date"
                  className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  title="To Date"
                  className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeSheet && activeSheet.sheetType === "BDM_SHEET" && effectiveCanEditSheet && canCreateFunnel && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setIsAddRowOpen(true)}
                  className="h-8 text-xs gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Row
                </Button>
              )}

              {canExportFunnel && canBulkDeleteFunnel && selectedIds.size > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleExport(true)}
                  className="h-8 text-xs gap-1 border-[#F0944D]/50 text-[#C66318] dark:text-[#F0944D]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Selected ({selectedIds.size})
                </Button>
              )}

              {canExportFunnel && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleExport(false)}
                  className="h-8 text-xs gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Filtered ({filteredEntries.length})
                </Button>
              )}

              {canDeleteFunnel &&
                canManageWorkspace &&
                activeSheet &&
                activeSheet.sheetType === "BDM_SHEET" &&
                activeSheet.entriesCount === 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      const res = await deleteFunnelSheetAction(activeSheet.id);
                      if (res.success) {
                        toast.success("Empty tab removed.");
                        reloadWorkspace();
                      } else {
                        toast.error(res.error || "Cannot remove tab.");
                      }
                    }}
                    className="h-8 text-xs text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
            </div>
          </div>

          {/* Spreadsheet Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {canBulkDeleteFunnel && (
                    <th className="py-2.5 px-3 w-9">
                      <input
                        ref={(el) => {
                          if (el) {
                            const selectedCountOnView = filteredEntries.filter((e) =>
                              selectedIds.has(e.id)
                            ).length;
                            el.indeterminate =
                              selectedCountOnView > 0 &&
                              selectedCountOnView < filteredEntries.length;
                          }
                        }}
                        type="checkbox"
                        checked={
                          filteredEntries.length > 0 &&
                          filteredEntries.every((e) => selectedIds.has(e.id))
                        }
                        onChange={toggleSelectAll}
                        className="rounded border-slate-300 text-[#F0944D] cursor-pointer"
                      />
                    </th>
                  )}
                  {isCommonView && <th className="py-2.5 px-3">BDM &amp; Tier</th>}
                  <th className="py-2.5 px-3 min-w-[170px]">Company &amp; Contact</th>
                  <th className="py-2.5 px-3 min-w-[140px]">Number / Email</th>
                  <th className="py-2.5 px-3">City / State</th>
                  <th className="py-2.5 px-3 min-w-[150px]">Service Inquired</th>
                  <th className="py-2.5 px-3">Ticket Size</th>
                  {!isCommonView && (
                    <>
                      <th className="py-2.5 px-3">First Status</th>
                      <th className="py-2.5 px-3">TT</th>
                    </>
                  )}
                  <th className="py-2.5 px-3 min-w-[145px]">Status</th>
                  <th className="py-2.5 px-3 min-w-[145px]">Follow-Up Date</th>
                  <th className="py-2.5 px-3 min-w-[190px]">Remark</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canBulkDeleteFunnel ? 12 : 11}
                      className="py-12 px-4 text-center text-slate-400 dark:text-slate-500"
                    >
                      <div className="flex flex-col items-center gap-2">
                        <Filter className="w-7 h-7 opacity-40" />
                        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                          {isCommonView
                            ? "No missed follow-ups matching active filters."
                            : "No Sales Funnel entries in this tab yet."}
                        </p>
                        <p className="text-xs">
                          {canManageWorkspace && !isCommonView
                            ? "Use 'Import Funnel Sheet' to auto-route daily BDM leads or add rows manually."
                            : "Adjust your filters or check another tab."}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((entry) => {
                    const draft = getDraft(entry);
                    const tierMeta = getMissedEscalationTier(entry.ticketSize);
                    const isHighlighted = highlightedEntryId === entry.id;
                    const isDueToday =
                      entry.followUpDate === todayKey &&
                      entry.status !== "Converted" &&
                      entry.status !== "Not Interested";
                    const showNotInterestedInline = draft.status === "Not Interested";

                    return (
                      <tr
                        key={entry.id}
                        className={`align-top transition-colors ${isHighlighted
                          ? "bg-orange-50/90 dark:bg-orange-950/30 ring-1 ring-[#F0944D]"
                          : entry.isMissedFollowUp
                            ? "bg-rose-50/40 dark:bg-rose-950/15 hover:bg-rose-50/70"
                            : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          }`}
                      >
                        {canBulkDeleteFunnel && (
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedIds.has(entry.id)}
                              onChange={() => {
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(entry.id)) next.delete(entry.id);
                                  else next.add(entry.id);
                                  return next;
                                });
                              }}
                              className="rounded border-slate-300 text-[#F0944D] cursor-pointer"
                            />
                          </td>
                        )}

                        {isCommonView && (
                          <td className="py-2.5 px-3 space-y-1">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {entry.bdmName}
                            </div>
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${tierMeta.tier === "ABOVE_1L"
                                ? "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300"
                                : tierMeta.tier === "50K_TO_1L"
                                  ? "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950/60 dark:text-orange-300"
                                  : tierMeta.tier === "10K_TO_50K"
                                    ? "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300"
                                    : "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300"
                                }`}
                            >
                              {tierMeta.badge}
                            </Badge>
                          </td>
                        )}

                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-[#F0944D] shrink-0" />
                            <span>{entry.companyName}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {entry.contactPersonName}
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{entry.phone}</span>
                          </div>
                          {entry.email && (
                            <div className="text-[11px] text-slate-400 truncate max-w-[155px]">
                              {entry.email}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {entry.cityState || "—"}
                        </td>

                        <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200">
                          {entry.serviceInquired}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            ₹{entry.ticketSize.toLocaleString("en-IN")}
                          </span>
                        </td>

                        {!isCommonView && (
                          <>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                              {entry.firstStatus || "—"}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatTt(entry.talkTimeMinutes)}
                            </td>
                          </>
                        )}

                        {/* Status + Conditional Not Interested Reason */}
                        <td className="py-2.5 px-3 space-y-1.5">
                          <select
                            disabled={!canEditActiveSheet || savingRowId === entry.id}
                            value={draft.status}
                            onChange={(e) =>
                              updateRowDraft(entry, {
                                status: e.target.value as FunnelEntryStatus,
                              })
                            }
                            className={`w-full h-7 px-2 rounded-lg border text-xs font-semibold ${draft.status === "Converted"
                              ? "bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                              : draft.status === "Not Interested"
                                ? "bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                                : draft.status === "Interested" || draft.status === "Proposal Sent"
                                  ? "bg-sky-50 border-sky-300 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                              }`}
                          >
                            {FUNNEL_ENTRY_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>

                          {showNotInterestedInline && (
                            <div className="space-y-1">
                              <input
                                type="text"
                                disabled={!canEditActiveSheet}
                                value={draft.notInterestedReason}
                                onChange={(e) =>
                                  updateRowDraft(entry, {
                                    notInterestedReason: e.target.value,
                                  })
                                }
                                placeholder="Required: Not Interested Reason *"
                                className="w-full h-7 px-2 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/40 text-[11px] text-rose-900 dark:text-rose-200 placeholder:text-rose-400 focus:outline-none focus:ring-1 focus:ring-rose-500"
                              />
                            </div>
                          )}
                        </td>

                        {/* Follow-Up Date */}
                        <td className="py-2.5 px-3 space-y-1">
                          <input
                            type="date"
                            disabled={!canEditActiveSheet || savingRowId === entry.id}
                            value={draft.followUpDate}
                            onChange={(e) =>
                              updateRowDraft(entry, { followUpDate: e.target.value })
                            }
                            className={`w-full h-7 px-2 rounded-lg border text-xs ${entry.isMissedFollowUp
                              ? "border-rose-400 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200 font-semibold"
                              : isDueToday
                                ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200 font-semibold"
                                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              }`}
                          />
                          {entry.isMissedFollowUp && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600">
                              <AlertTriangle className="w-3 h-3" /> Missed ({tierMeta.audienceSummary})
                            </span>
                          )}
                          {!entry.isMissedFollowUp && isDueToday && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600">
                              <Clock className="w-3 h-3" /> Due Today
                            </span>
                          )}
                        </td>

                        {/* Remark */}
                        <td className="py-2.5 px-3 space-y-1">
                          <input
                            type="text"
                            disabled={!canEditActiveSheet || savingRowId === entry.id}
                            value={draft.remark}
                            onChange={(e) =>
                              updateRowDraft(entry, { remark: e.target.value })
                            }
                            placeholder={
                              showNotInterestedInline
                                ? "Required: Remark *"
                                : "Add follow-up remark..."
                            }
                            className={`w-full h-7 px-2 rounded-lg border text-xs ${showNotInterestedInline && draft.remark.trim().length < 2
                              ? "border-rose-300 dark:border-rose-700 bg-rose-50/40 dark:bg-rose-950/20"
                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              }`}
                          />
                          {draft.errorMsg && (
                            <p className="text-[10px] font-semibold text-rose-600">
                              {draft.errorMsg}
                            </p>
                          )}
                        </td>

                        {/* Row Actions */}
                        <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                          {canEditActiveSheet && draft.dirty && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={savingRowId === entry.id}
                              onClick={() => handleSaveRowDraft(entry)}
                              className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              {savingRowId === entry.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                "Save"
                              )}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            title="Inspect / Edit Entry"
                            onClick={() => openEntryModal(entry)}
                            className="h-7 w-7 p-0 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          {canManageWorkspace && canDeleteFunnel && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              title="Delete Row"
                              onClick={async () => {
                                const res = await deleteFunnelEntryAction(entry.id);
                                if (res.success) {
                                  toast.success("Entry deleted.");
                                  reloadWorkspace(activeSheet?.id);
                                } else {
                                  toast.error(res.error || "Delete failed.");
                                }
                              }}
                              className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Create New BDM Tab Modal */}
        <Dialog open={isAddSheetOpen} onOpenChange={setIsAddSheetOpen}>
          <DialogContent className="max-w-md bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">
                Create BDM Sales Funnel Tab
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Creates a dedicated tab and automatically shares edit access with the selected BDM.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Select BDM *</label>
                <select
                  value={newSheetBdmId}
                  onChange={(e) => {
                    setNewSheetBdmId(e.target.value);
                    const found = employees.find((emp) => emp.id === e.target.value);
                    if (found && !newSheetName) setNewSheetName(found.name);
                  }}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="">-- Choose BDM --</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.branch}) — {e.email}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Tab Display Name</label>
                <Input
                  value={newSheetName}
                  onChange={(e) => setNewSheetName(e.target.value)}
                  placeholder="e.g., Rahul Sharma"
                  className="h-9 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsAddSheetOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isCreatingSheet}
                onClick={handleCreateBdmSheet}
                className="bg-[#F0944D] hover:bg-[#d87c35] text-white"
              >
                {isCreatingSheet && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                Create Tab
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Share Sheet Multi-Select Modal */}
        <Dialog open={isShareModalOpen} onOpenChange={setIsShareModalOpen}>
          <DialogContent className="max-w-lg bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">
                Share Sheet: {activeSheet?.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Select teammates or reviewers who should have visibility into this sheet tab.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-1">
              <Input
                value={shareSearch}
                onChange={(e) => setShareSearch(e.target.value)}
                placeholder="Search employee name, email, or branch..."
                className="h-8 text-xs"
              />
              <div className="max-h-64 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                {employees
                  .filter((e) => {
                    const q = shareSearch.trim().toLowerCase();
                    if (!q) return true;
                    return `${e.name} ${e.email} ${e.branch} ${e.designation}`
                      .toLowerCase()
                      .includes(q);
                  })
                  .map((emp) => {
                    const checked = shareEmployeeIds.has(emp.id);
                    return (
                      <label
                        key={emp.id}
                        className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setShareEmployeeIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(emp.id)) next.delete(emp.id);
                                else next.add(emp.id);
                                return next;
                              });
                            }}
                            className="rounded border-slate-300 text-[#F0944D]"
                          />
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                              {emp.name}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {emp.designation} • {emp.branch}
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400">
                          {emp.systemRole}
                        </span>
                      </label>
                    );
                  })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsShareModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSavingShares}
                onClick={handleSaveShares}
                className="bg-[#F0944D] hover:bg-[#d87c35] text-white"
              >
                {isSavingShares && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                Save Sharing ({shareEmployeeIds.size})
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Branch Manager Assignment Modal */}
        <Dialog open={isBmModalOpen} onOpenChange={setIsBmModalOpen}>
          <DialogContent className="max-w-md bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">
                Assign Branch Manager for Escalations
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Tier 3 &amp; Tier 4 missed follow-ups auto-resolve the Branch Manager by branch &amp; designation, or you can link one explicitly here.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">BDM Employee</label>
                <select
                  value={bmTargetBdmId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBmTargetBdmId(id);
                    const found = employees.find((emp) => emp.id === id);
                    setBmManagerId(found?.branchManagerId || "");
                  }}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="">-- Select BDM --</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.branch})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Assigned Branch Manager</label>
                <select
                  value={bmManagerId}
                  onChange={(e) => setBmManagerId(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="">Auto-detect by Branch &amp; Designation</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} — {e.designation} ({e.branch})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsBmModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSavingBm}
                onClick={handleAssignBranchManager}
                className="bg-[#F0944D] hover:bg-[#d87c35] text-white"
              >
                {isSavingBm && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                Save Mapping
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Manual Add Row Modal */}
        <Dialog open={isAddRowOpen} onOpenChange={setIsAddRowOpen}>
          <DialogContent className="max-w-lg bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">
                Add Funnel Prospect ({activeSheet?.name})
              </DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
              <div>
                <label className="text-[11px] font-semibold">Company Name *</label>
                <Input
                  value={manualForm.companyName}
                  onChange={(e) =>
                    setManualForm((p) => ({ ...p, companyName: e.target.value }))
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold">Contact Person *</label>
                <Input
                  value={manualForm.contactPersonName}
                  onChange={(e) =>
                    setManualForm((p) => ({ ...p, contactPersonName: e.target.value }))
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold">Number *</label>
                <Input
                  value={manualForm.phone}
                  onChange={(e) => setManualForm((p) => ({ ...p, phone: e.target.value }))}
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold">Email</label>
                <Input
                  value={manualForm.email}
                  onChange={(e) => setManualForm((p) => ({ ...p, email: e.target.value }))}
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold">City / State</label>
                <Input
                  value={manualForm.cityState}
                  onChange={(e) =>
                    setManualForm((p) => ({ ...p, cityState: e.target.value }))
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold">Service Inquired *</label>
                <Input
                  value={manualForm.serviceInquired}
                  onChange={(e) =>
                    setManualForm((p) => ({ ...p, serviceInquired: e.target.value }))
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold">Ticket Size (₹)</label>
                <Input
                  type="number"
                  value={manualForm.ticketSize}
                  onChange={(e) =>
                    setManualForm((p) => ({ ...p, ticketSize: e.target.value }))
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold">Follow-Up Date</label>
                <Input
                  type="date"
                  value={manualForm.followUpDate}
                  onChange={(e) =>
                    setManualForm((p) => ({ ...p, followUpDate: e.target.value }))
                  }
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsAddRowOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isCreatingRow}
                onClick={handleCreateManualEntry}
                className="bg-[#F0944D] hover:bg-[#d87c35] text-white"
              >
                {isCreatingRow && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                Add Prospect
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Focused Entry Inspect / Working Column Drawer Modal */}
        <Dialog open={Boolean(editingEntry)} onOpenChange={(o) => !o && setEditingEntry(null)}>
          <DialogContent className="max-w-lg bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl">
            {editingEntry && (
              <>
                <DialogHeader>
                  <DialogTitle className="text-base font-bold flex items-center justify-between gap-2">
                    <span>{editingEntry.companyName}</span>
                    <Badge variant="outline" className="text-[11px]">
                      {getMissedEscalationTier(editingEntry.ticketSize).badge}
                    </Badge>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    {editingEntry.contactPersonName} • {editingEntry.phone} •{" "}
                    {editingEntry.serviceInquired} (₹
                    {editingEntry.ticketSize.toLocaleString("en-IN")})
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-3 py-2 text-xs">
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase block">BDM Owner</span>
                      <span className="font-semibold">{editingEntry.bdmName}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase block">
                        First Status &amp; Talk Time
                      </span>
                      <span className="font-semibold">
                        {editingEntry.firstStatus || "—"} ({formatTt(editingEntry.talkTimeMinutes)})
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold">Status</label>
                    <select
                      disabled={!canEditActiveSheet}
                      value={modalForm.status}
                      onChange={(e) => {
                        setModalError(null);
                        setModalForm((p) => ({
                          ...p,
                          status: e.target.value as FunnelEntryStatus,
                        }));
                      }}
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      {FUNNEL_ENTRY_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  {modalForm.status === "Not Interested" && (
                    <div className="space-y-1 p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800">
                      <label className="font-bold text-rose-700 dark:text-rose-300">
                        Not Interested Reason *
                      </label>
                      <Input
                        disabled={!canEditActiveSheet}
                        value={modalForm.notInterestedReason}
                        onChange={(e) => {
                          setModalError(null);
                          setModalForm((p) => ({
                            ...p,
                            notInterestedReason: e.target.value,
                          }));
                        }}
                        placeholder="Enter specific reason why prospect declined..."
                        className="h-8 text-xs bg-white dark:bg-slate-900 border-rose-300"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="font-semibold">Follow-Up Date</label>
                    <Input
                      type="date"
                      disabled={!canEditActiveSheet}
                      value={modalForm.followUpDate}
                      onChange={(e) =>
                        setModalForm((p) => ({ ...p, followUpDate: e.target.value }))
                      }
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold">
                      Remark {modalForm.status === "Not Interested" ? "*" : ""}
                    </label>
                    <textarea
                      rows={3}
                      disabled={!canEditActiveSheet}
                      value={modalForm.remark}
                      onChange={(e) => {
                        setModalError(null);
                        setModalForm((p) => ({ ...p, remark: e.target.value }));
                      }}
                      placeholder="Call summary, client feedback, or next step..."
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                  </div>

                  {modalError && (
                    <p className="text-xs font-semibold text-rose-600 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {modalError}
                    </p>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingEntry(null)}
                  >
                    Close
                  </Button>
                  {canEditActiveSheet && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingRowId === editingEntry.id}
                      onClick={handleSaveModal}
                      className="bg-[#F0944D] hover:bg-[#d87c35] text-white"
                    >
                      {savingRowId === editingEntry.id && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                      )}
                      Save Follow-Up
                    </Button>
                  )}
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>

        {/* Auto-Routed Daily CSV/XLSX Import Wizard */}
        {canImportFunnel && (
          <FunnelImportWizardModal
            open={isImportOpen}
            onOpenChange={setIsImportOpen}
            onImportSuccess={() => reloadWorkspace(activeSheet?.id)}
          />
        )}

        <SuperAdminBulkActionBar
          isSuperAdmin={canBulkDeleteFunnel}
          selectedCount={selectedIds.size}
          moduleName="Sales Funnel"
          onClear={() => setSelectedIds(new Set())}
          isDeleting={isBulkDeleting}
          onConfirmDelete={() =>
            runFunnelBulkDelete({
              moduleKey: "sales-funnel",
              idsToDelete: Array.from(selectedIds),
              onDeleted: (deletedIds) => {
                setEntries((prev) => prev.filter((item) => !deletedIds.includes(item.id)));
                setSelectedIds(new Set());
                router.refresh();
              },
            })
          }
        />
      </div>
    </PermissionGuard>
  );
}
