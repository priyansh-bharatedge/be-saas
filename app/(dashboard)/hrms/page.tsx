import { redirect } from "next/navigation";
import PageTransition from "@/components/animations/PageTransition";
import HoverCard from "@/components/animations/HoverCard";
import { Button } from "@/components/ui/button";
import {
  Users,
  UserCheck,
  CalendarDays,
  ShieldCheck,
  UserPlus,
  Clock,
  Cake,
  PartyPopper,
  ArrowUpRight,
  Building2,
  Activity,
} from "lucide-react";
import Link from "next/link";
import ClockWidget from "@/components/attendance/ClockWidget";
import { getTodayAttendanceAction } from "@/lib/actions/attendance";
import { getCurrentUser } from "@/lib/auth/session";
import { isHrAdminRole, canCreateEmployee } from "@/lib/auth/rbac";
import { db } from "@/lib/db";
import EmployeePersonalDashboard from "@/components/hrms/EmployeePersonalDashboard";
import { getTodaysBirthdaysAndNotify } from "@/lib/hrms/birthdays";
import { getIstComponents } from "@/lib/hrms/attendance-rules";
import { calculateNetWorkingDuration } from "@/lib/hrms/attendance-duration";
import { getDailyQuoteIndex, getIstDateClockInfo } from "@/lib/hrms/daily-quotes";
import HrmsHeroGreeting from "@/components/hrms/HrmsHeroGreeting";
import HrmsOverviewAutoRefresh from "@/components/hrms/HrmsOverviewAutoRefresh";
import ViewAsOversightBanner from "@/components/layout/ViewAsOversightBanner";
import { DashboardAccessDenied } from "@/components/auth/DashboardAccessDenied";
import { hasDashboardAccess } from "@/lib/auth/permissions";
import {
  resolveAuthorizedViewAsUser,
  ViewAsAuthorizationError,
} from "@/lib/auth/view-as";

export const dynamic = "force-dynamic";

function getBaseDepartmentName(rawDept?: string | null): string {
  const clean = (rawDept || "").trim();
  if (!clean) return "Unassigned";
  const base = clean.split("-")[0].trim();
  return base || clean;
}

interface HRMSOverviewPageProps {
  searchParams: Promise<{ viewAsUserId?: string }>;
}

