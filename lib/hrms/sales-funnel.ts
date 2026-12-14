import { z } from "zod";
import { db } from "@/lib/db";
import {
  FunnelColumnFieldType,
  NotificationType,
  Role,
  SalesFunnelSheetType,
  SystemRole,
} from "@prisma/client";
import { AuthUser } from "@/lib/auth/session";
import { isItDepartmentName, isSuperAdminUser } from "@/lib/auth/role-utils";
import { getBranchKey } from "@/lib/constants/branches";
import { getIstComponents } from "@/lib/hrms/attendance-rules";

export const FUNNEL_ENTRY_STATUSES = [
  "Pending",
  "Prospect",
  "Introduction",
  "Follow-Up",
  "Interested",
  "Proposal Sent",
  "Converted",
  "Not Interested",
] as const;

export type FunnelEntryStatus = string;

/**
 * Splits/trims comma-separated strings or arrays into clean, deduplicated (case-insensitive)
 * option labels while preserving the user's original casing.
 */
export function sanitizeFunnelSelectOptions(raw: unknown): string[] {
  const items: string[] =
    typeof raw === "string"
      ? raw.split(",")
      : Array.isArray(raw)
        ? raw.map((item) => String(item ?? ""))
        : [];

  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
  }
  return cleaned;
}

/**
 * Extracts live SELECT options from a column definition, falling back only when null/empty.
 */
export function getDynamicSelectOptions(
  col?: { options?: unknown } | null,
  fallback: readonly string[] = []
): string[] {
  const live = sanitizeFunnelSelectOptions(col?.options);
  return live.length > 0 ? live : [...fallback];
}

/**
 * Returns live options configured on the Sales Funnel `status` column.
 */
export function getStatusColumnOptions(
  columns: Array<{ key: string; options?: unknown }>
): string[] {
  const statusCol = columns.find((c) => c.key === "status");
  return getDynamicSelectOptions(statusCol, FUNNEL_ENTRY_STATUSES);
}

export function isNotInterestedStatus(status?: string | null): boolean {
  return String(status ?? "").trim().toLowerCase() === "not interested";
}

export function isConvertedStatus(status?: string | null): boolean {
  return String(status ?? "").trim().toLowerCase() === "converted";
}

export function isClosedFunnelStatus(status?: string | null): boolean {
  return isConvertedStatus(status) || isNotInterestedStatus(status);
}

/**
 * Maps known core statuses (case-insensitively) to distinct Tailwind classes and gives
 * any custom/newly added status clean neutral pill styling in Light & Dark modes.
 */
export function getFunnelStatusToneClass(
  status?: string | null,
  variant: "select" | "pill" = "select"
): string {
  const s = String(status ?? "").trim().toLowerCase();
  if (s === "converted") {
    return variant === "pill"
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
      : "bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-300";
  }
  if (s === "not interested") {
    return variant === "pill"
      ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
      : "bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-300";
  }
  if (s === "prospect") {
    return variant === "pill"
      ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
      : "bg-indigo-50 border-indigo-300 text-indigo-800 dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300";
  }
  if (s === "introduction") {
    return variant === "pill"
      ? "bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300"
      : "bg-violet-50 border-violet-300 text-violet-800 dark:bg-violet-950/50 dark:border-violet-800 dark:text-violet-300";
  }
  if (s === "interested" || s === "proposal sent") {
    return variant === "pill"
      ? "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
      : "bg-sky-50 border-sky-300 text-sky-800 dark:bg-sky-950/50 dark:border-sky-800 dark:text-sky-300";
  }
  if (s === "follow-up") {
    return variant === "pill"
      ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
      : "bg-amber-50/70 border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300";
  }
  return variant === "pill"
    ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100";
}

export type MissedEscalationTier =
  | "UP_TO_10K"
  | "10K_TO_50K"
  | "50K_TO_1L"
  | "ABOVE_1L";

export interface EscalationTierMeta {
  tier: MissedEscalationTier;
  rank: number;
  label: string;
  badge: string;
  audienceSummary: string;
}

export interface DefaultFunnelColumnDef {
  key: string;
  label: string;
  fieldType: FunnelColumnFieldType;
  options?: string[];
  isRequired: boolean;
  isSystem: boolean;
  isVisible: boolean;
  sortOrder: number;
}

export const DEFAULT_FUNNEL_COLUMNS: DefaultFunnelColumnDef[] = [
  {
    key: "bdmEmail",
    label: "BDM Email",
    fieldType: FunnelColumnFieldType.EMAIL,
    isRequired: true,
    isSystem: true,
    isVisible: true,
    sortOrder: 0,
  },
  {
    key: "contactPersonName",
    label: "Name",
    fieldType: FunnelColumnFieldType.TEXT,
    isRequired: true,
    isSystem: false,
    isVisible: true,
    sortOrder: 1,
  },
  {
    key: "companyName",
    label: "Company",
    fieldType: FunnelColumnFieldType.TEXT,
    isRequired: true,
    isSystem: false,
    isVisible: true,
    sortOrder: 2,
  },
  {
    key: "phone",
    label: "Number",
    fieldType: FunnelColumnFieldType.PHONE,
    isRequired: true,
    isSystem: false,
    isVisible: true,
    sortOrder: 3,
  },
  {
    key: "email",
    label: "Email",
    fieldType: FunnelColumnFieldType.EMAIL,
    isRequired: false,
    isSystem: false,
    isVisible: true,
    sortOrder: 4,
  },
  {
    key: "city",
    label: "City",
    fieldType: FunnelColumnFieldType.TEXT,
    isRequired: false,
    isSystem: false,
    isVisible: true,
    sortOrder: 5,
  },
  {
    key: "state",
    label: "State",
    fieldType: FunnelColumnFieldType.TEXT,
    isRequired: false,
    isSystem: false,
    isVisible: true,
    sortOrder: 6,
  },
  {
    key: "serviceInquired",
    label: "Service Inquired",
    fieldType: FunnelColumnFieldType.TEXT,
    isRequired: true,
    isSystem: false,
    isVisible: true,
    sortOrder: 7,
  },
  {
    key: "ticketSize",
    label: "Ticket Size",
    fieldType: FunnelColumnFieldType.NUMBER,
    isRequired: true,
    isSystem: true,
    isVisible: true,
    sortOrder: 8,
  },
  {
    key: "status",
    label: "Status",
    fieldType: FunnelColumnFieldType.SELECT,
    options: [...FUNNEL_ENTRY_STATUSES],
    isRequired: true,
    isSystem: true,
    isVisible: true,
    sortOrder: 9,
  },
  {
    key: "followUpDate",
    label: "Follow-Up Date",
    fieldType: FunnelColumnFieldType.DATE,
    isRequired: false,
    isSystem: true,
    isVisible: true,
    sortOrder: 10,
  },
  {
    key: "remark",
    label: "Remark",
    fieldType: FunnelColumnFieldType.TEXTAREA,
    isRequired: false,
    isSystem: true,
    isVisible: true,
    sortOrder: 11,
  },
];

export const CORE_SYSTEM_COLUMN_KEYS = new Set([
  "bdmEmail",
  "ticketSize",
  "status",
  "followUpDate",
  "remark",
]);

export interface DynamicFunnelColumnDef {
  id?: string;
  key: string;
  label: string;
  fieldType: FunnelColumnFieldType;
  options?: unknown;
  isRequired: boolean;
  isSystem: boolean;
  isVisible: boolean;
  sortOrder: number;
}

export function getIstDateKey(date: Date = new Date()): string {
  return getIstComponents(date).normalizedDate.toISOString().slice(0, 10);
}

export function getFunnelDisplayLabel(entry: {
  companyName?: string | null;
  contactPersonName?: string | null;
  phone?: string | null;
}): string {
  const company = (entry.companyName || "").trim();
  const person = (entry.contactPersonName || "").trim();
  const phone = (entry.phone || "").trim();
  return company || person || phone || "Prospect";
}

export function normalizeFunnelStatusInput(
  raw: unknown,
  allowedOptions?: readonly string[]
): FunnelEntryStatus {
  const trimmed = String(raw ?? "").trim();
  const opts =
    allowedOptions && allowedOptions.length > 0
      ? allowedOptions
      : FUNNEL_ENTRY_STATUSES;
  const fallback =
    opts.find((s) => s.toLowerCase() === "pending") || opts[0] || "Pending";
  if (!trimmed) return fallback;

  const clean = trimmed.toLowerCase();
  const exact = opts.find((s) => s.toLowerCase() === clean);
  if (exact) return exact;

  // Return trimmed raw string if caller provided a custom or unrecognized label so
  // dynamic column validation can accept configured values or reject invalid ones cleanly.
  if (allowedOptions && allowedOptions.length > 0) {
    return trimmed;
  }

  return trimmed;
}

