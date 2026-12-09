import { DealStage, LegalStatus } from "@prisma/client";
import { db } from "@/lib/db";
import {
  cleanText,
  extractMappedRow,
  loadEmployeeResolver,
  normalizeDealImportStage,
  normalizeIndianPhone,
  normalizeLegalImportStatus,
  parseCurrencyNumber,
  parseIstImportDate,
} from "@/lib/crm/import-helpers";

export type DuplicateHandlingMode = "skip" | "update";

export interface AnalyzedMainDealRow {
  rowNumber: number;
  action: "CREATE" | "UPDATE" | "SKIP" | "INVALID";
  existingDealId?: string;
  existingDealNumber?: string;
  externalRefId: string | null;
  importRefCode: string | null;
  bookingDate: Date;
  bookingDateIso: string;
  hasExplicitBookingDate: boolean;
  dealName: string;
  companyName: string;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string;
  alternatePhone: string | null;
  panNumber: string | null;
  gstNumber: string | null;
  state: string | null;
  city: string | null;
  address: string | null;
  companyType: string | null;
  incorporatedDate: Date | null;
  bankEntity: string | null;
  stage: DealStage;
  accountsStatus: string;
  isQualityPassed: boolean;
  legalStatus: LegalStatus;
  legalSender: string | null;
  legalReceiver: string | null;
  r1ReceivedDate: Date | null;
  bdmId: string | null;
  bdmName: string | null;
  bdmRaw: string;
  bdmStatus: "MATCHED" | "EMPTY" | "UNMAPPED" | "AMBIGUOUS";
  partnerBdmId: string | null;
  partnerBdmName: string | null;
  totalValue: number;
  amountWithoutGst: number;
  gstAmount: number;
  receivedAmount: number;
  pendingAmount: number;
  paymentStatus: string | null;
  notes: string | null;
  issues: string[];
  warnings: string[];
}

