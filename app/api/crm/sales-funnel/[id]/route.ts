import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  deleteFunnelEntryAction,
  updateFunnelEntryAction,
} from "@/lib/actions/sales-funnel";
import { resolveSalesFunnelScope } from "@/lib/crm/sales-funnel-scope";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    const [funnelScope, entry] = await Promise.all([
      resolveSalesFunnelScope(user),
      db.salesFunnelEntry.findUnique({ where: { id } }),
    ]);

    if (!funnelScope.canView) {
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }
    if (!entry) {
      return NextResponse.json(
        { success: false, error: "Sales Funnel entry not found." },
        { status: 404 }
      );
    }

    const canAccess =
      funnelScope.canViewAll ||
      entry.bdmId === user.id ||
      entry.assignedTlId === user.id ||
      entry.assignedBmId === user.id ||
      funnelScope.allowedOwnerIdSet.has(entry.bdmId);

    if (!canAccess) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Entry is outside your branch/team scope." },
        { status: 403 }
      );
    }

    return NextResponse.json({ success: true, data: entry });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to load entry.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const res = await updateFunnelEntryAction({
      entryId: id,
      companyName: typeof body.companyName === "string" ? body.companyName : undefined,
      contactPersonName:
        typeof body.contactPersonName === "string" ? body.contactPersonName : undefined,
      phone: typeof body.phone === "string" ? body.phone : undefined,
      email:
        body.email === null || typeof body.email === "string" ? body.email : undefined,
      city: body.city === null || typeof body.city === "string" ? body.city : undefined,
      state: body.state === null || typeof body.state === "string" ? body.state : undefined,
      serviceInquired:
        typeof body.serviceInquired === "string" ? body.serviceInquired : undefined,
      ticketSize:
        typeof body.ticketSize === "number" ? body.ticketSize : undefined,
      status: typeof body.status === "string" ? body.status : undefined,
      notInterestedReason:
        body.notInterestedReason === null || typeof body.notInterestedReason === "string"
          ? body.notInterestedReason
          : undefined,
      followUpDate:
        body.followUpDate === null || typeof body.followUpDate === "string"
          ? body.followUpDate
          : undefined,
      remark:
        body.remark === null || typeof body.remark === "string" ? body.remark : undefined,
      tlRemark:
        body.tlRemark === null || typeof body.tlRemark === "string" ? body.tlRemark : undefined,
      bmRemark:
        body.bmRemark === null || typeof body.bmRemark === "string" ? body.bmRemark : undefined,
      hodRemark:
        body.hodRemark === null || typeof body.hodRemark === "string"
          ? body.hodRemark
          : undefined,
      customFields:
        body.customFields && typeof body.customFields === "object" && !Array.isArray(body.customFields)
          ? (body.customFields as Record<string, unknown>)
          : undefined,
    });

    if (!res.success) {
      return NextResponse.json(
        {
          success: false,
          code: res.code,
          error: res.error || "Failed to update Sales Funnel entry.",
        },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: res.data,
      notice: res.notice,
      requiresHodVerification: res.requiresHodVerification ?? false,
      followUpApprovalStatus: res.followUpApprovalStatus ?? "NONE",
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to update Sales Funnel entry.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    const [funnelScope, entry] = await Promise.all([
      resolveSalesFunnelScope(user),
      db.salesFunnelEntry.findUnique({
        where: { id },
        select: { id: true, bdmId: true, assignedTlId: true, assignedBmId: true },
      }),
    ]);

    if (!entry) {
      return NextResponse.json(
        { success: false, error: "Sales Funnel entry not found." },
        { status: 404 }
      );
    }

    const canAccess =
      funnelScope.canViewAll ||
      entry.bdmId === user.id ||
      entry.assignedTlId === user.id ||
      entry.assignedBmId === user.id ||
      funnelScope.allowedOwnerIdSet.has(entry.bdmId);

    if (!canAccess) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Entry is outside your branch/team scope." },
        { status: 403 }
      );
    }

    const res = await deleteFunnelEntryAction(id);
    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Failed to delete entry." },
        { status: res.error?.includes("Forbidden") ? 403 : 400 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to delete entry.",
      },
      { status: 500 }
    );
  }
}
