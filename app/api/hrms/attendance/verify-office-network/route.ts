import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  extractClientIpFromHeaders,
  verifyBranchOfficeIp,
} from "@/lib/hrms/office-network";

export const dynamic = "force-dynamic";

/**
 * GET /api/hrms/attendance/verify-office-network
 * Verifies whether the client's public IP matches the logged-in employee's assigned branch OFFICE_IP_* allowlist.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        { verified: false, error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    const employee = await db.employee.findUnique({
      where: { id: user.id },
      select: { branch: true },
    });

    const clientIp = extractClientIpFromHeaders(req.headers);
    const result = verifyBranchOfficeIp(employee?.branch ?? null, clientIp);

    return NextResponse.json({
      verified: result.verified,
      branch: result.branch,
      clientIp: result.clientIp,
    });
  } catch (error) {
    console.error("[Verify Office Network Error]:", error);
    return NextResponse.json(
      {
        verified: false,
        branch: "",
        clientIp: "",
        error: error instanceof Error ? error.message : "Failed to verify office network.",
      },
      { status: 500 }
    );
  }
}