export interface MainDealsPreviewResult {
  totalRows: number;
  readyToCreate: number;
  existingToSkip: number;
  existingToUpdate: number;
  invalidCount: number;
  unmappedBdmCount: number;
  ambiguousBdmCount: number;
  unmappedBdms: string[];
  ambiguousBdms: Array<{ raw: string; candidates: string[] }>;
  totals: {
    totalValue: number;
    amountWithoutGst: number;
    gstAmount: number;
    receivedAmount: number;
    pendingAmount: number;
  };
  allValidTotals: {
    totalValue: number;
    amountWithoutGst: number;
    gstAmount: number;
    receivedAmount: number;
    pendingAmount: number;
  };
  previewRows: Array<{
    rowNumber: number;
    action: "CREATE" | "UPDATE" | "SKIP" | "INVALID";
    externalRefId: string | null;
    importRefCode: string | null;
    existingDealNumber?: string;
    companyName: string;
    bookingDate: string;
    totalValue: number;
    receivedAmount: number;
    pendingAmount: number;
    bdmName: string | null;
    bdmStatus: string;
    stageLabel: string;
    issues: string[];
    warnings: string[];
  }>;
  analyzedRows: AnalyzedMainDealRow[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function analyzeMainDealsImport(params: {
  rawRows: Record<string, any>[];
  mapping: Record<string, string>;
  duplicateMode?: DuplicateHandlingMode;
}): Promise<MainDealsPreviewResult> {
  const { rawRows, mapping, duplicateMode = "skip" } = params;

  const [empResolver, existingDeals] = await Promise.all([
    loadEmployeeResolver(db),
    db.deal.findMany({
      select: {
        id: true,
        dealNumber: true,
        externalRefId: true,
        importRefCode: true,
      },
    }),
  ]);

  const byExternalRef = new Map<string, { id: string; dealNumber: string | null }>();
  const byImportRef = new Map<string, { id: string; dealNumber: string | null }>();
  for (const d of existingDeals) {
    if (d.externalRefId) byExternalRef.set(d.externalRefId.trim(), d);
    if (d.importRefCode) byImportRef.set(d.importRefCode.trim().toLowerCase(), d);
  }

  const seenExternalInFile = new Set<string>();
  const seenImportRefInFile = new Set<string>();

  const analyzedRows: AnalyzedMainDealRow[] = [];
  const unmappedBdmsSet = new Set<string>();
  const ambiguousBdmMap = new Map<string, string[]>();

  let readyToCreate = 0;
  let existingToSkip = 0;
  let existingToUpdate = 0;
  let invalidCount = 0;
  let unmappedBdmCount = 0;
  let ambiguousBdmCount = 0;

  const totals = {
    totalValue: 0,
    amountWithoutGst: 0,
    gstAmount: 0,
    receivedAmount: 0,
    pendingAmount: 0,
  };
  const allValidTotals = {
    totalValue: 0,
    amountWithoutGst: 0,
    gstAmount: 0,
    receivedAmount: 0,
    pendingAmount: 0,
  };

  for (let i = 0; i < rawRows.length; i++) {
    const rowNumber = i + 2;
    const mapped = extractMappedRow(rawRows[i] || {}, mapping);
    const issues: string[] = [];
    const warnings: string[] = [];

    const externalRefId = cleanText(mapped.externalRefId) || null;
    const importRefCode = cleanText(mapped.importRefCode) || null;

    let companyName = cleanText(mapped.companyName);
    const rawDealName = cleanText(mapped.dealName);
    let clientName = cleanText(mapped.clientName);

    if (!companyName && rawDealName) {
      companyName = rawDealName.replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, "").trim();
    }
    if (!companyName && clientName) {
      companyName = clientName;
    }
    if (!companyName) {
      issues.push("Company Name is required.");
    }
    if (!clientName) {
      clientName = companyName || "Client";
    }

    // Booking date (IST)
    const rawBooking = mapped.bookingDate;
    const hasRawBooking = Boolean(cleanText(rawBooking));
    let parsedBooking = parseIstImportDate(rawBooking);
    let hasExplicitBookingDate = false;
    if (hasRawBooking && !parsedBooking) {
      issues.push(`Invalid Booking Date "${cleanText(rawBooking)}"`);
    } else if (hasRawBooking && parsedBooking) {
      hasExplicitBookingDate = true;
    }
    if (!parsedBooking) {
      parsedBooking = parseIstImportDate(new Date())!;
      if (!hasRawBooking) {
        warnings.push("Booking Date empty; defaulted to today (IST).");
      }
    }

    // R1 Received Date
    let r1ReceivedDate: Date | null = null;
    if (cleanText(mapped.r1ReceivedDate)) {
      const parsedR1 = parseIstImportDate(mapped.r1ReceivedDate);
      if (!parsedR1) {
        issues.push(`Invalid R1 Received Date "${cleanText(mapped.r1ReceivedDate)}"`);
      } else {
        r1ReceivedDate = parsedR1.date;
      }
    }

    const dealName = rawDealName || `${companyName} (${parsedBooking.isoDate})`;

    // Numbers
    const pTotal = parseCurrencyNumber(mapped.totalValue, { allowEmpty: true, defaultValue: 0 });
    const pWithoutGst = parseCurrencyNumber(mapped.amountWithoutGst, {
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

    if (!pTotal.ok) issues.push(`Total Deal Amount: ${pTotal.error}`);
    if (!pWithoutGst.ok) issues.push(`Amount Without GST: ${pWithoutGst.error}`);
    if (!pGst.ok) issues.push(`GST Amount: ${pGst.error}`);
    if (!pReceived.ok) issues.push(`Received Amount: ${pReceived.error}`);
    if (!pPending.ok) issues.push(`Pending Amount: ${pPending.error}`);

    let totalValue = pTotal.ok ? Math.max(0, pTotal.value) : 0;
    let amountWithoutGst = pWithoutGst.ok ? Math.max(0, pWithoutGst.value) : 0;
    let gstAmount = pGst.ok ? Math.max(0, pGst.value) : 0;
    const receivedAmount = pReceived.ok ? Math.max(0, pReceived.value) : 0;
    let pendingAmount = pPending.ok ? Math.max(0, pPending.value) : 0;

    if (totalValue > 0 && pWithoutGst.ok && pWithoutGst.isEmpty && pGst.ok && pGst.isEmpty) {
      amountWithoutGst = round2(totalValue / 1.18);
      gstAmount = round2(totalValue - amountWithoutGst);
    } else if (totalValue === 0 && (amountWithoutGst > 0 || gstAmount > 0)) {
      totalValue = round2(amountWithoutGst + gstAmount);
    }

    if (pPending.ok && pPending.isEmpty && totalValue > 0) {
      pendingAmount = round2(Math.max(0, totalValue - receivedAmount));
    }

    // Employee lookups
    const bdmMatch = empResolver.resolve(mapped.bdmLookup);
    if (bdmMatch.status === "UNMAPPED") {
      unmappedBdmCount++;
      unmappedBdmsSet.add(bdmMatch.rawInput);
      warnings.push(`Unmapped BDM "${bdmMatch.rawInput}" (left unassigned).`);
    } else if (bdmMatch.status === "AMBIGUOUS") {
      ambiguousBdmCount++;
      ambiguousBdmMap.set(bdmMatch.rawInput, bdmMatch.candidates || []);
      warnings.push(
        `Ambiguous BDM "${bdmMatch.rawInput}" matches [${(bdmMatch.candidates || []).join(", ")}]; left unassigned.`
      );
    }

    const partnerMatch = empResolver.resolve(mapped.partnerBdmLookup);
    if (partnerMatch.status === "AMBIGUOUS") {
      warnings.push(`Ambiguous Partner BDM "${partnerMatch.rawInput}"; left unassigned.`);
    }

    // Check intra-file duplicate ref
    if (externalRefId) {
      if (seenExternalInFile.has(externalRefId)) {
        issues.push(`Duplicate External Deal Ref "${externalRefId}" within uploaded file.`);
      } else {
        seenExternalInFile.add(externalRefId);
      }
    }
    if (importRefCode) {
      const lowerRef = importRefCode.toLowerCase();
      if (seenImportRefInFile.has(lowerRef)) {
        issues.push(`Duplicate Import Deal Ref "${importRefCode}" within uploaded file.`);
      } else {
        seenImportRefInFile.add(lowerRef);
      }
    }

    // Match existing Deal in DB
    const existingMatch =
      (externalRefId ? byExternalRef.get(externalRefId) : undefined) ||
      (importRefCode ? byImportRef.get(importRefCode.toLowerCase()) : undefined);

    let action: AnalyzedMainDealRow["action"] = "CREATE";
    if (issues.length > 0) {
      action = "INVALID";
      invalidCount++;
    } else if (existingMatch) {
      if (duplicateMode === "update") {
        action = "UPDATE";
        existingToUpdate++;
      } else {
        action = "SKIP";
        existingToSkip++;
      }
    } else {
      action = "CREATE";
      readyToCreate++;
    }

    const stageMeta = normalizeDealImportStage(mapped.stage);
    const legalStatus = normalizeLegalImportStatus(mapped.legalStatus);
    const clientPhone = normalizeIndianPhone(mapped.clientPhone);
    const alternatePhone = normalizeIndianPhone(mapped.alternatePhone) || null;
    const rawEmail = cleanText(mapped.clientEmail);
    const clientEmail = rawEmail && rawEmail.includes("@") ? rawEmail.toLowerCase() : null;
    const bankRaw = cleanText(mapped.bankEntity).toUpperCase();
    const bankEntity = bankRaw === "BSAPL" ? "BSAPL" : bankRaw === "BSPL" ? "BSPL" : bankRaw || null;

    if (action !== "INVALID") {
      allValidTotals.totalValue = round2(allValidTotals.totalValue + totalValue);
      allValidTotals.amountWithoutGst = round2(allValidTotals.amountWithoutGst + amountWithoutGst);
      allValidTotals.gstAmount = round2(allValidTotals.gstAmount + gstAmount);
      allValidTotals.receivedAmount = round2(allValidTotals.receivedAmount + receivedAmount);
      allValidTotals.pendingAmount = round2(allValidTotals.pendingAmount + pendingAmount);

      if (action === "CREATE" || action === "UPDATE") {
        totals.totalValue = round2(totals.totalValue + totalValue);
        totals.amountWithoutGst = round2(totals.amountWithoutGst + amountWithoutGst);
        totals.gstAmount = round2(totals.gstAmount + gstAmount);
        totals.receivedAmount = round2(totals.receivedAmount + receivedAmount);
        totals.pendingAmount = round2(totals.pendingAmount + pendingAmount);
      }
    }

    analyzedRows.push({
      rowNumber,
      action,
      existingDealId: existingMatch?.id,
      existingDealNumber: existingMatch?.dealNumber || undefined,
      externalRefId,
      importRefCode,
      bookingDate: parsedBooking.date,
      bookingDateIso: parsedBooking.isoDate,
      hasExplicitBookingDate,
      dealName,
      companyName,
      clientName,
      clientEmail,
      clientPhone,
      alternatePhone,
      panNumber: cleanText(mapped.panNumber).toUpperCase() || null,
      gstNumber: cleanText(mapped.gstNumber).toUpperCase() || null,
      state: cleanText(mapped.state) || null,
      city: cleanText(mapped.city) || null,
      address: cleanText(mapped.address) || null,
      companyType: cleanText(mapped.companyType) || null,
      incorporatedDate: cleanText(mapped.incorporatedDate)
        ? parseIstImportDate(mapped.incorporatedDate)?.date || null
        : null,
      bankEntity,
      stage: stageMeta.stage,
      accountsStatus: stageMeta.accountsStatus,
      isQualityPassed: stageMeta.isQualityPassed,
      legalStatus,
      legalSender: cleanText(mapped.legalSender) || null,
      legalReceiver: cleanText(mapped.legalReceiver) || null,
      r1ReceivedDate,
      bdmId: bdmMatch.employeeId,
      bdmName: bdmMatch.employeeName,
      bdmRaw: bdmMatch.rawInput,
      bdmStatus: bdmMatch.status,
      partnerBdmId: partnerMatch.employeeId,
      partnerBdmName: partnerMatch.employeeName,
      totalValue,
      amountWithoutGst,
      gstAmount,
      receivedAmount,
      pendingAmount,
      paymentStatus: cleanText(mapped.paymentStatus) || null,
      notes: cleanText(mapped.notes) || null,
      issues,
      warnings,
    });
  }

  return {
    totalRows: rawRows.length,
    readyToCreate,
    existingToSkip,
    existingToUpdate,
    invalidCount,
    unmappedBdmCount,
    ambiguousBdmCount,
    unmappedBdms: Array.from(unmappedBdmsSet),
    ambiguousBdms: Array.from(ambiguousBdmMap.entries()).map(([raw, candidates]) => ({
      raw,
      candidates,
    })),
    totals,
    allValidTotals,
    previewRows: analyzedRows.map((r) => ({
      rowNumber: r.rowNumber,
      action: r.action,
      externalRefId: r.externalRefId,
      importRefCode: r.importRefCode,
      existingDealNumber: r.existingDealNumber,
      companyName: r.companyName,
      bookingDate: r.bookingDateIso,
      totalValue: r.totalValue,
      receivedAmount: r.receivedAmount,
      pendingAmount: r.pendingAmount,
      bdmName: r.bdmName,
      bdmStatus: r.bdmStatus,
      stageLabel: r.accountsStatus,
      issues: r.issues,
      warnings: r.warnings,
    })),
    analyzedRows,
  };
}
