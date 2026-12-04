import { OperationStage, Role } from "@prisma/client";
import {
  OperationDrillItem,
  OperationMemberBreakdownItem,
  OperationStepActivityItem,
  OperationsDashboardMetrics,
  SalesTopServiceItem,
  DashboardScopeInfo,
} from "@/lib/validations/dashboard";
import {
  formatIstDateStr,
  getDealOwnerShares,
  ResolvedIstDateRange,
} from "@/lib/dashboard/revenue";
import { normalizeTeamType, TEAM_TYPES } from "@/lib/validations/operation";
import { isItDepartment, isSuperAdminUser } from "@/lib/auth/rbac";

export interface ScopedEmployeeRow {
  id: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  systemRole: string;
  reportingManagerId: string | null;
  teamLeaderId: string | null;
  monthlyTarget: unknown;
}

export const CRM_DASHBOARD_DEPARTMENTS = [
  "Sales",
  "Operation",
  "Legal",
  "Account",
  "Quality",
] as const;

export type CanonicalCrmDepartment = (typeof CRM_DASHBOARD_DEPARTMENTS)[number];

export function normalizeCrmDepartment(dept?: string | null): CanonicalCrmDepartment {
  const lower = (dept || "").toLowerCase();
  if (lower.includes("account")) return "Account";
  if (lower.includes("legal")) return "Legal";
  if (lower.includes("quality")) return "Quality";
  if (lower.includes("operation") || lower.includes("digital") || lower.includes("marketing") || lower.includes("certif") || lower.includes("fund") || lower.includes("incorporation") || lower.includes("compliance")) {
    return "Operation";
  }
  return "Sales";
}

export function doesEmployeeMatchDepartment(
  employeeDept: string | null | undefined,
  targetDept: string
): boolean {
  if (!targetDept || targetDept === "ALL") return true;
  return normalizeCrmDepartment(employeeDept) === normalizeCrmDepartment(targetDept);
}

/**
 * Pure server-side BFS hierarchy resolver.
 * Never trusts client-supplied scope when user is TEAM_MEMBER, TEAM_LEADER, or HOD.
 */
