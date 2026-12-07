import { OperationStage } from "@prisma/client";
import { db } from "@/lib/db";
import {
  cleanText,
  extractMappedRow,
  loadEmployeeResolver,
  loadParentDealResolver,
  normalizeOperationImportStageAndStatus,
  normalizeServiceKey,
  parseIstImportDate,
} from "@/lib/crm/import-helpers";
import { extractEmployeeIdsFromWorkflow } from "@/lib/crm/operations-helpers";
import { DuplicateHandlingMode } from "@/lib/crm/deals-import-engine";

export interface AnalyzedOperationRow {
  rowNumber: number;
  action: "CREATE" | "UPDATE" | "SKIP" | "ORPHAN_BLOCKED" | "INVALID";
  existingOperationId?: string;
  existingOperationNumber?: string;
  matchedDealId: string | null;
  matchedDealNumber: string | null;
  matchedCompanyName: string | null;
  parentBookingDate: Date | null;
  parentLookupRaw: string;
  serviceName: string;
  matchedServiceId: string | null;
  teamType: string;
  stage: OperationStage;
  internalStage: string;
  status: string;
  projectAssignDate: Date | null;
  assignedTlId: string | null;
  assignedTlName: string | null;
  assignedTmId: string | null;
  assignedTmName: string | null;
  caCs1Id: string | null;
  caCs2Id: string | null;
  assignedEmployeeIds: string[];
  applicationId: string | null;
  applicationPassword: string | null;
  incubatorName: string | null;
  workflowData: Record<string, any>;
  issues: string[];
  warnings: string[];
}

export interface OperationsPreviewResult {
  totalRows: number;
  matchedParentDealsCount: number;
  rowsReadyToCreate: number;
  rowsToUpdate: number;
  duplicateCount: number;
  orphanBlockedCount: number;
  invalidCount: number;
  sentToQualityCount: number;
  unmappedStaffCount: number;
  ambiguousStaffCount: number;
  unmappedStaffNames: string[];
  ambiguousStaff: Array<{ raw: string; candidates: string[] }>;
  previewRows: Array<{
    rowNumber: number;
    action: AnalyzedOperationRow["action"];
    parentLookupRaw: string;
    matchedDealNumber: string | null;
    matchedCompanyName: string | null;
    serviceName: string;
    teamType: string;
    stage: OperationStage;
    internalStage: string;
    assignedTlName: string | null;
    assignedTmName: string | null;
    assignedStaffCount: number;
    issues: string[];
    warnings: string[];
  }>;
  analyzedRows: AnalyzedOperationRow[];
}

