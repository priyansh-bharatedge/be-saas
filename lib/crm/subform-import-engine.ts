import { LegalStatus } from "@prisma/client";
import { db } from "@/lib/db";
import {
  cleanText,
  extractMappedRow,
  loadParentDealResolver,
  normalizeLegalImportStatus,
  normalizeServiceKey,
  parseCurrencyNumber,
  parseIstImportDate,
} from "@/lib/crm/import-helpers";
import { normalizeTeamType } from "@/lib/validations/operation";
import { DuplicateHandlingMode } from "@/lib/crm/deals-import-engine";

export interface AnalyzedSubformRow {
  rowNumber: number;
  action: "CREATE" | "UPDATE" | "SKIP" | "ORPHAN_BLOCKED" | "INVALID";
  existingSubformId?: string;
  subformExternalId: string | null;
  matchedDealId: string | null;
  matchedDealNumber: string | null;
  matchedCompanyName: string | null;
  parentBookingDate: Date | null;
  parentMatchType?: string;
  parentLookupRaw: string;
  serviceName: string;
  matchedServiceId: string | null;
  agreementAmount: number;
  withoutGst: number;
  gstAmount: number;
  receivedAmount: number;
  pendingAmount: number;
  receivedWithoutGst: number;
  receivedGst: number;
  paymentType: string | null;
  paymentStage: string | null;
  paymentReceivedDate: Date | null;
  successFeesPercent: number | null;
  amountAfterDisbursement: number | null;
  teamType: string;
  legalStatus: LegalStatus;
  issues: string[];
  warnings: string[];
}

