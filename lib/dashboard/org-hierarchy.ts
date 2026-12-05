import { normalizeBranchKey, type CanonicalBranchKey } from "@/lib/dashboard/revenue";

export interface OrgEmployeeInput {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  workEmail?: string;
  avatarUrl?: string | null;
  designation?: string | null;
  department?: string | null;
  branch?: string | null;
  systemRole: string;
  status?: string;
  teamLeaderId?: string | null;
  reportingManagerId?: string | null;
  branchManagerId?: string | null;
  isOnline?: boolean;
  monthlyTarget?: unknown;
  employmentType?: string | null;
  dateOfJoining?: Date | null;
  lastSeen?: Date | null;
}

export interface OrgTmNode<E extends OrgEmployeeInput = OrgEmployeeInput> {
  employee: E;
  department: string;
  branchKey: CanonicalBranchKey;
  linkType: "TL_REPORT" | "HOD_DIRECT" | "UNASSIGNED";
  isOnline: boolean;
}

export interface OrgTlNode<E extends OrgEmployeeInput = OrgEmployeeInput> {
  employee: E;
  department: string;
  branchKey: CanonicalBranchKey;
  hodId: string;
  teamMembers: OrgTmNode<E>[];
  subordinateIds: string[];
  subtreeIds: string[];
  subordinateCount: number;
  totalStaffCount: number;
  onlineCount: number;
}

export interface OrgBmNode<E extends OrgEmployeeInput = OrgEmployeeInput> {
  employee: E;
  department: string;
  branchKey: CanonicalBranchKey;
  hodId: string;
  teamLeaders: OrgTlNode<E>[];
  directMembers: OrgTmNode<E>[];
  subordinateIds: string[];
  subtreeIds: string[];
  subordinateCount: number;
  totalStaffCount: number;
  onlineCount: number;
}

export interface OrgHodNode<E extends OrgEmployeeInput = OrgEmployeeInput> {
  id: string;
  isSyntheticDeptNode: boolean;
  employee: E | null;
  name: string;
  designation: string;
  department: string;
  branch: string;
  branchKey: CanonicalBranchKey;
  systemRole: string;
  branchManagers: OrgBmNode<E>[];
  teamLeaders: OrgTlNode<E>[];
  directMembers: OrgTmNode<E>[];
  unassignedMembers: OrgTmNode<E>[];
  subordinateIds: string[];
  subtreeIds: string[];
  subordinateCount: number;
  totalStaffCount: number;
  onlineCount: number;
}

export interface OrgDepartmentNode<E extends OrgEmployeeInput = OrgEmployeeInput> {
  department: string;
  slug: string;
  hods: OrgHodNode<E>[];
  subtreeIds: string[];
  totalStaffCount: number;
  onlineCount: number;
}

export interface OrgHierarchyTree<E extends OrgEmployeeInput = OrgEmployeeInput> {
  departments: OrgDepartmentNode<E>[];
  hods: OrgHodNode<E>[];
  totalActiveEmployees: number;
  totalOnlineEmployees: number;
}

const HEAD_ROLES = new Set(["HOD", "HR_ADMIN", "ADMIN"]);

const DEPARTMENT_DISPLAY_ORDER = [
  "Sales",
  "Operation",
  "Account",
  "Legal",
  "Quality",
  "HR",
  "IT",
  "Digital Marketing",
];

/**
 * Normalizes messy department strings into canonical department labels while preserving custom names.
 */
export function normalizeDepartmentLabel(raw?: string | null): string {
  const val = (raw || "").trim();
  if (!val) return "General";
  const lower = val.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");

  if (lower === "sales" || lower.startsWith("sales ") || lower.includes("business dev")) {
    return "Sales";
  }
  if (
    lower === "operation" ||
    lower === "operations" ||
    lower === "ops" ||
    lower.includes("internal operation")
  ) {
    return "Operation";
  }
  if (lower === "account" || lower === "accounts" || lower.includes("finance")) {
    return "Account";
  }
  if (lower === "legal" || lower.includes("legal & compliance")) {
    return "Legal";
  }
  if (lower === "quality" || lower === "qa" || lower.includes("quality")) {
    return "Quality";
  }
  if (lower === "hr" || lower === "hrms" || lower.includes("human resource")) {
    return "HR";
  }
  if (lower === "it" || lower === "information technology" || lower === "tech") {
    return "IT";
  }
  if (lower.includes("digital marketing") || lower === "marketing") {
    return "Digital Marketing";
  }

  return val;
}

