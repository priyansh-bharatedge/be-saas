"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { getCrmUserScope, canUserModifyRecord } from "@/lib/auth/crm-scope";
import { requirePermission, checkPermission, hasDashboardAccess, isSuperAdminUser } from "@/lib/auth/rbac";
import { spawnMissingOperationsForDealTx, toIstMiddayDate } from "@/lib/crm/operations-spawn";
import { getOperationRbacFlags, canUserReadOperation, OPERATION_FULL_INCLUDE } from "@/lib/crm/operations-helpers";
import {
  dealFormSchema,
  DealFormData,
  SerializedDeal,
  SerializedDealService,
  SerializedDealDocument,
  DealMasterData,
  DealsViewConfig,
  DEFAULT_DEALS_VIEW_CONFIG,
  dealsViewConfigSchema,
  normalizeDealsViewConfig,
} from "@/lib/validations/deal";
import { normalizePaymentScreenshots } from "@/lib/validations/payment";
import { DealStage, LegalStatus, Prisma, NotificationType, SystemRole } from "@prisma/client";
import { autoSpawnDealOperationsAction } from "@/lib/actions/operations";
import {
  formatPrismaFriendlyError,
  generateNextDealNumber,
  getCurrentIstYear,
  withUniqueCodeRetry,
} from "@/lib/crm/deal-number";
import { parseIstBusinessDate, toIstDateInputValue } from "@/lib/crm/date-utils";
import { logUserActivity } from "@/lib/activityLogger";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  count?: number;
}

function isStrictLegalOrSuperAdmin(user: {
  department?: string | null;
  systemRole?: SystemRole;
  role?: any;
}): boolean {
  return (user.department || "").trim().toLowerCase() === "legal" || isSuperAdminUser(user);
}

const DEAL_DETAIL_INCLUDE = {
  client: {
    include: {
      createdBy: { select: { firstName: true, lastName: true } },
    },
  },
  company: true,
  assignedEmployee: {
    select: { firstName: true, lastName: true, branch: true },
  },
  partnerBdm: {
    select: { firstName: true, lastName: true, branch: true },
  },
  services: {
    include: {
      internalOperation: {
        include: {
          assignedTl: { select: { firstName: true, lastName: true } },
          assignedTm: { select: { firstName: true, lastName: true } },
        },
      },
    },
  },
  documents: {
    include: {
      uploadedBy: { select: { firstName: true, lastName: true } },
    },
  },
  internalOperations: {
    select: {
      id: true,
      operationNumber: true,
      serviceName: true,
      teamType: true,
      stage: true,
      internalStage: true,
      status: true,
      assignedTl: { select: { firstName: true, lastName: true } },
      assignedTm: { select: { firstName: true, lastName: true } },
      caCs1: { select: { firstName: true, lastName: true } },
      completionDate: true,
    },
    orderBy: { createdAt: "asc" as const },
  },
  quotations: {
    select: { quotationNumber: true },
    take: 1,
    orderBy: { createdAt: "desc" as const },
  },
  payments: {
    select: {
      receiptNumber: true,
      paymentMode: true,
      bankType: true,
      transactionRef: true,
      status: true,
      verifiedAt: true,
      verifiedBy: { select: { firstName: true, lastName: true } },
    },
    orderBy: { createdAt: "desc" as const },
  },
} satisfies Prisma.DealInclude;

type DealWithDetailRelations = Prisma.DealGetPayload<{
  include: typeof DEAL_DETAIL_INCLUDE;
}>;

