import fs from "fs";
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

/**
 * Optional local email overrides keyed by lowercased Employee Key (or name).
 * Primary source of truth is tab `4_Employee_Mapping` (`BE SAAS Work Email`).
 */
export const EMPLOYEE_EMAIL_OVERRIDES: Record<string, string> = {};

interface DbEmployeeEntry {
  id: string;
  fullName: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
}

interface ExcelEmployeeMappingRow {
  employeeKey: string;
  zohoEmployeeId: string;
  roles: string;
  mentions: number;
  workEmail: string;
  employeeName: string;
  mappingStatus: string;
  notes: string;
}

interface ParentDealInput {
  importDealRef: string;
  primaryZohoDealId: string;
  bookingDateStr: string;
  bookingDate: Date | null;
  dealName: string;
  companyName: string;
  companyUpper: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  beSaasStage: string;
  zohoStages: string;
  legalStatusRaw: string;
  bdmKey: string;
  bdmZohoId: string;
  bdmWorkEmail: string;
  totalDealAmount: number;
  amountWithoutGst: number;
  gstAmount: number;
  receivedAmount: number;
  pendingAmount: number;
  paymentStatus: string;
  servicesCount: number;
  childOpsCount: number;
  servicesSummary: string;
  notes: string;
}

interface SubformRowInput {
  importDealRef: string;
  zohoParentDealId: string;
  companyName: string;
  bookingDateStr: string;
  serviceName: string;
  normalizedServiceKey: string;
  agreementAmount: number;
  withoutGst: number;
  gstAmount: number;
  receivedAmount: number;
  pendingAmount: number;
  paymentType: string;
  successFeesPct: string;
  amountAfterDisbursement: string;
  teamType: "Incorporation" | "Compliance" | "Funding" | "Certification" | "Digital Marketing";
  internalLegalStatusRaw: string;
  bdmKey: string;
}

interface ChildOperationInput {
  importDealRef: string;
  companyName: string;
  bookingDateStr: string;
  serviceName: string;
  normalizedServiceKey: string;
  teamType: "Incorporation" | "Compliance" | "Funding" | "Certification" | "Digital Marketing";
  beOperationStage: string;
  zohoOperationStage: string;
  sentToQuality: boolean;
  projectAssignDate: Date | null;
  tlName: string;
  tlEmail: string;
  tmName: string;
  tmEmail: string;
  caCs1Name: string;
  caCs2Name: string;
  companyType: string;
  docCollectionName: string;
  docCollectionDate: string;
  docCollectionStatus: string;
  dprCreator: string;
  dprDate: string;
  dprStatus: string;
  financeCreator: string;
  financeDate: string;
  financeStatus: string;
  applicationSubmitter: string;
  applicationDate: string;
  applicationStatus: string;
  applicationId: string | null;
  applicationPassword: string | null;
  registrationNumber: string;
  incubatorName: string | null;
  allAssignedStaffRaw: string;
  bdmKeyParent: string;
  dataSource: string;
}

function cleanStr(val: unknown): string {
  return String(val ?? "").replace(/\u00A0/g, " ").trim();
}

function round2(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

function toNum(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? round2(val) : 0;
  const cleaned = cleanStr(val).replace(/[₹,\s]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? round2(n) : 0;
}

function parseExcelDate(val: unknown): Date | null {
  if (val === null || val === undefined || val === "") return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    const d = XLSX.SSF.parse_date_code(val);
    if (d && d.y && d.m && d.d) {
      return new Date(Date.UTC(d.y, d.m - 1, d.d));
    }
  }
  const str = cleanStr(val);
  if (!str) return null;
  const ymd = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    return new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])));
  }
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmy) {
    return new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])));
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatDateIso(d: Date | null): string {
  return d ? d.toISOString().split("T")[0] : "";
}

