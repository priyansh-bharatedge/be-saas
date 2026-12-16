import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { logUserActivity } from "@/lib/activityLogger";
import {
  DealStage,
  LegalStatus,
  NotificationType,
  PaymentVerificationStatus,
} from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import { checkPermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const userDept = (user.department || "").trim().toLowerCase();
    const isAccountsRole =
      userDept === "account" ||
      userDept === "accounts" ||
      userDept === "dept-accounts";
    const isAdmin = isSuperAdminUser(user);

    const [canApprove, canEdit] = await Promise.all([
      checkPermission(user, "CRM", "deals", "canApprove"),
      checkPermission(user, "CRM", "deals", "canEdit"),
    ]);

    if (!isAdmin && (!isAccountsRole || (!canApprove && !canEdit))) {
      return NextResponse.json(
        { error: "Forbidden: Only Accounts or Super Admin may verify deals and hand over to Legal." },
        { status: 403 }
      );
    }

    const { id: dealId } = await context.params;
    if (!dealId) {
      return NextResponse.json({ error: "Deal ID is required." }, { status: 400 });
    }

    const deal = await db.deal.findUnique({
      where: { id: dealId },
      include: {
        services: true,
        payments: {
          select: {
            id: true,
            amount: true,
            status: true,
          },
        },
      },
    });

    if (!deal) {
      return NextResponse.json({ error: "Deal not found." }, { status: 404 });
    }

    // Idempotency guard against duplicate submissions
    if (
      deal.accountsStatus === "SENT_TO_LEGAL" ||
      deal.accountsStatus === "SENT_TO_OPERATION" ||
      deal.accountsStatus === "QUALITY"
    ) {
      return NextResponse.json(
        { error: "Deal has already been verified and sent to Legal." },
        { status: 400 }
      );
    }

    const dealTotalValue = Number(deal.totalValue ?? deal.value ?? 0);
    if (dealTotalValue <= 0 && deal.services.length === 0) {
      return NextResponse.json(
        { error: "Cannot verify a deal with ₹0 value and no service lines." },
        { status: 400 }
      );
    }

    const currentAmountReceived = Number(deal.amountReceived ?? 0);
    if (currentAmountReceived <= 0 && deal.payments.length === 0) {
      return NextResponse.json(
        { error: "No advance or linked payment found. Please log a payment first." },
        { status: 400 }
      );
    }

    const now = new Date();

    const result = await db.$transaction(async (tx) => {
      // Step A1: Verify all unverified/pending payment records linked to this deal
      await tx.paymentRecord.updateMany({
        where: {
          dealId,
          status: { not: PaymentVerificationStatus.VERIFIED },
        },
        data: {
          status: PaymentVerificationStatus.VERIFIED,
          verifiedById: user.id,
          verifiedAt: now,
        },
      });

      // Step A2: Recalculate verified received & pending totals
      const verifiedPayments = await tx.paymentRecord.findMany({
        where: {
          dealId,
          status: PaymentVerificationStatus.VERIFIED,
        },
        select: { amount: true },
      });

      const verifiedPaymentsSum = verifiedPayments.reduce(
        (acc, p) => acc + Number(p.amount || 0),
        0
      );
      const effectiveReceived =
        verifiedPayments.length > 0 ? verifiedPaymentsSum : currentAmountReceived;
      const effectivePending = Math.max(0, dealTotalValue - effectiveReceived);

      // Step B1: Populate Legal service subform fields for each service line
      for (const s of deal.services) {
        let inferredTeam = s.teamType;
        if (!inferredTeam || inferredTeam === "Team Incorporation" || inferredTeam === "ALL") {
          const sLower = s.serviceName.toLowerCase();
          if (sLower.includes("fund") || sLower.includes("pitch") || sLower.includes("dpr")) {
            inferredTeam = "Funding";
          } else if (
            sLower.includes("complian") ||
            sLower.includes("roc") ||
            sLower.includes("itr") ||
            sLower.includes("audit") ||
            sLower.includes("tax")
          ) {
            inferredTeam = "Compliance";
          } else if (
            sLower.includes("certif") ||
            sLower.includes("iso") ||
            sLower.includes("msme")
          ) {
            inferredTeam = "Certification";
          } else if (
            sLower.includes("market") ||
            sLower.includes("web") ||
            sLower.includes("seo") ||
            sLower.includes("social")
          ) {
            inferredTeam = "Digital Marketing";
          } else {
            inferredTeam = "Incorporation";
          }
        }

        await tx.dealService.update({
          where: { id: s.id },
          data: {
            teamType: inferredTeam,
            legalStatus: s.legalStatus || LegalStatus.PENDING,
            legalDocType: s.legalDocType || "Service Agreement & NDA",
          },
        });
      }

      // Step A3 + B2: Mark Accounts verified & hand over to Legal atomically
      const updatedDeal = await tx.deal.update({
        where: { id: dealId },
        data: {
          amountReceived: effectiveReceived,
          amountPending: effectivePending,
          accountsStatus: "SENT_TO_LEGAL",
          accountsVerifiedAt: deal.accountsVerifiedAt ?? now,
          internalLegalStatus: LegalStatus.UNDER_REVIEW,
          stage: DealStage.CLOSED_WON,
        },
      });

      return updatedDeal;
    });

    // Trigger Legal & BDM notifications outside transaction (non-blocking)
    try {
      const notifications: Array<{
        recipientId: string;
        title: string;
        message: string;
        type: NotificationType;
        actionUrl: string;
      }> = [];

      if (deal.assignedEmployeeId) {
        notifications.push({
          recipientId: deal.assignedEmployeeId,
          title: `Deal Verified & Sent to Legal (${deal.dealNumber || deal.title})`,
          message: `Your deal for ${deal.contactName || deal.companyName} has been verified by Accounts and handed over to Legal.`,
          type: NotificationType.SUCCESS,
          actionUrl: "/crm/deals",
        });
      }

      const legalStaff = await db.employee.findMany({
        where: {
          OR: [{ department: "Legal" }, { role: "Admin" }],
        },
        select: { id: true },
      });

      for (const emp of legalStaff) {
        notifications.push({
          recipientId: emp.id,
          title: `Deal Handed Over to Legal (${deal.dealNumber || deal.title})`,
          message: `Deal for ${deal.companyName} (${deal.contactName || "Client"}) verified by Accounts and assigned to Legal for agreement drafting & execution.`,
          type: NotificationType.ACTION_REQUIRED,
          actionUrl: "/crm/deals",
        });
      }

      if (notifications.length > 0) {
        await db.notification.createMany({ data: notifications });
      }
    } catch (notifErr) {
      console.warn("[Verify & Send Legal Notification Error]:", notifErr);
    }

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "DEALS",
      action: "VERIFIED",
      entityId: result.id,
      entityRef: `${deal.dealNumber || "Deal"} • ${deal.companyName}`,
      summary: `Verified & sent Deal ${deal.dealNumber || ""} (${deal.companyName}) to Legal`,
      metadata: {
        changes: [
          { field: "Accounts Status", from: deal.accountsStatus, to: "SENT_TO_LEGAL" },
        ],
        href: `/crm/deals?dealId=${result.id}`,
      },
    });

    revalidatePath("/crm/deals");
    revalidatePath("/crm/operations");
    revalidatePath("/crm/payments");

    return NextResponse.json({
      success: true,
      deal: {
        id: result.id,
        accountsStatus: result.accountsStatus,
        internalLegalStatus: result.internalLegalStatus,
        stage: result.stage,
        amountReceived: Number(result.amountReceived || 0),
        amountPending: Number(result.amountPending || 0),
        accountsVerifiedAt: result.accountsVerifiedAt
          ? result.accountsVerifiedAt.toISOString()
          : null,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to verify and send deal to Legal.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
