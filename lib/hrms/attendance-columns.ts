export type AttendanceColumnKey =
  | "employeeId"
  | "employeeName"
  | "workEmail"
  | "departmentRole"
  | "branch"
  | "date"
  | "clockInTime"
  | "clockOutTime"
  | "totalWorkingHours"
  | "lateStatus"
  | "totalBreakMinutes"
  | "totalStoppedMinutes"
  | "currentStatus";

export interface AttendanceColumnDef {
  key: AttendanceColumnKey;
  label: string;
  exportHeader: string;
  description: string;
}

export const ATTENDANCE_COLUMNS: AttendanceColumnDef[] = [
  {
    key: "employeeId",
    label: "Employee ID",
    exportHeader: "Employee ID",
    description: "Staff organization ID code",
  },
  {
    key: "employeeName",
    label: "Staff Name",
    exportHeader: "Staff Name",
    description: "Employee full name",
  },
  {
    key: "workEmail",
    label: "Work Email",
    exportHeader: "Work Email",
    description: "Official corporate email address",
  },
  {
    key: "departmentRole",
    label: "Department & Role",
    exportHeader: "Department & Role",
    description: "Department and designation",
  },
  {
    key: "branch",
    label: "Branch",
    exportHeader: "Branch",
    description: "Assigned office branch",
  },
  {
    key: "date",
    label: "Date",
    exportHeader: "Date",
    description: "Shift calendar date (IST)",
  },
  {
    key: "clockInTime",
    label: "Clock-In Time",
    exportHeader: "Clock-In Time (IST)",
    description: "First clock-in timestamp in IST",
  },
  {
    key: "clockOutTime",
    label: "Clock-Out Time",
    exportHeader: "Clock-Out Time (IST)",
    description: "Latest clock-out timestamp in IST",
  },
  {
    key: "totalWorkingHours",
    label: "Total Working Hours",
    exportHeader: "Total Working Hours",
    description: "Net shift working duration",
  },
  {
    key: "lateStatus",
    label: "Late Coming / Short Leave Status",
    exportHeader: "Late Coming / Short Leave Status",
    description: "Present, Late Coming, Half Day, or LOP reason",
  },
  {
    key: "totalBreakMinutes",
    label: "Total Break Time",
    exportHeader: "Total Break Time",
    description: "Total scheduled break minutes",
  },
  {
    key: "totalStoppedMinutes",
    label: "Tracker Stopped Time (min)",
    exportHeader: "Tracker Stopped Time (min)",
    description: "Inactive/idle tracker duration in minutes",
  },
  {
    key: "currentStatus",
    label: "Real-Time Status",
    exportHeader: "Real-Time Status",
    description: "Active, Meeting Mode, On Break, Idle, or Clocked Out",
  },
];

export const ATTENDANCE_COLUMN_MAP = new Map<AttendanceColumnKey, AttendanceColumnDef>(
  ATTENDANCE_COLUMNS.map((c) => [c.key, c])
);

export const DEFAULT_ADMIN_ATTENDANCE_COLUMNS: AttendanceColumnKey[] = [
  "employeeId",
  "employeeName",
  "departmentRole",
  "clockInTime",
  "clockOutTime",
  "totalWorkingHours",
  "totalBreakMinutes",
  "currentStatus",
];

export const DEFAULT_SELF_ATTENDANCE_COLUMNS: AttendanceColumnKey[] = [
  "date",
  "clockInTime",
  "clockOutTime",
  "totalWorkingHours",
  "totalBreakMinutes",
  "currentStatus",
];

export const ALL_ATTENDANCE_COLUMN_KEYS: AttendanceColumnKey[] = ATTENDANCE_COLUMNS.map(
  (c) => c.key
);

/**
 * Formats an attendance date explicitly in Asia/Kolkata (IST).
 */
export function formatAttendanceIstDate(value?: Date | string | null): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Formats a clock-in / clock-out timestamp explicitly in Asia/Kolkata (IST)
 * using 12-hour hh:mm:ss am/pm format so exports match on-screen IST timestamps.
 */
export function formatAttendanceIstTime(
  value?: Date | string | null,
  options?: { includeSeconds?: boolean }
): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    ...(options?.includeSeconds !== false ? { second: "2-digit" } : {}),
    hour12: true,
  });
}

export function formatAttendanceHoursDisplay(hoursDecimal: number): string {
  const safeHours = Number.isFinite(hoursDecimal) ? Math.max(0, hoursDecimal) : 0;
  const totalMinutes = Math.round(safeHours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${m}m (${safeHours.toFixed(1)} hrs)`;
}

export function formatTrackerStatusLabel(status?: string | null): string {
  switch (status) {
    case "ACTIVE":
      return "Active (Working)";
    case "ON_BREAK":
      return "On Break";
    case "MEETING_MODE":
      return "Meeting Mode";
    case "IDLE":
      return "Idle (Paused)";
    case "CLOCKED_OUT":
    default:
      return "Clocked Out";
  }
}

export function sanitizeAttendanceColumnKeys(
  raw: unknown,
  fallback: AttendanceColumnKey[] = DEFAULT_ADMIN_ATTENDANCE_COLUMNS
): AttendanceColumnKey[] {
  if (!Array.isArray(raw)) return [...fallback];
  const seen = new Set<AttendanceColumnKey>();
  const valid: AttendanceColumnKey[] = [];
  for (const item of raw) {
    const key = String(item ?? "") as AttendanceColumnKey;
    if (ATTENDANCE_COLUMN_MAP.has(key) && !seen.has(key)) {
      seen.add(key);
      valid.push(key);
    }
  }
  return valid.length > 0 ? valid : [...fallback];
}
