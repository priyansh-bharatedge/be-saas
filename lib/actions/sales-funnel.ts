"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getCrmUserScope } from "@/lib/auth/crm-scope";
import { resolveSalesFunnelScope } from "@/lib/crm/sales-funnel-scope";
import { requirePermission, isSuperAdminUser, isItDepartment } from "@/lib/auth/rbac";
import {
  FunnelColumnFieldType,
  Prisma,
  Role,
  SalesFunnelSheetType,
  SystemRole,
} from "@prisma/client";
import { getBranchKey } from "@/lib/constants/branches";
import { getIstComponents } from "@/lib/hrms/attendance-rules";
import {
  buildExtendedFollowUpHodNotifications,
  buildHighValueTierNotifications,
  canApproveExtendedFollowUp,
  canManageFunnelWorkspace,
  computeFollowUpApprovalTransition,
  CORE_SYSTEM_COLUMN_KEYS,
  ensureCommonHighValueSheet,
  ensureOpenPoolSheet,
  ensureSalesFunnelDefaultColumns,
  ensureSalesFunnelSheetForEmployee,
  EscalationRunSummary,
  findDuplicateSalesFunnelPhone,
  FUNNEL_ENTRY_STATUSES,
  FunnelEntryStatus,
  funnelEntryUpdateSchema,
  getFunnelDisplayLabel,
  getMissedEscalationTier,
  getStatusColumnOptions,
  isBranchManagerTitle,
  isClosedFunnelStatus,
  isExtendedFollowUpDate,
  isNotInterestedStatus,
  isSalesDepartmentEmployee,
  isSalesHodEmployee,
  normalizeSalesFunnelPhone,
  parseFollowUpDateInput,
  RemarkLogItem,
  runSalesFunnelEscalationEngine,
  sanitizeFunnelSelectOptions,
  splitCityAndState,
  syncAllSalesFunnelSheets,
  validateFunnelRowAgainstColumns,
} from "@/lib/hrms/sales-funnel";
import { canPerformFunnelMassDelete } from "@/lib/hrms/sales-funnel-mass-delete";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  statusCode?: number;
  code?: string;
  notice?: string;
  requiresHodVerification?: boolean;
  followUpApprovalStatus?: string;
}

export interface SerializedFunnelColumn {
  id: string;
  key: string;
  label: string;
  fieldType: FunnelColumnFieldType;
  options: string[] | null;
  isRequired: boolean;
  isSystem: boolean;
  isVisible: boolean;
  sortOrder: number;
}

export interface SerializedFunnelSheet {
  id: string;
  name: string;
  sheetType: SalesFunnelSheetType | "ALL_EMPLOYEES";
  ownerBdmId: string | null;
  ownerBdmName: string | null;
  ownerBdmEmail: string | null;
  ownerBdmBranch: string | null;
  sharedWithEmployeeIds: string[];
  shareWithAllSales: boolean;
  entriesCount: number;
  totalTicketSize?: number;
  ownerRole?: "BM" | "TL" | "TM" | "HOD" | "ADMIN";
  ownerTlName?: string | null;
  updatedAt: string;
}

export interface SerializedFunnelEntry {
  id: string;
  sheetId: string;
  bdmId: string;
  bdmName: string;
  bdmEmail: string;
  bdmBranch: string;
  companyName: string;
  contactPersonName: string;
  phone: string;
  email: string | null;
  city: string | null;
  state: string | null;
  cityState: string | null;
  serviceInquired: string;
  ticketSize: number;
  ticketTier: string;
  assignedTlId: string | null;
  assignedBmId: string | null;
  assignedHodId: string | null;
  firstStatus: string | null;
  talkTimeMinutes: number;
  status: string;
  notInterestedReason: string | null;
  followUpDate: string | null; // YYYY-MM-DD
  followUpApprovalStatus: string;
  requestedFollowUpDate: string | null; // YYYY-MM-DD
  approvedFollowUpDate: string | null; // YYYY-MM-DD
  followUpApprovalRequestedAt: string | null;
  followUpReviewedById: string | null;
  followUpReviewedByName: string | null;
  followUpReviewedAt: string | null;
  followUpReviewNote: string | null;
  remark: string | null;
  tlRemark: string | null;
  bmRemark: string | null;
  hodRemark: string | null;
  remarkLog: RemarkLogItem[];
  remarkUpdatedAt: string | null;
  customFields: Record<string, unknown>;
  isOpenPool: boolean;
  movedToOpenAt: string | null;
  previousBdmId: string | null;
  previousBdmName: string | null;
  claimedByBdmId: string | null;
  claimedByBdmName: string | null;
  claimedAt: string | null;
  isMissedFollowUp: boolean;
  missedEscalationTier: string | null;
  missedTierLabel: string | null;
  missedDetectedAt: string | null;
  importedAt: string;
  updatedAt: string;
}

export interface PendingHodApprovalItem {
  id: string;
  sheetId: string;
  sheetName: string;
  bdmId: string;
  bdmName: string;
  bdmBranch: string;
  companyName: string;
  contactPersonName: string;
  phone: string;
  serviceInquired: string;
  ticketSize: number;
  requestedFollowUpDate: string | null;
  daysOut: number;
  followUpApprovalRequestedAt: string | null;
  remark: string | null;
}

export interface FunnelEmployeeOption {
  id: string;
  name: string;
  email: string;
  department: string;
  designation: string;
  branch: string;
  systemRole: SystemRole;
  branchManagerId: string | null;
}

export interface SalesFunnelWorkspacePayload {
  sheets: SerializedFunnelSheet[];
  columns: SerializedFunnelColumn[];
  activeSheet: SerializedFunnelSheet | null;
  entries: SerializedFunnelEntry[];
  canManageWorkspace: boolean;
  canMassDeleteFunnel: boolean;
  canRunEscalations: boolean;
  canEditActiveSheet: boolean;
  canApproveExtendedFollowUp: boolean;
  pendingHodApprovals: PendingHodApprovalItem[];
  userFunnelRole: "ADMIN" | "HOD" | "BM" | "TL" | "BDM";
  currentUserId: string;
  highValueCount: number;
  openPoolCount: number;
  missedFollowUpCount: number;
  dueTodayCount: number;
  hasLinkedTeamMembers?: boolean;
  employees: FunnelEmployeeOption[];
}

function serializeColumn(col: {
  id: string;
  key: string;
  label: string;
  fieldType: FunnelColumnFieldType;
  options: Prisma.JsonValue | null;
  isRequired: boolean;
  isSystem: boolean;
  isVisible: boolean;
  sortOrder: number;
}): SerializedFunnelColumn {
  const sanitizedOpts = sanitizeFunnelSelectOptions(col.options);
  return {
    id: col.id,
    key: col.key,
    label: col.label,
    fieldType: col.fieldType,
    options:
      col.fieldType === FunnelColumnFieldType.SELECT && sanitizedOpts.length > 0
        ? sanitizedOpts
        : Array.isArray(col.options)
          ? sanitizedOpts
          : null,
    isRequired: col.isRequired,
    isSystem: col.isSystem,
    isVisible: col.isVisible,
    sortOrder: col.sortOrder,
  };
}

