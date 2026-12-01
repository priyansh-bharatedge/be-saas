import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { isHrAdminRole } from "@/lib/auth/rbac";
import { runMonthlyPayrollEngine } from "@/lib/hrms/payroll-engine";
import { getIstComponents } from "@/lib/hrms/attendance-rules";

export const dynamic = "force-dynamic";

/**
 * GET / POST /api/cron/hrms/generate-payroll
 * Protected by CRON_SECRET (or HR Admin / Super Admin session for manual execution).
 * Idempotent per employeeId + month + year.
 * Defaults to prior month during new-month cron rollover (days 1-5 IST), or current month at month-end.
 */
async function handleCron(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret =
      process.env.CRON_SECRET || "bharatedge-cron-secure-key-2026-superadmin-agent";
    const isCronAuthorized = authHeader === `Bearer ${cronSecret}`;

    let isManualAuthorized = false;
    if (!isCronAuthorized) {
      const user = await getCurrentUser();
      if (user && isHrAdminRole(user)) {
        isManualAuthorized = true;
      }
    }

    if (!isCronAuthorized && !isManualAuthorized) {
      return NextResponse.json(
        {
          success: false,
          error: "Unauthorized: Invalid CRON_SECRET or HR/Super Admin session required.",
        },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const ist = getIstComponents(new Date());

    let month = Number(searchParams.get("month"));
    let year = Number(searchParams.get("year"));

    if (!month || month < 1 || month > 12 || !year || year < 2024) {
      // New-month rollover (1st-5th of month) computes prior completed month automatically
      if (ist.day <= 5) {
        const prevMonth = ist.month === 0 ? 12 : ist.month;
        const prevYear = ist.month === 0 ? ist.year - 1 : ist.year;
        month = prevMonth;
        year = prevYear;
      } else {
        month = ist.month + 1;
        year = ist.year;
      }
    }

    const result = await runMonthlyPayrollEngine({ month, year });

    revalidatePath("/hrms/payroll");
    revalidatePath("/hrms/inbox");

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("[CronGeneratePayroll Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to run payroll cron.",
      },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleCron(req);
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}