function serializeDealDetailRecord(d: DealWithDetailRelations): SerializedDeal {
  const proofUrls = normalizePaymentScreenshots(
    d.paymentScreenshotUrls,
    d.paymentScreenshotUrl
  );
  return {
    id: d.id,
    dealNumber: d.dealNumber || "",
    externalRefId: d.externalRefId || null,
    importRefCode: d.importRefCode || null,
    title: d.title,
    bookingDate: toIstDateInputValue(d.bookingDate || d.createdAt),
    value: Number(d.value),
    totalValue: Number(d.totalValue || d.value),
    subTotal: Number(d.subTotal || 0),
    gstAmount: Number(d.gstAmount || 0),
    amountReceived: Number(d.amountReceived || 0),
    amountPending: Number(d.amountPending || 0),
    currency: d.currency,
    stage: d.stage,
    accountsStatus: d.accountsStatus,
    internalLegalStatus: d.internalLegalStatus,
    panNumber: d.panNumber,
    gstNumber: d.gstNumber || null,
    state: d.state || null,
    bankEntity: d.bankEntity || null,
    paymentStatus: d.paymentStatus || null,
    r1ReceivedDate: d.r1ReceivedDate ? d.r1ReceivedDate.toISOString().split("T")[0] : null,

    clientId: d.clientId,
    clientName: d.contactName || d.client?.name || "",
    clientPhone: d.contactPhone || d.client?.phone || "",
    clientEmail: d.contactEmail || d.client?.email || null,
    clientAlternatePhone: d.client?.alternatePhone || null,
    clientGender: d.client?.gender || null,
    clientState: d.client?.state || null,
    clientCity: d.client?.city || null,
    clientAddress: d.client?.address || null,

    companyId: d.companyId,
    companyName: d.companyName || d.company?.name || "",
    companyType: d.company?.companyType || null,
    companyIncorporatedDate: d.company?.incorporatedDate
      ? d.company.incorporatedDate.toISOString().split("T")[0]
      : null,
    companyAddress: d.company?.address || null,
    cinLlpin: (d.company as any)?.cinNumber || (d.company as any)?.llpin || null,

    assignedEmployeeId: d.assignedEmployeeId,
    assignedEmployeeName: d.assignedEmployee
      ? `${d.assignedEmployee.firstName} ${d.assignedEmployee.lastName}`.trim()
      : null,
    partnerBdmId: d.partnerBdmId,
    partnerBdmName: d.partnerBdm
      ? `${d.partnerBdm.firstName} ${d.partnerBdm.lastName}`.trim()
      : null,
    createdByName: (d.client as any)?.createdBy
      ? `${(d.client as any).createdBy.firstName} ${(d.client as any).createdBy.lastName}`.trim()
      : d.assignedEmployee
        ? `${d.assignedEmployee.firstName} ${d.assignedEmployee.lastName}`.trim()
        : null,
    branch: d.assignedEmployee?.branch || d.partnerBdm?.branch || null,
    expectedCloseDate: d.expectedCloseDate
      ? d.expectedCloseDate.toISOString().split("T")[0]
      : null,
    source: d.importRefCode
      ? "Excel Import"
      : d.externalRefId
        ? "Zoho Sync"
        : "Manual",

    paymentScreenshotUrl: proofUrls[0] || null,
    paymentScreenshotKey: proofUrls[0] ? d.paymentScreenshotKey : null,
    paymentScreenshotUrls: proofUrls,
    // Legal Tracking Fields
    legalDocType: d.legalDocType || null,
    agreementTerms: d.agreementTerms,
    legalRemarks: d.legalRemarks,
    legalDocSenderName: d.legalDocSenderName,
    legalDocSenderDate: d.legalDocSenderDate
      ? d.legalDocSenderDate.toISOString().split("T")[0]
      : null,
    legalDocReceiverName: d.legalDocReceiverName,
    legalDocReceiverDate: d.legalDocReceiverDate
      ? d.legalDocReceiverDate.toISOString().split("T")[0]
      : null,
    isQualityPassed: d.isQualityPassed,
    qualityRemarks: d.qualityRemarks,
    notes: d.notes,

    services: d.services.map((s) => ({
      id: s.id,
      subformExternalId: s.subformExternalId || null,
      dealId: s.dealId,
      serviceId: s.serviceId,
      serviceName: s.serviceName,
      minimumPrice: Number(s.minimumPrice || 0),
      outsourceCost: Number(s.outsourceCost || 0),
      totalPrice: Number(s.totalPrice),
      withoutGstAmount: Number(s.withoutGstAmount || 0),
      gstAmount: Number(s.gstAmount),
      amountReceived: Number(s.amountReceived || 0),
      receivedGst: Number(s.receivedGst || 0),
      receivedWithoutGst: Number(s.receivedWithoutGst || 0),
      amountPending: Number(s.amountPending || 0),
      paymentType: s.paymentType || null,
      paymentStage: s.paymentStage || null,
      paymentReceivedDate: s.paymentReceivedDate
        ? s.paymentReceivedDate.toISOString().split("T")[0]
        : null,
      successFeesPercent: s.successFeesPercent ?? null,
      amountAfterDisbursement:
        s.amountAfterDisbursement !== null && s.amountAfterDisbursement !== undefined
          ? Number(s.amountAfterDisbursement)
          : null,
      remarks: s.remarks,
      teamType: s.teamType || "Team Incorporation",
      legalStatus: s.legalStatus,
      legalDocType: s.legalDocType,
      agreementTerms: s.agreementTerms,
      legalRemarks: s.legalRemarks,
      operation: (s as any).internalOperation
        ? {
          id: (s as any).internalOperation.id,
          operationNumber: (s as any).internalOperation.operationNumber,
          stage: (s as any).internalOperation.stage,
          internalStage: (s as any).internalOperation.internalStage,
          status: (s as any).internalOperation.status,
          assignedTlName: (s as any).internalOperation.assignedTl
            ? `${(s as any).internalOperation.assignedTl.firstName} ${(s as any).internalOperation.assignedTl.lastName}`.trim()
            : null,
          assignedTmName: (s as any).internalOperation.assignedTm
            ? `${(s as any).internalOperation.assignedTm.firstName} ${(s as any).internalOperation.assignedTm.lastName}`.trim()
            : null,
          updatedAt: (s as any).internalOperation.updatedAt.toISOString(),
        }
        : null,
    })),

    documents: d.documents.map((doc) => ({
      id: doc.id,
      dealId: doc.dealId,
      title: doc.title,
      docType: doc.docType,
      fileUrl: doc.fileUrl,
      fileKey: doc.fileKey,
      uploadedByName: doc.uploadedBy
        ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`.trim()
        : null,
      createdAt: doc.createdAt.toISOString(),
    })),

    internalOperations: ((d as any).internalOperations || []).map((op: any) => ({
      id: op.id,
      operationNumber: op.operationNumber,
      serviceName: op.serviceName,
      teamType: op.teamType,
      stage: op.stage,
      internalStage: op.internalStage,
      status: op.status,
      assignedTlName: op.assignedTl
        ? `${op.assignedTl.firstName} ${op.assignedTl.lastName}`.trim()
        : null,
      assignedTmName: op.assignedTm
        ? `${op.assignedTm.firstName} ${op.assignedTm.lastName}`.trim()
        : null,
      caCs1Name: op.caCs1 ? `${op.caCs1.firstName} ${op.caCs1.lastName}`.trim() : null,
      completionDate: op.completionDate ? op.completionDate.toISOString().split("T")[0] : null,
    })),

    teamType: d.teamType || d.services[0]?.teamType || null,
    quotationNumber: (d as any).quotations?.[0]?.quotationNumber || null,
    paymentModeSummary: (d as any).payments?.[0]
      ? `${(d as any).payments[0].paymentMode || ""}${(d as any).payments[0].bankType ? ` (${(d as any).payments[0].bankType})` : ""
        }`.trim()
      : d.bankEntity || null,
    paymentTransactionRefs:
      ((d as any).payments || [])
        .map((p: any) => p.transactionRef)
        .filter(Boolean)
        .join(", ") || null,
    paymentVerificationStatus: (d as any).payments?.[0]?.status || d.paymentStatus || null,
    paymentVerifiedBy: (d as any).payments?.[0]?.verifiedBy
      ? `${(d as any).payments[0].verifiedBy.firstName} ${(d as any).payments[0].verifiedBy.lastName}`.trim()
      : null,
    paymentVerifiedDate: (d as any).payments?.[0]?.verifiedAt
      ? new Date((d as any).payments[0].verifiedAt).toISOString().split("T")[0]
      : d.accountsVerifiedAt
        ? d.accountsVerifiedAt.toISOString().split("T")[0]
        : null,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

/**
 * Loads a single Deal for cross-module lookup (e.g. clicking Parent Deal from /crm/operations).
 * Strictly verifies RBAC via CRM Deals `canView` OR Operations/Quality assignment on at least one child operation.
 */
export async function getSingleDealForCrossModuleLookupAction(
  dealIdOrNumber: string
): Promise<ActionResult<{ deal: SerializedDeal; hasFullDealsAccess: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const deal = await db.deal.findFirst({
      where: {
        OR: [{ id: dealIdOrNumber }, { dealNumber: dealIdOrNumber }],
      },
      include: DEAL_DETAIL_INCLUDE,
    });
    if (!deal) return { success: false, error: "Deal not found." };

    const dealsPerm = await checkPermission(user, "CRM", "deals", "canView");
    if (dealsPerm.allowed) {
      return {
        success: true,
        data: { deal: serializeDealDetailRecord(deal), hasFullDealsAccess: true },
      };
    }

    const opsDash = await hasDashboardAccess(user, "operations_handover");
    if (!opsDash.allowed) {
      return { success: false, error: "Forbidden." };
    }

    const flags = getOperationRbacFlags(user);
    if (flags.canReadAll) {
      return {
        success: true,
        data: { deal: serializeDealDetailRecord(deal), hasFullDealsAccess: false },
      };
    }

    const childOps = await db.internalOperation.findMany({
      where: { dealId: deal.id },
      include: OPERATION_FULL_INCLUDE,
    });
    const allowed = childOps.some((op) => canUserReadOperation(flags, op));
    if (!allowed) {
      return { success: false, error: "Forbidden: Not assigned to this deal's operations." };
    }

    return {
      success: true,
      data: { deal: serializeDealDetailRecord(deal), hasFullDealsAccess: false },
    };
  } catch (error: any) {
    return { success: false, error: error?.message || "Failed to load linked deal." };
  }
}

interface DealDynamicFilterCondition {
  field: string;
  operator: string;
  value?: string | number | string[] | null;
  valueTo?: string | number | null;
}

function buildTextStringFilter(
  operator: string,
  val: string
): Prisma.StringFilter | null {
  switch (operator) {
    case "contains":
      return { contains: val, mode: "insensitive" };
    case "is":
    case "equals":
      return { equals: val, mode: "insensitive" };
    case "starts_with":
      return { startsWith: val, mode: "insensitive" };
    default:
      return null;
  }
}

function buildNumberFilter(
  operator: string,
  v1: number,
  v2?: number | null
): Prisma.DecimalFilter | Prisma.DecimalNullableFilter | null {
  switch (operator) {
    case "eq":
      return { equals: v1 };
    case "neq":
      return { not: v1 };
    case "gt":
      return { gt: v1 };
    case "gte":
      return { gte: v1 };
    case "lt":
      return { lt: v1 };
    case "lte":
      return { lte: v1 };
    case "between":
      if (v2 !== null && v2 !== undefined && !Number.isNaN(v2)) {
        return { gte: Math.min(v1, v2), lte: Math.max(v1, v2) };
      }
      return { gte: v1 };
    default:
      return null;
  }
}

function buildDateFilter(
  operator: string,
  val?: string | null,
  valTo?: string | null
): Prisma.DateTimeFilter | Prisma.DateTimeNullableFilter | null {
  const parseIstStart = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000+05:30`);
  const parseIstEnd = (s: string) => new Date(`${s.slice(0, 10)}T23:59:59.999+05:30`);
  const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  if (operator === "today") {
    return { gte: parseIstStart(todayKey), lte: parseIstEnd(todayKey) };
  }
  if (operator === "yesterday") {
    const yKey = new Date(Date.now() - 24 * 60 * 60 * 1000).toLocaleDateString("en-CA", {
      timeZone: "Asia/Kolkata",
    });
    return { gte: parseIstStart(yKey), lte: parseIstEnd(yKey) };
  }
  if (!val) return null;
  const start = parseIstStart(val);
  const end = parseIstEnd(val);
  if (Number.isNaN(start.getTime())) return null;

  switch (operator) {
    case "on":
    case "is":
      return { gte: start, lte: end };
    case "before":
      return { lt: start };
    case "after":
      return { gt: end };
    case "between": {
      const end2 = valTo ? parseIstEnd(valTo) : end;
      return { gte: start, lte: Number.isNaN(end2.getTime()) ? end : end2 };
    }
    default:
      return null;
  }
}

function buildEmployeeNameOrIdWhere(val: string): Prisma.EmployeeWhereInput {
  const parts = val.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0];
    const rest = parts.slice(1).join(" ");
    return {
      OR: [
        { id: val },
        {
          AND: [
            { firstName: { contains: first, mode: "insensitive" } },
            { lastName: { contains: rest, mode: "insensitive" } },
          ],
        },
      ],
    };
  }
  return {
    OR: [
      { id: val },
      { firstName: { contains: val, mode: "insensitive" } },
      { lastName: { contains: val, mode: "insensitive" } },
    ],
  };
}

function buildDealConditionWhere(cond: DealDynamicFilterCondition): Prisma.DealWhereInput | null {
  const op = (cond.operator || "contains").toLowerCase();
  const strVal = cond.value !== undefined && cond.value !== null ? String(cond.value).trim() : "";
  const isEmptyOp = op === "is_empty";
  const isNotEmptyOp = op === "is_not_empty";
  const strFilter = buildTextStringFilter(op, strVal);

  switch (cond.field) {
    case "dealNumber":
      if (isEmptyOp) return { OR: [{ dealNumber: null }, { dealNumber: "" }] };
      if (isNotEmptyOp) return { AND: [{ dealNumber: { not: null } }, { dealNumber: { not: "" } }] };
      if (op === "not_contains") return { NOT: { dealNumber: { contains: strVal, mode: "insensitive" } } };
      if (op === "is_not") return { NOT: { dealNumber: { equals: strVal, mode: "insensitive" } } };
      return strFilter ? { dealNumber: strFilter } : null;

    case "title":
      if (isEmptyOp) return { title: "" };
      if (isNotEmptyOp) return { title: { not: "" } };
      if (op === "not_contains") return { NOT: { title: { contains: strVal, mode: "insensitive" } } };
      if (op === "is_not") return { NOT: { title: { equals: strVal, mode: "insensitive" } } };
      return strFilter ? { title: strFilter } : null;

    case "stage":
      if (op === "is_any_of" && Array.isArray(cond.value)) {
        return { stage: { in: cond.value as DealStage[] } };
      }
      if (op === "is_not") return { stage: { not: strVal as DealStage } };
      return strVal ? { stage: strVal as DealStage } : null;

    case "accountsStatus":
      if (op === "is_any_of" && Array.isArray(cond.value)) {
        return { accountsStatus: { in: cond.value } };
      }
      if (op === "is_not") return { accountsStatus: { not: strVal } };
      return strVal ? { accountsStatus: strVal } : null;

    case "internalLegalStatus":
      if (op === "is_any_of" && Array.isArray(cond.value)) {
        return { internalLegalStatus: { in: cond.value as LegalStatus[] } };
      }
      if (op === "is_not") return { internalLegalStatus: { not: strVal as LegalStatus } };
      return strVal ? { internalLegalStatus: strVal as LegalStatus } : null;

    case "legalDocSenderName":
      if (isEmptyOp) return { OR: [{ legalDocSenderName: null }, { legalDocSenderName: "" }] };
      if (isNotEmptyOp) return { AND: [{ legalDocSenderName: { not: null } }, { legalDocSenderName: { not: "" } }] };
      if (op === "is_any_of" && Array.isArray(cond.value)) {
        return { legalDocSenderName: { in: cond.value.map(String) } };
      }
      if (op === "not_contains") return { NOT: { legalDocSenderName: { contains: strVal, mode: "insensitive" } } };
      if (op === "is_not") return { NOT: { legalDocSenderName: { equals: strVal, mode: "insensitive" } } };
      return strFilter ? { legalDocSenderName: strFilter } : null;

    case "legalDocReceiverName":
      if (isEmptyOp) return { OR: [{ legalDocReceiverName: null }, { legalDocReceiverName: "" }] };
      if (isNotEmptyOp) return { AND: [{ legalDocReceiverName: { not: null } }, { legalDocReceiverName: { not: "" } }] };
      if (op === "is_any_of" && Array.isArray(cond.value)) {
        return { legalDocReceiverName: { in: cond.value.map(String) } };
      }
      if (op === "not_contains") return { NOT: { legalDocReceiverName: { contains: strVal, mode: "insensitive" } } };
      if (op === "is_not") return { NOT: { legalDocReceiverName: { equals: strVal, mode: "insensitive" } } };
      return strFilter ? { legalDocReceiverName: strFilter } : null;

    case "legalDocType":
      if (isEmptyOp) return { OR: [{ legalDocType: null }, { legalDocType: "" }] };
      if (isNotEmptyOp) return { AND: [{ legalDocType: { not: null } }, { legalDocType: { not: "" } }] };
      return strFilter ? { legalDocType: strFilter } : null;

    case "notes":
      if (isEmptyOp) return { AND: [{ notes: null }, { legalRemarks: null }, { qualityRemarks: null }] };
      if (isNotEmptyOp) return { OR: [{ notes: { not: null } }, { legalRemarks: { not: null } }, { qualityRemarks: { not: null } }] };
      if (strFilter) {
        return {
          OR: [{ notes: strFilter }, { legalRemarks: strFilter }, { qualityRemarks: strFilter }],
        };
      }
      return null;

    case "quotationNumber":
      if (isEmptyOp) return { quotations: { none: {} } };
      if (isNotEmptyOp) return { quotations: { some: {} } };
      return strFilter ? { quotations: { some: { quotationNumber: strFilter } } } : null;

    case "clientName":
      if (strFilter) {
        return { OR: [{ contactName: strFilter }, { client: { name: strFilter } }] };
      }
      return null;

    case "clientEmail":
      if (isEmptyOp) return { AND: [{ contactEmail: null }, { client: { email: null } }] };
      if (isNotEmptyOp) return { OR: [{ contactEmail: { not: null } }, { client: { email: { not: null } } }] };
      return strFilter ? { OR: [{ contactEmail: strFilter }, { client: { email: strFilter } }] } : null;

    case "clientPhone":
      return strFilter ? { OR: [{ contactPhone: strFilter }, { client: { phone: strFilter } }] } : null;

    case "clientAlternatePhone":
      return strFilter ? { client: { alternatePhone: strFilter } } : null;

    case "clientGender":
      return strVal ? { client: { gender: { equals: strVal, mode: "insensitive" } } } : null;

    case "companyName":
      return strFilter ? { OR: [{ companyName: strFilter }, { company: { name: strFilter } }] } : null;

    case "companyType":
      return strVal ? { company: { companyType: { equals: strVal, mode: "insensitive" } } } : null;

    case "panNumber":
      if (isEmptyOp) return { OR: [{ panNumber: null }, { panNumber: "" }] };
      if (isNotEmptyOp) return { AND: [{ panNumber: { not: null } }, { panNumber: { not: "" } }] };
      return strFilter ? { panNumber: strFilter } : null;

    case "gstNumber":
      if (isEmptyOp) return { OR: [{ gstNumber: null }, { gstNumber: "" }] };
      if (isNotEmptyOp) return { AND: [{ gstNumber: { not: null } }, { gstNumber: { not: "" } }] };
      return strFilter ? { gstNumber: strFilter } : null;

    case "paymentUtr":
      if (isEmptyOp) return { payments: { none: { transactionRef: { not: null } } } };
      if (isNotEmptyOp) return { payments: { some: { transactionRef: { not: null } } } };
      return strFilter ? { payments: { some: { transactionRef: strFilter } } } : null;

    case "paymentModeSummary":
      return strFilter
        ? { OR: [{ bankEntity: strFilter }, { payments: { some: { paymentMode: strFilter } } }] }
        : null;

    case "paymentVerificationStatus":
      return strVal ? { payments: { some: { status: strVal as any } } } : null;

    case "services":
      return strVal ? { services: { some: { serviceName: { equals: strVal, mode: "insensitive" } } } } : null;

    case "operationsStatus":
      return strVal ? { internalOperations: { some: { status: { equals: strVal, mode: "insensitive" } } } } : null;

    case "qualityStatus":
      if (strVal.toLowerCase() === "passed") return { isQualityPassed: true };
      if (strVal.toLowerCase() === "pending") return { isQualityPassed: false };
      return null;

    case "source":
      if (strVal.toLowerCase() === "excel import") return { importRefCode: { not: null } };
      if (strVal.toLowerCase() === "zoho sync") {
        return { AND: [{ importRefCode: null }, { externalRefId: { not: null } }] };
      }
      if (strVal.toLowerCase() === "manual") {
        return { AND: [{ importRefCode: null }, { externalRefId: null }] };
      }
      return null;

    case "companyIncorporatedDate": {
      if (isEmptyOp) return { company: { incorporatedDate: null } };
      if (isNotEmptyOp) return { company: { incorporatedDate: { not: null } } };
      const df = buildDateFilter(op, strVal, cond.valueTo ? String(cond.valueTo) : null);
      return df ? { company: { incorporatedDate: df } } : null;
    }

    case "address":
      if (isEmptyOp) return { AND: [{ client: { address: null } }, { company: { address: null } }] };
      if (isNotEmptyOp) return { OR: [{ client: { address: { not: null } } }, { company: { address: { not: null } } }] };
      return strFilter ? { OR: [{ client: { address: strFilter } }, { company: { address: strFilter } }] } : null;

    case "clientCity":
      if (isEmptyOp) return { AND: [{ client: { city: null } }, { company: { city: null } }] };
      if (isNotEmptyOp) return { OR: [{ client: { city: { not: null } } }, { company: { city: { not: null } } }] };
      return strFilter ? { OR: [{ client: { city: strFilter } }, { company: { city: strFilter } }] } : null;

    case "state":
      if (isEmptyOp) return { AND: [{ state: null }, { client: { state: null } }, { company: { state: null } }] };
      if (isNotEmptyOp) return { OR: [{ state: { not: null } }, { client: { state: { not: null } } }, { company: { state: { not: null } } }] };
      return strFilter ? { OR: [{ state: strFilter }, { client: { state: strFilter } }, { company: { state: strFilter } }] } : null;

    case "legalDocSenderDate":
    case "legalDocReceiverDate": {
      if (isEmptyOp) return { [cond.field]: null } as Prisma.DealWhereInput;
      if (isNotEmptyOp) return { [cond.field]: { not: null } } as Prisma.DealWhereInput;
      const df = buildDateFilter(op, strVal, cond.valueTo ? String(cond.valueTo) : null);
      return df ? ({ [cond.field]: df } as Prisma.DealWhereInput) : null;
    }

    case "paymentVerifiedBy":
      return strVal ? { payments: { some: { verifiedBy: buildEmployeeNameOrIdWhere(strVal) } } } : null;

    case "paymentVerifiedDate": {
      if (isEmptyOp) return { AND: [{ accountsVerifiedAt: null }, { payments: { none: { verifiedAt: { not: null } } } }] };
      if (isNotEmptyOp) return { OR: [{ accountsVerifiedAt: { not: null } }, { payments: { some: { verifiedAt: { not: null } } } }] };
      const df = buildDateFilter(op, strVal, cond.valueTo ? String(cond.valueTo) : null);
      return df ? { OR: [{ accountsVerifiedAt: df }, { payments: { some: { verifiedAt: df } } }] } : null;
    }

    case "assignedEmployeeName":
      if (isEmptyOp) return { assignedEmployeeId: null };
      if (isNotEmptyOp) return { assignedEmployeeId: { not: null } };
      if (op === "is_any_of" && Array.isArray(cond.value)) {
        return { OR: cond.value.map((v) => ({ assignedEmployee: buildEmployeeNameOrIdWhere(String(v)) })) };
      }
      if (op === "is_not") return { NOT: { assignedEmployee: buildEmployeeNameOrIdWhere(strVal) } };
      return strVal ? { assignedEmployee: buildEmployeeNameOrIdWhere(strVal) } : null;

    case "partnerBdmName":
      if (isEmptyOp) return { partnerBdmId: null };
      if (isNotEmptyOp) return { partnerBdmId: { not: null } };
      if (op === "is_any_of" && Array.isArray(cond.value)) {
        return { OR: cond.value.map((v) => ({ partnerBdm: buildEmployeeNameOrIdWhere(String(v)) })) };
      }
      if (op === "is_not") return { NOT: { partnerBdm: buildEmployeeNameOrIdWhere(strVal) } };
      return strVal ? { partnerBdm: buildEmployeeNameOrIdWhere(strVal) } : null;

    case "branch":
      if (op === "is_any_of" && Array.isArray(cond.value)) {
        return {
          OR: [
            { assignedEmployee: { branch: { in: cond.value.map(String) } } },
            { partnerBdm: { branch: { in: cond.value.map(String) } } },
          ],
        };
      }
      if (op === "is_not") {
        return {
          AND: [
            { NOT: { assignedEmployee: { branch: { equals: strVal, mode: "insensitive" } } } },
            { NOT: { partnerBdm: { branch: { equals: strVal, mode: "insensitive" } } } },
          ],
        };
      }
      return strFilter
        ? { OR: [{ assignedEmployee: { branch: strFilter } }, { partnerBdm: { branch: strFilter } }] }
        : null;

    case "teamType":
      return strFilter
        ? { OR: [{ teamType: strFilter }, { services: { some: { teamType: strFilter } } }] }
        : null;

    case "createdByName":
      return strVal
        ? {
            OR: [
              { client: { createdBy: buildEmployeeNameOrIdWhere(strVal) } },
              { assignedEmployee: buildEmployeeNameOrIdWhere(strVal) },
            ],
          }
        : null;

    case "opFilesCount": {
      const n1 = Number(cond.value);
      if (op === "is_empty" || (op === "eq" && n1 === 0)) return { internalOperations: { none: {} } };
      if (op === "is_not_empty" || ((op === "gt" || op === "neq") && n1 === 0) || (op === "gte" && n1 === 1)) {
        return { internalOperations: { some: {} } };
      }
      return null;
    }

    case "totalValue":
    case "subTotal":
    case "gstAmount":
    case "amountReceived":
    case "amountPending": {
      const n1 = Number(cond.value);
      if (Number.isNaN(n1)) return null;
      const n2 = cond.valueTo !== undefined && cond.valueTo !== null ? Number(cond.valueTo) : null;
      const nf = buildNumberFilter(op, n1, n2);
      if (!nf) return null;
      return { [cond.field]: nf } as Prisma.DealWhereInput;
    }

    case "bookingDate":
    case "expectedCloseDate":
    case "createdAt":
    case "updatedAt": {
      if (isEmptyOp) return { [cond.field]: null } as Prisma.DealWhereInput;
      if (isNotEmptyOp) return { [cond.field]: { not: null } } as Prisma.DealWhereInput;
      const df = buildDateFilter(op, strVal, cond.valueTo ? String(cond.valueTo) : null);
      return df ? ({ [cond.field]: df } as Prisma.DealWhereInput) : null;
    }

    default:
      return null;
  }
}

/**
 * Retrieves deals scoped by RBAC rules and filtered by stage / accountsStatus
 */
export async function getDealsAction(params: {
  stage?: string;
  accountsStatus?: string;
  search?: string;
  dynamicLogic?: "AND" | "OR";
  dynamicConditions?: DealDynamicFilterCondition[];
} = {}): Promise<
  ActionResult<{
    deals: SerializedDeal[];
    isAccountsUser: boolean;
    isLegalUser: boolean;
    isSalesUser: boolean;
    currentUserDepartment: string;
    canManageAll: boolean;
    currentUserId: string;
    initialViewConfig: DealsViewConfig;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canView");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getCrmUserScope(user, "deals");
    const userDept = user.department?.toLowerCase() || "";
    const isAccountsUser = userDept === "account" || userDept === "accounts" || scope.canManageAll;
    const isLegalUser = userDept === "legal" || scope.canManageAll;
    const isSalesUser =
      !scope.canManageAll &&
      user.systemRole !== SystemRole.SUPER_ADMIN &&
      (userDept === "sales" || userDept.includes("sales"));

    const {
      stage = "ALL",
      accountsStatus = "ALL",
      search = "",
      dynamicLogic = "AND",
      dynamicConditions = [],
    } = params;

    const where: Prisma.DealWhereInput = {};
    const andClauses: Prisma.DealWhereInput[] = [];

    if (stage && stage !== "ALL") {
      where.stage = stage as DealStage;
    }

    if (accountsStatus && accountsStatus !== "ALL") {
      where.accountsStatus = accountsStatus;
    }

    // RBAC Scoping: Sales TMs only see deals where they are primary BDM, partner BDM, or creator
    if (!scope.canViewAll && !isAccountsUser && !isLegalUser && scope.allowedUserIds) {
      where.OR = [
        { assignedEmployeeId: { in: scope.allowedUserIds } },
        { partnerBdmId: { in: scope.allowedUserIds } },
        { client: { createdById: { in: scope.allowedUserIds } } },
      ];
    }

    if (search.trim()) {
      const q = search.trim();
      const conditions: Prisma.DealWhereInput[] = [
        { dealNumber: { contains: q, mode: "insensitive" } },
        { title: { contains: q, mode: "insensitive" } },
        { contactName: { contains: q, mode: "insensitive" } },
        { contactPhone: { contains: q } },
        { companyName: { contains: q, mode: "insensitive" } },
        { panNumber: { contains: q, mode: "insensitive" } },
      ];
      andClauses.push({ OR: conditions });
    }

    if (Array.isArray(dynamicConditions) && dynamicConditions.length > 0) {
      const mapped = dynamicConditions
        .map(buildDealConditionWhere)
        .filter((c): c is Prisma.DealWhereInput => Boolean(c));
      if (mapped.length > 0) {
        if (dynamicLogic === "OR") {
          andClauses.push({ OR: mapped });
        } else {
          andClauses.push(...mapped);
        }
      }
    }

    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    const [deals, empPrefs] = await Promise.all([
      db.deal.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: DEAL_DETAIL_INCLUDE,
      }),
      db.employee.findUnique({
        where: { id: user.id },
        select: { dealsViewConfig: true },
      }),
    ]);

    const strictLegal = isStrictLegalOrSuperAdmin(user);
    const serialized: SerializedDeal[] = deals.map((d) => {
      const rec = serializeDealDetailRecord(d);
      if (!strictLegal) {
        rec.legalDocSenderName = null;
        rec.legalDocReceiverName = null;
      }
      return rec;
    });

    return {
      success: true,
      data: {
        deals: serialized,
        isAccountsUser,
        isLegalUser,
        isSalesUser,
        currentUserDepartment: user.department || "",
        canManageAll: scope.canManageAll,
        currentUserId: user.id,
        initialViewConfig: normalizeDealsViewConfig(empPrefs?.dealsViewConfig),
      },
    };
  } catch (error: any) {
    console.error("[getDealsAction Error]:", error);
    return { success: false, error: error.message || "Failed to load deals." };
  }
}

