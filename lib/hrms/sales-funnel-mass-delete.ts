import { z } from "zod";
import { db } from "@/lib/db";
import { AuthUser } from "@/lib/auth/session";
import { checkPermission } from "@/lib/auth/rbac";
import { isItDepartmentName, isSuperAdminUser } from "@/lib/auth/role-utils";
import { isSalesHodEmployee } from "@/lib/hrms/sales-funnel";
import {
  PermissionDataScope,
  Prisma,
  SalesFunnelSheetType,
  SystemRole,
} from "@prisma/client";

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const IST_OFFSET_MS = 330 * 60 * 1000;

export const importBatchCriteriaSchema = z.object({
  mode: z.literal("IMPORT_BATCH"),
  importBatchId: z.string().trim().min(1, "Import batch ID is required"),
  skipConverted: z.boolean().default(true),
});

export const dateRangeCriteriaSchema = z.object({
  mode: z.literal("DATE_RANGE"),
  fromDate: z.string().regex(YMD_REGEX, "fromDate must be YYYY-MM-DD"),
  toDate: z.string().regex(YMD_REGEX, "toDate must be YYYY-MM-DD"),
  dateField: z.enum(["createdAt", "followUpDate"]).default("createdAt"),
  sourceFilter: z.enum(["IMPORT_ONLY", "ALL"]).default("IMPORT_ONLY"),
  bdmSheetIds: z.array(z.string().trim().min(1)).default([]),
  skipConverted: z.boolean().default(true),
});

export const massDeletePreviewSchema = z
  .discriminatedUnion("mode", [importBatchCriteriaSchema, dateRangeCriteriaSchema])
  .superRefine((val, ctx) => {
    if (val.mode === "DATE_RANGE" && val.fromDate > val.toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["fromDate"],
        message: "From Date cannot be later than To Date.",
      });
    }
  });

export const massDeleteExecuteSchema = z
  .discriminatedUnion("mode", [
    importBatchCriteriaSchema.extend({
      confirmationText: z.literal("DELETE"),
      expectedCount: z.number().int().min(0),
    }),
    dateRangeCriteriaSchema.extend({
      confirmationText: z.literal("DELETE"),
      expectedCount: z.number().int().min(0),
    }),
  ])
  .superRefine((val, ctx) => {
    if (val.mode === "DATE_RANGE" && val.fromDate > val.toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["fromDate"],
        message: "From Date cannot be later than To Date.",
      });
    }
  });

export type MassDeletePreviewInput = z.infer<typeof massDeletePreviewSchema>;
export type MassDeleteExecuteInput = z.infer<typeof massDeleteExecuteSchema>;

export interface MassDeleteSheetBreakdown {
  sheetId: string;
  sheetName: string;
  bdmEmail: string;
  count: number;
  isOpenPool: boolean;
}

export interface MassDeleteSampleRow {
  id: string;
  companyName: string;
  contactPersonName: string;
  phone: string;
  bdmName: string;
  bdmEmail: string;
  sheetName: string;
  ticketSize: number;
  status: string;
  source: string;
  importedAt: string;
  followUpDate: string | null;
  hasPostImportRemark: boolean;
}

export interface MassDeletePreviewResponse {
  totalMatched: number;
  deletableCount: number;
  skippedConvertedCount: number;
  hasActiveWorkWarning: number;
  breakdownBySheet: MassDeleteSheetBreakdown[];
  sampleRows: MassDeleteSampleRow[];
}

export interface MassDeleteExecuteResponse {
  deletedCount: number;
  skippedConvertedCount: number;
  affectedSheetsCount: number;
}

export class MassDeleteHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/**
 * Authorizes strictly SUPER_ADMIN, non-IT ADMIN, Sales HOD, or an authorized non-IT user
 * who holds explicit CRM sales_funnel canDelete + canImport with ALL or DEPARTMENT scope.
 */