export function resolveScopedEmployees(params: {
  userId: string;
  userRole: string;
  userSystemRole: string;
  userDepartment: string;
  allEmployees: ScopedEmployeeRow[];
  requestedScopeMode?: "auto" | "own" | "team" | "dept" | "all";
  requestedDepartment?: string;
  requestedTlId?: string;
  requestedEmployeeId?: string;
}): {
  scopeInfo: DashboardScopeInfo;
  allowedEmployeeIds: string[] | null;
  effectiveTeamTypeFilter: string | null;
  isAdminOrSuperAdmin: boolean;
} {
  const {
    userId,
    userRole,
    userSystemRole,
    userDepartment,
    allEmployees,
    requestedScopeMode = "auto",
    requestedDepartment,
    requestedTlId,
    requestedEmployeeId,
  } = params;

  const isItDept = isItDepartment(userDepartment);
  const isAdminOrSuperAdmin =
    isSuperAdminUser({
      role: userRole,
      systemRole: userSystemRole,
      department: userDepartment,
    }) ||
    (userSystemRole === "ADMIN" && !isItDept);
  const isHod = !isAdminOrSuperAdmin && userSystemRole === "HOD";
  const isTl = !isAdminOrSuperAdmin && !isHod && !isItDept && userSystemRole === "TEAM_LEADER";
  const isTm = !isAdminOrSuperAdmin && !isHod && !isTl;

  const ownDepartment = normalizeCrmDepartment(userDepartment);
  const selectedDepartment = isAdminOrSuperAdmin
    ? requestedDepartment && requestedDepartment !== "ALL"
      ? normalizeCrmDepartment(requestedDepartment)
      : "ALL"
    : ownDepartment;

  // Build BFS subordinates map
  const collectSubordinates = (rootId: string): string[] => {
    const visited = new Set<string>();
    const queue = [rootId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const emp of allEmployees) {
        if (emp.id === rootId || visited.has(emp.id)) continue;
        if (emp.teamLeaderId === curr || emp.reportingManagerId === curr) {
          visited.add(emp.id);
          queue.push(emp.id);
        }
      }
    }
    return Array.from(visited);
  };

  const toEmpOption = (e: ScopedEmployeeRow) => ({
    id: e.id,
    name: `${e.firstName} ${e.lastName}`.trim(),
    department: e.department,
    systemRole: e.systemRole,
    tlId: e.teamLeaderId || e.reportingManagerId,
  });

  if (isTm) {
    const me = allEmployees.find((e) => e.id === userId);
    return {
      isAdminOrSuperAdmin: false,
      allowedEmployeeIds: [userId],
      effectiveTeamTypeFilter: null,
      scopeInfo: {
        mode: "OWN",
        canSwitchScope: false,
        canSwitchDepartment: false,
        canSelectTl: false,
        canSelectEmployee: false,
        activeScopeLabel: "My Own Data",
        selectedDepartment: ownDepartment,
        selectedTlId: "ALL",
        selectedEmployeeId: userId,
        availableDepartments: [ownDepartment],
        availableTls: [],
        availableEmployees: me ? [toEmpOption(me)] : [],
      },
    };
  }

  if (isTl) {
    const subs = collectSubordinates(userId);
    const universeIds = Array.from(new Set([userId, ...subs]));
    const universeEmps = allEmployees.filter((e) => universeIds.includes(e.id));

    let allowedIds = universeIds;
    let mode: "OWN" | "TEAM" = "TEAM";
    let selectedEmployeeId = "ALL";
    let label = `My Team (${universeIds.length} members)`;

    if (requestedScopeMode === "own") {
      allowedIds = [userId];
      mode = "OWN";
      selectedEmployeeId = userId;
      label = "My Own Data Only";
    } else if (
      requestedEmployeeId &&
      requestedEmployeeId !== "ALL" &&
      universeIds.includes(requestedEmployeeId)
    ) {
      allowedIds = [requestedEmployeeId];
      mode = "OWN";
      selectedEmployeeId = requestedEmployeeId;
      const emp = universeEmps.find((e) => e.id === requestedEmployeeId);
      label = emp ? `${emp.firstName} ${emp.lastName}`.trim() : "Selected Member";
    }

    return {
      isAdminOrSuperAdmin: false,
      allowedEmployeeIds: allowedIds,
      effectiveTeamTypeFilter: null,
      scopeInfo: {
        mode,
        canSwitchScope: true,
        canSwitchDepartment: false,
        canSelectTl: false,
        canSelectEmployee: true,
        activeScopeLabel: label,
        selectedDepartment: ownDepartment,
        selectedTlId: userId,
        selectedEmployeeId,
        availableDepartments: [ownDepartment],
        availableTls: [],
        availableEmployees: universeEmps.map(toEmpOption),
      },
    };
  }

  if (isHod) {
    const deptEmps = allEmployees.filter(
      (e) => e.id === userId || doesEmployeeMatchDepartment(e.department, ownDepartment)
    );
    const universeIds = deptEmps.map((e) => e.id);
    const tlEmps = deptEmps.filter(
      (e) => e.systemRole === "TEAM_LEADER" || e.systemRole === "HOD"
    );

    let allowedIds = universeIds;
    let mode: "OWN" | "TEAM" | "DEPARTMENT" = "DEPARTMENT";
    let selectedTlId = "ALL";
    let selectedEmployeeId = "ALL";
    let label = `Entire ${ownDepartment} Department (${universeIds.length} staff)`;

    if (requestedScopeMode === "own") {
      allowedIds = [userId];
      mode = "OWN";
      selectedEmployeeId = userId;
      label = "My Own Data Only";
    } else if (
      requestedEmployeeId &&
      requestedEmployeeId !== "ALL" &&
      universeIds.includes(requestedEmployeeId)
    ) {
      allowedIds = [requestedEmployeeId];
      mode = "OWN";
      selectedEmployeeId = requestedEmployeeId;
      const emp = deptEmps.find((e) => e.id === requestedEmployeeId);
      label = emp ? `${emp.firstName} ${emp.lastName}`.trim() : "Selected Employee";
    } else if (
      requestedTlId &&
      requestedTlId !== "ALL" &&
      universeIds.includes(requestedTlId)
    ) {
      const teamSubs = collectSubordinates(requestedTlId).filter((id) =>
        universeIds.includes(id)
      );
      allowedIds = Array.from(new Set([requestedTlId, ...teamSubs]));
      mode = "TEAM";
      selectedTlId = requestedTlId;
      const tl = deptEmps.find((e) => e.id === requestedTlId);
      label = tl
        ? `${tl.firstName} ${tl.lastName}`.trim() + ` Team (${allowedIds.length})`
        : "Selected Team";
    }

    return {
      isAdminOrSuperAdmin: false,
      allowedEmployeeIds: allowedIds,
      effectiveTeamTypeFilter: null,
      scopeInfo: {
        mode,
        canSwitchScope: true,
        canSwitchDepartment: false,
        canSelectTl: tlEmps.length > 0,
        canSelectEmployee: true,
        activeScopeLabel: label,
        selectedDepartment: ownDepartment,
        selectedTlId,
        selectedEmployeeId,
        availableDepartments: [ownDepartment],
        availableTls: tlEmps.map((t) => ({
          id: t.id,
          name: `${t.firstName} ${t.lastName}`.trim(),
          department: t.department,
        })),
        availableEmployees: deptEmps.map(toEmpOption),
      },
    };
  }

  // ADMIN / SUPER_ADMIN: full access + interactive filtering by dept / TL / employee / own
  const deptFilteredEmps =
    selectedDepartment === "ALL"
      ? allEmployees
      : allEmployees.filter((e) => doesEmployeeMatchDepartment(e.department, selectedDepartment));
  const tlEmps = deptFilteredEmps.filter(
    (e) => e.systemRole === "TEAM_LEADER" || e.systemRole === "HOD"
  );

  let allowedIds: string[] | null =
    selectedDepartment === "ALL" ? null : deptFilteredEmps.map((e) => e.id);
  let mode: "OWN" | "TEAM" | "DEPARTMENT" | "ORG" =
    selectedDepartment === "ALL" ? "ORG" : "DEPARTMENT";
  let selectedTlId = "ALL";
  let selectedEmployeeId = "ALL";
  let label =
    selectedDepartment === "ALL"
      ? "Organization-Wide CRM"
      : `${selectedDepartment} Department (${deptFilteredEmps.length} staff)`;

  if (requestedScopeMode === "own") {
    allowedIds = [userId];
    mode = "OWN";
    selectedEmployeeId = userId;
    label = "My Own Data Only";
  } else if (
    requestedEmployeeId &&
    requestedEmployeeId !== "ALL" &&
    allEmployees.some((e) => e.id === requestedEmployeeId)
  ) {
    allowedIds = [requestedEmployeeId];
    mode = "OWN";
    selectedEmployeeId = requestedEmployeeId;
    const emp = allEmployees.find((e) => e.id === requestedEmployeeId);
    label = emp ? `${emp.firstName} ${emp.lastName}`.trim() : "Selected Employee";
  } else if (
    requestedTlId &&
    requestedTlId !== "ALL" &&
    allEmployees.some((e) => e.id === requestedTlId)
  ) {
    const teamSubs = collectSubordinates(requestedTlId);
    allowedIds = Array.from(new Set([requestedTlId, ...teamSubs]));
    mode = "TEAM";
    selectedTlId = requestedTlId;
    const tl = allEmployees.find((e) => e.id === requestedTlId);
    label = tl
      ? `${tl.firstName} ${tl.lastName}`.trim() + ` Team (${allowedIds.length})`
      : "Selected Team";
  }

  return {
    isAdminOrSuperAdmin: true,
    allowedEmployeeIds: allowedIds,
    effectiveTeamTypeFilter: null,
    scopeInfo: {
      mode,
      canSwitchScope: true,
      canSwitchDepartment: true,
      canSelectTl: tlEmps.length > 0,
      canSelectEmployee: true,
      activeScopeLabel: label,
      selectedDepartment,
      selectedTlId,
      selectedEmployeeId,
      availableDepartments: ["ALL", ...CRM_DASHBOARD_DEPARTMENTS],
      availableTls: tlEmps.map((t) => ({
        id: t.id,
        name: `${t.firstName} ${t.lastName}`.trim(),
        department: t.department,
      })),
      availableEmployees: deptFilteredEmps.map(toEmpOption),
    },
  };
}