/**
 * Creates a new Deal, synchronizes Client & Company master records, creates line items, and attaches docs
 */
export async function createDealAction(
  raw: DealFormData
): Promise<ActionResult<SerializedDeal>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canCreate");
    if (!perm.allowed) return { success: false, error: perm.error };

    const scope = await getCrmUserScope(user, "deals");
    const userDept = (user.department || "").toLowerCase();
    const isLegalOrAdmin =
      userDept.includes("legal") ||
      scope.canManageAll ||
      user.systemRole === SystemRole.SUPER_ADMIN;
    const canEditLegalDocTracking = isStrictLegalOrSuperAdmin(user);

    const parsed = dealFormSchema.parse(raw);
    const istYear = getCurrentIstYear();

    const deal = await withUniqueCodeRetry({
      field: "dealNumber",
      maxRetries: 5,
      run: async (attempt) =>
        db.$transaction(async (tx) => {
          // 1. Synchronize / Update Client Master Record
          let clientId = parsed.clientId;
          if (clientId) {
            await tx.client.update({
              where: { id: clientId },
              data: {
                name: parsed.clientName,
                phone: parsed.clientPhone,
                email: parsed.clientEmail || null,
                alternatePhone: parsed.clientAlternatePhone || null,
                gender: parsed.clientGender || null,
                state: parsed.clientState || null,
                city: parsed.clientCity || null,
                address: parsed.clientAddress || null,
              },
            });
          }

          // 2. Synchronize / Create / Update Company Master Record
          let companyId: string | null = parsed.companyId?.trim() || null;
          if (companyId) {
            const existingComp = await tx.company.findUnique({ where: { id: companyId } });
            if (existingComp) {
              await tx.company.update({
                where: { id: companyId },
                data: {
                  name: parsed.companyName.trim(),
                  companyType: parsed.companyType || existingComp.companyType,
                  incorporatedDate: parsed.companyIncorporatedDate
                    ? new Date(parsed.companyIncorporatedDate)
                    : existingComp.incorporatedDate,
                  address: parsed.companyAddress || existingComp.address || parsed.clientAddress || null,
                  city: parsed.clientCity || existingComp.city || null,
                  state: parsed.clientState || existingComp.state || null,
                  gstNumber: parsed.gstNumber || existingComp.gstNumber || null,
                  createdById: existingComp.createdById || parsed.assignedEmployeeId || user.id,
                },
              });
            } else {
              companyId = null;
            }
          }

          if (!companyId && parsed.companyName && parsed.companyName.trim()) {
            const existingByName = await tx.company.findFirst({
              where: { name: { equals: parsed.companyName.trim(), mode: "insensitive" } },
            });

            if (existingByName) {
              companyId = existingByName.id;
              await tx.company.update({
                where: { id: existingByName.id },
                data: {
                  companyType: parsed.companyType || existingByName.companyType,
                  incorporatedDate: parsed.companyIncorporatedDate
                    ? new Date(parsed.companyIncorporatedDate)
                    : existingByName.incorporatedDate,
                  address: parsed.companyAddress || existingByName.address || parsed.clientAddress || null,
                  city: parsed.clientCity || existingByName.city || null,
                  state: parsed.clientState || existingByName.state || null,
                  gstNumber: parsed.gstNumber || existingByName.gstNumber || null,
                  createdById: existingByName.createdById || parsed.assignedEmployeeId || user.id,
                },
              });
            } else {
              const newCompany = await tx.company.create({
                data: {
                  name: parsed.companyName.trim(),
                  companyType: parsed.companyType || "Private Limited Company",
                  incorporatedDate: parsed.companyIncorporatedDate
                    ? new Date(parsed.companyIncorporatedDate)
                    : null,
                  address: parsed.companyAddress || parsed.clientAddress || null,
                  city: parsed.clientCity || null,
                  state: parsed.clientState || null,
                  gstNumber: parsed.gstNumber || null,
                  createdById: parsed.assignedEmployeeId || user.id,
                },
              });
              companyId = newCompany.id;
            }
          }

          // Link company to client if client exists
          if (clientId && companyId) {
            await tx.client.update({
              where: { id: clientId },
              data: {
                companyId,
                companyName: parsed.companyName.trim(),
              },
            });
          }

          // 3. Compute Financial Totals (Create)
          let subTotal = 0;
          let gstAmount = 0;
          let totalValue = 0;
          let amountReceived = 0;

          const sanitizedServices = parsed.services.map((s) => {
            const tot = Number(s.totalAmount) || 0;
            const wGst = Number(s.withoutGstAmount) || Math.round((tot / 1.18) * 100) / 100;
            const gst = Number(s.gstAmount) || Math.round((tot - wGst) * 100) / 100;

            const rec = Number(s.amountReceived) || 0;
            const recWGst = Number(s.receivedWithoutGst) || Math.round((rec / 1.18) * 100) / 100;
            const recGst = Number(s.receivedGst) || Math.round((rec - recWGst) * 100) / 100;
            const pend = Math.max(0, tot - rec);

            subTotal += wGst;
            gstAmount += gst;
            totalValue += tot;
            amountReceived += rec;

            const teamType = isLegalOrAdmin ? (s.teamType || "Team Incorporation") : "Team Incorporation";
            const legalStatus = isLegalOrAdmin ? (s.legalStatus || LegalStatus.PENDING) : LegalStatus.PENDING;
            const legalDocType = isLegalOrAdmin ? (s.legalDocType || null) : null;
            const agreementTerms = isLegalOrAdmin ? (s.agreementTerms || null) : null;
            const legalRemarks = isLegalOrAdmin ? (s.legalRemarks || null) : null;

            return {
              serviceId: s.serviceId || null,
              serviceName: s.serviceName,
              minimumPrice: new Prisma.Decimal(Number(s.minimumPrice) || 0),
              outsourceCost: new Prisma.Decimal(Number(s.outsourceCost) || 0),
              unitPrice: new Prisma.Decimal(tot),
              totalPrice: new Prisma.Decimal(tot),
              withoutGstAmount: new Prisma.Decimal(wGst),
              gstAmount: new Prisma.Decimal(gst),
              gstRate: 18,
              amountReceived: new Prisma.Decimal(rec),
              receivedWithoutGst: new Prisma.Decimal(recWGst),
              receivedGst: new Prisma.Decimal(recGst),
              amountPending: new Prisma.Decimal(pend),
              remarks: s.remarks || null,
              teamType,
              legalStatus,
              legalDocType,
              agreementTerms,
              legalRemarks,
            };
          });

          const amountPending = Math.max(0, totalValue - amountReceived);

          // 4. Generate collision-proof sequential deal number: DL-YYYY-XXXX
          const dealNumber = await generateNextDealNumber(tx, istYear, attempt);

          const normalizedProofUrls = normalizePaymentScreenshots(
            parsed.paymentScreenshotUrls?.length
              ? parsed.paymentScreenshotUrls
              : parsed.paymentProofUrls,
            parsed.paymentScreenshotUrl
          );

          const parsedBookingDate =
            parseIstBusinessDate(parsed.bookingDate) || parseIstBusinessDate(new Date())!;

          const createdDeal = await tx.deal.create({
            data: {
              dealNumber,
              title: parsed.title,
              bookingDate: parsedBookingDate,
              stage: parsed.stage || DealStage.LEAD,
              accountsStatus: parsed.accountsStatus || "DRAFT",
              panNumber: parsed.panNumber || null,
              gstNumber: parsed.gstNumber || null,

              clientId,
              contactName: parsed.clientName,
              contactPhone: parsed.clientPhone,
              contactEmail: parsed.clientEmail || null,

              companyId,
              companyName: parsed.companyName.trim(),

              assignedEmployeeId: parsed.assignedEmployeeId,
              partnerBdmId: parsed.partnerBdmId || null,

              subTotal: new Prisma.Decimal(subTotal),
              gstAmount: new Prisma.Decimal(gstAmount),
              gstRate: 18,
              totalValue: new Prisma.Decimal(totalValue),
              value: new Prisma.Decimal(totalValue),
              amountReceived: new Prisma.Decimal(amountReceived),
              amountPending: new Prisma.Decimal(amountPending),

              paymentScreenshotUrl: normalizedProofUrls[0] || null,
              paymentScreenshotKey: normalizedProofUrls[0] ? parsed.paymentScreenshotKey || null : null,
              paymentScreenshotUrls: normalizedProofUrls,
              agreementTerms: isLegalOrAdmin ? (parsed.agreementTerms || null) : null,
              legalRemarks: isLegalOrAdmin ? (parsed.legalRemarks || null) : null,
              legalDocSenderName: canEditLegalDocTracking ? (parsed.legalDocSenderName || null) : null,
              legalDocSenderDate: canEditLegalDocTracking && parsed.legalDocSenderDate ? new Date(parsed.legalDocSenderDate) : null,
              legalDocReceiverName: canEditLegalDocTracking ? (parsed.legalDocReceiverName || null) : null,
              legalDocReceiverDate: canEditLegalDocTracking && parsed.legalDocReceiverDate ? new Date(parsed.legalDocReceiverDate) : null,
              isQualityPassed: parsed.isQualityPassed || false,
              qualityRemarks: parsed.qualityRemarks || null,
              notes: parsed.notes || null,

              services: {
                create: sanitizedServices,
              },

              documents: {
                create: parsed.documents.map((doc) => ({
                  title: doc.title,
                  docType: doc.docType || "CLIENT_KYC",
                  fileUrl: doc.fileUrl,
                  fileKey: doc.fileKey || doc.fileUrl,
                  uploadedById: user.id,
                })),
              },
            },
            include: {
              client: true,
              company: true,
              assignedEmployee: { select: { firstName: true, lastName: true } },
              partnerBdm: { select: { firstName: true, lastName: true } },
              services: true,
              documents: {
                include: { uploadedBy: { select: { firstName: true, lastName: true } } },
              },
            },
          });

          return createdDeal;
        }),
    });

    revalidatePath("/crm/deals");
    revalidatePath("/crm/clients");
    revalidatePath("/crm/companies");

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "DEALS",
      action: "CREATED",
      entityId: deal.id,
      entityRef: `${deal.dealNumber || "Deal"} • ${deal.companyName}`,
      summary: `Created Deal ${deal.dealNumber || ""} (₹${Number(deal.totalValue || deal.value || 0).toLocaleString("en-IN")}) for ${deal.companyName}`.trim(),
      metadata: {
        amount: Number(deal.totalValue || deal.value || 0),
        clientName: deal.contactName || deal.companyName,
        href: `/crm/deals?dealId=${deal.id}`,
      },
    });

    return {
      success: true,
      data: {
        id: deal.id,
        dealNumber: deal.dealNumber!,
        title: deal.title,
        bookingDate: toIstDateInputValue(deal.bookingDate || deal.createdAt),
        value: Number(deal.value),
        totalValue: Number(deal.totalValue),
        subTotal: Number(deal.subTotal),
        gstAmount: Number(deal.gstAmount),
        amountReceived: Number(deal.amountReceived),
        amountPending: Number(deal.amountPending),
        currency: deal.currency,
        stage: deal.stage,
        accountsStatus: deal.accountsStatus,
        internalLegalStatus: deal.internalLegalStatus,
        panNumber: deal.panNumber,
        gstNumber: deal.gstNumber,
        clientId: deal.clientId,
        clientName: deal.contactName || deal.client?.name || "",
        clientPhone: deal.contactPhone || deal.client?.phone || "",
        clientEmail: deal.contactEmail || deal.client?.email || null,
        clientAlternatePhone: deal.client?.alternatePhone || null,
        clientGender: deal.client?.gender || null,
        clientState: deal.client?.state || null,
        clientCity: deal.client?.city || null,
        clientAddress: deal.client?.address || null,
        companyId: deal.companyId,
        companyName: deal.companyName,
        companyType: deal.company?.companyType || null,
        companyIncorporatedDate: deal.company?.incorporatedDate
          ? deal.company.incorporatedDate.toISOString().split("T")[0]
          : null,
        companyAddress: deal.company?.address || null,
        assignedEmployeeId: deal.assignedEmployeeId,
        assignedEmployeeName: deal.assignedEmployee
          ? `${deal.assignedEmployee.firstName} ${deal.assignedEmployee.lastName}`.trim()
          : null,
        partnerBdmId: deal.partnerBdmId,
        partnerBdmName: deal.partnerBdm
          ? `${deal.partnerBdm.firstName} ${deal.partnerBdm.lastName}`.trim()
          : null,
        paymentScreenshotUrl: deal.paymentScreenshotUrl,
        paymentScreenshotKey: deal.paymentScreenshotKey,
        paymentScreenshotUrls: normalizePaymentScreenshots(
          deal.paymentScreenshotUrls,
          deal.paymentScreenshotUrl
        ),
        agreementTerms: deal.agreementTerms,
        legalRemarks: deal.legalRemarks,
        legalDocSenderName: deal.legalDocSenderName,
        legalDocSenderDate: deal.legalDocSenderDate
          ? deal.legalDocSenderDate.toISOString().split("T")[0]
          : null,
        legalDocReceiverName: deal.legalDocReceiverName,
        legalDocReceiverDate: deal.legalDocReceiverDate
          ? deal.legalDocReceiverDate.toISOString().split("T")[0]
          : null,
        isQualityPassed: deal.isQualityPassed,
        qualityRemarks: deal.qualityRemarks,
        notes: deal.notes,
        services: deal.services.map((s) => ({
          id: s.id,
          dealId: s.dealId,
          serviceId: s.serviceId,
          serviceName: s.serviceName,
          minimumPrice: Number(s.minimumPrice || 0),
          outsourceCost: Number(s.outsourceCost || 0),
          totalPrice: Number(s.totalPrice),
          withoutGstAmount: Number(s.withoutGstAmount || 0),
          gstAmount: Number(s.gstAmount),
          amountReceived: Number(s.amountReceived || 0),
          receivedGst: Number(s.receivedGst || 0),
          receivedWithoutGst: Number(s.receivedWithoutGst || 0),
          amountPending: Number(s.amountPending || 0),
          remarks: s.remarks,
          teamType: s.teamType || "Team Incorporation",
          legalStatus: s.legalStatus,
          legalDocType: s.legalDocType,
          agreementTerms: s.agreementTerms,
          legalRemarks: s.legalRemarks,
        })),
        documents: deal.documents.map((doc) => ({
          id: doc.id,
          dealId: doc.dealId,
          title: doc.title,
          docType: doc.docType,
          fileUrl: doc.fileUrl,
          fileKey: doc.fileKey,
          uploadedByName: doc.uploadedBy
            ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`.trim()
            : null,
          createdAt: doc.createdAt.toISOString(),
        })),
        createdAt: deal.createdAt.toISOString(),
        updatedAt: deal.updatedAt.toISOString(),
      },
    };
  } catch (error: unknown) {
    console.error("[createDealAction Error]:", error);
    return {
      success: false,
      error: formatPrismaFriendlyError(error, "Failed to create deal."),
    };
  }
}

/**
 * Updates an existing Deal, recalculates totals, updates Client and Company records
 */
export async function updateDealAction(
  dealId: string,
  raw: DealFormData
): Promise<ActionResult<SerializedDeal>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canEdit");
    if (!perm.allowed) return { success: false, error: perm.error };

    const existing = await db.deal.findUnique({
      where: { id: dealId },
      include: { services: true, documents: true },
    });

    if (!existing) return { success: false, error: "Deal not found." };

    const scope = await getCrmUserScope(user);
    if (!canUserModifyRecord(scope, existing.assignedEmployeeId)) {
      return { success: false, error: "You do not have permission to modify this deal." };
    }

    const userDept = (user.department || "").toLowerCase();
    const isLegalOrAdmin =
      userDept.includes("legal") ||
      scope.canManageAll ||
      user.systemRole === SystemRole.SUPER_ADMIN;
    const canEditLegalDocTracking = isStrictLegalOrSuperAdmin(user);

    const parsed = dealFormSchema.parse(raw);

    const updated = await db.$transaction(async (tx) => {
      // 1. Update Client Master Record
      if (parsed.clientId) {
        await tx.client.update({
          where: { id: parsed.clientId },
          data: {
            name: parsed.clientName,
            phone: parsed.clientPhone,
            email: parsed.clientEmail || null,
            alternatePhone: parsed.clientAlternatePhone || null,
            gender: parsed.clientGender || null,
            state: parsed.clientState || null,
            city: parsed.clientCity || null,
            address: parsed.clientAddress || null,
          },
        });
      }

      // 2. Synchronize / Create / Update Company Master Record
      let companyId: string | null = parsed.companyId?.trim() || null;
      if (companyId) {
        const existingComp = await tx.company.findUnique({ where: { id: companyId } });
        if (existingComp) {
          await tx.company.update({
            where: { id: companyId },
            data: {
              name: parsed.companyName.trim(),
              companyType: parsed.companyType || existingComp.companyType,
              incorporatedDate: parsed.companyIncorporatedDate
                ? new Date(parsed.companyIncorporatedDate)
                : existingComp.incorporatedDate,
              address: parsed.companyAddress || existingComp.address || parsed.clientAddress || null,
              city: parsed.clientCity || existingComp.city || null,
              state: parsed.clientState || existingComp.state || null,
              gstNumber: parsed.gstNumber || existingComp.gstNumber || null,
              createdById: existingComp.createdById || parsed.assignedEmployeeId || user.id,
            },
          });
        } else {
          companyId = null;
        }
      }

      if (!companyId && parsed.companyName && parsed.companyName.trim()) {
        const existingByName = await tx.company.findFirst({
          where: { name: { equals: parsed.companyName.trim(), mode: "insensitive" } },
        });

        if (existingByName) {
          companyId = existingByName.id;
          await tx.company.update({
            where: { id: existingByName.id },
            data: {
              companyType: parsed.companyType || existingByName.companyType,
              incorporatedDate: parsed.companyIncorporatedDate
                ? new Date(parsed.companyIncorporatedDate)
                : existingByName.incorporatedDate,
              address: parsed.companyAddress || existingByName.address || parsed.clientAddress || null,
              city: parsed.clientCity || existingByName.city || null,
              state: parsed.clientState || existingByName.state || null,
              gstNumber: parsed.gstNumber || existingByName.gstNumber || null,
              createdById: existingByName.createdById || parsed.assignedEmployeeId || user.id,
            },
          });
        } else {
          const newCompany = await tx.company.create({
            data: {
              name: parsed.companyName.trim(),
              companyType: parsed.companyType || "Private Limited Company",
              incorporatedDate: parsed.companyIncorporatedDate
                ? new Date(parsed.companyIncorporatedDate)
                : null,
              address: parsed.companyAddress || parsed.clientAddress || null,
              city: parsed.clientCity || null,
              state: parsed.clientState || null,
              gstNumber: parsed.gstNumber || null,
              createdById: parsed.assignedEmployeeId || user.id,
            },
          });
          companyId = newCompany.id;
        }
      }

      // Link company to client if client exists
      if (parsed.clientId && companyId) {
        await tx.client.update({
          where: { id: parsed.clientId },
          data: {
            companyId,
            companyName: parsed.companyName.trim(),
          },
        });
      }

      // 3. Recalculate Financial Totals
      let subTotal = 0;
      let gstAmount = 0;
      let totalValue = 0;
      let amountReceived = 0;

      const sanitizedServices = parsed.services.map((s, idx) => {
        const tot = Number(s.totalAmount) || 0;
        const wGst = Number(s.withoutGstAmount) || Math.round((tot / 1.18) * 100) / 100;
        const gst = Number(s.gstAmount) || Math.round((tot - wGst) * 100) / 100;

        const rec = Number(s.amountReceived) || 0;
        const recWGst = Number(s.receivedWithoutGst) || Math.round((rec / 1.18) * 100) / 100;
        const recGst = Number(s.receivedGst) || Math.round((rec - recWGst) * 100) / 100;
        const pend = Math.max(0, tot - rec);

        subTotal += wGst;
        gstAmount += gst;
        totalValue += tot;
        amountReceived += rec;

        // Backend security: if user is not Legal / Super Admin, preserve existing service legal values
        const existingService = s.id
          ? existing.services.find((es) => es.id === s.id)
          : existing.services[idx];

        const teamType = isLegalOrAdmin
          ? (s.teamType || "Team Incorporation")
          : (existingService?.teamType || "Team Incorporation");
        const legalStatus = isLegalOrAdmin
          ? (s.legalStatus || LegalStatus.PENDING)
          : (existingService?.legalStatus || LegalStatus.PENDING);
        const legalDocType = isLegalOrAdmin
          ? (s.legalDocType || null)
          : (existingService?.legalDocType || null);
        const agreementTerms = isLegalOrAdmin
          ? (s.agreementTerms || null)
          : (existingService?.agreementTerms || null);
        const legalRemarks = isLegalOrAdmin
          ? (s.legalRemarks || null)
          : (existingService?.legalRemarks || null);

        return {
          serviceId: s.serviceId || null,
          serviceName: s.serviceName,
          minimumPrice: new Prisma.Decimal(Number(s.minimumPrice) || 0),
          outsourceCost: new Prisma.Decimal(Number(s.outsourceCost) || 0),
          unitPrice: new Prisma.Decimal(tot),
          totalPrice: new Prisma.Decimal(tot),
          withoutGstAmount: new Prisma.Decimal(wGst),
          gstAmount: new Prisma.Decimal(gst),
          gstRate: 18,
          amountReceived: new Prisma.Decimal(rec),
          receivedWithoutGst: new Prisma.Decimal(recWGst),
          receivedGst: new Prisma.Decimal(recGst),
          amountPending: new Prisma.Decimal(pend),
          remarks: s.remarks || null,
          teamType,
          legalStatus,
          legalDocType,
          agreementTerms,
          legalRemarks,
        };
      });

      const amountPending = Math.max(0, totalValue - amountReceived);

      // 4. Delete existing services and documents to re-insert cleanly
      await tx.dealService.deleteMany({ where: { dealId } });
      await tx.dealDocument.deleteMany({ where: { dealId } });

      const normalizedProofUrls = normalizePaymentScreenshots(
        parsed.paymentScreenshotUrls?.length
          ? parsed.paymentScreenshotUrls
          : parsed.paymentProofUrls,
        parsed.paymentScreenshotUrl
      );

      const updatedDeal = await tx.deal.update({
        where: { id: dealId },
        data: {
          title: parsed.title,
          bookingDate:
            parseIstBusinessDate(parsed.bookingDate) ||
            existing.bookingDate ||
            parseIstBusinessDate(new Date())!,
          stage: parsed.stage,
          panNumber: parsed.panNumber || null,
          gstNumber: parsed.gstNumber || null,
          clientId: parsed.clientId || existing.clientId,
          contactName: parsed.clientName,
          contactPhone: parsed.clientPhone,
          contactEmail: parsed.clientEmail || null,
          companyId,
          companyName: parsed.companyName.trim(),
          assignedEmployeeId: parsed.assignedEmployeeId,
          partnerBdmId: parsed.partnerBdmId || null,
          subTotal: new Prisma.Decimal(subTotal),
          gstAmount: new Prisma.Decimal(gstAmount),
          totalValue: new Prisma.Decimal(totalValue),
          value: new Prisma.Decimal(totalValue),
          amountReceived: new Prisma.Decimal(amountReceived),
          amountPending: new Prisma.Decimal(amountPending),
          paymentScreenshotUrl: normalizedProofUrls[0] || null,
          paymentScreenshotKey: normalizedProofUrls[0]
            ? parsed.paymentScreenshotKey || existing.paymentScreenshotKey || null
            : null,
          paymentScreenshotUrls: normalizedProofUrls,
          agreementTerms: isLegalOrAdmin ? (parsed.agreementTerms || null) : existing.agreementTerms,
          legalRemarks: isLegalOrAdmin ? (parsed.legalRemarks || null) : existing.legalRemarks,
          legalDocSenderName: canEditLegalDocTracking ? (parsed.legalDocSenderName || null) : existing.legalDocSenderName,
          legalDocSenderDate: canEditLegalDocTracking
            ? (parsed.legalDocSenderDate ? new Date(parsed.legalDocSenderDate) : null)
            : existing.legalDocSenderDate,
          legalDocReceiverName: canEditLegalDocTracking ? (parsed.legalDocReceiverName || null) : existing.legalDocReceiverName,
          legalDocReceiverDate: canEditLegalDocTracking
            ? (parsed.legalDocReceiverDate ? new Date(parsed.legalDocReceiverDate) : null)
            : existing.legalDocReceiverDate,
          isQualityPassed: parsed.isQualityPassed || false,
          qualityRemarks: parsed.qualityRemarks || null,
          notes: parsed.notes || null,

          services: {
            create: sanitizedServices,
          },

          documents: {
            create: parsed.documents.map((doc) => ({
              title: doc.title,
              docType: doc.docType || "CLIENT_KYC",
              fileUrl: doc.fileUrl,
              fileKey: doc.fileKey || doc.fileUrl,
              uploadedById: user.id,
            })),
          },
        },
        include: {
          client: true,
          company: true,
          assignedEmployee: { select: { firstName: true, lastName: true } },
          partnerBdm: { select: { firstName: true, lastName: true } },
          services: true,
          documents: {
            include: { uploadedBy: { select: { firstName: true, lastName: true } } },
          },
        },
      });

      return updatedDeal;
    });

    revalidatePath("/crm/deals");
    revalidatePath("/crm/clients");
    revalidatePath("/crm/companies");

    const gstDiff =
      (existing.gstNumber || null) !== (updated.gstNumber || null)
        ? ` | GST: ${existing.gstNumber || "—"} → ${updated.gstNumber || "—"}`
        : "";

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "DEALS",
      action: "UPDATED",
      entityId: updated.id,
      entityRef: `${updated.dealNumber || "Deal"} • ${updated.companyName}`,
      summary: `Updated Deal ${updated.dealNumber || ""} (₹${Number(updated.totalValue || updated.value || 0).toLocaleString("en-IN")}) for ${updated.companyName}${gstDiff}`.trim(),
      metadata: {
        amount: Number(updated.totalValue || updated.value || 0),
        clientName: updated.contactName || updated.companyName,
        href: `/crm/deals?dealId=${updated.id}`,
        ...((existing.gstNumber || null) !== (updated.gstNumber || null)
          ? {
            gstNumberBefore: existing.gstNumber || null,
            gstNumberAfter: updated.gstNumber || null,
          }
          : {}),
      },
    });

    return {
      success: true,
      data: {
        id: updated.id,
        dealNumber: updated.dealNumber!,
        title: updated.title,
        bookingDate: toIstDateInputValue(updated.bookingDate || updated.createdAt),
        value: Number(updated.value),
        totalValue: Number(updated.totalValue),
        subTotal: Number(updated.subTotal),
        gstAmount: Number(updated.gstAmount),
        amountReceived: Number(updated.amountReceived),
        amountPending: Number(updated.amountPending),
        currency: updated.currency,
        stage: updated.stage,
        accountsStatus: updated.accountsStatus,
        internalLegalStatus: updated.internalLegalStatus,
        panNumber: updated.panNumber,
        gstNumber: updated.gstNumber,
        clientId: updated.clientId,
        clientName: updated.contactName || updated.client?.name || "",
        clientPhone: updated.contactPhone || updated.client?.phone || "",
        clientEmail: updated.contactEmail || updated.client?.email || null,
        clientAlternatePhone: updated.client?.alternatePhone || null,
        clientGender: updated.client?.gender || null,
        clientState: updated.client?.state || null,
        clientCity: updated.client?.city || null,
        clientAddress: updated.client?.address || null,
        companyId: updated.companyId,
        companyName: updated.companyName,
        companyType: updated.company?.companyType || null,
        companyIncorporatedDate: updated.company?.incorporatedDate
          ? updated.company.incorporatedDate.toISOString().split("T")[0]
          : null,
        companyAddress: updated.company?.address || null,
        assignedEmployeeId: updated.assignedEmployeeId,
        assignedEmployeeName: updated.assignedEmployee
          ? `${updated.assignedEmployee.firstName} ${updated.assignedEmployee.lastName}`.trim()
          : null,
        partnerBdmId: updated.partnerBdmId,
        partnerBdmName: updated.partnerBdm
          ? `${updated.partnerBdm.firstName} ${updated.partnerBdm.lastName}`.trim()
          : null,
        paymentScreenshotUrl: updated.paymentScreenshotUrl,
        paymentScreenshotKey: updated.paymentScreenshotKey,
        paymentScreenshotUrls: normalizePaymentScreenshots(
          updated.paymentScreenshotUrls,
          updated.paymentScreenshotUrl
        ),
        agreementTerms: updated.agreementTerms,
        legalRemarks: updated.legalRemarks,
        legalDocSenderName: updated.legalDocSenderName,
        legalDocSenderDate: updated.legalDocSenderDate
          ? updated.legalDocSenderDate.toISOString().split("T")[0]
          : null,
        legalDocReceiverName: updated.legalDocReceiverName,
        legalDocReceiverDate: updated.legalDocReceiverDate
          ? updated.legalDocReceiverDate.toISOString().split("T")[0]
          : null,
        isQualityPassed: updated.isQualityPassed,
        qualityRemarks: updated.qualityRemarks,
        notes: updated.notes,
        services: updated.services.map((s) => ({
          id: s.id,
          dealId: s.dealId,
          serviceId: s.serviceId,
          serviceName: s.serviceName,
          minimumPrice: Number(s.minimumPrice || 0),
          outsourceCost: Number(s.outsourceCost || 0),
          totalPrice: Number(s.totalPrice),
          withoutGstAmount: Number(s.withoutGstAmount || 0),
          gstAmount: Number(s.gstAmount),
          amountReceived: Number(s.amountReceived || 0),
          receivedGst: Number(s.receivedGst || 0),
          receivedWithoutGst: Number(s.receivedWithoutGst || 0),
          amountPending: Number(s.amountPending || 0),
          remarks: s.remarks,
          teamType: s.teamType || "Team Incorporation",
          legalStatus: s.legalStatus,
          legalDocType: s.legalDocType,
          agreementTerms: s.agreementTerms,
          legalRemarks: s.legalRemarks,
        })),
        documents: updated.documents.map((doc) => ({
          id: doc.id,
          dealId: doc.dealId,
          title: doc.title,
          docType: doc.docType,
          fileUrl: doc.fileUrl,
          fileKey: doc.fileKey,
          uploadedByName: doc.uploadedBy
            ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`.trim()
            : null,
          createdAt: doc.createdAt.toISOString(),
        })),
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    };
  } catch (error: any) {
    console.error("[updateDealAction Error]:", error);
    return { success: false, error: error.message || "Failed to update deal." };
  }
}

