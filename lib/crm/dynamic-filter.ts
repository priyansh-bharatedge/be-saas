export type FilterModuleKey = "PAYMENTS" | "DEALS" | "OPERATIONS";
export type FilterFieldType = "text" | "select" | "number" | "date";
export type FilterLogic = "AND" | "OR";

export interface FilterCondition {
  id: string;
  field: string;
  operator: string;
  value?: string | number | string[] | null;
  valueTo?: string | number | null;
}

export interface SavedFilterView {
  id: string;
  userId: string;
  module: FilterModuleKey;
  name: string;
  logic: FilterLogic;
  conditions: FilterCondition[];
  isPinned: boolean;
  createdAt: string;
}

export interface FilterFieldOption {
  label: string;
  value: string;
}

export interface FilterFieldDef<T> {
  key: string;
  label: string;
  type: FilterFieldType;
  group?: string;
  normalizePhone?: boolean;
  options?: FilterFieldOption[];
  accessor: (row: T) => unknown;
}

export interface OperatorDef {
  value: string;
  label: string;
  needsValue: boolean;
  needsSecondValue?: boolean;
  isMulti?: boolean;
}

export const OPERATORS_BY_TYPE: Record<FilterFieldType, OperatorDef[]> = {
  text: [
    { value: "contains", label: "contains", needsValue: true },
    { value: "not_contains", label: "doesn't contain", needsValue: true },
    { value: "is", label: "is", needsValue: true },
    { value: "is_not", label: "isn't", needsValue: true },
    { value: "starts_with", label: "starts with", needsValue: true },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
  select: [
    { value: "is", label: "is", needsValue: true },
    { value: "is_not", label: "isn't", needsValue: true },
    { value: "is_any_of", label: "is any of", needsValue: true, isMulti: true },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
  number: [
    { value: "eq", label: "=", needsValue: true },
    { value: "neq", label: "!=", needsValue: true },
    { value: "gt", label: ">", needsValue: true },
    { value: "gte", label: ">=", needsValue: true },
    { value: "lt", label: "<", needsValue: true },
    { value: "lte", label: "<=", needsValue: true },
    { value: "between", label: "between", needsValue: true, needsSecondValue: true },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
  date: [
    { value: "on", label: "on", needsValue: true },
    { value: "before", label: "before", needsValue: true },
    { value: "after", label: "after", needsValue: true },
    { value: "between", label: "between", needsValue: true, needsSecondValue: true },
    { value: "today", label: "Today", needsValue: false },
    { value: "yesterday", label: "Yesterday", needsValue: false },
    { value: "this_week", label: "This Week", needsValue: false },
    { value: "this_month", label: "This Month", needsValue: false },
    { value: "last_month", label: "Last Month", needsValue: false },
    { value: "is_empty", label: "is empty", needsValue: false },
    { value: "is_not_empty", label: "is not empty", needsValue: false },
  ],
};

export function getDefaultOperator(type: FilterFieldType): string {
  return OPERATORS_BY_TYPE[type][0].value;
}

export function getOperatorDef(type: FilterFieldType, operator: string): OperatorDef {
  return (
    OPERATORS_BY_TYPE[type].find((op) => op.value === operator) ||
    OPERATORS_BY_TYPE[type][0]
  );
}

export function isConditionActive(
  cond: FilterCondition,
  fields: FilterFieldDef<any>[]
): boolean {
  const fieldDef = fields.find((f) => f.key === cond.field);
  if (!fieldDef) return false;
  const opDef = getOperatorDef(fieldDef.type, cond.operator);
  if (!opDef.needsValue) return true;
  if (opDef.isMulti) {
    return Array.isArray(cond.value) && cond.value.length > 0;
  }
  const hasFirst =
    cond.value !== undefined && cond.value !== null && String(cond.value).trim() !== "";
  if (opDef.needsSecondValue) {
    const hasSecond =
      cond.valueTo !== undefined &&
      cond.valueTo !== null &&
      String(cond.valueTo).trim() !== "";
    return hasFirst && hasSecond;
  }
  return hasFirst;
}

function toIstDateKey(raw: unknown): string | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return null;
    return raw.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  }
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dt = new Date(s);
  if (isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function getRelativeIstDateRange(preset: string): { from: string; to: string } {
  const nowKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [y, m, d] = nowKey.split("-").map(Number);
  const baseUtc = new Date(Date.UTC(y, m - 1, d));

  const fmt = (dt: Date) => dt.toISOString().slice(0, 10);

  if (preset === "today") {
    return { from: nowKey, to: nowKey };
  }
  if (preset === "yesterday") {
    const prev = new Date(baseUtc.getTime() - 86400_000);
    const k = fmt(prev);
    return { from: k, to: k };
  }
  if (preset === "this_week") {
    const day = baseUtc.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = day === 0 ? 6 : day - 1;
    const mon = new Date(baseUtc.getTime() - diffToMon * 86400_000);
    const sun = new Date(mon.getTime() + 6 * 86400_000);
    return { from: fmt(mon), to: fmt(sun) };
  }
  if (preset === "this_month") {
    const first = new Date(Date.UTC(y, m - 1, 1));
    const last = new Date(Date.UTC(y, m, 0));
    return { from: fmt(first), to: fmt(last) };
  }
  // last_month
  const firstLast = new Date(Date.UTC(y, m - 2, 1));
  const endLast = new Date(Date.UTC(y, m - 1, 0));
  return { from: fmt(firstLast), to: fmt(endLast) };
}

function normalizePhoneForMatch(input: string): string {
  const digits = input.replace(/[^\d]/g, "");
  if (digits.length > 10 && digits.startsWith("91")) {
    return digits.slice(-10);
  }
  return digits || input.replace(/[\s\-()]/g, "").toLowerCase();
}

function matchCondition<T>(
  row: T,
  cond: FilterCondition,
  fieldDef: FilterFieldDef<T>
): boolean {
  const raw = fieldDef.accessor(row);
  const op = cond.operator;

  if (fieldDef.type === "text" || fieldDef.type === "select") {
    const rawArr = Array.isArray(raw)
      ? raw.map((x) => String(x || "").trim()).filter(Boolean)
      : null;
    const strVal = rawArr ? rawArr.join(", ") : raw === null || raw === undefined ? "" : String(raw).trim();
    const lowerVal = strVal.toLowerCase();

    if (op === "is_empty") return strVal === "";
    if (op === "is_not_empty") return strVal !== "";

    if (op === "is_any_of") {
      const targets = (Array.isArray(cond.value) ? cond.value : [])
        .map((v) => String(v).trim().toLowerCase())
        .filter(Boolean);
      if (targets.length === 0) return true;
      if (rawArr) {
        return rawArr.some((item) => targets.includes(item.toLowerCase()));
      }
      return targets.includes(lowerVal);
    }

    const rawTarget = String(cond.value ?? "").trim();
    const target = rawTarget.toLowerCase();
    if (fieldDef.normalizePhone) {
      const normTarget = normalizePhoneForMatch(rawTarget);
      const normItems = rawArr
        ? rawArr.map(normalizePhoneForMatch)
        : strVal
        ? [normalizePhoneForMatch(strVal)]
        : [];
      const normJoined = normItems.join(",");
      if (op === "is") return normItems.some((item) => item === normTarget);
      if (op === "is_not") return normItems.every((item) => item !== normTarget);
      if (op === "contains") return normJoined.includes(normTarget) || lowerVal.includes(target);
      if (op === "not_contains") return !normJoined.includes(normTarget) && !lowerVal.includes(target);
      if (op === "starts_with") return normItems.some((item) => item.startsWith(normTarget));
      return true;
    }

    if (op === "is") {
      if (rawArr) return rawArr.some((item) => item.toLowerCase() === target);
      return lowerVal === target;
    }
    if (op === "is_not") {
      if (rawArr) return rawArr.every((item) => item.toLowerCase() !== target);
      return lowerVal !== target;
    }
    if (op === "contains") return lowerVal.includes(target);
    if (op === "not_contains") return !lowerVal.includes(target);
    if (op === "starts_with") return lowerVal.startsWith(target);
    return true;
  }

  if (fieldDef.type === "number") {
    const numVal = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
    if (op === "is_empty") return isNaN(numVal);
    if (op === "is_not_empty") return !isNaN(numVal);
    if (isNaN(numVal)) return false;
    const target = Number(cond.value);
    if (isNaN(target)) return true;

    if (op === "eq") return numVal === target;
    if (op === "neq") return numVal !== target;
    if (op === "gt") return numVal > target;
    if (op === "gte") return numVal >= target;
    if (op === "lt") return numVal < target;
    if (op === "lte") return numVal <= target;
    if (op === "between") {
      const targetTo = Number(cond.valueTo);
      if (isNaN(targetTo)) return numVal >= target;
      const lo = Math.min(target, targetTo);
      const hi = Math.max(target, targetTo);
      return numVal >= lo && numVal <= hi;
    }
    return true;
  }

  if (fieldDef.type === "date") {
    const dateKey = toIstDateKey(raw);
    if (op === "is_empty") return !dateKey;
    if (op === "is_not_empty") return Boolean(dateKey);
    if (!dateKey) return false;

    if (
      op === "today" ||
      op === "yesterday" ||
      op === "this_week" ||
      op === "this_month" ||
      op === "last_month"
    ) {
      const { from, to } = getRelativeIstDateRange(op);
      return dateKey >= from && dateKey <= to;
    }

    const targetKey = toIstDateKey(cond.value);
    if (!targetKey) return true;

    if (op === "on") return dateKey === targetKey;
    if (op === "before") return dateKey < targetKey;
    if (op === "after") return dateKey > targetKey;
    if (op === "between") {
      const toKey = toIstDateKey(cond.valueTo);
      if (!toKey) return dateKey >= targetKey;
      const lo = targetKey <= toKey ? targetKey : toKey;
      const hi = targetKey <= toKey ? toKey : targetKey;
      return dateKey >= lo && dateKey <= hi;
    }
    return true;
  }

  return true;
}

export function evaluateDynamicFilters<T>(
  rows: T[],
  fields: FilterFieldDef<T>[],
  logic: FilterLogic,
  conditions: FilterCondition[]
): T[] {
  const active = conditions.filter((c) => isConditionActive(c, fields));
  if (active.length === 0) return rows;

  return rows.filter((row) => {
    if (logic === "OR") {
      return active.some((cond) => {
        const def = fields.find((f) => f.key === cond.field);
        return def ? matchCondition(row, cond, def) : true;
      });
    }
    return active.every((cond) => {
      const def = fields.find((f) => f.key === cond.field);
      return def ? matchCondition(row, cond, def) : true;
    });
  });
}
