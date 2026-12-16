import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { clockOutAction } from "@/lib/actions/attendance";
import { logUserActivity } from "@/lib/activityLogger";
import { extractClientIpFromHeaders } from "@/lib/hrms/office-network";

export const dynamic = "force-dynamic";

/**
 * POST /api/hrms/attendance/clock-out
 * Enforces strict 100m branch geofence verification on server side before recording clock-out.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const requestedEmployeeId =
      typeof body?.employeeId === "string" ? body.employeeId : undefined;
    const latitude =
      body?.latitude !== null && body?.latitude !== undefined && body?.latitude !== ""
        ? Number(body.latitude)
        : NaN;
    const longitude =
      body?.longitude !== null && body?.longitude !== undefined && body?.longitude !== ""
        ? Number(body.longitude)
        : NaN;
    const remoteOverride = Boolean(body?.remoteOverride);
    const punchMethod =
      typeof body?.punchMethod === "string" ? body.punchMethod : undefined;
    const clientIp = extractClientIpFromHeaders(req.headers);

    const canOverrideEmployee =
      user.systemRole === "SUPER_ADMIN" || user.systemRole === "HR_ADMIN";
    const targetEmployeeId = canOverrideEmployee ? requestedEmployeeId : user.id;

    const result = await clockOutAction(targetEmployeeId, {
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
      remoteOverride: user.systemRole === "SUPER_ADMIN" && remoteOverride,
      punchMethod,
      clientIp,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || "Failed to clock out." },
        { status: result.statusCode || 400 }
      );
    }

    await logUserActivity({
      userId: user.id,
      employeeId: targetEmployeeId,
      actorName: user.name,
      suite: "HRMS",
      module: "ATTENDANCE",
      action: "CLOCKED_OUT",
      entityRef: punchMethod || "WEB",
      summary: `Clocked Out (${punchMethod || "WEB"})`,
      metadata: { href: "/hrms/attendance" },
    });

    return NextResponse.json({ success: true, data: result.data });
  } catch (error) {
    console.error("[Clock-Out API Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}
