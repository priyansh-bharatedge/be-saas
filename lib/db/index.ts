import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

const cachedPrisma = globalForPrisma.prisma;
const hasCurrentModels =
  cachedPrisma && Boolean((cachedPrisma as unknown as Record<string, unknown>).prospectBranchTab);

export const db = hasCurrentModels && cachedPrisma ? cachedPrisma : new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export default db;

