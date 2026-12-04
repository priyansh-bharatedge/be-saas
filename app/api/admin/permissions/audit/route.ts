import { NextResponse } from "next/server";
import { Role, SystemRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser } from "@/lib/auth/rbac";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const isSuperAdmin = isSuperAdminUser(user);
    if (!isSuperAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Audit log is strictly restricted to Super Admin." },
        { status: 403 }
      );
    }

    const logs = await db.permissionAuditLog.findMany({
      take: 60,
      orderBy: { createdAt: "desc" },
      include: {
        changedBy: {
          select: { firstName: true, lastName: true, workEmail: true },
        },
        targetEmployee: {
          select: { firstName: true, lastName: true, workEmail: true, employeeId: true },
        },
      },
    });

    return NextResponse.json({ success: true, logs });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load audit logs.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
