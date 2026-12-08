import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  deletePaymentRecordAction,
  updatePaymentBankEntityAction,
  updatePaymentRecordAction,
} from "@/lib/actions/payments";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();

    // Lightweight inline Bank Entity switch (Accounts / Super Admin only)
    const isInlineBankEntityPatch =
      body &&
      typeof body === "object" &&
      ("bankType" in body || "bankEntity" in body) &&
      !("amount" in body) &&
      !("clientName" in body);

    const res = isInlineBankEntityPatch
      ? await updatePaymentBankEntityAction(id, body.bankType ?? body.bankEntity)
      : await updatePaymentRecordAction(id, body);

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Failed to update payment record." },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json({ success: true, data: res.data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update payment record.";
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
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await params;
    const res = await deletePaymentRecordAction(id);

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Failed to delete payment record." },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete payment record.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