export const OPERATION_WORKFLOW_STEPS: Array<{ key: string; label: string }> = [
  { key: "docCollection", label: "Doc Collection" },
  { key: "docCollectionDsc", label: "Doc Collection & DSC" },
  { key: "serviceScope", label: "Service Scope & Intake" },
  { key: "dprPitchDeck", label: "DPR / Pitch Deck" },
  { key: "finance", label: "Financial Model & Projections" },
  { key: "applicationSubmission", label: "Application Submission" },
  { key: "finalApplication", label: "Final Application Filing" },
  { key: "dscCreation", label: "DSC Creation" },
  { key: "nameApplication", label: "Name Application (RUN / SPICe+)" },
  { key: "finalFiling", label: "Final MCA Filing" },
  { key: "boardResolution", label: "Board Resolution & Bank Opening" },
  { key: "directorItr", label: "Director / Partner ITR" },
  { key: "accounting", label: "Bookkeeping & Accounting" },
  { key: "audit", label: "Statutory Compliance Audit" },
  { key: "companyItr", label: "Company ITR & Annual Filing" },
  { key: "executionTracker", label: "Service / Campaign Execution" },
];

const COMPLETED_STEP_STATUSES = new Set([
  "approved",
  "completed",
  "filed",
  "submitted",
  "done",
  "closed won",
  "published",
]);

