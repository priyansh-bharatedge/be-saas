import { Deal, DealStage, LegalStatus, OperationStage, PermissionDataScope, Prisma, PrismaClient } from "@prisma/client";
import type { AuthUser } from "@/lib/auth/session";
import { checkPermission, isSuperAdminUser } from "@/lib/auth/rbac";
import { normalizeTeamType } from "@/lib/validations/operation";
import { db } from "@/lib/db";

export type DbOrTx = PrismaClient | Prisma.TransactionClient;

const IST_OFFSET_MS = 19_800_000;

/**
 * Verifies strict RBAC import access (`canImport` with ALL or DEPARTMENT scope, or Super Admin).
 */
export async function requireCrmImportAccess(
  user: AuthUser | null,
  moduleKey: "deals" | "operations"
): Promise<{ allowed: true } | { allowed: false; status: number; error: string }> {
  if (!user) {
    return { allowed: false, status: 401, error: "Unauthorized. Please log in." };
  }

  if (isSuperAdminUser(user)) {
    return { allowed: true };
  }

  const perm = await checkPermission(user, "CRM", moduleKey, "canImport");
  if (!perm.allowed) {
    return {
      allowed: false,
      status: 403,
      error: `Forbidden: You do not have import permission for CRM ${moduleKey}.`,
    };
  }

  if (
    perm.dataScope !== PermissionDataScope.ALL &&
    perm.dataScope !== PermissionDataScope.DEPARTMENT
  ) {
    return {
      allowed: false,
      status: 403,
      error: `Forbidden: Importing CRM ${moduleKey} requires ALL or DEPARTMENT scope.`,
    };
  }

  return { allowed: true };
}

/**
 * Parses a date input (Excel serial date, YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, or JS Date)
 * strictly into an IST calendar Date (`Date.UTC(y, m - 1, d)`) safe for Postgres `@db.Date`.
 */
export function parseIstImportDate(raw: unknown): { date: Date; isoDate: string } | null {
  if (raw === null || raw === undefined || raw === "") return null;

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const shifted = new Date(raw.getTime() + IST_OFFSET_MS);
    const y = shifted.getUTCFullYear();
    const m = shifted.getUTCMonth() + 1;
    const d = shifted.getUTCDate();
    return makeIstUtcDate(y, m, d);
  }

  // Excel serial number (number or 5-digit string e.g. 46328 or 46328.5)
  const numeric =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\d{5}(\.\d+)?$/.test(raw.trim())
      ? Number(raw.trim())
      : null;
  if (numeric !== null && Number.isFinite(numeric) && numeric > 20000 && numeric < 90000) {
    const wholeDays = Math.floor(numeric);
    const dt = new Date(Date.UTC(1899, 11, 30 + wholeDays));
    if (Number.isNaN(dt.getTime())) return null;
    return makeIstUtcDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD (or YYYY/MM/DD)
  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s.*|T.*)?$/.exec(str);
  if (ymd) {
    return makeIstUtcDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(str);
  if (dmy) {
    return makeIstUtcDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
  }

  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  const shifted = new Date(parsed.getTime() + IST_OFFSET_MS);
  return makeIstUtcDate(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate()
  );
}

function makeIstUtcDate(y: number, m: number, d: number): { date: Date; isoDate: string } | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    return null;
  }
  const isoDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { date: dt, isoDate };
}

/**
 * Strips currency symbols (`₹`, `$`), commas, and spaces cleanly. Rejects invalid non-numeric text.
 */
export function parseCurrencyNumber(
  raw: unknown,
  opts: { allowEmpty?: boolean; defaultValue?: number } = {}
): { ok: true; value: number; isEmpty: boolean } | { ok: false; error: string } {
  const { allowEmpty = true, defaultValue = 0 } = opts;
  if (raw === null || raw === undefined) {
    return allowEmpty
      ? { ok: true, value: defaultValue, isEmpty: true }
      : { ok: false, error: "Numeric value is required" };
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { ok: false, error: "Invalid number (NaN/Infinity)" };
    return { ok: true, value: Math.round(raw * 100) / 100, isEmpty: false };
  }
  const str = String(raw).trim();
  if (!str || str === "-" || str === "—") {
    return allowEmpty
      ? { ok: true, value: defaultValue, isEmpty: true }
      : { ok: false, error: "Numeric value is required" };
  }
  const cleaned = str.replace(/[₹$,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { ok: false, error: `Invalid numeric amount: "${str}"` };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: `Invalid numeric amount: "${str}"` };
  }
  return { ok: true, value: Math.round(parsed * 100) / 100, isEmpty: false };
}

