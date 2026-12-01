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

  const { startDate, endDate, label, effectiveRange } = await resolveDateFilter(
    params?.range || "monthly",
    params?.from,
    params?.to
  );

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const targetMonth = endDate.getMonth() + 1;
  const targetYear = endDate.getFullYear();

  // Parallel fetch from PostgreSQL Prisma
  const [
    allEmployees,
    dealsInPeriod,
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
    allDealServices,
    callStatsMap,
    salesTargetsInPeriod,
    quotationsInPeriod,
    crmDealsWithServices,
  ] = await Promise.all([
    db.employee.findMany({
      where: {
        systemRole: { not: SystemRole.SUPER_ADMIN }, // Exclude MD/SuperAdmin and bots from staff roster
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

    db.deal.findMany({
      where: {
        createdAt: { gte: startDate, lte: endDate },
      },
      include: {
        payments: {
          select: {
            id: true,
            receiptNumber: true,
            amount: true,
            status: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),

    db.deal.findMany({
      take: 20,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        dealNumber: true,
        title: true,
        companyName: true,
        value: true,
        totalValue: true,
        stage: true,
        assignedEmployeeId: true,
        partnerBdmId: true,
        createdAt: true,
      },
    }),

    db.paymentRecord.findMany({
      where: {
        createdAt: { gte: startDate, lte: endDate },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),

    db.attendance.findMany({
      where: {
        date: { gte: todayStart, lte: todayEnd },
      },
    }),

    db.attendance.findMany({
      where: {
        date: { gte: startDate, lte: endDate },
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
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.lead.count(),
    db.prospectRow.count(),
    db.quotation.count(),
    db.paymentRecord.count(),
    db.deal.count(),
    db.internalOperation.count({ where: { status: { in: ["COMPLETED", "EXECUTED"] } } }),
    db.deal.count({ where: { isQualityPassed: true } }),
    db.dealService.findMany({
      include: { deal: true },
    }),
    getAggregatedSalesCallStats({
      month: now.getMonth() + 1,
      year: now.getFullYear(),
      month: targetMonth,
      year: targetYear,
      startDate,
      endDate,
    }),
    db.salesTarget.findMany({
      where: { month: targetMonth, year: targetYear },
    }),
    db.quotation.findMany({
      where: { createdAt: { gte: startDate, lte: endDate } },
      select: { id: true, preparedById: true, createdAt: true },
    }),
    db.deal.findMany({
      where: {
        OR: [
          { bookingDate: { gte: startDate, lte: endDate } },
          { createdAt: { gte: startDate, lte: endDate } },
        ],
      },
      include: {
        services: true,
      },
    }),
  ]);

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

  // Distribute deals in active period
  for (const deal of dealsInPeriod) {
    const val = Number(deal.totalValue || deal.value || 0);
    const subTotal = (deal as any).subTotal ? Number((deal as any).subTotal) : 0;
    const valExcl = subTotal > 0 ? subTotal : Math.round(val / 1.18);
    const received = Number(deal.amountReceived || 0);
    const receivedExcl = Math.round(received / 1.18);
    const pending = Number(deal.amountPending || (deal.stage === "CLOSED_WON" ? 0 : val));
    const pendingExcl = Math.round(pending / 1.18);
    const isClosed = deal.stage === "CLOSED_WON";

    const item: BentoDealItem = {
      id: deal.id,
      dealNumber: deal.dealNumber || "DL",
      title: deal.title,
      companyName: deal.companyName || "Client Account",
      value: val,
      stage: deal.stage,
      isClosed,
      date: deal.createdAt.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
      }),
    };

    if (deal.assignedEmployeeId && empSalesMap.has(deal.assignedEmployeeId)) {
      const s = empSalesMap.get(deal.assignedEmployeeId)!;
      s.bookedRevenue += val;
      s.bookedRevenueExclGst += valExcl;
      s.receivedRevenue += received;
      s.receivedRevenueExclGst += receivedExcl;
      s.pendingReceivables += pending;
      s.pendingReceivablesExclGst += pendingExcl;
      s.totalDealsCount += 1;
      if (isClosed) s.dealsClosedCount += 1;
      s.deals.push(item);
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

  // 7-day Weekly Revenue timeline strictly from payment_records
  function generateWeeklyRevenueTimeline(payments: typeof allPaymentsList): BentoWeeklyRevenueDay[] {
    const day = now.getDay();
    const diffToMonday = (day + 6) % 7;
    const mondayThisWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday, 0, 0, 0, 0);

    const weeklyDays: BentoWeeklyRevenueDay[] = [];
    const daysOfWeek = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    let maxRevenue = -1;
    let peakIndex = -1;

    for (let i = 0; i < 7; i++) {
      const d = new Date(mondayThisWeek);
      d.setDate(mondayThisWeek.getDate() + i);
      const dayStr = d.toISOString().slice(0, 10);
      const dayLabel = daysOfWeek[i];
      const fullDateLabel = d.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });

      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
      const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

      const paymentsOnDay = payments.filter((p) => {
        const pDate = new Date(p.paymentDate || p.createdAt);
        return pDate >= dayStart && pDate <= dayEnd;
      });

      const dayAmount = paymentsOnDay.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const count = paymentsOnDay.length;

      if (dayAmount > maxRevenue && dayAmount > 0) {
        maxRevenue = dayAmount;
        peakIndex = i;
      }

      weeklyDays.push({
        date: dayStr,
        dayLabel,
        fullDateLabel,
        amount: dayAmount,
        paymentCount: count,
        isPeak: false,
      });
    }

    if (maxRevenue > 0 && peakIndex >= 0 && peakIndex < weeklyDays.length) {
      weeklyDays[peakIndex].isPeak = true;
    }

    return weeklyDays;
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

  // Filter CRM deals & payments strictly inside active period [startDate, endDate]
  const periodDealsTelemetry = crmDealsWithServices.filter((d) => {
    const dt = new Date(d.bookingDate || d.createdAt);
    return dt >= startDate && dt <= endDate;
  });

  const periodPaymentsTelemetry = allPaymentsList.filter((p) => {
    const dt = new Date(p.paymentDate || p.createdAt);
    return dt >= startDate && dt <= endDate;
  });

  const targetByEmpMap = new Map<string, number>();
  for (const t of salesTargetsInPeriod) {
    targetByEmpMap.set(t.bdmId, Number(t.targetAmount || 0));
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
      } else if (d.partnerBdmId) {
        if (d.assignedEmployeeId && scopeEmpIds.has(d.assignedEmployeeId)) factor += 0.5;
        if (scopeEmpIds.has(d.partnerBdmId)) factor += 0.5;
      } else if (d.assignedEmployeeId && scopeEmpIds.has(d.assignedEmployeeId)) {
        factor = 1.0;
      }

      if (factor > 0) {
        bookedDealAmount += Number(d.totalValue || d.value || 0) * factor;
        totalGst += Number(d.gstAmount || 0) * factor;
        totalWithoutGst += Number(d.subTotal || 0) * factor;
        receivedGst +=
          d.services.reduce((acc, s) => acc + Number(s.receivedGst || 0), 0) * factor;
        receivedWithoutGst +=
          d.services.reduce((acc, s) => acc + Number(s.receivedWithoutGst || 0), 0) * factor;
        totalOutsourceCost +=
          d.services.reduce((acc, s) => acc + Number(s.outsourceCost || 0), 0) * factor;
        achievedDealsCount += 1;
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
      const explicitTarget = targetByEmpMap.get(emp.id);
      targetAmount +=
        explicitTarget !== undefined ? explicitTarget : Number(emp.monthlyTarget || 0);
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
      achievedDealsCount,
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
    // Filter employees belonging to this branch
    const branchEmps = allEmployees.filter((e) => {
      const b = (e.branch || "").toLowerCase();
      if (branchDef.id === "ahmedabad") {
        return b.includes("ahmedabad");
      }
      return b.includes(branchDef.id);
    });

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
      const target = Number(tm.monthlyTarget || 0);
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
      const target = Number(tl.monthlyTarget || 0);
      const leaves = leaveMap.get(tl.id) || { casual: 0, sick: 0 };

      // Find TMs reporting to this TL
      const reportingTMs = Array.from(tmMap.values()).filter(
        (tm) => tm.tlId === tl.id || tmEmps.find((e) => e.id === tm.id)?.reportingManagerId === tl.id
      );

      // If no TMs explicitly assigned, assign unassigned TMs
      const assignedTMs = reportingTMs.length > 0 ? reportingTMs : Array.from(tmMap.values());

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

    // Build HOD Nodes
    const hodNodeList: BentoHODData[] = [];
    for (const hod of hodEmps) {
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
      const target = Number(hod.monthlyTarget || 0);
      const leaves = leaveMap.get(hod.id) || { casual: 0, sick: 0 };

      // Roll up everything under this HOD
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
          bookedRevenue: s.bookedRevenue,
          targetAmount: target,
          attainmentRate: target > 0 ? Math.round((s.bookedRevenue / target) * 100) : 0,
          avatarUrl: hod.avatarUrl,
        },
      ];

      for (const tl of tlNodeList) {
        teamBooked += tl.personalBookedRevenue;
        teamBookedExcl += (tl.personalBookedRevenueExclGst || Math.round(tl.personalBookedRevenue / 1.18));
        teamReceived += tl.teamReceivedRevenue;
        teamReceivedExcl += (tl.teamReceivedRevenueExclGst || Math.round(tl.teamReceivedRevenue / 1.18));
        teamPending += tl.teamPendingReceivables;
        teamPendingExcl += (tl.teamPendingReceivablesExclGst || Math.round(tl.teamPendingReceivables / 1.18));
        teamTarget += tl.details.monthlyTarget;
        teamClosedCount += tl.personalDealsWon;
        teamTotalCount += tl.teamTotalDealsCount;
        teamTotalStaff += tl.teamTotalStaffCount;
        teamActiveStaff += tl.teamActiveStaffCount;

        for (const member of tl.subordinateRoster) {
          if (!fullRoster.some((r) => r.id === member.id)) {
            fullRoster.push(member);
          }
        }
      }

      // Add any direct TMs not under TL
      for (const tm of tmMap.values()) {
        if (!fullRoster.some((r) => r.id === tm.id)) {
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
        teamLeaders: tlNodeList,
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

    // Branch Aggregation
    let branchBooked = 0;
    let branchBookedExcl = 0;
    let branchReceived = 0;
    let branchReceivedExcl = 0;
    let branchPending = 0;
    let branchPendingExcl = 0;
    let branchTarget = 0;
    let branchClosed = 0;
    let branchTotalDeals = 0;
    let branchActiveStaff = 0;
    const branchRecentDeals: BentoDealItem[] = [];

    for (const h of hodNodeList) {
      branchBooked += h.teamBookedRevenue;
      branchBookedExcl += (h.teamBookedRevenueExclGst || Math.round(h.teamBookedRevenue / 1.18));
      branchReceived += h.teamReceivedRevenue;
      branchReceivedExcl += (h.teamReceivedRevenueExclGst || Math.round(h.teamReceivedRevenue / 1.18));
      branchPending += h.teamPendingReceivables;
      branchPendingExcl += (h.teamPendingReceivablesExclGst || Math.round(h.teamPendingReceivables / 1.18));
      branchTarget += h.teamTargetAmount;
      branchClosed += h.teamDealsClosedCount;
      branchTotalDeals += h.teamTotalDealsCount;
      branchActiveStaff += h.teamActiveStaffCount;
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
      branchTarget > 0 ? Math.round((branchBooked / branchTarget) * 100) : 0;

    const branchPayments = allPaymentsList.filter(
      (p) => (p.deal?.assignedEmployee?.branch || "").toLowerCase() === branchDef.name.toLowerCase()
    );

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
      weeklyRevenueTimeline: generateWeeklyRevenueTimeline(branchPayments),
      targetTracker: {
        targetAmount: branchTarget,
        achievedRevenue: branchReceived,
        shortfallAmount: Math.max(0, branchTarget - branchReceived),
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
    totalTarget > 0 ? Math.round((totalBooked / totalTarget) * 100) : 0;
  const companyAttPercent =
    totalStaff > 0 ? Math.round((totalActive / totalStaff) * 100) : 0;

  const companyWeeklyTimeline = generateWeeklyRevenueTimeline(allPaymentsList);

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
      achievedRevenue: totalReceived,
      shortfallAmount: Math.max(0, totalTarget - totalReceived),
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

  const yesterdayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0, 0);
  const yesterdayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59, 59, 999);
  const dayOfWeek = (now.getDay() + 6) % 7; // Monday = 0, Sunday = 6
  const currentWeekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek, 0, 0, 0, 0);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7, 0, 0, 0, 0);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);

  const zeroRevenueSalesTeam: BentoZeroRevenueMember[] = [];
  const bdmPerformanceTable: BentoBdmPerformanceRow[] = [];

  for (const emp of salesTeamMembers) {
    const empPayments = allPaymentsList.filter(
      (p) => p.deal?.assignedEmployeeId === emp.id || p.deal?.partnerBdmId === emp.id
    );

    const todayRev = empPayments
      .filter((p) => {
        const d = new Date(p.paymentDate || p.createdAt);
        return d >= todayStart && d <= todayEnd;
      })
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const yesterdayRev = empPayments
      .filter((p) => {
        const isVerified = p.status === PaymentVerificationStatus.VERIFIED;
        const d = new Date(p.paymentDate || p.createdAt);
        return isVerified && d >= yesterdayStart && d <= yesterdayEnd;
      })
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const thisWeekRev = empPayments
      .filter((p) => {
        const isVerified = p.status === PaymentVerificationStatus.VERIFIED;
        const d = new Date(p.paymentDate || p.createdAt);
        return isVerified && (d >= currentWeekStart || d >= weekStart);
      })
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const weekRev = empPayments
      .filter((p) => {
        const d = new Date(p.paymentDate || p.createdAt);
        return d >= weekStart;
      })
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const monthRev = empPayments
      .filter((p) => {
        const d = new Date(p.paymentDate || p.createdAt);
        return d >= monthStart;
      })
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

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
      todayRevenue: todayRev,
      yesterdayRevenue: yesterdayRev,
      thisWeekRevenue: thisWeekRev,
      weeklyRevenue: weekRev,
      monthlyRevenue: monthRev,
    });

    const targetAmt = Number(emp.monthlyTarget || 0);
    const achievedRev = monthRev || Number(empSalesMap.get(emp.id)?.bookedRevenue || 0);
    const attainRate = targetAmt > 0 ? Math.round((achievedRev / targetAmt) * 100) : 0;
    const shortfall = Math.max(0, targetAmt - achievedRev);

    const empCallStats = callStatsMap.get(emp.id);
    bdmPerformanceTable.push({
      id: emp.id,
      name: `${emp.firstName} ${emp.lastName}`.trim(),
      email: emp.workEmail,
      avatarUrl: emp.avatarUrl,
      tlName,
      branch: emp.branch || "Jaipur",
      targetAmount: targetAmt,
      achievedRevenue: achievedRev,
      attainmentRate: attainRate,
      shortfallAmount: shortfall,
      totalCalls: empCallStats?.monthlyCalls || 0,
      totalTT: empCallStats ? formatTalkTimeDisplay(empCallStats.monthlyTalkTimeMinutes) : "0m",
    });
  }

  const serviceAggMap: Record<
    string,
    { name: string; category: string; dealCount: number; totalRevenue: number }
  > = {};
  for (const ds of allDealServices) {
    const sName = ds.serviceName || "General Service";
    const cat = ds.teamType || "General";
    if (!serviceAggMap[sName]) {
      serviceAggMap[sName] = { name: sName, category: cat, dealCount: 0, totalRevenue: 0 };
    }
    serviceAggMap[sName].dealCount += 1;
    serviceAggMap[sName].totalRevenue += Number(ds.totalPrice || 0);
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
      achievedRevenue: totalReceived,
      shortfallAmount: Math.max(0, totalTarget - totalReceived),
      attainmentRate: companyAttainment,
    },
    teamPerformance: {
      zeroRevenueSalesTeam,
      bdmPerformanceTable,
      topRevenueServices,
    },
  };
}
