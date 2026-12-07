"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getCrmUserScope, canUserModifyRecord } from "@/lib/auth/crm-scope";
import { isSuperAdminUser, requireDashboardAccess, requirePermission } from "@/lib/auth/rbac";
import { parseIstBusinessDate } from "@/lib/crm/date-utils";
import { auditPaymentScreenshots } from "@/lib/ai/vision-auditor";
import {
  paymentRecordSchema,
  superAdminEditPaymentSchema,
  quickClientSchema,
  normalizePaymentScreenshots,
  PaymentRecordFormData,
  SuperAdminEditPaymentData,
  QuickClientFormData,
  SerializedPaymentRecord,
  PaymentMasterData,
} from "@/lib/validations/payment";
import {
  PaymentVerificationStatus,
  PaymentType,
  SalaryEntity,
  Prisma,
  NotificationType,
  DealStage,
  SystemRole,
} from "@prisma/client";
import {
  formatPrismaFriendlyError,
  generateNextDealNumber,
  generateNextReceiptNumber,
  getCurrentIstYear,
  withUniqueCodeRetry,
} from "@/lib/crm/deal-number";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  count?: number;
}

function serializePaymentRecord(r: {
  id: string;
  receiptNumber: string;
  clientId: string;
  client: { name: string; phone: string; email: string | null };
  dealId: string | null;
  deal?: { dealNumber: string | null; title: string } | null;
  amount: Prisma.Decimal | number;
  bankType: SalaryEntity;
  paymentType: PaymentType;
  status: PaymentVerificationStatus;
  paymentMode: string;
  transactionRef: string | null;
  screenshotUrl: string | null;
  screenshotKey: string | null;
  screenshotUrls?: string[] | null;
  aiVerificationStatus: SerializedPaymentRecord["aiVerificationStatus"];
  aiDetectedAmount: Prisma.Decimal | number | null;
  aiAuditSummary: string | null;
  aiAuditedAt: Date | null;
  paymentDate: Date;
  remarks: string | null;
  isConvertedToDeal: boolean;
  verifiedById: string | null;
  verifiedBy?: { firstName: string; lastName: string } | null;
  verifiedAt: Date | null;
  recordedById: string | null;
  recordedBy?: { firstName: string; lastName: string } | null;
  createdAt: Date;
  updatedAt: Date;
}): SerializedPaymentRecord {
  const screenshots = normalizePaymentScreenshots(r.screenshotUrls, r.screenshotUrl);
  return {
    id: r.id,
    receiptNumber: r.receiptNumber,
    clientId: r.clientId,
    clientName: r.client.name,
    clientPhone: r.client.phone,
    clientEmail: r.client.email,
    dealId: r.dealId,
    dealNumber: r.deal?.dealNumber || null,
    dealTitle: r.deal?.title || null,
    amount: Number(r.amount),
    bankType: r.bankType,
    paymentType: r.paymentType,
    status: r.status,
    paymentMode: r.paymentMode,
    transactionRef: r.transactionRef,
    screenshotUrl: screenshots[0] || r.screenshotUrl || null,
    screenshotKey: r.screenshotKey,
    screenshotUrls: screenshots,
    aiVerificationStatus: r.aiVerificationStatus,
    aiDetectedAmount: r.aiDetectedAmount ? Number(r.aiDetectedAmount) : null,
    aiAuditSummary: r.aiAuditSummary,
    aiAuditedAt: r.aiAuditedAt ? r.aiAuditedAt.toISOString() : null,
    paymentDate: r.paymentDate.toISOString().split("T")[0],
    remarks: r.remarks,
    isConvertedToDeal: r.isConvertedToDeal || Boolean(r.dealId),
    verifiedById: r.verifiedById,
    verifiedByName: r.verifiedBy
      ? `${r.verifiedBy.firstName} ${r.verifiedBy.lastName}`.trim()
      : null,
    verifiedAt: r.verifiedAt ? r.verifiedAt.toISOString() : null,
    recordedById: r.recordedById,
    recordedByName: r.recordedBy
      ? `${r.recordedBy.firstName} ${r.recordedBy.lastName}`.trim()
      : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/**
 * Retrieves payment records with 3-tab filtering (All, Verified, Pending) and RBAC scoping
 */
export async function getPaymentRecordsAction(params: {
  tab?: "ALL" | "VERIFIED" | "PENDING";
  search?: string;
  bankType?: string;
} = {}): Promise<
  ActionResult<{
    payments: SerializedPaymentRecord[];
    isAccountsUser: boolean;
    canManageAll: boolean;
    currentUserId: string;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requireDashboardAccess(user, "accounts_payments");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getCrmUserScope(user, "payment_records");
    const isAccountsUser =
      user.department?.toLowerCase() === "account" ||
      user.department?.toLowerCase() === "accounts" ||
      scope.canManageAll;

    const { tab = "ALL", search = "", bankType = "ALL" } = params;

    const where: Prisma.PaymentRecordWhereInput = {};

    // Tab Filtering
    if (tab === "VERIFIED") {
      where.status = PaymentVerificationStatus.VERIFIED;
    } else if (tab === "PENDING") {
      where.status = PaymentVerificationStatus.UNVERIFIED;
    }

    // Bank Type Filtering
    if (bankType && bankType !== "ALL") {
      where.bankType = bankType as SalaryEntity;
    }

    // RBAC Scoping: Sales TMs only see payments they recorded or their assigned clients
    if (!scope.canViewAll && !isAccountsUser && scope.allowedUserIds) {
      where.OR = [
        { recordedById: { in: scope.allowedUserIds } },
        { client: { assignedEmployeeId: { in: scope.allowedUserIds } } },
        { client: { createdById: { in: scope.allowedUserIds } } },
      ];
    }

    // Search Query
    if (search.trim()) {
      const q = search.trim();
      const conditions: Prisma.PaymentRecordWhereInput[] = [
        { receiptNumber: { contains: q, mode: "insensitive" } },
        { client: { name: { contains: q, mode: "insensitive" } } },
        { client: { phone: { contains: q } } },
        { transactionRef: { contains: q, mode: "insensitive" } },
      ];

      if (where.OR) {
        where.AND = [{ OR: conditions }];
      } else {
        where.OR = conditions;
      }
    }

    const records = await db.paymentRecord.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        },
        deal: {
          select: {
            id: true,
            dealNumber: true,
            title: true,
          },
        },
        recordedBy: {
          select: {
            firstName: true,
            lastName: true,
          },
        },
        verifiedBy: {
          select: {
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    const serialized: SerializedPaymentRecord[] = records.map(serializePaymentRecord);

    return {
      success: true,
      data: {
        payments: serialized,
        isAccountsUser,
        canManageAll: scope.canManageAll,
        currentUserId: user.id,
      },
    };
  } catch (error: any) {
    console.error("[getPaymentRecordsAction Error]:", error);
    return { success: false, error: error.message || "Failed to load payment records." };
  }
}

/**
 * Creates a new Payment Record, defaults to UNVERIFIED, and notifies Accounts Department
 */
export async function createPaymentRecordAction(
  raw: PaymentRecordFormData
): Promise<ActionResult<SerializedPaymentRecord>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "payment_records", "canCreate");
    if (!perm.allowed) return { success: false, error: perm.error };

    const parsed = paymentRecordSchema.parse(raw);

    // Remaining payment must be linked to an existing deal
    if (parsed.paymentType === PaymentType.REMAINING_PAYMENT && !parsed.dealId) {
      return {
        success: false,
        error: "Remaining payment must be linked to an existing Client Deal.",
      };
    }

    const client = await db.client.findUnique({
      where: { id: parsed.clientId },
      select: { id: true, name: true, phone: true, email: true },
    });

    if (!client) {
      return { success: false, error: "Selected client not found in database." };
    }

    const normalizedScreenshots = normalizePaymentScreenshots(
      parsed.screenshotUrls,
      parsed.screenshotUrl
    );
    const primaryScreenshotUrl = normalizedScreenshots[0] || null;

    const istYear = getCurrentIstYear();
    const payment = await withUniqueCodeRetry({
      field: "receiptNumber",
      maxRetries: 5,
      run: async (attempt) => {
        const receiptNumber = await generateNextReceiptNumber(db, istYear, attempt);
        return db.paymentRecord.create({
          data: {
            receiptNumber,
            clientId: parsed.clientId,
            dealId: parsed.dealId || null,
            amount: new Prisma.Decimal(parsed.amount),
            bankType: parsed.bankType,
            paymentType: parsed.paymentType,
            status: PaymentVerificationStatus.UNVERIFIED,
            paymentMode: parsed.paymentMode || "BANK_TRANSFER",
            transactionRef: parsed.transactionRef || null,
            screenshotUrl: primaryScreenshotUrl,
            screenshotKey: parsed.screenshotKey || null,
            screenshotUrls: normalizedScreenshots,
            paymentDate: new Date(parsed.paymentDate),
            remarks: parsed.remarks || null,
            recordedById: user.id,
          },
          include: {
            client: { select: { name: true, phone: true, email: true } },
            deal: { select: { id: true, dealNumber: true, title: true } },
            recordedBy: { select: { firstName: true, lastName: true } },
            verifiedBy: { select: { firstName: true, lastName: true } },
          },
        });
      },
    });
    const receiptNumber = payment.receiptNumber;

    // Notify Accounts Department members
    try {
      const accountsEmployees = await db.employee.findMany({
        where: {
          OR: [
            { department: { in: ["Account", "Accounts"] } },
            { role: "Admin" },
          ],
        },
        select: { id: true },
      });

      if (accountsEmployees.length > 0) {
        await db.notification.createMany({
          data: accountsEmployees.map((emp) => ({
            recipientId: emp.id,
            title: `New Payment Receipt ${receiptNumber}`,
            message: `${user.name} logged ₹${parsed.amount.toLocaleString("en-IN")} for ${client.name} (${parsed.bankType} - ${parsed.paymentType}). Verification pending.`,
            type: NotificationType.ACTION_REQUIRED,
            actionUrl: "/crm/payments",
          })),
        });
      }
    } catch (notifErr) {
      console.warn("[Payment Notification Error]:", notifErr);
    }

    // Trigger asynchronous non-blocking Background Vision AI Payment Audit
    if (parsed.screenshotUrls?.length || parsed.screenshotUrl) {
      setTimeout(() => {
        auditPaymentScreenshots(payment.id).catch((err) =>
          console.error("[Background Vision Audit Failed]:", err)
        );
      }, 50);
    }

    revalidatePath("/crm/payments");

    return {
      success: true,
      data: serializePaymentRecord(payment),
    };
  } catch (error: any) {
    console.error("[createPaymentRecordAction Error]:", error);
    return { success: false, error: error.message || "Failed to create payment record." };
  }
}

