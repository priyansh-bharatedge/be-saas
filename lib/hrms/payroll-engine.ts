import {
  ApprovalStatus,
  AttendanceStatus,
  CalendarEventType,
  LeaveType,
  PayrollPaymentStatus,
  Prisma,
  ReimbursementStatus,
} from "@prisma/client";
import { db } from "@/lib/db";
import { matchesBranchScope } from "@/lib/constants/branches";
import { getIstComponents } from "@/lib/hrms/attendance-rules";

export interface PayrollItemizedBreakdown {
  month: number;
  year: number;
  workingDaysInMonth: number;
  evaluatedWorkingDays: number;
  branchHolidaysCount: number;
  presentDays: number;
  halfDays: number;
  approvedPaidLeaveDays: number;
  lopDays: number;
  fixedSalary: number;
  variableSalary: number;
  attendanceDeduction: number;
  isSalesStaff: boolean;
  actualMonthlyCalls: number;
  actualMonthlyTtMinutes: number;
  requiredMonthlyTtMinutes: number;
  ttShortfallMinutes: number;
  ttDeduction: number;
  monthlyTargetAmount: number;
  achievedRevenueAmount: number;
  revenueShortfallAmount: number;
  shortfallDeduction: number;
  pfEligible: boolean;
  pfReason: string;
  pfDeduction: number;
  professionalTax: number;
  reimbursementsAdded: number;
  grossEarnings: number;
  totalDeductions: number;
  netPayable: number;
}

/**
 * Fetches singleton PayrollConfig or initializes default configuration in PostgreSQL.
 */
export async function getOrCreatePayrollConfig() {
  const existing = await db.payrollConfig.findFirst({
    orderBy: { createdAt: "asc" },
  });
  if (existing) return existing;

  return await db.payrollConfig.create({
    data: {
      minDailyTtMinutes: 120,
      minMonthlyTtMinutes: 2600,
      ttPenaltyRatePerMinute: 2.5,
      shortfallDeductionPercentage: 10,
      professionalTax: 200,
    },
  });
}

/**
 * Automated Monthly Payroll Calculation Engine (Idempotent per employeeId + month + year).
 */
