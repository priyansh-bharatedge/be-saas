"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getCrmUserScope } from "@/lib/auth/crm-scope";
import { requirePermission } from "@/lib/auth/rbac";
import { Role, SalesFunnelSheetType, SystemRole } from "@prisma/client";
import { getBranchKey } from "@/lib/constants/branches";
import { getIstComponents } from "@/lib/hrms/attendance-rules";
import {
  FUNNEL_ENTRY_STATUSES,
  FunnelEntryStatus,
  canManageFunnelWorkspace,
  ensureCommonMissedFollowupSheet,
  funnelEntryUpdateSchema,
  getMissedEscalationTier,
  isBranchManagerTitle,
  isSalesHodEmployee,
  parseFollowUpDateInput,
  runSalesFunnelEscalationEngine,
  EscalationRunSummary,
} from "@/lib/hrms/sales-funnel";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface SerializedFunnelSheet {
  id: string;
  name: string;
  sheetType: SalesFunnelSheetType;
  ownerBdmId: string | null;
  ownerBdmName: string | null;
  ownerBdmEmail: string | null;
  ownerBdmBranch: string | null;
  sharedWithEmployeeIds: string[];
  entriesCount: number;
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
  cityState: string | null;
  serviceInquired: string;
  ticketSize: number;
  firstStatus: string | null;
  talkTimeMinutes: number;
  status: string;
  notInterestedReason: string | null;
  followUpDate: string | null; // YYYY-MM-DD
  remark: string | null;
  isMissedFollowUp: boolean;
  missedEscalationTier: string | null;
  missedTierLabel: string | null;
  missedDetectedAt: string | null;
  importedAt: string;
  updatedAt: string;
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
  activeSheet: SerializedFunnelSheet | null;
  entries: SerializedFunnelEntry[];
  canManageWorkspace: boolean;
  canRunEscalations: boolean;
  canEditActiveSheet: boolean;
  currentUserId: string;
  missedFollowUpCount: number;
  dueTodayCount: number;
  employees: FunnelEmployeeOption[];
}

/**
 * Fetches the Sales Funnel workspace enforcing strict server-side RBAC:
 * - Super Admin / Sales HOD / Lead Handler / Marketing: full org visibility & sheet management
 * - Branch Manager (BM): visibility across BDMs in their branch + Common sheet
 * - Team Leader (TL): visibility across assigned team's BDM sheets + shared Common sheet
 * - BDM (TM): sees & edits only their own BDM sheet + Common sheet only if explicitly shared
 */