export function parseStepDateStr(raw: unknown): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return formatIstDateStr(d);
}

export interface OperationMetricsInputRow {
  id: string;
  operationNumber: string;
  dealId: string;
  serviceName: string;
  teamType: string;
  stage: OperationStage;
  internalStage: string;
  status: string;
  assignedTlId: string | null;
  assignedTmId: string | null;
  caCs1Id: string | null;
  caCs2Id: string | null;
  assignedEmployeeIds: string[];
  workflowData: unknown;
  qualityScore: number | null;
  projectAssignDate: Date | null;
  completionDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deal: {
    id?: string;
    dealNumber: string | null;
    companyName: string | null;
    bookingDate: Date | null;
    createdAt?: Date;
  };
  assignedTl?: { firstName: string; lastName: string } | null;
  assignedTm?: { firstName: string; lastName: string } | null;
}

export function buildOperationsMetrics(params: {
  operations: OperationMetricsInputRow[];
  bounds: ResolvedIstDateRange;
  allowedEmployeeIds: string[] | null;
  employeeLookup: ScopedEmployeeRow[];
}): OperationsDashboardMetrics {
  const { operations, bounds, allowedEmployeeIds, employeeLookup } = params;
  const scopedSet = allowedEmployeeIds ? new Set(allowedEmployeeIds) : null;
  const empNameById = new Map(
    employeeLookup.map((e) => [e.id, `${e.firstName} ${e.lastName}`.trim()])
  );

  const toDrillItem = (op: OperationMetricsInputRow): OperationDrillItem => ({
    id: op.id,
    operationNumber: op.operationNumber,
    dealId: op.dealId,
    dealNumber: op.deal?.dealNumber || "DEAL",
    companyName: op.deal?.companyName || "Client Company",
    serviceName: op.serviceName,
    teamType: normalizeTeamType(op.teamType),
    stage: op.stage,
    internalStage: op.internalStage,
    status: op.status,
    assignedTlName: op.assignedTl
      ? `${op.assignedTl.firstName} ${op.assignedTl.lastName}`.trim()
      : null,
    assignedTmName: op.assignedTm
      ? `${op.assignedTm.firstName} ${op.assignedTm.lastName}`.trim()
      : null,
    qualityScore: op.qualityScore,
    updatedAt: op.updatedAt.toISOString(),
  });

  const isOpInEffectivePeriod = (op: OperationMetricsInputRow): boolean => {
    const eff =
      op.projectAssignDate || op.deal?.bookingDate || op.createdAt;
    const effStr = formatIstDateStr(eff);
    return effStr >= bounds.startDateStr && effStr <= bounds.endDateStr;
  };

  const stepBuckets = new Map<
    string,
    { label: string; filesMap: Map<string, OperationDrillItem> }
  >();
  for (const s of OPERATION_WORKFLOW_STEPS) {
    stepBuckets.set(s.key, { label: s.label, filesMap: new Map() });
  }

  const memberStatsMap = new Map<
    string,
    {
      employeeId: string;
      employeeName: string;
      role: string;
      filesSeen: Set<string>;
      activeCount: number;
      qualityCount: number;
      completedCount: number;
      stepsCompleted: number;
    }
  >();

  const ensureMemberStat = (empId: string) => {
    let existing = memberStatsMap.get(empId);
    if (!existing) {
      const meta = employeeLookup.find((e) => e.id === empId);
      existing = {
        employeeId: empId,
        employeeName: empNameById.get(empId) || "Operations Staff",
        role: meta?.systemRole || "TEAM_MEMBER",
        filesSeen: new Set<string>(),
        activeCount: 0,
        qualityCount: 0,
        completedCount: 0,
        stepsCompleted: 0,
      };
      memberStatsMap.set(empId, existing);
    }
    return existing;
  };

  // Pre-seed scoped ops employees so team/dept breakdown shows 0s cleanly
  const opsScopedCandidates = scopedSet
    ? employeeLookup.filter((e) => scopedSet.has(e.id))
    : employeeLookup.filter((e) => normalizeCrmDepartment(e.department) === "Operation");
  for (const emp of opsScopedCandidates) {
    ensureMemberStat(emp.id);
  }

  const handledDrillList: OperationDrillItem[] = [];
  const activeDrillList: OperationDrillItem[] = [];
  const sentToQualityDrillList: OperationDrillItem[] = [];
  const completedDrillList: OperationDrillItem[] = [];

  const workloadByTeam: Record<
    string,
    { total: number; active: number; quality: number; completed: number }
  > = {};
  for (const t of TEAM_TYPES) {
    workloadByTeam[t] = { total: 0, active: 0, quality: 0, completed: 0 };
  }

  let unassignedQueueCount = 0;
  let revisionNeededCount = 0;

  for (const op of operations) {
    const wf =
      op.workflowData && typeof op.workflowData === "object"
        ? (op.workflowData as Record<string, any>)
        : {};

    const directAssignees = new Set<string>(
      [
        op.assignedTlId,
        op.assignedTmId,
        op.caCs1Id,
        op.caCs2Id,
        ...(op.assignedEmployeeIds || []),
      ].filter((id): id is string => Boolean(id))
    );

    // Inspect workflowData steps inside bounds
    const matchedStepSubmittersInBounds = new Set<string>();
    const drillItem = toDrillItem(op);

    for (const def of OPERATION_WORKFLOW_STEPS) {
      const stepObj = wf[def.key];
      if (!stepObj || typeof stepObj !== "object") continue;

      const statusNorm = String(stepObj.status || "").trim().toLowerCase();
      const submitterId =
        typeof stepObj.employeeId === "string" && stepObj.employeeId.trim()
          ? stepObj.employeeId.trim()
          : null;

      if (!COMPLETED_STEP_STATUSES.has(statusNorm)) continue;

      const stepDateStr =
        parseStepDateStr(stepObj.date) || formatIstDateStr(op.updatedAt);
      const inRange =
        stepDateStr >= bounds.startDateStr && stepDateStr <= bounds.endDateStr;

      if (!inRange) continue;

      const submitterAllowed = !scopedSet || (submitterId && scopedSet.has(submitterId));
      const assigneeAllowed =
        !scopedSet || Array.from(directAssignees).some((id) => scopedSet.has(id));

      if (!submitterAllowed && !assigneeAllowed) continue;

      // Attribute step activity
      if (!scopedSet || (submitterId && scopedSet.has(submitterId)) || (!submitterId && assigneeAllowed)) {
        const bucket = stepBuckets.get(def.key)!;
        bucket.filesMap.set(op.id, drillItem);
        if (submitterId && (!scopedSet || scopedSet.has(submitterId))) {
          matchedStepSubmittersInBounds.add(submitterId);
          ensureMemberStat(submitterId).stepsCompleted += 1;
        }
      }
    }

    const opMatchesScope =
      !scopedSet ||
      Array.from(directAssignees).some((id) => scopedSet.has(id)) ||
      matchedStepSubmittersInBounds.size > 0;

    if (!opMatchesScope) continue;

    const opInPeriod =
      isOpInEffectivePeriod(op) || matchedStepSubmittersInBounds.size > 0;

    if (!opInPeriod) continue;

    handledDrillList.push(drillItem);

    const teamKey = normalizeTeamType(op.teamType);
    if (!workloadByTeam[teamKey]) {
      workloadByTeam[teamKey] = { total: 0, active: 0, quality: 0, completed: 0 };
    }
    workloadByTeam[teamKey].total += 1;

    if (op.stage === OperationStage.OPERATION) {
      workloadByTeam[teamKey].active += 1;
      activeDrillList.push(drillItem);
    }
    if (op.stage === OperationStage.QUALITY || op.status === "COMPLETED") {
      sentToQualityDrillList.push(drillItem);
    }
    if (op.stage === OperationStage.QUALITY) {
      workloadByTeam[teamKey].quality += 1;
    }
    if (op.status === "COMPLETED") {
      workloadByTeam[teamKey].completed += 1;
      completedDrillList.push(drillItem);
    }
    if (op.status === "REJECTED") {
      revisionNeededCount += 1;
    }
    if (!op.assignedTlId || !op.assignedTmId) {
      unassignedQueueCount += 1;
    }

    // Attribute file-level counts to each scoped member involved
    const participants = new Set<string>([
      ...directAssignees,
      ...matchedStepSubmittersInBounds,
    ]);
    for (const empId of participants) {
      if (scopedSet && !scopedSet.has(empId)) continue;
      const stat = ensureMemberStat(empId);
      if (!stat.filesSeen.has(op.id)) {
        stat.filesSeen.add(op.id);
        if (op.stage === OperationStage.OPERATION) stat.activeCount += 1;
        if (op.stage === OperationStage.QUALITY) stat.qualityCount += 1;
        if (op.status === "COMPLETED") stat.completedCount += 1;
      }
    }
  }

  const stepActivity: OperationStepActivityItem[] = Array.from(stepBuckets.entries())
    .map(([stepKey, b]) => ({
      stepKey,
      stepLabel: b.label,
      count: b.filesMap.size,
      files: Array.from(b.filesMap.values()),
    }))
    .filter((s) => s.count > 0)
    .sort((a, b) => b.count - a.count);

  const memberBreakdown: OperationMemberBreakdownItem[] = Array.from(
    memberStatsMap.values()
  )
    .map((m) => ({
      employeeId: m.employeeId,
      employeeName: m.employeeName,
      role: m.role,
      filesHandled: m.filesSeen.size,
      activeCount: m.activeCount,
      qualityCount: m.qualityCount,
      completedCount: m.completedCount,
      stepsCompleted: m.stepsCompleted,
    }))
    .filter((m) => m.filesHandled > 0 || m.stepsCompleted > 0 || opsScopedCandidates.some((e) => e.id === m.employeeId))
    .sort((a, b) => b.filesHandled + b.stepsCompleted - (a.filesHandled + a.stepsCompleted));

  return {
    totalFilesHandled: handledDrillList.length,
    sentToQualityCount: sentToQualityDrillList.length,
    revisionNeededCount,
    workloadByTeam,
    activeFilesCount: activeDrillList.length,
    completedFilesCount: completedDrillList.length,
    unassignedQueueCount,
    recentOperations: handledDrillList.slice(0, 15),
    allHandledFiles: handledDrillList,
    activeFilesList: activeDrillList,
    sentToQualityFilesList: sentToQualityDrillList,
    completedFilesList: completedDrillList,
    stepActivity,
    memberBreakdown,
  };
}