function serializeEntry(
  e: {
    id: string;
    sheetId: string;
    bdmId: string;
    bdm: {
      id: string;
      firstName: string;
      lastName: string;
      workEmail: string;
      branch: string;
    };
    bdmEmail?: string | null;
    companyName: string | null;
    contactPersonName: string | null;
    phone: string | null;
    email: string | null;
    city: string | null;
    state: string | null;
    cityState: string | null;
    serviceInquired: string | null;
    ticketSize: number;
    ticketTier: string;
    assignedTlId: string | null;
    assignedBmId: string | null;
    assignedHodId: string | null;
    firstStatus: string | null;
    talkTimeMinutes: number;
    status: string;
    notInterestedReason: string | null;
    followUpDate: Date | null;
    followUpApprovalStatus?: string | null;
    requestedFollowUpDate?: Date | null;
    approvedFollowUpDate?: Date | null;
    followUpApprovalRequestedAt?: Date | null;
    followUpReviewedById?: string | null;
    followUpReviewedAt?: Date | null;
    followUpReviewNote?: string | null;
    remark: string | null;
    tlRemark: string | null;
    bmRemark: string | null;
    hodRemark: string | null;
    remarkLog: Prisma.JsonValue;
    remarkUpdatedAt: Date | null;
    customFields: Prisma.JsonValue;
    isOpenPool: boolean;
    movedToOpenAt: Date | null;
    previousBdmId: string | null;
    claimedByBdmId: string | null;
    claimedAt: Date | null;
    isMissedFollowUp: boolean;
    missedEscalationTier: string | null;
    missedDetectedAt: Date | null;
    importedAt: Date;
    updatedAt: Date;
  },
  empNameMap: Map<string, string>
): SerializedFunnelEntry {
  const followUpKey = e.followUpDate
    ? new Date(e.followUpDate).toISOString().slice(0, 10)
    : null;
  const requestedFollowUpKey = e.requestedFollowUpDate
    ? new Date(e.requestedFollowUpDate).toISOString().slice(0, 10)
    : null;
  const approvedFollowUpKey = e.approvedFollowUpDate
    ? new Date(e.approvedFollowUpDate).toISOString().slice(0, 10)
    : null;
  const tierMeta = getMissedEscalationTier(Number(e.ticketSize || 0));
  const loc = splitCityAndState(e.city, e.state, e.cityState);

  return {
    id: e.id,
    sheetId: e.sheetId,
    bdmId: e.bdmId,
    bdmName: `${e.bdm.firstName} ${e.bdm.lastName}`.trim(),
    bdmEmail: e.bdmEmail || e.bdm.workEmail,
    bdmBranch: e.bdm.branch,
    companyName: e.companyName || "",
    contactPersonName: e.contactPersonName || "",
    phone: e.phone || "",
    email: e.email,
    city: loc.city,
    state: loc.state,
    cityState: loc.cityState,
    serviceInquired: e.serviceInquired || "",
    ticketSize: Number(e.ticketSize || 0),
    ticketTier: e.ticketTier || tierMeta.tier,
    assignedTlId: e.assignedTlId || null,
    assignedBmId: e.assignedBmId || null,
    assignedHodId: e.assignedHodId || null,
    firstStatus: e.firstStatus,
    talkTimeMinutes: Number(e.talkTimeMinutes || 0),
    status: e.status,
    notInterestedReason: e.notInterestedReason,
    followUpDate: followUpKey,
    followUpApprovalStatus: e.followUpApprovalStatus || "NONE",
    requestedFollowUpDate: requestedFollowUpKey,
    approvedFollowUpDate: approvedFollowUpKey,
    followUpApprovalRequestedAt: e.followUpApprovalRequestedAt
      ? e.followUpApprovalRequestedAt.toISOString()
      : null,
    followUpReviewedById: e.followUpReviewedById || null,
    followUpReviewedByName: e.followUpReviewedById
      ? empNameMap.get(e.followUpReviewedById) || null
      : null,
    followUpReviewedAt: e.followUpReviewedAt
      ? e.followUpReviewedAt.toISOString()
      : null,
    followUpReviewNote: e.followUpReviewNote || null,
    remark: e.remark,
    tlRemark: e.tlRemark,
    bmRemark: e.bmRemark,
    hodRemark: e.hodRemark,
    remarkLog: Array.isArray(e.remarkLog)
      ? (e.remarkLog as unknown as RemarkLogItem[])
      : [],
    remarkUpdatedAt: e.remarkUpdatedAt ? e.remarkUpdatedAt.toISOString() : null,
    customFields:
      e.customFields && typeof e.customFields === "object" && !Array.isArray(e.customFields)
        ? (e.customFields as Record<string, unknown>)
        : {},
    isOpenPool: Boolean(e.isOpenPool),
    movedToOpenAt: e.movedToOpenAt ? e.movedToOpenAt.toISOString() : null,
    previousBdmId: e.previousBdmId || null,
    previousBdmName: e.previousBdmId ? empNameMap.get(e.previousBdmId) || null : null,
    claimedByBdmId: e.claimedByBdmId || null,
    claimedByBdmName: e.claimedByBdmId ? empNameMap.get(e.claimedByBdmId) || null : null,
    claimedAt: e.claimedAt ? e.claimedAt.toISOString() : null,
    isMissedFollowUp: Boolean(e.isMissedFollowUp),
    missedEscalationTier: e.missedEscalationTier,
    missedTierLabel: tierMeta.badge,
    missedDetectedAt: e.missedDetectedAt ? e.missedDetectedAt.toISOString() : null,
    importedAt: e.importedAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

/**
 * Resolves whether a user can view a specific high-value entry inside HIGH_VALUE_COMMON
 * based on ticket tier (>10K -> TL, >50K -> TL + BM, >1L -> TL + BM + Sales HOD) or workspace admin rights.
 */
function canViewHighValueEntry(params: {
  entry: {
    bdmId: string;
    ticketSize: number;
    assignedTlId: string | null;
    assignedBmId: string | null;
    assignedHodId: string | null;
    bdm: { branch: string };
  };
  userId: string;
  isFullAdminOrLeadHandler: boolean;
  isPureSalesHod: boolean;
  isBranchManager: boolean;
  userBranchKey: string;
  isTeamLeader: boolean;
  allowedTeamUserIds: string[] | null;
}): boolean {
  const {
    entry,
    userId,
    isFullAdminOrLeadHandler,
    isPureSalesHod,
    isBranchManager,
    userBranchKey,
    isTeamLeader,
    allowedTeamUserIds,
  } = params;

  const ticket = Number(entry.ticketSize || 0);
  if (ticket <= 10000) return false;

  if (isFullAdminOrLeadHandler) return true;

  if (isPureSalesHod) {
    // Sales HOD sees > ₹1,00,000 across org, OR > ₹10,000 if they also directly manage the BDM
    if (ticket > 100000) return true;
    if (allowedTeamUserIds?.includes(entry.bdmId)) return true;
    return false;
  }

  if (isBranchManager) {
    return (
      ticket > 50000 &&
      (entry.assignedBmId === userId || Boolean(allowedTeamUserIds?.includes(entry.bdmId)))
    );
  }

  if (isTeamLeader) {
    return (
      ticket > 10000 &&
      (entry.assignedTlId === userId ||
        Boolean(allowedTeamUserIds?.includes(entry.bdmId)))
    );
  }

  return entry.bdmId === userId;
}

/**
 * Fetches the upgraded Sales Funnel workspace:
 * - Auto-provisions missing Sales BDM sheets, High-Value Common Sheet, Open Pool Sheet & default columns.
 * - Filters HIGH_VALUE_COMMON and OPEN_POOL dynamically by role, branch, TL team, and ticket tier.
 */
export async function getSalesFunnelWorkspaceAction(params?: {
  sheetId?: string;
  sheetOwnerId?: string;
  branch?: string;
}): Promise<ActionResult<SalesFunnelWorkspacePayload>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized. Please log in." };

    const perm = await requirePermission(user, "CRM", "sales_funnel", "canView");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getCrmUserScope(user, "sales_funnel");

    // Auto-provision singleton sheets, default dynamic columns, and missing active Sales BDM sheets
    await syncAllSalesFunnelSheets(user.id);

    const [currentEmp, allEmployees, columnsRaw, allSheetsRaw, highValueEntriesAll, openPoolCount] =
      await Promise.all([
        db.employee.findUnique({
          where: { id: user.id },
          select: {
            id: true,
            designation: true,
            jobTitle: true,
            department: true,
            branch: true,
            systemRole: true,
            status: true,
          },
        }),
        db.employee.findMany({
          where: { status: { not: "TERMINATED" } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            department: true,
            designation: true,
            jobTitle: true,
            branch: true,
            systemRole: true,
            teamLeaderId: true,
            reportingManagerId: true,
            branchManagerId: true,
          },
          orderBy: [{ firstName: "asc" }],
        }),
        db.salesFunnelColumn.findMany({
          orderBy: { sortOrder: "asc" },
        }),
        db.salesFunnelSheet.findMany({
          include: {
            ownerBdm: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                workEmail: true,
                branch: true,
                status: true,
              },
            },
          },
          orderBy: [{ sheetType: "asc" }, { name: "asc" }],
        }),
        db.salesFunnelEntry.findMany({
          where: {
            isOpenPool: false,
            AND: [
              { NOT: { status: { equals: "Converted", mode: "insensitive" } } },
              { NOT: { status: { equals: "Not Interested", mode: "insensitive" } } },
            ],
            ticketSize: { gt: 10000 },
          },
          include: {
            bdm: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                workEmail: true,
                branch: true,
              },
            },
          },
          orderBy: [{ ticketSize: "desc" }, { followUpDate: "asc" }],
        }),
        db.salesFunnelEntry.count({
          where: {
            isOpenPool: true,
            AND: [
              { NOT: { status: { equals: "Converted", mode: "insensitive" } } },
              { NOT: { status: { equals: "Not Interested", mode: "insensitive" } } },
            ],
          },
        }),
      ]);

    const bdmActiveCountsRaw = await db.salesFunnelEntry.groupBy({
      by: ["sheetId"],
      where: { isOpenPool: false },
      _count: { id: true },
      _sum: { ticketSize: true },
    });
    const activeCountBySheet = new Map(
      bdmActiveCountsRaw.map((g) => [g.sheetId, g._count.id])
    );
    const activeTicketBySheet = new Map(
      bdmActiveCountsRaw.map((g) => [g.sheetId, Number(g._sum.ticketSize) || 0])
    );

    const funnelScope = await resolveSalesFunnelScope(user, allEmployees);
    const canManage = funnelScope.canManageWorkspace;
    const isSuperAdmin = funnelScope.isSuperAdmin;
    const isLeadHandlerOrMarketing = funnelScope.isLeadHandlerOrMarketing;
    const isFullAdminOrLeadHandler = isSuperAdmin || isLeadHandlerOrMarketing;
    const isSalesHod = funnelScope.isSalesHod;
    const isPureSalesHod = isSalesHod && !isFullAdminOrLeadHandler;
    const isBranchManager = funnelScope.isBranchManager;

    const userFunnelRole: SalesFunnelWorkspacePayload["userFunnelRole"] =
      funnelScope.tier === "NONE" ? "BDM" : funnelScope.tier;

    const userBranchKey = getBranchKey(currentEmp?.branch);
    const isSalesEmp = currentEmp ? isSalesDepartmentEmployee(currentEmp) : false;

    // Scoped high-value entries visible to the current user inside HIGH_VALUE_COMMON
    const scopedHighValueEntries = highValueEntriesAll.filter((entry) =>
      canViewHighValueEntry({
        entry,
        userId: user.id,
        isFullAdminOrLeadHandler,
        isPureSalesHod,
        isBranchManager,
        userBranchKey,
        isTeamLeader: funnelScope.isTeamLeader,
        allowedTeamUserIds: funnelScope.allowedOwnerIds,
      })
    );

    const visibleSheetsRaw = allSheetsRaw.filter((sheet) => {
      if (sheet.sheetType === SalesFunnelSheetType.HIGH_VALUE_COMMON) {
        return (
          funnelScope.canViewAll ||
          isBranchManager ||
          funnelScope.isTeamLeader ||
          sheet.sharedWithEmployeeIds.includes(user.id)
        );
      }

      if (sheet.sheetType === SalesFunnelSheetType.OPEN_POOL) {
        return (
          funnelScope.canViewAll ||
          isBranchManager ||
          funnelScope.isTeamLeader ||
          sheet.sharedWithEmployeeIds.includes(user.id) ||
          (sheet.shareWithAllSales && isSalesEmp)
        );
      }

      // BDM_SHEET
      if (funnelScope.canViewAll) return true;
      if (sheet.ownerBdmId === user.id) return true;
      if (sheet.sharedWithEmployeeIds.includes(user.id)) return true;
      if (sheet.ownerBdmId && funnelScope.allowedOwnerIdSet.has(sheet.ownerBdmId)) {
        return true;
      }
      return false;
    });

    const serializedSheets: SerializedFunnelSheet[] = visibleSheetsRaw.map((s) => ({
      id: s.id,
      name: s.name,
      sheetType: s.sheetType,
      ownerBdmId: s.ownerBdmId,
      ownerBdmName: s.ownerBdm
        ? `${s.ownerBdm.firstName} ${s.ownerBdm.lastName}`.trim()
        : null,
      ownerBdmEmail: s.ownerBdm?.workEmail || null,
      ownerBdmBranch: s.ownerBdm?.branch || null,
      ownerRole: s.ownerBdmId ? funnelScope.roleByOwnerId[s.ownerBdmId] : undefined,
      ownerTlName: s.ownerBdmId ? funnelScope.tlNameByOwnerId[s.ownerBdmId] || null : null,
      sharedWithEmployeeIds: s.sharedWithEmployeeIds || [],
      shareWithAllSales: Boolean(s.shareWithAllSales),
      entriesCount:
        s.sheetType === SalesFunnelSheetType.HIGH_VALUE_COMMON
          ? scopedHighValueEntries.length
          : s.sheetType === SalesFunnelSheetType.OPEN_POOL
            ? openPoolCount
            : activeCountBySheet.get(s.id) || 0,
      totalTicketSize: activeTicketBySheet.get(s.id) || 0,
      updatedAt: s.updatedAt.toISOString(),
    }));

    const canViewAllEmployees = funnelScope.canViewAll || isSalesHod || isBranchManager;
    const requestedBranch =
      params?.branch && params.branch.trim().toUpperCase() !== "ALL"
        ? params.branch.trim()
        : "";
    const allBdmSheets = serializedSheets.filter(
      (s) => s.sheetType === SalesFunnelSheetType.BDM_SHEET
    );
    const allEmployeesSheet: SerializedFunnelSheet | null = canViewAllEmployees
      ? {
          id: "__ALL_EMPLOYEES__",
          name: "All Employees (Combined)",
          sheetType: "ALL_EMPLOYEES",
          ownerBdmId: "ALL",
          ownerBdmName: "All Employees",
          ownerBdmEmail: requestedBranch
            ? `Branch: ${requestedBranch} • All BDM Sheets Combined`
            : "All BDM Sheets Combined",
          ownerBdmBranch: requestedBranch || null,
          sharedWithEmployeeIds: [],
          shareWithAllSales: false,
          entriesCount: allBdmSheets.reduce((sum, s) => sum + (s.entriesCount || 0), 0),
          totalTicketSize: allBdmSheets.reduce((sum, s) => sum + (s.totalTicketSize || 0), 0),
          updatedAt: new Date().toISOString(),
        }
      : null;

    if (allEmployeesSheet) {
      serializedSheets.unshift(allEmployeesSheet);
    }

    const wantsAllEmployees =
      params?.sheetId === "__ALL_EMPLOYEES__" ||
      params?.sheetOwnerId?.trim().toUpperCase() === "ALL";

    if (wantsAllEmployees && !canViewAllEmployees) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: You do not have access to All Employees combined view.",
      };
    }

    if (params?.sheetId && !serializedSheets.some((s) => s.id === params.sheetId)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: You do not have access to this Sales Funnel sheet.",
      };
    }

    const activeSheet =
      (wantsAllEmployees && allEmployeesSheet ? allEmployeesSheet : null) ||
      (params?.sheetId
        ? serializedSheets.find((s) => s.id === params.sheetId)
        : null) ||
      (params?.sheetOwnerId && params.sheetOwnerId.trim().toUpperCase() !== "ALL"
        ? serializedSheets.find(
            (s) =>
              s.sheetType === SalesFunnelSheetType.BDM_SHEET &&
              s.ownerBdmId === params.sheetOwnerId
          ) || serializedSheets.find((s) => s.ownerBdmId === params.sheetOwnerId)
        : null) ||
      serializedSheets.find(
        (s) => s.sheetType === SalesFunnelSheetType.BDM_SHEET && s.ownerBdmId === user.id
      ) ||
      serializedSheets.find((s) => s.sheetType === SalesFunnelSheetType.BDM_SHEET) ||
      serializedSheets[0] ||
      null;

    const empNameMap = new Map(
      allEmployees.map((emp) => [emp.id, `${emp.firstName} ${emp.lastName}`.trim()])
    );

    let entriesRaw: Parameters<typeof serializeEntry>[0][] = [];
    if (activeSheet) {
      if (activeSheet.sheetType === "ALL_EMPLOYEES") {
        const rawCombined = await db.salesFunnelEntry.findMany({
          where: {
            ...(funnelScope.canViewAll ? {} : { bdmId: { in: funnelScope.allowedOwnerIds } }),
          },
          include: {
            bdm: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                workEmail: true,
                branch: true,
              },
            },
          },
          orderBy: [{ updatedAt: "desc" }, { importedAt: "desc" }],
        });
        const targetBranchKey = requestedBranch ? getBranchKey(requestedBranch) : null;
        entriesRaw = targetBranchKey
          ? rawCombined.filter((e) => getBranchKey(e.bdm?.branch) === targetBranchKey)
          : rawCombined;
        activeSheet.entriesCount = entriesRaw.length;
        activeSheet.totalTicketSize = entriesRaw.reduce(
          (sum, e) => sum + (Number(e.ticketSize) || 0),
          0
        );
      } else if (activeSheet.sheetType === SalesFunnelSheetType.HIGH_VALUE_COMMON) {
        entriesRaw = scopedHighValueEntries;
      } else if (activeSheet.sheetType === SalesFunnelSheetType.OPEN_POOL) {
        entriesRaw = await db.salesFunnelEntry.findMany({
          where: {
            isOpenPool: true,
            AND: [
              { NOT: { status: { equals: "Converted", mode: "insensitive" } } },
              { NOT: { status: { equals: "Not Interested", mode: "insensitive" } } },
            ],
          },
          include: {
            bdm: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                workEmail: true,
                branch: true,
              },
            },
          },
          orderBy: [{ movedToOpenAt: "desc" }, { ticketSize: "desc" }],
        });
      } else {
        entriesRaw = await db.salesFunnelEntry.findMany({
          where: {
            sheetId: activeSheet.id,
            isOpenPool: false,
          },
          include: {
            bdm: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                workEmail: true,
                branch: true,
              },
            },
          },
          orderBy: [{ importedAt: "desc" }, { updatedAt: "desc" }],
        });
      }
    }

    const ist = getIstComponents(new Date());
    const todayKey = ist.normalizedDate.toISOString().slice(0, 10);

    let dueTodayCount = 0;
    let missedFollowUpCount = 0;
    const serializedEntries: SerializedFunnelEntry[] = entriesRaw.map((e) => {
      const followUpKey = e.followUpDate
        ? new Date(e.followUpDate).toISOString().slice(0, 10)
        : null;
      if (followUpKey === todayKey && !isClosedFunnelStatus(e.status)) {
        dueTodayCount += 1;
      }
      if (e.isMissedFollowUp && !isClosedFunnelStatus(e.status)) {
        missedFollowUpCount += 1;
      }

      return serializeEntry(e, empNameMap);
    });

    const canEditActiveSheet = Boolean(
      activeSheet &&
        activeSheet.sheetType !== SalesFunnelSheetType.OPEN_POOL &&
        (funnelScope.canViewAll ||
          activeSheet.sheetType === "ALL_EMPLOYEES" ||
          activeSheet.sheetType === SalesFunnelSheetType.HIGH_VALUE_COMMON ||
          (activeSheet.sheetType === SalesFunnelSheetType.BDM_SHEET &&
            Boolean(
              activeSheet.ownerBdmId &&
                funnelScope.allowedOwnerIdSet.has(activeSheet.ownerBdmId)
            )))
    );

    const employees: FunnelEmployeeOption[] = allEmployees.map((emp) => ({
      id: emp.id,
      name: `${emp.firstName} ${emp.lastName}`.trim(),
      email: emp.workEmail,
      department: emp.department,
      designation: emp.designation,
      branch: emp.branch,
      systemRole: emp.systemRole,
      branchManagerId: emp.branchManagerId,
    }));

    const canApproveExt = canApproveExtendedFollowUp(
      user,
      currentEmp
        ? {
            department: currentEmp.department,
            systemRole: currentEmp.systemRole,
            designation: currentEmp.designation,
            jobTitle: currentEmp.jobTitle,
          }
        : undefined
    );

    const pendingHodApprovals: PendingHodApprovalItem[] = canApproveExt
      ? (
          await db.salesFunnelEntry.findMany({
            where: {
              isOpenPool: false,
              followUpApprovalStatus: "PENDING_HOD",
            },
            include: {
              bdm: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  branch: true,
                },
              },
              sheet: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
            orderBy: [
              { followUpApprovalRequestedAt: "asc" },
              { importedAt: "asc" },
            ],
          })
        ).map((item) => {
          const targetDate = item.requestedFollowUpDate ?? item.followUpDate;
          const extInfo = isExtendedFollowUpDate(targetDate);
          return {
            id: item.id,
            sheetId: item.sheetId,
            sheetName: item.sheet.name,
            bdmId: item.bdmId,
            bdmName: `${item.bdm.firstName} ${item.bdm.lastName}`.trim(),
            bdmBranch: item.bdm.branch,
            companyName: item.companyName || "",
            contactPersonName: item.contactPersonName || "",
            phone: item.phone || "",
            serviceInquired: item.serviceInquired || "",
            ticketSize: Number(item.ticketSize || 0),
            requestedFollowUpDate: targetDate
              ? targetDate.toISOString().slice(0, 10)
              : null,
            daysOut: extInfo.daysOut,
            followUpApprovalRequestedAt: item.followUpApprovalRequestedAt
              ? item.followUpApprovalRequestedAt.toISOString()
              : item.importedAt.toISOString(),
            remark: item.remark,
          };
        })
      : [];

    const canMassDeleteFunnel = await canPerformFunnelMassDelete(
      user,
      currentEmp
        ? {
            role: user.role,
            systemRole: user.systemRole,
            department: currentEmp.department,
            designation: currentEmp.designation,
            jobTitle: currentEmp.jobTitle,
          }
        : undefined
    );

    return {
      success: true,
      data: {
        sheets: serializedSheets,
        columns: columnsRaw.map(serializeColumn),
        activeSheet,
        entries: serializedEntries,
        canManageWorkspace: canManage,
        canMassDeleteFunnel,
        canRunEscalations: canManage || isFullAdminOrLeadHandler || isSalesHod,
        canEditActiveSheet,
        canApproveExtendedFollowUp: canApproveExt,
        pendingHodApprovals,
        userFunnelRole,
        currentUserId: user.id,
        highValueCount: scopedHighValueEntries.length,
        openPoolCount,
        missedFollowUpCount,
        dueTodayCount,
        hasLinkedTeamMembers: funnelScope.hasLinkedTeamMembers,
        employees,
      },
    };
  } catch (err: unknown) {
    console.error("[getSalesFunnelWorkspaceAction Error]:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to load Sales Funnel workspace.",
    };
  }
}

