import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  createManualFunnelEntryAction,
  getSalesFunnelWorkspaceAction,
} from "@/lib/actions/sales-funnel";
import { ensureSalesFunnelSheetForEmployee } from "@/lib/hrms/sales-funnel";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const sheetId = searchParams.get("sheetId")?.trim() || undefined;
    const res = await getSalesFunnelWorkspaceAction({ sheetId });

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Failed to load Sales Funnel." },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json({ success: true, data: res.data });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to load Sales Funnel.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    let sheetId = typeof body.sheetId === "string" ? body.sheetId.trim() : "";

    if (!sheetId) {
      const targetBdmId =
        typeof body.bdmId === "string" && body.bdmId.trim() ? body.bdmId.trim() : user.id;
      const ensured = await ensureSalesFunnelSheetForEmployee(targetBdmId, user.id);
      if (ensured) {
        sheetId = ensured.id;
      }
    }

    const res = await createManualFunnelEntryAction({
      sheetId,
      companyName: typeof body.companyName === "string" ? body.companyName : undefined,
      contactPersonName:
        typeof body.contactPersonName === "string" ? body.contactPersonName : undefined,
      phone: typeof body.phone === "string" ? body.phone : undefined,
      email: typeof body.email === "string" ? body.email : undefined,
      city: typeof body.city === "string" ? body.city : undefined,
      state: typeof body.state === "string" ? body.state : undefined,
      cityState: typeof body.cityState === "string" ? body.cityState : undefined,
      serviceInquired:
        typeof body.serviceInquired === "string" ? body.serviceInquired : undefined,
      ticketSize:
        typeof body.ticketSize === "number" || typeof body.ticketSize === "string"
          ? body.ticketSize
          : undefined,
      status: typeof body.status === "string" ? body.status : undefined,
      notInterestedReason:
        typeof body.notInterestedReason === "string" ? body.notInterestedReason : undefined,
      firstStatus: typeof body.firstStatus === "string" ? body.firstStatus : undefined,
      talkTimeMinutes:
        typeof body.talkTimeMinutes === "number" ? body.talkTimeMinutes : undefined,
      followUpDate: typeof body.followUpDate === "string" ? body.followUpDate : undefined,
      remark: typeof body.remark === "string" ? body.remark : undefined,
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
          error: res.error || "Failed to create Sales Funnel entry.",
        },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: res.data,
        notice: res.notice,
        requiresHodVerification: res.requiresHodVerification ?? false,
        followUpApprovalStatus: res.followUpApprovalStatus ?? "NONE",
      },
      { status: res.statusCode || 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to create Sales Funnel entry.",
      },
      { status: 500 }
    );
  }
}
