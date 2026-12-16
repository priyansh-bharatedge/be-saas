import { Prisma } from "@prisma/client";
import type { AuthUser } from "@/lib/auth/session";
import { normalizeTeamType, SerializedOperation } from "@/lib/validations/operation";
import { normalizePaymentScreenshots } from "@/lib/validations/payment";

export const OPERATION_FULL_INCLUDE = {
  deal: {
    select: {
      id: true,
      dealNumber: true,
      title: true,
      contactName: true,
      contactPhone: true,
      contactEmail: true,
      companyName: true,
      panNumber: true,
      gstNumber: true,
      state: true,
      notes: true,
      legalRemarks: true,
      qualityRemarks: true,
      bookingDate: true,
      totalValue: true,
      value: true,
      paymentScreenshotUrl: true,
      paymentScreenshotUrls: true,
      createdAt: true,
      client: {
        select: {
          email: true,
          phone: true,
          alternatePhone: true,
          panNumber: true,
          gstNumber: true,
          city: true,
          state: true,
          company: {
            select: {
              companyType: true,
              panNumber: true,
              gstNumber: true,
              city: true,
              state: true,
            },
          },
        },
      },
      company: {
        select: {
          companyType: true,
          panNumber: true,
          gstNumber: true,
          city: true,
          state: true,
        },
      },
      assignedEmployee: {
        select: { firstName: true, lastName: true, branch: true },
      },
      partnerBdm: {
        select: { firstName: true, lastName: true, branch: true },
      },
    },
  },
  dealService: {
    select: {
      totalPrice: true,
      withoutGstAmount: true,
      gstAmount: true,
      remarks: true,
    },
  },
  assignedTl: { select: { id: true, firstName: true, lastName: true, branch: true } },
  assignedTm: {
    select: { id: true, firstName: true, lastName: true, reportingManagerId: true, branch: true },
  },
  caCs1: { select: { id: true, firstName: true, lastName: true } },
  caCs2: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.InternalOperationInclude;

export type OperationWithRelations = Prisma.InternalOperationGetPayload<{
  include: typeof OPERATION_FULL_INCLUDE;
}>;

export interface OperationRbacFlags {
  userId: string;
  isSalesBlocked: boolean;
  isSuperAdmin: boolean;
  isQualityUser: boolean;
  isLegalUser: boolean;
  isOperationHod: boolean;
  isOperationTl: boolean;
  canReadAll: boolean;
  canManageAll: boolean;
  canAssignStaff: boolean;
}

export function getOperationRbacFlags(user: AuthUser): OperationRbacFlags {
  const userDept = (user.department || "").toLowerCase().trim();
  const isSuperAdmin =
    user.role === "Admin" ||
    user.systemRole === "SUPER_ADMIN" ||
    user.systemRole === "ADMIN";
  const isSalesBlocked = !isSuperAdmin && userDept.includes("sales");
  const isQualityUser = userDept.includes("quality") || isSuperAdmin;
  const isLegalUser = userDept.includes("legal") || isSuperAdmin;
  const isOperationHod =
    (userDept.includes("operation") && user.systemRole === "HOD") || isSuperAdmin;
  const isOperationTl =
    (userDept.includes("operation") &&
      (user.systemRole === "TEAM_LEADER" || user.systemRole === "HOD")) ||
    user.systemRole === "TEAM_LEADER";
  const canAssignStaff =
    isSuperAdmin ||
    isOperationHod ||
    (userDept.includes("operation") && user.systemRole !== "TEAM_MEMBER") ||
    user.systemRole === "TEAM_LEADER";

  return {
    userId: user.id,
    isSalesBlocked,
    isSuperAdmin,
    isQualityUser,
    isLegalUser,
    isOperationHod,
    isOperationTl,
    canReadAll: isSuperAdmin || isOperationHod || isQualityUser || isLegalUser,
    canManageAll: isSuperAdmin || isOperationHod,
    canAssignStaff,
  };
}

export function isUserAssignedToOperation(
  flags: OperationRbacFlags,
  op: Pick<
    OperationWithRelations,
    "assignedTlId" | "assignedTmId" | "caCs1Id" | "caCs2Id" | "assignedEmployeeIds"
  > & { assignedTm?: { reportingManagerId?: string | null } | null }
): boolean {
  if (
    op.assignedTlId === flags.userId ||
    op.assignedTmId === flags.userId ||
    op.caCs1Id === flags.userId ||
    op.caCs2Id === flags.userId ||
    (op.assignedEmployeeIds || []).includes(flags.userId)
  ) {
    return true;
  }

  if (flags.isOperationTl && op.assignedTm?.reportingManagerId === flags.userId) {
    return true;
  }

  return false;
}

export function canUserReadOperation(
  flags: OperationRbacFlags,
  op: OperationWithRelations
): boolean {
  if (flags.isSalesBlocked) return false;
  if (flags.canReadAll) return true;
  return isUserAssignedToOperation(flags, op);
}

export function canUserEditOperation(
  flags: OperationRbacFlags,
  op: OperationWithRelations
): boolean {
  if (flags.isSalesBlocked) return false;
  if (flags.canManageAll) return true;
  return isUserAssignedToOperation(flags, op);
}

export function extractEmployeeIdsFromWorkflow(
  workflowData: Record<string, any> | null | undefined,
  extraIds: (string | null | undefined)[]
): string[] {
  const ids = new Set<string>();

  extraIds.forEach((id) => {
    if (id && typeof id === "string" && id.trim()) {
      ids.add(id.trim());
    }
  });

  if (!workflowData || typeof workflowData !== "object") {
    return Array.from(ids);
  }

  function scan(obj: any) {
    if (!obj || typeof obj !== "object") return;
    if (Array.isArray(obj)) {
      obj.forEach((item) => scan(item));
      return;
    }

    for (const key of Object.keys(obj)) {
      const val = obj[key];
      if (
        (key === "employeeId" ||
          key === "assigneeId" ||
          key === "assignedEmployeeId" ||
          key === "nameEmployeeId") &&
        typeof val === "string" &&
        val.trim()
      ) {
        ids.add(val.trim());
      } else if (typeof val === "object") {
        scan(val);
      }
    }
  }

  scan(workflowData);
  return Array.from(ids);
}

export function serializeOperationRecord(r: OperationWithRelations): SerializedOperation {
  const dealVal = r.deal.totalValue
    ? Number(r.deal.totalValue)
    : Number(r.deal.value || 0);
  const wf = (r.workflowData as Record<string, any>) || {};
  const companyRel = r.deal.company || r.deal.client?.company || null;
  const primaryBdmName = r.deal.assignedEmployee
    ? `${r.deal.assignedEmployee.firstName} ${r.deal.assignedEmployee.lastName}`.trim()
    : null;
  const partnerBdmName = r.deal.partnerBdm
    ? `${r.deal.partnerBdm.firstName} ${r.deal.partnerBdm.lastName}`.trim()
    : null;
  const branch =
    r.assignedTm?.branch ||
    r.assignedTl?.branch ||
    r.deal.assignedEmployee?.branch ||
    r.deal.partnerBdm?.branch ||
    null;
  const remarksCombined = [
    r.qualityFeedback,
    r.dealService?.remarks,
    r.deal.legalRemarks,
    r.deal.notes,
    wf.remarks,
    wf.notes,
  ]
    .filter(Boolean)
    .join(" | ") || null;

  return {
    id: r.id,
    operationNumber: r.operationNumber,
    dealId: r.dealId,
    dealNumber: r.deal.dealNumber || "DL-0000",
    dealTitle: r.deal.title,
    clientName: r.deal.contactName || "Client",
    clientPhone: r.deal.contactPhone || r.deal.client?.phone || "",
    clientEmail: r.deal.contactEmail || r.deal.client?.email || null,
    alternatePhone: r.deal.client?.alternatePhone || null,
    companyName: r.deal.companyName,
    companyType: wf.companyType || companyRel?.companyType || null,
    panNumber: r.deal.panNumber || r.deal.client?.panNumber || companyRel?.panNumber || null,
    gstNumber: r.deal.gstNumber || r.deal.client?.gstNumber || companyRel?.gstNumber || null,
    city: r.deal.client?.city || companyRel?.city || null,
    state: r.deal.state || r.deal.client?.state || companyRel?.state || null,
    bookingDate: r.deal.bookingDate
      ? r.deal.bookingDate.toISOString().split("T")[0]
      : r.deal.createdAt.toISOString().split("T")[0],
    dealValue: dealVal,
    serviceAmount: r.dealService?.totalPrice !== undefined ? Number(r.dealService.totalPrice) : null,
    primaryBdmName,
    partnerBdmName,
    branch,
    remarks: remarksCombined,
    dealPaymentScreenshotUrls: normalizePaymentScreenshots(
      r.deal.paymentScreenshotUrls,
      r.deal.paymentScreenshotUrl
    ),

    dealServiceId: r.dealServiceId,
    serviceId: r.serviceId,
    serviceName: r.serviceName,
    teamType: normalizeTeamType(r.teamType),

    stage: r.stage,
    internalStage: r.internalStage || "Doc Collection",
    status: r.status,

    assignedTlId: r.assignedTlId,
    assignedTlName: r.assignedTl
      ? `${r.assignedTl.firstName} ${r.assignedTl.lastName}`.trim()
      : null,
    assignedTmId: r.assignedTmId,
    assignedTmName: r.assignedTm
      ? `${r.assignedTm.firstName} ${r.assignedTm.lastName}`.trim()
      : null,
    caCs1Id: r.caCs1Id,
    caCs1Name: r.caCs1
      ? `${r.caCs1.firstName} ${r.caCs1.lastName}`.trim()
      : null,
    caCs2Id: r.caCs2Id,
    caCs2Name: r.caCs2
      ? `${r.caCs2.firstName} ${r.caCs2.lastName}`.trim()
      : null,
    assignedEmployeeIds: r.assignedEmployeeIds || [],

    workflowData: (r.workflowData as Record<string, any>) || {},
    qualityScore: r.qualityScore,
    qualityFeedback: r.qualityFeedback,
    dueDate: r.dueDate ? r.dueDate.toISOString().split("T")[0] : null,
    completionDate: r.completionDate ? r.completionDate.toISOString() : null,
    projectAssignDate: r.projectAssignDate
      ? r.projectAssignDate.toISOString().split("T")[0]
      : null,
    applicationId: r.applicationId ?? null,
    applicationPassword: r.applicationPassword ?? null,
    incubatorName: r.incubatorName ?? null,

    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}
