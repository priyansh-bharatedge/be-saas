"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { StickyHorizontalTable } from "@/components/ui/StickyHorizontalTable";
import { DynamicFilterBuilder } from "@/components/crm/DynamicFilterBuilder";
import {
  FilterCondition,
  FilterFieldDef,
  FilterLogic,
  evaluateDynamicFilters,
} from "@/lib/crm/dynamic-filter";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  GitBranch,
  Search,
  Filter,
  Clock,
  Award,
  UploadCloud,
  Edit2,
  ExternalLink,
  Building2,
  RotateCcw,
  Loader2,
  Eye,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Check,
  X,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import OperationFormModal from "@/components/crm/OperationFormModal";
import OperationDetailModal from "@/components/crm/OperationDetailModal";
import RelationalCrmImportModal from "@/components/crm/RelationalCrmImportModal";
import BulkExportMenu from "@/components/shared/BulkExportMenu";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { SuperAdminDeleteDialog } from "@/components/shared/SuperAdminDeleteDialog";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";
import {
  SerializedOperation,
  OperationMasterData,
  OperationFormData,
  TEAM_TYPES,
  ALL_OPERATION_STAGES,
  getStagesForTeamType,
  normalizeTeamType,
  OPERATION_TABLE_COLUMNS,
  OperationsViewConfig,
  OperationColumnKey,
  DEFAULT_OPERATIONS_VIEW_CONFIG,
  normalizeOperationsViewConfig,
} from "@/lib/validations/operation";
import {
  assignOperationStaffAction,
  updateOperationWorkflowAction,
  sendOperationToQualityAction,
  saveMyOperationsViewConfigAction,
} from "@/lib/actions/operations";
import { OperationStage } from "@prisma/client";

interface OperationsViewProps {
  initialOperations: SerializedOperation[];
  masterData: OperationMasterData;
  currentUserId: string;
  initialViewConfig?: OperationsViewConfig;
  isOperationHod: boolean;
  isOperationTl: boolean;
  isQualityUser: boolean;
  canManageAll: boolean;
  canAssignStaff?: boolean;
}

const COLUMN_LABEL_MAP: Record<OperationColumnKey, string> = OPERATION_TABLE_COLUMNS.reduce(
  (acc, col) => {
    acc[col.key] = col.label;
    return acc;
  },
  {} as Record<OperationColumnKey, string>
);

