import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { logUserActivity } from "@/lib/activityLogger";
import { z } from "zod";
import { LegalStatus, OperationStage } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getOperationRbacFlags } from "@/lib/crm/operations-helpers";

export const dynamic = "force-dynamic";

const backToLegalSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Please provide a return reason for Legal.")
    .max(1000, "Reason must be under 1000 characters."),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { isSuperAdmin, isOperationHod } = getOperationRbacFlags(user);
    if (!isSuperAdmin && !isOperationHod) {
      return NextResponse.json(
        {
          success: false,
          error: "Forbidden: Only Operations HOD or Super Admin can return a deal to Legal.",
        },
        { status: 403 }
      );
    }

    const { id: dealId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = backToLegalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || "Return reason is required.",
        },
        { status: 400 }
      );
    }

    const reason = parsed.data.reason;
    const istTimestamp = new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    const returnEntry = `[Returned to Legal by Operations HOD - ${user.name} (${istTimestamp} IST)]: ${reason}`;

    const txResult = await db.$transaction(async (tx) => {
      const deal = await tx.deal.findUnique({
        where: { id: dealId },
        select: {
          id: true,
          dealNumber: true,
          companyName: true,
          accountsStatus: true,
          legalRemarks: true,
          assignedEmployeeId: true,
        },
      });

      if (!deal) {
        return { ok: false as const, status: 404, error: "Deal not found." };
      }

      if (deal.accountsStatus !== "SENT_TO_OPERATION") {
        return {
          ok: false as const,
          status: 400,
          error: "Only deals currently In Operations can be returned to Legal.",
        };
      }

      const childOps = await tx.internalOperation.findMany({
        where: { dealId: deal.id },
        select: {
          id: true,
          stage: true,
          status: true,
          qualityScore: true,
        },
      });

      const hasQualityApproval = childOps.some(
        (op) =>
          op.stage === OperationStage.QUALITY ||
          op.status === "COMPLETED" ||
          op.status === "QUALITY_APPROVED" ||
          op.qualityScore !== null
      );

      if (hasQualityApproval && !isSuperAdmin) {
        return {
          ok: false as const,
          status: 400,
          error: "Cannot return deal to Legal after Quality approval",
        };
      }

      const deleted = await tx.internalOperation.deleteMany({
        where: { dealId: deal.id },
      });

      const nextLegalRemarks = deal.legalRemarks?.trim()
        ? `${returnEntry}\n\n${deal.legalRemarks.trim()}`
        : returnEntry;

      await tx.deal.update({
        where: { id: deal.id },
        data: {
          accountsStatus: "SENT_TO_LEGAL",
          internalLegalStatus: LegalStatus.PENDING,
          isQualityPassed: false,
          legalRemarks: nextLegalRemarks,
        },
      });

      return {
        ok: true as const,
        deal,
        nextLegalRemarks,
        removedCount: deleted.count,
      };
    });

    if (!txResult.ok) {
      return NextResponse.json(
        { success: false, error: txResult.error },
        { status: txResult.status }
      );
    }

    // Best-effort notification to Legal department and Deal owner
    try {
      const legalStaff = await db.employee.findMany({
        where: {
          department: "Legal",
          status: "ACTIVE",
        },
        select: { id: true },
      });
      const recipientIds = new Set(legalStaff.map((e) => e.id));
      if (txResult.deal.assignedEmployeeId) {
        recipientIds.add(txResult.deal.assignedEmployeeId);
      }
      recipientIds.delete(user.id);

      if (recipientIds.size > 0) {
        await db.notification.createMany({
          data: Array.from(recipientIds).map((recipientId) => ({
            recipientId,
            title: `Deal Returned to Legal (${txResult.deal.dealNumber || txResult.deal.companyName})`,
            message: `${user.name} returned ${txResult.deal.companyName} from Operations: ${reason}`,
            type: "ACTION_REQUIRED",
            actionUrl: "/crm/deals",
          })),
        });
      }
    } catch (notifyErr) {
      console.warn("[DealBackToLegal Notification Error]:", notifyErr);
    }

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "DEALS",
      action: "BACK_TO_LEGAL",
      entityId: txResult.deal.id,
      entityRef: `${txResult.deal.dealNumber || "Deal"} • ${txResult.deal.companyName}`,
      summary: `Returned Deal ${txResult.deal.dealNumber || ""} (${txResult.deal.companyName}) from Operations to Legal: ${reason}`,
      metadata: {
        changes: [
          { field: "Accounts Status", from: "SENT_TO_OPERATION", to: "SENT_TO_LEGAL" },
        ],
        href: `/crm/deals?dealId=${txResult.deal.id}`,
      },
    });

    revalidatePath("/crm/deals");
    revalidatePath("/crm/operations");
    revalidatePath("/admin");

    return NextResponse.json({
      success: true,
      deal: {
        id: txResult.deal.id,
        dealNumber: txResult.deal.dealNumber,
        companyName: txResult.deal.companyName,
        accountsStatus: "SENT_TO_LEGAL",
        internalLegalStatus: LegalStatus.PENDING,
        legalRemarks: txResult.nextLegalRemarks,
      },
      removedOperationsCount: txResult.removedCount,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to return deal to Legal.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
