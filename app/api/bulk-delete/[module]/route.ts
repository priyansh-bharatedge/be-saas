import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { SystemRole, TrackerStatus, Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { checkPermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { deleteFromR2 } from "@/lib/storage/r2";

export const dynamic = "force-dynamic";

const bulkDeleteSchema = z.object({
  ids: z.array(z.string().min(1)).optional().default([]),
  selectAllFiltered: z.boolean().optional().default(false),
  filters: z.record(z.string(), z.unknown()).optional().default({}),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ module: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    // Strict SUPER_ADMIN backend authorization gate
    if (user.systemRole !== SystemRole.SUPER_ADMIN) {
      return NextResponse.json(
        {
          success: false,
          error: "Forbidden: Bulk deletion is strictly restricted to SUPER_ADMIN privileges.",
        },
        { status: 403 }
      );
    }

    const { module: moduleKey } = await context.params;
    const BULK_DELETE_PERM_MAP: Record<string, { product: "CRM" | "HRMS"; moduleKey: string }> = {
      deals: { product: "CRM", moduleKey: "deals" },
      leads: { product: "CRM", moduleKey: "leads" },
      prospects: { product: "CRM", moduleKey: "prospects" },
      quotations: { product: "CRM", moduleKey: "quotations" },
      payments: { product: "CRM", moduleKey: "payment_records" },
      operations: { product: "CRM", moduleKey: "operations" },
      clients: { product: "CRM", moduleKey: "clients" },
      companies: { product: "CRM", moduleKey: "companies" },
      services: { product: "CRM", moduleKey: "services" },
      "sales-funnel": { product: "CRM", moduleKey: "sales_funnel" },
      "sales-reports": { product: "CRM", moduleKey: "sales_reports" },
      attendance: { product: "HRMS", moduleKey: "attendance" },
      leaves: { product: "HRMS", moduleKey: "leaves" },
      reimbursements: { product: "HRMS", moduleKey: "reimbursements" },
      payroll: { product: "HRMS", moduleKey: "payroll" },
      resignations: { product: "HRMS", moduleKey: "resignations" },
      helpdesk: { product: "HRMS", moduleKey: "helpdesk" },
    };

    const permTarget = BULK_DELETE_PERM_MAP[moduleKey];
    if (permTarget) {
      const perm = await checkPermission(user, permTarget.product, permTarget.moduleKey, "canDelete");
      if (!perm.allowed) {
        return NextResponse.json(
          {
            success: false,
            error: `Forbidden: Delete permission is disabled for ${moduleKey}.`,
          },
          { status: 403 }
        );
      }
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsed = bulkDeleteSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid bulk delete payload." },
        { status: 400 }
      );
    }

    const { ids, selectAllFiltered, filters } = parsed.data;
    const uniqueIds = Array.from(new Set(ids));

    if (!selectAllFiltered && uniqueIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "No records selected for deletion." },
        { status: 400 }
      );
    }

    let deletedCount = 0;
    let deletedIds: string[] = uniqueIds;
    const r2KeysToDelete: string[] = [];

    switch (moduleKey) {
      case "deals": {
        const docs = await db.dealDocument.findMany({
          where: { dealId: { in: uniqueIds } },
          select: { fileKey: true },
        });
        const deals = await db.deal.findMany({
          where: { id: { in: uniqueIds } },
          select: { paymentScreenshotKey: true },
        });
        docs.forEach((d) => d.fileKey && r2KeysToDelete.push(d.fileKey));
        deals.forEach(
          (d) => d.paymentScreenshotKey && r2KeysToDelete.push(d.paymentScreenshotKey)
        );

        deletedCount = await db.$transaction(async (tx) => {
          await tx.quotation.updateMany({
            where: { dealId: { in: uniqueIds } },
            data: { dealId: null },
          });
          await tx.paymentRecord.updateMany({
            where: { dealId: { in: uniqueIds } },
            data: { dealId: null },
          });
          await tx.internalOperation.deleteMany({
            where: { dealId: { in: uniqueIds } },
          });
          await tx.dealDocument.deleteMany({
            where: { dealId: { in: uniqueIds } },
          });
          await tx.dealService.deleteMany({
            where: { dealId: { in: uniqueIds } },
          });
          const res = await tx.deal.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });

        revalidatePath("/crm/deals");
        revalidatePath("/crm/operations");
        revalidatePath("/admin");
        break;
      }

      case "leads": {
        deletedCount = await db.$transaction(async (tx) => {
          const res = await tx.lead.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/leads");
        revalidatePath("/admin");
        break;
      }

      case "prospects": {
        deletedCount = await db.$transaction(async (tx) => {
          const res = await tx.prospectRow.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/prospects");
        break;
      }

      case "quotations": {
        const quotes = await db.quotation.findMany({
          where: { id: { in: uniqueIds } },
          select: { pdfKey: true },
        });
        quotes.forEach((q) => q.pdfKey && r2KeysToDelete.push(q.pdfKey));

        deletedCount = await db.$transaction(async (tx) => {
          await tx.quotationService.deleteMany({
            where: { quotationId: { in: uniqueIds } },
          });
          const res = await tx.quotation.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/quotations");
        break;
      }

      case "payments": {
        const payments = await db.paymentRecord.findMany({
          where: { id: { in: uniqueIds } },
          select: { screenshotKey: true },
        });
        payments.forEach(
          (p) => p.screenshotKey && r2KeysToDelete.push(p.screenshotKey)
        );

        deletedCount = await db.$transaction(async (tx) => {
          const res = await tx.paymentRecord.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/payments");
        revalidatePath("/crm/deals");
        revalidatePath("/admin");
        break;
      }

      case "operations": {
        deletedCount = await db.$transaction(async (tx) => {
          const res = await tx.internalOperation.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/operations");
        revalidatePath("/crm/deals");
        revalidatePath("/admin");
        break;
      }

      case "clients": {
        deletedCount = await db.$transaction(async (tx) => {
          await tx.deal.updateMany({
            where: { clientId: { in: uniqueIds } },
            data: { clientId: null },
          });
          await tx.quotation.updateMany({
            where: { clientId: { in: uniqueIds } },
            data: { clientId: null },
          });
          await tx.paymentRecord.deleteMany({
            where: { clientId: { in: uniqueIds } },
          });
          const res = await tx.client.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/clients");
        revalidatePath("/crm/payments");
        revalidatePath("/crm/deals");
        break;
      }

      case "companies": {
        deletedCount = await db.$transaction(async (tx) => {
          await tx.client.updateMany({
            where: { companyId: { in: uniqueIds } },
            data: { companyId: null },
          });
          await tx.deal.updateMany({
            where: { companyId: { in: uniqueIds } },
            data: { companyId: null },
          });
          const res = await tx.company.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/companies");
        revalidatePath("/crm/clients");
        revalidatePath("/crm/deals");
        break;
      }

      case "services": {
        deletedCount = await db.$transaction(async (tx) => {
          await tx.dealService.updateMany({
            where: { serviceId: { in: uniqueIds } },
            data: { serviceId: null },
          });
          await tx.quotationService.updateMany({
            where: { serviceId: { in: uniqueIds } },
            data: { serviceId: null },
          });
          await tx.internalOperation.updateMany({
            where: { serviceId: { in: uniqueIds } },
            data: { serviceId: null },
          });
          const res = await tx.service.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/services");
        break;
      }

      case "sales-funnel": {
        deletedCount = await db.$transaction(async (tx) => {
          const res = await tx.salesFunnelEntry.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/sales-funnel");
        break;
      }

      case "sales-reports": {
        deletedCount = await db.$transaction(async (tx) => {
          const res = await tx.salesCallReport.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/crm/sales-reports");
        break;
      }

      case "attendance": {
        let targetIds = uniqueIds;
        if (selectAllFiltered) {
          const whereClause: Prisma.AttendanceWhereInput = {};
          const dept = String(filters?.department || "ALL");
          const status = String(filters?.status || "ALL");
          const search = String(filters?.search || "").trim();
          const startDate = String(filters?.startDate || "");
          const endDate = String(filters?.endDate || "");

          const employeeFilter: Prisma.EmployeeWhereInput = {};
          if (dept !== "ALL") {
            employeeFilter.department = { contains: dept, mode: "insensitive" };
          }
          if (status !== "ALL") {
            whereClause.currentStatus = status as TrackerStatus;
          }
          if (startDate || endDate) {
            whereClause.date = {};
            if (startDate) {
              whereClause.date.gte = new Date(`${startDate}T00:00:00.000Z`);
            }
            if (endDate) {
              whereClause.date.lte = new Date(`${endDate}T23:59:59.999Z`);
            }
          }
          if (search) {
            employeeFilter.OR = [
              { firstName: { contains: search, mode: "insensitive" } },
              { lastName: { contains: search, mode: "insensitive" } },
              { employeeId: { contains: search, mode: "insensitive" } },
              { designation: { contains: search, mode: "insensitive" } },
            ];
          }
          if (Object.keys(employeeFilter).length > 0) {
            whereClause.employee = employeeFilter;
          }

          const matched = await db.attendance.findMany({
            where: whereClause,
            select: { id: true },
          });
          targetIds = matched.map((m) => m.id);
        }

        deletedIds = targetIds;
        if (targetIds.length === 0) {
          return NextResponse.json(
            { success: false, error: "No matching attendance logs found." },
            { status: 400 }
          );
        }

        deletedCount = await db.$transaction(async (tx) => {
          await tx.attendanceRegularization.updateMany({
            where: { attendanceId: { in: targetIds } },
            data: { attendanceId: null },
          });
          await tx.attendanceSession.deleteMany({
            where: { attendanceId: { in: targetIds } },
          });
          await tx.attendanceBreak.deleteMany({
            where: { attendanceId: { in: targetIds } },
          });
          const res = await tx.attendance.deleteMany({
            where: { id: { in: targetIds } },
          });
          return res.count;
        });

        revalidatePath("/hrms/attendance");
        revalidatePath("/hrms");
        revalidatePath("/admin");
        break;
      }

      case "leaves": {
        deletedCount = await db.$transaction(async (tx) => {
          await tx.hrmsWorkflowLog.deleteMany({
            where: { recordId: { in: uniqueIds }, module: "LEAVE" },
          });
          const res = await tx.leaveRequest.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/hrms/leave");
        revalidatePath("/hrms");
        break;
      }

      case "reimbursements": {
        deletedCount = await db.$transaction(async (tx) => {
          await tx.hrmsWorkflowLog.deleteMany({
            where: { recordId: { in: uniqueIds }, module: "REIMBURSEMENT" },
          });
          const res = await tx.reimbursement.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/hrms/reimbursements");
        break;
      }

      case "payroll": {
        deletedCount = await db.$transaction(async (tx) => {
          await tx.hrmsWorkflowLog.deleteMany({
            where: { recordId: { in: uniqueIds }, module: "PAYROLL" },
          });
          const res = await tx.payrollRecord.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/hrms/payroll");
        break;
      }

      case "resignations": {
        deletedCount = await db.$transaction(async (tx) => {
          await tx.hrmsWorkflowLog.deleteMany({
            where: { recordId: { in: uniqueIds }, module: "RESIGNATION" },
          });
          const res = await tx.resignation.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/hrms/resignations");
        break;
      }

      case "helpdesk": {
        deletedCount = await db.$transaction(async (tx) => {
          await tx.hrmsWorkflowLog.deleteMany({
            where: { recordId: { in: uniqueIds }, module: "HELPDESK" },
          });
          await tx.helpdeskComment.deleteMany({
            where: { ticketId: { in: uniqueIds } },
          });
          const res = await tx.hrmsHelpdesk.deleteMany({
            where: { id: { in: uniqueIds } },
          });
          return res.count;
        });
        revalidatePath("/hrms/helpdesk");
        break;
      }

      default:
        return NextResponse.json(
          { success: false, error: `Unsupported bulk delete module: ${moduleKey}` },
          { status: 400 }
        );
    }

    // Best-effort Cloudflare R2 cleanup after database commit
    if (r2KeysToDelete.length > 0) {
      await Promise.allSettled(r2KeysToDelete.map((key) => deleteFromR2(key)));
    }

    return NextResponse.json({
      success: true,
      count: deletedCount,
      deletedIds,
      message: `Deleted ${deletedCount} records successfully`,
    });
  } catch (err) {
    console.error("[Unified Bulk Delete Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "An unexpected error occurred during bulk deletion.",
      },
      { status: 500 }
    );
  }
}
