import "dotenv/config";
import { OperationStage, PrismaClient } from "@prisma/client";
import {
  resolveOperationTeamType,
  spawnMissingOperationsForDealTx,
  toIstMiddayDate,
} from "../lib/crm/operations-spawn";

const db = new PrismaClient();

type Classification = "ZERO_CHILDREN" | "PARTIAL_CHILDREN" | "NO_SUBFORM_SERVICES";

function formatIstDate(d?: Date | null): string {
  if (!d) return "—";
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

async function main() {
  const args = process.argv.slice(2);
  const isCommit = args.includes("--commit");
  const isDryRun = !isCommit || args.includes("--dry-run");
  const includeQuality = args.includes("--include-quality");

  console.log(
    `\n=== Missing Internal Operations Backfill (${
      isDryRun ? "DRY RUN — ZERO DB WRITES" : "COMMIT MODE"
    }${includeQuality ? " • INCLUDE QUALITY" : ""}) ===\n`
  );

  const [operationDeals, qualityDeals, masterServices] = await Promise.all([
    db.deal.findMany({
      where: { accountsStatus: "SENT_TO_OPERATION" },
      include: {
        services: { orderBy: { createdAt: "asc" } },
        internalOperations: {
          select: { id: true, dealServiceId: true, serviceName: true, teamType: true },
        },
      },
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
    }),
    db.deal.findMany({
      where: { accountsStatus: "QUALITY" },
      include: {
        services: { orderBy: { createdAt: "asc" } },
        internalOperations: {
          select: { id: true, dealServiceId: true, serviceName: true, teamType: true },
        },
      },
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
    }),
    db.service.findMany({
      select: { id: true, name: true },
    }),
  ]);

  const masterById = new Map(masterServices.map((m) => [m.id, m]));
  const masterByName = new Map(
    masterServices.map((m) => [m.name.trim().toUpperCase(), m])
  );

  // Separate diagnostic warning for Quality Deals with 0 child operations
  const qualityZeroChildren = qualityDeals.filter((d) => d.internalOperations.length === 0);
  if (qualityZeroChildren.length > 0 && !includeQuality) {
    console.log(
      `[DIAGNOSTIC WARNING] Found ${qualityZeroChildren.length} Deal(s) in Quality stage with 0 child InternalOperation records. Pass --include-quality to backfill them.\n`
    );
  }

  const candidateDeals = includeQuality ? [...operationDeals, ...qualityDeals] : operationDeals;

  interface AffectedDealPlan {
    dealId: string;
    dealNumber: string;
    companyName: string;
    bookingDate: string;
    stage: string;
    classification: Classification;
    subformCount: number;
    existingOpsCount: number;
    missingServices: Array<{ serviceName: string; resolvedTeamType: string }>;
    projectAssignDate: Date;
    isQuality: boolean;
  }

  const affected: AffectedDealPlan[] = [];

  for (const deal of candidateDeals) {
    const subformCount = deal.services.length;
    const existingOpsCount = deal.internalOperations.length;

    if (subformCount === 0 && existingOpsCount === 0) {
      affected.push({
        dealId: deal.id,
        dealNumber: deal.dealNumber || deal.id.slice(0, 8),
        companyName: deal.companyName,
        bookingDate: formatIstDate(deal.bookingDate),
        stage: deal.accountsStatus,
        classification: "NO_SUBFORM_SERVICES",
        subformCount: 0,
        existingOpsCount: 0,
        missingServices: [],
        projectAssignDate: toIstMiddayDate(deal.updatedAt || deal.bookingDate || new Date()),
        isQuality: deal.accountsStatus === "QUALITY",
      });
      continue;
    }

    const existingByServiceId = new Set(
      deal.internalOperations.filter((o) => o.dealServiceId).map((o) => o.dealServiceId!)
    );
    const existingByName = new Set(
      deal.internalOperations.map((o) => o.serviceName.trim().toUpperCase())
    );

    const missingServices: Array<{ serviceName: string; resolvedTeamType: string }> = [];
    for (const s of deal.services) {
      const normName = s.serviceName.trim().toUpperCase();
      if (existingByServiceId.has(s.id) || existingByName.has(normName)) continue;
      const resolvedTeamType = resolveOperationTeamType(
        s.teamType,
        null,
        s.serviceName
      );
      missingServices.push({ serviceName: s.serviceName.trim(), resolvedTeamType });
      existingByName.add(normName);
    }

    if (missingServices.length > 0) {
      affected.push({
        dealId: deal.id,
        dealNumber: deal.dealNumber || deal.id.slice(0, 8),
        companyName: deal.companyName,
        bookingDate: formatIstDate(deal.bookingDate),
        stage: deal.accountsStatus,
        classification: existingOpsCount === 0 ? "ZERO_CHILDREN" : "PARTIAL_CHILDREN",
        subformCount,
        existingOpsCount,
        missingServices,
        projectAssignDate: toIstMiddayDate(deal.updatedAt || deal.bookingDate || new Date()),
        isQuality: deal.accountsStatus === "QUALITY",
      });
    }
  }

  const actionable = affected.filter((a) => a.classification !== "NO_SUBFORM_SERVICES");
  const manualReview = affected.filter((a) => a.classification === "NO_SUBFORM_SERVICES");
  const totalMissingOps = actionable.reduce((sum, a) => sum + a.missingServices.length, 0);

  if (affected.length === 0) {
    console.log("All Operation Deals already have matching child InternalOperation records. Nothing to backfill.");
  } else {
    console.table(
      affected.map((a) => ({
        dealNumber: a.dealNumber,
        companyName: a.companyName.slice(0, 30),
        bookingDate: a.bookingDate,
        stage: a.stage,
        status: a.classification,
        subformCount: a.subformCount,
        existingOpsCount: a.existingOpsCount,
        missingServicesToCreate:
          a.classification === "NO_SUBFORM_SERVICES"
            ? "MANUAL REVIEW (0 subform services)"
            : a.missingServices.map((m) => m.serviceName).join(", "),
        resolvedTeamType:
          a.classification === "NO_SUBFORM_SERVICES"
            ? "—"
            : Array.from(new Set(a.missingServices.map((m) => m.resolvedTeamType))).join(", "),
      }))
    );
  }

  console.log("\nSummary:");
  console.log(`- Candidate Deals Inspected: ${candidateDeals.length}`);
  console.log(`- Deals Affected (Missing / Partial Children): ${actionable.length}`);
  console.log(`- Total Missing Child InternalOperation Rows to Create: ${totalMissingOps}`);
  console.log(`- Deals Requiring Manual Review (NO_SUBFORM_SERVICES): ${manualReview.length}`);

  if (isDryRun) {
    console.log("\nDry-run complete. Re-run with --commit to persist missing child records.");
    return;
  }

  // COMMIT MODE
  let totalCreated = 0;
  for (const plan of actionable) {
    const res = await db.$transaction(async (tx) => {
      return spawnMissingOperationsForDealTx(tx, {
        dealId: plan.dealId,
        projectAssignDate: plan.projectAssignDate,
        operationStage: plan.isQuality ? OperationStage.QUALITY : OperationStage.OPERATION,
      });
    });
    totalCreated += res.spawnedCount;
    console.log(
      `[COMMITTED] ${plan.dealNumber} (${plan.companyName}): created ${res.spawnedCount} child operation(s).`
    );
  }

  // Post-Commit Verification
  const [postOpDeals, allOpsCount, dealsWithIds] = await Promise.all([
    db.deal.findMany({
      where: { accountsStatus: "SENT_TO_OPERATION" },
      include: {
        _count: { select: { services: true, internalOperations: true } },
      },
    }),
    db.internalOperation.count(),
    db.internalOperation.findMany({
      select: { id: true, deal: { select: { id: true } } },
    }),
  ]);

  const remainingZeroWithServices = postOpDeals.filter(
    (d) => d._count.services > 0 && d._count.internalOperations === 0
  ).length;
  const orphanOps = dealsWithIds.filter((o) => !o.deal).length;

  console.log("\nPost-Commit Verification:");
  console.log(`- Total child InternalOperation records created: ${totalCreated}`);
  console.log(`- Total InternalOperation rows in PostgreSQL: ${allOpsCount}`);
  console.log(
    `- Remaining Operation Deals with 0 child records (excluding NO_SUBFORM_SERVICES): ${remainingZeroWithServices}`
  );
  console.log(`- Total orphan child operations: ${orphanOps}`);
}

main()
  .catch((err) => {
    console.error("Backfill script failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
