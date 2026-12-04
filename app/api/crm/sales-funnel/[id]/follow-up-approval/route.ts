import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NotificationType } from "@prisma/client";
import {
  canApproveExtendedFollowUp,
  ensureOpenPoolSheet,
  getFunnelDisplayLabel,
  getMissedEscalationTier,
} from "@/lib/hrms/sales-funnel";

export const dynamic = "force-dynamic";

const approvalDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  note: z.string().max(1000).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    const empRecord = await db.employee.findUnique({
      where: { id: user.id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        department: true,
        systemRole: true,
        designation: true,
        jobTitle: true,
      },
    });

    if (!canApproveExtendedFollowUp(user, empRecord)) {
      return NextResponse.json(
        {
          success: false,
          error: "Forbidden: Only Sales HOD, Admin, or Super Admin can approve or reject >14-day follow-ups.",
        },
        { status: 403 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsed = approvalDecisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Invalid approval payload.",
        },
        { status: 400 }
      );
    }

    const { decision, note } = parsed.data;
    const cleanNote = note ? note.trim() : "";
    const reviewerName = empRecord
      ? `${empRecord.firstName} ${empRecord.lastName}`.trim()
      : user.name || "Sales HOD";
    const now = new Date();

    const openPoolSheet =
      decision === "REJECT" ? await ensureOpenPoolSheet(user.id) : null;

    const txResult = await db.$transaction(async (tx) => {
      const entry = await tx.salesFunnelEntry.findUnique({
        where: { id },
        include: {
          bdm: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      });

      if (!entry) {
        return { status: 404 as const, error: "Sales Funnel entry not found." };
      }

      if (entry.isOpenPool) {
        return {
          status: 400 as const,
          error: "This lead has already been moved to the Open Sheet.",
        };
      }

      if (entry.followUpApprovalStatus !== "PENDING_HOD") {
        return {
          status: 400 as const,
          error: `Entry is not pending HOD approval (current status: ${entry.followUpApprovalStatus}).`,
        };
      }

      const displayLabel = getFunnelDisplayLabel(entry);

      if (decision === "APPROVE") {
        const approvedDate = entry.requestedFollowUpDate ?? entry.followUpDate;
        if (!approvedDate) {
          return {
            status: 400 as const,
            error: "Requested follow-up date is missing on this entry.",
          };
        }

        const approvedDisplay = approvedDate.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        });

        await tx.salesFunnelEntry.update({
          where: { id: entry.id },
          data: {
            followUpApprovalStatus: "APPROVED",
            approvedFollowUpDate: approvedDate,
            followUpDate: approvedDate,
            followUpReviewedById: user.id,
            followUpReviewedAt: now,
            followUpReviewNote: cleanNote || null,
            isMissedFollowUp: false,
            missedEscalationTier: null,
            missedDetectedAt: null,
          },
        });

        if (entry.bdmId !== user.id) {
          await tx.notification.create({
            data: {
              recipientId: entry.bdmId,
              title: `Extended Follow-Up Approved: ${displayLabel}`,
              message: `${reviewerName} approved your >14-day follow-up (${approvedDisplay}) for ${displayLabel}. Lead remains protected from Open Sheet rotation until ${approvedDisplay}.${cleanNote ? ` Note: ${cleanNote}` : ""}`,
              type: NotificationType.INFO,
              actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(entry.sheetId)}&entryId=${encodeURIComponent(entry.id)}`,
            },
          });
        }

        return {
          status: 200 as const,
          decision: "APPROVE" as const,
          isOpenPool: false,
          approvedFollowUpDate: approvedDate.toISOString().slice(0, 10),
        };
      }

      // REJECT -> immediately rotate lead to Open Sheet
      const tierMeta = getMissedEscalationTier(entry.ticketSize);
      const rejectionReason =
        cleanNote || "Rejected by Sales HOD (>14-day follow-up not approved)";

      await tx.salesFunnelEntry.update({
        where: { id: entry.id },
        data: {
          followUpApprovalStatus: "REJECTED",
          followUpReviewedById: user.id,
          followUpReviewedAt: now,
          followUpReviewNote: rejectionReason,
          isOpenPool: true,
          movedToOpenAt: now,
          previousBdmId: entry.bdmId,
        },
      });

      const recipientIds = new Set<string>([entry.bdmId]);
      if (tierMeta.rank >= 2 && entry.assignedTlId) recipientIds.add(entry.assignedTlId);
      if (tierMeta.rank >= 3 && entry.assignedBmId) recipientIds.add(entry.assignedBmId);
      recipientIds.delete(user.id);

      const notificationsToSend = Array.from(recipientIds).map((recipientId) => ({
        recipientId,
        title: `Extended Follow-Up Rejected — Moved to Open Sheet: ${displayLabel}`,
        message: `${reviewerName} rejected the >14-day follow-up for ${displayLabel}. The lead has been moved to the Open Sheet. Reason: ${rejectionReason}`,
        type: NotificationType.WARNING,
        actionUrl: `/crm/sales-funnel?sheetId=${encodeURIComponent(openPoolSheet?.id || entry.sheetId)}&entryId=${encodeURIComponent(entry.id)}`,
      }));

      if (notificationsToSend.length > 0) {
        await tx.notification.createMany({ data: notificationsToSend });
      }

      return {
        status: 200 as const,
        decision: "REJECT" as const,
        isOpenPool: true,
        approvedFollowUpDate: null,
      };
    });

    if (txResult.status !== 200) {
      return NextResponse.json(
        { success: false, error: txResult.error },
        { status: txResult.status }
      );
    }

    revalidatePath("/crm/sales-funnel");

    return NextResponse.json({
      success: true,
      entryId: id,
      decision: txResult.decision,
      isOpenPool: txResult.isOpenPool,
      approvedFollowUpDate: txResult.approvedFollowUpDate,
    });
  } catch (err: unknown) {
    console.error("[Sales Funnel HOD Approval Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to process HOD follow-up decision.",
      },
      { status: 500 }
    );
  }
}