function normalizePhone10(raw: string): string {
  const digits = cleanStr(raw).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

function normalizeServiceKey(name: string): string {
  return cleanStr(name)
    .toUpperCase()
    .replace(/\s*\(\s*/g, "(")
    .replace(/\s*\)\s*/g, ")")
    .replace(/\s+/g, " ")
    .trim();
}

function mapTeamType(
  raw?: string | null
): "Incorporation" | "Compliance" | "Funding" | "Certification" | "Digital Marketing" {
  const cleaned = cleanStr(raw).replace(/^Team\s+/i, "").toLowerCase();
  if (cleaned.includes("incorp")) return "Incorporation";
  if (cleaned.includes("complian")) return "Compliance";
  if (cleaned.includes("certif")) return "Certification";
  if (cleaned.includes("marketing") || cleaned.includes("digital")) return "Digital Marketing";
  return "Funding";
}

function mapLegalStatus(raw: string): LegalStatus {
  const s = cleanStr(raw).toLowerCase();
  if (s === "received" || s === "completed" || s === "executed") {
    return LegalStatus.RECEIVED;
  }
  if (s.includes("progress") || s === "drafted" || s === "sent") {
    return LegalStatus.IN_PROGRESS;
  }
  return LegalStatus.PENDING;
}

function mapDealStage(beStage: string): {
  beDealStage: "Sales" | "Legal" | "Operation" | "Quality";
  prismaStage: DealStage;
  accountsStatus: string;
  isQualityPassed: boolean;
} {
  const s = cleanStr(beStage).toLowerCase();
  if (s === "quality") {
    return {
      beDealStage: "Quality",
      prismaStage: DealStage.CLOSED_WON,
      accountsStatus: "QUALITY",
      isQualityPassed: true,
    };
  }
  if (s === "operation" || s === "operations") {
    return {
      beDealStage: "Operation",
      prismaStage: DealStage.CLOSED_WON,
      accountsStatus: "SENT_TO_OPERATION",
      isQualityPassed: false,
    };
  }
  if (s === "legal") {
    return {
      beDealStage: "Legal",
      prismaStage: DealStage.CLOSED_WON,
      accountsStatus: "SENT_TO_LEGAL",
      isQualityPassed: false,
    };
  }
  return {
    beDealStage: "Sales",
    prismaStage: DealStage.NEGOTIATION,
    accountsStatus: "ACCOUNTS_VERIFIED",
    isQualityPassed: false,
  };
}

function mapChildOperationStatus(op: ChildOperationInput): {
  stage: OperationStage;
  internalStage: string;
  status: string;
} {
  const internalStage = op.beOperationStage || "Doc Collection";
  const zohoLower = op.zohoOperationStage.toLowerCase();
  const stageLower = internalStage.toLowerCase();

  if (op.sentToQuality) {
    return {
      stage: OperationStage.QUALITY,
      internalStage: internalStage || "Closed Won",
      status: "Approved",
    };
  }

  if (stageLower === "closed won" || zohoLower.includes("stage 7") || zohoLower.includes("application submitted")) {
    return {
      stage: OperationStage.OPERATION,
      internalStage: "Closed Won",
      status: "Filed",
    };
  }
  if (stageLower === "ineligible") {
    return { stage: OperationStage.OPERATION, internalStage: "Ineligible", status: "Ineligible" };
  }
  if (stageLower === "transfer") {
    return { stage: OperationStage.OPERATION, internalStage: "Transfer", status: "Transfer" };
  }
  if (stageLower === "hold") {
    return { stage: OperationStage.OPERATION, internalStage: "Hold", status: "Hold" };
  }
  if (stageLower === "incorporation pending") {
    return {
      stage: OperationStage.OPERATION,
      internalStage: "Incorporation Pending",
      status: "Pending",
    };
  }
  return {
    stage: OperationStage.OPERATION,
    internalStage,
    status: "In-process",
  };
}

function resolveWorkbookPath(): string {
  const candidates = [
    "migration-data/November_2026_Complete_Import_Ready.xlsx",
  ];
  for (const rel of candidates) {
    const abs = path.resolve(process.cwd(), rel);
    if (fs.existsSync(abs)) return abs;
  }
  throw new Error(`Migration workbook not found. Checked: ${candidates.join(", ")}`);
}

class WorkbookEmployeeResolver {
  private byEmail = new Map<string, DbEmployeeEntry>();
  private byFullName = new Map<string, DbEmployeeEntry[]>();
  private byFirstName = new Map<string, DbEmployeeEntry[]>();
  private mappingByKey = new Map<string, ExcelEmployeeMappingRow>();

  public mappingRows: ExcelEmployeeMappingRow[] = [];
  public resolvedMappingRows: { key: string; emp: DbEmployeeEntry; source: string }[] = [];
  public ambiguousMappingRows: { key: string; notes: string; candidates: string }[] = [];
  public unresolvedMappingRows: { key: string; notes: string; roles: string }[] = [];
  public adhocUnresolved = new Set<string>();

  constructor(employees: DbEmployeeEntry[], excelMappings: ExcelEmployeeMappingRow[]) {
    this.mappingRows = excelMappings;
    for (const emp of employees) {
      this.byEmail.set(emp.workEmail.toLowerCase().trim(), emp);

      const fullKey = emp.fullName.toLowerCase().replace(/\s+/g, " ").trim();
      if (!this.byFullName.has(fullKey)) this.byFullName.set(fullKey, []);
      this.byFullName.get(fullKey)!.push(emp);

      const firstKey = emp.firstName.toLowerCase().trim();
      if (firstKey) {
        if (!this.byFirstName.has(firstKey)) this.byFirstName.set(firstKey, []);
        this.byFirstName.get(firstKey)!.push(emp);
      }
    }

    for (const m of excelMappings) {
      const k = m.employeeKey.toLowerCase().replace(/\s+/g, " ").trim();
      if (k) this.mappingByKey.set(k, m);
    }

    this.auditExcelMappings();
  }

  private auditExcelMappings() {
    for (const m of this.mappingRows) {
      const keyLower = m.employeeKey.toLowerCase().replace(/\s+/g, " ").trim();
      const overrideEmail = EMPLOYEE_EMAIL_OVERRIDES[keyLower];
      const emailToTry = cleanStr(m.workEmail || overrideEmail).toLowerCase();

      if (emailToTry) {
        const matched = this.byEmail.get(emailToTry);
        if (matched) {
          this.resolvedMappingRows.push({
            key: m.employeeKey,
            emp: matched,
            source: overrideEmail ? "OVERRIDE" : "4_Employee_Mapping",
          });
          continue;
        }
        this.unresolvedMappingRows.push({
          key: m.employeeKey,
          notes: `Email "${emailToTry}" in 4_Employee_Mapping not found in PostgreSQL employees table`,
          roles: m.roles,
        });
        continue;
      }

      // If BE SAAS Work Email is blank, inspect mapping notes / DB name matches to classify Ambiguous vs Unresolved
      const notesLower = m.notes.toLowerCase();
      if (notesLower.includes("pick ") || notesLower.includes("two ")) {
        this.ambiguousMappingRows.push({
          key: m.employeeKey,
          notes: m.notes,
          candidates: m.notes,
        });
      } else {
        const cleanBase = m.employeeKey.replace(/\s*\(ID:\d+\)\s*/i, "").trim().toLowerCase();
        const nameCandidates = this.byFullName.get(cleanBase) || this.byFirstName.get(cleanBase.split(" ")[0]);
        if (nameCandidates && nameCandidates.length > 1) {
          this.ambiguousMappingRows.push({
            key: m.employeeKey,
            notes: m.notes || "Multiple DB matches",
            candidates: nameCandidates.map((c) => `${c.fullName} <${c.workEmail}>`).join(" | "),
          });
        } else {
          this.unresolvedMappingRows.push({
            key: m.employeeKey,
            notes: m.notes || "Blank BE SAAS Work Email",
            roles: m.roles,
          });
        }
      }
    }
  }

  resolve(keyOrName?: string | null, directEmail?: string | null): DbEmployeeEntry | null {
    // 1. Direct email column on Tab 1 or Tab 3
    const directLower = cleanStr(directEmail).toLowerCase();
    if (directLower) {
      const matched = this.byEmail.get(directLower);
      if (matched) return matched;
    }

    const cleanKey = cleanStr(keyOrName).replace(/\s+/g, " ");
    if (!cleanKey) return null;
    const keyLower = cleanKey.toLowerCase();

    // 2. Local override dictionary
    const overrideEmail = EMPLOYEE_EMAIL_OVERRIDES[keyLower];
    if (overrideEmail) {
      const matched = this.byEmail.get(overrideEmail.toLowerCase().trim());
      if (matched) return matched;
    }

    // 3. Tab 4_Employee_Mapping lookup by Employee Key
    const mapped = this.mappingByKey.get(keyLower);
    if (mapped) {
      if (mapped.workEmail) {
        const matched = this.byEmail.get(mapped.workEmail.toLowerCase().trim());
        if (matched) return matched;
      }
      return null;
    }

    // 4. Fallback exact full-name or unambiguous first-name match in DB
    const fullMatches = this.byFullName.get(keyLower);
    if (fullMatches && fullMatches.length === 1) {
      return fullMatches[0];
    }
    const firstMatches = this.byFirstName.get(keyLower.split(" ")[0]);
    if (!keyLower.includes(" ") && firstMatches && firstMatches.length === 1) {
      return firstMatches[0];
    }

    this.adhocUnresolved.add(cleanKey);
    return null;
  }
}

function buildWorkflowData(
  op: ChildOperationInput,
  resolver: WorkbookEmployeeResolver,
  tlId: string | null,
  tmId: string | null
): { workflowData: Record<string, any>; stageEmployeeIds: string[] } {
  const stageEmployeeIds = new Set<string>();

  const resolveStageEmp = (name?: string | null): string => {
    const emp = resolver.resolve(name);
    if (emp) {
      stageEmployeeIds.add(emp.id);
      return emp.id;
    }
    return "";
  };

  const docColEmpId = resolveStageEmp(op.docCollectionName) || tmId || tlId || "";
  const dprEmpId = resolveStageEmp(op.dprCreator);
  const finEmpId = resolveStageEmp(op.financeCreator);
  const appEmpId = resolveStageEmp(op.applicationSubmitter);

  const wf: Record<string, any> = {
    companyType: op.companyType || "PVT LTD",
    zohoOperationStage: op.zohoOperationStage || "",
    dataSource: op.dataSource || "",
    registrationNumber: op.registrationNumber || "",
  };

  if (op.teamType === "Funding") {
    wf.docCollection = {
      employeeId: docColEmpId,
      date: op.docCollectionDate,
      status: op.docCollectionStatus || "Pending",
    };
    wf.dprPitchDeck = {
      employeeId: dprEmpId,
      date: op.dprDate,
      status: op.dprStatus || "Pending",
    };
    wf.finance = {
      employeeId: finEmpId,
      date: op.financeDate,
      status: op.financeStatus || "Pending",
    };
    wf.applicationSubmission = {
      employeeId: appEmpId,
      date: op.applicationDate,
      status: op.applicationStatus || "Pending",
      portalId: op.applicationId || "",
      portalPassword: op.applicationPassword || "",
      registrationNumber: op.registrationNumber || "",
    };
  } else if (op.teamType === "Certification") {
    wf.docCollectionDsc = {
      employeeId: docColEmpId,
      date: op.docCollectionDate,
      status: op.docCollectionStatus || "Pending",
    };
    wf.finalApplication = {
      employeeId: appEmpId,
      date: op.applicationDate,
      status: op.applicationStatus || "Pending",
    };
    if (op.applicationId || op.applicationPassword || op.registrationNumber) {
      wf.applicationSubmission = {
        employeeId: appEmpId,
        date: op.applicationDate,
        status: op.applicationStatus || "Pending",
        portalId: op.applicationId || "",
        portalPassword: op.applicationPassword || "",
        registrationNumber: op.registrationNumber || "",
      };
    }
  } else if (op.teamType === "Incorporation") {
    wf.docCollection = {
      employeeId: docColEmpId,
      date: op.docCollectionDate,
      status: op.docCollectionStatus || "Pending",
    };
    wf.nameApplication = {
      employeeId: "",
      approvedName: "",
      date: "",
      status: "In-process",
      resubmissions: [],
    };
    wf.dscCreation = {
      employeeId: dprEmpId || docColEmpId,
      date: op.dprDate,
      status: op.dprStatus || "Pending",
    };
    wf.finalFiling = {
      employeeId: appEmpId,
      date: op.applicationDate,
      status: op.applicationStatus || "Pending",
      resubmissions: [],
    };
    wf.boardResolution = {
      employeeId: finEmpId,
      date: op.financeDate,
      status: op.financeStatus || "Pending",
    };
  } else if (op.teamType === "Compliance") {
    wf.docCollection = {
      employeeId: docColEmpId,
      date: op.docCollectionDate,
      status: op.docCollectionStatus || "Pending",
    };
    wf.directorItr = {
      employeeId: appEmpId,
      date: op.applicationDate,
      status: op.applicationStatus || "Pending",
      fileRequired: "Yes",
      docCollection: op.docCollectionStatus || "Pending",
    };
    wf.accounting = {
      employeeId: dprEmpId,
      date: op.dprDate,
      status: op.dprStatus || "Pending",
      docCollection: op.docCollectionStatus || "Pending",
    };
    wf.audit = {
      employeeId: finEmpId,
      date: op.financeDate,
      status: op.financeStatus || "Pending",
      docCollection: op.docCollectionStatus || "Pending",
    };
    wf.companyItr = {
      employeeId: appEmpId,
      date: op.applicationDate,
      status: op.applicationStatus || "Pending",
    };
  } else {
    wf.serviceScope = {
      employeeId: docColEmpId,
      date: op.docCollectionDate,
      status: op.docCollectionStatus || "Pending",
      serviceTrack: "Website",
    };
    wf.executionTracker = {
      employeeId: appEmpId,
      date: op.applicationDate,
      status: op.applicationStatus || "Pending",
    };
    wf.socialMediaCalendar = [];
  }

  return { workflowData: wf, stageEmployeeIds: Array.from(stageEmployeeIds) };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isCommit = args.has("--commit");
  const isDryRun = !isCommit || args.has("--dry-run");
  const replaceNov26 = args.has("--replace-nov26");
  const allowUnmapped = args.has("--allow-unmapped");

  const workbookPath = resolveWorkbookPath();
  console.log(
    `\n=== BharatEdge November 2026 Re-Importer (${isDryRun ? "DRY-RUN" : "COMMIT"}${
      replaceNov26 ? " | --replace-nov26" : ""
    }) ===`
  );
  console.log(`Workbook: ${workbookPath}`);

  const wb = XLSX.readFile(workbookPath);
  const requiredTabs = [
    "1_Parent_Deals",
    "2_Deal_Services_Subform",
    "3_Internal_Operations",
    "4_Employee_Mapping",
  ];
  for (const tab of requiredTabs) {
    if (!wb.Sheets[tab]) {
      throw new Error(`Required worksheet "${tab}" missing from ${workbookPath}`);
    }
  }

  // 1. Load live DB lookup maps + check existing NOV26 import records
  const [dbEmployees, dbServices, existingNovDeals] = await Promise.all([
    db.employee.findMany({
      select: {
        id: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        department: true,
      },
    }),
    db.service.findMany({
      select: { id: true, name: true, minimumPrice: true },
    }),
    db.deal.findMany({
      where: {
        OR: [
          { dealNumber: { startsWith: "NOV26-" } },
          { notes: { contains: "Zoho Nov-2026 Migration" } },
          { notes: { contains: "Nov-2026 Import" } },
        ],
      },
      select: { id: true, dealNumber: true },
    }),
  ]);

  const existingNovDealIds = existingNovDeals.map((d) => d.id);
  const [existingNovSubformCount, existingNovOpsCount] = await Promise.all([
    existingNovDealIds.length > 0
      ? db.dealService.count({ where: { dealId: { in: existingNovDealIds } } })
      : Promise.resolve(0),
    db.internalOperation.count({
      where: {
        OR: [
          ...(existingNovDealIds.length > 0 ? [{ dealId: { in: existingNovDealIds } }] : []),
          { operationNumber: { startsWith: "OP-NOV26-" } },
        ],
      },
    }),
  ]);

  // 2. Parse 4_Employee_Mapping
  const rawEmpMappings = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wb.Sheets["4_Employee_Mapping"],
    { defval: "" }
  );
  const excelMappings: ExcelEmployeeMappingRow[] = rawEmpMappings
    .map((r) => ({
      employeeKey: cleanStr(r["Employee Key (Matches Tabs 1 & 3)"]),
      zohoEmployeeId: cleanStr(r["Zoho Employee ID"]),
      roles: cleanStr(r["Roles in Nov Data"]),
      mentions: Number(r["Mentions"] || 0),
      workEmail: cleanStr(r["BE SAAS Work Email"]).toLowerCase(),
      employeeName: cleanStr(r["BE SAAS Employee Name"]),
      mappingStatus: cleanStr(r["Mapping Status"]),
      notes: cleanStr(r["Notes / Action"]),
    }))
    .filter((m) => m.employeeKey);

  const resolver = new WorkbookEmployeeResolver(
    dbEmployees.map((e) => ({
      id: e.id,
      firstName: e.firstName,
      lastName: e.lastName,
      fullName: `${e.firstName} ${e.lastName}`.replace(/\s+/g, " ").trim(),
      workEmail: e.workEmail,
      department: e.department,
    })),
    excelMappings
  );

  const serviceCatalogMap = new Map<
    string,
    { id: string; name: string; minimumPrice: number }
  >();
  for (const s of dbServices) {
    serviceCatalogMap.set(normalizeServiceKey(s.name), {
      id: s.id,
      name: s.name,
      minimumPrice: Number(s.minimumPrice || 0),
    });
  }

  // 3. Parse 1_Parent_Deals
  const rawParentDeals = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wb.Sheets["1_Parent_Deals"],
    { defval: "" }
  );
  const parentDeals: ParentDealInput[] = rawParentDeals
    .map((r) => {
      const importDealRef = cleanStr(r["Import Deal Ref"]);
      const companyName = cleanStr(r["Company Name"]) || cleanStr(r["Deal Name"]);
      const bookingDate = parseExcelDate(r["Booking Date"]);
      return {
        importDealRef,
        primaryZohoDealId: cleanStr(r["Primary Zoho Deal ID"]),
        bookingDateStr: formatDateIso(bookingDate) || cleanStr(r["Booking Date"]),
        bookingDate,
        dealName: cleanStr(r["Deal Name"]) || companyName,
        companyName,
        companyUpper: companyName.toUpperCase().replace(/\s+/g, " ").trim(),
        clientName: cleanStr(r["Client Name"]) || companyName,
        clientEmail: cleanStr(r["Client Email"]).toLowerCase(),
        clientPhone: normalizePhone10(cleanStr(r["Client Phone"])),
        beSaasStage: cleanStr(r["BE SAAS Stage"]),
        zohoStages: cleanStr(r["Zoho Stage(s)"]),
        legalStatusRaw: cleanStr(r["Legal Status"]),
        bdmKey: cleanStr(r["BDM Key"]),
        bdmZohoId: cleanStr(r["BDM Zoho ID"]),
        bdmWorkEmail: cleanStr(r["BDM Work Email"]).toLowerCase(),
        totalDealAmount: toNum(r["Total Deal Amount (Incl. GST)"]),
        amountWithoutGst: toNum(r["Amount Without GST"]),
        gstAmount: toNum(r["GST Amount"]),
        receivedAmount: toNum(r["Received Amount"]),
        pendingAmount: toNum(r["Pending Amount"]),
        paymentStatus: cleanStr(r["Payment Status"]),
        servicesCount: Number(r["Services Count"] || 0),
        childOpsCount: Number(r["Child Operations Count"] || 0),
        servicesSummary: cleanStr(r["Services Summary"]),
        notes: cleanStr(r["Notes"]),
      };
    })
    .filter((d) => d.importDealRef);

  // 4. Parse 2_Deal_Services_Subform
  const rawSubforms = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wb.Sheets["2_Deal_Services_Subform"],
    { defval: "" }
  );
  const subformsByRef = new Map<string, SubformRowInput[]>();
  const subformRows: SubformRowInput[] = rawSubforms
    .map((r) => {
      const serviceName = cleanStr(r["Service Name (Scheme)"]) || "Business Advisory";
      const bookingDate = parseExcelDate(r["Booking Date"]);
      const row: SubformRowInput = {
        importDealRef: cleanStr(r["Import Deal Ref"]),
        zohoParentDealId: cleanStr(r["Zoho Parent Deal ID"]),
        companyName: cleanStr(r["Company Name"]),
        bookingDateStr: formatDateIso(bookingDate) || cleanStr(r["Booking Date"]),
        serviceName,
        normalizedServiceKey: normalizeServiceKey(serviceName),
        agreementAmount: toNum(r["Agreement Amount (Incl. GST)"]),
        withoutGst: toNum(r["Without GST"]),
        gstAmount: toNum(r["GST Amount"]),
        receivedAmount: toNum(r["Received Amount"]),
        pendingAmount: toNum(r["Pending Amount"]),
        paymentType: cleanStr(r["Payment Type"]),
        successFeesPct: cleanStr(r["Success Fees (%)"]),
        amountAfterDisbursement: cleanStr(r["Amount After Disbursement"]),
        teamType: mapTeamType(cleanStr(r["BE SAAS Team Type"])),
        internalLegalStatusRaw: cleanStr(r["Internal Legal Status"]),
        bdmKey: cleanStr(r["BDM Key"]),
      };
      return row;
    })
    .filter((s) => s.importDealRef);

  for (const s of subformRows) {
    if (!subformsByRef.has(s.importDealRef)) subformsByRef.set(s.importDealRef, []);
    subformsByRef.get(s.importDealRef)!.push(s);
  }

  // 5. Parse 3_Internal_Operations
  const rawOps = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wb.Sheets["3_Internal_Operations"],
    { defval: "" }
  );
  const opsByRef = new Map<string, ChildOperationInput[]>();
  const opRows: ChildOperationInput[] = rawOps
    .map((r) => {
      const serviceName = cleanStr(r["Service Name"]) || "Business Advisory";
      const bookingDate = parseExcelDate(r["Booking Date"]);
      return {
        importDealRef: cleanStr(r["Import Deal Ref"]),
        companyName: cleanStr(r["Company Name"]),
        bookingDateStr: formatDateIso(bookingDate) || cleanStr(r["Booking Date"]),
        serviceName,
        normalizedServiceKey: normalizeServiceKey(serviceName),
        teamType: mapTeamType(cleanStr(r["BE SAAS Team Type"])),
        beOperationStage: cleanStr(r["BE SAAS Operation Stage"]),
        zohoOperationStage: cleanStr(r["Zoho Operation Stage"]),
        sentToQuality: cleanStr(r["Sent To Quality"]).toLowerCase() === "yes",
        projectAssignDate: parseExcelDate(r["Project Assign Date"]),
        tlName: cleanStr(r["Operation TL Name"]),
        tlEmail: cleanStr(r["Operation TL Email"]).toLowerCase(),
        tmName: cleanStr(r["Operation TM Name"]),
        tmEmail: cleanStr(r["Operation TM Email"]).toLowerCase(),
        caCs1Name: cleanStr(r["CA/CS 1"]),
        caCs2Name: cleanStr(r["CA/CS 2"]),
        companyType: cleanStr(r["Company Type"]),
        docCollectionName: cleanStr(r["Doc Collection Name"]),
        docCollectionDate:
          formatDateIso(parseExcelDate(r["Doc Collection Date"])) ||
          cleanStr(r["Doc Collection Date"]),
        docCollectionStatus: cleanStr(r["Doc Collection Status"]),
        dprCreator: cleanStr(r["DPR Creator"]),
        dprDate: formatDateIso(parseExcelDate(r["DPR Date"])) || cleanStr(r["DPR Date"]),
        dprStatus: cleanStr(r["DPR Status"]),
        financeCreator: cleanStr(r["Finance Creator"]),
        financeDate:
          formatDateIso(parseExcelDate(r["Finance Date"])) || cleanStr(r["Finance Date"]),
        financeStatus: cleanStr(r["Finance Status"]),
        applicationSubmitter: cleanStr(r["Application Submitter"]),
        applicationDate:
          formatDateIso(parseExcelDate(r["Application Date"])) ||
          cleanStr(r["Application Date"]),
        applicationStatus: cleanStr(r["Application Status"]),
        applicationId: cleanStr(r["ID of Application"]) || null,
        applicationPassword: cleanStr(r["Password"]) || null,
        registrationNumber: cleanStr(r["Registration Number"]),
        incubatorName: cleanStr(r["Incubator Name"]) || null,
        allAssignedStaffRaw: cleanStr(r["All Assigned Staff (RBAC Sync)"]),
        bdmKeyParent: cleanStr(r["BDM Key (Parent)"]),
        dataSource: cleanStr(r["Data Source"]),
      };
    })
    .filter((o) => o.importDealRef);

  for (const o of opRows) {
    if (!opsByRef.has(o.importDealRef)) opsByRef.set(o.importDealRef, []);
    opsByRef.get(o.importDealRef)!.push(o);
  }

  // Validate referential integrity within workbook
  const parentRefSet = new Set(parentDeals.map((d) => d.importDealRef));
  const orphanWorkbookSubforms = subformRows.filter((s) => !parentRefSet.has(s.importDealRef)).length;
  const orphanWorkbookOps = opRows.filter((o) => !parentRefSet.has(o.importDealRef)).length;

  // Trigger resolver across all rows so any adhoc unmapped keys appear too
  for (const d of parentDeals) {
    resolver.resolve(d.bdmKey, d.bdmWorkEmail);
  }
  for (const op of opRows) {
    resolver.resolve(op.tlName, op.tlEmail);
    resolver.resolve(op.tmName, op.tmEmail);
    resolver.resolve(op.caCs1Name);
    resolver.resolve(op.caCs2Name);
    for (const sName of op.allAssignedStaffRaw.split(",").map((x) => x.trim()).filter(Boolean)) {
      resolver.resolve(sName);
    }
  }

  // Grand Totals from Excel Parent Deals
  const excelTotals = {
    totalInclGst: round2(parentDeals.reduce((a, d) => a + d.totalDealAmount, 0)),
    withoutGst: round2(parentDeals.reduce((a, d) => a + d.amountWithoutGst, 0)),
    gstAmount: round2(parentDeals.reduce((a, d) => a + d.gstAmount, 0)),
    receivedAmount: round2(parentDeals.reduce((a, d) => a + d.receivedAmount, 0)),
    pendingAmount: round2(parentDeals.reduce((a, d) => a + d.pendingAmount, 0)),
  };

  // Subform Grand Totals
  const subformTotals = {
    agreementInclGst: round2(subformRows.reduce((a, s) => a + s.agreementAmount, 0)),
    withoutGst: round2(subformRows.reduce((a, s) => a + s.withoutGst, 0)),
    gstAmount: round2(subformRows.reduce((a, s) => a + s.gstAmount, 0)),
    receivedAmount: round2(subformRows.reduce((a, s) => a + s.receivedAmount, 0)),
    pendingAmount: round2(subformRows.reduce((a, s) => a + s.pendingAmount, 0)),
  };

  // Print Verification Summary
  console.log("\n--- EXISTING NOVEMBER 2026 DB RECORDS (--replace-nov26 target) ---");
  console.log(`  Existing NOV26 Deals in DB:            ${existingNovDeals.length}`);
  console.log(`  Existing NOV26 Subform Rows in DB:     ${existingNovSubformCount}`);
  console.log(`  Existing NOV26 Child Operations in DB: ${existingNovOpsCount}`);
  if (replaceNov26 && isDryRun) {
    console.log("  [--replace-nov26 DRY-RUN]: Above records WOULD be deleted before re-import.");
  }

  console.log("\n--- INCOMING WORKBOOK COUNTS ---");
  console.log(`  1_Parent_Deals rows:             ${parentDeals.length}`);
  console.log(`  2_Deal_Services_Subform rows:    ${subformRows.length} (orphan refs: ${orphanWorkbookSubforms})`);
  console.log(`  3_Internal_Operations rows:      ${opRows.length} (orphan refs: ${orphanWorkbookOps})`);
  console.log(`  4_Employee_Mapping rows:         ${excelMappings.length}`);

  const fmtInr = (n: number) =>
    `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  console.log("\n--- INCOMING GRAND TOTALS (1_Parent_Deals) ---");
  console.log(`  Total Deal Amount (Incl. GST):   ${fmtInr(excelTotals.totalInclGst)}`);
  console.log(`  Amount Without GST:              ${fmtInr(excelTotals.withoutGst)}`);
  console.log(`  GST Amount:                      ${fmtInr(excelTotals.gstAmount)}`);
  console.log(`  Received Amount:                 ${fmtInr(excelTotals.receivedAmount)}`);
  console.log(`  Pending Amount:                  ${fmtInr(excelTotals.pendingAmount)}`);

  console.log("\n--- INCOMING SUBFORM TOTALS (2_Deal_Services_Subform) ---");
  console.log(`  Agreement Amount (Incl. GST):    ${fmtInr(subformTotals.agreementInclGst)}`);
  console.log(`  Without GST:                     ${fmtInr(subformTotals.withoutGst)}`);
  console.log(`  GST Amount:                      ${fmtInr(subformTotals.gstAmount)}`);
  console.log(`  Received Amount:                 ${fmtInr(subformTotals.receivedAmount)}`);
  console.log(`  Pending Amount:                  ${fmtInr(subformTotals.pendingAmount)}`);

  console.log(`\n--- 4_Employee_Mapping: RESOLVED (${resolver.resolvedMappingRows.length}) ---`);
  for (const r of resolver.resolvedMappingRows) {
    console.log(`  [RESOLVED]   "${r.key}" -> ${r.emp.fullName} <${r.emp.workEmail}> (${r.source})`);
  }

  console.log(`\n--- 4_Employee_Mapping: AMBIGUOUS (${resolver.ambiguousMappingRows.length}) ---`);
  for (const a of resolver.ambiguousMappingRows) {
    console.log(`  [AMBIGUOUS]  "${a.key}" -> ${a.notes}`);
  }

  console.log(`\n--- 4_Employee_Mapping: UNRESOLVED (${resolver.unresolvedMappingRows.length}) ---`);
  for (const u of resolver.unresolvedMappingRows) {
    console.log(`  [UNRESOLVED] "${u.key}" (${u.roles || "Staff"}) -> ${u.notes}`);
  }

  if (resolver.adhocUnresolved.size > 0) {
    console.log(`\n--- AD-HOC UNRESOLVED REFERENCES (${resolver.adhocUnresolved.size}) ---`);
    for (const name of Array.from(resolver.adhocUnresolved).sort()) {
      console.log(`  [MISSING]    "${name}"`);
    }
  }

  if (isDryRun) {
    console.log("\nDry-run complete. ZERO database writes were performed.");
    console.log(
      "To re-import cleanly, fill missing emails in 4_Employee_Mapping (or pass --allow-unmapped) and run with --commit --replace-nov26."
    );
    return;
  }

  // 6. Commit Safeguards
  const hasMappingGaps =
    resolver.ambiguousMappingRows.length > 0 ||
    resolver.unresolvedMappingRows.length > 0 ||
    resolver.adhocUnresolved.size > 0;
  if (hasMappingGaps && !allowUnmapped) {
    throw new Error(
      `Aborting commit: ${resolver.ambiguousMappingRows.length} ambiguous and ${
        resolver.unresolvedMappingRows.length + resolver.adhocUnresolved.size
      } unresolved employee mappings. Fill 4_Employee_Mapping or pass --allow-unmapped.`
    );
  }

  console.log("\n--- COMMITTING TO POSTGRESQL ---");

  // Step A: Safe --replace-nov26 cleanup (removes ONLY previous NOV26 import records)
  if (replaceNov26 && (existingNovDealIds.length > 0 || existingNovOpsCount > 0)) {
    console.log(
      `Removing previous NOV26 import (${existingNovDealIds.length} Deals, ${existingNovSubformCount} Subforms, ${existingNovOpsCount} Operations)...`
    );
    await db.$transaction(async (tx) => {
      if (existingNovDealIds.length > 0) {
        await tx.quotation.updateMany({
          where: { dealId: { in: existingNovDealIds } },
          data: { dealId: null },
        });
        await tx.paymentRecord.updateMany({
          where: { dealId: { in: existingNovDealIds } },
          data: { dealId: null },
        });
      }
      await tx.internalOperation.deleteMany({
        where: {
          OR: [
            ...(existingNovDealIds.length > 0 ? [{ dealId: { in: existingNovDealIds } }] : []),
            { operationNumber: { startsWith: "OP-NOV26-" } },
          ],
        },
      });
      if (existingNovDealIds.length > 0) {
        await tx.dealDocument.deleteMany({
          where: { dealId: { in: existingNovDealIds } },
        });
        await tx.dealService.deleteMany({
          where: { dealId: { in: existingNovDealIds } },
        });
        await tx.deal.deleteMany({
          where: { id: { in: existingNovDealIds } },
        });
      }
    });
    console.log("Previous NOV26 import removed cleanly without touching other records.");
  }

  // Step B: Upsert Companies, Clients, Parent Deals, Subforms, & Child Operations
  const existingCompanies = await db.company.findMany();
  const companyMap = new Map(
    existingCompanies.map((c) => [c.name.toUpperCase().replace(/\s+/g, " ").trim(), c.id])
  );

  const existingClients = await db.client.findMany();
  const clientByPhoneMap = new Map(existingClients.map((c) => [c.phone, c]));

  let clientCounter = existingClients.length;
  let dealCreated = 0;
  let dealUpdated = 0;
  let subformCreated = 0;
  let opsCreated = 0;

  for (const deal of parentDeals) {
    const bdmEmp = resolver.resolve(deal.bdmKey, deal.bdmWorkEmail);
    const dealSubs = subformsByRef.get(deal.importDealRef) || [];
    const dealOps = opsByRef.get(deal.importDealRef) || [];

    // 1. Company lookup / create
    let companyId = companyMap.get(deal.companyUpper);
    if (!companyId) {
      const inferCompanyType = dealOps.find((o) => o.companyType)?.companyType || "PVT LTD";
      const createdCo = await db.company.create({
        data: {
          name: deal.companyName,
          companyType: inferCompanyType,
          createdById: bdmEmp?.id || null,
        },
      });
      companyId = createdCo.id;
      companyMap.set(deal.companyUpper, companyId);
    }

    // 2. Client lookup / create by normalized 10-digit phone
    let clientId: string | null = null;
    if (deal.clientPhone) {
      const existingClient = clientByPhoneMap.get(deal.clientPhone);
      if (existingClient) {
        clientId = existingClient.id;
      } else {
        clientCounter++;
        const clientNumber = `CL-${new Date().getFullYear()}-${String(clientCounter).padStart(4, "0")}`;
        const createdClient = await db.client.create({
          data: {
            clientNumber,
            name: deal.clientName,
            phone: deal.clientPhone,
            email: deal.clientEmail || null,
            companyName: deal.companyName,
            companyId,
            assignedEmployeeId: bdmEmp?.id || null,
            createdById: bdmEmp?.id || null,
          },
        });
        clientByPhoneMap.set(deal.clientPhone, createdClient);
        clientId = createdClient.id;
      }
    }

    const stageInfo = mapDealStage(deal.beSaasStage);
    const legalStatus = mapLegalStatus(deal.legalStatusRaw);

    const dealNotesParts = [
      `Zoho Nov-2026 Migration`,
      `Ref: ${deal.importDealRef}`,
      deal.primaryZohoDealId ? `Primary Zoho ID: ${deal.primaryZohoDealId}` : "",
      deal.paymentStatus ? `Payment: ${deal.paymentStatus}` : "",
      deal.notes || "",
    ].filter(Boolean);

    // 3. Atomic transaction per Parent Deal + Subforms + Child Operations
    await db.$transaction(async (tx) => {
      const existingDeal = await tx.deal.findUnique({
        where: { dealNumber: deal.importDealRef },
        select: { id: true },
      });

      const dealPayload = {
        title: deal.dealName,
        value: new Prisma.Decimal(deal.totalDealAmount.toFixed(2)),
        totalValue: new Prisma.Decimal(deal.totalDealAmount.toFixed(2)),
        subTotal: new Prisma.Decimal(deal.amountWithoutGst.toFixed(2)),
        gstRate: 18.0,
        gstAmount: new Prisma.Decimal(deal.gstAmount.toFixed(2)),
        amountReceived: new Prisma.Decimal(deal.receivedAmount.toFixed(2)),
        amountPending: new Prisma.Decimal(deal.pendingAmount.toFixed(2)),
        stage: stageInfo.prismaStage,
        probability: stageInfo.prismaStage === DealStage.CLOSED_WON ? 1.0 : 0.75,
        companyName: deal.companyName,
        contactName: deal.clientName,
        contactEmail: deal.clientEmail || null,
        contactPhone: deal.clientPhone || null,
        notes: dealNotesParts.join(" | "),
        clientId,
        companyId,
        bookingDate: deal.bookingDate,
        accountsStatus: stageInfo.accountsStatus,
        internalLegalStatus: legalStatus,
        isQualityPassed: stageInfo.isQualityPassed,
        teamType: dealSubs[0]?.teamType || dealOps[0]?.teamType || "Funding",
        assignedEmployeeId: bdmEmp?.id || null,
      };

      let savedDealId: string;
      if (existingDeal) {
        const updated = await tx.deal.update({
          where: { id: existingDeal.id },
          data: dealPayload,
        });
        savedDealId = updated.id;
        dealUpdated++;

        // Clear existing children for clean idempotent replacement when not using --replace-nov26
        await tx.internalOperation.deleteMany({ where: { dealId: savedDealId } });
        await tx.dealService.deleteMany({ where: { dealId: savedDealId } });
      } else {
        const created = await tx.deal.create({
          data: {
            dealNumber: deal.importDealRef,
            ...dealPayload,
          },
        });
        savedDealId = created.id;
        dealCreated++;
      }

      // Create all Tab 2 DealService subform rows & keep FIFO queue per serviceKey
      const subformQueueByServiceKey = new Map<string, string[]>();

      for (const sub of dealSubs) {
        const catalogMatch = serviceCatalogMap.get(sub.normalizedServiceKey);
        const gstRate = sub.gstAmount > 0 ? 18.0 : 0.0;
        const basePrice = sub.withoutGst > 0 ? sub.withoutGst : sub.agreementAmount;
        const receivedGst =
          sub.agreementAmount > 0 && sub.gstAmount > 0
            ? round2((sub.receivedAmount / sub.agreementAmount) * sub.gstAmount)
            : 0;
        const receivedWithoutGst = round2(sub.receivedAmount - receivedGst);

        const subformRemarkParts = [
          sub.paymentType ? `Payment Type: ${sub.paymentType}` : "",
          sub.successFeesPct ? `Success Fees: ${sub.successFeesPct}%` : "",
          sub.amountAfterDisbursement
            ? `Amount After Disbursement: ₹${sub.amountAfterDisbursement}`
            : "",
        ].filter(Boolean);

        const createdSub = await tx.dealService.create({
          data: {
            dealId: savedDealId,
            serviceId: catalogMatch?.id || null,
            serviceName: catalogMatch?.name || sub.serviceName,
            unitPrice: new Prisma.Decimal(basePrice.toFixed(2)),
            quantity: 1,
            gstRate,
            gstAmount: new Prisma.Decimal(sub.gstAmount.toFixed(2)),
            withoutGstAmount: new Prisma.Decimal(sub.withoutGst.toFixed(2)),
            totalPrice: new Prisma.Decimal(sub.agreementAmount.toFixed(2)),
            amountReceived: new Prisma.Decimal(sub.receivedAmount.toFixed(2)),
            receivedGst: new Prisma.Decimal(receivedGst.toFixed(2)),
            receivedWithoutGst: new Prisma.Decimal(receivedWithoutGst.toFixed(2)),
            amountPending: new Prisma.Decimal(sub.pendingAmount.toFixed(2)),
            teamType: sub.teamType,
            legalStatus: mapLegalStatus(sub.internalLegalStatusRaw),
            remarks: subformRemarkParts.join(" | ") || null,
          },
        });

        subformCreated++;
        if (!subformQueueByServiceKey.has(sub.normalizedServiceKey)) {
          subformQueueByServiceKey.set(sub.normalizedServiceKey, []);
        }
        subformQueueByServiceKey.get(sub.normalizedServiceKey)!.push(createdSub.id);
      }

      // Create all Tab 3 Child InternalOperations
      for (let opIdx = 0; opIdx < dealOps.length; opIdx++) {
        const op = dealOps[opIdx];
        const catalogMatch = serviceCatalogMap.get(op.normalizedServiceKey);
        const linkedSubformQueue = subformQueueByServiceKey.get(op.normalizedServiceKey);
        const dealServiceId =
          linkedSubformQueue && linkedSubformQueue.length > 0
            ? linkedSubformQueue.shift()!
            : null;

        const tlEmp = resolver.resolve(op.tlName, op.tlEmail);
        const tmEmp = resolver.resolve(op.tmName, op.tmEmail);
        const ca1Emp = resolver.resolve(op.caCs1Name);
        const ca2Emp = resolver.resolve(op.caCs2Name);

        const { workflowData, stageEmployeeIds } = buildWorkflowData(
          op,
          resolver,
          tlEmp?.id || null,
          tmEmp?.id || null
        );

        const allAssignedSet = new Set<string>();
        [tlEmp?.id, tmEmp?.id, ca1Emp?.id, ca2Emp?.id, ...stageEmployeeIds].forEach(
          (id) => id && allAssignedSet.add(id)
        );
        for (const staffName of op.allAssignedStaffRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)) {
          const staffEmp = resolver.resolve(staffName);
          if (staffEmp) allAssignedSet.add(staffEmp.id);
        }

        const opStageInfo = mapChildOperationStatus(op);
        const operationNumber = `OP-${deal.importDealRef}-${String(opIdx + 1).padStart(2, "0")}`;

        await tx.internalOperation.create({
          data: {
            operationNumber,
            dealId: savedDealId,
            dealServiceId,
            serviceId: catalogMatch?.id || null,
            serviceName: catalogMatch?.name || op.serviceName,
            teamType: op.teamType,
            stage: opStageInfo.stage,
            internalStage: opStageInfo.internalStage,
            status: opStageInfo.status,
            assignedTlId: tlEmp?.id || null,
            assignedTmId: tmEmp?.id || null,
            caCs1Id: ca1Emp?.id || null,
            caCs2Id: ca2Emp?.id || null,
            assignedEmployeeIds: Array.from(allAssignedSet),
            workflowData: workflowData as Prisma.InputJsonValue,
            projectAssignDate: op.projectAssignDate,
            applicationId: op.applicationId,
            applicationPassword: op.applicationPassword,
            incubatorName: op.incubatorName,
            completionDate:
              opStageInfo.stage === OperationStage.QUALITY
                ? parseExcelDate(op.applicationDate) || deal.bookingDate || new Date()
                : null,
          },
        });
        opsCreated++;
      }
    });
  }

  // Step C: Post-Commit PostgreSQL Integrity & Financial Sum Verification
  const [dbAgg, orphanByDealOpsCount] = await Promise.all([
    db.deal.aggregate({
      where: { dealNumber: { startsWith: "NOV26-" } },
      _count: { id: true },
      _sum: {
        totalValue: true,
        subTotal: true,
        gstAmount: true,
        amountReceived: true,
        amountPending: true,
      },
    }),
    db.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS count
      FROM internal_operations io
      LEFT JOIN deals d ON d.id = io."dealId"
      WHERE io."operationNumber" LIKE 'OP-NOV26-%' AND d.id IS NULL
    `,
  ]);

  const orphanOpsCount = Number(orphanByDealOpsCount[0]?.count ?? 0);

  console.log("\n=== COMMIT COMPLETE & VERIFIED ===");
  console.log({
    dealCreated,
    dealUpdated,
    subformCreated,
    opsCreated,
    orphanOpsCount,
    dbNov26DealsCount: dbAgg._count.id,
    dbTotalValueSum: Number(dbAgg._sum.totalValue || 0).toFixed(2),
    dbWithoutGstSum: Number(dbAgg._sum.subTotal || 0).toFixed(2),
    dbGstAmountSum: Number(dbAgg._sum.gstAmount || 0).toFixed(2),
    dbReceivedAmountSum: Number(dbAgg._sum.amountReceived || 0).toFixed(2),
    dbPendingAmountSum: Number(dbAgg._sum.amountPending || 0).toFixed(2),
  });
}

main()
  .catch((err) => {
    console.error("\nMigration Error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
