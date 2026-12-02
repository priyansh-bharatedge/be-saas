import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getSuperAdminHierarchyData } from "@/lib/actions/super-admin-hierarchy";
import { Role, SystemRole } from "@prisma/client";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const isSuperAdmin =
      user.role === Role.Admin ||
      user.systemRole === SystemRole.SUPER_ADMIN;

    if (!isSuperAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Super Admin access required." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const range = searchParams.get("range") || "monthly";
    const from = searchParams.get("from") || undefined;
    const to = searchParams.get("to") || undefined;
    const branch = searchParams.get("branch") || undefined;

    const data = await getSuperAdminHierarchyData({ range, from, to, branch });
    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    const errMessage =
      error instanceof Error ? error.message : "Failed to fetch sales hierarchy data";
    console.error("[SuperAdmin Hierarchy API Error]:", error);
    return NextResponse.json(
      { error: errMessage },
      { status: 500 }
    );
  }
}
