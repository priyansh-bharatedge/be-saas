import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePermission } from "@/lib/auth/rbac";
import { createLeadAction, getLeadsAction } from "@/lib/actions/crm";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const guard = await requirePermission(user, "CRM", "leads", "canView");
    if (!guard.allowed) {
      return NextResponse.json({ success: false, error: guard.error }, { status: guard.status });
    }

    const { searchParams } = new URL(req.url);
    const result = await getLeadsAction({
      search: searchParams.get("search") || "",
      status: searchParams.get("status") || "ALL",
      source: searchParams.get("source") || "ALL",
    });

    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: result.data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load leads.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const guard = await requirePermission(user, "CRM", "leads", "canCreate");
    if (!guard.allowed) {
      return NextResponse.json({ success: false, error: guard.error }, { status: guard.status });
    }

    const body = await req.json();
    const result = await createLeadAction(body);
    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: result.data }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create lead.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