// ==========================================
// DYNAMIC COLUMN SCHEMA ACTIONS
// ==========================================

export async function getSalesFunnelColumnsAction(): Promise<
  ActionResult<SerializedFunnelColumn[]>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, statusCode: 401, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "sales_funnel", "canView");
    if (!perm.allowed) {
      return { success: false, statusCode: 403, error: perm.error };
    }

    await ensureSalesFunnelDefaultColumns(user.id);
    const cols = await db.salesFunnelColumn.findMany({
      orderBy: { sortOrder: "asc" },
    });
    return { success: true, data: cols.map(serializeColumn) };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to load columns.",
    };
  }
}

export async function createSalesFunnelColumnAction(params: {
  label: string;
  fieldType: FunnelColumnFieldType;
  options?: string[] | string;
  isRequired?: boolean;
}): Promise<ActionResult<SerializedFunnelColumn>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, statusCode: 401, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: Only Lead Handler, Sales HOD, Admin, or Super Admin can manage columns.",
      };
    }

    const label = params.label.trim();
    if (!label) return { success: false, error: "Column label cannot be empty." };

    const fieldType = params.fieldType || FunnelColumnFieldType.TEXT;
    const cleanedOptions =
      fieldType === FunnelColumnFieldType.SELECT
        ? sanitizeFunnelSelectOptions(params.options)
        : [];

    if (fieldType === FunnelColumnFieldType.SELECT && cleanedOptions.length === 0) {
      return {
        success: false,
        error: "Select (Dropdown) columns must have at least one non-empty option.",
      };
    }

    const baseKey = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/(^_|_$)/g, "");
    const key = `${baseKey || "custom"}_${Date.now().toString().slice(-4)}`;

    const maxOrder = await db.salesFunnelColumn.aggregate({
      _max: { sortOrder: true },
    });

    const created = await db.salesFunnelColumn.create({
      data: {
        key,
        label,
        fieldType,
        options: cleanedOptions.length > 0 ? cleanedOptions : undefined,
        isRequired: Boolean(params.isRequired),
        isSystem: false,
        isVisible: true,
        sortOrder: (maxOrder._max.sortOrder ?? 11) + 1,
        createdById: user.id,
      },
    });

    revalidatePath("/crm/sales-funnel");
    return { success: true, data: serializeColumn(created) };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create column.",
    };
  }
}