const STANDARD_COLUMN_KEY_SET = new Set([
  "bdmEmail",
  "contactPersonName",
  "companyName",
  "phone",
  "email",
  "city",
  "state",
  "serviceInquired",
  "ticketSize",
  "status",
  "followUpDate",
  "remark",
]);

export interface DynamicFunnelCandidateInput {
  bdmEmail?: string | null;
  companyName?: string | null;
  contactPersonName?: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  cityState?: string | null;
  serviceInquired?: string | null;
  ticketSize?: unknown;
  firstStatus?: string | null;
  talkTimeMinutes?: unknown;
  status?: string | null;
  notInterestedReason?: string | null;
  followUpDate?: string | number | Date | null;
  remark?: string | null;
  customFields?: Record<string, unknown> | null;
}

export interface DynamicFunnelValidationResult {
  valid: boolean;
  errors: string[];
  firstError?: string;
  normalized: {
    bdmEmail: string;
    companyName: string | null;
    contactPersonName: string | null;
    phone: string | null;
    email: string | null;
    city: string | null;
    state: string | null;
    cityState: string | null;
    serviceInquired: string | null;
    ticketSize: number;
    firstStatus: string | null;
    talkTimeMinutes: number;
    status: FunnelEntryStatus;
    notInterestedReason: string | null;
    followUpDate: Date | null;
    followUpDateIso: string;
    remark: string | null;
    customFields: Record<string, unknown>;
  };
}

/**
 * Validates and normalizes any Sales Funnel payload (import, add row, or edit)
 * strictly against live SalesFunnelColumn records from PostgreSQL.
 */
export function validateFunnelRowAgainstColumns(
  raw: DynamicFunnelCandidateInput,
  columns: DynamicFunnelColumnDef[],
  options: {
    requireBdmEmail?: boolean;
    enforcedKeys?: Set<string>;
    defaultBlankStatus?: boolean;
    preserveLegacyStatus?: string | null;
    requiredFieldsOverride?: Record<string, boolean>;
  } = {}
): DynamicFunnelValidationResult {
  const {
    requireBdmEmail = false,
    enforcedKeys,
    defaultBlankStatus = false,
    preserveLegacyStatus = null,
    requiredFieldsOverride,
  } = options;
  const errors: string[] = [];

  const trimOrNull = (val: unknown): string | null => {
    const s = String(val ?? "").trim();
    return s.length > 0 ? s : null;
  };

  const bdmEmail = String(raw.bdmEmail ?? "").trim().toLowerCase();
  const companyName = trimOrNull(raw.companyName);
  const contactPersonName = trimOrNull(raw.contactPersonName);
  const phone = trimOrNull(raw.phone);
  const email = trimOrNull(raw.email);
  const loc = splitCityAndState(
    trimOrNull(raw.city),
    trimOrNull(raw.state),
    trimOrNull(raw.cityState)
  );
  const serviceInquired = trimOrNull(raw.serviceInquired);

  const rawTicketStr =
    raw.ticketSize === null || raw.ticketSize === undefined
      ? ""
      : String(raw.ticketSize).trim();
  const parsedTicket = rawTicketStr
    ? Number(rawTicketStr.replace(/[^0-9.-]/g, ""))
    : 0;
  const ticketSize = isNaN(parsedTicket) ? 0 : Math.max(0, parsedTicket);

  const parsedFollowUp = parseFollowUpDateInput(raw.followUpDate);
  const followUpDateIso = parsedFollowUp
    ? parsedFollowUp.toISOString().slice(0, 10)
    : "";
  const rawFollowUpStr =
    raw.followUpDate === null || raw.followUpDate === undefined
      ? ""
      : String(raw.followUpDate).trim();

  const liveStatusOptions = getStatusColumnOptions(columns);
  const defaultStatus =
    liveStatusOptions.find((o) => o.toLowerCase() === "introduction") ||
    liveStatusOptions.find((o) => o.toLowerCase() === "pending") ||
    liveStatusOptions[0] ||
    "Introduction";
  const rawStatusStr = String(raw.status ?? "").trim();
  const statusColDef = columns.find((c) => c.key === "status");
  const isStatusRequired =
    requiredFieldsOverride &&
    Object.prototype.hasOwnProperty.call(requiredFieldsOverride, "status")
      ? Boolean(requiredFieldsOverride.status)
      : Boolean(statusColDef?.isRequired);
  let status =
    rawStatusStr || (defaultBlankStatus && !isStatusRequired ? defaultStatus : "");
  const remark = trimOrNull(raw.remark);
  const notInterestedReason = trimOrNull(raw.notInterestedReason);
  const firstStatus = trimOrNull(raw.firstStatus);
  const talkTimeMinutes = Math.max(
    0,
    Number(raw.talkTimeMinutes ?? 0) || 0
  );

  const incomingCustom =
    raw.customFields &&
    typeof raw.customFields === "object" &&
    !Array.isArray(raw.customFields)
      ? { ...raw.customFields }
      : {};

  const standardValueMap: Record<string, string | null> = {
    bdmEmail: bdmEmail || null,
    companyName,
    contactPersonName,
    phone,
    email,
    city: loc.city,
    state: loc.state,
    serviceInquired,
    ticketSize: rawTicketStr || null,
    status: status || null,
    followUpDate: followUpDateIso || rawFollowUpStr || null,
    remark,
  };

  for (const col of columns) {
    if (enforcedKeys && !enforcedKeys.has(col.key)) continue;

    // When bdmEmail is excluded (e.g., single-row edits where owner doesn't change), skip validating it
    if (col.key === "bdmEmail" && !requireBdmEmail) {
      continue;
    }

    // Hidden columns are skipped unless bdmEmail (routing) or status (core workflow)
    if (
      !col.isVisible &&
      !(requireBdmEmail && col.key === "bdmEmail") &&
      col.key !== "status"
    ) {
      continue;
    }

    const hasOverride =
      requiredFieldsOverride &&
      Object.prototype.hasOwnProperty.call(requiredFieldsOverride, col.key);
    const effectiveRequired = hasOverride
      ? Boolean(requiredFieldsOverride![col.key])
      : col.isRequired;

    const isRequiredCol =
      effectiveRequired || (requireBdmEmail && col.key === "bdmEmail");

    const rawVal = STANDARD_COLUMN_KEY_SET.has(col.key)
      ? standardValueMap[col.key]
      : trimOrNull(incomingCustom[col.key]);

    const strVal = rawVal === null || rawVal === undefined ? "" : String(rawVal).trim();

    if (isRequiredCol && !strVal) {
      errors.push(`${col.label} is required`);
      continue;
    }

    if (!strVal) continue;

    switch (col.fieldType) {
      case FunnelColumnFieldType.EMAIL: {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
          errors.push(`${col.label} must be a valid email address`);
        }
        break;
      }
      case FunnelColumnFieldType.PHONE: {
        const digits = strVal.replace(/\D/g, "");
        if (digits.length < 5 && strVal.length < 5) {
          errors.push(`${col.label} must contain a valid phone number`);
        }
        break;
      }
      case FunnelColumnFieldType.NUMBER: {
        const cleanNum = Number(strVal.replace(/[^0-9.-]/g, ""));
        if (col.key === "ticketSize") {
          if (isRequiredCol) {
            if (isNaN(cleanNum) || cleanNum <= 0) {
              errors.push("Ticket Size is required and must be greater than 0");
            }
          } else if (isNaN(cleanNum) || cleanNum < 0) {
            errors.push("Ticket Size must be a valid non-negative number");
          }
        } else if (isNaN(cleanNum) || cleanNum < 0) {
          errors.push(`${col.label} must be a valid non-negative number`);
        } else if (!STANDARD_COLUMN_KEY_SET.has(col.key)) {
          incomingCustom[col.key] = cleanNum;
        }
        break;
      }
      case FunnelColumnFieldType.DATE: {
        const d = parseFollowUpDateInput(
          col.key === "followUpDate" ? raw.followUpDate : strVal
        );
        if (!d) {
          errors.push(`${col.label} must be a valid date (YYYY-MM-DD)`);
        } else if (!STANDARD_COLUMN_KEY_SET.has(col.key)) {
          incomingCustom[col.key] = d.toISOString().slice(0, 10);
        }
        break;
      }
      case FunnelColumnFieldType.SELECT: {
        const opts = getDynamicSelectOptions(
          col,
          col.key === "status" ? FUNNEL_ENTRY_STATUSES : []
        );
        if (opts.length > 0) {
          const isUnchangedLegacy =
            col.key === "status" &&
            Boolean(preserveLegacyStatus) &&
            strVal.toLowerCase() === String(preserveLegacyStatus).trim().toLowerCase();

          const matchedOpt = opts.find(
            (o) => o.toLowerCase() === strVal.toLowerCase()
          );
          if (!matchedOpt && !isUnchangedLegacy) {
            errors.push(`${col.label} must be one of: ${opts.join(", ")}`);
          } else if (matchedOpt) {
            if (col.key === "status") {
              status = matchedOpt;
            } else {
              incomingCustom[col.key] = matchedOpt;
            }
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
    errors,
    firstError: errors[0],
    normalized: {
      bdmEmail,
      companyName,
      contactPersonName,
      phone,
      email,
      city: loc.city,
      state: loc.state,
      cityState: loc.cityState,
      serviceInquired,
      ticketSize,
      firstStatus,
      talkTimeMinutes,
      status: status || defaultStatus,
      notInterestedReason,
      followUpDate: parsedFollowUp,
      followUpDateIso,
      remark,
      customFields: incomingCustom,
    },
  };
}

/**
 * Generates safe same-day deduplication keys keyed by:
 * 1) bdmId + IST date + normalized phone
 * 2) fallback to bdmId + IST date + email (if phone is blank)
 * 3) fallback to bdmId + IST date + contactPersonName + companyName (only if phone & email are blank and at least one name is non-empty)
 * Blank companies with distinct phones or contacts never collide.
 */
export function buildFunnelDedupeKeys(params: {
  bdmId: string;
  istDateKey: string;
  phone?: string | null;
  email?: string | null;
  contactPersonName?: string | null;
  companyName?: string | null;
}): string[] {
  const { bdmId, istDateKey, phone, email, contactPersonName, companyName } = params;
  const phoneKey = normalizeFunnelPhoneKey(phone);
  if (phoneKey) {
    return [`${bdmId}|${istDateKey}|P:${phoneKey}`];
  }

  const emailKey = (email || "").trim().toLowerCase();
  if (emailKey) {
    return [`${bdmId}|${istDateKey}|E:${emailKey}`];
  }

  const contactKey = (contactPersonName || "").trim().toLowerCase();
  const companyKey = (companyName || "").trim().toLowerCase();
  if (contactKey || companyKey) {
    return [`${bdmId}|${istDateKey}|N:${contactKey}|${companyKey}`];
  }

  return [];
}

/**
 * Classifies a ticket size (₹) into its exact 4-tier escalation & sharing bucket.
 */
export function getMissedEscalationTier(ticketSize: number): EscalationTierMeta {
  const val = Number(ticketSize || 0);
  if (val <= 10000) {
    return {
      tier: "UP_TO_10K",
      rank: 1,
      label: "Up to ₹10,000",
      badge: "Tier 1 (≤₹10K)",
      audienceSummary: "BDM",
    };
  }
  if (val <= 50000) {
    return {
      tier: "10K_TO_50K",
      rank: 2,
      label: "₹10,001 – ₹50,000",
      badge: "Tier 2 (₹10K–₹50K)",
      audienceSummary: "BDM + TL",
    };
  }
  if (val <= 100000) {
    return {
      tier: "50K_TO_1L",
      rank: 3,
      label: "₹50,001 – ₹1,00,000",
      badge: "Tier 3 (₹50K–₹1L)",
      audienceSummary: "BDM + TL + BM",
    };
  }
  return {
    tier: "ABOVE_1L",
    rank: 4,
    label: "Above ₹1,00,000",
    badge: "Tier 4 (>₹1L)",
    audienceSummary: "BDM + TL + BM + Sales HOD",
  };
}

export function getTierRankFromString(tier?: string | null): number {
  switch (tier) {
    case "ABOVE_1L":
      return 4;
    case "50K_TO_1L":
      return 3;
    case "10K_TO_50K":
      return 2;
    case "UP_TO_10K":
    default:
      return 1;
  }
}

/**
 * Conditional Zod schema for updating Sales Funnel entry columns.
 * Enforces Not Interested Reason + Remark strictly whenever status === "Not Interested".
 */
export const funnelEntryUpdateSchema = z
  .object({
    entryId: z.string().uuid("Valid entry ID is required"),
    companyName: z.string().trim().optional().nullable(),
    contactPersonName: z.string().trim().optional().nullable(),
    phone: z.string().trim().optional().nullable(),
    email: z.string().trim().optional().nullable(),
    city: z.string().trim().optional().nullable(),
    state: z.string().trim().optional().nullable(),
    serviceInquired: z.string().trim().optional().nullable(),
    ticketSize: z.coerce
      .number()
      .gt(0, "Ticket Size is required and must be greater than 0")
      .optional(),
    status: z.string().trim().min(1, "Status is required").optional(),
    notInterestedReason: z.string().trim().optional().nullable(),
    followUpDate: z.string().trim().optional().nullable(),
    remark: z.string().trim().optional().nullable(),
    tlRemark: z.string().trim().optional().nullable(),
    bmRemark: z.string().trim().optional().nullable(),
    hodRemark: z.string().trim().optional().nullable(),
    customFields: z.record(z.string(), z.any()).optional(),
  })
  .superRefine((data, ctx) => {
    if (isNotInterestedStatus(data.status)) {
      if (!data.notInterestedReason || data.notInterestedReason.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["notInterestedReason"],
          message: "Not Interested Reason is mandatory when status is Not Interested.",
        });
      }
      if (!data.remark || data.remark.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["remark"],
          message: "Remark is mandatory when marking a prospect Not Interested.",
        });
      }
    }
  });