export async function analyzeOperationsImport(params: {
  rawRows: Record<string, any>[];
  mapping: Record<string, string>;
  duplicateMode?: DuplicateHandlingMode;
  enableCompanyDateFallback?: boolean;
}): Promise<OperationsPreviewResult> {
  const {
    rawRows,
    mapping,
    duplicateMode = "skip",
    enableCompanyDateFallback = false,
  } = params;

  const [empResolver, parentResolver, existingOps, servicesMaster] = await Promise.all([
    loadEmployeeResolver(db),
    loadParentDealResolver(db, { enableCompanyDateFallback }),
    db.internalOperation.findMany({
      select: { id: true, operationNumber: true, dealId: true, serviceName: true },
    }),
    db.service.findMany({
      select: { id: true, name: true },
    }),
  ]);

  const serviceByNormName = new Map<string, string>();
  for (const s of servicesMaster) {
    serviceByNormName.set(normalizeServiceKey(s.name), s.id);
  }

  const existingByComposite = new Map<string, { id: string; operationNumber: string }>();
  for (const op of existingOps) {
    const k = `${op.dealId}|${normalizeServiceKey(op.serviceName)}`;
    if (!existingByComposite.has(k)) {
      existingByComposite.set(k, { id: op.id, operationNumber: op.operationNumber });
    }
  }

  const seenCompositeInFile = new Set<string>();
  const matchedDealIdsSet = new Set<string>();
  const unmappedStaffSet = new Set<string>();
  const ambiguousStaffMap = new Map<string, string[]>();

  let rowsReadyToCreate = 0;
  let rowsToUpdate = 0;
  let duplicateCount = 0;
  let orphanBlockedCount = 0;
  let invalidCount = 0;
  let sentToQualityCount = 0;
  let unmappedStaffCount = 0;
  let ambiguousStaffCount = 0;

  const trackStaffMatch = (
    label: string,
    match: ReturnType<typeof empResolver.resolve>,
    warnings: string[]
  ) => {
    if (match.status === "UNMAPPED") {
      unmappedStaffCount++;
      unmappedStaffSet.add(match.rawInput);
      warnings.push(`Unmapped ${label} "${match.rawInput}"`);
    } else if (match.status === "AMBIGUOUS") {
      ambiguousStaffCount++;
      ambiguousStaffMap.set(match.rawInput, match.candidates || []);
      warnings.push(
        `Ambiguous ${label} "${match.rawInput}" (${(match.candidates || []).join(", ")}); left unassigned.`
      );
    }
  };

  const analyzedRows: AnalyzedOperationRow[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const rowNumber = i + 2;
    const mapped = extractMappedRow(rawRows[i] || {}, mapping);
    const issues: string[] = [];
    const warnings: string[] = [];

    const serviceName = cleanText(mapped.serviceName);
    if (!serviceName) {
      issues.push("Service Name is required.");
    }

    const parsedBooking = parseIstImportDate(mapped.bookingDate);
    const parentLookupPrimary = cleanText(mapped.parentDealLookup);
    const parentImportRef = cleanText(mapped.importRefCode);
    const companyName = cleanText(mapped.companyName);

    const parentMatch = parentResolver.resolve({
      externalRefId: parentLookupPrimary,
      importRefCode: parentImportRef || parentLookupPrimary,
      dealNumber: parentLookupPrimary,
      dealId: parentLookupPrimary,
      companyName,
      bookingDateIso: parsedBooking?.isoDate,
    });

    const parentLookupRaw = parentLookupPrimary || parentImportRef || companyName || "—";
    if (!parentMatch.matched || !parentMatch.deal) {
      issues.push(
        parentMatch.matchType === "ambiguous"
          ? `Ambiguous Company + Booking Date match for "${companyName}"`
          : `Parent Deal Not Found — Blocked (${parentLookupRaw})`
      );
    }

    const parentBookingDate = parentMatch.deal?.bookingDate
      ? parseIstImportDate(parentMatch.deal.bookingDate)?.date ?? parentMatch.deal.bookingDate
      : null;

    let projectAssignDate: Date | null = null;
    if (cleanText(mapped.projectAssignDate)) {
      const parsedAssign = parseIstImportDate(mapped.projectAssignDate);
      if (!parsedAssign) {
        issues.push(`Invalid Project Assign Date "${cleanText(mapped.projectAssignDate)}"`);
      } else {
        projectAssignDate = parsedAssign.date;
      }
    } else if (parentBookingDate) {
      projectAssignDate = parentBookingDate;
    }

    // Staff resolution
    const tlMatch = empResolver.resolve(mapped.tlLookup, mapped.tlNameFallback);
    const tmMatch = empResolver.resolve(mapped.tmLookup, mapped.tmNameFallback);
    const ca1Match = empResolver.resolve(mapped.caCs1Lookup);
    const ca2Match = empResolver.resolve(mapped.caCs2Lookup);
    const docEmpMatch = empResolver.resolve(mapped.docCollectionName);
    const dprEmpMatch = empResolver.resolve(mapped.dprCreator);
    const finEmpMatch = empResolver.resolve(mapped.financeCreator);
    const appEmpMatch = empResolver.resolve(mapped.applicationSubmitter);
    const multiStaff = empResolver.resolveMulti(mapped.allAssignedStaff);

    trackStaffMatch("TL", tlMatch, warnings);
    trackStaffMatch("TM", tmMatch, warnings);
    if (ca1Match.status !== "EMPTY") trackStaffMatch("CA/CS 1", ca1Match, warnings);
    if (ca2Match.status !== "EMPTY") trackStaffMatch("CA/CS 2", ca2Match, warnings);
    if (docEmpMatch.status !== "EMPTY") trackStaffMatch("Doc Collection", docEmpMatch, warnings);
    if (dprEmpMatch.status !== "EMPTY") trackStaffMatch("DPR Creator", dprEmpMatch, warnings);
    if (finEmpMatch.status !== "EMPTY") trackStaffMatch("Finance Creator", finEmpMatch, warnings);
    if (appEmpMatch.status !== "EMPTY") trackStaffMatch("Application Submitter", appEmpMatch, warnings);

    const parsedDocDate = parseIstImportDate(mapped.docCollectionDate);
    const parsedDprDate = parseIstImportDate(mapped.dprDate);
    const parsedFinDate = parseIstImportDate(mapped.financeDate);
    const parsedAppDate = parseIstImportDate(mapped.applicationDate);

    const applicationId = cleanText(mapped.applicationId) || null;
    const applicationPassword = cleanText(mapped.applicationPassword) || null;
    const registrationNumber = cleanText(mapped.registrationNumber) || null;
    const incubatorName = cleanText(mapped.incubatorName) || null;

    const workflowData: Record<string, any> = {
      companyType: cleanText(mapped.companyType) || "PVT LTD",
      ...(registrationNumber ? { registrationNumber } : {}),
    };

    const buildStepObj = (
      empMatch: ReturnType<typeof empResolver.resolve>,
      dateParsed: { isoDate: string } | null,
      rawStatus: unknown
    ) => {
      const status = cleanText(rawStatus);
      if (!empMatch.employeeId && !dateParsed && !status) return undefined;
      return {
        employeeId: empMatch.employeeId || "",
        assigneeId: empMatch.employeeId || "",
        date: dateParsed?.isoDate || "",
        status: status || "Pending",
      };
    };

    const docStep = buildStepObj(docEmpMatch, parsedDocDate, mapped.docCollectionStatus);
    if (docStep) workflowData.docCollection = docStep;

    const dprStep = buildStepObj(dprEmpMatch, parsedDprDate, mapped.dprStatus);
    if (dprStep) workflowData.dprPitchDeck = dprStep;

    const finStep = buildStepObj(finEmpMatch, parsedFinDate, mapped.financeStatus);
    if (finStep) workflowData.finance = finStep;

    const appStep = buildStepObj(appEmpMatch, parsedAppDate, mapped.applicationStatus);
    if (appStep || applicationId) {
      workflowData.applicationSubmission = {
        ...(appStep || { employeeId: "", assigneeId: "", date: "", status: "Pending" }),
        ...(applicationId ? { portalId: applicationId } : {}),
      };
    }

    const assignedEmployeeIds = extractEmployeeIdsFromWorkflow(workflowData, [
      tlMatch.employeeId,
      tmMatch.employeeId,
      ca1Match.employeeId,
      ca2Match.employeeId,
      ...multiStaff.matchedIds,
    ]);

    const stageMeta = normalizeOperationImportStageAndStatus({
      rawInternalStage: mapped.internalStage,
      rawSentToQuality: mapped.sentToQuality,
      teamType: mapped.teamType,
    });

    // Deduplicate by (dealId + normalized serviceName)
    let matchedExisting: { id: string; operationNumber: string } | undefined;
    let isIntraFileDup = false;
    if (parentMatch.matched && parentMatch.deal && serviceName) {
      const compKey = `${parentMatch.deal.id}|${normalizeServiceKey(serviceName)}`;
      if (seenCompositeInFile.has(compKey)) {
        isIntraFileDup = true;
      } else {
        seenCompositeInFile.add(compKey);
      }
      matchedExisting = existingByComposite.get(compKey);
    }

    let action: AnalyzedOperationRow["action"] = "CREATE";
    if (!parentMatch.matched || !parentMatch.deal) {
      action = "ORPHAN_BLOCKED";
      orphanBlockedCount++;
    } else if (issues.length > 0) {
      action = "INVALID";
      invalidCount++;
    } else if (isIntraFileDup || matchedExisting) {
      duplicateCount++;
      matchedDealIdsSet.add(parentMatch.deal.id);
      if (matchedExisting && duplicateMode === "update" && !isIntraFileDup) {
        action = "UPDATE";
        rowsToUpdate++;
        if (stageMeta.stage === OperationStage.QUALITY) sentToQualityCount++;
      } else {
        action = "SKIP";
      }
    } else {
      matchedDealIdsSet.add(parentMatch.deal.id);
      action = "CREATE";
      rowsReadyToCreate++;
      if (stageMeta.stage === OperationStage.QUALITY) sentToQualityCount++;
    }

    analyzedRows.push({
      rowNumber,
      action,
      existingOperationId: matchedExisting?.id,
      existingOperationNumber: matchedExisting?.operationNumber,
      matchedDealId: parentMatch.deal?.id || null,
      matchedDealNumber: parentMatch.deal?.dealNumber || null,
      matchedCompanyName: parentMatch.deal?.companyName || null,
      parentBookingDate,
      parentLookupRaw,
      serviceName,
      matchedServiceId: serviceByNormName.get(normalizeServiceKey(serviceName)) || null,
      teamType: stageMeta.teamType,
      stage: stageMeta.stage,
      internalStage: stageMeta.internalStage,
      status: stageMeta.status,
      projectAssignDate,
      assignedTlId: tlMatch.employeeId,
      assignedTlName: tlMatch.employeeName,
      assignedTmId: tmMatch.employeeId,
      assignedTmName: tmMatch.employeeName,
      caCs1Id: ca1Match.employeeId,
      caCs2Id: ca2Match.employeeId,
      assignedEmployeeIds,
      applicationId,
      applicationPassword,
      incubatorName,
      workflowData,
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
    sentToQualityCount,
    unmappedStaffCount,
    ambiguousStaffCount,
    unmappedStaffNames: Array.from(unmappedStaffSet),
    ambiguousStaff: Array.from(ambiguousStaffMap.entries()).map(([raw, candidates]) => ({
      raw,
      candidates,
    })),
    previewRows: analyzedRows.map((r) => ({
      rowNumber: r.rowNumber,
      action: r.action,
      parentLookupRaw: r.parentLookupRaw,
      matchedDealNumber: r.matchedDealNumber,
      matchedCompanyName: r.matchedCompanyName,
      serviceName: r.serviceName,
      teamType: r.teamType,
      stage: r.stage,
      internalStage: r.internalStage,
      assignedTlName: r.assignedTlName,
      assignedTmName: r.assignedTmName,
      assignedStaffCount: r.assignedEmployeeIds.length,
      issues: r.issues,
      warnings: r.warnings,
    })),
    analyzedRows,
  };
}
