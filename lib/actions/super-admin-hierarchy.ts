"use server";

import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import {
  buildExecutiveScopeFilters,
  hasDashboardAccess,
  resolveExecutiveScopeEmployeeIds,
} from "@/lib/auth/permissions";
import {
  Role,
  SystemRole,
  PaymentVerificationStatus,
  TrackerStatus,
} from "@prisma/client";
import { resolveDateFilter } from "./super-admin";
import {
  computeEmployeePeriodTarget,
  getEffectiveDealWhere,
  getEffectivePaymentWhere,
  getIstBoundsForRange,
  getDealEffectiveDate,
  normalizeBranchKey,
} from "@/lib/dashboard/revenue";
import { buildOrgHierarchyTree } from "@/lib/dashboard/org-hierarchy";

export interface HierarchyNodeMetrics {
  targetAmount: number;
  achievedAmount: number;
  attainmentRate: number;
  shortfallAmount: number;
  verifiedReceived: number;
  pendingAmount: number;
  dealsBookedCount: number;
  quotationsCount: number;
  unconvertedPaymentsCount: number;
  // 1-on-1 Review attendance & activity context
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
  isOnline: boolean;
  activeHoursToday: number;
  recentDeals: Array<{
    id: string;
    dealNumber: string;
    title: string;
    value: number;
    stage: string;
    isPartnerSplit: boolean;
    date: string;
  }>;
  recentPayments: Array<{
    id: string;
    receiptNumber: string;
    amount: number;
    status: string;
    date: string;
  }>;
}

export interface HierarchyTMNode {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  designation: string;
  branch: string;
  systemRole: string;
  tlId: string;
  metrics: HierarchyNodeMetrics;
}

export interface HierarchyTLNode {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  designation: string;
  branch: string;
  systemRole: string;
  metrics: HierarchyNodeMetrics;
  teamMembers: HierarchyTMNode[];
}

export interface HierarchyBranchNode {
  id: string;
  name: string;
  code: string;
  metrics: HierarchyNodeMetrics;
  teamLeaders: HierarchyTLNode[];
}

export interface HierarchyHODNode {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  designation: string;
  systemRole: string;
  metrics: HierarchyNodeMetrics;
  branches: HierarchyBranchNode[];
}

export interface SuperAdminHierarchyDepartmentTree {
  department: string;
  slug: string;
  totalStaffCount: number;
  onlineCount: number;
  hods: Array<{
    id: string;
    isSyntheticDeptNode: boolean;
    name: string;
    designation: string;
    department: string;
    branch: string;
    systemRole: string;
    subordinateCount: number;
    totalStaffCount: number;
    onlineCount: number;
    bookedRevenue: number;
    targetAmount: number;
    attainmentRate: number;
    teamLeaders: Array<{
      id: string;
      name: string;
      designation: string;
      department: string;
      branch: string;
      subordinateCount: number;
      totalStaffCount: number;
      onlineCount: number;
      bookedRevenue: number;
      targetAmount: number;
      attainmentRate: number;
      teamMembers: Array<{
        id: string;
        name: string;
        designation: string;
        department: string;
        branch: string;
        isOnline: boolean;
        bookedRevenue: number;
        targetAmount: number;
        attainmentRate: number;
      }>;
    }>;
    directMembers: Array<{
      id: string;
      name: string;
      designation: string;
      department: string;
      branch: string;
      isOnline: boolean;
      bookedRevenue: number;
      targetAmount: number;
      attainmentRate: number;
    }>;
    unassignedMembers: Array<{
      id: string;
      name: string;
      designation: string;
      department: string;
      branch: string;
      isOnline: boolean;
      bookedRevenue: number;
      targetAmount: number;
      attainmentRate: number;
    }>;
  }>;
}

export interface SuperAdminHierarchyData {
  filter: {
    range: string;
    startDate: string;
    endDate: string;
    label: string;
    branch?: string;
  };
  hod: HierarchyHODNode;
  departments?: SuperAdminHierarchyDepartmentTree[];
  summary: {
    totalEmployees: number;
    totalBranches: number;
    totalTLs: number;
    totalTMs: number;
    totalRevenueTarget: number;
    totalAchievedRevenue: number;
    overallAttainment: number;
    activeTodayCount: number;
    departmentsCount?: number;
  };
}

