import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { checkPermission, requirePermission } from "@/lib/auth/rbac";
import { createDealAction, getDealsAction } from "@/lib/actions/deals";
import { findDealsForClientAction } from "@/lib/actions/payments";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const matchClient = searchParams.get("matchClient") === "true";
    const clientId = searchParams.get("clientId")?.trim() || "";
    const companyId = searchParams.get("companyId")?.trim() || "";
    const phone = searchParams.get("phone")?.trim() || "";
    const email = searchParams.get("email")?.trim() || "";
    const companyName = searchParams.get("companyName")?.trim() || "";

    // Client-Deal OR matching mode for /crm/payments Remaining Payment linkage
    if (matchClient || clientId) {
      const [dealsPerm, payViewPerm, payCreatePerm, payEditPerm] = await Promise.all([
        checkPermission(user, "CRM", "deals", "canView"),
        checkPermission(user, "CRM", "payment_records", "canView"),
        checkPermission(user, "CRM", "payment_records", "canCreate"),
        checkPermission(user, "CRM", "payment_records", "canEdit"),
      ]);

      if (
        !dealsPerm.allowed &&
        !payViewPerm.allowed &&
        !payCreatePerm.allowed &&
        !payEditPerm.allowed
      ) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Permission denied." },
          { status: 403 }
        );
      }

      const clientRes = await findDealsForClientAction({
        clientId,
        companyId: companyId || null,
        phone: phone || null,
        email: email || null,
        companyName: companyName || null,
      });

      if (!clientRes.success) {
        return NextResponse.json(
          { success: false, error: clientRes.error },
          { status: 400 }
        );
      }

      return NextResponse.json({ success: true, data: clientRes.data });
    }

    const perm = await requirePermission(user, "CRM", "deals", "canView");
    if (!perm.allowed) {
      return NextResponse.json({ success: false, error: perm.error }, { status: perm.status });
    }

    const search = searchParams.get("search") || "";
    const stage = searchParams.get("stage") || "ALL";
    const logicParam = searchParams.get("logic") === "OR" ? "OR" : "AND";
    let dynamicConditions: any[] = [];
    const filtersRaw = searchParams.get("filters");
    if (filtersRaw) {
      try {
        const parsed = JSON.parse(filtersRaw);
        if (Array.isArray(parsed)) dynamicConditions = parsed;
      } catch {
        // Ignore malformed JSON filter param
      }
    }

    const result = await getDealsAction({
      search,
      stage,
      dynamicLogic: logicParam,
      dynamicConditions,
    });
    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: result.data });
  } catch (error: any) {
    console.error("[API Get Deals Error]:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to load deals." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "deals", "canCreate");
    if (!perm.allowed) {
      return NextResponse.json({ success: false, error: perm.error }, { status: perm.status });
    }

    const body = await req.json();
    const result = await createDealAction(body);

    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error || "Failed to create deal." }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: result.data }, { status: 201 });
  } catch (error: any) {
    console.error("[API Create Deal Error]:", error);
    return NextResponse.json({ success: false, error: error.message || "Failed to create deal." }, { status: 500 });
  }
}