export const funnelImportRowSchema = z.object({
  companyName: z.string().trim().optional().default(""),
  contactPersonName: z.string().trim().optional().default(""),
  phone: z.string().trim().optional().default(""),
  email: z.string().trim().optional().default(""),
  city: z.string().trim().optional().default(""),
  state: z.string().trim().optional().default(""),
  cityState: z.string().trim().optional().default(""),
  serviceInquired: z.string().trim().optional().default(""),
  ticketSize: z.coerce
    .number()
    .gt(0, "Ticket Size is required and must be greater than 0"),
  firstStatus: z.string().trim().optional().default(""),
  talkTimeMinutes: z.coerce.number().min(0, "Talk Time must be >= 0").default(0),
  status: z.string().trim().optional().default("Pending"),
  followUpDate: z.string().trim().optional().default(""),
  remark: z.string().trim().optional().default(""),
  bdmEmail: z.string().trim().toLowerCase().email("Valid BDM Email is required"),
  customFields: z.record(z.string(), z.any()).optional().default({}),
});

/**
 * Splits combined "City, State" text cleanly into separate city and state fields.
 */
export function splitCityAndState(
  city?: string | null,
  state?: string | null,
  cityState?: string | null
): { city: string | null; state: string | null; cityState: string | null } {
  let cleanCity = (city || "").trim();
  let cleanState = (state || "").trim();
  const combined = (cityState || "").trim();

  if (!cleanCity && !cleanState && combined) {
    const parts = combined.split(/[,/|-]+/).map((p) => p.trim()).filter(Boolean);
    cleanCity = parts[0] || "";
    cleanState = parts.slice(1).join(", ");
  }

  const finalCity = cleanCity || null;
  const finalState = cleanState || null;
  const finalCombined =
    [finalCity, finalState].filter(Boolean).join(", ") || (combined || null);

  return {
    city: finalCity,
    state: finalState,
    cityState: finalCombined,
  };
}

/**
 * Checks whether the current user is an Admin / Super Admin / Sales HOD / Lead Handler / Marketing user
 * authorized to setup Funnel sheets, manage shares, manage dynamic columns, and import daily CSV/XLSX rosters.
 */
export function canManageFunnelWorkspace(
  user: Pick<AuthUser, "role" | "systemRole" | "department" | "jobTitle"> | null | undefined,
  designation?: string | null
): boolean {
  if (!user) return false;
  const dept = (user.department || "").toLowerCase();
  const title = `${user.jobTitle || ""} ${designation || ""}`.toLowerCase();

  const isSuperAdmin =
    isSuperAdminUser(user) ||
    (user.systemRole === SystemRole.ADMIN && !isItDepartmentName(user.department));
  const isSalesHod =
    (dept.includes("sales") || dept.includes("marketing") || dept.includes("lead") || dept.includes("crm")) &&
    user.systemRole === SystemRole.HOD;
  const isLeadHandlerOrMarketing =
    /lead\s*handler|leads\s*handler|marketing/i.test(title) ||
    dept.includes("lead") ||
    dept.includes("marketing");

  return isSuperAdmin || isSalesHod || isLeadHandlerOrMarketing;
}