/**
 * Calculates empty default metrics
 */
function createDefaultMetrics(): HierarchyNodeMetrics {
  return {
    targetAmount: 0,
    achievedAmount: 0,
    attainmentRate: 0,
    shortfallAmount: 0,
    verifiedReceived: 0,
    pendingAmount: 0,
    dealsBookedCount: 0,
    quotationsCount: 0,
    unconvertedPaymentsCount: 0,
    attendanceStatus: "CLOCKED_OUT",
    isOnline: false,
    activeHoursToday: 0,
    recentDeals: [],
    recentPayments: [],
  };
}

/**
 * Aggregates a child metric object into a parent metric object
 */
function aggregateMetrics(parent: HierarchyNodeMetrics, child: HierarchyNodeMetrics) {
  parent.targetAmount += child.targetAmount;
  parent.achievedAmount += child.achievedAmount;
  parent.verifiedReceived += child.verifiedReceived;
  parent.pendingAmount += child.pendingAmount;
  parent.dealsBookedCount += child.dealsBookedCount;
  parent.quotationsCount += child.quotationsCount;
  parent.unconvertedPaymentsCount += child.unconvertedPaymentsCount;

  // Recalculate attainment & shortfall
  parent.attainmentRate =
    parent.targetAmount > 0
      ? Math.min(999, Math.round((parent.achievedAmount / parent.targetAmount) * 100))
      : parent.achievedAmount > 0
      ? 100
      : 0;
  parent.shortfallAmount = Math.max(0, parent.targetAmount - parent.achievedAmount);

  // Merge recent deals/payments without duplicates
  const existingDealIds = new Set(parent.recentDeals.map((d) => d.id));
  for (const deal of child.recentDeals) {
    if (!existingDealIds.has(deal.id) && parent.recentDeals.length < 5) {
      parent.recentDeals.push(deal);
      existingDealIds.add(deal.id);
    }
  }

  const existingPaymentIds = new Set(parent.recentPayments.map((p) => p.id));
  for (const pay of child.recentPayments) {
    if (!existingPaymentIds.has(pay.id) && parent.recentPayments.length < 5) {
      parent.recentPayments.push(pay);
      existingPaymentIds.add(pay.id);
    }
  }
}

/**
 * Fetches the 4-tier Sales Hierarchy tree strictly for SUPER_ADMIN
 */