export function buildSalesTopServices(params: {
  deals: Array<{
    id: string;
    assignedEmployeeId: string | null;
    partnerBdmId?: string | null;
    totalValue?: unknown;
    value?: unknown;
    services: Array<{
      serviceName: string;
      teamType?: string | null;
      totalValue?: unknown;
      basePrice?: unknown;
    }>;
  }>;
  allowedEmployeeIds: string[] | null;
}): SalesTopServiceItem[] {
  const scopedSet = params.allowedEmployeeIds ? new Set(params.allowedEmployeeIds) : null;
  const agg = new Map<
    string,
    { serviceName: string; teamType: string; dealIds: Set<string>; revenue: number }
  >();
  let totalServiceRevenue = 0;

  for (const deal of params.deals) {
    let factor = 1;
    if (scopedSet) {
      const shares = getDealOwnerShares(deal);
      factor = shares
        .filter((s) => scopedSet.has(s.employeeId))
        .reduce((acc, s) => acc + s.factor, 0);
      if (factor <= 0) continue;
    }

    for (const s of deal.services) {
      const key = s.serviceName.trim();
      if (!key) continue;
      const rev = Number(s.totalValue || s.basePrice || 0) * factor;
      totalServiceRevenue += rev;
      const entry = agg.get(key) || {
        serviceName: key,
        teamType: normalizeTeamType(s.teamType),
        dealIds: new Set<string>(),
        revenue: 0,
      };
      entry.dealIds.add(deal.id);
      entry.revenue += rev;
      agg.set(key, entry);
    }
  }

  return Array.from(agg.values())
    .sort((a, b) => b.revenue - a.revenue || b.dealIds.size - a.dealIds.size)
    .slice(0, 10)
    .map((item) => ({
      serviceName: item.serviceName,
      teamType: item.teamType,
      dealCount: item.dealIds.size,
      revenue: Math.round(item.revenue * 100) / 100,
      sharePct:
        totalServiceRevenue > 0
          ? Math.round((item.revenue / totalServiceRevenue) * 1000) / 10
          : 0,
    }));
}