export async function updateSalesFunnelColumnAction(params: {
  id: string;
  label?: string;
  fieldType?: FunnelColumnFieldType;
  options?: string[] | string | null;
  isRequired?: boolean;
  isVisible?: boolean;
}): Promise<ActionResult<SerializedFunnelColumn>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, statusCode: 401, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: Only Lead Handler, Sales HOD, Admin, or Super Admin can modify columns.",
      };
    }

    const existing = await db.salesFunnelColumn.findUnique({ where: { id: params.id } });
    if (!existing) {
      return { success: false, statusCode: 404, error: "Column not found." };
    }

    // Core protection prevents deleting or changing system key / fieldType / visibility,
    // while explicitly allowing label, options (e.g., Status dropdown choices), and isRequired updates.
    const isCore = existing.isSystem || CORE_SYSTEM_COLUMN_KEYS.has(existing.key);
    const effectiveFieldType =
      !isCore && params.fieldType !== undefined
        ? params.fieldType
        : existing.fieldType;

    let nextOptionsData: string[] | typeof Prisma.JsonNull | undefined = undefined;
    if (params.options !== undefined) {
      if (effectiveFieldType === FunnelColumnFieldType.SELECT) {
        const cleaned = sanitizeFunnelSelectOptions(params.options);
        if (cleaned.length === 0) {
          return {
            success: false,
            error: `"${existing.label}" must keep at least one dropdown option.`,
          };
        }
        nextOptionsData = cleaned;
      } else {
        nextOptionsData = Prisma.JsonNull;
      }
    } else if (!isCore && params.fieldType && params.fieldType !== FunnelColumnFieldType.SELECT) {
      nextOptionsData = Prisma.JsonNull;
    }

    const updated = await db.salesFunnelColumn.update({
      where: { id: params.id },
      data: {
        ...(params.label !== undefined && params.label.trim()
          ? { label: params.label.trim() }
          : {}),
        ...(!isCore && params.fieldType !== undefined
          ? { fieldType: params.fieldType }
          : {}),
        ...(nextOptionsData !== undefined ? { options: nextOptionsData } : {}),
        ...(existing.key !== "bdmEmail" && existing.key !== "ticketSize" && params.isRequired !== undefined
          ? { isRequired: params.isRequired }
          : {}),
        ...(!isCore && existing.key !== "ticketSize" && params.isVisible !== undefined
          ? { isVisible: params.isVisible }
          : {}),
      },
    });

    revalidatePath("/crm/sales-funnel");
    return { success: true, data: serializeColumn(updated) };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update column.",
    };
  }
}

export async function reorderSalesFunnelColumnsAction(
  orderedIds: string[]
): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return { success: false, error: "Forbidden." };
    }

    await db.$transaction(
      orderedIds.map((id, idx) =>
        db.salesFunnelColumn.update({
          where: { id },
          data: { sortOrder: idx },
        })
      )
    );

    revalidatePath("/crm/sales-funnel");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to reorder columns.",
    };
  }
}

