"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getCrmUserScope } from "@/lib/auth/crm-scope";
import { requirePermission, isSuperAdminUser } from "@/lib/auth/rbac";
import { LeadStatus, SystemRole } from "@prisma/client";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface SerializedProspectBranchTab {
  id: string;
  name: string;
  branchManagerId: string | null;
  branchManagerName: string;
  branchLabel: string;
  order: number;
  isCustomTab: boolean;
  isFallbackUnassigned: boolean;
  tlTabsCount: number;
}

export interface SerializedProspectColumn {
  id: string;
  tabId: string | null;
  sheetId: string | null;
  name: string;
  key: string;
  type: string;
  options: string[] | null;
  order: number;
  isRequired: boolean;
  isSystem: boolean;
  width: number;
}

export interface SerializedProspectRow {
  id: string;
  sheetId: string;
  rowIndex: number;
  data: Record<string, any>;
  assignedBdmId: string | null;
  assignedBdmName?: string;
  updatedAt: string;
}

export interface SerializedProspectSheet {
  id: string;
  tabId: string;
  name: string;
  assignedBdmId: string | null;
  assignedBdmName?: string;
  order: number;
  rowsCount: number;
}

export interface SerializedProspectTab {
  id: string;
  name: string;
  branchTabId: string | null;
  branchManagerId: string | null;
  branchManagerName: string;
  effectiveBmTabId: string;
  teamLeaderId: string | null;
  teamLeaderName?: string;
  order: number;
  isActive: boolean;
  sheets: SerializedProspectSheet[];
}

export interface ProspectEmployeeOption {
  id: string;
  name: string;
  department: string;
  branch: string;
  designation: string;
  systemRole: SystemRole;
  branchManagerId: string | null;
}

const DEFAULT_COLUMNS = [
  { name: "Company Name", key: "company_name", type: "TEXT", width: 170 },
  { name: "Contact Person", key: "contact_person", type: "TEXT", width: 150 },
  { name: "Phone", key: "phone", type: "PHONE", width: 130 },
  { name: "Email", key: "email", type: "EMAIL", width: 160 },
  { name: "City / State", key: "location", type: "TEXT", width: 130 },
  {
    name: "Service Inquired",
    key: "service_inquired",
    type: "SELECT",
    width: 170,
    options: [
      "Company Registration",
      "GST Filing",
      "Trademark Registration",
      "ROC Annual Compliance",
      "Payroll Setup",
      "Legal Drafting",
      "Other",
    ],
  },
  { name: "Est. Budget (₹)", key: "estimated_value", type: "CURRENCY", width: 120 },
  {
    name: "Status",
    key: "status",
    type: "BADGE",
    width: 130,
    options: ["New", "Call Scheduled", "Follow Up", "Interested", "Converted", "Not Interested"],
  },
  { name: "Follow-up Date", key: "followup_date", type: "DATE", width: 130 },
  { name: "Notes & Context", key: "notes", type: "TEXT", width: 220 },
];

/**
 * Initializes or retrieves all prospect tabs, sheets, active columns, and rows with RBAC enforcement
 */
