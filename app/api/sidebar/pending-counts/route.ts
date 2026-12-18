import { NextResponse } from "next/server";
import { OperationStage, PaymentVerificationStatus, Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import {
  checkPermission,
  isSuperAdminUser,
  requireDashboardAccess,
} from "@/lib/auth/rbac";
import { getCrmUserScope } from "@/lib/auth/crm-scope";
import { getOperationRbacFlags } from "@/lib/crm/operations-helpers";
import { resolveSalesFunnelScope } from "@/lib/crm/sales-funnel-scope";
import { isClosedFunnelStatus } from "@/lib/hrms/sales-funnel";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

function toIstDateKey(dt: Date): string {
  return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({}, { status: 401 });
    }

    const isSuperAdmin = isSuperAdminUser(user);
    const dept = (user.department || "").trim().toLowerCase();
    const isAccounts = dept.includes("account");
    const isLegal = dept.includes("legal");
    const isSales =
      dept.includes("sales") || dept.includes("marketing") || dept.includes("lead");
    const isQuality = dept.includes("quality");
    const isOperation = dept.includes("operation");

    const [
      paymentsPerm,
      dealsPerm,
      opsPerm,
      funnelPerm,
      tasksPerm,
      paymentScope,
      dealsScope,
      funnelScope,
    ] = await Promise.all([
      requireDashboardAccess(user, "accounts_payments"),
      checkPermission(user, "CRM", "deals", "canView"),
      requireDashboardAccess(user, "operations_handover"),
      checkPermission(user, "CRM", "sales_funnel", "canView"),
      checkPermission(user, "CRM", "tasks", "canView"),
      getCrmUserScope(user, "payment_records"),
      getCrmUserScope(user, "deals"),
      getCrmUserScope(user, "sales_funnel"),
    ]);

    const opsFlags = getOperationRbacFlags(user);
    const todayIst = toIstDateKey(new Date());

    // 1. Payment Records (/crm/payments) — matches getPaymentRecordsAction
    const isPaymentsAccountsUser =
      isSuperAdmin ||
      dept === "account" ||
      dept === "accounts" ||
      paymentScope.canManageAll;
    const paymentsPromise = !paymentsPerm.allowed
      ? Promise.resolve(0)
      : db.paymentRecord.count({
          where: {
            status: PaymentVerificationStatus.UNVERIFIED,
            ...(!paymentScope.canViewAll && !isPaymentsAccountsUser
              ? paymentScope.allowedUserIds
                ? {
                    OR: [
                      { recordedById: { in: paymentScope.allowedUserIds } },
                      {
                        client: {
                          assignedEmployeeId: { in: paymentScope.allowedUserIds },
                        },
                      },
                      {
                        client: {
                          createdById: { in: paymentScope.allowedUserIds },
                        },
                      },
                    ],
                  }
                : { recordedById: user.id }
              : {}),
          },
        });

    // 2. Deals (/crm/deals) — matches getDealsAction RBAC ownership + role pending status
    const isDealsAccountsUser =
      dept === "account" || dept === "accounts" || dealsScope.canManageAll;
    const isDealsLegalUser = dept === "legal" || dealsScope.canManageAll;
    const dealsOwnershipWhere: Prisma.DealWhereInput =
      !dealsScope.canViewAll &&
      !isDealsAccountsUser &&
      !isDealsLegalUser &&
      dealsScope.allowedUserIds
        ? {
            OR: [
              { assignedEmployeeId: { in: dealsScope.allowedUserIds } },
              { partnerBdmId: { in: dealsScope.allowedUserIds } },
              { client: { createdById: { in: dealsScope.allowedUserIds } } },
            ],
          }
        : {};

    const dealsPromise = (() => {
      if (!dealsPerm.allowed) return Promise.resolve(0);
      if (isSuperAdmin) {
        return db.deal.count({
          where: {
            ...dealsOwnershipWhere,
            accountsStatus: { in: ["PENDING_ACCOUNTS", "SENT_TO_LEGAL"] },
          },
        });
      }
      if (isAccounts) {
        return db.deal.count({
          where: {
            ...dealsOwnershipWhere,
            accountsStatus: "PENDING_ACCOUNTS",
          },
        });
      }
      if (isLegal) {
        return db.deal.count({
          where: {
            ...dealsOwnershipWhere,
            accountsStatus: "SENT_TO_LEGAL",
          },
        });
      }
      if (isOperation || opsFlags.isOperationHod) {
        return db.deal.count({
          where: {
            ...dealsOwnershipWhere,
            accountsStatus: "SENT_TO_OPERATION",
          },
        });
      }
      return Promise.resolve(0);
    })();

    // 3. Internal Operations (/crm/operations) — matches getOperationsAction
    const operationsPromise = (() => {
      if (!opsPerm.allowed) return Promise.resolve(0);
      if (isQuality && !isSuperAdmin) {
        return db.internalOperation.count({
          where: { stage: OperationStage.QUALITY },
        });
      }
      if (isSuperAdmin || opsFlags.isOperationHod) {
        return db.internalOperation.count({
          where: { stage: { not: OperationStage.QUALITY } },
        });
      }
      if (isOperation || opsFlags.isOperationTl) {
        return db.internalOperation.count({
          where: {
            stage: { not: OperationStage.QUALITY },
            OR: [
              { assignedTlId: user.id },
              { assignedTmId: user.id },
              { caCs1Id: user.id },
              { caCs2Id: user.id },
              { assignedEmployeeIds: { has: user.id } },
              ...(opsFlags.isOperationTl
                ? [{ assignedTm: { reportingManagerId: user.id } }]
                : []),
            ],
          },
        });
      }
      return Promise.resolve(0);
    })();

    // 4. Sales Funnel (/crm/sales-funnel): Due Today + Missed Follow-ups (excluding Open Pool)
    const funnelPromise = (async () => {
      if (!funnelPerm.allowed || (!isSales && !isSuperAdmin)) return 0;
      const resolvedFunnelScope = await resolveSalesFunnelScope(user);
      const bdmIds = resolvedFunnelScope.canViewAll
        ? null
        : resolvedFunnelScope.allowedOwnerIds;

      const entries = await db.salesFunnelEntry.findMany({
        where: {
          isOpenPool: false,
          ...(bdmIds ? { bdmId: { in: bdmIds } } : {}),
          OR: [{ isMissedFollowUp: true }, { followUpDate: { not: null } }],
        },
        select: {
          status: true,
          followUpDate: true,
          isMissedFollowUp: true,
        },
      });

      let count = 0;
      for (const e of entries) {
        if (isClosedFunnelStatus(e.status)) continue;
        const fuStr = e.followUpDate ? toIstDateKey(e.followUpDate) : null;
        if (e.isMissedFollowUp || (fuStr !== null && fuStr <= todayIst)) {
          count += 1;
        }
      }
      return count;
    })();

    // 5. Tasks (/crm/tasks) & To-Do (/crm/todo)
    const tasksPromise = !tasksPerm.allowed
      ? Promise.resolve(0)
      : db.crmTask.count({
          where: {
            assignedToId: user.id,
            status: { in: ["PENDING", "IN_PROGRESS", "REOPENED"] },
          },
        });

    const todoPromise = db.personalTodo.count({
      where: {
        userId: user.id,
        isCompleted: false,
      },
    });

    const [
      paymentsCount,
      dealsCount,
      operationsCount,
      funnelCount,
      tasksCount,
      todoCount,
    ] = await Promise.all([
      paymentsPromise,
      dealsPromise,
      operationsPromise,
      funnelPromise,
      tasksPromise,
      todoPromise,
    ]);

    const result: Record<string, number> = {};
    if (paymentsCount > 0) result["/crm/payments"] = paymentsCount;
    if (dealsCount > 0) result["/crm/deals"] = dealsCount;
    if (operationsCount > 0) result["/crm/operations"] = operationsCount;
    if (funnelCount > 0) result["/crm/sales-funnel"] = funnelCount;
    if (tasksCount > 0) result["/crm/tasks"] = tasksCount;
    if (todoCount > 0) result["/crm/todo"] = todoCount;

    return NextResponse.json(result);
  } catch (err) {
    console.error("[GET /api/sidebar/pending-counts Error]:", err);
    return NextResponse.json({});
  }
}