export default function OperationsView({
  initialOperations,
  masterData,
  currentUserId,
  initialViewConfig = DEFAULT_OPERATIONS_VIEW_CONFIG,
  isOperationHod,
  isOperationTl,
  canManageAll,
  canAssignStaff = false,
}: OperationsViewProps) {
  const [operations, setOperations] = useState<SerializedOperation[]>(initialOperations);
  const [activeTab, setActiveTab] = useState<"ALL" | "COMPLETED" | "PENDING">("ALL");
  const [selectedTeamType, setSelectedTeamType] = useState<string>("ALL");
  const [selectedStage, setSelectedStage] = useState<string>("ALL");
  const [selectedCompanyType, setSelectedCompanyType] = useState<string>("ALL");
  const [selectedTlId, setSelectedTlId] = useState<string>("ALL");
  const [selectedTmId, setSelectedTmId] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [search, setSearch] = useState("");

  // Modal states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedOperation, setSelectedOperation] = useState<SerializedOperation | null>(null);
  const [viewOperation, setViewOperation] = useState<SerializedOperation | null>(null);
  const [isSubmittingWorkflow, setIsSubmittingWorkflow] = useState(false);

  // Per-User Manage View Column Customizer
  const localStorageKey = `ops_manage_view_${currentUserId}`;
  const [viewConfig, setViewConfig] = useState<OperationsViewConfig>(() =>
    normalizeOperationsViewConfig(initialViewConfig)
  );
  const [draftConfig, setDraftConfig] = useState<OperationsViewConfig>(() =>
    normalizeOperationsViewConfig(initialViewConfig)
  );
  const [isManageViewOpen, setIsManageViewOpen] = useState(false);
  const [isSavingView, setIsSavingView] = useState(false);
  const manageViewRef = useRef<HTMLDivElement | null>(null);

  // Inline TL / TM assignment busy state
  const [assigningOpId, setAssigningOpId] = useState<string | null>(null);

  const router = useRouter();
  const isSuperAdmin = useIsSuperAdmin();
  const { can } = usePermissions();
  const canEditOperation = can("CRM", "operations", "canEdit");
  const canDeleteOperation = can("CRM", "operations", "canDelete");
  const canImportOperation = can("CRM", "operations", "canImport");
  const canExportOperation = can("CRM", "operations", "canExport");
  const canBulkDeleteOperation = isSuperAdmin && canDeleteOperation;
  const allowInlineAssign =
    canAssignStaff || canManageAll || isSuperAdmin || isOperationHod || isOperationTl;

  // Bulk Upload Modal
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [deleteTargetOp, setDeleteTargetOp] = useState<SerializedOperation | null>(null);
  const [isDeletingOp, setIsDeletingOp] = useState(false);

  const handleConfirmDeleteOp = async () => {
    if (!deleteTargetOp) return;
    setIsDeletingOp(true);
    try {
      const res = await fetch(`/api/crm/operations/${deleteTargetOp.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to delete operation record.");
        return;
      }
      setOperations((prev) => prev.filter((item) => item.id !== deleteTargetOp.id));
      setDeleteTargetOp(null);
      toast.success("Record deleted successfully");
      router.refresh();
    } catch {
      toast.error("Failed to delete operation record.");
    } finally {
      setIsDeletingOp(false);
    }
  };
  const {
    selectedIds: selectedOperationIds,
    isDeleting: isBulkDeleting,
    toggleOne: toggleOperationOne,
    togglePageAll: toggleOperationAll,
    clearSelection: clearOperationSelection,
    getPageSelectionState: getOperationSelectionState,
    runBulkDelete: runOperationBulkDelete,
  } = useSuperAdminBulkSelect();

  // Quick Action Pending
  const [actionPendingId, setActionPendingId] = useState<string | null>(null);
  const [dynLogic, setDynLogic] = useState<FilterLogic>("AND");
  const [dynConditions, setDynConditions] = useState<FilterCondition[]>([]);
  const [activeSavedFilterId, setActiveSavedFilterId] = useState<string | null>(null);

  // Hydrate user-scoped localStorage cache only when DB still has defaults
  useEffect(() => {
    try {
      const hasCustomDbView =
        JSON.stringify(normalizeOperationsViewConfig(initialViewConfig)) !==
        JSON.stringify(DEFAULT_OPERATIONS_VIEW_CONFIG);
      if (hasCustomDbView) {
        localStorage.setItem(localStorageKey, JSON.stringify(initialViewConfig));
        return;
      }
      const cached = localStorage.getItem(localStorageKey);
      if (cached) {
        const parsed = normalizeOperationsViewConfig(JSON.parse(cached));
        setViewConfig(parsed);
        setDraftConfig(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, [initialViewConfig, localStorageKey]);

  // Close Manage View popover on click outside / Escape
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

  // Dependent stages available in top filter bar
  const filterStageOptions = useMemo(() => {
    const base =
      selectedTeamType !== "ALL"
        ? getStagesForTeamType(selectedTeamType)
        : ALL_OPERATION_STAGES;
    const existingStagesInData = operations
      .filter(
        (op) =>
          selectedTeamType === "ALL" ||
          normalizeTeamType(op.teamType) === normalizeTeamType(selectedTeamType)
      )
      .map((op) => op.internalStage)
      .filter(Boolean);
    return Array.from(new Set([...base, ...existingStagesInData]));
  }, [selectedTeamType, operations]);

  // Active columns ordered & filtered strictly by logged-in user's Manage View config
  const activeColumns = useMemo(() => {
    const visibleSet = new Set(viewConfig.visibleColumns);
    return viewConfig.columnOrder.filter((k) => visibleSet.has(k));
  }, [viewConfig]);

  // TL & TM options with allEmployees fallback if role-filtered list is empty
  const inlineTlOptions = useMemo(() => {
    if (masterData.teamLeaders.length > 0) return masterData.teamLeaders;
    return masterData.allEmployees.map((e) => ({
      id: e.id,
      name: e.name,
      department: e.department,
    }));
  }, [masterData.teamLeaders, masterData.allEmployees]);

  const inlineTmOptions = useMemo(() => {
    if (masterData.teamMembers.length > 0) return masterData.teamMembers;
    return masterData.allEmployees.map((e) => ({
      id: e.id,
      name: e.name,
      department: e.department,
      reportingManagerId: null,
    }));
  }, [masterData.teamMembers, masterData.allEmployees]);

  // Metrics
  const totalCount = operations.length;
  const pendingOperationsCount = operations.filter(
    (op) => op.stage === OperationStage.OPERATION && op.status !== "COMPLETED"
  ).length;
  const qualityReviewCount = operations.filter(
    (op) => op.stage === OperationStage.QUALITY || op.internalStage === "Closed Won"
  ).length;

  const isAnyFilterActive =
    activeTab !== "ALL" ||
    selectedTeamType !== "ALL" ||
    selectedStage !== "ALL" ||
    selectedCompanyType !== "ALL" ||
    selectedTlId !== "ALL" ||
    selectedTmId !== "ALL" ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(search.trim());

  const resetFilters = () => {
    setActiveTab("ALL");
    setSelectedTeamType("ALL");
    setSelectedStage("ALL");
    setSelectedCompanyType("ALL");
    setSelectedTlId("ALL");
    setSelectedTmId("ALL");
    setDateFrom("");
    setDateTo("");
    setSearch("");
  };

  const operationFilterFields = useMemo<FilterFieldDef<SerializedOperation>[]>(
    () => [
      // Core & Workflow
      { key: "operationNumber", label: "Operation #", type: "text", group: "Core & Workflow", accessor: (op) => op.operationNumber },
      { key: "dealNumber", label: "Parent Deal #", type: "text", group: "Core & Workflow", accessor: (op) => op.dealNumber },
      { key: "serviceName", label: "Service Name", type: "select", group: "Core & Workflow", accessor: (op) => op.serviceName },
      {
        key: "teamType",
        label: "Team Type",
        type: "select",
        group: "Core & Workflow",
        accessor: (op) => normalizeTeamType(op.teamType),
      },
      {
        key: "stage",
        label: "Stage",
        type: "select",
        group: "Core & Workflow",
        options: [
          { label: "Operation Stage", value: OperationStage.OPERATION },
          { label: "Quality Stage", value: OperationStage.QUALITY },
          { label: "Completed", value: "COMPLETED" },
        ],
        accessor: (op) => (op.status === "COMPLETED" ? "COMPLETED" : op.stage),
      },
      { key: "internalStage", label: "Operation Stage", type: "select", group: "Core & Workflow", accessor: (op) => op.internalStage },
      { key: "qualityStatus", label: "Quality Status", type: "select", group: "Core & Workflow", accessor: (op) => op.status || "" },
      {
        key: "incubatorAppId",
        label: "Incubator / App ID",
        type: "text",
        group: "Core & Workflow",
        accessor: (op) => [op.incubatorName, op.applicationId].filter(Boolean).join(" "),
      },
      {
        key: "applicationNumber",
        label: "Application Number",
        type: "text",
        group: "Core & Workflow",
        accessor: (op) =>
          op.applicationId ||
          (op.workflowData as any)?.applicationNumber ||
          (op.workflowData as any)?.appNo ||
          "",
      },
      {
        key: "certificateNumber",
        label: "Certificate / Filing Number",
        type: "text",
        group: "Core & Workflow",
        accessor: (op) =>
          (op.workflowData as any)?.certificateNumber ||
          (op.workflowData as any)?.filingNumber ||
          (op.workflowData as any)?.acknowledgementNumber ||
          "",
      },
      {
        key: "remarks",
        label: "Remarks / Notes",
        type: "text",
        group: "Core & Workflow",
        accessor: (op) => op.remarks || op.qualityFeedback || "",
      },

      // Client & Company Details
      { key: "clientName", label: "Client Name", type: "text", group: "Client & Company Details", accessor: (op) => op.clientName || "" },
      {
        key: "companyName",
        label: "Company Name",
        type: "text",
        group: "Client & Company Details",
        accessor: (op) => op.companyName || op.clientName || "",
      },
      { key: "clientEmail", label: "Email", type: "text", group: "Client & Company Details", accessor: (op) => op.clientEmail || "" },
      {
        key: "clientPhone",
        label: "Phone / Mobile Number",
        type: "text",
        group: "Client & Company Details",
        normalizePhone: true,
        accessor: (op) => op.clientPhone || "",
      },
      {
        key: "alternatePhone",
        label: "Alternate Phone",
        type: "text",
        group: "Client & Company Details",
        normalizePhone: true,
        accessor: (op) => op.alternatePhone || "",
      },
      {
        key: "companyType",
        label: "Company Type",
        type: "select",
        group: "Client & Company Details",
        accessor: (op) => op.companyType || (op.workflowData as any)?.companyType || "",
      },
      { key: "panNumber", label: "PAN Number", type: "text", group: "Client & Company Details", accessor: (op) => op.panNumber || "" },
      { key: "gstNumber", label: "GST Number", type: "text", group: "Client & Company Details", accessor: (op) => op.gstNumber || "" },
      {
        key: "cinLlpin",
        label: "CIN / LLPIN",
        type: "text",
        group: "Client & Company Details",
        accessor: (op) =>
          (op.workflowData as any)?.cinNumber ||
          (op.workflowData as any)?.llpin ||
          (op.workflowData as any)?.cin ||
          "",
      },
      {
        key: "cityState",
        label: "City / State",
        type: "text",
        group: "Client & Company Details",
        accessor: (op) => [op.city, op.state].filter(Boolean).join(", "),
      },

      // Team & CA Assignment
      { key: "assignedTlName", label: "Assigned TL", type: "select", group: "Team & CA Assignment", accessor: (op) => op.assignedTlName || "" },
      { key: "assignedTmName", label: "Assigned TM", type: "select", group: "Team & CA Assignment", accessor: (op) => op.assignedTmName || "" },
      { key: "caCs1Name", label: "CA 1", type: "select", group: "Team & CA Assignment", accessor: (op) => op.caCs1Name || "" },
      { key: "caCs2Name", label: "CA 2", type: "select", group: "Team & CA Assignment", accessor: (op) => op.caCs2Name || "" },
      { key: "primaryBdmName", label: "Primary BDM", type: "select", group: "Team & CA Assignment", accessor: (op) => op.primaryBdmName || "" },
      { key: "partnerBdmName", label: "Partner BDM", type: "select", group: "Team & CA Assignment", accessor: (op) => op.partnerBdmName || "" },
      { key: "branch", label: "Branch", type: "select", group: "Team & CA Assignment", accessor: (op) => op.branch || "" },

      // Financials & Dates
      { key: "dealValue", label: "Deal Total Value (₹)", type: "number", group: "Financials & Dates", accessor: (op) => op.dealValue ?? 0 },
      {
        key: "serviceAmount",
        label: "Service Amount (₹)",
        type: "number",
        group: "Financials & Dates",
        accessor: (op) => op.serviceAmount ?? op.dealValue ?? 0,
      },
      {
        key: "projectAssignDate",
        label: "Assign Date",
        type: "date",
        group: "Financials & Dates",
        accessor: (op) => op.projectAssignDate || op.createdAt,
      },
      {
        key: "dueDate",
        label: "Start / Due Date",
        type: "date",
        group: "Financials & Dates",
        accessor: (op) => op.dueDate || op.bookingDate,
      },
      {
        key: "completionDate",
        label: "Completion / Quality Date",
        type: "date",
        group: "Financials & Dates",
        accessor: (op) => op.completionDate,
      },
      { key: "createdAt", label: "Created Date", type: "date", group: "Financials & Dates", accessor: (op) => op.createdAt },
      { key: "updatedAt", label: "Last Updated Date", type: "date", group: "Financials & Dates", accessor: (op) => op.updatedAt },
    ],
    []
  );

  // Filtered List
  const baseFilteredOperations = operations.filter((op) => {
    if (
      activeTab === "COMPLETED" &&
      op.stage !== OperationStage.QUALITY &&
      op.internalStage !== "Closed Won"
    )
      return false;
    if (
      activeTab === "PENDING" &&
      (op.stage === OperationStage.QUALITY || op.internalStage === "Closed Won")
    )
      return false;

    if (
      selectedTeamType !== "ALL" &&
      normalizeTeamType(op.teamType) !== normalizeTeamType(selectedTeamType)
    )
      return false;

    if (selectedStage !== "ALL" && op.internalStage !== selectedStage) return false;

    if (selectedCompanyType !== "ALL") {
      const cType = (op.companyType || (op.workflowData as any)?.companyType || "").toLowerCase();
      if (!cType.includes(selectedCompanyType.toLowerCase())) return false;
    }

    if (selectedTlId !== "ALL" && op.assignedTlId !== selectedTlId) return false;
    if (selectedTmId !== "ALL" && op.assignedTmId !== selectedTmId) return false;

    if (dateFrom && new Date(op.createdAt) < new Date(dateFrom)) return false;
    if (dateTo && new Date(op.createdAt) > new Date(dateTo + "T23:59:59")) return false;

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      const match =
        op.operationNumber.toLowerCase().includes(q) ||
        op.dealNumber.toLowerCase().includes(q) ||
        op.companyName.toLowerCase().includes(q) ||
        op.clientName.toLowerCase().includes(q) ||
        op.clientPhone.includes(q) ||
        (op.clientEmail && op.clientEmail.toLowerCase().includes(q)) ||
        op.serviceName.toLowerCase().includes(q) ||
        op.internalStage.toLowerCase().includes(q) ||
        (op.assignedTlName && op.assignedTlName.toLowerCase().includes(q)) ||
        (op.assignedTmName && op.assignedTmName.toLowerCase().includes(q)) ||
        (op.caCs1Name && op.caCs1Name.toLowerCase().includes(q)) ||
        (op.caCs2Name && op.caCs2Name.toLowerCase().includes(q)) ||
        (op.applicationId && op.applicationId.toLowerCase().includes(q)) ||
        (op.incubatorName && op.incubatorName.toLowerCase().includes(q));
      if (!match) return false;
    }

    return true;
  });

  const filteredOperations = useMemo(
    () =>
      evaluateDynamicFilters(
        baseFilteredOperations,
        operationFilterFields,
        dynLogic,
        dynConditions
      ),
    [baseFilteredOperations, operationFilterFields, dynLogic, dynConditions]
  );

  // Inline TL / TM Assignment Handler
  const handleInlineAssign = async (
    op: SerializedOperation,
    field: "assignedTlId" | "assignedTmId",
    newId: string
  ) => {
    const cleanId = newId || null;
    const prevTlId = op.assignedTlId;
    const prevTlName = op.assignedTlName;
    const prevTmId = op.assignedTmId;
    const prevTmName = op.assignedTmName;

    const resolvedName =
      field === "assignedTlId"
        ? inlineTlOptions.find((e) => e.id === cleanId)?.name ||
        masterData.allEmployees.find((e) => e.id === cleanId)?.name ||
        null
        : inlineTmOptions.find((e) => e.id === cleanId)?.name ||
        masterData.allEmployees.find((e) => e.id === cleanId)?.name ||
        null;

    // Optimistic update
    setOperations((prev) =>
      prev.map((row) =>
        row.id === op.id
          ? {
            ...row,
            ...(field === "assignedTlId"
              ? { assignedTlId: cleanId, assignedTlName: cleanId ? resolvedName : null }
              : { assignedTmId: cleanId, assignedTmName: cleanId ? resolvedName : null }),
          }
          : row
      )
    );

    setAssigningOpId(op.id);
    try {
      const res = await assignOperationStaffAction(op.id, {
        [field]: cleanId,
      });
      if (!res.success) {
        // Revert optimistic update
        setOperations((prev) =>
          prev.map((row) =>
            row.id === op.id
              ? {
                ...row,
                assignedTlId: prevTlId,
                assignedTlName: prevTlName,
                assignedTmId: prevTmId,
                assignedTmName: prevTmName,
              }
              : row
          )
        );
        toast.error(res.error || "Failed to update assignment.");
      } else {
        toast.success(
          `${field === "assignedTlId" ? "TL" : "TM"} updated for ${op.operationNumber}`
        );
      }
    } catch (err: any) {
      setOperations((prev) =>
        prev.map((row) =>
          row.id === op.id
            ? {
              ...row,
              assignedTlId: prevTlId,
              assignedTlName: prevTlName,
              assignedTmId: prevTmId,
              assignedTmName: prevTmName,
            }
            : row
        )
      );
      toast.error(err?.message || "Failed to update assignment.");
    } finally {
      setAssigningOpId(null);
    }
  };

  // Handle Workflow Save
  const handleWorkflowSubmit = async (data: OperationFormData) => {
    if (!selectedOperation) return;
    setIsSubmittingWorkflow(true);
    try {
      const res = await updateOperationWorkflowAction(selectedOperation.id, data);
      if (res.success) {
        const nextTeamType = data.teamType
          ? normalizeTeamType(data.teamType)
          : selectedOperation.teamType;
        setOperations((prev) =>
          prev.map((op) =>
            op.id === selectedOperation.id
              ? {
                ...op,
                teamType: nextTeamType,
                assignedTlId: data.assignedTlId || null,
                assignedTlName: data.assignedTlId
                  ? masterData.teamLeaders.find((tl) => tl.id === data.assignedTlId)?.name ||
                  masterData.allEmployees.find((e) => e.id === data.assignedTlId)?.name ||
                  op.assignedTlName
                  : null,
                assignedTmId: data.assignedTmId || null,
                assignedTmName: data.assignedTmId
                  ? masterData.teamMembers.find((tm) => tm.id === data.assignedTmId)?.name ||
                  masterData.allEmployees.find((e) => e.id === data.assignedTmId)?.name ||
                  op.assignedTmName
                  : null,
                caCs1Id: data.caCs1Id || null,
                caCs1Name: data.caCs1Id
                  ? masterData.caCsList.find((c) => c.id === data.caCs1Id)?.name ||
                  op.caCs1Name
                  : null,
                caCs2Id: data.caCs2Id || null,
                caCs2Name: data.caCs2Id
                  ? masterData.caCsList.find((c) => c.id === data.caCs2Id)?.name ||
                  op.caCs2Name
                  : null,
                internalStage: data.internalStage,
                status: data.status,
                projectAssignDate: data.projectAssignDate || null,
                applicationId: data.applicationId?.trim() || null,
                applicationPassword: data.applicationPassword || null,
                incubatorName: data.incubatorName?.trim() || null,
                workflowData: data.workflowData,
              }
              : op
          )
        );
        toast.success(`Operation ${selectedOperation.operationNumber} updated successfully!`);
        setIsFormOpen(false);
        setSelectedOperation(null);
      } else {
        toast.error(res.error || "Failed to update operation.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setIsSubmittingWorkflow(false);
    }
  };

  // Handle Send to Quality (with Automatic Parent Roll-Up feedback)
  const handleSendToQuality = async (operationId: string) => {
    setActionPendingId(operationId);
    try {
      const res = await sendOperationToQualityAction(operationId);
      if (res.success) {
        setOperations((prev) =>
          prev.map((op) =>
            op.id === operationId
              ? {
                ...op,
                stage: OperationStage.QUALITY,
                internalStage: "Closed Won",
                status: "Approved",
              }
              : op
          )
        );

        if (res.data?.rolledUpToParent) {
          toast.success(
            "Operation submitted to Quality! All service operations completed — Parent Deal automatically rolled up to Quality Review!",
            { duration: 6000 }
          );
        } else {
          toast.success("Operation file submitted to Quality Audit!");
        }
      } else {
        toast.error(res.error || "Failed to submit to quality.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setActionPendingId(null);
    }
  };

  // Manage View Draft Helpers (Strictly Per-User)
  const toggleDraftColumn = (key: OperationColumnKey) => {
    setDraftConfig((prev) => {
      const exists = prev.visibleColumns.includes(key);
      if (exists && prev.visibleColumns.length <= 1) {
        toast.info("At least one column must remain visible.");
        return prev;
      }
      const visibleColumns = exists
        ? prev.visibleColumns.filter((k) => k !== key)
        : [...prev.visibleColumns, key];
      return { ...prev, visibleColumns };
    });
  };

  const moveDraftColumn = (key: OperationColumnKey, dir: -1 | 1) => {
    setDraftConfig((prev) => {
      const idx = prev.columnOrder.indexOf(key);
      if (idx === -1) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.columnOrder.length) return prev;
      const nextOrder = [...prev.columnOrder];
      const [item] = nextOrder.splice(idx, 1);
      nextOrder.splice(target, 0, item);
      return { ...prev, columnOrder: nextOrder };
    });
  };

  const handleSaveMyView = async () => {
    setIsSavingView(true);
    const normalized = normalizeOperationsViewConfig(draftConfig);
    try {
      const res = await saveMyOperationsViewConfigAction(normalized);
      if (res.success && res.data) {
        setViewConfig(res.data);
        setDraftConfig(res.data);
        try {
          localStorage.setItem(localStorageKey, JSON.stringify(res.data));
        } catch {
          // ignore
        }
        toast.success("Your personal Operations table view has been saved.");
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
      const res = await saveMyOperationsViewConfigAction(null);
      const resetCfg = res.success && res.data ? res.data : DEFAULT_OPERATIONS_VIEW_CONFIG;
      setViewConfig(resetCfg);
      setDraftConfig(resetCfg);
      try {
        localStorage.removeItem(localStorageKey);
      } catch {
        // ignore
      }
      toast.success("View reset to default columns.");
      setIsManageViewOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Failed to reset view.");
    } finally {
      setIsSavingView(false);
    }
  };

  const renderHeaderCell = (colKey: OperationColumnKey) => {
    switch (colKey) {
      case "operationNumber":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[140px] whitespace-nowrap">
            Operation #
          </th>
        );
      case "parentDealCompany":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[220px] whitespace-nowrap">
            Parent Deal &amp; Company
          </th>
        );
      case "serviceTeamType":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[180px] whitespace-nowrap">
            Service &amp; Team Type
          </th>
        );
      case "incubatorAssign":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[165px] whitespace-nowrap">
            Incubator &amp; Assign Date
          </th>
        );
      case "stage":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[130px] whitespace-nowrap">
            Stage
          </th>
        );
      case "operationStage":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[190px] whitespace-nowrap">
            Operation Stage
          </th>
        );
      case "assignedStaff":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[220px] whitespace-nowrap">
            Assigned TL &amp; TM
          </th>
        );
      case "statusScore":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[130px] whitespace-nowrap">
            Status &amp; Score
          </th>
        );
      case "dealValue":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[120px] whitespace-nowrap">
            Deal Value
          </th>
        );
      case "contactInfo":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[185px] whitespace-nowrap">
            Contact Phone / Email
          </th>
        );
      case "applicationId":
        return (
          <th key={colKey} className="py-3 px-4 min-w-[140px] whitespace-nowrap">
            Application ID
          </th>
        );
      case "actions":
        return (
          <th
            key={colKey}
            className="py-3 px-4 min-w-[195px] text-right whitespace-nowrap sticky right-0 z-20 bg-slate-50/95 backdrop-blur-xs shadow-[-8px_0_14px_-10px_rgba(15,23,42,0.12)]"
          >
            Actions
          </th>
        );
    }
  };

  const renderBodyCell = (op: SerializedOperation, colKey: OperationColumnKey) => {
    const isPendingAction = actionPendingId === op.id;
    const isAssigningThis = assigningOpId === op.id;

    switch (colKey) {
      case "operationNumber":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[140px] whitespace-nowrap align-top">
            <div className="font-mono font-bold text-slate-900 flex items-center gap-1.5 whitespace-nowrap">
              <GitBranch className="h-3.5 w-3.5 text-[#F0944D] shrink-0" />
              <span>{op.operationNumber}</span>
            </div>
            <span className="text-[10px] text-slate-400 block mt-0.5">
              {new Date(op.createdAt).toLocaleDateString("en-IN")}
            </span>
          </td>
        );

      case "parentDealCompany":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[220px] align-top">
            <div className="font-semibold text-slate-900 flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="truncate max-w-[185px]" title={op.companyName || "N/A"}>
                {op.companyName || "N/A"}
              </span>
            </div>
            <div className="mt-0.5">
              <Link
                href={`/crm/deals?dealId=${encodeURIComponent(op.dealId)}`}
                className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-[#588594] hover:text-[#F0944D] hover:underline whitespace-nowrap transition-colors"
                title={`Open Parent Deal ${op.dealNumber} (${op.companyName})`}
              >
                <span>Deal: {op.dealNumber}</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
              </Link>
            </div>
            <div className="text-[10px] text-slate-400 truncate max-w-[195px]">
              {op.clientName} ({op.clientPhone})
            </div>
            {op.dealValue ? (
              <div className="text-[10px] font-bold text-emerald-700 mt-0.5">
                ₹{op.dealValue.toLocaleString("en-IN")}
              </div>
            ) : null}
          </td>
        );

      case "serviceTeamType":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[180px] align-top">
            <div className="font-semibold text-slate-900 truncate max-w-[175px]" title={op.serviceName}>
              {op.serviceName}
            </div>
            <Badge
              variant="outline"
              className="bg-amber-50 text-amber-800 border-amber-300 text-[10px] font-bold mt-1 whitespace-nowrap"
            >
              {normalizeTeamType(op.teamType)}
            </Badge>
          </td>
        );

      case "incubatorAssign":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[165px] align-top">
            <div
              className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[155px]"
              title={op.incubatorName || ""}
            >
              {op.incubatorName || "—"}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5 whitespace-nowrap">
              Assign:{" "}
              {op.projectAssignDate
                ? new Date(op.projectAssignDate).toLocaleDateString("en-IN")
                : "—"}
            </div>
            {op.applicationId && (
              <div
                className="text-[10px] font-mono text-[#588594] truncate max-w-[155px]"
                title={op.applicationId}
              >
                ID: {op.applicationId}
              </div>
            )}
          </td>
        );

      case "stage":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[130px] whitespace-nowrap align-top">
            {op.stage === OperationStage.QUALITY ? (
              <Badge
                variant="outline"
                className="bg-purple-50 text-purple-800 border-purple-300 text-[10px] font-bold flex items-center gap-1 w-fit whitespace-nowrap"
              >
                <Award className="h-3 w-3 shrink-0" />
                Quality Stage
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="bg-sky-50 text-sky-800 border-sky-300 text-[10px] font-bold flex items-center gap-1 w-fit whitespace-nowrap"
              >
                <Clock className="h-3 w-3 shrink-0" />
                Operation Stage
              </Badge>
            )}
          </td>
        );

      case "operationStage":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[190px] align-top">
            <span
              className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100/90 border border-slate-200/80 text-[11px] font-semibold text-slate-800 max-w-[200px] truncate"
              title={op.internalStage}
            >
              {op.internalStage}
            </span>
          </td>
        );

      case "assignedStaff":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[220px] align-top">
            {allowInlineAssign ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400 w-5 shrink-0">TL:</span>
                  <select
                    aria-label={`Assign Team Leader for ${op.operationNumber}`}
                    disabled={isAssigningThis}
                    value={op.assignedTlId || ""}
                    onChange={(e) => handleInlineAssign(op, "assignedTlId", e.target.value)}
                    className="h-7 flex-1 min-w-[140px] max-w-[175px] rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-800 focus:outline-none focus:border-[#F0944D] cursor-pointer disabled:opacity-60"
                  >
                    <option value="">Unassigned</option>
                    {op.assignedTlId &&
                      !inlineTlOptions.some((t) => t.id === op.assignedTlId) && (
                        <option value={op.assignedTlId}>
                          {op.assignedTlName || "Assigned TL"}
                        </option>
                      )}
                    {inlineTlOptions.map((tl) => (
                      <option key={tl.id} value={tl.id}>
                        {tl.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400 w-5 shrink-0">TM:</span>
                  <select
                    aria-label={`Assign Team Member for ${op.operationNumber}`}
                    disabled={isAssigningThis}
                    value={op.assignedTmId || ""}
                    onChange={(e) => handleInlineAssign(op, "assignedTmId", e.target.value)}
                    className="h-7 flex-1 min-w-[140px] max-w-[175px] rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-800 focus:outline-none focus:border-[#F0944D] cursor-pointer disabled:opacity-60"
                  >
                    <option value="">Unassigned</option>
                    {op.assignedTmId &&
                      !inlineTmOptions.some((t) => t.id === op.assignedTmId) && (
                        <option value={op.assignedTmId}>
                          {op.assignedTmName || "Assigned TM"}
                        </option>
                      )}
                    {inlineTmOptions.map((tm) => (
                      <option key={tm.id} value={tm.id}>
                        {tm.name}
                      </option>
                    ))}
                  </select>
                  {isAssigningThis && (
                    <Loader2 className="h-3 w-3 animate-spin text-[#F0944D] shrink-0" />
                  )}
                </div>
              </div>
            ) : (
              <div>
                <div className="text-[11px] text-slate-700 flex items-center gap-1">
                  <span className="text-slate-400 font-medium">TL:</span>
                  <span className="font-semibold">{op.assignedTlName || "Unassigned"}</span>
                </div>
                <div className="text-[11px] text-slate-700 flex items-center gap-1 mt-0.5">
                  <span className="text-slate-400 font-medium">TM:</span>
                  <span className="font-semibold">{op.assignedTmName || "Unassigned"}</span>
                </div>
              </div>
            )}

            {(op.caCs1Name || op.caCs2Name) && (
              <div className="text-[10px] text-indigo-700 bg-indigo-50/70 border border-indigo-200/60 rounded px-1.5 py-0.5 mt-1 flex flex-col gap-0.5">
                {op.caCs1Name && (
                  <div className="truncate max-w-[160px]">
                    <span className="font-medium text-slate-400">CA 1:</span> {op.caCs1Name}
                  </div>
                )}
                {op.caCs2Name && (
                  <div className="truncate max-w-[160px]">
                    <span className="font-medium text-slate-400">CA 2:</span> {op.caCs2Name}
                  </div>
                )}
              </div>
            )}
          </td>
        );

      case "statusScore":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[130px] whitespace-nowrap align-top">
            <div>
              {op.status === "COMPLETED" ? (
                <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300">
                  Completed
                </Badge>
              ) : op.status === "REJECTED" ? (
                <Badge variant="outline" className="bg-rose-50 text-rose-800 border-rose-300">
                  Revision Needed
                </Badge>
              ) : op.status === "ON_HOLD" ? (
                <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300">
                  On Hold
                </Badge>
              ) : (
                <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-300">
                  In Progress
                </Badge>
              )}
            </div>

            {op.qualityScore !== null && (
              <div className="text-[10px] font-bold text-purple-700 mt-1 flex items-center gap-1">
                <Award className="h-3 w-3" />
                Score: {op.qualityScore}/100
              </div>
            )}
          </td>
        );

      case "dealValue":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[120px] whitespace-nowrap align-top">
            <span className="font-bold text-emerald-700">
              {op.dealValue ? `₹${op.dealValue.toLocaleString("en-IN")}` : "—"}
            </span>
          </td>
        );

      case "contactInfo":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[185px] align-top">
            <div className="font-medium text-slate-800">{op.clientPhone || "—"}</div>
            {op.clientEmail && (
              <div className="text-[10px] text-slate-500 truncate max-w-[175px]" title={op.clientEmail}>
                {op.clientEmail}
              </div>
            )}
          </td>
        );

      case "applicationId":
        return (
          <td key={colKey} className="py-3 px-4 min-w-[140px] font-mono text-[11px] text-slate-700 align-top">
            {op.applicationId || "—"}
          </td>
        );

      case "actions":
        return (
          <td
            key={colKey}
            className="py-3 px-4 min-w-[195px] text-right whitespace-nowrap align-top sticky right-0 z-10 bg-white/95 group-hover:bg-slate-50/95 backdrop-blur-xs shadow-[-8px_0_14px_-10px_rgba(15,23,42,0.12)]"
          >
            <div className="flex items-center justify-end gap-1.5">
              {/* TM / TL Action: Send to Quality */}
              {canEditOperation && op.stage === OperationStage.OPERATION && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isPendingAction}
                  onClick={() => handleSendToQuality(op.id)}
                  className="h-7 text-[11px] font-semibold text-purple-700 border-purple-300 hover:bg-purple-50 gap-1 shadow-2xs shrink-0"
                  title="Submit Operation File to Quality Audit"
                >
                  {isPendingAction ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Award className="h-3 w-3" />
                  )}
                  Send to Quality
                </Button>
              )}

              {/* View Operation Details */}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setViewOperation(op)}
                className="h-7 w-7 text-slate-500 hover:text-sky-600 hover:bg-sky-50 transition-colors shrink-0"
                title="View Operation Details"
              >
                <Eye className="h-3.5 w-3.5" />
              </Button>

              {/* Edit / Manage Workflow Modal */}
              {canEditOperation && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setSelectedOperation(op);
                    setIsFormOpen(true);
                  }}
                  className="h-7 w-7 text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
                  title="Edit Assignment & Stage"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </Button>
              )}

              {/* Super Admin Only: Delete Operation */}
              {isSuperAdmin && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setDeleteTargetOp(op)}
                  className="h-7 w-7 text-rose-500 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                  title="Delete Operation (Super Admin Only)"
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
    <PermissionGuard product="CRM" moduleKey="operations">
      <div className="space-y-6">
        {/* 1. METRICS CARDS */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Total Operations
                </p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1">{totalCount}</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Auto-spawned service child records</p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700">
                <GitBranch className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Pending Execution
                </p>
                <h3 className="text-2xl font-bold text-[#F0944D] mt-1">{pendingOperationsCount}</h3>
                <p className="text-[11px] text-[#F0944D] font-medium mt-0.5">Stage: Operations TM / TL</p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-[#F0944D]/20 flex items-center justify-center text-[#F0944D]">
                <Clock className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  In Quality Review
                </p>
                <h3 className="text-2xl font-bold text-purple-700 mt-1">{qualityReviewCount}</h3>
                <p className="text-[11px] text-purple-600 font-medium mt-0.5">Stage: Quality Audit Desk</p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-600">
                <Award className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* 2. DYNAMIC WORKFLOW TABS & TOOLBAR */}
        <div className="relative z-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-2">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1">
            <button
              type="button"
              onClick={() => setActiveTab("ALL")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${activeTab === "ALL"
                ? "bg-slate-900 text-white shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
                }`}
            >
              All Files ({totalCount})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("COMPLETED")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${activeTab === "COMPLETED"
                ? "bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
                }`}
            >
              Completed Files (Stage = Quality) ({qualityReviewCount})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("PENDING")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${activeTab === "PENDING"
                ? "bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
                }`}
            >
              Pending Files (Stage ≠ Quality) ({pendingOperationsCount})
            </button>
          </div>

          {/* Export, Import & Per-User Manage View Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            {canBulkDeleteOperation && selectedOperationIds.length > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-50 border border-orange-200 text-xs text-[#F0944D] font-semibold">
                <span>{selectedOperationIds.length} selected</span>
                <button
                  type="button"
                  onClick={clearOperationSelection}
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
                className="h-8 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 gap-1.5 shrink-0"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#588594]" />
                <span>Manage View</span>
                <span className="ml-0.5 text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-600">
                  {viewConfig.visibleColumns.length}/{OPERATION_TABLE_COLUMNS.length}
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
                          visibleColumns: OPERATION_TABLE_COLUMNS.map((c) => c.key),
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
                              {COLUMN_LABEL_MAP[colKey] || colKey}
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
                      {isSavingView ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Check className="h-3 w-3" />
                      )}
                      Save My View
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {canExportOperation && (
              <BulkExportMenu
                moduleKey="operations"
                selectedIds={selectedOperationIds}
                totalCount={filteredOperations.length}
                searchQuery={search}
              />
            )}

            {canImportOperation && (isOperationHod || canManageAll) && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsBulkOpen(true)}
                className="h-8 text-xs font-semibold text-slate-700 hover:bg-slate-100 gap-1.5 shrink-0"
              >
                <UploadCloud className="h-3.5 w-3.5 text-[#F0944D]" />
                Import Operations
              </Button>
            )}
          </div>
        </div>

        {/* 3. DYNAMIC FILTERS & SEARCH BAR */}
        <div className="relative z-30 bg-white/70 backdrop-blur-md p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
          {/* Row 1: Search, Team Type, Operation Stage (Dependent), Company Type */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search op #, deal, company, App ID, Incubator..."
                className="pl-9 h-9 text-xs bg-white/90"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <select
                value={selectedTeamType}
                onChange={(e) => {
                  const nextTeam = e.target.value;
                  setSelectedTeamType(nextTeam);
                  if (
                    nextTeam !== "ALL" &&
                    selectedStage !== "ALL" &&
                    !getStagesForTeamType(nextTeam).includes(selectedStage)
                  ) {
                    setSelectedStage("ALL");
                  }
                }}
                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#F0944D]/50 focus:border-[#F0944D]"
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
                value={selectedStage}
                onChange={(e) => setSelectedStage(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#F0944D]/50 focus:border-[#F0944D]"
              >
                <option value="ALL">All Stages (Workflow)</option>
                {filterStageOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <select
                value={selectedCompanyType}
                onChange={(e) => setSelectedCompanyType(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#F0944D]/50 focus:border-[#F0944D]"
              >
                <option value="ALL">All Company Types</option>
                <option value="PVT LTD">Private Limited</option>
                <option value="LLP">LLP</option>
                <option value="Section 8">Section 8 Company</option>
                <option value="Public Limited">Public Limited</option>
                <option value="OPC">One Person Company</option>
                <option value="Sole Proprietorship">Sole Proprietorship</option>
                <option value="Partnership">Partnership</option>
              </select>
            </div>
          </div>

          {/* Row 2: TL, TM, Date From, Date To, Reset */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1 border-t border-slate-100">
            <div>
              <select
                value={selectedTlId}
                onChange={(e) => setSelectedTlId(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#F0944D]/50"
              >
                <option value="ALL">All Team Leaders</option>
                {inlineTlOptions.map((tl) => (
                  <option key={tl.id} value={tl.id}>
                    TL: {tl.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <select
                value={selectedTmId}
                onChange={(e) => setSelectedTmId(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#F0944D]/50"
              >
                <option value="ALL">All Team Members</option>
                {inlineTmOptions.map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    TM: {tm.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-semibold text-slate-400 shrink-0">From:</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-700 focus:outline-hidden focus:ring-1 focus:ring-[#F0944D]"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-semibold text-slate-400 shrink-0">To:</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-700 focus:outline-hidden focus:ring-1 focus:ring-[#F0944D]"
              />
            </div>

            <div className="flex items-center justify-end">
              {isAnyFilterActive ? (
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
              ) : (
                <span className="text-[11px] text-slate-400 self-center text-right w-full pr-1">
                  Showing {filteredOperations.length} of {totalCount}
                </span>
              )}
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100">
            <DynamicFilterBuilder
              module="OPERATIONS"
              fields={operationFilterFields}
              rows={operations}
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

        {/* 4. OPERATIONS DATA TABLE */}
        <div className="bg-white/80 backdrop-blur-md border border-slate-200/80 rounded-2xl shadow-xs overflow-x-clip">
          <StickyHorizontalTable>
            <table className="w-full min-w-[1100px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/70 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                  {canBulkDeleteOperation && (
                    <th className="py-3 px-3 w-10 text-center">
                      <input
                        ref={(el) => {
                          if (el) {
                            el.indeterminate = getOperationSelectionState(
                              filteredOperations.map((o) => o.id)
                            ).isIndeterminate;
                          }
                        }}
                        type="checkbox"
                        checked={
                          getOperationSelectionState(filteredOperations.map((o) => o.id))
                            .isAllPageSelected
                        }
                        onChange={() => toggleOperationAll(filteredOperations.map((o) => o.id))}
                        className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                      />
                    </th>
                  )}
                  {activeColumns.map((colKey) => renderHeaderCell(colKey))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOperations.length === 0 ? (
                  <tr>
                    <td
                      colSpan={(canBulkDeleteOperation ? 1 : 0) + activeColumns.length}
                      className="py-12 text-center text-slate-400"
                    >
                      <div className="flex flex-col items-center justify-center space-y-2">
                        <GitBranch className="h-8 w-8 text-slate-300" />
                        <p className="font-semibold text-slate-600">No operations found</p>
                        <p className="text-xs text-slate-400">
                          {search
                            ? "Try adjusting your search criteria"
                            : "Commercial deals handed to Operations will auto-spawn here."}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredOperations.map((op) => (
                    <tr key={op.id} className="hover:bg-slate-50/60 transition-colors group">
                      {canBulkDeleteOperation && (
                        <td className="py-3 px-3 text-center align-top" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedOperationIds.includes(op.id)}
                            onChange={() => toggleOperationOne(op.id)}
                            className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                          />
                        </td>
                      )}
                      {activeColumns.map((colKey) => renderBodyCell(op, colKey))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </StickyHorizontalTable>
        </div>

        {/* 5. MODALS */}
        <OperationDetailModal
          open={Boolean(viewOperation)}
          onOpenChange={(open) => !open && setViewOperation(null)}
          operation={viewOperation}
          onEdit={() => {
            if (viewOperation && canEditOperation) {
              setSelectedOperation(viewOperation);
              setIsFormOpen(true);
            }
          }}
          canEdit={canEditOperation}
        />

        <OperationFormModal
          open={isFormOpen}
          onOpenChange={setIsFormOpen}
          operation={selectedOperation}
          masterData={masterData}
          onSubmit={handleWorkflowSubmit}
          onSendToQuality={handleSendToQuality}
          isSubmitting={isSubmittingWorkflow}
        />

        {canImportOperation && (
          <RelationalCrmImportModal
            open={isBulkOpen}
            onOpenChange={setIsBulkOpen}
            mode="operations"
            onSuccess={() => window.location.reload()}
          />
        )}

        <SuperAdminDeleteDialog
          open={Boolean(deleteTargetOp)}
          onOpenChange={(open) => {
            if (!open) setDeleteTargetOp(null);
          }}
          entityName="Operation Record"
          recordLabel={
            deleteTargetOp
              ? `${deleteTargetOp.operationNumber} — ${deleteTargetOp.serviceName}`
              : ""
          }
          isDeleting={isDeletingOp}
          onConfirm={handleConfirmDeleteOp}
        />

        <SuperAdminBulkActionBar
          isSuperAdmin={canBulkDeleteOperation}
          selectedCount={selectedOperationIds.length}
          moduleName="Internal Operations"
          onClear={clearOperationSelection}
          isDeleting={isBulkDeleting}
          onConfirmDelete={() =>
            runOperationBulkDelete({
              moduleKey: "operations",
              onDeleted: (deletedIds) => {
                setOperations((prev) => prev.filter((item) => !deletedIds.includes(item.id)));
                router.refresh();
              },
            })
          }
        />
      </div>
    </PermissionGuard>
  );
}