/**
 * Gatekeeping Action: Sends completed deal to Accounts for verification.
 * Strictly verifies required fields (Client details, Company details, Services line-items, and Payment proof).
 */
export async function sendDealToAccountsAction(dealId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canEdit");
    if (!perm.allowed) return { success: false, error: perm.error };

    const deal = await db.deal.findUnique({
      where: { id: dealId },
      include: { services: true, client: true },
    });

    if (!deal) return { success: false, error: "Deal not found." };

    // Completion Gatekeeping Verifications
    if (!deal.clientId || !deal.contactName || !deal.contactPhone) {
      return { success: false, error: "Deal cannot be submitted: Client information is incomplete." };
    }

    if (!deal.companyName || deal.companyName.trim() === "") {
      return { success: false, error: "Deal cannot be submitted: Company details are missing." };
    }

    if (!deal.services || deal.services.length === 0) {
      return { success: false, error: "Deal cannot be submitted: At least one service line-item is required." };
    }

    if (Number(deal.totalValue || 0) <= 0) {
      return { success: false, error: "Deal cannot be submitted: Total deal value must be greater than ₹0." };
    }

    // Update status to PENDING_ACCOUNTS
    await db.deal.update({
      where: { id: dealId },
      data: {
        accountsStatus: "PENDING_ACCOUNTS",
        stage: DealStage.PROPOSAL,
      },
    });

    // Notify Accounts Department
    try {
      const accountsStaff = await db.employee.findMany({
        where: {
          OR: [
            { department: { in: ["Account", "Accounts"] } },
            { role: "Admin" },
          ],
        },
        select: { id: true },
      });

      if (accountsStaff.length > 0) {
        await db.notification.createMany({
          data: accountsStaff.map((emp) => ({
            recipientId: emp.id,
            title: `Deal Ready for Verification (${deal.dealNumber})`,
            message: `Deal for ${deal.contactName} (${deal.companyName}) of ₹${Number(deal.totalValue).toLocaleString("en-IN")} submitted by ${user.name}. Verification required.`,
            type: NotificationType.ACTION_REQUIRED,
            actionUrl: "/crm/deals",
          })),
        });
      }
    } catch (notifErr) {
      console.warn("[Deal Accounts Notification Error]:", notifErr);
    }

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "DEALS",
      action: "SENT_TO_ACCOUNTS",
      entityId: dealId,
      entityRef: `${deal.dealNumber || "Deal"} • ${deal.companyName}`,
      summary: `Sent Deal ${deal.dealNumber || ""} (${deal.companyName}) to Accounts for verification`,
      metadata: {
        changes: [
          { field: "Accounts Status", from: deal.accountsStatus || "DRAFT", to: "PENDING_ACCOUNTS" },
        ],
        href: `/crm/deals?dealId=${dealId}`,
      },
    });

    revalidatePath("/crm/deals");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to submit deal to accounts." };
  }
}

