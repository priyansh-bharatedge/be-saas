import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  createOrUpdateShiftAction,
  deleteShiftAction,
} from "@/lib/actions/shifts";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = await db.shift.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ success: false, error: "Shift not found." }, { status: 404 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const res = await createOrUpdateShiftAction({
    id,
    name: typeof body.name === "string" ? body.name : existing.name,
    startTimeIST:
      typeof body.startTimeIST === "string"
        ? body.startTimeIST
        : existing.startTimeIST,
    endTimeIST:
      typeof body.endTimeIST === "string" ? body.endTimeIST : existing.endTimeIST,
    applicableDays: Array.isArray(body.applicableDays)
      ? body.applicableDays.map(String)
      : existing.applicableDays,
    applyToAll:
      typeof body.applyToAll === "boolean" ? body.applyToAll : existing.applyToAll,
    isActive: typeof body.isActive === "boolean" ? body.isActive : existing.isActive,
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
      typeof body.earlyLockStartIST === "string"
        ? body.earlyLockStartIST
        : existing.earlyLockStartIST,
    earlyClockInOpenIST:
      typeof body.earlyClockInOpenIST === "string"
        ? body.earlyClockInOpenIST
        : existing.earlyClockInOpenIST,
    flexEndIST:
      typeof body.flexEndIST === "string" ? body.flexEndIST : existing.flexEndIST,
    lateMarkEndIST:
      typeof body.lateMarkEndIST === "string"
        ? body.lateMarkEndIST
        : existing.lateMarkEndIST,
  });

  if (!res.success) {
    return NextResponse.json(
      {
        success: false,
        code: res.code,
        conflicts: res.conflicts,
        error: res.error || "Failed to update shift.",
      },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true, data: res.data });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  }

  const { id } = await context.params;
  const res = await deleteShiftAction(id);
  if (!res.success) {
    return NextResponse.json(
      { success: false, error: res.error || "Failed to delete shift." },
      { status: res.statusCode || 400 }
    );
  }

  return NextResponse.json({ success: true });
}
