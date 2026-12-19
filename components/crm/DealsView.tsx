"use client";

import { useState, useTransition, useEffect, useRef, useMemo } from "react";
import { StickyHorizontalTable } from "@/components/ui/StickyHorizontalTable";
import { DynamicFilterBuilder } from "@/components/crm/DynamicFilterBuilder";
import {
  FilterCondition,
  FilterFieldDef,
  FilterLogic,
  evaluateDynamicFilters,
} from "@/lib/crm/dynamic-filter";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Briefcase,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Building2,
  Phone,
  User,
  ShieldCheck,
  TrendingUp,
  FileText,
  ExternalLink,
  Sparkles,
  ArrowRight,
  Send,
  Edit2,
  Trash2,
  Loader2,
  Users,
  AlertTriangle,
  GitBranch,
  Eye,
  Filter,
  RotateCcw,
  Calendar,
  UploadCloud,
  Layers,
  ArrowUpDown,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import DealFormModal from "@/components/crm/DealFormModal";
import DealDetailModal from "@/components/crm/DealDetailModal";
import OperationDetailModal from "@/components/crm/OperationDetailModal";
import ConfirmationModal from "@/components/ui/confirmation-modal";
import RelationalCrmImportModal from "@/components/crm/RelationalCrmImportModal";
import BulkExportMenu from "@/components/shared/BulkExportMenu";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";
import {
  DEAL_TABLE_COLUMNS,
  DealColumnKey,
  DealsViewConfig,
  DEFAULT_DEALS_VIEW_CONFIG,
  normalizeDealsViewConfig,
  SerializedDeal,
  DealFormData,
  DealMasterData,
} from "@/lib/validations/deal";
import {
  TEAM_TYPES,
  SerializedOperation,
  normalizeTeamType,
} from "@/lib/validations/operation";
import { formatIstBusinessDate, toIstDateInputValue } from "@/lib/crm/date-utils";
import {
  createDealAction,
  updateDealAction,
  deleteDealAction,
  sendDealToAccountsAction,
  sendDealToOperationAction,
  saveMyDealsViewConfigAction,
} from "@/lib/actions/deals";
import { DealStage, LegalStatus } from "@prisma/client";

const DEAL_COLUMN_LABEL_MAP = Object.fromEntries(
  DEAL_TABLE_COLUMNS.map((c) => [c.key, c.label])
) as Record<DealColumnKey, string>;

interface DealsViewProps {
  initialDeals: SerializedDeal[];
  masterData: DealMasterData;
  focusedDeal?: SerializedDeal | null;
  isCrossModuleInspect?: boolean;
  isAccountsUser: boolean;
  isLegalUser: boolean;
  isStrictLegalUser?: boolean;
  isSalesUser?: boolean;
  isOperationHod?: boolean;
  canManageAll: boolean;
  currentUserId?: string;
  initialViewConfig?: DealsViewConfig | null;
}

