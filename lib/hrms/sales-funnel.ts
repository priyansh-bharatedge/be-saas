import { z } from "zod";
import { db } from "@/lib/db";
import {
  NotificationType,
  Role,
  SalesFunnelSheetType,
  SystemRole,
} from "@prisma/client";
import { AuthUser } from "@/lib/auth/session";
import { getBranchKey } from "@/lib/constants/branches";
import { getIstComponents } from "@/lib/hrms/attendance-rules";

export const FUNNEL_ENTRY_STATUSES = [
  "Pending",
  "Follow-Up",
  "Interested",
  "Proposal Sent",
  "Converted",
  "Not Interested",
] as const;

export type FunnelEntryStatus = (typeof FUNNEL_ENTRY_STATUSES)[number];

export type MissedEscalationTier =
  | "UP_TO_10K"
  | "10K_TO_50K"
  | "50K_TO_1L"
  | "ABOVE_1L";

export interface EscalationTierMeta {
  tier: MissedEscalationTier;
  label: string;
  badge: string;
  audienceSummary: string;
}

/**
 * Classifies a ticket size (₹) into its exact 4-tier missed follow-up escalation bucket.
 */
export function getMissedEscalationTier(ticketSize: number): EscalationTierMeta {
  const val = Number(ticketSize || 0);
  if (val <= 10000) {
    return {
      tier: "UP_TO_10K",
      label: "Up to ₹10,000",
      badge: "Tier 1 (≤₹10K)",
      audienceSummary: "BDM",
    };
  }
  if (val <= 50000) {
    return {
      tier: "10K_TO_50K",
      label: "₹10,001 – ₹50,000",
      badge: "Tier 2 (₹10K–₹50K)",
      audienceSummary: "BDM + TL",
    };
  }
  if (val <= 100000) {
    return {
      tier: "50K_TO_1L",
      label: "₹50,001 – ₹1,00,000",
      badge: "Tier 3 (₹50K–₹1L)",
      audienceSummary: "BDM + TL + BM",
    };
  }
  return {
    tier: "ABOVE_1L",
    label: "Above ₹1,00,000",
    badge: "Tier 4 (>₹1L)",
    audienceSummary: "BDM + TL + BM + Sales HOD",
  };
}

/**
 * Conditional Zod schema for updating BDM working columns.
 * Enforces Not Interested Reason + Remark strictly whenever status === "Not Interested".
 */
export const funnelEntryUpdateSchema = z
  .object({
    entryId: z.string().uuid("Valid entry ID is required"),
    status: z.enum(FUNNEL_ENTRY_STATUSES),
    notInterestedReason: z.string().trim().optional().nullable(),
    followUpDate: z.string().trim().optional().nullable(),
    remark: z.string().trim().optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.status === "Not Interested") {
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
  companyName: z.string().trim().min(1, "Company Name is required"),
  contactPersonName: z.string().trim().min(1, "Contact Person Name is required"),
  phone: z.string().trim().min(5, "Phone Number is required"),
  email: z.string().trim().optional().default(""),
  cityState: z.string().trim().optional().default(""),
  serviceInquired: z.string().trim().min(1, "Service Inquired is required"),
  ticketSize: z.coerce.number().min(0, "Ticket Size must be >= 0").default(0),
  firstStatus: z.string().trim().optional().default(""),
  talkTimeMinutes: z.coerce.number().min(0, "Talk Time must be >= 0").default(0),
  bdmEmail: z.string().trim().toLowerCase().email("Valid BDM Email is required"),
});

/**
 * Checks whether the current user is an Admin / Sales HOD / Lead Handler / Marketing user
 * authorized to setup Funnel sheets, manage shares, and import daily CSV/XLSX rosters.
 */
export function canManageFunnelWorkspace(
  user: Pick<AuthUser, "role" | "systemRole" | "department" | "jobTitle"> | null | undefined,
  designation?: string | null
): boolean {
  if (!user) return false;
  const dept = (user.department || "").toLowerCase();
  const title = `${user.jobTitle || ""} ${designation || ""}`.toLowerCase();

  const isSuperAdmin =
    user.role === Role.Admin ||
    user.systemRole === SystemRole.SUPER_ADMIN ||
    user.systemRole === SystemRole.ADMIN;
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

/**
 * Normalizes phone numbers for safe same-day re-import deduplication.
 */
export function normalizeFunnelPhoneKey(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

/**
 * Parses a YYYY-MM-DD string (or Date) into a UTC midnight Date preserving the calendar day.
 */
export function parseFollowUpDateInput(raw?: string | null): Date | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) {
    return new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])));
  }
  const d = new Date(trimmed);
  if (isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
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
  allRecipientIds: string[];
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
    // Secondary fallback: non-sales HOD stationed at that branch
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

  const allRecipientIds = new Set<string>([bdm.id]);

  if (tier === "10K_TO_50K" || tier === "50K_TO_1L" || tier === "ABOVE_1L") {
    tlIds.forEach((id) => allRecipientIds.add(id));
  }
  if (tier === "50K_TO_1L" || tier === "ABOVE_1L") {
    bmIds.forEach((id) => allRecipientIds.add(id));
  }
  if (tier === "ABOVE_1L") {
    salesHodIds.forEach((id) => allRecipientIds.add(id));
  }

  return {
    bdmId: bdm.id,
    tlIds: Array.from(tlIds),
    bmIds: Array.from(bmIds),
    salesHodIds: Array.from(salesHodIds),
    allRecipientIds: Array.from(allRecipientIds),
  };
}

