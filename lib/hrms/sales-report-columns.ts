import { db } from "@/lib/db";
import { AuthUser } from "@/lib/auth/session";
import { SalesReportColumnFieldType, SystemRole } from "@prisma/client";
import { isItDepartmentName, isSuperAdminUser } from "@/lib/auth/role-utils";
import { getIstComponents } from "@/lib/hrms/attendance-rules";
import {
  canImportSalesReports,
  normalizeReportDate,
  parseTalkTimeToMinutes,
} from "./sales-reports";

export type SalesReportImportScope = "TT_ONLY" | "DISPOSITION_ONLY" | "BOTH";

export interface SerializedSalesReportColumn {
  id: string;
  key: string;
  label: string;
  fieldType: SalesReportColumnFieldType;
  options: string[] | null;
  isRequired: boolean;
  isSystem: boolean;
  isVisible: boolean;
  sortOrder: number;
  importScope: string;
}

export const CORE_LOCKED_REPORT_KEYS = new Set(["bdmEmail", "disposition"]);
export const STANDARD_SALES_REPORT_KEYS = new Set([
  "bdmEmail",
  "bdmName",
  "reportDate",
  "totalCalls",
  "totalTalkTimeMinutes",
  "disposition",
]);

export const DEFAULT_SALES_REPORT_COLUMNS: Array<{
  key: string;
  label: string;
  fieldType: SalesReportColumnFieldType;
  options?: string[];
  isRequired: boolean;
  isSystem: boolean;
  isVisible: boolean;
  sortOrder: number;
  importScope: SalesReportImportScope;
}> = [
  {
    key: "bdmEmail",
    label: "BDM Email",
    fieldType: SalesReportColumnFieldType.EMAIL,
    isRequired: true,
    isSystem: true,
    isVisible: true,
    sortOrder: 1,
    importScope: "BOTH",
  },
  {
    key: "bdmName",
    label: "BDM Name",
    fieldType: SalesReportColumnFieldType.TEXT,
    isRequired: false,
    isSystem: false,
    isVisible: true,
    sortOrder: 2,
    importScope: "BOTH",
  },
  {
    key: "reportDate",
    label: "Report Date",
    fieldType: SalesReportColumnFieldType.DATE,
    isRequired: false,
    isSystem: false,
    isVisible: true,
    sortOrder: 3,
    importScope: "BOTH",
  },
  {
    key: "totalCalls",
    label: "Total Calls",
    fieldType: SalesReportColumnFieldType.NUMBER,
    isRequired: true,
    isSystem: false,
    isVisible: true,
    sortOrder: 4,
    importScope: "TT_ONLY",
  },
  {
    key: "totalTalkTimeMinutes",
    label: "Talk Time",
    fieldType: SalesReportColumnFieldType.DURATION,
    isRequired: true,
    isSystem: false,
    isVisible: true,
    sortOrder: 5,
    importScope: "TT_ONLY",
  },
  {
    key: "disposition",
    label: "Disposition / Call Status",
    fieldType: SalesReportColumnFieldType.TEXT,
    isRequired: true,
    isSystem: true,
    isVisible: true,
    sortOrder: 6,
    importScope: "DISPOSITION_ONLY",
  },
];

export function sanitizeReportSelectOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const val = String(item ?? "").trim();
    if (!val) continue;
    const lower = val.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      out.push(val);
    }
  }
  return out;
}

export function canManageSalesReportColumns(
  user: Pick<AuthUser, "role" | "systemRole" | "department" | "jobTitle"> | null | undefined,
  employeeDesignation?: string | null
): boolean {
  if (!user) return false;
  if (
    isSuperAdminUser(user) ||
    (user.systemRole === SystemRole.ADMIN && !isItDepartmentName(user.department))
  ) {
    return true;
  }
  return canImportSalesReports(user, employeeDesignation);
}