export interface SubformPreviewResult {
  totalRows: number;
  matchedParentDealsCount: number;
  rowsReadyToCreate: number;
  rowsToUpdate: number;
  duplicateCount: number;
  orphanBlockedCount: number;
  invalidCount: number;
  totals: {
    agreementAmount: number;
    withoutGst: number;
    gstAmount: number;
    receivedAmount: number;
    pendingAmount: number;
  };
  allValidTotals: {
    agreementAmount: number;
    withoutGst: number;
    gstAmount: number;
    receivedAmount: number;
    pendingAmount: number;
  };
  previewRows: Array<{
    rowNumber: number;
    action: AnalyzedSubformRow["action"];
    parentLookupRaw: string;
    matchedDealNumber: string | null;
    matchedCompanyName: string | null;
    serviceName: string;
    agreementAmount: number;
    withoutGst: number;
    gstAmount: number;
    receivedAmount: number;
    pendingAmount: number;
    paymentType: string | null;
    issues: string[];
    warnings: string[];
  }>;
  analyzedRows: AnalyzedSubformRow[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function analyzeSubformImport(params: {
  rawRows: Record<string, any>[];
  mapping: Record<string, string>;
  duplicateMode?: DuplicateHandlingMode;
  enableCompanyDateFallback?: boolean;
}): Promise<SubformPreviewResult> {
  const {
    rawRows,
    mapping,
    duplicateMode = "skip",
    enableCompanyDateFallback = false,
  } = params;

  const [parentResolver, existingSubforms, servicesMaster] = await Promise.all([
    loadParentDealResolver(db, { enableCompanyDateFallback }),
    db.dealService.findMany({
      select: { id: true, dealId: true, serviceName: true, subformExternalId: true },
    }),
    db.service.findMany({
      select: { id: true, name: true },
    }),
  ]);

  const serviceByNormName = new Map<string, string>();
  for (const s of servicesMaster) {
    serviceByNormName.set(normalizeServiceKey(s.name), s.id);
  }

  const existingByExtId = new Map<string, string>();
  const existingByDealAndService = new Map<string, string[]>();
  for (const ds of existingSubforms) {
    if (ds.subformExternalId) {
      existingByExtId.set(ds.subformExternalId.trim(), ds.id);
    }
    const key = `${ds.dealId}|${normalizeServiceKey(ds.serviceName)}`;
    if (!existingByDealAndService.has(key)) existingByDealAndService.set(key, []);
    existingByDealAndService.get(key)!.push(ds.id);
  }

  const seenExtIdsInFile = new Set<string>();
  const matchedDealIdsSet = new Set<string>();

  let rowsReadyToCreate = 0;
  let rowsToUpdate = 0;
  let duplicateCount = 0;
  let orphanBlockedCount = 0;
  let invalidCount = 0;

  const totals = {
    agreementAmount: 0,
    withoutGst: 0,
    gstAmount: 0,
    receivedAmount: 0,
    pendingAmount: 0,
  };
  const allValidTotals = {
    agreementAmount: 0,
    withoutGst: 0,
    gstAmount: 0,
    receivedAmount: 0,
    pendingAmount: 0,
  };

  const analyzedRows: AnalyzedSubformRow[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const rowNumber = i + 2;
    const mapped = extractMappedRow(rawRows[i] || {}, mapping);
    const issues: string[] = [];
    const warnings: string[] = [];

    const subformExternalId = cleanText(mapped.subformExternalId) || null;
    const serviceName = cleanText(mapped.serviceName);
    if (!serviceName) {
      issues.push("Service Name (Scheme) is required.");
    }

    const rawBooking = mapped.bookingDate;
    const parsedBooking = parseIstImportDate(rawBooking);
    const parentLookupPrimary = cleanText(mapped.parentDealLookup);
    const parentImportRef = cleanText(mapped.importRefCode);
    const zohoParentId = cleanText(mapped.zohoParentDealId);
    const companyName = cleanText(mapped.companyName);

    const parentMatch = parentResolver.resolve({
      externalRefId: zohoParentId || parentLookupPrimary,
      importRefCode: parentImportRef || parentLookupPrimary,
      dealNumber: parentLookupPrimary,
      dealId: parentLookupPrimary,
      companyName,
      bookingDateIso: parsedBooking?.isoDate,
    });

    const parentLookupRaw =
      parentLookupPrimary || parentImportRef || zohoParentId || companyName || "—";

    if (!parentMatch.matched || !parentMatch.deal) {
      issues.push(
        parentMatch.matchType === "ambiguous"
          ? `Ambiguous Company + Booking Date match for "${companyName}" — map Parent Deal Ref ID.`
          : `Parent Deal Not Found — Blocked (${parentLookupRaw})`
      );
    }

    const pAgreement = parseCurrencyNumber(mapped.agreementAmount, {
      allowEmpty: true,
      defaultValue: 0,
    });
    const pWithoutGst = parseCurrencyNumber(mapped.withoutGst, {
      allowEmpty: true,
      defaultValue: 0,
    });
    const pGst = parseCurrencyNumber(mapped.gstAmount, { allowEmpty: true, defaultValue: 0 });
    const pReceived = parseCurrencyNumber(mapped.receivedAmount, {
      allowEmpty: true,
      defaultValue: 0,
    });
    const pPending = parseCurrencyNumber(mapped.pendingAmount, {
      allowEmpty: true,
      defaultValue: 0,
    });
    const pSuccessFee = parseCurrencyNumber(mapped.successFeesPercent, {
      allowEmpty: true,
      defaultValue: 0,
    });
    const pAfterDisbursement = parseCurrencyNumber(mapped.amountAfterDisbursement, {
      allowEmpty: true,
      defaultValue: 0,
    });

    if (!pAgreement.ok) issues.push(`Agreement Amount: ${pAgreement.error}`);
    if (!pWithoutGst.ok) issues.push(`Without GST: ${pWithoutGst.error}`);
    if (!pGst.ok) issues.push(`GST Amount: ${pGst.error}`);
    if (!pReceived.ok) issues.push(`Received Amount: ${pReceived.error}`);
    if (!pPending.ok) issues.push(`Pending Amount: ${pPending.error}`);
    if (!pSuccessFee.ok) issues.push(`Success Fees (%): ${pSuccessFee.error}`);
    if (!pAfterDisbursement.ok) {
      issues.push(`Amount After Disbursement: ${pAfterDisbursement.error}`);
    }

    const parentBookingDate = parentMatch.deal?.bookingDate
      ? parseIstImportDate(parentMatch.deal.bookingDate)?.date ?? parentMatch.deal.bookingDate
      : null;

    let paymentReceivedDate: Date | null = null;
    if (cleanText(mapped.paymentReceivedDate)) {
      const parsedPayDate = parseIstImportDate(mapped.paymentReceivedDate);
      if (!parsedPayDate) {
        issues.push(`Invalid Payment Received Date "${cleanText(mapped.paymentReceivedDate)}"`);
      } else {
        paymentReceivedDate = parsedPayDate.date;
      }
    } else if (parentBookingDate) {
      paymentReceivedDate = parentBookingDate;
    }

    let agreementAmount = pAgreement.ok ? Math.max(0, pAgreement.value) : 0;
    let withoutGst = pWithoutGst.ok ? Math.max(0, pWithoutGst.value) : 0;
    let gstAmount = pGst.ok ? Math.max(0, pGst.value) : 0;
    const receivedAmount = pReceived.ok ? Math.max(0, pReceived.value) : 0;
    let pendingAmount = pPending.ok ? Math.max(0, pPending.value) : 0;

    if (agreementAmount > 0 && pWithoutGst.ok && pWithoutGst.isEmpty && pGst.ok && pGst.isEmpty) {
      withoutGst = round2(agreementAmount / 1.18);
      gstAmount = round2(agreementAmount - withoutGst);
    } else if (agreementAmount === 0 && (withoutGst > 0 || gstAmount > 0)) {
      agreementAmount = round2(withoutGst + gstAmount);
    }

    if (pPending.ok && pPending.isEmpty && agreementAmount > 0) {
      pendingAmount = round2(Math.max(0, agreementAmount - receivedAmount));
    }

    const receivedWithoutGst = receivedAmount > 0 ? round2(receivedAmount / 1.18) : 0;
    const receivedGst =
      receivedAmount > 0 ? round2(Math.max(0, receivedAmount - receivedWithoutGst)) : 0;

    if (subformExternalId) {
      if (seenExtIdsInFile.has(subformExternalId)) {
        issues.push(`Duplicate Subform External ID "${subformExternalId}" in file.`);
      } else {
        seenExtIdsInFile.add(subformExternalId);
      }
    }

    // Deduplication check against PostgreSQL
    let matchedExistingSubformId: string | undefined;
    if (parentMatch.matched && parentMatch.deal && serviceName) {
      if (subformExternalId) {
        matchedExistingSubformId = existingByExtId.get(subformExternalId);
      } else {
        const key = `${parentMatch.deal.id}|${normalizeServiceKey(serviceName)}`;
        const existingMatches = existingByDealAndService.get(key) || [];
        if (existingMatches.length > 0) {
          matchedExistingSubformId = existingMatches[0];
        }
      }
    }

    let action: AnalyzedSubformRow["action"] = "CREATE";
    if (!parentMatch.matched || !parentMatch.deal) {
      action = "ORPHAN_BLOCKED";
      orphanBlockedCount++;
    } else if (issues.length > 0) {
      action = "INVALID";
      invalidCount++;
    } else {
      matchedDealIdsSet.add(parentMatch.deal.id);
      if (matchedExistingSubformId) {
        duplicateCount++;
        if (duplicateMode === "update") {
          action = "UPDATE";
          rowsToUpdate++;
        } else {
          action = "SKIP";
        }
      } else {
        action = "CREATE";
        rowsReadyToCreate++;
      }
    }

    if (action !== "ORPHAN_BLOCKED" && action !== "INVALID") {
      allValidTotals.agreementAmount = round2(allValidTotals.agreementAmount + agreementAmount);
      allValidTotals.withoutGst = round2(allValidTotals.withoutGst + withoutGst);
      allValidTotals.gstAmount = round2(allValidTotals.gstAmount + gstAmount);
      allValidTotals.receivedAmount = round2(allValidTotals.receivedAmount + receivedAmount);
      allValidTotals.pendingAmount = round2(allValidTotals.pendingAmount + pendingAmount);

      if (action === "CREATE" || action === "UPDATE") {
        totals.agreementAmount = round2(totals.agreementAmount + agreementAmount);
        totals.withoutGst = round2(totals.withoutGst + withoutGst);
        totals.gstAmount = round2(totals.gstAmount + gstAmount);
        totals.receivedAmount = round2(totals.receivedAmount + receivedAmount);
        totals.pendingAmount = round2(totals.pendingAmount + pendingAmount);
      }
    }

    analyzedRows.push({
      rowNumber,
      action,
      existingSubformId: matchedExistingSubformId,
      subformExternalId,
      matchedDealId: parentMatch.deal?.id || null,
      matchedDealNumber: parentMatch.deal?.dealNumber || null,
      matchedCompanyName: parentMatch.deal?.companyName || null,
      parentBookingDate,
      parentMatchType: parentMatch.matchType,
      parentLookupRaw,
      serviceName,
      matchedServiceId: serviceByNormName.get(normalizeServiceKey(serviceName)) || null,
      agreementAmount,
      withoutGst,
      gstAmount,
      receivedAmount,
      pendingAmount,
      receivedWithoutGst,
      receivedGst,
      paymentType: cleanText(mapped.paymentType) || null,
      paymentStage: cleanText(mapped.paymentStage) || null,
      paymentReceivedDate,
      successFeesPercent:
        pSuccessFee.ok && !pSuccessFee.isEmpty ? pSuccessFee.value : null,
      amountAfterDisbursement:
        pAfterDisbursement.ok && !pAfterDisbursement.isEmpty
          ? pAfterDisbursement.value
          : null,
      teamType: normalizeTeamType(cleanText(mapped.teamType)),
      legalStatus: normalizeLegalImportStatus(mapped.legalStatus),
      issues,
      warnings,
    });
  }

  return {
    totalRows: rawRows.length,
    matchedParentDealsCount: matchedDealIdsSet.size,
    rowsReadyToCreate,
    rowsToUpdate,
    duplicateCount,
    orphanBlockedCount,
    invalidCount,
    totals,
    allValidTotals,
    previewRows: analyzedRows.map((r) => ({
      rowNumber: r.rowNumber,
      action: r.action,
      parentLookupRaw: r.parentLookupRaw,
      matchedDealNumber: r.matchedDealNumber,
      matchedCompanyName: r.matchedCompanyName,
      serviceName: r.serviceName,
      agreementAmount: r.agreementAmount,
      withoutGst: r.withoutGst,
      gstAmount: r.gstAmount,
      receivedAmount: r.receivedAmount,
      pendingAmount: r.pendingAmount,
      paymentType: r.paymentType,
      issues: r.issues,
      warnings: r.warnings,
    })),
    analyzedRows,
  };
}