export async function deleteSalesFunnelColumnAction(id: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return { success: false, error: "Forbidden." };
    }

    const col = await db.salesFunnelColumn.findUnique({ where: { id } });
    if (!col) return { success: false, error: "Column not found." };
    if (col.isSystem || CORE_SYSTEM_COLUMN_KEYS.has(col.key)) {
      return {
        success: false,
        error: `System workflow column "${col.label}" cannot be deleted.`,
      };
    }

    await db.salesFunnelColumn.delete({ where: { id } });
    revalidatePath("/crm/sales-funnel");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete column.",
    };
  }
}

// ==========================================
// SHEET CREATION, SHARING & DELETION
// ==========================================

export async function createBdmFunnelSheetAction(params: {
  ownerBdmId: string;
  name?: string;
  sharedWithEmployeeIds?: string[];
}): Promise<ActionResult<SerializedFunnelSheet>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });

    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return {
        success: false,
        error: "Forbidden: Only Lead Handler, Marketing, Sales HOD, or Super Admin can create BDM funnel tabs.",
      };
    }

    const ownerBdm = await db.employee.findUnique({
      where: { id: params.ownerBdmId },
      select: { id: true, firstName: true, lastName: true, workEmail: true, branch: true },
    });
    if (!ownerBdm) {
      return { success: false, error: "Selected BDM does not exist." };
    }

    const bdmName = `${ownerBdm.firstName} ${ownerBdm.lastName}`.trim();
    const sheetName = (params.name || "").trim() || bdmName;
    const shares = Array.from(
      new Set([ownerBdm.id, ...(params.sharedWithEmployeeIds || [])])
    );

    const existing = await db.salesFunnelSheet.findUnique({
      where: { ownerBdmId: ownerBdm.id },
    });

    const saved = existing
      ? await db.salesFunnelSheet.update({
        where: { id: existing.id },
        data: {
          name: sheetName,
          sharedWithEmployeeIds: shares,
        },
        include: { _count: { select: { entries: true } } },
      })
      : await db.salesFunnelSheet.create({
        data: {
          name: sheetName,
          sheetType: SalesFunnelSheetType.BDM_SHEET,
          ownerBdmId: ownerBdm.id,
          createdById: user.id,
          sharedWithEmployeeIds: shares,
        },
        include: { _count: { select: { entries: true } } },
      });

    revalidatePath("/crm/sales-funnel");

    return {
      success: true,
      data: {
        id: saved.id,
        name: saved.name,
        sheetType: saved.sheetType,
        ownerBdmId: saved.ownerBdmId,
        ownerBdmName: bdmName,
        ownerBdmEmail: ownerBdm.workEmail,
        ownerBdmBranch: ownerBdm.branch,
        sharedWithEmployeeIds: saved.sharedWithEmployeeIds,
        shareWithAllSales: Boolean(saved.shareWithAllSales),
        entriesCount: saved._count.entries,
        updatedAt: saved.updatedAt.toISOString(),
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create BDM funnel tab.",
    };
  }
}

export async function updateFunnelSheetSharesAction(params: {
  sheetId: string;
  name?: string;
  sharedWithEmployeeIds: string[];
  shareWithAllSales?: boolean;
}): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });

    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return {
        success: false,
        error: "Forbidden: Only Lead Handler, Marketing, Sales HOD, or Super Admin can manage sheet sharing.",
      };
    }

    const sheet = await db.salesFunnelSheet.findUnique({
      where: { id: params.sheetId },
    });
    if (!sheet) return { success: false, error: "Sheet not found." };

    const shares = Array.from(
      new Set([
        ...(sheet.ownerBdmId ? [sheet.ownerBdmId] : []),
        ...params.sharedWithEmployeeIds,
      ])
    );

    await db.salesFunnelSheet.update({
      where: { id: sheet.id },
      data: {
        ...(params.name && params.name.trim() ? { name: params.name.trim() } : {}),
        sharedWithEmployeeIds: shares,
        ...(params.shareWithAllSales !== undefined
          ? { shareWithAllSales: params.shareWithAllSales }
          : {}),
      },
    });

    revalidatePath("/crm/sales-funnel");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update sheet permissions.",
    };
  }
}

export async function deleteFunnelSheetAction(sheetId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return { success: false, error: "Forbidden." };
    }

    const sheet = await db.salesFunnelSheet.findUnique({
      where: { id: sheetId },
    });
    if (!sheet) return { success: false, error: "Sheet not found." };
    if (sheet.sheetType !== SalesFunnelSheetType.BDM_SHEET) {
      return {
        success: false,
        error: "Cannot delete singleton Common High-Value or Open Pool sheets.",
      };
    }

    await db.salesFunnelSheet.delete({ where: { id: sheetId } });
    revalidatePath("/crm/sales-funnel");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete funnel tab.",
    };
  }
}

// ==========================================
// ENTRY MUTATIONS & TIERED COLLABORATION
// ==========================================

