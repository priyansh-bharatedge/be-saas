import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { requireCrmImportAccess } from "@/lib/crm/import-helpers";
import { analyzeMainDealsImport, DuplicateHandlingMode } from "@/lib/crm/deals-import-engine";
import {
  computeNextSequentialCode,
  generateNextDealNumber,
  getCurrentIstYear,
} from "@/lib/crm/deal-number";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    const access = await requireCrmImportAccess(user, "deals");
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }
    const actorId = user!.id;

    const body = await req.json().catch(() => ({}));
    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const mapping = body?.mapping && typeof body.mapping === "object" ? body.mapping : {};
    const duplicateMode: DuplicateHandlingMode =
      body?.duplicateMode === "update" ? "update" : "skip";

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for import." },
        { status: 400 }
      );
    }

    const analysis = await analyzeMainDealsImport({
      rawRows,
      mapping,
      duplicateMode,
    });

    const actionable = analysis.analyzedRows.filter(
      (r) => r.action === "CREATE" || r.action === "UPDATE"
    );

    const istYear = getCurrentIstYear();

    const txResult = await db.$transaction(
      async (tx) => {
        const [firstDealNum, existingClients, existingCompanies] = await Promise.all([
          generateNextDealNumber(tx, istYear),
          tx.client.findMany({
            select: { id: true, phone: true, clientNumber: true },
          }),
          tx.company.findMany({
            select: { id: true, name: true },
          }),
        ]);

        const dealPrefix = `DL-${istYear}-`;
        let nextDealSeq = Number.parseInt(firstDealNum.slice(dealPrefix.length), 10) || 1;

        const clientPrefix = `CL-${istYear}-`;
        const firstClientNum = computeNextSequentialCode(
          existingClients.map((c) => c.clientNumber),
          clientPrefix,
          4
        );
        let nextClientSeq = Number.parseInt(firstClientNum.slice(clientPrefix.length), 10) || 1;

        const clientByPhone = new Map<string, string>();
        for (const c of existingClients) {
          if (c.phone) clientByPhone.set(c.phone.trim(), c.id);
        }

        const companyByName = new Map<string, string>();
        for (const comp of existingCompanies) {
          if (comp.name) {
            companyByName.set(comp.name.trim().toLowerCase().replace(/\s+/g, " "), comp.id);
          }
        }

        const resolveOrCreateCompanyAndClient = async (row: (typeof actionable)[number]) => {
          const compKey = row.companyName.trim().toLowerCase().replace(/\s+/g, " ");
          let companyId = companyByName.get(compKey) || null;
          if (!companyId) {
            const createdComp = await tx.company.create({
              data: {
                name: row.companyName.trim(),
                gstNumber: row.gstNumber,
                panNumber: row.panNumber,
                state: row.state,
                createdById: row.bdmId || actorId,
              },
              select: { id: true },
            });
            companyId = createdComp.id;
            companyByName.set(compKey, companyId);
          }

          let clientId: string | null = null;
          if (row.clientPhone && row.clientPhone.length >= 6) {
            clientId = clientByPhone.get(row.clientPhone) || null;
            if (!clientId) {
              const clientNumber = `${clientPrefix}${String(nextClientSeq++).padStart(4, "0")}`;
              const createdClient = await tx.client.create({
                data: {
                  clientNumber,
                  name: row.clientName || row.companyName,
                  phone: row.clientPhone,
                  alternatePhone: row.alternatePhone,
                  email: row.clientEmail,
                  companyName: row.companyName,
                  companyId,
                  gstNumber: row.gstNumber,
                  panNumber: row.panNumber,
                  state: row.state,
                  assignedEmployeeId: row.bdmId,
                  createdById: row.bdmId || actorId,
                },
                select: { id: true },
              });
              clientId = createdClient.id;
              clientByPhone.set(row.clientPhone, clientId);
            }
          }

          return { companyId, clientId };
        };

        let createdCount = 0;
        let updatedCount = 0;
        const importedMappings: Array<{
          dealId: string;
          dealNumber: string;
          externalRefId: string | null;
          importRefCode: string | null;
          companyName: string;
          bookingDate: string;
        }> = [];

        for (const row of actionable) {
          const { companyId, clientId } = await resolveOrCreateCompanyAndClient(row);

          if (row.action === "CREATE") {
            const dealNumber = `${dealPrefix}${String(nextDealSeq++).padStart(4, "0")}`;
            const created = await tx.deal.create({
              data: {
                dealNumber,
                externalRefId: row.externalRefId,
                importRefCode: row.importRefCode,
                title: row.dealName,
                bookingDate: row.bookingDate,
                createdAt: row.bookingDate,
                companyName: row.companyName,
                companyId,
                clientId,
                contactName: row.clientName,
                contactEmail: row.clientEmail,
                contactPhone: row.clientPhone || null,
                panNumber: row.panNumber,
                gstNumber: row.gstNumber,
                state: row.state,
                bankEntity: row.bankEntity,
                stage: row.stage,
                accountsStatus: row.accountsStatus,
                isQualityPassed: row.isQualityPassed,
                internalLegalStatus: row.legalStatus,
                legalDocSenderName: row.legalSender,
                legalDocReceiverName: row.legalReceiver,
                legalDocReceiverDate: row.r1ReceivedDate,
                r1ReceivedDate: row.r1ReceivedDate,
                assignedEmployeeId: row.bdmId,
                partnerBdmId: row.partnerBdmId,
                value: row.totalValue,
                totalValue: row.totalValue,
                subTotal: row.amountWithoutGst,
                gstAmount: row.gstAmount,
                amountReceived: row.receivedAmount,
                amountPending: row.pendingAmount,
                paymentStatus: row.paymentStatus,
                notes: row.notes,
              },
              select: {
                id: true,
                dealNumber: true,
                externalRefId: true,
                importRefCode: true,
                companyName: true,
              },
            });
            createdCount++;
            importedMappings.push({
              dealId: created.id,
              dealNumber: created.dealNumber || dealNumber,
              externalRefId: created.externalRefId,
              importRefCode: created.importRefCode,
              companyName: created.companyName,
              bookingDate: row.bookingDateIso,
            });
          } else if (row.action === "UPDATE" && row.existingDealId) {
            const updated = await tx.deal.update({
              where: { id: row.existingDealId },
              data: {
                externalRefId: row.externalRefId ?? undefined,
                importRefCode: row.importRefCode ?? undefined,
                title: row.dealName,
                bookingDate: row.bookingDate,
                ...(row.hasExplicitBookingDate ? { createdAt: row.bookingDate } : {}),
                companyName: row.companyName,
                companyId,
                ...(clientId ? { clientId } : {}),
                contactName: row.clientName,
                contactEmail: row.clientEmail,
                contactPhone: row.clientPhone || null,
                panNumber: row.panNumber,
                gstNumber: row.gstNumber,
                state: row.state,
                bankEntity: row.bankEntity,
                stage: row.stage,
                accountsStatus: row.accountsStatus,
                isQualityPassed: row.isQualityPassed,
                internalLegalStatus: row.legalStatus,
                legalDocSenderName: row.legalSender,
                legalDocReceiverName: row.legalReceiver,
                legalDocReceiverDate: row.r1ReceivedDate,
                r1ReceivedDate: row.r1ReceivedDate,
                assignedEmployeeId: row.bdmId,
                partnerBdmId: row.partnerBdmId,
                value: row.totalValue,
                totalValue: row.totalValue,
                subTotal: row.amountWithoutGst,
                gstAmount: row.gstAmount,
                amountReceived: row.receivedAmount,
                amountPending: row.pendingAmount,
                paymentStatus: row.paymentStatus,
                notes: row.notes,
              },
              select: {
                id: true,
                dealNumber: true,
                externalRefId: true,
                importRefCode: true,
                companyName: true,
              },
            });
            updatedCount++;
            importedMappings.push({
              dealId: updated.id,
              dealNumber: updated.dealNumber || "",
              externalRefId: updated.externalRefId,
              importRefCode: updated.importRefCode,
              companyName: updated.companyName,
              bookingDate: row.bookingDateIso,
            });
          }
        }

        return { createdCount, updatedCount, importedMappings };
      },
      { timeout: 60000, maxWait: 10000 }
    );

    revalidatePath("/crm/deals");
    revalidatePath("/admin");
    revalidatePath("/crm/dashboard");

    return NextResponse.json({
      success: true,
      result: {
        createdCount: txResult.createdCount,
        updatedCount: txResult.updatedCount,
        skippedCount: analysis.existingToSkip,
        failedCount: analysis.invalidCount,
        importedMappings: txResult.importedMappings,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to import Main Deals.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
