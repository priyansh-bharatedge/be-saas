import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { canDeleteEmployeeRecord } from "@/lib/auth/profile-policy";
import { db } from "@/lib/db";
import { Role, SystemRole, EmployeeStatus, NotificationType, Prisma } from "@prisma/client";
import { notifyHRAdmins } from "@/lib/actions/notifications";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";

interface BulkDeletePayload {
  ids?: string[];
  selectAllFiltered?: boolean;
  filters?: {
    search?: string;
    department?: string;
    role?: string;
    status?: string;
  };
}

async function handleBulkDelete(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    // Strict SUPER_ADMIN backend authorization gate
    const isAuthorized = user.systemRole === SystemRole.SUPER_ADMIN;

    if (!isAuthorized) {
      return NextResponse.json(
        { error: "Forbidden: Bulk deletion is strictly restricted to SUPER_ADMIN privileges." },
        { status: 403 }
      );
    }

    const body: BulkDeletePayload = await req.json().catch(() => ({}));
    const { ids = [], selectAllFiltered = false, filters = {} } = body;

    let targetIds: string[] = [];

    if (selectAllFiltered) {
      const whereClause: Prisma.EmployeeWhereInput = {};

      if (filters.department && filters.department !== "ALL") {
        if (filters.department === "Other") {
          whereClause.NOT = [
            { department: { contains: "Sales", mode: "insensitive" } },
            { department: { contains: "Account", mode: "insensitive" } },
            { department: { contains: "Legal", mode: "insensitive" } },
            { department: { contains: "Operation", mode: "insensitive" } },
            { department: { contains: "Quality", mode: "insensitive" } },
            { department: { contains: "IT", mode: "insensitive" } },
            { department: { contains: "HR", mode: "insensitive" } },
            { department: { contains: "Executive Management", mode: "insensitive" } },
          ];
        } else {
          whereClause.department = { contains: filters.department, mode: "insensitive" };
        }
      }
      if (filters.role && filters.role !== "ALL") {
        whereClause.systemRole = filters.role as SystemRole;
      }
      if (filters.status && filters.status !== "ALL") {
        whereClause.status = filters.status as EmployeeStatus;
      }
      if (filters.search && filters.search.trim()) {
        const q = filters.search.trim();
        whereClause.OR = [
          { firstName: { contains: q, mode: "insensitive" } },
          { lastName: { contains: q, mode: "insensitive" } },
          { employeeId: { contains: q, mode: "insensitive" } },
          { workEmail: { contains: q, mode: "insensitive" } },
          { designation: { contains: q, mode: "insensitive" } },
          { department: { contains: q, mode: "insensitive" } },
        ];
      }

      const matchedEmployees = await db.employee.findMany({
        where: whereClause,
        select: { id: true },
      });
      targetIds = matchedEmployees.map((e) => e.id);
    } else {
      targetIds = Array.isArray(ids) ? ids : [];
    }

    if (targetIds.length === 0) {
      return NextResponse.json({ error: "No employee records selected for deletion." }, { status: 400 });
    }

    // CRITICAL: Block self-deletion even for Super Admin / HR Admin
    if (targetIds.length === 1 && targetIds[0] === user.id) {
      return NextResponse.json(
        { error: "Forbidden: You cannot delete your own profile." },
        { status: 403 }
      );
    }

    const idsToDelete = targetIds.filter((id) => id !== user.id);

    if (idsToDelete.length === 0) {
      return NextResponse.json(
        { error: "Cannot delete your own currently logged-in account.", count: 0 },
        { status: 400 }
      );
    }

    // Comprehensive foreign key cleanup to guarantee ZERO 500 constraint violations
    await db.$transaction(async (tx) => {
      // 1. Unlink self-referencing hierarchy relations
      await tx.employee.updateMany({
        where: { teamLeaderId: { in: idsToDelete } },
        data: { teamLeaderId: null },
      });
      await tx.employee.updateMany({
        where: { reportingManagerId: { in: idsToDelete } },
        data: { reportingManagerId: null },
      });
      await tx.employee.updateMany({
        where: { branchManagerId: { in: idsToDelete } },
        data: { branchManagerId: null },
      });

      // 2. Unlink CRM & Operations references
      await tx.lead.updateMany({
        where: { assignedEmployeeId: { in: idsToDelete } },
        data: { assignedEmployeeId: null },
      });
      await tx.lead.updateMany({
        where: { createdById: { in: idsToDelete } },
        data: { createdById: null },
      });
      await tx.client.updateMany({
        where: { assignedEmployeeId: { in: idsToDelete } },
        data: { assignedEmployeeId: null },
      });
      await tx.client.updateMany({
        where: { createdById: { in: idsToDelete } },
        data: { createdById: null },
      });
      await tx.deal.updateMany({
        where: { assignedEmployeeId: { in: idsToDelete } },
        data: { assignedEmployeeId: null },
      });
      await tx.deal.updateMany({
        where: { partnerBdmId: { in: idsToDelete } },
        data: { partnerBdmId: null },
      });
      await tx.company.updateMany({
        where: { createdById: { in: idsToDelete } },
        data: { createdById: null },
      });
      await tx.quotation.updateMany({
        where: { preparedById: { in: idsToDelete } },
        data: { preparedById: null },
      });
      await tx.paymentRecord.updateMany({
        where: { verifiedById: { in: idsToDelete } },
        data: { verifiedById: null },
      });
      await tx.paymentRecord.updateMany({
        where: { recordedById: { in: idsToDelete } },
        data: { recordedById: null },
      });
      await tx.internalOperation.updateMany({
        where: { assignedTlId: { in: idsToDelete } },
        data: { assignedTlId: null },
      });
      await tx.internalOperation.updateMany({
        where: { assignedTmId: { in: idsToDelete } },
        data: { assignedTmId: null },
      });
      await tx.internalOperation.updateMany({
        where: { caCs1Id: { in: idsToDelete } },
        data: { caCs1Id: null },
      });
      await tx.internalOperation.updateMany({
        where: { caCs2Id: { in: idsToDelete } },
        data: { caCs2Id: null },
      });
      await tx.ticket.updateMany({
        where: { assignedEmployeeId: { in: idsToDelete } },
        data: { assignedEmployeeId: null },
      });
      await tx.prospectTab.updateMany({
        where: { teamLeaderId: { in: idsToDelete } },
        data: { teamLeaderId: null },
      });
      await tx.prospectSheet.updateMany({
        where: { assignedBdmId: { in: idsToDelete } },
        data: { assignedBdmId: null },
      });
      await tx.prospectRow.updateMany({
        where: { assignedBdmId: { in: idsToDelete } },
        data: { assignedBdmId: null },
      });
      await tx.salesTarget.updateMany({
        where: { setById: { in: idsToDelete } },
        data: { setById: null },
      });
      await tx.hrmsWorkflow.updateMany({
        where: { createdById: { in: idsToDelete } },
        data: { createdById: null },
      });
      await tx.hrmsWorkflowStep.updateMany({
        where: { approverId: { in: idsToDelete } },
        data: { approverId: null },
      });
      await tx.hrmsWorkflowLog.updateMany({
        where: { actorId: { in: idsToDelete } },
        data: { actorId: null },
      });
      await tx.reimbursement.updateMany({
        where: { approvedById: { in: idsToDelete } },
        data: { approvedById: null },
      });
      await tx.resignation.updateMany({
        where: { reviewerId: { in: idsToDelete } },
        data: { reviewerId: null },
      });
      await tx.performanceAppraisal.updateMany({
        where: { managerId: { in: idsToDelete } },
        data: { managerId: null },
      });
      await tx.checklistItem.updateMany({
        where: { assigneeId: { in: idsToDelete } },
        data: { assigneeId: null },
      });
      await tx.leaveRequest.updateMany({
        where: { teamLeaderId: { in: idsToDelete } },
        data: { teamLeaderId: null },
      });
      await tx.leaveRequest.updateMany({
        where: { hrAdminId: { in: idsToDelete } },
        data: { hrAdminId: null },
      });
      await tx.attendanceRegularization.updateMany({
        where: { reviewedById: { in: idsToDelete } },
        data: { reviewedById: null },
      });
      await tx.hrmsHelpdesk.updateMany({
        where: { assignedToId: { in: idsToDelete } },
        data: { assignedToId: null },
      });
      await tx.dealDocument.updateMany({
        where: { uploadedById: { in: idsToDelete } },
        data: { uploadedById: null },
      });

      // 3. Delete cascading dependents
      await tx.attendanceBreak.deleteMany({
        where: { attendance: { employeeId: { in: idsToDelete } } },
      });
      await tx.attendance.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.attendanceRegularization.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.leaveAdjustmentLog.deleteMany({
        where: {
          OR: [
            { employeeId: { in: idsToDelete } },
            { adjustedById: { in: idsToDelete } },
          ],
        },
      });
      await tx.leaveRequest.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.leaveBalance.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.salesTarget.deleteMany({
        where: { bdmId: { in: idsToDelete } },
      });
      await tx.reimbursement.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.resignation.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.employeeChecklist.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.performanceAppraisal.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.payrollRecord.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.helpdeskComment.deleteMany({
        where: { authorId: { in: idsToDelete } },
      });
      await tx.hrmsHelpdesk.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.hrmsSurveyResponse.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.notification.deleteMany({
        where: { recipientId: { in: idsToDelete } },
      });
      await tx.chatParticipant.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.chatMessageReaction.deleteMany({
        where: { employeeId: { in: idsToDelete } },
      });
      await tx.chatMessage.deleteMany({
        where: { senderId: { in: idsToDelete } },
      });
      await tx.chatConversation.deleteMany({
        where: { createdById: { in: idsToDelete } },
      });

      // 4. Finally delete the employee records
      const result = await tx.employee.deleteMany({
        where: { id: { in: idsToDelete } },
      });

      return result.count;
    });

    // Notify HR Admins of bulk deletion
    await notifyHRAdmins({
      title: "Workforce Bulk Deletion Executed",
      message: `A mass deletion of ${idsToDelete.length} employee records was executed by ${user.name} (${user.email}).`,
      type: NotificationType.WARNING,
      actionUrl: "/hrms/directory",
    }).catch(() => {});

    revalidatePath("/hrms/directory");
    revalidatePath("/hrms");

    return NextResponse.json({
      success: true,
      count: idsToDelete.length,
      deletedIds: idsToDelete,
      excludedCurrentUser: targetIds.includes(user.id),
      excludedId: user.id,
      message: `Deleted ${idsToDelete.length} records successfully`,
    });
  } catch (error: unknown) {
    console.error("Bulk employee deletion error:", error);
    const message = error instanceof Error ? error.message : "Failed to delete employee records.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return handleBulkDelete(req);
}

export async function DELETE(req: NextRequest) {
  return handleBulkDelete(req);
}