export async function updateFunnelEntryAction(raw: {
  entryId: string;
  companyName?: string;
  contactPersonName?: string;
  phone?: string;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  serviceInquired?: string;
  ticketSize?: number;
  status?: FunnelEntryStatus;
  notInterestedReason?: string | null;
  followUpDate?: string | null;
  remark?: string | null;
  tlRemark?: string | null;
  bmRemark?: string | null;
  hodRemark?: string | null;
  customFields?: Record<string, unknown>;
}): Promise<ActionResult<SerializedFunnelEntry>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const parsed = funnelEntryUpdateSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Validation failed.",
      };
    }

    const d = parsed.data;

    const [existing, allEmployees, highValueSheet, columns] = await Promise.all([
      db.salesFunnelEntry.findUnique({
        where: { id: d.entryId },
        include: {
          bdm: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              workEmail: true,
              branch: true,
              department: true,
              designation: true,
              jobTitle: true,
              systemRole: true,
              teamLeaderId: true,
              reportingManagerId: true,
              branchManagerId: true,
            },
          },
        },
      }),
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          branch: true,
          department: true,
          designation: true,
          jobTitle: true,
          systemRole: true,
          teamLeaderId: true,
          reportingManagerId: true,
          branchManagerId: true,
        },
      }),
      ensureCommonHighValueSheet(user.id),
      db.salesFunnelColumn.findMany({ orderBy: { sortOrder: "asc" } }),
    ]);

    if (!existing) return { success: false, error: "Sales Funnel entry not found." };

    const funnelScope = await resolveSalesFunnelScope(user, allEmployees);
    const currentEmp = allEmployees.find((e) => e.id === user.id);

    const canEditRow =
      funnelScope.canViewAll ||
      existing.bdmId === user.id ||
      existing.assignedTlId === user.id ||
      existing.assignedBmId === user.id ||
      existing.assignedHodId === user.id ||
      funnelScope.allowedOwnerIdSet.has(existing.bdmId);

    if (!canEditRow) {
      return {
        success: false,
        error: "Forbidden: You are not authorized to update this Sales Funnel entry.",
      };
    }

    const parsedDate =
      d.followUpDate !== undefined
        ? parseFollowUpDateInput(d.followUpDate)
        : existing.followUpDate;
    const ist = getIstComponents(new Date());
    const todayKey = ist.normalizedDate.toISOString().slice(0, 10);
    const followUpKey = parsedDate ? parsedDate.toISOString().slice(0, 10) : null;

    const candidateStatus = d.status !== undefined ? d.status : existing.status;

    const normStr = (v?: string | null) => {
      const s = v ? v.trim() : "";
      return s.length > 0 ? s : null;
    };

    const nextTicketSize =
      d.ticketSize !== undefined ? Number(d.ticketSize || 0) : existing.ticketSize;
    if (!Number.isFinite(nextTicketSize) || nextTicketSize <= 0) {
      return {
        success: false,
        statusCode: 400,
        error: "Ticket Size is required and must be greater than 0.",
      };
    }
    const nextCompanyName =
      d.companyName !== undefined ? normStr(d.companyName) : existing.companyName;
    const nextContactPerson =
      d.contactPersonName !== undefined
        ? normStr(d.contactPersonName)
        : existing.contactPersonName;
    const nextPhone = d.phone !== undefined ? normStr(d.phone) : existing.phone;
    const nextNormPhone = normalizeSalesFunnelPhone(nextPhone);
    if (nextNormPhone) {
      const dupCheck = await findDuplicateSalesFunnelPhone(nextNormPhone, existing.id);
      if (dupCheck.isDuplicate && dupCheck.message) {
        return {
          success: false,
          statusCode: 409,
          code: "DUPLICATE_PHONE",
          error: dupCheck.message,
        };
      }
    }
    const nextEmail = d.email !== undefined ? normStr(d.email) : existing.email;
    const nextServiceInquired =
      d.serviceInquired !== undefined
        ? normStr(d.serviceInquired)
        : existing.serviceInquired;
    const loc = splitCityAndState(
      d.city !== undefined ? normStr(d.city) : existing.city,
      d.state !== undefined ? normStr(d.state) : existing.state,
      d.city === undefined && d.state === undefined ? existing.cityState : null
    );

    const existingCustomFields =
      existing.customFields &&
      typeof existing.customFields === "object" &&
      !Array.isArray(existing.customFields)
        ? (existing.customFields as Record<string, unknown>)
        : {};
    const mergedCustomFields =
      d.customFields !== undefined
        ? { ...existingCustomFields, ...d.customFields }
        : existingCustomFields;

    // Track remark changes strictly (only update remarkUpdatedAt if a remark changed)
    const now = new Date();
    const nextRemark = d.remark !== undefined ? normStr(d.remark) : existing.remark;
    const nextTlRemark = d.tlRemark !== undefined ? normStr(d.tlRemark) : existing.tlRemark;
    const nextBmRemark = d.bmRemark !== undefined ? normStr(d.bmRemark) : existing.bmRemark;
    const nextHodRemark =
      d.hodRemark !== undefined ? normStr(d.hodRemark) : existing.hodRemark;

    const statusUnchanged =
      d.status === undefined ||
      d.status.trim().toLowerCase() === (existing.status || "").trim().toLowerCase();

    // Validate resulting row against live SalesFunnelColumn settings (excluding bdmEmail)
    const dynamicCheck = validateFunnelRowAgainstColumns(
      {
        companyName: nextCompanyName,
        contactPersonName: nextContactPerson,
        phone: nextPhone,
        email: nextEmail,
        city: loc.city,
        state: loc.state,
        serviceInquired: nextServiceInquired,
        ticketSize: nextTicketSize,
        status: candidateStatus,
        followUpDate: followUpKey || null,
        remark: nextRemark,
        customFields: mergedCustomFields,
      },
      columns,
      {
        requireBdmEmail: false,
        preserveLegacyStatus: statusUnchanged ? existing.status : null,
      }
    );
    if (!dynamicCheck.valid) {
      return {
        success: false,
        error: dynamicCheck.firstError || "Row failed dynamic column validation.",
      };
    }

    const resolvedStatus = dynamicCheck.normalized.status;
    if (isNotInterestedStatus(resolvedStatus)) {
      const reasonVal = (d.notInterestedReason ?? existing.notInterestedReason ?? "").trim();
      if (reasonVal.length < 2) {
        return {
          success: false,
          error: "Not Interested Reason is mandatory when status is Not Interested.",
        };
      }
      if (!nextRemark || nextRemark.length < 2) {
        return {
          success: false,
          error: "Remark is mandatory when marking a prospect Not Interested.",
        };
      }
    }

    const shouldClearMissed =
      isClosedFunnelStatus(resolvedStatus) ||
      (followUpKey !== null && followUpKey >= todayKey) ||
      followUpKey === null;

    const tierEval = await buildHighValueTierNotifications({
      entryId: existing.id,
      companyName: nextCompanyName,
      contactPersonName: nextContactPerson,
      serviceInquired: nextServiceInquired,
      ticketSize: nextTicketSize,
      bdm: existing.bdm,
      allEmployees,
      highValueSheetId: highValueSheet.id,
      previousNotifiedTier: existing.lastHighValueNotifiedTier,
    });

    const bdmChanged = d.remark !== undefined && nextRemark !== existing.remark;
    const tlChanged = d.tlRemark !== undefined && nextTlRemark !== existing.tlRemark;
    const bmChanged = d.bmRemark !== undefined && nextBmRemark !== existing.bmRemark;
    const hodChanged = d.hodRemark !== undefined && nextHodRemark !== existing.hodRemark;
    const anyRemarkEdited = bdmChanged || tlChanged || bmChanged || hodChanged;

    const existingLog: RemarkLogItem[] = Array.isArray(existing.remarkLog)
      ? (existing.remarkLog as unknown as RemarkLogItem[])
      : [];
    const actorName = currentEmp
      ? `${currentEmp.firstName} ${currentEmp.lastName}`.trim()
      : user.name || "User";
    const actorRole: RemarkLogItem["authorRole"] = funnelScope.isSalesHod
      ? "HOD"
      : funnelScope.isBranchManager
        ? "BM"
        : funnelScope.isTeamLeader
          ? "TL"
          : funnelScope.isSuperAdmin || funnelScope.canManageWorkspace
            ? "ADMIN"
            : "BDM";

    const nextLog = [...existingLog];
    if (bdmChanged && nextRemark) {
      nextLog.push({
        authorId: user.id,
        authorName: actorName,
        authorRole: existing.bdmId === user.id ? "BDM" : actorRole,
        text: nextRemark,
        updatedAt: now.toISOString(),
      });
    }
    if (tlChanged && nextTlRemark) {
      nextLog.push({
        authorId: user.id,
        authorName: actorName,
        authorRole: "TL",
        text: nextTlRemark,
        updatedAt: now.toISOString(),
      });
    }
    if (bmChanged && nextBmRemark) {
      nextLog.push({
        authorId: user.id,
        authorName: actorName,
        authorRole: "BM",
        text: nextBmRemark,
        updatedAt: now.toISOString(),
      });
    }
    if (hodChanged && nextHodRemark) {
      nextLog.push({
        authorId: user.id,
        authorName: actorName,
        authorRole: "HOD",
        text: nextHodRemark,
        updatedAt: now.toISOString(),
      });
    }

    const approvalTransition = computeFollowUpApprovalTransition({
      followUpDate: parsedDate,
      canAutoApprove: canApproveExtendedFollowUp(user, currentEmp),
      actorId: user.id,
      existing,
      now,
    });

    const bdmDisplayName = `${existing.bdm.firstName} ${existing.bdm.lastName}`.trim();

    let updated;
    try {
      updated = await db.salesFunnelEntry.update({
        where: { id: d.entryId },
        data: {
          companyName: nextCompanyName,
          contactPersonName: nextContactPerson,
          phone: nextPhone,
          normalizedPhone: nextNormPhone,
          email: nextEmail,
          city: loc.city,
          state: loc.state,
          cityState: loc.cityState,
          serviceInquired: nextServiceInquired,
          ticketSize: nextTicketSize,
          ticketTier: tierEval.tierMeta.tier,
          assignedTlId: tierEval.assignedTlId,
          assignedBmId: tierEval.assignedBmId,
          assignedHodId: tierEval.assignedHodId,
          lastHighValueNotifiedTier: tierEval.newLastHighValueNotifiedTier,
          status: resolvedStatus,
          notInterestedReason: isNotInterestedStatus(resolvedStatus)
            ? (d.notInterestedReason ?? existing.notInterestedReason ?? "").trim()
            : null,
          followUpDate: parsedDate,
          followUpApprovalStatus: approvalTransition.fields.followUpApprovalStatus,
          requestedFollowUpDate: approvalTransition.fields.requestedFollowUpDate,
          approvedFollowUpDate: approvalTransition.fields.approvedFollowUpDate,
          followUpApprovalRequestedAt:
            approvalTransition.fields.followUpApprovalRequestedAt,
          followUpApprovalRequestedById:
            approvalTransition.fields.followUpApprovalRequestedById,
          followUpReviewedById: approvalTransition.fields.followUpReviewedById,
          followUpReviewedAt: approvalTransition.fields.followUpReviewedAt,
          followUpReviewNote: approvalTransition.fields.followUpReviewNote,
          remark: nextRemark,
          tlRemark: nextTlRemark,
          bmRemark: nextBmRemark,
          hodRemark: nextHodRemark,
          remarkLog: nextLog as unknown as Prisma.InputJsonValue,
          customFields: dynamicCheck.normalized.customFields as unknown as Prisma.InputJsonValue,
          ...(anyRemarkEdited ? { remarkUpdatedAt: now } : {}),
          ...(shouldClearMissed
            ? {
                isMissedFollowUp: false,
                missedEscalationTier: null,
                missedDetectedAt: null,
              }
            : {}),
        },
        include: {
          bdm: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              workEmail: true,
              branch: true,
            },
          },
        },
      });
    } catch (updateErr: unknown) {
      if (
        updateErr instanceof Prisma.PrismaClientKnownRequestError &&
        updateErr.code === "P2002" &&
        nextNormPhone
      ) {
        const dupAfterRace = await findDuplicateSalesFunnelPhone(nextNormPhone, existing.id);
        return {
          success: false,
          statusCode: 409,
          code: "DUPLICATE_PHONE",
          error:
            dupAfterRace.message ||
            `Duplicate phone number: ${nextPhone || nextNormPhone} already exists in Sales Funnel.`,
        };
      }
      throw updateErr;
    }

    const hodNotifications =
      approvalTransition.requiresHodNotification && parsedDate && !existing.isOpenPool
        ? buildExtendedFollowUpHodNotifications({
            entryId: updated.id,
            sheetId: updated.sheetId,
            bdmName: bdmDisplayName,
            companyName: updated.companyName,
            contactPersonName: updated.contactPersonName,
            phone: updated.phone,
            requestedFollowUpDate: parsedDate,
            daysOut: approvalTransition.daysOut,
            allEmployees,
            excludeRecipientId: user.id,
          })
        : [];

    const notificationsToSend = [
      ...(tierEval.notifications.length > 0 && !existing.isOpenPool
        ? tierEval.notifications
        : []),
      ...hodNotifications,
    ];

    if (notificationsToSend.length > 0) {
      await db.notification.createMany({
        data: notificationsToSend,
      });
    }

    revalidatePath("/crm/sales-funnel");

    const empNameMap = new Map(
      allEmployees.map((emp) => [emp.id, `${emp.firstName} ${emp.lastName}`.trim()])
    );

    return {
      success: true,
      data: serializeEntry(updated, empNameMap),
      requiresHodVerification: approvalTransition.requiresHodNotification,
      followUpApprovalStatus: approvalTransition.fields.followUpApprovalStatus,
      notice: approvalTransition.requiresHodNotification
        ? "Follow-up date is more than 14 days away — sent to Sales HOD for verification."
        : undefined,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update entry.",
    };
  }
}