/**
 * Normalizes Indian 10-digit phone numbers (strips +91 / leading 0 / punctuation).
 */
export function normalizeIndianPhone(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

export function cleanText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).trim();
}

export function extractMappedRow(
  rawRow: Record<string, any>,
  mapping: Record<string, string>
): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [header, targetKey] of Object.entries(mapping)) {
    if (!targetKey || targetKey === "__SKIP__") continue;
    const val = rawRow[header];
    if (result[targetKey] === undefined || result[targetKey] === "" || result[targetKey] === null) {
      result[targetKey] = val;
    }
  }
  return result;
}

// ============================================================================
// EMPLOYEE RESOLVER
// ============================================================================

export interface EmployeeMatchResult {
  status: "MATCHED" | "EMPTY" | "UNMAPPED" | "AMBIGUOUS";
  employeeId: string | null;
  employeeName: string | null;
  rawInput: string;
  candidates?: string[];
}

export interface EmployeeResolver {
  resolve: (raw: unknown, fallbackRaw?: unknown) => EmployeeMatchResult;
  resolveMulti: (rawList: unknown) => {
    matchedIds: string[];
    unresolvedTokens: string[];
  };
}

export async function loadEmployeeResolver(tx: DbOrTx = db): Promise<EmployeeResolver> {
  const employees = await tx.employee.findMany({
    where: { status: { not: "TERMINATED" } },
    select: { id: true, firstName: true, lastName: true, workEmail: true },
  });

  const byEmail = new Map<string, { id: string; fullName: string }>();
  const byFullName = new Map<string, { id: string; fullName: string }[]>();
  const byFirstName = new Map<string, { id: string; fullName: string }[]>();

  for (const e of employees) {
    const fullName = `${e.firstName} ${e.lastName}`.trim().replace(/\s+/g, " ");
    const item = { id: e.id, fullName };
    if (e.workEmail) {
      byEmail.set(e.workEmail.trim().toLowerCase(), item);
    }
    const normFull = fullName.toLowerCase();
    if (!byFullName.has(normFull)) byFullName.set(normFull, []);
    byFullName.get(normFull)!.push(item);

    const first = e.firstName.trim().toLowerCase();
    if (first) {
      if (!byFirstName.has(first)) byFirstName.set(first, []);
      byFirstName.get(first)!.push(item);
    }
  }

  const resolveSingle = (val: unknown): EmployeeMatchResult => {
    const raw = cleanText(val);
    if (!raw) {
      return { status: "EMPTY", employeeId: null, employeeName: null, rawInput: "" };
    }
    const norm = raw.toLowerCase().replace(/\s+/g, " ");

    // 1. Exact workEmail
    const emailMatch = byEmail.get(norm);
    if (emailMatch) {
      return {
        status: "MATCHED",
        employeeId: emailMatch.id,
        employeeName: emailMatch.fullName,
        rawInput: raw,
      };
    }

    // 2. Exact full name
    const fullMatches = byFullName.get(norm);
    if (fullMatches && fullMatches.length === 1) {
      return {
        status: "MATCHED",
        employeeId: fullMatches[0].id,
        employeeName: fullMatches[0].fullName,
        rawInput: raw,
      };
    }
    if (fullMatches && fullMatches.length > 1) {
      return {
        status: "AMBIGUOUS",
        employeeId: null,
        employeeName: null,
        rawInput: raw,
        candidates: fullMatches.map((m) => m.fullName),
      };
    }

    // 3. Unique first name match
    const firstMatches = byFirstName.get(norm);
    if (firstMatches && firstMatches.length === 1) {
      return {
        status: "MATCHED",
        employeeId: firstMatches[0].id,
        employeeName: firstMatches[0].fullName,
        rawInput: raw,
      };
    }
    if (firstMatches && firstMatches.length > 1) {
      return {
        status: "AMBIGUOUS",
        employeeId: null,
        employeeName: null,
        rawInput: raw,
        candidates: firstMatches.map((m) => m.fullName),
      };
    }

    return { status: "UNMAPPED", employeeId: null, employeeName: null, rawInput: raw };
  };

  return {
    resolve(raw: unknown, fallbackRaw?: unknown): EmployeeMatchResult {
      const primary = resolveSingle(raw);
      if (primary.status === "MATCHED" || !fallbackRaw) return primary;
      const secondary = resolveSingle(fallbackRaw);
      if (secondary.status !== "EMPTY") return secondary;
      return primary;
    },
    resolveMulti(rawList: unknown) {
      const raw = cleanText(rawList);
      if (!raw) return { matchedIds: [], unresolvedTokens: [] };
      const tokens = raw
        .split(/[,;|]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const matchedIds = new Set<string>();
      const unresolvedTokens: string[] = [];
      for (const token of tokens) {
        const res = resolveSingle(token);
        if (res.status === "MATCHED" && res.employeeId) {
          matchedIds.add(res.employeeId);
        } else {
          unresolvedTokens.push(token);
        }
      }
      return {
        matchedIds: Array.from(matchedIds),
        unresolvedTokens,
      };
    },
  };
}

// ============================================================================
// PARENT DEAL LOOKUP RESOLVER (ZERO ORPHAN GUARANTEE)
// ============================================================================

export interface ParentDealCandidate {
  externalRefId?: string;
  importRefCode?: string;
  dealNumber?: string;
  dealId?: string;
  companyName?: string;
  bookingDateIso?: string;
}

export type MinimalParentDeal = Pick<
  Deal,
  "id" | "dealNumber" | "externalRefId" | "importRefCode" | "companyName" | "bookingDate" | "title"
>;

export interface ParentDealResolver {
  resolve: (c: ParentDealCandidate) => {
    matched: boolean;
    matchType?: "externalRefId" | "importRefCode" | "dealNumber" | "dealId" | "companyDate" | "ambiguous";
    deal?: MinimalParentDeal;
  };
}

export async function loadParentDealResolver(
  tx: DbOrTx = db,
  options: { enableCompanyDateFallback?: boolean } = {}
): Promise<ParentDealResolver> {
  const allDeals = await tx.deal.findMany({
    select: {
      id: true,
      dealNumber: true,
      externalRefId: true,
      importRefCode: true,
      companyName: true,
      bookingDate: true,
      title: true,
    },
  });

  const byExternalRef = new Map<string, MinimalParentDeal>();
  const byImportRef = new Map<string, MinimalParentDeal>();
  const byDealNumber = new Map<string, MinimalParentDeal>();
  const byId = new Map<string, MinimalParentDeal>();
  const byCompanyDate = new Map<string, MinimalParentDeal[]>();

  for (const d of allDeals) {
    byId.set(d.id, d);
    if (d.externalRefId) byExternalRef.set(d.externalRefId.trim(), d);
    if (d.importRefCode) byImportRef.set(d.importRefCode.trim().toLowerCase(), d);
    if (d.dealNumber) byDealNumber.set(d.dealNumber.trim().toLowerCase(), d);

    const bIso = d.bookingDate ? d.bookingDate.toISOString().split("T")[0] : "";
    const compKey = `${(d.companyName || "").trim().toLowerCase().replace(/\s+/g, " ")}|${bIso}`;
    if (!byCompanyDate.has(compKey)) byCompanyDate.set(compKey, []);
    byCompanyDate.get(compKey)!.push(d);
  }

  return {
    resolve(c: ParentDealCandidate) {
      const candidates = [c.externalRefId, c.importRefCode, c.dealNumber, c.dealId]
        .map((v) => cleanText(v))
        .filter(Boolean);

      // 1. Exact externalRefId
      for (const val of candidates) {
        const hit = byExternalRef.get(val);
        if (hit) return { matched: true, matchType: "externalRefId", deal: hit };
      }

      // 2. Exact importRefCode
      for (const val of candidates) {
        const hit = byImportRef.get(val.toLowerCase());
        if (hit) return { matched: true, matchType: "importRefCode", deal: hit };
      }

      // 3. Exact dealNumber (case-insensitive)
      for (const val of candidates) {
        const hit = byDealNumber.get(val.toLowerCase());
        if (hit) return { matched: true, matchType: "dealNumber", deal: hit };
      }

      // 4. Exact Deal.id
      for (const val of candidates) {
        const hit = byId.get(val);
        if (hit) return { matched: true, matchType: "dealId", deal: hit };
      }

      // 5. Optional fallback: unique Company Name + Booking Date
      if (options.enableCompanyDateFallback && c.companyName && c.bookingDateIso) {
        const compKey = `${c.companyName.trim().toLowerCase().replace(/\s+/g, " ")}|${c.bookingDateIso}`;
        const hits = byCompanyDate.get(compKey) || [];
        if (hits.length === 1) {
          return { matched: true, matchType: "companyDate", deal: hits[0] };
        }
        if (hits.length > 1) {
          return { matched: false, matchType: "ambiguous" };
        }
      }

      return { matched: false };
    },
  };
}

// ============================================================================
// STAGE & STATUS NORMALIZERS
// ============================================================================

export function normalizeDealImportStage(raw: unknown): {
  stage: DealStage;
  accountsStatus: string;
  isQualityPassed: boolean;
} {
  const s = cleanText(raw).toLowerCase();
  if (s.includes("quality")) {
    return { stage: DealStage.CLOSED_WON, accountsStatus: "QUALITY", isQualityPassed: true };
  }
  if (s.includes("operation")) {
    return { stage: DealStage.CLOSED_WON, accountsStatus: "SENT_TO_OPERATION", isQualityPassed: false };
  }
  if (s.includes("legal")) {
    return { stage: DealStage.NEGOTIATION, accountsStatus: "SENT_TO_LEGAL", isQualityPassed: false };
  }
  if (s.includes("closed_won") || s.includes("closed won") || s === "won") {
    return { stage: DealStage.CLOSED_WON, accountsStatus: "ACCOUNTS_VERIFIED", isQualityPassed: false };
  }
  if (s.includes("closed_lost") || s.includes("closed lost") || s === "lost") {
    return { stage: DealStage.CLOSED_LOST, accountsStatus: "DRAFT", isQualityPassed: false };
  }
  if (s.includes("negot")) {
    return { stage: DealStage.NEGOTIATION, accountsStatus: "PENDING_ACCOUNTS", isQualityPassed: false };
  }
  if (s.includes("qualif")) {
    return { stage: DealStage.QUALIFIED, accountsStatus: "DRAFT", isQualityPassed: false };
  }
  if (s === "lead") {
    return { stage: DealStage.LEAD, accountsStatus: "DRAFT", isQualityPassed: false };
  }
  return { stage: DealStage.PROPOSAL, accountsStatus: "PENDING_ACCOUNTS", isQualityPassed: false };
}

export function normalizeLegalImportStatus(raw: unknown): LegalStatus {
  const s = cleanText(raw).toLowerCase();
  if (s.includes("execut")) return LegalStatus.EXECUTED;
  if (s.includes("receiv")) return LegalStatus.RECEIVED;
  if (s.includes("sent")) return LegalStatus.SENT;
  if (s.includes("draft")) return LegalStatus.DRAFTED;
  if (s.includes("progress") || s === "in_progress" || s === "in-progress") return LegalStatus.IN_PROGRESS;
  if (s.includes("review")) return LegalStatus.UNDER_REVIEW;
  if (s.includes("reject")) return LegalStatus.REJECTED;
  return LegalStatus.PENDING;
}

export function normalizeOperationImportStageAndStatus(params: {
  rawInternalStage: unknown;
  rawSentToQuality: unknown;
  teamType: unknown;
}): {
  teamType: string;
  stage: OperationStage;
  internalStage: string;
  status: string;
} {
  const teamType = normalizeTeamType(cleanText(params.teamType));
  const rawStg = cleanText(params.rawInternalStage);
  const qualityFlag = cleanText(params.rawSentToQuality).toLowerCase();
  const isQuality =
    qualityFlag === "yes" ||
    qualityFlag === "true" ||
    qualityFlag === "1" ||
    rawStg.toLowerCase() === "closed won" ||
    rawStg.toLowerCase() === "quality";

  const internalStage = rawStg || (isQuality ? "Closed Won" : "Document pending from client");
  const stage = isQuality ? OperationStage.QUALITY : OperationStage.OPERATION;
  const status = isQuality
    ? "COMPLETED"
    : internalStage.toLowerCase() === "hold"
    ? "ON_HOLD"
    : internalStage.toLowerCase() === "ineligible" || internalStage.toLowerCase() === "cancel"
    ? "REJECTED"
    : "IN_PROGRESS";

  return { teamType, stage, internalStage, status };
}

/**
 * Normalizes a service name key for deduplication across Subform & InternalOperations.
 */
export function normalizeServiceKey(name: unknown): string {
  return cleanText(name).toLowerCase().replace(/\s+/g, " ");
}