/**
 * Creates a client on the spot from within the payment modal
 */
export async function createQuickClientAction(
  raw: QuickClientFormData
): Promise<ActionResult<{ id: string; name: string; phone: string; email: string | null }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const parsed = quickClientSchema.parse(raw);

    const existingPhone = await db.client.findUnique({
      where: { phone: parsed.phone },
    });

    if (existingPhone) {
      return {
        success: false,
        error: `Client with phone number ${parsed.phone} already exists (${existingPhone.name}). Please select existing client.`,
      };
    }

    const count = await db.client.count();
    const clientNumber = `CL-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

    const client = await db.client.create({
      data: {
        clientNumber,
        name: parsed.name,
        phone: parsed.phone,
        email: parsed.email || null,
        createdById: user.id,
        assignedEmployeeId: user.id,
      },
    });

    revalidatePath("/crm/payments");
    revalidatePath("/crm/clients");

    return {
      success: true,
      data: {
        id: client.id,
        name: client.name,
        phone: client.phone,
        email: client.email,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to create client." };
  }
}

/**
 * Accounts verification: updates status to VERIFIED, confirms Bank Type (BSPL/BSAPL),
 * credits Deal Received Amount if Remaining Payment, and notifies the BDM.
 */
export async function verifyPaymentRecordAction(
  paymentId: string,
  confirmedBankType: SalaryEntity,
  remarks?: string
): Promise<ActionResult<SerializedPaymentRecord>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const payment = await db.paymentRecord.findUnique({
      where: { id: paymentId },
      include: {
        client: true,
        deal: true,
        recordedBy: true,
      },
    });

    if (!payment) return { success: false, error: "Payment record not found." };

    // Update payment record to VERIFIED
    const updated = await db.paymentRecord.update({
      where: { id: paymentId },
      data: {
        status: PaymentVerificationStatus.VERIFIED,
        bankType: confirmedBankType,
        verifiedById: user.id,
        verifiedAt: new Date(),
        remarks: remarks || payment.remarks,
      },
      include: {
        client: true,
        deal: true,
        recordedBy: true,
        verifiedBy: true,
      },
    });

    // If remaining payment is linked to a Deal, update Deal financial balances
    if (payment.dealId && payment.paymentType === PaymentType.REMAINING_PAYMENT) {
      const deal = await db.deal.findUnique({
        where: { id: payment.dealId },
        include: { services: true },
      });

      if (deal) {
        const newReceived = Number(deal.amountReceived || 0) + Number(payment.amount);
        const total = Number(deal.totalValue || deal.value || 0);
        const newPending = Math.max(0, total - newReceived);

        await db.deal.update({
          where: { id: payment.dealId },
          data: {
            amountReceived: new Prisma.Decimal(newReceived),
            amountPending: new Prisma.Decimal(newPending),
          },
        });
      }
    }

    // Send notification to recording BDM
    if (payment.recordedById) {
      try {
        await db.notification.create({
          data: {
            recipientId: payment.recordedById,
            title: `Payment Receipt Verified (${payment.receiptNumber})`,
            message: `Payment of ₹${Number(payment.amount).toLocaleString("en-IN")} for ${payment.client.name} has been verified under ${confirmedBankType}.`,
            type: NotificationType.SUCCESS,
            actionUrl: "/crm/payments",
          },
        });
      } catch (err) {
        console.warn("[Verification Notification Error]:", err);
      }
    }

    revalidatePath("/crm/payments");
    revalidatePath("/crm/deals");

    return {
      success: true,
      data: serializePaymentRecord(updated),
    };
  } catch (error: any) {
    console.error("[verifyPaymentRecordAction Error]:", error);
    return { success: false, error: error.message || "Failed to verify payment." };
  }
}

/**
 * Accounts rejection: marks record REJECTED and notifies BDM
 */
export async function rejectPaymentRecordAction(
  paymentId: string,
  reason: string
): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const payment = await db.paymentRecord.findUnique({
      where: { id: paymentId },
      include: { client: true },
    });

    if (!payment) return { success: false, error: "Payment record not found." };

    await db.paymentRecord.update({
      where: { id: paymentId },
      data: {
        status: PaymentVerificationStatus.REJECTED,
        remarks: reason ? `[Rejected by Accounts]: ${reason}` : payment.remarks,
      },
    });

    if (payment.recordedById) {
      try {
        await db.notification.create({
          data: {
            recipientId: payment.recordedById,
            title: `Payment Receipt Declined (${payment.receiptNumber})`,
            message: `Payment of ₹${Number(payment.amount).toLocaleString("en-IN")} for ${payment.client.name} was rejected: ${reason || "Unverified credentials/receipt"}.`,
            type: NotificationType.WARNING,
            actionUrl: "/crm/payments",
          },
        });
      } catch (err) {
        console.warn("[Rejection Notification Error]:", err);
      }
    }

    revalidatePath("/crm/payments");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to reject payment record." };
  }
}

/**
 * 1-Click Convert to Deal from First Payment: creates a draft Deal and pre-links it
 */
export async function convertPaymentToDraftDealAction(
  paymentId: string
): Promise<ActionResult<{ dealId: string; dealNumber?: string; alreadyConverted?: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canCreate");
    if (!perm.allowed) return { success: false, error: perm.error };

    const istYear = getCurrentIstYear();

    const conversion = await withUniqueCodeRetry({
      field: "dealNumber",
      maxRetries: 5,
      run: async (attempt) =>
        db.$transaction(async (tx) => {
          const payment = await tx.paymentRecord.findUnique({
            where: { id: paymentId },
            include: {
              client: { include: { company: true } },
              deal: { select: { id: true, dealNumber: true } },
            },
          });

          if (!payment) {
            throw new Error("Payment record not found.");
          }

          // Idempotency: return linked deal cleanly if already converted
          if (payment.dealId) {
            return {
              dealId: payment.dealId,
              dealNumber: payment.deal?.dealNumber || undefined,
              alreadyConverted: true,
            };
          }

          if (payment.status !== PaymentVerificationStatus.VERIFIED) {
            throw new Error(
              "Only Accounts-Verified payment receipts can be converted to a Deal."
            );
          }

          const dealNumber = await generateNextDealNumber(tx, istYear, attempt);
          const amount = Number(payment.amount);
          const subTotal = Math.round((amount / 1.18) * 100) / 100;
          const gstAmount = Math.round((amount - subTotal) * 100) / 100;

          const deal = await tx.deal.create({
            data: {
              dealNumber,
              title: `${payment.client.name} - Engagement Deal`,
              clientId: payment.clientId,
              companyName:
                payment.client.company?.name ||
                payment.client.companyName ||
                payment.client.name,
              companyId: payment.client.companyId || null,
              contactName: payment.client.name,
              contactPhone: payment.client.phone,
              contactEmail: payment.client.email,
              value: new Prisma.Decimal(amount),
              totalValue: new Prisma.Decimal(amount),
              subTotal: new Prisma.Decimal(subTotal),
              gstAmount: new Prisma.Decimal(gstAmount),
              amountReceived: new Prisma.Decimal(amount),
              amountPending: new Prisma.Decimal(0),
              bookingDate: parseIstBusinessDate(payment.paymentDate) || payment.paymentDate,
              assignedEmployeeId:
                payment.recordedById || payment.client.assignedEmployeeId || user.id,
              stage: DealStage.LEAD,
              accountsStatus: "DRAFT",
              paymentScreenshotUrl: payment.screenshotUrl,
              paymentScreenshotKey: payment.screenshotKey,
              paymentScreenshotUrls: normalizePaymentScreenshots(
                payment.screenshotUrls,
                payment.screenshotUrl
              ),
              notes: `Converted from Payment ${payment.receiptNumber} (${payment.bankType}).`,
            },
          });

          await tx.paymentRecord.update({
            where: { id: paymentId },
            data: {
              dealId: deal.id,
              isConvertedToDeal: true,
            },
          });

          return {
            dealId: deal.id,
            dealNumber: deal.dealNumber || dealNumber,
            alreadyConverted: false,
          };
        }),
    });

    revalidatePath("/crm/payments");
    revalidatePath("/crm/deals");

    return {
      success: true,
      data: conversion,
    };
  } catch (error: unknown) {
    console.error("[convertPaymentToDraftDealAction Error]:", error);
    return {
      success: false,
      error: formatPrismaFriendlyError(error, "Failed to convert payment to Deal."),
    };
  }
}

/**
 * SUPER_ADMIN Only: Full edit of any payment record, linked client info, verification status,
 * assigned BDM, and multi-screenshot attachments.
 */
function authorizePaymentModification(
  user: { id: string; role?: unknown; systemRole?: SystemRole; department?: string | null },
  payment: { recordedById: string | null; status: PaymentVerificationStatus }
): { allowed: boolean; isSuperAdmin: boolean; error?: string; statusCode?: number } {
  const isSuperAdmin =
    user.systemRole === SystemRole.SUPER_ADMIN ||
    isSuperAdminUser(user as Parameters<typeof isSuperAdminUser>[0]);

  if (isSuperAdmin) {
    return { allowed: true, isSuperAdmin: true };
  }

  const isOwner = Boolean(payment.recordedById && payment.recordedById === user.id);
  if (!isOwner) {
    return {
      allowed: false,
      isSuperAdmin: false,
      error: "Forbidden: You can only edit or delete your own payment records.",
      statusCode: 403,
    };
  }

  if (payment.status !== PaymentVerificationStatus.UNVERIFIED) {
    return {
      allowed: false,
      isSuperAdmin: false,
      error:
        "Forbidden: Verified or declined payment records can only be modified or deleted by Super Admin.",
      statusCode: 403,
    };
  }

  return { allowed: true, isSuperAdmin: false };
}

/**
 * Updates an existing Payment Record cleanly.
 * Allowed for SUPER_ADMIN on any record, or for the creator/BDM while status is UNVERIFIED (Pending Accounts).
 */
export async function updatePaymentRecordAction(
  paymentId: string,
  raw: SuperAdminEditPaymentData
): Promise<ActionResult<SerializedPaymentRecord> & { statusCode?: number }> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized.", statusCode: 401 };
    }

    const perm = await requirePermission(user, "CRM", "payment_records", "canView");
    if (!perm.allowed) {
      return { success: false, error: perm.error, statusCode: 403 };
    }

    const parsedResult = superAdminEditPaymentSchema.safeParse(raw);
    if (!parsedResult.success) {
      return {
        success: false,
        error: parsedResult.error.issues[0]?.message || "Validation failed.",
        statusCode: 400,
      };
    }

    const parsed = parsedResult.data;

    if (parsed.paymentType === PaymentType.REMAINING_PAYMENT && !parsed.dealId) {
      return {
        success: false,
        error: "Remaining payment must be linked to an existing Client Deal.",
        statusCode: 400,
      };
    }

    const normalizedScreenshots = normalizePaymentScreenshots(
      parsed.screenshotUrls,
      parsed.screenshotUrl
    );
    const primaryScreenshotUrl = normalizedScreenshots[0] || null;

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.paymentRecord.findUnique({
        where: { id: paymentId },
        include: { client: true },
      });
      if (!existing) {
        throw new Error("NOT_FOUND:Payment record not found.");
      }

      const auth = authorizePaymentModification(user, existing);
      if (!auth.allowed) {
        throw new Error(`FORBIDDEN:${auth.error || "Forbidden."}`);
      }

      // Check phone conflict only if phone actually changed
      if (parsed.clientPhone !== existing.client.phone) {
        const conflict = await tx.client.findUnique({
          where: { phone: parsed.clientPhone },
          select: { id: true },
        });
        if (conflict && conflict.id !== existing.clientId) {
          throw new Error(
            `PHONE_CONFLICT:Phone number ${parsed.clientPhone} is already assigned to another client.`
          );
        }
      }

      // Keep linked client info synchronized
      await tx.client.update({
        where: { id: existing.clientId },
        data: {
          name: parsed.clientName,
          phone: parsed.clientPhone,
          email: parsed.clientEmail ? parsed.clientEmail : null,
        },
      });

      // Strictly lock verification status, verifier, and owner BDM fields for non-Super Admin employees
      let nextStatus = existing.status;
      let nextVerifiedById = existing.verifiedById;
      let nextVerifiedAt = existing.verifiedAt;
      let nextRecordedById = existing.recordedById;

      if (auth.isSuperAdmin) {
        nextStatus = parsed.status ?? existing.status;
        if (nextStatus === PaymentVerificationStatus.VERIFIED) {
          if (existing.status !== PaymentVerificationStatus.VERIFIED) {
            nextVerifiedById = existing.verifiedById || user.id;
            nextVerifiedAt = existing.verifiedAt || new Date();
          }
        } else {
          nextVerifiedById = null;
          nextVerifiedAt = null;
        }
        nextRecordedById = parsed.recordedById ? parsed.recordedById : existing.recordedById;
      }

      const nextDealId = parsed.dealId ? parsed.dealId : null;

      const row = await tx.paymentRecord.update({
        where: { id: paymentId },
        data: {
          amount: new Prisma.Decimal(parsed.amount),
          bankType: parsed.bankType,
          paymentType: parsed.paymentType,
          paymentMode: parsed.paymentMode,
          transactionRef: parsed.transactionRef ? parsed.transactionRef : null,
          paymentDate: new Date(parsed.paymentDate),
          status: nextStatus,
          verifiedById: nextVerifiedById,
          verifiedAt: nextVerifiedAt,
          recordedById: nextRecordedById,
          dealId: nextDealId,
          isConvertedToDeal: Boolean(nextDealId) || existing.isConvertedToDeal,
          screenshotUrls: normalizedScreenshots,
          screenshotUrl: primaryScreenshotUrl,
          screenshotKey: primaryScreenshotUrl ? parsed.screenshotKey || existing.screenshotKey : null,
          remarks: parsed.remarks ? parsed.remarks : null,
        },
        include: {
          client: { select: { name: true, phone: true, email: true } },
          deal: { select: { id: true, dealNumber: true, title: true } },
          recordedBy: { select: { firstName: true, lastName: true } },
          verifiedBy: { select: { firstName: true, lastName: true } },
        },
      });

      return row;
    });

    revalidatePath("/crm/payments");
    revalidatePath("/crm/deals");
    revalidatePath("/crm/clients");

    return {
      success: true,
      data: serializePaymentRecord(updated),
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Failed to update payment record.";
    if (msg.startsWith("NOT_FOUND:")) {
      return { success: false, error: msg.slice("NOT_FOUND:".length), statusCode: 404 };
    }
    if (msg.startsWith("FORBIDDEN:")) {
      return { success: false, error: msg.slice("FORBIDDEN:".length), statusCode: 403 };
    }
    if (msg.startsWith("PHONE_CONFLICT:")) {
      return { success: false, error: msg.slice("PHONE_CONFLICT:".length), statusCode: 400 };
    }
    console.error("[updatePaymentRecordAction Error]:", error);
    return {
      success: false,
      error: formatPrismaFriendlyError(error, "Failed to update payment record."),
      statusCode: 400,
    };
  }
}

/**
 * Deletes payment record.
 * Allowed for SUPER_ADMIN on any record, or for the creator/BDM while status is UNVERIFIED (Pending Accounts).
 */
export async function deletePaymentRecordAction(
  id: string
): Promise<ActionResult & { statusCode?: number }> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized.", statusCode: 401 };

    const perm = await requirePermission(user, "CRM", "payment_records", "canView");
    if (!perm.allowed) return { success: false, error: perm.error, statusCode: 403 };

    const payment = await db.paymentRecord.findUnique({
      where: { id },
      select: { id: true, status: true, recordedById: true },
    });
    if (!payment) {
      return { success: false, error: "Payment record not found.", statusCode: 404 };
    }

    const auth = authorizePaymentModification(user, payment);
    if (!auth.allowed) {
      return {
        success: false,
        error: auth.error || "Forbidden.",
        statusCode: auth.statusCode || 403,
      };
    }

    await db.paymentRecord.delete({ where: { id } });
    revalidatePath("/crm/payments");
    return { success: true };
  } catch (error: unknown) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to delete payment record.",
      statusCode: 500,
    };
  }
}

/**
 * Bulk upload historical payment records
 */
export async function bulkUploadPaymentsAction(
  rows: any[]
): Promise<ActionResult<{ insertedCount: number }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "payment_records", "canImport");
    if (!perm.allowed) return { success: false, error: perm.error };

    const istYear = getCurrentIstYear();
    let inserted = 0;

    for (const r of rows) {
      if (!r.clientId || !r.amount) continue;

      await withUniqueCodeRetry({
        field: "receiptNumber",
        maxRetries: 5,
        run: async (attempt) => {
          const receiptNumber = await generateNextReceiptNumber(db, istYear, attempt);
          return db.paymentRecord.create({
            data: {
              receiptNumber,
              clientId: r.clientId,
              amount: new Prisma.Decimal(Number(r.amount) || 1000),
              bankType: r.bankType === "BSAPL" ? SalaryEntity.BSAPL : SalaryEntity.BSPL,
              paymentType:
                r.paymentType === "REMAINING_PAYMENT"
                  ? PaymentType.REMAINING_PAYMENT
                  : PaymentType.FIRST_PAYMENT,
              status: PaymentVerificationStatus.UNVERIFIED,
              paymentMode: r.paymentMode || "BANK_TRANSFER",
              transactionRef: r.transactionRef || null,
              screenshotUrl: r.screenshotUrl || null,
              paymentDate: r.paymentDate ? new Date(r.paymentDate) : new Date(),
              remarks: r.remarks || null,
              recordedById: user.id,
            },
          });
        },
      });
      inserted++;
    }

    revalidatePath("/crm/payments");
    return { success: true, data: { insertedCount: inserted } };
  } catch (error: unknown) {
    return {
      success: false,
      error: formatPrismaFriendlyError(error, "Bulk upload failed."),
    };
  }
}

/**
 * Fetches clients and existing deals for payment creation lookups
 */
export async function getPaymentMasterDataAction(): Promise<
  ActionResult<PaymentMasterData>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);

    const clientWhere: Prisma.ClientWhereInput = {};
    if (!scope.canViewAll && scope.allowedUserIds) {
      clientWhere.OR = [
        { createdById: { in: scope.allowedUserIds } },
        { assignedEmployeeId: { in: scope.allowedUserIds } },
      ];
    }

    const [clients, deals, employees] = await Promise.all([
      db.client.findMany({
        where: clientWhere,
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          companyName: true,
        },
        orderBy: { name: "asc" },
        take: 150,
      }),
      db.deal.findMany({
        select: {
          id: true,
          dealNumber: true,
          title: true,
          clientId: true,
          contactName: true,
          totalValue: true,
          value: true,
          amountReceived: true,
          amountPending: true,
        },
        orderBy: { createdAt: "desc" },
        take: 150,
      }),
      db.employee.findMany({
        where: { status: "ACTIVE" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          department: true,
          employeeId: true,
        },
        orderBy: { firstName: "asc" },
      }),
    ]);

    return {
      success: true,
      data: {
        clients: clients.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          email: c.email,
          companyName: c.companyName,
        })),
        deals: deals.map((d) => ({
          id: d.id,
          dealNumber: d.dealNumber,
          title: d.title,
          clientId: d.clientId,
          clientName: d.contactName,
          totalValue: Number(d.totalValue || d.value || 0),
          amountReceived: Number(d.amountReceived || 0),
          amountPending: Number(d.amountPending || 0),
        })),
        employees: employees.map((e) => ({
          id: e.id,
          name: `${e.firstName} ${e.lastName}`.trim(),
          department: e.department,
          employeeId: e.employeeId,
        })),
      },
    };
  } catch (error: any) {
    console.error("[getPaymentMasterDataAction Error]:", error);
    return { success: false, error: error.message || "Failed to load payment master data." };
  }
}