export async function getSalesFunnelWorkspaceAction(params?: {
  sheetId?: string;
}): Promise<ActionResult<SalesFunnelWorkspacePayload>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized. Please log in." };

    const perm = await requirePermission(user, "CRM", "sales_funnel", "canView");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getCrmUserScope(user, "sales_funnel");

    const [currentEmp, allEmployees, missedCount] = await Promise.all([
      db.employee.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          designation: true,
          jobTitle: true,
          department: true,
          branch: true,
          systemRole: true,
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
      db.salesFunnelEntry.count({
        where: {
          isMissedFollowUp: true,
          status: { notIn: ["Converted", "Not Interested"] },
        },
      }),
    ]);

    const canManage = canManageFunnelWorkspace(user, currentEmp?.designation);
    const isSuperAdmin =
      user.role === Role.Admin || user.systemRole === SystemRole.SUPER_ADMIN;
    const isSalesHod = currentEmp ? isSalesHodEmployee(currentEmp) : false;
    const isBranchManager = currentEmp
      ? isBranchManagerTitle(currentEmp.designation, currentEmp.jobTitle)
      : false;

    const commonSheetRecord = await ensureCommonMissedFollowupSheet(user.id);
    void commonSheetRecord;

    const allSheetsRaw = await db.salesFunnelSheet.findMany({
      include: {
        ownerBdm: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            branch: true,
          },
        },
        _count: {
          select: { entries: true },
        },
      },
      orderBy: [{ sheetType: "asc" }, { name: "asc" }],
    });

    const userBranchKey = getBranchKey(currentEmp?.branch);

    const visibleSheetsRaw = allSheetsRaw.filter((sheet) => {
      if (canManage || isSuperAdmin || isSalesHod) {
        return true;
      }

      if (sheet.sheetType === SalesFunnelSheetType.MISSED_FOLLOWUP_COMMON) {
        if (isBranchManager) return true;
        return sheet.sharedWithEmployeeIds.includes(user.id);
      }

      // BDM_SHEET access check
      if (sheet.ownerBdmId === user.id) return true;
      if (sheet.sharedWithEmployeeIds.includes(user.id)) return true;

      if (isBranchManager && sheet.ownerBdm) {
        return getBranchKey(sheet.ownerBdm.branch) === userBranchKey;
      }

      if (scope.isTeamLeader && sheet.ownerBdmId && scope.allowedUserIds) {
        return scope.allowedUserIds.includes(sheet.ownerBdmId);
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
      sharedWithEmployeeIds: s.sharedWithEmployeeIds || [],
      entriesCount:
        s.sheetType === SalesFunnelSheetType.MISSED_FOLLOWUP_COMMON
          ? missedCount
          : s._count.entries,
      updatedAt: s.updatedAt.toISOString(),
    }));

    const activeSheet =
      (params?.sheetId
        ? serializedSheets.find((s) => s.id === params.sheetId)
        : null) ||
      serializedSheets.find((s) => s.sheetType === SalesFunnelSheetType.BDM_SHEET) ||
      serializedSheets[0] ||
      null;

    let entriesRaw: any[] = [];
    if (activeSheet) {
      if (activeSheet.sheetType === SalesFunnelSheetType.MISSED_FOLLOWUP_COMMON) {
        // Common Missed Follow-Ups dynamically mirrors all missed entries (scoped for BM if applicable)
        entriesRaw = await db.salesFunnelEntry.findMany({
          where: {
            isMissedFollowUp: true,
            status: { notIn: ["Converted", "Not Interested"] },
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
          orderBy: [{ followUpDate: "asc" }, { ticketSize: "desc" }],
        });

        if (!canManage && !isSuperAdmin && !isSalesHod && isBranchManager) {
          entriesRaw = entriesRaw.filter(
            (e) => getBranchKey(e.bdm.branch) === userBranchKey
          );
        }
      } else {
        entriesRaw = await db.salesFunnelEntry.findMany({
          where: { sheetId: activeSheet.id },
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
    const serializedEntries: SerializedFunnelEntry[] = entriesRaw.map((e) => {
      const followUpKey = e.followUpDate
        ? new Date(e.followUpDate).toISOString().slice(0, 10)
        : null;
      if (
        followUpKey === todayKey &&
        e.status !== "Converted" &&
        e.status !== "Not Interested"
      ) {
        dueTodayCount += 1;
      }

      const tierMeta = e.isMissedFollowUp
        ? getMissedEscalationTier(Number(e.ticketSize || 0))
        : null;

      return {
        id: e.id,
        sheetId: e.sheetId,
        bdmId: e.bdmId,
        bdmName: `${e.bdm.firstName} ${e.bdm.lastName}`.trim(),
        bdmEmail: e.bdm.workEmail,
        bdmBranch: e.bdm.branch,
        companyName: e.companyName,
        contactPersonName: e.contactPersonName,
        phone: e.phone,
        email: e.email,
        cityState: e.cityState,
        serviceInquired: e.serviceInquired,
        ticketSize: Number(e.ticketSize || 0),
        firstStatus: e.firstStatus,
        talkTimeMinutes: Number(e.talkTimeMinutes || 0),
        status: e.status,
        notInterestedReason: e.notInterestedReason,
        followUpDate: followUpKey,
        remark: e.remark,
        isMissedFollowUp: Boolean(e.isMissedFollowUp),
        missedEscalationTier: e.missedEscalationTier,
        missedTierLabel: tierMeta?.badge || null,
        missedDetectedAt: e.missedDetectedAt ? e.missedDetectedAt.toISOString() : null,
        importedAt: e.importedAt.toISOString(),
        updatedAt: e.updatedAt.toISOString(),
      };
    });

    // Can edit rows on active sheet?
    // BDMs can edit their own BDM_SHEET rows; Managers/TLs/Lead Handlers/Super Admin can edit BDM sheets & update missed entries
    const canEditActiveSheet = Boolean(
      activeSheet &&
        (canManage ||
          isSuperAdmin ||
          isSalesHod ||
          isBranchManager ||
          (activeSheet.sheetType === SalesFunnelSheetType.BDM_SHEET &&
            (activeSheet.ownerBdmId === user.id ||
              (scope.isTeamLeader &&
                activeSheet.ownerBdmId &&
                scope.allowedUserIds?.includes(activeSheet.ownerBdmId)))))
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

    return {
      success: true,
      data: {
        sheets: serializedSheets,
        activeSheet,
        entries: serializedEntries,
        canManageWorkspace: canManage,
        canRunEscalations: canManage || isSuperAdmin || isSalesHod,
        canEditActiveSheet,
        currentUserId: user.id,
        missedFollowUpCount: missedCount,
        dueTodayCount,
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

/**
 * Creates a dedicated BDM Sales Funnel Sheet tab (auto-shared with the BDM).
 */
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
    const sheetName = (params.name || "").trim() || `${bdmName}`;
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

/**
 * Updates who has access to a Sales Funnel sheet (including the Common Missed Follow-ups sheet).
 */
export async function updateFunnelSheetSharesAction(params: {
  sheetId: string;
  name?: string;
  sharedWithEmployeeIds: string[];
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

/**
 * Deletes a BDM funnel sheet (blocks deleting the Common Missed Follow-ups sheet).
 */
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
    if (sheet.sheetType === SalesFunnelSheetType.MISSED_FOLLOWUP_COMMON) {
      return { success: false, error: "Cannot delete the Common Missed Follow-ups sheet." };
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

/**
 * Updates BDM editable working columns with strict conditional Not Interested validation
 * and automatic missed-follow-up alert clearing when rescheduled or closed.
 */
export async function updateFunnelEntryAction(raw: {
  entryId: string;
  status: FunnelEntryStatus;
  notInterestedReason?: string | null;
  followUpDate?: string | null;
  remark?: string | null;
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

    const { entryId, status, notInterestedReason, followUpDate, remark } = parsed.data;

    const existing = await db.salesFunnelEntry.findUnique({
      where: { id: entryId },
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
    if (!existing) return { success: false, error: "Sales Funnel entry not found." };

    const scope = await getCrmUserScope(user);
    const currentEmp = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true, jobTitle: true, branch: true, department: true, systemRole: true },
    });
    const canManage = canManageFunnelWorkspace(user, currentEmp?.designation);
    const isBmSameBranch =
      currentEmp &&
      isBranchManagerTitle(currentEmp.designation, currentEmp.jobTitle) &&
      getBranchKey(currentEmp.branch) === getBranchKey(existing.bdm.branch);

    const canEditRow =
      canManage ||
      existing.bdmId === user.id ||
      isBmSameBranch ||
      (scope.allowedUserIds ? scope.allowedUserIds.includes(existing.bdmId) : false);

    if (!canEditRow) {
      return {
        success: false,
        error: "Forbidden: You can only update your own assigned Sales Funnel entries.",
      };
    }

    const parsedDate = parseFollowUpDateInput(followUpDate);
    const ist = getIstComponents(new Date());
    const todayKey = ist.normalizedDate.toISOString().slice(0, 10);
    const followUpKey = parsedDate ? parsedDate.toISOString().slice(0, 10) : null;

    // Automatically clear missed follow-up state when moved to today/future OR resolved
    const shouldClearMissed =
      status === "Converted" ||
      status === "Not Interested" ||
      (followUpKey !== null && followUpKey >= todayKey) ||
      followUpKey === null;

    const updated = await db.salesFunnelEntry.update({
      where: { id: entryId },
      data: {
        status,
        notInterestedReason:
          status === "Not Interested" ? (notInterestedReason || "").trim() : null,
        followUpDate: parsedDate,
        remark: remark !== undefined ? (remark ? remark.trim() : null) : existing.remark,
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

    revalidatePath("/crm/sales-funnel");

    const tierMeta = updated.isMissedFollowUp
      ? getMissedEscalationTier(Number(updated.ticketSize || 0))
      : null;

    return {
      success: true,
      data: {
        id: updated.id,
        sheetId: updated.sheetId,
        bdmId: updated.bdmId,
        bdmName: `${updated.bdm.firstName} ${updated.bdm.lastName}`.trim(),
        bdmEmail: updated.bdm.workEmail,
        bdmBranch: updated.bdm.branch,
        companyName: updated.companyName,
        contactPersonName: updated.contactPersonName,
        phone: updated.phone,
        email: updated.email,
        cityState: updated.cityState,
        serviceInquired: updated.serviceInquired,
        ticketSize: Number(updated.ticketSize || 0),
        firstStatus: updated.firstStatus,
        talkTimeMinutes: Number(updated.talkTimeMinutes || 0),
        status: updated.status,
        notInterestedReason: updated.notInterestedReason,
        followUpDate: followUpKey,
        remark: updated.remark,
        isMissedFollowUp: updated.isMissedFollowUp,
        missedEscalationTier: updated.missedEscalationTier,
        missedTierLabel: tierMeta?.badge || null,
        missedDetectedAt: updated.missedDetectedAt ? updated.missedDetectedAt.toISOString() : null,
        importedAt: updated.importedAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update entry.",
    };
  }
}

/**
 * Adds a manual Sales Funnel prospect row directly into a BDM sheet.
 */
export async function createManualFunnelEntryAction(params: {
  sheetId: string;
  companyName: string;
  contactPersonName: string;
  phone: string;
  email?: string;
  cityState?: string;
  serviceInquired: string;
  ticketSize: number;
  firstStatus?: string;
  talkTimeMinutes?: number;
  followUpDate?: string;
  remark?: string;
}): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const sheet = await db.salesFunnelSheet.findUnique({
      where: { id: params.sheetId },
    });
    if (!sheet || sheet.sheetType !== SalesFunnelSheetType.BDM_SHEET || !sheet.ownerBdmId) {
      return { success: false, error: "Select a valid BDM Sheet to add a row." };
    }

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    const canManage = canManageFunnelWorkspace(user, empRecord?.designation);

    if (!canManage && sheet.ownerBdmId !== user.id) {
      return { success: false, error: "Forbidden." };
    }

    if (!params.companyName.trim() || !params.contactPersonName.trim() || !params.phone.trim()) {
      return {
        success: false,
        error: "Company Name, Contact Person Name, and Phone Number are required.",
      };
    }

    await db.salesFunnelEntry.create({
      data: {
        sheetId: sheet.id,
        bdmId: sheet.ownerBdmId,
        companyName: params.companyName.trim(),
        contactPersonName: params.contactPersonName.trim(),
        phone: params.phone.trim(),
        email: params.email?.trim() || null,
        cityState: params.cityState?.trim() || null,
        serviceInquired: params.serviceInquired.trim() || "General Consultation",
        ticketSize: Number(params.ticketSize || 0),
        firstStatus: params.firstStatus?.trim() || "Dialed",
        talkTimeMinutes: Number(params.talkTimeMinutes || 0),
        status: "Pending",
        followUpDate: parseFollowUpDateInput(params.followUpDate),
        remark: params.remark?.trim() || null,
      },
    });

    revalidatePath("/crm/sales-funnel");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create funnel row.",
    };
  }
}

/**
 * Deletes a Sales Funnel row (Super Admin / Sales HOD / Lead Handler only).
 */
export async function deleteFunnelEntryAction(entryId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: { designation: true },
    });
    if (!canManageFunnelWorkspace(user, empRecord?.designation)) {
      return { success: false, error: "Forbidden: Only Lead Handler, Sales HOD, or Super Admin can delete funnel entries." };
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

/**
 * Explicitly assigns a Branch Manager to a BDM so Tier 3/4 escalations work reliably
 * alongside automatic branch matching.
 */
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

/**
 * Runs Follow-Up Reminders & Tiered Missed Follow-Up Escalation Engine immediately
 * (for Super Admin / Sales HOD / Lead Handler verification & manual trigger).
 */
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