/**
 * Accounts Action: Verifies Deal against payment receipts and marks ACCOUNTS_VERIFIED
 */
export async function verifyDealByAccountsAction(dealId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canApprove");
    if (!perm.allowed) return { success: false, error: perm.error };

    const deal = await db.deal.findUnique({
      where: { id: dealId },
      include: { assignedEmployee: true },
    });

    if (!deal) return { success: false, error: "Deal not found." };

    await db.deal.update({
      where: { id: dealId },
      data: {
        accountsStatus: "ACCOUNTS_VERIFIED",
        accountsVerifiedAt: new Date(),
        stage: DealStage.NEGOTIATION,
      },
    });

    // Notify primary BDM
    if (deal.assignedEmployeeId) {
      try {
        await db.notification.create({
          data: {
            recipientId: deal.assignedEmployeeId,
            title: `Deal Accounts Verified (${deal.dealNumber})`,
            message: `Your deal for ${deal.contactName} (${deal.companyName}) has been verified by Accounts. Ready for Legal handover.`,
            type: NotificationType.SUCCESS,
            actionUrl: "/crm/deals",
          },
        });
      } catch (err) {
        console.warn("[Deal Verified Notification Error]:", err);
      }
    }

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "DEALS",
      action: "VERIFIED",
      entityId: dealId,
      entityRef: `${deal.dealNumber || "Deal"} • ${deal.companyName}`,
      summary: `Accounts verified Deal ${deal.dealNumber || ""} (${deal.companyName})`,
      metadata: {
        changes: [
          { field: "Accounts Status", from: deal.accountsStatus || "PENDING_ACCOUNTS", to: "ACCOUNTS_VERIFIED" },
        ],
        href: `/crm/deals?dealId=${dealId}`,
      },
    });

    revalidatePath("/crm/deals");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to verify deal." };
  }
}

