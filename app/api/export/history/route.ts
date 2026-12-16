import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { resolveUserPermissions } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }
    const resolved = await resolveUserPermissions(user);
    const perm = resolved.modules["CRM:data_export"];
    if (!resolved.isSuperAdmin && !perm?.canView && !perm?.canExport) {
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }

    const logs = await db.exportAuditLog.findMany({
      where: resolved.isSuperAdmin ? {} : { employeeId: user.id },
      include: {
        employee: {
          select: { firstName: true, lastName: true, workEmail: true, department: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 150,
    });

    return NextResponse.json({ success: true, logs });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to load export history." },
      { status: 500 }
    );
  }
}