export async function ensureSalesReportDefaultColumns(createdById?: string | null) {
  const existing = await db.salesReportColumn.findMany({
    orderBy: { sortOrder: "asc" },
  });
  const existingKeys = new Set(existing.map((c) => c.key));
  const missing = DEFAULT_SALES_REPORT_COLUMNS.filter((c) => !existingKeys.has(c.key));

  if (missing.length > 0) {
    await db.salesReportColumn.createMany({
      data: missing.map((col) => ({
        key: col.key,
        label: col.label,
        fieldType: col.fieldType,
        options: col.options ? col.options : undefined,
        isRequired: col.isRequired,
        isSystem: col.isSystem,
        isVisible: col.isVisible,
        sortOrder: col.sortOrder,
        importScope: col.importScope,
        createdById: createdById || null,
      })),
      skipDuplicates: true,
    });
    return db.salesReportColumn.findMany({ orderBy: { sortOrder: "asc" } });
  }

  return existing;
}

export function serializeSalesReportColumns(
  cols: Awaited<ReturnType<typeof ensureSalesReportDefaultColumns>>
): SerializedSalesReportColumn[] {
  return cols.map((c) => ({
    id: c.id,
    key: c.key,
    label: c.label,
    fieldType: c.fieldType,
    options: Array.isArray(c.options) ? c.options.map((o) => String(o)) : null,
    isRequired: c.isRequired,
    isSystem: c.isSystem,
    isVisible: c.isVisible,
    sortOrder: c.sortOrder,
    importScope: c.importScope || "BOTH",
  }));
}

/**
 * Normalizes a dialer disposition label cleanly:
 * - Trims whitespace and collapses internal double spaces
 * - Preserves short uppercase acronyms (e.g., RNR, DND, NI, OTP)
 * - Otherwise converts to clean Title Case so "interested", "Interested", "INTERESTED " merge
 */
export function normalizeDispositionLabel(raw: unknown): string {
  const collapsed = String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ");
  if (!collapsed) return "";

  const words = collapsed.split(" ");
  return words
    .map((w) => {
      if (w.length <= 4 && /^[A-Z0-9]+$/.test(w)) {
        return w;
      }
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(" ");
}

/**
 * Parses Excel serial numbers, YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, or ISO dates into IST @db.Date.
 */
export function parseFlexibleReportDate(
  raw: unknown,
  fallbackDate: Date
): { date: Date; valid: boolean } {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { date: fallbackDate, valid: true };
  }

  if (typeof raw === "number" && !isNaN(raw) && raw > 20000 && raw < 90000) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    const utcMs = excelEpoch + Math.round(raw) * 86400000;
    const d = new Date(utcMs);
    return {
      date: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())),
      valid: true,
    };
  }

  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return { date: normalizeReportDate(str), valid: true };
  }

  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const dd = Number(dmyMatch[1]);
    const mm = Number(dmyMatch[2]);
    const yyyy = Number(dmyMatch[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return { date: new Date(Date.UTC(yyyy, mm - 1, dd)), valid: true };
    }
  }

  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return { date: getIstComponents(parsed).normalizedDate, valid: true };
  }

  return { date: fallbackDate, valid: false };
}

