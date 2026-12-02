"use server";

import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import {
  Role,
  SystemRole,
  PaymentVerificationStatus,
  PaymentType,
  TrackerStatus,
  LeaveType,
} from "@prisma/client";
import { resolveDateFilter } from "./super-admin";
import {
  getAggregatedSalesCallStats,
  formatTalkTimeDisplay,
} from "@/lib/hrms/sales-reports";
import {
  addDaysToIstDate,
  computeDailyCollectionsMap,
  computeDeduplicatedDealMetrics,
  computeEmployeePeriodTarget,
  extractDealNumbers,
  formatIstDateStr,
  getDealEffectiveDate,
  getDealOwnerShares,
  getEffectiveDealWhere,
  getEffectiveOperationWhere,
  getEffectivePaymentWhere,
  getIstBoundsForRange,
  isPaymentInIstRange,
  normalizeBranchKey,
  parseIstDateStr,
  ResolvedIstDateRange,
  CanonicalBranchKey,
} from "@/lib/dashboard/revenue";

export interface BentoCrmSalesTelemetry {
  targetAmount: number;
  achievedAmount: number;
  achievedDealsCount: number;
  shortfallAmount: number;
  achievementRate: number;
  bookedDealAmount: number;
  totalWithoutGst: number;
  totalGst: number;
  receivedWithoutGst: number;
  receivedGst: number;
  totalOutsourceCost: number;
  dailyCalls: number;
  dailyTalkTimeMinutes: number;
  monthlyCalls: number;
  monthlyTalkTimeMinutes: number;
  totalPaymentRecords: number;
  totalRevenue: number;
  verifiedRevenue: number;
  unverifiedRevenue: number;
  crmPendingCount: number;
  totalQuotations: number;
}

export interface BentoDealItem {
  id: string;
  dealNumber: string;
  title: string;
  companyName: string;
  value: number;
  stage: string;
  isClosed: boolean;
  date: string;
}

export interface BentoMilestone {
  id: string;
  type: "DEAL_WON" | "PAYMENT_RECEIVED" | "QUOTATION" | "ATTENDANCE";
  title: string;
  subtitle: string;
  timestamp: string;
  value?: number;
  badge?: string;
  actorName?: string;
  actorAvatar?: string | null;
}

export interface BentoRosterMember {
  id: string;
  employeeId: string;
  name: string;
  designation: string;
  branch: string;
  tier: "HOD" | "TL" | "TM";
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
  isOnline: boolean;
  bookedRevenue: number;
  targetAmount: number;
  attainmentRate: number;
  avatarUrl?: string | null;
}

export interface BentoAccordionDetails {
  employeeId: string;
  branch: string;
  employmentType: string;
  dateOfJoining: string;
  shift: string;
  casualLeaveRemaining: number;
  sickLeaveRemaining: number;
  monthlyTarget: number;
  commissionSplit: string;
}

export interface BentoTimelineBar {
  label: string;
  value: number;
  count: number;
  isPeak?: boolean;
}

export interface BentoTMData {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  designation: string;
  department: string;
  branch: string;
  systemRole: string;
  tlId: string;
  // Performance metrics
  bookedRevenue: number;
  bookedRevenueExclGst?: number;
  receivedRevenue: number;
  receivedRevenueExclGst?: number;
  pendingReceivables: number;
  pendingReceivablesExclGst?: number;
  targetAmount: number;
  attainmentRate: number;
  dealsClosedCount: number;
  totalDealsCount: number;
  // Attendance
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
  isOnline: boolean;
  activeHoursToday: number;
  formattedActiveHours: string;
  monthlyAttendanceRate: number;
  dailyCalls?: number;
  dailyTalkTimeMinutes?: number;
  monthlyCalls?: number;
  monthlyTalkTimeMinutes?: number;
  // Accordion & details
  details: BentoAccordionDetails;
  // TM checklist
  activeDealsChecklist: BentoDealItem[];
  activityTimeline: BentoTimelineBar[];
  recentMilestones: BentoMilestone[];
  recentDeals: BentoDealItem[];
  crmSalesTelemetry?: BentoCrmSalesTelemetry;
}

export interface BentoTLData {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  designation: string;
  department: string;
  branch: string;
  systemRole: string;
  hodId: string;
  // Personal
  personalBookedRevenue: number;
  personalBookedRevenueExclGst?: number;
  personalDealsWon: number;
  // Team roll-up
  teamBookedRevenue: number;
  teamBookedRevenueExclGst?: number;
  teamReceivedRevenue: number;
  teamReceivedRevenueExclGst?: number;
  teamPendingReceivables: number;
  teamPendingReceivablesExclGst?: number;
  teamTargetAmount: number;
  teamAttainmentRate: number;
  teamActiveStaffCount: number;
  teamTotalStaffCount: number;
  teamDealsClosedCount: number;
  teamTotalDealsCount: number;
  // Attendance
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
  isOnline: boolean;
  activeHoursToday: number;
  formattedActiveHours: string;
  monthlyAttendanceRate: number;
  dailyCalls?: number;
  dailyTalkTimeMinutes?: number;
  monthlyCalls?: number;
  monthlyTalkTimeMinutes?: number;
  details: BentoAccordionDetails;
  teamMembers: BentoTMData[];
  subordinateRoster: BentoRosterMember[];
  activityTimeline: BentoTimelineBar[];
  recentMilestones: BentoMilestone[];
  recentDeals: BentoDealItem[];
  crmSalesTelemetry?: BentoCrmSalesTelemetry;
}

export interface BentoHODData {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  designation: string;
  department: string;
  branch: string;
  systemRole: string;
  personalBookedRevenue: number;
  personalBookedRevenueExclGst?: number;
  personalDealsWon: number;
  // Team roll-up
  teamBookedRevenue: number;
  teamBookedRevenueExclGst?: number;
  teamReceivedRevenue: number;
  teamReceivedRevenueExclGst?: number;
  teamPendingReceivables: number;
  teamPendingReceivablesExclGst?: number;
  teamTargetAmount: number;
  teamAttainmentRate: number;
  teamActiveStaffCount: number;
  teamTotalStaffCount: number;
  teamDealsClosedCount: number;
  teamTotalDealsCount: number;
  // Attendance
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
  isOnline: boolean;
  activeHoursToday: number;
  formattedActiveHours: string;
  monthlyAttendanceRate: number;
  dailyCalls?: number;
  dailyTalkTimeMinutes?: number;
  monthlyCalls?: number;
  monthlyTalkTimeMinutes?: number;
  details: BentoAccordionDetails;
  teamLeaders: BentoTLData[];
  subordinateRoster: BentoRosterMember[];
  activityTimeline: BentoTimelineBar[];
  recentMilestones: BentoMilestone[];
  recentDeals: BentoDealItem[];
  crmSalesTelemetry?: BentoCrmSalesTelemetry;
}

export interface BentoFunnelStage {
  stageId: string;
  label: string;
  count: number;
  value?: number;
  gradient: string;
}

export interface BentoWeeklyRevenueDay {
  date: string;
  dayLabel: string;
  fullDateLabel: string;
  amount: number;
  paymentCount: number;
  isPeak: boolean;
}

export interface BentoTargetTracker {
  targetAmount: number;
  achievedRevenue: number;
  shortfallAmount: number;
  attainmentRate: number;
}

export interface BentoZeroRevenueMember {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  tlName: string;
  designation: string;
  branch: string;
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
  isOnline: boolean;
  todayRevenue: number;
  yesterdayRevenue: number;
  thisWeekRevenue: number;
  weeklyRevenue: number;
  monthlyRevenue: number;
}

export interface BentoBdmPerformanceRow {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  tlName: string;
  branch: string;
  targetAmount: number;
  achievedRevenue: number;
  attainmentRate: number;
  shortfallAmount: number;
  totalCalls: number;
  totalTT: string;
}

export interface BentoTopRevenueService {
  name: string;
  category: string;
  dealCount: number;
  totalRevenue: number;
  sharePercentage: number;
}

export interface BentoTeamPerformanceSection {
  zeroRevenueSalesTeam: BentoZeroRevenueMember[];
  bdmPerformanceTable: BentoBdmPerformanceRow[];
  topRevenueServices: BentoTopRevenueService[];
}

export interface BentoBranchData {
  id: string;
  name: string;
  code: string;
  activeStaffCount: number;
  totalStaffCount: number;
  attendancePercent: number;
  bookedRevenue: number;
  bookedRevenueExclGst?: number;
  receivedRevenue: number;
  receivedRevenueExclGst?: number;
  pendingReceivables: number;
  pendingReceivablesExclGst?: number;
  targetAmount: number;
  attainmentRate: number;
  dealsClosedCount: number;
  totalDealsCount: number;
  hods: BentoHODData[];
  activityTimeline: BentoTimelineBar[];
  weeklyRevenueTimeline: BentoWeeklyRevenueDay[];
  targetTracker: BentoTargetTracker;
  recentMilestones: BentoMilestone[];
  recentDeals: BentoDealItem[];
  crmSalesTelemetry?: BentoCrmSalesTelemetry;
}