export async function getProspectsDataAction(params: {
  selectedBmId?: string;
  selectedTabId?: string;
  selectedSheetId?: string;
} = {}): Promise<
  ActionResult<{
    bmTabs: SerializedProspectBranchTab[];
    activeBmTab: SerializedProspectBranchTab | null;
    tabs: SerializedProspectTab[];
    activeTab: SerializedProspectTab | null;
    activeSheet: SerializedProspectSheet | null;
    columns: SerializedProspectColumn[];
    rows: SerializedProspectRow[];
    canManageSchema: boolean;
    canManageTabs: boolean;
    canManageBmTabs: boolean;
    userProspectRole: "HOD_ADMIN" | "BRANCH_MANAGER" | "TEAM_LEADER" | "TEAM_MEMBER";
    availableEmployees: ProspectEmployeeOption[];
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "prospects", "canView");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getCrmUserScope(user, "prospects");

    const isHodOrAdmin = scope.canViewAll || scope.canManageAll || scope.isHod;
    const isBranchManager = !isHodOrAdmin && scope.isBranchManager;
    const isTeamLeader = !isHodOrAdmin && !isBranchManager && scope.isTeamLeader;
    const userProspectRole: "HOD_ADMIN" | "BRANCH_MANAGER" | "TEAM_LEADER" | "TEAM_MEMBER" =
      isHodOrAdmin
        ? "HOD_ADMIN"
        : isBranchManager
          ? "BRANCH_MANAGER"
          : isTeamLeader
            ? "TEAM_LEADER"
            : "TEAM_MEMBER";

    const [dbBranchTabs, tabs, employees] = await Promise.all([
      db.prospectBranchTab.findMany({
        where: { isActive: true },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        include: {
          branchManager: {
            select: { id: true, firstName: true, lastName: true, branch: true, department: true },
          },
        },
      }),
      db.prospectTab.findMany({
        where: { isActive: true },
        orderBy: { order: "asc" },
        include: {
          branchTab: {
            select: { id: true, branchManagerId: true },
          },
          branchManager: {
            select: { id: true, firstName: true, lastName: true, branch: true },
          },
          teamLeader: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              branch: true,
              branchManagerId: true,
            },
          },
          sheets: {
            orderBy: { order: "asc" },
            include: {
              assignedBdm: { select: { firstName: true, lastName: true } },
              _count: { select: { rows: true } },
            },
          },
        },
      }),
      db.employee.findMany({
        where: { status: "ACTIVE" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          department: true,
          branch: true,
          designation: true,
          systemRole: true,
          branchManagerId: true,
        },
        orderBy: { firstName: "asc" },
      }),
    ]);

    const employeeById = new Map(employees.map((e) => [e.id, e]));
    const branchTabById = new Map(dbBranchTabs.map((b) => [b.id, b]));
    const branchTabByBmEmpId = new Map(
      dbBranchTabs
        .filter((b) => Boolean(b.branchManagerId))
        .map((b) => [b.branchManagerId!, b])
    );

    const resolveEffectiveBmEmpId = (t: (typeof tabs)[number]): string | null =>
      t.branchManagerId ||
      t.branchTab?.branchManagerId ||
      t.teamLeader?.branchManagerId ||
      null;

    // RBAC Filter Tabs and Sheets strictly:
    // - HOD / CRO / Admins: all BM tabs, TL tabs, and TM sheets
    // - BRANCH_MANAGER: TL tabs reporting under them + their team's sub-sheets
    // - TEAM_LEADER: their own TL tab + their team's sub-sheets
    // - TEAM_MEMBER: only sheets assigned to them
    let filteredTabs = tabs;
    if (!isHodOrAdmin) {
      if (isBranchManager) {
        filteredTabs = tabs.filter((t) => {
          const effectiveBmEmpId = resolveEffectiveBmEmpId(t);
          return (
            effectiveBmEmpId === user.id ||
            (t.teamLeaderId ? scope.allowedUserIds?.includes(t.teamLeaderId) : false) ||
            t.sheets.some((s) => s.assignedBdmId && scope.allowedUserIds?.includes(s.assignedBdmId))
          );
        });
      } else if (isTeamLeader) {
        filteredTabs = tabs.filter(
          (t) =>
            t.teamLeaderId === user.id ||
            t.sheets.some((s) => s.assignedBdmId && scope.allowedUserIds?.includes(s.assignedBdmId))
        );
      } else {
        filteredTabs = tabs
          .map((tab) => ({
            ...tab,
            sheets: tab.sheets.filter((s) => s.assignedBdmId === user.id),
          }))
          .filter((tab) => tab.sheets.length > 0);
      }
    }

    const resolveEffectiveBmTabId = (t: (typeof tabs)[number]): string => {
      if (t.branchTabId && branchTabById.has(t.branchTabId)) {
        return t.branchTabId;
      }
      const bmEmpId = resolveEffectiveBmEmpId(t);
      if (bmEmpId) {
        const persisted = branchTabByBmEmpId.get(bmEmpId);
        if (persisted) return persisted.id;
        if (employeeById.has(bmEmpId)) return `hrms-bm-${bmEmpId}`;
      }
      return "__UNASSIGNED__";
    };

    const serializedTabs: SerializedProspectTab[] = filteredTabs.map((t) => {
      const bmEmpId = resolveEffectiveBmEmpId(t);
      const bmEmp = bmEmpId ? employeeById.get(bmEmpId) : undefined;
      const effectiveBmTabId = resolveEffectiveBmTabId(t);
      const bmName = t.branchManager
        ? `${t.branchManager.firstName} ${t.branchManager.lastName}`.trim()
        : bmEmp
          ? `${bmEmp.firstName} ${bmEmp.lastName}`.trim()
          : "All Branches / Unassigned";

      return {
        id: t.id,
        name: t.name,
        branchTabId: t.branchTabId || null,
        branchManagerId: bmEmpId,
        branchManagerName: bmName,
        effectiveBmTabId,
        teamLeaderId: t.teamLeaderId,
        teamLeaderName: t.teamLeader
          ? `${t.teamLeader.firstName} ${t.teamLeader.lastName}`.trim()
          : "Unassigned",
        order: t.order,
        isActive: t.isActive,
        sheets: t.sheets.map((s) => ({
          id: s.id,
          tabId: s.tabId,
          name: s.name,
          assignedBdmId: s.assignedBdmId,
          assignedBdmName: s.assignedBdm
            ? `${s.assignedBdm.firstName} ${s.assignedBdm.lastName}`.trim()
            : "Unassigned",
          order: s.order,
          rowsCount: s._count.rows,
        })),
      };
    });

    // Build Tier-1 Branch Manager Tabs (never auto-creating DB dummy tabs)
    const tlCountByBmTab = new Map<string, number>();
    for (const st of serializedTabs) {
      tlCountByBmTab.set(st.effectiveBmTabId, (tlCountByBmTab.get(st.effectiveBmTabId) || 0) + 1);
    }

    const bmTabs: SerializedProspectBranchTab[] = [];
    const seenBmEmpIds = new Set<string>();

    // 1. Explicit persisted ProspectBranchTabs visible to this user
    for (const bt of dbBranchTabs) {
      if (isBranchManager && bt.branchManagerId !== user.id && (tlCountByBmTab.get(bt.id) || 0) === 0) {
        continue;
      }
      if (!isHodOrAdmin && !isBranchManager && (tlCountByBmTab.get(bt.id) || 0) === 0) {
        continue;
      }
      if (bt.branchManagerId) seenBmEmpIds.add(bt.branchManagerId);
      const mgrName = bt.branchManager
        ? `${bt.branchManager.firstName} ${bt.branchManager.lastName}`.trim()
        : bt.name;
      const mgrBranch = bt.branchLabel || bt.branchManager?.branch || "All Branches";
      bmTabs.push({
        id: bt.id,
        name: bt.name,
        branchManagerId: bt.branchManagerId,
        branchManagerName: mgrName,
        branchLabel: mgrBranch,
        order: bt.order,
        isCustomTab: true,
        isFallbackUnassigned: false,
        tlTabsCount: tlCountByBmTab.get(bt.id) || 0,
      });
    }

    // 2. HRMS BRANCH_MANAGER employees not yet represented by a persisted ProspectBranchTab
    const hrmsBms = employees.filter((e) => {
      if (e.systemRole !== SystemRole.BRANCH_MANAGER) return false;
      if (seenBmEmpIds.has(e.id)) return false;
      const virtualId = `hrms-bm-${e.id}`;
      if (isBranchManager) return e.id === user.id;
      if (!isHodOrAdmin) return (tlCountByBmTab.get(virtualId) || 0) > 0;
      const deptLower = (e.department || "").toLowerCase();
      return deptLower.includes("sales") || deptLower.includes("crm") || (tlCountByBmTab.get(virtualId) || 0) > 0;
    });

    for (const bmEmp of hrmsBms) {
      const virtualId = `hrms-bm-${bmEmp.id}`;
      seenBmEmpIds.add(bmEmp.id);
      const bmFullName = `${bmEmp.firstName} ${bmEmp.lastName}`.trim();
      bmTabs.push({
        id: virtualId,
        name: bmFullName,
        branchManagerId: bmEmp.id,
        branchManagerName: bmFullName,
        branchLabel: bmEmp.branch || "Head Office",
        order: 500 + bmTabs.length,
        isCustomTab: false,
        isFallbackUnassigned: false,
        tlTabsCount: tlCountByBmTab.get(virtualId) || 0,
      });
    }

    // Also include any referenced manager virtual ID (if TL's branchManagerId was HOD/ADMIN)
    for (const st of serializedTabs) {
      if (st.effectiveBmTabId.startsWith("hrms-bm-") && !bmTabs.some((b) => b.id === st.effectiveBmTabId)) {
        const empId = st.effectiveBmTabId.replace("hrms-bm-", "");
        const emp = employeeById.get(empId);
        if (emp) {
          const fullName = `${emp.firstName} ${emp.lastName}`.trim();
          bmTabs.push({
            id: st.effectiveBmTabId,
            name: fullName,
            branchManagerId: emp.id,
            branchManagerName: fullName,
            branchLabel: emp.branch || "All Branches",
            order: 600 + bmTabs.length,
            isCustomTab: false,
            isFallbackUnassigned: false,
            tlTabsCount: tlCountByBmTab.get(st.effectiveBmTabId) || 0,
          });
        }
      }
    }

    // 3. Fallback "All Branches / Unassigned" tab for existing TL tabs not yet linked to a Branch Manager
    const unassignedTlCount = tlCountByBmTab.get("__UNASSIGNED__") || 0;
    if ((isHodOrAdmin && (unassignedTlCount > 0 || bmTabs.length === 0)) || (!isHodOrAdmin && unassignedTlCount > 0)) {
      bmTabs.push({
        id: "__UNASSIGNED__",
        name: "All Branches / Unassigned",
        branchManagerId: null,
        branchManagerName: "Unassigned / Direct",
        branchLabel: "All Branches",
        order: 9999,
        isCustomTab: false,
        isFallbackUnassigned: true,
        tlTabsCount: unassignedTlCount,
      });
    }

    // Determine Active BM Tab, Active TL Tab, and Active Sheet cleanly
    let activeBmTab: SerializedProspectBranchTab | null = null;
    if (params.selectedBmId) {
      activeBmTab = bmTabs.find((b) => b.id === params.selectedBmId) || null;
    }
    if (!activeBmTab && params.selectedTabId) {
      const requestedTab = serializedTabs.find((t) => t.id === params.selectedTabId);
      if (requestedTab) {
        activeBmTab = bmTabs.find((b) => b.id === requestedTab.effectiveBmTabId) || null;
      }
    }
    if (!activeBmTab && isBranchManager) {
      activeBmTab =
        bmTabs.find((b) => b.branchManagerId === user.id) || bmTabs[0] || null;
    }
    if (!activeBmTab && bmTabs.length > 0) {
      activeBmTab =
        bmTabs.find((b) => b.tlTabsCount > 0) || bmTabs[0] || null;
    }

    const tlTabsForActiveBm = activeBmTab
      ? serializedTabs.filter((t) => t.effectiveBmTabId === activeBmTab!.id)
      : serializedTabs;

    let activeTab: SerializedProspectTab | null = null;
    if (params.selectedTabId) {
      activeTab = tlTabsForActiveBm.find((t) => t.id === params.selectedTabId) || null;
    }
    if (!activeTab && tlTabsForActiveBm.length > 0) {
      activeTab = tlTabsForActiveBm[0];
    }

    let activeSheet: SerializedProspectSheet | null = null;
    if (activeTab && activeTab.sheets.length > 0) {
      if (params.selectedSheetId) {
        activeSheet = activeTab.sheets.find((s) => s.id === params.selectedSheetId) || null;
      }
      if (!activeSheet) {
        activeSheet = activeTab.sheets[0];
      }
    }

    // Fetch Columns for the Active Tab
    let columns: SerializedProspectColumn[] = [];
    if (activeTab) {
      const dbColumns = await db.prospectColumn.findMany({
        where: { tabId: activeTab.id },
        orderBy: { order: "asc" },
      });

      if (dbColumns.length === 0) {
        for (let i = 0; i < DEFAULT_COLUMNS.length; i++) {
          const col = DEFAULT_COLUMNS[i];
          const created = await db.prospectColumn.create({
            data: {
              tabId: activeTab.id,
              name: col.name,
              key: col.key,
              type: col.type,
              options: col.options || undefined,
              order: i,
              width: col.width,
              isSystem: i < 4,
            },
          });
          columns.push({
            id: created.id,
            tabId: created.tabId,
            sheetId: created.sheetId,
            name: created.name,
            key: created.key,
            type: created.type,
            options: (created.options as string[]) || null,
            order: created.order,
            isRequired: created.isRequired,
            isSystem: created.isSystem,
            width: created.width,
          });
        }
      } else {
        columns = dbColumns.map((c) => ({
          id: c.id,
          tabId: c.tabId,
          sheetId: c.sheetId,
          name: c.name,
          key: c.key,
          type: c.type,
          options: (c.options as string[]) || null,
          order: c.order,
          isRequired: c.isRequired,
          isSystem: c.isSystem,
          width: c.width,
        }));
      }
    }

    // Fetch Rows for the Active Sheet
    let rows: SerializedProspectRow[] = [];
    if (activeSheet) {
      const dbRows = await db.prospectRow.findMany({
        where: { sheetId: activeSheet.id },
        orderBy: { rowIndex: "asc" },
        include: {
          assignedBdm: { select: { firstName: true, lastName: true } },
        },
      });

      rows = dbRows.map((r) => ({
        id: r.id,
        sheetId: r.sheetId,
        rowIndex: r.rowIndex,
        data: (r.data as Record<string, any>) || {},
        assignedBdmId: r.assignedBdmId,
        assignedBdmName: r.assignedBdm
          ? `${r.assignedBdm.firstName} ${r.assignedBdm.lastName}`.trim()
          : undefined,
        updatedAt: r.updatedAt.toISOString(),
      }));
    }

    return {
      success: true,
      data: {
        bmTabs,
        activeBmTab,
        tabs: serializedTabs,
        activeTab,
        activeSheet,
        columns,
        rows,
        canManageSchema: isHodOrAdmin || isBranchManager,
        canManageTabs: isHodOrAdmin || isBranchManager,
        canManageBmTabs: isHodOrAdmin,
        userProspectRole,
        availableEmployees: employees.map((e) => ({
          id: e.id,
          name: `${e.firstName} ${e.lastName}`.trim(),
          department: e.department,
          branch: e.branch,
          designation: e.designation,
          systemRole: e.systemRole,
          branchManagerId: e.branchManagerId,
        })),
      },
    };
  } catch (error: any) {
    console.error("[getProspectsDataAction Error]:", error);
    return { success: false, error: error.message || "Failed to load prospects." };
  }
}

