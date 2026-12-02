import { PaymentVerificationStatus } from "@prisma/client";

export type ExecutiveDateRange =
  | "daily"
  | "weekly"
  | "monthly"
  | "last_month"
  | "quarterly"
  | "yearly"
  | "custom";

export type CanonicalBranchKey = "jaipur" | "ahmedabad" | "chennai";

const IST_OFFSET_MS = 19_800_000; // +05:30
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export interface IstDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  dayOfWeek: number; // 0=Sun..6=Sat
  dateStr: string; // YYYY-MM-DD
}

export interface ResolvedIstDateRange {
  startDate: Date; // UTC instant of startStr 00:00:00.000 +05:30
  endDate: Date; // UTC instant of endStr 23:59:59.999 +05:30
  dateColStart: Date; // YYYY-MM-DDT00:00:00.000Z (safe for @db.Date)
  dateColEnd: Date; // YYYY-MM-DDT23:59:59.999Z (safe for @db.Date)
  startDateStr: string; // YYYY-MM-DD in IST
  endDateStr: string; // YYYY-MM-DD in IST
  label: string;
  effectiveRange: ExecutiveDateRange;
  monthsInRange: Array<{ month: number; year: number }>;
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function toIstParts(date: Date = new Date()): IstDateParts {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay();
  return {
    year,
    month,
    day,
    dayOfWeek,
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

export function formatIstDateStr(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return toIstParts(new Date()).dateStr;
  return toIstParts(d).dateStr;
}

export function parseIstDateStr(
  str?: string | null
): { year: number; month: number; day: number } | null {
  if (!str) return null;
  const trimmed = str.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function istStartOfDayUtc(
  year: number,
  month: number,
  day: number
): Date {
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS);
}

export function istEndOfDayUtc(
  year: number,
  month: number,
  day: number
): Date {
  return new Date(
    Date.UTC(year, month - 1, day, 23, 59, 59, 999) - IST_OFFSET_MS
  );
}

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

export function addDaysToIstDate(
  year: number,
  month: number,
  day: number,
  deltaDays: number
): { year: number; month: number; day: number; dateStr: string } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const dd = d.getUTCDate();
  return {
    year: y,
    month: m,
    day: dd,
    dateStr: `${y}-${pad2(m)}-${pad2(dd)}`,
  };
}

export function formatPartsDisplay(parts: {
  year: number;
  month: number;
  day: number;
}): string {
  return `${pad2(parts.day)} ${MONTH_SHORT[parts.month - 1]} ${parts.year}`;
}

export function enumerateMonthsBetween(
  startYear: number,
  startMonth: number,
  endYear: number,
  endMonth: number
): Array<{ month: number; year: number }> {
  const months: Array<{ month: number; year: number }> = [];
  let y = startYear;
  let m = startMonth;
  let guard = 0;
  while ((y < endYear || (y === endYear && m <= endMonth)) && guard < 120) {
    months.push({ month: m, year: y });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return months;
}

export function getIstBoundsForRange(
  range?: string,
  from?: string,
  to?: string,
  nowInput?: Date
): ResolvedIstDateRange {
  const nowParts = toIstParts(nowInput ?? new Date());
  const normalizedRange = (range || "monthly").toLowerCase();

  let start = { year: nowParts.year, month: nowParts.month, day: 1 };
  let end = {
    year: nowParts.year,
    month: nowParts.month,
    day: daysInMonth(nowParts.year, nowParts.month),
  };
  let effectiveRange: ExecutiveDateRange = "monthly";
  let label = `This Month (${MONTH_SHORT[nowParts.month - 1]} ${nowParts.year})`;

  if (normalizedRange === "daily") {
    effectiveRange = "daily";
    start = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
    end = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
    label = `Today — ${formatPartsDisplay(start)}`;
  } else if (normalizedRange === "weekly") {
    effectiveRange = "weekly";
    const s = addDaysToIstDate(
      nowParts.year,
      nowParts.month,
      nowParts.day,
      -6
    );
    start = { year: s.year, month: s.month, day: s.day };
    end = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
    label = `Last 7 Days (${pad2(start.day)} ${MONTH_SHORT[start.month - 1]} – ${formatPartsDisplay(end)})`;
  } else if (normalizedRange === "last_month") {
    effectiveRange = "last_month";
    const prevMonth = nowParts.month === 1 ? 12 : nowParts.month - 1;
    const prevYear = nowParts.month === 1 ? nowParts.year - 1 : nowParts.year;
    start = { year: prevYear, month: prevMonth, day: 1 };
    end = {
      year: prevYear,
      month: prevMonth,
      day: daysInMonth(prevYear, prevMonth),
    };
    label = `Last Month (${MONTH_SHORT[prevMonth - 1]} ${prevYear})`;
  } else if (normalizedRange === "quarterly") {
    effectiveRange = "quarterly";
    const s = addDaysToIstDate(
      nowParts.year,
      nowParts.month,
      nowParts.day,
      -89
    );
    start = { year: s.year, month: s.month, day: s.day };
    end = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
    label = `Last 90 Days (${formatPartsDisplay(start)} – ${formatPartsDisplay(end)})`;
  } else if (normalizedRange === "yearly") {
    effectiveRange = "yearly";
    // Indian Financial Year: April 1 to March 31
    const fyStartYear =
      nowParts.month >= 4 ? nowParts.year : nowParts.year - 1;
    const fyEndYear = fyStartYear + 1;
    start = { year: fyStartYear, month: 4, day: 1 };
    end = { year: fyEndYear, month: 3, day: 31 };
    label = `FY ${fyStartYear}–${String(fyEndYear).slice(-2)} (Apr ${fyStartYear} – Mar ${fyEndYear})`;
  } else if (normalizedRange === "custom" && from && to) {
    const parsedFrom = parseIstDateStr(from);
    const parsedTo = parseIstDateStr(to);
    if (parsedFrom && parsedTo) {
      effectiveRange = "custom";
      const fromStr = `${parsedFrom.year}-${pad2(parsedFrom.month)}-${pad2(parsedFrom.day)}`;
      const toStr = `${parsedTo.year}-${pad2(parsedTo.month)}-${pad2(parsedTo.day)}`;
      if (fromStr <= toStr) {
        start = parsedFrom;
        end = parsedTo;
      } else {
        start = parsedTo;
        end = parsedFrom;
      }
      label =
        start.year === end.year &&
        start.month === end.month &&
        start.day === end.day
          ? `Custom (${formatPartsDisplay(start)})`
          : `${formatPartsDisplay(start)} – ${formatPartsDisplay(end)}`;
    }
  }

  const startDateStr = `${start.year}-${pad2(start.month)}-${pad2(start.day)}`;
  const endDateStr = `${end.year}-${pad2(end.month)}-${pad2(end.day)}`;

  return {
    startDate: istStartOfDayUtc(start.year, start.month, start.day),
    endDate: istEndOfDayUtc(end.year, end.month, end.day),
    dateColStart: new Date(`${startDateStr}T00:00:00.000Z`),
    dateColEnd: new Date(`${endDateStr}T23:59:59.999Z`),
    startDateStr,
    endDateStr,
    label,
    effectiveRange,
    monthsInRange: enumerateMonthsBetween(
      start.year,
      start.month,
      end.year,
      end.month
    ),
  };
}

export function getIstMonthBounds(
  month1to12: number,
  year: number
): ResolvedIstDateRange {
  const lastDay = daysInMonth(year, month1to12);
  const startDateStr = `${year}-${pad2(month1to12)}-01`;
  const endDateStr = `${year}-${pad2(month1to12)}-${pad2(lastDay)}`;
  return {
    startDate: istStartOfDayUtc(year, month1to12, 1),
    endDate: istEndOfDayUtc(year, month1to12, lastDay),
    dateColStart: new Date(`${startDateStr}T00:00:00.000Z`),
    dateColEnd: new Date(`${endDateStr}T23:59:59.999Z`),
    startDateStr,
    endDateStr,
    label: `${MONTH_SHORT[month1to12 - 1]} ${year}`,
    effectiveRange: "monthly",
    monthsInRange: [{ month: month1to12, year }],
  };
}

/**
 * Prisma where-clause filtering Deals strictly by business bookingDate (@db.Date)
 * and falling back to createdAt ONLY when bookingDate is NULL.
 */
export function getEffectiveDealWhere(
  bounds: Pick<
    ResolvedIstDateRange,
    "startDate" | "endDate" | "dateColStart" | "dateColEnd"
  >
) {
  return {
    OR: [
      {
        bookingDate: {
          gte: bounds.dateColStart,
          lte: bounds.dateColEnd,
        },
      },
      {
        AND: [
          { bookingDate: null },
          {
            createdAt: {
              gte: bounds.startDate,
              lte: bounds.endDate,
            },
          },
        ],
      },
    ],
  };
}

/**
 * Prisma where-clause filtering PaymentRecords by paymentDate (@db.Date).
 */
export function getEffectivePaymentWhere(
  bounds: Pick<ResolvedIstDateRange, "dateColStart" | "dateColEnd">
) {
  return {
    paymentDate: {
      gte: bounds.dateColStart,
      lte: bounds.dateColEnd,
    },
  };
}

/**
 * Prisma where-clause filtering InternalOperations by projectAssignDate (@db.Date),
 * else parent Deal's effective bookingDate / createdAt, else op.createdAt.
 */
export function getEffectiveOperationWhere(
  bounds: Pick<
    ResolvedIstDateRange,
    "startDate" | "endDate" | "dateColStart" | "dateColEnd"
  >
) {
  return {
    OR: [
      {
        projectAssignDate: {
          gte: bounds.dateColStart,
          lte: bounds.dateColEnd,
        },
      },
      {
        AND: [
          { projectAssignDate: null },
          { deal: getEffectiveDealWhere(bounds) },
        ],
      },
    ],
  };
}

/**
 * Extracts canonical IST YYYY-MM-DD string from a @db.Date or DateTime field.
 * Both @db.Date (T00:00:00.000Z) and UTC timestamps convert cleanly under +05:30.
 */
export function getDealEffectiveDate(deal: {
  bookingDate?: Date | string | null;
  createdAt: Date | string;
}): Date {
  const raw = deal.bookingDate ?? deal.createdAt;
  return typeof raw === "string" ? new Date(raw) : raw;
}

export function getDealEffectiveDateStr(deal: {
  bookingDate?: Date | string | null;
  createdAt: Date | string;
}): string {
  if (deal.bookingDate) {
    const d =
      typeof deal.bookingDate === "string"
        ? new Date(deal.bookingDate)
        : deal.bookingDate;
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  return formatIstDateStr(deal.createdAt);
}

export function isDealInIstRange(
  deal: { bookingDate?: Date | string | null; createdAt: Date | string },
  bounds: Pick<
    ResolvedIstDateRange,
    "startDate" | "endDate" | "startDateStr" | "endDateStr"
  >
): boolean {
  if (deal.bookingDate) {
    const dayStr = getDealEffectiveDateStr(deal);
    return dayStr >= bounds.startDateStr && dayStr <= bounds.endDateStr;
  }
  const created =
    typeof deal.createdAt === "string"
      ? new Date(deal.createdAt)
      : deal.createdAt;
  return created >= bounds.startDate && created <= bounds.endDate;
}

export function getPaymentEffectiveDateStr(payment: {
  paymentDate?: Date | string | null;
  createdAt: Date | string;
}): string {
  if (payment.paymentDate) {
    const d =
      typeof payment.paymentDate === "string"
        ? new Date(payment.paymentDate)
        : payment.paymentDate;
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  return formatIstDateStr(payment.createdAt);
}

export function isPaymentInIstRange(
  payment: { paymentDate?: Date | string | null; createdAt: Date | string },
  bounds: Pick<ResolvedIstDateRange, "startDateStr" | "endDateStr">
): boolean {
  const dayStr = getPaymentEffectiveDateStr(payment);
  return dayStr >= bounds.startDateStr && dayStr <= bounds.endDateStr;
}

export function normalizeBranchKey(
  branchName?: string | null
): CanonicalBranchKey {
  const lower = (branchName || "").toLowerCase();
  if (lower.includes("jaipur")) return "jaipur";
  if (lower.includes("chennai")) return "chennai";
  return "ahmedabad"; // Includes "Headquarters - Ahmedabad" and Ahmedabad branch
}

export interface RevenueDealLike {
  id: string;
  totalValue?: unknown;
  value?: unknown;
  subTotal?: unknown;
  gstAmount?: unknown;
  amountReceived?: unknown;
  amountPending?: unknown;
  bookingDate?: Date | string | null;
  createdAt: Date | string;
  assignedEmployeeId?: string | null;
  partnerBdmId?: string | null;
  services?: Array<{
    serviceName?: string;
    totalPrice?: unknown;
    gstAmount?: unknown;
    withoutGstAmount?: unknown;
    receivedGst?: unknown;
    receivedWithoutGst?: unknown;
    outsourceCost?: unknown;
  }>;
  payments?: Array<{
    id?: string;
    amount?: unknown;
    status?: PaymentVerificationStatus | string;
    paymentDate?: Date | string | null;
    createdAt?: Date | string;
  }>;
}

export interface ExtractedDealNumbers {
  totalValue: number;
  subTotal: number;
  gstAmount: number;
  amountReceived: number;
  amountPending: number;
  receivedWithoutGst: number;
  receivedGst: number;
  outsourceCost: number;
}

export function extractDealNumbers(deal: RevenueDealLike): ExtractedDealNumbers {
  const totalValue = Number(deal.totalValue ?? deal.value ?? 0) || 0;

  let subTotal = Number(deal.subTotal ?? 0) || 0;
  let gstAmount = Number(deal.gstAmount ?? 0) || 0;
  if (subTotal <= 0 && deal.services && deal.services.length > 0) {
    subTotal = deal.services.reduce(
      (s, item) => s + (Number(item.withoutGstAmount ?? 0) || 0),
      0
    );
    gstAmount = deal.services.reduce(
      (s, item) => s + (Number(item.gstAmount ?? 0) || 0),
      0
    );
  }
  if (subTotal <= 0 && totalValue > 0) {
    subTotal = totalValue / 1.18;
    gstAmount = Math.max(0, totalValue - subTotal);
  }

  const amountReceived = Number(deal.amountReceived ?? 0) || 0;
  const amountPending =
    deal.amountPending != null
      ? Math.max(0, Number(deal.amountPending) || 0)
      : Math.max(0, totalValue - amountReceived);

  let svcRecWithoutGst = 0;
  let svcRecGst = 0;
  let outsourceCost = 0;
  if (deal.services) {
    for (const s of deal.services) {
      svcRecWithoutGst += Number(s.receivedWithoutGst ?? 0) || 0;
      svcRecGst += Number(s.receivedGst ?? 0) || 0;
      outsourceCost += Number(s.outsourceCost ?? 0) || 0;
    }
  }

  let receivedWithoutGst = svcRecWithoutGst;
  let receivedGst = svcRecGst;
  if (receivedWithoutGst + receivedGst === 0 && amountReceived > 0) {
    const gstRatio = totalValue > 0 ? gstAmount / totalValue : 0.18 / 1.18;
    receivedGst = amountReceived * gstRatio;
    receivedWithoutGst = Math.max(0, amountReceived - receivedGst);
  }

  return {
    totalValue,
    subTotal,
    gstAmount,
    amountReceived,
    amountPending,
    receivedWithoutGst,
    receivedGst,
    outsourceCost,
  };
}

/**
 * Returns ownership shares summing to exactly 1.0 when owner(s) exist.
 */
export function getDealOwnerShares(deal: {
  assignedEmployeeId?: string | null;
  partnerBdmId?: string | null;
}): Array<{ employeeId: string; factor: number }> {
  const primary = deal.assignedEmployeeId;
  const partner = deal.partnerBdmId;
  if (primary && partner && primary !== partner) {
    return [
      { employeeId: primary, factor: 0.5 },
      { employeeId: partner, factor: 0.5 },
    ];
  }
  if (primary) return [{ employeeId: primary, factor: 1.0 }];
  if (partner) return [{ employeeId: partner, factor: 1.0 }];
  return [];
}

/**
 * Deduplicates deals by id and computes unique-deal totals + per-branch breakdown.
 * Guarantee: jaipur.booked + ahmedabad.booked + chennai.booked === totals.booked.
 */
export function computeDeduplicatedDealMetrics<T extends RevenueDealLike>(
  deals: T[],
  employeeBranchMap: Map<string, CanonicalBranchKey>
) {
  const seenIds = new Set<string>();
  const uniqueDeals: T[] = [];
  for (const d of deals) {
    if (!seenIds.has(d.id)) {
      seenIds.add(d.id);
      uniqueDeals.push(d);
    }
  }

  const totals = {
    dealCount: uniqueDeals.length,
    booked: 0,
    bookedExclGst: 0,
    gstAmount: 0,
    received: 0,
    receivedExclGst: 0,
    receivedGst: 0,
    pending: 0,
    outsourceCost: 0,
  };

  const byBranch: Record<
    CanonicalBranchKey,
    {
      dealCount: number;
      booked: number;
      bookedExclGst: number;
      received: number;
      receivedExclGst: number;
      pending: number;
    }
  > = {
    jaipur: {
      dealCount: 0,
      booked: 0,
      bookedExclGst: 0,
      received: 0,
      receivedExclGst: 0,
      pending: 0,
    },
    ahmedabad: {
      dealCount: 0,
      booked: 0,
      bookedExclGst: 0,
      received: 0,
      receivedExclGst: 0,
      pending: 0,
    },
    chennai: {
      dealCount: 0,
      booked: 0,
      bookedExclGst: 0,
      received: 0,
      receivedExclGst: 0,
      pending: 0,
    },
  };

  for (const deal of uniqueDeals) {
    const nums = extractDealNumbers(deal);
    totals.booked += nums.totalValue;
    totals.bookedExclGst += nums.subTotal;
    totals.gstAmount += nums.gstAmount;
    totals.received += nums.amountReceived;
    totals.receivedExclGst += nums.receivedWithoutGst;
    totals.receivedGst += nums.receivedGst;
    totals.pending += nums.amountPending;
    totals.outsourceCost += nums.outsourceCost;

    const shares = getDealOwnerShares(deal);
    if (shares.length === 0) {
      // Unassigned deals map to Headquarters (ahmedabad) so branches reconcile 100%
      byBranch.ahmedabad.dealCount += 1;
      byBranch.ahmedabad.booked += nums.totalValue;
      byBranch.ahmedabad.bookedExclGst += nums.subTotal;
      byBranch.ahmedabad.received += nums.amountReceived;
      byBranch.ahmedabad.receivedExclGst += nums.receivedWithoutGst;
      byBranch.ahmedabad.pending += nums.amountPending;
    } else {
      for (const s of shares) {
        const branchKey = employeeBranchMap.get(s.employeeId) ?? "ahmedabad";
        byBranch[branchKey].dealCount += s.factor;
        byBranch[branchKey].booked += nums.totalValue * s.factor;
        byBranch[branchKey].bookedExclGst += nums.subTotal * s.factor;
        byBranch[branchKey].received += nums.amountReceived * s.factor;
        byBranch[branchKey].receivedExclGst += nums.receivedWithoutGst * s.factor;
        byBranch[branchKey].pending += nums.amountPending * s.factor;
      }
    }
  }

  return {
    uniqueDeals,
    totals,
    byBranch,
  };
}

export interface PaymentRecordLike {
  id: string;
  dealId?: string | null;
  amount: unknown;
  status: PaymentVerificationStatus | string;
  paymentDate: Date | string;
  createdAt: Date | string;
}

/**
 * Computes collections by IST day without double-counting:
 * - Uses PaymentRecord entries (attributed to paymentDate) when a deal has PaymentRecord rows
 * - Falls back to Deal.amountReceived (attributed to bookingDate || createdAt) ONLY for deals
 *   that have zero non-rejected PaymentRecord rows (e.g., migrated historical deals).
 */
export function computeDailyCollectionsMap(
  payments: PaymentRecordLike[],
  deals: Array<RevenueDealLike>,
  bounds: Pick<ResolvedIstDateRange, "startDateStr" | "endDateStr" | "startDate" | "endDate">,
  options?: { verifiedOnly?: boolean }
) {
  const verifiedOnly = options?.verifiedOnly ?? false;
  const dealIdsWithPayments = new Set<string>();

  for (const p of payments) {
    if (p.dealId && p.status !== PaymentVerificationStatus.REJECTED) {
      dealIdsWithPayments.add(p.dealId);
    }
  }

  const dailyMap = new Map<string, { amount: number; count: number }>();
  let totalCollected = 0;
  let totalCount = 0;

  // 1. PaymentRecord entries within range
  const seenPaymentIds = new Set<string>();
  for (const p of payments) {
    if (seenPaymentIds.has(p.id)) continue;
    seenPaymentIds.add(p.id);

    if (p.status === PaymentVerificationStatus.REJECTED) continue;
    if (verifiedOnly && p.status !== PaymentVerificationStatus.VERIFIED) continue;

    if (!isPaymentInIstRange(p, bounds)) continue;
    const dayStr = getPaymentEffectiveDateStr(p);
    const amt = Number(p.amount ?? 0) || 0;
    if (amt <= 0) continue;

    const entry = dailyMap.get(dayStr) ?? { amount: 0, count: 0 };
    entry.amount += amt;
    entry.count += 1;
    dailyMap.set(dayStr, entry);
    totalCollected += amt;
    totalCount += 1;
  }

  // 2. Historical/migrated deals with zero PaymentRecord rows and amountReceived > 0
  const seenDealIds = new Set<string>();
  for (const d of deals) {
    if (seenDealIds.has(d.id)) continue;
    seenDealIds.add(d.id);

    if (dealIdsWithPayments.has(d.id)) continue;
    if (!isDealInIstRange(d, bounds)) continue;

    const amt = Number(d.amountReceived ?? 0) || 0;
    if (amt <= 0) continue;

    const dayStr = getDealEffectiveDateStr(d);
    const entry = dailyMap.get(dayStr) ?? { amount: 0, count: 0 };
    entry.amount += amt;
    entry.count += 1;
    dailyMap.set(dayStr, entry);
    totalCollected += amt;
    totalCount += 1;
  }

  return {
    dailyMap,
    totalCollected,
    totalCount,
  };
}

/**
 * Computes an employee's target across all month(s) spanned by the active range,
 * preferring SalesTarget(bdmId, month, year) and falling back to employee.monthlyTarget.
 */
export function computeEmployeePeriodTarget(
  employeeId: string,
  monthlyTargetFallback: unknown,
  monthsInRange: Array<{ month: number; year: number }>,
  salesTargetMap: Map<string, number>
): number {
  const fallback = Number(monthlyTargetFallback ?? 0) || 0;
  if (!monthsInRange || monthsInRange.length === 0) return fallback;

  let sum = 0;
  for (const { month, year } of monthsInRange) {
    const key = `${employeeId}:${year}:${month}`;
    sum += salesTargetMap.get(key) ?? fallback;
  }
  return sum;
}