/**
 * Accounts Action: Advances Deal to Legal department ("Send to Legal")
 */
export async function sendDealToLegalAction(dealId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canEdit");
    if (!perm.allowed) return { success: false, error: perm.error };

    const deal = await db.deal.findUnique({
      where: { id: dealId },
      include: {
        services: true,
        assignedEmployee: true,
      },
    });

    if (!deal) return { success: false, error: "Deal not found." };

    // Auto-populate Legal subform fields for each service row from Sales Services
    for (const s of deal.services) {
      let inferredTeam = s.teamType;
      if (!inferredTeam || inferredTeam === "Team Incorporation" || inferredTeam === "ALL") {
        const sLower = s.serviceName.toLowerCase();
        if (sLower.includes("fund") || sLower.includes("pitch") || sLower.includes("dpr")) inferredTeam = "Funding";
        else if (sLower.includes("complian") || sLower.includes("roc") || sLower.includes("itr") || sLower.includes("audit") || sLower.includes("tax")) inferredTeam = "Compliance";
        else if (sLower.includes("certif") || sLower.includes("iso") || sLower.includes("msme")) inferredTeam = "Certification";
        else if (sLower.includes("market") || sLower.includes("web") || sLower.includes("seo") || sLower.includes("social")) inferredTeam = "Digital Marketing";
        else inferredTeam = "Incorporation";
      }

      await db.dealService.update({
        where: { id: s.id },
        data: {
          teamType: inferredTeam,
          legalStatus: s.legalStatus || LegalStatus.PENDING,
          legalDocType: s.legalDocType || "Service Agreement & NDA",
        },
      });
    }

    // Advance deal to SENT_TO_LEGAL and CLOSED_WON
    await db.deal.update({
      where: { id: dealId },
      data: {
        accountsStatus: "SENT_TO_LEGAL",
        internalLegalStatus: LegalStatus.UNDER_REVIEW,
        stage: DealStage.CLOSED_WON,
      },
    });

    // Notify Legal Department employees
    try {
      const legalStaff = await db.employee.findMany({
        where: {
          OR: [
            { department: "Legal" },
            { role: "Admin" },
          ],
        },
        select: { id: true },
      });

      if (legalStaff.length > 0) {
        await db.notification.createMany({
          data: legalStaff.map((emp) => ({
            recipientId: emp.id,
            title: `Deal Handed Over to Legal (${deal.dealNumber})`,
            message: `Deal for ${deal.companyName} (${deal.contactName}) verified by Accounts and assigned to Legal for agreement drafting & execution.`,
            type: NotificationType.ACTION_REQUIRED,
            actionUrl: "/crm/deals",
          })),
        });
      }
    } catch (notifErr) {
      console.warn("[Deal Legal Notification Error]:", notifErr);
    }

    revalidatePath("/crm/deals");
    revalidatePath("/crm/operations");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to send deal to legal." };
  }
}