// ==========================================
// TIER-1 BRANCH MANAGER TAB MANAGEMENT (HOD / SUPER ADMIN)
// ==========================================

export async function createProspectBranchTabAction(params: {
  name: string;
  branchManagerId?: string | null;
  branchLabel?: string | null;
}): Promise<ActionResult<{ branchTabId: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    if (!scope.canManageAll && !scope.isHod) {
      return {
        success: false,
        error: "Forbidden: Only Super Admin or Sales HOD can create Branch Manager tabs.",
      };
    }

    const trimmedName = params.name.trim();
    if (!trimmedName) {
      return { success: false, error: "Branch Manager tab name cannot be empty." };
    }

    const duplicate = await db.prospectBranchTab.findFirst({
      where: {
        name: { equals: trimmedName, mode: "insensitive" },
        isActive: true,
      },
    });
    if (duplicate) {
      return {
        success: false,
        error: `A Branch Manager tab named "${trimmedName}" already exists.`,
      };
    }

    let resolvedBranchLabel = params.branchLabel?.trim() || null;
    if (!resolvedBranchLabel && params.branchManagerId) {
      const bmEmp = await db.employee.findUnique({
        where: { id: params.branchManagerId },
        select: { branch: true },
      });
      resolvedBranchLabel = bmEmp?.branch || null;
    }

    const order = await db.prospectBranchTab.count();
    const created = await db.prospectBranchTab.create({
      data: {
        name: trimmedName,
        branchManagerId: params.branchManagerId || null,
        branchLabel: resolvedBranchLabel,
        order,
      },
    });

    // Link existing TL tabs assigned to this Branch Manager automatically (if unlinked)
    if (created.branchManagerId) {
      await db.prospectTab.updateMany({
        where: {
          branchTabId: null,
          OR: [
            { branchManagerId: created.branchManagerId },
            { teamLeader: { branchManagerId: created.branchManagerId } },
          ],
        },
        data: {
          branchTabId: created.id,
          branchManagerId: created.branchManagerId,
        },
      });
    }

    revalidatePath("/crm/prospects");
    return { success: true, data: { branchTabId: created.id } };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Failed to create Branch Manager tab.",
    };
  }
}