export function isBranchManagerTitle(designation?: string | null, jobTitle?: string | null): boolean {
  const combined = `${designation || ""} ${jobTitle || ""}`.toLowerCase();
  return /branch\s*manager|branch\s*head|\bbm\b|center\s*head|centre\s*head|regional\s*manager/i.test(
    combined
  );
}

export function isSalesHodEmployee(emp: {
  department?: string | null;
  systemRole?: SystemRole;
  designation?: string | null;
  jobTitle?: string | null;
}): boolean {
  const dept = (emp.department || "").toLowerCase();
  const combinedTitle = `${emp.designation || ""} ${emp.jobTitle || ""}`.toLowerCase();
  return (
    (dept.includes("sales") && emp.systemRole === SystemRole.HOD) ||
    /head\s*of\s*sales|sales\s*hod|vp\s*sales|sales\s*director/i.test(combinedTitle)
  );
}

export function isSalesDepartmentEmployee(emp: {
  department?: string | null;
  status?: string | null;
}): boolean {
  const dept = (emp.department || "").trim().toLowerCase();
  const status = (emp.status || "ACTIVE").toUpperCase();
  return status !== "TERMINATED" && status !== "RESIGNED" && dept.includes("sales");
}

/**
 * Strictly canonicalizes phone numbers across Sales Funnel:
 * - Strips all non-digits
 * - 12 digits starting with "91" -> last 10 digits
 * - 11 digits starting with "0" -> last 10 digits
 * - Returns null if empty
 */
export function normalizeSalesFunnelPhone(raw?: string | null): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(-10);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(-10);
  }
  return digits;
}

/**
 * Legacy string wrapper around normalizeSalesFunnelPhone for backward-compatible keys.
 */
export function normalizeFunnelPhoneKey(phone?: string | null): string {
  return normalizeSalesFunnelPhone(phone) || "";
}

/**
 * Checks whether a user is authorized to approve/reject >14-day Sales Funnel follow-ups
 * (strictly Sales HOD, non-IT ADMIN, or SUPER_ADMIN).
 */
export function canApproveExtendedFollowUp(
  user: Pick<AuthUser, "role" | "systemRole" | "department" | "jobTitle">,
  empMeta?: {
    department?: string | null;
    systemRole?: SystemRole;
    designation?: string | null;
    jobTitle?: string | null;
  } | null
): boolean {
  if (isSuperAdminUser(user)) return true;
  if (user.systemRole === SystemRole.ADMIN && !isItDepartmentName(user.department)) {
    return true;
  }
  return isSalesHodEmployee({
    department: empMeta?.department ?? user.department,
    systemRole: empMeta?.systemRole ?? user.systemRole,
    designation: empMeta?.designation ?? null,
    jobTitle: empMeta?.jobTitle ?? user.jobTitle ?? null,
  });
}

/**
 * Returns true strictly when followUpDate in IST is more than 14 calendar days
 * from today's IST date (followUpYmd > todayIst + 14 days).
 */
export function isExtendedFollowUpDate(
  followUpDate: Date | string | null | undefined,
  now: Date = new Date()
): {
  isExtended: boolean;
  daysOut: number;
  followUpYmd: string | null;
  todayYmd: string;
  thresholdYmd: string;
} {
  const todayYmd = getIstDateKey(now);
  const thresholdYmd = addDaysToYmdKey(todayYmd, 14);
  if (!followUpDate) {
    return {
      isExtended: false,
      daysOut: 0,
      followUpYmd: null,
      todayYmd,
      thresholdYmd,
    };
  }

  let followUpYmd: string | null = null;
  if (followUpDate instanceof Date) {
    if (!isNaN(followUpDate.getTime())) {
      followUpYmd = followUpDate.toISOString().slice(0, 10);
    }
  } else {
    const parsed = parseFollowUpDateInput(followUpDate);
    if (parsed) {
      followUpYmd = parsed.toISOString().slice(0, 10);
    }
  }

  if (!followUpYmd) {
    return {
      isExtended: false,
      daysOut: 0,
      followUpYmd: null,
      todayYmd,
      thresholdYmd,
    };
  }

  const [ty, tm, td] = todayYmd.split("-").map(Number);
  const [fy, fm, fd] = followUpYmd.split("-").map(Number);
  const todayUtcMs = Date.UTC(ty, tm - 1, td);
  const followUpUtcMs = Date.UTC(fy, fm - 1, fd);
  const daysOut = Math.round((followUpUtcMs - todayUtcMs) / 86400000);

  return {
    isExtended: followUpYmd > thresholdYmd,
    daysOut,
    followUpYmd,
    todayYmd,
    thresholdYmd,
  };
}

export type FollowUpApprovalStatusValue =
  | "NONE"
  | "PENDING_HOD"
  | "APPROVED"
  | "REJECTED";

export interface ExistingApprovalSnapshot {
  followUpApprovalStatus?: string | null;
  requestedFollowUpDate?: Date | null;
  approvedFollowUpDate?: Date | null;
  followUpApprovalRequestedAt?: Date | null;
  followUpApprovalRequestedById?: string | null;
  followUpReviewedById?: string | null;
  followUpReviewedAt?: Date | null;
  followUpReviewNote?: string | null;
}

