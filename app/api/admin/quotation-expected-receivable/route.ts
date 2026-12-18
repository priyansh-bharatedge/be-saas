import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { isSuperAdminUser, requireDashboardAccess } from "@/lib/auth/rbac";
import { normalizeBranchKey } from "@/lib/dashboard/revenue";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

function toIstDateKey(dt: Date): string {
  return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function getIstMondayDateKey(now: Date): string {
  const istStr = toIstDateKey(now);
  const [y, m, d] = istStr.split("-").map(Number);
  const utcMid = new Date(Date.UTC(y, m - 1, d));
  const day = utcMid.getUTCDay(); // 0=Sun, 1=Mon, ...
  const diffToMon = day === 0 ? 6 : day - 1;
  utcMid.setUTCDate(utcMid.getUTCDate() - diffToMon);
  return utcMid.toISOString().slice(0, 10);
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
    const yesterdayIst = toIstDateKey(new Date(now.getTime() - 24 * 60 * 60 * 1000));
    const weekStartIst = getIstMondayDateKey(now);

    const rawQuotations = await db.quotation.findMany({
      where: {
        ...(employeeIdFilter ? { preparedById: employeeIdFilter } : {}),
      },
      select: {
        id: true,
        grandTotal: true,
        createdAt: true,
        preparedById: true,
        preparedBy: {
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

    const quotations = targetBranchKey
      ? rawQuotations.filter(
          (q) => normalizeBranchKey(q.preparedBy?.branch) === targetBranchKey
        )
      : rawQuotations;

    let totalAllNetPayable = 0;
    let totalAllCount = 0;
    let todayNetPayable = 0;
    let todayCount = 0;
    let yesterdayNetPayable = 0;
    let yesterdayCount = 0;
    let thisWeekNetPayable = 0;
    let thisWeekCount = 0;
    let customNetPayable = 0;
    let customCount = 0;

    const employeeMap = new Map<
      string,
      {
        employeeId: string;
        name: string;
        email: string;
        branch: string;
        totalNetPayable: number;
        quotationCount: number;
      }
    >();

    for (const q of quotations) {
      const amount = Number(q.grandTotal) || 0;
      const qIst = toIstDateKey(q.createdAt);

      totalAllNetPayable += amount;
      totalAllCount += 1;

      if (qIst === todayIst) {
        todayNetPayable += amount;
        todayCount += 1;
      }

      if (qIst === yesterdayIst) {
        yesterdayNetPayable += amount;
        yesterdayCount += 1;
      }

      if (qIst >= weekStartIst && qIst <= todayIst) {
        thisWeekNetPayable += amount;
        thisWeekCount += 1;
      }

      const inCustom =
        (!from || qIst >= from) && (!to || qIst <= to) && Boolean(from || to);
      if (inCustom) {
        customNetPayable += amount;
        customCount += 1;
      }

      const empId = q.preparedById || "unassigned";
      const empName = q.preparedBy
        ? `${q.preparedBy.firstName} ${q.preparedBy.lastName}`.trim()
        : "Unassigned";
      const existingEmp = employeeMap.get(empId) || {
        employeeId: empId,
        name: empName,
        email: q.preparedBy?.workEmail || "",
        branch: q.preparedBy?.branch || "",
        totalNetPayable: 0,
        quotationCount: 0,
      };
      existingEmp.totalNetPayable += amount;
      existingEmp.quotationCount += 1;
      employeeMap.set(empId, existingEmp);
    }

    const employees = Array.from(employeeMap.values()).sort(
      (a, b) => b.totalNetPayable - a.totalNetPayable
    );

    return NextResponse.json(
      {
        success: true,
        period,
        todayIst,
        yesterdayIst,
        weekStartIst,
        totalAllNetPayable,
        totalAllCount,
        todayNetPayable,
        todayCount,
        yesterdayNetPayable,
        yesterdayCount,
        thisWeekNetPayable,
        thisWeekCount,
        customNetPayable,
        customCount,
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
      error instanceof Error
        ? error.message
        : "Failed to compute quotation expected receivable.";
    console.error("[GET /api/admin/quotation-expected-receivable Error]:", error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