export async function updateProspectBranchTabAction(params: {
  branchTabId: string;
  name: string;
  branchManagerId?: string | null;
  branchLabel?: string | null;
}): Promise<ActionResult<{ branchTabId: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    if (!scope.canManageAll && !scope.isHod) {
      return {
        success: false,
        error: "Forbidden: Only Super Admin or Sales HOD can edit Branch Manager tabs.",
      };
    }

    const trimmedName = params.name.trim();
    if (!trimmedName) {
      return { success: false, error: "Branch Manager tab name cannot be empty." };
    }

    let resolvedBranchLabel = params.branchLabel?.trim() || null;
    if (!resolvedBranchLabel && params.branchManagerId) {
      const bmEmp = await db.employee.findUnique({
        where: { id: params.branchManagerId },
        select: { branch: true },
      });
      resolvedBranchLabel = bmEmp?.branch || null;
    }

    // If editing an HRMS-derived virtual tab (`hrms-bm-...`), persist it as a ProspectBranchTab
    if (params.branchTabId.startsWith("hrms-bm-")) {
      const originalEmpId = params.branchTabId.replace("hrms-bm-", "");
      const targetBmId =
        params.branchManagerId !== undefined ? params.branchManagerId : originalEmpId;
      const order = await db.prospectBranchTab.count();
      const created = await db.prospectBranchTab.create({
        data: {
          name: trimmedName,
          branchManagerId: targetBmId || null,
          branchLabel: resolvedBranchLabel,
          order,
        },
      });
      if (targetBmId) {
        await db.prospectTab.updateMany({
          where: {
            OR: [
              { branchManagerId: targetBmId },
              { teamLeader: { branchManagerId: targetBmId } },
            ],
          },
          data: {
            branchTabId: created.id,
            branchManagerId: targetBmId,
          },
        });
      }
      revalidatePath("/crm/prospects");
      return { success: true, data: { branchTabId: created.id } };
    }

    const duplicate = await db.prospectBranchTab.findFirst({
      where: {
        name: { equals: trimmedName, mode: "insensitive" },
        id: { not: params.branchTabId },
        isActive: true,
      },
    });
    if (duplicate) {
      return {
        success: false,
        error: `A Branch Manager tab named "${trimmedName}" already exists.`,
      };
    }

    const updated = await db.prospectBranchTab.update({
      where: { id: params.branchTabId },
      data: {
        name: trimmedName,
        branchManagerId: params.branchManagerId || null,
        branchLabel: resolvedBranchLabel,
      },
    });

    if (updated.branchManagerId) {
      await db.prospectTab.updateMany({
        where: { branchTabId: updated.id },
        data: { branchManagerId: updated.branchManagerId },
      });
    }

    revalidatePath("/crm/prospects");
    return { success: true, data: { branchTabId: updated.id } };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Failed to update Branch Manager tab.",
    };
  }
}

