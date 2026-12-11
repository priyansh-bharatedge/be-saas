import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { canManageFunnelWorkspace } from "@/lib/hrms/sales-funnel";
import { runMorningFollowUpReminder } from "@/lib/crm/sales-funnel-morning-reminder";

export const dynamic = "force-dynamic";

async function handleMorningReminder(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret =
      process.env.CRON_SECRET || "bharatedge-cron-secure-key-2026-superadmin-agent";
    const isCronAuthorized = authHeader === `Bearer ${cronSecret}`;

    if (!isCronAuthorized) {
      const user = await getCurrentUser();
      if (!user) {
        return NextResponse.json(
          { success: false, error: "Unauthorized." },
          { status: 401 }
        );
      }
      const emp = await db.employee.findUnique({
        where: { id: user.id },
        select: { designation: true },
      });
      if (!canManageFunnelWorkspace(user, emp?.designation)) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Forbidden: CRON_SECRET or Super Admin / Sales HOD / Lead Handler session required.",
          },
          { status: 403 }
        );
      }
    }

    const dryRun = req.nextUrl.searchParams.get("dryRun") === "true";
    const result = await runMorningFollowUpReminder({ dryRun });

    return NextResponse.json({
      success: true,
      ...result,
      executedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    console.error("[Sales Funnel Morning Reminder Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error ? err.message : "Morning reminder job failed.",
      },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleMorningReminder(req);
}

export async function POST(req: NextRequest) {
  return handleMorningReminder(req);
}
