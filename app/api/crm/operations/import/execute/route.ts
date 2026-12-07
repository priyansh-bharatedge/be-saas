import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { OperationStage, Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { normalizeServiceKey, requireCrmImportAccess } from "@/lib/crm/import-helpers";
import { DuplicateHandlingMode } from "@/lib/crm/deals-import-engine";
import { analyzeOperationsImport } from "@/lib/crm/operations-import-engine";
import { computeNextSequentialCode, getCurrentIstYear } from "@/lib/crm/deal-number";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    const access = await requireCrmImportAccess(user, "operations");
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const body = await req.json().catch(() => ({}));
    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const mapping = body?.mapping && typeof body.mapping === "object" ? body.mapping : {};
    const duplicateMode: DuplicateHandlingMode =
      body?.duplicateMode === "update" ? "update" : "skip";
    const enableCompanyDateFallback = Boolean(body?.enableCompanyDateFallback);

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for import." },
        { status: 400 }
      );
    }

    const analysis = await analyzeOperationsImport({
      rawRows,
      mapping,
      duplicateMode,
      enableCompanyDateFallback,
    });

    const actionable = analysis.analyzedRows.filter(
      (r) => (r.action === "CREATE" || r.action === "UPDATE") && r.matchedDealId
    );

    const istYear = getCurrentIstYear();
    const opPrefix = `OP-${istYear}-`;

    const txResult = await db.$transaction(
      async (tx) => {
        const touchedDealIds = Array.from(
          new Set(actionable.map((r) => r.matchedDealId).filter((x): x is string => Boolean(x)))
        );

        const [existingOpNumbers, candidateDealServices, alreadyLinkedOps] = await Promise.all([
          tx.internalOperation.findMany({
            where: { operationNumber: { startsWith: opPrefix } },
            select: { operationNumber: true },
          }),
          touchedDealIds.length > 0
            ? tx.dealService.findMany({
                where: { dealId: { in: touchedDealIds } },
                select: { id: true, dealId: true, serviceName: true },
              })
            : Promise.resolve([]),
          touchedDealIds.length > 0
            ? tx.internalOperation.findMany({
                where: { dealId: { in: touchedDealIds }, dealServiceId: { not: null } },
                select: { dealServiceId: true },
              })
            : Promise.resolve([]),
        ]);

        const firstOpNumber = computeNextSequentialCode(
          existingOpNumbers.map((o) => o.operationNumber),
          opPrefix,
          4
        );
        let nextOpSeq = Number.parseInt(firstOpNumber.slice(opPrefix.length), 10) || 1;

        const usedDealServiceIds = new Set(
          alreadyLinkedOps.map((o) => o.dealServiceId).filter((x): x is string => Boolean(x))
        );
        const dealServicesByKey = new Map<string, string[]>();
        for (const ds of candidateDealServices) {
          const k = `${ds.dealId}|${normalizeServiceKey(ds.serviceName)}`;
          if (!dealServicesByKey.has(k)) dealServicesByKey.set(k, []);
          dealServicesByKey.get(k)!.push(ds.id);
        }

        const claimDealServiceId = (dealId: string, serviceName: string): string | null => {
          const list = dealServicesByKey.get(`${dealId}|${normalizeServiceKey(serviceName)}`) || [];
          for (const dsId of list) {
            if (!usedDealServiceIds.has(dsId)) {
              usedDealServiceIds.add(dsId);
              return dsId;
            }
          }
          return null;
        };

        let createdCount = 0;
        let updatedCount = 0;

        for (const row of actionable) {
          if (!row.matchedDealId) continue;

          if (row.action === "CREATE") {
            const operationNumber = `${opPrefix}${String(nextOpSeq++).padStart(4, "0")}`;
            const dealServiceId = claimDealServiceId(row.matchedDealId, row.serviceName);
            await tx.internalOperation.create({
              data: {
                operationNumber,
                dealId: row.matchedDealId,
                dealServiceId,
                serviceId: row.matchedServiceId,
                serviceName: row.serviceName,
                teamType: row.teamType,
                stage: row.stage,
                internalStage: row.internalStage,
                status: row.status,
                assignedTlId: row.assignedTlId,
                assignedTmId: row.assignedTmId,
                caCs1Id: row.caCs1Id,
                caCs2Id: row.caCs2Id,
                assignedEmployeeIds: row.assignedEmployeeIds,
                projectAssignDate: row.projectAssignDate,
                applicationId: row.applicationId,
                applicationPassword: row.applicationPassword,
                incubatorName: row.incubatorName,
                workflowData: row.workflowData as Prisma.InputJsonValue,
                ...(row.projectAssignDate || row.parentBookingDate
                  ? { createdAt: row.projectAssignDate || row.parentBookingDate! }
                  : {}),
                ...(row.stage === OperationStage.QUALITY ? { completionDate: new Date() } : {}),
              },
            });
            createdCount++;
          } else if (row.action === "UPDATE" && row.existingOperationId) {
            await tx.internalOperation.update({
              where: { id: row.existingOperationId },
              data: {
                serviceId: row.matchedServiceId,
                teamType: row.teamType,
                stage: row.stage,
                internalStage: row.internalStage,
                status: row.status,
                assignedTlId: row.assignedTlId,
                assignedTmId: row.assignedTmId,
                caCs1Id: row.caCs1Id,
                caCs2Id: row.caCs2Id,
                assignedEmployeeIds: row.assignedEmployeeIds,
                projectAssignDate: row.projectAssignDate,
                applicationId: row.applicationId,
                applicationPassword: row.applicationPassword,
                incubatorName: row.incubatorName,
                workflowData: row.workflowData as Prisma.InputJsonValue,
              },
            });
            updatedCount++;
          }
        }

        return { createdCount, updatedCount };
      },
      { timeout: 60000, maxWait: 10000 }
    );

    revalidatePath("/crm/operations");
    revalidatePath("/crm/deals");
    revalidatePath("/admin");
    revalidatePath("/crm/dashboard");

    return NextResponse.json({
      success: true,
      result: {
        createdCount: txResult.createdCount,
        updatedCount: txResult.updatedCount,
        skippedCount: analysis.duplicateCount,
        orphanBlockedCount: analysis.orphanBlockedCount,
        failedCount: analysis.invalidCount,
        sentToQualityCount: analysis.sentToQualityCount,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to import Internal Operations.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