export interface EscalationRunSummary {
  checkedEntries: number;
  remindersSent: number;
  missedDetected: number;
  escalationsTriggered: number;
  notificationsCreated: number;
  tierCounts: Record<MissedEscalationTier, number>;
  commonSheetId: string;
}

/**
 * Ensures the singleton Common Missed Follow-ups sheet exists.
 */
export async function ensureCommonMissedFollowupSheet(createdById?: string | null) {
  const existing = await db.salesFunnelSheet.findFirst({
    where: { sheetType: SalesFunnelSheetType.MISSED_FOLLOWUP_COMMON },
  });
  if (existing) return existing;

  return db.salesFunnelSheet.create({
    data: {
      name: "Missed Follow-ups (Common)",
      sheetType: SalesFunnelSheetType.MISSED_FOLLOWUP_COMMON,
      createdById: createdById || null,
      sharedWithEmployeeIds: [],
    },
  });
}

/**
 * Evaluates due-today reminders and missed follow-up tiered escalations across all active funnel entries.
 * Idempotent per follow-up date (never sends duplicate notifications for the same date).
 */
export async function runSalesFunnelEscalationEngine(
  triggeredByUserId?: string | null
): Promise<EscalationRunSummary> {
  const now = new Date();
  const ist = getIstComponents(now);
  const todayKey = ist.normalizedDate.toISOString().slice(0, 10);

  const commonSheet = await ensureCommonMissedFollowupSheet(triggeredByUserId);

  const [activeEntries, allEmployees] = await Promise.all([
    db.salesFunnelEntry.findMany({
      where: {
        status: { notIn: ["Converted", "Not Interested"] },
        followUpDate: { not: null },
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
    if (!entry.followUpDate) continue;
    const followUpKey = entry.followUpDate.toISOString().slice(0, 10);
    const bdmFullName = `${entry.bdm.firstName} ${entry.bdm.lastName}`.trim();
    const formattedTicket = `₹${Number(entry.ticketSize || 0).toLocaleString("en-IN", {
      maximumFractionDigits: 0,
    })}`;
    const formattedFollowUpDate = entry.followUpDate.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    // 1. Due Today Proactive Reminder
    if (followUpKey === todayKey) {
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

      if (entry.lastRemindedForDate !== todayKey) {
        notificationsToCreate.push({
          recipientId: entry.bdmId,
          title: `Follow-Up Due Today: ${entry.companyName}`,
          message: `Reminder for ${bdmFullName}: Follow-up with ${entry.companyName} (${entry.contactPersonName} • ${entry.serviceInquired}, Ticket: ${formattedTicket}) is scheduled for today (${formattedFollowUpDate}).`,
          type: NotificationType.INFO,
          actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(entry.sheetId)}&entryId=${encodeURIComponent(entry.id)}`,
        });

        await db.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            lastReminderSentAt: now,
            lastRemindedForDate: todayKey,
          },
        });
        remindersSent += 1;
      }
      continue;
    }

    // 2. Missed Follow-Up Detection & Tiered Escalation (followUpKey < todayKey)
    if (followUpKey < todayKey) {
      const tierMeta = getMissedEscalationTier(entry.ticketSize);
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
        const recipients = resolveEscalationRecipients(
          entry.bdm,
          allEmployees,
          tierMeta.tier
        );

        for (const recipientId of recipients.allRecipientIds) {
          const isBdmSelf = recipientId === entry.bdmId;
          notificationsToCreate.push({
            recipientId,
            title: isBdmSelf
              ? `Missed Follow-Up Alert: ${entry.companyName}`
              : `[${tierMeta.badge}] Missed Follow-Up Escalation: ${entry.companyName}`,
            message: `${entry.companyName} (${entry.serviceInquired}) • BDM: ${bdmFullName} • Ticket Size: ${formattedTicket} • Missed Follow-Up Date: ${formattedFollowUpDate}. Escalation Tier: ${tierMeta.audienceSummary}.`,
            type:
              tierMeta.tier === "ABOVE_1L" || tierMeta.tier === "50K_TO_1L"
                ? NotificationType.WARNING
                : NotificationType.ACTION_REQUIRED,
            actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(commonSheet.id)}&entryId=${encodeURIComponent(entry.id)}`,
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
    } else if (entry.isMissedFollowUp) {
      // Future follow-up date clears stale missed flag cleanly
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
    escalationsTriggered,
    notificationsCreated,
    tierCounts,
    commonSheetId: commonSheet.id,
  };
}
