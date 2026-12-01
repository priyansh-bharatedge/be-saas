import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  canManageFunnelWorkspace,
  runSalesFunnelEscalationEngine,
} from "@/lib/hrms/sales-funnel";

export const dynamic = "force-dynamic";

async function handleEscalationCron(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret =
      process.env.CRON_SECRET || "bharatedge-cron-secure-key-2026-superadmin-agent";
    const isCronAuthorized = authHeader === `Bearer ${cronSecret}`;

    let userId: string | null = null;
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
            error: "Forbidden: CRON_SECRET or Super Admin / Sales HOD / Lead Handler session required.",
          },
          { status: 403 }
        );
      }
      userId = user.id;
    }

    const summary = await runSalesFunnelEscalationEngine(userId);
    revalidatePath("/crm/sales-funnel");

    return NextResponse.json({
      success: true,
      summary,
      executedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    console.error("[Sales Funnel Escalations Cron Error]:", err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Escalation engine failed.",
      },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleEscalationCron(req);
}

export async function POST(req: NextRequest) {
  return handleEscalationCron(req);
}
