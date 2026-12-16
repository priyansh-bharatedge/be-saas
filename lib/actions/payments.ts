"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getCrmUserScope, canUserModifyRecord } from "@/lib/auth/crm-scope";
import {
  checkPermission,
  isSuperAdminUser,
  requireDashboardAccess,
  requirePermission,
} from "@/lib/auth/rbac";
import { parseIstBusinessDate } from "@/lib/crm/date-utils";
import { normalizePhoneLast10 } from "@/lib/crm/phone-utils";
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
  PaymentDealOption,
  UnconvertedFirstPaymentOption,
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
  computeNextSequentialCode,
  getCurrentIstYear,
  withUniqueCodeRetry,
} from "@/lib/crm/deal-number";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  count?: number;
}

/**
 * Strictly restricts inline Bank Entity switching (BSPL <-> BSAPL) to
 * Accounts department (DEPT-ACCOUNTS / "Account" / "Accounts") and SUPER_ADMIN.
 */
function isStrictAccountsOrSuperAdmin(
  user:
    | {
        role?: unknown;
        systemRole?: SystemRole;
        department?: string | null;
      }
    | null
    | undefined
): boolean {
  if (!user) return false;
  if (
    user.systemRole === SystemRole.SUPER_ADMIN ||
    isSuperAdminUser(user as Parameters<typeof isSuperAdminUser>[0])
  ) {
    return true;
  }
  const dept = (user.department || "").trim().toLowerCase();
  return (
    dept === "account" ||
    dept === "accounts" ||
    dept === "dept-accounts" ||
    dept.includes("account")
  );
}

