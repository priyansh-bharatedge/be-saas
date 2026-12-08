"use server";

import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import {
  buildExecutiveScopeFilters,
  hasDashboardAccess,
  resolveExecutiveScopeEmployeeIds,
} from "@/lib/auth/permissions";
import {
  Role,
  SystemRole,
  PaymentVerificationStatus,
  SalaryEntity,
  TrackerStatus,
  OperationStage,
  EmployeeStatus,
} from "@prisma/client";
import { DEPARTMENTS } from "@/lib/constants/departments";
import {
  addDaysToIstDate,
  computeDailyCollectionsMap,
  computeEmployeePeriodTarget,
  extractDealNumbers,
  getDealEffectiveDateStr,
  getEffectiveDealWhere,
  getEffectiveOperationWhere,
  getEffectivePaymentWhere,
  getIstBoundsForRange,
  parseIstDateStr,
} from "@/lib/dashboard/revenue";
import { calculateNetWorkingDuration } from "@/lib/hrms/attendance-duration";

export interface SuperAdminDashboardParams {
  range?: "daily" | "weekly" | "monthly" | "last_month" | "quarterly" | "yearly" | "custom";
  from?: string;
  to?: string;
}

export interface SuperAdminDashboardData {
  filter: {
    range: string;
    startDate: string;
    endDate: string;
    label: string;
  };
  financials: {
    totalBookedRevenue: number;
    totalReceivedRevenue: number;
    totalPendingReceivables: number;
    bookedGstAmount: number;
    bookedWithoutGst: number;
    receivedGstAmount: number;
    receivedWithoutGst: number;
    totalOutsourceCost: number;
    // Dual With / Without GST fields
    bookedWithGst: number;
    receivedWithGst: number;
    pendingWithGst: number;
    pendingWithoutGst: number;
    totalOutsourceAmount: number;
    verifiedPaymentsCount: number;
    unverifiedPaymentsCount: number;
    unverifiedAmount: number;
    totalDealsCount: number;
    bspl: {
      receivedAmount: number;
      pendingAmount: number;
      count: number;
      percentage: number;
    };
    bsapl: {
      receivedAmount: number;
      pendingAmount: number;
      count: number;
      percentage: number;
    };
    bankWiseBreakdown: Array<{
      bankKey: string;
      bankName: string;
      accountNumber: string;
      count: number;
      receivedAmount: number;
      pendingAmount: number;
      percentage: number;
    }>;
    pendingFromAccounts: {
      pendingPaymentsCount: number;
      pendingPaymentsAmount: number;
      pendingPaymentsList: Array<{
        id: string;
        receiptNumber: string;
        clientName: string;
        amount: number;
        bankType: string;
        paymentDate: string;
        paymentMode: string;
        recordedByName: string;
        dealTitle: string;
      }>;
      pendingDealsCount: number;
      pendingDealsAmount: number;
      pendingDealsList: Array<{
        id: string;
        dealNumber: string;
        title: string;
        companyName: string;
        value: number;
        totalValue: number;
        bookingDate: string;
        assignedEmployeeName: string;
        accountsStatus: string;
      }>;
    };
    accountsTeamSummary: Array<{
      employeeId: string;
      name: string;
      email: string;
      avatarUrl?: string | null;
      verifiedCount: number;
      verifiedAmount: number;
    }>;
    revenueTimeline: Array<{
      date: string;
      label: string;
      booked: number;
      received: number;
    }>;
  };
  salesFunnel: {
    stages: Array<{
      stage: string;
      label: string;
      count: number;
      value?: number;
      conversionRate: number;
    }>;
    topServices: Array<{
      name: string;
      dealCount: number;
      totalRevenue: number;
      avgDealSize: number;
    }>;
    bdmLeaderboard: Array<{
      bdmId: string;
      name: string;
      email: string;
      avatarUrl?: string | null;
      teamLeaderName: string;
      targetAmount: number;
      achievedAmount: number;
      attainmentRate: number;
      dealsWon: number;
      quotationsCount: number;
    }>;
    zeroRevenueToday: Array<{
      bdmId: string;
      name: string;
      email: string;
      avatarUrl?: string | null;
      teamLeaderName: string;
      attendanceStatus: "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
      quotationsTodayCount: number;
      leadsTodayCount: number;
      dealsTodayCount: number;
    }>;
  };
  departmentActivity: {
    departments: Array<{
      name: string;
      headcount: number;
      activeThroughput: number;
      completedTasks: number;
      attendanceRate: number;
    }>;
    userActivityFeed: Array<{
      id: string;
      userName: string;
      userEmail: string;
      userAvatar?: string | null;
      department: string;
      module: "CRM" | "HRMS" | "Support";
      action: string;
      targetId: string;
      targetTitle: string;
      targetLink: string;
      timestamp: string;
    }>;
  };
  operationActivity: {
    selectedWing: string;
    wings: string[];
    summaryCounters: {
      totalActiveCases: number;
      totalPendingCases: number;
      totalTlCount: number;
      totalTmCount: number;
      allWingsActiveCount: number;
      allWingsPendingCount: number;
    };
    stageWiseCounts: Array<{
      stage: string;
      count: number;
      color: string;
    }>;
    ageingBuckets: Array<{
      bucket: string;
      count: number;
      color: string;
    }>;
    pendingCasesByEmployee: Array<{
      id: string;
      name: string;
      designation: string;
      wing: string;
      activeCases: number;
      pendingCases: number;
      avatarUrl?: string | null;
    }>;
    tmAgeingMatrix: Array<{
      tmId: string;
      name: string;
      wing: string;
      bucket0to3: number;
      bucket4to7: number;
      bucket8to15: number;
      bucket15Plus: number;
      totalPending: number;
    }>;
    pendingCasesByTlAndScheme: Array<{
      tlName: string;
      schemeName: string;
      wing: string;
      count: number;
      pendingValue: number;
    }>;
    allOverPendingSchemeWise: Array<{
      schemeName: string;
      wing: string;
      totalCases: number;
      pendingCases: number;
      completedCases: number;
    }>;
    monthlyTrend: Array<{
      monthLabel: string;
      currentYearPending: number;
      previousYearPending: number;
    }>;
    currentMonthBookings: Array<{
      schemeName: string;
      dealsCount: number;
      bookedValue: number;
    }>;
  };
  workforceAttendance: {
    snapshot: {
      totalWorkforce: number;
      currentlyActive: number;
      inMeeting: number;
      onBreak: number;
      idle: number;
      clockedOut: number;
      onLeave: number;
      absentToday: number;
      averageDailyHours: number;
    };
    employeeAttendanceList: Array<{
      id: string;
      employeeId: string;
      name: string;
      email: string;
      avatarUrl?: string | null;
      department: string;
      designation: string;
      date: string;
      clockInTime: string | null;
      clockOutTime: string | null;
      totalActiveHours: number;
      totalIdleHours: number;
      status: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
    }>;
  };
}

/**
 * Parses dynamic date filter range
 */
export async function resolveDateFilter(range?: string, from?: string, to?: string) {
  return getIstBoundsForRange(range, from, to);
}