export async function canPerformFunnelMassDelete(
  user: AuthUser | null,
  preloadedEmp?: {
    role?: AuthUser["role"];
    systemRole?: SystemRole;
    department?: string | null;
    designation?: string | null;
    jobTitle?: string | null;
  } | null
): Promise<boolean> {
  if (!user?.id) return false;

  const emp =
    preloadedEmp &&
    preloadedEmp.systemRole !== undefined &&
    preloadedEmp.department !== undefined &&
    preloadedEmp.designation !== undefined
      ? preloadedEmp
      : await db.employee.findUnique({
          where: { id: user.id },
          select: {
            role: true,
            systemRole: true,
            department: true,
            designation: true,
            jobTitle: true,
          },
        });

  const systemRole = emp?.systemRole ?? user.systemRole;
  const role = emp?.role ?? user.role;
  const department = (emp?.department ?? user.department ?? "").trim();
  const designation = emp?.designation ?? null;
  const jobTitle = emp?.jobTitle ?? user.jobTitle ?? null;

  const isItDept = isItDepartmentName(department);
  const isSuperAdmin = isSuperAdminUser({ role, systemRole, department });
  const isNonItAdmin = systemRole === SystemRole.ADMIN && !isItDept;
  const isSalesHod = isSalesHodEmployee({
    department,
    systemRole,
    designation,
    jobTitle,
  });

  if (isSuperAdmin || isNonItAdmin || isSalesHod) {
    return true;
  }

  if (isItDept) {
    return false;
  }

  const [deletePerm, importPerm] = await Promise.all([
    checkPermission(user, "CRM", "sales_funnel", "canDelete"),
    checkPermission(user, "CRM", "sales_funnel", "canImport"),
  ]);

  const hasBroadScope =
    deletePerm.dataScope === PermissionDataScope.ALL ||
    deletePerm.dataScope === PermissionDataScope.DEPARTMENT;

  return deletePerm.allowed && importPerm.allowed && hasBroadScope;
}

/**
 * Converts an IST YYYY-MM-DD range strictly to UTC Date bounds:
 * [fromDate 00:00:00.000 IST, toDate 23:59:59.999 IST].
 */
export function convertIstDateRangeToUtc(fromYmd: string, toYmd: string): {
  startUtc: Date;
  endUtc: Date;
} {
  const [fy, fm, fd] = fromYmd.split("-").map(Number);
  const [ty, tm, td] = toYmd.split("-").map(Number);
  return {
    startUtc: new Date(Date.UTC(fy, fm - 1, fd, 0, 0, 0, 0) - IST_OFFSET_MS),
    endUtc: new Date(Date.UTC(ty, tm - 1, td, 23, 59, 59, 999) - IST_OFFSET_MS),
  };
}

/**
 * Converts a YYYY-MM-DD range to UTC midnight..23:59:59.999 bounds for date-only columns like followUpDate.
 */
function convertDateOnlyRangeToUtc(fromYmd: string, toYmd: string): {
  startUtc: Date;
  endUtc: Date;
} {
  const [fy, fm, fd] = fromYmd.split("-").map(Number);
  const [ty, tm, td] = toYmd.split("-").map(Number);
  return {
    startUtc: new Date(Date.UTC(fy, fm - 1, fd, 0, 0, 0, 0)),
    endUtc: new Date(Date.UTC(ty, tm - 1, td, 23, 59, 59, 999)),
  };
}

function hasPostImportRemarkActivity(entry: {
  tlRemark: string | null;
  bmRemark: string | null;
  hodRemark: string | null;
  remarkUpdatedAt: Date | null;
  importedAt: Date;
  remarkLog: Prisma.JsonValue;
}): boolean {
  if (entry.tlRemark && entry.tlRemark.trim().length > 0) return true;
  if (entry.bmRemark && entry.bmRemark.trim().length > 0) return true;
  if (entry.hodRemark && entry.hodRemark.trim().length > 0) return true;
  if (
    entry.remarkUpdatedAt &&
    entry.remarkUpdatedAt.getTime() - entry.importedAt.getTime() > 2000
  ) {
    return true;
  }
  if (Array.isArray(entry.remarkLog) && entry.remarkLog.length > 1) {
    return true;
  }
  return false;
}

