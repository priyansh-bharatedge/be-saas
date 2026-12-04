import { z } from "zod";
import { db } from "@/lib/db";
import { Role, SystemRole } from "@prisma/client";
import { AuthUser } from "@/lib/auth/session";
import { isItDepartmentName, isSuperAdminUser } from "@/lib/auth/role-utils";
import { getIstComponents } from "@/lib/hrms/attendance-rules";

export const salesCallRowSchema = z.object({
  bdmName: z.string().trim().optional().default(""),
  bdmEmail: z.string().trim().toLowerCase().email("Valid BDM Email is required"),
  totalCalls: z.coerce.number().int().min(0, "Total Calls must be >= 0"),
  totalTalkTimeMinutes: z.coerce.number().min(0, "Total Talk Time must be >= 0"),
});

/**
 * Parses HH:MM:SS, MM:SS, "1h 20m", or plain minutes into standardized floating-point minutes.
 */
export function parseTalkTimeToMinutes(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") {
    return isNaN(raw) || raw < 0 ? null : Number(raw.toFixed(2));
  }

  const str = String(raw).trim();
  if (!str) return null;

  // Format: HH:MM:SS
  const hmsMatch = str.match(/^(\d+):(\d{1,2}):(\d{1,2})$/);
  if (hmsMatch) {
    const h = Number(hmsMatch[1]);
    const m = Number(hmsMatch[2]);
    const s = Number(hmsMatch[3]);
    if (m < 60 && s < 60) {
      return Number((h * 60 + m + s / 60).toFixed(2));
    }
  }

  // Format: MM:SS
  const msMatch = str.match(/^(\d+):(\d{1,2})$/);
  if (msMatch) {
    const m = Number(msMatch[1]);
    const s = Number(msMatch[2]);
    if (s < 60) {
      return Number((m + s / 60).toFixed(2));
    }
  }

  // Format: "1h 20m 30s" or "45m" or "1.5 hrs"
  const humanHourMatch = str.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)/i);
  const humanMinMatch = str.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)/i);
  const humanSecMatch = str.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)/i);
  if (humanHourMatch || humanMinMatch || humanSecMatch) {
    const total =
      (humanHourMatch ? Number(humanHourMatch[1]) * 60 : 0) +
      (humanMinMatch ? Number(humanMinMatch[1]) : 0) +
      (humanSecMatch ? Number(humanSecMatch[1]) / 60 : 0);
    return isNaN(total) || total < 0 ? null : Number(total.toFixed(2));
  }

  // Plain numeric value (minutes)
  const num = Number(str.replace(/[^0-9.-]/g, ""));
  if (!isNaN(num) && num >= 0) {
    return Number(num.toFixed(2));
  }

  return null;
}

/**
 * Formats minutes into readable "Xh Ym" string.
 */
export function formatTalkTimeDisplay(minutes: number): string {
  const rounded = Math.round(minutes || 0);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

/**
 * Checks whether a user is authorized to import Sales Call & Talk-Time reports:
 * Allowed roles: Leads Handler, Sales HOD, HR Admin, and Super Admin.
 */
export function canImportSalesReports(
  user: Pick<AuthUser, "role" | "systemRole" | "department" | "jobTitle"> | null | undefined,
  employeeDesignation?: string | null
): boolean {
  if (!user) return false;

  const dept = (user.department || "").toLowerCase();
  const title = `${user.jobTitle || ""} ${employeeDesignation || ""}`.toLowerCase();

  const isSuperAdmin =
    isSuperAdminUser(user) ||
    (user.systemRole === SystemRole.ADMIN && !isItDepartmentName(user.department));
  const isHrAdmin = user.systemRole === SystemRole.HR_ADMIN || dept.includes("hr");
  const isSalesHod =
    (dept.includes("sales") || dept.includes("crm") || dept.includes("lead") || dept.includes("marketing")) &&
    user.systemRole === SystemRole.HOD;
  const isLeadsHandler =
    title.includes("lead handler") ||
    title.includes("leads handler") ||
    (dept.includes("lead") && user.systemRole !== SystemRole.TEAM_MEMBER);

  return isSuperAdmin || isHrAdmin || isSalesHod || isLeadsHandler;
}

/**
 * Normalizes a YYYY-MM-DD date string or Date object to a @db.Date UTC midnight Date in IST context.
 */
export function normalizeReportDate(dateInput?: string | Date): Date {
  if (!dateInput) {
    return getIstComponents(new Date()).normalizedDate;
  }
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    const [y, m, d] = dateInput.trim().split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  return getIstComponents(new Date(dateInput)).normalizedDate;
}

export interface EmployeeCallStats {
  dailyCalls: number;
  dailyTalkTimeMinutes: number;
  monthlyCalls: number;
  monthlyTalkTimeMinutes: number;
}

/**
 * Aggregates Daily (today IST) and Monthly (selected month/year) Talk-Time & Calls per employeeId.
 */
export async function getAggregatedSalesCallStats(params: {
  month: number; // 1..12
  year: number;
  startDate?: Date;
  endDate?: Date;
  employeeIds?: string[];
}): Promise<Map<string, EmployeeCallStats>> {
  const ist = getIstComponents(new Date());
  const todayDate = ist.normalizedDate;
  const monthStart = params.startDate
    ? new Date(Date.UTC(params.startDate.getFullYear(), params.startDate.getMonth(), params.startDate.getDate()))
    : new Date(Date.UTC(params.year, params.month - 1, 1));
  const monthEnd = params.endDate
    ? new Date(Date.UTC(params.endDate.getFullYear(), params.endDate.getMonth(), params.endDate.getDate(), 23, 59, 59, 999))
    : new Date(Date.UTC(params.year, params.month, 0, 23, 59, 59, 999));

  const [monthlyReports, todayReports] = await Promise.all([
    db.salesCallReport.findMany({
      where: {
        reportDate: { gte: monthStart, lte: monthEnd },
        ...(params.employeeIds ? { employeeId: { in: params.employeeIds } } : {}),
      },
      select: {
        employeeId: true,
        totalCalls: true,
        totalTalkTimeMinutes: true,
      },
    }),
    db.salesCallReport.findMany({
      where: {
        reportDate: todayDate,
        ...(params.employeeIds ? { employeeId: { in: params.employeeIds } } : {}),
      },
      select: {
        employeeId: true,
        totalCalls: true,
        totalTalkTimeMinutes: true,
      },
    }),
  ]);

  const map = new Map<string, EmployeeCallStats>();
  const getEntry = (id: string): EmployeeCallStats => {
    const existing = map.get(id);
    if (existing) return existing;
    const fresh: EmployeeCallStats = {
      dailyCalls: 0,
      dailyTalkTimeMinutes: 0,
      monthlyCalls: 0,
      monthlyTalkTimeMinutes: 0,
    };
    map.set(id, fresh);
    return fresh;
  };

  for (const r of monthlyReports) {
    const entry = getEntry(r.employeeId);
    entry.monthlyCalls += r.totalCalls || 0;
    entry.monthlyTalkTimeMinutes = Number(
      (entry.monthlyTalkTimeMinutes + (r.totalTalkTimeMinutes || 0)).toFixed(2)
    );
  }

  for (const r of todayReports) {
    const entry = getEntry(r.employeeId);
    entry.dailyCalls += r.totalCalls || 0;
    entry.dailyTalkTimeMinutes = Number((r.totalTalkTimeMinutes || 0).toFixed(2));
  }

  return map;
}