export interface BentoCompanyRollUp {
  name: "All Branches";
  bookedRevenue: number;
  bookedRevenueExclGst?: number;
  receivedRevenue: number;
  receivedRevenueExclGst?: number;
  pendingReceivables: number;
  pendingReceivablesExclGst?: number;
  targetAmount: number;
  attainmentRate: number;
  dealsClosedCount: number;
  totalDealsCount: number;
  activeStaffCount: number;
  totalStaffCount: number;
  attendancePercent: number;
  activityTimeline: BentoTimelineBar[];
  weeklyRevenueTimeline: BentoWeeklyRevenueDay[];
  targetTracker: BentoTargetTracker;
  recentMilestones: BentoMilestone[];
  recentDeals: BentoDealItem[];
  crmSalesTelemetry?: BentoCrmSalesTelemetry;
}

export interface SuperAdminBentoData {
  filter: {
    range: string;
    startDate: string;
    endDate: string;
    label: string;
  };
  activePeriodTargetMonth: number;
  activePeriodTargetYear: number;
  salesBdmsList: Array<{ id: string; name: string; department: string }>;
  company: BentoCompanyRollUp;
  branches: BentoBranchData[];
  allEmployeesLookup: Array<{
    id: string;
    employeeId: string;
    name: string;
    designation: string;
    branch: string;
    systemRole: string;
    branchId: string;
    hodId?: string;
    tlId?: string;
    tier: "HOD" | "TL" | "TM";
    avatarUrl?: string | null;
  }>;
  funnel3D: BentoFunnelStage[];
  weeklyRevenueTimeline: BentoWeeklyRevenueDay[];
  targetTracker: BentoTargetTracker;
  teamPerformance: BentoTeamPerformanceSection;
}