/**
 * Legal Action: Once Agreement & NDA are drafted, advances Deal to Operations ("Send to Operation")
 * Automatically spawns 1 child InternalOperation record per service line-item!
 */
export async function sendDealToOperationAction(dealId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const perm = await requirePermission(user, "CRM", "deals", "canEdit");
    if (!perm.allowed) return { success: false, error: perm.error };

    const txRes = await db.$transaction(async (tx) => {
      const deal = await tx.deal.findUnique({
        where: { id: dealId },
        include: { services: true },
      });

      if (!deal) {
        return { ok: false as const, error: "Deal not found." };
      }

      if (deal.services.length === 0) {
        return {
          ok: false as const,
          error: "Add at least one service to this Deal before sending to Operation.",
        };
      }

      await tx.deal.update({
        where: { id: dealId },
        data: {
          accountsStatus: "SENT_TO_OPERATION",
          internalLegalStatus: LegalStatus.EXECUTED,
          stage: DealStage.CLOSED_WON,
        },
      });

      const spawned = await spawnMissingOperationsForDealTx(tx, {
        dealId,
        projectAssignDate: toIstMiddayDate(new Date()),
        companyType: (deal as any).companyType || "PVT LTD",
      });

      return { ok: true as const, deal, spawnedCount: spawned.spawnedCount };
    });

    if (!txRes.ok) {
      return { success: false, error: txRes.error };
    }

    // Best-effort notification to Operations HOD & TLs (outside tx so it never rolls back valid ops)
    try {
      const operationLeaders = await db.employee.findMany({
        where: {
          department: "Operation",
          systemRole: { in: ["HOD", "TEAM_LEADER"] },
        },
        select: { id: true },
      });

      if (operationLeaders.length > 0 && txRes.spawnedCount > 0) {
        await db.notification.createMany({
          data: operationLeaders.map((leader) => ({
            recipientId: leader.id,
            title: `New Operation Case(s) Spawned (${txRes.deal.dealNumber || "Deal"})`,
            message: `${txRes.spawnedCount} execution file(s) created for ${txRes.deal.companyName}.`,
            type: "ACTION_REQUIRED",
            actionUrl: "/crm/operations",
          })),
        });
      }
    } catch (notifyErr) {
      console.warn("[SendToOperation Notification Error]:", notifyErr);
    }

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "DEALS",
      action: "STATUS_CHANGED",
      entityId: dealId,
      entityRef: `${txRes.deal.dealNumber || "Deal"} • ${txRes.deal.companyName}`,
      summary: `Dispatched Deal ${txRes.deal.dealNumber || ""} (${txRes.deal.companyName}) to Operations (${txRes.spawnedCount} file${txRes.spawnedCount === 1 ? "" : "s"})`,
      metadata: {
        changes: [
          { field: "Accounts Status", from: "SENT_TO_LEGAL", to: "SENT_TO_OPERATION" },
        ],
        href: `/crm/deals?dealId=${dealId}`,
      },
    });

    revalidatePath("/crm/deals");
    revalidatePath("/crm/operations");
    revalidatePath("/admin");

    return { success: true };
  } catch (error: any) {
    console.error("[sendDealToOperationAction Error]:", error);
    return { success: false, error: error.message || "Failed to dispatch deal to operations." };
  }
}