export async function getSuperAdminHierarchyData(params?: {
  range?: string;
  from?: string;
  to?: string;
  branch?: string;
}): Promise<SuperAdminHierarchyData> {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    throw new Error("Unauthorized: Authentication required.");
  }

  const access = await hasDashboardAccess(currentUser, "super_admin_command");
  if (!access.allowed) {
    throw new Error("Forbidden: Executive Command dashboard access required.");
  }

  const scope = buildExecutiveScopeFilters(
    await resolveExecutiveScopeEmployeeIds(currentUser, access.dataScope)
  );

  const bounds = await resolveDateFilter(
    params?.range || "monthly",
    params?.from,
    params?.to
  );
  const { startDate, endDate, label, effectiveRange, monthsInRange } = bounds;

  const todayBounds = getIstBoundsForRange("daily");
  const effectiveDealWhere = getEffectiveDealWhere(bounds);
  const effectivePaymentWhere = getEffectivePaymentWhere(bounds);

  // Parallel Database Queries for maximum speed
  const [
    allActiveEmployees,
    salesTargetsInPeriod,
    dealsInPeriod,
    quotationsInPeriod,
    paymentsInPeriod,
    attendancesToday,
  ] = await Promise.all([
    // 1. All active non-Super-Admin employees across all departments (or scoped subset)
    db.employee.findMany({
      where: scope
        ? {
            AND: [
              {
                status: "ACTIVE",
                systemRole: { not: SystemRole.SUPER_ADMIN },
              },
              scope.employee,
            ],
          }
        : {
            status: "ACTIVE",
            systemRole: { not: SystemRole.SUPER_ADMIN },
          },
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        middleName: true,
        lastName: true,
        workEmail: true,
        avatarUrl: true,
        designation: true,
        department: true,
        branch: true,
        systemRole: true,
        status: true,
        monthlyTarget: true,
        teamLeaderId: true,
        reportingManagerId: true,
        branchManagerId: true,
        isOnline: true,
        lastSeen: true,
      },
      orderBy: [{ systemRole: "asc" }, { firstName: "asc" }],
    }),

    // 1b. Period-aligned monthly SalesTargets
    db.salesTarget.findMany({
      where: scope
        ? {
            AND: [
              { OR: monthsInRange.map((m) => ({ month: m.month, year: m.year })) },
              scope.salesTarget,
            ],
          }
        : {
            OR: monthsInRange.map((m) => ({ month: m.month, year: m.year })),
          },
      select: {
        bdmId: true,
        month: true,
        year: true,
        targetAmount: true,
      },
    }),

    // 2. Deals in period filtered strictly by effective bookingDate in IST
    db.deal.findMany({
      where: scope ? { AND: [effectiveDealWhere, scope.deal] } : effectiveDealWhere,
      select: {
        id: true,
        dealNumber: true,
        title: true,
        value: true,
        stage: true,
        assignedEmployeeId: true,
        partnerBdmId: true,
        amountReceived: true,
        amountPending: true,
        totalValue: true,
        bookingDate: true,
        createdAt: true,
        payments: {
          select: {
            id: true,
            receiptNumber: true,
            amount: true,
            status: true,
            paymentDate: true,
            createdAt: true,
          },
        },
      },
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
    }),

    // 3. Quotations prepared in period
    db.quotation.findMany({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.quotation] }
        : { createdAt: { gte: startDate, lte: endDate } },
      select: {
        id: true,
        preparedById: true,
      },
    }),

    // 4. Payment records in period filtered strictly by paymentDate
    db.paymentRecord.findMany({
      where: scope ? { AND: [effectivePaymentWhere, scope.payment] } : effectivePaymentWhere,
      select: {
        id: true,
        receiptNumber: true,
        amount: true,
        status: true,
        paymentType: true,
        isConvertedToDeal: true,
        recordedById: true,
        dealId: true,
        paymentDate: true,
        createdAt: true,
      },
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    }),

    // 5. Today's attendance records in IST
    db.attendance.findMany({
      where: scope
        ? { AND: [{ date: todayBounds.dateColStart }, scope.attendance] }
        : { date: todayBounds.dateColStart },
      select: {
        employeeId: true,
        currentStatus: true,
        totalActiveHours: true,
      },
    }),
  ]);

  // Map today's attendance by employeeId
  const attendanceMap = new Map<
    string,
    { status: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT"; hours: number }
  >();

  for (const att of attendancesToday) {
    let status: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT" = "CLOCKED_OUT";

    if (att.currentStatus === TrackerStatus.ACTIVE) status = "ACTIVE";
    else if (att.currentStatus === TrackerStatus.MEETING_MODE) status = "MEETING_MODE";
    else if (att.currentStatus === TrackerStatus.IDLE) status = "IDLE";
    else status = "CLOCKED_OUT";

    attendanceMap.set(att.employeeId, {
      status,
      hours: Number(att.totalActiveHours || 0),
    });
  }

  // Pre-calculate per-employee sales metrics (respecting 50%-50% partner split)
  const salesTargetMap = new Map<string, number>();
  for (const t of salesTargetsInPeriod) {
    salesTargetMap.set(`${t.bdmId}:${t.year}:${t.month}`, Number(t.targetAmount));
  }

  const employeeMetricsMap = new Map<string, HierarchyNodeMetrics>();

  // Scoped active Sales employees (for Orbital visualizer compatibility)
  const branchFilterKey =
    params?.branch && params.branch.toLowerCase() !== "all"
      ? normalizeBranchKey(params.branch)
      : null;

  const salesEmployees = allActiveEmployees.filter((emp) => {
    if (
      branchFilterKey !== null &&
      normalizeBranchKey(emp.branch) !== branchFilterKey
    ) {
      return false;
    }
    const dept = (emp.department || "").toLowerCase();
    const desig = (emp.designation || "").toLowerCase();
    return (
      dept.includes("sales") ||
      desig.includes("sales") ||
      desig.includes("bdm") ||
      desig.includes("business development")
    );
  });

  // Initialize metrics for all active employees across departments
  for (const emp of allActiveEmployees) {
    const target = computeEmployeePeriodTarget(
      emp.id,
      emp.monthlyTarget || 0,
      monthsInRange,
      salesTargetMap
    );
    const att = attendanceMap.get(emp.id) || { status: "CLOCKED_OUT", hours: 0 };

    employeeMetricsMap.set(emp.id, {
      targetAmount: target,
      achievedAmount: 0,
      attainmentRate: 0,
      shortfallAmount: target,
      verifiedReceived: 0,
      pendingAmount: 0,
      dealsBookedCount: 0,
      quotationsCount: 0,
      unconvertedPaymentsCount: 0,
      attendanceStatus: att.status,
      isOnline: emp.isOnline,
      activeHoursToday: att.hours,
      recentDeals: [],
      recentPayments: [],
    });
  }

  // Deduplicate deals and attribute to employees (with 50%-50% partner split)
  const seenDealIds = new Set<string>();
  for (const deal of dealsInPeriod) {
    if (seenDealIds.has(deal.id)) continue;
    seenDealIds.add(deal.id);

    const totalVal = Number(deal.totalValue || deal.value || 0);
    const dealDate = getDealEffectiveDate(deal).toISOString();

    // Check if partner split applies
    if (deal.partnerBdmId && deal.partnerBdmId !== deal.assignedEmployeeId) {
      // Split 50% to assigned employee
      if (deal.assignedEmployeeId && employeeMetricsMap.has(deal.assignedEmployeeId)) {
        const m = employeeMetricsMap.get(deal.assignedEmployeeId)!;
        m.achievedAmount += totalVal * 0.5;
        m.dealsBookedCount += 0.5;
        m.pendingAmount += Number(deal.amountPending || 0) * 0.5;
        if (m.recentDeals.length < 5) {
          m.recentDeals.push({
            id: deal.id,
            dealNumber: deal.dealNumber || "DL",
            title: deal.title,
            value: totalVal * 0.5,
            stage: deal.stage,
            isPartnerSplit: true,
            date: dealDate,
          });
        }
      }

      // Split 50% to partner BDM
      if (deal.partnerBdmId && employeeMetricsMap.has(deal.partnerBdmId)) {
        const m = employeeMetricsMap.get(deal.partnerBdmId)!;
        m.achievedAmount += totalVal * 0.5;
        m.dealsBookedCount += 0.5;
        m.pendingAmount += Number(deal.amountPending || 0) * 0.5;
        if (m.recentDeals.length < 5) {
          m.recentDeals.push({
            id: deal.id,
            dealNumber: deal.dealNumber || "DL",
            title: deal.title,
            value: totalVal * 0.5,
            stage: deal.stage,
            isPartnerSplit: true,
            date: dealDate,
          });
        }
      }
    } else {
      // 100% to assigned employee
      if (deal.assignedEmployeeId && employeeMetricsMap.has(deal.assignedEmployeeId)) {
        const m = employeeMetricsMap.get(deal.assignedEmployeeId)!;
        m.achievedAmount += totalVal;
        m.dealsBookedCount += 1;
        m.pendingAmount += Number(deal.amountPending || 0);
        if (m.recentDeals.length < 5) {
          m.recentDeals.push({
            id: deal.id,
            dealNumber: deal.dealNumber || "DL",
            title: deal.title,
            value: totalVal,
            stage: deal.stage,
            isPartnerSplit: false,
            date: dealDate,
          });
        }
      }
    }

    // Process deal payments for verified received amounts (with Deal.amountReceived fallback if 0 PaymentRecords exist)
    const nonRejectedPayments = deal.payments.filter(
      (p) => p.status !== PaymentVerificationStatus.REJECTED
    );
    let dealVerifiedReceived = 0;
    if (nonRejectedPayments.length > 0) {
      for (const p of nonRejectedPayments) {
        if (p.status === PaymentVerificationStatus.VERIFIED) {
          dealVerifiedReceived += Number(p.amount || 0);
        }
      }
    } else {
      dealVerifiedReceived = Number(deal.amountReceived || 0);
    }

    if (dealVerifiedReceived > 0) {
      if (deal.partnerBdmId && deal.partnerBdmId !== deal.assignedEmployeeId) {
        if (deal.assignedEmployeeId && employeeMetricsMap.has(deal.assignedEmployeeId)) {
          employeeMetricsMap.get(deal.assignedEmployeeId)!.verifiedReceived += dealVerifiedReceived * 0.5;
        }
        if (deal.partnerBdmId && employeeMetricsMap.has(deal.partnerBdmId)) {
          employeeMetricsMap.get(deal.partnerBdmId)!.verifiedReceived += dealVerifiedReceived * 0.5;
        }
      } else if (deal.assignedEmployeeId && employeeMetricsMap.has(deal.assignedEmployeeId)) {
        employeeMetricsMap.get(deal.assignedEmployeeId)!.verifiedReceived += dealVerifiedReceived;
      }
    }
  }

  // Attribute quotations count
  for (const q of quotationsInPeriod) {
    if (q.preparedById && employeeMetricsMap.has(q.preparedById)) {
      employeeMetricsMap.get(q.preparedById)!.quotationsCount += 1;
    }
  }

  // Attribute payments
  for (const pay of paymentsInPeriod) {
    if (pay.recordedById && employeeMetricsMap.has(pay.recordedById)) {
      const m = employeeMetricsMap.get(pay.recordedById)!;
      if (!pay.isConvertedToDeal && pay.paymentType === "FIRST_PAYMENT") {
        m.unconvertedPaymentsCount += 1;
      }
      if (m.recentPayments.length < 5) {
        m.recentPayments.push({
          id: pay.id,
          receiptNumber: pay.receiptNumber || "RCP",
          amount: Number(pay.amount || 0),
          status: pay.status,
          date: (pay.paymentDate || pay.createdAt).toISOString(),
        });
      }
    }
  }

  // Re-calculate attainment rate and shortfall for each employee
  for (const [, metrics] of employeeMetricsMap) {
    metrics.attainmentRate =
      metrics.targetAmount > 0
        ? Math.min(999, Math.round((metrics.achievedAmount / metrics.targetAmount) * 100))
        : metrics.achievedAmount > 0
        ? 100
        : 0;
    metrics.shortfallAmount = Math.max(0, metrics.targetAmount - metrics.achievedAmount);
  }

  // ----------------------------------------------------
  // BUILD 4-TIER HIERARCHY TREE
  // ----------------------------------------------------

  // Find Sales HOD (Tier 1)
  const hodEmployee =
    salesEmployees.find((e) => e.systemRole === SystemRole.HOD) ||
    salesEmployees.find((e) => e.systemRole === SystemRole.ADMIN) ||
    salesEmployees.find((e) => e.systemRole === SystemRole.SUPER_ADMIN) ||
    salesEmployees[0] || {
      id: "sales-hod-default",
      employeeId: "EMP-HOD",
      firstName: "Head",
      middleName: null,
      lastName: "of Sales",
      workEmail: "sales.hod@bharatedge.com",
      avatarUrl: null,
      designation: "Head of Sales & Enterprise Director",
      department: "Sales",
      branch: "Headquarters - Ahmedabad",
      systemRole: SystemRole.HOD,
      monthlyTarget: 500000,
      teamLeaderId: null,
      isOnline: true,
      lastSeen: new Date(),
    };

  // Group other employees by branch
  // Available branches: Group dynamically, defaulting to "Headquarters - Ahmedabad"
  const branchMap = new Map<string, typeof salesEmployees>();

  for (const emp of salesEmployees) {
    // Skip HOD on lower tiers if they are the apex
    if (emp.id === hodEmployee.id) continue;

    const branchName = emp.branch?.trim() || "Headquarters - Ahmedabad";
    if (!branchMap.has(branchName)) {
      branchMap.set(branchName, []);
    }
    branchMap.get(branchName)!.push(emp);
  }

  // Ensure at least "Headquarters - Ahmedabad" branch exists
  if (branchMap.size === 0) {
    branchMap.set("Headquarters - Ahmedabad", []);
  }

  const branchNodes: HierarchyBranchNode[] = [];

  let totalBranches = 0;
  let totalTLs = 0;
  let totalTMs = 0;
  let activeTodayCount = 0;

  for (const [branchName, branchEmps] of branchMap.entries()) {
    totalBranches++;
    const branchCode = branchName
      .replace(/Headquarters\s*-\s*/i, "")
      .replace(/Branch/i, "")
      .trim()
      .substring(0, 3)
      .toUpperCase();

    const branchMetrics = createDefaultMetrics();

    // Group branch employees into TLs and TMs
    const tlEmps = branchEmps.filter((e) => e.systemRole === SystemRole.TEAM_LEADER);
    const otherEmps = branchEmps.filter((e) => e.systemRole !== SystemRole.TEAM_LEADER);

    // Build TL nodes
    const tlNodes: HierarchyTLNode[] = [];

    // Map of TMs assigned to TLs
    const assignedTmIds = new Set<string>();

    for (const tl of tlEmps) {
      totalTLs++;
      const tlMetrics = { ...(employeeMetricsMap.get(tl.id) || createDefaultMetrics()) };

      // Find TMs reporting to this TL
      const tmEmps = otherEmps.filter((e) => e.teamLeaderId === tl.id);
      const tmNodes: HierarchyTMNode[] = [];

      for (const tm of tmEmps) {
        totalTMs++;
        assignedTmIds.add(tm.id);
        const tmMetrics = employeeMetricsMap.get(tm.id) || createDefaultMetrics();
        if (tmMetrics.attendanceStatus === "ACTIVE" || tmMetrics.attendanceStatus === "MEETING_MODE") {
          activeTodayCount++;
        }

        tmNodes.push({
          id: tm.id,
          employeeId: tm.employeeId,
          name: `${tm.firstName} ${tm.lastName}`.trim(),
          email: tm.workEmail,
          avatarUrl: tm.avatarUrl,
          designation: tm.designation || "Business Development Manager",
          branch: branchName,
          systemRole: tm.systemRole,
          tlId: tl.id,
          metrics: tmMetrics,
        });

        // Aggregate TM into TL
        aggregateMetrics(tlMetrics, tmMetrics);
      }

      if (tlMetrics.attendanceStatus === "ACTIVE" || tlMetrics.attendanceStatus === "MEETING_MODE") {
        activeTodayCount++;
      }

      tlNodes.push({
        id: tl.id,
        employeeId: tl.employeeId,
        name: `${tl.firstName} ${tl.lastName}`.trim(),
        email: tl.workEmail,
        avatarUrl: tl.avatarUrl,
        designation: tl.designation || "Sales Team Leader",
        branch: branchName,
        systemRole: tl.systemRole,
        metrics: tlMetrics,
        teamMembers: tmNodes,
      });

      // Aggregate TL into Branch
      aggregateMetrics(branchMetrics, tlMetrics);
    }

    // Handle Unassigned TMs (Edge Case Handling: gracefully group under fallback TL)
    const unassignedTms = otherEmps.filter((e) => !assignedTmIds.has(e.id));
    if (unassignedTms.length > 0) {
      totalTLs++;
      const fallbackTlMetrics = createDefaultMetrics();
      const fallbackTmNodes: HierarchyTMNode[] = [];

      for (const tm of unassignedTms) {
        totalTMs++;
        const tmMetrics = employeeMetricsMap.get(tm.id) || createDefaultMetrics();
        if (tmMetrics.attendanceStatus === "ACTIVE" || tmMetrics.attendanceStatus === "MEETING_MODE") {
          activeTodayCount++;
        }

        fallbackTmNodes.push({
          id: tm.id,
          employeeId: tm.employeeId,
          name: `${tm.firstName} ${tm.lastName}`.trim(),
          email: tm.workEmail,
          avatarUrl: tm.avatarUrl,
          designation: tm.designation || "Business Development Manager",
          branch: branchName,
          systemRole: tm.systemRole,
          tlId: `unassigned-tl-${branchCode}`,
          metrics: tmMetrics,
        });

        aggregateMetrics(fallbackTlMetrics, tmMetrics);
      }

      tlNodes.push({
        id: `unassigned-tl-${branchCode}`,
        employeeId: `TL-${branchCode}-POOL`,
        name: `${branchCode} Direct / Pool`,
        email: `direct.${branchCode.toLowerCase()}@bharatedge.com`,
        avatarUrl: null,
        designation: "Direct Sales Pool",
        branch: branchName,
        systemRole: SystemRole.TEAM_LEADER,
        metrics: fallbackTlMetrics,
        teamMembers: fallbackTmNodes,
      });

      aggregateMetrics(branchMetrics, fallbackTlMetrics);
    }

    branchNodes.push({
      id: `branch-${branchCode.toLowerCase()}`,
      name: branchName,
      code: branchCode,
      metrics: branchMetrics,
      teamLeaders: tlNodes,
    });
  }

  // Aggregate HOD (Tier 1) from all Branches
  const hodMetrics = { ...(employeeMetricsMap.get(hodEmployee.id) || createDefaultMetrics()) };
  for (const b of branchNodes) {
    aggregateMetrics(hodMetrics, b.metrics);
  }

  if (hodMetrics.attendanceStatus === "ACTIVE" || hodMetrics.attendanceStatus === "MEETING_MODE") {
    activeTodayCount++;
  }

  const hodNode: HierarchyHODNode = {
    id: hodEmployee.id,
    employeeId: hodEmployee.employeeId,
    name: `${hodEmployee.firstName} ${hodEmployee.lastName}`.trim(),
    email: hodEmployee.workEmail,
    avatarUrl: hodEmployee.avatarUrl,
    designation: hodEmployee.designation || "Head of Sales & Enterprise Director",
    systemRole: hodEmployee.systemRole,
    metrics: hodMetrics,
    branches: branchNodes,
  };

  // Multi-department deterministic tree with bottom-up deduplicated roll-ups
  const isHierarchyEmpOnline = (emp: (typeof allActiveEmployees)[number]) => {
    const att = attendanceMap.get(emp.id);
    if (att) {
      return att.status === "ACTIVE" || att.status === "MEETING_MODE" || att.status === "IDLE";
    }
    return Boolean(emp.isOnline);
  };

  const fullOrgTree = buildOrgHierarchyTree({
    employees: allActiveEmployees,
    branchFilter: params?.branch,
    isEmployeeOnline: isHierarchyEmpOnline,
  });

  const sumSubtreeMetrics = (ids: string[]) => {
    let targetAmount = 0;
    let bookedRevenue = 0;
    for (const id of new Set(ids)) {
      const m = employeeMetricsMap.get(id);
      if (m) {
        targetAmount += m.targetAmount;
        bookedRevenue += m.achievedAmount;
      }
    }
    const attainmentRate =
      targetAmount > 0
        ? Math.min(999, Math.round((bookedRevenue / targetAmount) * 100))
        : bookedRevenue > 0
          ? 100
          : 0;
    return {
      targetAmount: Math.round(targetAmount),
      bookedRevenue: Math.round(bookedRevenue),
      attainmentRate,
    };
  };

  const departments: SuperAdminHierarchyDepartmentTree[] =
    fullOrgTree.departments.map((deptNode) => ({
      department: deptNode.department,
      slug: deptNode.slug,
      totalStaffCount: deptNode.totalStaffCount,
      onlineCount: deptNode.onlineCount,
      hods: deptNode.hods.map((h) => {
        const hodRoll = sumSubtreeMetrics(h.subtreeIds);
        return {
          id: h.id,
          isSyntheticDeptNode: h.isSyntheticDeptNode,
          name: h.name,
          designation: h.designation,
          department: h.department,
          branch: h.branch,
          systemRole: h.systemRole,
          subordinateCount: h.subordinateCount,
          totalStaffCount: h.totalStaffCount,
          onlineCount: h.onlineCount,
          bookedRevenue: hodRoll.bookedRevenue,
          targetAmount: hodRoll.targetAmount,
          attainmentRate: hodRoll.attainmentRate,
          teamLeaders: [...(h.branchManagers || []).flatMap((bm) => bm.teamLeaders), ...h.teamLeaders].map((tl) => {
            const tlRoll = sumSubtreeMetrics(tl.subtreeIds);
            return {
              id: tl.employee.id,
              name: `${tl.employee.firstName} ${tl.employee.lastName}`.trim(),
              designation: tl.employee.designation || "Team Leader",
              department: tl.department,
              branch: tl.employee.branch || h.branch,
              subordinateCount: tl.subordinateCount,
              totalStaffCount: tl.totalStaffCount,
              onlineCount: tl.onlineCount,
              bookedRevenue: tlRoll.bookedRevenue,
              targetAmount: tlRoll.targetAmount,
              attainmentRate: tlRoll.attainmentRate,
              teamMembers: tl.teamMembers.map((tm) => {
                const m = employeeMetricsMap.get(tm.employee.id);
                return {
                  id: tm.employee.id,
                  name: `${tm.employee.firstName} ${tm.employee.lastName}`.trim(),
                  designation: tm.employee.designation || "Team Member",
                  department: tm.department,
                  branch: tm.employee.branch || h.branch,
                  isOnline: tm.isOnline,
                  bookedRevenue: Math.round(m?.achievedAmount || 0),
                  targetAmount: Math.round(m?.targetAmount || 0),
                  attainmentRate: m?.attainmentRate || 0,
                };
              }),
            };
          }),
          directMembers: h.directMembers.map((tm) => {
            const m = employeeMetricsMap.get(tm.employee.id);
            return {
              id: tm.employee.id,
              name: `${tm.employee.firstName} ${tm.employee.lastName}`.trim(),
              designation: tm.employee.designation || "Team Member",
              department: tm.department,
              branch: tm.employee.branch || h.branch,
              isOnline: tm.isOnline,
              bookedRevenue: Math.round(m?.achievedAmount || 0),
              targetAmount: Math.round(m?.targetAmount || 0),
              attainmentRate: m?.attainmentRate || 0,
            };
          }),
          unassignedMembers: h.unassignedMembers.map((tm) => {
            const m = employeeMetricsMap.get(tm.employee.id);
            return {
              id: tm.employee.id,
              name: `${tm.employee.firstName} ${tm.employee.lastName}`.trim(),
              designation: tm.employee.designation || "Team Member",
              department: tm.department,
              branch: tm.employee.branch || h.branch,
              isOnline: tm.isOnline,
              bookedRevenue: Math.round(m?.achievedAmount || 0),
              targetAmount: Math.round(m?.targetAmount || 0),
              attainmentRate: m?.attainmentRate || 0,
            };
          }),
        };
      }),
    }));

  return {
    filter: {
      range: effectiveRange,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      label,
      branch: params?.branch || "all",
    },
    hod: hodNode,
    departments,
    summary: {
      totalEmployees: fullOrgTree.totalActiveEmployees,
      totalBranches,
      totalTLs,
      totalTMs,
      totalRevenueTarget: hodMetrics.targetAmount,
      totalAchievedRevenue: hodMetrics.achievedAmount,
      overallAttainment: hodMetrics.attainmentRate,
      activeTodayCount: fullOrgTree.totalOnlineEmployees,
      departmentsCount: departments.length,
    },
  };
}
