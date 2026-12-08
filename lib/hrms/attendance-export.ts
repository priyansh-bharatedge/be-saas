import { NextResponse } from "next/server";
import { TrackerStatus } from "@prisma/client";
import * as XLSX from "xlsx";
import { db } from "@/lib/db";
import { AuthUser } from "@/lib/auth/session";
import {
  checkPermission,
  getScopeFilter,
  isSuperAdminUser,
} from "@/lib/auth/rbac";
import { calculateNetWorkingDuration } from "@/lib/hrms/attendance-duration";
import { formatTrackerDuration } from "@/lib/hrms/attendance-duration";
import {
  ATTENDANCE_COLUMN_MAP,
  AttendanceColumnKey,
  DEFAULT_ADMIN_ATTENDANCE_COLUMNS,
  formatAttendanceHoursDisplay,
  formatAttendanceIstDate,
  formatAttendanceIstTime,
  formatTrackerStatusLabel,
  sanitizeAttendanceColumnKeys,
} from "@/lib/hrms/attendance-columns";

export interface AttendanceWhereParams {
  allowedEmployeeIds: string[] | null;
  canViewAll?: boolean;
  startDate?: string | null;
  endDate?: string | null;
  department?: string | null;
  status?: string | null;
  search?: string | null;
  selectedIds?: string[];
}

export function buildAttendanceReportWhere(
  params: AttendanceWhereParams
): Record<string, unknown> {
  const {
    allowedEmployeeIds,
    canViewAll = false,
    startDate,
    endDate,
    department = "ALL",
    status = "ALL",
    search = "",
    selectedIds,
  } = params;

  const where: Record<string, unknown> = {};

  if (!canViewAll && allowedEmployeeIds !== null) {
    where.employeeId = { in: allowedEmployeeIds };
  }

  if (selectedIds && selectedIds.length > 0) {
    where.id = { in: selectedIds };
  }

  if (startDate && endDate) {
    const start = new Date(startDate);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setUTCHours(23, 59, 59, 999);
    if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
      where.date = { gte: start, lte: end };
    }
  } else if (startDate) {
    const start = new Date(startDate);
    start.setUTCHours(0, 0, 0, 0);
    if (!isNaN(start.getTime())) {
      where.date = { gte: start };
    }
  } else if (endDate) {
    const end = new Date(endDate);
    end.setUTCHours(23, 59, 59, 999);
    if (!isNaN(end.getTime())) {
      where.date = { lte: end };
    }
  }

  if (status && status !== "ALL") {
    where.currentStatus = status as TrackerStatus;
  }

  const employeeWhere: Record<string, unknown> = {};
  if (department && department !== "ALL") {
    if (department === "Other") {
      employeeWhere.NOT = [
        { department: { contains: "Sales", mode: "insensitive" } },
        { department: { contains: "Account", mode: "insensitive" } },
        { department: { contains: "Legal", mode: "insensitive" } },
        { department: { contains: "Operation", mode: "insensitive" } },
        { department: { contains: "Quality", mode: "insensitive" } },
        { department: { contains: "IT", mode: "insensitive" } },
        { department: { contains: "HR", mode: "insensitive" } },
        { department: { contains: "Executive Management", mode: "insensitive" } },
      ];
    } else {
      employeeWhere.department = { contains: department, mode: "insensitive" };
    }
  }

  const cleanSearch = (search || "").trim();
  if (cleanSearch) {
    employeeWhere.OR = [
      { employeeId: { contains: cleanSearch, mode: "insensitive" } },
      { firstName: { contains: cleanSearch, mode: "insensitive" } },
      { lastName: { contains: cleanSearch, mode: "insensitive" } },
      { workEmail: { contains: cleanSearch, mode: "insensitive" } },
      { designation: { contains: cleanSearch, mode: "insensitive" } },
      { branch: { contains: cleanSearch, mode: "insensitive" } },
    ];
  }

  if (Object.keys(employeeWhere).length > 0) {
    where.employee = employeeWhere;
  }

  return where;
}

export interface AttendanceExportRowInput {
  date: Date | string;
  clockInTime: Date | string | null;
  clockOutTime: Date | string | null;
  currentStatus: string;
  status: string;
  lateReason?: string | null;
  totalActiveHours: number;
  totalBreakMinutes: number;
  totalStoppedMinutes: number;
  employee: {
    employeeId: string;
    firstName: string;
    lastName: string;
    workEmail: string;
    department: string;
    designation: string;
    branch: string;
  };
}

