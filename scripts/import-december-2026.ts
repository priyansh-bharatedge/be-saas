import "dotenv/config";
import path from "path";
import * as XLSX from "xlsx";
import {
  DealStage,
  LegalStatus,
  OperationStage,
  Prisma,
  PrismaClient,
} from "@prisma/client";

const db = new PrismaClient();

const XLSX_PATH = path.resolve(process.cwd(), "migration-data/Deals_2026_12_09 (1).xlsx");
const CSV_PATH = path.resolve(
  process.cwd(),
  "migration-data/Deals_Choose_services_2026_12_09 (1).csv"
);

type TeamTypeNormalized =
  | "Funding"
  | "Incorporation"
  | "Compliance"
  | "Certification"
  | "Digital Marketing";

interface DbEmployeeEntry {
  id: string;
  fullName: string;
  firstName: string;
  lastName: string;
  workEmail: string;
}

interface ParentDealRow {
  recordId: string;
  dealName: string;
  dealNumber: string | null;
  stageRaw: string;
  companyName: string;
  clientName: string;
  clientPhone: string;
  alternatePhone: string | null;
  clientEmail: string | null;
  bookingDateRaw: string;
  bookingDate: Date;
  bookingDateIso: string;
  panNumber: string | null;
  gstNumber: string | null;
  state: string | null;
  bankEntity: string | null;
  legalReceiverName: string | null;
  dataCheckerName: string | null;
  legalSenderName: string | null;
  bdmRaw: string;
}

interface ServiceSubformRow {
  parentRecordId: string;
  parentDealLabel: string;
  parentDealNumber: string | null;
  scheme: string;
  agreementAmount: number;
  withoutGst: number;
  gstAmount: number;
  pendingAmount: number;
  receivedAmount: number;
  teamType: TeamTypeNormalized;
  parentStageRaw: string;
  operationStageRaw: string;
  tlRaw: string;
  tmRaw: string;
  dprCreator: string;
  dprDate: string;
  dprStatus: string;
  financeCreator: string;
  financeDate: string;
  financeStatus: string;
  applicationSubmitter: string;
  applicationDate: string;
  applicationStatus: string;
}

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val).trim();
}

