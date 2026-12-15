import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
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
    .min(3, "Please provide a reason for returning this deal to Legal.")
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

    const { id } = await context.params;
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

    const operation = await db.internalOperation.findUnique({
      where: { id },
      select: {
        id: true,
        dealId: true,
      },
    });

    const targetDealId = operation?.dealId || id;
    const deal = await db.deal.findUnique({
      where: { id: targetDealId },
      select: {
        id: true,
        dealNumber: true,
        companyName: true,
        legalRemarks: true,
        assignedEmployeeId: true,
      },
    });

    if (!deal) {
      return NextResponse.json(
        { success: false, error: "Parent deal not found." },
        { status: 404 }
      );
    }

    const istTimestamp = new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });

    const returnEntry = `[Returned from Operations by ${user.name} (${istTimestamp} IST)]: ${reason}`;
    const nextLegalRemarks = deal.legalRemarks?.trim()
      ? `${returnEntry}\n\n${deal.legalRemarks.trim()}`
      : returnEntry;

    const txResult = await db.$transaction(async (tx) => {
      const siblingOps = await tx.internalOperation.findMany({
        where: { dealId: deal.id },
        select: {
          id: true,
          stage: true,
          status: true,
          qualityScore: true,
        },
      });

      const hasQualityVerified = siblingOps.some(
        (op) =>
          op.stage === OperationStage.QUALITY ||
          op.status === "COMPLETED" ||
          op.status === "QUALITY_APPROVED" ||
          op.qualityScore !== null
      );

      if (hasQualityVerified && !isSuperAdmin) {
        return {
          ok: false as const,
          status: 400,
          error:
            "Cannot return deal to Legal because one or more operations have already entered Quality or been Quality Approved.",
        };
      }

      const deleted = await tx.internalOperation.deleteMany({
        where: { dealId: deal.id },
      });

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
      if (deal.assignedEmployeeId) recipientIds.add(deal.assignedEmployeeId);
      recipientIds.delete(user.id);

      if (recipientIds.size > 0) {
        await db.notification.createMany({
          data: Array.from(recipientIds).map((recipientId) => ({
            recipientId,
            title: `Deal Returned to Legal (${deal.dealNumber || deal.companyName})`,
            message: `${user.name} returned ${deal.companyName} from Operations: ${reason}`,
            type: "ACTION_REQUIRED",
            actionUrl: "/crm/deals",
          })),
        });
      }
    } catch (notifyErr) {
      console.warn("[BackToLegal Notification Error]:", notifyErr);
    }

    revalidatePath("/crm/operations");
    revalidatePath("/crm/deals");
    revalidatePath("/admin");

    return NextResponse.json({
      success: true,
      dealId: deal.id,
      dealNumber: deal.dealNumber,
      companyName: deal.companyName,
      removedOperationsCount: txResult.removedCount,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to return deal to Legal.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