function serializePaymentRecord(r: {
  id: string;
  receiptNumber: string;
  clientId: string;
  client: {
    name: string;
    phone: string;
    email: string | null;
    companyName?: string | null;
    panNumber?: string | null;
    gstNumber?: string | null;
    company?: { name?: string | null; panNumber?: string | null; gstNumber?: string | null } | null;
    assignedEmployee?: { branch?: string | null } | null;
  };
  dealId: string | null;
  deal?: {
    dealNumber: string | null;
    title: string;
    companyName?: string | null;
    panNumber?: string | null;
    gstNumber?: string | null;
    gstRate?: number | null;
    assignedEmployee?: { branch?: string | null } | null;
    partnerBdm?: { firstName: string; lastName: string; branch?: string | null } | null;
  } | null;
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
  recordedBy?: { firstName: string; lastName: string; branch?: string | null } | null;
  createdAt: Date;
  updatedAt: Date;
}): SerializedPaymentRecord {
  const screenshots = normalizePaymentScreenshots(r.screenshotUrls, r.screenshotUrl);
  const amt = Number(r.amount);
  const gstRate = r.deal?.gstRate ?? 18;
  const baseAmount = Number((amt / (1 + gstRate / 100)).toFixed(2));
  const gstAmount = Number((amt - baseAmount).toFixed(2));
  return {
    id: r.id,
    receiptNumber: r.receiptNumber,
    clientId: r.clientId,
    clientName: r.client.name,
    clientPhone: r.client.phone,
    clientEmail: r.client.email,
    companyName: r.deal?.companyName || r.client.companyName || r.client.company?.name || null,
    panNumber: r.deal?.panNumber || r.client.panNumber || r.client.company?.panNumber || null,
    gstNumber: r.deal?.gstNumber || r.client.gstNumber || r.client.company?.gstNumber || null,
    dealId: r.dealId,
    dealNumber: r.deal?.dealNumber || null,
    dealTitle: r.deal?.title || null,
    amount: amt,
    baseAmount,
    gstAmount,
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
    partnerBdmName: r.deal?.partnerBdm
      ? `${r.deal.partnerBdm.firstName} ${r.deal.partnerBdm.lastName}`.trim()
      : null,
    branch:
      r.recordedBy?.branch ||
      r.deal?.assignedEmployee?.branch ||
      r.client.assignedEmployee?.branch ||
      null,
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
    canSwitchBankEntity: boolean;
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
    const canSwitchBankEntity = isStrictAccountsOrSuperAdmin(user);
    const isAccountsUser =
      canSwitchBankEntity ||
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
            companyName: true,
            panNumber: true,
            gstNumber: true,
            company: {
              select: {
                name: true,
                panNumber: true,
                gstNumber: true,
              },
            },
            assignedEmployee: {
              select: { branch: true },
            },
          },
        },
        deal: {
          select: {
            id: true,
            dealNumber: true,
            title: true,
            companyName: true,
            panNumber: true,
            gstNumber: true,
            gstRate: true,
            assignedEmployee: {
              select: { branch: true },
            },
            partnerBdm: {
              select: { firstName: true, lastName: true, branch: true },
            },
          },
        },
        recordedBy: {
          select: {
            firstName: true,
            lastName: true,
            branch: true,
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
        canSwitchBankEntity,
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

    const parsedResult = paymentRecordSchema.safeParse(raw);
    if (!parsedResult.success) {
      return {
        success: false,
        error: parsedResult.error.issues[0]?.message || "Invalid payment data.",
      };
    }
    const parsed = parsedResult.data;
    const cleanDealId = parsed.dealId?.trim() || "";

    // Remaining payment must be linked to an existing deal
    if (parsed.paymentType === PaymentType.REMAINING_PAYMENT && !cleanDealId) {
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
      run: async (attempt) =>
        db.$transaction(async (tx) => {
          if (cleanDealId) {
            const targetDeal = await tx.deal.findUnique({
              where: { id: cleanDealId },
              select: { id: true, clientId: true },
            });
            if (!targetDeal) {
              throw new Error("DEAL_NOT_FOUND:Selected Client Deal not found in database.");
            }
            // Automatically backfill deal.clientId when matched via phone/email/company
            if (!targetDeal.clientId) {
              await tx.deal.update({
                where: { id: targetDeal.id },
                data: { clientId: client.id },
              });
            }
          }

          const receiptNumber = await generateNextReceiptNumber(tx, istYear, attempt);
          return tx.paymentRecord.create({
            data: {
              receiptNumber,
              clientId: parsed.clientId,
              dealId: cleanDealId || null,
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
        }),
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
    if (cleanDealId) {
      revalidatePath("/crm/deals");
      revalidatePath("/crm/clients");
    }

    return {
      success: true,
      data: serializePaymentRecord(payment),
    };
  } catch (error: any) {
    const msg = error instanceof Error ? error.message : "Failed to create payment record.";
    if (msg.startsWith("DEAL_NOT_FOUND:")) {
      return { success: false, error: msg.slice("DEAL_NOT_FOUND:".length) };
    }
    console.error("[createPaymentRecordAction Error]:", error);
    return {
      success: false,
      error: formatPrismaFriendlyError(error, "Failed to create payment record."),
    };
  }
}

/**
 * Creates a client on the spot from within the payment modal
 */
export async function createQuickClientAction(
  raw: QuickClientFormData
): Promise<
  ActionResult<{
    id: string;
    name: string;
    phone: string;
    email: string | null;
    companyId: string | null;
    companyName: string | null;
    alreadyExisted?: boolean;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const parsed = quickClientSchema.parse(raw);
    const last10 = normalizePhoneLast10(parsed.phone);

    const existingPhone =
      (await db.client.findUnique({
        where: { phone: parsed.phone },
        select: { id: true, name: true, phone: true, email: true, companyId: true, companyName: true },
      })) ||
      (last10.length === 10
        ? await db.client.findFirst({
            where: { phone: { endsWith: last10 } },
            select: { id: true, name: true, phone: true, email: true, companyId: true, companyName: true },
          })
        : null);

    if (existingPhone) {
      return {
        success: true,
        data: {
          id: existingPhone.id,
          name: existingPhone.name,
          phone: existingPhone.phone,
          email: existingPhone.email,
          companyId: existingPhone.companyId,
          companyName: existingPhone.companyName,
          alreadyExisted: true,
        },
      };
    }

    const istYear = getCurrentIstYear();
    const prefix = `CL-${istYear}-`;
    const existingNumbers = await db.client.findMany({
      where: { clientNumber: { startsWith: prefix } },
      select: { clientNumber: true },
    });
    const clientNumber = computeNextSequentialCode(
      existingNumbers.map((c) => c.clientNumber),
      prefix,
      4
    );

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
        companyId: client.companyId,
        companyName: client.companyName,
        alreadyExisted: false,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to create client." };
  }
}

/**
 * Shared transaction helper to auto-create and link a Draft Deal from a First Payment record.
 */
async function createDraftDealForPaymentTx(
  tx: Prisma.TransactionClient,
  payment: {
    id: string;
    receiptNumber: string;
    clientId: string;
    amount: Prisma.Decimal | number;
    bankType: SalaryEntity;
    paymentDate: Date;
    recordedById: string | null;
    screenshotUrl: string | null;
    screenshotKey: string | null;
    screenshotUrls: string[];
    client: {
      name: string;
      phone: string;
      email: string | null;
      companyId: string | null;
      companyName: string | null;
      assignedEmployeeId: string | null;
      company?: { name: string } | null;
    };
  },
  fallbackUserId: string,
  istYear: number,
  attempt: number
) {
  const dealNumber = await generateNextDealNumber(tx, istYear, attempt);
  const amount = Number(payment.amount);
  const subTotal = Math.round((amount / 1.18) * 100) / 100;
  const gstAmount = Math.round((amount - subTotal) * 100) / 100;
  const companyName =
    payment.client.company?.name ||
    payment.client.companyName ||
    payment.client.name;

  const deal = await tx.deal.create({
    data: {
      dealNumber,
      title: `${payment.client.name} - Engagement Deal`,
      clientId: payment.clientId,
      companyName,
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
      bankEntity: payment.bankType,
      assignedEmployeeId:
        payment.recordedById || payment.client.assignedEmployeeId || fallbackUserId,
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
    where: { id: payment.id },
    data: {
      dealId: deal.id,
      isConvertedToDeal: true,
    },
  });

  return {
    dealId: deal.id,
    dealNumber: deal.dealNumber || dealNumber,
    title: deal.title,
    companyId: deal.companyId,
    companyName: deal.companyName,
    totalValue: amount,
    amountReceived: amount,
    amountPending: 0,
  };
}

/**
 * Accounts verification: updates status to VERIFIED, confirms Bank Type (BSPL/BSAPL),
 * credits Deal Received Amount if Remaining Payment, auto-creates/links a Draft Deal
 * for unlinked First Payments, and notifies the BDM.
 */
export async function verifyPaymentRecordAction(
  paymentId: string,
  confirmedBankType: SalaryEntity,
  remarks?: string
): Promise<ActionResult<SerializedPaymentRecord>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const istYear = getCurrentIstYear();

    const result = await withUniqueCodeRetry({
      field: "dealNumber",
      maxRetries: 5,
      run: async (attempt) =>
        db.$transaction(async (tx) => {
          const payment = await tx.paymentRecord.findUnique({
            where: { id: paymentId },
            include: {
              client: { include: { company: true } },
              deal: true,
              recordedBy: true,
            },
          });

          if (!payment) {
            throw new Error("NOT_FOUND:Payment record not found.");
          }

          await tx.paymentRecord.update({
            where: { id: paymentId },
            data: {
              status: PaymentVerificationStatus.VERIFIED,
              bankType: confirmedBankType,
              verifiedById: user.id,
              verifiedAt: new Date(),
              remarks: remarks || payment.remarks,
            },
          });

          // If First Payment has no linked deal yet, auto-create and link a Draft Deal
          if (!payment.dealId && payment.paymentType === PaymentType.FIRST_PAYMENT) {
            await createDraftDealForPaymentTx(
              tx,
              { ...payment, bankType: confirmedBankType },
              user.id,
              istYear,
              attempt
            );
          } else if (
            payment.dealId &&
            payment.paymentType === PaymentType.REMAINING_PAYMENT
          ) {
            // Credit remaining payment amount onto linked Deal and backfill clientId if null
            const deal = await tx.deal.findUnique({
              where: { id: payment.dealId },
              select: {
                id: true,
                clientId: true,
                amountReceived: true,
                totalValue: true,
                value: true,
              },
            });

            if (deal) {
              const newReceived = Number(deal.amountReceived || 0) + Number(payment.amount);
              const total = Number(deal.totalValue || deal.value || 0);
              const newPending = Math.max(0, total - newReceived);

              await tx.deal.update({
                where: { id: payment.dealId },
                data: {
                  amountReceived: new Prisma.Decimal(newReceived),
                  amountPending: new Prisma.Decimal(newPending),
                  ...(deal.clientId ? {} : { clientId: payment.clientId }),
                },
              });
            }
          }

          const refreshed = await tx.paymentRecord.findUnique({
            where: { id: paymentId },
            include: {
              client: { select: { name: true, phone: true, email: true } },
              deal: { select: { id: true, dealNumber: true, title: true } },
              recordedBy: { select: { firstName: true, lastName: true } },
              verifiedBy: { select: { firstName: true, lastName: true } },
            },
          });

          return { payment, refreshed: refreshed! };
        }),
    });

    const { payment, refreshed } = result;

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
      data: serializePaymentRecord(refreshed),
    };
  } catch (error: any) {
    const msg = error instanceof Error ? error.message : "Failed to verify payment.";
    if (msg.startsWith("NOT_FOUND:")) {
      return { success: false, error: msg.slice("NOT_FOUND:".length) };
    }
    console.error("[verifyPaymentRecordAction Error]:", error);
    return { success: false, error: msg };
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
): Promise<
  ActionResult<{
    dealId: string;
    dealNumber?: string;
    alreadyConverted?: boolean;
    deal?: PaymentDealOption;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canCreate");
    const payPerm = await checkPermission(user, "CRM", "payment_records", "canCreate");
    if (!perm.allowed && !payPerm.allowed) {
      return { success: false, error: perm.error };
    }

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
              deal: {
                select: {
                  id: true,
                  dealNumber: true,
                  title: true,
                  clientId: true,
                  companyId: true,
                  companyName: true,
                  contactPhone: true,
                  contactEmail: true,
                  contactName: true,
                  totalValue: true,
                  value: true,
                  amountReceived: true,
                  amountPending: true,
                  stage: true,
                  accountsStatus: true,
                },
              },
            },
          });

          if (!payment) {
            throw new Error("Payment record not found.");
          }

          // Idempotency: return linked deal cleanly if already converted
          if (payment.dealId && payment.deal) {
            return {
              dealId: payment.dealId,
              dealNumber: payment.deal.dealNumber || undefined,
              alreadyConverted: true,
              deal: {
                id: payment.deal.id,
                dealNumber: payment.deal.dealNumber,
                title: payment.deal.title,
                clientId: payment.deal.clientId,
                companyId: payment.deal.companyId,
                companyName: payment.deal.companyName,
                contactPhone: payment.deal.contactPhone,
                contactEmail: payment.deal.contactEmail,
                clientName: payment.deal.contactName,
                totalValue: Number(payment.deal.totalValue || payment.deal.value || 0),
                amountReceived: Number(payment.deal.amountReceived || 0),
                amountPending: Number(payment.deal.amountPending || 0),
                stage: payment.deal.stage,
                accountsStatus: payment.deal.accountsStatus,
              },
            };
          }

          if (payment.status !== PaymentVerificationStatus.VERIFIED) {
            throw new Error(
              "Only Accounts-Verified payment receipts can be converted to a Deal."
            );
          }

          const created = await createDraftDealForPaymentTx(
            tx,
            payment,
            user.id,
            istYear,
            attempt
          );

          return {
            dealId: created.dealId,
            dealNumber: created.dealNumber,
            alreadyConverted: false,
            deal: {
              id: created.dealId,
              dealNumber: created.dealNumber,
              title: created.title,
              clientId: payment.clientId,
              companyId: created.companyId,
              companyName: created.companyName,
              contactPhone: payment.client.phone,
              contactEmail: payment.client.email,
              clientName: payment.client.name,
              totalValue: created.totalValue,
              amountReceived: created.amountReceived,
              amountPending: created.amountPending,
              stage: DealStage.LEAD,
              accountsStatus: "DRAFT",
            },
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
 * Role-restricted inline update for Payment Bank Entity (BSPL <-> BSAPL).
 * Allowed strictly for DEPT-ACCOUNTS and SUPER_ADMIN; returns 403 Forbidden otherwise.
 */
export async function updatePaymentBankEntityAction(
  paymentId: string,
  rawBankEntity: unknown
): Promise<ActionResult<SerializedPaymentRecord> & { statusCode?: number }> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: "Unauthorized.", statusCode: 401 };
    }

    if (!isStrictAccountsOrSuperAdmin(user)) {
      return {
        success: false,
        error: "Forbidden: Only Accounts Department (DEPT-ACCOUNTS) or Super Admin can modify Bank Entity.",
        statusCode: 403,
      };
    }

    const normalized = String(rawBankEntity || "").trim().toUpperCase();
    if (normalized !== SalaryEntity.BSPL && normalized !== SalaryEntity.BSAPL) {
      return {
        success: false,
        error: "Invalid Bank Entity. Must be BSPL or BSAPL.",
        statusCode: 400,
      };
    }
    const nextBankType = normalized as SalaryEntity;

    const updated = await db.$transaction(async (tx) => {
      const existing = await tx.paymentRecord.findUnique({
        where: { id: paymentId },
        select: { id: true, dealId: true, bankType: true },
      });

      if (!existing) {
        throw new Error("NOT_FOUND:Payment record not found.");
      }

      const row = await tx.paymentRecord.update({
        where: { id: paymentId },
        data: { bankType: nextBankType },
        include: {
          client: { select: { name: true, phone: true, email: true } },
          deal: { select: { id: true, dealNumber: true, title: true } },
          recordedBy: { select: { firstName: true, lastName: true } },
          verifiedBy: { select: { firstName: true, lastName: true } },
        },
      });

      if (existing.dealId) {
        await tx.deal.update({
          where: { id: existing.dealId },
          data: { bankEntity: nextBankType },
        });
      }

      return row;
    });

    revalidatePath("/crm/payments");
    revalidatePath("/crm/deals");
    revalidatePath("/crm/dashboard");
    revalidatePath("/admin");

    return {
      success: true,
      data: serializePaymentRecord(updated),
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Failed to update Bank Entity.";
    if (msg.startsWith("NOT_FOUND:")) {
      return { success: false, error: msg.slice("NOT_FOUND:".length), statusCode: 404 };
    }
    console.error("[updatePaymentBankEntityAction Error]:", error);
    return { success: false, error: msg, statusCode: 400 };
  }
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

      if (
        parsed.bankType !== existing.bankType &&
        !isStrictAccountsOrSuperAdmin(user)
      ) {
        throw new Error(
          "FORBIDDEN:Only Accounts Department (DEPT-ACCOUNTS) or Super Admin can modify Bank Entity."
        );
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

      const nextDealId = parsed.dealId?.trim() || null;

      if (nextDealId) {
        const targetDeal = await tx.deal.findUnique({
          where: { id: nextDealId },
          select: { id: true, clientId: true },
        });
        if (!targetDeal) {
          throw new Error("NOT_FOUND:Selected Client Deal not found.");
        }
        // Automatically backfill deal.clientId when matched via phone/email/company
        if (!targetDeal.clientId) {
          await tx.deal.update({
            where: { id: targetDeal.id },
            data: { clientId: existing.clientId },
          });
        }
      }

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

      if (nextDealId && (parsed.bankType !== existing.bankType || isStrictAccountsOrSuperAdmin(user))) {
        await tx.deal.update({
          where: { id: nextDealId },
          data: { bankEntity: parsed.bankType },
        });
      }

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
    if (!isSuperAdminUser(user as Parameters<typeof isSuperAdminUser>[0])) {
      return {
        success: false,
        error: "Forbidden: Only Super Admin can delete payment records.",
        statusCode: 403,
      };
    }

    const payment = await db.paymentRecord.findUnique({
      where: { id },
      select: { id: true, dealId: true },
    });
    if (!payment) {
      return { success: false, error: "Payment record not found.", statusCode: 404 };
    }

    await db.$transaction(async (tx) => {
      await tx.paymentRecord.delete({ where: { id } });

      if (payment.dealId) {
        const [deal, verifiedPayments] = await Promise.all([
          tx.deal.findUnique({
            where: { id: payment.dealId },
            select: { id: true, totalValue: true, value: true },
          }),
          tx.paymentRecord.findMany({
            where: { dealId: payment.dealId, status: "VERIFIED" },
            select: { amount: true },
          }),
        ]);

        if (deal) {
          const totalReceived = verifiedPayments.reduce(
            (sum, p) => sum + Number(p.amount || 0),
            0
          );
          const totalVal = Number(deal.totalValue ?? deal.value ?? 0);
          const pending = Math.max(0, Math.round((totalVal - totalReceived) * 100) / 100);
          await tx.deal.update({
            where: { id: deal.id },
            data: {
              amountReceived: totalReceived,
              amountPending: pending,
            },
          });
        }
      }
    });

    revalidatePath("/crm/payments");
    revalidatePath("/crm/deals");
    revalidatePath("/admin");
    revalidatePath("/crm/dashboard");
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
          companyId: true,
          companyName: true,
          company: { select: { name: true } },
        },
        orderBy: { name: "asc" },
        take: 2000,
      }),
      db.deal.findMany({
        select: {
          id: true,
          dealNumber: true,
          title: true,
          clientId: true,
          companyId: true,
          companyName: true,
          contactName: true,
          contactPhone: true,
          contactEmail: true,
          totalValue: true,
          value: true,
          amountReceived: true,
          amountPending: true,
          stage: true,
          accountsStatus: true,
        },
        orderBy: { createdAt: "desc" },
        take: 2000,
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
          companyId: c.companyId,
          companyName: c.company?.name || c.companyName || null,
        })),
        deals: deals.map((d) => ({
          id: d.id,
          dealNumber: d.dealNumber,
          title: d.title,
          clientId: d.clientId,
          companyId: d.companyId,
          companyName: d.companyName,
          contactPhone: d.contactPhone,
          contactEmail: d.contactEmail,
          clientName: d.contactName,
          totalValue: Number(d.totalValue || d.value || 0),
          amountReceived: Number(d.amountReceived || 0),
          amountPending: Number(d.amountPending || 0),
          stage: d.stage,
          accountsStatus: d.accountsStatus,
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

/**
 * Queries PostgreSQL for all Deals belonging to a selected client across ALL 5 OR criteria:
 * 1. deal.clientId === client.id
 * 2. deal.companyId === client.companyId
 * 3. Normalized last-10-digits of deal.contactPhone matching client.phone
 * 4. Case-insensitive deal.contactEmail matching client.email
 * 5. Case-insensitive deal.companyName matching client.companyName
 * Also returns unconverted First Payment receipts for that client.
 */
export async function findDealsForClientAction(params: {
  clientId?: string;
  companyId?: string | null;
  phone?: string | null;
  email?: string | null;
  companyName?: string | null;
}): Promise<
  ActionResult<{
    deals: PaymentDealOption[];
    unconvertedFirstPayments: UnconvertedFirstPaymentOption[];
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const [dealsView, payView, payCreate, payEdit] = await Promise.all([
      checkPermission(user, "CRM", "deals", "canView"),
      checkPermission(user, "CRM", "payment_records", "canView"),
      checkPermission(user, "CRM", "payment_records", "canCreate"),
      checkPermission(user, "CRM", "payment_records", "canEdit"),
    ]);

    if (!dealsView.allowed && !payView.allowed && !payCreate.allowed && !payEdit.allowed) {
      return { success: false, error: "Forbidden." };
    }

    const clientId = params.clientId?.trim() || "";
    const clientRecord = clientId
      ? await db.client.findUnique({
          where: { id: clientId },
          select: {
            id: true,
            phone: true,
            email: true,
            companyId: true,
            companyName: true,
            company: { select: { name: true } },
          },
        })
      : null;

    const effectiveClientId = clientRecord?.id || clientId;
    const effectiveCompanyId = clientRecord?.companyId || params.companyId?.trim() || "";
    const effectivePhone = clientRecord?.phone || params.phone?.trim() || "";
    const effectiveEmail = clientRecord?.email?.trim() || params.email?.trim() || "";
    const effectiveCompanyName =
      clientRecord?.company?.name?.trim() ||
      clientRecord?.companyName?.trim() ||
      params.companyName?.trim() ||
      "";

    const phoneLast10 = normalizePhoneLast10(effectivePhone);
    let phoneMatchedIds: string[] = [];
    if (phoneLast10.length >= 8) {
      const rawMatches = await db.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM "Deal"
        WHERE RIGHT(REGEXP_REPLACE(COALESCE("contactPhone", ''), '[^0-9]', '', 'g'), 10) = ${phoneLast10}
      `;
      phoneMatchedIds = rawMatches.map((r) => r.id);
    }

    const orConditions: Prisma.DealWhereInput[] = [];
    if (effectiveClientId) {
      orConditions.push({ clientId: effectiveClientId });
    }
    if (effectiveCompanyId) {
      orConditions.push({ companyId: effectiveCompanyId });
    }
    if (phoneMatchedIds.length > 0) {
      orConditions.push({ id: { in: phoneMatchedIds } });
    }
    if (effectiveEmail) {
      orConditions.push({
        contactEmail: { equals: effectiveEmail, mode: "insensitive" },
      });
    }
    if (effectiveCompanyName) {
      orConditions.push({
        companyName: { equals: effectiveCompanyName, mode: "insensitive" },
      });
    }

    if (orConditions.length === 0) {
      return {
        success: true,
        data: { deals: [], unconvertedFirstPayments: [] },
      };
    }

    const [matchedDeals, firstPayments] = await Promise.all([
      db.deal.findMany({
        where: { OR: orConditions },
        select: {
          id: true,
          dealNumber: true,
          title: true,
          clientId: true,
          companyId: true,
          companyName: true,
          contactName: true,
          contactPhone: true,
          contactEmail: true,
          totalValue: true,
          value: true,
          amountReceived: true,
          amountPending: true,
          stage: true,
          accountsStatus: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      effectiveClientId
        ? db.paymentRecord.findMany({
            where: {
              clientId: effectiveClientId,
              paymentType: PaymentType.FIRST_PAYMENT,
              dealId: null,
              status: { not: PaymentVerificationStatus.REJECTED },
            },
            select: {
              id: true,
              receiptNumber: true,
              amount: true,
              bankType: true,
              paymentDate: true,
              status: true,
            },
            orderBy: { createdAt: "desc" },
            take: 10,
          })
        : Promise.resolve([]),
    ]);

    return {
      success: true,
      data: {
        deals: matchedDeals.map((d) => ({
          id: d.id,
          dealNumber: d.dealNumber,
          title: d.title,
          clientId: d.clientId,
          companyId: d.companyId,
          companyName: d.companyName,
          contactPhone: d.contactPhone,
          contactEmail: d.contactEmail,
          clientName: d.contactName,
          totalValue: Number(d.totalValue || d.value || 0),
          amountReceived: Number(d.amountReceived || 0),
          amountPending: Number(d.amountPending || 0),
          stage: d.stage,
          accountsStatus: d.accountsStatus,
        })),
        unconvertedFirstPayments: firstPayments.map((p) => ({
          id: p.id,
          receiptNumber: p.receiptNumber,
          amount: Number(p.amount),
          bankType: p.bankType,
          paymentDate: p.paymentDate.toISOString().split("T")[0],
          status: p.status,
        })),
      },
    };
  } catch (error: unknown) {
    console.error("[findDealsForClientAction Error]:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to lookup deals for selected client.",
    };
  }
}

/**
 * Creates a Draft Deal on the spot for a selected client from /crm/payments
 * when logging a Remaining Payment and no existing Deal exists yet.
 */
export async function createQuickDealForClientAction(input: {
  clientId: string;
  title: string;
  companyName?: string;
  totalValue: number;
  bookingDate?: string;
  bankEntity?: SalaryEntity;
  serviceName?: string;
}): Promise<ActionResult<PaymentDealOption>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const [dealsCreate, payCreate] = await Promise.all([
      checkPermission(user, "CRM", "deals", "canCreate"),
      checkPermission(user, "CRM", "payment_records", "canCreate"),
    ]);
    if (!dealsCreate.allowed && !payCreate.allowed) {
      return { success: false, error: "Forbidden: Permission denied to create deal." };
    }

    const totalValue = Number(input.totalValue);
    if (!Number.isFinite(totalValue) || totalValue <= 0) {
      return { success: false, error: "Total Deal Value (₹) must be greater than 0." };
    }

    const client = await db.client.findUnique({
      where: { id: input.clientId },
      include: { company: true },
    });
    if (!client) {
      return { success: false, error: "Selected client not found." };
    }

    const companyName =
      input.companyName?.trim() ||
      client.company?.name ||
      client.companyName ||
      client.name;
    const title = input.title?.trim() || `${companyName} - Engagement Deal`;
    const subTotal = Math.round((totalValue / 1.18) * 100) / 100;
    const gstAmount = Math.round((totalValue - subTotal) * 100) / 100;
    const bookingDate =
      parseIstBusinessDate(input.bookingDate) || parseIstBusinessDate(new Date())!;
    const istYear = getCurrentIstYear();

    const createdDeal = await withUniqueCodeRetry({
      field: "dealNumber",
      maxRetries: 5,
      run: async (attempt) =>
        db.$transaction(async (tx) => {
          const dealNumber = await generateNextDealNumber(tx, istYear, attempt);

          let companyId = client.companyId || null;
          if (!companyId && companyName) {
            const existingCompany = await tx.company.findFirst({
              where: { name: { equals: companyName, mode: "insensitive" } },
              select: { id: true },
            });
            if (existingCompany) {
              companyId = existingCompany.id;
            } else {
              const newComp = await tx.company.create({
                data: {
                  name: companyName,
                  companyType: "Private Limited Company",
                  createdById: user.id,
                },
              });
              companyId = newComp.id;
            }
            await tx.client.update({
              where: { id: client.id },
              data: { companyId, companyName },
            });
          }

          return tx.deal.create({
            data: {
              dealNumber,
              title,
              clientId: client.id,
              companyId,
              companyName,
              contactName: client.name,
              contactPhone: client.phone,
              contactEmail: client.email,
              value: new Prisma.Decimal(totalValue),
              totalValue: new Prisma.Decimal(totalValue),
              subTotal: new Prisma.Decimal(subTotal),
              gstAmount: new Prisma.Decimal(gstAmount),
              amountReceived: new Prisma.Decimal(0),
              amountPending: new Prisma.Decimal(totalValue),
              bookingDate,
              bankEntity: input.bankEntity || SalaryEntity.BSPL,
              assignedEmployeeId: client.assignedEmployeeId || user.id,
              stage: DealStage.LEAD,
              accountsStatus: "DRAFT",
              notes: "Created on the spot from Payment Records module.",
              services: input.serviceName?.trim()
                ? {
                    create: [
                      {
                        serviceName: input.serviceName.trim(),
                        unitPrice: new Prisma.Decimal(totalValue),
                        totalPrice: new Prisma.Decimal(totalValue),
                        withoutGstAmount: new Prisma.Decimal(subTotal),
                        gstAmount: new Prisma.Decimal(gstAmount),
                        amountReceived: new Prisma.Decimal(0),
                        amountPending: new Prisma.Decimal(totalValue),
                      },
                    ],
                  }
                : undefined,
            },
          });
        }),
    });

    revalidatePath("/crm/payments");
    revalidatePath("/crm/deals");

    return {
      success: true,
      data: {
        id: createdDeal.id,
        dealNumber: createdDeal.dealNumber,
        title: createdDeal.title,
        clientId: createdDeal.clientId,
        companyId: createdDeal.companyId,
        companyName: createdDeal.companyName,
        contactPhone: createdDeal.contactPhone,
        contactEmail: createdDeal.contactEmail,
        clientName: createdDeal.contactName,
        totalValue: Number(createdDeal.totalValue || createdDeal.value || 0),
        amountReceived: Number(createdDeal.amountReceived || 0),
        amountPending: Number(createdDeal.amountPending || 0),
        stage: createdDeal.stage,
        accountsStatus: createdDeal.accountsStatus,
      },
    };
  } catch (error: unknown) {
    console.error("[createQuickDealForClientAction Error]:", error);
    return {
      success: false,
      error: formatPrismaFriendlyError(error, "Failed to create deal."),
    };
  }
}