export async function deleteProspectBranchTabAction(
  branchTabId: string
): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    if (!scope.canManageAll && !scope.isHod) {
      return {
        success: false,
        error: "Forbidden: Only Super Admin or Sales HOD can delete Branch Manager tabs.",
      };
    }

    if (branchTabId === "__UNASSIGNED__" || branchTabId.startsWith("hrms-bm-")) {
      return {
        success: false,
        error: "System-derived Branch Manager groups cannot be deleted directly.",
      };
    }

    // Atomically unlink child TL tabs (zero data loss) and remove BM Tab
    await db.$transaction(async (tx) => {
      await tx.prospectTab.updateMany({
        where: { branchTabId },
        data: { branchTabId: null, branchManagerId: null },
      });
      await tx.prospectBranchTab.delete({ where: { id: branchTabId } });
    });

    revalidatePath("/crm/prospects");
    return { success: true, data: { success: true } };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Failed to delete Branch Manager tab.",
    };
  }
}

// ==========================================
// HOD / BRANCH MANAGER TL TAB & SHEET MANAGEMENT
// ==========================================

export async function createProspectTabAction(
  name: string,
  teamLeaderId?: string,
  branchManagerId?: string | null,
  branchTabId?: string | null
): Promise<ActionResult<{ tabId: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    const isHodOrAdmin = scope.canManageAll || scope.isHod;
    if (!isHodOrAdmin && !scope.isBranchManager) {
      return {
        success: false,
        error: "Only Sales Head / HOD or Branch Manager can create Team Leader tabs.",
      };
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      return { success: false, error: "Tab name cannot be empty." };
    }

    const duplicate = await db.prospectTab.findFirst({
      where: {
        name: { equals: trimmedName, mode: "insensitive" },
        isActive: true,
      },
    });

    if (duplicate) {
      return { success: false, error: `A TL tab with the name "${trimmedName}" already exists.` };
    }

    let resolvedBmId = isHodOrAdmin ? branchManagerId || null : user.id;
    const resolvedBranchTabId =
      branchTabId && branchTabId !== "__UNASSIGNED__" && !branchTabId.startsWith("hrms-bm-")
        ? branchTabId
        : null;

    if (!resolvedBmId && branchTabId?.startsWith("hrms-bm-")) {
      resolvedBmId = branchTabId.replace("hrms-bm-", "");
    } else if (!resolvedBmId && resolvedBranchTabId) {
      const bt = await db.prospectBranchTab.findUnique({
        where: { id: resolvedBranchTabId },
        select: { branchManagerId: true },
      });
      resolvedBmId = bt?.branchManagerId || null;
    } else if (!resolvedBmId && teamLeaderId) {
      const tlEmp = await db.employee.findUnique({
        where: { id: teamLeaderId },
        select: { branchManagerId: true },
      });
      resolvedBmId = tlEmp?.branchManagerId || null;
    }

    const order = await db.prospectTab.count();
    const tab = await db.prospectTab.create({
      data: {
        name: trimmedName,
        teamLeaderId: teamLeaderId || null,
        branchManagerId: resolvedBmId,
        branchTabId: resolvedBranchTabId,
        order,
      },
    });

    // Clone default columns into the new tab
    for (let i = 0; i < DEFAULT_COLUMNS.length; i++) {
      const col = DEFAULT_COLUMNS[i];
      await db.prospectColumn.create({
        data: {
          tabId: tab.id,
          name: col.name,
          key: col.key,
          type: col.type,
          options: col.options || undefined,
          order: i,
          width: col.width,
        },
      });
    }

    // Create a starter sheet
    await db.prospectSheet.create({
      data: {
        tabId: tab.id,
        name: "General Master Sheet",
        assignedBdmId: teamLeaderId || null,
        order: 0,
      },
    });

    revalidatePath("/crm/prospects");
    return { success: true, data: { tabId: tab.id } };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to create tab." };
  }
}

