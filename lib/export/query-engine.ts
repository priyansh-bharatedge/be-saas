import { z } from "zod";
import { db } from "@/lib/db";
import type { AuthUser } from "@/lib/auth/session";
import { resolveUserPermissions } from "@/lib/auth/permissions";
import { getScopeFilter } from "@/lib/auth/rbac";
import {
  discoverExportModuleSchema,
  type ExportFieldDef,
  type ExportModuleMeta,
} from "@/lib/export/registry";

export const MAX_EXPORT_ROWS = 25000;

export const exportConditionSchema = z.object({
  fieldKey: z.string().min(1),
  operator: z.string().min(1),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()]).optional(),
  valueTo: z.union([z.string(), z.number(), z.null()]).optional(),
});

export const exportRequestSchema = z.object({
  moduleKey: z.string().min(1),
  scopeMode: z.enum(["ALL", "CONDITIONAL"]).default("ALL"),
  conditionLogic: z.enum(["AND", "OR"]).default("AND"),
  conditions: z.array(exportConditionSchema).default([]),
  selectedFields: z.array(z.string().min(1)).min(1, "Select at least one column to export."),
  rowExpansionMode: z.enum(["SUMMARY", "EXPAND_CHILDREN"]).default("SUMMARY"),
  fileFormat: z.enum(["xlsx", "csv", "json", "pdf"]).optional().default("xlsx"),
});

export type ExportRequestPayload = z.infer<typeof exportRequestSchema>;
export type ExportCondition = z.infer<typeof exportConditionSchema>;

export interface ExecutedExportResult {
  module: ExportModuleMeta;
  appliedDataScope: string;
  columns: ExportFieldDef[];
  rows: Record<string, unknown>[];
  totalMatchingRows: number;
  truncated: boolean;
}

function empName(e?: { firstName?: string | null; lastName?: string | null } | null): string {
  if (!e) return "";
  return `${e.firstName || ""} ${e.lastName || ""}`.trim();
}

function toIstDateStr(val: unknown): string {
  if (!val) return "";
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return "";
    return val.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  }
  const s = String(val).trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function toIstTimeStr(val: unknown): string {
  if (!val) return "";
  const d = val instanceof Date ? val : new Date(String(val));
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function getRelativeIstDateRange(preset: string): { from: string; to: string } {
  const nowKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [y, m, d] = nowKey.split("-").map(Number);
  const baseUtc = new Date(Date.UTC(y, m - 1, d));
  const fmt = (dt: Date) => dt.toISOString().slice(0, 10);

  if (preset === "today") return { from: nowKey, to: nowKey };
  if (preset === "yesterday") {
    const k = fmt(new Date(baseUtc.getTime() - 86400_000));
    return { from: k, to: k };
  }
  if (preset === "this_week") {
    const day = baseUtc.getUTCDay();
    const diffToMon = day === 0 ? 6 : day - 1;
    const mon = new Date(baseUtc.getTime() - diffToMon * 86400_000);
    const sun = new Date(mon.getTime() + 6 * 86400_000);
    return { from: fmt(mon), to: fmt(sun) };
  }
  if (preset === "this_month") {
    return {
      from: fmt(new Date(Date.UTC(y, m - 1, 1))),
      to: fmt(new Date(Date.UTC(y, m, 0))),
    };
  }
  return {
    from: fmt(new Date(Date.UTC(y, m - 2, 1))),
    to: fmt(new Date(Date.UTC(y, m - 1, 0))),
  };
}

function getNestedValue(obj: Record<string, any>, key: string): unknown {
  if (key in obj) return obj[key];
  const parts = key.split(".");
  let cur: any = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      return cur.map((item) => (item && typeof item === "object" ? item[part] : undefined));
    }
    cur = cur[part];
  }
  return cur;
}

