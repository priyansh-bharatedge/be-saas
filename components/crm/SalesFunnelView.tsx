"use client";

import { useState, useMemo, useTransition, useEffect, useRef } from "react";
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
  Clock,
  Users,
  Trash2,
  Pencil,
  Loader2,
  Building2,
  Phone,
  ShieldCheck,
  Filter,
  ChevronDown,
  Columns3,
  Star,
  Inbox,
  Check,
  Sparkles,
  HandHelping,
  MessageSquareText,
  RotateCcw,
  CalendarClock,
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
import FunnelColumnsModal from "@/components/crm/FunnelColumnsModal";
import FunnelUndoMassDeleteModal from "@/components/crm/FunnelUndoMassDeleteModal";
import FunnelHodApprovalsModal from "@/components/crm/FunnelHodApprovalsModal";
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
  SerializedFunnelColumn,
  SerializedFunnelSheet,
  SerializedFunnelEntry,
  PendingHodApprovalItem,
  FunnelEmployeeOption,
  getSalesFunnelWorkspaceAction,
  createBdmFunnelSheetAction,
  updateFunnelSheetSharesAction,
  deleteFunnelSheetAction,
  updateFunnelEntryAction,
  createManualFunnelEntryAction,
  claimOpenPoolLeadAction,
  deleteFunnelEntryAction,
  assignBdmBranchManagerAction,
  runSalesFunnelEscalationsAction,
} from "@/lib/actions/sales-funnel";

interface SalesFunnelViewProps {
  initialSheets: SerializedFunnelSheet[];
  initialColumns: SerializedFunnelColumn[];
  initialActiveSheet: SerializedFunnelSheet | null;
  initialEntries: SerializedFunnelEntry[];
  canManageWorkspace: boolean;
  canMassDeleteFunnel: boolean;
  canRunEscalations: boolean;
  canEditActiveSheet: boolean;
  canApproveExtendedFollowUp?: boolean;
  initialPendingHodApprovals?: PendingHodApprovalItem[];
  userFunnelRole: "ADMIN" | "HOD" | "BM" | "TL" | "BDM";
  currentUserId: string;
  initialHighValueCount: number;
  initialOpenPoolCount: number;
  initialMissedCount: number;
  initialDueTodayCount: number;
  employees: FunnelEmployeeOption[];
}

