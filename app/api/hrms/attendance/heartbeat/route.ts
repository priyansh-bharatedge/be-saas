import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { updatePresenceAction } from "@/lib/actions/chat";

export const dynamic = "force-dynamic";

/**
 * POST /api/hrms/attendance/heartbeat
 * Tracks portal activity heartbeats without ever overwriting explicit MEETING_MODE or ON_BREAK states.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    let status: "online" | "offline" | "idle_timeout" = "online";
    let activeInteraction = false;
    let lastInteractionAtMs: number | undefined;

    try {
      const body = await req.json();
      if (
        body?.status === "offline" ||
        body?.status === "online" ||
        body?.status === "idle_timeout"
      ) {
        status = body.status;
      }
      if (typeof body?.activeInteraction === "boolean") {
        activeInteraction = body.activeInteraction;
      }
      if (typeof body?.lastInteractionAtMs === "number" && Number.isFinite(body.lastInteractionAtMs)) {
        lastInteractionAtMs = body.lastInteractionAtMs;
      }
    } catch {
      // Fallback to default online heartbeat
    }

    const res = await updatePresenceAction(status, {
      activeInteraction,
      lastInteractionAtMs,
    });
    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      ...(res.data ?? { isOnline: status === "online" }),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
