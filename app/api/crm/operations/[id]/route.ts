import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { NotificationType, Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser } from "@/lib/auth/role-utils";
import { requirePermission } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import {
  coerceEmptyToNull,
  normalizeTeamType,
  operationFormSchema,
  parseOptionalOperationDate,
} from "@/lib/validations/operation";
import {
  canUserEditOperation,
  canUserReadOperation,
  extractEmployeeIdsFromWorkflow,
  getOperationRbacFlags,
  OPERATION_FULL_INCLUDE,
  serializeOperationRecord,
} from "@/lib/crm/operations-helpers";

export const dynamic = "force-dynamic";

const operationPatchSchema = operationFormSchema.partial();

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "operations", "canView");
    if (!perm.allowed) {
      return NextResponse.json({ success: false, error: perm.error }, { status: perm.status });
    }

    const { id } = await params;
    const operation = await db.internalOperation.findUnique({
      where: { id },
      include: OPERATION_FULL_INCLUDE,
    });

    if (!operation) {
      return NextResponse.json({ success: false, error: "Operation record not found." }, { status: 404 });
    }

    const flags = getOperationRbacFlags(user);
    if (!canUserReadOperation(flags, operation)) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You are not authorized to access this operation." },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      operation: serializeOperationRecord(operation),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load operation.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "operations", "canEdit");
    if (!perm.allowed) {
      return NextResponse.json({ success: false, error: perm.error }, { status: perm.status });
    }

    const { id } = await params;
    const existing = await db.internalOperation.findUnique({
      where: { id },
      include: OPERATION_FULL_INCLUDE,
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: "Operation record not found." }, { status: 404 });
    }

    const raw = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = operationPatchSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Validation failed" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const hasProp = (k: string) => Object.prototype.hasOwnProperty.call(raw, k);

    const flags = getOperationRbacFlags(user);
    const isAssignmentOnlyPatch =
      !hasProp("workflowData") &&
      !hasProp("internalStage") &&
      !hasProp("status") &&
      !hasProp("teamType") &&
      (hasProp("assignedTlId") || hasProp("assignedTmId"));

    if (
      !(isAssignmentOnlyPatch && flags.canAssignStaff) &&
      !canUserEditOperation(flags, existing)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: You are not assigned to update this operation." },
        { status: 403 }
      );
    }

    const nextWorkflowData =
      data.workflowData ?? ((existing.workflowData as Record<string, any>) || {});
    const nextTlId = hasProp("assignedTlId")
      ? coerceEmptyToNull(data.assignedTlId)
      : existing.assignedTlId;
    const nextTmId = hasProp("assignedTmId")
      ? coerceEmptyToNull(data.assignedTmId)
      : existing.assignedTmId;
    const nextCaCs1Id = hasProp("caCs1Id")
      ? coerceEmptyToNull(data.caCs1Id)
      : existing.caCs1Id;
    const nextCaCs2Id = hasProp("caCs2Id")
      ? coerceEmptyToNull(data.caCs2Id)
      : existing.caCs2Id;

    const assignedEmployeeIds = extractEmployeeIdsFromWorkflow(nextWorkflowData, [
      nextTlId,
      nextTmId,
      nextCaCs1Id,
      nextCaCs2Id,
    ]);

    const updated = await db.internalOperation.update({
      where: { id },
      data: {
        ...(data.teamType ? { teamType: normalizeTeamType(data.teamType) } : {}),
        assignedTlId: nextTlId,
        assignedTmId: nextTmId,
        caCs1Id: nextCaCs1Id,
        caCs2Id: nextCaCs2Id,
        assignedEmployeeIds,
        ...(data.internalStage ? { internalStage: data.internalStage } : {}),
        ...(data.status ? { status: data.status } : {}),
        ...(hasProp("dueDate") ? { dueDate: parseOptionalOperationDate(data.dueDate) } : {}),
        ...(hasProp("completionDate")
          ? { completionDate: parseOptionalOperationDate(data.completionDate) }
          : {}),
        ...(hasProp("projectAssignDate")
          ? { projectAssignDate: parseOptionalOperationDate(data.projectAssignDate) }
          : {}),
        ...(hasProp("applicationId")
          ? { applicationId: coerceEmptyToNull(data.applicationId) }
          : {}),
        ...(hasProp("applicationPassword")
          ? {
              applicationPassword:
                data.applicationPassword && data.applicationPassword.length > 0
                  ? data.applicationPassword
                  : null,
            }
          : {}),
        ...(hasProp("incubatorName")
          ? { incubatorName: coerceEmptyToNull(data.incubatorName) }
          : {}),
        ...(hasProp("workflowData")
          ? { workflowData: nextWorkflowData as Prisma.InputJsonValue }
          : {}),
        ...(hasProp("qualityFeedback")
          ? { qualityFeedback: coerceEmptyToNull(data.qualityFeedback) }
          : {}),
      },
      include: OPERATION_FULL_INCLUDE,
    });

    const newlyAssigned: { id: string; roleName: string }[] = [];
    if (nextTlId && nextTlId !== existing.assignedTlId) {
      newlyAssigned.push({ id: nextTlId, roleName: "Team Leader" });
    }
    if (nextTmId && nextTmId !== existing.assignedTmId) {
      newlyAssigned.push({ id: nextTmId, roleName: "Team Member" });
    }
    for (const a of newlyAssigned) {
      try {
        await db.notification.create({
          data: {
            recipientId: a.id,
            title: `Assigned as ${a.roleName} (${existing.operationNumber})`,
            message: `You have been assigned as ${a.roleName} for ${existing.serviceName} (${updated.teamType}) under ${existing.deal.companyName}.`,
            type: NotificationType.ACTION_REQUIRED,
            actionUrl: `/crm/operations?op=${existing.operationNumber}`,
          },
        });
      } catch (err) {
        console.warn("[PATCH Operation Assignment Notification Error]:", err);
      }
    }

    revalidatePath("/crm/operations");
    revalidatePath("/crm/deals");

    return NextResponse.json({
      success: true,
      operation: serializeOperationRecord(updated),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update operation.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const perm = await requirePermission(user, "CRM", "operations", "canDelete");
    if (!perm.allowed) {
      return NextResponse.json(
        { success: false, error: perm.error },
        { status: perm.status }
      );
    }

    const { id } = await params;
    const existing = await db.internalOperation.findUnique({
      where: { id },
      select: { id: true, operationNumber: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Operation record not found." },
        { status: 404 }
      );
    }

    await db.$transaction(async (tx) => {
      await tx.internalOperation.delete({
        where: { id: existing.id },
      });
    });

    revalidatePath("/crm/operations");
    revalidatePath("/crm/deals");
    revalidatePath("/admin");
    revalidatePath("/crm/dashboard");

    return NextResponse.json({
      success: true,
      deletedId: existing.id,
      operationNumber: existing.operationNumber,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete operation.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
