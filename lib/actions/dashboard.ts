"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getCrmUserScope } from "@/lib/auth/crm-scope";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import { requireDashboardAccess, requirePermission } from "@/lib/auth/permissions";
import { resolveAuthorizedViewAsUser } from "@/lib/auth/view-as";
import {
  salesTargetSchema,
  SalesTargetFormData,
  SalesKpiMetrics,
  BdmPerformanceSummary,
  TlTeamPerformance,
  AccountsDashboardMetrics,
  LegalDashboardMetrics,
  QualityDashboardMetrics,
  SalesPipelineSummary,
  OperationDrillItem,
  DashboardData,
} from "@/lib/validations/dashboard";
import {
  OperationStage,
  PaymentVerificationStatus,
  SalaryEntity,
  PaymentType,
  LegalStatus,
  Role,
} from "@prisma/client";
import { getAggregatedSalesCallStats } from "@/lib/hrms/sales-reports";
import { isClosedFunnelStatus } from "@/lib/hrms/sales-funnel";
import {
  computeEmployeePeriodTarget,
  ExecutiveDateRange,
  extractDealNumbers,
  formatIstDateStr,
  getDealOwnerShares,
  getEffectiveDealWhere,
  getEffectivePaymentWhere,
  getIstBoundsForRange,
  getIstMonthBounds,
  ResolvedIstDateRange,
  toIstParts,
} from "@/lib/dashboard/revenue";
import {
  buildOperationsMetrics,
  buildSalesTopServices,
  resolveScopedEmployees,
} from "@/lib/dashboard/crm-department-metrics";
import { normalizeTeamType, TEAM_TYPES } from "@/lib/validations/operation";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * Sets or updates monthly sales target for a BDM/CDM (Sales Head / HOD / Super Admin action)
 */
export async function upsertSalesTargetAction(
  raw: SalesTargetFormData
): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "dashboard", "canEdit");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getCrmUserScope(user);
    const userDept = (user.department || "").toLowerCase();
    const canSetTargets =
      scope.canManageAll ||
      isSuperAdminUser(user) ||
      (userDept.includes("sales") && (user.systemRole as any) === "HOD");

    if (!canSetTargets) {
      return {
        success: false,
        error: "Permission denied. Only Sales Head / HOD or Super Admin can set targets.",
      };
    }

    const parsed = salesTargetSchema.parse(raw);

    await db.salesTarget.upsert({
      where: {
        bdmId_month_year: {
          bdmId: parsed.bdmId,
          month: parsed.month,
          year: parsed.year,
        },
      },
      update: {
        targetAmount: parsed.targetAmount,
        targetDealsCount: parsed.targetDealsCount ?? 0,
        remarks: parsed.remarks || null,
        setById: user.id,
      },
      create: {
        bdmId: parsed.bdmId,
        month: parsed.month,
        year: parsed.year,
        targetAmount: parsed.targetAmount,
        targetDealsCount: parsed.targetDealsCount ?? 0,
        remarks: parsed.remarks || null,
        setById: user.id,
      },
    });

    // Synchronize baseline employees.monthlyTarget in PostgreSQL so public.employees in pgAdmin stays in sync
    const currentNow = new Date();
    if (parsed.month === currentNow.getMonth() + 1 && parsed.year === currentNow.getFullYear()) {
      await db.employee.update({
        where: { id: parsed.bdmId },
        data: { monthlyTarget: parsed.targetAmount },
      });
    }

    revalidatePath("/crm");
    revalidatePath("/crm/dashboard");
    revalidatePath("/admin");
    return { success: true };
  } catch (error: any) {
    console.error("[upsertSalesTargetAction Error]:", error);
    return { success: false, error: error.message || "Failed to set sales target." };
  }
}

/**
 * Retrieves dynamic role- & hierarchy-scoped department CRM dashboard metrics
 */