function normKey(val: unknown): string {
  return cleanStr(val).toLowerCase().replace(/\s+/g, " ");
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseNum(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return round2(val);
  const s = cleanStr(val).replace(/[₹,\s]/g, "");
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? round2(n) : 0;
}

function normalizePhone(raw: unknown): string {
  const digits = cleanStr(raw).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

function parseIstDate(raw: unknown): { date: Date; isoDate: string } {
  const s = cleanStr(raw);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { date: new Date(`${s}T12:00:00+05:30`), isoDate: s };
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    const iso = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    return { date: new Date(`${iso}T12:00:00+05:30`), isoDate: iso };
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const utcDays = Math.floor(raw - 25569);
    const dt = new Date(utcDays * 86400 * 1000);
    const iso = dt.toISOString().slice(0, 10);
    return { date: new Date(`${iso}T12:00:00+05:30`), isoDate: iso };
  }
  const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { date: new Date(`${nowIst}T12:00:00+05:30`), isoDate: nowIst };
}

function extractDealNumber(dealName: string): string | null {
  const match = dealName.match(/\((DL-\d+)\)/i) || dealName.match(/\b(DL-\d+)\b/i);
  return match ? match[1].toUpperCase() : null;
}

function normalizeTeamType(raw: string, scheme?: string): TeamTypeNormalized {
  const s = normKey(raw);
  if (s.includes("incorporation")) return "Incorporation";
  if (s.includes("compliance")) return "Compliance";
  if (s.includes("certification") || s.includes("certificate")) return "Certification";
  if (s.includes("digital")) return "Digital Marketing";
  if (s.includes("funding")) return "Funding";

  const sc = normKey(scheme);
  if (sc.includes("msme") || sc.includes("iso") || sc.includes("startup india") || sc.includes("udyam")) {
    return "Certification";
  }
  if (sc.includes("pvt") || sc.includes("llp") || sc.includes("incorporation")) {
    return "Incorporation";
  }
  return "Funding";
}

function mapDealStage(stageRaw: string): {
  prismaStage: DealStage;
  accountsStatus: string;
  isQualityPassed: boolean;
  legalStatus: LegalStatus;
} {
  const s = normKey(stageRaw);
  if (s.includes("quality")) {
    return {
      prismaStage: DealStage.CLOSED_WON,
      accountsStatus: "QUALITY",
      isQualityPassed: true,
      legalStatus: LegalStatus.RECEIVED,
    };
  }
  if (s.includes("operation")) {
    return {
      prismaStage: DealStage.CLOSED_WON,
      accountsStatus: "SENT_TO_OPERATION",
      isQualityPassed: false,
      legalStatus: LegalStatus.RECEIVED,
    };
  }
  if (s.includes("legal")) {
    return {
      prismaStage: DealStage.CLOSED_WON,
      accountsStatus: "SENT_TO_LEGAL",
      isQualityPassed: false,
      legalStatus: LegalStatus.SENT,
    };
  }
  return {
    prismaStage: DealStage.NEGOTIATION,
    accountsStatus: "ACCOUNTS_VERIFIED",
    isQualityPassed: false,
    legalStatus: LegalStatus.PENDING,
  };
}

function mapOperationStage(
  rawOpStage: string,
  parentDealStageRaw: string
): { stage: OperationStage; internalStage: string; status: string } {
  const isQuality = normKey(parentDealStageRaw).includes("quality");
  const s = normKey(rawOpStage);

  let internalStage = "Document pending from client";
  let status = "In-process";

  if (s.includes("stage 7") || s.includes("application submitted")) {
    internalStage = "Application submitted";
    status = "Filed";
  } else if (s.includes("stage 6") || s.includes("payment pending")) {
    internalStage = "Payment pending from client";
  } else if (s.includes("stage 5") || s.includes("approved")) {
    internalStage = "Draft approved from client";
  } else if (s.includes("stage 1") || s.includes("documents pending")) {
    internalStage = "Document pending from client";
  } else if (rawOpStage.trim()) {
    internalStage = rawOpStage.trim();
  }

  return {
    stage: isQuality ? OperationStage.QUALITY : OperationStage.OPERATION,
    internalStage,
    status: isQuality ? "Approved" : status,
  };
}

class EmployeeResolver {
  private byFull = new Map<string, DbEmployeeEntry[]>();
  private byFirst = new Map<string, DbEmployeeEntry[]>();
  private byLast = new Map<string, DbEmployeeEntry[]>();
  public unmatched = new Set<string>();
  public ambiguous = new Map<string, string[]>();

  constructor(employees: DbEmployeeEntry[]) {
    for (const e of employees) {
      const full = normKey(e.fullName);
      const first = normKey(e.firstName);
      const last = normKey(e.lastName);
      if (full) this.byFull.set(full, [...(this.byFull.get(full) || []), e]);
      if (first) this.byFirst.set(first, [...(this.byFirst.get(first) || []), e]);
      if (last) this.byLast.set(last, [...(this.byLast.get(last) || []), e]);
    }
  }

  resolve(rawName?: string | null): DbEmployeeEntry | null {
    const raw = cleanStr(rawName);
    if (!raw) return null;
    const key = normKey(raw);

    const exact = this.byFull.get(key);
    if (exact?.length === 1) return exact[0];
    if (exact && exact.length > 1) {
      this.ambiguous.set(raw, exact.map((e) => e.fullName));
      return exact[0];
    }

    const first = this.byFirst.get(key);
    if (first?.length === 1) return first[0];
    if (first && first.length > 1) {
      this.ambiguous.set(raw, first.map((e) => e.fullName));
      return first[0];
    }

    const last = this.byLast.get(key);
    if (last?.length === 1) return last[0];
    if (last && last.length > 1) {
      this.ambiguous.set(raw, last.map((e) => e.fullName));
      return last[0];
    }

    this.unmatched.add(raw);
    return null;
  }
}

function buildWorkflowData(
  sub: ServiceSubformRow,
  resolver: EmployeeResolver,
  tlId: string | null,
  tmId: string | null
): { workflowData: Record<string, any>; stageEmployeeIds: string[] } {
  const ids = new Set<string>();
  const resolveId = (name?: string | null) => {
    const emp = resolver.resolve(name);
    if (emp) {
      ids.add(emp.id);
      return emp.id;
    }
    return "";
  };

  const dprId = resolveId(sub.dprCreator);
  const finId = resolveId(sub.financeCreator);
  const appId = resolveId(sub.applicationSubmitter);
  const docId = tmId || tlId || "";

  const wf: Record<string, any> = {
    companyType: "PVT LTD",
    zohoOperationStage: sub.operationStageRaw || "",
  };

  if (sub.teamType === "Funding") {
    wf.docCollection = { employeeId: docId, date: "", status: "Pending" };
    wf.dprPitchDeck = {
      employeeId: dprId,
      date: sub.dprDate,
      status: sub.dprStatus || "Pending",
    };
    wf.finance = {
      employeeId: finId,
      date: sub.financeDate,
      status: sub.financeStatus || "Pending",
    };
    wf.applicationSubmission = {
      employeeId: appId,
      date: sub.applicationDate,
      status: sub.applicationStatus || "Pending",
    };
  } else if (sub.teamType === "Certification") {
    wf.docCollectionDsc = { employeeId: docId, date: "", status: "Pending" };
    wf.finalApplication = {
      employeeId: appId,
      date: sub.applicationDate,
      status: sub.applicationStatus || "Pending",
    };
  } else if (sub.teamType === "Incorporation") {
    wf.docCollection = { employeeId: docId, date: "", status: "Pending" };
    wf.dscCreation = {
      employeeId: dprId || docId,
      date: sub.dprDate,
      status: sub.dprStatus || "Pending",
    };
    wf.finalFiling = {
      employeeId: appId,
      date: sub.applicationDate,
      status: sub.applicationStatus || "Pending",
      resubmissions: [],
    };
    wf.boardResolution = {
      employeeId: finId,
      date: sub.financeDate,
      status: sub.financeStatus || "Pending",
    };
  } else if (sub.teamType === "Compliance") {
    wf.docCollection = { employeeId: docId, date: "", status: "Pending" };
    wf.accounting = {
      employeeId: dprId,
      date: sub.dprDate,
      status: sub.dprStatus || "Pending",
    };
    wf.audit = {
      employeeId: finId,
      date: sub.financeDate,
      status: sub.financeStatus || "Pending",
    };
    wf.companyItr = {
      employeeId: appId,
      date: sub.applicationDate,
      status: sub.applicationStatus || "Pending",
    };
  } else {
    wf.serviceScope = {
      employeeId: docId,
      date: "",
      status: "Pending",
      serviceTrack: "Website",
    };
    wf.executionTracker = {
      employeeId: appId,
      date: sub.applicationDate,
      status: sub.applicationStatus || "Pending",
    };
  }

  return { workflowData: wf, stageEmployeeIds: Array.from(ids) };
}

function loadMigrationInputs(): {
  parentDeals: ParentDealRow[];
  subformRows: ServiceSubformRow[];
} {
  const wbDeals = XLSX.readFile(XLSX_PATH);
  const rawDeals = XLSX.utils.sheet_to_json<Record<string, any>>(wbDeals.Sheets["Sheet0"], {
    defval: "",
  });

  const parentDeals: ParentDealRow[] = rawDeals.map((r) => {
    const dealName = cleanStr(r["Deal Name"]);
    const companyName = cleanStr(r["Company name"]) || dealName;
    const clientName = cleanStr(r["Client Name"]) || companyName;
    const parsedBooking = parseIstDate(r["Booking date"]);
    const rawEmail = cleanStr(r["Client Email address"]);
    const bankRaw = cleanStr(r["Bank details"]).toUpperCase();

    return {
      recordId: cleanStr(r["Record Id"]),
      dealName,
      dealNumber: extractDealNumber(dealName),
      stageRaw: cleanStr(r["Stage"]),
      companyName,
      clientName,
      clientPhone: normalizePhone(r["Client contact detail"]),
      alternatePhone: normalizePhone(r["Client's alternate contact detail"]) || null,
      clientEmail: rawEmail && rawEmail.includes("@") ? rawEmail.toLowerCase() : null,
      bookingDateRaw: cleanStr(r["Booking date"]),
      bookingDate: parsedBooking.date,
      bookingDateIso: parsedBooking.isoDate,
      panNumber: cleanStr(r["Pan number"]).toUpperCase() || null,
      gstNumber: cleanStr(r["GST number"]).toUpperCase() || null,
      state: cleanStr(r["State"]) || null,
      bankEntity: bankRaw === "BSAPL" ? "BSAPL" : bankRaw === "BSPL" ? "BSPL" : bankRaw || null,
      legalReceiverName: cleanStr(r["Legal documents receiver name"]) || null,
      dataCheckerName: cleanStr(r["Data checker name"]) || null,
      legalSenderName: cleanStr(r["Legal documents sender name"]) || null,
      bdmRaw: cleanStr(r["Employee"]),
    };
  });

  const wbCsv = XLSX.readFile(CSV_PATH);
  const rawServices = XLSX.utils.sheet_to_json<Record<string, any>>(
    wbCsv.Sheets[wbCsv.SheetNames[0]],
    { defval: "" }
  );

  const subformRows: ServiceSubformRow[] = rawServices
    .filter(
      (r) =>
        Boolean(cleanStr(r["Parent ID.id"])) ||
        Boolean(cleanStr(r["Parent ID"])) ||
        Boolean(cleanStr(r["Scheme"]))
    )
    .map((r) => {
    const parentDealLabel = cleanStr(r["Parent ID"]);
    const scheme = cleanStr(r["Scheme"]) || "Service";
    return {
      parentRecordId: cleanStr(r["Parent ID.id"]),
      parentDealLabel,
      parentDealNumber: extractDealNumber(parentDealLabel),
      scheme,
      agreementAmount: parseNum(r["Agreement amount"]),
      withoutGst: parseNum(r["Without GST"]),
      gstAmount: parseNum(r["GST amount"]),
      pendingAmount: parseNum(r["Pending amount"]),
      receivedAmount: parseNum(r["Received amount"]),
      teamType: normalizeTeamType(cleanStr(r["Internal team type(Parent Id)"]), scheme),
      parentStageRaw: cleanStr(r["Stage(Parent ID)"]),
      operationStageRaw: cleanStr(r["Operation stages(Parent Id)"]),
      tlRaw: cleanStr(r["Operation team leader(Parent Id)"]),
      tmRaw: cleanStr(r["Operation team member(Parent Id)"]),
      dprCreator: cleanStr(r["DPR creators(Parent Id)"]),
      dprDate: cleanStr(r["DPR date(Parent Id)"]),
      dprStatus: cleanStr(r["DPR status(Parent Id)"]),
      financeCreator: cleanStr(r["Finance creators(Parent Id)"]),
      financeDate: cleanStr(r["Finance date(Parent Id)"]),
      financeStatus: cleanStr(r["Finance status(Parent Id)"]),
      applicationSubmitter: cleanStr(r["Application submitters(Parent Id)"]),
      applicationDate: cleanStr(r["Application date(Parent Id)"]),
      applicationStatus: cleanStr(r["Application status(Parent Id)"]),
    };
  });

  return { parentDeals, subformRows };
}

async function main() {
  const isDryRun = process.argv.includes("--dry-run");
  console.log(`\n=== December 2026 3-Tier CRM Import (${isDryRun ? "DRY RUN" : "LIVE EXECUTE"}) ===\n`);

  const { parentDeals, subformRows } = loadMigrationInputs();

  const [rawDbEmployees, existingCompanies, existingClients, existingDeals, existingServices, existingOps] =
    await Promise.all([
      db.employee.findMany({
        select: { id: true, firstName: true, lastName: true, workEmail: true },
      }),
      db.company.findMany({
        select: { id: true, name: true, panNumber: true, gstNumber: true, state: true },
      }),
      db.client.findMany({
        select: {
          id: true,
          clientNumber: true,
          name: true,
          phone: true,
          email: true,
          companyId: true,
        },
      }),
      db.deal.findMany({
        select: { id: true, dealNumber: true, externalRefId: true },
      }),
      db.service.findMany({
        select: { id: true, name: true },
      }),
      db.internalOperation.findMany({
        select: { id: true, operationNumber: true, dealId: true, dealServiceId: true },
      }),
    ]);

  const dbEmployees: DbEmployeeEntry[] = rawDbEmployees.map((e) => ({
    id: e.id,
    firstName: e.firstName,
    lastName: e.lastName,
    workEmail: e.workEmail,
    fullName: `${e.firstName} ${e.lastName}`.trim(),
  }));

  const resolver = new EmployeeResolver(dbEmployees);
  const superAdmin = await db.employee.findFirst({
    where: { systemRole: "SUPER_ADMIN" },
    select: { id: true },
  });
  const fallbackActorId = superAdmin?.id || dbEmployees[0]?.id || null;

  // Match CSV subform rows to parent deals
  const parentByRecordId = new Map(parentDeals.map((d) => [d.recordId, d]));
  const parentByDealNumber = new Map(
    parentDeals.filter((d) => d.dealNumber).map((d) => [d.dealNumber!, d])
  );

  const subformsByRecordId = new Map<string, ServiceSubformRow[]>();
  const orphanSubforms: ServiceSubformRow[] = [];

  for (const sub of subformRows) {
    const matched =
      parentByRecordId.get(sub.parentRecordId) ||
      (sub.parentDealNumber ? parentByDealNumber.get(sub.parentDealNumber) : undefined);
    if (!matched) {
      orphanSubforms.push(sub);
      continue;
    }
    const list = subformsByRecordId.get(matched.recordId) || [];
    list.push(sub);
    subformsByRecordId.set(matched.recordId, list);
  }

  // Resolve all employees for dry-run reporting
  for (const d of parentDeals) resolver.resolve(d.bdmRaw);
  for (const s of subformRows) {
    resolver.resolve(s.tlRaw);
    resolver.resolve(s.tmRaw);
    resolver.resolve(s.dprCreator);
    resolver.resolve(s.financeCreator);
    resolver.resolve(s.applicationSubmitter);
  }

  // Dry-run company/client/deal simulation stats
  const companyByPan = new Map(
    existingCompanies.filter((c) => c.panNumber).map((c) => [c.panNumber!.toUpperCase(), c])
  );
  const companyByName = new Map(existingCompanies.map((c) => [normKey(c.name), c]));
  const clientByPhone = new Map(
    existingClients.filter((c) => normalizePhone(c.phone)).map((c) => [normalizePhone(c.phone), c])
  );
  const clientByEmail = new Map(
    existingClients.filter((c) => c.email).map((c) => [c.email!.toLowerCase(), c])
  );
  const dealByExtRef = new Map(
    existingDeals.filter((d) => d.externalRefId).map((d) => [d.externalRefId!, d])
  );
  const dealByNum = new Map(
    existingDeals.filter((d) => d.dealNumber).map((d) => [d.dealNumber!.toUpperCase(), d])
  );
  const serviceByName = new Map(existingServices.map((s) => [normKey(s.name), s.id]));

  if (isDryRun) {
    let compMatched = 0;
    let compCreate = 0;
    let clientMatched = 0;
    let clientCreate = 0;
    let dealMatched = 0;
    let dealCreate = 0;

    const seenCompKeys = new Set<string>();
    const seenClientKeys = new Set<string>();

    for (const d of parentDeals) {
      const cKey = d.panNumber || normKey(d.companyName);
      if (!seenCompKeys.has(cKey)) {
        seenCompKeys.add(cKey);
        const foundComp =
          (d.panNumber && companyByPan.get(d.panNumber)) || companyByName.get(normKey(d.companyName));
        if (foundComp) compMatched++;
        else compCreate++;
      }

      const clKey = d.clientPhone || d.clientEmail || normKey(d.clientName);
      if (!seenClientKeys.has(clKey)) {
        seenClientKeys.add(clKey);
        const foundClient =
          (d.clientPhone && clientByPhone.get(d.clientPhone)) ||
          (d.clientEmail && clientByEmail.get(d.clientEmail));
        if (foundClient) clientMatched++;
        else clientCreate++;
      }

      const foundDeal =
        dealByExtRef.get(d.recordId) || (d.dealNumber && dealByNum.get(d.dealNumber));
      if (foundDeal) dealMatched++;
      else dealCreate++;
    }

    const totalAgreement = subformRows.reduce((s, r) => s + r.agreementAmount, 0);
    const totalReceived = subformRows.reduce((s, r) => s + r.receivedAmount, 0);
    const totalPending = subformRows.reduce((s, r) => s + r.pendingAmount, 0);

    console.log("Dry-Run Verification Summary:");
    console.log(`- PostgreSQL Employees Loaded: ${dbEmployees.length}`);
    console.log(`- Parent Deals Read (Sheet0): ${parentDeals.length} (Update: ${dealMatched}, Create: ${dealCreate})`);
    console.log(`- Companies: Matched=${compMatched}, ToCreate=${compCreate}`);
    console.log(`- Clients: Matched=${clientMatched}, ToCreate=${clientCreate}`);
    console.log(`- Services Subform (CSV): ${subformRows.length} (Orphans: ${orphanSubforms.length})`);
    console.log(`- Child Internal Operations to Spawn: ${subformRows.length - orphanSubforms.length}`);
    console.log(
      `- Financial Rollup: Total=₹${totalAgreement.toLocaleString("en-IN")}, Received=₹${totalReceived.toLocaleString("en-IN")}, Pending=₹${totalPending.toLocaleString("en-IN")}`
    );
    console.log(
      `- Unmatched Employee Names (${resolver.unmatched.size}): ${
        resolver.unmatched.size > 0 ? Array.from(resolver.unmatched).join(", ") : "None"
      }`
    );
    if (resolver.ambiguous.size > 0) {
      console.log("- Ambiguous Employee Names (resolved to first match):");
      for (const [k, v] of resolver.ambiguous.entries()) {
        console.log(`  * ${k} -> [${v.join(", ")}]`);
      }
    }
    console.log("\nDry-run completed with ZERO database writes.");
    return;
  }

  // LIVE EXECUTION
  let nextClientSeq = existingClients.length + 1;
  let nextOpSeq = existingOps.length + 1;
  const stats = {
    companiesCreated: 0,
    clientsCreated: 0,
    dealsCreated: 0,
    dealsUpdated: 0,
    servicesCreated: 0,
    operationsCreated: 0,
  };

  await db.$transaction(
    async (tx) => {
      for (const d of parentDeals) {
        const bdm = resolver.resolve(d.bdmRaw);
        const ownerId = bdm?.id || fallbackActorId;

        // Tier 1A: Company Upsert
        let comp =
          (d.panNumber ? companyByPan.get(d.panNumber) : undefined) ||
          companyByName.get(normKey(d.companyName));

        if (!comp) {
          comp = await tx.company.create({
            data: {
              name: d.companyName,
              companyType: "Private Limited Company",
              panNumber: d.panNumber,
              gstNumber: d.gstNumber,
              state: d.state,
              createdById: ownerId,
            },
            select: { id: true, name: true, panNumber: true, gstNumber: true, state: true },
          });
          stats.companiesCreated++;
          companyByName.set(normKey(comp.name), comp);
          if (comp.panNumber) companyByPan.set(comp.panNumber.toUpperCase(), comp);
        }

        // Tier 1B: Client Upsert
        let client =
          (d.clientPhone ? clientByPhone.get(d.clientPhone) : undefined) ||
          (d.clientEmail ? clientByEmail.get(d.clientEmail) : undefined);

        if (!client) {
          const clientNumber = `CL-2026-${String(nextClientSeq++).padStart(4, "0")}`;
          const phoneToSave =
            d.clientPhone && !clientByPhone.has(d.clientPhone)
              ? d.clientPhone
              : `N/A-${clientNumber}`;
          client = await tx.client.create({
            data: {
              clientNumber,
              name: d.clientName,
              phone: phoneToSave,
              alternatePhone: d.alternatePhone,
              email: d.clientEmail,
              companyId: comp.id,
              companyName: comp.name,
              panNumber: d.panNumber,
              gstNumber: d.gstNumber,
              state: d.state,
              assignedEmployeeId: bdm?.id || null,
              createdById: ownerId,
            },
            select: {
              id: true,
              clientNumber: true,
              name: true,
              phone: true,
              email: true,
              companyId: true,
            },
          });
          stats.clientsCreated++;
          if (d.clientPhone) clientByPhone.set(d.clientPhone, client);
          if (d.clientEmail) clientByEmail.set(d.clientEmail, client);
        } else if (!client.companyId) {
          await tx.client.update({
            where: { id: client.id },
            data: { companyId: comp.id, companyName: comp.name },
          });
        }

        // Tier 2 Financial Rollup for Parent Deal
        const dealSubs = subformsByRecordId.get(d.recordId) || [];
        const totalValue = round2(dealSubs.reduce((s, r) => s + r.agreementAmount, 0));
        const subTotal = round2(dealSubs.reduce((s, r) => s + r.withoutGst, 0));
        const gstAmount = round2(dealSubs.reduce((s, r) => s + r.gstAmount, 0));
        const amountReceived = round2(dealSubs.reduce((s, r) => s + r.receivedAmount, 0));
        const amountPending = round2(dealSubs.reduce((s, r) => s + r.pendingAmount, 0));
        const stageMeta = mapDealStage(d.stageRaw);
        const notesText = d.dataCheckerName ? `Data Checker: ${d.dataCheckerName}` : null;

        // Tier 1C: Parent Deal Upsert
        const existingDeal =
          dealByExtRef.get(d.recordId) ||
          (d.dealNumber ? dealByNum.get(d.dealNumber) : undefined);

        let savedDealId: string;
        if (existingDeal) {
          const updated = await tx.deal.update({
            where: { id: existingDeal.id },
            data: {
              externalRefId: d.recordId,
              dealNumber: d.dealNumber || existingDeal.dealNumber,
              title: d.dealName,
              bookingDate: d.bookingDate,
              companyId: comp.id,
              companyName: comp.name,
              clientId: client.id,
              contactName: client.name,
              contactEmail: d.clientEmail,
              contactPhone: d.clientPhone || null,
              panNumber: d.panNumber,
              gstNumber: d.gstNumber,
              state: d.state,
              bankEntity: d.bankEntity,
              stage: stageMeta.prismaStage,
              accountsStatus: stageMeta.accountsStatus,
              isQualityPassed: stageMeta.isQualityPassed,
              internalLegalStatus: stageMeta.legalStatus,
              legalDocReceiverName: d.legalReceiverName,
              legalDocSenderName: d.legalSenderName,
              assignedEmployeeId: bdm?.id || null,
              value: totalValue,
              totalValue,
              subTotal,
              gstAmount,
              amountReceived,
              amountPending,
              notes: notesText,
            },
            select: { id: true },
          });
          savedDealId = updated.id;
          stats.dealsUpdated++;
        } else {
          const created = await tx.deal.create({
            data: {
              dealNumber: d.dealNumber || `DL-${d.recordId.slice(-6)}`,
              externalRefId: d.recordId,
              title: d.dealName,
              bookingDate: d.bookingDate,
              createdAt: d.bookingDate,
              companyId: comp.id,
              companyName: comp.name,
              clientId: client.id,
              contactName: client.name,
              contactEmail: d.clientEmail,
              contactPhone: d.clientPhone || null,
              panNumber: d.panNumber,
              gstNumber: d.gstNumber,
              state: d.state,
              bankEntity: d.bankEntity,
              stage: stageMeta.prismaStage,
              accountsStatus: stageMeta.accountsStatus,
              isQualityPassed: stageMeta.isQualityPassed,
              internalLegalStatus: stageMeta.legalStatus,
              legalDocReceiverName: d.legalReceiverName,
              legalDocSenderName: d.legalSenderName,
              assignedEmployeeId: bdm?.id || null,
              value: totalValue,
              totalValue,
              subTotal,
              gstAmount,
              amountReceived,
              amountPending,
              notes: notesText,
            },
            select: { id: true },
          });
          savedDealId = created.id;
          stats.dealsCreated++;
        }

        // Idempotent Tier 2 & Tier 3 replacement for this deal
        await tx.internalOperation.deleteMany({ where: { dealId: savedDealId } });
        await tx.dealService.deleteMany({ where: { dealId: savedDealId } });

        for (const sub of dealSubs) {
          const matchedServiceId = serviceByName.get(normKey(sub.scheme)) || null;
          const createdSub = await tx.dealService.create({
            data: {
              dealId: savedDealId,
              serviceId: matchedServiceId,
              serviceName: sub.scheme,
              teamType: sub.teamType,
              quantity: 1,
              unitPrice: sub.withoutGst,
              gstRate: 18,
              withoutGstAmount: sub.withoutGst,
              gstAmount: sub.gstAmount,
              totalPrice: sub.agreementAmount,
              amountReceived: sub.receivedAmount,
              amountPending: sub.pendingAmount,
            },
            select: { id: true },
          });
          stats.servicesCreated++;

          const tl = resolver.resolve(sub.tlRaw);
          const tm = resolver.resolve(sub.tmRaw);
          const opStage = mapOperationStage(sub.operationStageRaw, sub.parentStageRaw || d.stageRaw);
          const { workflowData, stageEmployeeIds } = buildWorkflowData(
            sub,
            resolver,
            tl?.id || null,
            tm?.id || null
          );
          const assignedEmployeeIds = Array.from(
            new Set([tl?.id, tm?.id, ...stageEmployeeIds].filter(Boolean) as string[])
          );

          const operationNumber = `OP-2026-${String(nextOpSeq++).padStart(4, "0")}`;
          await tx.internalOperation.create({
            data: {
              operationNumber,
              dealId: savedDealId,
              dealServiceId: createdSub.id,
              serviceId: matchedServiceId,
              serviceName: sub.scheme,
              teamType: sub.teamType,
              stage: opStage.stage,
              internalStage: opStage.internalStage,
              status: opStage.status,
              assignedTlId: tl?.id || null,
              assignedTmId: tm?.id || null,
              assignedEmployeeIds,
              projectAssignDate: d.bookingDate,
              workflowData: workflowData as Prisma.InputJsonValue,
              createdAt: d.bookingDate,
            },
          });
          stats.operationsCreated++;
        }
      }
    },
    { timeout: 120000, maxWait: 15000 }
  );

  console.log("Live Import Summary:");
  console.log(stats);
}

main()
  .catch((err) => {
    console.error("Import failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
