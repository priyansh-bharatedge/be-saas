import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { clockInAction } from "@/lib/actions/attendance";
import { isMobileRequestHeaders } from "@/lib/hrms/attendance-rules";

export const dynamic = "force-dynamic";

/**
 * POST /api/hrms/attendance/clock-in
 * Enforces strict Desktop/Laptop-only Clock-In by inspecting User-Agent & Sec-CH-UA-Mobile headers.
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

    const userAgent = req.headers.get("user-agent");
    const secChUaMobile = req.headers.get("sec-ch-ua-mobile");

    if (isMobileRequestHeaders(userAgent, secChUaMobile)) {
      return NextResponse.json(
        {
          success: false,
          error: "Time Tracker can only be started from a Desktop or Laptop.",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const requestedEmployeeId =
      typeof body?.employeeId === "string" ? body.employeeId : undefined;

    // Only allow clocking in for self unless HR/Super Admin
    const canOverrideEmployee =
      user.systemRole === "SUPER_ADMIN" || user.systemRole === "HR_ADMIN";
    const targetEmployeeId = canOverrideEmployee ? requestedEmployeeId : user.id;

    const result = await clockInAction(targetEmployeeId);
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || "Failed to clock in." },
        { status: 400 }
      );
    }

    return NextResponse.json({ success: true, data: result.data });
  } catch (error) {
    console.error("[Clock-In API Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}
