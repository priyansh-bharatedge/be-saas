import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePermission, isSuperAdminUser } from "@/lib/auth/rbac";
import { deleteLeadAction, updateLeadAction } from "@/lib/actions/crm";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const guard = await requirePermission(user, "CRM", "leads", "canEdit");
    if (!guard.allowed) {
      return NextResponse.json({ success: false, error: guard.error }, { status: guard.status });
    }

    const { id } = await context.params;
    const body = await req.json();
    const result = await updateLeadAction(id, body);
    if (!result.success) {
      const status = result.error?.toLowerCase().includes("permission") ? 403 : 400;
      return NextResponse.json({ success: false, error: result.error }, { status });
    }

    return NextResponse.json({ success: true, data: result.data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update lead.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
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

    const perm = await requirePermission(user, "CRM", "leads", "canDelete");
    if (!perm.allowed) {
      return NextResponse.json(
        { success: false, error: perm.error },
        { status: perm.status }
      );
    }

    const { id } = await context.params;
    const result = await deleteLeadAction(id);
    if (!result.success) {
      const status = result.error?.toLowerCase().includes("permission") ? 403 : 400;
      return NextResponse.json({ success: false, error: result.error }, { status });
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete lead.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
