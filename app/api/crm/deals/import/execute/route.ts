import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { requireCrmImportAccess, normalizeIndianPhone } from "@/lib/crm/import-helpers";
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
            select: {
              id: true,
              phone: true,
              alternatePhone: true,
              email: true,
              name: true,
              clientNumber: true,
              companyId: true,
              companyName: true,
              gstNumber: true,
              panNumber: true,
              address: true,
              city: true,
              state: true,
              assignedEmployeeId: true,
            },
          }),
          tx.company.findMany({
            select: {
              id: true,
              name: true,
              companyType: true,
              incorporatedDate: true,
              gstNumber: true,
              panNumber: true,
              address: true,
              city: true,
              state: true,
              createdById: true,
            },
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

        const normText = (s?: string | null) =>
          (s || "").trim().toLowerCase().replace(/\s+/g, " ");

        type CompanyRow = (typeof existingCompanies)[number];
        type ClientRow = (typeof existingClients)[number];

        const companyByPan = new Map<string, CompanyRow>();
        const companyByGst = new Map<string, CompanyRow>();
        const companyByName = new Map<string, CompanyRow>();
        for (const comp of existingCompanies) {
          if (comp.panNumber?.trim()) companyByPan.set(comp.panNumber.trim().toUpperCase(), comp);
          if (comp.gstNumber?.trim()) companyByGst.set(comp.gstNumber.trim().toUpperCase(), comp);
          if (comp.name?.trim()) companyByName.set(normText(comp.name), comp);
        }

        const clientByPhone = new Map<string, ClientRow>();
        const clientByEmail = new Map<string, ClientRow>();
        const clientByNameAndCompId = new Map<string, ClientRow>();
        const clientByNameAndCompName = new Map<string, ClientRow>();

        const registerClient = (c: ClientRow) => {
          const normPh = normalizeIndianPhone(c.phone);
          if (normPh && normPh.length >= 6) clientByPhone.set(normPh, c);
          if (c.phone?.trim()) clientByPhone.set(c.phone.trim(), c);
          if (c.email?.trim()) clientByEmail.set(c.email.trim().toLowerCase(), c);
          const nName = normText(c.name);
          if (nName && c.companyId) clientByNameAndCompId.set(`${nName}::${c.companyId}`, c);
          if (nName && c.companyName) {
            clientByNameAndCompName.set(`${nName}::${normText(c.companyName)}`, c);
          }
        };
        for (const c of existingClients) registerClient(c);

        let newCompaniesCount = 0;
        let newClientsCount = 0;

        const resolveOrCreateCompanyAndClient = async (row: (typeof actionable)[number]) => {
          const cleanCompName = row.companyName.trim();
          const compKey = normText(cleanCompName);
          const normPan = row.panNumber?.trim().toUpperCase() || null;
          const normGst = row.gstNumber?.trim().toUpperCase() || null;

          // Step A: Auto-Create / Lookup Company in Companies Master
          let resolvedComp =
            (normPan ? companyByPan.get(normPan) : undefined) ||
            (normGst ? companyByGst.get(normGst) : undefined) ||
            companyByName.get(compKey);

          if (resolvedComp) {
            const compBackfill: Record<string, any> = {};
            if (!resolvedComp.companyType && row.companyType) compBackfill.companyType = row.companyType;
            if (!resolvedComp.panNumber && normPan) compBackfill.panNumber = normPan;
            if (!resolvedComp.gstNumber && normGst) compBackfill.gstNumber = normGst;
            if (!resolvedComp.incorporatedDate && row.incorporatedDate) {
              compBackfill.incorporatedDate = row.incorporatedDate;
            }
            if (!resolvedComp.address && row.address) compBackfill.address = row.address;
            if (!resolvedComp.city && row.city) compBackfill.city = row.city;
            if (!resolvedComp.state && row.state) compBackfill.state = row.state;
            if (!resolvedComp.createdById && row.bdmId) compBackfill.createdById = row.bdmId;

            if (Object.keys(compBackfill).length > 0) {
              await tx.company.update({
                where: { id: resolvedComp.id },
                data: compBackfill,
              });
              Object.assign(resolvedComp, compBackfill);
              if (resolvedComp.panNumber) companyByPan.set(resolvedComp.panNumber.toUpperCase(), resolvedComp);
              if (resolvedComp.gstNumber) companyByGst.set(resolvedComp.gstNumber.toUpperCase(), resolvedComp);
            }
          } else {
            resolvedComp = await tx.company.create({
              data: {
                name: cleanCompName,
                companyType: row.companyType || "Private Limited Company",
                incorporatedDate: row.incorporatedDate || null,
                gstNumber: normGst,
                panNumber: normPan,
                address: row.address || null,
                city: row.city || null,
                state: row.state || null,
                createdById: row.bdmId || actorId,
              },
              select: {
                id: true,
                name: true,
                companyType: true,
                incorporatedDate: true,
                gstNumber: true,
                panNumber: true,
                address: true,
                city: true,
                state: true,
                createdById: true,
              },
            });
            newCompaniesCount++;
            companyByName.set(compKey, resolvedComp);
            if (normPan) companyByPan.set(normPan, resolvedComp);
            if (normGst) companyByGst.set(normGst, resolvedComp);
          }

          // Step B: Auto-Create / Lookup Client in Clients Master
          const effectiveClientName = (row.clientName || resolvedComp.name).trim();
          const normClientName = normText(effectiveClientName);
          const normClientPhone = normalizeIndianPhone(row.clientPhone);
          const normEmail = row.clientEmail?.trim().toLowerCase() || null;

          let resolvedClient =
            (normClientPhone && normClientPhone.length >= 6 ? clientByPhone.get(normClientPhone) : undefined) ||
            (normEmail ? clientByEmail.get(normEmail) : undefined) ||
            clientByNameAndCompId.get(`${normClientName}::${resolvedComp.id}`) ||
            clientByNameAndCompName.get(`${normClientName}::${compKey}`);

          if (resolvedClient) {
            const clientBackfill: Record<string, any> = {};
            if (!resolvedClient.companyId) {
              clientBackfill.companyId = resolvedComp.id;
              clientBackfill.companyName = resolvedComp.name;
            }
            if (
              (!resolvedClient.phone || resolvedClient.phone.startsWith("N/A-")) &&
              normClientPhone &&
              normClientPhone.length >= 6 &&
              !clientByPhone.has(normClientPhone)
            ) {
              clientBackfill.phone = normClientPhone;
            }
            if (!resolvedClient.alternatePhone && row.alternatePhone) {
              clientBackfill.alternatePhone = row.alternatePhone;
            }
            if (!resolvedClient.email && normEmail) clientBackfill.email = normEmail;
            if (!resolvedClient.gstNumber && normGst) clientBackfill.gstNumber = normGst;
            if (!resolvedClient.panNumber && normPan) clientBackfill.panNumber = normPan;
            if (!resolvedClient.address && row.address) clientBackfill.address = row.address;
            if (!resolvedClient.city && row.city) clientBackfill.city = row.city;
            if (!resolvedClient.state && row.state) clientBackfill.state = row.state;
            if (!resolvedClient.assignedEmployeeId && row.bdmId) {
              clientBackfill.assignedEmployeeId = row.bdmId;
            }

            if (Object.keys(clientBackfill).length > 0) {
              await tx.client.update({
                where: { id: resolvedClient.id },
                data: clientBackfill,
              });
              Object.assign(resolvedClient, clientBackfill);
              registerClient(resolvedClient);
            }
          } else {
            const clientNumber = `${clientPrefix}${String(nextClientSeq++).padStart(4, "0")}`;
            const phoneToSave =
              normClientPhone && normClientPhone.length >= 6 && !clientByPhone.has(normClientPhone)
                ? normClientPhone
                : `N/A-${clientNumber}`;

            resolvedClient = await tx.client.create({
              data: {
                clientNumber,
                name: effectiveClientName,
                phone: phoneToSave,
                alternatePhone: row.alternatePhone,
                email: normEmail,
                companyName: resolvedComp.name,
                companyId: resolvedComp.id,
                gstNumber: normGst,
                panNumber: normPan,
                address: row.address || null,
                city: row.city || null,
                state: row.state || null,
                assignedEmployeeId: row.bdmId,
                createdById: row.bdmId || actorId,
              },
              select: {
                id: true,
                phone: true,
                alternatePhone: true,
                email: true,
                name: true,
                clientNumber: true,
                companyId: true,
                companyName: true,
                gstNumber: true,
                panNumber: true,
                address: true,
                city: true,
                state: true,
                assignedEmployeeId: true,
              },
            });
            newClientsCount++;
            registerClient(resolvedClient);
          }

          return {
            companyId: resolvedComp.id,
            companyName: resolvedComp.name,
            clientId: resolvedClient.id,
            clientName: resolvedClient.name,
          };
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
          const { companyId, companyName: resolvedCompanyName, clientId, clientName: resolvedClientName } =
            await resolveOrCreateCompanyAndClient(row);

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
                companyName: resolvedCompanyName,
                companyId,
                clientId,
                contactName: resolvedClientName,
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
                companyName: resolvedCompanyName,
                companyId,
                clientId,
                contactName: resolvedClientName,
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

        return { createdCount, updatedCount, newCompaniesCount, newClientsCount, importedMappings };
      },
      { timeout: 60000, maxWait: 10000 }
    );

    revalidatePath("/crm/deals");
    revalidatePath("/crm/clients");
    revalidatePath("/crm/companies");
    revalidatePath("/admin");
    revalidatePath("/crm/dashboard");

    return NextResponse.json({
      success: true,
      result: {
        createdCount: txResult.createdCount,
        updatedCount: txResult.updatedCount,
        skippedCount: analysis.existingToSkip,
        failedCount: analysis.invalidCount,
        newCompaniesCount: txResult.newCompaniesCount,
        newClientsCount: txResult.newClientsCount,
        importedMappings: txResult.importedMappings,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to import Main Deals.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