function matchesCondition(raw: unknown, cond: ExportCondition, field: ExportFieldDef): boolean {
  const op = cond.operator;

  if (field.dataType === "boolean") {
    const boolVal = Boolean(raw);
    if (op === "is_true") return boolVal === true;
    if (op === "is_false") return boolVal === false;
    return true;
  }

  if (field.dataType === "number" || field.dataType === "currency") {
    const arr = Array.isArray(raw) ? raw : [raw];
    const nums = arr
      .map((v) => (v === null || v === undefined || v === "" ? NaN : Number(v)))
      .filter((n) => !isNaN(n));
    if (op === "is_empty") return nums.length === 0;
    if (op === "is_not_empty") return nums.length > 0;
    if (nums.length === 0) return false;
    const t1 = Number(cond.value);
    if (isNaN(t1)) return true;

    return nums.some((num) => {
      if (op === "eq") return num === t1;
      if (op === "neq") return num !== t1;
      if (op === "gt") return num > t1;
      if (op === "gte") return num >= t1;
      if (op === "lt") return num < t1;
      if (op === "lte") return num <= t1;
      if (op === "between") {
        const t2 = Number(cond.valueTo);
        if (isNaN(t2)) return num >= t1;
        return num >= Math.min(t1, t2) && num <= Math.max(t1, t2);
      }
      return true;
    });
  }

  if (field.dataType === "date") {
    const arr = Array.isArray(raw) ? raw : [raw];
    const keys = arr.map(toIstDateStr).filter(Boolean);
    if (op === "is_empty") return keys.length === 0;
    if (op === "is_not_empty") return keys.length > 0;
    if (keys.length === 0) return false;

    if (
      op === "today" ||
      op === "yesterday" ||
      op === "this_week" ||
      op === "this_month" ||
      op === "last_month"
    ) {
      const { from, to } = getRelativeIstDateRange(op);
      return keys.some((k) => k >= from && k <= to);
    }

    const t1 = toIstDateStr(cond.value);
    if (!t1) return true;
    return keys.some((k) => {
      if (op === "on_date") return k === t1;
      if (op === "before") return k < t1;
      if (op === "after") return k > t1;
      if (op === "between") {
        const t2 = toIstDateStr(cond.valueTo);
        if (!t2) return k >= t1;
        const lo = t1 <= t2 ? t1 : t2;
        const hi = t1 <= t2 ? t2 : t1;
        return k >= lo && k <= hi;
      }
      return true;
    });
  }

  // Text / Select
  const rawArr = Array.isArray(raw)
    ? raw.map((x) => (x === null || x === undefined ? "" : String(x).trim())).filter(Boolean)
    : null;
  const strVal = rawArr
    ? rawArr.join(" | ")
    : raw === null || raw === undefined
    ? ""
    : String(raw).trim();
  const lowerVal = strVal.toLowerCase();

  if (op === "is_empty") return strVal === "";
  if (op === "is_not_empty") return strVal !== "";

  if (op === "in" || op === "not_in") {
    const targets = (Array.isArray(cond.value) ? cond.value : [String(cond.value || "")])
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean);
    if (targets.length === 0) return true;
    const hit = rawArr
      ? rawArr.some((item) => targets.includes(item.toLowerCase()))
      : targets.includes(lowerVal);
    return op === "in" ? hit : !hit;
  }

  const target = String(cond.value ?? "").trim().toLowerCase();
  if (op === "equals" || op === "is") {
    return rawArr ? rawArr.some((i) => i.toLowerCase() === target) : lowerVal === target;
  }
  if (op === "not_equals" || op === "is_not") {
    return rawArr ? rawArr.every((i) => i.toLowerCase() !== target) : lowerVal !== target;
  }
  if (op === "contains") return lowerVal.includes(target);
  if (op === "not_contains") return !lowerVal.includes(target);
  if (op === "starts_with") return lowerVal.startsWith(target);
  return true;
}

function formatCellValue(raw: unknown, field: ExportFieldDef): unknown {
  if (raw === null || raw === undefined) return "";
  if (Array.isArray(raw)) {
    const cleaned = raw.filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
    if (field.dataType === "currency" || field.dataType === "number") {
      return cleaned.reduce((acc, v) => acc + (Number(v) || 0), 0);
    }
    if (field.dataType === "date") {
      return cleaned.map(toIstDateStr).filter(Boolean).join(" | ");
    }
    return cleaned.join(" | ");
  }
  if (field.dataType === "date") return toIstDateStr(raw);
  if (field.dataType === "currency" || field.dataType === "number") {
    const n = Number(raw);
    return isNaN(n) ? "" : n;
  }
  if (field.dataType === "boolean") return raw ? "Yes" : "No";
  return String(raw);
}