async function buildMatchingWhereClause(
  tx: Prisma.TransactionClient | typeof db,
  input: MassDeletePreviewInput
): Promise<Prisma.SalesFunnelEntryWhereInput> {
  if (input.mode === "IMPORT_BATCH") {
    const batch = await tx.salesFunnelImportBatch.findUnique({
      where: { id: input.importBatchId },
      select: { id: true },
    });
    if (!batch) {
      throw new MassDeleteHttpError("Import batch not found.", 404);
    }
    return {
      importBatchId: input.importBatchId,
    };
  }

  const andClauses: Prisma.SalesFunnelEntryWhereInput[] = [];

  if (input.dateField === "followUpDate") {
    const { startUtc, endUtc } = convertDateOnlyRangeToUtc(
      input.fromDate,
      input.toDate
    );
    andClauses.push({
      followUpDate: {
        gte: startUtc,
        lte: endUtc,
      },
    });
  } else {
    const { startUtc, endUtc } = convertIstDateRangeToUtc(
      input.fromDate,
      input.toDate
    );
    andClauses.push({
      importedAt: {
        gte: startUtc,
        lte: endUtc,
      },
    });
  }

  if (input.sourceFilter === "IMPORT_ONLY") {
    andClauses.push({
      OR: [{ source: "IMPORT" }, { importBatchId: { not: null } }],
    });
  }

  if (input.bdmSheetIds.length > 0) {
    const selectedSheets = await tx.salesFunnelSheet.findMany({
      where: { id: { in: input.bdmSheetIds } },
      select: { id: true, sheetType: true },
    });
    const hasOpenPool = selectedSheets.some(
      (s) => s.sheetType === SalesFunnelSheetType.OPEN_POOL
    );
    const bdmSheetIdsOnly = selectedSheets
      .filter((s) => s.sheetType === SalesFunnelSheetType.BDM_SHEET)
      .map((s) => s.id);

    if (hasOpenPool && bdmSheetIdsOnly.length > 0) {
      andClauses.push({
        OR: [
          { isOpenPool: true },
          { sheetId: { in: bdmSheetIdsOnly }, isOpenPool: false },
        ],
      });
    } else if (hasOpenPool) {
      andClauses.push({ isOpenPool: true });
    } else if (bdmSheetIdsOnly.length > 0) {
      andClauses.push({
        sheetId: { in: bdmSheetIdsOnly },
        isOpenPool: false,
      });
    } else {
      andClauses.push({ id: "__no_matching_sheet__" });
    }
  }

  return andClauses.length === 1 ? andClauses[0] : { AND: andClauses };
}

type MatchedEntryRow = {
  id: string;
  sheetId: string;
  bdmId: string;
  bdmEmail: string | null;
  companyName: string | null;
  contactPersonName: string | null;
  phone: string | null;
  ticketSize: number;
  status: string;
  source: string;
  tlRemark: string | null;
  bmRemark: string | null;
  hodRemark: string | null;
  remarkLog: Prisma.JsonValue;
  remarkUpdatedAt: Date | null;
  followUpDate: Date | null;
  importedAt: Date;
  isOpenPool: boolean;
  importBatchId: string | null;
  sheet: {
    id: string;
    name: string;
    sheetType: SalesFunnelSheetType;
  };
  bdm: {
    firstName: string;
    lastName: string;
    workEmail: string;
  };
};

function summarizeMatchedEntries(
  rows: MatchedEntryRow[],
  skipConverted: boolean
): {
  deletableRows: MatchedEntryRow[];
  preview: MassDeletePreviewResponse;
} {
  const skippedRows: MatchedEntryRow[] = [];
  const deletableRows: MatchedEntryRow[] = [];

  for (const row of rows) {
    if (skipConverted && row.status === "Converted") {
      skippedRows.push(row);
    } else {
      deletableRows.push(row);
    }
  }

  let hasActiveWorkWarning = 0;
  const breakdownMap = new Map<string, MassDeleteSheetBreakdown>();

  for (const row of deletableRows) {
    if (hasPostImportRemarkActivity(row)) {
      hasActiveWorkWarning += 1;
    }

    const bucketKey = row.isOpenPool ? "OPEN_POOL" : row.sheetId;
    const existing = breakdownMap.get(bucketKey);
    if (existing) {
      existing.count += 1;
    } else {
      breakdownMap.set(bucketKey, {
        sheetId: bucketKey,
        sheetName: row.isOpenPool ? "Open Sheet" : row.sheet.name,
        bdmEmail: row.isOpenPool
          ? "Unclaimed Pool"
          : row.bdmEmail || row.bdm.workEmail,
        count: 1,
        isOpenPool: row.isOpenPool,
      });
    }
  }

  const breakdownBySheet = Array.from(breakdownMap.values()).sort(
    (a, b) => b.count - a.count
  );

  const sampleRows: MassDeleteSampleRow[] = deletableRows.slice(0, 5).map((r) => ({
    id: r.id,
    companyName: r.companyName || "—",
    contactPersonName: r.contactPersonName || "—",
    phone: r.phone || "—",
    bdmName: `${r.bdm.firstName} ${r.bdm.lastName}`.trim(),
    bdmEmail: r.bdmEmail || r.bdm.workEmail,
    sheetName: r.isOpenPool ? "Open Sheet" : r.sheet.name,
    ticketSize: r.ticketSize,
    status: r.status,
    source: r.source,
    importedAt: r.importedAt.toISOString(),
    followUpDate: r.followUpDate ? r.followUpDate.toISOString().slice(0, 10) : null,
    hasPostImportRemark: hasPostImportRemarkActivity(r),
  }));

  return {
    deletableRows,
    preview: {
      totalMatched: rows.length,
      deletableCount: deletableRows.length,
      skippedConvertedCount: skippedRows.length,
      hasActiveWorkWarning,
      breakdownBySheet,
      sampleRows,
    },
  };
}

