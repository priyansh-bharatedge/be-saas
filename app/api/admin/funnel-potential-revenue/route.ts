import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser, requireDashboardAccess } from "@/lib/auth/rbac";
import { normalizeBranchKey } from "@/lib/dashboard/revenue";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function toIstDateKey(dt: Date): string {
  return istDateFormatter.format(dt);
}

function getIstDayBounds(dateKey: string): { startMs: number; endMs: number } {
  const startMs = new Date(`${dateKey}T00:00:00.000+05:30`).getTime();
  const endMs = new Date(`${dateKey}T23:59:59.999+05:30`).getTime();
  return { startMs, endMs };
}

interface PeriodBucket {
  totalTicketSize: number;
  rowCount: number;
  zeroTicketCount: number;
}

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const access = await requireDashboardAccess(user, "super_admin_command");
    const isHod = user.systemRole === "HOD";
    if (!access.allowed && !isSuperAdminUser(user) && !isHod) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const { searchParams } = new URL(req.url);
    const period = (searchParams.get("period") || "all").toLowerCase();
    const from = searchParams.get("from")?.trim() || "";
    const to = searchParams.get("to")?.trim() || "";
    const branchFilter = (
      searchParams.get("branch") ||
      searchParams.get("branchId") ||
      searchParams.get("branchName") ||
      ""
    ).trim();
    const hasBranchFilter = Boolean(branchFilter && branchFilter.toUpperCase() !== "ALL");
    const targetBranchKey = hasBranchFilter ? normalizeBranchKey(branchFilter) : null;
    const employeeIdFilter = searchParams.get("employeeId")?.trim() || "";

    const now = new Date();
    const todayIst = toIstDateKey(now);
    const todayBounds = getIstDayBounds(todayIst);
    const yesterdayIst = toIstDateKey(new Date(todayBounds.startMs - 12 * 60 * 60 * 1000));
    const yesterdayBounds = getIstDayBounds(yesterdayIst);
    const customStartMs = from ? new Date(`${from}T00:00:00.000+05:30`).getTime() : null;
    const customEndMs = to ? new Date(`${to}T23:59:59.999+05:30`).getTime() : null;

    const rawEntries = await db.salesFunnelEntry.findMany({
      where: {
        ...(employeeIdFilter ? { bdmId: employeeIdFilter } : {}),
      },
      select: {
        id: true,
        bdmId: true,
        ticketSize: true,
        importedAt: true,
        updatedAt: true,
        bdm: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            workEmail: true,
            branch: true,
          },
        },
      },
    });

    const entries = targetBranchKey
      ? rawEntries.filter((row) => normalizeBranchKey(row.bdm?.branch) === targetBranchKey)
      : rawEntries;

    const today: PeriodBucket = { totalTicketSize: 0, rowCount: 0, zeroTicketCount: 0 };
    const yesterday: PeriodBucket = { totalTicketSize: 0, rowCount: 0, zeroTicketCount: 0 };
    const custom: PeriodBucket = { totalTicketSize: 0, rowCount: 0, zeroTicketCount: 0 };
    const allTime: PeriodBucket = { totalTicketSize: 0, rowCount: 0, zeroTicketCount: 0 };

    const employeeMap = new Map<
      string,
      {
        employeeId: string;
        name: string;
        email: string;
        branch: string;
        totalTicketSize: number;
        rowCount: number;
        zeroTicketCount: number;
      }
    >();

    for (const row of entries) {
      const ticket = Number(row.ticketSize) || 0;
      const isZero = row.ticketSize === null || row.ticketSize === undefined || ticket <= 0;
      const rowTs = new Date(row.updatedAt || row.importedAt).getTime();

      allTime.totalTicketSize += ticket;
      allTime.rowCount += 1;
      if (isZero) allTime.zeroTicketCount += 1;

      if (rowTs >= todayBounds.startMs && rowTs <= todayBounds.endMs) {
        today.totalTicketSize += ticket;
        today.rowCount += 1;
        if (isZero) today.zeroTicketCount += 1;
      }

      if (rowTs >= yesterdayBounds.startMs && rowTs <= yesterdayBounds.endMs) {
        yesterday.totalTicketSize += ticket;
        yesterday.rowCount += 1;
        if (isZero) yesterday.zeroTicketCount += 1;
      }

      const inCustom =
        Boolean(from || to) &&
        (customStartMs === null || Number.isNaN(customStartMs) || rowTs >= customStartMs) &&
        (customEndMs === null || Number.isNaN(customEndMs) || rowTs <= customEndMs);
      if (inCustom) {
        custom.totalTicketSize += ticket;
        custom.rowCount += 1;
        if (isZero) custom.zeroTicketCount += 1;
      }

      const bdmName = row.bdm
        ? `${row.bdm.firstName} ${row.bdm.lastName}`.trim()
        : "Unknown BDM";
      const existingEmp = employeeMap.get(row.bdmId) || {
        employeeId: row.bdmId,
        name: bdmName,
        email: row.bdm?.workEmail || "",
        branch: row.bdm?.branch || "",
        totalTicketSize: 0,
        rowCount: 0,
        zeroTicketCount: 0,
      };
      existingEmp.totalTicketSize += ticket;
      existingEmp.rowCount += 1;
      if (isZero) existingEmp.zeroTicketCount += 1;
      employeeMap.set(row.bdmId, existingEmp);
    }

    const employees = Array.from(employeeMap.values()).sort(
      (a, b) => b.totalTicketSize - a.totalTicketSize
    );

    const activeBucket =
      period === "today"
        ? today
        : period === "yesterday"
        ? yesterday
        : period === "custom"
        ? custom
        : allTime;

    return NextResponse.json(
      {
        success: true,
        todayIst,
        yesterdayIst,
        period,
        today,
        yesterday,
        custom,
        allTime,
        activeZeroTicketCount: activeBucket.zeroTicketCount,
        employees,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to compute funnel potential revenue.";
    console.error("[GET /api/admin/funnel-potential-revenue Error]:", error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
