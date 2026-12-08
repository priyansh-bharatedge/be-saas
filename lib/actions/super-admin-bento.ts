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
import {
  buildOrgHierarchyTree,
  normalizeDepartmentLabel,
  type OrgHodNode,
  type OrgTmNode,
} from "@/lib/dashboard/org-hierarchy";
import {
  buildEmployeeDepartmentTelemetry,
  type EmployeeDepartmentTelemetry,
} from "@/lib/dashboard/department-telemetry";
import { calculateNetWorkingDuration } from "@/lib/hrms/attendance-duration";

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
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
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
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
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
  departmentTelemetry?: EmployeeDepartmentTelemetry;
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
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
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
  departmentTelemetry?: EmployeeDepartmentTelemetry;
}

export interface BentoBMData {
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
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
  isOnline: boolean;
  teamLeaders: BentoTLData[];
  directMembers: BentoTMData[];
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
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
  isOnline: boolean;
  activeHoursToday: number;
  formattedActiveHours: string;
  monthlyAttendanceRate: number;
  dailyCalls?: number;
  dailyTalkTimeMinutes?: number;
  monthlyCalls?: number;
  monthlyTalkTimeMinutes?: number;
  details: BentoAccordionDetails;
  isSyntheticDeptNode?: boolean;
  subordinateCount?: number;
  branchManagers?: BentoBMData[];
  teamLeaders: BentoTLData[];
  directMembers?: BentoTMData[];
  unassignedMembers?: BentoTMData[];
  subordinateRoster: BentoRosterMember[];
  activityTimeline: BentoTimelineBar[];
  recentMilestones: BentoMilestone[];
  recentDeals: BentoDealItem[];
  crmSalesTelemetry?: BentoCrmSalesTelemetry;
  departmentTelemetry?: EmployeeDepartmentTelemetry;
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
  attendanceStatus: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT";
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
  onlineActiveCount?: number;
  inMeetingCount?: number;
  onBreakCount?: number;
  idleCount?: number;
  clockedOutCount?: number;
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
  departmentTelemetry?: EmployeeDepartmentTelemetry;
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
  onlineActiveCount?: number;
  inMeetingCount?: number;
  onBreakCount?: number;
  idleCount?: number;
  clockedOutCount?: number;
  totalStaffCount: number;
  attendancePercent: number;
  activityTimeline: BentoTimelineBar[];
  weeklyRevenueTimeline: BentoWeeklyRevenueDay[];
  targetTracker: BentoTargetTracker;
  recentMilestones: BentoMilestone[];
  recentDeals: BentoDealItem[];
  crmSalesTelemetry?: BentoCrmSalesTelemetry;
  departmentTelemetry?: EmployeeDepartmentTelemetry;
  hods?: BentoHODData[];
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
    department?: string;
    branch: string;
    systemRole: string;
    branchId: string;
    hodId?: string;
    tlId?: string;
    tier: "HOD" | "BM" | "TL" | "TM";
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

  const access = await hasDashboardAccess(user, "super_admin_command");
  if (!access.allowed) {
    throw new Error("Forbidden: Executive Command dashboard access required.");
  }

  const scope = buildExecutiveScopeFilters(
    await resolveExecutiveScopeEmployeeIds(user, access.dataScope)
  );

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

