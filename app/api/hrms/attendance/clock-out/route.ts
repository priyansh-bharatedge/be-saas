import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { clockOutAction } from "@/lib/actions/attendance";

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
      typeof body?.latitude === "number" ? body.latitude : Number(body?.latitude);
    const longitude =
      typeof body?.longitude === "number" ? body.longitude : Number(body?.longitude);
    const remoteOverride = Boolean(body?.remoteOverride);

    const canOverrideEmployee =
      user.systemRole === "SUPER_ADMIN" || user.systemRole === "HR_ADMIN";
    const targetEmployeeId = canOverrideEmployee ? requestedEmployeeId : user.id;

    const result = await clockOutAction(targetEmployeeId, {
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
      remoteOverride: user.systemRole === "SUPER_ADMIN" && remoteOverride,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || "Failed to clock out." },
        { status: result.statusCode || 400 }
      );
    }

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
