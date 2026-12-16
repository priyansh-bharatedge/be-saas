import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export type ActivitySuite = "CRM" | "HRMS" | "CHAT" | "AUTH";

export type ActivityModule =
  | "DEALS"
  | "LEADS"
  | "PROSPECTS"
  | "SALES_FUNNEL"
  | "QUOTATIONS"
  | "PAYMENTS"
  | "OPERATIONS"
  | "TASKS"
  | "CLIENTS"
  | "COMPANIES"
  | "ATTENDANCE"
  | "LEAVE"
  | "DIRECTORY"
  | "REIMBURSEMENTS"
  | "HELPDESK"
  | "RESIGNATIONS"
  | "CHAT"
  | "LOGIN";

export type ActivityAction =
  | "CREATED"
  | "UPDATED"
  | "STATUS_CHANGED"
  | "SENT_TO_ACCOUNTS"
  | "VERIFIED"
  | "SENT_TO_QUALITY"
  | "BACK_TO_LEGAL"
  | "STARTED"
  | "COMPLETED"
  | "CLOCKED_IN"
  | "CLOCKED_OUT"
  | "DELETED"
  | "LOGIN";

export interface ActivityFieldChange {
  field: string;
  from: string | number | boolean | null | undefined;
  to: string | number | boolean | null | undefined;
}

export interface LogUserActivityInput {
  userId: string;
  employeeId?: string | null;
  actorName: string;
  suite: ActivitySuite;
  module: ActivityModule | string;
  action: ActivityAction | string;
  entityId?: string | null;
  entityRef?: string | null;
  summary: string;
  metadata?: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    changes?: ActivityFieldChange[];
    amount?: number;
    clientName?: string;
    href?: string;
    [key: string]: unknown;
  } | null;
}

/**
 * Non-blocking activity logger.
 * Never throws so primary CRM, HRMS, Chat, or Auth mutations are never disrupted.
 */
export async function logUserActivity(input: LogUserActivityInput): Promise<void> {
  try {
    if (!input.userId || !input.summary) return;
    const delegate = (db as unknown as { userActivityLog?: typeof db.userActivityLog })
      .userActivityLog;
    if (delegate?.create) {
      await delegate.create({
        data: {
          userId: input.userId,
          employeeId: input.employeeId ?? input.userId,
          actorName: input.actorName || "System User",
          suite: input.suite,
          module: input.module,
          action: input.action,
          entityId: input.entityId ?? null,
          entityRef: input.entityRef ?? null,
          summary: input.summary,
          metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
    } else {
      await db.$executeRaw`
        INSERT INTO "user_activity_logs" ("id", "userId", "employeeId", "actorName", "suite", "module", "action", "entityId", "entityRef", "summary", "metadata", "createdAt")
        VALUES (${crypto.randomUUID()}, ${input.userId}, ${input.employeeId ?? input.userId}, ${input.actorName || "System User"}, ${input.suite}, ${input.module}, ${input.action}, ${input.entityId ?? null}, ${input.entityRef ?? null}, ${input.summary}, ${input.metadata ? JSON.stringify(input.metadata) : null}::jsonb, NOW())
      `;
    }
  } catch (err) {
    console.error("[logUserActivity Error]:", err);
  }
}