export async function getDashboardDataAction(params?: {
  range?: ExecutiveDateRange;
  from?: string;
  to?: string;
  month?: number;
  year?: number;
  scopeMode?: "auto" | "own" | "team" | "dept" | "all";
  targetDepartment?: string;
  targetTlId?: string;
  targetEmployeeId?: string;
  viewAsUserId?: string;
}): Promise<ActionResult<DashboardData>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requireDashboardAccess(user, "crm_department");
    if (!perm.allowed) return { success: false, error: perm.error };

    const viewAsContext = await resolveAuthorizedViewAsUser(user, params?.viewAsUserId);
    const effectiveUser = viewAsContext.effectiveUser;

    const userDept = (effectiveUser.department || "").toLowerCase();
    const systemRole = effectiveUser.systemRole || "TEAM_MEMBER";

    const nowParts = toIstParts(new Date());
    let bounds: ResolvedIstDateRange;
    if (params?.month && params?.year && !params?.range) {
      const mBounds = getIstMonthBounds(params.month, params.year);
      bounds = {
        ...mBounds,
        effectiveRange: "monthly",
        monthsInRange: [{ year: params.year, month: params.month }],
      };
    } else {
      bounds = getIstBoundsForRange(params?.range || "monthly", params?.from, params?.to);
    }

    const endParts = toIstParts(bounds.endDate);
    const selectedMonth = params?.month || endParts.month || nowParts.month;
    const selectedYear = params?.year || endParts.year || nowParts.year;

    const allEmployees = await db.employee.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        department: true,
        systemRole: true,
        reportingManagerId: true,
        teamLeaderId: true,
        monthlyTarget: true,
      },
      orderBy: { firstName: "asc" },
    });

    const { scopeInfo, allowedEmployeeIds, isAdminOrSuperAdmin } = resolveScopedEmployees({
      userId: effectiveUser.id,
      userRole: effectiveUser.role,
      userSystemRole: systemRole,
      userDepartment: effectiveUser.department || "Sales",
      allEmployees,
      requestedScopeMode: params?.scopeMode,
      requestedDepartment: params?.targetDepartment,
      requestedTlId: params?.targetTlId,
      requestedEmployeeId: params?.targetEmployeeId,
    });

    const isSalesDept = userDept.includes("sales");
    const isSalesHod = isAdminOrSuperAdmin || (isSalesDept && systemRole === "HOD");
    const isSalesTl = isSalesDept && systemRole === "TEAM_LEADER";
    const isSalesTm = isSalesDept && !isSalesHod && !isSalesTl;

    const scopedSet = allowedEmployeeIds ? new Set(allowedEmployeeIds) : null;
    const monthPairs = bounds.monthsInRange;
    const callDaysInPeriod = Math.max(
      1,
      Math.round((bounds.endDate.getTime() - bounds.startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1
    );

    const salesStaff = allEmployees.filter((e) =>
      e.department.toLowerCase().includes("sales")
    );

    const [
      allDeals,
      allPayments,
      allQuotations,
      salesTargets,
      allOperations,
      callStatsMap,
      scopedLeads,
      prospectRowsCount,
      scopedFunnelEntries,
    ] = await Promise.all([
      db.deal.findMany({
        where: getEffectiveDealWhere(bounds),
        include: {
          services: true,
          assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
          partnerBdm: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
      }),
      db.paymentRecord.findMany({
        where: getEffectivePaymentWhere(bounds),
        include: {
          client: { select: { name: true } },
          recordedBy: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
      }),
      db.quotation.findMany({
        where: {
          createdAt: { gte: bounds.startDate, lte: bounds.endDate },
        },
        select: {
          id: true,
          preparedById: true,
          grandTotal: true,
          createdAt: true,
        },
      }),
      db.salesTarget.findMany({
        where: {
          OR: monthPairs.map((p) => ({ month: p.month, year: p.year })),
        },
      }),
      db.internalOperation.findMany({
        where: {
          OR: [
            { projectAssignDate: { gte: bounds.dateColStart, lte: bounds.dateColEnd } },
            {
              projectAssignDate: null,
              createdAt: { gte: bounds.startDate, lte: bounds.endDate },
            },
            { deal: getEffectiveDealWhere(bounds) },
            { updatedAt: { gte: bounds.startDate, lte: bounds.endDate } },
            { completionDate: { gte: bounds.startDate, lte: bounds.endDate } },
          ],
        },
        include: {
          deal: {
            select: {
              id: true,
              dealNumber: true,
              companyName: true,
              bookingDate: true,
              createdAt: true,
            },
          },
          assignedTl: { select: { firstName: true, lastName: true } },
          assignedTm: { select: { firstName: true, lastName: true } },
        },
        orderBy: { updatedAt: "desc" },
      }),
      getAggregatedSalesCallStats({
        month: selectedMonth,
        year: selectedYear,
        startDate: bounds.startDate,
        endDate: bounds.endDate,
      }),
      db.lead.findMany({
        where: {
          createdAt: { gte: bounds.startDate, lte: bounds.endDate },
          ...(allowedEmployeeIds
            ? {
              OR: [
                { assignedEmployeeId: { in: allowedEmployeeIds } },
                { createdById: { in: allowedEmployeeIds } },
              ],
            }
            : {}),
        },
        select: { id: true, status: true },
      }),
      db.prospectRow.count({
        where: {
          createdAt: { gte: bounds.startDate, lte: bounds.endDate },
          ...(allowedEmployeeIds ? { assignedBdmId: { in: allowedEmployeeIds } } : {}),
        },
      }),
      db.salesFunnelEntry.findMany({
        where: {
          isOpenPool: false,
          ...(allowedEmployeeIds
            ? {
                OR: [
                  { bdmId: { in: allowedEmployeeIds } },
                  { sheet: { ownerBdmId: { in: allowedEmployeeIds } } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          status: true,
          followUpDate: true,
          isMissedFollowUp: true,
          importedAt: true,
        },
      }),
    ]);

    const salesTargetMap = new Map<string, number>();
    for (const t of salesTargets) {
      salesTargetMap.set(`${t.bdmId}_${t.year}_${t.month}`, Number(t.targetAmount || 0));
    }

    const activeBdmsList = salesStaff
      .filter((s) => !scopedSet || scopedSet.has(s.id))
      .map((s) => ({
        id: s.id,
        name: `${s.firstName} ${s.lastName}`.trim(),
        department: s.department,
      }));

    // 1. SALES METRICS
    const computeSingleBdmKpis = (bdmId: string): SalesKpiMetrics => {
      const bdmQuotations = allQuotations.filter((q) => q.preparedById === bdmId);
      const totalQuotations = bdmQuotations.length;

      const bdmPayments = allPayments.filter((p) => p.recordedById === bdmId);
      const totalPaymentRecords = bdmPayments.length;
      const totalRevenue = bdmPayments.reduce(
        (acc, p) => acc + Number(p.amount || 0),
        0
      );
      const verifiedRevenue = bdmPayments
        .filter((p) => p.status === PaymentVerificationStatus.VERIFIED)
        .reduce((acc, p) => acc + Number(p.amount || 0), 0);
      const unverifiedRevenue = bdmPayments
        .filter((p) => p.status === PaymentVerificationStatus.UNVERIFIED)
        .reduce((acc, p) => acc + Number(p.amount || 0), 0);

      const crmPendingCount = bdmPayments.filter(
        (p) => p.paymentType === PaymentType.FIRST_PAYMENT && !p.dealId
      ).length;

      let bookedDealAmount = 0;
      let totalGst = 0;
      let totalWithoutGst = 0;
      let receivedGst = 0;
      let receivedWithoutGst = 0;
      let receivedAmount = 0;
      let pendingAmount = 0;
      let totalOutsourceCost = 0;
      let achievedDealsCount = 0;

      for (const d of allDeals) {
        const shares = getDealOwnerShares(d);
        const matched = shares.find((s) => s.employeeId === bdmId);
        if (!matched) continue;

        const factor = matched.factor;
        const nums = extractDealNumbers(d);

        bookedDealAmount += nums.totalValue * factor;
        totalGst += nums.gstAmount * factor;
        totalWithoutGst += nums.subTotal * factor;
        receivedGst += nums.receivedGst * factor;
        receivedWithoutGst += nums.receivedWithoutGst * factor;
        receivedAmount += nums.amountReceived * factor;
        pendingAmount += nums.amountPending * factor;
        totalOutsourceCost += nums.outsourceCost * factor;
        achievedDealsCount += factor;
      }

      const staffMember = salesStaff.find((s) => s.id === bdmId);
      const targetAmount = computeEmployeePeriodTarget(
        bdmId,
        Number(staffMember?.monthlyTarget || 0),
        bounds.monthsInRange,
        salesTargetMap
      );
      const targetRecord = salesTargets.find(
        (t) => t.bdmId === bdmId && t.month === selectedMonth && t.year === selectedYear
      );
      const targetDealsCount = targetRecord?.targetDealsCount ?? 0;

      const achievedAmount = bookedDealAmount;
      const shortfallAmount = Math.max(0, targetAmount - achievedAmount);
      const achievementRate =
        targetAmount > 0
          ? Math.min(200, (achievedAmount / targetAmount) * 100)
          : achievedAmount > 0
            ? 100
            : 0;

      const callStats = callStatsMap.get(bdmId) || {
        dailyCalls: 0,
        dailyTalkTimeMinutes: 0,
        monthlyCalls: 0,
        monthlyTalkTimeMinutes: 0,
      };
      const periodTt = callStats.monthlyTalkTimeMinutes || 0;

      return {
        totalQuotations,
        totalPaymentRecords,
        totalRevenue,
        verifiedRevenue,
        unverifiedRevenue,
        crmPendingCount,
        bookedDealAmount,
        totalGst,
        totalWithoutGst,
        receivedGst,
        receivedWithoutGst,
        totalOutsourceCost,
        receivedAmount,
        pendingAmount,
        targetAmount,
        targetDealsCount,
        achievedAmount,
        achievedDealsCount,
        shortfallAmount,
        achievementRate: Math.round(achievementRate * 10) / 10,
        dailyCalls: callStats.dailyCalls,
        dailyTalkTimeMinutes: callStats.dailyTalkTimeMinutes,
        monthlyCalls: callStats.monthlyCalls,
        monthlyTalkTimeMinutes: periodTt,
        talkTimeHours: Math.round((periodTt / 60) * 10) / 10,
        avgDailyTalkTimeMinutes: Math.round((periodTt / callDaysInPeriod) * 10) / 10,
      };
    };

    const aggregateKpis = (kpisList: SalesKpiMetrics[]): SalesKpiMetrics => {
      const initial: SalesKpiMetrics = {
        totalQuotations: 0,
        totalPaymentRecords: 0,
        totalRevenue: 0,
        verifiedRevenue: 0,
        unverifiedRevenue: 0,
        crmPendingCount: 0,
        bookedDealAmount: 0,
        totalGst: 0,
        totalWithoutGst: 0,
        receivedGst: 0,
        receivedWithoutGst: 0,
        totalOutsourceCost: 0,
        receivedAmount: 0,
        pendingAmount: 0,
        targetAmount: 0,
        targetDealsCount: 0,
        achievedAmount: 0,
        achievedDealsCount: 0,
        shortfallAmount: 0,
        achievementRate: 0,
        dailyCalls: 0,
        dailyTalkTimeMinutes: 0,
        monthlyCalls: 0,
        monthlyTalkTimeMinutes: 0,
        talkTimeHours: 0,
        avgDailyTalkTimeMinutes: 0,
      };

      const result = kpisList.reduce((acc, curr) => ({
        totalQuotations: acc.totalQuotations + curr.totalQuotations,
        totalPaymentRecords: acc.totalPaymentRecords + curr.totalPaymentRecords,
        totalRevenue: acc.totalRevenue + curr.totalRevenue,
        verifiedRevenue: acc.verifiedRevenue + curr.verifiedRevenue,
        unverifiedRevenue: acc.unverifiedRevenue + curr.unverifiedRevenue,
        crmPendingCount: acc.crmPendingCount + curr.crmPendingCount,
        bookedDealAmount: acc.bookedDealAmount + curr.bookedDealAmount,
        totalGst: acc.totalGst + curr.totalGst,
        totalWithoutGst: acc.totalWithoutGst + curr.totalWithoutGst,
        receivedGst: acc.receivedGst + curr.receivedGst,
        receivedWithoutGst: acc.receivedWithoutGst + curr.receivedWithoutGst,
        totalOutsourceCost: acc.totalOutsourceCost + curr.totalOutsourceCost,
        receivedAmount: (acc.receivedAmount || 0) + (curr.receivedAmount || 0),
        pendingAmount: (acc.pendingAmount || 0) + (curr.pendingAmount || 0),
        targetAmount: acc.targetAmount + curr.targetAmount,
        targetDealsCount: (acc.targetDealsCount || 0) + (curr.targetDealsCount || 0),
        achievedAmount: acc.achievedAmount + curr.achievedAmount,
        achievedDealsCount: acc.achievedDealsCount + curr.achievedDealsCount,
        shortfallAmount: acc.shortfallAmount + curr.shortfallAmount,
        achievementRate: 0,
        dailyCalls: (acc.dailyCalls || 0) + (curr.dailyCalls || 0),
        dailyTalkTimeMinutes: Number(
          ((acc.dailyTalkTimeMinutes || 0) + (curr.dailyTalkTimeMinutes || 0)).toFixed(2)
        ),
        monthlyCalls: (acc.monthlyCalls || 0) + (curr.monthlyCalls || 0),
        monthlyTalkTimeMinutes: Number(
          ((acc.monthlyTalkTimeMinutes || 0) + (curr.monthlyTalkTimeMinutes || 0)).toFixed(2)
        ),
        talkTimeHours: 0,
        avgDailyTalkTimeMinutes: 0,
      }), initial);

      result.achievementRate =
        result.targetAmount > 0
          ? Math.round((result.achievedAmount / result.targetAmount) * 1000) / 10
          : result.achievedAmount > 0
            ? 100
            : 0;
      result.talkTimeHours = Math.round(((result.monthlyTalkTimeMinutes || 0) / 60) * 10) / 10;
      result.avgDailyTalkTimeMinutes =
        Math.round(((result.monthlyTalkTimeMinutes || 0) / callDaysInPeriod) * 10) / 10;

      return result;
    };

    const scopedSalesStaff = salesStaff.filter((s) => !scopedSet || scopedSet.has(s.id));
    const allBdmPerformance: BdmPerformanceSummary[] = scopedSalesStaff.map((staff) => {
      const manager = staff.reportingManagerId
        ? salesStaff.find((s) => s.id === staff.reportingManagerId)
        : null;

      return {
        bdmId: staff.id,
        bdmName: `${staff.firstName} ${staff.lastName}`.trim(),
        bdmEmail: staff.workEmail,
        tlId: staff.reportingManagerId || staff.teamLeaderId,
        tlName: manager ? `${manager.firstName} ${manager.lastName}`.trim() : null,
        metrics: computeSingleBdmKpis(staff.id),
      };
    });

    const tlStaff = scopedSalesStaff.filter(
      (s) => s.systemRole === "TEAM_LEADER" || s.systemRole === "HOD"
    );

    const teamsPerformance: TlTeamPerformance[] = tlStaff.map((tl) => {
      const teamMembers = allBdmPerformance.filter(
        (b) => b.tlId === tl.id || b.bdmId === tl.id
      );
      const teamTotals = aggregateKpis(teamMembers.map((m) => m.metrics));

      return {
        tlId: tl.id,
        tlName: `${tl.firstName} ${tl.lastName}`.trim(),
        teamMembers,
        teamTotals,
      };
    });

    const orgSummary = aggregateKpis(allBdmPerformance.map((b) => b.metrics));
    const personalMetrics = computeSingleBdmKpis(effectiveUser.id);

    let teamPerformance: TlTeamPerformance | undefined;
    if (isSalesTl || scopeInfo.selectedTlId !== "ALL") {
      const tlIdTarget = scopeInfo.selectedTlId !== "ALL" ? scopeInfo.selectedTlId : effectiveUser.id;
      teamPerformance = teamsPerformance.find((t) => t.tlId === tlIdTarget) || {
        tlId: tlIdTarget,
        tlName: effectiveUser.name || "My Team",
        teamMembers: allBdmPerformance,
        teamTotals: orgSummary,
      };
    }

    const scopedDeals = scopedSet
      ? allDeals.filter((d) =>
        getDealOwnerShares(d).some((s) => scopedSet.has(s.employeeId))
      )
      : allDeals;

    const topServices = buildSalesTopServices({
      deals: allDeals,
      allowedEmployeeIds,
    });

    const leadsByStatus: Record<string, number> = {};
    for (const l of scopedLeads) {
      leadsByStatus[l.status] = (leadsByStatus[l.status] || 0) + 1;
    }
    const todayIstStr = formatIstDateStr(new Date());
    let funnelDueTodayCount = 0;
    let funnelMissedCount = 0;
    let funnelConvertedCount = 0;
    let funnelEntriesCount = 0;

    for (const fe of scopedFunnelEntries) {
      const importedStr = formatIstDateStr(fe.importedAt);
      const fuStr = fe.followUpDate ? formatIstDateStr(fe.followUpDate) : null;
      const inRange =
        (importedStr >= bounds.startDateStr && importedStr <= bounds.endDateStr) ||
        (fuStr && fuStr >= bounds.startDateStr && fuStr <= bounds.endDateStr);
      if (inRange) funnelEntriesCount += 1;

      const isClosed = isClosedFunnelStatus(fe.status);
      if (!isClosed && fuStr === todayIstStr) funnelDueTodayCount += 1;
      if (!isClosed && (fe.isMissedFollowUp || (fuStr !== null && fuStr < todayIstStr))) {
        funnelMissedCount += 1;
      }
      if (fe.status === "Converted" && inRange) funnelConvertedCount += 1;
    }

    const scopedQuotations = scopedSet
      ? allQuotations.filter((q) => q.preparedById && scopedSet.has(q.preparedById))
      : allQuotations;

    const dealsByStage: Record<string, number> = {};
    for (const d of scopedDeals) {
      dealsByStage[d.stage] = (dealsByStage[d.stage] || 0) + 1;
    }

    const salesPipeline: SalesPipelineSummary = {
      leadsCount: scopedLeads.length,
      leadsByStatus,
      prospectRowsCount,
      funnelEntriesCount,
      funnelDueTodayCount,
      funnelMissedCount,
      funnelConvertedCount,
      quotationsCount: scopedQuotations.length,
      quotationsValue: scopedQuotations.reduce(
        (acc, q) => acc + Number(q.grandTotal || 0),
        0
      ),
      dealsTotalCount: scopedDeals.length,
      dealsByStage,
    };

    // 2. ACCOUNTS DASHBOARD COMPUTATION
    const scopedAccountsDeals =
      scopeInfo.mode === "OWN" || scopeInfo.mode === "TEAM" ? scopedDeals : allDeals;
    const scopedAccountsPayments =
      scopedSet && (scopeInfo.mode === "OWN" || scopeInfo.mode === "TEAM")
        ? allPayments.filter(
          (p) =>
            (p.recordedById && scopedSet.has(p.recordedById)) ||
            (p.verifiedById && scopedSet.has(p.verifiedById))
        )
        : allPayments;

    const totalDealsRevenue = scopedAccountsDeals.reduce(
      (acc, d) => acc + Number(d.totalValue || d.value || 0),
      0
    );
    const totalDealsReceived = scopedAccountsDeals.reduce(
      (acc, d) => acc + Number(d.amountReceived || 0),
      0
    );
    const totalDealsPending = scopedAccountsDeals.reduce(
      (acc, d) => acc + Number(d.amountPending || 0),
      0
    );
    const totalDealsGst = scopedAccountsDeals.reduce(
      (acc, d) => acc + Number(d.gstAmount || 0),
      0
    );
    const totalDealsWithoutGst = scopedAccountsDeals.reduce(
      (acc, d) => acc + Number(d.subTotal || 0),
      0
    );

    let totalDealsReceivedGst = 0;
    let totalDealsReceivedWithoutGst = 0;
    let totalDealsOutsource = 0;

    for (const d of scopedAccountsDeals) {
      for (const s of d.services) {
        totalDealsReceivedGst += Number(s.receivedGst || 0);
        totalDealsReceivedWithoutGst += Number(s.receivedWithoutGst || 0);
        totalDealsOutsource += Number(s.outsourceCost || 0);
      }
    }

    const bsplPayments = scopedAccountsPayments.filter(
      (p) => p.bankType === SalaryEntity.BSPL
    );
    const bsaplPayments = scopedAccountsPayments.filter(
      (p) => p.bankType === SalaryEntity.BSAPL
    );

    const bsplReceived = bsplPayments
      .filter((p) => p.status === PaymentVerificationStatus.VERIFIED)
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const bsplPending = bsplPayments
      .filter((p) => p.status === PaymentVerificationStatus.UNVERIFIED)
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const bsplDealsCount = new Set(
      bsplPayments.map((p) => p.dealId).filter(Boolean)
    ).size;

    const bsaplReceived = bsaplPayments
      .filter((p) => p.status === PaymentVerificationStatus.VERIFIED)
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const bsaplPending = bsaplPayments
      .filter((p) => p.status === PaymentVerificationStatus.UNVERIFIED)
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const bsaplDealsCount = new Set(
      bsaplPayments.map((p) => p.dealId).filter(Boolean)
    ).size;

    const unverifiedList = scopedAccountsPayments.filter(
      (p) => p.status === PaymentVerificationStatus.UNVERIFIED
    );
    const verifiedList = scopedAccountsPayments.filter(
      (p) => p.status === PaymentVerificationStatus.VERIFIED
    );
    const rejectedList = scopedAccountsPayments.filter(
      (p) => p.status === PaymentVerificationStatus.REJECTED
    );

    const recentPayments = scopedAccountsPayments.slice(0, 15).map((p) => ({
      id: p.id,
      receiptNumber: p.receiptNumber,
      amount: Number(p.amount),
      bankType: p.bankType,
      paymentType: p.paymentType,
      status: p.status,
      clientName: p.client?.name || "Client",
      recordedByName: p.recordedBy
        ? `${p.recordedBy.firstName} ${p.recordedBy.lastName}`.trim()
        : "Staff",
      date: formatIstDateStr(p.paymentDate),
    }));

    const pendingBalanceDeals = scopedAccountsDeals
      .filter((d) => Number(d.amountPending || 0) > 0)
      .slice(0, 15)
      .map((d) => ({
        id: d.id,
        dealNumber: d.dealNumber || "DEAL",
        companyName: d.companyName || "Company",
        contactName: d.contactName || "Client",
        totalValue: Number(d.totalValue || d.value || 0),
        amountReceived: Number(d.amountReceived || 0),
        amountPending: Number(d.amountPending || 0),
        accountsStatus: d.accountsStatus,
        bookingDate: formatIstDateStr(d.bookingDate || d.createdAt),
      }));

    const accountsData: AccountsDashboardMetrics = {
      totalRevenue: totalDealsRevenue,
      receivedAmount: totalDealsReceived,
      pendingAmount: totalDealsPending,
      totalGst: totalDealsGst,
      withoutGst: totalDealsWithoutGst,
      receivedGst: totalDealsReceivedGst,
      receivedWithoutGst: totalDealsReceivedWithoutGst,
      totalOutsourceCost: totalDealsOutsource,
      bsplReceived,
      bsplPending,
      bsplDealsCount,
      bsaplReceived,
      bsaplPending,
      bsaplDealsCount,
      unverifiedPaymentsCount: unverifiedList.length,
      unverifiedPaymentsAmount: unverifiedList.reduce(
        (acc, p) => acc + Number(p.amount),
        0
      ),
      verifiedPaymentsCount: verifiedList.length,
      verifiedPaymentsAmount: verifiedList.reduce(
        (acc, p) => acc + Number(p.amount),
        0
      ),
      rejectedPaymentsCount: rejectedList.length,
      rejectedPaymentsAmount: rejectedList.reduce(
        (acc, p) => acc + Number(p.amount),
        0
      ),
      collectionRatePct:
        totalDealsRevenue > 0
          ? Math.round((totalDealsReceived / totalDealsRevenue) * 1000) / 10
          : 0,
      pendingBalanceDealsCount: scopedAccountsDeals.filter(
        (d) => Number(d.amountPending || 0) > 0
      ).length,
      pendingBalanceDeals,
      recentPayments,
    };

    // 3. LEGAL DASHBOARD COMPUTATION
    const scopedNameSet = scopedSet
      ? new Set(
        allEmployees
          .filter((e) => scopedSet.has(e.id))
          .map((e) => `${e.firstName} ${e.lastName}`.trim().toLowerCase())
      )
      : null;

    const legalUniverse = allDeals.filter((d) => {
      const inLegalStage =
        d.accountsStatus === "SENT_TO_LEGAL" ||
        d.accountsStatus === "SENT_TO_OPERATION" ||
        d.accountsStatus === "QUALITY" ||
        d.internalLegalStatus !== LegalStatus.PENDING ||
        Boolean(d.legalDocSenderName || d.legalDocReceiverName);
      if (!inLegalStage) return false;
      if (scopedNameSet && (scopeInfo.mode === "OWN" || scopeInfo.mode === "TEAM")) {
        const sender = (d.legalDocSenderName || "").trim().toLowerCase();
        const receiver = (d.legalDocReceiverName || "").trim().toLowerCase();
        return (
          (sender && scopedNameSet.has(sender)) ||
          (receiver && scopedNameSet.has(receiver)) ||
          getDealOwnerShares(d).some((s) => scopedSet!.has(s.employeeId))
        );
      }
      return true;
    });

    const dealsPendingReview = legalUniverse.filter(
      (d) =>
        d.accountsStatus === "SENT_TO_LEGAL" ||
        d.internalLegalStatus === LegalStatus.UNDER_REVIEW ||
        d.internalLegalStatus === LegalStatus.PENDING
    );
    const legalDocsSentCount = legalUniverse.filter(
      (d) => d.legalDocSenderName && d.legalDocSenderName.trim() !== ""
    ).length;
    const legalDocsReceivedCount = legalUniverse.filter(
      (d) => d.legalDocReceiverName && d.legalDocReceiverName.trim() !== ""
    ).length;
    const dealsForwardedToOperations = legalUniverse.filter(
      (d) =>
        d.accountsStatus === "SENT_TO_OPERATION" ||
        d.internalLegalStatus === LegalStatus.EXECUTED
    ).length;
    const onHoldOrRejectedCount = legalUniverse.filter(
      (d) =>
        d.internalLegalStatus === LegalStatus.REJECTED ||
        Boolean(d.legalRemarks && d.legalRemarks.toLowerCase().includes("hold"))
    ).length;

    const turnaroundDurations: number[] = [];
    for (const d of legalUniverse) {
      if (d.legalDocSenderDate && d.legalDocReceiverDate) {
        const diffDays =
          (d.legalDocReceiverDate.getTime() - d.legalDocSenderDate.getTime()) /
          (24 * 60 * 60 * 1000);
        if (diffDays >= 0 && diffDays <= 365) turnaroundDurations.push(diffDays);
      }
    }
    const avgTurnaroundDays =
      turnaroundDurations.length > 0
        ? Math.round(
          (turnaroundDurations.reduce((a, b) => a + b, 0) / turnaroundDurations.length) *
          10
        ) / 10
        : 0;

    const recentLegalDeals = legalUniverse.slice(0, 15).map((d) => ({
      id: d.id,
      dealNumber: d.dealNumber || "DEAL",
      title: d.title,
      clientName: d.contactName || "Client",
      companyName: d.companyName || "Company",
      totalValue: Number(d.totalValue || d.value || 0),
      internalLegalStatus: d.internalLegalStatus,
      accountsStatus: d.accountsStatus,
      bookingDate: formatIstDateStr(d.bookingDate || d.createdAt),
      legalRemarks: d.legalRemarks,
    }));

    const legalData: LegalDashboardMetrics = {
      totalAssignedCount: legalUniverse.length,
      dealsPendingReviewCount: dealsPendingReview.length,
      legalDocsSentCount,
      legalDocsReceivedCount,
      dealsForwardedToOperationsCount: dealsForwardedToOperations,
      onHoldOrRejectedCount,
      avgTurnaroundDays,
      recentLegalDeals,
    };

    // 4. OPERATIONS DASHBOARD COMPUTATION
    const operationsData = buildOperationsMetrics({
      operations: allOperations,
      bounds,
      allowedEmployeeIds,
      employeeLookup: allEmployees,
    });

    // 5. QUALITY DASHBOARD COMPUTATION
    const scopedOpsForQuality: OperationDrillItem[] =
      scopeInfo.mode === "OWN" || scopeInfo.mode === "TEAM"
        ? operationsData.allHandledFiles
        : allOperations.map((op) => ({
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
        }));

    const qualityFiles = scopedOpsForQuality.filter(
      (op) =>
        op.stage === OperationStage.QUALITY ||
        op.status === "COMPLETED" ||
        op.status === "REJECTED" ||
        op.qualityScore !== null
    );
    const pendingQualityAudit = qualityFiles.filter(
      (op) => op.stage === OperationStage.QUALITY && op.status !== "COMPLETED"
    );
    const completedQualityAudit = qualityFiles.filter(
      (op) => op.status === "COMPLETED"
    );
    const dealsInQuality = allDeals.filter((d) => d.accountsStatus === "QUALITY");
    const scoredOperations = qualityFiles.filter((op) => op.qualityScore !== null);
    const averageScore =
      scoredOperations.length > 0
        ? Math.round(
          (scoredOperations.reduce((acc, op) => acc + (op.qualityScore || 0), 0) /
            scoredOperations.length) *
          10
        ) / 10
        : 0;
    const highQualityCount = qualityFiles.filter((op) => (op.qualityScore || 0) >= 80).length;
    const returnedForRevisionCount = qualityFiles.filter((op) => op.status === "REJECTED").length;

    const breakdownByTeamType: QualityDashboardMetrics["breakdownByTeamType"] = {};
    for (const t of TEAM_TYPES) {
      breakdownByTeamType[t] = { total: 0, pending: 0, passed: 0, rework: 0, avgScore: 0 };
    }
    const scoreAggByTeam = new Map<string, { sum: number; cnt: number }>();
    for (const op of qualityFiles) {
      const t = normalizeTeamType(op.teamType);
      if (!breakdownByTeamType[t]) {
        breakdownByTeamType[t] = { total: 0, pending: 0, passed: 0, rework: 0, avgScore: 0 };
      }
      breakdownByTeamType[t].total += 1;
      if (op.stage === OperationStage.QUALITY && op.status !== "COMPLETED") {
        breakdownByTeamType[t].pending += 1;
      }
      if (op.status === "COMPLETED") breakdownByTeamType[t].passed += 1;
      if (op.status === "REJECTED") breakdownByTeamType[t].rework += 1;
      if (op.qualityScore !== null) {
        const s = scoreAggByTeam.get(t) || { sum: 0, cnt: 0 };
        s.sum += op.qualityScore;
        s.cnt += 1;
        scoreAggByTeam.set(t, s);
      }
    }
    for (const [t, s] of scoreAggByTeam.entries()) {
      if (breakdownByTeamType[t] && s.cnt > 0) {
        breakdownByTeamType[t].avgScore = Math.round((s.sum / s.cnt) * 10) / 10;
      }
    }

    const recentQualityDeals = allDeals
      .filter((d) => d.accountsStatus === "QUALITY" || d.isQualityPassed)
      .slice(0, 10)
      .map((d) => ({
        id: d.id,
        dealNumber: d.dealNumber || "DEAL",
        companyName: d.companyName || "Company",
        totalValue: Number(d.totalValue || d.value || 0),
        isQualityPassed: d.isQualityPassed,
        qualityRemarks: d.qualityRemarks,
        updatedAt: formatIstDateStr(d.updatedAt),
      }));

    const qualityData: QualityDashboardMetrics = {
      allFilesCount: qualityFiles.length,
      pendingAuditCount: pendingQualityAudit.length,
      completedAuditCount: completedQualityAudit.length,
      dealsInQualityCount: dealsInQuality.length,
      averageScore,
      highQualityCount,
      returnedForRevisionCount,
      breakdownByTeamType,
      recentQualityOperations: qualityFiles.slice(0, 15),
      recentQualityDeals,
    };

    return {
      success: true,
      data: {
        userDepartment: effectiveUser.department || "Sales",
        userSystemRole: systemRole,
        userName: effectiveUser.name || "Employee",
        userId: effectiveUser.id,
        isSuperAdmin: isAdminOrSuperAdmin,
        isSalesHod,
        isSalesTl,
        isSalesTm,
        selectedMonth,
        selectedYear,
        dateRange: {
          range: bounds.effectiveRange,
          startDate: bounds.startDateStr,
          endDate: bounds.endDateStr,
          label: bounds.label,
          monthsInRange: bounds.monthsInRange.length,
        },
        scopeInfo,
        salesData: {
          personalMetrics,
          teamPerformance,
          orgPerformance: {
            summary: orgSummary,
            teams: teamsPerformance,
            allBdms: allBdmPerformance,
          },
          scopedSummary:
            scopeInfo.mode === "OWN"
              ? allBdmPerformance.find(
                (b) =>
                  b.bdmId ===
                  (scopeInfo.selectedEmployeeId !== "ALL"
                    ? scopeInfo.selectedEmployeeId
                    : effectiveUser.id)
              )?.metrics || personalMetrics
              : orgSummary,
          topServices,
          pipeline: salesPipeline,
          activeBdmsList,
        },
        accountsData,
        legalData,
        operationsData,
        qualityData,
      },
    };
  } catch (error: any) {
    console.error("[getDashboardDataAction Error]:", error);
    return {
      success: false,
      error: error.message || "Failed to load CRM dashboard metrics.",
    };
  }
}
