import { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";

export type DbOrTx = PrismaClient | Prisma.TransactionClient;

/**
 * Returns the 4-digit calendar year in IST (Asia/Kolkata).
 */
export function getCurrentIstYear(date: Date = new Date()): number {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  return ist.getUTCFullYear();
}

/**
 * Computes the next sequential code from existing strings matching `prefix`
 * using the true numeric MAX suffix (never count() or string ordering).
 */
export function computeNextSequentialCode(
  existingValues: Array<string | null | undefined>,
  prefix: string,
  padLength = 4,
  offset = 0
): string {
  let maxSeq = 0;
  for (const val of existingValues) {
    if (!val || !val.startsWith(prefix)) continue;
    const suffix = val.slice(prefix.length);
    const match = suffix.match(/^(\d+)/);
    if (!match) continue;
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }
  const nextSeq = maxSeq + 1 + Math.max(0, offset);
  return `${prefix}${String(nextSeq).padStart(padLength, "0")}`;
}

/**
 * Generates the next sequential Deal Number for the given IST year (`DL-YYYY-XXXX`).
 * Strictly ignores legacy/imported prefixes such as `NOV26-xxx` and gaps from deleted deals.
 */
export async function generateNextDealNumber(
  tx: DbOrTx = db,
  year: number = getCurrentIstYear(),
  offset = 0
): Promise<string> {
  const prefix = `DL-${year}-`;
  const existing = await tx.deal.findMany({
    where: { dealNumber: { startsWith: prefix } },
    select: { dealNumber: true },
  });
  return computeNextSequentialCode(
    existing.map((d) => d.dealNumber),
    prefix,
    4,
    offset
  );
}

/**
 * Generates the next sequential Receipt Number for the given IST year (`RCP-YYYY-XXXX`).
 */
export async function generateNextReceiptNumber(
  tx: DbOrTx = db,
  year: number = getCurrentIstYear(),
  offset = 0
): Promise<string> {
  const prefix = `RCP-${year}-`;
  const existing = await tx.paymentRecord.findMany({
    where: { receiptNumber: { startsWith: prefix } },
    select: { receiptNumber: true },
  });
  return computeNextSequentialCode(
    existing.map((p) => p.receiptNumber),
    prefix,
    4,
    offset
  );
}

/**
 * Generates the next sequential Operation Number for the given IST year (`OP-YYYY-XXXX`).
 */
export async function generateNextOperationNumber(
  tx: DbOrTx = db,
  year: number = getCurrentIstYear(),
  offset = 0
): Promise<string> {
  const prefix = `OP-${year}-`;
  const existing = await tx.internalOperation.findMany({
    where: { operationNumber: { startsWith: prefix } },
    select: { operationNumber: true },
  });
  return computeNextSequentialCode(
    existing.map((o) => o.operationNumber),
    prefix,
    4,
    offset
  );
}

/**
 * Generates the next sequential Quotation Number for the given IST year (`QT-YYYY-XXXX`).
 */
export async function generateNextQuotationNumber(
  tx: DbOrTx = db,
  year: number = getCurrentIstYear(),
  offset = 0
): Promise<string> {
  const prefix = `QT-${year}-`;
  const existing = await tx.quotation.findMany({
    where: { quotationNumber: { startsWith: prefix } },
    select: { quotationNumber: true },
  });
  return computeNextSequentialCode(
    existing.map((q) => q.quotationNumber),
    prefix,
    4,
    offset
  );
}

/**
 * Checks whether an error is a Prisma P2002 unique constraint failure on `fieldName`.
 */
export function isUniqueConstraintErrorOnField(
  error: unknown,
  fieldName: string
): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code !== "P2002") return false;
  const target = error.meta?.target;
  if (Array.isArray(target)) {
    return target.some((item) => String(item).includes(fieldName));
  }
  if (typeof target === "string") {
    return target.includes(fieldName);
  }
  return error.message.includes(fieldName);
}

/**
 * Retries a transactional or create operation up to `maxRetries` times when
 * a concurrent P2002 unique constraint collision occurs on `field`.
 */
export async function withUniqueCodeRetry<T>(params: {
  field: string;
  maxRetries?: number;
  run: (attempt: number) => Promise<T>;
}): Promise<T> {
  const { field, maxRetries = 5, run } = params;
  let lastError: unknown;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await run(attempt);
    } catch (err) {
      lastError = err;
      if (isUniqueConstraintErrorOnField(err, field) && attempt < maxRetries - 1) {
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

/**
 * Formats Prisma/validation errors into clean, user-safe messages for UI toasts.
 */
export function formatPrismaFriendlyError(
  error: unknown,
  fallback = "Operation failed. Please try again."
): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      if (isUniqueConstraintErrorOnField(error, "dealNumber")) {
        return "Could not assign a unique Deal Number due to concurrent activity. Please retry.";
      }
      if (isUniqueConstraintErrorOnField(error, "receiptNumber")) {
        return "Could not assign a unique Receipt Number due to concurrent activity. Please retry.";
      }
      if (isUniqueConstraintErrorOnField(error, "quotationNumber")) {
        return "Could not assign a unique Quotation Number due to concurrent activity. Please retry.";
      }
      return "A duplicate record already exists.";
    }
    if (error.code === "P2003") {
      return "Referenced client, company, or employee record could not be found.";
    }
    if (error.code === "P2025") {
      return "Record no longer exists or was already updated.";
    }
  }
  if (error instanceof Error) {
    if (error.message.includes("Invalid `prisma.")) {
      return fallback;
    }
    return error.message || fallback;
  }
  return fallback;
}