const STANDARD_FUNNEL_KEYS = new Set([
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

function formatIstShortDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function getDaysSinceYmdIst(ymd?: string | null): number | null {
  if (!ymd) return null;
  const todayKey = getTodayIstKey();
  const a = Date.parse(`${todayKey}T00:00:00Z`);
  const b = Date.parse(`${ymd}T00:00:00Z`);
  if (isNaN(a) || isNaN(b)) return null;
  return Math.floor((a - b) / (1000 * 60 * 60 * 24));
}

interface RowDraftState {
  companyName: string;
  contactPersonName: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  serviceInquired: string;
  ticketSize: number;
  status: FunnelEntryStatus;
  notInterestedReason: string;
  followUpDate: string;
  remark: string;
  tlRemark: string;
  bmRemark: string;
  hodRemark: string;
  customFields: Record<string, unknown>;
  dirty: boolean;
  errorMsg?: string;
}

export default function SalesFunnelView({
  initialSheets,
  initialColumns,
  initialActiveSheet,
  initialEntries,
  canManageWorkspace,
  canMassDeleteFunnel: initialCanMassDelete,
  canRunEscalations,
  canEditActiveSheet: initialCanEdit,
  canApproveExtendedFollowUp: initialCanApproveExtendedFollowUp = false,
  initialPendingHodApprovals = [],
  userFunnelRole,
  initialHighValueCount,
  initialOpenPoolCount,
  initialMissedCount,
  initialDueTodayCount,
  employees,
}: SalesFunnelViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const highlightedEntryId = searchParams.get("entryId");

  const [sheets, setSheets] = useState<SerializedFunnelSheet[]>(initialSheets);
  const [columns, setColumns] = useState<SerializedFunnelColumn[]>(initialColumns);
  const [activeSheet, setActiveSheet] = useState<SerializedFunnelSheet | null>(
    initialActiveSheet
  );
  const [entries, setEntries] = useState<SerializedFunnelEntry[]>(initialEntries);
  const [canEditActiveSheet, setCanEditActiveSheet] = useState(initialCanEdit);
  const [canMassDeleteFunnel, setCanMassDeleteFunnel] = useState(initialCanMassDelete);
  const [canApproveExtendedFollowUp, setCanApproveExtendedFollowUp] = useState(
    initialCanApproveExtendedFollowUp
  );
  const [pendingHodApprovals, setPendingHodApprovals] = useState<PendingHodApprovalItem[]>(
    initialPendingHodApprovals
  );
  const [isHodApprovalsOpen, setIsHodApprovalsOpen] = useState(
    () => Boolean(initialCanApproveExtendedFollowUp && searchParams.get("hodApprovals") === "1")
  );
  const [isUndoMassDeleteOpen, setIsUndoMassDeleteOpen] = useState(false);
  const [highValueCount, setHighValueCount] = useState(initialHighValueCount);
  const [openPoolCount, setOpenPoolCount] = useState(initialOpenPoolCount);
  const [missedCount, setMissedCount] = useState(initialMissedCount);
  const [dueTodayCount, setDueTodayCount] = useState(initialDueTodayCount);
  const [isPending, startTransition] = useTransition();

  // Sheet Selector Dropdown state
  const [isSheetMenuOpen, setIsSheetMenuOpen] = useState(false);
  const [sheetSearch, setSheetSearch] = useState("");
  const sheetMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        sheetMenuRef.current &&
        !sheetMenuRef.current.contains(event.target as Node)
      ) {
        setIsSheetMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [tierFilter, setTierFilter] = useState<string>("ALL");
  const [followUpFilter, setFollowUpFilter] = useState<string>("ALL");
  const [bdmFilter, setBdmFilter] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  // Permissions & Bulk Delete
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
  const [claimingRowId, setClaimingRowId] = useState<string | null>(null);

  // Modals
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isColumnsModalOpen, setIsColumnsModalOpen] = useState(false);
  const [isAddSheetOpen, setIsAddSheetOpen] = useState(false);
  const [newSheetBdmId, setNewSheetBdmId] = useState("");
  const [newSheetName, setNewSheetName] = useState("");
  const [isCreatingSheet, setIsCreatingSheet] = useState(false);

  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareSearch, setShareSearch] = useState("");
  const [shareEmployeeIds, setShareEmployeeIds] = useState<Set<string>>(new Set());
  const [shareWithAllSalesFlag, setShareWithAllSalesFlag] = useState(false);
  const [isSavingShares, setIsSavingShares] = useState(false);

  const [isAddRowOpen, setIsAddRowOpen] = useState(false);
  const [manualValues, setManualValues] = useState<Record<string, string>>({
    status: "Pending",
  });
  const [manualNotInterestedReason, setManualNotInterestedReason] = useState("");
  const [isCreatingRow, setIsCreatingRow] = useState(false);

  // Drawer / Modal for Quick Edit & Collaborative Remarks
  const [editingEntry, setEditingEntry] = useState<SerializedFunnelEntry | null>(null);
  const [modalForm, setModalForm] = useState<{
    status: FunnelEntryStatus;
    notInterestedReason: string;
    followUpDate: string;
    ticketSize: string;
    city: string;
    state: string;
    remark: string;
    tlRemark: string;
    bmRemark: string;
    hodRemark: string;
    customFields: Record<string, unknown>;
  }>({
    status: "Pending",
    notInterestedReason: "",
    followUpDate: "",
    ticketSize: "0",
    city: "",
    state: "",
    remark: "",
    tlRemark: "",
    bmRemark: "",
    hodRemark: "",
    customFields: {},
  });
  const [modalError, setModalError] = useState<string | null>(null);

  // Branch Manager Link modal
  const [isBmModalOpen, setIsBmModalOpen] = useState(false);
  const [bmTargetBdmId, setBmTargetBdmId] = useState("");
  const [bmManagerId, setBmManagerId] = useState("");
  const [isSavingBm, setIsSavingBm] = useState(false);

  const [isRunningEscalations, setIsRunningEscalations] = useState(false);

  const reloadWorkspace = (sheetId?: string) => {
    startTransition(async () => {
      const targetId = sheetId || activeSheet?.id;
      const res = await getSalesFunnelWorkspaceAction({ sheetId: targetId });
      if (res.success && res.data) {
        setSheets(res.data.sheets);
        setColumns(res.data.columns);
        setActiveSheet(res.data.activeSheet);
        setEntries(res.data.entries);
        setCanEditActiveSheet(res.data.canEditActiveSheet);
        setCanMassDeleteFunnel(res.data.canMassDeleteFunnel);
        setCanApproveExtendedFollowUp(res.data.canApproveExtendedFollowUp);
        setPendingHodApprovals(res.data.pendingHodApprovals || []);
        setHighValueCount(res.data.highValueCount);
        setOpenPoolCount(res.data.openPoolCount);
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
  const visibleColumns = useMemo(
    () => columns.filter((col) => col.isVisible),
    [columns]
  );
  const customColumns = useMemo(
    () => columns.filter((col) => !STANDARD_FUNNEL_KEYS.has(col.key)),
    [columns]
  );

  // Categorized sheets for dropdown + Open Sheet pill
  const highValueSheet = useMemo(
    () => sheets.find((s) => s.sheetType === "HIGH_VALUE_COMMON") || null,
    [sheets]
  );
  const openPoolSheet = useMemo(
    () => sheets.find((s) => s.sheetType === "OPEN_POOL") || null,
    [sheets]
  );
  const bdmSheets = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    return sheets
      .filter((s) => s.sheetType === "BDM_SHEET")
      .filter((s) => {
        if (!q) return true;
        return `${s.name} ${s.ownerBdmEmail || ""} ${s.ownerBdmBranch || ""}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [sheets, sheetSearch]);

  const isHighValueView = activeSheet?.sheetType === "HIGH_VALUE_COMMON";
  const isOpenPoolView = activeSheet?.sheetType === "OPEN_POOL";

  // Filtered entries
  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (q) {
        const cfText = Object.values(entry.customFields || {})
          .map((v) => String(v ?? ""))
          .join(" ");
        const hay = `${entry.companyName} ${entry.contactPersonName} ${entry.phone} ${entry.email || ""
          } ${entry.city || ""} ${entry.state || ""} ${entry.serviceInquired} ${entry.remark || ""
          } ${entry.tlRemark || ""} ${entry.bmRemark || ""} ${entry.hodRemark || ""} ${entry.bdmName
          } ${entry.bdmEmail} ${cfText}`.toLowerCase();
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
      companyName: entry.companyName,
      contactPersonName: entry.contactPersonName,
      phone: entry.phone,
      email: entry.email || "",
      city: entry.city || "",
      state: entry.state || "",
      serviceInquired: entry.serviceInquired,
      ticketSize: entry.ticketSize,
      status: (FUNNEL_ENTRY_STATUSES.includes(entry.status as FunnelEntryStatus)
        ? entry.status
        : "Pending") as FunnelEntryStatus,
      notInterestedReason: entry.notInterestedReason || "",
      followUpDate: entry.followUpDate || "",
      remark: entry.remark || "",
      tlRemark: entry.tlRemark || "",
      bmRemark: entry.bmRemark || "",
      hodRemark: entry.hodRemark || "",
      customFields: { ...(entry.customFields || {}) },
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
            errorMsg: "BDM Remark is required along with Not Interested Reason.",
          },
        }));
        toast.error("BDM Remark is mandatory when marking a prospect Not Interested.");
        return;
      }
    }

    for (const col of visibleColumns) {
      if (col.key === "bdmEmail" || !col.isRequired) continue;
      let val = "";
      if (STANDARD_FUNNEL_KEYS.has(col.key)) {
        val = String(
          (draft as unknown as Record<string, unknown>)[col.key] ?? ""
        ).trim();
      } else {
        val = String(draft.customFields?.[col.key] ?? "").trim();
      }
      if (!val) {
        setDrafts((prev) => ({
          ...prev,
          [entry.id]: {
            ...draft,
            errorMsg: `${col.label} is required before saving.`,
          },
        }));
        toast.error(`${col.label} is required.`);
        return;
      }
    }

    setSavingRowId(entry.id);
    try {
      const res = await updateFunnelEntryAction({
        entryId: entry.id,
        companyName: draft.companyName.trim(),
        contactPersonName: draft.contactPersonName.trim(),
        phone: draft.phone.trim(),
        email: draft.email.trim() || null,
        city: draft.city.trim() || null,
        state: draft.state.trim() || null,
        serviceInquired: draft.serviceInquired.trim(),
        ticketSize: Number(draft.ticketSize || 0),
        status: draft.status,
        notInterestedReason:
          draft.status === "Not Interested" ? draft.notInterestedReason.trim() : null,
        followUpDate: draft.followUpDate || null,
        remark: draft.remark.trim() || null,
        tlRemark: draft.tlRemark.trim() || null,
        bmRemark: draft.bmRemark.trim() || null,
        hodRemark: draft.hodRemark.trim() || null,
        customFields: draft.customFields,
      });

      if (!res.success || !res.data) {
        toast.error(res.error || "Failed to save changes.");
        return;
      }

      toast.success(
        `Updated ${draft.companyName || draft.contactPersonName || entry.companyName || entry.contactPersonName || "Prospect"}`
      );
      if (res.notice) {
        toast.info(res.notice);
      }
      reloadWorkspace(activeSheet?.id);
    } catch {
      toast.error("Network error saving entry.");
    } finally {
      setSavingRowId(null);
    }
  };

  const handleClaimOpenPoolLead = async (entry: SerializedFunnelEntry) => {
    setClaimingRowId(entry.id);
    try {
      const res = await claimOpenPoolLeadAction(entry.id);
      if (!res.success || !res.data) {
        toast.error(res.error || "Failed to claim Open Sheet lead.");
        return;
      }
      toast.success(
        `Claimed "${entry.companyName || entry.contactPersonName || "Prospect"}" into your BDM Sheet!`
      );
      reloadWorkspace(res.data.newSheetId);
    } catch {
      toast.error("Network error claiming lead.");
    } finally {
      setClaimingRowId(null);
    }
  };

  const openEntryModal = (entry: SerializedFunnelEntry) => {
    const draft = getDraft(entry);
    setEditingEntry(entry);
    setModalForm({
      status: draft.status,
      notInterestedReason: draft.notInterestedReason,
      followUpDate: draft.followUpDate,
      ticketSize: String(draft.ticketSize ?? 0),
      city: draft.city,
      state: draft.state,
      remark: draft.remark,
      tlRemark: draft.tlRemark,
      bmRemark: draft.bmRemark,
      hodRemark: draft.hodRemark,
      customFields: { ...(draft.customFields || {}) },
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
        setModalError("BDM Remark is mandatory when Status is Not Interested.");
        return;
      }
    }

    setSavingRowId(editingEntry.id);
    try {
      const res = await updateFunnelEntryAction({
        entryId: editingEntry.id,
        ticketSize: Number(modalForm.ticketSize || 0),
        city: modalForm.city.trim() || null,
        state: modalForm.state.trim() || null,
        status: modalForm.status,
        notInterestedReason:
          modalForm.status === "Not Interested"
            ? modalForm.notInterestedReason.trim()
            : null,
        followUpDate: modalForm.followUpDate || null,
        remark: modalForm.remark.trim() || null,
        tlRemark: modalForm.tlRemark.trim() || null,
        bmRemark: modalForm.bmRemark.trim() || null,
        hodRemark: modalForm.hodRemark.trim() || null,
        customFields: modalForm.customFields,
      });
      if (!res.success) {
        setModalError(res.error || "Failed to update entry.");
        return;
      }
      toast.success("Prospect & collaborative notes saved.");
      if (res.notice) {
        toast.info(res.notice);
      }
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
        `Checked ${s.checkedEntries} active rows • ${s.remindersSent} due-today reminders • ${s.movedToOpenPool} moved to Open Sheet (${s.notificationsCreated} alerts sent).`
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
    setShareWithAllSalesFlag(Boolean(activeSheet.shareWithAllSales));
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
        shareWithAllSales:
          activeSheet.sheetType === "OPEN_POOL" ? shareWithAllSalesFlag : undefined,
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

    const exportRows = source.map((e) => {
      const row: Record<string, unknown> = {
        "BDM Name": e.bdmName,
      };
      for (const col of visibleColumns) {
        if (STANDARD_FUNNEL_KEYS.has(col.key)) {
          const val = (e as unknown as Record<string, unknown>)[col.key];
          row[col.label] = val ?? "";
        } else {
          row[col.label] = e.customFields?.[col.key] ?? "";
        }
      }
      row["Escalation Tier"] = getMissedEscalationTier(e.ticketSize).badge;
      row["Not Interested Reason"] = e.notInterestedReason || "";
      row["Missed Follow-Up"] = e.isMissedFollowUp ? "Yes" : "No";
      row["In Open Pool"] = e.isOpenPool ? "Yes" : "No";
      row["Previous BDM"] = e.previousBdmName || "";
      row["Claimed By"] = e.claimedByBdmName || "";
      row["TL Remark"] = e.tlRemark || "";
      row["BM Remark"] = e.bmRemark || "";
      row["HOD Remark"] = e.hodRemark || "";
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SalesFunnel");
    XLSX.writeFile(
      wb,
      `${(activeSheet?.name || "Sales_Funnel").replace(/[^a-zA-Z0-9_-]/g, "_")}_Export.xlsx`
    );
  };

  const addRowColumns = useMemo(
    () => visibleColumns.filter((col) => col.key !== "bdmEmail"),
    [visibleColumns]
  );

  const handleCreateManualEntry = async () => {
    if (!activeSheet || activeSheet.sheetType !== "BDM_SHEET") return;

    for (const col of addRowColumns) {
      if (col.isRequired && !(manualValues[col.key] || "").trim()) {
        toast.error(`${col.label} is required.`);
        return;
      }
    }

    const chosenStatus = (manualValues.status || "Pending") as FunnelEntryStatus;
    if (chosenStatus === "Not Interested") {
      if (manualNotInterestedReason.trim().length < 2) {
        toast.error("Not Interested Reason is required when Status is Not Interested.");
        return;
      }
      if ((manualValues.remark || "").trim().length < 2) {
        toast.error("Remark is required when marking a prospect Not Interested.");
        return;
      }
    }

    const customFields: Record<string, unknown> = {};
    for (const col of addRowColumns) {
      if (!STANDARD_FUNNEL_KEYS.has(col.key)) {
        const val = (manualValues[col.key] || "").trim();
        if (val) customFields[col.key] = val;
      }
    }

    setIsCreatingRow(true);
    try {
      const res = await createManualFunnelEntryAction({
        sheetId: activeSheet.id,
        companyName: manualValues.companyName || "",
        contactPersonName: manualValues.contactPersonName || "",
        phone: manualValues.phone || "",
        email: manualValues.email || "",
        city: manualValues.city || "",
        state: manualValues.state || "",
        serviceInquired: manualValues.serviceInquired || "",
        ticketSize: manualValues.ticketSize || "",
        status: chosenStatus,
        notInterestedReason:
          chosenStatus === "Not Interested" ? manualNotInterestedReason.trim() : "",
        followUpDate: manualValues.followUpDate || "",
        remark: manualValues.remark || "",
        customFields,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to add funnel prospect.");
        return;
      }
      toast.success("Prospect added to sheet.");
      if (res.notice) {
        toast.info(res.notice);
      }
      setIsAddRowOpen(false);
      setManualValues({ status: "Pending" });
      setManualNotInterestedReason("");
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

  // Determines which remark field is edited directly inline based on active user's role in Common view
  const getPrimaryRemarkKeyForInline = (): "remark" | "tlRemark" | "bmRemark" | "hodRemark" => {
    if (isHighValueView) {
      if (userFunnelRole === "TL") return "tlRemark";
      if (userFunnelRole === "BM") return "bmRemark";
      if (userFunnelRole === "HOD") return "hodRemark";
    }
    return "remark";
  };

  const renderDynamicCell = (col: SerializedFunnelColumn, entry: SerializedFunnelEntry) => {
    const draft = getDraft(entry);
    const tierMeta = getMissedEscalationTier(draft.ticketSize ?? entry.ticketSize);
    const editableCell = effectiveCanEditSheet && !isOpenPoolView;

    switch (col.key) {
      case "bdmEmail":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[165px]">
            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {entry.bdmName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
              {entry.bdmEmail}
            </div>
            <Badge
              variant="outline"
              className={`mt-1 text-[10px] ${tierMeta.tier === "ABOVE_1L"
                ? "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300"
                : tierMeta.tier === "50K_TO_1L"
                  ? "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950/60 dark:text-orange-300"
                  : tierMeta.tier === "10K_TO_50K"
                    ? "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300"
                    : "bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300"
                }`}
            >
              {tierMeta.badge}
            </Badge>
          </td>
        );

      case "contactPersonName":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[140px]">
            {editableCell && !isHighValueView ? (
              <input
                type="text"
                value={draft.contactPersonName}
                placeholder="—"
                onChange={(e) =>
                  updateRowDraft(entry, { contactPersonName: e.target.value })
                }
                className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              />
            ) : (
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {entry.contactPersonName || "—"}
              </span>
            )}
          </td>
        );

      case "companyName":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[165px]">
            {editableCell && !isHighValueView ? (
              <div className="flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[#F0944D] shrink-0" />
                <input
                  type="text"
                  value={draft.companyName}
                  placeholder="—"
                  onChange={(e) => updateRowDraft(entry, { companyName: e.target.value })}
                  className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                />
              </div>
            ) : (
              <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[#F0944D] shrink-0" />
                <span>{entry.companyName || "—"}</span>
              </div>
            )}
          </td>
        );

      case "phone":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[125px]">
            {editableCell && !isHighValueView ? (
              <input
                type="tel"
                value={draft.phone}
                placeholder="—"
                onChange={(e) => updateRowDraft(entry, { phone: e.target.value })}
                className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
              />
            ) : (
              <div className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1 font-mono">
                <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                <span>{entry.phone || "—"}</span>
              </div>
            )}
          </td>
        );

      case "email":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[155px]">
            {editableCell && !isHighValueView ? (
              <input
                type="email"
                value={draft.email}
                placeholder="client@email.com"
                onChange={(e) => updateRowDraft(entry, { email: e.target.value })}
                className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            ) : (
              <span className="text-slate-600 dark:text-slate-300 truncate block max-w-[170px]">
                {entry.email || "—"}
              </span>
            )}
          </td>
        );

      case "city":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[115px]">
            {editableCell ? (
              <input
                type="text"
                value={draft.city}
                placeholder="City"
                onChange={(e) => updateRowDraft(entry, { city: e.target.value })}
                className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            ) : (
              <span className="text-slate-600 dark:text-slate-300">
                {entry.city || "—"}
              </span>
            )}
          </td>
        );

      case "state":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[115px]">
            {editableCell ? (
              <input
                type="text"
                value={draft.state}
                placeholder="State"
                onChange={(e) => updateRowDraft(entry, { state: e.target.value })}
                className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            ) : (
              <span className="text-slate-600 dark:text-slate-300">
                {entry.state || "—"}
              </span>
            )}
          </td>
        );

      case "serviceInquired":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[155px]">
            {editableCell && !isHighValueView ? (
              <input
                type="text"
                value={draft.serviceInquired}
                onChange={(e) =>
                  updateRowDraft(entry, { serviceInquired: e.target.value })
                }
                className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              />
            ) : (
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {entry.serviceInquired}
              </span>
            )}
            {(entry.firstStatus || entry.talkTimeMinutes > 0) && (
              <div className="text-[10px] text-slate-400 mt-0.5">
                {entry.firstStatus || "Dialed"} • TT {formatTt(entry.talkTimeMinutes)}
              </div>
            )}
          </td>
        );

      case "ticketSize":
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[120px] whitespace-nowrap">
            {editableCell ? (
              <div className="space-y-1">
                <input
                  type="number"
                  min={0}
                  value={draft.ticketSize}
                  onChange={(e) =>
                    updateRowDraft(entry, {
                      ticketSize: Math.max(0, Number(e.target.value || 0)),
                    })
                  }
                  className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
                />
                <div className="text-[10px] text-slate-400">
                  {tierMeta.audienceSummary}
                </div>
              </div>
            ) : (
              <div>
                <span className="font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  ₹{entry.ticketSize.toLocaleString("en-IN")}
                </span>
                <div className="text-[10px] text-slate-400">{tierMeta.audienceSummary}</div>
              </div>
            )}
          </td>
        );

      case "status": {
        const showNotInterestedInline = draft.status === "Not Interested";
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[150px] space-y-1.5">
            <select
              disabled={!editableCell || savingRowId === entry.id}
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
              <input
                type="text"
                disabled={!editableCell}
                value={draft.notInterestedReason}
                onChange={(e) =>
                  updateRowDraft(entry, {
                    notInterestedReason: e.target.value,
                  })
                }
                placeholder="Required: Not Interested Reason *"
                className="w-full h-7 px-2 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/40 text-[11px] text-rose-900 dark:text-rose-200 placeholder:text-rose-400 focus:outline-none focus:ring-1 focus:ring-rose-500"
              />
            )}
          </td>
        );
      }

      case "followUpDate": {
        const isClosed =
          entry.status === "Converted" || entry.status === "Not Interested";
        const isDueToday = entry.followUpDate === todayKey && !isClosed;
        const daysPast = !isClosed ? getDaysSinceYmdIst(entry.followUpDate) : null;
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[145px] space-y-1">
            <input
              type="date"
              disabled={!editableCell || savingRowId === entry.id}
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
                <AlertTriangle className="w-3 h-3" />
                Missed{daysPast && daysPast > 0 ? ` (${daysPast}d ago)` : ""}
              </span>
            )}
            {!entry.isMissedFollowUp && isDueToday && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600">
                <Clock className="w-3 h-3" /> Due Today
              </span>
            )}
            {entry.followUpApprovalStatus === "PENDING_HOD" && (
              <span
                title={`Requested >14d follow-up (${entry.requestedFollowUpDate || entry.followUpDate || "N/A"}) — waiting on Sales HOD approval (auto-rotates after 3 days if unapproved)`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100/90 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-800 text-[10px] font-bold text-amber-800 dark:text-amber-300"
              >
                <CalendarClock className="w-3 h-3 shrink-0" />
                Pending HOD Approval
              </span>
            )}
            {entry.followUpApprovalStatus === "APPROVED" && (
              <span
                title={`Protected until ${entry.approvedFollowUpDate || entry.followUpDate || "N/A"} • Approved by ${entry.followUpReviewedByName || "Sales HOD"}`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-100/90 dark:bg-emerald-950/50 border border-emerald-300/80 dark:border-emerald-800 text-[10px] font-bold text-emerald-800 dark:text-emerald-300"
              >
                <ShieldCheck className="w-3 h-3 shrink-0" />
                HOD Approved (Protected)
              </span>
            )}
          </td>
        );
      }

      case "remark": {
        const primaryKey = getPrimaryRemarkKeyForInline();
        const roleLabelMap = {
          remark: "BDM Remark",
          tlRemark: "TL Remark",
          bmRemark: "BM Remark",
          hodRemark: "HOD Remark",
        } as const;
        const showNotInterestedRequired =
          draft.status === "Not Interested" && primaryKey === "remark";

        const siblingChips: Array<{ role: string; text: string; tone: string }> = [];
        if (primaryKey !== "remark" && draft.remark) {
          siblingChips.push({
            role: "BDM",
            text: draft.remark,
            tone: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300",
          });
        }
        if (primaryKey !== "tlRemark" && draft.tlRemark) {
          siblingChips.push({
            role: "TL",
            text: draft.tlRemark,
            tone: "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300",
          });
        }
        if (primaryKey !== "bmRemark" && draft.bmRemark) {
          siblingChips.push({
            role: "BM",
            text: draft.bmRemark,
            tone: "bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300",
          });
        }
        if (primaryKey !== "hodRemark" && draft.hodRemark) {
          siblingChips.push({
            role: "HOD",
            text: draft.hodRemark,
            tone: "bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300",
          });
        }

        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[215px] space-y-1">
            <input
              type="text"
              disabled={!editableCell || savingRowId === entry.id}
              value={draft[primaryKey]}
              onChange={(e) =>
                updateRowDraft(entry, { [primaryKey]: e.target.value })
              }
              placeholder={
                showNotInterestedRequired
                  ? "Required: BDM Remark *"
                  : `Add ${roleLabelMap[primaryKey]}...`
              }
              className={`w-full h-7 px-2 rounded-lg border text-xs ${showNotInterestedRequired && draft.remark.trim().length < 2
                ? "border-rose-300 dark:border-rose-700 bg-rose-50/40 dark:bg-rose-950/20"
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                }`}
            />
            {siblingChips.length > 0 && (
              <div className="flex flex-col gap-0.5">
                {siblingChips.map((c) => (
                  <div
                    key={c.role}
                    className={`px-1.5 py-0.5 rounded text-[10px] truncate max-w-[230px] ${c.tone}`}
                    title={`${c.role}: ${c.text}`}
                  >
                    <span className="font-bold mr-1">{c.role}:</span>
                    {c.text}
                  </div>
                ))}
              </div>
            )}
            {entry.remarkUpdatedAt && (
              <div className="text-[10px] text-slate-400">
                Remark updated {formatIstShortDate(entry.remarkUpdatedAt)}
              </div>
            )}
            {draft.errorMsg && (
              <p className="text-[10px] font-semibold text-rose-600">{draft.errorMsg}</p>
            )}
          </td>
        );
      }

      default: {
        const cfVal = String(draft.customFields?.[col.key] ?? "");
        return (
          <td key={col.id} className="py-2.5 px-3 min-w-[140px]">
            {editableCell ? (
              col.fieldType === "SELECT" ? (
                <select
                  value={cfVal}
                  onChange={(e) =>
                    updateRowDraft(entry, {
                      customFields: {
                        ...draft.customFields,
                        [col.key]: e.target.value,
                      },
                    })
                  }
                  className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="">-- Select --</option>
                  {(col.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={
                    col.fieldType === "NUMBER"
                      ? "number"
                      : col.fieldType === "DATE"
                        ? "date"
                        : col.fieldType === "EMAIL"
                          ? "email"
                          : col.fieldType === "PHONE"
                            ? "tel"
                            : "text"
                  }
                  value={cfVal}
                  onChange={(e) =>
                    updateRowDraft(entry, {
                      customFields: {
                        ...draft.customFields,
                        [col.key]: e.target.value,
                      },
                    })
                  }
                  placeholder={col.label}
                  className="w-full h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              )
            ) : (
              <span className="text-slate-600 dark:text-slate-300">
                {cfVal || "—"}
              </span>
            )}
          </td>
        );
      }
    }
  };

  return (
    <PermissionGuard product="CRM" moduleKey="sales_funnel">
      <div className="space-y-4">
        {/* Top Action & Stats Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 p-4 rounded-2xl bg-white/80 dark:bg-[#0E131F]/90 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800/80 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 flex items-center gap-1.5 text-xs">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span className="font-semibold text-amber-800 dark:text-amber-300">
                Due Today: {dueTodayCount}
              </span>
            </div>

            <div className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-800/60 flex items-center gap-1.5 text-xs">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
              <span className="font-semibold text-rose-800 dark:text-rose-300">
                Missed: {missedCount}
              </span>
            </div>

            <div className="px-3 py-1.5 rounded-xl bg-[#ACCAD5]/25 dark:bg-slate-800/70 border border-[#ACCAD5]/60 dark:border-slate-700 flex items-center gap-1.5 text-xs">
              <Star className="w-3.5 h-3.5 text-[#F0944D]" />
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                High-Value (&gt;₹10K): {highValueCount}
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
                  onClick={() => setIsColumnsModalOpen(true)}
                  className="h-8 text-xs gap-1.5"
                >
                  <Columns3 className="w-3.5 h-3.5 text-[#F0944D]" />
                  Manage Columns
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setIsAddSheetOpen(true)}
                  className="h-8 text-xs gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New BDM Sheet
                </Button>

                {activeSheet && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleOpenShareModal}
                    className={`h-8 text-xs gap-1.5 ${isOpenPoolView
                      ? "border-[#F0944D]/60 bg-[#F0944D]/10 text-[#C66318] dark:text-[#F0944D]"
                      : ""
                      }`}
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#588594]" />
                    {isOpenPoolView
                      ? `Share Open Sheet (${activeSheet.shareWithAllSales
                        ? "All Sales"
                        : activeSheet.sharedWithEmployeeIds.length
                      })`
                      : `Share Sheet (${activeSheet.sharedWithEmployeeIds.length})`}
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

            {canApproveExtendedFollowUp && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setIsHodApprovalsOpen(true)}
                className={`h-8 text-xs font-semibold gap-1.5 ${
                  pendingHodApprovals.length > 0
                    ? "border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 hover:bg-amber-100"
                    : "border-slate-200 dark:border-slate-700"
                }`}
              >
                <CalendarClock className="w-3.5 h-3.5 text-[#F0944D]" />
                <span>HOD Approvals</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                    pendingHodApprovals.length > 0
                      ? "bg-[#F0944D] text-white"
                      : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                  }`}
                >
                  {pendingHodApprovals.length}
                </span>
              </Button>
            )}

            {canMassDeleteFunnel && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setIsUndoMassDeleteOpen(true)}
                className="h-8 text-xs font-semibold gap-1.5 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Undo / Mass Delete
              </Button>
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

        {/* Phase 3: Clean Sheet Selector Dropdown + Pinned Open Sheet Pill */}
        <div className="relative z-40 flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-white/80 dark:bg-[#0E131F]/90 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800/80 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Searchable Sheet Selector Dropdown */}
            <div ref={sheetMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsSheetMenuOpen((prev) => !prev)}
                className="h-10 min-w-[280px] sm:min-w-[340px] px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-[#ACCAD5] dark:border-slate-700 hover:border-[#F0944D] transition-colors flex items-center justify-between gap-3 text-left shadow-2xs cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {activeSheet?.sheetType === "HIGH_VALUE_COMMON" ? (
                    <Star className="w-4 h-4 text-[#F0944D] shrink-0" />
                  ) : activeSheet?.sheetType === "OPEN_POOL" ? (
                    <Inbox className="w-4 h-4 text-rose-500 shrink-0" />
                  ) : (
                    <Users className="w-4 h-4 text-[#588594] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {activeSheet?.name || "Select Sales Funnel Sheet"}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {activeSheet?.sheetType === "HIGH_VALUE_COMMON"
                        ? "Common Tiered Sheet (TL / BM / HOD)"
                        : activeSheet?.sheetType === "OPEN_POOL"
                          ? "3-Day Inactive Unclaimed Pool"
                          : activeSheet?.ownerBdmEmail || "Personal BDM Sheet"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {activeSheet && (
                    <Badge
                      variant="outline"
                      className="text-[10px] font-bold bg-[#EBF3F6] dark:bg-slate-800 border-[#ACCAD5]/60 dark:border-slate-700"
                    >
                      {activeSheet.sheetType === "HIGH_VALUE_COMMON"
                        ? highValueCount
                        : activeSheet.sheetType === "OPEN_POOL"
                          ? openPoolCount
                          : activeSheet.entriesCount}
                    </Badge>
                  )}
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform ${isSheetMenuOpen ? "rotate-180" : ""
                      }`}
                  />
                </div>
              </button>

              {isSheetMenuOpen && (
                <div className="absolute left-0 top-11 w-[340px] sm:w-[400px] z-50 rounded-2xl bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
                  <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <Input
                        value={sheetSearch}
                        onChange={(e) => setSheetSearch(e.target.value)}
                        placeholder="Search BDM sheet by name, email, branch..."
                        className="h-8 pl-8 text-xs bg-white dark:bg-slate-900"
                        autoFocus
                      />
                    </div>
                  </div>

                  <div className="max-h-[340px] overflow-y-auto p-1.5 space-y-2">
                    {/* Group 1: Common Sheets */}
                    {highValueSheet && (
                      <div className="space-y-1">
                        <div className="px-2.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Common Sheets
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsSheetMenuOpen(false);
                            reloadWorkspace(highValueSheet.id);
                          }}
                          className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${activeSheet?.id === highValueSheet.id
                            ? "bg-[#F0944D]/15 text-[#C66318] dark:text-[#F0944D] border border-[#F0944D]/40"
                            : "hover:bg-slate-100/80 dark:hover:bg-slate-800/60"
                            }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Star className="w-4 h-4 text-[#F0944D] shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">
                                {highValueSheet.name}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                Immediate &gt;₹10K Leads • Tier Scoped
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F0944D] text-white">
                              {highValueCount}
                            </span>
                            {activeSheet?.id === highValueSheet.id && (
                              <Check className="w-3.5 h-3.5 text-[#F0944D]" />
                            )}
                          </div>
                        </button>
                      </div>
                    )}

                    {/* Group 2: BDM Sheets */}
                    <div className="space-y-1">
                      <div className="px-2.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                        <span>BDM Sheets ({bdmSheets.length})</span>
                      </div>
                      {bdmSheets.length === 0 ? (
                        <div className="py-4 text-center text-xs text-slate-400">
                          No matching BDM sheets found.
                        </div>
                      ) : (
                        bdmSheets.map((sheet) => {
                          const isSelected = activeSheet?.id === sheet.id;
                          return (
                            <button
                              key={sheet.id}
                              type="button"
                              onClick={() => {
                                setIsSheetMenuOpen(false);
                                reloadWorkspace(sheet.id);
                              }}
                              className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${isSelected
                                ? "bg-[#EBF3F6] dark:bg-slate-800 text-slate-900 dark:text-white border border-[#ACCAD5]"
                                : "hover:bg-slate-100/70 dark:hover:bg-slate-800/50"
                                }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate">
                                  {sheet.name}
                                </div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                  {sheet.ownerBdmEmail}
                                  {sheet.ownerBdmBranch ? ` • ${sheet.ownerBdmBranch}` : ""}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                  {sheet.entriesCount}
                                </span>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-[#588594]" />
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Pinned Open Sheet Pill Button Right Next to Dropdown */}
            {openPoolSheet && (
              <button
                type="button"
                onClick={() => reloadWorkspace(openPoolSheet.id)}
                className={`h-10 px-4 rounded-xl border text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shadow-2xs ${isOpenPoolView
                  ? "bg-gradient-to-r from-[#F0944D] to-[#e07a2e] text-white border-[#F0944D] shadow-sm"
                  : "bg-amber-50/90 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 border-amber-300/80 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-950/50"
                  }`}
              >
                <Inbox className="w-4 h-4" />
                <span>Open Sheet</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isOpenPoolView
                    ? "bg-white/25 text-white"
                    : "bg-[#F0944D] text-white"
                    }`}
                >
                  {openPoolCount}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            {isHighValueView && (
              <Badge
                variant="outline"
                className="bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 gap-1"
              >
                <Sparkles className="w-3 h-3" />
                Tier Scoped View ({userFunnelRole})
              </Badge>
            )}
            {isOpenPoolView && (
              <Badge
                variant="outline"
                className="bg-rose-50/80 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 gap-1"
              >
                <HandHelping className="w-3 h-3" />
                {openPoolSheet?.shareWithAllSales
                  ? "Shared with Entire Sales Team — Claim Available"
                  : "Selective Open Pool — Claim Available"}
              </Badge>
            )}
          </div>
        </div>

        {/* Main Sheet Container */}
        <div className="rounded-2xl bg-white/85 dark:bg-[#0E131F]/90 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800/80 shadow-xs overflow-hidden">
          <div className="relative z-30 p-3.5 border-b border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/60 dark:bg-slate-900/40">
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
                <option value="10K_TO_50K">₹10,001 – ₹50,000 (TL)</option>
                <option value="50K_TO_1L">₹50,001 – ₹1,00,000 (BM)</option>
                <option value="ABOVE_1L">Above ₹1,00,000 (HOD)</option>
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
              {activeSheet &&
                activeSheet.sheetType === "BDM_SHEET" &&
                effectiveCanEditSheet &&
                canCreateFunnel && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setManualValues({ status: "Pending" });
                      setManualNotInterestedReason("");
                      setIsAddRowOpen(true);
                    }}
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
                  {visibleColumns.map((col) => (
                    <th key={col.id} className="py-2.5 px-3 whitespace-nowrap">
                      {col.label}
                      {col.isRequired && <span className="text-rose-500 ml-0.5">*</span>}
                    </th>
                  ))}
                  {isOpenPoolView && (
                    <th className="py-2.5 px-3 whitespace-nowrap">Pool Details</th>
                  )}
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={
                        visibleColumns.length +
                        (canBulkDeleteFunnel ? 1 : 0) +
                        (isOpenPoolView ? 1 : 0) +
                        1
                      }
                      className="py-12 px-4 text-center text-slate-400 dark:text-slate-500"
                    >
                      <div className="flex flex-col items-center gap-2">
                        <Filter className="w-7 h-7 opacity-40" />
                        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                          {isOpenPoolView
                            ? "No 3-day inactive leads currently in the Open Sheet."
                            : isHighValueView
                              ? "No high-value follow-ups (>₹10,000) matching your tier and filters."
                              : "No Sales Funnel entries in this sheet yet."}
                        </p>
                        <p className="text-xs">
                          {canManageWorkspace && !isHighValueView && !isOpenPoolView
                            ? "Use 'Import Funnel Sheet' to auto-route daily BDM leads or add rows manually."
                            : "Adjust filters or switch sheets from the dropdown above."}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((entry) => {
                    const draft = getDraft(entry);
                    const isHighlighted = highlightedEntryId === entry.id;

                    return (
                      <tr
                        key={entry.id}
                        className={`align-top transition-colors ${
                          isHighlighted
                            ? "bg-orange-50/90 dark:bg-orange-950/30 ring-1 ring-[#F0944D]"
                            : entry.isMissedFollowUp
                              ? "bg-rose-50/35 dark:bg-rose-950/15 hover:bg-rose-50/60"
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

                        {visibleColumns.map((col) => renderDynamicCell(col, entry))}

                        {isOpenPoolView && (
                          <td className="py-2.5 px-3 min-w-[165px]">
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                              Prev: {entry.previousBdmName || entry.bdmName}
                            </div>
                            <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                              Moved {formatIstShortDate(entry.movedToOpenAt)} (3d+ inactive)
                            </div>
                          </td>
                        )}

                        <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                          {isOpenPoolView && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={claimingRowId === entry.id}
                              onClick={() => handleClaimOpenPoolLead(entry)}
                              className="h-7 px-2.5 text-[11px] font-semibold bg-[#F0944D] hover:bg-[#d87c35] text-white gap-1"
                            >
                              {claimingRowId === entry.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <HandHelping className="w-3.5 h-3.5" />
                              )}
                              Claim Lead
                            </Button>
                          )}

                          {effectiveCanEditSheet && !isOpenPoolView && draft.dirty && (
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
                            title="Inspect & Collaborative Notes"
                            onClick={() => openEntryModal(entry)}
                            className="h-7 w-7 p-0 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                          >
                            {entry.remarkLog.length > 0 ? (
                              <MessageSquareText className="w-3.5 h-3.5 text-[#588594]" />
                            ) : (
                              <Pencil className="w-3.5 h-3.5" />
                            )}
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

        {/* Manage Dynamic Columns Modal */}
        <FunnelColumnsModal
          open={isColumnsModalOpen}
          onOpenChange={setIsColumnsModalOpen}
          columns={columns}
          onColumnsChanged={() => reloadWorkspace(activeSheet?.id)}
        />

        {/* Create New BDM Tab Modal */}
        <Dialog open={isAddSheetOpen} onOpenChange={setIsAddSheetOpen}>
          <DialogContent className="max-w-md bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">
                Create BDM Sales Funnel Sheet
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Creates or updates a personal BDM sheet and auto-grants edit permissions.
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
                <label className="text-xs font-semibold">Sheet Display Name</label>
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
                Create Sheet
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
                {isOpenPoolView
                  ? "Grant access to specific Sales team members or share the Open Sheet with the entire Sales department to claim inactive leads."
                  : "Select teammates or managers who should have visibility into this sheet."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-1">
              {isOpenPoolView && (
                <label className="flex items-start gap-3 p-3 rounded-xl border border-[#F0944D]/40 bg-[#F0944D]/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shareWithAllSalesFlag}
                    onChange={(e) => setShareWithAllSalesFlag(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#F0944D]"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Share with Entire Sales Team
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">
                      Automatically lets all active Sales staff view &amp; claim unclaimed leads in Open Sheet.
                    </div>
                  </div>
                </label>
              )}

              <Input
                value={shareSearch}
                onChange={(e) => setShareSearch(e.target.value)}
                placeholder="Search employee name, email, or branch..."
                className="h-8 text-xs"
              />
              <div className="max-h-60 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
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
                Save Sharing ({shareWithAllSalesFlag ? "All Sales" : shareEmployeeIds.size})
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Branch Manager Link Modal */}
        <Dialog open={isBmModalOpen} onOpenChange={setIsBmModalOpen}>
          <DialogContent className="max-w-md bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">
                Assign Branch Manager for Escalations
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Tier 3 &amp; Tier 4 (&gt;₹50K) leads auto-resolve the Branch Manager by branch &amp; designation, or you can link one explicitly here.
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

        {/* Dynamic + Add Row Modal */}
        <Dialog open={isAddRowOpen} onOpenChange={setIsAddRowOpen}>
          <DialogContent className="max-w-2xl bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl max-h-[88vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">
                Add Funnel Prospect ({activeSheet?.name})
              </DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
              {addRowColumns.map((col) => {
                const val = manualValues[col.key] ?? "";
                const updateField = (nextVal: string) =>
                  setManualValues((prev) => ({ ...prev, [col.key]: nextVal }));
                const isStatusCol = col.key === "status";
                const isLongCol =
                  col.fieldType === "TEXTAREA" || col.key === "remark";

                return (
                  <div
                    key={col.id}
                    className={isLongCol ? "sm:col-span-2" : undefined}
                  >
                    <label className="text-[11px] font-semibold">
                      {col.label}
                      {col.isRequired && (
                        <span className="text-rose-500 ml-0.5">*</span>
                      )}
                    </label>
                    {isStatusCol ? (
                      <select
                        value={val || "Pending"}
                        onChange={(e) => updateField(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs mt-1"
                      >
                        {FUNNEL_ENTRY_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    ) : col.fieldType === "SELECT" ? (
                      <select
                        value={val}
                        onChange={(e) => updateField(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs mt-1"
                      >
                        <option value="">-- Select --</option>
                        {(col.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        type={
                          col.fieldType === "NUMBER"
                            ? "number"
                            : col.fieldType === "DATE"
                              ? "date"
                              : col.fieldType === "EMAIL"
                                ? "email"
                                : col.fieldType === "PHONE"
                                  ? "tel"
                                  : "text"
                        }
                        value={val}
                        placeholder={col.label}
                        onChange={(e) => updateField(e.target.value)}
                        className="h-8 text-xs mt-1"
                      />
                    )}
                  </div>
                );
              })}

              {(manualValues.status || "Pending") === "Not Interested" && (
                <div className="sm:col-span-2 p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-1">
                  <label className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                    Not Interested Reason *
                  </label>
                  <Input
                    value={manualNotInterestedReason}
                    onChange={(e) => setManualNotInterestedReason(e.target.value)}
                    placeholder="Specific reason why prospect declined..."
                    className="h-8 text-xs bg-white dark:bg-slate-900 border-rose-300"
                  />
                </div>
              )}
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

        {/* Focused Entry Inspect & Collaborative Notes Modal */}
        <Dialog open={Boolean(editingEntry)} onOpenChange={(o) => !o && setEditingEntry(null)}>
          <DialogContent className="max-w-2xl bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl rounded-2xl max-h-[90vh] overflow-y-auto">
            {editingEntry && (
              <>
                <DialogHeader>
                  <DialogTitle className="text-base font-bold flex items-center justify-between gap-2">
                    <span>
                      {editingEntry.companyName ||
                        editingEntry.contactPersonName ||
                        editingEntry.phone ||
                        "Prospect"}
                    </span>
                    <Badge variant="outline" className="text-[11px]">
                      {getMissedEscalationTier(Number(modalForm.ticketSize || 0)).badge}
                    </Badge>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    {[
                      editingEntry.contactPersonName,
                      editingEntry.phone,
                      editingEntry.serviceInquired,
                    ]
                      .filter(Boolean)
                      .join(" • ") || "No contact metadata"}
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-3 py-2 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase block">BDM Owner</span>
                      <span className="font-semibold">{editingEntry.bdmName}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase block">
                        Dialer &amp; Talk Time
                      </span>
                      <span className="font-semibold">
                        {editingEntry.firstStatus || "—"} ({formatTt(editingEntry.talkTimeMinutes)})
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase block">
                        Sharing Tier
                      </span>
                      <span className="font-semibold">
                        {getMissedEscalationTier(Number(modalForm.ticketSize || 0)).audienceSummary}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <label className="font-semibold">Ticket Size (₹)</label>
                      <Input
                        type="number"
                        disabled={!effectiveCanEditSheet || isOpenPoolView}
                        value={modalForm.ticketSize}
                        onChange={(e) =>
                          setModalForm((p) => ({ ...p, ticketSize: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold">City</label>
                      <Input
                        disabled={!effectiveCanEditSheet || isOpenPoolView}
                        value={modalForm.city}
                        onChange={(e) =>
                          setModalForm((p) => ({ ...p, city: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold">State</label>
                      <Input
                        disabled={!effectiveCanEditSheet || isOpenPoolView}
                        value={modalForm.state}
                        onChange={(e) =>
                          setModalForm((p) => ({ ...p, state: e.target.value }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="font-semibold">Status</label>
                      <select
                        disabled={!effectiveCanEditSheet || isOpenPoolView}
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

                    <div className="space-y-1">
                      <label className="font-semibold">Follow-Up Date</label>
                      <Input
                        type="date"
                        disabled={!effectiveCanEditSheet || isOpenPoolView}
                        value={modalForm.followUpDate}
                        onChange={(e) =>
                          setModalForm((p) => ({ ...p, followUpDate: e.target.value }))
                        }
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {modalForm.status === "Not Interested" && (
                    <div className="space-y-1 p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800">
                      <label className="font-bold text-rose-700 dark:text-rose-300">
                        Not Interested Reason *
                      </label>
                      <Input
                        disabled={!effectiveCanEditSheet || isOpenPoolView}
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

                  <div className="space-y-2 pt-1">
                    <div className="font-bold text-[11px] uppercase tracking-wider text-slate-500">
                      Collaborative Stakeholder Remarks
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="font-semibold">
                          BDM Remark {modalForm.status === "Not Interested" ? "*" : ""}
                        </label>
                        <textarea
                          rows={2}
                          disabled={!effectiveCanEditSheet || isOpenPoolView}
                          value={modalForm.remark}
                          onChange={(e) => {
                            setModalError(null);
                            setModalForm((p) => ({ ...p, remark: e.target.value }));
                          }}
                          placeholder="BDM call feedback..."
                          className="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-amber-700 dark:text-amber-300">
                          TL Remark
                        </label>
                        <textarea
                          rows={2}
                          disabled={!effectiveCanEditSheet || isOpenPoolView}
                          value={modalForm.tlRemark}
                          onChange={(e) =>
                            setModalForm((p) => ({ ...p, tlRemark: e.target.value }))
                          }
                          placeholder="Team Leader guidance..."
                          className="w-full p-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/30 dark:bg-amber-950/20 text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-sky-700 dark:text-sky-300">
                          BM Remark
                        </label>
                        <textarea
                          rows={2}
                          disabled={!effectiveCanEditSheet || isOpenPoolView}
                          value={modalForm.bmRemark}
                          onChange={(e) =>
                            setModalForm((p) => ({ ...p, bmRemark: e.target.value }))
                          }
                          placeholder="Branch Manager note..."
                          className="w-full p-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/30 dark:bg-sky-950/20 text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-purple-700 dark:text-purple-300">
                          Sales HOD Remark
                        </label>
                        <textarea
                          rows={2}
                          disabled={!effectiveCanEditSheet || isOpenPoolView}
                          value={modalForm.hodRemark}
                          onChange={(e) =>
                            setModalForm((p) => ({ ...p, hodRemark: e.target.value }))
                          }
                          placeholder="HOD strategic input..."
                          className="w-full p-2 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/30 dark:bg-purple-950/20 text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  {editingEntry.remarkLog.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Remark History
                      </div>
                      <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1">
                        {[...editingEntry.remarkLog].reverse().map((item, idx) => (
                          <div
                            key={`${item.updatedAt}-${idx}`}
                            className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-2"
                          >
                            <div>
                              <span className="font-bold text-[#C66318] dark:text-[#F0944D] mr-1.5">
                                [{item.authorRole}] {item.authorName}:
                              </span>
                              <span className="text-slate-700 dark:text-slate-200">
                                {item.text}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {formatIstShortDate(item.updatedAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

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
                  {effectiveCanEditSheet && !isOpenPoolView && (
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

        {canImportFunnel && (
          <FunnelImportWizardModal
            open={isImportOpen}
            onOpenChange={setIsImportOpen}
            onImportSuccess={() => reloadWorkspace(activeSheet?.id)}
            columns={columns}
          />
        )}
        {canMassDeleteFunnel && (
          <FunnelUndoMassDeleteModal
            open={isUndoMassDeleteOpen}
            onOpenChange={setIsUndoMassDeleteOpen}
            sheets={sheets}
            onDeleteSuccess={() => {
              reloadWorkspace(activeSheet?.id);
              router.refresh();
            }}
          />
        )}

        {canApproveExtendedFollowUp && (
          <FunnelHodApprovalsModal
            open={isHodApprovalsOpen}
            onOpenChange={setIsHodApprovalsOpen}
            approvals={pendingHodApprovals}
            onDecisionSuccess={() => {
              reloadWorkspace(activeSheet?.id);
              router.refresh();
            }}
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
