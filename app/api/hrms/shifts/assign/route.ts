import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  assignEmployeesToShiftAction,
  unassignShiftAssignmentAction,
} from "@/lib/actions/shifts";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await assignEmployeesToShiftAction({
    shiftId: typeof body.shiftId === "string" ? body.shiftId : "",
    employeeIds: Array.isArray(body.employeeIds)
      ? body.employeeIds.map(String)
      : [],
    effectiveFrom:
      typeof body.effectiveFrom === "string" ? body.effectiveFrom : undefined,
    effectiveTo:
      body.effectiveTo === null || typeof body.effectiveTo === "string"
        ? body.effectiveTo
        : undefined,
    replaceOverlapping: Boolean(body.replaceOverlapping),
  });

  if (!res.success) {
    return NextResponse.json(
      {
        success: false,
        code: res.code,
        conflicts: res.conflicts,
        error: res.error || "Failed to assign employees.",
      },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const assignmentId = searchParams.get("assignmentId") || "";
  if (!assignmentId) {
    return NextResponse.json(
      { success: false, error: "assignmentId query parameter is required." },
      { status: 400 }
    );
  }

  const res = await unassignShiftAssignmentAction(assignmentId);
  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to unassign shift." },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true });
}