export function computeFollowUpApprovalTransition(params: {
  followUpDate: Date | null;
  canAutoApprove: boolean;
  actorId: string;
  existing?: ExistingApprovalSnapshot | null;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const ext = isExtendedFollowUpDate(params.followUpDate, now);

  if (!params.followUpDate || !ext.isExtended) {
    return {
      isExtended: false,
      daysOut: ext.daysOut,
      followUpYmd: ext.followUpYmd,
      requiresHodNotification: false,
      fields: {
        followUpApprovalStatus: "NONE" as FollowUpApprovalStatusValue,
        requestedFollowUpDate: null as Date | null,
        approvedFollowUpDate: null as Date | null,
        followUpApprovalRequestedAt: null as Date | null,
        followUpApprovalRequestedById: null as string | null,
        followUpReviewedById: null as string | null,
        followUpReviewedAt: null as Date | null,
        followUpReviewNote: null as string | null,
      },
    };
  }

  if (params.canAutoApprove) {
    const prevApprovedYmd = params.existing?.approvedFollowUpDate
      ? params.existing.approvedFollowUpDate.toISOString().slice(0, 10)
      : null;
    if (
      params.existing?.followUpApprovalStatus === "APPROVED" &&
      prevApprovedYmd === ext.followUpYmd
    ) {
      return {
        isExtended: true,
        daysOut: ext.daysOut,
        followUpYmd: ext.followUpYmd,
        requiresHodNotification: false,
        fields: {
          followUpApprovalStatus: "APPROVED" as FollowUpApprovalStatusValue,
          requestedFollowUpDate:
            params.existing.requestedFollowUpDate ?? params.followUpDate,
          approvedFollowUpDate:
            params.existing.approvedFollowUpDate ?? params.followUpDate,
          followUpApprovalRequestedAt:
            params.existing.followUpApprovalRequestedAt ?? now,
          followUpApprovalRequestedById:
            params.existing.followUpApprovalRequestedById ?? params.actorId,
          followUpReviewedById:
            params.existing.followUpReviewedById ?? params.actorId,
          followUpReviewedAt: params.existing.followUpReviewedAt ?? now,
          followUpReviewNote:
            params.existing.followUpReviewNote ?? "Approved by Sales HOD / Admin",
        },
      };
    }

    return {
      isExtended: true,
      daysOut: ext.daysOut,
      followUpYmd: ext.followUpYmd,
      requiresHodNotification: false,
      fields: {
        followUpApprovalStatus: "APPROVED" as FollowUpApprovalStatusValue,
        requestedFollowUpDate: params.followUpDate,
        approvedFollowUpDate: params.followUpDate,
        followUpApprovalRequestedAt:
          params.existing?.followUpApprovalRequestedAt ?? now,
        followUpApprovalRequestedById:
          params.existing?.followUpApprovalRequestedById ?? params.actorId,
        followUpReviewedById: params.actorId,
        followUpReviewedAt: now,
        followUpReviewNote: "Auto-approved by Sales HOD / Admin",
      },
    };
  }

  const prevApprovedYmd = params.existing?.approvedFollowUpDate
    ? params.existing.approvedFollowUpDate.toISOString().slice(0, 10)
    : null;
  if (
    params.existing?.followUpApprovalStatus === "APPROVED" &&
    prevApprovedYmd === ext.followUpYmd
  ) {
    return {
      isExtended: true,
      daysOut: ext.daysOut,
      followUpYmd: ext.followUpYmd,
      requiresHodNotification: false,
      fields: {
        followUpApprovalStatus: "APPROVED" as FollowUpApprovalStatusValue,
        requestedFollowUpDate:
          params.existing.requestedFollowUpDate ?? params.followUpDate,
        approvedFollowUpDate:
          params.existing.approvedFollowUpDate ?? params.followUpDate,
        followUpApprovalRequestedAt:
          params.existing.followUpApprovalRequestedAt ?? now,
        followUpApprovalRequestedById:
          params.existing.followUpApprovalRequestedById ?? params.actorId,
        followUpReviewedById: params.existing.followUpReviewedById ?? null,
        followUpReviewedAt: params.existing.followUpReviewedAt ?? null,
        followUpReviewNote: params.existing.followUpReviewNote ?? null,
      },
    };
  }

  const prevRequestedYmd = params.existing?.requestedFollowUpDate
    ? params.existing.requestedFollowUpDate.toISOString().slice(0, 10)
    : null;
  const alreadyPendingSameDate =
    params.existing?.followUpApprovalStatus === "PENDING_HOD" &&
    prevRequestedYmd === ext.followUpYmd;

  if (alreadyPendingSameDate) {
    return {
      isExtended: true,
      daysOut: ext.daysOut,
      followUpYmd: ext.followUpYmd,
      requiresHodNotification: false,
      fields: {
        followUpApprovalStatus: "PENDING_HOD" as FollowUpApprovalStatusValue,
        requestedFollowUpDate:
          params.existing?.requestedFollowUpDate ?? params.followUpDate,
        approvedFollowUpDate: null as Date | null,
        followUpApprovalRequestedAt:
          params.existing?.followUpApprovalRequestedAt ?? now,
        followUpApprovalRequestedById:
          params.existing?.followUpApprovalRequestedById ?? params.actorId,
        followUpReviewedById: null as string | null,
        followUpReviewedAt: null as Date | null,
        followUpReviewNote: null as string | null,
      },
    };
  }

  return {
    isExtended: true,
    daysOut: ext.daysOut,
    followUpYmd: ext.followUpYmd,
    requiresHodNotification: true,
    fields: {
      followUpApprovalStatus: "PENDING_HOD" as FollowUpApprovalStatusValue,
      requestedFollowUpDate: params.followUpDate,
      approvedFollowUpDate: null as Date | null,
      followUpApprovalRequestedAt: now,
      followUpApprovalRequestedById: params.actorId,
      followUpReviewedById: null as string | null,
      followUpReviewedAt: null as Date | null,
      followUpReviewNote: null as string | null,
    },
  };
}

export function buildExtendedFollowUpHodNotifications(params: {
  entryId: string;
  sheetId: string;
  bdmName: string;
  companyName?: string | null;
  contactPersonName?: string | null;
  phone?: string | null;
  requestedFollowUpDate: Date;
  daysOut: number;
  allEmployees: Array<{
    id: string;
    department?: string | null;
    systemRole?: SystemRole;
    designation?: string | null;
    jobTitle?: string | null;
  }>;
  excludeRecipientId?: string | null;
}) {
  const hodRecipients = params.allEmployees.filter(
    (emp) => isSalesHodEmployee(emp) && emp.id !== params.excludeRecipientId
  );
  if (hodRecipients.length === 0) return [];

  const displayLabel = getFunnelDisplayLabel({
    companyName: params.companyName,
    contactPersonName: params.contactPersonName,
    phone: params.phone,
  });
  const dateDisplay = params.requestedFollowUpDate.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const phoneDisplay = (params.phone || "").trim() || "N/A";

  return hodRecipients.map((hod) => ({
    recipientId: hod.id,
    title: `HOD Approval Needed: >14-Day Follow-Up (${displayLabel})`,
    message: `${params.bdmName} set a follow-up ${params.daysOut} days out (${dateDisplay}) for ${displayLabel} (Phone: ${phoneDisplay}). Approve to protect from Open Sheet rotation, or Reject to move to Open Sheet.`,
    type: NotificationType.ACTION_REQUIRED,
    actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(params.sheetId)}&entryId=${encodeURIComponent(params.entryId)}&hodApprovals=1`,
  }));
}

export async function findDuplicateSalesFunnelPhone(
  normalizedPhone: string,
  excludeEntryId?: string
): Promise<{
  isDuplicate: boolean;
  message: string | null;
  existing: {
    id: string;
    phone: string | null;
    status: string;
    isOpenPool: boolean;
    ownerLabel: string;
  } | null;
}> {
  const hit = await db.salesFunnelEntry.findFirst({
    where: {
      normalizedPhone,
      ...(excludeEntryId ? { id: { not: excludeEntryId } } : {}),
    },
    select: {
      id: true,
      phone: true,
      status: true,
      isOpenPool: true,
      bdm: {
        select: {
          firstName: true,
          lastName: true,
        },
      },
    },
  });

  if (!hit) {
    return { isDuplicate: false, message: null, existing: null };
  }

  const bdmName = `${hit.bdm.firstName} ${hit.bdm.lastName}`.trim();
  const ownerLabel = hit.isOpenPool ? "Open Sheet" : `${bdmName}'s sheet`;
  const phoneDisplay = hit.phone || normalizedPhone;

  return {
    isDuplicate: true,
    message: `Duplicate phone number: ${phoneDisplay} already exists in ${ownerLabel} (${hit.status})`,
    existing: {
      id: hit.id,
      phone: hit.phone,
      status: hit.status,
      isOpenPool: hit.isOpenPool,
      ownerLabel,
    },
  };
}

/**
 * Parses a YYYY-MM-DD string (or Date or Excel serial) into a UTC midnight Date preserving the calendar day.
 */
export function parseFollowUpDateInput(raw?: string | number | Date | null): Date | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) {
    return isNaN(raw.getTime())
      ? null
      : new Date(Date.UTC(raw.getFullYear(), raw.getMonth(), raw.getDate()));
  }
  if (typeof raw === "number") {
    const utcDays = raw - 25569;
    const utcValue = utcDays * 86400;
    const d = new Date(utcValue * 1000);
    return isNaN(d.getTime())
      ? null
      : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (/^\d{5}$/.test(trimmed)) {
    const utcDays = Number(trimmed) - 25569;
    const d = new Date(utcDays * 86400 * 1000);
    return isNaN(d.getTime())
      ? null
      : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) {
    return new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])));
  }
  const dmy = trimmed.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) {
    return new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])));
  }
  const d = new Date(trimmed);
  if (isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

/**
 * Adds N calendar days to a UTC-midnight date representing an IST YYYY-MM-DD key.
 */
export function addDaysToYmdKey(ymdKey: string, days: number): string {
  const [y, m, d] = ymdKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Ensures the 12 default Sales Funnel column definitions exist in PostgreSQL cleanly.
 */
export async function ensureSalesFunnelDefaultColumns(createdById?: string | null) {
  const existing = await db.salesFunnelColumn.findMany({
    orderBy: { sortOrder: "asc" },
  });
  const existingKeys = new Set(existing.map((c) => c.key));
  const missing = DEFAULT_FUNNEL_COLUMNS.filter((c) => !existingKeys.has(c.key));
  let changed = false;

  if (missing.length > 0) {
    await db.salesFunnelColumn.createMany({
      data: missing.map((col) => ({
        key: col.key,
        label: col.label,
        fieldType: col.fieldType,
        options: col.options ? col.options : undefined,
        isRequired: col.isRequired,
        isSystem: col.isSystem,
        isVisible: col.isVisible,
        sortOrder: col.sortOrder,
        createdById: createdById || null,
      })),
      skipDuplicates: true,
    });
    changed = true;
  }

  // Ensure ticketSize column is always marked required & visible across existing databases
  const ticketSizeCol = existing.find((c) => c.key === "ticketSize");
  if (ticketSizeCol && (!ticketSizeCol.isRequired || !ticketSizeCol.isVisible)) {
    await db.salesFunnelColumn.update({
      where: { id: ticketSizeCol.id },
      data: { isRequired: true, isVisible: true },
    });
    changed = true;
  }

  // Only seed default options if the `status` column has null/empty options (never overwrite admin edits)
  const statusCol = existing.find((c) => c.key === "status");
  if (statusCol) {
    const currentOpts = sanitizeFunnelSelectOptions(statusCol.options);
    if (currentOpts.length === 0) {
      await db.salesFunnelColumn.update({
        where: { id: statusCol.id },
        data: { options: [...FUNNEL_ENTRY_STATUSES] },
      });
      changed = true;
    }
  }

  if (changed) {
    return db.salesFunnelColumn.findMany({
      orderBy: { sortOrder: "asc" },
    });
  }

  return existing;
}

/**
 * Ensures the singleton High-Value Follow-Ups Common sheet exists.
 */
export async function ensureCommonHighValueSheet(createdById?: string | null) {
  const existing = await db.salesFunnelSheet.findFirst({
    where: { sheetType: SalesFunnelSheetType.HIGH_VALUE_COMMON },
  });
  if (existing) return existing;

  return db.salesFunnelSheet.create({
    data: {
      name: "High-Value Follow-Ups (TL / BM / HOD)",
      sheetType: SalesFunnelSheetType.HIGH_VALUE_COMMON,
      createdById: createdById || null,
      sharedWithEmployeeIds: [],
      shareWithAllSales: false,
    },
  });
}

/**
 * Ensures the singleton Open Sheet (3-day inactive Open Pool) exists.
 */
export async function ensureOpenPoolSheet(createdById?: string | null) {
  const existing = await db.salesFunnelSheet.findFirst({
    where: { sheetType: SalesFunnelSheetType.OPEN_POOL },
  });
  if (existing) return existing;

  return db.salesFunnelSheet.create({
    data: {
      name: "Open Sheet",
      sheetType: SalesFunnelSheetType.OPEN_POOL,
      createdById: createdById || null,
      sharedWithEmployeeIds: [],
      shareWithAllSales: false,
    },
  });
}

/**
 * Idempotently provisions and auto-shares a personal BDM_SHEET for any active Sales employee.
 */
export async function ensureSalesFunnelSheetForEmployee(
  employeeId: string,
  createdById?: string | null
) {
  const emp = await db.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      department: true,
      status: true,
    },
  });
  if (!emp || emp.status === "TERMINATED") return null;

  const fullName = `${emp.firstName} ${emp.lastName}`.trim() || "Sales Executive";

  const existing = await db.salesFunnelSheet.findUnique({
    where: { ownerBdmId: emp.id },
  });
  if (existing) {
    if (!existing.sharedWithEmployeeIds.includes(emp.id)) {
      return db.salesFunnelSheet.update({
        where: { id: existing.id },
        data: {
          sharedWithEmployeeIds: Array.from(
            new Set([emp.id, ...existing.sharedWithEmployeeIds])
          ),
        },
      });
    }
    return existing;
  }

  return db.salesFunnelSheet.create({
    data: {
      name: fullName,
      sheetType: SalesFunnelSheetType.BDM_SHEET,
      ownerBdmId: emp.id,
      createdById: createdById || emp.id,
      sharedWithEmployeeIds: [emp.id],
      shareWithAllSales: false,
    },
  });
}