export async function updateProspectTabAction({
  tabId,
  name,
  teamLeaderId,
  branchManagerId,
  branchTabId,
}: {
  tabId: string;
  name: string;
  teamLeaderId?: string | null;
  branchManagerId?: string | null;
  branchTabId?: string | null;
}): Promise<ActionResult<{ tabId: string; name: string; teamLeaderName: string; branchManagerId: string | null; branchTabId: string | null }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    const isHodOrAdmin = scope.canManageAll || scope.isHod;
    if (!isHodOrAdmin && !scope.isBranchManager) {
      return {
        success: false,
        error: "Access Denied: Only Sales Head / HOD or Branch Manager can edit Team Leader tabs.",
      };
    }

    const existingTab = await db.prospectTab.findUnique({
      where: { id: tabId },
      include: { teamLeader: { select: { branchManagerId: true } } },
    });
    if (!existingTab) {
      return { success: false, error: "TL tab not found." };
    }
    if (
      !isHodOrAdmin &&
      scope.isBranchManager &&
      existingTab.branchManagerId !== user.id &&
      existingTab.teamLeader?.branchManagerId !== user.id
    ) {
      return {
        success: false,
        error: "Access Denied: You can only edit Team Leader tabs reporting under you.",
      };
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      return { success: false, error: "Tab name cannot be empty." };
    }

    const duplicate = await db.prospectTab.findFirst({
      where: {
        name: { equals: trimmedName, mode: "insensitive" },
        id: { not: tabId },
        isActive: true,
      },
    });

    if (duplicate) {
      return { success: false, error: `A TL tab with the name "${trimmedName}" already exists.` };
    }

    const resolvedBranchTabId =
      branchTabId === undefined
        ? existingTab.branchTabId
        : branchTabId && branchTabId !== "__UNASSIGNED__" && !branchTabId.startsWith("hrms-bm-")
          ? branchTabId
          : null;

    let resolvedBmId =
      branchManagerId === undefined
        ? existingTab.branchManagerId
        : branchManagerId || null;

    if (branchTabId?.startsWith("hrms-bm-")) {
      resolvedBmId = branchTabId.replace("hrms-bm-", "");
    } else if (resolvedBranchTabId && branchManagerId === undefined) {
      const bt = await db.prospectBranchTab.findUnique({
        where: { id: resolvedBranchTabId },
        select: { branchManagerId: true },
      });
      if (bt?.branchManagerId) resolvedBmId = bt.branchManagerId;
    }

    const updated = await db.prospectTab.update({
      where: { id: tabId },
      data: {
        name: trimmedName,
        teamLeaderId: teamLeaderId || null,
        branchManagerId: isHodOrAdmin ? resolvedBmId : existingTab.branchManagerId || user.id,
        branchTabId: isHodOrAdmin ? resolvedBranchTabId : existingTab.branchTabId,
      },
      include: {
        teamLeader: { select: { firstName: true, lastName: true } },
      },
    });

    revalidatePath("/crm/prospects");

    const teamLeaderName = updated.teamLeader
      ? `${updated.teamLeader.firstName} ${updated.teamLeader.lastName}`.trim()
      : "Unassigned";

    return {
      success: true,
      data: {
        tabId: updated.id,
        name: updated.name,
        teamLeaderName,
        branchManagerId: updated.branchManagerId || null,
        branchTabId: updated.branchTabId || null,
      },
    };
  } catch (error: any) {
    console.error("[updateProspectTabAction Error]:", error);
    return { success: false, error: error.message || "Failed to update TL tab." };
  }
}

