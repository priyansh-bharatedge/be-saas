import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { requireDashboardAccess } from "@/lib/auth/rbac";
import { getSuperAdminBentoData } from "@/lib/actions/super-admin-bento";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const access = await requireDashboardAccess(user, "super_admin_command");
    if (!access.allowed) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const { searchParams } = new URL(req.url);
    const range = searchParams.get("range") || "monthly";
    const from = searchParams.get("from") || undefined;
    const to = searchParams.get("to") || undefined;

    const data = await getSuperAdminBentoData({ range, from, to });
    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    const errMessage =
      error instanceof Error ? error.message : "Failed to fetch bento dashboard data";
    console.error("[SuperAdmin Bento API Error]:", error);
    return NextResponse.json(
      { error: errMessage },
      { status: 500 }
    );
  }
}