/**
 * Backfills personal BDM_SHEET tabs for every active Sales employee plus singleton Common/Open sheets and default columns.
 */
export async function syncAllSalesFunnelSheets(createdById?: string | null) {
  await Promise.all([
    ensureSalesFunnelDefaultColumns(createdById),
    ensureCommonHighValueSheet(createdById),
    ensureOpenPoolSheet(createdById),
  ]);

  const [salesEmployees, existingBdmSheets] = await Promise.all([
    db.employee.findMany({
      where: {
        status: "ACTIVE",
        department: { contains: "sales", mode: "insensitive" },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
      },
    }),
    db.salesFunnelSheet.findMany({
      where: { sheetType: SalesFunnelSheetType.BDM_SHEET },
      select: { id: true, ownerBdmId: true, sharedWithEmployeeIds: true },
    }),
  ]);

  const existingByOwner = new Map(
    existingBdmSheets
      .filter((s) => Boolean(s.ownerBdmId))
      .map((s) => [s.ownerBdmId!, s])
  );

  let createdCount = 0;
  for (const emp of salesEmployees) {
    const existing = existingByOwner.get(emp.id);
    if (!existing) {
      const fullName = `${emp.firstName} ${emp.lastName}`.trim() || "Sales Executive";
      await db.salesFunnelSheet.create({
        data: {
          name: fullName,
          sheetType: SalesFunnelSheetType.BDM_SHEET,
          ownerBdmId: emp.id,
          createdById: createdById || emp.id,
          sharedWithEmployeeIds: [emp.id],
        },
      }).catch(() => null);
      createdCount += 1;
    } else if (!existing.sharedWithEmployeeIds.includes(emp.id)) {
      await db.salesFunnelSheet.update({
        where: { id: existing.id },
        data: {
          sharedWithEmployeeIds: Array.from(
            new Set([emp.id, ...existing.sharedWithEmployeeIds])
          ),
        },
      });
    }
  }

  return { syncedSalesStaff: salesEmployees.length, createdSheets: createdCount };
}

/**
 * Resolves escalation recipients dynamically for a given BDM and ticket-size tier.
 */
export interface EmployeeEscalationCandidate {
  id: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  branch: string;
  department: string;
  designation: string;
  jobTitle: string | null;
  systemRole: SystemRole;
  teamLeaderId: string | null;
  reportingManagerId: string | null;
  branchManagerId: string | null;
}

export function resolveEscalationRecipients(
  bdm: EmployeeEscalationCandidate,
  allEmployees: EmployeeEscalationCandidate[],
  tier: MissedEscalationTier
): {
  bdmId: string;
  tlIds: string[];
  bmIds: string[];
  salesHodIds: string[];
  tierStakeholderIds: string[]; // excludes BDM (managers only)
  allRecipientIds: string[]; // BDM + tier managers
} {
  const empById = new Map(allEmployees.map((e) => [e.id, e]));
  const tlIds = new Set<string>();
  const bmIds = new Set<string>();
  const salesHodIds = new Set<string>();

  // Resolve Team Leader (TL)
  if (bdm.teamLeaderId && empById.has(bdm.teamLeaderId)) {
    tlIds.add(bdm.teamLeaderId);
  } else if (bdm.reportingManagerId && empById.has(bdm.reportingManagerId)) {
    const rm = empById.get(bdm.reportingManagerId)!;
    if (rm.systemRole === SystemRole.TEAM_LEADER || /team\s*lead|\btl\b/i.test(rm.designation || "")) {
      tlIds.add(rm.id);
    }
  }

  // Resolve Branch Manager (BM) dynamically by explicit link, reporting manager BM title, or branch lookup
  if (bdm.branchManagerId && empById.has(bdm.branchManagerId)) {
    bmIds.add(bdm.branchManagerId);
  }
  if (bdm.reportingManagerId && empById.has(bdm.reportingManagerId)) {
    const rm = empById.get(bdm.reportingManagerId)!;
    if (isBranchManagerTitle(rm.designation, rm.jobTitle)) {
      bmIds.add(rm.id);
    }
  }
  if (bmIds.size === 0) {
    const bdmBranchKey = getBranchKey(bdm.branch);
    for (const candidate of allEmployees) {
      if (candidate.id === bdm.id) continue;
      if (getBranchKey(candidate.branch) !== bdmBranchKey) continue;
      if (isBranchManagerTitle(candidate.designation, candidate.jobTitle)) {
        bmIds.add(candidate.id);
      }
    }
    if (bmIds.size === 0) {
      for (const candidate of allEmployees) {
        if (candidate.id === bdm.id) continue;
        if (getBranchKey(candidate.branch) !== bdmBranchKey) continue;
        if (candidate.systemRole === SystemRole.HOD && !isSalesHodEmployee(candidate)) {
          bmIds.add(candidate.id);
        }
      }
    }
  }

  // Resolve Sales HOD(s)
  for (const candidate of allEmployees) {
    if (isSalesHodEmployee(candidate)) {
      salesHodIds.add(candidate.id);
    }
  }

  const tierStakeholderIds = new Set<string>();
  const allRecipientIds = new Set<string>([bdm.id]);

  if (tier === "10K_TO_50K" || tier === "50K_TO_1L" || tier === "ABOVE_1L") {
    tlIds.forEach((id) => {
      tierStakeholderIds.add(id);
      allRecipientIds.add(id);
    });
  }
  if (tier === "50K_TO_1L" || tier === "ABOVE_1L") {
    bmIds.forEach((id) => {
      tierStakeholderIds.add(id);
      allRecipientIds.add(id);
    });
  }
  if (tier === "ABOVE_1L") {
    salesHodIds.forEach((id) => {
      tierStakeholderIds.add(id);
      allRecipientIds.add(id);
    });
  }

  return {
    bdmId: bdm.id,
    tlIds: Array.from(tlIds),
    bmIds: Array.from(bmIds),
    salesHodIds: Array.from(salesHodIds),
    tierStakeholderIds: Array.from(tierStakeholderIds),
    allRecipientIds: Array.from(allRecipientIds),
  };
}

