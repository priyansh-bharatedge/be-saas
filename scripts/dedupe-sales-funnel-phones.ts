import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";

// Parse local .env manually so the script works standalone via `npx tsx`
const envPath = path.join(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function normalizeSalesFunnelPhone(raw?: string | null): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(-10);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(-10);
  }
  return digits;
}

const prisma = new PrismaClient();

async function main() {
  const isCommit = process.argv.includes("--commit");
  const isDryRun = process.argv.includes("--dry-run") || !isCommit;

  console.log(
    `[Sales Funnel Phone Dedupe] Mode: ${isCommit ? "COMMIT (LIVE WRITE)" : "DRY-RUN (READ ONLY)"}`
  );

  const entries = await prisma.salesFunnelEntry.findMany({
    select: {
      id: true,
      phone: true,
      normalizedPhone: true,
      status: true,
      remarkUpdatedAt: true,
      importedAt: true,
      bdmId: true,
      companyName: true,
      contactPersonName: true,
      isOpenPool: true,
    },
  });

  console.log(`Loaded ${entries.length} SalesFunnelEntry records.`);

  const groups = new Map<string, typeof entries>();
  const backfills: Array<{ id: string; normalizedPhone: string | null }> = [];

  for (const entry of entries) {
    const norm = normalizeSalesFunnelPhone(entry.phone);
    if (entry.normalizedPhone !== norm) {
      backfills.push({ id: entry.id, normalizedPhone: norm });
    }
    if (norm) {
      const list = groups.get(norm) || [];
      list.push(entry);
      groups.set(norm, list);
    }
  }

  // Sort winner priority:
  // 1) status === "Converted"
  // 2) most recent remarkUpdatedAt
  // 3) newest importedAt
  // 4) deterministic id tie-breaker
  const compareEntries = (a: (typeof entries)[number], b: (typeof entries)[number]): number => {
    const aConv = a.status === "Converted" ? 1 : 0;
    const bConv = b.status === "Converted" ? 1 : 0;
    if (aConv !== bConv) return bConv - aConv;

    const aRem = a.remarkUpdatedAt ? a.remarkUpdatedAt.getTime() : 0;
    const bRem = b.remarkUpdatedAt ? b.remarkUpdatedAt.getTime() : 0;
    if (aRem !== bRem) return bRem - aRem;

    const aImp = a.importedAt.getTime();
    const bImp = b.importedAt.getTime();
    if (aImp !== bImp) return bImp - aImp;

    return a.id.localeCompare(b.id);
  };

  const duplicateGroups: Array<{
    normalizedPhone: string;
    keeper: (typeof entries)[number];
    losers: (typeof entries)[number][];
  }> = [];

  const loserIds = new Set<string>();

  for (const [normPhone, group] of groups.entries()) {
    if (group.length <= 1) continue;
    const sorted = [...group].sort(compareEntries);
    const keeper = sorted[0];
    const losers = sorted.slice(1);
    duplicateGroups.push({ normalizedPhone: normPhone, keeper, losers });
    for (const loser of losers) {
      loserIds.add(loser.id);
    }
  }

  console.log(`Unique non-null normalized phones: ${groups.size}`);
  console.log(`Duplicate phone groups found: ${duplicateGroups.length}`);
  console.log(`Total duplicate entries to remove: ${loserIds.size}`);
  console.log(`Entries needing normalizedPhone backfill: ${backfills.filter((b) => !loserIds.has(b.id)).length}`);

  for (const dg of duplicateGroups.slice(0, 25)) {
    console.log(
      `  Phone ${dg.normalizedPhone}: KEEP ${dg.keeper.id} (status=${dg.keeper.status}, remarkUpdatedAt=${dg.keeper.remarkUpdatedAt?.toISOString() ?? "null"}, importedAt=${dg.keeper.importedAt.toISOString()}) | DELETE ${dg.losers.map((l) => l.id).join(", ")}`
    );
  }
  if (duplicateGroups.length > 25) {
    console.log(`  ... and ${duplicateGroups.length - 25} more duplicate phone groups.`);
  }

  if (isDryRun) {
    console.log("[DRY-RUN] No database changes made. Re-run with --commit to apply.");
    return;
  }

  const survivingBackfills = backfills.filter((b) => !loserIds.has(b.id));
  const loserIdList = Array.from(loserIds);

  await prisma.$transaction(async (tx) => {
    // 1) Delete duplicate losers first so backfill/unique index never collides
    if (loserIdList.length > 0) {
      const delRes = await tx.salesFunnelEntry.deleteMany({
        where: { id: { in: loserIdList } },
      });
      console.log(`Deleted ${delRes.count} duplicate SalesFunnelEntry rows.`);
    }

    // 2) Clear any stale normalizedPhone collisions before setting exact normalized values
    let updatedCount = 0;
    for (const item of survivingBackfills) {
      await tx.salesFunnelEntry.update({
        where: { id: item.id },
        data: { normalizedPhone: item.normalizedPhone },
      });
      updatedCount += 1;
    }
    console.log(`Backfilled normalizedPhone on ${updatedCount} surviving rows.`);
  });

  console.log("[COMMIT] Phone deduplication & backfill completed cleanly.");
}

main()
  .catch((err) => {
    console.error("[Sales Funnel Phone Dedupe Error]:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