export async function runMonthlyPayrollEngine(params: {
  month: number; // 1 - 12
  year: number;
}) {
  const { month, year } = params;
  const config = await getOrCreatePayrollConfig();

  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const istNow = getIstComponents(new Date());
  const isCurrentMonth = istNow.year === year && istNow.month + 1 === month;
  const isFutureMonth =
    year > istNow.year || (year === istNow.year && month > istNow.month + 1);
  const maxDayEvaluated = isFutureMonth
    ? 0
    : isCurrentMonth
    ? Math.min(daysInMonth, istNow.day)
    : daysInMonth;

  const [
    employees,
    holidaysInMonth,
    attendancesInMonth,
    approvedPaidLeaves,
    approvedReimbursements,
    salesCallReports,
    salesTargets,
    dealsInMonth,
  ] = await Promise.all([
    db.employee.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        department: true,
        branch: true,
        fixedSalary: true,
        variableSalary: true,
        monthlyTarget: true,
        pfApplicable: true,
        pfNumber: true,
      },
    }),
    db.calendarEvent.findMany({
      where: {
        type: CalendarEventType.HOLIDAY,
        date: { gte: monthStart, lte: monthEnd },
      },
      select: { date: true, targetBranches: true },
    }),
    db.attendance.findMany({
      where: {
        date: { gte: monthStart, lte: monthEnd },
      },
      select: {
        employeeId: true,
        date: true,
        status: true,
        isHalfDay: true,
        lopDays: true,
        clockInTime: true,
        totalActiveHours: true,
      },
    }),
    db.leaveRequest.findMany({
      where: {
        leaveType: LeaveType.PAID_LEAVE,
        finalStatus: ApprovalStatus.APPROVED,
        startDate: { lte: monthEnd },
        endDate: { gte: monthStart },
      },
      select: {
        employeeId: true,
        startDate: true,
        endDate: true,
      },
    }),
    db.reimbursement.findMany({
      where: {
        status: ReimbursementStatus.APPROVED,
        expenseDate: { gte: monthStart, lte: monthEnd },
      },
      select: { employeeId: true, amount: true },
    }),
    db.salesCallReport.findMany({
      where: {
        reportDate: { gte: monthStart, lte: monthEnd },
      },
      select: {
        employeeId: true,
        totalCalls: true,
        totalTalkTimeMinutes: true,
      },
    }),
    db.salesTarget.findMany({
      where: { month, year },
      select: { bdmId: true, targetAmount: true },
    }),
    db.deal.findMany({
      where: {
        OR: [
          { bookingDate: { gte: monthStart, lte: monthEnd } },
          { bookingDate: null, createdAt: { gte: monthStart, lte: monthEnd } },
        ],
      },
      select: {
        assignedEmployeeId: true,
        partnerBdmId: true,
        totalValue: true,
        value: true,
      },
    }),
  ]);

  let generatedCount = 0;

  for (const emp of employees) {
    const fixedSalary = Number(emp.fixedSalary || 0);
    const variableSalary = Number(emp.variableSalary || 0);
    const baseSalary = Number((fixedSalary + variableSalary).toFixed(2));

    // 1. Working Days & Branch Holidays for this employee's branch
    const branchHolidayDates = new Set<string>();
    for (const h of holidaysInMonth) {
      if (matchesBranchScope(h.targetBranches, emp.branch)) {
        branchHolidayDates.add(h.date.toISOString().split("T")[0]);
      }
    }

    let workingDaysInMonth = 0;
    let evaluatedWorkingDays = 0;
    let branchHolidaysCount = 0;
    const evaluatedWorkingDateStrs: string[] = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(Date.UTC(year, month - 1, day));
      const dow = d.getUTCDay();
      if (dow === 0) continue; // Sunday off

      const dateStr = d.toISOString().split("T")[0];
      if (branchHolidayDates.has(dateStr)) {
        branchHolidaysCount++;
        continue;
      }

      workingDaysInMonth++;
      if (day <= maxDayEvaluated) {
        evaluatedWorkingDays++;
        evaluatedWorkingDateStrs.push(dateStr);
      }
    }

    const safeWorkingDays = Math.max(1, workingDaysInMonth);
    const perDayRate = fixedSalary / safeWorkingDays;

    // 2. Attendance, Half-Days, Paid Leaves & LOP
    const empAttendances = attendancesInMonth.filter((a) => a.employeeId === emp.id);
    const attByDate = new Map(
      empAttendances.map((a) => [a.date.toISOString().split("T")[0], a])
    );

    const empLeaves = approvedPaidLeaves.filter((l) => l.employeeId === emp.id);
    const paidLeaveDates = new Set<string>();
    for (const lv of empLeaves) {
      const cur = new Date(Math.max(lv.startDate.getTime(), monthStart.getTime()));
      const end = new Date(Math.min(lv.endDate.getTime(), monthEnd.getTime()));
      while (cur <= end) {
        paidLeaveDates.add(cur.toISOString().split("T")[0]);
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }

    let presentDays = 0;
    let halfDays = 0;
    let approvedPaidLeaveDays = 0;
    let lopDays = 0;

    for (const dateStr of evaluatedWorkingDateStrs) {
      const att = attByDate.get(dateStr);
      if (att) {
        if (att.status === AttendanceStatus.HALF_DAY || att.isHalfDay) {
          halfDays++;
          lopDays += Number(att.lopDays || 0);
        } else if (att.status === AttendanceStatus.ABSENT) {
          lopDays += Number(att.lopDays || 1);
        } else {
          presentDays++;
          lopDays += Number(att.lopDays || 0);
        }
      } else if (paidLeaveDates.has(dateStr)) {
        approvedPaidLeaveDays++;
      } else {
        // Only deduct absent LOP when salary is configured and shift date is prior to today (or past month)
        const isPastDay =
          !isCurrentMonth || Number(dateStr.split("-")[2]) < istNow.day;
        if (isPastDay) {
          lopDays += 1;
        }
      }
    }

    lopDays = Math.min(safeWorkingDays, Number(lopDays.toFixed(2)));
    const attendanceDeduction =
      fixedSalary > 0 ? Number((lopDays * perDayRate).toFixed(2)) : 0;
    const fixedPay = Math.max(0, Number((fixedSalary - attendanceDeduction).toFixed(2)));

    // 3. Sales Talk-Time (TT) Deduction
    const isSalesStaff = (emp.department || "").toLowerCase().includes("sales");
    const empCallRows = salesCallReports.filter((c) => c.employeeId === emp.id);
    const actualMonthlyCalls = empCallRows.reduce((s, r) => s + (r.totalCalls || 0), 0);
    const actualMonthlyTtMinutes = Number(
      empCallRows.reduce((s, r) => s + (r.totalTalkTimeMinutes || 0), 0).toFixed(2)
    );

    const expectedTtMinutes = isSalesStaff
      ? isCurrentMonth && maxDayEvaluated > 0
        ? Math.min(
            config.minMonthlyTtMinutes,
            evaluatedWorkingDays * config.minDailyTtMinutes
          )
        : config.minMonthlyTtMinutes
      : 0;

    const ttShortfallMinutes = isSalesStaff
      ? Math.max(0, Number((expectedTtMinutes - actualMonthlyTtMinutes).toFixed(2)))
      : 0;

    const ttDeduction =
      isSalesStaff && baseSalary > 0 && ttShortfallMinutes > 0
        ? Math.min(
            baseSalary,
            Number((ttShortfallMinutes * config.ttPenaltyRatePerMinute).toFixed(2))
          )
        : 0;

    // 4. Sales Revenue Target Shortfall Deduction (Strictly 50/50 Partner BDM Split)
    const targetRec = salesTargets.find((t) => t.bdmId === emp.id);
    const monthlyTargetAmount = isSalesStaff
      ? Number(targetRec?.targetAmount ?? emp.monthlyTarget ?? 0)
      : 0;

    let achievedRevenueAmount = 0;
    if (isSalesStaff) {
      for (const d of dealsInMonth) {
        let factor = 0;
        if (d.partnerBdmId) {
          if (d.assignedEmployeeId === emp.id) factor = 0.5;
          else if (d.partnerBdmId === emp.id) factor = 0.5;
        } else if (d.assignedEmployeeId === emp.id) {
          factor = 1.0;
        }
        if (factor > 0) {
          achievedRevenueAmount += Number(d.totalValue || d.value || 0) * factor;
        }
      }
      achievedRevenueAmount = Number(achievedRevenueAmount.toFixed(2));
    }

    const revenueShortfallAmount =
      isSalesStaff && monthlyTargetAmount > 0
        ? Math.max(0, Number((monthlyTargetAmount - achievedRevenueAmount).toFixed(2)))
        : 0;

    const shortfallDeductionCap = variableSalary > 0 ? variableSalary : baseSalary;
    const shortfallDeduction =
      isSalesStaff && monthlyTargetAmount > 0 && revenueShortfallAmount > 0 && baseSalary > 0
        ? Math.min(
            shortfallDeductionCap,
            Number(
              (
                (revenueShortfallAmount * config.shortfallDeductionPercentage) /
                100
              ).toFixed(2)
            )
          )
        : 0;

    // 5. Conditional PF Deduction (Strictly ONLY if pfApplicable === true AND pfNumber is non-empty)
    const hasPfNumber = Boolean(emp.pfNumber && emp.pfNumber.trim() !== "");
    const pfEligible = emp.pfApplicable === true && hasPfNumber;
    const pfDeduction =
      pfEligible && fixedSalary > 0
        ? Math.min(1800, Math.round(fixedSalary * 0.12))
        : 0;
    const pfReason = !emp.pfApplicable
      ? "PF Not Applicable (Unchecked)"
      : !hasPfNumber
      ? "PF Exempt (Missing PF Number)"
      : "Statutory PF Applied (12%, max ₹1,800)";

    // 6. Professional Tax (PT): Fixed ₹200 per employee per month (configured in PayrollConfig)
    const professionalTax =
      baseSalary > 0 ? Number(config.professionalTax ?? 200) : Number(config.professionalTax ?? 200);

    // 7. Reimbursements & Net Payable
    const reimbursementsAdded = Number(
      approvedReimbursements
        .filter((r) => r.employeeId === emp.id)
        .reduce((sum, r) => sum + Number(r.amount || 0), 0)
        .toFixed(2)
    );

    const variablePay = variableSalary;
    const grossEarnings = Number((fixedSalary + variablePay).toFixed(2));
    const totalDeductions = Number(
      (
        attendanceDeduction +
        ttDeduction +
        shortfallDeduction +
        pfDeduction +
        professionalTax
      ).toFixed(2)
    );

    const netPayable = Math.max(
      0,
      Number((grossEarnings - totalDeductions + reimbursementsAdded).toFixed(2))
    );

    const breakdown: PayrollItemizedBreakdown = {
      month,
      year,
      workingDaysInMonth: safeWorkingDays,
      evaluatedWorkingDays,
      branchHolidaysCount,
      presentDays,
      halfDays,
      approvedPaidLeaveDays,
      lopDays,
      fixedSalary,
      variableSalary,
      attendanceDeduction,
      isSalesStaff,
      actualMonthlyCalls,
      actualMonthlyTtMinutes,
      requiredMonthlyTtMinutes: expectedTtMinutes,
      ttShortfallMinutes,
      ttDeduction,
      monthlyTargetAmount,
      achievedRevenueAmount,
      revenueShortfallAmount,
      shortfallDeduction,
      pfEligible,
      pfReason,
      pfDeduction,
      professionalTax,
      reimbursementsAdded,
      grossEarnings,
      totalDeductions,
      netPayable,
    };

    await db.payrollRecord.upsert({
      where: {
        employeeId_month_year: {
          employeeId: emp.id,
          month,
          year,
        },
      },
      update: {
        baseSalary,
        fixedPay,
        variablePay,
        attendanceDeduction,
        ttDeduction,
        shortfallDeduction,
        pfDeduction,
        professionalTax,
        deductions: totalDeductions,
        reimbursementsAdded,
        netPayable,
        breakdown: breakdown as unknown as Prisma.InputJsonValue,
      },
      create: {
        employeeId: emp.id,
        month,
        year,
        baseSalary,
        fixedPay,
        variablePay,
        attendanceDeduction,
        ttDeduction,
        shortfallDeduction,
        pfDeduction,
        professionalTax,
        deductions: totalDeductions,
        reimbursementsAdded,
        netPayable,
        breakdown: breakdown as unknown as Prisma.InputJsonValue,
        paymentStatus: PayrollPaymentStatus.PENDING,
      },
    });

    generatedCount++;
  }

  return {
    generatedCount,
    month,
    year,
    config,
  };
}