export async function deleteProspectTabAction(
  tabId: string
): Promise<ActionResult<{ success: boolean; nextTabId: string | null; nextSheetId: string | null }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    const isHodOrAdmin = scope.canManageAll || scope.isHod;
    if (!isHodOrAdmin && !scope.isBranchManager) {
      return {
        success: false,
        error: "Access Denied: Only Sales Head / HOD or Branch Manager can delete Team Leader tabs.",
      };
    }

    if (!isHodOrAdmin && scope.isBranchManager) {
      const targetTab = await db.prospectTab.findUnique({
        where: { id: tabId },
        include: { teamLeader: { select: { branchManagerId: true } } },
      });
      if (
        !targetTab ||
        (targetTab.branchManagerId !== user.id &&
          targetTab.teamLeader?.branchManagerId !== user.id)
      ) {
        return {
          success: false,
          error: "Access Denied: You can only delete TL tabs reporting under you.",
        };
      }
    }

    // Find next tab to switch to
    const nextTab = await db.prospectTab.findFirst({
      where: {
        id: { not: tabId },
        isActive: true,
      },
      orderBy: { order: "asc" },
      include: {
        sheets: {
          orderBy: { order: "asc" },
          take: 1,
        },
      },
    });

    // Permanently delete child prospect rows, columns, person sub-sheets, and the TL tab in PostgreSQL
    await db.$transaction(async (tx) => {
      const childSheets = await tx.prospectSheet.findMany({
        where: { tabId },
        select: { id: true },
      });
      const sheetIds = childSheets.map((s) => s.id);

      if (sheetIds.length > 0) {
        await tx.prospectRow.deleteMany({
          where: { sheetId: { in: sheetIds } },
        });
        await tx.prospectColumn.deleteMany({
          where: { sheetId: { in: sheetIds } },
        });
      }

      await tx.prospectColumn.deleteMany({
        where: { tabId },
      });

      await tx.prospectSheet.deleteMany({
        where: { tabId },
      });

      await tx.prospectTab.delete({
        where: { id: tabId },
      });
    });

    revalidatePath("/crm/prospects");

    return {
      success: true,
      data: {
        success: true,
        nextTabId: nextTab?.id || null,
        nextSheetId: nextTab?.sheets[0]?.id || null,
      },
    };
  } catch (error: any) {
    console.error("[deleteProspectTabAction Error]:", error);
    return { success: false, error: error.message || "Failed to delete TL tab." };
  }
}

export async function createProspectSheetAction(
  tabId: string,
  name: string,
  assignedBdmId?: string
): Promise<ActionResult<{ sheetId: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    if (!scope.canManageAll && !scope.isHod && !scope.isBranchManager && !scope.isTeamLeader) {
      return {
        success: false,
        error: "Only HOD, Branch Manager, or Team Leaders can add BDM sub-sheets.",
      };
    }

    const order = await db.prospectSheet.count({ where: { tabId } });
    const sheet = await db.prospectSheet.create({
      data: {
        tabId,
        name,
        assignedBdmId: assignedBdmId || null,
        order,
      },
    });

    revalidatePath("/crm/prospects");
    return { success: true, data: { sheetId: sheet.id } };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to create sub-sheet." };
  }
}

export async function deleteProspectSheetAction(
  sheetId: string
): Promise<ActionResult<{ success: boolean; nextSheetId: string | null }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    if (!scope.canManageAll && !scope.isHod && !scope.isBranchManager && !scope.isTeamLeader) {
      return {
        success: false,
        error: "Only HOD, Branch Manager, or Team Leaders can delete BDM sub-sheets.",
      };
    }

    const targetSheet = await db.prospectSheet.findUnique({
      where: { id: sheetId },
      select: { id: true, tabId: true },
    });
    if (!targetSheet) {
      return { success: false, error: "Person sheet not found." };
    }

    const nextSheet = await db.prospectSheet.findFirst({
      where: {
        tabId: targetSheet.tabId,
        id: { not: sheetId },
      },
      orderBy: { order: "asc" },
      select: { id: true },
    });

    await db.$transaction(async (tx) => {
      await tx.prospectRow.deleteMany({
        where: { sheetId },
      });
      await tx.prospectColumn.deleteMany({
        where: { sheetId },
      });
      await tx.prospectSheet.delete({
        where: { id: sheetId },
      });
    });

    revalidatePath("/crm/prospects");
    return {
      success: true,
      data: {
        success: true,
        nextSheetId: nextSheet?.id || null,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to delete sheet." };
  }
}

// ==========================================
// HOD / BM DYNAMIC COLUMN SCHEMA CONTROLS
// ==========================================

export async function createProspectColumnAction({
  tabId,
  name,
  type = "TEXT",
  options,
  width = 160,
}: {
  tabId: string;
  name: string;
  type?: string;
  options?: string[];
  width?: number;
}): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    if (!scope.canManageAll && !scope.isHod && !scope.isBranchManager) {
      return {
        success: false,
        error: "Only Sales Head / HOD or Branch Manager can add new columns to the schema.",
      };
    }

    const cleanKey = name.toLowerCase().replace(/[^a-z0-9]/g, "_") + "_" + Date.now().toString().slice(-4);
    const order = await db.prospectColumn.count({ where: { tabId } });

    await db.prospectColumn.create({
      data: {
        tabId,
        name,
        key: cleanKey,
        type,
        options: options && options.length > 0 ? options : undefined,
        width,
        order,
      },
    });

    revalidatePath("/crm/prospects");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to create column." };
  }
}

