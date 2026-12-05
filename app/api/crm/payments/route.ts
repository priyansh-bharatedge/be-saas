import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDashboardAccess, requirePermission } from "@/lib/auth/rbac";
import {
  createPaymentRecordAction,
  getPaymentRecordsAction,
} from "@/lib/actions/payments";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const perm = await requireDashboardAccess(user, "accounts_payments");
    if (!perm.allowed) {
      return NextResponse.json({ success: false, error: perm.error }, { status: perm.status });
    }

    const { searchParams } = new URL(req.url);
    const tabParam = searchParams.get("tab") as "ALL" | "VERIFIED" | "PENDING" | null;
    const res = await getPaymentRecordsAction({
      tab: tabParam || "ALL",
      search: searchParams.get("search") || "",
      bankType: searchParams.get("bankType") || "ALL",
    });

    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: res.data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load payment records.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const perm = await requirePermission(user, "CRM", "payment_records", "canCreate");
    if (!perm.allowed) {
      return NextResponse.json({ success: false, error: perm.error }, { status: perm.status });
    }

    const body = await req.json();
    const res = await createPaymentRecordAction(body);
    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: res.data }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create payment record.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