export function slugifyDepartment(dept: string): string {
  return dept
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function getFullName(emp: OrgEmployeeInput): string {
  return `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || emp.employeeId || "Staff";
}

function formatBranchDisplay(branchKey: CanonicalBranchKey): string {
  if (branchKey === "jaipur") return "Jaipur";
  if (branchKey === "chennai") return "Chennai";
  return "Ahmedabad";
}

function pickBestHod<E extends OrgEmployeeInput>(
  hodList: Array<{
    id: string;
    branchKey: CanonicalBranchKey;
  }>,
  empBranchKey: CanonicalBranchKey
): string {
  const branchMatch = hodList.find((h) => h.branchKey === empBranchKey);
  return (branchMatch || hodList[0]).id;
}

/**
 * Builds a deterministic Department -> HOD -> Team Leader -> Team Member (+ Direct / Unassigned) tree
 * from active HRMS employees without dropping any non-SUPER_ADMIN employee.
 */
export function buildOrgHierarchyTree<E extends OrgEmployeeInput>(params: {
  employees: E[];
  branchFilter?: string | null;
  isEmployeeOnline?: (emp: E) => boolean;
}): OrgHierarchyTree<E> {
  const { employees, branchFilter, isEmployeeOnline } = params;

  const checkOnline = (emp: E) =>
    isEmployeeOnline ? isEmployeeOnline(emp) : Boolean(emp.isOnline);

  const normalizedFilterBranch =
    branchFilter && branchFilter.toLowerCase() !== "all"
      ? normalizeBranchKey(branchFilter)
      : null;

  // Exclude SUPER_ADMIN and inactive employees unless already filtered
  const activeEmployees = employees.filter(
    (emp) =>
      emp.systemRole !== "SUPER_ADMIN" &&
      (!emp.status || emp.status === "ACTIVE") &&
      (normalizedFilterBranch === null ||
        normalizeBranchKey(emp.branch) === normalizedFilterBranch)
  );

  // Global map of all active employees across departments (to detect cross-department manager pointers)
  const globalById = new Map<string, E>();
  for (const emp of employees) {
    if (!emp.status || emp.status === "ACTIVE") {
      globalById.set(emp.id, emp);
    }
  }

  // Group scoped active employees by canonical department
  const byDept = new Map<string, E[]>();
  for (const emp of activeEmployees) {
    const dept = normalizeDepartmentLabel(emp.department);
    const list = byDept.get(dept);
    if (list) list.push(emp);
    else byDept.set(dept, [emp]);
  }

  const sortedDeptNames = Array.from(byDept.keys()).sort((a, b) => {
    const idxA = DEPARTMENT_DISPLAY_ORDER.indexOf(a);
    const idxB = DEPARTMENT_DISPLAY_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });

  const departments: OrgDepartmentNode<E>[] = [];
  const allHods: OrgHodNode<E>[] = [];

  for (const dept of sortedDeptNames) {
    const deptEmps = byDept.get(dept) || [];
    const deptById = new Map<string, E>(deptEmps.map((e) => [e.id, e]));

    const realHods = deptEmps
      .filter((e) => HEAD_ROLES.has(e.systemRole))
      .sort((a, b) => {
        const bCmp = normalizeBranchKey(a.branch).localeCompare(normalizeBranchKey(b.branch));
        if (bCmp !== 0) return bCmp;
        return getFullName(a).localeCompare(getFullName(b));
      });

    const deptBms = deptEmps
      .filter((e) => e.systemRole === "BRANCH_MANAGER")
      .sort((a, b) => getFullName(a).localeCompare(getFullName(b)));

    const deptTls = deptEmps
      .filter((e) => e.systemRole === "TEAM_LEADER")
      .sort((a, b) => getFullName(a).localeCompare(getFullName(b)));

    const deptTms = deptEmps
      .filter(
        (e) =>
          !HEAD_ROLES.has(e.systemRole) &&
          e.systemRole !== "BRANCH_MANAGER" &&
          e.systemRole !== "TEAM_LEADER"
      )
      .sort((a, b) => getFullName(a).localeCompare(getFullName(b)));

    // Build effective Level-1 HOD buckets (real HODs, or 1 synthetic dept lead node if none)
    interface HodBucket {
      id: string;
      isSyntheticDeptNode: boolean;
      employee: E | null;
      name: string;
      designation: string;
      branch: string;
      branchKey: CanonicalBranchKey;
      systemRole: string;
      bms: OrgBmNode<E>[];
      tls: OrgTlNode<E>[];
      directMembers: OrgTmNode<E>[];
      unassignedMembers: OrgTmNode<E>[];
    }

    const hodBuckets: HodBucket[] = [];
    if (realHods.length > 0) {
      for (const hodEmp of realHods) {
        const branchKey = normalizeBranchKey(hodEmp.branch);
        hodBuckets.push({
          id: hodEmp.id,
          isSyntheticDeptNode: false,
          employee: hodEmp,
          name: getFullName(hodEmp),
          designation:
            hodEmp.designation ||
            (hodEmp.systemRole === "HR_ADMIN"
              ? "HR Department Head"
              : hodEmp.systemRole === "ADMIN"
                ? "Department Admin"
                : `Head of ${dept}`),
          branch: hodEmp.branch || formatBranchDisplay(branchKey),
          branchKey,
          systemRole: hodEmp.systemRole,
          bms: [],
          tls: [],
          directMembers: [],
          unassignedMembers: [],
        });
      }
    } else {
      // Pick predominant branch within this department slice
      const branchCounts = new Map<CanonicalBranchKey, number>();
      for (const emp of deptEmps) {
        const bk = normalizeBranchKey(emp.branch);
        branchCounts.set(bk, (branchCounts.get(bk) || 0) + 1);
      }
      let primaryBranchKey: CanonicalBranchKey = "ahmedabad";
      let maxCount = -1;
      for (const [bk, cnt] of branchCounts.entries()) {
        if (cnt > maxCount) {
          maxCount = cnt;
          primaryBranchKey = bk;
        }
      }
      const primaryBranchLabel =
        normalizedFilterBranch !== null
          ? formatBranchDisplay(normalizedFilterBranch)
          : formatBranchDisplay(primaryBranchKey);
      const effectiveBranchKey = normalizedFilterBranch ?? primaryBranchKey;

      hodBuckets.push({
        id: `dept-fallback-${slugifyDepartment(dept)}`,
        isSyntheticDeptNode: true,
        employee: null,
        name: `${dept} Department`,
        designation: "Department Lead (Pending HOD Assignment)",
        branch: primaryBranchLabel,
        branchKey: effectiveBranchKey,
        systemRole: "HOD",
        bms: [],
        tls: [],
        directMembers: [],
        unassignedMembers: [],
      });
    }

    const hodBucketMap = new Map<string, HodBucket>(hodBuckets.map((h) => [h.id, h]));

    // Level 1.5: Attach each BRANCH_MANAGER under their same-dept HOD
    const bmNodeMap = new Map<string, OrgBmNode<E>>();
    for (const bmEmp of deptBms) {
      const bmBranchKey = normalizeBranchKey(bmEmp.branch);
      const explicitHod =
        (bmEmp.reportingManagerId && hodBucketMap.get(bmEmp.reportingManagerId)) ||
        (bmEmp.teamLeaderId && hodBucketMap.get(bmEmp.teamLeaderId)) ||
        (bmEmp.branchManagerId && hodBucketMap.get(bmEmp.branchManagerId)) ||
        null;
      const targetHodId = explicitHod ? explicitHod.id : pickBestHod(hodBuckets, bmBranchKey);

      const bmNode: OrgBmNode<E> = {
        employee: bmEmp,
        department: dept,
        branchKey: bmBranchKey,
        hodId: targetHodId,
        teamLeaders: [],
        directMembers: [],
        subordinateIds: [],
        subtreeIds: [bmEmp.id],
        subordinateCount: 0,
        totalStaffCount: 1,
        onlineCount: checkOnline(bmEmp) ? 1 : 0,
      };
      bmNodeMap.set(bmEmp.id, bmNode);
      hodBucketMap.get(targetHodId)?.bms.push(bmNode);
    }

    // Level 2: Attach each TEAM_LEADER to a Branch Manager if assigned, otherwise to same-dept HOD
    const tlNodeMap = new Map<string, OrgTlNode<E>>();
    for (const tlEmp of deptTls) {
      const tlBranchKey = normalizeBranchKey(tlEmp.branch);

      const explicitBm =
        (tlEmp.branchManagerId && bmNodeMap.get(tlEmp.branchManagerId)) ||
        (tlEmp.reportingManagerId && bmNodeMap.get(tlEmp.reportingManagerId)) ||
        (tlEmp.teamLeaderId && bmNodeMap.get(tlEmp.teamLeaderId)) ||
        null;

      const explicitHod =
        (tlEmp.teamLeaderId && hodBucketMap.get(tlEmp.teamLeaderId)) ||
        (tlEmp.reportingManagerId && hodBucketMap.get(tlEmp.reportingManagerId)) ||
        (tlEmp.branchManagerId && hodBucketMap.get(tlEmp.branchManagerId)) ||
        null;

      const targetHodId = explicitBm
        ? explicitBm.hodId
        : explicitHod
          ? explicitHod.id
          : pickBestHod(hodBuckets, tlBranchKey);

      const tlNode: OrgTlNode<E> = {
        employee: tlEmp,
        department: dept,
        branchKey: tlBranchKey,
        hodId: targetHodId,
        teamMembers: [],
        subordinateIds: [],
        subtreeIds: [tlEmp.id],
        subordinateCount: 0,
        totalStaffCount: 1,
        onlineCount: checkOnline(tlEmp) ? 1 : 0,
      };

      tlNodeMap.set(tlEmp.id, tlNode);
      if (explicitBm) {
        explicitBm.teamLeaders.push(tlNode);
      } else {
        hodBucketMap.get(targetHodId)?.tls.push(tlNode);
      }
    }

    // Level 3: Attach each TEAM_MEMBER under their TL, directly under BM, directly under HOD, or Unassigned
    for (const tmEmp of deptTms) {
      const tmBranchKey = normalizeBranchKey(tmEmp.branch);
      const tmOnline = checkOnline(tmEmp);

      // Priority 1: Explicit TL in the same department
      const linkedTl =
        (tmEmp.teamLeaderId && tlNodeMap.get(tmEmp.teamLeaderId)) ||
        (tmEmp.reportingManagerId && tlNodeMap.get(tmEmp.reportingManagerId)) ||
        null;

      if (linkedTl) {
        linkedTl.teamMembers.push({
          employee: tmEmp,
          department: dept,
          branchKey: tmBranchKey,
          linkType: "TL_REPORT",
          isOnline: tmOnline,
        });
        continue;
      }

      // Priority 2: Direct report to a Branch Manager in the same department
      const linkedBm =
        (tmEmp.branchManagerId && bmNodeMap.get(tmEmp.branchManagerId)) ||
        (tmEmp.teamLeaderId && bmNodeMap.get(tmEmp.teamLeaderId)) ||
        (tmEmp.reportingManagerId && bmNodeMap.get(tmEmp.reportingManagerId)) ||
        null;

      if (linkedBm) {
        linkedBm.directMembers.push({
          employee: tmEmp,
          department: dept,
          branchKey: tmBranchKey,
          linkType: "HOD_DIRECT",
          isOnline: tmOnline,
        });
        continue;
      }

      // Priority 3: Direct report to an active Level-1 HOD in the same department
      const linkedHod =
        (tmEmp.teamLeaderId && hodBucketMap.get(tmEmp.teamLeaderId)) ||
        (tmEmp.reportingManagerId && hodBucketMap.get(tmEmp.reportingManagerId)) ||
        null;

      if (linkedHod) {
        linkedHod.directMembers.push({
          employee: tmEmp,
          department: dept,
          branchKey: tmBranchKey,
          linkType: "HOD_DIRECT",
          isOnline: tmOnline,
        });
        continue;
      }

      const fallbackHodId = pickBestHod(hodBuckets, tmBranchKey);
      const fallbackHod = hodBucketMap.get(fallbackHodId)!;

      const sameDeptMgr =
        (tmEmp.reportingManagerId && deptById.get(tmEmp.reportingManagerId)) ||
        (tmEmp.teamLeaderId && deptById.get(tmEmp.teamLeaderId));
      if (sameDeptMgr && HEAD_ROLES.has(sameDeptMgr.systemRole)) {
        fallbackHod.directMembers.push({
          employee: tmEmp,
          department: dept,
          branchKey: tmBranchKey,
          linkType: "HOD_DIRECT",
          isOnline: tmOnline,
        });
      } else {
        void globalById;
        fallbackHod.unassignedMembers.push({
          employee: tmEmp,
          department: dept,
          branchKey: tmBranchKey,
          linkType: "UNASSIGNED",
          isOnline: tmOnline,
        });
      }
    }

    // Recompute recursive TL, BM, and HOD counts
    const deptSubtreeSet = new Set<string>();
    const finalizedHods: OrgHodNode<E>[] = [];

    for (const bucket of hodBuckets) {
      const hodSubordinateSet = new Set<string>();
      const hodSubtreeSet = new Set<string>();
      if (!bucket.isSyntheticDeptNode && bucket.employee) {
        hodSubtreeSet.add(bucket.employee.id);
      }

      const finalizeTl = (tlNode: OrgTlNode<E>) => {
        const tlSubIds = Array.from(new Set(tlNode.teamMembers.map((m) => m.employee.id)));
        const tlTreeIds = Array.from(new Set([tlNode.employee.id, ...tlSubIds]));
        tlNode.subordinateIds = tlSubIds;
        tlNode.subtreeIds = tlTreeIds;
        tlNode.subordinateCount = tlSubIds.length;
        tlNode.totalStaffCount = tlTreeIds.length;
        tlNode.onlineCount =
          (checkOnline(tlNode.employee) ? 1 : 0) +
          tlNode.teamMembers.filter((m) => m.isOnline).length;
        return tlTreeIds;
      };

      for (const bmNode of bucket.bms) {
        const bmSubordinateSet = new Set<string>();
        const bmSubtreeSet = new Set<string>([bmNode.employee.id]);
        for (const tlNode of bmNode.teamLeaders) {
          const tlTreeIds = finalizeTl(tlNode);
          for (const id of tlTreeIds) {
            bmSubordinateSet.add(id);
            bmSubtreeSet.add(id);
          }
        }
        for (const m of bmNode.directMembers) {
          bmSubordinateSet.add(m.employee.id);
          bmSubtreeSet.add(m.employee.id);
        }
        const empLookupLocal = new Map<string, E>(deptEmps.map((e) => [e.id, e]));
        let bmOnline = 0;
        for (const id of bmSubtreeSet) {
          const e = empLookupLocal.get(id);
          if (e && checkOnline(e)) bmOnline += 1;
          hodSubordinateSet.add(id);
          hodSubtreeSet.add(id);
        }
        bmNode.subordinateIds = Array.from(bmSubordinateSet);
        bmNode.subtreeIds = Array.from(bmSubtreeSet);
        bmNode.subordinateCount = bmSubordinateSet.size;
        bmNode.totalStaffCount = bmSubtreeSet.size;
        bmNode.onlineCount = bmOnline;
      }

      for (const tlNode of bucket.tls) {
        const tlTreeIds = finalizeTl(tlNode);
        for (const id of tlTreeIds) {
          hodSubordinateSet.add(id);
          hodSubtreeSet.add(id);
        }
      }

      for (const m of bucket.directMembers) {
        hodSubordinateSet.add(m.employee.id);
        hodSubtreeSet.add(m.employee.id);
      }
      for (const m of bucket.unassignedMembers) {
        hodSubordinateSet.add(m.employee.id);
        hodSubtreeSet.add(m.employee.id);
      }

      const empLookup = new Map<string, E>(deptEmps.map((e) => [e.id, e]));
      let hodOnline = 0;
      for (const id of hodSubtreeSet) {
        const e = empLookup.get(id);
        if (e && checkOnline(e)) hodOnline += 1;
        deptSubtreeSet.add(id);
      }

      const hodNode: OrgHodNode<E> = {
        id: bucket.id,
        isSyntheticDeptNode: bucket.isSyntheticDeptNode,
        employee: bucket.employee,
        name: bucket.name,
        designation: bucket.designation,
        department: dept,
        branch: bucket.branch,
        branchKey: bucket.branchKey,
        systemRole: bucket.systemRole,
        branchManagers: bucket.bms,
        teamLeaders: bucket.tls,
        directMembers: bucket.directMembers,
        unassignedMembers: bucket.unassignedMembers,
        subordinateIds: Array.from(hodSubordinateSet),
        subtreeIds: Array.from(hodSubtreeSet),
        subordinateCount: hodSubordinateSet.size,
        totalStaffCount: hodSubtreeSet.size,
        onlineCount: hodOnline,
      };

      finalizedHods.push(hodNode);
      allHods.push(hodNode);
    }

    const deptEmpMap = new Map<string, E>(deptEmps.map((e) => [e.id, e]));
    let deptOnline = 0;
    for (const id of deptSubtreeSet) {
      const e = deptEmpMap.get(id);
      if (e && checkOnline(e)) deptOnline += 1;
    }

    departments.push({
      department: dept,
      slug: slugifyDepartment(dept),
      hods: finalizedHods,
      subtreeIds: Array.from(deptSubtreeSet),
      totalStaffCount: deptSubtreeSet.size,
      onlineCount: deptOnline,
    });
  }

  return {
    departments,
    hods: allHods,
    totalActiveEmployees: activeEmployees.length,
    totalOnlineEmployees: activeEmployees.filter(checkOnline).length,
  };
}
