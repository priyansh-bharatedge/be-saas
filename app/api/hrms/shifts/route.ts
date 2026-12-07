import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  createOrUpdateShiftAction,
  getShiftsWorkspaceAction,
} from "@/lib/actions/shifts";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  }

  const res = await getShiftsWorkspaceAction();
  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to load shifts." },
      { status: res.statusCode || 400 }
    );
  }
  return NextResponse.json({ success: true, data: res.data });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createOrUpdateShiftAction({
    name: typeof body.name === "string" ? body.name : "",
    startTimeIST: typeof body.startTimeIST === "string" ? body.startTimeIST : "",
    endTimeIST: typeof body.endTimeIST === "string" ? body.endTimeIST : "",
    applicableDays: Array.isArray(body.applicableDays)
      ? body.applicableDays.map(String)
      : [],
    applyToAll: Boolean(body.applyToAll),
    assignEmployeeIds: Array.isArray(body.assignEmployeeIds)
      ? body.assignEmployeeIds.map(String)
      : undefined,
    effectiveFrom:
      typeof body.effectiveFrom === "string" ? body.effectiveFrom : undefined,
    effectiveTo:
      body.effectiveTo === null || typeof body.effectiveTo === "string"
        ? body.effectiveTo
        : undefined,
    replaceOverlapping: Boolean(body.replaceOverlapping),
    earlyLockStartIST:
      typeof body.earlyLockStartIST === "string" ? body.earlyLockStartIST : undefined,
    earlyClockInOpenIST:
      typeof body.earlyClockInOpenIST === "string"
        ? body.earlyClockInOpenIST
        : undefined,
    flexEndIST: typeof body.flexEndIST === "string" ? body.flexEndIST : undefined,
    lateMarkEndIST:
      typeof body.lateMarkEndIST === "string" ? body.lateMarkEndIST : undefined,
  });

  if (!res.success) {
    return NextResponse.json(
      {
        success: false,
        code: res.code,
        conflicts: res.conflicts,
        error: res.error || "Failed to create shift.",
      },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true, data: res.data }, { status: 201 });
}