export function buildAttendanceExportRowObject(
  record: AttendanceExportRowInput,
  orderedKeys: AttendanceColumnKey[]
): Record<string, string | number> {
  const row: Record<string, string | number> = {};
  const isOngoing = record.currentStatus !== "CLOCKED_OUT";
  const staffName = `${record.employee.firstName} ${record.employee.lastName}`.trim();

  const lateLabel =
    record.status && record.status !== "PRESENT"
      ? `${record.status.replace(/_/g, " ")}${
          record.lateReason ? ` — ${record.lateReason}` : ""
        }`
      : "Present / On Time";

  for (const key of orderedKeys) {
    const def = ATTENDANCE_COLUMN_MAP.get(key);
    if (!def) continue;

    switch (key) {
      case "employeeId":
        row[def.exportHeader] = record.employee.employeeId || "";
        break;
      case "employeeName":
        row[def.exportHeader] = staffName;
        break;
      case "workEmail":
        row[def.exportHeader] = record.employee.workEmail || "";
        break;
      case "departmentRole":
        row[def.exportHeader] = [record.employee.department, record.employee.designation]
          .filter(Boolean)
          .join(" — ");
        break;
      case "branch":
        row[def.exportHeader] = record.employee.branch || "";
        break;
      case "date":
        row[def.exportHeader] = formatAttendanceIstDate(record.date);
        break;
      case "clockInTime":
        row[def.exportHeader] = record.clockInTime
          ? formatAttendanceIstTime(record.clockInTime, { includeSeconds: true })
          : "—";
        break;
      case "clockOutTime":
        row[def.exportHeader] = record.clockOutTime
          ? formatAttendanceIstTime(record.clockOutTime, { includeSeconds: true })
          : isOngoing
            ? "Shift Ongoing"
            : "—";
        break;
      case "totalWorkingHours":
        row[def.exportHeader] = formatAttendanceHoursDisplay(record.totalActiveHours);
        break;
      case "lateStatus":
        row[def.exportHeader] = lateLabel;
        break;
      case "totalBreakMinutes":
        row[def.exportHeader] = `${record.totalBreakMinutes || 0} min`;
        break;
      case "totalStoppedMinutes":
        row[def.exportHeader] = `${record.totalStoppedMinutes || 0} min (${formatTrackerDuration(
          record.totalStoppedMinutes || 0
        )})`;
        break;
      case "currentStatus":
        row[def.exportHeader] = formatTrackerStatusLabel(record.currentStatus);
        break;
    }
  }

  return row;
}

export interface AttendanceExportRequestBody {
  scope?: "selected" | "all";
  selectedIds?: string[];
  format?: "xlsx" | "csv";
  search?: string;
  selectedColumns?: string[];
  filters?: {
    startDate?: string;
    endDate?: string;
    department?: string;
    status?: string;
  };
}

export async function generateAttendanceExportResponse(
  user: AuthUser,
  body: AttendanceExportRequestBody
): Promise<NextResponse> {
  const permCheck = await checkPermission(user, "HRMS", "attendance", "canExport");
  if (!permCheck.allowed && !isSuperAdminUser(user)) {
    return NextResponse.json(
      { error: "Forbidden: You do not have export permission for attendance." },
      { status: 403 }
    );
  }

  const scopeFilter = await getScopeFilter(user, "hrms");
  const {
    scope = "all",
    selectedIds = [],
    format = "xlsx",
    search = "",
    selectedColumns,
    filters = {},
  } = body;

  const orderedColumnKeys = sanitizeAttendanceColumnKeys(
    selectedColumns,
    DEFAULT_ADMIN_ATTENDANCE_COLUMNS
  );

  const where = buildAttendanceReportWhere({
    allowedEmployeeIds: scopeFilter.allowedEmployeeIds,
    canViewAll: scopeFilter.canViewAll,
    startDate: filters.startDate,
    endDate: filters.endDate,
    department: filters.department,
    status: filters.status,
    search,
    selectedIds: scope === "selected" && selectedIds.length > 0 ? selectedIds : undefined,
  });

  const rawRecords = await db.attendance.findMany({
    where,
    include: {
      employee: {
        select: {
          employeeId: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          department: true,
          designation: true,
          branch: true,
        },
      },
      sessions: {
        select: {
          id: true,
          status: true,
          startTime: true,
          endTime: true,
          durationMinutes: true,
        },
      },
      breaks: {
        select: {
          durationMinutes: true,
          breakInAt: true,
          breakOutAt: true,
        },
      },
    },
    orderBy: [{ date: "desc" }, { clockInTime: "desc" }],
  });

  const now = new Date();
  const formattedData = rawRecords.map((r) => {
    const durationInfo = calculateNetWorkingDuration({
      clockInTime: r.clockInTime,
      clockOutTime: r.clockOutTime,
      currentStatus: r.currentStatus,
      sessions: r.sessions,
      breaks: r.breaks,
      totalBreakMinutes: r.totalBreakMinutes,
      storedTotalActiveHours: r.totalActiveHours,
      now,
    });

    const totalBreakMinutes =
      r.breaks && r.breaks.length > 0
        ? r.breaks.reduce((acc, b) => {
            if (b.durationMinutes) return acc + b.durationMinutes;
            if (b.breakInAt && !b.breakOutAt) {
              return acc + Math.max(0, Math.round((now.getTime() - b.breakInAt.getTime()) / 60000));
            }
            return acc;
          }, 0)
        : (r.totalBreakMinutes ?? 0);

    return buildAttendanceExportRowObject(
      {
        date: r.date,
        clockInTime: r.clockInTime,
        clockOutTime: r.clockOutTime,
        currentStatus: r.currentStatus,
        status: r.status,
        lateReason: r.lateReason,
        totalActiveHours: durationInfo.netHours,
        totalBreakMinutes,
        totalStoppedMinutes: durationInfo.stoppedMinutes,
        employee: r.employee,
      },
      orderedColumnKeys
    );
  });

  const headersList = orderedColumnKeys
    .map((k) => ATTENDANCE_COLUMN_MAP.get(k)?.exportHeader)
    .filter((h): h is string => Boolean(h));

  const worksheet = XLSX.utils.json_to_sheet(formattedData, {
    header: headersList,
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Time & Attendance Logs");

  const istDateStamp = now.toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  });
  const filename = `bharatedge_attendance_${scope}_${istDateStamp}`;

  if (format === "csv") {
    const csvContent = XLSX.utils.sheet_to_csv(worksheet);
    return new NextResponse(csvContent, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const excelBuffer = XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx",
  });

  return new NextResponse(excelBuffer, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