/**
 * Sends immediate ticket-tier notifications to TL / BM / Sales HOD whenever a high-value lead (>₹10k)
 * is imported, manually created, or upgraded into a higher ticket tier.
 */
export async function buildHighValueTierNotifications(params: {
  entryId: string;
  companyName?: string | null;
  contactPersonName?: string | null;
  serviceInquired?: string | null;
  ticketSize: number;
  bdm: EmployeeEscalationCandidate;
  allEmployees: EmployeeEscalationCandidate[];
  highValueSheetId: string;
  previousNotifiedTier?: string | null;
}) {
  const {
    entryId,
    companyName,
    contactPersonName,
    serviceInquired,
    ticketSize,
    bdm,
    allEmployees,
    highValueSheetId,
    previousNotifiedTier,
  } = params;

  const displayEntity = getFunnelDisplayLabel({ companyName, contactPersonName });
  const displayContact = (contactPersonName || "").trim() || "Client";
  const displayService = (serviceInquired || "").trim() || "Service Inquiry";

  const tierMeta = getMissedEscalationTier(ticketSize);
  const recipients = resolveEscalationRecipients(bdm, allEmployees, tierMeta.tier);

  const bdmName = `${bdm.firstName} ${bdm.lastName}`.trim();
  const formattedTicket = `₹${Number(ticketSize || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 0,
  })}`;

  const notifications: Array<{
    recipientId: string;
    title: string;
    message: string;
    type: NotificationType;
    actionUrl: string;
  }> = [];

  if (tierMeta.rank > 1 && tierMeta.rank > getTierRankFromString(previousNotifiedTier)) {
    const recipientIds = recipients.tierStakeholderIds.filter((id) => id !== bdm.id);
    for (const recipientId of recipientIds) {
      notifications.push({
        recipientId,
        title: `[${tierMeta.badge}] High-Value Funnel Lead: ${displayEntity}`,
        message: `${bdmName} received a ${formattedTicket} lead (${displayEntity}${
          displayContact !== displayEntity ? ` — ${displayContact}` : ""
        }, Service: ${displayService}). Automatically shared in High-Value Follow-Ups (${tierMeta.audienceSummary}).`,
        type: tierMeta.tier === "ABOVE_1L" ? NotificationType.WARNING : NotificationType.ACTION_REQUIRED,
        actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(highValueSheetId)}&entryId=${encodeURIComponent(entryId)}`,
      });
    }
  }

  return {
    tierMeta,
    assignedTlId: recipients.tlIds[0] || null,
    assignedBmId: recipients.bmIds[0] || null,
    assignedHodId: recipients.salesHodIds[0] || null,
    newLastHighValueNotifiedTier:
      tierMeta.rank > 1 && tierMeta.rank > getTierRankFromString(previousNotifiedTier)
        ? tierMeta.tier
        : previousNotifiedTier || null,
    notifications,
  };
}

export interface RemarkLogItem {
  authorId: string;
  authorName: string;
  authorRole: "BDM" | "TL" | "BM" | "HOD" | "ADMIN";
  text: string;
  updatedAt: string;
}

export interface EscalationRunSummary {
  checkedEntries: number;
  remindersSent: number;
  missedDetected: number;
  movedToOpenPool: number;
  escalationsTriggered: number;
  notificationsCreated: number;
  tierCounts: Record<MissedEscalationTier, number>;
  commonSheetId: string;
  openPoolSheetId: string;
}

/**
 * Evaluates due-today follow-up reminders, missed follow-up escalation flags,
 * and strict 3-day remark-inactivity auto-moves to Open Sheet using IST dates.
 */
export async function runSalesFunnelEscalationEngine(
  triggeredByUserId?: string | null
): Promise<EscalationRunSummary> {
  const now = new Date();
  const ist = getIstComponents(now);
  const todayKey = ist.normalizedDate.toISOString().slice(0, 10);

  const [commonSheet, openPoolSheet] = await Promise.all([
    ensureCommonHighValueSheet(triggeredByUserId),
    ensureOpenPoolSheet(triggeredByUserId),
  ]);

  const [activeEntries, allEmployees] = await Promise.all([
    db.salesFunnelEntry.findMany({
      where: {
        isOpenPool: false,
        AND: [
          { NOT: { status: { equals: "Converted", mode: "insensitive" } } },
          { NOT: { status: { equals: "Not Interested", mode: "insensitive" } } },
        ],
      },
      include: {
        bdm: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            branch: true,
            department: true,
            designation: true,
            jobTitle: true,
            systemRole: true,
            teamLeaderId: true,
            reportingManagerId: true,
            branchManagerId: true,
          },
        },
      },
    }),
    db.employee.findMany({
      where: { status: { not: "TERMINATED" } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        branch: true,
        department: true,
        designation: true,
        jobTitle: true,
        systemRole: true,
        teamLeaderId: true,
        reportingManagerId: true,
        branchManagerId: true,
      },
    }),
  ]);

  let remindersSent = 0;
  let missedDetected = 0;
  let movedToOpenPool = 0;
  let escalationsTriggered = 0;
  let notificationsCreated = 0;

  const tierCounts: Record<MissedEscalationTier, number> = {
    UP_TO_10K: 0,
    "10K_TO_50K": 0,
    "50K_TO_1L": 0,
    ABOVE_1L: 0,
  };

  const notificationsToCreate: Array<{
    recipientId: string;
    title: string;
    message: string;
    type: NotificationType;
    actionUrl: string;
  }> = [];

  for (const entry of activeEntries) {
    const effectiveFollowUpDate =
      entry.followUpApprovalStatus === "APPROVED" && entry.approvedFollowUpDate
        ? entry.approvedFollowUpDate
        : entry.followUpDate;
    const followUpKey = effectiveFollowUpDate
      ? effectiveFollowUpDate.toISOString().slice(0, 10)
      : null;
    const tierMeta = getMissedEscalationTier(entry.ticketSize);
    const recipients = resolveEscalationRecipients(
      entry.bdm,
      allEmployees,
      tierMeta.tier
    );

    const bdmFullName = `${entry.bdm.firstName} ${entry.bdm.lastName}`.trim();
    const displayLabel = getFunnelDisplayLabel(entry);
    const displayContact = (entry.contactPersonName || "").trim() || "Client";
    const displayService = (entry.serviceInquired || "").trim() || "Service Inquiry";
    const formattedTicket = `₹${Number(entry.ticketSize || 0).toLocaleString("en-IN", {
      maximumFractionDigits: 0,
    })}`;
    const formattedFollowUpDate = effectiveFollowUpDate
      ? effectiveFollowUpDate.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "Not set";
    const existingCustomFields =
      entry.customFields &&
      typeof entry.customFields === "object" &&
      !Array.isArray(entry.customFields)
        ? (entry.customFields as Record<string, unknown>)
        : {};

    // 0. Pending >14-Day Sales HOD Approval Gate (>3 days unapproved -> auto-rotate to Open Sheet)
    if (entry.followUpApprovalStatus === "PENDING_HOD") {
      const requestedAt = entry.followUpApprovalRequestedAt || entry.importedAt;
      const requestedIstKey = getIstDateKey(requestedAt);
      const pendingDeadlineKey = addDaysToYmdKey(requestedIstKey, 3);

      if (todayKey > pendingDeadlineKey) {
        await db.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            isOpenPool: true,
            movedToOpenAt: now,
            previousBdmId: entry.bdmId,
            followUpApprovalStatus: "REJECTED",
            followUpReviewedAt: now,
            followUpReviewNote:
              "Auto-rotated: >14-day follow-up not approved by Sales HOD",
            isMissedFollowUp: true,
            missedEscalationTier: tierMeta.tier,
            missedDetectedAt: entry.missedDetectedAt || now,
            ticketTier: tierMeta.tier,
            assignedTlId: recipients.tlIds[0] || entry.assignedTlId,
            assignedBmId: recipients.bmIds[0] || entry.assignedBmId,
            assignedHodId: recipients.salesHodIds[0] || entry.assignedHodId,
          },
        });

        const hodIds = allEmployees.filter(isSalesHodEmployee).map((h) => h.id);
        const autoRotateRecipients = Array.from(new Set([entry.bdmId, ...hodIds]));
        for (const recipientId of autoRotateRecipients) {
          notificationsToCreate.push({
            recipientId,
            title: `Moved to Open Sheet (>14d Unapproved): ${displayLabel}`,
            message: `${displayLabel} (${displayService}, Ticket: ${formattedTicket}) assigned to ${bdmFullName} was auto-rotated to the Open Sheet because its >14-day follow-up (${formattedFollowUpDate}) was not approved by Sales HOD within 3 days.`,
            type: NotificationType.WARNING,
            actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(openPoolSheet.id)}&entryId=${encodeURIComponent(entry.id)}`,
          });
        }

        movedToOpenPool += 1;
        continue;
      }

      if (entry.isMissedFollowUp) {
        await db.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            isMissedFollowUp: false,
            missedEscalationTier: null,
            missedDetectedAt: null,
          },
        });
      }
      continue;
    }

    // 1. Due Today Follow-Up Reminders (idempotent per IST day, sent to all tier stakeholders)
    if (followUpKey && followUpKey === todayKey) {
      if (entry.isMissedFollowUp) {
        await db.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            isMissedFollowUp: false,
            missedEscalationTier: null,
            missedDetectedAt: null,
          },
        });
      }

      if (entry.lastReminderSentDate !== todayKey && entry.lastRemindedForDate !== todayKey) {
        for (const recipientId of recipients.allRecipientIds) {
          const isBdmSelf = recipientId === entry.bdmId;
          const targetSheetId = isBdmSelf || tierMeta.rank === 1 ? entry.sheetId : commonSheet.id;
          notificationsToCreate.push({
            recipientId,
            title: `Follow-Up Due Today: ${displayLabel}`,
            message: `${
              isBdmSelf ? "Reminder" : `[${tierMeta.badge}] Stakeholder Reminder`
            } (${bdmFullName}): Follow-up with ${displayLabel} (${displayContact} • ${displayService}, Ticket: ${formattedTicket}) is due today (${formattedFollowUpDate}).`,
            type: NotificationType.INFO,
            actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(targetSheetId)}&entryId=${encodeURIComponent(entry.id)}`,
          });
        }

        await db.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            lastReminderSentAt: now,
            lastReminderSentDate: todayKey,
            lastRemindedForDate: todayKey,
          },
        });
        remindersSent += 1;
      }
      continue;
    }

    // 2. Past Follow-Up Date checks
    if (followUpKey && followUpKey < todayKey) {
      const followUpPlus3Key = addDaysToYmdKey(followUpKey, 3);
      // Start of followUpDate in IST (UTC = YYYY-MM-DDT00:00:00Z minus 5h30m)
      const [fy, fm, fd] = followUpKey.split("-").map(Number);
      const startOfFollowUpDateIST = new Date(
        Date.UTC(fy, fm - 1, fd, 0, 0, 0) - 330 * 60 * 1000
      );

      const hasRecentRemark = Boolean(
        (entry.remarkUpdatedAt && entry.remarkUpdatedAt >= startOfFollowUpDateIST) ||
          (entry.claimedAt && entry.claimedAt >= startOfFollowUpDateIST)
      );

      // Strict 3-Day Overdue Follow-Up Auto-Transfer to Open Sheet:
      // todayIST > followUpDate + 3 days AND no remark/claim activity since Follow-Up Date
      if (todayKey > followUpPlus3Key && !hasRecentRemark) {
        const reason = `Overdue follow-up (>3 days past ${formattedFollowUpDate} with no update)`;
        await db.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            isOpenPool: true,
            movedToOpenAt: now,
            previousBdmId: entry.bdmId,
            followUpReviewNote: reason,
            customFields: {
              ...existingCustomFields,
              previousSheetId: entry.sheetId,
              escalationReason: reason,
            },
            isMissedFollowUp: true,
            missedEscalationTier: tierMeta.tier,
            missedDetectedAt: entry.missedDetectedAt || now,
            ticketTier: tierMeta.tier,
            assignedTlId: recipients.tlIds[0] || entry.assignedTlId,
            assignedBmId: recipients.bmIds[0] || entry.assignedBmId,
            assignedHodId: recipients.salesHodIds[0] || entry.assignedHodId,
          },
        });

        for (const recipientId of recipients.allRecipientIds) {
          notificationsToCreate.push({
            recipientId,
            title: `Moved to Open Sheet (3-Day Inactivity): ${displayLabel}`,
            message: `${displayLabel} (${displayService}, Ticket: ${formattedTicket}) previously assigned to ${bdmFullName} was moved to the Open Sheet after 3+ days with no remark activity since Follow-Up Date (${formattedFollowUpDate}).`,
            type: NotificationType.WARNING,
            actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(openPoolSheet.id)}&entryId=${encodeURIComponent(entry.id)}`,
          });
        }

        movedToOpenPool += 1;
        missedDetected += 1;
        tierCounts[tierMeta.tier] += 1;
        continue;
      }

      // Standard Missed Follow-Up Flagging & Notification (< 3 full days or remark updated cleanly)
      missedDetected += 1;
      tierCounts[tierMeta.tier] += 1;

      await db.salesFunnelEntry.update({
        where: { id: entry.id },
        data: {
          isMissedFollowUp: true,
          missedEscalationTier: tierMeta.tier,
          missedDetectedAt: entry.missedDetectedAt || now,
        },
      });

      if (entry.lastEscalatedForDate !== followUpKey) {
        for (const recipientId of recipients.allRecipientIds) {
          const isBdmSelf = recipientId === entry.bdmId;
          const targetSheetId = isBdmSelf || tierMeta.rank === 1 ? entry.sheetId : commonSheet.id;
          notificationsToCreate.push({
            recipientId,
            title: isBdmSelf
              ? `Missed Follow-Up Alert: ${displayLabel}`
              : `[${tierMeta.badge}] Missed Follow-Up Escalation: ${displayLabel}`,
            message: `${displayLabel} (${displayService}) • BDM: ${bdmFullName} • Ticket Size: ${formattedTicket} • Follow-Up Date: ${formattedFollowUpDate}. Audience: ${tierMeta.audienceSummary}.`,
            type:
              tierMeta.tier === "ABOVE_1L" || tierMeta.tier === "50K_TO_1L"
                ? NotificationType.WARNING
                : NotificationType.ACTION_REQUIRED,
            actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(targetSheetId)}&entryId=${encodeURIComponent(entry.id)}`,
          });
        }

        await db.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            lastEscalatedForDate: followUpKey,
          },
        });
        escalationsTriggered += 1;
      }
    } else if (!followUpKey) {
      // 3. Untouched / Inactive (>3 Days) with no Follow-Up Date set
      const lastActivityAt =
        entry.remarkUpdatedAt || entry.claimedAt || entry.updatedAt || entry.importedAt;
      const lastActivityKey = getIstDateKey(lastActivityAt);
      const inactiveDeadlineKey = addDaysToYmdKey(lastActivityKey, 3);

      if (todayKey > inactiveDeadlineKey) {
        const reason = "Untouched / inactive (>3 days with no activity)";
        await db.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            isOpenPool: true,
            movedToOpenAt: now,
            previousBdmId: entry.bdmId,
            followUpReviewNote: reason,
            customFields: {
              ...existingCustomFields,
              previousSheetId: entry.sheetId,
              escalationReason: reason,
            },
            isMissedFollowUp: true,
            missedEscalationTier: tierMeta.tier,
            missedDetectedAt: entry.missedDetectedAt || now,
            ticketTier: tierMeta.tier,
            assignedTlId: recipients.tlIds[0] || entry.assignedTlId,
            assignedBmId: recipients.bmIds[0] || entry.assignedBmId,
            assignedHodId: recipients.salesHodIds[0] || entry.assignedHodId,
          },
        });

        for (const recipientId of recipients.allRecipientIds) {
          notificationsToCreate.push({
            recipientId,
            title: `Moved to Open Sheet (3-Day Untouched): ${displayLabel}`,
            message: `${displayLabel} (${displayService}, Ticket: ${formattedTicket}) previously assigned to ${bdmFullName} was moved to the Open Sheet after 3+ days with no activity.`,
            type: NotificationType.WARNING,
            actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(openPoolSheet.id)}&entryId=${encodeURIComponent(entry.id)}`,
          });
        }

        movedToOpenPool += 1;
        continue;
      }
    } else if (entry.isMissedFollowUp) {
      await db.salesFunnelEntry.update({
        where: { id: entry.id },
        data: {
          isMissedFollowUp: false,
          missedEscalationTier: null,
          missedDetectedAt: null,
        },
      });
    }
  }

  if (notificationsToCreate.length > 0) {
    await db.notification.createMany({
      data: notificationsToCreate,
    });
    notificationsCreated = notificationsToCreate.length;
  }

  return {
    checkedEntries: activeEntries.length,
    remindersSent,
    missedDetected,
    movedToOpenPool,
    escalationsTriggered,
    notificationsCreated,
    tierCounts,
    commonSheetId: commonSheet.id,
    openPoolSheetId: openPoolSheet.id,
  };
}