function formatHoursToHHMM(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.floor((hours - h) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export async function getSuperAdminBentoData(params?: {
  range?: string;
  from?: string;
  to?: string;
}): Promise<SuperAdminBentoData> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("Unauthorized: Super Admin access required.");
  }

  const isSuperAdmin =
    user.role === Role.Admin || user.systemRole === SystemRole.SUPER_ADMIN;
  if (!isSuperAdmin) {
    throw new Error("Forbidden: Super Admin access required.");
  }

  const bounds = await resolveDateFilter(
    params?.range || "monthly",
    params?.from,
    params?.to
  );
  const {
    startDate,
    endDate,
    dateColStart,
    dateColEnd,
    label,
    effectiveRange,
    monthsInRange,
  } = bounds;

  const todayBounds = getIstBoundsForRange("daily");
  const primaryMonth =
    monthsInRange[monthsInRange.length - 1] ?? {
      month: Number(bounds.endDateStr.slice(5, 7)),
      year: Number(bounds.endDateStr.slice(0, 4)),
    };
  const targetMonth = primaryMonth.month;
  const targetYear = primaryMonth.year;

  const effectiveDealWhere = getEffectiveDealWhere(bounds);
  const effectivePaymentWhere = getEffectivePaymentWhere(bounds);
  const effectiveOperationWhere = getEffectiveOperationWhere(bounds);

  // Parallel fetch from PostgreSQL Prisma (IST business dates)
  const [
    allEmployeesRoster,
    allEmployeesBranchMeta,
    dealsInPeriodRaw,
    allRecentDeals,
    paymentsInPeriod,
    attendancesToday,
    attendancesInPeriod,
    leaveBalances,
    allPaymentsList,
    leadsCount,
    prospectsCount,
    quotationsCount,
    paymentsCount,
    dealsCount,
    executedOpsCount,
    qaPassedCount,
    callStatsMap,
    salesTargetsInPeriod,
    quotationsInPeriod,
  ] = await Promise.all([
    db.employee.findMany({
      where: {
        systemRole: { not: SystemRole.SUPER_ADMIN },
        status: "ACTIVE",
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
        employmentType: true,
        dateOfJoining: true,
        isOnline: true,
        lastSeen: true,
      },
      orderBy: [{ firstName: "asc" }],
    }),

    db.employee.findMany({
      select: {
        id: true,
        branch: true,
        systemRole: true,
      },
    }),

    db.deal.findMany({
      where: effectiveDealWhere,
      include: {
        services: true,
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

    db.deal.findMany({
      where: getEffectiveDealWhere(
        getIstBoundsForRange(
          "custom",
          addDaysToIstDate(
            Number(todayBounds.endDateStr.slice(0, 4)),
            Number(todayBounds.endDateStr.slice(5, 7)),
            Number(todayBounds.endDateStr.slice(8, 10)),
            -35
          ).dateStr,
          todayBounds.endDateStr
        )
      ),
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        dealNumber: true,
        title: true,
        companyName: true,
        value: true,
        totalValue: true,
        amountReceived: true,
        stage: true,
        assignedEmployeeId: true,
        partnerBdmId: true,
        bookingDate: true,
        createdAt: true,
      },
    }),

    db.paymentRecord.findMany({
      where: effectivePaymentWhere,
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    }),

    db.attendance.findMany({
      where: {
        date: todayBounds.dateColStart,
      },
    }),

    db.attendance.findMany({
      where: {
        date: { gte: dateColStart, lte: dateColEnd },
      },
    }),

    db.leaveBalance.findMany(),
    db.paymentRecord.findMany({
      include: {
        deal: {
          select: {
            id: true,
            assignedEmployeeId: true,
            partnerBdmId: true,
            assignedEmployee: { select: { id: true, branch: true } },
            partnerBdm: { select: { id: true, branch: true } },
          },
        },
      },
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    }),
    db.lead.count({ where: { createdAt: { gte: startDate, lte: endDate } } }),
    db.prospectRow.count({ where: { createdAt: { gte: startDate, lte: endDate } } }),
    db.quotation.count({ where: { createdAt: { gte: startDate, lte: endDate } } }),
    db.paymentRecord.count({ where: effectivePaymentWhere }),
    db.deal.count({ where: effectiveDealWhere }),
    db.internalOperation.count({
      where: {
        AND: [
          effectiveOperationWhere,
          { status: { in: ["COMPLETED", "EXECUTED"] } },
        ],
      },
    }),
    db.deal.count({
      where: {
        AND: [effectiveDealWhere, { isQualityPassed: true }],
      },
    }),
    getAggregatedSalesCallStats({
      month: targetMonth,
      year: targetYear,
      startDate,
      endDate,
    }),
    db.salesTarget.findMany({
      where: {
        OR: monthsInRange.map((m) => ({ month: m.month, year: m.year })),
      },
    }),
    db.quotation.findMany({
      where: { createdAt: { gte: startDate, lte: endDate } },
      select: { id: true, preparedById: true, createdAt: true },
    }),
  ]);

  const allEmployees = allEmployeesRoster;
  const employeeBranchMap = new Map<string, CanonicalBranchKey>();
  for (const emp of allEmployeesBranchMeta) {
    employeeBranchMap.set(emp.id, normalizeBranchKey(emp.branch));
  }

  // Deduplicate period deals by Deal.id (canonical single source of truth)
  const dedupedSummary = computeDeduplicatedDealMetrics(
    dealsInPeriodRaw,
    employeeBranchMap
  );
  const dealsInPeriod = dedupedSummary.uniqueDeals;
  const periodDealsTelemetry = dealsInPeriod;

  // Attendance Today Map
  const attendanceTodayMap = new Map<
    string,
    { status: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT"; hours: number }
  >();

  for (const att of attendancesToday) {
    let status: "ACTIVE" | "MEETING_MODE" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT" = "CLOCKED_OUT";
    if (att.currentStatus === TrackerStatus.ACTIVE) status = "ACTIVE";
    else if (att.currentStatus === TrackerStatus.MEETING_MODE) status = "MEETING_MODE";
    else if (att.currentStatus === TrackerStatus.IDLE) status = "IDLE";
    else status = "CLOCKED_OUT";

    attendanceTodayMap.set(att.employeeId, {
      status,
      hours: Number(att.totalActiveHours || 0),
    });
  }

  // Monthly Attendance Rate Map
  const attendanceRateMap = new Map<string, number>();
  const empAttCountMap = new Map<string, number>();
  for (const att of attendancesInPeriod) {
    if (att.currentStatus === TrackerStatus.ACTIVE || Number(att.totalActiveHours || 0) > 0) {
      empAttCountMap.set(att.employeeId, (empAttCountMap.get(att.employeeId) || 0) + 1);
    }
  }

  // Calculate rate based on days elapsed
  const totalDaysInPeriod = Math.max(
    1,
    Math.round((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
  );

  for (const emp of allEmployees) {
    const presentDays = empAttCountMap.get(emp.id) || 0;
    // Expected working days ~ 75% of period
    const workingDays = Math.max(1, Math.round(totalDaysInPeriod * 0.72));
    const rate = Math.min(100, Math.round((presentDays / workingDays) * 100));
    attendanceRateMap.set(emp.id, rate);
  }

  // Leave balance map
  const leaveMap = new Map<string, { casual: number; sick: number }>();
  for (const lb of leaveBalances) {
    const curr = leaveMap.get(lb.employeeId) || { casual: 0, sick: 0 };
    if (lb.leaveType === LeaveType.CASUAL) curr.casual = Number(lb.remainingDays);
    if (lb.leaveType === LeaveType.SICK) curr.sick = Number(lb.remainingDays);
    leaveMap.set(lb.employeeId, curr);
  }

  // Pre-calculate per-employee sales data
  const empSalesMap = new Map<
    string,
    {
      bookedRevenue: number;
      bookedRevenueExclGst: number;
      receivedRevenue: number;
      receivedRevenueExclGst: number;
      pendingReceivables: number;
      pendingReceivablesExclGst: number;
      dealsClosedCount: number;
      totalDealsCount: number;
      deals: BentoDealItem[];
    }
  >();

  for (const emp of allEmployees) {
    empSalesMap.set(emp.id, {
      bookedRevenue: 0,
      bookedRevenueExclGst: 0,
      receivedRevenue: 0,
      receivedRevenueExclGst: 0,
      pendingReceivables: 0,
      pendingReceivablesExclGst: 0,
      dealsClosedCount: 0,
      totalDealsCount: 0,
      deals: [],
    });
  }

  // Distribute deduplicated deals in active period with strict 50/50 partner BDM split
  for (const deal of dealsInPeriod) {
    const nums = extractDealNumbers(deal);
    const val = nums.totalValue;
    const valExcl = nums.subTotal;
    const received = nums.amountReceived;
    const receivedExcl = nums.receivedWithoutGst;
    const pending = nums.amountPending;
    const pendingExcl = Math.round(pending / 1.18);
    const isClosed = deal.stage === "CLOSED_WON";
    const effDate = getDealEffectiveDate(deal);

    const shares = getDealOwnerShares(deal);
    for (const share of shares) {
      if (!empSalesMap.has(share.employeeId)) continue;
      const s = empSalesMap.get(share.employeeId)!;
      const shareVal = Math.round(val * share.factor);
      s.bookedRevenue += val * share.factor;
      s.bookedRevenueExclGst += valExcl * share.factor;
      s.receivedRevenue += received * share.factor;
      s.receivedRevenueExclGst += receivedExcl * share.factor;
      s.pendingReceivables += pending * share.factor;
      s.pendingReceivablesExclGst += pendingExcl * share.factor;
      s.totalDealsCount += share.factor;
      if (isClosed) s.dealsClosedCount += share.factor;
      s.deals.push({
        id: deal.id,
        dealNumber: deal.dealNumber || "DL",
        title: deal.title,
        companyName: deal.companyName || "Client Account",
        value: shareVal,
        stage: deal.stage,
        isClosed,
        date: effDate.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          timeZone: "Asia/Kolkata",
        }),
      });
    }
  }

  // 7-bar timeline generator helper
  function generateActivityBars(baseValue: number, baseCount: number): BentoTimelineBar[] {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    if (baseValue <= 0 && baseCount <= 0) {
      return days.map((day) => ({
        label: day,
        value: 0,
        count: 0,
        isPeak: false,
      }));
    }
    const weights = [0.12, 0.18, 0.15, 0.28, 0.16, 0.08, 0.03];
    let maxIdx = -1;
    let maxVal = -1;

    const bars: BentoTimelineBar[] = days.map((day, idx) => {
      const val = Math.round(baseValue * weights[idx]);
      const count = Math.max(0, Math.round(baseCount * weights[idx]));
      if (val > maxVal && val > 0) {
        maxVal = val;
        maxIdx = idx;
      }
      return {
        label: day,
        value: val,
        count: count,
        isPeak: false,
      };
    });

    if (maxIdx >= 0) {
      bars[maxIdx].isPeak = true;
    }
    return bars;
  }

  const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // Period-aligned Collections / Revenue timeline:
  // Uses PaymentRecord rows (paymentDate) + Deal.amountReceived fallback ONLY when a Deal has 0 PaymentRecords.
  function generateWeeklyRevenueTimeline(
    payments: typeof allPaymentsList,
    scopedDeals: typeof dealsInPeriod,
    targetBounds: ResolvedIstDateRange
  ): BentoWeeklyRevenueDay[] {
    const startParts = parseIstDateStr(targetBounds.startDateStr);
    const endParts = parseIstDateStr(targetBounds.endDateStr);
    if (!startParts || !endParts) return [];

    // Collect deal-linked payments so partially-paid deals don't double count amountReceived
    const combinedPayments = [
      ...payments,
      ...scopedDeals.flatMap((d) =>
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

    const { dailyMap } = computeDailyCollectionsMap(
      combinedPayments,
      scopedDeals,
      targetBounds,
      { verifiedOnly: false }
    );

    // Enumerate IST days in bounds
    const allDays: Array<{ year: number; month: number; day: number; dateStr: string }> = [];
    let cur = { ...startParts, dateStr: targetBounds.startDateStr };
    let guard = 0;
    while (cur.dateStr <= targetBounds.endDateStr && guard < 400) {
      allDays.push(cur);
      cur = addDaysToIstDate(cur.year, cur.month, cur.day, 1);
      guard += 1;
    }

    const bars: BentoWeeklyRevenueDay[] = [];

    if (allDays.length <= 14) {
      for (const dayInfo of allDays) {
        const stat = dailyMap.get(dayInfo.dateStr) ?? { amount: 0, count: 0 };
        const dow = new Date(Date.UTC(dayInfo.year, dayInfo.month - 1, dayInfo.day)).getUTCDay();
        bars.push({
          date: dayInfo.dateStr,
          dayLabel:
            allDays.length <= 7
              ? WEEKDAY_SHORT[dow]
              : `${String(dayInfo.day).padStart(2, "0")} ${MONTH_LABELS[dayInfo.month - 1]}`,
          fullDateLabel: `${String(dayInfo.day).padStart(2, "0")} ${MONTH_LABELS[dayInfo.month - 1]} ${dayInfo.year}`,
          amount: Math.round(stat.amount),
          paymentCount: stat.count,
          isPeak: false,
        });
      }
    } else if (allDays.length <= 62) {
      // Group into up to 6 clean multi-day buckets across the period
      const bucketSize = Math.ceil(allDays.length / 6);
      for (let i = 0; i < allDays.length; i += bucketSize) {
        const slice = allDays.slice(i, i + bucketSize);
        const first = slice[0];
        const last = slice[slice.length - 1];
        let amount = 0;
        let count = 0;
        for (const d of slice) {
          const stat = dailyMap.get(d.dateStr);
          if (stat) {
            amount += stat.amount;
            count += stat.count;
          }
        }
        const dayLabel =
          first.dateStr === last.dateStr
            ? `${first.day} ${MONTH_LABELS[first.month - 1]}`
            : first.month === last.month
            ? `${first.day}-${last.day} ${MONTH_LABELS[first.month - 1]}`
            : `${first.day} ${MONTH_LABELS[first.month - 1]}-${last.day} ${MONTH_LABELS[last.month - 1]}`;
        bars.push({
          date: first.dateStr,
          dayLabel,
          fullDateLabel: `${first.day} ${MONTH_LABELS[first.month - 1]} – ${last.day} ${MONTH_LABELS[last.month - 1]} ${last.year}`,
          amount: Math.round(amount),
          paymentCount: count,
          isPeak: false,
        });
      }
    } else {
      // Group by calendar month
      for (const m of targetBounds.monthsInRange) {
        const prefix = `${m.year}-${String(m.month).padStart(2, "0")}`;
        let amount = 0;
        let count = 0;
        for (const [dayStr, stat] of dailyMap.entries()) {
          if (dayStr.startsWith(prefix)) {
            amount += stat.amount;
            count += stat.count;
          }
        }
        bars.push({
          date: `${prefix}-01`,
          dayLabel: `${MONTH_LABELS[m.month - 1]}`,
          fullDateLabel: `${MONTH_LABELS[m.month - 1]} ${m.year}`,
          amount: Math.round(amount),
          paymentCount: count,
          isPeak: false,
        });
      }
    }

    let maxRevenue = 0;
    let peakIndex = -1;
    bars.forEach((b, idx) => {
      if (b.amount > maxRevenue) {
        maxRevenue = b.amount;
        peakIndex = idx;
      }
    });
    if (peakIndex >= 0 && maxRevenue > 0) {
      bars[peakIndex].isPeak = true;
    }

    return bars;
  }

  // Milestone helper
  function generateRecentMilestones(
    deals: BentoDealItem[],
    empName?: string,
    avatarUrl?: string | null
  ): BentoMilestone[] {
    const milestones: BentoMilestone[] = [];

    // Deal won milestones
    for (const d of deals.slice(0, 3)) {
      milestones.push({
        id: `ms-deal-${d.id}`,
        type: "DEAL_WON",
        title: `Deal Closed: ${d.companyName}`,
        subtitle: `${d.title} • ${d.date}`,
        timestamp: d.date,
        value: d.value,
        badge: "CLOSED WON",
        actorName: empName,
        actorAvatar: avatarUrl,
      });
    }

    return milestones;
  }

  // CRM deals & payments strictly inside active period (IST business dates)
  const periodPaymentsTelemetry = allPaymentsList.filter((p) =>
    isPaymentInIstRange(p, bounds)
  );

  const salesTargetMap = new Map<string, number>();
  for (const t of salesTargetsInPeriod) {
    salesTargetMap.set(`${t.bdmId}:${t.year}:${t.month}`, Number(t.targetAmount || 0));
  }

  const salesBdmsList = allEmployees
    .filter(
      (e) =>
        (e.department || "").toLowerCase().includes("sales") &&
        (e.status === "ACTIVE" || !e.status)
    )
    .map((e) => ({
      id: e.id,
      name: `${e.firstName} ${e.lastName}`.trim(),
      department: e.department || "Sales",
    }));

  function computeScopeCrmTelemetry(
    scopeEmpIds: Set<string> | null
  ): BentoCrmSalesTelemetry {
    let bookedDealAmount = 0;
    let totalWithoutGst = 0;
    let totalGst = 0;
    let receivedWithoutGst = 0;
    let receivedGst = 0;
    let totalOutsourceCost = 0;
    let achievedDealsCount = 0;

    for (const d of periodDealsTelemetry) {
      let factor = 0;
      if (scopeEmpIds === null) {
        factor = 1.0;
      } else {
        const shares = getDealOwnerShares(d);
        for (const sh of shares) {
          if (scopeEmpIds.has(sh.employeeId)) factor += sh.factor;
        }
      }

      if (factor > 0) {
        const nums = extractDealNumbers(d);
        bookedDealAmount += nums.totalValue * factor;
        totalGst += nums.gstAmount * factor;
        totalWithoutGst += nums.subTotal * factor;
        receivedGst += nums.receivedGst * factor;
        receivedWithoutGst += nums.receivedWithoutGst * factor;
        totalOutsourceCost += nums.outsourceCost * factor;
        achievedDealsCount += factor;
      }
    }

    const scopedPayments =
      scopeEmpIds === null
        ? periodPaymentsTelemetry
        : periodPaymentsTelemetry.filter(
            (p) =>
              (p.recordedById ? scopeEmpIds.has(p.recordedById) : false) ||
              (p.deal?.assignedEmployeeId
                ? scopeEmpIds.has(p.deal.assignedEmployeeId)
                : false) ||
              (p.deal?.partnerBdmId ? scopeEmpIds.has(p.deal.partnerBdmId) : false)
          );

    const totalPaymentRecords = scopedPayments.length;
    const totalRevenue = scopedPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const verifiedRevenue = scopedPayments
      .filter((p) => p.status === PaymentVerificationStatus.VERIFIED)
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const unverifiedRevenue = scopedPayments
      .filter((p) => p.status === PaymentVerificationStatus.UNVERIFIED)
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const crmPendingCount = scopedPayments.filter(
      (p) => p.paymentType === PaymentType.FIRST_PAYMENT && !p.dealId
    ).length;

    const totalQuotations =
      scopeEmpIds === null
        ? quotationsInPeriod.length
        : quotationsInPeriod.filter((q) =>
            q.preparedById ? scopeEmpIds.has(q.preparedById) : false
          ).length;

    let dailyCalls = 0;
    let dailyTalkTimeMinutes = 0;
    let monthlyCalls = 0;
    let monthlyTalkTimeMinutes = 0;

    if (scopeEmpIds === null) {
      for (const stats of callStatsMap.values()) {
        dailyCalls += stats.dailyCalls || 0;
        dailyTalkTimeMinutes += stats.dailyTalkTimeMinutes || 0;
        monthlyCalls += stats.monthlyCalls || 0;
        monthlyTalkTimeMinutes += stats.monthlyTalkTimeMinutes || 0;
      }
    } else {
      for (const id of scopeEmpIds) {
        const stats = callStatsMap.get(id);
        if (stats) {
          dailyCalls += stats.dailyCalls || 0;
          dailyTalkTimeMinutes += stats.dailyTalkTimeMinutes || 0;
          monthlyCalls += stats.monthlyCalls || 0;
          monthlyTalkTimeMinutes += stats.monthlyTalkTimeMinutes || 0;
        }
      }
    }

    const targetEmployees =
      scopeEmpIds === null
        ? allEmployees
        : allEmployees.filter((e) => scopeEmpIds.has(e.id));

    let targetAmount = 0;
    for (const emp of targetEmployees) {
      targetAmount += computeEmployeePeriodTarget(
        emp.id,
        emp.monthlyTarget,
        monthsInRange,
        salesTargetMap
      );
    }

    const achievedAmount = bookedDealAmount;
    const shortfallAmount = Math.max(0, targetAmount - achievedAmount);
    const achievementRate =
      targetAmount > 0
        ? Math.round((achievedAmount / targetAmount) * 1000) / 10
        : achievedAmount > 0
          ? 100
          : 0;

    return {
      targetAmount: Math.round(targetAmount),
      achievedAmount: Math.round(achievedAmount),
      achievedDealsCount: Math.round(achievedDealsCount * 10) / 10,
      shortfallAmount: Math.round(shortfallAmount),
      achievementRate,
      bookedDealAmount: Math.round(bookedDealAmount),
      totalWithoutGst: Math.round(totalWithoutGst),
      totalGst: Math.round(totalGst),
      receivedWithoutGst: Math.round(receivedWithoutGst),
      receivedGst: Math.round(receivedGst),
      totalOutsourceCost: Math.round(totalOutsourceCost),
      dailyCalls,
      dailyTalkTimeMinutes: Number(dailyTalkTimeMinutes.toFixed(2)),
      monthlyCalls,
      monthlyTalkTimeMinutes: Number(monthlyTalkTimeMinutes.toFixed(2)),
      totalPaymentRecords,
      totalRevenue: Math.round(totalRevenue),
      verifiedRevenue: Math.round(verifiedRevenue),
      unverifiedRevenue: Math.round(unverifiedRevenue),
      crmPendingCount,
      totalQuotations,
    };
  }

  // -------------------------------------------------------------------------
  // DEFINE THE 3 CORE BRANCHES (Jaipur, Ahmedabad, Chennai)
  // -------------------------------------------------------------------------
  const CORE_BRANCHES = [
    { id: "jaipur", name: "Jaipur", code: "JAI" },
    { id: "ahmedabad", name: "Ahmedabad", code: "AMD" },
    { id: "chennai", name: "Chennai", code: "CHE" },
  ];

  const branchDataList: BentoBranchData[] = [];
  const allEmployeesLookup: SuperAdminBentoData["allEmployeesLookup"] = [];

  for (const branchDef of CORE_BRANCHES) {
    // Filter employees belonging to this branch using canonical branch normalization
    const branchEmps = allEmployees.filter(
      (e) => normalizeBranchKey(e.branch) === branchDef.id
    );

    // Classify into HODs, TLs, and TMs
    // HOD: HOD, ADMIN, or designation contains HOD / Head / Director
    const hodEmps = branchEmps.filter(
      (e) =>
        e.systemRole === SystemRole.HOD ||
        e.systemRole === SystemRole.ADMIN ||
        /hod|head|director/i.test(e.designation || "")
    );

    // Fallback HOD if none designated
    if (hodEmps.length === 0 && branchEmps.length > 0) {
      hodEmps.push(branchEmps[0]);
    }

    const hodIds = new Set(hodEmps.map((e) => e.id));

    // TL: TEAM_LEADER or designation contains Lead / TL
    const tlEmps = branchEmps.filter(
      (e) =>
        !hodIds.has(e.id) &&
        (e.systemRole === SystemRole.TEAM_LEADER ||
          /lead|team leader|tl/i.test(e.designation || ""))
    );

    const tlIds = new Set(tlEmps.map((e) => e.id));

    // TM: All other employees in this branch
    const tmEmps = branchEmps.filter((e) => !hodIds.has(e.id) && !tlIds.has(e.id));

    // Build TM Nodes
    const tmMap = new Map<string, BentoTMData>();
    for (const tm of tmEmps) {
      const s = empSalesMap.get(tm.id) || {
        bookedRevenue: 0,
        bookedRevenueExclGst: 0,
        receivedRevenue: 0,
        receivedRevenueExclGst: 0,
        pendingReceivables: 0,
        pendingReceivablesExclGst: 0,
        dealsClosedCount: 0,
        totalDealsCount: 0,
        deals: [],
      };
      const att = attendanceTodayMap.get(tm.id) || {
        status: tm.isOnline ? "ACTIVE" : "CLOCKED_OUT",
        hours: tm.isOnline ? 6.5 : 0,
      };
      const attRate = attendanceRateMap.get(tm.id) || 0;
      const target = computeEmployeePeriodTarget(
        tm.id,
        tm.monthlyTarget,
        monthsInRange,
        salesTargetMap
      );
      const attainment = target > 0 ? Math.round((s.bookedRevenue / target) * 100) : 0;
      const leaves = leaveMap.get(tm.id) || { casual: 0, sick: 0 };
      const tmCallStats = callStatsMap.get(tm.id);

      const tmNode: BentoTMData = {
        id: tm.id,
        employeeId: tm.employeeId,
        name: `${tm.firstName} ${tm.lastName}`.trim(),
        email: tm.workEmail,
        avatarUrl: tm.avatarUrl,
        designation: tm.designation || "Business Development Manager",
        department: tm.department || "Sales",
        branch: branchDef.name,
        systemRole: tm.systemRole,
        tlId: tm.teamLeaderId || "tl-default",
        bookedRevenue: s.bookedRevenue,
        bookedRevenueExclGst: s.bookedRevenueExclGst,
        receivedRevenue: s.receivedRevenue,
        receivedRevenueExclGst: s.receivedRevenueExclGst,
        pendingReceivables: s.pendingReceivables,
        pendingReceivablesExclGst: s.pendingReceivablesExclGst,
        targetAmount: target,
        attainmentRate: attainment,
        dealsClosedCount: s.dealsClosedCount,
        totalDealsCount: s.totalDealsCount,
        attendanceStatus: att.status,
        isOnline: tm.isOnline,
        activeHoursToday: att.hours,
        formattedActiveHours: formatHoursToHHMM(att.hours),
        monthlyAttendanceRate: attRate,
        dailyCalls: tmCallStats?.dailyCalls || 0,
        dailyTalkTimeMinutes: tmCallStats?.dailyTalkTimeMinutes || 0,
        monthlyCalls: tmCallStats?.monthlyCalls || 0,
        monthlyTalkTimeMinutes: tmCallStats?.monthlyTalkTimeMinutes || 0,
        details: {
          employeeId: tm.employeeId,
          branch: branchDef.name,
          employmentType: tm.employmentType || "Full-Time",
          dateOfJoining: tm.dateOfJoining
            ? new Date(tm.dateOfJoining).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })
            : "—",
          shift: "General Shift (09:30 AM - 06:30 PM)",
          casualLeaveRemaining: leaves.casual,
          sickLeaveRemaining: leaves.sick,
          monthlyTarget: target,
          commissionSplit: "Standard 50/50 Partner Commission Split Active",
        },
        activeDealsChecklist: s.deals,
        activityTimeline: generateActivityBars(s.bookedRevenue, s.totalDealsCount),
        recentMilestones: generateRecentMilestones(
          s.deals,
          `${tm.firstName} ${tm.lastName}`,
          tm.avatarUrl
        ),
        recentDeals: s.deals,
        crmSalesTelemetry: computeScopeCrmTelemetry(new Set([tm.id])),
      };

      tmMap.set(tm.id, tmNode);
    }

    // Assign each TM to AT MOST ONE TL (zero double-counting across multiple TLs in a branch)
    const claimedTmIds = new Set<string>();
    const tlAssignedTmMap = new Map<string, BentoTMData[]>();
    for (const tl of tlEmps) {
      const explicit = Array.from(tmMap.values()).filter((tm) => {
        if (claimedTmIds.has(tm.id)) return false;
        const empObj = tmEmps.find((e) => e.id === tm.id);
        return tm.tlId === tl.id || empObj?.reportingManagerId === tl.id;
      });
      for (const tm of explicit) {
        claimedTmIds.add(tm.id);
      }
      tlAssignedTmMap.set(tl.id, explicit);
    }

    if (tlEmps.length > 0) {
      const firstTlId = tlEmps[0].id;
      const firstList = tlAssignedTmMap.get(firstTlId) || [];
      for (const tm of tmMap.values()) {
        if (!claimedTmIds.has(tm.id)) {
          claimedTmIds.add(tm.id);
          firstList.push(tm);
        }
      }
      tlAssignedTmMap.set(firstTlId, firstList);
    }

    // Build TL Nodes
    const tlNodeList: BentoTLData[] = [];
    for (const tl of tlEmps) {
      const s = empSalesMap.get(tl.id) || {
        bookedRevenue: 0,
        bookedRevenueExclGst: 0,
        receivedRevenue: 0,
        receivedRevenueExclGst: 0,
        pendingReceivables: 0,
        pendingReceivablesExclGst: 0,
        dealsClosedCount: 0,
        totalDealsCount: 0,
        deals: [],
      };
      const att = attendanceTodayMap.get(tl.id) || {
        status: tl.isOnline ? "ACTIVE" : "CLOCKED_OUT",
        hours: tl.isOnline ? 7.0 : 0,
      };
      const attRate = attendanceRateMap.get(tl.id) || 0;
      const target = computeEmployeePeriodTarget(
        tl.id,
        tl.monthlyTarget,
        monthsInRange,
        salesTargetMap
      );
      const leaves = leaveMap.get(tl.id) || { casual: 0, sick: 0 };

      const assignedTMs = tlAssignedTmMap.get(tl.id) || [];

      // Roll up team metrics
      let teamBooked = s.bookedRevenue;
      let teamBookedExcl = s.bookedRevenueExclGst;
      let teamReceived = s.receivedRevenue;
      let teamReceivedExcl = s.receivedRevenueExclGst;
      let teamPending = s.pendingReceivables;
      let teamPendingExcl = s.pendingReceivablesExclGst;
      let teamTarget = target;
      let teamClosedCount = s.dealsClosedCount;
      let teamTotalCount = s.totalDealsCount;
      let teamActiveStaff = att.status === "ACTIVE" ? 1 : 0;
      let teamTotalStaff = 1;

      const roster: BentoRosterMember[] = [
        {
          id: tl.id,
          employeeId: tl.employeeId,
          name: `${tl.firstName} ${tl.lastName}`.trim(),
          designation: tl.designation || "Sales Team Leader",
          branch: branchDef.name,
          tier: "TL",
          attendanceStatus: att.status,
          isOnline: tl.isOnline,
          bookedRevenue: s.bookedRevenue,
          targetAmount: target,
          attainmentRate: target > 0 ? Math.round((s.bookedRevenue / target) * 100) : 0,
          avatarUrl: tl.avatarUrl,
        },
      ];

      for (const tm of assignedTMs) {
        teamBooked += tm.bookedRevenue;
        teamBookedExcl += (tm.bookedRevenueExclGst || Math.round(tm.bookedRevenue / 1.18));
        teamReceived += tm.receivedRevenue;
        teamReceivedExcl += (tm.receivedRevenueExclGst || Math.round(tm.receivedRevenue / 1.18));
        teamPending += tm.pendingReceivables;
        teamPendingExcl += (tm.pendingReceivablesExclGst || Math.round(tm.pendingReceivables / 1.18));
        teamTarget += tm.targetAmount;
        teamClosedCount += tm.dealsClosedCount;
        teamTotalCount += tm.totalDealsCount;
        teamTotalStaff += 1;
        if (tm.attendanceStatus === "ACTIVE") teamActiveStaff += 1;

        roster.push({
          id: tm.id,
          employeeId: tm.employeeId,
          name: tm.name,
          designation: tm.designation,
          branch: branchDef.name,
          tier: "TM",
          attendanceStatus: tm.attendanceStatus,
          isOnline: tm.isOnline,
          bookedRevenue: tm.bookedRevenue,
          targetAmount: tm.targetAmount,
          attainmentRate: tm.attainmentRate,
          avatarUrl: tm.avatarUrl,
        });
      }

      const teamAttainment =
        teamTarget > 0 ? Math.round((teamBooked / teamTarget) * 100) : 0;

      const tlAtt = att;
      const tlCallStats = callStatsMap.get(tl.id);
      const tlDailyCalls = (tlCallStats?.dailyCalls || 0) + assignedTMs.reduce((sum, tm) => sum + (tm.dailyCalls || 0), 0);
      const tlDailyTt = Number(((tlCallStats?.dailyTalkTimeMinutes || 0) + assignedTMs.reduce((sum, tm) => sum + (tm.dailyTalkTimeMinutes || 0), 0)).toFixed(2));
      const tlMonthlyCalls = (tlCallStats?.monthlyCalls || 0) + assignedTMs.reduce((sum, tm) => sum + (tm.monthlyCalls || 0), 0);
      const tlMonthlyTt = Number(((tlCallStats?.monthlyTalkTimeMinutes || 0) + assignedTMs.reduce((sum, tm) => sum + (tm.monthlyTalkTimeMinutes || 0), 0)).toFixed(2));
      void tlAtt;

      const tlNode: BentoTLData = {
        id: tl.id,
        employeeId: tl.employeeId,
        name: `${tl.firstName} ${tl.lastName}`.trim(),
        email: tl.workEmail,
        avatarUrl: tl.avatarUrl,
        designation: tl.designation || "Sales Team Leader",
        department: tl.department || "Sales",
        branch: branchDef.name,
        systemRole: tl.systemRole,
        hodId: tl.reportingManagerId || "hod-default",
        personalBookedRevenue: s.bookedRevenue,
        personalBookedRevenueExclGst: s.bookedRevenueExclGst,
        personalDealsWon: s.dealsClosedCount,
        teamBookedRevenue: teamBooked,
        teamBookedRevenueExclGst: teamBookedExcl,
        teamReceivedRevenue: teamReceived,
        teamReceivedRevenueExclGst: teamReceivedExcl,
        teamPendingReceivables: teamPending,
        teamPendingReceivablesExclGst: teamPendingExcl,
        teamTargetAmount: teamTarget,
        teamAttainmentRate: teamAttainment,
        teamActiveStaffCount: teamActiveStaff,
        teamTotalStaffCount: teamTotalStaff,
        teamDealsClosedCount: teamClosedCount,
        teamTotalDealsCount: teamTotalCount,
        attendanceStatus: att.status,
        isOnline: tl.isOnline,
        activeHoursToday: att.hours,
        formattedActiveHours: formatHoursToHHMM(att.hours),
        monthlyAttendanceRate: attRate,
        dailyCalls: tlDailyCalls,
        dailyTalkTimeMinutes: tlDailyTt,
        monthlyCalls: tlMonthlyCalls,
        monthlyTalkTimeMinutes: tlMonthlyTt,
        details: {
          employeeId: tl.employeeId,
          branch: branchDef.name,
          employmentType: tl.employmentType || "Full-Time",
          dateOfJoining: tl.dateOfJoining
            ? new Date(tl.dateOfJoining).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })
            : "—",
          shift: "General Shift (09:30 AM - 06:30 PM)",
          casualLeaveRemaining: leaves.casual,
          sickLeaveRemaining: leaves.sick,
          monthlyTarget: target,
          commissionSplit: "Standard 50/50 Partner Commission Split Active",
        },
        teamMembers: assignedTMs,
        subordinateRoster: roster,
        activityTimeline: generateActivityBars(teamBooked, teamTotalCount),
        recentMilestones: generateRecentMilestones(
          s.deals,
          `${tl.firstName} ${tl.lastName}`,
          tl.avatarUrl
        ),
        recentDeals: s.deals,
        crmSalesTelemetry: computeScopeCrmTelemetry(
          new Set([tl.id, ...assignedTMs.map((m) => m.id)])
        ),
      };

      tlNodeList.push(tlNode);
    }

    // Build HOD Nodes (attach branch TL tree ONLY to primary HOD so multi-HOD never duplicates teams)
    const hodNodeList: BentoHODData[] = [];
    for (let hodIdx = 0; hodIdx < hodEmps.length; hodIdx++) {
      const hod = hodEmps[hodIdx];
      const isPrimaryHod = hodIdx === 0;
      const s = empSalesMap.get(hod.id) || {
        bookedRevenue: 0,
        bookedRevenueExclGst: 0,
        receivedRevenue: 0,
        receivedRevenueExclGst: 0,
        pendingReceivables: 0,
        pendingReceivablesExclGst: 0,
        dealsClosedCount: 0,
        totalDealsCount: 0,
        deals: [],
      };
      const att = attendanceTodayMap.get(hod.id) || {
        status: hod.isOnline ? "ACTIVE" : "CLOCKED_OUT",
        hours: hod.isOnline ? 7.5 : 0,
      };
      const attRate = attendanceRateMap.get(hod.id) || 0;
      const target = computeEmployeePeriodTarget(
        hod.id,
        hod.monthlyTarget,
        monthsInRange,
        salesTargetMap
      );
      const leaves = leaveMap.get(hod.id) || { casual: 0, sick: 0 };

      // Roll up everything under this HOD cleanly
      let teamBooked = s.bookedRevenue;
      let teamBookedExcl = s.bookedRevenueExclGst;
      let teamReceived = s.receivedRevenue;
      let teamReceivedExcl = s.receivedRevenueExclGst;
      let teamPending = s.pendingReceivables;
      let teamPendingExcl = s.pendingReceivablesExclGst;
      let teamTarget = target;
      let teamClosedCount = s.dealsClosedCount;
      let teamTotalCount = s.totalDealsCount;
      let teamActiveStaff = att.status === "ACTIVE" ? 1 : 0;
      let teamTotalStaff = 1;

      const fullRoster: BentoRosterMember[] = [
        {
          id: hod.id,
          employeeId: hod.employeeId,
          name: `${hod.firstName} ${hod.lastName}`.trim(),
          designation: hod.designation || "Head of Department",
          branch: branchDef.name,
          tier: "TL",
          attendanceStatus: att.status,
          isOnline: hod.isOnline,
          bookedRevenue: Math.round(s.bookedRevenue),
          targetAmount: Math.round(target),
          attainmentRate: target > 0 ? Math.round((s.bookedRevenue / target) * 100) : 0,
          avatarUrl: hod.avatarUrl,
        },
      ];

      const hodTls = isPrimaryHod ? tlNodeList : [];
      for (const tl of hodTls) {
        teamBooked += tl.teamBookedRevenue;
        teamBookedExcl += tl.teamBookedRevenueExclGst || Math.round(tl.teamBookedRevenue / 1.18);
        teamReceived += tl.teamReceivedRevenue;
        teamReceivedExcl += tl.teamReceivedRevenueExclGst || Math.round(tl.teamReceivedRevenue / 1.18);
        teamPending += tl.teamPendingReceivables;
        teamPendingExcl += tl.teamPendingReceivablesExclGst || Math.round(tl.teamPendingReceivables / 1.18);
        teamTarget += tl.teamTargetAmount;
        teamClosedCount += tl.teamDealsClosedCount;
        teamTotalCount += tl.teamTotalDealsCount;
        teamTotalStaff += tl.teamTotalStaffCount;
        teamActiveStaff += tl.teamActiveStaffCount;

        for (const member of tl.subordinateRoster) {
          if (!fullRoster.some((r) => r.id === member.id)) {
            fullRoster.push(member);
          }
        }
      }

      if (isPrimaryHod) {
        // Add any direct TMs not under TL
        for (const tm of tmMap.values()) {
          if (!fullRoster.some((r) => r.id === tm.id)) {
            teamBooked += tm.bookedRevenue;
            teamBookedExcl += tm.bookedRevenueExclGst || Math.round(tm.bookedRevenue / 1.18);
            teamReceived += tm.receivedRevenue;
            teamReceivedExcl += tm.receivedRevenueExclGst || Math.round(tm.receivedRevenue / 1.18);
            teamPending += tm.pendingReceivables;
            teamPendingExcl += tm.pendingReceivablesExclGst || Math.round(tm.pendingReceivables / 1.18);
            teamTarget += tm.targetAmount;
            teamClosedCount += tm.dealsClosedCount;
            teamTotalCount += tm.totalDealsCount;
            teamTotalStaff += 1;
            if (tm.attendanceStatus === "ACTIVE") teamActiveStaff += 1;

            fullRoster.push({
              id: tm.id,
              employeeId: tm.employeeId,
              name: tm.name,
              designation: tm.designation,
              branch: branchDef.name,
              tier: "TM",
              attendanceStatus: tm.attendanceStatus,
              isOnline: tm.isOnline,
              bookedRevenue: tm.bookedRevenue,
              targetAmount: tm.targetAmount,
              attainmentRate: tm.attainmentRate,
              avatarUrl: tm.avatarUrl,
            });
          }
        }
      }

      const teamAttainment =
        teamTarget > 0 ? Math.round((teamBooked / teamTarget) * 100) : 0;

      const hodCallStats = callStatsMap.get(hod.id);
      const hodDailyCalls = (hodCallStats?.dailyCalls || 0) + fullRoster.filter((r) => r.id !== hod.id).reduce((sum, r) => sum + (callStatsMap.get(r.id)?.dailyCalls || 0), 0);
      const hodDailyTt = Number(((hodCallStats?.dailyTalkTimeMinutes || 0) + fullRoster.filter((r) => r.id !== hod.id).reduce((sum, r) => sum + (callStatsMap.get(r.id)?.dailyTalkTimeMinutes || 0), 0)).toFixed(2));
      const hodMonthlyCalls = (hodCallStats?.monthlyCalls || 0) + fullRoster.filter((r) => r.id !== hod.id).reduce((sum, r) => sum + (callStatsMap.get(r.id)?.monthlyCalls || 0), 0);
      const hodMonthlyTt = Number(((hodCallStats?.monthlyTalkTimeMinutes || 0) + fullRoster.filter((r) => r.id !== hod.id).reduce((sum, r) => sum + (callStatsMap.get(r.id)?.monthlyTalkTimeMinutes || 0), 0)).toFixed(2));

      const hodNode: BentoHODData = {
        id: hod.id,
        employeeId: hod.employeeId,
        name: `${hod.firstName} ${hod.lastName}`.trim(),
        email: hod.workEmail,
        avatarUrl: hod.avatarUrl,
        designation: hod.designation || "Head of Department",
        department: hod.department || "Sales",
        branch: branchDef.name,
        systemRole: hod.systemRole,
        personalBookedRevenue: s.bookedRevenue,
        personalBookedRevenueExclGst: s.bookedRevenueExclGst,
        personalDealsWon: s.dealsClosedCount,
        teamBookedRevenue: teamBooked,
        teamBookedRevenueExclGst: teamBookedExcl,
        teamReceivedRevenue: teamReceived,
        teamReceivedRevenueExclGst: teamReceivedExcl,
        teamPendingReceivables: teamPending,
        teamPendingReceivablesExclGst: teamPendingExcl,
        teamTargetAmount: teamTarget,
        teamAttainmentRate: teamAttainment,
        teamActiveStaffCount: teamActiveStaff,
        teamTotalStaffCount: teamTotalStaff,
        teamDealsClosedCount: teamClosedCount,
        teamTotalDealsCount: teamTotalCount,
        attendanceStatus: att.status,
        isOnline: hod.isOnline,
        activeHoursToday: att.hours,
        formattedActiveHours: formatHoursToHHMM(att.hours),
        monthlyAttendanceRate: attRate,
        dailyCalls: hodDailyCalls,
        dailyTalkTimeMinutes: hodDailyTt,
        monthlyCalls: hodMonthlyCalls,
        monthlyTalkTimeMinutes: hodMonthlyTt,
        details: {
          employeeId: hod.employeeId,
          branch: branchDef.name,
          employmentType: hod.employmentType || "Full-Time",
          dateOfJoining: hod.dateOfJoining
            ? new Date(hod.dateOfJoining).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })
            : "—",
          shift: "Executive Shift (09:00 AM - 07:00 PM)",
          casualLeaveRemaining: leaves.casual,
          sickLeaveRemaining: leaves.sick,
          monthlyTarget: target,
          commissionSplit: "Standard 50/50 Partner Commission Split Active",
        },
        teamLeaders: hodTls,
        subordinateRoster: fullRoster,
        activityTimeline: generateActivityBars(teamBooked, teamTotalCount),
        recentMilestones: generateRecentMilestones(
          s.deals,
          `${hod.firstName} ${hod.lastName}`,
          hod.avatarUrl
        ),
        recentDeals: s.deals,
        crmSalesTelemetry: computeScopeCrmTelemetry(
          new Set([hod.id, ...fullRoster.map((r) => r.id)])
        ),
      };

      hodNodeList.push(hodNode);
    }

    // Reconciled Branch Aggregation directly from deduplicated period Deals (zero double-counting across branches)
    const branchKey = branchDef.id as CanonicalBranchKey;
    const canonBranch = dedupedSummary.byBranch[branchKey];
    const branchBooked = Math.round(canonBranch.booked);
    const branchBookedExcl = Math.round(canonBranch.bookedExclGst);
    const branchReceived = Math.round(canonBranch.received);
    const branchReceivedExcl = Math.round(canonBranch.receivedExclGst);
    const branchPending = Math.round(canonBranch.pending);
    const branchPendingExcl = Math.round(branchPending / 1.18);

    let branchTarget = 0;
    for (const emp of branchEmps) {
      branchTarget += computeEmployeePeriodTarget(
        emp.id,
        emp.monthlyTarget,
        monthsInRange,
        salesTargetMap
      );
    }
    branchTarget = Math.round(branchTarget);

    const branchClosed = hodNodeList.reduce((sum, h) => sum + h.teamDealsClosedCount, 0);
    const branchTotalDeals = Math.round(canonBranch.dealCount * 10) / 10;
    const branchActiveStaff = branchEmps.filter(
      (e) =>
        (attendanceTodayMap.get(e.id)?.status ||
          (e.isOnline ? "ACTIVE" : "CLOCKED_OUT")) === "ACTIVE"
    ).length;

    const branchRecentDeals: BentoDealItem[] = [];
    for (const h of hodNodeList) {
      for (const d of h.recentDeals) {
        if (!branchRecentDeals.some((rd) => rd.id === d.id)) {
          branchRecentDeals.push(d);
        }
      }
    }

    const branchTotalStaff = branchEmps.length;
    const branchAttPercent = branchTotalStaff > 0
      ? Math.round((branchActiveStaff / branchTotalStaff) * 100)
      : 0;
    const branchAttainment =
      branchTarget > 0
        ? Math.round((branchBooked / branchTarget) * 1000) / 10
        : branchBooked > 0
          ? 100
          : 0;

    const branchPayments = allPaymentsList.filter(
      (p) => normalizeBranchKey(p.deal?.assignedEmployee?.branch) === branchKey
    );
    const branchDealsForCol = dealsInPeriod.filter((d) => {
      const shares = getDealOwnerShares(d);
      if (shares.length === 0) return branchKey === "ahmedabad";
      return employeeBranchMap.get(shares[0].employeeId) === branchKey;
    });

    const branchData: BentoBranchData = {
      id: branchDef.id,
      name: branchDef.name,
      code: branchDef.code,
      activeStaffCount: branchActiveStaff,
      totalStaffCount: branchTotalStaff,
      attendancePercent: branchAttPercent,
      bookedRevenue: branchBooked,
      bookedRevenueExclGst: branchBookedExcl,
      receivedRevenue: branchReceived,
      receivedRevenueExclGst: branchReceivedExcl,
      pendingReceivables: branchPending,
      pendingReceivablesExclGst: branchPendingExcl,
      targetAmount: branchTarget,
      attainmentRate: branchAttainment,
      dealsClosedCount: branchClosed,
      totalDealsCount: branchTotalDeals,
      hods: hodNodeList,
      activityTimeline: generateActivityBars(branchBooked, branchTotalDeals),
      weeklyRevenueTimeline: generateWeeklyRevenueTimeline(
        branchPayments,
        branchDealsForCol,
        bounds
      ),
      targetTracker: {
        targetAmount: branchTarget,
        achievedRevenue: branchBooked,
        shortfallAmount: Math.max(0, branchTarget - branchBooked),
        attainmentRate: branchAttainment,
      },
      recentMilestones: generateRecentMilestones(branchRecentDeals, `${branchDef.name} Branch`),
      recentDeals: branchRecentDeals,
      crmSalesTelemetry: computeScopeCrmTelemetry(
        new Set(branchEmps.map((e) => e.id))
      ),
    };

    branchDataList.push(branchData);

    // Populate search lookup
    for (const h of hodNodeList) {
      allEmployeesLookup.push({
        id: h.id,
        employeeId: h.employeeId,
        name: h.name,
        designation: h.designation,
        branch: branchDef.name,
        systemRole: h.systemRole,
        branchId: branchDef.id,
        hodId: h.id,
        tier: "HOD",
        avatarUrl: h.avatarUrl,
      });

      for (const tl of h.teamLeaders) {
        if (!allEmployeesLookup.some((x) => x.id === tl.id)) {
          allEmployeesLookup.push({
            id: tl.id,
            employeeId: tl.employeeId,
            name: tl.name,
            designation: tl.designation,
            branch: branchDef.name,
            systemRole: tl.systemRole,
            branchId: branchDef.id,
            hodId: h.id,
            tlId: tl.id,
            tier: "TL",
            avatarUrl: tl.avatarUrl,
          });
        }

        for (const tm of tl.teamMembers) {
          if (!allEmployeesLookup.some((x) => x.id === tm.id)) {
            allEmployeesLookup.push({
              id: tm.id,
              employeeId: tm.employeeId,
              name: tm.name,
              designation: tm.designation,
              branch: branchDef.name,
              systemRole: tm.systemRole,
              branchId: branchDef.id,
              hodId: h.id,
              tlId: tl.id,
              tier: "TM",
              avatarUrl: tm.avatarUrl,
            });
          }
        }
      }
    }
  }

  // Company-wide roll up across all branches
  let totalBooked = 0;
  let totalBookedExcl = 0;
  let totalReceived = 0;
  let totalReceivedExcl = 0;
  let totalPending = 0;
  let totalPendingExcl = 0;
  let totalTarget = 0;
  let totalClosed = 0;
  let totalDeals = 0;
  let totalActive = 0;
  let totalStaff = 0;
  const companyRecentDeals: BentoDealItem[] = [];

  for (const b of branchDataList) {
    totalBooked += b.bookedRevenue;
    totalBookedExcl += (b.bookedRevenueExclGst || Math.round(b.bookedRevenue / 1.18));
    totalReceived += b.receivedRevenue;
    totalReceivedExcl += (b.receivedRevenueExclGst || Math.round(b.receivedRevenue / 1.18));
    totalPending += b.pendingReceivables;
    totalPendingExcl += (b.pendingReceivablesExclGst || Math.round(b.pendingReceivables / 1.18));
    totalTarget += b.targetAmount;
    totalClosed += b.dealsClosedCount;
    totalDeals += b.totalDealsCount;
    totalActive += b.activeStaffCount;
    totalStaff += b.totalStaffCount;
    for (const d of b.recentDeals) {
      if (!companyRecentDeals.some((cd) => cd.id === d.id)) {
        companyRecentDeals.push(d);
      }
    }
  }

  const companyAttainment =
    totalTarget > 0
      ? Math.round((totalBooked / totalTarget) * 1000) / 10
      : totalBooked > 0
        ? 100
        : 0;
  const companyAttPercent =
    totalStaff > 0 ? Math.round((totalActive / totalStaff) * 100) : 0;

  const companyWeeklyTimeline = generateWeeklyRevenueTimeline(
    allPaymentsList,
    dealsInPeriod,
    bounds
  );

  const company: BentoCompanyRollUp = {
    name: "All Branches",
    bookedRevenue: totalBooked,
    bookedRevenueExclGst: totalBookedExcl,
    receivedRevenue: totalReceived,
    receivedRevenueExclGst: totalReceivedExcl,
    pendingReceivables: totalPending,
    pendingReceivablesExclGst: totalPendingExcl,
    targetAmount: totalTarget,
    attainmentRate: companyAttainment,
    dealsClosedCount: totalClosed,
    totalDealsCount: totalDeals,
    activeStaffCount: totalActive,
    totalStaffCount: totalStaff,
    attendancePercent: companyAttPercent,
    activityTimeline: generateActivityBars(totalBooked, totalDeals),
    weeklyRevenueTimeline: companyWeeklyTimeline,
    targetTracker: {
      targetAmount: totalTarget,
      achievedRevenue: totalBooked,
      shortfallAmount: Math.max(0, totalTarget - totalBooked),
      attainmentRate: companyAttainment,
    },
    recentMilestones: generateRecentMilestones(companyRecentDeals, "BharatEdge Enterprise"),
    recentDeals: companyRecentDeals,
    crmSalesTelemetry: computeScopeCrmTelemetry(null),
  };

  const funnel3D: BentoFunnelStage[] = [
    {
      stageId: "LEADS",
      label: "Leads Flow",
      count: leadsCount,
      gradient: "from-blue-600 via-indigo-600 to-indigo-700",
    },
    {
      stageId: "PROSPECTS",
      label: "Master Prospects",
      count: prospectsCount,
      gradient: "from-sky-500 via-blue-500 to-indigo-600",
    },
    {
      stageId: "QUOTATIONS",
      label: "Quotation Issued",
      count: quotationsCount,
      gradient: "from-indigo-500 via-purple-500 to-violet-600",
    },
    {
      stageId: "PAYMENTS",
      label: "Payment Collected",
      count: paymentsCount,
      gradient: "from-purple-500 via-fuchsia-500 to-purple-600",
    },
    {
      stageId: "DEALS",
      label: "Booked Deals",
      count: dealsCount,
      gradient: "from-fuchsia-500 via-pink-500 to-rose-500",
    },
    {
      stageId: "OPERATIONS",
      label: "Operation Executed",
      count: executedOpsCount,
      gradient: "from-pink-500 via-rose-500 to-rose-600",
    },
    {
      stageId: "QUALITY",
      label: "Quality Audit Passed",
      count: qaPassedCount,
      gradient: "from-rose-400 via-pink-400 to-rose-500",
    },
  ];

  const salesTeamMembers = allEmployees.filter((emp) => {
    const dept = (emp.department || "").toLowerCase();
    return (
      dept.includes("sales") ||
      emp.systemRole === "TEAM_MEMBER" ||
      emp.systemRole === "TEAM_LEADER" ||
      emp.systemRole === "HOD"
    );
  });

  const todayY = Number(todayBounds.endDateStr.slice(0, 4));
  const todayM = Number(todayBounds.endDateStr.slice(5, 7));
  const todayD = Number(todayBounds.endDateStr.slice(8, 10));
  const yesterdayStr = addDaysToIstDate(todayY, todayM, todayD, -1).dateStr;
  const rolling7StartStr = addDaysToIstDate(todayY, todayM, todayD, -6).dateStr;
  const istDow = (new Date(Date.UTC(todayY, todayM - 1, todayD)).getUTCDay() + 6) % 7;
  const currentWeekStartStr = addDaysToIstDate(todayY, todayM, todayD, -istDow).dateStr;
  const currentMonthPrefix = `${todayY}-${String(todayM).padStart(2, "0")}`;

  const zeroRevenueSalesTeam: BentoZeroRevenueMember[] = [];
  const bdmPerformanceTable: BentoBdmPerformanceRow[] = [];

  for (const emp of salesTeamMembers) {
    const empPayments = allPaymentsList.filter(
      (p) => p.deal?.assignedEmployeeId === emp.id || p.deal?.partnerBdmId === emp.id
    );
    const empRecentDeals = allRecentDeals.filter(
      (d) => d.assignedEmployeeId === emp.id || d.partnerBdmId === emp.id
    );

    const empWatchBounds = getIstBoundsForRange(
      "custom",
      addDaysToIstDate(todayY, todayM, todayD, -35).dateStr,
      todayBounds.endDateStr
    );
    const { dailyMap: empDailyCol } = computeDailyCollectionsMap(
      empPayments,
      empRecentDeals,
      empWatchBounds,
      { verifiedOnly: false }
    );

    let todayRev = 0;
    let yesterdayRev = 0;
    let thisWeekRev = 0;
    let weekRev = 0;
    let monthRev = 0;

    for (const [dayStr, stat] of empDailyCol.entries()) {
      if (dayStr === todayBounds.endDateStr) todayRev += stat.amount;
      if (dayStr === yesterdayStr) yesterdayRev += stat.amount;
      if (dayStr >= currentWeekStartStr) thisWeekRev += stat.amount;
      if (dayStr >= rolling7StartStr) weekRev += stat.amount;
      if (dayStr.startsWith(currentMonthPrefix)) monthRev += stat.amount;
    }

    const attStatus = attendanceTodayMap.get(emp.id)?.status || "CLOCKED_OUT";
    const tlObj = allEmployees.find((e) => e.id === emp.teamLeaderId);
    const tlName = tlObj ? `${tlObj.firstName} ${tlObj.lastName}`.trim() : "Direct Reporting";

    zeroRevenueSalesTeam.push({
      id: emp.id,
      name: `${emp.firstName} ${emp.lastName}`.trim(),
      email: emp.workEmail,
      avatarUrl: emp.avatarUrl,
      tlName,
      designation: emp.designation || "BDM / Sales Executive",
      branch: emp.branch || "Jaipur",
      attendanceStatus: attStatus,
      isOnline: emp.isOnline,
      todayRevenue: Math.round(todayRev),
      yesterdayRevenue: Math.round(yesterdayRev),
      thisWeekRevenue: Math.round(thisWeekRev),
      weeklyRevenue: Math.round(weekRev),
      monthlyRevenue: Math.round(monthRev),
    });

    const targetAmt = computeEmployeePeriodTarget(
      emp.id,
      emp.monthlyTarget,
      monthsInRange,
      salesTargetMap
    );
    const achievedRev = Math.round(empSalesMap.get(emp.id)?.bookedRevenue || 0);
    const attainRate =
      targetAmt > 0
        ? Math.round((achievedRev / targetAmt) * 1000) / 10
        : achievedRev > 0
          ? 100
          : 0;
    const shortfall = Math.max(0, targetAmt - achievedRev);

    const empCallStats = callStatsMap.get(emp.id);
    bdmPerformanceTable.push({
      id: emp.id,
      name: `${emp.firstName} ${emp.lastName}`.trim(),
      email: emp.workEmail,
      avatarUrl: emp.avatarUrl,
      tlName,
      branch: emp.branch || "Jaipur",
      targetAmount: Math.round(targetAmt),
      achievedRevenue: achievedRev,
      attainmentRate: attainRate,
      shortfallAmount: Math.round(shortfall),
      totalCalls: empCallStats?.monthlyCalls || 0,
      totalTT: empCallStats ? formatTalkTimeDisplay(empCallStats.monthlyTalkTimeMinutes) : "0m",
    });
  }

  const serviceAggMap: Record<
    string,
    { name: string; category: string; dealCount: number; totalRevenue: number }
  > = {};
  for (const deal of dealsInPeriod) {
    for (const ds of deal.services) {
      const sName = ds.serviceName || "General Service";
      const cat = ds.teamType || "General";
      if (!serviceAggMap[sName]) {
        serviceAggMap[sName] = { name: sName, category: cat, dealCount: 0, totalRevenue: 0 };
      }
      serviceAggMap[sName].dealCount += 1;
      serviceAggMap[sName].totalRevenue += Number(ds.totalPrice || 0);
    }
  }

  const totalServiceRev = Object.values(serviceAggMap).reduce((acc, s) => acc + s.totalRevenue, 0) || 1;
  const topRevenueServices: BentoTopRevenueService[] = Object.values(serviceAggMap)
    .sort((a, b) => b.totalRevenue - a.totalRevenue)
    .slice(0, 6)
    .map((s) => ({
      name: s.name,
      category: s.category,
      dealCount: s.dealCount,
      totalRevenue: Math.round(s.totalRevenue),
      sharePercentage: Math.round((s.totalRevenue / totalServiceRev) * 100),
    }));

  return {
    filter: {
      range: effectiveRange,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      label,
    },
    activePeriodTargetMonth: targetMonth,
    activePeriodTargetYear: targetYear,
    salesBdmsList,
    company,
    branches: branchDataList,
    allEmployeesLookup,
    funnel3D,
    weeklyRevenueTimeline: companyWeeklyTimeline,
    targetTracker: {
      targetAmount: totalTarget,
      achievedRevenue: totalBooked,
      shortfallAmount: Math.max(0, totalTarget - totalBooked),
      attainmentRate: companyAttainment,
    },
    teamPerformance: {
      zeroRevenueSalesTeam,
      bdmPerformanceTable,
      topRevenueServices,
    },
  };
}