export default async function HRMSOverviewPage({ searchParams }: HRMSOverviewPageProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const dashAccess = await hasDashboardAccess(user, "hrms_overview");
  if (!dashAccess.allowed) {
    return (
      <DashboardAccessDenied
        title="HRMS Overview Dashboard Restricted"
        routeBadge="/hrms"
      />
    );
  }

  const sp = await searchParams;
  let viewAsContext;
  try {
    viewAsContext = await resolveAuthorizedViewAsUser(user, sp.viewAsUserId);
  } catch (err) {
    const message =
      err instanceof ViewAsAuthorizationError
        ? err.message
        : "Forbidden: You are not authorized to inspect this employee's dashboard.";
    return (
      <div className="p-8 rounded-2xl bg-white/80 dark:bg-slate-900/70 border border-rose-200 dark:border-rose-900/40 text-center space-y-3">
        <p className="text-sm font-bold text-rose-700 dark:text-rose-400">
          Inspection Access Denied
        </p>
        <p className="text-xs text-slate-500">{message}</p>
        <Link href="/admin">
          <Button variant="outline" size="sm" className="h-8 text-xs rounded-full mt-2">
            Back to Super Admin Command Center
          </Button>
        </Link>
      </div>
    );
  }

  const isInspecting = viewAsContext.isInspecting;
  const inspectedEmployee = viewAsContext.inspectedEmployee;
  const targetUser = viewAsContext.effectiveUser;

  const attendanceRes = await getTodayAttendanceAction(
    isInspecting ? targetUser.id : undefined
  );
  const initialClockData = attendanceRes.success ? attendanceRes.data : null;
  const { birthdays: todaysBirthdays } = await getTodaysBirthdaysAndNotify();

  const isHrOrAdmin = isHrAdminRole(user);

  // 1. Regular Employees OR Oversight Inspection Mode: Render strictly scoped Personal Employee Dashboard
  if (!isHrOrAdmin || isInspecting) {
    const employee = await db.employee.findFirst({
      where: isInspecting
        ? { id: targetUser.id }
        : { OR: [{ id: user.id }, { workEmail: user.email }] },
      include: {
        teamLeader: { select: { firstName: true, lastName: true, employeeId: true } },
        reportingManager: { select: { firstName: true, lastName: true, employeeId: true } },
        leaveBalances: { where: { year: new Date().getFullYear() } },
      },
    });

    if (!employee) {
      redirect("/login");
    }

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    const [monthlyAttendance, recentLeaveRequests, pendingRequestsCount, recentAttendanceLogs] =
      await Promise.all([
        db.attendance.findMany({
          where: {
            employeeId: employee.id,
            date: { gte: startOfMonth, lte: endOfMonth },
          },
          orderBy: { date: "desc" },
        }),
        db.leaveRequest.findMany({
          where: { employeeId: employee.id },
          orderBy: { createdAt: "desc" },
          take: 5,
        }),
        db.leaveRequest.count({
          where: { employeeId: employee.id, finalStatus: "PENDING" },
        }),
        db.attendance.findMany({
          where: { employeeId: employee.id },
          orderBy: { date: "desc" },
          take: 5,
          include: {
            sessions: { select: { startTime: true, endTime: true, status: true } },
            breaks: { select: { breakInAt: true, breakOutAt: true, durationMinutes: true } },
          },
        }),
      ]);

    const normalizedRecentLogs = recentAttendanceLogs.map((log) => ({
      ...log,
      totalActiveHours: calculateNetWorkingDuration({
        clockInTime: log.clockInTime,
        clockOutTime: log.clockOutTime,
        currentStatus: log.currentStatus,
        sessions: log.sessions,
        breaks: log.breaks,
        totalBreakMinutes: log.totalBreakMinutes,
        storedTotalActiveHours: log.totalActiveHours,
        now,
      }).netHours,
    }));

    const daysPresent = monthlyAttendance.filter(
      (a) => a.clockInTime !== null || a.totalActiveHours > 0
    ).length;

    let workingDaysElapsed = 0;
    for (let d = new Date(startOfMonth); d <= now; d.setDate(d.getDate() + 1)) {
      if (d.getDay() !== 0) {
        workingDaysElapsed++;
      }
    }
    workingDaysElapsed = Math.max(workingDaysElapsed, 1);
    const attendancePercentage = Math.min(
      100,
      Math.round((daysPresent / workingDaysElapsed) * 100)
    );

    let leaveBalances = employee.leaveBalances || [];
    if (leaveBalances.length === 0) {
      const currentYear = now.getFullYear();
      const defaultTypes = [
        { leaveType: "PAID_LEAVE" as const, allocatedDays: 12 },
        { leaveType: "SHORT_LEAVE" as const, allocatedDays: 0 },
      ];
      for (const def of defaultTypes) {
        await db.leaveBalance.upsert({
          where: {
            employeeId_leaveType_year: {
              employeeId: employee.id,
              leaveType: def.leaveType,
              year: currentYear,
            },
          },
          update: {},
          create: {
            employeeId: employee.id,
            leaveType: def.leaveType,
            year: currentYear,
            allocatedDays: def.allocatedDays,
            usedDays: 0,
            remainingDays: def.allocatedDays,
          },
        });
      }
      leaveBalances = await db.leaveBalance.findMany({
        where: { employeeId: employee.id, year: currentYear },
      });
    }

    const totalRemainingDays = leaveBalances.reduce((sum, b) => sum + b.remainingDays, 0);

    return (
      <div className="space-y-6">
        {isInspecting && inspectedEmployee && (
          <ViewAsOversightBanner
            inspectedEmployee={inspectedEmployee}
            currentSurface="HRMS"
          />
        )}
        <EmployeePersonalDashboard
          employee={employee}
          initialClockData={initialClockData}
          daysPresent={daysPresent}
          workingDaysElapsed={workingDaysElapsed}
          attendancePercentage={attendancePercentage}
          leaveBalances={leaveBalances as any}
          totalRemainingDays={totalRemainingDays}
          pendingRequestsCount={pendingRequestsCount}
          recentLeaveRequests={recentLeaveRequests as any}
          recentAttendanceLogs={normalizedRecentLogs as any}
          todaysBirthdays={todaysBirthdays}
          readOnly={isInspecting}
        />
      </div>
    );
  }

  // 2. HR Admin & Super Admin Roles: 100% Live PostgreSQL Telemetry
  const now = new Date();
  const ist = getIstComponents(now);
  const { hour: initialIstHour } = getIstDateClockInfo(now);
  const initialQuoteIndex = getDailyQuoteIndex(now);
  const todayStart = ist.normalizedDate;
  const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000 - 1);

  const [activeEmployees, todaysAttendances, approvedLeavesToday] = await Promise.all([
    db.employee.findMany({
      where: { status: { not: "TERMINATED" } },
      select: {
        id: true,
        department: true,
        status: true,
        isOnline: true,
      },
    }),
    db.attendance.findMany({
      where: { date: todayStart },
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            department: true,
            branch: true,
          },
        },
      },
      orderBy: { clockInTime: "desc" },
    }),
    db.leaveRequest.findMany({
      where: {
        finalStatus: "APPROVED",
        startDate: { lte: todayEnd },
        endDate: { gte: todayStart },
      },
      select: {
        id: true,
        leaveType: true,
      },
    }),
  ]);

  const totalHeadcount = activeEmployees.length;
  const activeStaffEmployees = activeEmployees.filter((e) => e.status === "ACTIVE");
  const activeStaffIds = new Set(activeStaffEmployees.map((e) => e.id));
  const onboardingCount = activeEmployees.filter((e) => e.status === "ONBOARDING").length;
  const onlineNowCount = activeEmployees.filter((e) => e.isOnline).length;

  let activeNowCount = 0;
  let inMeetingNowCount = 0;
  let onBreakNowCount = 0;
  let idleNowCount = 0;
  let clockedOutRecordedCount = 0;
  const seenTodayActiveEmpIds = new Set<string>();

  for (const att of todaysAttendances) {
    if (!activeStaffIds.has(att.employeeId)) continue;
    seenTodayActiveEmpIds.add(att.employeeId);
    if (att.currentStatus === "ACTIVE") activeNowCount++;
    else if (att.currentStatus === "MEETING_MODE") inMeetingNowCount++;
    else if (att.currentStatus === "ON_BREAK") onBreakNowCount++;
    else if (att.currentStatus === "IDLE") idleNowCount++;
    else clockedOutRecordedCount++;
  }

  const clockedOutTotalCount =
    clockedOutRecordedCount + Math.max(0, activeStaffIds.size - seenTodayActiveEmpIds.size);

  const punchedToday = todaysAttendances.filter(
    (a) => a.clockInTime !== null || a.totalActiveHours > 0
  );
  const presentTodayCount = punchedToday.length;
  const presentPercentage =
    totalHeadcount > 0 ? ((presentTodayCount / totalHeadcount) * 100).toFixed(1) : "0.0";

  const onLeaveCount = approvedLeavesToday.length;
  const paidLeaveCount = approvedLeavesToday.filter((l) => l.leaveType === "PAID_LEAVE").length;
  const shortOrOtherLeaveCount = onLeaveCount - paidLeaveCount;

  // Department roster breakdown from live PostgreSQL employees
  const deptCountsMap = new Map<string, number>();
  for (const emp of activeEmployees) {
    const baseDept = getBaseDepartmentName(emp.department);
    deptCountsMap.set(baseDept, (deptCountsMap.get(baseDept) || 0) + 1);
  }
  const deptRoster = Array.from(deptCountsMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const activeDepartmentCount = deptRoster.length;
  const recentPunches = punchedToday.slice(0, 4);
  const canAddEmployee = canCreateEmployee(user);

  const metrics = [
    {
      title: "Total Headcount",
      value: String(totalHeadcount),
      change:
        onboardingCount > 0
          ? `${onboardingCount} onboarding • ${onlineNowCount} online`
          : `${activeNowCount} active • ${idleNowCount} idle • ${clockedOutTotalCount} off`,
      icon: Users,
      tint: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-800/60",
      badgeColor: "text-emerald-600 dark:text-emerald-400",
    },
    {
      title: "Present Today",
      value: `${presentPercentage}%`,
      change: `${activeNowCount} active • ${onBreakNowCount} break • ${idleNowCount} idle`,
      icon: UserCheck,
      tint: "bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-200/80 dark:border-blue-800/60",
      badgeColor: "text-blue-600 dark:text-blue-400",
    },
    {
      title: "In Meeting",
      value: String(inMeetingNowCount),
      change: `${inMeetingNowCount} In Meeting • counts as active work`,
      icon: Activity,
      tint: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300/80 dark:border-emerald-700/60",
      badgeColor: "text-emerald-700 dark:text-emerald-400",
    },
    {
      title: "On Approved Leave",
      value: String(onLeaveCount),
      change:
        onLeaveCount > 0
          ? `${paidLeaveCount} paid / ${shortOrOtherLeaveCount} short or other`
          : "All scheduled staff active",
      icon: CalendarDays,
      tint: "bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-200/80 dark:border-amber-800/60",
      badgeColor: "text-amber-600 dark:text-amber-400",
    },
    {
      title: "Departments",
      value: `${activeDepartmentCount} Active`,
      change: "100% RBAC configured",
      icon: ShieldCheck,
      tint: "bg-violet-500/12 text-violet-600 dark:text-violet-400 border-violet-200/80 dark:border-violet-800/60",
      badgeColor: "text-violet-600 dark:text-violet-400",
    },
  ];

  const glassCardClass =
    "bg-white/65 dark:bg-slate-900/65 backdrop-blur-2xl border border-white/80 dark:border-slate-700/70 ring-1 ring-slate-900/5 dark:ring-white/5 shadow-[0_10px_35px_-10px_rgba(15,23,42,0.08)] hover:-translate-y-0.5 transition-all duration-200 rounded-2xl";

  return (
    <PageTransition>
      <HrmsOverviewAutoRefresh />
      {/* 1. Dynamic Time-Aware Greeting Hero, Daily Quote & Quick Pill Actions */}
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4 pb-6 mb-6 border-b border-slate-300/50 dark:border-slate-800/70">
        <HrmsHeroGreeting
          fullName={user.name || "Team Member"}
          initialHour={initialIstHour}
          initialQuoteIndex={initialQuoteIndex}
          badgeText="DEPT-HRMS"
        />

        <div className="flex flex-wrap items-center gap-2 xl:pt-1 shrink-0">
          <Link href="/hrms/leave">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full text-xs h-9 px-4 bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-white/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white shadow-2xs cursor-pointer"
            >
              Leave &amp; Time Off
            </Button>
          </Link>
          <Link href="/hrms/calendar">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full text-xs h-9 px-4 bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-white/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white shadow-2xs cursor-pointer"
            >
              Calendar
            </Button>
          </Link>
          <Link href="/hrms/policies">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full text-xs h-9 px-4 bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-white/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white shadow-2xs cursor-pointer"
            >
              Policies
            </Button>
          </Link>
          <Link href="/hrms/attendance">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full text-xs h-9 px-4 bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-white/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-white shadow-2xs cursor-pointer gap-1.5"
            >
              <Clock className="h-3.5 w-3.5 text-[#588594]" />
              Attendance
            </Button>
          </Link>
          {canAddEmployee && (
            <Link href="/hrms/directory/new">
              <Button
                size="sm"
                className="rounded-full text-xs h-9 px-5 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 text-white shadow-sm cursor-pointer gap-1.5"
              >
                <UserPlus className="h-3.5 w-3.5" />
                + Add Employee
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* 2. Centerpiece Two-Tone Frosted-Glass Time & Attendance Tracker Card */}
      <div className="mb-7">
        <ClockWidget initialData={initialClockData} />
      </div>

      {/* 3. 5-Column KPI Frosted-Glass Metric Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-7">
        {metrics.map((item) => {
          const Icon = item.icon;
          return (
            <HoverCard key={item.title}>
              <div className={`${glassCardClass} p-5 hover:bg-white/75 dark:hover:bg-slate-900/75`}>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {item.title}
                  </span>
                  <div
                    className={`h-9 w-9 rounded-xl border backdrop-blur-md flex items-center justify-center shadow-2xs ${item.tint}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                  {item.value}
                </div>
                <p className={`text-[11px] font-semibold mt-1.5 ${item.badgeColor}`}>
                  {item.change}
                </p>
              </div>
            </HoverCard>
          );
        })}
      </div>

      {/* Today's Birthdays Highlight */}
      {todaysBirthdays.length > 0 && (
        <div className="mb-7 rounded-2xl bg-gradient-to-r from-amber-50/85 via-white/75 to-orange-50/85 dark:from-amber-950/30 dark:via-slate-900/75 dark:to-orange-950/20 backdrop-blur-xl border border-white/70 dark:border-amber-800/40 p-5 shadow-[0_8px_30px_rgb(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-2xl bg-gradient-to-br from-[#F0944D] to-rose-500 text-white flex items-center justify-center shadow-sm shrink-0">
                <Cake className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  Today&apos;s Birthdays
                  <PartyPopper className="h-4 w-4 text-[#F0944D]" />
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Automated birthday wish notifications sent to {todaysBirthdays.length} team member
                  {todaysBirthdays.length === 1 ? "" : "s"}.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {todaysBirthdays.map((b) => (
                <div
                  key={b.id}
                  className="px-3.5 py-2 rounded-full bg-white/85 dark:bg-slate-900/80 border border-amber-200/70 dark:border-amber-800/40 text-xs shadow-2xs"
                >
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {b.firstName} {b.lastName}
                  </span>
                  <span className="text-slate-400 ml-1.5">
                    • {b.department} ({b.branch})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. Bottom 2-Column Section: Department Roster Overview & HRMS Attendance Central */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Department Roster Overview */}
        <div className={`${glassCardClass} p-6 flex flex-col justify-between`}>
          <div>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#588594]" />
                  Department Roster Overview
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Live PostgreSQL distribution across {activeDepartmentCount} active departments
                </p>
              </div>
              <Link href="/hrms/directory">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full text-[11px] h-8 px-3.5 bg-white/80 dark:bg-slate-800/80 border-white/70 dark:border-slate-700 hover:bg-white cursor-pointer gap-1"
                >
                  Directory
                  <ArrowUpRight className="h-3 w-3" />
                </Button>
              </Link>
            </div>

            {deptRoster.length === 0 ? (
              <div className="p-6 rounded-xl bg-white/50 dark:bg-slate-800/40 border border-white/60 dark:border-slate-700/60 text-center text-xs text-slate-500">
                No active departments recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800/70 rounded-xl bg-white/50 dark:bg-slate-800/40 border border-white/70 dark:border-slate-700/60 px-4">
                {deptRoster.slice(0, 6).map((dept) => {
                  const pct =
                    totalHeadcount > 0
                      ? Math.round((dept.count / totalHeadcount) * 100)
                      : 0;
                  return (
                    <div
                      key={dept.name}
                      className="py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="h-2 w-2 rounded-full bg-[#588594] shrink-0" />
                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {dept.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] text-slate-400 font-mono">
                          {pct}%
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-white/90 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                          {dept.count} staff
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/60 dark:border-slate-800/70 flex items-center justify-between text-[11px] text-slate-500">
            <span>RBAC hierarchy synced across {activeDepartmentCount} departments</span>
            <Link
              href="/hrms/departments"
              className="font-semibold text-[#588594] hover:underline"
            >
              View Hierarchy &rarr;
            </Link>
          </div>
        </div>

        {/* HRMS Attendance Central */}
        <div className={`${glassCardClass} p-6 flex flex-col justify-between`}>
          <div>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#F0944D]" />
                  HRMS Attendance Central
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Live shift punch stream and idle detection records
                </p>
              </div>
              <Link href="/hrms/attendance">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full text-[11px] h-8 px-4 bg-white/80 dark:bg-slate-800/80 border-white/70 dark:border-slate-700 hover:bg-white font-semibold cursor-pointer"
                >
                  VIEW ALL RECORDS
                </Button>
              </Link>
            </div>

            {/* Live Today's Punches */}
            <div className="divide-y divide-slate-200/60 dark:divide-slate-800/70 rounded-xl bg-white/50 dark:bg-slate-800/40 border border-white/70 dark:border-slate-700/60 px-4 mb-4">
              {recentPunches.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-500">
                  No staff punches logged yet for today.
                </div>
              ) : (
                recentPunches.map((att) => {
                  const empName = `${att.employee.firstName} ${att.employee.lastName}`.trim();
                  const clockTime = att.clockInTime
                    ? new Date(att.clockInTime).toLocaleTimeString("en-IN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: true,
                      })
                    : "—";
                  return (
                    <div
                      key={att.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {empName}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {att.employee.department} • {att.employee.branch}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {clockTime}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            att.currentStatus === "MEETING_MODE"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                              : att.currentStatus === "ON_BREAK"
                              ? "bg-amber-50 text-amber-700 border-amber-200/80"
                              : att.currentStatus === "IDLE"
                              ? "bg-[#FDEFE6] text-[#C66318] border-[#F0944D]/40"
                              : att.currentStatus === "CLOCKED_OUT"
                              ? "bg-slate-100 text-slate-600 border-slate-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                          }`}
                        >
                          {att.currentStatus === "MEETING_MODE"
                            ? "In Meeting"
                            : att.currentStatus === "ACTIVE"
                            ? "Active (Working)"
                            : att.currentStatus === "ON_BREAK"
                            ? "On Break"
                            : att.currentStatus === "IDLE"
                            ? "Idle (Paused)"
                            : "Clocked Out"}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Engine Telemetry Rows */}
            <div className="divide-y divide-slate-200/60 dark:divide-slate-800/70 rounded-xl bg-white/45 dark:bg-slate-800/35 border border-white/70 dark:border-slate-700/60 px-4">
              <div className="py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">Idle Detection</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Active (20m Portal Threshold)
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">Tracking Engine</span>
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  PostgreSQL Session Slices
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">Auto-Resume</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Enabled on Activity
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/60 dark:border-slate-800/70 flex justify-end">
            <Link
              href="/hrms/attendance"
              className="text-[11px] font-semibold text-[#588594] hover:underline"
            >
              Open Administration Logs &rarr;
            </Link>
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
