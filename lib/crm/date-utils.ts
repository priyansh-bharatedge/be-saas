const IST_OFFSET_MS = 19_800_000; // +05:30

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function makeIstMiddayParts(
  year: number,
  month: number,
  day: number
): { date: Date; isoDate: string } | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  // 12:00:00 IST (+05:30) == 06:30:00.000Z so calendar date never shifts in UTC or IST
  const date = new Date(Date.UTC(year, month - 1, day, 6, 30, 0, 0));
  const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { date, isoDate };
}

/**
 * Returns today's calendar date string (`YYYY-MM-DD`) in IST (`Asia/Kolkata`).
 */
export function getTodayIstDateStr(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth() + 1;
  const d = shifted.getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Parses YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, Excel serial numbers, or Date objects
 * into an IST-safe midday timestamp (`YYYY-MM-DDT12:00:00+05:30` = `06:30:00.000Z`).
 */
export function parseIstBusinessDateWithIso(
  raw: unknown
): { date: Date; isoDate: string } | null {
  if (raw === null || raw === undefined || raw === "") return null;

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const shifted = new Date(raw.getTime() + IST_OFFSET_MS);
    return makeIstMiddayParts(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth() + 1,
      shifted.getUTCDate()
    );
  }

  const numeric =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\d{5}(\.\d+)?$/.test(raw.trim())
      ? Number(raw.trim())
      : null;

  if (numeric !== null && Number.isFinite(numeric) && numeric > 20000 && numeric < 90000) {
    const wholeDays = Math.floor(numeric);
    const dt = new Date(Date.UTC(1899, 11, 30 + wholeDays));
    if (Number.isNaN(dt.getTime())) return null;
    return makeIstMiddayParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD or YYYY/MM/DD (with optional time)
  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(str);
  if (ymd) {
    return makeIstMiddayParts(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(str);
  if (dmy) {
    return makeIstMiddayParts(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
  }

  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  const shifted = new Date(parsed.getTime() + IST_OFFSET_MS);
  return makeIstMiddayParts(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate()
  );
}

/**
 * Parses an input into an IST midday `Date` (`YYYY-MM-DDT12:00:00+05:30`).
 */
export function parseIstBusinessDate(raw: unknown): Date | null {
  return parseIstBusinessDateWithIso(raw)?.date ?? null;
}

/**
 * Converts a Date or date string cleanly to `YYYY-MM-DD` in IST (`Asia/Kolkata`)
 * without shifting `@db.Date` midnight UTC dates backwards.
 */
export function toIstDateInputValue(raw: Date | string | null | undefined): string {
  if (!raw) return "";
  if (typeof raw === "string") {
    const plain = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
    if (plain && raw.trim().length === 10) return raw.trim();
    if (raw.includes("T00:00:00.000Z")) {
      return raw.slice(0, 10);
    }
    const parsed = parseIstBusinessDateWithIso(raw);
    return parsed?.isoDate || "";
  }
  // If raw is an exact UTC midnight from Prisma `@db.Date` (e.g. 2026-11-15T00:00:00.000Z),
  // extract UTC date directly so `@db.Date` never shifts. Otherwise convert via +05:30!
  if (
    raw.getUTCHours() === 0 &&
    raw.getUTCMinutes() === 0 &&
    raw.getUTCSeconds() === 0 &&
    raw.getUTCMilliseconds() === 0
  ) {
    return `${raw.getUTCFullYear()}-${String(raw.getUTCMonth() + 1).padStart(2, "0")}-${String(
      raw.getUTCDate()
    ).padStart(2, "0")}`;
  }
  const shifted = new Date(raw.getTime() + IST_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Formats a date cleanly in IST as `DD MMM YYYY` (e.g. `15 Nov 2026`).
 */
export function formatIstBusinessDate(raw: Date | string | null | undefined): string {
  const iso = toIstDateInputValue(raw);
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const monthIdx = Number(m[2]) - 1;
  return `${m[3]} ${MONTH_SHORT[monthIdx] || m[2]} ${m[1]}`;
}