  const recentDealsWhere = getEffectiveDealWhere(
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
  );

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
    internalOpsInPeriod,
    leaveRequestsInPeriod,
  ] = await Promise.all([
    db.employee.findMany({
      where: scope
        ? {
            AND: [
              {
                systemRole: { not: SystemRole.SUPER_ADMIN },
                status: "ACTIVE",
              },
              scope.employee,
            ],
          }
        : {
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
        branchManagerId: true,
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
      where: scope ? scope.employee : undefined,
      select: {
        id: true,
        branch: true,
        systemRole: true,
      },
    }),

    db.deal.findMany({
      where: scope ? { AND: [effectiveDealWhere, scope.deal] } : effectiveDealWhere,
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
      where: scope ? { AND: [recentDealsWhere, scope.deal] } : recentDealsWhere,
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
      where: scope ? { AND: [effectivePaymentWhere, scope.payment] } : effectivePaymentWhere,
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    }),

    db.attendance.findMany({
      where: scope
        ? { AND: [{ date: todayBounds.dateColStart }, scope.attendance] }
        : { date: todayBounds.dateColStart },
      include: {
        sessions: { select: { startTime: true, endTime: true, status: true } },
        breaks: { select: { breakInAt: true, breakOutAt: true, durationMinutes: true } },
      },
    }),

    db.attendance.findMany({
      where: scope
        ? { AND: [{ date: { gte: dateColStart, lte: dateColEnd } }, scope.attendance] }
        : { date: { gte: dateColStart, lte: dateColEnd } },
    }),

    db.leaveBalance.findMany({
      where: scope ? scope.leaveBalance : undefined,
    }),
    db.paymentRecord.findMany({
      where: scope ? scope.payment : undefined,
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
    db.lead.count({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.lead] }
        : { createdAt: { gte: startDate, lte: endDate } },
    }),
    db.prospectRow.count({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.prospect] }
        : { createdAt: { gte: startDate, lte: endDate } },
    }),
    db.quotation.count({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.quotation] }
        : { createdAt: { gte: startDate, lte: endDate } },
    }),
    db.paymentRecord.count({
      where: scope ? { AND: [effectivePaymentWhere, scope.payment] } : effectivePaymentWhere,
    }),
    db.deal.count({
      where: scope ? { AND: [effectiveDealWhere, scope.deal] } : effectiveDealWhere,
    }),
    db.internalOperation.count({
      where: scope
        ? {
            AND: [
              effectiveOperationWhere,
              { status: { in: ["COMPLETED", "EXECUTED"] } },
              scope.operation,
            ],
          }
        : {
            AND: [
              effectiveOperationWhere,
              { status: { in: ["COMPLETED", "EXECUTED"] } },
            ],
          },
    }),
    db.deal.count({
      where: scope
        ? { AND: [effectiveDealWhere, { isQualityPassed: true }, scope.deal] }
        : { AND: [effectiveDealWhere, { isQualityPassed: true }] },
    }),
    getAggregatedSalesCallStats({
      month: targetMonth,
      year: targetYear,
      startDate,
      endDate,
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
    db.quotation.findMany({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.quotation] }
        : { createdAt: { gte: startDate, lte: endDate } },
      select: { id: true, preparedById: true, createdAt: true },
    }),
    db.internalOperation.findMany({
      where: scope ? { AND: [effectiveOperationWhere, scope.operation] } : effectiveOperationWhere,
      select: {
        id: true,
        stage: true,
        internalStage: true,
        status: true,
        qualityScore: true,
        assignedTlId: true,
        assignedTmId: true,
        caCs1Id: true,
        caCs2Id: true,
        assignedEmployeeIds: true,
      },
    }),
    db.leaveRequest.findMany({
      where: scope
        ? { AND: [{ createdAt: { gte: startDate, lte: endDate } }, scope.leave] }
        : { createdAt: { gte: startDate, lte: endDate } },
      select: {
        id: true,
        finalStatus: true,
      },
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
    { status: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT"; hours: number }
  >();
  const nowBento = new Date();

  for (const att of attendancesToday) {
    let status: "ACTIVE" | "MEETING_MODE" | "ON_BREAK" | "IDLE" | "CLOCKED_OUT" | "ON_LEAVE" | "ABSENT" = "CLOCKED_OUT";
    if (att.currentStatus === TrackerStatus.ACTIVE) status = "ACTIVE";
    else if (att.currentStatus === TrackerStatus.MEETING_MODE) status = "MEETING_MODE";
    else if (att.currentStatus === TrackerStatus.ON_BREAK) status = "ON_BREAK";
    else if (att.currentStatus === TrackerStatus.IDLE) status = "IDLE";
    else status = "CLOCKED_OUT";

    const liveHours = calculateNetWorkingDuration({
      clockInTime: att.clockInTime,
      clockOutTime: att.clockOutTime,
      currentStatus: att.currentStatus,
      sessions: att.sessions,
      breaks: att.breaks,
      totalBreakMinutes: att.totalBreakMinutes,
      storedTotalActiveHours: att.totalActiveHours,
      now: nowBento,
    }).netHours;

    attendanceTodayMap.set(att.employeeId, {
      status,
      hours: liveHours,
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

  type RosterEmp = (typeof allEmployees)[number];

  const isEmpOnline = (emp: { id: string; isOnline?: boolean }) => {
    const att = attendanceTodayMap.get(emp.id);
    if (att) {
      return att.status === "ACTIVE" || att.status === "MEETING_MODE";
    }
    return Boolean(emp.isOnline);
  };

  const totalPresentAcrossOrg = allEmployees.filter(isEmpOnline).length;

  function getTopServiceForIds(scopeIds: Set<string>): string | null {
    const revByService = new Map<string, number>();
    for (const d of periodDealsTelemetry) {
      let factor = 0;
      const shares = getDealOwnerShares(d);
      for (const sh of shares) {
        if (scopeIds.has(sh.employeeId)) factor += sh.factor;
      }
      if (factor <= 0) continue;
      for (const ds of d.services || []) {
        const sName = (ds.serviceName || "").trim();
        if (!sName) continue;
        revByService.set(
          sName,
          (revByService.get(sName) || 0) + Number(ds.totalPrice || 0) * factor
        );
      }
    }
    let bestName: string | null = null;
    let bestRev = -1;
    for (const [name, rev] of revByService.entries()) {
      if (rev > bestRev) {
        bestRev = rev;
        bestName = name;
      }
    }
    return bestName;
  }

  function convertOrgTreeToBentoHods(
    orgHods: OrgHodNode<RosterEmp>[],
    branchFallbackLabel: string
  ): BentoHODData[] {
    const buildTmNode = (
      tmOrg: OrgTmNode<RosterEmp>,
      parentId: string
    ): BentoTMData => {
      const tm = tmOrg.employee;
      const empBranchLabel = tm.branch || branchFallbackLabel;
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
      const tmScope = new Set([tm.id]);

      return {
        id: tm.id,
        employeeId: tm.employeeId,
        name: `${tm.firstName} ${tm.lastName}`.trim(),
        email: tm.workEmail,
        avatarUrl: tm.avatarUrl,
        designation: tm.designation || "Team Member",
        department: tmOrg.department,
        branch: empBranchLabel,
        systemRole: tm.systemRole,
        tlId: parentId,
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
        isOnline: isEmpOnline(tm),
        activeHoursToday: att.hours,
        formattedActiveHours: formatHoursToHHMM(att.hours),
        monthlyAttendanceRate: attRate,
        dailyCalls: tmCallStats?.dailyCalls || 0,
        dailyTalkTimeMinutes: tmCallStats?.dailyTalkTimeMinutes || 0,
        monthlyCalls: tmCallStats?.monthlyCalls || 0,
        monthlyTalkTimeMinutes: tmCallStats?.monthlyTalkTimeMinutes || 0,
        details: {
          employeeId: tm.employeeId,
          branch: empBranchLabel,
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
        crmSalesTelemetry: computeScopeCrmTelemetry(tmScope),
        departmentTelemetry: buildEmployeeDepartmentTelemetry({
          employeeIds: tmScope,
          department: tmOrg.department,
          designation: tm.designation,
          salesTarget: target,
          salesAchieved: s.bookedRevenue,
          salesDealsCount: s.totalDealsCount,
          topService: getTopServiceForIds(tmScope),
          operations: internalOpsInPeriod,
          deals: dealsInPeriodRaw,
          payments: periodPaymentsTelemetry,
          leaves: leaveRequestsInPeriod,
          totalActiveStaff: allEmployees.length,
          totalPresentToday: totalPresentAcrossOrg,
        }),
      };
    };

    const hodNodeList: BentoHODData[] = [];

    for (const hodOrg of orgHods) {
      const hodEmp = hodOrg.employee;
      const hodBranchLabel = hodEmp?.branch || hodOrg.branch || branchFallbackLabel;
      const hodDept = hodOrg.department;

      const buildTlNode = (
        tlOrg: (typeof orgHods)[number]["teamLeaders"][number]
      ): BentoTLData => {
        const tl = tlOrg.employee;
        const tlBranchLabel = tl.branch || hodBranchLabel;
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

        const assignedTMs: BentoTMData[] = tlOrg.teamMembers.map((tmOrg) =>
          buildTmNode(tmOrg, tl.id)
        );

        let teamBooked = s.bookedRevenue;
        let teamBookedExcl = s.bookedRevenueExclGst;
        let teamReceived = s.receivedRevenue;
        let teamReceivedExcl = s.receivedRevenueExclGst;
        let teamPending = s.pendingReceivables;
        let teamPendingExcl = s.pendingReceivablesExclGst;
        let teamTarget = target;
        let teamClosedCount = s.dealsClosedCount;
        let teamTotalCount = s.totalDealsCount;

        const roster: BentoRosterMember[] = [
          {
            id: tl.id,
            employeeId: tl.employeeId,
            name: `${tl.firstName} ${tl.lastName}`.trim(),
            designation: tl.designation || "Team Leader",
            branch: tlBranchLabel,
            tier: "TL",
            attendanceStatus: att.status,
            isOnline: isEmpOnline(tl),
            bookedRevenue: s.bookedRevenue,
            targetAmount: target,
            attainmentRate: target > 0 ? Math.round((s.bookedRevenue / target) * 100) : 0,
            avatarUrl: tl.avatarUrl,
          },
        ];

        for (const tm of assignedTMs) {
          teamBooked += tm.bookedRevenue;
          teamBookedExcl += tm.bookedRevenueExclGst || Math.round(tm.bookedRevenue / 1.18);
          teamReceived += tm.receivedRevenue;
          teamReceivedExcl += tm.receivedRevenueExclGst || Math.round(tm.receivedRevenue / 1.18);
          teamPending += tm.pendingReceivables;
          teamPendingExcl += tm.pendingReceivablesExclGst || Math.round(tm.pendingReceivables / 1.18);
          teamTarget += tm.targetAmount;
          teamClosedCount += tm.dealsClosedCount;
          teamTotalCount += tm.totalDealsCount;

          roster.push({
            id: tm.id,
            employeeId: tm.employeeId,
            name: tm.name,
            designation: tm.designation,
            branch: tm.branch,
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

        const tlCallStats = callStatsMap.get(tl.id);
        const tlDailyCalls =
          (tlCallStats?.dailyCalls || 0) +
          assignedTMs.reduce((sum, tm) => sum + (tm.dailyCalls || 0), 0);
        const tlDailyTt = Number(
          (
            (tlCallStats?.dailyTalkTimeMinutes || 0) +
            assignedTMs.reduce((sum, tm) => sum + (tm.dailyTalkTimeMinutes || 0), 0)
          ).toFixed(2)
        );
        const tlMonthlyCalls =
          (tlCallStats?.monthlyCalls || 0) +
          assignedTMs.reduce((sum, tm) => sum + (tm.monthlyCalls || 0), 0);
        const tlMonthlyTt = Number(
          (
            (tlCallStats?.monthlyTalkTimeMinutes || 0) +
            assignedTMs.reduce((sum, tm) => sum + (tm.monthlyTalkTimeMinutes || 0), 0)
          ).toFixed(2)
        );

        const tlScope = new Set(tlOrg.subtreeIds);
        const tlCrm = computeScopeCrmTelemetry(tlScope);

        return {
          id: tl.id,
          employeeId: tl.employeeId,
          name: `${tl.firstName} ${tl.lastName}`.trim(),
          email: tl.workEmail,
          avatarUrl: tl.avatarUrl,
          designation: tl.designation || "Team Leader",
          department: tlOrg.department,
          branch: tlBranchLabel,
          systemRole: tl.systemRole,
          hodId: hodOrg.id,
          personalBookedRevenue: s.bookedRevenue,
          personalBookedRevenueExclGst: s.bookedRevenueExclGst,
          personalDealsWon: s.dealsClosedCount,
          teamBookedRevenue: Math.round(teamBooked),
          teamBookedRevenueExclGst: Math.round(teamBookedExcl),
          teamReceivedRevenue: Math.round(teamReceived),
          teamReceivedRevenueExclGst: Math.round(teamReceivedExcl),
          teamPendingReceivables: Math.round(teamPending),
          teamPendingReceivablesExclGst: Math.round(teamPendingExcl),
          teamTargetAmount: Math.round(teamTarget),
          teamAttainmentRate: teamAttainment,
          teamActiveStaffCount: tlOrg.onlineCount,
          teamTotalStaffCount: tlOrg.totalStaffCount,
          teamDealsClosedCount: Math.round(teamClosedCount * 10) / 10,
          teamTotalDealsCount: Math.round(teamTotalCount * 10) / 10,
          attendanceStatus: att.status,
          isOnline: isEmpOnline(tl),
          activeHoursToday: att.hours,
          formattedActiveHours: formatHoursToHHMM(att.hours),
          monthlyAttendanceRate: attRate,
          dailyCalls: tlDailyCalls,
          dailyTalkTimeMinutes: tlDailyTt,
          monthlyCalls: tlMonthlyCalls,
          monthlyTalkTimeMinutes: tlMonthlyTt,
          details: {
            employeeId: tl.employeeId,
            branch: tlBranchLabel,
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
          crmSalesTelemetry: tlCrm,
          departmentTelemetry: buildEmployeeDepartmentTelemetry({
            employeeIds: tlScope,
            department: tlOrg.department,
            designation: tl.designation,
            salesTarget: teamTarget,
            salesAchieved: teamBooked,
            salesDealsCount: teamTotalCount,
            topService: getTopServiceForIds(tlScope),
            operations: internalOpsInPeriod,
            deals: dealsInPeriodRaw,
            payments: periodPaymentsTelemetry,
            leaves: leaveRequestsInPeriod,
            totalActiveStaff: allEmployees.length,
            totalPresentToday: totalPresentAcrossOrg,
          }),
        };
      };

      // Build nested Branch Manager nodes (tier between HOD and TL)
      const branchManagerNodes: BentoBMData[] = (hodOrg.branchManagers || []).map((bmOrg) => {
        const bm = bmOrg.employee;
        const bmBranchLabel = bm.branch || hodBranchLabel;
        const bmSales = empSalesMap.get(bm.id) || {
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
        const bmAtt = attendanceTodayMap.get(bm.id) || {
          status: bm.isOnline ? "ACTIVE" : "CLOCKED_OUT",
          hours: bm.isOnline ? 7.5 : 0,
        };
        const bmPersonalTarget = computeEmployeePeriodTarget(
          bm.id,
          bm.monthlyTarget,
          monthsInRange,
          salesTargetMap
        );
        const bmTls = bmOrg.teamLeaders.map(buildTlNode);
        const bmDirects = bmOrg.directMembers.map((m) => buildTmNode(m, bm.id));

        let bmBooked = bmSales.bookedRevenue;
        let bmBookedExcl = bmSales.bookedRevenueExclGst;
        let bmReceived = bmSales.receivedRevenue;
        let bmReceivedExcl = bmSales.receivedRevenueExclGst;
        let bmPending = bmSales.pendingReceivables;
        let bmPendingExcl = bmSales.pendingReceivablesExclGst;
        let bmTarget = bmPersonalTarget;
        let bmClosed = bmSales.dealsClosedCount;
        let bmTotal = bmSales.totalDealsCount;

        for (const tl of bmTls) {
          bmBooked += tl.teamBookedRevenue;
          bmBookedExcl += tl.teamBookedRevenueExclGst || Math.round(tl.teamBookedRevenue / 1.18);
          bmReceived += tl.teamReceivedRevenue;
          bmReceivedExcl += tl.teamReceivedRevenueExclGst || Math.round(tl.teamReceivedRevenue / 1.18);
          bmPending += tl.teamPendingReceivables;
          bmPendingExcl += tl.teamPendingReceivablesExclGst || Math.round(tl.teamPendingReceivables / 1.18);
          bmTarget += tl.teamTargetAmount;
          bmClosed += tl.teamDealsClosedCount;
          bmTotal += tl.teamTotalDealsCount;
        }
        for (const tm of bmDirects) {
          bmBooked += tm.bookedRevenue;
          bmBookedExcl += tm.bookedRevenueExclGst || Math.round(tm.bookedRevenue / 1.18);
          bmReceived += tm.receivedRevenue;
          bmReceivedExcl += tm.receivedRevenueExclGst || Math.round(tm.receivedRevenue / 1.18);
          bmPending += tm.pendingReceivables;
          bmPendingExcl += tm.pendingReceivablesExclGst || Math.round(tm.pendingReceivables / 1.18);
          bmTarget += tm.targetAmount;
          bmClosed += tm.dealsClosedCount;
          bmTotal += tm.totalDealsCount;
        }

        return {
          id: bm.id,
          employeeId: bm.employeeId,
          name: `${bm.firstName} ${bm.lastName}`.trim(),
          email: bm.workEmail,
          avatarUrl: bm.avatarUrl,
          designation: bm.designation || "Branch Manager",
          department: bmOrg.department,
          branch: bmBranchLabel,
          systemRole: bm.systemRole,
          hodId: hodOrg.id,
          teamBookedRevenue: Math.round(bmBooked),
          teamBookedRevenueExclGst: Math.round(bmBookedExcl),
          teamReceivedRevenue: Math.round(bmReceived),
          teamReceivedRevenueExclGst: Math.round(bmReceivedExcl),
          teamPendingReceivables: Math.round(bmPending),
          teamPendingReceivablesExclGst: Math.round(bmPendingExcl),
          teamTargetAmount: Math.round(bmTarget),
          teamAttainmentRate: bmTarget > 0 ? Math.round((bmBooked / bmTarget) * 100) : 0,
          teamActiveStaffCount: bmOrg.onlineCount,
          teamTotalStaffCount: bmOrg.totalStaffCount,
          teamDealsClosedCount: Math.round(bmClosed * 10) / 10,
          teamTotalDealsCount: Math.round(bmTotal * 10) / 10,
          attendanceStatus: bmAtt.status,
          isOnline: isEmpOnline(bm),
          teamLeaders: bmTls,
          directMembers: bmDirects,
        };
      });

      // Build nested TL nodes reporting directly to this HOD
      const tlNodeList: BentoTLData[] = hodOrg.teamLeaders.map(buildTlNode);

      const directMembers = hodOrg.directMembers.map((m) => buildTmNode(m, hodOrg.id));
      const unassignedMembers = hodOrg.unassignedMembers.map((m) =>
        buildTmNode(m, hodOrg.id)
      );

      // Personal stats (if real HOD employee exists; 0 if synthetic dept head)
      const hodSales = hodEmp
        ? empSalesMap.get(hodEmp.id) || {
            bookedRevenue: 0,
            bookedRevenueExclGst: 0,
            receivedRevenue: 0,
            receivedRevenueExclGst: 0,
            pendingReceivables: 0,
            pendingReceivablesExclGst: 0,
            dealsClosedCount: 0,
            totalDealsCount: 0,
            deals: [],
          }
        : {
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

      const hodAtt = hodEmp
        ? attendanceTodayMap.get(hodEmp.id) || {
            status: hodEmp.isOnline ? "ACTIVE" : "CLOCKED_OUT",
            hours: hodEmp.isOnline ? 7.5 : 0,
          }
        : { status: "ACTIVE" as const, hours: 0 };
      const hodAttRate = hodEmp ? attendanceRateMap.get(hodEmp.id) || 0 : 100;
      const hodPersonalTarget = hodEmp
        ? computeEmployeePeriodTarget(
            hodEmp.id,
            hodEmp.monthlyTarget,
            monthsInRange,
            salesTargetMap
          )
        : 0;
      const hodLeaves = hodEmp
        ? leaveMap.get(hodEmp.id) || { casual: 0, sick: 0 }
        : { casual: 0, sick: 0 };

      // Bottom-up roll-up across unique employee IDs in hodOrg.subtreeIds (zero double-counting)
      const subtreeIdSet = new Set(hodOrg.subtreeIds);
      let teamBooked = 0;
      let teamBookedExcl = 0;
      let teamReceived = 0;
      let teamReceivedExcl = 0;
      let teamPending = 0;
      let teamPendingExcl = 0;
      let teamTarget = 0;
      let teamClosedCount = 0;
      let teamTotalCount = 0;
      let hodDailyCalls = 0;
      let hodDailyTt = 0;
      let hodMonthlyCalls = 0;
      let hodMonthlyTt = 0;

      for (const empId of subtreeIdSet) {
        const empObj = allEmployees.find((e) => e.id === empId);
        const es = empSalesMap.get(empId);
        if (es) {
          teamBooked += es.bookedRevenue;
          teamBookedExcl += es.bookedRevenueExclGst;
          teamReceived += es.receivedRevenue;
          teamReceivedExcl += es.receivedRevenueExclGst;
          teamPending += es.pendingReceivables;
          teamPendingExcl += es.pendingReceivablesExclGst;
          teamClosedCount += es.dealsClosedCount;
          teamTotalCount += es.totalDealsCount;
        }
        if (empObj) {
          teamTarget += computeEmployeePeriodTarget(
            empObj.id,
            empObj.monthlyTarget,
            monthsInRange,
            salesTargetMap
          );
        }
        const cs = callStatsMap.get(empId);
        if (cs) {
          hodDailyCalls += cs.dailyCalls || 0;
          hodDailyTt += cs.dailyTalkTimeMinutes || 0;
          hodMonthlyCalls += cs.monthlyCalls || 0;
          hodMonthlyTt += cs.monthlyTalkTimeMinutes || 0;
        }
      }

      const fullRoster: BentoRosterMember[] = [];
      if (hodEmp) {
        fullRoster.push({
          id: hodEmp.id,
          employeeId: hodEmp.employeeId,
          name: hodOrg.name,
          designation: hodOrg.designation,
          branch: hodBranchLabel,
          tier: "HOD",
          attendanceStatus: hodAtt.status,
          isOnline: isEmpOnline(hodEmp),
          bookedRevenue: Math.round(hodSales.bookedRevenue),
          targetAmount: Math.round(hodPersonalTarget),
          attainmentRate:
            hodPersonalTarget > 0
              ? Math.round((hodSales.bookedRevenue / hodPersonalTarget) * 100)
              : 0,
          avatarUrl: hodEmp.avatarUrl,
        });
      }

      for (const bm of branchManagerNodes) {
        if (!fullRoster.some((r) => r.id === bm.id)) {
          fullRoster.push({
            id: bm.id,
            employeeId: bm.employeeId,
            name: bm.name,
            designation: bm.designation,
            branch: bm.branch,
            tier: "TL",
            attendanceStatus: bm.attendanceStatus,
            isOnline: bm.isOnline,
            bookedRevenue: bm.teamBookedRevenue,
            targetAmount: bm.teamTargetAmount,
            attainmentRate: bm.teamAttainmentRate,
            avatarUrl: bm.avatarUrl,
          });
        }
        for (const tl of bm.teamLeaders) {
          for (const member of tl.subordinateRoster) {
            if (!fullRoster.some((r) => r.id === member.id)) {
              fullRoster.push(member);
            }
          }
        }
        for (const dm of bm.directMembers) {
          if (!fullRoster.some((r) => r.id === dm.id)) {
            fullRoster.push({
              id: dm.id,
              employeeId: dm.employeeId,
              name: dm.name,
              designation: dm.designation,
              branch: dm.branch,
              tier: "TM",
              attendanceStatus: dm.attendanceStatus,
              isOnline: dm.isOnline,
              bookedRevenue: dm.bookedRevenue,
              targetAmount: dm.targetAmount,
              attainmentRate: dm.attainmentRate,
              avatarUrl: dm.avatarUrl,
            });
          }
        }
      }

      for (const tl of tlNodeList) {
        for (const member of tl.subordinateRoster) {
          if (!fullRoster.some((r) => r.id === member.id)) {
            fullRoster.push(member);
          }
        }
      }

      for (const m of [...directMembers, ...unassignedMembers]) {
        if (!fullRoster.some((r) => r.id === m.id)) {
          fullRoster.push({
            id: m.id,
            employeeId: m.employeeId,
            name: m.name,
            designation: m.designation,
            branch: m.branch,
            tier: "TM",
            attendanceStatus: m.attendanceStatus,
            isOnline: m.isOnline,
            bookedRevenue: m.bookedRevenue,
            targetAmount: m.targetAmount,
            attainmentRate: m.attainmentRate,
            avatarUrl: m.avatarUrl,
          });
        }
      }

      const teamAttainment =
        teamTarget > 0 ? Math.round((teamBooked / teamTarget) * 100) : 0;

      const hodRecentDeals =
        hodSales.deals.length > 0
          ? hodSales.deals
          : [
              ...branchManagerNodes.flatMap((bm) => bm.teamLeaders.flatMap((tl) => tl.recentDeals)),
              ...tlNodeList.flatMap((tl) => tl.recentDeals),
            ].slice(0, 8);

      const hodNode: BentoHODData = {
        id: hodOrg.id,
        employeeId: hodEmp?.employeeId || `DEPT-${hodDept.toUpperCase()}`,
        name: hodOrg.name,
        email: hodEmp?.workEmail || "",
        avatarUrl: hodEmp?.avatarUrl || null,
        designation: hodOrg.designation,
        department: hodDept,
        branch: hodBranchLabel,
        systemRole: hodOrg.systemRole,
        isSyntheticDeptNode: hodOrg.isSyntheticDeptNode,
        subordinateCount: hodOrg.subordinateCount,
        personalBookedRevenue: Math.round(hodSales.bookedRevenue),
        personalBookedRevenueExclGst: Math.round(hodSales.bookedRevenueExclGst),
        personalDealsWon: hodSales.dealsClosedCount,
        teamBookedRevenue: Math.round(teamBooked),
        teamBookedRevenueExclGst: Math.round(teamBookedExcl),
        teamReceivedRevenue: Math.round(teamReceived),
        teamReceivedRevenueExclGst: Math.round(teamReceivedExcl),
        teamPendingReceivables: Math.round(teamPending),
        teamPendingReceivablesExclGst: Math.round(teamPendingExcl),
        teamTargetAmount: Math.round(teamTarget),
        teamAttainmentRate: teamAttainment,
        teamActiveStaffCount: hodOrg.onlineCount,
        teamTotalStaffCount: hodOrg.totalStaffCount,
        teamDealsClosedCount: Math.round(teamClosedCount * 10) / 10,
        teamTotalDealsCount: Math.round(teamTotalCount * 10) / 10,
        attendanceStatus: hodAtt.status,
        isOnline: hodEmp ? isEmpOnline(hodEmp) : hodOrg.onlineCount > 0,
        activeHoursToday: hodAtt.hours,
        formattedActiveHours: formatHoursToHHMM(hodAtt.hours),
        monthlyAttendanceRate: hodAttRate,
        dailyCalls: hodDailyCalls,
        dailyTalkTimeMinutes: Number(hodDailyTt.toFixed(2)),
        monthlyCalls: hodMonthlyCalls,
        monthlyTalkTimeMinutes: Number(hodMonthlyTt.toFixed(2)),
        details: {
          employeeId: hodEmp?.employeeId || `DEPT-${hodDept.toUpperCase()}`,
          branch: hodBranchLabel,
          employmentType: hodEmp?.employmentType || "Full-Time",
          dateOfJoining: hodEmp?.dateOfJoining
            ? new Date(hodEmp.dateOfJoining).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })
            : "—",
          shift: "Executive Shift (09:00 AM - 07:00 PM)",
          casualLeaveRemaining: hodLeaves.casual,
          sickLeaveRemaining: hodLeaves.sick,
          monthlyTarget: Math.round(hodPersonalTarget),
          commissionSplit: "Standard 50/50 Partner Commission Split Active",
        },
        branchManagers: branchManagerNodes,
        teamLeaders: tlNodeList,
        directMembers,
        unassignedMembers,
        subordinateRoster: fullRoster,
        activityTimeline: generateActivityBars(teamBooked, teamTotalCount),
        recentMilestones: generateRecentMilestones(
          hodRecentDeals,
          hodOrg.name,
          hodEmp?.avatarUrl
        ),
        recentDeals: hodRecentDeals,
        crmSalesTelemetry: computeScopeCrmTelemetry(subtreeIdSet),
        departmentTelemetry: buildEmployeeDepartmentTelemetry({
          employeeIds: subtreeIdSet,
          department: hodDept,
          designation: hodOrg.designation,
          salesTarget: hodOrg.isSyntheticDeptNode ? teamTarget : hodPersonalTarget || teamTarget,
          salesAchieved: hodOrg.isSyntheticDeptNode ? teamBooked : hodSales.bookedRevenue || teamBooked,
          salesDealsCount: hodOrg.isSyntheticDeptNode ? teamTotalCount : hodSales.totalDealsCount || teamTotalCount,
          topService: getTopServiceForIds(subtreeIdSet),
          operations: internalOpsInPeriod,
          deals: dealsInPeriodRaw,
          payments: periodPaymentsTelemetry,
          leaves: leaveRequestsInPeriod,
          totalActiveStaff: allEmployees.length,
          totalPresentToday: totalPresentAcrossOrg,
        }),
      };

      hodNodeList.push(hodNode);
    }

    return hodNodeList;
  }

  const branchDataList: BentoBranchData[] = [];
  const allEmployeesLookup: SuperAdminBentoData["allEmployeesLookup"] = [];

  for (const branchDef of CORE_BRANCHES) {
    const branchEmps = allEmployees.filter(
      (e) => normalizeBranchKey(e.branch) === branchDef.id
    );

    const branchOrgTree = buildOrgHierarchyTree({
      employees: allEmployees,
      branchFilter: branchDef.id,
      isEmployeeOnline: isEmpOnline,
    });

    const hodNodeList = convertOrgTreeToBentoHods(
      branchOrgTree.hods,
      branchDef.name
    );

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
    let branchClosed = 0;
    for (const emp of branchEmps) {
      branchTarget += computeEmployeePeriodTarget(
        emp.id,
        emp.monthlyTarget,
        monthsInRange,
        salesTargetMap
      );
      branchClosed += empSalesMap.get(emp.id)?.dealsClosedCount || 0;
    }
    branchTarget = Math.round(branchTarget);
    branchClosed = Math.round(branchClosed * 10) / 10;

    const branchTotalDeals = Math.round(canonBranch.dealCount * 10) / 10;
    let branchOnlineActive = 0;
    let branchInMeeting = 0;
    let branchOnBreak = 0;
    let branchIdle = 0;
    let branchClockedOut = 0;
    for (const emp of branchEmps) {
      const att = attendanceTodayMap.get(emp.id);
      if (att?.status === "ACTIVE") branchOnlineActive++;
      else if (att?.status === "MEETING_MODE") branchInMeeting++;
      else if (att?.status === "ON_BREAK") branchOnBreak++;
      else if (att?.status === "IDLE") branchIdle++;
      else if (emp.isOnline) branchOnlineActive++;
      else branchClockedOut++;
    }
    const branchActiveStaff = branchOnlineActive + branchInMeeting;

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
      onlineActiveCount: branchOnlineActive,
      inMeetingCount: branchInMeeting,
      onBreakCount: branchOnBreak,
      idleCount: branchIdle,
      clockedOutCount: branchClockedOut,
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

    // Populate unified search lookup across all departments, HODs, TLs, Direct & Unassigned members
    for (const h of hodNodeList) {
      if (!h.isSyntheticDeptNode && !allEmployeesLookup.some((x) => x.id === h.id)) {
        allEmployeesLookup.push({
          id: h.id,
          employeeId: h.employeeId,
          name: h.name,
          designation: h.designation,
          department: normalizeDepartmentLabel(h.department),
          branch: branchDef.name,
          systemRole: h.systemRole,
          branchId: branchDef.id,
          hodId: h.id,
          tier: "HOD",
          avatarUrl: h.avatarUrl,
        });
      }

      for (const bm of h.branchManagers || []) {
        if (!allEmployeesLookup.some((x) => x.id === bm.id)) {
          allEmployeesLookup.push({
            id: bm.id,
            employeeId: bm.employeeId,
            name: bm.name,
            designation: bm.designation,
            department: normalizeDepartmentLabel(bm.department),
            branch: branchDef.name,
            systemRole: bm.systemRole,
            branchId: branchDef.id,
            hodId: h.id,
            tlId: bm.id,
            tier: "BM",
            avatarUrl: bm.avatarUrl,
          });
        }
        for (const tl of bm.teamLeaders) {
          if (!allEmployeesLookup.some((x) => x.id === tl.id)) {
            allEmployeesLookup.push({
              id: tl.id,
              employeeId: tl.employeeId,
              name: tl.name,
              designation: tl.designation,
              department: normalizeDepartmentLabel(tl.department),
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
                department: normalizeDepartmentLabel(tm.department),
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
        for (const tm of bm.directMembers) {
          if (!allEmployeesLookup.some((x) => x.id === tm.id)) {
            allEmployeesLookup.push({
              id: tm.id,
              employeeId: tm.employeeId,
              name: tm.name,
              designation: tm.designation,
              department: normalizeDepartmentLabel(tm.department),
              branch: branchDef.name,
              systemRole: tm.systemRole,
              branchId: branchDef.id,
              hodId: h.id,
              tier: "TM",
              avatarUrl: tm.avatarUrl,
            });
          }
        }
      }

      for (const tl of h.teamLeaders) {
        if (!allEmployeesLookup.some((x) => x.id === tl.id)) {
          allEmployeesLookup.push({
            id: tl.id,
            employeeId: tl.employeeId,
            name: tl.name,
            designation: tl.designation,
            department: normalizeDepartmentLabel(tl.department),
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
              department: normalizeDepartmentLabel(tm.department),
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

      for (const m of [...(h.directMembers || []), ...(h.unassignedMembers || [])]) {
        if (!allEmployeesLookup.some((x) => x.id === m.id)) {
          allEmployeesLookup.push({
            id: m.id,
            employeeId: m.employeeId,
            name: m.name,
            designation: m.designation,
            department: normalizeDepartmentLabel(m.department),
            branch: branchDef.name,
            systemRole: m.systemRole,
            branchId: branchDef.id,
            hodId: h.id,
            tier: "TM",
            avatarUrl: m.avatarUrl,
          });
        }
      }
    }
  }

  // Build All-Branches consolidated org tree (preserves cross-branch same-dept HOD -> TL links)
  const companyOrgTree = buildOrgHierarchyTree({
    employees: allEmployees,
    branchFilter: "all",
    isEmployeeOnline: isEmpOnline,
  });
  const companyHods = convertOrgTreeToBentoHods(companyOrgTree.hods, "All Branches");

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
  let totalOnlineActive = 0;
  let totalInMeeting = 0;
  let totalOnBreak = 0;
  let totalIdle = 0;
  let totalClockedOut = 0;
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
    totalOnlineActive += b.onlineActiveCount ?? 0;
    totalInMeeting += b.inMeetingCount ?? 0;
    totalOnBreak += b.onBreakCount ?? 0;
    totalIdle += b.idleCount ?? 0;
    totalClockedOut += b.clockedOutCount ?? 0;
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
    onlineActiveCount: totalOnlineActive,
    inMeetingCount: totalInMeeting,
    onBreakCount: totalOnBreak,
    idleCount: totalIdle,
    clockedOutCount: totalClockedOut,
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
    hods: companyHods,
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