export function validateSalesReportRowAgainstColumns(params: {
  raw: Record<string, unknown>;
  columns: SerializedSalesReportColumn[];
  mode: "TT" | "DISPOSITION";
  fallbackDate: Date;
}): {
  valid: boolean;
  firstError?: string;
  normalized: {
    bdmEmail: string;
    bdmName: string;
    reportDate: Date;
    totalCalls: number;
    totalTalkTimeMinutes: number;
    disposition: string;
    customFields: Record<string, unknown>;
  };
} {
  const { raw, columns, mode, fallbackDate } = params;
  const targetScopes =
    mode === "TT"
      ? new Set(["BOTH", "TT_ONLY"])
      : new Set(["BOTH", "DISPOSITION_ONLY"]);

  const errors: string[] = [];
  const bdmEmail = String(raw.bdmEmail ?? "").trim().toLowerCase();
  const bdmName = String(raw.bdmName ?? "").trim();

  const rawDate = raw.reportDate;
  const parsedDate = parseFlexibleReportDate(rawDate, fallbackDate);

  const callsRaw = String(raw.totalCalls ?? "").trim();
  const callsNum = callsRaw
    ? Number(callsRaw.replace(/[^0-9.-]/g, ""))
    : 0;
  const totalCalls = !isNaN(callsNum) && callsNum >= 0 ? Math.floor(callsNum) : 0;

  const ttRaw = raw.totalTalkTime ?? raw.totalTalkTimeMinutes;
  const parsedTt = parseTalkTimeToMinutes(ttRaw);
  const totalTalkTimeMinutes = parsedTt ?? 0;

  const disposition = normalizeDispositionLabel(raw.disposition);

  const incomingCustom: Record<string, unknown> =
    raw.customFields &&
    typeof raw.customFields === "object" &&
    !Array.isArray(raw.customFields)
      ? { ...(raw.customFields as Record<string, unknown>) }
      : {};

  const standardVal: Record<string, string> = {
    bdmEmail,
    bdmName,
    reportDate:
      rawDate !== undefined && rawDate !== null ? String(rawDate).trim() : "",
    totalCalls: callsRaw,
    totalTalkTimeMinutes:
      ttRaw !== undefined && ttRaw !== null ? String(ttRaw).trim() : "",
    disposition,
  };

  for (const col of columns) {
    if (!targetScopes.has(col.importScope || "BOTH")) continue;

    const isCore = CORE_LOCKED_REPORT_KEYS.has(col.key);
    const isRequired =
      col.isRequired ||
      col.key === "bdmEmail" ||
      (mode === "DISPOSITION" && col.key === "disposition");

    const strVal = STANDARD_SALES_REPORT_KEYS.has(col.key)
      ? standardVal[col.key] ?? ""
      : String(incomingCustom[col.key] ?? "").trim();

    if (isRequired && !strVal) {
      errors.push(`${col.label} is required`);
      continue;
    }

    if (!strVal) continue;

    if (col.key === "bdmEmail" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
      errors.push(`${col.label} must be a valid email address`);
      continue;
    }

    if (col.key === "reportDate" && !parsedDate.valid) {
      errors.push(`${col.label} must be a valid date`);
      continue;
    }

    if (col.key === "totalCalls") {
      if (isNaN(callsNum) || callsNum < 0) {
        errors.push(`${col.label} must be >= 0`);
      }
      continue;
    }

    if (col.key === "totalTalkTimeMinutes") {
      if (parsedTt === null || parsedTt < 0) {
        errors.push(`${col.label} must be a valid duration (e.g., 01:25:00 or 45)`);
      }
      continue;
    }

    if (isCore) continue;

    switch (col.fieldType) {
      case SalesReportColumnFieldType.EMAIL: {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
          errors.push(`${col.label} must be a valid email`);
        }
        break;
      }
      case SalesReportColumnFieldType.NUMBER: {
        const n = Number(strVal.replace(/[^0-9.-]/g, ""));
        if (isNaN(n)) {
          errors.push(`${col.label} must be a valid number`);
        } else if (!STANDARD_SALES_REPORT_KEYS.has(col.key)) {
          incomingCustom[col.key] = n;
        }
        break;
      }
      case SalesReportColumnFieldType.DURATION: {
        const mins = parseTalkTimeToMinutes(strVal);
        if (mins === null) {
          errors.push(`${col.label} must be a valid duration`);
        } else if (!STANDARD_SALES_REPORT_KEYS.has(col.key)) {
          incomingCustom[col.key] = mins;
        }
        break;
      }
      case SalesReportColumnFieldType.DATE: {
        const d = parseFlexibleReportDate(strVal, fallbackDate);
        if (!d.valid) {
          errors.push(`${col.label} must be a valid date`);
        } else if (!STANDARD_SALES_REPORT_KEYS.has(col.key)) {
          incomingCustom[col.key] = d.date.toISOString().slice(0, 10);
        }
        break;
      }
      case SalesReportColumnFieldType.SELECT: {
        const opts = sanitizeReportSelectOptions(col.options);
        if (opts.length > 0) {
          const matched = opts.find((o) => o.toLowerCase() === strVal.toLowerCase());
          if (!matched) {
            errors.push(`${col.label} must be one of: ${opts.join(", ")}`);
          } else if (!STANDARD_SALES_REPORT_KEYS.has(col.key)) {
            incomingCustom[col.key] = matched;
          }
        }
        break;
      }
      default:
        break;
    }
  }

  return {
    valid: errors.length === 0,
    firstError: errors[0],
    normalized: {
      bdmEmail,
      bdmName,
      reportDate: parsedDate.date,
      totalCalls,
      totalTalkTimeMinutes,
      disposition,
      customFields: incomingCustom,
    },
  };
}