const MATCHED_ENTRY_SELECT = {
  id: true,
  sheetId: true,
  bdmId: true,
  bdmEmail: true,
  companyName: true,
  contactPersonName: true,
  phone: true,
  ticketSize: true,
  status: true,
  source: true,
  tlRemark: true,
  bmRemark: true,
  hodRemark: true,
  remarkLog: true,
  remarkUpdatedAt: true,
  followUpDate: true,
  importedAt: true,
  isOpenPool: true,
  importBatchId: true,
  sheet: {
    select: {
      id: true,
      name: true,
      sheetType: true,
    },
  },
  bdm: {
    select: {
      firstName: true,
      lastName: true,
      workEmail: true,
    },
  },
} as const;

export async function previewFunnelMassDelete(
  input: MassDeletePreviewInput
): Promise<MassDeletePreviewResponse> {
  const where = await buildMatchingWhereClause(db, input);
  const rows = await db.salesFunnelEntry.findMany({
    where,
    select: MATCHED_ENTRY_SELECT,
    orderBy: [{ importedAt: "desc" }, { ticketSize: "desc" }],
  });

  return summarizeMatchedEntries(rows, input.skipConverted).preview;
}

export async function executeFunnelMassDelete(
  input: MassDeleteExecuteInput,
  actorId: string
): Promise<MassDeleteExecuteResponse> {
  return db.$transaction(
    async (tx) => {
      const where = await buildMatchingWhereClause(tx, input);
      const rows = await tx.salesFunnelEntry.findMany({
        where,
        select: MATCHED_ENTRY_SELECT,
        orderBy: [{ importedAt: "desc" }],
      });

      const { deletableRows, preview } = summarizeMatchedEntries(
        rows,
        input.skipConverted
      );

      if (deletableRows.length !== input.expectedCount) {
        throw new MassDeleteHttpError(
          `Matching lead count changed (${input.expectedCount} expected, ${deletableRows.length} found). Please re-run preview before confirming.`,
          409
        );
      }

      const entryIds = deletableRows.map((r) => r.id);
      if (entryIds.length === 0) {
        return {
          deletedCount: 0,
          skippedConvertedCount: preview.skippedConvertedCount,
          affectedSheetsCount: 0,
        };
      }

      // Remove Sales Funnel notifications referencing these deleted entry IDs to prevent broken deep links
      for (let i = 0; i < entryIds.length; i += 100) {
        const chunk = entryIds.slice(i, i + 100);
        await tx.notification.deleteMany({
          where: {
            actionUrl: { startsWith: "/crm/sales-funnel" },
            OR: chunk.map((id) => ({
              actionUrl: { contains: `entryId=${id}` },
            })),
          },
        });
      }

      const deleteRes = await tx.salesFunnelEntry.deleteMany({
        where: { id: { in: entryIds } },
      });

      const affectedBatchIds = new Set<string>();
      if (input.mode === "IMPORT_BATCH") {
        affectedBatchIds.add(input.importBatchId);
      }
      for (const row of deletableRows) {
        if (row.importBatchId) {
          affectedBatchIds.add(row.importBatchId);
        }
      }

      const now = new Date();
      for (const batchId of affectedBatchIds) {
        const remainingForBatch = await tx.salesFunnelEntry.count({
          where: { importBatchId: batchId },
        });
        await tx.salesFunnelImportBatch.update({
          where: { id: batchId },
          data: {
            status: remainingForBatch === 0 ? "ROLLED_BACK" : "PARTIALLY_DELETED",
            rolledBackAt: now,
            rolledBackById: actorId,
          },
        });
      }

      await tx.salesFunnelAuditLog.create({
        data: {
          actorId,
          mode: input.mode,
          criteria: input as unknown as Prisma.InputJsonValue,
          deletedCount: deleteRes.count,
          skippedCount: preview.skippedConvertedCount,
          affectedSheets: preview.breakdownBySheet as unknown as Prisma.InputJsonValue,
        },
      });

      return {
        deletedCount: deleteRes.count,
        skippedConvertedCount: preview.skippedConvertedCount,
        affectedSheetsCount: preview.breakdownBySheet.length,
      };
    },
    { maxWait: 10000, timeout: 60000 }
  );
}
