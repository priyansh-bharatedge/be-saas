import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { OperationStage, Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePermission } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import { getOperationsAction } from "@/lib/actions/operations";
import {
  coerceEmptyToNull,
  normalizeTeamType,
  operationFormSchema,
  parseOptionalOperationDate,
} from "@/lib/validations/operation";
import {
  extractEmployeeIdsFromWorkflow,
  getOperationRbacFlags,
  OPERATION_FULL_INCLUDE,
  serializeOperationRecord,
} from "@/lib/crm/operations-helpers";

export const dynamic = "force-dynamic";

const createOperationApiSchema = operationFormSchema.extend({
  dealId: z.string().min(1, "Deal ID is required"),
  serviceName: z.string().trim().min(1, "Service name is required"),
  teamType: z.string().trim().min(1, "Team type is required").optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "operations", "canView");
    if (!perm.allowed) {
      return NextResponse.json({ success: false, error: perm.error }, { status: perm.status });
    }

    const flags = getOperationRbacFlags(user);
    if (flags.isSalesBlocked) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Operations records are restricted from Sales." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const tabParam = searchParams.get("tab") as "ALL" | "COMPLETED" | "PENDING" | null;
    const res = await getOperationsAction({
      tab: tabParam || "ALL",
      teamType: searchParams.get("teamType") || "ALL",
      stage: searchParams.get("stage") || "ALL",
      assignedTlId: searchParams.get("assignedTlId") || "ALL",
      assignedTmId: searchParams.get("assignedTmId") || "ALL",
      search: searchParams.get("search") || "",
    });

    if (!res.success || !res.data) {
      return NextResponse.json(
        { success: false, error: res.error || "Failed to load operations." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      operations: res.data.operations,
      canManageAll: res.data.canManageAll,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load operations.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "operations", "canCreate");
    if (!perm.allowed) {
      return NextResponse.json({ success: false, error: perm.error }, { status: perm.status });
    }

    const flags = getOperationRbacFlags(user);
    if (flags.isSalesBlocked || !flags.canManageAll) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Only Operation HOD or Super Admin can create operations." },
        { status: 403 }
      );
    }

    const raw = await req.json().catch(() => ({}));
    const parsed = createOperationApiSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Validation failed" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const deal = await db.deal.findUnique({ where: { id: data.dealId }, select: { id: true } });
    if (!deal) {
      return NextResponse.json({ success: false, error: "Referenced deal not found." }, { status: 404 });
    }

    const count = await db.internalOperation.count();
    const operationNumber = `OP-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;
    const assignedEmployeeIds = extractEmployeeIdsFromWorkflow(data.workflowData, [
      data.assignedTlId,
      data.assignedTmId,
      data.caCs1Id,
      data.caCs2Id,
    ]);

    const created = await db.internalOperation.create({
      data: {
        operationNumber,
        dealId: data.dealId,
        serviceName: data.serviceName,
        teamType: normalizeTeamType(data.teamType),
        stage: OperationStage.OPERATION,
        internalStage: data.internalStage || "Doc Collection",
        status: data.status || "In-process",
        assignedTlId: coerceEmptyToNull(data.assignedTlId),
        assignedTmId: coerceEmptyToNull(data.assignedTmId),
        caCs1Id: coerceEmptyToNull(data.caCs1Id),
        caCs2Id: coerceEmptyToNull(data.caCs2Id),
        assignedEmployeeIds,
        dueDate: parseOptionalOperationDate(data.dueDate),
        completionDate: parseOptionalOperationDate(data.completionDate),
        projectAssignDate: parseOptionalOperationDate(data.projectAssignDate),
        applicationId: coerceEmptyToNull(data.applicationId),
        applicationPassword:
          data.applicationPassword && data.applicationPassword.length > 0
            ? data.applicationPassword
            : null,
        incubatorName: coerceEmptyToNull(data.incubatorName),
        workflowData: (data.workflowData || {}) as Prisma.InputJsonValue,
        qualityFeedback: coerceEmptyToNull(data.qualityFeedback),
      },
      include: OPERATION_FULL_INCLUDE,
    });

    revalidatePath("/crm/operations");
    return NextResponse.json(
      { success: true, operation: serializeOperationRecord(created) },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create operation.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