export async function createManualFunnelEntryAction(params: {
  sheetId: string;
  companyName?: string;
  contactPersonName?: string;
  phone?: string;
  email?: string;
  city?: string;
  state?: string;
  cityState?: string;
  serviceInquired?: string;
  ticketSize?: number | string;
  status?: FunnelEntryStatus;
  notInterestedReason?: string;
  firstStatus?: string;
  talkTimeMinutes?: number;
  followUpDate?: string;
  remark?: string;
  customFields?: Record<string, unknown>;
}): Promise<ActionResult<SerializedFunnelEntry>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, statusCode: 401, error: "Unauthorized." };

    const sheet = await db.salesFunnelSheet.findUnique({
      where: { id: params.sheetId },
    });
    if (!sheet || sheet.sheetType !== SalesFunnelSheetType.BDM_SHEET || !sheet.ownerBdmId) {
      return { success: false, error: "Select a valid BDM Sheet to add a row." };
    }

    await ensureSalesFunnelDefaultColumns(user.id);
    const [allEmployees, highValueSheet, columns] = await Promise.all([
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          branch: true,
          department: true,
          designation: true,
          jobTitle: true,
          systemRole: true,
          teamLeaderId: true,
          reportingManagerId: true,
          branchManagerId: true,
        },
      }),
      ensureCommonHighValueSheet(user.id),
      db.salesFunnelColumn.findMany({ orderBy: { sortOrder: "asc" } }),
    ]);

    const currentEmp = allEmployees.find((e) => e.id === user.id);
    const ownerBdm = allEmployees.find((e) => e.id === sheet.ownerBdmId);
    if (!ownerBdm) {
      return { success: false, error: "Sheet owner BDM does not exist." };
    }

    const canManage = canManageFunnelWorkspace(user, currentEmp?.designation);
    if (!canManage && sheet.ownerBdmId !== user.id) {
      return { success: false, statusCode: 403, error: "Forbidden." };
    }

    const liveStatusOptions = getStatusColumnOptions(columns);
    const defaultStatus =
      liveStatusOptions.find((o) => o.toLowerCase() === "pending") ||
      liveStatusOptions[0] ||
      "Pending";

    const validation = validateFunnelRowAgainstColumns(
      {
        bdmEmail: ownerBdm.workEmail,
        companyName: params.companyName,
        contactPersonName: params.contactPersonName,
        phone: params.phone,
        email: params.email,
        city: params.city,
        state: params.state,
        cityState: params.cityState,
        serviceInquired: params.serviceInquired,
        ticketSize: params.ticketSize,
        firstStatus: params.firstStatus,
        talkTimeMinutes: params.talkTimeMinutes,
        status: params.status !== undefined ? params.status : defaultStatus,
        notInterestedReason: params.notInterestedReason,
        followUpDate: params.followUpDate,
        remark: params.remark,
        customFields: params.customFields,
      },
      columns,
      { requireBdmEmail: false }
    );

    if (!validation.valid) {
      return {
        success: false,
        error: validation.firstError || "Required columns must be filled.",
      };
    }

    const n = validation.normalized;
    if (isNotInterestedStatus(n.status)) {
      if (!n.notInterestedReason || n.notInterestedReason.length < 2) {
        return {
          success: false,
          error: "Not Interested Reason is mandatory when status is Not Interested.",
        };
      }
      if (!n.remark || n.remark.length < 2) {
        return {
          success: false,
          error: "Remark is mandatory when marking a prospect Not Interested.",
        };
      }
    }

    const normalizedPhone = normalizeSalesFunnelPhone(n.phone);
    if (normalizedPhone) {
      const dupCheck = await findDuplicateSalesFunnelPhone(normalizedPhone);
      if (dupCheck.isDuplicate && dupCheck.message) {
        return {
          success: false,
          statusCode: 409,
          code: "DUPLICATE_PHONE",
          error: dupCheck.message,
        };
      }
    }

    const now = new Date();
    const tierMeta = getMissedEscalationTier(n.ticketSize);
    const approvalTransition = computeFollowUpApprovalTransition({
      followUpDate: n.followUpDate,
      canAutoApprove: canApproveExtendedFollowUp(user, currentEmp),
      actorId: user.id,
      now,
    });

    let created;
    try {
      created = await db.salesFunnelEntry.create({
        data: {
          sheetId: sheet.id,
          bdmId: ownerBdm.id,
          bdmEmail: ownerBdm.workEmail,
          source: "MANUAL",
          companyName: n.companyName,
          contactPersonName: n.contactPersonName,
          phone: n.phone,
          normalizedPhone,
          email: n.email,
          city: n.city,
          state: n.state,
          cityState: n.cityState,
          serviceInquired: n.serviceInquired,
          ticketSize: n.ticketSize,
          ticketTier: tierMeta.tier,
          firstStatus: params.firstStatus?.trim() || "Dialed",
          talkTimeMinutes: Number(params.talkTimeMinutes || 0),
          status: n.status,
          notInterestedReason: isNotInterestedStatus(n.status) ? n.notInterestedReason : null,
          followUpDate: n.followUpDate,
          followUpApprovalStatus: approvalTransition.fields.followUpApprovalStatus,
          requestedFollowUpDate: approvalTransition.fields.requestedFollowUpDate,
          approvedFollowUpDate: approvalTransition.fields.approvedFollowUpDate,
          followUpApprovalRequestedAt:
            approvalTransition.fields.followUpApprovalRequestedAt,
          followUpApprovalRequestedById:
            approvalTransition.fields.followUpApprovalRequestedById,
          followUpReviewedById: approvalTransition.fields.followUpReviewedById,
          followUpReviewedAt: approvalTransition.fields.followUpReviewedAt,
          followUpReviewNote: approvalTransition.fields.followUpReviewNote,
          remark: n.remark,
          remarkUpdatedAt: n.remark ? now : null,
          remarkLog: (n.remark
            ? [
                {
                  authorId: user.id,
                  authorName: currentEmp
                    ? `${currentEmp.firstName} ${currentEmp.lastName}`.trim()
                    : user.name || "User",
                  authorRole: ownerBdm.id === user.id ? "BDM" : "ADMIN",
                  text: n.remark,
                  updatedAt: now.toISOString(),
                },
              ]
            : []) as unknown as Prisma.InputJsonValue,
          customFields: n.customFields as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (createErr: unknown) {
      if (
        createErr instanceof Prisma.PrismaClientKnownRequestError &&
        createErr.code === "P2002" &&
        normalizedPhone
      ) {
        const dupAfterRace = await findDuplicateSalesFunnelPhone(normalizedPhone);
        return {
          success: false,
          statusCode: 409,
          code: "DUPLICATE_PHONE",
          error:
            dupAfterRace.message ||
            `Duplicate phone number: ${n.phone || normalizedPhone} already exists in Sales Funnel.`,
        };
      }
      throw createErr;
    }

    const tierEval = await buildHighValueTierNotifications({
      entryId: created.id,
      companyName: created.companyName,
      contactPersonName: created.contactPersonName,
      serviceInquired: created.serviceInquired,
      ticketSize: n.ticketSize,
      bdm: ownerBdm,
      allEmployees,
      highValueSheetId: highValueSheet.id,
      previousNotifiedTier: null,
    });

    const finalUpdated = await db.salesFunnelEntry.update({
      where: { id: created.id },
      data: {
        assignedTlId: tierEval.assignedTlId,
        assignedBmId: tierEval.assignedBmId,
        assignedHodId: tierEval.assignedHodId,
        lastHighValueNotifiedTier: tierEval.newLastHighValueNotifiedTier,
      },
      include: {
        bdm: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            branch: true,
          },
        },
      },
    });

    const bdmDisplayName = `${ownerBdm.firstName} ${ownerBdm.lastName}`.trim();
    const hodNotifications =
      approvalTransition.requiresHodNotification && n.followUpDate
        ? buildExtendedFollowUpHodNotifications({
            entryId: finalUpdated.id,
            sheetId: finalUpdated.sheetId,
            bdmName: bdmDisplayName,
            companyName: finalUpdated.companyName,
            contactPersonName: finalUpdated.contactPersonName,
            phone: finalUpdated.phone,
            requestedFollowUpDate: n.followUpDate,
            daysOut: approvalTransition.daysOut,
            allEmployees,
            excludeRecipientId: user.id,
          })
        : [];

    const allNotifs = [...tierEval.notifications, ...hodNotifications];
    if (allNotifs.length > 0) {
      await db.notification.createMany({ data: allNotifs });
    }

    const empNameMap = new Map(
      allEmployees.map((emp) => [emp.id, `${emp.firstName} ${emp.lastName}`.trim()])
    );

    revalidatePath("/crm/sales-funnel");
    return {
      success: true,
      statusCode: 201,
      data: serializeEntry(finalUpdated, empNameMap),
      requiresHodVerification: approvalTransition.requiresHodNotification,
      followUpApprovalStatus: approvalTransition.fields.followUpApprovalStatus,
      notice: approvalTransition.requiresHodNotification
        ? "Follow-up date is more than 14 days away — sent to Sales HOD for verification."
        : undefined,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create funnel row.",
    };
  }
}

