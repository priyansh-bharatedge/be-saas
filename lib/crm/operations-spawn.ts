import { OperationStage, Prisma } from "@prisma/client";
import {
  DbOrTx,
  generateNextOperationNumber,
  getCurrentIstYear,
} from "@/lib/crm/deal-number";

export type CanonicalTeamType =
  | "Incorporation"
  | "Compliance"
  | "Funding"
  | "Certification"
  | "Digital Marketing";

export function toIstMiddayDate(date: Date = new Date()): Date {
  const istIso = new Date(date.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
  return new Date(`${istIso}T12:00:00+05:30`);
}

export function resolveOperationTeamType(
  subformTeamType?: string | null,
  masterTeamType?: string | null,
  serviceName?: string | null
): CanonicalTeamType {
  const mapExplicit = (raw?: string | null): CanonicalTeamType | null => {
    const val = (raw || "").trim().toLowerCase();
    if (!val) return null;
    if (val.includes("digital") || val.includes("market")) return "Digital Marketing";
    if (val.includes("incorp")) return "Incorporation";
    if (val.includes("complian")) return "Compliance";
    if (val.includes("cert")) return "Certification";
    if (val.includes("fund")) return "Funding";
    return null;
  };

  const fromSubform = mapExplicit(subformTeamType);
  if (fromSubform) return fromSubform;

  const fromMaster = mapExplicit(masterTeamType);
  if (fromMaster) return fromMaster;

  const svc = (serviceName || "").trim().toLowerCase();
  if (
    svc.includes("digital") ||
    svc.includes("marketing") ||
    svc.includes("seo") ||
    svc.includes("website") ||
    svc.includes("social media")
  ) {
    return "Digital Marketing";
  }
  if (
    svc.includes("incorp") ||
    svc.includes("pvt") ||
    svc.includes("private limited") ||
    svc.includes("llp") ||
    svc.includes("section 8") ||
    svc.includes("opc")
  ) {
    return "Incorporation";
  }
  if (
    svc.includes("complian") ||
    svc.includes("itr") ||
    svc.includes("audit") ||
    svc.includes("accounting") ||
    svc.includes("gst") ||
    svc.includes("roc") ||
    svc.includes("aoc") ||
    svc.includes("mgt")
  ) {
    return "Compliance";
  }
  if (
    svc.includes("certif") ||
    svc.includes("msme") ||
    svc.includes("udyam") ||
    svc.includes("iso") ||
    svc.includes("startup india") ||
    svc.includes("trademark") ||
    svc.includes("fssai") ||
    svc.includes("iec") ||
    svc.includes("dsc")
  ) {
    return "Certification";
  }

  return "Funding";
}

export function buildDefaultOperationWorkflowData(
  teamType: CanonicalTeamType,
  dealServiceId: string,
  companyType = "PVT LTD"
): Record<string, any> {
  const wf: Record<string, any> = {
    companyType,
    afterAllocation: "No",
    dealServiceId,
  };

  if (teamType === "Incorporation") {
    wf.docCollection = { status: "Pending" };
    wf.nameApplication = { status: "In-process", resubmissions: [] };
    wf.dscCreation = { status: "Pending" };
    wf.finalFiling = { status: "Pending", resubmissions: [] };
  } else if (teamType === "Compliance") {
    wf.docCollection = { status: "Pending" };
    wf.directorItr = { status: "Pending", fileRequired: "Yes", docCollection: "No" };
    wf.accounting = { status: "Pending", docCollection: "Pending" };
    wf.audit = { status: "Pending", docCollection: "Pending" };
    wf.companyItr = { status: "Pending", document: "Yes" };
  } else if (teamType === "Funding") {
    wf.dprPitchDeck = { status: "In-process" };
    wf.finance = { status: "Pending" };
    wf.applicationSubmission = { status: "Pending" };
  } else if (teamType === "Certification") {
    wf.docCollectionDsc = { status: "Pending" };
    wf.finalApplication = { status: "Pending" };
  } else {
    wf.serviceScope = { status: "In-process", serviceTrack: "Website" };
    wf.executionTracker = { status: "Pending" };
    wf.socialMediaCalendar = [];
  }

  return wf;
}

export interface SpawnDealOperationsResult {
  spawnedCount: number;
  createdOperations: Array<{
    id: string;
    operationNumber: string;
    serviceName: string;
    teamType: CanonicalTeamType;
  }>;
}

/**
 * Idempotently creates missing child InternalOperation records for all DealService
 * subform lines on a Deal inside an active Prisma transaction.
 */
export async function spawnMissingOperationsForDealTx(
  tx: DbOrTx,
  params: {
    dealId: string;
    projectAssignDate?: Date;
    companyType?: string;
    operationStage?: OperationStage;
  }
): Promise<SpawnDealOperationsResult> {
  const {
    dealId,
    projectAssignDate = toIstMiddayDate(new Date()),
    companyType = "PVT LTD",
    operationStage = OperationStage.OPERATION,
  } = params;

  const [dealServices, existingOps, masterServices] = await Promise.all([
    tx.dealService.findMany({
      where: { dealId },
      orderBy: { createdAt: "asc" },
    }),
    tx.internalOperation.findMany({
      where: { dealId },
      select: { id: true, dealServiceId: true, serviceName: true, teamType: true },
    }),
    tx.service.findMany({
      select: { id: true, name: true },
    }),
  ]);

  const masterById = new Map(masterServices.map((m) => [m.id, m]));
  const masterByName = new Map(
    masterServices.map((m) => [m.name.trim().toUpperCase(), m])
  );

  const existingByDealServiceId = new Map(
    existingOps.filter((o) => o.dealServiceId).map((o) => [o.dealServiceId!, o])
  );
  const existingByName = new Set(
    existingOps.map((o) => o.serviceName.trim().toUpperCase())
  );

  const istYear = getCurrentIstYear();
  const baseOpNumber = await generateNextOperationNumber(tx, istYear, 0);
  const prefix = `OP-${istYear}-`;
  let nextSeq = Number.parseInt(baseOpNumber.slice(prefix.length), 10) || 1;

  const createdOperations: SpawnDealOperationsResult["createdOperations"] = [];

  for (const s of dealServices) {
    const normName = s.serviceName.trim().toUpperCase();
    const matchedMaster =
      (s.serviceId ? masterById.get(s.serviceId) : undefined) ||
      masterByName.get(normName);

    const resolvedTeam = resolveOperationTeamType(
      s.teamType,
      null,
      s.serviceName
    );

    const existingById = existingByDealServiceId.get(s.id);
    if (existingById || existingByName.has(normName)) {
      if (existingById && existingById.teamType !== resolvedTeam) {
        await tx.internalOperation.update({
          where: { id: existingById.id },
          data: { teamType: resolvedTeam },
        });
      }
      continue;
    }

    const operationNumber = `${prefix}${String(nextSeq++).padStart(4, "0")}`;
    const workflowData = buildDefaultOperationWorkflowData(
      resolvedTeam,
      s.id,
      companyType
    );

    const created = await tx.internalOperation.create({
      data: {
        operationNumber,
        dealId,
        dealServiceId: s.id,
        serviceId: matchedMaster?.id || s.serviceId || null,
        serviceName: s.serviceName.trim(),
        teamType: resolvedTeam,
        stage: operationStage,
        internalStage: "Doc Collection",
        status: "In-process",
        projectAssignDate,
        assignedEmployeeIds: [],
        workflowData: workflowData as Prisma.InputJsonValue,
      },
      select: {
        id: true,
        operationNumber: true,
        serviceName: true,
      },
    });

    existingByName.add(normName);
    createdOperations.push({
      id: created.id,
      operationNumber: created.operationNumber,
      serviceName: created.serviceName,
      teamType: resolvedTeam,
    });
  }

  return {
    spawnedCount: createdOperations.length,
    createdOperations,
  };
}
