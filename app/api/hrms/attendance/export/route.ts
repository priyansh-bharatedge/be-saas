import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { generateAttendanceExportResponse } from "@/lib/hrms/attendance-export";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    return await generateAttendanceExportResponse(user, body);
  } catch (error: unknown) {
    console.error("[Attendance Export API Error]:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to generate export file.",
      },
      { status: 500 }
    );
  }
}