async function fetchNormalizedModuleRows(
  moduleKey: string,
  allowedIds: string[] | null,
  rowExpansionMode: "SUMMARY" | "EXPAND_CHILDREN"
): Promise<{ records: Record<string, any>[]; truncated: boolean }> {
  const cap = MAX_EXPORT_ROWS;
  let records: Record<string, any>[] = [];

  switch (moduleKey) {
    case "deals": {
      const rows = await db.deal.findMany({
        where: allowedIds
          ? {
              OR: [
                { assignedEmployeeId: { in: allowedIds } },
                { partnerBdmId: { in: allowedIds } },
              ],
            }
          : {},
        include: {
          client: true,
          company: true,
          assignedEmployee: { select: { firstName: true, lastName: true, department: true, branch: true } },
          partnerBdm: { select: { firstName: true, lastName: true } },
          services: true,
          payments: { select: { receiptNumber: true, status: true } },
          internalOperations: {
            select: {
              operationNumber: true,
              internalStage: true,
              assignedTl: { select: { firstName: true, lastName: true } },
              assignedTm: { select: { firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });

      const truncated = rows.length > cap;
      const slice = rows.slice(0, cap);

      for (const d of slice) {
        const base = {
          ...d,
          totalValue: Number(d.totalValue ?? d.value ?? 0),
          subTotal: Number(d.subTotal ?? 0),
          gstAmount: Number(d.gstAmount ?? 0),
          amountReceived: Number(d.amountReceived ?? 0),
          amountPending: Number(d.amountPending ?? 0),
          bookingDate: d.bookingDate || d.createdAt,
          client: d.client || {
            name: d.contactName,
            phone: d.contactPhone,
            email: d.contactEmail,
            state: d.state,
          },
          company: d.company || { name: d.companyName },
          assignedEmployee: d.assignedEmployee
            ? { ...d.assignedEmployee, name: empName(d.assignedEmployee) }
            : null,
          partnerBdm: d.partnerBdm ? { name: empName(d.partnerBdm) } : null,
          payments: d.payments,
          internalOperations: d.internalOperations.map((op) => ({
            ...op,
            assignedTlName: empName(op.assignedTl),
            assignedTmName: empName(op.assignedTm),
          })),
        };

        if (rowExpansionMode === "EXPAND_CHILDREN" && d.services.length > 0) {
          for (const svc of d.services) {
            records.push({
              ...base,
              services: {
                serviceName: svc.serviceName,
                totalPrice: Number(svc.totalPrice),
                withoutGstAmount: Number(svc.withoutGstAmount),
                gstAmount: Number(svc.gstAmount),
                amountReceived: Number(svc.amountReceived),
                amountPending: Number(svc.amountPending),
                teamType: svc.teamType,
              },
            });
          }
        } else {
          records.push({
            ...base,
            services: d.services.map((s) => ({
              serviceName: s.serviceName,
              totalPrice: Number(s.totalPrice),
              withoutGstAmount: Number(s.withoutGstAmount),
              gstAmount: Number(s.gstAmount),
              amountReceived: Number(s.amountReceived),
              amountPending: Number(s.amountPending),
              teamType: s.teamType,
            })),
          });
        }
      }
      return { records, truncated };
    }

    case "deal_services_subform": {
      const rows = await db.dealService.findMany({
        where: allowedIds
          ? {
              deal: {
                OR: [
                  { assignedEmployeeId: { in: allowedIds } },
                  { partnerBdmId: { in: allowedIds } },
                ],
              },
            }
          : {},
        include: {
          deal: {
            include: {
              assignedEmployee: { select: { firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((s) => ({
        ...s,
        totalPrice: Number(s.totalPrice),
        withoutGstAmount: Number(s.withoutGstAmount),
        gstAmount: Number(s.gstAmount),
        amountReceived: Number(s.amountReceived),
        amountPending: Number(s.amountPending),
        deal: {
          ...s.deal,
          assignedEmployeeName: empName(s.deal.assignedEmployee),
        },
      }));
      return { records, truncated };
    }

    case "internal_operations": {
      const rows = await db.internalOperation.findMany({
        where: allowedIds
          ? {
              OR: [
                { assignedTlId: { in: allowedIds } },
                { assignedTmId: { in: allowedIds } },
                { caCs1Id: { in: allowedIds } },
                { caCs2Id: { in: allowedIds } },
              ],
            }
          : {},
        include: {
          deal: {
            include: {
              assignedEmployee: { select: { firstName: true, lastName: true } },
            },
          },
          assignedTl: { select: { firstName: true, lastName: true } },
          assignedTm: { select: { firstName: true, lastName: true } },
          caCs1: { select: { firstName: true, lastName: true } },
          caCs2: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((op) => ({
        ...op,
        deal: {
          ...op.deal,
          totalValue: Number(op.deal.totalValue ?? op.deal.value ?? 0),
          assignedEmployeeName: empName(op.deal.assignedEmployee),
        },
        assignedTl: op.assignedTl ? { name: empName(op.assignedTl) } : null,
        assignedTm: op.assignedTm ? { name: empName(op.assignedTm) } : null,
        caCs1: op.caCs1 ? { name: empName(op.caCs1) } : null,
        caCs2: op.caCs2 ? { name: empName(op.caCs2) } : null,
        workflowData: (op.workflowData as Record<string, any>) || {},
      }));
      return { records, truncated };
    }

    case "sales_funnel": {
      const rows = await db.salesFunnelEntry.findMany({
        where: allowedIds ? { bdmId: { in: allowedIds } } : {},
        include: {
          bdm: { select: { firstName: true, lastName: true, branch: true } },
          sheet: { select: { name: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((e) => ({
        ...e,
        bdm: { name: empName(e.bdm), branch: e.bdm.branch },
        customFields: (e.customFields as Record<string, any>) || {},
      }));
      return { records, truncated };
    }

    case "leads": {
      const rows = await db.lead.findMany({
        where: allowedIds
          ? {
              OR: [
                { assignedEmployeeId: { in: allowedIds } },
                { createdById: { in: allowedIds } },
              ],
            }
          : {},
        include: {
          assignedEmployee: { select: { firstName: true, lastName: true, branch: true } },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((l) => ({
        ...l,
        estimatedBudget: l.estimatedBudget ? Number(l.estimatedBudget) : null,
        assignedEmployee: l.assignedEmployee
          ? { name: empName(l.assignedEmployee), branch: l.assignedEmployee.branch }
          : null,
      }));
      return { records, truncated };
    }

    case "prospects": {
      const rows = await db.prospectRow.findMany({
        where: allowedIds ? { assignedBdmId: { in: allowedIds } } : {},
        include: {
          sheet: { select: { name: true } },
          assignedBdm: { select: { firstName: true, lastName: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((r) => ({
        ...r,
        assignedBdm: r.assignedBdm ? { name: empName(r.assignedBdm) } : null,
        data: (r.data as Record<string, any>) || {},
      }));
      return { records, truncated };
    }

    case "quotations": {
      const rows = await db.quotation.findMany({
        where: allowedIds ? { preparedById: { in: allowedIds } } : {},
        include: {
          preparedBy: { select: { firstName: true, lastName: true } },
          deal: { select: { dealNumber: true } },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((q) => ({
        ...q,
        subTotal: Number(q.subTotal),
        gstAmount: Number(q.gstAmount),
        grandTotal: Number(q.grandTotal),
        preparedBy: q.preparedBy ? { name: empName(q.preparedBy) } : null,
      }));
      return { records, truncated };
    }

    case "payment_records": {
      const rows = await db.paymentRecord.findMany({
        where: allowedIds
          ? {
              OR: [
                { recordedById: { in: allowedIds } },
                { client: { assignedEmployeeId: { in: allowedIds } } },
              ],
            }
          : {},
        include: {
          client: { select: { name: true, phone: true } },
          deal: { select: { dealNumber: true, companyName: true } },
          recordedBy: { select: { firstName: true, lastName: true } },
          verifiedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((p) => ({
        ...p,
        amount: Number(p.amount),
        recordedBy: p.recordedBy ? { name: empName(p.recordedBy) } : null,
        verifiedBy: p.verifiedBy ? { name: empName(p.verifiedBy) } : null,
      }));
      return { records, truncated };
    }

    case "sales_reports": {
      const rows = await db.salesCallReport.findMany({
        where: allowedIds ? { employeeId: { in: allowedIds } } : {},
        include: {
          employee: { select: { firstName: true, lastName: true, workEmail: true, branch: true } },
        },
        orderBy: { reportDate: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((r) => ({
        ...r,
        bdmName: r.employee ? empName(r.employee) : "",
        bdmEmail: r.employee?.workEmail || "",
        branch: r.employee?.branch || "",
        customFields: (r.customFields as Record<string, any>) || {},
      }));
      return { records, truncated };
    }

    case "clients": {
      const rows = await db.client.findMany({
        where: allowedIds
          ? {
              OR: [
                { assignedEmployeeId: { in: allowedIds } },
                { createdById: { in: allowedIds } },
              ],
            }
          : {},
        include: {
          assignedEmployee: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((c) => ({
        ...c,
        assignedEmployee: c.assignedEmployee ? { name: empName(c.assignedEmployee) } : null,
      }));
      return { records, truncated };
    }

    case "companies": {
      const rows = await db.company.findMany({
        where: allowedIds ? { createdById: { in: allowedIds } } : {},
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      return { records: rows.slice(0, cap), truncated: rows.length > cap };
    }

    case "services": {
      const rows = await db.service.findMany({
        orderBy: { name: "asc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((s) => ({
        ...s,
        minimumPrice: Number(s.minimumPrice),
        outsourceCost: Number(s.outsourceCost),
        govtFee: Number(s.govtFee),
        profFee: Number(s.profFee),
      }));
      return { records, truncated };
    }

    case "employees": {
      const rows = await db.employee.findMany({
        where: allowedIds ? { id: { in: allowedIds } } : {},
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          phone: true,
          department: true,
          designation: true,
          systemRole: true,
          branch: true,
          status: true,
          dateOfJoining: true,
          reportingManager: { select: { firstName: true, lastName: true } },
        },
        orderBy: { firstName: "asc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((e) => ({
        ...e,
        fullName: empName(e),
        reportingManager: e.reportingManager ? { name: empName(e.reportingManager) } : null,
      }));
      return { records, truncated };
    }

    case "attendance": {
      const rows = await db.attendance.findMany({
        where: allowedIds ? { employeeId: { in: allowedIds } } : {},
        include: {
          employee: {
            select: {
              employeeId: true,
              firstName: true,
              lastName: true,
              department: true,
              branch: true,
            },
          },
        },
        orderBy: { date: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((a) => ({
        ...a,
        clockInTime: toIstTimeStr(a.clockInTime),
        clockOutTime: toIstTimeStr(a.clockOutTime),
        employee: {
          ...a.employee,
          name: empName(a.employee),
        },
      }));
      return { records, truncated };
    }

    case "leave_requests": {
      const rows = await db.leaveRequest.findMany({
        where: allowedIds ? { employeeId: { in: allowedIds } } : {},
        include: {
          employee: { select: { firstName: true, lastName: true, department: true } },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((l) => ({
        ...l,
        employee: { name: empName(l.employee), department: l.employee.department },
      }));
      return { records, truncated };
    }

    case "payroll": {
      const rows = await db.payrollRecord.findMany({
        where: allowedIds ? { employeeId: { in: allowedIds } } : {},
        include: {
          employee: {
            select: { employeeId: true, firstName: true, lastName: true, department: true },
          },
        },
        orderBy: [{ year: "desc" }, { month: "desc" }],
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((p) => ({
        ...p,
        grossSalary: Number(p.baseSalary),
        totalDeductions: Number(p.deductions),
        netSalary: Number(p.netPayable),
        status: p.paymentStatus,
        employee: { ...p.employee, name: empName(p.employee) },
      }));
      return { records, truncated };
    }

    case "reimbursements": {
      const rows = await db.reimbursement.findMany({
        where: allowedIds ? { employeeId: { in: allowedIds } } : {},
        include: {
          employee: { select: { firstName: true, lastName: true, department: true } },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((r) => ({
        ...r,
        amount: Number(r.amount),
        employee: { name: empName(r.employee), department: r.employee.department },
      }));
      return { records, truncated };
    }

    case "tickets": {
      const rows = await db.ticket.findMany({
        where: allowedIds
          ? { assignedEmployeeId: { in: allowedIds } }
          : {},
        include: {
          assignedEmployee: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: cap + 1,
      });
      const truncated = rows.length > cap;
      records = rows.slice(0, cap).map((t) => ({
        ...t,
        assignedEmployee: t.assignedEmployee ? { name: empName(t.assignedEmployee) } : null,
      }));
      return { records, truncated };
    }

    default:
      return { records: [], truncated: false };
  }
}

export async function executeDynamicExportQuery(
  user: AuthUser,
  payload: ExportRequestPayload
): Promise<ExecutedExportResult> {
  const schema = await discoverExportModuleSchema(payload.moduleKey);
  if (!schema) {
    throw new Error(`Unknown export module: ${payload.moduleKey}`);
  }

  const resolved = await resolveUserPermissions(user);
  const dataExportPerm = resolved.modules["CRM:data_export"];
  const hasExportCenter =
    resolved.isSuperAdmin ||
    Boolean(dataExportPerm?.canView) ||
    Boolean(dataExportPerm?.canExport);
  const modPerm =
    resolved.modules[
      `${schema.module.permissionProduct.toUpperCase()}:${schema.module.permissionModuleKey}`
    ];

  if (!hasExportCenter || (!resolved.isSuperAdmin && !(modPerm?.canView && modPerm?.canExport))) {
    throw new Error(`Forbidden: You do not have permission to export ${schema.module.label}.`);
  }

  const fieldMap = new Map(schema.fields.map((fld) => [fld.key, fld]));

  // Validate selectedFields strictly against server registry
  const columns: ExportFieldDef[] = [];
  for (const key of payload.selectedFields) {
    const def = fieldMap.get(key);
    if (!def || !def.selectable) {
      throw new Error(`Invalid or disallowed export column: ${key}`);
    }
    columns.push(def);
  }

  // Validate conditions strictly against server registry
  if (payload.scopeMode === "CONDITIONAL") {
    for (const cond of payload.conditions) {
      const def = fieldMap.get(cond.fieldKey);
      if (!def || !def.filterable) {
        throw new Error(`Invalid or non-filterable condition field: ${cond.fieldKey}`);
      }
    }
  }

  // Resolve RBAC Data Scope strictly from resolved module permission
  const appliedDataScope = resolved.isSuperAdmin ? "ALL" : modPerm?.dataScope || "OWN";
  const domainKey =
    schema.module.permissionProduct === "HRMS"
      ? "hrms"
      : schema.module.permissionProduct === "SUPPORT"
      ? "support"
      : "crm";
  const domainScope = await getScopeFilter(user, domainKey);

  let allowedIds: string[] | null = [user.id];
  if (appliedDataScope === "ALL") {
    allowedIds = null;
  } else if (appliedDataScope === "DEPARTMENT") {
    allowedIds = Array.from(new Set([user.id, ...domainScope.departmentEmployeeIds]));
  } else if (appliedDataScope === "TEAM") {
    allowedIds = Array.from(new Set([user.id, ...domainScope.subordinateIds]));
  } else {
    allowedIds = [user.id];
  }

  const { records, truncated } = await fetchNormalizedModuleRows(
    payload.moduleKey,
    allowedIds,
    payload.rowExpansionMode
  );

  // Filter records by dynamic conditions
  const filtered =
    payload.scopeMode === "CONDITIONAL" && payload.conditions.length > 0
      ? records.filter((rec) => {
          const check = (cond: ExportCondition) => {
            const def = fieldMap.get(cond.fieldKey);
            if (!def) return true;
            const raw = getNestedValue(rec, cond.fieldKey);
            return matchesCondition(raw, cond, def);
          };
          return payload.conditionLogic === "OR"
            ? payload.conditions.some(check)
            : payload.conditions.every(check);
        })
      : records;

  // Format output rows strictly to selected columns
  const formattedRows = filtered.map((rec) => {
    const out: Record<string, unknown> = {};
    for (const col of columns) {
      out[col.key] = formatCellValue(getNestedValue(rec, col.key), col);
    }
    return out;
  });

  return {
    module: schema.module,
    appliedDataScope,
    columns,
    rows: formattedRows,
    totalMatchingRows: formattedRows.length,
    truncated,
  };
}