export default function DealsView({
  initialDeals,
  masterData,
  focusedDeal = null,
  isCrossModuleInspect = false,
  isAccountsUser,
  isLegalUser,
  isStrictLegalUser = false,
  isSalesUser = false,
  isOperationHod = false,
  canManageAll,
  currentUserId = "default",
  initialViewConfig = null,
}: DealsViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const openDealId = searchParams.get("openDealId");
  const focusDealId = searchParams.get("dealId");
  const urlStage = searchParams.get("stage") || "ALL";
  const urlFrom = searchParams.get("from") || "";
  const urlTo = searchParams.get("to") || "";

  const [deals, setDeals] = useState<SerializedDeal[]>(initialDeals);
  const [activeTab, setActiveTab] = useState<string>(isLegalUser && !canManageAll ? "LEGAL_ALL" : "ALL");
  const [legalSubTab, setLegalSubTab] = useState<"ALL" | "IN_PROGRESS" | "COMPLETED">("ALL");
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<string>(urlStage);
  const [teamTypeFilter, setTeamTypeFilter] = useState<string>("ALL");
  const [serviceFilter, setServiceFilter] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState<string>(urlFrom);
  const [dateTo, setDateTo] = useState<string>(urlTo);
  const [bookingSortOrder, setBookingSortOrder] = useState<"desc" | "asc" | null>(null);
  const [dynLogic, setDynLogic] = useState<FilterLogic>("AND");
  const [dynConditions, setDynConditions] = useState<FilterCondition[]>([]);
  const [activeSavedFilterId, setActiveSavedFilterId] = useState<string | null>(null);

  // Modal states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState<SerializedDeal | null>(null);
  const isSuperAdmin = useIsSuperAdmin();
  const canReturnDealToLegal = isOperationHod || isSuperAdmin;
  const [backToLegalTarget, setBackToLegalTarget] = useState<SerializedDeal | null>(null);
  const [backToLegalReason, setBackToLegalReason] = useState("");
  const [isReturningToLegal, setIsReturningToLegal] = useState(false);

  const handleConfirmBackToLegal = async () => {
    if (!backToLegalTarget) return;
    const trimmedReason = backToLegalReason.trim();
    if (trimmedReason.length < 3) {
      toast.error("Please enter a return reason for Legal.");
      return;
    }

    setIsReturningToLegal(true);
    try {
      const res = await fetch(`/api/crm/deals/${backToLegalTarget.id}/back-to-legal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: trimmedReason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to return deal to Legal.");
        return;
      }

      setDeals((prev) =>
        prev.map((item) =>
          item.id === backToLegalTarget.id
            ? {
                ...item,
                accountsStatus: "SENT_TO_LEGAL",
                internalLegalStatus: LegalStatus.PENDING,
                isQualityPassed: false,
                legalRemarks: json.deal?.legalRemarks ?? item.legalRemarks,
                internalOperations: [],
                operationsCount: 0,
              }
            : item
        )
      );
      toast.success(
        `Returned ${backToLegalTarget.dealNumber || backToLegalTarget.companyName} to Legal queue.`
      );
      setBackToLegalTarget(null);
      setBackToLegalReason("");
      router.refresh();
    } catch {
      toast.error("Network error returning deal to Legal.");
    } finally {
      setIsReturningToLegal(false);
    }
  };
  const { can } = usePermissions();
  const canCreateDeal = can("CRM", "deals", "canCreate");
  const canEditDeal = can("CRM", "deals", "canEdit");
  const canDeleteDeal = can("CRM", "deals", "canDelete");
  const canImportDeal = can("CRM", "deals", "canImport");
  const canExportDeal = can("CRM", "deals", "canExport");
  const canApproveDeal = can("CRM", "deals", "canApprove");
  const canBulkDeleteDeal = canDeleteDeal;
  const {
    selectedIds: selectedDealIds,
    setSelectedIds: setSelectedDealIds,
    isDeleting: isBulkDeleting,
    toggleOne: toggleDealOne,
    togglePageAll: toggleDealAll,
    clearSelection: clearDealSelection,
    getPageSelectionState: getDealSelectionState,
    runBulkDelete: runDealBulkDelete,
  } = useSuperAdminBulkSelect();
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<"deals" | "subform">("deals");
  const [viewDeal, setViewDeal] = useState<SerializedDeal | null>(
    isCrossModuleInspect && focusedDeal ? focusedDeal : null
  );
  const [inspectOperation, setInspectOperation] = useState<SerializedOperation | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Track already-handled openDealId / focusDealId from query params to prevent auto-reopening loops
  const handledDealIdRef = useRef<string | null>(null);
  const handledFocusDealIdRef = useRef<string | null>(null);
  const [highlightedDealId, setHighlightedDealId] = useState<string | null>(null);

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<SerializedDeal | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Quick Action Pending
  const [actionPendingId, setActionPendingId] = useState<string | null>(null);

  // Per-User Manage View Column Customizer
  const localStorageKey = `crm_deals_manage_view_${currentUserId}`;
  const [viewConfig, setViewConfig] = useState<DealsViewConfig>(() =>
    normalizeDealsViewConfig(initialViewConfig)
  );
  const [draftConfig, setDraftConfig] = useState<DealsViewConfig>(() =>
    normalizeDealsViewConfig(initialViewConfig)
  );
  const [isManageViewOpen, setIsManageViewOpen] = useState(false);
  const [isSavingView, setIsSavingView] = useState(false);
  const manageViewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const hasCustomDbView =
        JSON.stringify(normalizeDealsViewConfig(initialViewConfig)) !==
        JSON.stringify(DEFAULT_DEALS_VIEW_CONFIG);
      if (hasCustomDbView) {
        localStorage.setItem(localStorageKey, JSON.stringify(initialViewConfig));
        return;
      }
      const cached = localStorage.getItem(localStorageKey);
      if (cached) {
        const parsed = normalizeDealsViewConfig(JSON.parse(cached));
        setViewConfig(parsed);
        setDraftConfig(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, [initialViewConfig, localStorageKey]);

  useEffect(() => {
    if (!isManageViewOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (manageViewRef.current && !manageViewRef.current.contains(e.target as Node)) {
        setIsManageViewOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsManageViewOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isManageViewOpen]);

  const activeColumns = useMemo(() => {
    const visibleSet = new Set(viewConfig.visibleColumns);
    return viewConfig.columnOrder.filter((k) => visibleSet.has(k));
  }, [viewConfig]);

  const toggleDraftColumn = (key: DealColumnKey) => {
    setDraftConfig((prev) => {
      const exists = prev.visibleColumns.includes(key);
      if (exists && prev.visibleColumns.length <= 1) {
        toast.error("At least one column must remain visible.");
        return prev;
      }
      const visibleColumns = exists
        ? prev.visibleColumns.filter((k) => k !== key)
        : [...prev.visibleColumns, key];
      return { ...prev, visibleColumns };
    });
  };

  const moveDraftColumn = (key: DealColumnKey, direction: -1 | 1) => {
    setDraftConfig((prev) => {
      const idx = prev.columnOrder.indexOf(key);
      if (idx === -1) return prev;
      const target = idx + direction;
      if (target < 0 || target >= prev.columnOrder.length) return prev;
      const nextOrder = [...prev.columnOrder];
      [nextOrder[idx], nextOrder[target]] = [nextOrder[target], nextOrder[idx]];
      return { ...prev, columnOrder: nextOrder };
    });
  };

  const handleSaveMyView = async () => {
    setIsSavingView(true);
    const normalized = normalizeDealsViewConfig(draftConfig);
    try {
      const res = await saveMyDealsViewConfigAction(normalized);
      if (res.success && res.data) {
        setViewConfig(res.data);
        setDraftConfig(res.data);
        try {
          localStorage.setItem(localStorageKey, JSON.stringify(res.data));
        } catch {
          // ignore
        }
        toast.success("Your personal Deals table view has been saved.");
        setIsManageViewOpen(false);
      } else {
        toast.error(res.error || "Failed to save view preference.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to save view preference.");
    } finally {
      setIsSavingView(false);
    }
  };

  const handleResetDefaultView = async () => {
    setIsSavingView(true);
    try {
      const res = await saveMyDealsViewConfigAction(null);
      const resetCfg = res.success && res.data ? res.data : DEFAULT_DEALS_VIEW_CONFIG;
      setViewConfig(resetCfg);
      setDraftConfig(resetCfg);
      try {
        localStorage.removeItem(localStorageKey);
      } catch {
        // ignore
      }
      toast.success("Deals view reset to default columns.");
      setIsManageViewOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Failed to reset view.");
    } finally {
      setIsSavingView(false);
    }
  };

  // Check URL query param to open deal modal on conversion
  useEffect(() => {
    if (!openDealId) {
      handledDealIdRef.current = null;
      return;
    }
    if (openDealId && handledDealIdRef.current !== openDealId) {
      const match = deals.find((d) => d.id === openDealId);
      if (match) {
        handledDealIdRef.current = openDealId;
        setSelectedDeal(match);
        setIsFormOpen(true);
      }
    }
  }, [openDealId, deals]);

  // Check URL query param (?dealId=...) from Operations / internal links to view & highlight deal
  useEffect(() => {
    if (!focusDealId) {
      handledFocusDealIdRef.current = null;
      return;
    }
    if (handledFocusDealIdRef.current !== focusDealId) {
      const match =
        deals.find((d) => d.id === focusDealId || d.dealNumber === focusDealId) ||
        (focusedDeal &&
          (focusedDeal.id === focusDealId || focusedDeal.dealNumber === focusDealId)
          ? focusedDeal
          : undefined);
      if (match) {
        handledFocusDealIdRef.current = focusDealId;
        setHighlightedDealId(match.id);
        setViewDeal(match);
      }
    }
  }, [focusDealId, deals, focusedDeal]);

  const handleOpenChildOperation = async (operationId: string) => {
    try {
      const res = await fetch(`/api/crm/operations/${encodeURIComponent(operationId)}`);
      const json = await res.json();
      if (!res.ok || !json.success || !json.operation) {
        toast.error(json.error || "Unable to load linked operation details.");
        return;
      }
      setInspectOperation(json.operation);
    } catch {
      toast.error("Unable to load linked operation details.");
    }
  };

  // Clean close modal handler that purges query parameters
  const handleCloseModal = (open: boolean) => {
    setIsFormOpen(open);
    if (!open) {
      setSelectedDeal(null);
      if (searchParams.get("openDealId")) {
        router.replace("/crm/deals", { scroll: false });
      }
    }
  };

  // Metrics Calculations
  const totalDealsCount = deals.length;
  const totalPipelineValue = deals.reduce((acc, d) => acc + (d.totalValue || d.value || 0), 0);
  const totalAmountReceived = deals.reduce((acc, d) => acc + (d.amountReceived || 0), 0);
  const totalAmountPending = deals.reduce((acc, d) => acc + (d.amountPending || 0), 0);

  // Derived unique services across deals
  const uniqueServices = Array.from(
    new Set(deals.flatMap((d) => d.services?.map((s) => s.serviceName) || []))
  ).filter(Boolean);

  const isAnyFilterActive =
    search.trim() !== "" ||
    stageFilter !== "ALL" ||
    teamTypeFilter !== "ALL" ||
    serviceFilter !== "ALL" ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const resetFilters = () => {
    setSearch("");
    setStageFilter("ALL");
    setTeamTypeFilter("ALL");
    setServiceFilter("ALL");
    setDateFrom("");
    setDateTo("");
  };

  const filterOptions = useMemo(() => {
    const toOpts = (values: Iterable<string | null | undefined>) => {
      const seen = new Map<string, string>();
      for (const raw of values) {
        const v = (raw || "").trim();
        if (!v) continue;
        const lower = v.toLowerCase();
        if (!seen.has(lower)) seen.set(lower, v);
      }
      return Array.from(seen.values())
        .sort((a, b) => a.localeCompare(b))
        .map((v) => ({ label: v, value: v }));
    };

    const salesEmployees = (masterData?.employees || []).filter((emp) => {
      const dept = (emp.department || "").trim().toLowerCase();
      return dept === "sales" || dept.includes("sales") || dept === "bdm";
    });
    const bdmPool = salesEmployees.length > 0 ? salesEmployees : masterData?.employees || [];

    const legalEmps = (masterData?.employees || []).filter(
      (emp) => (emp.department || "").trim().toLowerCase() === "legal"
    );

    return {
      primaryBdm: toOpts([
        ...bdmPool.map((e) => e.name),
        ...deals.map((d) => d.assignedEmployeeName),
      ]),
      partnerBdm: toOpts([
        ...bdmPool.map((e) => e.name),
        ...deals.map((d) => d.partnerBdmName),
      ]),
      legalEmployees: toOpts([
        ...legalEmps.map((e) => e.name),
        ...deals.map((d) => d.legalDocSenderName),
        ...deals.map((d) => d.legalDocReceiverName),
      ]),
      branches: toOpts([
        ...(masterData?.employees || []).map((e) => e.branch),
        ...deals.map((d) => d.branch),
      ]),
      services: toOpts([
        ...(masterData?.services || []).map((s) => s.name),
        ...deals.flatMap((d) => d.services?.map((s) => s.serviceName) || []),
      ]),
      stages: Object.values(DealStage).map((s) => ({
        label: s.replace(/_/g, " "),
        value: s,
      })),
      legalStatuses: Object.values(LegalStatus).map((s) => ({
        label: s.replace(/_/g, " "),
        value: s,
      })),
      companyTypes: toOpts([
        ...(masterData?.companies || []).map((c) => c.companyType),
        ...deals.map((d) => d.companyType),
      ]),
      genders: toOpts([
        ...(masterData?.clients || []).map((c) => c.gender),
        ...deals.map((d) => d.clientGender),
      ]),
      teamTypes: toOpts([
        ...deals.map((d) => d.teamType),
        ...deals.flatMap((d) => d.services?.map((s) => s.teamType) || []),
      ]),
      createdBy: toOpts([
        ...(masterData?.employees || []).map((e) => e.name),
        ...deals.map((d) => d.createdByName),
      ]),
    };
  }, [masterData, deals]);

  const dealFilterFields = useMemo<FilterFieldDef<SerializedDeal>[]>(
    () => [
      // 1. Deal Basics & Status
      { key: "dealNumber", label: "Deal Number", type: "text", group: "Deal Basics & Status", accessor: (d) => d.dealNumber || "" },
      { key: "title", label: "Deal Title / Engagement Name", type: "text", group: "Deal Basics & Status", accessor: (d) => d.title },
      { key: "stage", label: "Stage", type: "select", group: "Deal Basics & Status", options: filterOptions.stages, accessor: (d) => d.stage },
      {
        key: "accountsStatus",
        label: "Accounts Status",
        type: "select",
        group: "Deal Basics & Status",
        options: [
          { label: "Draft", value: "DRAFT" },
          { label: "Pending Accounts", value: "PENDING_ACCOUNTS" },
          { label: "Handed to Legal", value: "SENT_TO_LEGAL" },
          { label: "In Operations", value: "SENT_TO_OPERATION" },
          { label: "Quality Audit", value: "QUALITY" },
        ],
        accessor: (d) => d.accountsStatus || "",
      },
      { key: "source", label: "Deal Source", type: "select", group: "Deal Basics & Status", accessor: (d) => d.source || "" },
      {
        key: "notes",
        label: "Remarks / Notes",
        type: "text",
        group: "Deal Basics & Status",
        accessor: (d) => [d.notes, d.legalRemarks, d.qualityRemarks].filter(Boolean).join(" | "),
      },
      { key: "quotationNumber", label: "Quotation Ref", type: "text", group: "Deal Basics & Status", accessor: (d) => d.quotationNumber || "" },

      // 2. Client & Entity Details
      { key: "clientName", label: "Client Name", type: "text", group: "Client & Entity Details", accessor: (d) => d.clientName },
      {
        key: "clientPhone",
        label: "Primary Phone",
        type: "text",
        group: "Client & Entity Details",
        normalizePhone: true,
        accessor: (d) => d.clientPhone || "",
      },
      {
        key: "clientAlternatePhone",
        label: "Alternate Phone",
        type: "text",
        group: "Client & Entity Details",
        normalizePhone: true,
        accessor: (d) => d.clientAlternatePhone || "",
      },
      { key: "clientEmail", label: "Email Address", type: "text", group: "Client & Entity Details", accessor: (d) => d.clientEmail || "" },
      { key: "clientGender", label: "Gender", type: "select", group: "Client & Entity Details", options: filterOptions.genders, accessor: (d) => d.clientGender || "" },
      { key: "companyName", label: "Company Name", type: "text", group: "Client & Entity Details", accessor: (d) => d.companyName },
      { key: "companyType", label: "Company Type", type: "select", group: "Client & Entity Details", options: filterOptions.companyTypes, accessor: (d) => d.companyType || "" },
      { key: "companyIncorporatedDate", label: "Incorporation Date", type: "date", group: "Client & Entity Details", accessor: (d) => d.companyIncorporatedDate },
      { key: "panNumber", label: "PAN Card Number", type: "text", group: "Client & Entity Details", accessor: (d) => d.panNumber || "" },
      { key: "gstNumber", label: "GST Number", type: "text", group: "Client & Entity Details", accessor: (d) => d.gstNumber || "" },
      {
        key: "address",
        label: "Client Address",
        type: "text",
        group: "Client & Entity Details",
        accessor: (d) => [d.clientAddress, d.companyAddress].filter(Boolean).join(", "),
      },
      { key: "clientCity", label: "City", type: "text", group: "Client & Entity Details", accessor: (d) => d.clientCity || "" },
      { key: "state", label: "State", type: "text", group: "Client & Entity Details", accessor: (d) => d.clientState || d.state || "" },

      // 3. Payment & Handover Details
      {
        key: "legalDocSenderName",
        label: "Legal Doc Sender Name",
        type: "select",
        group: "Payment & Handover Details",
        options: filterOptions.legalEmployees,
        accessor: (d) => d.legalDocSenderName || "",
      },
      {
        key: "legalDocReceiverName",
        label: "Legal Doc Receiver Name",
        type: "select",
        group: "Payment & Handover Details",
        options: filterOptions.legalEmployees,
        accessor: (d) => d.legalDocReceiverName || "",
      },
      { key: "legalDocSenderDate", label: "Sender Dispatch Date", type: "date", group: "Payment & Handover Details", accessor: (d) => d.legalDocSenderDate },
      { key: "legalDocReceiverDate", label: "Receiver Signed Date", type: "date", group: "Payment & Handover Details", accessor: (d) => d.legalDocReceiverDate },
      { key: "paymentModeSummary", label: "Payment Mode", type: "select", group: "Payment & Handover Details", accessor: (d) => d.paymentModeSummary || d.bankEntity || "" },
      { key: "paymentUtr", label: "UTR / Reference Number", type: "text", group: "Payment & Handover Details", accessor: (d) => d.paymentTransactionRefs || "" },
      {
        key: "paymentVerificationStatus",
        label: "Payment Verification Status",
        type: "select",
        group: "Payment & Handover Details",
        options: [
          { label: "Verified", value: "VERIFIED" },
          { label: "Unverified", value: "UNVERIFIED" },
          { label: "Rejected", value: "REJECTED" },
        ],
        accessor: (d) => d.paymentVerificationStatus || d.paymentStatus || "",
      },
      { key: "paymentVerifiedBy", label: "Verified By", type: "text", group: "Payment & Handover Details", accessor: (d) => d.paymentVerifiedBy || "" },
      { key: "paymentVerifiedDate", label: "Verified Date", type: "date", group: "Payment & Handover Details", accessor: (d) => d.paymentVerifiedDate },

      // 4. Team, Legal & Operations
      { key: "assignedEmployeeName", label: "Primary BDM (Owner)", type: "select", group: "Team, Legal & Operations", options: filterOptions.primaryBdm, accessor: (d) => d.assignedEmployeeName || "" },
      { key: "partnerBdmName", label: "Partner BDM", type: "select", group: "Team, Legal & Operations", options: filterOptions.partnerBdm, accessor: (d) => d.partnerBdmName || "" },
      { key: "branch", label: "Branch", type: "select", group: "Team, Legal & Operations", options: filterOptions.branches, accessor: (d) => d.branch || "" },
      { key: "teamType", label: "Team Type", type: "select", group: "Team, Legal & Operations", options: filterOptions.teamTypes, accessor: (d) => d.teamType || "" },
      {
        key: "services",
        label: "Services",
        type: "select",
        group: "Team, Legal & Operations",
        options: filterOptions.services,
        accessor: (d) => d.services?.map((s) => s.serviceName) || [],
      },
      {
        key: "opFilesCount",
        label: "Op Files Count",
        type: "number",
        group: "Team, Legal & Operations",
        accessor: (d) => d.internalOperations?.length ?? 0,
      },
      {
        key: "internalLegalStatus",
        label: "Internal Legal Status",
        type: "select",
        group: "Team, Legal & Operations",
        options: filterOptions.legalStatuses,
        accessor: (d) => d.internalLegalStatus || "",
      },
      { key: "legalDocType", label: "Types of Legal Documents", type: "text", group: "Team, Legal & Operations", accessor: (d) => d.legalDocType || "" },
      {
        key: "operationsStatus",
        label: "Operations Status",
        type: "select",
        group: "Team, Legal & Operations",
        accessor: (d) => d.internalOperations?.map((op) => op.status).filter(Boolean) || [],
      },
      {
        key: "qualityStatus",
        label: "Quality Status",
        type: "select",
        group: "Team, Legal & Operations",
        options: [
          { label: "Passed", value: "Passed" },
          { label: "Pending", value: "Pending" },
        ],
        accessor: (d) => (d.isQualityPassed ? "Passed" : "Pending"),
      },
      { key: "createdByName", label: "Created By", type: "select", group: "Team, Legal & Operations", options: filterOptions.createdBy, accessor: (d) => d.createdByName || d.assignedEmployeeName || "" },

      // 5. Financials & Dates
      { key: "totalValue", label: "Total Deal Value (₹)", type: "number", group: "Financials & Dates", accessor: (d) => d.totalValue },
      { key: "subTotal", label: "Subtotal (Excl. GST)", type: "number", group: "Financials & Dates", accessor: (d) => d.subTotal },
      { key: "gstAmount", label: "GST Amount (₹)", type: "number", group: "Financials & Dates", accessor: (d) => d.gstAmount },
      { key: "amountReceived", label: "Amount Received (₹)", type: "number", group: "Financials & Dates", accessor: (d) => d.amountReceived },
      { key: "amountPending", label: "Pending Receivable (₹)", type: "number", group: "Financials & Dates", accessor: (d) => d.amountPending },
      {
        key: "bookingDate",
        label: "Booking Date",
        type: "date",
        group: "Financials & Dates",
        accessor: (d) => d.bookingDate || d.createdAt,
      },
      {
        key: "expectedCloseDate",
        label: "Expected Close Date",
        type: "date",
        group: "Financials & Dates",
        accessor: (d) => d.expectedCloseDate,
      },
      { key: "createdAt", label: "Created Date", type: "date", group: "Financials & Dates", accessor: (d) => d.createdAt },
      { key: "updatedAt", label: "Last Updated Date", type: "date", group: "Financials & Dates", accessor: (d) => d.updatedAt },
    ],
    [filterOptions]
  );

  // Filtered List
  const baseFilteredDeals = deals.filter((d) => {
    // 1. Legal 3-Tab Filtering Mode
    if (activeTab === "LEGAL_ALL") {
      const isLegal =
        d.accountsStatus === "SENT_TO_LEGAL" ||
        d.accountsStatus === "SENT_TO_OPERATION" ||
        d.accountsStatus === "QUALITY" ||
        Boolean(d.internalLegalStatus);
      if (!isLegal) return false;
    } else if (activeTab === "LEGAL_IN_PROGRESS") {
      const isInProgress =
        d.accountsStatus === "SENT_TO_LEGAL" &&
        d.internalLegalStatus !== LegalStatus.EXECUTED &&
        d.internalLegalStatus !== LegalStatus.RECEIVED;
      if (!isInProgress) return false;
    } else if (activeTab === "LEGAL_COMPLETED") {
      const isCompleted =
        d.accountsStatus === "SENT_TO_OPERATION" ||
        d.accountsStatus === "QUALITY" ||
        d.internalLegalStatus === LegalStatus.EXECUTED ||
        d.internalLegalStatus === LegalStatus.RECEIVED;
      if (!isCompleted) return false;
    } else {
      // Standard Accounts Status Tabs
      if (activeTab === "DRAFT" && d.accountsStatus !== "DRAFT") return false;
      if (activeTab === "PENDING_ACCOUNTS" && d.accountsStatus !== "PENDING_ACCOUNTS") return false;
      if (activeTab === "ACCOUNTS_VERIFIED" && d.accountsStatus !== "ACCOUNTS_VERIFIED") return false;
      if (activeTab === "SENT_TO_LEGAL") {
        if (d.accountsStatus !== "SENT_TO_LEGAL") return false;
        if (legalSubTab === "IN_PROGRESS" && (d.internalLegalStatus === LegalStatus.EXECUTED || d.internalLegalStatus === LegalStatus.RECEIVED)) return false;
        if (legalSubTab === "COMPLETED" && d.internalLegalStatus !== LegalStatus.EXECUTED && d.internalLegalStatus !== LegalStatus.RECEIVED) return false;
      }
      if (activeTab === "SENT_TO_OPERATION" && d.accountsStatus !== "SENT_TO_OPERATION") return false;
      if (activeTab === "QUALITY" && d.accountsStatus !== "QUALITY") return false;
    }

    // 2. Stage dropdown filter
    if (stageFilter !== "ALL" && d.stage !== stageFilter) return false;

    // 3. Team Type Filter (matched against any service under deal)
    if (teamTypeFilter !== "ALL") {
      const hasTeam = d.services?.some(
        (s) => normalizeTeamType(s.teamType) === normalizeTeamType(teamTypeFilter)
      );
      if (!hasTeam) return false;
    }

    // 4. Service Filter
    if (serviceFilter !== "ALL") {
      const hasService = d.services?.some(
        (s) => s.serviceName.toLowerCase() === serviceFilter.toLowerCase()
      );
      if (!hasService) return false;
    }

    // 5. Date Range Filter
    if (dateFrom && new Date(d.createdAt) < new Date(dateFrom)) return false;
    if (dateTo && new Date(d.createdAt) > new Date(dateTo + "T23:59:59")) return false;
    // 5. Date Range Filter (Booking Date first, fallback createdAt only when null)
    const effectiveDateStr = d.bookingDate || toIstDateInputValue(d.createdAt);
    if (dateFrom && effectiveDateStr && effectiveDateStr < dateFrom) return false;
    if (dateTo && effectiveDateStr && effectiveDateStr > dateTo) return false;

    // 6. Keyword Search
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      const match =
        d.dealNumber.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        d.clientName.toLowerCase().includes(q) ||
        d.clientPhone.includes(q) ||
        d.companyName.toLowerCase().includes(q) ||
        (d.panNumber && d.panNumber.toLowerCase().includes(q)) ||
        d.services?.some((s) => s.serviceName.toLowerCase().includes(q));
      if (!match) return false;
    }

    return true;
  });

  const filteredDeals = useMemo(
    () =>
      evaluateDynamicFilters(
        baseFilteredDeals,
        dealFilterFields,
        dynLogic,
        dynConditions
      ),
    [baseFilteredDeals, dealFilterFields, dynLogic, dynConditions]
  );

  const sortedDeals = bookingSortOrder
    ? [...filteredDeals].sort((a, b) => {
      const aDate = a.bookingDate || toIstDateInputValue(a.createdAt);
      const bDate = b.bookingDate || toIstDateInputValue(b.createdAt);
      return bookingSortOrder === "asc"
        ? aDate.localeCompare(bDate)
        : bDate.localeCompare(aDate);
    })
    : filteredDeals;

  // Handle Form Submit
  const handleDealSubmit = async (data: DealFormData) => {
    setIsSubmitting(true);
    try {
      if (selectedDeal) {
        const res = await updateDealAction(selectedDeal.id, data);
        if (res.success && res.data) {
          // 1. Immediately purge openDealId query param from URL
          if (searchParams.get("openDealId")) {
            router.replace("/crm/deals", { scroll: false });
          }
          // 2. Mark this deal ID as handled so useEffect will never reopen it while URL param transitions
          handledDealIdRef.current = res.data.id;
          setIsFormOpen(false);
          setSelectedDeal(null);

          // 3. Update local state and refresh Next.js data
          setDeals((prev) =>
            prev.map((item) => (item.id === res.data!.id ? res.data! : item))
          );
          router.refresh();
          toast.success(`Deal ${res.data.dealNumber} updated successfully!`);
        } else {
          toast.error(res.error || "Failed to update deal.");
        }
      } else {
        const res = await createDealAction(data);
        if (res.success && res.data) {
          if (searchParams.get("openDealId")) {
            router.replace("/crm/deals", { scroll: false });
          }
          handledDealIdRef.current = res.data.id;
          setIsFormOpen(false);
          setSelectedDeal(null);

          setDeals((prev) => [res.data!, ...prev]);
          router.refresh();
          toast.success(`Deal ${res.data.dealNumber} created successfully!`);
        } else {
          toast.error(res.error || "Failed to create deal.");
        }
      }
    } catch (err: any) {
      toast.error(err.message || "An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Send to Accounts (Gatekeeping submission)
  const handleSendToAccounts = async (dealId: string) => {
    setActionPendingId(dealId);
    try {
      const res = await sendDealToAccountsAction(dealId);
      if (res.success) {
        setDeals((prev) =>
          prev.map((d) =>
            d.id === dealId ? { ...d, accountsStatus: "PENDING_ACCOUNTS", stage: DealStage.PROPOSAL } : d
          )
        );
        toast.success("Deal dispatched to Accounts for payment verification!");
      } else {
        toast.error(res.error || "Failed to submit deal to accounts.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setActionPendingId(null);
    }
  };

  // Accounts / Super Admin Unified Action: Verify Deal & Hand Over to Legal atomically
  const handleVerifyAndSendToLegal = async (dealId: string) => {
    setActionPendingId(dealId);
    try {
      const res = await fetch(
        `/api/crm/deals/${encodeURIComponent(dealId)}/verify-and-send-legal`,
        { method: "POST" }
      );
      const data = await res.json();
      if (res.ok && data.success) {
        const nextAccountsStatus = data.deal?.accountsStatus || "SENT_TO_LEGAL";
        const nextLegalStatus = data.deal?.internalLegalStatus || LegalStatus.UNDER_REVIEW;
        const nextStage = data.deal?.stage || DealStage.CLOSED_WON;

        const applyUpdate = (d: SerializedDeal): SerializedDeal => ({
          ...d,
          accountsStatus: nextAccountsStatus,
          internalLegalStatus: nextLegalStatus,
          stage: nextStage,
          ...(typeof data.deal?.amountReceived === "number"
            ? { amountReceived: data.deal.amountReceived }
            : {}),
          ...(typeof data.deal?.amountPending === "number"
            ? { amountPending: data.deal.amountPending }
            : {}),
        });

        setDeals((prev) => prev.map((d) => (d.id === dealId ? applyUpdate(d) : d)));
        setViewDeal((prev) => (prev && prev.id === dealId ? applyUpdate(prev) : prev));
        toast.success("Deal verified and sent to Legal successfully");
        router.refresh();
      } else {
        toast.error(data.error || "Failed to verify and send deal to Legal.");
      }
    } catch (err: any) {
      toast.error(err?.message || "An error occurred.");
    } finally {
      setActionPendingId(null);
    }
  };

  // Legal / Admin Action: Send to Operation (Auto-Spawn)
  const handleSendToOperation = async (dealId: string) => {
    setActionPendingId(dealId);
    try {
      const res = await sendDealToOperationAction(dealId);
      if (res.success) {
        setDeals((prev) =>
          prev.map((d) =>
            d.id === dealId
              ? {
                ...d,
                accountsStatus: "SENT_TO_OPERATION",
                internalLegalStatus: LegalStatus.EXECUTED,
                stage: DealStage.CLOSED_WON,
              }
              : d
          )
        );
        toast.success("Deal dispatched to Operations! Child execution files auto-spawned.");
        router.refresh();
        if (selectedDeal && selectedDeal.id === dealId) {
          setSelectedDeal((prev) =>
            prev
              ? {
                ...prev,
                accountsStatus: "SENT_TO_OPERATION",
                internalLegalStatus: LegalStatus.EXECUTED,
                stage: DealStage.CLOSED_WON,
              }
              : null
          );
        }
      } else {
        toast.error(res.error || "Failed to dispatch deal to operations.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setActionPendingId(null);
    }
  };

  // Handle Delete
  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await deleteDealAction(deleteTarget.id);
      if (res.success) {
        setDeals((prev) => prev.filter((d) => d.id !== deleteTarget.id));
        toast.success(`Deal ${deleteTarget.dealNumber} deleted successfully.`);
        setDeleteTarget(null);
      } else {
        toast.error(res.error || "Failed to delete deal.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setIsDeleting(false);
    }
  };

  const getAccountsBadge = (status: string) => {
    switch (status) {
      case "DRAFT":
        return (
          <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300">
            Draft
          </Badge>
        );
      case "PENDING_ACCOUNTS":
        return (
          <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300">
            Pending Accounts
          </Badge>
        );
      case "ACCOUNTS_VERIFIED":
        return (
          <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300">
            Accounts Verified
          </Badge>
        );
      case "SENT_TO_LEGAL":
        return (
          <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-300">
            Handed to Legal
          </Badge>
        );
      case "SENT_TO_OPERATION":
        return (
          <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300">
            In Operations
          </Badge>
        );
      case "QUALITY":
        return (
          <Badge variant="outline" className="bg-purple-50 text-purple-800 border-purple-300">
            Quality Review
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  if (isCrossModuleInspect && focusedDeal) {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-2xl border border-slate-200 bg-white/85 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#588594]">
              Operations Cross-Module Parent Deal Lookup
            </p>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              {focusedDeal.companyName} • {focusedDeal.dealNumber}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setViewDeal(focusedDeal)}
              className="h-8 text-xs font-semibold gap-1.5"
            >
              <Eye className="h-3.5 w-3.5 text-[#F0944D]" />
              Open Parent Deal Details
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => router.push("/crm/operations")}
              className="h-8 text-xs"
            >
              Back to Operations
            </Button>
          </div>
        </div>

        <DealDetailModal
          open={Boolean(viewDeal)}
          onOpenChange={(open) => {
            if (!open) setViewDeal(null);
          }}
          deal={viewDeal}
          onSelectOperation={handleOpenChildOperation}
          canEdit={false}
          isSalesUser={false}
          isStrictLegalUser={isStrictLegalUser}
        />

        <OperationDetailModal
          open={Boolean(inspectOperation)}
          onOpenChange={(open) => !open && setInspectOperation(null)}
          operation={inspectOperation}
          canEdit={false}
        />
      </div>
    );
  }

  return (
    <PermissionGuard product="CRM" moduleKey="deals">
      <div className="space-y-6">
        {/* 1. METRICS CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Total Deals
                </p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1">{totalDealsCount}</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Active commercial deals</p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700">
                <Briefcase className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Total Deal Value
                </p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1">
                  ₹{totalPipelineValue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Cumulative pipeline size</p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-[#F0944D]/20 flex items-center justify-center text-[#F0944D]">
                <TrendingUp className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Amount Received
                </p>
                <h3 className="text-2xl font-bold text-emerald-700 mt-1">
                  ₹{totalAmountReceived.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Verified advance & installments</p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Pending Receivable
                </p>
                <h3 className="text-2xl font-bold text-amber-600 mt-1">
                  ₹{totalAmountPending.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                </h3>
                <p className="text-[11px] text-amber-600 font-medium mt-0.5">Awaiting milestone collection</p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                <Clock className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* 2. DYNAMIC WORKFLOW TABS */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200/80 pb-2 gap-2">
          <div className="w-full overflow-x-auto flex items-center gap-1.5 whitespace-nowrap py-1">
            {/* If user is Legal or explicitly viewing Legal mode */}
            {isLegalUser && !canManageAll ? (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("LEGAL_ALL")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "LEGAL_ALL"
                    ? "bg-slate-900 text-white shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  All Legal Deals ({deals.filter((d) => d.accountsStatus === "SENT_TO_LEGAL" || d.accountsStatus === "SENT_TO_OPERATION" || d.accountsStatus === "QUALITY" || Boolean(d.internalLegalStatus)).length})
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("LEGAL_IN_PROGRESS")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "LEGAL_IN_PROGRESS"
                    ? "bg-sky-100 text-sky-900 border border-sky-300 shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  In Progress ({deals.filter((d) => d.accountsStatus === "SENT_TO_LEGAL" && d.internalLegalStatus !== LegalStatus.EXECUTED && d.internalLegalStatus !== LegalStatus.RECEIVED).length})
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("LEGAL_COMPLETED")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "LEGAL_COMPLETED"
                    ? "bg-emerald-100 text-emerald-900 border border-emerald-300 shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  Completed & Handed Over ({deals.filter((d) => d.accountsStatus === "SENT_TO_OPERATION" || d.accountsStatus === "QUALITY" || d.internalLegalStatus === LegalStatus.EXECUTED || d.internalLegalStatus === LegalStatus.RECEIVED).length})
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab("ALL")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "ALL"
                    ? "bg-slate-900 text-white shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  All Deals ({deals.length})
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("DRAFT")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "DRAFT"
                    ? "bg-slate-200 text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  Drafts ({deals.filter((d) => d.accountsStatus === "DRAFT").length})
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("PENDING_ACCOUNTS")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "PENDING_ACCOUNTS"
                    ? "bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  Pending Accounts ({deals.filter((d) => d.accountsStatus === "PENDING_ACCOUNTS").length})
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("SENT_TO_LEGAL")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "SENT_TO_LEGAL"
                    ? "bg-sky-100 text-sky-900 border border-sky-300 shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  Handed to Legal ({deals.filter((d) => d.accountsStatus === "SENT_TO_LEGAL").length})
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("SENT_TO_OPERATION")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "SENT_TO_OPERATION"
                    ? "bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  In Operations ({deals.filter((d) => d.accountsStatus === "SENT_TO_OPERATION").length})
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("QUALITY")}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === "QUALITY"
                    ? "bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs"
                    : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  Quality Audit ({deals.filter((d) => d.accountsStatus === "QUALITY").length})
                </button>
              </>
            )}
          </div>

          {isAccountsUser && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full shrink-0">
              <ShieldCheck className="h-3.5 w-3.5" />
              Accounts Verification & Legal Handover Enabled
            </span>
          )}
        </div>

        {/* Legal Sub-Tabs when on SENT_TO_LEGAL */}
        {activeTab === "SENT_TO_LEGAL" && (
          <div className="flex items-center gap-2 p-2 rounded-xl bg-sky-50/60 border border-sky-200/60 text-xs">
            <span className="font-semibold text-sky-900 text-[11px]">Legal Department Filter:</span>
            <button
              type="button"
              onClick={() => setLegalSubTab("ALL")}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${legalSubTab === "ALL" ? "bg-sky-600 text-white" : "text-sky-700 hover:bg-sky-100"
                }`}
            >
              All Legal ({deals.filter((d) => d.accountsStatus === "SENT_TO_LEGAL").length})
            </button>
            <button
              type="button"
              onClick={() => setLegalSubTab("IN_PROGRESS")}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${legalSubTab === "IN_PROGRESS" ? "bg-sky-600 text-white" : "text-sky-700 hover:bg-sky-100"
                }`}
            >
              In Progress ({deals.filter((d) => d.accountsStatus === "SENT_TO_LEGAL" && d.internalLegalStatus !== LegalStatus.EXECUTED && d.internalLegalStatus !== LegalStatus.RECEIVED).length})
            </button>
            <button
              type="button"
              onClick={() => setLegalSubTab("COMPLETED")}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all ${legalSubTab === "COMPLETED" ? "bg-sky-600 text-white" : "text-sky-700 hover:bg-sky-100"
                }`}
            >
              Completed ({deals.filter((d) => d.accountsStatus === "SENT_TO_LEGAL" && (d.internalLegalStatus === LegalStatus.EXECUTED || d.internalLegalStatus === LegalStatus.RECEIVED)).length})
            </button>
          </div>
        )}

        {/* 3. DYNAMIC FILTER & ACTION TOOLBAR */}
          <div className="relative z-20 p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search deal #, title, client, PAN, company, service..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 text-xs bg-white/90 border-slate-200/80 h-9"
                />
              </div>

              <div>
                <select
                  value={stageFilter}
                  onChange={(e) => setStageFilter(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white/90 px-3 text-xs text-slate-700 shadow-2xs focus:outline-hidden focus:ring-2 focus:ring-[#F0944D]/20"
                >
                  <option value="ALL">All Stages</option>
                  <option value={DealStage.LEAD}>Lead</option>
                  <option value={DealStage.QUALIFIED}>Qualified</option>
                  <option value={DealStage.PROPOSAL}>Proposal</option>
                  <option value={DealStage.NEGOTIATION}>Negotiation</option>
                  <option value={DealStage.CLOSED_WON}>Closed Won</option>
                  <option value={DealStage.CLOSED_LOST}>Closed Lost</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <select
                  value={teamTypeFilter}
                  onChange={(e) => setTeamTypeFilter(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white/90 px-2.5 text-xs text-slate-700 shadow-2xs focus:outline-hidden focus:ring-2 focus:ring-[#F0944D]/20"
                >
                  <option value="ALL">All Team Types</option>
                  {TEAM_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <select
                  value={serviceFilter}
                  onChange={(e) => setServiceFilter(e.target.value)}
                  className="w-full h-9 rounded-md border border-slate-200 bg-white/90 px-2.5 text-xs text-slate-700 shadow-2xs focus:outline-hidden focus:ring-2 focus:ring-[#F0944D]/20"
                >
                  <option value="ALL">All Services</option>
                  {uniqueServices.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Row 2: Date From, Date To, Reset & Create Button */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 items-center">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold text-slate-400 shrink-0">From:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold text-slate-400 shrink-0">To:</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
                />
              </div>

              <div>
                {isAnyFilterActive && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetFilters}
                    className="h-8 text-xs font-semibold text-[#F0944D] hover:bg-orange-50 gap-1 w-full justify-center"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Filters
                  </Button>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 flex-wrap">
                {canBulkDeleteDeal && selectedDealIds.length > 0 && (
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-50 border border-orange-200 text-xs text-[#F0944D] font-semibold">
                    <span>{selectedDealIds.length} selected</span>
                    <button
                      type="button"
                      onClick={clearDealSelection}
                      className="text-[10px] underline hover:text-orange-700 ml-1 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {/* Per-User Manage View Button & Column Customizer Popover */}
                <div className="relative" ref={manageViewRef}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDraftConfig(viewConfig);
                      setIsManageViewOpen((prev) => !prev);
                    }}
                    className="h-8 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border-slate-200/80 shadow-2xs gap-1.5 shrink-0"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#588594]" />
                    <span>Manage View</span>
                    <span className="ml-0.5 text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-600">
                      {viewConfig.visibleColumns.length}/{DEAL_TABLE_COLUMNS.length}
                    </span>
                  </Button>

                  {isManageViewOpen && (
                    <div className="absolute right-0 mt-2 w-80 z-50 rounded-2xl border border-slate-200 bg-white/98 backdrop-blur-xl shadow-2xl p-4 space-y-3 text-xs">
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <div>
                          <h4 className="font-bold text-slate-900 text-xs">Customize Columns</h4>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Saved strictly to your personal user view
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsManageViewOpen(false)}
                          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-[11px] pb-1">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftConfig((prev) => ({
                              ...prev,
                              visibleColumns: DEAL_TABLE_COLUMNS.map((c) => c.key),
                            }))
                          }
                          className="font-semibold text-[#588594] hover:underline cursor-pointer"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={handleResetDefaultView}
                          disabled={isSavingView}
                          className="font-semibold text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
                        >
                          Reset Default
                        </button>
                      </div>

                      <div className="max-h-64 overflow-y-auto space-y-1 pr-1">
                        {draftConfig.columnOrder.map((colKey, idx) => {
                          const isChecked = draftConfig.visibleColumns.includes(colKey);
                          return (
                            <div
                              key={colKey}
                              className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 border border-transparent hover:border-slate-200/70"
                            >
                              <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleDraftColumn(colKey)}
                                  className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                                />
                                <span className="font-medium text-slate-800 truncate">
                                  {DEAL_COLUMN_LABEL_MAP[colKey] || colKey}
                                </span>
                              </label>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => moveDraftColumn(colKey, -1)}
                                  title="Move column left / up"
                                  className="p-1 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === draftConfig.columnOrder.length - 1}
                                  onClick={() => moveDraftColumn(colKey, 1)}
                                  title="Move column right / down"
                                  className="p-1 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setIsManageViewOpen(false)}
                          className="h-8 text-xs"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={isSavingView}
                          onClick={handleSaveMyView}
                          className="h-8 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white gap-1.5"
                        >
                          {isSavingView && <Loader2 className="h-3 w-3 animate-spin" />}
                          Save My View
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {canExportDeal && (
                  <BulkExportMenu
                    moduleKey="deals"
                    selectedIds={selectedDealIds}
                    totalCount={filteredDeals.length}
                    searchQuery={search}
                  />
                )}

                {canImportDeal && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setImportMode("deals");
                        setIsImportOpen(true);
                      }}
                      className="h-8 text-xs gap-1.5 text-slate-700 border-slate-200/80 shadow-2xs font-medium"
                    >
                      <UploadCloud className="h-3.5 w-3.5 text-[#F0944D]" />
                      Import Deals
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setImportMode("subform");
                        setIsImportOpen(true);
                      }}
                      className="h-8 text-xs gap-1.5 text-slate-700 border-slate-200/80 shadow-2xs font-medium"
                    >
                      <Layers className="h-3.5 w-3.5 text-[#588594]" />
                      Import Services Subform
                    </Button>
                  </>
                )}

                {canCreateDeal && (
                  <Button
                    onClick={() => {
                      setSelectedDeal(null);
                      setIsFormOpen(true);
                    }}
                    className="h-8 text-xs font-semibold bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 shadow-xs hover:opacity-95 w-full sm:w-auto"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1.5" />
                    New Deal
                  </Button>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <DynamicFilterBuilder
                module="DEALS"
                fields={dealFilterFields}
                rows={deals}
                logic={dynLogic}
                conditions={dynConditions}
                activeSavedFilterId={activeSavedFilterId}
                onApply={(nextLogic, nextConds, nextSavedId) => {
                  setDynLogic(nextLogic);
                  setDynConditions(nextConds);
                  setActiveSavedFilterId(nextSavedId ?? null);
                }}
              />
            </div>
          </div>

          {/* 4. DEALS DATA TABLE */}
          <div className="rounded-2xl border border-slate-200/80 bg-white/70 backdrop-blur-md shadow-xs overflow-x-clip">
            <StickyHorizontalTable>
              <table className="w-full min-w-[1160px] text-left text-xs text-slate-600">
                <thead className="bg-slate-50/80 border-b border-slate-200 text-[11px] uppercase tracking-wider font-semibold text-slate-700">
                  <tr>
                    {canBulkDeleteDeal && (
                      <th className="py-3 px-3 w-10 text-center">
                        <input
                          ref={(el) => {
                            if (el) {
                              el.indeterminate = getDealSelectionState(filteredDeals.map((d) => d.id)).isIndeterminate;
                            }
                          }}
                          type="checkbox"
                          checked={getDealSelectionState(filteredDeals.map((d) => d.id)).isAllPageSelected}
                          onChange={() => toggleDealAll(filteredDeals.map((d) => d.id))}
                          className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                        />
                      </th>
                    )}
                    {activeColumns.map((colKey) => {
                      if (colKey === "bookingDate") {
                        return (
                          <th key={colKey} className="px-4 py-3.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                setBookingSortOrder((prev) =>
                                  prev === null ? "desc" : prev === "desc" ? "asc" : null
                                )
                              }
                              className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase tracking-wider font-semibold"
                              title="Sort by Booking Date (IST)"
                            >
                              <span>Booking Date</span>
                              <ArrowUpDown
                                className={`h-3 w-3 ${
                                  bookingSortOrder ? "text-[#F0944D]" : "text-slate-400"
                                }`}
                              />
                            </button>
                          </th>
                        );
                      }
                      if (colKey === "actions") {
                        return (
                          <th
                            key={colKey}
                            className="px-4 py-3.5 text-right whitespace-nowrap sticky right-0 bg-slate-50/95 backdrop-blur-xs z-10"
                          >
                            Actions
                          </th>
                        );
                      }
                      return (
                        <th key={colKey} className="px-4 py-3.5 whitespace-nowrap">
                          {DEAL_COLUMN_LABEL_MAP[colKey] || colKey}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedDeals.length === 0 ? (
                    <tr>
                      <td
                        colSpan={(canBulkDeleteDeal ? 1 : 0) + activeColumns.length}
                        className="px-4 py-12 text-center text-slate-400"
                      >
                        <Briefcase className="h-8 w-8 mx-auto mb-2 text-slate-300" />
                        <p className="font-medium text-slate-600">No deals found</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Convert a First Payment or create a new deal to initiate engagement.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    sortedDeals.map((d) => {
                      const percentReceived =
                        d.totalValue > 0
                          ? Math.min(100, Math.round((d.amountReceived / d.totalValue) * 100))
                          : 0;
                      const totalOutsourceCost = (d.services || []).reduce(
                        (sum, s) => sum + Number(s.outsourceCost || 0),
                        0
                      );
                      const exclGst = Number(d.subTotal || 0);
                      const netMargin = Math.max(0, exclGst - totalOutsourceCost);

                      const renderDealCell = (colKey: DealColumnKey) => {
                        switch (colKey) {
                          case "dealNumber":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-medium text-slate-900">
                                <div className="flex flex-col">
                                  <span className="font-semibold text-slate-900 tracking-tight flex items-center gap-1.5 whitespace-nowrap">
                                    <Briefcase className="h-3.5 w-3.5 text-[#F0944D]" />
                                    {d.dealNumber}
                                  </span>
                                  <span className="text-[11px] text-slate-800 font-medium truncate max-w-[170px]" title={d.title}>
                                    {d.title}
                                  </span>
                                  {d.internalOperations && d.internalOperations.length > 0 && (
                                    <div className="flex items-center gap-1 mt-1">
                                      <Badge
                                        variant="outline"
                                        className="bg-purple-50 text-purple-700 border-purple-200 text-[10px] font-semibold gap-1"
                                        title={`${d.internalOperations.length} operational child record(s) spawned`}
                                      >
                                        <GitBranch className="h-2.5 w-2.5" />
                                        {d.internalOperations.length} Op File{d.internalOperations.length > 1 ? "s" : ""}
                                      </Badge>
                                    </div>
                                  )}
                                </div>
                              </td>
                            );
                          case "bookingDate":
                            return (
                              <td key={colKey} className="px-4 py-3.5 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                                  <Calendar className="h-3 w-3 text-[#F0944D]" />
                                  {formatIstBusinessDate(d.bookingDate || d.createdAt)}
                                </span>
                              </td>
                            );
                          case "clientCompany":
                            return (
                              <td key={colKey} className="px-4 py-3.5">
                                <div className="flex flex-col">
                                  <span className="font-medium text-slate-900 flex items-center gap-1">
                                    <User className="h-3 w-3 text-slate-400" />
                                    {d.clientName}
                                  </span>
                                  <span className="text-[11px] text-slate-600 flex items-center gap-1 mt-0.5">
                                    <Building2 className="h-3 w-3 text-slate-400" />
                                    {d.companyName}
                                  </span>
                                  {d.panNumber && (
                                    <span className="text-[10px] text-slate-400 font-mono mt-0.5">
                                      PAN: {d.panNumber}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          case "bdmPartner":
                            return (
                              <td key={colKey} className="px-4 py-3.5">
                                <div className="flex flex-col space-y-1">
                                  <span className="font-medium text-slate-800 whitespace-nowrap">
                                    {d.assignedEmployeeName || "Sales TM"}
                                  </span>
                                  {d.partnerBdmName ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 w-fit whitespace-nowrap">
                                      <Sparkles className="h-2.5 w-2.5" />
                                      50% Partner: {d.partnerBdmName}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-slate-400">100% Owner</span>
                                  )}
                                </div>
                              </td>
                            );
                          case "totalValue":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-bold text-slate-900 text-sm whitespace-nowrap">
                                ₹{d.totalValue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                              </td>
                            );
                          case "collectionsStatus":
                            return (
                              <td key={colKey} className="px-4 py-3.5 min-w-[140px]">
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-[11px]">
                                    <span className="text-emerald-700 font-semibold">
                                      Rec: ₹{d.amountReceived.toLocaleString("en-IN")}
                                    </span>
                                    <span className="text-amber-700 font-medium">
                                      Pend: ₹{d.amountPending.toLocaleString("en-IN")}
                                    </span>
                                  </div>
                                  <div className="w-full bg-slate-200/80 rounded-full h-1.5 overflow-hidden">
                                    <div
                                      className="bg-emerald-500 h-1.5 rounded-full transition-all"
                                      style={{ width: `${percentReceived}%` }}
                                    />
                                  </div>
                                  <span className="text-[10px] text-slate-400 block text-right">
                                    {percentReceived}% collected
                                  </span>
                                </div>
                              </td>
                            );
                          case "stage":
                            return (
                              <td key={colKey} className="px-4 py-3.5 whitespace-nowrap">
                                <Badge variant="outline" className="text-[10px]">
                                  {d.stage.replace("_", " ")}
                                </Badge>
                              </td>
                            );
                          case "accountsStatus":
                            return (
                              <td key={colKey} className="px-4 py-3.5 whitespace-nowrap">
                                {getAccountsBadge(d.accountsStatus)}
                                {d.internalLegalStatus && (
                                  <div className="mt-1">
                                    <Badge variant="outline" className="text-[10px] bg-sky-50 text-sky-800 border-sky-300">
                                      Legal: {d.internalLegalStatus}
                                    </Badge>
                                  </div>
                                )}
                                {d.accountsStatus === "SENT_TO_LEGAL" &&
                                  d.legalRemarks?.includes("[Returned to Legal") && (
                                    <div className="mt-1">
                                      <Badge
                                        variant="outline"
                                        title={d.legalRemarks}
                                        className="text-[10px] bg-rose-50 text-rose-700 border-rose-200 font-semibold"
                                      >
                                        Returned from Ops
                                      </Badge>
                                    </div>
                                  )}
                              </td>
                            );
                          case "exclGstAmount":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-semibold text-slate-800 whitespace-nowrap">
                                ₹{exclGst.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                              </td>
                            );
                          case "gstAmount":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-medium text-slate-700 whitespace-nowrap">
                                ₹{Number(d.gstAmount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                              </td>
                            );
                          case "outsourceCost":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-medium text-amber-700 whitespace-nowrap">
                                ₹{totalOutsourceCost.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                              </td>
                            );
                          case "netMargin":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-semibold text-emerald-700 whitespace-nowrap">
                                ₹{netMargin.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                              </td>
                            );
                          case "contactPhone":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-mono text-slate-700 whitespace-nowrap">
                                {d.clientPhone || "—"}
                              </td>
                            );
                          case "contactEmail":
                            return (
                              <td key={colKey} className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                                {d.clientEmail || "—"}
                              </td>
                            );
                          case "panNumber":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-mono text-slate-700 whitespace-nowrap">
                                {d.panNumber || "—"}
                              </td>
                            );
                          case "gstNumber":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-mono text-slate-700 whitespace-nowrap">
                                {d.gstNumber || "—"}
                              </td>
                            );
                          case "teamType":
                            return (
                              <td key={colKey} className="px-4 py-3.5 whitespace-nowrap">
                                {d.teamType ? (
                                  <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-700 border-slate-200">
                                    {d.teamType}
                                  </Badge>
                                ) : (
                                  "—"
                                )}
                              </td>
                            );
                          case "servicesSummary":
                            return (
                              <td key={colKey} className="px-4 py-3.5 max-w-[220px]">
                                <span className="text-[11px] text-slate-700 line-clamp-2" title={(d.services || []).map((s) => s.serviceName).join(", ")}>
                                  {(d.services || []).length > 0
                                    ? d.services.map((s) => s.serviceName).join(", ")
                                    : "—"}
                                </span>
                              </td>
                            );
                          case "paymentBankEntity":
                            return (
                              <td key={colKey} className="px-4 py-3.5 whitespace-nowrap text-slate-700">
                                {d.paymentModeSummary || d.bankEntity || "—"}
                              </td>
                            );
                          case "quotationRef":
                            return (
                              <td key={colKey} className="px-4 py-3.5 font-mono text-slate-700 whitespace-nowrap">
                                {d.quotationNumber || "—"}
                              </td>
                            );
                          case "createdUpdatedDate":
                            return (
                              <td key={colKey} className="px-4 py-3.5 whitespace-nowrap text-[11px] text-slate-600">
                                <div>Cr: {formatIstBusinessDate(d.createdAt)}</div>
                                <div className="text-slate-400">Up: {formatIstBusinessDate(d.updatedAt)}</div>
                              </td>
                            );
                          case "actions":
                            return (
                              <td
                                key={colKey}
                                className="px-4 py-3.5 text-right sticky right-0 bg-white/95 backdrop-blur-xs z-10"
                              >
                                <div className="flex items-center justify-end gap-1.5">
                                  {/* BDM: Send to Accounts for Verification */}
                                  {d.accountsStatus === "DRAFT" && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={actionPendingId === d.id}
                                      onClick={() => handleSendToAccounts(d.id)}
                                      className="h-7 text-[11px] font-semibold text-emerald-700 border-emerald-300 hover:bg-emerald-50 gap-1 whitespace-nowrap"
                                      title="Submit Deal to Accounts for Verification"
                                    >
                                      {actionPendingId === d.id ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Send className="h-3 w-3" />
                                      )}
                                      Send to Accounts
                                    </Button>
                                  )}

                                  {/* Accounts / Super Admin: Unified Verify & Send to Legal Button */}
                                  {(isAccountsUser || isSuperAdmin) &&
                                    (canApproveDeal || canEditDeal || isSuperAdmin) &&
                                    (d.accountsStatus === "PENDING_ACCOUNTS" || d.accountsStatus === "ACCOUNTS_VERIFIED") && (
                                      <Button
                                        size="sm"
                                        disabled={actionPendingId === d.id}
                                        onClick={() => handleVerifyAndSendToLegal(d.id)}
                                        className="h-7 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white gap-1 shadow-xs whitespace-nowrap"
                                        title="Verify linked payments & hand over Deal to Legal"
                                      >
                                        {actionPendingId === d.id ? (
                                          <>
                                            <Loader2 className="h-3 w-3 animate-spin" />
                                            Verifying & Sending...
                                          </>
                                        ) : (
                                          <>
                                            <ShieldCheck className="h-3 w-3" />
                                            Verify & Send to Legal
                                          </>
                                        )}
                                      </Button>
                                    )}

                                  {/* Completed badge for Accounts-only users once sent to Legal */}
                                  {isAccountsUser &&
                                    !isLegalUser &&
                                    !canManageAll &&
                                    d.accountsStatus === "SENT_TO_LEGAL" && (
                                      <Badge
                                        variant="outline"
                                        className="h-7 px-2.5 text-[11px] font-semibold bg-sky-50 text-sky-800 border-sky-200 gap-1 whitespace-nowrap"
                                      >
                                        <CheckCircle2 className="h-3 w-3 text-sky-600" />
                                        Verified & Sent to Legal
                                      </Badge>
                                    )}

                                  {/* Legal / Admin: Send to Operation Button */}
                                  {(isLegalUser || canManageAll) && (canApproveDeal || canEditDeal) && (d.accountsStatus === "SENT_TO_LEGAL" || d.accountsStatus === "ACCOUNTS_VERIFIED") && (
                                    <Button
                                      size="sm"
                                      disabled={actionPendingId === d.id}
                                      onClick={() => handleSendToOperation(d.id)}
                                      className="h-7 text-[11px] font-semibold bg-[#F0944D] hover:bg-[#d87c35] text-white gap-1 shadow-xs whitespace-nowrap"
                                      title="Hand over Deal to Operations & Auto-Spawn Child Records"
                                    >
                                      {actionPendingId === d.id ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <GitBranch className="h-3 w-3" />
                                      )}
                                      Send to Operation
                                    </Button>
                                  )}

                                  {/* Operations HOD / Super Admin: Back to Legal Button */}
                                  {canReturnDealToLegal && d.accountsStatus === "SENT_TO_OPERATION" && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={actionPendingId === d.id}
                                      onClick={() => {
                                        setBackToLegalTarget(d);
                                        setBackToLegalReason("");
                                      }}
                                      className="h-7 text-[11px] font-semibold text-rose-700 border-rose-300 hover:bg-rose-50 gap-1 shadow-2xs whitespace-nowrap"
                                      title="Return Deal from Operations back to Handed to Legal"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      Back to Legal
                                    </Button>
                                  )}

                                  {/* View Deal Details */}
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setViewDeal(d)}
                                    className="h-7 w-7 text-slate-500 hover:text-sky-600 hover:bg-sky-50 transition-colors"
                                    title="View Deal Details"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                  </Button>

                                  {/* Edit Deal */}
                                  {canEditDeal && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={() => {
                                        setSelectedDeal(d);
                                        setIsFormOpen(true);
                                      }}
                                      className="h-7 w-7 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                                      title="Edit Deal"
                                    >
                                      <Edit2 className="h-3.5 w-3.5" />
                                    </Button>
                                  )}

                                  {/* Delete Deal */}
                                  {canDeleteDeal && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={() => setDeleteTarget(d)}
                                      className="h-7 w-7 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                                      title="Delete Deal"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  )}
                                </div>
                              </td>
                            );
                        }
                      };

                      return (
                        <tr
                          key={d.id}
                          className={`transition-colors group ${
                            highlightedDealId === d.id
                              ? "bg-orange-50/75 ring-1 ring-inset ring-[#F0944D]/60 hover:bg-orange-50/90"
                              : "hover:bg-slate-50/70"
                          }`}
                        >
                          {canBulkDeleteDeal && (
                            <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={selectedDealIds.includes(d.id)}
                                onChange={() => toggleDealOne(d.id)}
                                className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                              />
                            </td>
                          )}
                          {activeColumns.map((colKey) => renderDealCell(colKey))}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </StickyHorizontalTable>
          </div>

          {/* 5. MODALS */}
          <DealDetailModal
            open={Boolean(viewDeal)}
            onOpenChange={(open) => {
              if (!open) {
                setViewDeal(null);
                if (searchParams.get("dealId")) {
                  router.replace("/crm/deals", { scroll: false });
                }
              }
            }}
            deal={viewDeal}
          onEdit={() => {
            if (viewDeal && canEditDeal) {
              setSelectedDeal(viewDeal);
              setIsFormOpen(true);
            }
          }}
          onSelectOperation={handleOpenChildOperation}
          canEdit={canEditDeal}
          isSalesUser={isSalesUser}
          canVerifyAndSendToLegal={
            (isAccountsUser || isSuperAdmin) && (canApproveDeal || canEditDeal || isSuperAdmin)
          }
          isVerifyAndSendPending={Boolean(viewDeal && actionPendingId === viewDeal.id)}
          onVerifyAndSendToLegal={handleVerifyAndSendToLegal}
          canReturnToLegal={canReturnDealToLegal}
          isStrictLegalUser={isStrictLegalUser}
          onBackToLegal={() => {
            if (viewDeal) {
              setBackToLegalTarget(viewDeal);
              setBackToLegalReason("");
              setViewDeal(null);
            }
          }}
        />

        {/* Operations HOD / Super Admin: Back to Legal Confirmation Modal */}
        <Dialog
          open={Boolean(backToLegalTarget)}
          onOpenChange={(open) => {
            if (!open && !isReturningToLegal) {
              setBackToLegalTarget(null);
            }
          }}
        >
          <DialogContent className="max-w-md bg-white rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <RotateCcw className="h-4 w-4 text-rose-600" />
                Return Deal Back to Legal
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Return this commercial deal from In Operations back to the Handed to Legal queue.
              </DialogDescription>
            </DialogHeader>

            {backToLegalTarget && (
              <div className="space-y-3 py-1">
                <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200/80 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-medium">Deal Number</span>
                    <span className="font-mono font-bold text-slate-900">
                      {backToLegalTarget.dealNumber || "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-medium">Client / Company</span>
                    <span className="font-semibold text-slate-900 truncate max-w-[230px]">
                      {backToLegalTarget.companyName || backToLegalTarget.clientName}
                    </span>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-amber-50/80 border border-amber-200 text-[11px] text-amber-900 font-medium">
                  This will remove its{" "}
                  <span className="font-bold">
                    {backToLegalTarget.internalOperations?.length ?? 0}
                  </span>{" "}
                  active operation file(s) from Internal Operations and move the deal back to{" "}
                  <span className="font-semibold">Handed to Legal</span>.
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Return Reason / Remark for Legal <span className="text-rose-500">*</span>
                  </Label>
                  <textarea
                    rows={3}
                    value={backToLegalReason}
                    onChange={(e) => setBackToLegalReason(e.target.value)}
                    placeholder="e.g., Agreement signature missing / KYC discrepancy — please verify and re-forward"
                    className="w-full mt-1.5 p-2.5 rounded-xl border border-slate-200 bg-[#FCFAF7] text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-300"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isReturningToLegal}
                onClick={() => setBackToLegalTarget(null)}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isReturningToLegal || backToLegalReason.trim().length < 3}
                onClick={handleConfirmBackToLegal}
                className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold gap-1.5"
              >
                {isReturningToLegal ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                Return Deal to Legal
              </Button>
            </div>
          </DialogContent>
        </Dialog>

          <OperationDetailModal
            open={Boolean(inspectOperation)}
            onOpenChange={(open) => !open && setInspectOperation(null)}
            operation={inspectOperation}
            canEdit={false}
          />

          <DealFormModal
            open={isFormOpen}
            onOpenChange={handleCloseModal}
            deal={selectedDeal}
            masterData={masterData}
            onSubmit={handleDealSubmit}
            onSendToAccounts={handleSendToAccounts}
            onSendToOperation={handleSendToOperation}
            isSubmitting={isSubmitting}
            isSalesUser={isSalesUser}
            isLegalUser={isLegalUser}
            isStrictLegalUser={isStrictLegalUser}
            canManageAll={canManageAll}
          />

          <ConfirmationModal
            open={Boolean(deleteTarget)}
            onOpenChange={(open) => !open && setDeleteTarget(null)}
            title="Delete Commercial Deal"
            description={`Are you sure you want to delete deal ${deleteTarget?.dealNumber} (${deleteTarget?.title})? This cannot be undone.`}
            confirmLabel="Delete Deal"
            isDestructive={true}
            onConfirm={handleDeleteConfirm}
            isPending={isDeleting}
          />

          {/* Dynamic 3-Step Relational Importer (Step 1 Main Deals / Step 2 Services Subform) */}
          {canImportDeal && (
            <RelationalCrmImportModal
              open={isImportOpen}
              onOpenChange={setIsImportOpen}
              mode={importMode}
              onSuccess={() => window.location.reload()}
              onProceedToSubform={() => {
                setImportMode("subform");
                setIsImportOpen(true);
              }}
            />
          )}

          <SuperAdminBulkActionBar
            isSuperAdmin={canBulkDeleteDeal}
            selectedCount={selectedDealIds.length}
            moduleName="Deals"
            onClear={clearDealSelection}
            isDeleting={isBulkDeleting}
            onConfirmDelete={() =>
              runDealBulkDelete({
                moduleKey: "deals",
                onDeleted: (deletedIds) => {
                  setDeals((prev) => prev.filter((item) => !deletedIds.includes(item.id)));
                  router.refresh();
                },
              })
            }
          />
        </div>
    </PermissionGuard>
  );
}