/**
 * Allows any Sales team member with access to the Open Sheet to claim a 3-day inactive lead,
 * transferring ownership cleanly into their own personal BDM Sheet and re-applying tier sharing.
 */
export async function claimOpenPoolLeadAction(
  entryId: string
): Promise<ActionResult<{ newSheetId: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "sales_funnel", "canView");
    if (!perm.allowed) return { success: false, error: perm.error };

    const [entry, openSheet, allEmployees, highValueSheet] = await Promise.all([
      db.salesFunnelEntry.findUnique({ where: { id: entryId } }),
      ensureOpenPoolSheet(user.id),
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          branch: true,
          department: true,
          designation: true,
          jobTitle: true,
          systemRole: true,
          teamLeaderId: true,
          reportingManagerId: true,
          branchManagerId: true,
        },
      }),
      ensureCommonHighValueSheet(user.id),
    ]);

    if (!entry || !entry.isOpenPool) {
      return {
        success: false,
        error: "Lead is no longer in the Open Sheet (it may have already been claimed).",
      };
    }

    const scope = await getCrmUserScope(user, "sales_funnel");
    const claimerEmp = allEmployees.find((e) => e.id === user.id);
    if (!claimerEmp) {
      return { success: false, error: "Active employee profile not found." };
    }

    const canManage = canManageFunnelWorkspace(user, claimerEmp.designation);
    const isSalesHod = isSalesHodEmployee(claimerEmp);
    const isBm = isBranchManagerTitle(claimerEmp.designation, claimerEmp.jobTitle);
    const isSalesEmp = isSalesDepartmentEmployee(claimerEmp);

    const hasOpenAccess =
      canManage ||
      isSalesHod ||
      isBm ||
      scope.isTeamLeader ||
      scope.canViewAll ||
      openSheet.sharedWithEmployeeIds.includes(user.id) ||
      (openSheet.shareWithAllSales && isSalesEmp);

    if (!hasOpenAccess) {
      return {
        success: false,
        error: "Forbidden: You do not have shared access to claim leads from the Open Sheet.",
      };
    }

    const claimerSheet = await ensureSalesFunnelSheetForEmployee(claimerEmp.id, user.id);
    if (!claimerSheet) {
      return { success: false, error: "Could not provision personal BDM sheet." };
    }

    const tierEval = await buildHighValueTierNotifications({
      entryId: entry.id,
      companyName: entry.companyName,
      contactPersonName: entry.contactPersonName,
      serviceInquired: entry.serviceInquired,
      ticketSize: entry.ticketSize,
      bdm: claimerEmp,
      allEmployees,
      highValueSheetId: highValueSheet.id,
      previousNotifiedTier: null,
    });

    const now = new Date();
    const claimerName = `${claimerEmp.firstName} ${claimerEmp.lastName}`.trim();

    await db.salesFunnelEntry.update({
      where: { id: entry.id },
      data: {
        isOpenPool: false,
        sheetId: claimerSheet.id,
        bdmId: claimerEmp.id,
        bdmEmail: claimerEmp.workEmail,
        claimedByBdmId: claimerEmp.id,
        claimedAt: now,
        remarkUpdatedAt: now,
        lastReminderSentAt: null,
        lastReminderSentDate: null,
        ticketTier: tierEval.tierMeta.tier,
        assignedTlId: tierEval.assignedTlId,
        assignedBmId: tierEval.assignedBmId,
        assignedHodId: tierEval.assignedHodId,
        lastHighValueNotifiedTier: tierEval.newLastHighValueNotifiedTier,
        isMissedFollowUp: false,
        missedEscalationTier: null,
        missedDetectedAt: null,
        followUpApprovalStatus: "NONE",
        requestedFollowUpDate: null,
        approvedFollowUpDate: null,
        followUpApprovalRequestedAt: null,
        followUpApprovalRequestedById: null,
        followUpReviewedById: null,
        followUpReviewedAt: null,
        followUpReviewNote: null,
        status: entry.status === "Pending" ? "Follow-Up" : entry.status,
      },
    });

    if (tierEval.notifications.length > 0) {
      await db.notification.createMany({ data: tierEval.notifications });
    }

    if (entry.previousBdmId && entry.previousBdmId !== claimerEmp.id) {
      const displayClaimLabel = getFunnelDisplayLabel(entry);
      await db.notification.create({
        data: {
          recipientId: entry.previousBdmId,
          title: `Open Pool Lead Claimed: ${displayClaimLabel}`,
          message: `${claimerName} claimed "${displayClaimLabel}" from the Open Sheet.`,
          actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(claimerSheet.id)}`,
        },
      });
    }

    revalidatePath("/crm/sales-funnel");
    return { success: true, data: { newSheetId: claimerSheet.id } };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to claim Open Pool lead.",
    };
  }
}

export async function bulkClaimOpenPoolLeadsAction(
  entryIds: string[]
): Promise<ActionResult<{ claimedCount: number; newSheetId: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const uniqueIds = Array.from(new Set(entryIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return { success: false, error: "No rows selected." };
    }

    const scope = await getCrmUserScope(user, "sales_funnel");
    const [openSheet, allEmployees] = await Promise.all([
      ensureOpenPoolSheet(user.id),
      db.employee.findMany({
        where: { status: { not: "TERMINATED" } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          branch: true,
          department: true,
          designation: true,
          jobTitle: true,
          systemRole: true,
          teamLeaderId: true,
          reportingManagerId: true,
          branchManagerId: true,
        },
      }),
    ]);

    const claimerEmp = allEmployees.find((e) => e.id === user.id);
    if (!claimerEmp) {
      return { success: false, error: "Employee profile not found." };
    }

    const canManage = canManageFunnelWorkspace(user, claimerEmp.designation);
    const hasOpenAccess =
      canManage ||
      isSalesHodEmployee(claimerEmp) ||
      isBranchManagerTitle(claimerEmp.designation, claimerEmp.jobTitle) ||
      scope.isTeamLeader ||
      scope.canViewAll ||
      openSheet.sharedWithEmployeeIds.includes(user.id) ||
      (openSheet.shareWithAllSales && isSalesDepartmentEmployee(claimerEmp));

    if (!hasOpenAccess) {
      return {
        success: false,
        error: "Forbidden: You do not have shared access to move leads from the Open Sheet.",
      };
    }

    const claimerSheet = await ensureSalesFunnelSheetForEmployee(claimerEmp.id, user.id);
    if (!claimerSheet) {
      return { success: false, error: "Could not provision personal BDM sheet." };
    }

    const now = new Date();
    const res = await db.salesFunnelEntry.updateMany({
      where: {
        id: { in: uniqueIds },
        isOpenPool: true,
      },
      data: {
        isOpenPool: false,
        sheetId: claimerSheet.id,
        bdmId: claimerEmp.id,
        bdmEmail: claimerEmp.workEmail,
        claimedByBdmId: claimerEmp.id,
        claimedAt: now,
        remarkUpdatedAt: now,
        isMissedFollowUp: false,
        missedEscalationTier: null,
        missedDetectedAt: null,
        followUpApprovalStatus: "NONE",
        requestedFollowUpDate: null,
        approvedFollowUpDate: null,
        followUpApprovalRequestedAt: null,
        followUpApprovalRequestedById: null,
        followUpReviewedById: null,
        followUpReviewedAt: null,
        followUpReviewNote: null,
      },
    });

    revalidatePath("/crm/sales-funnel");
    return {
      success: true,
      data: { claimedCount: res.count, newSheetId: claimerSheet.id },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to move leads to My Bucket.",
    };
  }
}

export async function deleteFunnelEntryAction(entryId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };
    const perm = await requirePermission(user, "CRM", "sales_funnel", "canDelete");
    if (!perm.allowed) {
      return {
        success: false,
        error: perm.error,
      };
    }

    await db.salesFunnelEntry.delete({ where: { id: entryId } });
    revalidatePath("/crm/sales-funnel");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete entry.",
    };
  }
}

export async function assignBdmBranchManagerAction(params: {
  bdmId: string;
  branchManagerId: string | null;
}): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return { success: false, error: "Forbidden." };
    }

    await db.employee.update({
      where: { id: params.bdmId },
      data: { branchManagerId: params.branchManagerId || null },
    });

    revalidatePath("/crm/sales-funnel");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to assign Branch Manager.",
    };
  }
}

export async function runSalesFunnelEscalationsAction(): Promise<
  ActionResult<EscalationRunSummary>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });

    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return {
        success: false,
        error: "Forbidden: Only Super Admin, Sales HOD, or Lead Handler can trigger escalation checks.",
      };
    }

    const summary = await runSalesFunnelEscalationEngine(user.id);
    revalidatePath("/crm/sales-funnel");
    return { success: true, data: summary };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to execute escalation check.",
    };
  }
}