/**
 * Validates Super Admin authorization
 */
export async function assertSuperAdmin() {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("UNAUTHORIZED");
  }

  const isSuperAdmin = isSuperAdminUser(user);

  if (!isSuperAdmin) {
    throw new Error("FORBIDDEN");
  }

  return user;
}

async function resolveExecutiveDashboardContext() {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("UNAUTHORIZED");
  }

  const access = await hasDashboardAccess(user, "super_admin_command");
  if (!access.allowed) {
    throw new Error("FORBIDDEN");
  }

  const scopedIds = await resolveExecutiveScopeEmployeeIds(user, access.dataScope);
  return {
    user,
    scope: buildExecutiveScopeFilters(scopedIds),
  };
}

export async function assertExecutiveDashboardAccess() {
  const { user } = await resolveExecutiveDashboardContext();
  return user;
}

/**
 * Core Data Engine: Fetches aggregated Super Admin Dashboard data
 */
export async function getSuperAdminDashboardData(
  params?: SuperAdminDashboardParams
): Promise<SuperAdminDashboardData> {
  const { scope } = await resolveExecutiveDashboardContext();

  const bounds = await resolveDateFilter(
    params?.range,
    params?.from,
    params?.to
  );
  const { startDate, endDate, dateColStart, dateColEnd, label, effectiveRange, monthsInRange } = bounds;

  const now = new Date();
  const todayBounds = getIstBoundsForRange("daily", undefined, undefined, now);
  const monthlyBounds = getIstBoundsForRange("monthly", undefined, undefined, now);
  const effectiveDealWhere = getEffectiveDealWhere(bounds);
  const effectivePaymentWhere = getEffectivePaymentWhere(bounds);
  const effectiveOperationWhere = getEffectiveOperationWhere(bounds);

  // Group 1: Core Business Transactions (Deals, Payments, Targets, Staff)
  const [
    allEmployees,
    salesTargets,
    dealsInPeriod,
    allDealsForTimeline,
    paymentsInPeriod,
    quotationsInPeriod,
    operationsInPeriod,
    allOperations,
    currentMonthDeals,
  ] = await Promise.all([
    db.employee.findMany({
      where: scope
        ? { AND: [{ status: EmployeeStatus.ACTIVE }, scope.employee] }
        : { status: EmployeeStatus.ACTIVE },
      include: {
        teamLeader: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
      orderBy: { firstName: "asc" },
    }),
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
    }),
    db.deal.findMany({
      where: scope ? { AND: [effectiveDealWhere, scope.deal] } : effectiveDealWhere,
      include: {
        services: true,
        payments: {
          select: {
            id: true,
            amount: true,
            status: true,
            paymentDate: true,
            createdAt: true,
          },
        },
        assignedEmployee: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, avatarUrl: true },
        },
        partnerBdm: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, avatarUrl: true },
        },
        client: { select: { id: true, name: true } },
        company: { select: { id: true, name: true } },
      },
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
    }),
    db.deal.findMany({
      where: scope ? { AND: [effectiveDealWhere, scope.deal] } : effectiveDealWhere,
      select: {
        id: true,
        totalValue: true,
        value: true,
        createdAt: true,
        bookingDate: true,
      },
    }),
    db.paymentRecord.findMany({
      where: scope ? { AND: [effectivePaymentWhere, scope.payment] } : effectivePaymentWhere,
      include: {
        client: { select: { id: true, name: true } },
        deal: { select: { id: true, dealNumber: true, title: true } },
        recordedBy: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true },
        },
        verifiedBy: {
          select: { id: true, firstName: true, lastName: true, workEmail: true },
        },
      },
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    }),
    db.quotation.findMany({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.quotation] }
        : { createdAt: { gte: startDate, lte: endDate } },
      include: {
        services: true,
        preparedBy: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true },
        },
        client: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.internalOperation.findMany({
      where: scope ? { AND: [effectiveOperationWhere, scope.operation] } : effectiveOperationWhere,
      include: {
        dealService: { select: { serviceName: true } },
        assignedTl: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true },
        },
        assignedTm: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    db.internalOperation.findMany({
      where: scope ? scope.operation : undefined,
      include: {
        deal: {
          select: {
            id: true,
            dealNumber: true,
            title: true,
            value: true,
            totalValue: true,
            bookingDate: true,
            createdAt: true,
            isQualityPassed: true,
          },
        },
        dealService: { select: { serviceName: true, totalPrice: true, withoutGstAmount: true, outsourceCost: true } },
        service: { select: { name: true } },
        assignedTl: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true, avatarUrl: true },
        },
        assignedTm: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true, avatarUrl: true, designation: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.deal.findMany({
      where: scope
        ? { AND: [getEffectiveDealWhere(monthlyBounds), scope.deal] }
        : getEffectiveDealWhere(monthlyBounds),
      include: { services: true },
    }),
  ]);

  // Group 2: Funnel Inflow, Support & Workforce Attendance
  const [
    leadsInPeriod,
    prospectRowsInPeriod,
    ticketsInPeriod,
    auditLogsInPeriod,
    todayAttendance,
    periodAttendance,
    todayLeaves,
    todayDeals,
    todayQuotations,
    todayLeads,
  ] = await Promise.all([
    db.lead.findMany({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.lead] }
        : { createdAt: { gte: startDate, lte: endDate } },
      include: {
        createdBy: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.prospectRow.findMany({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.prospect] }
        : { createdAt: { gte: startDate, lte: endDate } },
      select: { id: true, assignedBdmId: true, createdAt: true },
    }),
    db.ticket.findMany({
      where: scope
        ? {
            AND: [
              {
                OR: [
                  { createdAt: { gte: startDate, lte: endDate } },
                  { updatedAt: { gte: startDate, lte: endDate } },
                ],
              },
              scope.ticket,
            ],
          }
        : {
            OR: [
              { createdAt: { gte: startDate, lte: endDate } },
              { updatedAt: { gte: startDate, lte: endDate } },
            ],
          },
      include: {
        assignedEmployee: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.auditLog.findMany({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.auditLog] }
        : { createdAt: { gte: startDate, lte: endDate } },
      include: {
        auditor: {
          select: { id: true, firstName: true, lastName: true, workEmail: true, department: true },
        },
        ticket: { select: { id: true, ticketNumber: true, subject: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.attendance.findMany({
      where: scope
        ? { AND: [{ date: todayBounds.dateColStart }, scope.attendance] }
        : { date: todayBounds.dateColStart },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            avatarUrl: true,
            department: true,
            designation: true,
            employeeId: true,
            status: true,
          },
        },
        sessions: {
          select: { startTime: true, endTime: true, status: true },
        },
        breaks: {
          select: { breakInAt: true, breakOutAt: true, durationMinutes: true },
        },
      },
    }),
    db.attendance.findMany({
      where: scope
        ? { AND: [{ date: { gte: dateColStart, lte: dateColEnd } }, scope.attendance] }
        : { date: { gte: dateColStart, lte: dateColEnd } },
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            avatarUrl: true,
            department: true,
            designation: true,
            employeeId: true,
          },
        },
        sessions: {
          select: { startTime: true, endTime: true, status: true },
        },
        breaks: {
          select: { breakInAt: true, breakOutAt: true, durationMinutes: true },
        },
      },
      orderBy: { date: "desc" },
      take: 200,
    }),
    db.leaveRequest.findMany({
      where: scope
        ? {
            AND: [
              {
                finalStatus: "APPROVED",
                startDate: { lte: todayBounds.dateColEnd },
                endDate: { gte: todayBounds.dateColStart },
              },
              scope.leave,
            ],
          }
        : {
            finalStatus: "APPROVED",
            startDate: { lte: todayBounds.dateColEnd },
            endDate: { gte: todayBounds.dateColStart },
          },
      select: { employeeId: true },
    }),
    db.deal.findMany({
      where: scope
        ? { AND: [getEffectiveDealWhere(todayBounds), scope.deal] }
        : getEffectiveDealWhere(todayBounds),
      select: {
        id: true,
        totalValue: true,
        value: true,
        assignedEmployeeId: true,
        partnerBdmId: true,
      },
    }),
    db.quotation.findMany({
      where: scope
        ? {
            AND: [
              { createdAt: { gte: todayBounds.startDate, lte: todayBounds.endDate } },
              scope.quotation,
            ],
          }
        : { createdAt: { gte: todayBounds.startDate, lte: todayBounds.endDate } },
      select: { id: true, preparedById: true },
    }),
    db.lead.findMany({
      where: scope
        ? {
            AND: [
              { createdAt: { gte: todayBounds.startDate, lte: todayBounds.endDate } },
              scope.lead,
            ],
          }
        : { createdAt: { gte: todayBounds.startDate, lte: todayBounds.endDate } },
      select: { id: true, createdById: true },
    }),
  ]);

  // =========================================================================
  // 1. FINANCIALS & REVENUE CALCULATIONS (IST + Deduplicated Deals/Collections)
  // =========================================================================
  let totalBookedRevenue = 0;
  let bookedGstAmount = 0;
  let bookedWithoutGst = 0;
  let receivedGstAmount = 0;
  let receivedWithoutGst = 0;
  let totalOutsourceCost = 0;

  const seenPeriodDealIds = new Set<string>();
  const dedupedDealsInPeriod = dealsInPeriod.filter((d) => {
    if (seenPeriodDealIds.has(d.id)) return false;
    seenPeriodDealIds.add(d.id);
    return true;
  });

  for (const deal of dedupedDealsInPeriod) {
    const nums = extractDealNumbers(deal);
    totalBookedRevenue += nums.totalValue;
    bookedGstAmount += nums.gstAmount;
    bookedWithoutGst += nums.subTotal;
    receivedGstAmount += nums.receivedGst;
    receivedWithoutGst += nums.receivedWithoutGst;
    totalOutsourceCost += nums.outsourceCost;
  }

  const verifiedPayments = paymentsInPeriod.filter(
    (p) => p.status === PaymentVerificationStatus.VERIFIED
  );
  const unverifiedPayments = paymentsInPeriod.filter(
    (p) => p.status === PaymentVerificationStatus.UNVERIFIED
  );

  // Deduplicated collections: PaymentRecord rows first, fallback to Deal.amountReceived only when 0 PaymentRecords exist on that Deal
  const allLinkedAndPeriodPayments = [
    ...paymentsInPeriod,
    ...dedupedDealsInPeriod.flatMap((d) =>
      d.payments.map((p) => ({
        id: p.id,
        dealId: d.id,
        amount: p.amount,
        status: p.status,
        paymentDate: p.paymentDate,
        createdAt: p.createdAt,
      }))
    ),
  ];

  const collectionsSummary = computeDailyCollectionsMap(
    allLinkedAndPeriodPayments,
    dedupedDealsInPeriod,
    bounds,
    { verifiedOnly: true }
  );

  const totalReceivedRevenue = collectionsSummary.totalCollected;
  const unverifiedAmount = unverifiedPayments.reduce(
    (acc, p) => acc + Number(p.amount || 0),
    0
  );

  const totalPendingReceivables = Math.max(0, totalBookedRevenue - totalReceivedRevenue);

  const bsplVerified = verifiedPayments.filter((p) => p.bankType === SalaryEntity.BSPL);
  const bsaplVerified = verifiedPayments.filter((p) => p.bankType === SalaryEntity.BSAPL);

  const bsplReceivedSum = bsplVerified.reduce((acc, p) => acc + Number(p.amount || 0), 0);
  const bsaplReceivedSum = bsaplVerified.reduce((acc, p) => acc + Number(p.amount || 0), 0);

  const bsplPendingSum = unverifiedPayments
    .filter((p) => p.bankType === SalaryEntity.BSPL)
    .reduce((acc, p) => acc + Number(p.amount || 0), 0);
  const bsaplPendingSum = unverifiedPayments
    .filter((p) => p.bankType === SalaryEntity.BSAPL)
    .reduce((acc, p) => acc + Number(p.amount || 0), 0);

  const bsplPercentage = totalReceivedRevenue > 0 ? Math.round((bsplReceivedSum / totalReceivedRevenue) * 100) : 0;
  const bsaplPercentage = totalReceivedRevenue > 0 ? Math.round((bsaplReceivedSum / totalReceivedRevenue) * 100) : 0;

  // Timeline Trend Generation in strict IST calendar buckets
  const timelineMap: Record<string, { label: string; booked: number; received: number }> = {};
  const daysDiff = Math.max(
    1,
    Math.round((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
  );
  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  if (daysDiff <= 35) {
    const startParts = parseIstDateStr(bounds.startDateStr);
    const endParts = parseIstDateStr(bounds.endDateStr);
    if (startParts && endParts) {
      let cur = { year: startParts.year, month: startParts.month, day: startParts.day, dateStr: bounds.startDateStr };
      let guard = 0;
      while (cur.dateStr <= bounds.endDateStr && guard < 62) {
        timelineMap[cur.dateStr] = {
          label: `${String(cur.day).padStart(2, "0")} ${MONTH_NAMES[cur.month - 1]}`,
          booked: 0,
          received: 0,
        };
        cur = addDaysToIstDate(cur.year, cur.month, cur.day, 1);
        guard += 1;
      }
    }
  } else {
    for (const m of monthsInRange) {
      const key = `${m.year}-${String(m.month).padStart(2, "0")}`;
      const monthLabel = `${MONTH_NAMES[m.month - 1]} ${String(m.year).slice(-2)}`;
      timelineMap[key] = { label: monthLabel, booked: 0, received: 0 };
    }
  }

  for (const deal of allDealsForTimeline) {
    const dayStr = getDealEffectiveDateStr(deal);
    const key = daysDiff <= 35 ? dayStr : dayStr.slice(0, 7);
    if (timelineMap[key]) {
      timelineMap[key].booked += Number(deal.totalValue || deal.value || 0);
    }
  }

  for (const [dayStr, col] of collectionsSummary.dailyMap.entries()) {
    const key = daysDiff <= 35 ? dayStr : dayStr.slice(0, 7);
    if (timelineMap[key]) {
      timelineMap[key].received += col.amount;
    }
  }

  const revenueTimeline = Object.entries(timelineMap).map(([date, val]) => ({
    date,
    label: val.label,
    booked: Math.round(val.booked),
    received: Math.round(val.received),
  }));

  const bankWiseBreakdown = [
    {
      bankKey: "BSPL",
      bankName: "BSPL",
      accountNumber: "A/C 9412084532",
      count: bsplVerified.length,
      receivedAmount: Math.round(bsplReceivedSum),
      pendingAmount: Math.round(bsplPendingSum),
      percentage: bsplPercentage,
    },
    {
      bankKey: "BSAPL",
      bankName: "BSAPL",
      accountNumber: "A/C 4021008891",
      count: bsaplVerified.length,
      receivedAmount: Math.round(bsaplReceivedSum),
      pendingAmount: Math.round(bsaplPendingSum),
      percentage: bsaplPercentage,
    },
  ];

  const pendingPaymentsList = unverifiedPayments.map((p) => ({
    id: p.id,
    receiptNumber: p.receiptNumber,
    clientName: p.client?.name || "Client Account",
    amount: Number(p.amount || 0),
    bankType: p.bankType,
    paymentDate: (p.paymentDate || p.createdAt).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    paymentMode: p.paymentMode || "BANK_TRANSFER",
    recordedByName: p.recordedBy
      ? `${p.recordedBy.firstName} ${p.recordedBy.lastName}`.trim()
      : "CRM System",
    dealTitle: p.deal?.title || "Direct Payment",
  }));

  const unverifiedDeals = dealsInPeriod.filter((d) => d.accountsStatus !== "ACCOUNTS_VERIFIED");
  const pendingDealsList = unverifiedDeals.map((d) => ({
    id: d.id,
    dealNumber: d.dealNumber || "DL",
    title: d.title,
    companyName: d.companyName || d.client?.name || "Client Account",
    value: Number(d.value || 0),
    totalValue: Number(d.totalValue || d.value || 0),
    bookingDate: (d.bookingDate || d.createdAt).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    assignedEmployeeName: d.assignedEmployee
      ? `${d.assignedEmployee.firstName} ${d.assignedEmployee.lastName}`.trim()
      : "Unassigned",
    accountsStatus: d.accountsStatus || "DRAFT",
  }));

  const pendingFromAccounts = {
    pendingPaymentsCount: pendingPaymentsList.length,
    pendingPaymentsAmount: Math.round(unverifiedAmount),
    pendingPaymentsList,
    pendingDealsCount: pendingDealsList.length,
    pendingDealsAmount: Math.round(
      unverifiedDeals.reduce((acc, d) => acc + Number(d.totalValue || d.value || 0), 0)
    ),
    pendingDealsList,
  };

  const accountsEmployees = allEmployees.filter(
    (e) =>
      (e.department || "").toLowerCase().includes("account") ||
      e.systemRole === "HOD" ||
      e.systemRole === "ADMIN"
  );
  const accountsTeamSummary = accountsEmployees.map((accEmp) => {
    const verifiedByThisEmp = verifiedPayments.filter((p) => p.verifiedById === accEmp.id);
    const verifiedCount = verifiedByThisEmp.length;
    const verifiedAmount = verifiedByThisEmp.reduce((acc, p) => acc + Number(p.amount || 0), 0);
    return {
      employeeId: accEmp.id,
      name: `${accEmp.firstName} ${accEmp.lastName}`.trim(),
      email: accEmp.workEmail,
      avatarUrl: accEmp.avatarUrl,
      verifiedCount,
      verifiedAmount: Math.round(verifiedAmount),
    };
  });

  // =========================================================================
  // 2. SALES FUNNEL, TOP SERVICES & LEADERBOARD
  // =========================================================================
  const leadsCount = leadsInPeriod.length;
  const prospectsCount = prospectRowsInPeriod.length;
  const quotationsCount = quotationsInPeriod.length;
  const quotationsTotalValue = quotationsInPeriod.reduce((acc, q) => {
    const qVal = q.services.reduce((sAcc: number, s: { totalPrice?: unknown }) => sAcc + Number(s.totalPrice || 0), 0);
    return acc + qVal;
  }, 0);
  const paymentsCount = paymentsInPeriod.length;
  const paymentsTotalValue = paymentsInPeriod.reduce(
    (acc, p) => acc + Number(p.amount || 0),
    0
  );
  const dealsCount = dealsInPeriod.length;
  const operationsCount = operationsInPeriod.length;
  const qualityPassedCount = operationsInPeriod.filter(
    (op) => op.stage === OperationStage.QUALITY
  ).length;

  const funnelStages = [
    {
      stage: "LEADS",
      label: "Leads Inflow",
      count: leadsCount,
      conversionRate: leadsCount > 0 ? 100 : 0,
    },
    {
      stage: "PROSPECTS",
      label: "Master Prospects",
      count: prospectsCount,
      conversionRate: leadsCount > 0 ? Math.round((prospectsCount / leadsCount) * 100) : 0,
    },
    {
      stage: "QUOTATIONS",
      label: "Quotations Issued",
      count: quotationsCount,
      value: Math.round(quotationsTotalValue),
      conversionRate: leadsCount > 0 ? Math.round((quotationsCount / leadsCount) * 100) : 0,
    },
    {
      stage: "PAYMENTS",
      label: "Payments Collected",
      count: paymentsCount,
      value: Math.round(paymentsTotalValue),
      conversionRate: leadsCount > 0 ? Math.round((paymentsCount / leadsCount) * 100) : 0,
    },
    {
      stage: "DEALS",
      label: "Booked Deals",
      count: dealsCount,
      value: Math.round(totalBookedRevenue),
      conversionRate: leadsCount > 0 ? Math.round((dealsCount / leadsCount) * 100) : 0,
    },
    {
      stage: "OPERATIONS",
      label: "Operations Executed",
      count: operationsCount,
      conversionRate: leadsCount > 0 ? Math.round((operationsCount / leadsCount) * 100) : 0,
    },
    {
      stage: "QUALITY",
      label: "Quality Audit Passed",
      count: qualityPassedCount,
      conversionRate: leadsCount > 0 ? Math.round((qualityPassedCount / leadsCount) * 100) : 0,
    },
  ];

  const serviceStatsMap: Record<
    string,
    { name: string; dealCount: number; totalRevenue: number }
  > = {};

  for (const deal of dealsInPeriod) {
    for (const service of deal.services) {
      const sName = service.serviceName.trim();
      if (!serviceStatsMap[sName]) {
        serviceStatsMap[sName] = { name: sName, dealCount: 0, totalRevenue: 0 };
      }
      serviceStatsMap[sName].dealCount += 1;
      serviceStatsMap[sName].totalRevenue += Number(service.totalPrice || 0);
    }
  }

  const topServices = Object.values(serviceStatsMap)
    .sort((a, b) => b.totalRevenue - a.totalRevenue)
    .slice(0, 8)
    .map((s) => ({
      name: s.name,
      dealCount: s.dealCount,
      totalRevenue: Math.round(s.totalRevenue),
      avgDealSize: s.dealCount > 0 ? Math.round(s.totalRevenue / s.dealCount) : 0,
    }));

  // BDM Leaderboard with STRICT 50%-50% Partner Split
  const salesStaff = allEmployees.filter((emp) => {
    const dept = (emp.department || "").toLowerCase();
    return (
      dept.includes("sales") ||
      emp.role === Role.CRM ||
      emp.systemRole === SystemRole.TEAM_MEMBER ||
      emp.systemRole === SystemRole.TEAM_LEADER ||
      emp.systemRole === SystemRole.HOD
    );
  });

  const salesTargetMap = new Map<string, number>();
  for (const t of salesTargets) {
    salesTargetMap.set(`${t.bdmId}:${t.year}:${t.month}`, Number(t.targetAmount));
  }

  const bdmLeaderboard = salesStaff.map((bdm) => {
    let achievedAmount = 0;
    let dealsWon = 0;

    for (const deal of dedupedDealsInPeriod) {
      let factor = 0;
      if (deal.partnerBdmId && deal.partnerBdmId !== deal.assignedEmployeeId) {
        if (deal.assignedEmployeeId === bdm.id) factor = 0.5;
        else if (deal.partnerBdmId === bdm.id) factor = 0.5;
      } else {
        if (deal.assignedEmployeeId === bdm.id) factor = 1.0;
      }

      if (factor > 0) {
        achievedAmount += Number(deal.totalValue || deal.value || 0) * factor;
        dealsWon += factor;
      }
    }

    const targetAmount = computeEmployeePeriodTarget(
      bdm.id,
      bdm.monthlyTarget,
      monthsInRange,
      salesTargetMap
    );

    const attainmentRate =
      targetAmount > 0
        ? Math.round((achievedAmount / targetAmount) * 100)
        : achievedAmount > 0
        ? 100
        : 0;

    const quotationsCountForBdm = quotationsInPeriod.filter(
      (q) => q.preparedById === bdm.id
    ).length;

    const fullName = `${bdm.firstName} ${bdm.lastName}`.trim();
    const teamLeaderName = bdm.teamLeader
      ? `${bdm.teamLeader.firstName} ${bdm.teamLeader.lastName}`.trim()
      : "Direct / HOD";

    return {
      bdmId: bdm.id,
      name: fullName,
      email: bdm.workEmail,
      avatarUrl: bdm.avatarUrl,
      teamLeaderName,
      targetAmount: Math.round(targetAmount),
      achievedAmount: Math.round(achievedAmount),
      attainmentRate,
      dealsWon: Math.round(dealsWon * 10) / 10,
      quotationsCount: quotationsCountForBdm,
    };
  }).sort((a, b) => b.achievedAmount - a.achievedAmount);

  // Real-Time Zero-Revenue Today Watchlist
  const approvedLeaveEmployeeIds = new Set(todayLeaves.map((l) => l.employeeId));
  const todayAttendanceMap = new Map<string, TrackerStatus>();
  for (const att of todayAttendance) {
    todayAttendanceMap.set(att.employeeId, att.currentStatus);
  }

  const zeroRevenueToday = salesStaff
    .map((bdm) => {
      let todayRevenue = 0;
      let dealsTodayCount = 0;

      for (const deal of todayDeals) {
        let factor = 0;
        if (deal.partnerBdmId) {
          if (deal.assignedEmployeeId === bdm.id) factor = 0.5;
          else if (deal.partnerBdmId === bdm.id) factor = 0.5;
        } else {
          if (deal.assignedEmployeeId === bdm.id) factor = 1.0;
        }

        if (factor > 0) {
          todayRevenue += Number(deal.totalValue || deal.value || 0) * factor;
          dealsTodayCount += 1;
        }
      }

      let attendanceStatus: "ACTIVE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
      const liveStatus = todayAttendanceMap.get(bdm.id);

      if (approvedLeaveEmployeeIds.has(bdm.id)) {
        attendanceStatus = "ON_LEAVE";
      } else if (liveStatus) {
        attendanceStatus = liveStatus as "ACTIVE" | "IDLE" | "CLOCKED_OUT";
      } else {
        attendanceStatus = "ABSENT";
      }

      const quotationsTodayCount = todayQuotations.filter((q) => q.preparedById === bdm.id).length;
      const leadsTodayCount = todayLeads.filter((l) => l.createdById === bdm.id).length;

      const fullName = `${bdm.firstName} ${bdm.lastName}`.trim();
      const teamLeaderName = bdm.teamLeader
        ? `${bdm.teamLeader.firstName} ${bdm.teamLeader.lastName}`.trim()
        : "Direct / HOD";

      return {
        bdmId: bdm.id,
        name: fullName,
        email: bdm.workEmail,
        avatarUrl: bdm.avatarUrl,
        teamLeaderName,
        attendanceStatus,
        quotationsTodayCount,
        leadsTodayCount,
        dealsTodayCount,
        todayRevenue,
      };
    })
    .filter((bdm) => bdm.todayRevenue === 0)
    .sort((a, b) => {
      const rank: Record<string, number> = {
        ACTIVE: 0,
        MEETING_MODE: 0,
        ON_BREAK: 1,
        IDLE: 2,
        CLOCKED_OUT: 3,
        ABSENT: 4,
        ON_LEAVE: 5,
      };
      return (rank[a.attendanceStatus] ?? 6) - (rank[b.attendanceStatus] ?? 6);
    });

  // =========================================================================
  // 3. DEPARTMENT-WISE & USER-WISE ACTIVITY REPORTS
  // =========================================================================
  const departmentStats = DEPARTMENTS.map((deptName) => {
    const deptEmployees = allEmployees.filter(
      (e) => (e.department || "").trim().toLowerCase() === deptName.toLowerCase()
    );
    const deptEmpIds = new Set(deptEmployees.map((e) => e.id));

    let activeThroughput = 0;
    let completedTasks = 0;

    const lower = deptName.toLowerCase();
    if (lower.includes("sales")) {
      activeThroughput = leadsInPeriod.length + quotationsInPeriod.length;
      completedTasks = dealsInPeriod.length;
    } else if (lower.includes("account")) {
      activeThroughput = unverifiedPayments.length;
      completedTasks = verifiedPayments.length;
    } else if (lower.includes("operation")) {
      activeThroughput = operationsInPeriod.filter((op) => op.stage !== OperationStage.QUALITY).length;
      completedTasks = operationsInPeriod.filter((op) => op.stage === OperationStage.QUALITY).length;
    } else if (lower.includes("quality")) {
      activeThroughput = ticketsInPeriod.filter((t) => t.status !== "RESOLVED" && t.status !== "CLOSED").length;
      completedTasks = auditLogsInPeriod.length;
    } else if (lower.includes("legal")) {
      activeThroughput = dealsInPeriod.filter((d) => d.internalLegalStatus === "PENDING").length;
      completedTasks = dealsInPeriod.filter((d) => d.internalLegalStatus === "EXECUTED").length;
    } else if (lower.includes("hr")) {
      activeThroughput = periodAttendance.length;
      completedTasks = todayLeaves.length;
    } else if (lower.includes("it")) {
      activeThroughput = ticketsInPeriod.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS").length;
      completedTasks = ticketsInPeriod.filter((t) => t.status === "RESOLVED").length;
    } else {
      activeThroughput = deptEmployees.length;
      completedTasks = 0;
    }

    const deptPeriodAtt = periodAttendance.filter((a) => deptEmpIds.has(a.employeeId));
    const attendanceRate =
      deptEmployees.length > 0
        ? Math.min(100, Math.round((deptPeriodAtt.length / (deptEmployees.length * Math.max(1, daysDiff))) * 100))
        : 100;

    return {
      name: deptName,
      headcount: deptEmployees.length,
      activeThroughput,
      completedTasks,
      attendanceRate: Math.max(0, attendanceRate),
    };
  });

  // User Activity Audit Feed
  const activityLogs: SuperAdminDashboardData["departmentActivity"]["userActivityFeed"] = [];

  for (const deal of dealsInPeriod.slice(0, 40)) {
    const creator = deal.assignedEmployee;
    activityLogs.push({
      id: `deal-${deal.id}`,
      userName: creator ? `${creator.firstName} ${creator.lastName}`.trim() : "System Sales",
      userEmail: creator?.workEmail || "sales@bharatedge.com",
      userAvatar: creator?.avatarUrl,
      department: "Sales",
      module: "CRM",
      action: `Created Deal (${deal.dealNumber || deal.title})`,
      targetId: deal.id,
      targetTitle: deal.title || deal.companyName,
      targetLink: `/crm/deals?openDealId=${deal.id}`,
      timestamp: deal.createdAt.toISOString(),
    });
  }

  for (const payment of paymentsInPeriod.slice(0, 30)) {
    const user = payment.verifiedBy || payment.recordedBy;
    const isVerified = payment.status === PaymentVerificationStatus.VERIFIED;
    activityLogs.push({
      id: `pay-${payment.id}`,
      userName: user ? `${user.firstName} ${user.lastName}`.trim() : "Finance Desk",
      userEmail: user?.workEmail || "accounts@bharatedge.com",
      userAvatar: null,
      department: "Account",
      module: "CRM",
      action: isVerified ? `Verified Payment ₹${payment.amount}` : `Recorded Payment ₹${payment.amount}`,
      targetId: payment.id,
      targetTitle: `Receipt #${payment.receiptNumber} (${payment.client?.name || "Client"})`,
      targetLink: `/crm/payments`,
      timestamp: payment.createdAt.toISOString(),
    });
  }

  for (const quote of quotationsInPeriod.slice(0, 25)) {
    const prep = quote.preparedBy;
    activityLogs.push({
      id: `quote-${quote.id}`,
      userName: prep ? `${prep.firstName} ${prep.lastName}`.trim() : "Sales Exec",
      userEmail: prep?.workEmail || "sales@bharatedge.com",
      userAvatar: null,
      department: prep?.department || "Sales",
      module: "CRM",
      action: `Prepared Quotation #${quote.quotationNumber}`,
      targetId: quote.id,
      targetTitle: `Quotation for ${quote.client?.name || "Client"}`,
      targetLink: `/crm/quotations`,
      timestamp: quote.createdAt.toISOString(),
    });
  }

  for (const op of operationsInPeriod.slice(0, 25)) {
    const user = op.assignedTm || op.assignedTl;
    activityLogs.push({
      id: `op-${op.id}`,
      userName: user ? `${user.firstName} ${user.lastName}`.trim() : "Operations Team",
      userEmail: user?.workEmail || "ops@bharatedge.com",
      userAvatar: null,
      department: "Operation",
      module: "CRM",
      action: `Updated Operation Stage: ${op.stage}`,
      targetId: op.id,
      targetTitle: `${op.dealService?.serviceName || "Service Operation"} (${op.stage})`,
      targetLink: `/crm/operations`,
      timestamp: op.updatedAt.toISOString(),
    });
  }

  for (const att of periodAttendance.slice(0, 30)) {
    const emp = att.employee;
    activityLogs.push({
      id: `att-${att.id}`,
      userName: `${emp.firstName} ${emp.lastName}`.trim(),
      userEmail: emp.workEmail,
      userAvatar: emp.avatarUrl,
      department: emp.department,
      module: "HRMS",
      action: `Attendance Logged: ${att.currentStatus} (${att.totalActiveHours.toFixed(1)} hrs)`,
      targetId: att.id,
      targetTitle: `${emp.designation} - ${new Date(att.date).toLocaleDateString("en-IN")}`,
      targetLink: `/hrms/attendance`,
      timestamp: att.updatedAt.toISOString(),
    });
  }

  for (const audit of auditLogsInPeriod.slice(0, 20)) {
    const auditor = audit.auditor;
    activityLogs.push({
      id: `audit-${audit.id}`,
      userName: `${auditor.firstName} ${auditor.lastName}`.trim(),
      userEmail: auditor.workEmail,
      userAvatar: null,
      department: "Quality",
      module: "Support",
      action: `Quality Audit Logged: Score ${audit.qualityScore}/100`,
      targetId: audit.ticketId,
      targetTitle: `Ticket #${audit.ticket.ticketNumber} - ${audit.complianceStatus}`,
      targetLink: `/support/quality`,
      timestamp: audit.createdAt.toISOString(),
    });
  }

  activityLogs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  // =========================================================================
  // 4. ORGANIZATION ATTENDANCE DATA & SNAPSHOT
  // =========================================================================
  const totalWorkforce = allEmployees.length;
  const activeEmpIdSet = new Set(allEmployees.map((e) => e.id));
  let currentlyActive = 0;
  let inMeeting = 0;
  let onBreak = 0;
  let idle = 0;
  let clockedOut = 0;
  const onLeave = todayLeaves.length;
  const seenTodayEmpIds = new Set<string>();
  const nowRef = new Date();
  let todayHoursSum = 0;
  let todayRecordedCount = 0;

  for (const att of todayAttendance) {
    if (!activeEmpIdSet.has(att.employeeId)) continue;
    seenTodayEmpIds.add(att.employeeId);
    todayRecordedCount++;

    if (att.currentStatus === TrackerStatus.ACTIVE) currentlyActive += 1;
    else if (att.currentStatus === TrackerStatus.MEETING_MODE) inMeeting += 1;
    else if (att.currentStatus === TrackerStatus.ON_BREAK) onBreak += 1;
    else if (att.currentStatus === TrackerStatus.IDLE) idle += 1;
    else clockedOut += 1;

    todayHoursSum += calculateNetWorkingDuration({
      clockInTime: att.clockInTime,
      clockOutTime: att.clockOutTime,
      currentStatus: att.currentStatus,
      sessions: att.sessions,
      breaks: att.breaks,
      totalBreakMinutes: att.totalBreakMinutes,
      storedTotalActiveHours: att.totalActiveHours,
      now: nowRef,
    }).netHours;
  }

  const unrecordedTodayCount = Math.max(0, totalWorkforce - seenTodayEmpIds.size);
  clockedOut += unrecordedTodayCount;

  const absentToday = Math.max(0, totalWorkforce - (seenTodayEmpIds.size + onLeave));

  const averageDailyHours =
    todayRecordedCount > 0
      ? Math.round((todayHoursSum / todayRecordedCount) * 10) / 10
      : 0;

  const attendanceSnapshot = {
    totalWorkforce,
    currentlyActive,
    inMeeting,
    onBreak,
    idle,
    clockedOut,
    onLeave,
    absentToday,
    averageDailyHours,
  };

  const employeeAttendanceList = periodAttendance.map((att) => {
    const emp = att.employee;
    const liveHours = calculateNetWorkingDuration({
      clockInTime: att.clockInTime,
      clockOutTime: att.clockOutTime,
      currentStatus: att.currentStatus,
      sessions: att.sessions,
      breaks: att.breaks,
      totalBreakMinutes: att.totalBreakMinutes,
      storedTotalActiveHours: att.totalActiveHours,
      now: nowRef,
    }).netHours;
    return {
      id: att.id,
      employeeId: emp.employeeId || emp.id.slice(0, 8),
      name: `${emp.firstName} ${emp.lastName}`.trim(),
      email: emp.workEmail,
      avatarUrl: emp.avatarUrl,
      department: emp.department,
      designation: emp.designation,
      date: new Date(att.date).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      clockInTime: att.clockInTime
        ? new Date(att.clockInTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
        : null,
      clockOutTime: att.clockOutTime
        ? new Date(att.clockOutTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
        : null,
      totalActiveHours: Math.round(liveHours * 10) / 10,
      totalIdleHours: 0,
      status: att.currentStatus as
        | "ACTIVE"
        | "MEETING_MODE"
        | "ON_BREAK"
        | "IDLE"
        | "CLOCKED_OUT",
    };
  });

  // =========================================================================
  // 5. OPERATION ACTIVITY (View 3 Data Engine)
  // =========================================================================
  const wingsList = ["All Wings", "Funding", "Compliance", "Incorporation", "Certificate", "Digital Marketing"];

  function resolveWing(teamType?: string | null, serviceCategory?: string | null): string {
    const raw = (teamType || serviceCategory || "").toLowerCase();
    if (raw.includes("fund") || raw.includes("subsidy") || raw.includes("loan")) return "Funding";
    if (raw.includes("comp") || raw.includes("tax") || raw.includes("gst") || raw.includes("audit") || raw.includes("legal")) return "Compliance";
    if (raw.includes("incorp") || raw.includes("regis") || raw.includes("pvt") || raw.includes("trademark")) return "Incorporation";
    if (raw.includes("cert") || raw.includes("iso") || raw.includes("fssai") || raw.includes("msme")) return "Certificate";
    if (raw.includes("market") || raw.includes("digital") || raw.includes("seo") || raw.includes("web")) return "Digital Marketing";
    return "Incorporation";
  }

  const activeOperations = allOperations.filter(
    (op) => op.status !== "COMPLETED" && op.status !== "RESOLVED" && op.status !== "CANCELLED"
  );

  const tlSet = new Set<string>();
  const tmSet = new Set<string>();
  allOperations.forEach((op) => {
    if (op.assignedTlId) tlSet.add(op.assignedTlId);
    if (op.assignedTmId) tmSet.add(op.assignedTmId);
  });

  const summaryCounters = {
    totalActiveCases: activeOperations.length,
    totalPendingCases: activeOperations.length,
    totalTlCount: Math.max(tlSet.size, 2),
    totalTmCount: Math.max(tmSet.size, 4),
    allWingsActiveCount: activeOperations.length,
    allWingsPendingCount: activeOperations.length,
  };

  const stageMap: Record<string, number> = {
    "Doc Collection": 0,
    "Drafting": 0,
    "Filing": 0,
    "Govt Processing": 0,
    "Quality Review": 0,
    "Completed": 0,
  };

  for (const op of allOperations) {
    if (op.status === "COMPLETED" || op.status === "RESOLVED") {
      stageMap["Completed"] += 1;
    } else {
      const stage = op.internalStage || "Doc Collection";
      if (stageMap[stage] !== undefined) {
        stageMap[stage] += 1;
      } else {
        stageMap["Doc Collection"] += 1;
      }
    }
  }

  const stageWiseCounts = [
    { stage: "Doc Collection", count: stageMap["Doc Collection"], color: "#3B82F6" },
    { stage: "Drafting", count: stageMap["Drafting"], color: "#8B5CF6" },
    { stage: "Filing", count: stageMap["Filing"], color: "#06B6D4" },
    { stage: "Govt Processing", count: stageMap["Govt Processing"], color: "#F59E0B" },
    { stage: "Quality Review", count: stageMap["Quality Review"], color: "#EC4899" },
    { stage: "Completed", count: stageMap["Completed"], color: "#10B981" },
  ];

  const ageingMap = {
    "0–3 Days": 0,
    "4–7 Days": 0,
    "8–15 Days": 0,
    "15+ Days": 0,
  };

  for (const op of activeOperations) {
    const ageDays = Math.max(
      0,
      Math.floor((now.getTime() - new Date(op.createdAt).getTime()) / (1000 * 60 * 60 * 24))
    );
    if (ageDays <= 3) ageingMap["0–3 Days"] += 1;
    else if (ageDays <= 7) ageingMap["4–7 Days"] += 1;
    else if (ageDays <= 15) ageingMap["8–15 Days"] += 1;
    else ageingMap["15+ Days"] += 1;
  }

  const ageingBuckets = [
    { bucket: "0–3 Days", count: ageingMap["0–3 Days"], color: "#10B981" },
    { bucket: "4–7 Days", count: ageingMap["4–7 Days"], color: "#06B6D4" },
    { bucket: "8–15 Days", count: ageingMap["8–15 Days"], color: "#F59E0B" },
    { bucket: "15+ Days", count: ageingMap["15+ Days"], color: "#EF4444" },
  ];

  const opsEmployees = allEmployees.filter((e) => {
    const dept = (e.department || "").toLowerCase();
    return (
      dept.includes("operation") ||
      dept.includes("legal") ||
      dept.includes("quality") ||
      e.systemRole === "TEAM_MEMBER" ||
      e.systemRole === "TEAM_LEADER"
    );
  });

  const pendingCasesByEmployee = opsEmployees.map((emp) => {
    const assignedOps = allOperations.filter(
      (op) => op.assignedTmId === emp.id || op.assignedTlId === emp.id
    );
    const activeCases = assignedOps.filter(
      (op) => op.status !== "COMPLETED" && op.status !== "RESOLVED"
    ).length;
    return {
      id: emp.id,
      name: `${emp.firstName} ${emp.lastName}`.trim(),
      designation: emp.designation || "Operations Specialist",
      wing: resolveWing(emp.department),
      activeCases: activeCases,
      pendingCases: activeCases,
      avatarUrl: emp.avatarUrl,
    };
  }).sort((a, b) => b.pendingCases - a.pendingCases);

  const tmAgeingMatrix = opsEmployees.slice(0, 8).map((emp) => {
    const assignedOps = activeOperations.filter(
      (op) => op.assignedTmId === emp.id || op.assignedTlId === emp.id
    );
    let b0 = 0, b4 = 0, b8 = 0, b15 = 0;
    for (const op of assignedOps) {
      const ageDays = Math.max(
        0,
        Math.floor((now.getTime() - new Date(op.createdAt).getTime()) / (1000 * 60 * 60 * 24))
      );
      if (ageDays <= 3) b0 += 1;
      else if (ageDays <= 7) b4 += 1;
      else if (ageDays <= 15) b8 += 1;
      else b15 += 1;
    }
    return {
      tmId: emp.id,
      name: `${emp.firstName} ${emp.lastName}`.trim(),
      wing: resolveWing(emp.department),
      bucket0to3: b0,
      bucket4to7: b4,
      bucket8to15: b8,
      bucket15Plus: b15,
      totalPending: assignedOps.length,
    };
  });

  const tlSchemeMap: Record<
    string,
    { tlName: string; schemeName: string; wing: string; count: number; pendingValue: number }
  > = {};
  for (const op of activeOperations) {
    const tlName = op.assignedTl
      ? `${op.assignedTl.firstName} ${op.assignedTl.lastName}`.trim()
      : "Central Operations TL";
    const schemeName = op.serviceName || op.service?.name || "Corporate Compliance";
    const wing = resolveWing(op.teamType);
    const key = `${tlName}-${schemeName}`;
    if (!tlSchemeMap[key]) {
      tlSchemeMap[key] = {
        tlName,
        schemeName,
        wing,
        count: 0,
        pendingValue: 0,
      };
    }
    tlSchemeMap[key].count += 1;
    tlSchemeMap[key].pendingValue += Number(op.deal?.totalValue || op.deal?.value || 0);
  }
  const pendingCasesByTlAndScheme = Object.values(tlSchemeMap);

  const schemeWiseMap: Record<
    string,
    { schemeName: string; wing: string; totalCases: number; pendingCases: number; completedCases: number }
  > = {};
  for (const op of allOperations) {
    const schemeName = op.serviceName || op.service?.name || "Corporate Compliance";
    const wing = resolveWing(op.teamType);
    if (!schemeWiseMap[schemeName]) {
      schemeWiseMap[schemeName] = {
        schemeName,
        wing,
        totalCases: 0,
        pendingCases: 0,
        completedCases: 0,
      };
    }
    schemeWiseMap[schemeName].totalCases += 1;
    if (op.status === "COMPLETED" || op.status === "RESOLVED") {
      schemeWiseMap[schemeName].completedCases += 1;
    } else {
      schemeWiseMap[schemeName].pendingCases += 1;
    }
  }
  const allOverPendingSchemeWise = Object.values(schemeWiseMap).sort(
    (a, b) => b.pendingCases - a.pendingCases
  );

  const monthlyTrend: Array<{ monthLabel: string; currentYearPending: number; previousYearPending: number }> = [];
  for (let m = 5; m >= 0; m--) {
    const targetDate = new Date(now.getFullYear(), now.getMonth() - m, 1);
    const mLabel = targetDate.toLocaleDateString("en-IN", { month: "short" });
    const countInMonth = allOperations.filter((op) => {
      const d = new Date(op.createdAt);
      return d.getMonth() === targetDate.getMonth() && d.getFullYear() === targetDate.getFullYear();
    }).length;
    const prevYearTargetDate = new Date(now.getFullYear() - 1, now.getMonth() - m, 1);
    const prevYearCount = allOperations.filter((op) => {
      const d = new Date(op.createdAt);
      return d.getMonth() === prevYearTargetDate.getMonth() && d.getFullYear() === prevYearTargetDate.getFullYear();
    }).length;
    monthlyTrend.push({
      monthLabel: mLabel,
      currentYearPending: countInMonth,
      previousYearPending: prevYearCount,
    });
  }

  const currentMonthSchemeMap: Record<
    string,
    { schemeName: string; dealsCount: number; bookedValue: number }
  > = {};
  for (const deal of currentMonthDeals) {
    for (const service of deal.services) {
      const sName = service.serviceName.trim();
      if (!currentMonthSchemeMap[sName]) {
        currentMonthSchemeMap[sName] = { schemeName: sName, dealsCount: 0, bookedValue: 0 };
      }
      currentMonthSchemeMap[sName].dealsCount += 1;
      currentMonthSchemeMap[sName].bookedValue += Number(service.totalPrice || 0);
    }
  }
  const currentMonthBookings = Object.values(currentMonthSchemeMap).sort(
    (a, b) => b.bookedValue - a.bookedValue
  );

  const operationActivity = {
    selectedWing: "All Wings",
    wings: wingsList,
    summaryCounters,
    stageWiseCounts,
    ageingBuckets,
    pendingCasesByEmployee,
    tmAgeingMatrix,
    pendingCasesByTlAndScheme,
    allOverPendingSchemeWise,
    monthlyTrend,
    currentMonthBookings,
  };

  return {
    filter: {
      range: effectiveRange,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      label,
    },
    financials: {
      totalBookedRevenue: Math.round(totalBookedRevenue),
      totalReceivedRevenue: Math.round(totalReceivedRevenue),
      totalPendingReceivables: Math.round(totalPendingReceivables),
      bookedGstAmount: Math.round(bookedGstAmount),
      bookedWithoutGst: Math.round(bookedWithoutGst),
      receivedGstAmount: Math.round(receivedGstAmount),
      receivedWithoutGst: Math.round(receivedWithoutGst),
      totalOutsourceCost: Math.round(totalOutsourceCost),
      // Dual With / Without GST fields
      bookedWithGst: Math.round(totalBookedRevenue),
      receivedWithGst: Math.round(totalReceivedRevenue),
      pendingWithGst: Math.round(totalPendingReceivables),
      pendingWithoutGst: Math.max(0, Math.round(bookedWithoutGst - receivedWithoutGst)),
      totalOutsourceAmount: Math.round(totalOutsourceCost),
      verifiedPaymentsCount: verifiedPayments.length,
      unverifiedPaymentsCount: unverifiedPayments.length,
      unverifiedAmount: Math.round(unverifiedAmount),
      totalDealsCount: dealsInPeriod.length,
      bspl: {
        receivedAmount: Math.round(bsplReceivedSum),
        pendingAmount: Math.round(bsplPendingSum),
        count: bsplVerified.length,
        percentage: bsplPercentage,
      },
      bsapl: {
        receivedAmount: Math.round(bsaplReceivedSum),
        pendingAmount: Math.round(bsaplPendingSum),
        count: bsaplVerified.length,
        percentage: bsaplPercentage,
      },
      bankWiseBreakdown,
      pendingFromAccounts,
      accountsTeamSummary,
      revenueTimeline,
    },
    salesFunnel: {
      stages: funnelStages,
      topServices,
      bdmLeaderboard,
      zeroRevenueToday,
    },
    departmentActivity: {
      departments: departmentStats,
      userActivityFeed: activityLogs,
    },
    operationActivity,
    workforceAttendance: {
      snapshot: attendanceSnapshot,
      employeeAttendanceList,
    },
  };
}