export async function updateProspectColumnAction(
  id: string,
  { name, width, options }: { name?: string; width?: number; options?: string[] }
): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    if (!scope.canManageAll && !scope.isHod && !scope.isBranchManager) {
      return {
        success: false,
        error: "Only Sales Head / HOD or Branch Manager can modify column schemas.",
      };
    }

    await db.prospectColumn.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(typeof width === "number" ? { width } : {}),
        ...(options ? { options } : {}),
      },
    });

    revalidatePath("/crm/prospects");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to update column." };
  }
}

export async function deleteProspectColumnAction(id: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);
    if (!scope.canManageAll && !scope.isHod && !scope.isBranchManager) {
      return {
        success: false,
        error: "Only Sales Head / HOD or Branch Manager can delete columns.",
      };
    }

    await db.prospectColumn.delete({ where: { id } });
    revalidatePath("/crm/prospects");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to delete column." };
  }
}

// ==========================================
// BDM / CDM SPREADSHEET ROW & CELL OPERATIONS
// ==========================================

export async function addProspectRowAction(
  sheetId: string,
  initialData: Record<string, any> = {}
): Promise<ActionResult<SerializedProspectRow>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const count = await db.prospectRow.count({ where: { sheetId } });
    const row = await db.prospectRow.create({
      data: {
        sheetId,
        rowIndex: count,
        data: initialData,
        assignedBdmId: user.id,
      },
      include: {
        assignedBdm: { select: { firstName: true, lastName: true } },
      },
    });

    revalidatePath("/crm/prospects");
    return {
      success: true,
      data: {
        id: row.id,
        sheetId: row.sheetId,
        rowIndex: row.rowIndex,
        data: (row.data as Record<string, any>) || {},
        assignedBdmId: row.assignedBdmId,
        assignedBdmName: row.assignedBdm
          ? `${row.assignedBdm.firstName} ${row.assignedBdm.lastName}`.trim()
          : undefined,
        updatedAt: row.updatedAt.toISOString(),
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to add row." };
  }
}

export async function updateProspectRowCellAction(
  rowId: string,
  columnKey: string,
  value: any
): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const row = await db.prospectRow.findUnique({ where: { id: rowId } });
    if (!row) return { success: false, error: "Row not found." };

    const currentData = (row.data as Record<string, any>) || {};
    const updatedData = { ...currentData, [columnKey]: value };

    const perm = await requirePermission(user, "CRM", "prospects", "canEdit");
    if (!perm.allowed) return { success: false, error: perm.error };

    await db.prospectRow.update({
      where: { id: rowId },
      data: { data: updatedData },
    });

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to save cell value." };
  }
}

export async function deleteProspectRowAction(rowId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };
    const perm = await requirePermission(user, "CRM", "prospects", "canDelete");
    if (!perm.allowed) {
      return { success: false, error: perm.error };
    }

    await db.prospectRow.delete({ where: { id: rowId } });
    revalidatePath("/crm/prospects");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to delete row." };
  }
}

export async function convertProspectToLeadAction(rowId: string): Promise<ActionResult<{ leadId: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const row = await db.prospectRow.findUnique({ where: { id: rowId } });
    if (!row) return { success: false, error: "Prospect row not found." };

    const data = (row.data as Record<string, any>) || {};
    const name = data.contact_person || data.company_name || "New Prospect Lead";
    const phone = data.phone || "9999999999";
    const email = data.email || null;
    const companyName = data.company_name || null;
    const notes = data.notes || `Converted from Prospect Master Sheet. Requirement: ${data.service_inquired || "N/A"}`;
    const budget = data.estimated_value ? Number(String(data.estimated_value).replace(/[^0-9.]/g, "")) : 0;

    const leadCount = await db.lead.count();
    const leadNumber = `LEAD-${String(leadCount + 1).padStart(4, "0")}`;

    const lead = await db.lead.create({
      data: {
        leadNumber,
        name,
        phone,
        email,
        companyName,
        source: "Prospect Master Sheet",
        status: LeadStatus.QUALIFIED,
        notes,
        estimatedBudget: budget > 0 ? budget : null,
        assignedEmployeeId: user.id,
        createdById: user.id,
      },
    });

    // Mark status in prospect row as Converted
    const updatedData = { ...data, status: "Converted" };
    const perm = await requirePermission(user, "CRM", "prospects", "canEdit");
    if (!perm.allowed) return { success: false, error: perm.error };

    await db.prospectRow.update({
      where: { id: rowId },
      data: { data: updatedData },
    });

    revalidatePath("/crm/prospects");
    revalidatePath("/crm/leads");
    return { success: true, data: { leadId: lead.id } };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to convert prospect to lead." };
  }
}

export async function bulkUploadProspectRowsAction(
  sheetId: string,
  records: Record<string, any>[]
): Promise<ActionResult<{ insertedCount: number }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    let count = await db.prospectRow.count({ where: { sheetId } });

    for (const rec of records) {
      count++;
      await db.prospectRow.create({
        data: {
          sheetId,
          rowIndex: count,
          data: rec,
          assignedBdmId: user.id,
        },
      });
    }

    revalidatePath("/crm/prospects");
    return { success: true, data: { insertedCount: records.length } };
  } catch (error: any) {
    return { success: false, error: error.message || "Bulk upload failed." };
  }
}