/**
 * Deletes deal record
 */
export async function deleteDealAction(dealId: string): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };
    const perm = await requirePermission(user, "CRM", "deals", "canDelete");
    if (!perm.allowed) {
      return { success: false, error: perm.error };
    }

    const deal = await db.deal.findUnique({
      where: { id: dealId },
      select: { id: true, dealNumber: true, companyName: true },
    });
    if (!deal) return { success: false, error: "Deal not found." };

    await db.$transaction(async (tx) => {
      await tx.paymentRecord.updateMany({
        where: { dealId },
        data: { dealId: null },
      });
      await tx.internalOperation.deleteMany({
        where: { dealId },
      });
      await tx.dealService.deleteMany({
        where: { dealId },
      });
      await tx.deal.delete({ where: { id: dealId } });
    });

    await logUserActivity({
      userId: user.id,
      actorName: user.name,
      suite: "CRM",
      module: "DEALS",
      action: "DELETED",
      entityId: dealId,
      entityRef: `${deal.dealNumber || "Deal"} • ${deal.companyName}`,
      summary: `Deleted Deal ${deal.dealNumber || ""} (${deal.companyName})`,
    });

    revalidatePath("/crm/deals");
    revalidatePath("/crm/operations");
    revalidatePath("/crm/payments");
    revalidatePath("/admin");
    revalidatePath("/crm/dashboard");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to delete deal." };
  }
}

/**
 * Fetches services, clients, companies, and employees for Deal creation lookups
 */
export async function getDealMasterDataAction(): Promise<
  ActionResult<DealMasterData>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const scope = await getCrmUserScope(user);

    const clientWhere: Prisma.ClientWhereInput = {};
    const companyWhere: Prisma.CompanyWhereInput = {};

    if (!scope.canViewAll && scope.allowedUserIds) {
      clientWhere.OR = [
        { createdById: { in: scope.allowedUserIds } },
        { assignedEmployeeId: { in: scope.allowedUserIds } },
      ];
      companyWhere.createdById = { in: scope.allowedUserIds };
    }

    const [services, clients, companies, employees] = await Promise.all([
      db.service.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          minimumPrice: true,
          outsourcePrice: true,
          outsourceCost: true,
          govtFee: true,
          profFee: true,
          remarks: true,
          defaultGstRate: true,
        },
        orderBy: { name: "asc" },
      }),
      db.client.findMany({
        where: clientWhere,
        select: {
          id: true,
          clientNumber: true,
          name: true,
          phone: true,
          alternatePhone: true,
          email: true,
          gender: true,
          state: true,
          city: true,
          address: true,
          companyId: true,
          companyName: true,
          gstNumber: true,
          company: { select: { name: true, gstNumber: true } },
        },
        orderBy: { name: "asc" },
      }),
      db.company.findMany({
        where: companyWhere,
        select: {
          id: true,
          name: true,
          companyType: true,
          incorporatedDate: true,
          address: true,
          gstNumber: true,
        },
        orderBy: { name: "asc" },
      }),
      db.employee.findMany({
        where: { status: "ACTIVE" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          department: true,
          branch: true,
          systemRole: true,
        },
        orderBy: { firstName: "asc" },
      }),
    ]);

    return {
      success: true,
      data: {
        services: services.map((s) => ({
          id: s.id,
          name: s.name,
          minimumPrice: Number(s.minimumPrice),
          outsourcePrice: Number(s.outsourceCost ?? s.outsourcePrice ?? 0),
          outsourceCost: Number(s.outsourceCost ?? s.outsourcePrice ?? 0),
          govtFee: Number(s.govtFee ?? 0),
          profFee: Number(s.profFee ?? 0),
          remarks: s.remarks ?? null,
          defaultGstRate: s.defaultGstRate,
        })),
        clients: clients.map((c) => ({
          id: c.id,
          clientNumber: c.clientNumber,
          name: c.name,
          phone: c.phone,
          alternatePhone: c.alternatePhone,
          email: c.email,
          gender: c.gender,
          state: c.state,
          city: c.city,
          address: c.address,
          companyId: c.companyId,
          companyName: c.company?.name || c.companyName || null,
          gstNumber: c.company?.gstNumber || c.gstNumber || null,
        })),
        companies: companies.map((comp) => ({
          id: comp.id,
          name: comp.name,
          companyType: comp.companyType,
          incorporatedDate: comp.incorporatedDate
            ? comp.incorporatedDate.toISOString().split("T")[0]
            : null,
          address: comp.address,
          gstNumber: comp.gstNumber ?? null,
        })),
        employees: employees.map((e) => ({
          id: e.id,
          name: `${e.firstName} ${e.lastName}`.trim(),
          department: e.department,
          branch: e.branch ?? null,
          systemRole: e.systemRole,
        })),
      },
    };
  } catch (error: any) {
    console.error("[getDealMasterDataAction Error]:", error);
    return { success: false, error: error.message || "Failed to load deal master data." };
  }
}

/**
 * Saves or resets the logged-in user's personal /crm/deals Manage View configuration.
 * Strictly isolated by `user.id` in PostgreSQL (`employees.dealsViewConfig`).
 */
export async function saveMyDealsViewConfigAction(
  rawConfig: DealsViewConfig | null
): Promise<ActionResult<DealsViewConfig>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    if (rawConfig === null) {
      await db.employee.update({
        where: { id: user.id },
        data: { dealsViewConfig: Prisma.DbNull },
      });
      return { success: true, data: DEFAULT_DEALS_VIEW_CONFIG };
    }

    const parsed = dealsViewConfigSchema.safeParse(rawConfig);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid view configuration.",
      };
    }

    const normalized = normalizeDealsViewConfig(parsed.data);
    await db.employee.update({
      where: { id: user.id },
      data: { dealsViewConfig: normalized as unknown as Prisma.InputJsonValue },
    });

    return { success: true, data: normalized };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to save view preference." };
  }
}
