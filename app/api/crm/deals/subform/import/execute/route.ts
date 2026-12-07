import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { requireCrmImportAccess } from "@/lib/crm/import-helpers";
import { DuplicateHandlingMode } from "@/lib/crm/deals-import-engine";
import { analyzeSubformImport } from "@/lib/crm/subform-import-engine";

export const dynamic = "force-dynamic";

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    const access = await requireCrmImportAccess(user, "deals");
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const body = await req.json().catch(() => ({}));
    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const mapping = body?.mapping && typeof body.mapping === "object" ? body.mapping : {};
    const duplicateMode: DuplicateHandlingMode =
      body?.duplicateMode === "update" ? "update" : "skip";
    const enableCompanyDateFallback = Boolean(body?.enableCompanyDateFallback);
    const recalculateDealTotals = body?.recalculateDealTotals !== false;

    if (rawRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "No rows provided for import." },
        { status: 400 }
      );
    }

    const analysis = await analyzeSubformImport({
      rawRows,
      mapping,
      duplicateMode,
      enableCompanyDateFallback,
    });

    const actionable = analysis.analyzedRows.filter(
      (r) => (r.action === "CREATE" || r.action === "UPDATE") && r.matchedDealId
    );

    const txResult = await db.$transaction(
      async (tx) => {
        let createdCount = 0;
        let updatedCount = 0;
        const touchedDealIds = new Set<string>();

        for (const row of actionable) {
          if (!row.matchedDealId) continue;
          touchedDealIds.add(row.matchedDealId);

          const payload = {
            dealId: row.matchedDealId,
            subformExternalId: row.subformExternalId,
            serviceId: row.matchedServiceId,
            serviceName: row.serviceName,
            unitPrice: row.withoutGst || row.agreementAmount,
            quantity: 1,
            gstRate: 18.0,
            withoutGstAmount: row.withoutGst,
            gstAmount: row.gstAmount,
            totalPrice: row.agreementAmount,
            amountReceived: row.receivedAmount,
            receivedWithoutGst: row.receivedWithoutGst,
            receivedGst: row.receivedGst,
            amountPending: row.pendingAmount,
            paymentType: row.paymentType,
            paymentStage: row.paymentStage,
            paymentReceivedDate: row.paymentReceivedDate,
            successFeesPercent: row.successFeesPercent,
            amountAfterDisbursement: row.amountAfterDisbursement,
            teamType: row.teamType,
            legalStatus: row.legalStatus,
            ...(row.paymentReceivedDate || row.parentBookingDate
              ? { createdAt: row.paymentReceivedDate || row.parentBookingDate! }
              : {}),
          };

          if (row.action === "CREATE") {
            await tx.dealService.create({ data: payload });
            createdCount++;
          } else if (row.action === "UPDATE" && row.existingSubformId) {
            await tx.dealService.update({
              where: { id: row.existingSubformId },
              data: payload,
            });
            updatedCount++;
          }
        }

        let recalculatedDeals = 0;
        if (recalculateDealTotals && touchedDealIds.size > 0) {
          const dealIds = Array.from(touchedDealIds);
          const allChildServices = await tx.dealService.findMany({
            where: { dealId: { in: dealIds } },
            select: {
              dealId: true,
              totalPrice: true,
              withoutGstAmount: true,
              gstAmount: true,
              amountReceived: true,
              amountPending: true,
            },
          });

          const byDeal = new Map<
            string,
            { total: number; subTotal: number; gst: number; received: number; pending: number }
          >();
          for (const s of allChildServices) {
            const acc = byDeal.get(s.dealId) || {
              total: 0,
              subTotal: 0,
              gst: 0,
              received: 0,
              pending: 0,
            };
            acc.total = round2(acc.total + Number(s.totalPrice || 0));
            acc.subTotal = round2(acc.subTotal + Number(s.withoutGstAmount || 0));
            acc.gst = round2(acc.gst + Number(s.gstAmount || 0));
            acc.received = round2(acc.received + Number(s.amountReceived || 0));
            acc.pending = round2(acc.pending + Number(s.amountPending || 0));
            byDeal.set(s.dealId, acc);
          }

          for (const [dealId, sums] of byDeal.entries()) {
            await tx.deal.update({
              where: { id: dealId },
              data: {
                value: sums.total,
                totalValue: sums.total,
                subTotal: sums.subTotal,
                gstAmount: sums.gst,
                amountReceived: sums.received,
                amountPending: sums.pending,
              },
            });
            recalculatedDeals++;
          }
        }

        return { createdCount, updatedCount, recalculatedDeals };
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
        skippedCount: analysis.duplicateCount,
        orphanBlockedCount: analysis.orphanBlockedCount,
        failedCount: analysis.invalidCount,
        recalculatedDeals: txResult.recalculatedDeals,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to import Deal Services Subform.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
