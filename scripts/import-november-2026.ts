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
 * Editable mapping from ambiguous or abbreviated Zoho names (lowercased)
 * directly to a target Employee's workEmail in PostgreSQL.
 * Populate this dictionary after reviewing `--dry-run` output before `--commit`.
 */
export const EMPLOYEE_EMAIL_OVERRIDES: Record<string, string> = {
  "ABHISHEK PRAJAPATI": "abhishek@bharat-edge.com",
  "Abhi Prajapati": "abhishek@bharat-edge.com",
  "Muliyashiya": "ajit@bharat-edge.com",
  "Trivedi": "vraj@bharat-edge.com",

  // Confirm which Sales account should own each first-name-only BDM:
  "Abhishek": "abhishekr@bharat-edge.com",     // or "abhishekp@bharat-edge.com"
  "abhishek": "abhishekr@bharat-edge.com",     // or "abhishekp@bharat-edge.com"
  "Monika": "monika@bharat-edge.com",          // or "monikag@bharat-edge.com"
  "Shubham": "shubhamj@bharat-edge.com",       // or "subham@bharat-edge.com"
  "Rahul": "rahulandani@bharat-edge.com",      // or "rahuljain@bharat-edge.com"
};

/**
 * Canonical Zoho abbreviation -> full employee name normalization map (case-insensitive).
 */
export const EMPLOYEE_CANONICAL_ALIASES: Record<string, string> = {
  "pratham": "Pratham Chouhan",
  "pratham kantilal chouhan": "Pratham Chouhan",
  "sujal": "Sujal Patel",
  "ankit": "Ankit Adarsh",
  "vineet": "Vineet Goswami",
  "hitesh": "Hitesh Sharad",
  "abhi prajapati": "Abhishek Prajapati",
  "shreya tolia": "Shreya Jatin Tolia",
  "jatin rupwat": "Jatin Rupawat",
  "charmi": "Charmi Tanna",
  "muskan": "Muskan Jain",
  "vrunda u fadadu": "Vrunda Fadadu",
  "akash kushwaha": "Akash Kushwaha",
};

interface DbEmployeeEntry {
  id: string;
  fullName: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
}

interface RawDealRow {
  rowNum: number;
  stage: string;
  bookingDate: string;
  employee: string;
  schema: string;
  internalTeamType: string;
  projectsAssignDate: string;
  operationStages: string;
  operationTl: string;
  operationTm: string;
  dealName: string;
  companyName: string;
  clientEmail: string;
  clientPhone: string;
  dprCreators: string;
  dprDate: string;
  dprStatus: string;
  financeCreators: string;
  financeDate: string;
  financeStatus: string;
  applicationSubmitters: string;
  applicationDate: string;
  applicationStatus: string;
  idOfApplication: string;
  password: string;
  incubatorName: string;
}

interface RawOpRow {
  rowNum: number;
  recordId: string;
  serviceName: string;
  tag: string;
  parentDealId: string;
  parentDealName: string;
  teamLeader: string;
  teamMember: string;
  caCs1: string;
  caCs2: string;
  teamType: string;
  operationStage: string;
  stages: string;
  companyType: string;
  afterAllocation: string;
  docCollectionName: string;
  docCollectionDate: string;
  docCollectionStatus: string;
  dprName: string;
  dprDate: string;
  dprStatus: string;
  financeName: string;
  financeDate: string;
  financeStatus: string;
  appSubName: string;
  appSubDate: string;
  appSubStatus: string;
  portalUserId: string;
  portalPassword: string;
  appRegNumber: string;
  nameAppName: string;
  nameAppDate: string;
  nameAppStatus: string;
  nameAppApproved: string;
  dscName: string;
  dscDate: string;
  dscStatus: string;
  finalFilingName: string;
  finalFilingDate: string;
  finalFilingStatus: string;
  boardResName: string;
  boardResDate: string;
  boardResStatus: string;
  directorItrName: string;
  directorItrDate: string;
  directorItrStatus: string;
  directorItrDocCol: string;
  directorItrFileReq: string;
}

interface MergedChildOperation {
  dealGroupKey: string;
  serviceName: string;
  normalizedServiceKey: string;
  teamType: "Incorporation" | "Compliance" | "Funding" | "Certification" | "Digital Marketing";
  beStage: OperationStage;
  internalStage: string;
  status: string;
  projectAssignDate: Date | null;
  tlName: string;
  tmName: string;
  caCs1Name: string;
  caCs2Name: string;
  applicationId: string | null;
  applicationPassword: string | null;
  incubatorName: string | null;
  completionDate: Date | null;
  workflowData: Record<string, any>;
  sourceOrigin: "DEALS_ONLY" | "OPS_ONLY" | "MERGED";
  involvedNames: string[];
}

interface ConsolidatedParentDeal {
  groupKey: string;
  dealNumber: string;
  companyName: string;
  companyUpper: string;
  bookingDateStr: string;
  bookingDate: Date | null;
  dealNames: string[];
  dealTitle: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  bdmName: string;
  beDealStage: "Sales" | "Legal" | "Operation" | "Quality";
  prismaStage: DealStage;
  accountsStatus: string;
  internalLegalStatus: LegalStatus;
  isQualityPassed: boolean;
  companyType: string;
  children: MergedChildOperation[];
}

function cleanStr(val: unknown): string {
  return String(val ?? "").replace(/\u00A0/g, " ").trim();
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

function extractCompanyFromDealName(dealName: string): string {
  // Strip trailing (DL-xxxx) or (107847...) Zoho IDs and optional duplicate title suffix
  let s = cleanStr(dealName);
  s = s.replace(/\s*\((?:DL-\d+|\d{12,25})\)\s*$/i, "").trim();
  // Remove second duplicated part if "Company - Contact" -> prefer part before " - " if non-empty
  if (s.includes(" - ")) {
    const firstPart = s.split(" - ")[0].trim();
    if (firstPart) return firstPart;
  }
  return s;
}

function extractZohoDealId(text: string): string | null {
  const m = cleanStr(text).match(/\((\d{15,25})\)/);
  return m ? m[1] : null;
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

function mapOperationStage(
  rawOpStage: string,
  rawQualityStages: string
): { beStage: OperationStage; internalStage: string; status: string } {
  const qs = cleanStr(rawQualityStages).toLowerCase();
  const os = cleanStr(rawOpStage).toLowerCase();

  if (qs === "quality" || os === "quality") {
    return { beStage: OperationStage.QUALITY, internalStage: "Closed Won", status: "Approved" };
  }
  if (os.includes("stage 7") || os.includes("application submitted")) {
    return { beStage: OperationStage.OPERATION, internalStage: "Closed Won", status: "Filed" };
  }
  if (os.includes("ineligible")) {
    return { beStage: OperationStage.OPERATION, internalStage: "Ineligible", status: "Ineligible" };
  }
  if (os.includes("transfer")) {
    return { beStage: OperationStage.OPERATION, internalStage: "Transfer", status: "Transfer" };
  }
  if (os.includes("stage 6")) {
    return { beStage: OperationStage.OPERATION, internalStage: "Hold", status: "Hold" };
  }
  if (os.includes("stage 5")) {
    return { beStage: OperationStage.OPERATION, internalStage: "Final Filing", status: "In-process" };
  }
  if (os.includes("stage 2") || os.includes("incorporation pending")) {
    return {
      beStage: OperationStage.OPERATION,
      internalStage: "Incorporation Pending",
      status: "Pending",
    };
  }
  // Stage 1 / Document pending from client / Stage 3 / Stage 4 / blank
  return {
    beStage: OperationStage.OPERATION,
    internalStage: "Doc Collection",
    status: "In-process",
  };
}

function mapZohoDealStage(rawStage: string): "Sales" | "Legal" | "Operation" | "Quality" {
  const s = cleanStr(rawStage).toLowerCase();
  if (s === "quality") return "Quality";
  if (s.includes("operation")) return "Operation";
  if (s === "legal") return "Legal";
  return "Sales";
}

function parseTagField(tagRaw: string): {
  tm: string;
  caCs1: string;
  caCs2: string;
} {
  const result = { tm: "", caCs1: "", caCs2: "" };
  const raw = cleanStr(tagRaw);
  if (!raw) return result;

  const segments = raw.split(",").map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const tmMatch = seg.match(/^TM\s*:\s*(.+)$/i);
    if (tmMatch) {
      result.tm = tmMatch[1].trim();
      continue;
    }
    const ca1Match = seg.match(/^CA\/CS\s*1\s*:\s*(.+)$/i);
    if (ca1Match) {
      result.caCs1 = ca1Match[1].trim();
      continue;
    }
    const ca2Match = seg.match(/^CA\/CS\s*2\s*:\s*(.+)$/i);
    if (ca2Match) {
      result.caCs2 = ca2Match[1].trim();
      continue;
    }
  }
  return result;
}

function resolveFilePath(candidates: string[]): string {
  for (const rel of candidates) {
    const abs = path.resolve(process.cwd(), rel);
    if (fs.existsSync(abs)) return abs;
  }
  throw new Error(`Migration file not found. Checked: ${candidates.join(", ")}`);
}

class EmployeeResolver {
  private byEmail = new Map<string, DbEmployeeEntry>();
  private byFullName = new Map<string, DbEmployeeEntry[]>();
  private byFirstName = new Map<string, DbEmployeeEntry[]>();

  public resolvedLog = new Map<string, DbEmployeeEntry>();
  public unresolvedNames = new Set<string>();
  public ambiguousMap = new Map<string, DbEmployeeEntry[]>();

  constructor(employees: DbEmployeeEntry[]) {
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
  }

  resolve(rawName?: string | null): DbEmployeeEntry | null {
    const clean = cleanStr(rawName).replace(/\s+/g, " ");
    if (!clean) return null;

    const lowerRaw = clean.toLowerCase();

    // 1. Explicit email override dictionary
    const overrideEmail = EMPLOYEE_EMAIL_OVERRIDES[lowerRaw];
    if (overrideEmail) {
      const matched = this.byEmail.get(overrideEmail.toLowerCase().trim());
      if (matched) {
        this.resolvedLog.set(clean, matched);
        return matched;
      }
    }

    // 2. Canonical Zoho alias expansion
    const aliased = EMPLOYEE_CANONICAL_ALIASES[lowerRaw] || clean;
    const aliasedLower = aliased.toLowerCase().trim();

    // 2b. Check email override on aliased name too
    const aliasedOverrideEmail = EMPLOYEE_EMAIL_OVERRIDES[aliasedLower];
    if (aliasedOverrideEmail) {
      const matched = this.byEmail.get(aliasedOverrideEmail.toLowerCase().trim());
      if (matched) {
        this.resolvedLog.set(clean, matched);
        return matched;
      }
    }

    // 3. Exact case-insensitive full name match
    const fullMatches = this.byFullName.get(aliasedLower);
    if (fullMatches && fullMatches.length === 1) {
      this.resolvedLog.set(clean, fullMatches[0]);
      return fullMatches[0];
    }
    if (fullMatches && fullMatches.length > 1) {
      this.ambiguousMap.set(clean, fullMatches);
      return null;
    }

    // 4. Unambiguous first-name match (when input is single token or aliased didn't match full)
    const firstToken = aliasedLower.split(" ")[0];
    const firstMatches = this.byFirstName.get(firstToken);
    if (firstMatches && firstMatches.length === 1) {
      this.resolvedLog.set(clean, firstMatches[0]);
      return firstMatches[0];
    }
    if (firstMatches && firstMatches.length > 1) {
      this.ambiguousMap.set(clean, firstMatches);
      return null;
    }

    this.unresolvedNames.add(aliased);
    return null;
  }
}

function isEmptyAutoStub(op: RawOpRow): boolean {
  const tag = parseTagField(op.tag);
  const hasAnyPeople = Boolean(
    op.teamLeader || op.teamMember || tag.tm || tag.caCs1 || tag.caCs2 || op.caCs1 || op.caCs2
  );
  const nameLower = op.serviceName.toLowerCase().trim();
  return (
    !hasAnyPeople &&
    (nameLower === "business advisory" || nameLower === "resubmission")
  );
}

function buildWorkflowData(params: {
  teamType: "Incorporation" | "Compliance" | "Funding" | "Certification" | "Digital Marketing";
  dealRow?: RawDealRow;
  opRow?: RawOpRow;
  resolver: EmployeeResolver;
  tlId: string | null;
  tmId: string | null;
}): { workflowData: Record<string, any>; stageEmployeeIds: string[] } {
  const { teamType, dealRow, opRow, resolver, tlId, tmId } = params;
  const stageEmployeeIds = new Set<string>();

  const resolveStageEmp = (name?: string | null): string => {
    const emp = resolver.resolve(name);
    if (emp) {
      stageEmployeeIds.add(emp.id);
      return emp.id;
    }
    return "";
  };

  const wf: Record<string, any> = {
    companyType: opRow?.companyType || "PVT LTD",
    afterAllocation: opRow?.afterAllocation || "No",
  };

  const docColEmpId = resolveStageEmp(opRow?.docCollectionName) || tmId || tlId || "";
  const docColDate = opRow?.docCollectionDate || "";
  const docColStatus = opRow?.docCollectionStatus || "Pending";

  const dprEmpId = resolveStageEmp(opRow?.dprName || dealRow?.dprCreators);
  const dprDate = opRow?.dprDate || dealRow?.dprDate || "";
  const dprStatus = opRow?.dprStatus || dealRow?.dprStatus || "Pending";

  const finEmpId = resolveStageEmp(opRow?.financeName || dealRow?.financeCreators);
  const finDate = opRow?.financeDate || dealRow?.financeDate || "";
  const finStatus = opRow?.financeStatus || dealRow?.financeStatus || "Pending";

  const appEmpId = resolveStageEmp(opRow?.appSubName || dealRow?.applicationSubmitters);
  const appDate = opRow?.appSubDate || dealRow?.applicationDate || "";
  const appStatus = dealRow?.applicationStatus || opRow?.appSubStatus || "Pending";
  const portalId = opRow?.portalUserId || dealRow?.idOfApplication || "";
  const portalPassword = opRow?.portalPassword || dealRow?.password || "";
  const registrationNumber = opRow?.appRegNumber || "";

  if (teamType === "Funding") {
    wf.docCollection = {
      employeeId: docColEmpId,
      date: docColDate,
      status: docColStatus,
    };
    wf.dprPitchDeck = {
      employeeId: dprEmpId,
      date: dprDate,
      status: dprStatus,
    };
    wf.finance = {
      employeeId: finEmpId,
      date: finDate,
      status: finStatus,
    };
    wf.applicationSubmission = {
      employeeId: appEmpId,
      date: appDate,
      status: appStatus,
      portalId,
      portalPassword,
      registrationNumber,
    };
  } else if (teamType === "Certification") {
    wf.docCollectionDsc = {
      employeeId: docColEmpId,
      date: docColDate,
      status: docColStatus,
    };
    wf.finalApplication = {
      employeeId: appEmpId,
      date: appDate,
      status: appStatus,
    };
    if (portalId || portalPassword || registrationNumber) {
      wf.applicationSubmission = {
        employeeId: appEmpId,
        date: appDate,
        status: appStatus,
        portalId,
        portalPassword,
        registrationNumber,
      };
    }
  } else if (teamType === "Incorporation") {
    wf.docCollection = {
      employeeId: docColEmpId,
      date: docColDate,
      status: docColStatus,
    };
    wf.nameApplication = {
      employeeId: resolveStageEmp(opRow?.nameAppName),
      approvedName: opRow?.nameAppApproved || "",
      date: opRow?.nameAppDate || "",
      status: opRow?.nameAppStatus || "In-process",
      resubmissions: [],
    };
    wf.dscCreation = {
      employeeId: resolveStageEmp(opRow?.dscName),
      date: opRow?.dscDate || "",
      status: opRow?.dscStatus || "Pending",
    };
    wf.finalFiling = {
      employeeId: resolveStageEmp(opRow?.finalFilingName),
      date: opRow?.finalFilingDate || "",
      status: opRow?.finalFilingStatus || "Pending",
      resubmissions: [],
    };
    wf.boardResolution = {
      employeeId: resolveStageEmp(opRow?.boardResName),
      date: opRow?.boardResDate || "",
      status: opRow?.boardResStatus || "Pending",
    };
  } else if (teamType === "Compliance") {
    wf.docCollection = {
      employeeId: docColEmpId,
      date: docColDate,
      status: docColStatus,
    };
    wf.directorItr = {
      employeeId: resolveStageEmp(opRow?.directorItrName),
      date: opRow?.directorItrDate || "",
      status: opRow?.directorItrStatus || "Pending",
      fileRequired: opRow?.directorItrFileReq || "Yes",
      docCollection: opRow?.directorItrDocCol || "Pending",
    };
    wf.accounting = {
      employeeId: resolveStageEmp(opRow?.nameAppName),
      date: opRow?.nameAppDate || "",
      status: opRow?.nameAppStatus || "Pending",
      docCollection: "Pending",
    };
    wf.audit = {
      employeeId: resolveStageEmp(opRow?.boardResName),
      date: opRow?.boardResDate || "",
      status: opRow?.boardResStatus || "Pending",
      docCollection: "Pending",
    };
    wf.companyItr = {
      employeeId: resolveStageEmp(opRow?.directorItrName),
      date: opRow?.directorItrDate || "",
      status: opRow?.directorItrStatus || "Pending",
    };
  } else {
    wf.serviceScope = {
      employeeId: docColEmpId,
      date: docColDate,
      status: docColStatus,
      serviceTrack: "Website",
    };
    wf.executionTracker = {
      employeeId: appEmpId,
      date: appDate,
      status: appStatus,
    };
    wf.socialMediaCalendar = [];
  }

  return { workflowData: wf, stageEmployeeIds: Array.from(stageEmployeeIds) };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isCommit = args.has("--commit");
  const isDryRun = !isCommit || args.has("--dry-run");
  const allowUnmapped = args.has("--allow-unmapped");

  const dealsFilePath = resolveFilePath([
    "migration-data/Deals_2026_12_01_2.xlsx",
    "migration-data/Deals_2026_12_01.xlsx",
  ]);
  const opsFilePath = resolveFilePath([
    "migration-data/Operation_Internal_CRM_2026_12_01.xlsx",
  ]);

  console.log(`\n=== BharatEdge November 2026 Migration (${isDryRun ? "DRY-RUN" : "COMMIT"}) ===`);
  console.log(`Deals file: ${dealsFilePath}`);
  console.log(`Ops file:   ${opsFilePath}`);

  // 1. Load DB lookup maps once at startup
  const [dbEmployees, dbServices] = await Promise.all([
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
  ]);

  const resolver = new EmployeeResolver(
    dbEmployees.map((e) => ({
      id: e.id,
      firstName: e.firstName,
      lastName: e.lastName,
      fullName: `${e.firstName} ${e.lastName}`.replace(/\s+/g, " ").trim(),
      workEmail: e.workEmail,
      department: e.department,
    }))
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

  // 2. Parse Excel Sheets
  const rawDealsJson = XLSX.utils.sheet_to_json<Record<string, any>>(
    XLSX.readFile(dealsFilePath).Sheets["Sheet0"],
    { defval: "" }
  );
  const rawOpsJson = XLSX.utils.sheet_to_json<Record<string, any>>(
    XLSX.readFile(opsFilePath).Sheets["Sheet0"],
    { defval: "" }
  );

  const dealRows: RawDealRow[] = rawDealsJson.map((r, idx) => {
    const dealName = cleanStr(r["Deal Name"]);
    let companyName = cleanStr(r["Company name"]);
    if (!companyName) {
      companyName = extractCompanyFromDealName(dealName);
    }

    let schema = cleanStr(r["Schema"]);
    if (!schema && dealName.toUpperCase().includes("KADAM SADI CENTER")) {
      schema = "GUJARAT SAMRIDDHI YOJANA";
    }

    return {
      rowNum: idx + 2,
      stage: cleanStr(r["Stage"]),
      bookingDate: formatDateIso(parseExcelDate(r["Booking date"])) || cleanStr(r["Booking date"]),
      employee: cleanStr(r["Employee"]),
      schema,
      internalTeamType: cleanStr(r["Internal team type"]),
      projectsAssignDate:
        formatDateIso(parseExcelDate(r["Projects assign date"])) ||
        cleanStr(r["Projects assign date"]),
      operationStages: cleanStr(r["Operation stages"]),
      operationTl: cleanStr(r["Operation team leader"]),
      operationTm: cleanStr(r["Operation team member"]),
      dealName,
      companyName,
      clientEmail: cleanStr(r["Client Email address"]).toLowerCase(),
      clientPhone: normalizePhone10(cleanStr(r["Client contact detail"])),
      dprCreators: cleanStr(r["DPR creators"]),
      dprDate: formatDateIso(parseExcelDate(r["DPR date"])) || cleanStr(r["DPR date"]),
      dprStatus: cleanStr(r["DPR status"]),
      financeCreators: cleanStr(r["Finance creators"]),
      financeDate: formatDateIso(parseExcelDate(r["Finance date"])) || cleanStr(r["Finance date"]),
      financeStatus: cleanStr(r["Finance status"]),
      applicationSubmitters: cleanStr(r["Application submitters"]),
      applicationDate:
        formatDateIso(parseExcelDate(r["Application date"])) || cleanStr(r["Application date"]),
      applicationStatus: cleanStr(r["Application status"]),
      idOfApplication: cleanStr(r["ID of application"]),
      password: cleanStr(r["Password"]),
      incubatorName: cleanStr(r["Incubator name"]),
    };
  });

  const opRows: RawOpRow[] = rawOpsJson.map((r, idx) => ({
    rowNum: idx + 2,
    recordId: cleanStr(r["Record Id"]),
    serviceName: cleanStr(r["{0} Name"]),
    tag: cleanStr(r["Tag"]),
    parentDealId: cleanStr(r["Parent Record / Deal.id"]).replace(/^zcrm_/i, ""),
    parentDealName: cleanStr(r["Parent Record / Deal"]),
    teamLeader: cleanStr(r["Team Leader (TL)"]),
    teamMember: cleanStr(r["Team Member (TM)"]),
    caCs1: cleanStr(r["CA/CS 1"]),
    caCs2: cleanStr(r["CA/CS 2"]),
    teamType: cleanStr(r["Team Type"]),
    operationStage: cleanStr(r["Operation Stage"]),
    stages: cleanStr(r["Stages"]),
    companyType: cleanStr(r["Company Type"]),
    afterAllocation: cleanStr(r["After Allocation Workflow"]),
    docCollectionName: cleanStr(r["Doc collection name-I/C"]),
    docCollectionDate:
      formatDateIso(parseExcelDate(r["Doc collection Date-I/C"])) ||
      cleanStr(r["Doc collection Date-I/C"]),
    docCollectionStatus: cleanStr(r["Doc collection status-I/C"]),
    dprName: cleanStr(r["DPR / Pitch deck creation/INC name"]),
    dprDate:
      formatDateIso(parseExcelDate(r["DPR / Pitch deck creation/INC Date"])) ||
      cleanStr(r["DPR / Pitch deck creation/INC Date"]),
    dprStatus: cleanStr(r["DPR / Pitch deck creation/INC status"]),
    financeName: cleanStr(r["Finance / Projected Financials/Form 3 name-I/C"]),
    financeDate:
      formatDateIso(parseExcelDate(r["Finance / Projected Financials/Form 3 Date-I/C"])) ||
      cleanStr(r["Finance / Projected Financials/Form 3 Date-I/C"]),
    financeStatus: cleanStr(r["Finance / Projected Financials/Form 3 Status-I/C"]),
    appSubName: cleanStr(r["Application submission/LLP agreement preparation name"]),
    appSubDate:
      formatDateIso(
        parseExcelDate(r["Application submission  Submission/LLP agreement preparation Date"])
      ) || cleanStr(r["Application submission  Submission/LLP agreement preparation Date"]),
    appSubStatus: cleanStr(r["Application submission/LLP agreement preparation status"]),
    portalUserId: cleanStr(r["Application submission Portal User ID"]),
    portalPassword: cleanStr(r["Application submission Portal Password"]),
    appRegNumber: cleanStr(r["Application registration number"]),
    nameAppName: cleanStr(r["Name Application/Accounting name"]),
    nameAppDate:
      formatDateIso(parseExcelDate(r["Name Application/Accounting date"])) ||
      cleanStr(r["Name Application/Accounting date"]),
    nameAppStatus: cleanStr(r["Name Application/Accounting status"]),
    nameAppApproved: cleanStr(r["Name Application approved name"]),
    dscName: cleanStr(r["DSC Creation name"]),
    dscDate: formatDateIso(parseExcelDate(r["DSC Creation Date"])) || cleanStr(r["DSC Creation Date"]),
    dscStatus: cleanStr(r["DSC Creation status"]),
    finalFilingName: cleanStr(r["Final Filing name"]),
    finalFilingDate:
      formatDateIso(parseExcelDate(r["Final Filing Date"])) || cleanStr(r["Final Filing Date"]),
    finalFilingStatus: cleanStr(r["Final Filing status"]),
    boardResName: cleanStr(r["Board Resolution/Audit name"]),
    boardResDate:
      formatDateIso(parseExcelDate(r["Board Resolution/Audit Date"])) ||
      cleanStr(r["Board Resolution/Audit Date"]),
    boardResStatus: cleanStr(r["Board Resolution/Audit status"]),
    directorItrName: cleanStr(r["Director ITR/Company ITR name"]),
    directorItrDate:
      formatDateIso(parseExcelDate(r["Director ITR/Company ITR Date"])) ||
      cleanStr(r["Director ITR/Company ITR Date"]),
    directorItrStatus: cleanStr(r["Director ITR/Company ITR status"]),
    directorItrDocCol: cleanStr(r["Director ITR Doc collection"]),
    directorItrFileReq: cleanStr(r["Director ITR File required"]),
  }));

  // 3. Group Flat Deals into Consolidated Parent Deals by (UPPER(Company Name) + Booking Date)
  const groupedDealsMap = new Map<string, RawDealRow[]>();
  const duplicateRowWarnings: string[] = [];

  for (const row of dealRows) {
    const compUpper = row.companyName.toUpperCase().replace(/\s+/g, " ").trim();
    const key = `${compUpper}::${row.bookingDate}`;
    if (!groupedDealsMap.has(key)) {
      groupedDealsMap.set(key, []);
    }
    groupedDealsMap.get(key)!.push(row);
  }

  // Index Parent Deal Groups by Deal Name & 19-digit Zoho Deal ID for Operation_Internal_CRM matching
  const dealNameToGroupKey = new Map<string, string>();
  const dealIdToGroupKey = new Map<string, string>();

  for (const [groupKey, rows] of groupedDealsMap.entries()) {
    for (const r of rows) {
      if (r.dealName) {
        dealNameToGroupKey.set(r.dealName.toLowerCase(), groupKey);
        const zId = extractZohoDealId(r.dealName);
        if (zId) dealIdToGroupKey.set(zId, groupKey);
      }
    }
  }

  // Match Operation_Internal_CRM rows against November Parent Deals
  const opsByGroupKey = new Map<string, RawOpRow[]>();
  let skippedBlankParentOps = 0;
  let skippedOutOfMonthOps = 0;
  let unmatchedWithActiveWork = 0;
  let matchedOpsCount = 0;

  for (const op of opRows) {
    if (!op.parentDealName) {
      skippedBlankParentOps++;
      continue;
    }

    const groupKey =
      dealNameToGroupKey.get(op.parentDealName.toLowerCase()) ||
      (op.parentDealId ? dealIdToGroupKey.get(op.parentDealId) : undefined);

    if (!groupKey) {
      skippedOutOfMonthOps++;
      const tag = parseTagField(op.tag);
      if (op.teamLeader || op.teamMember || tag.tm || tag.caCs1 || tag.caCs2) {
        unmatchedWithActiveWork++;
      }
      continue;
    }

    matchedOpsCount++;
    if (!opsByGroupKey.has(groupKey)) opsByGroupKey.set(groupKey, []);
    opsByGroupKey.get(groupKey)!.push(op);
  }

  // Sort Parent Deal Groups deterministically for NOV26-001..N numbering
  const sortedGroupEntries = Array.from(groupedDealsMap.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  );

  const consolidatedDeals: ConsolidatedParentDeal[] = [];

  for (let gIdx = 0; gIdx < sortedGroupEntries.length; gIdx++) {
    const [groupKey, rows] = sortedGroupEntries[gIdx];
    const dealNumber = `NOV26-${String(gIdx + 1).padStart(3, "0")}`;

    // Backfill BDM across sibling rows
    const bdmName = rows.find((r) => r.employee)?.employee || "";
    const firstRow = rows[0];
    const companyUpper = firstRow.companyName.toUpperCase().replace(/\s+/g, " ").trim();
    const clientEmail = rows.find((r) => r.clientEmail)?.clientEmail || "";
    const clientPhone = rows.find((r) => r.clientPhone)?.clientPhone || "";

    // Infer contact/client display name cleanly
    let clientName = firstRow.companyName;
    for (const r of rows) {
      const parts = r.dealName.replace(/\s*\([^)]*\)\s*$/g, "").split(" - ");
      if (parts.length >= 2 && parts[1].trim() && !parts[1].trim().startsWith("QT-")) {
        clientName = parts[1].trim();
        break;
      }
    }

    // Determine Parent Deal Stage (Quality only if ALL rows are Quality; else Operation if any Operation; else Legal; else Sales)
    const mappedDealRowStages = rows.map((r) => mapZohoDealStage(r.stage));
    const matchedOpsForDeal = opsByGroupKey.get(groupKey) || [];
    const hasQualityOp = matchedOpsForDeal.some((o) => o.stages.toLowerCase() === "quality");

    let beDealStage: "Sales" | "Legal" | "Operation" | "Quality";
    if (mappedDealRowStages.every((s) => s === "Quality")) {
      beDealStage = "Quality";
    } else if (
      mappedDealRowStages.some((s) => s === "Operation" || s === "Quality") ||
      matchedOpsForDeal.length > 0
    ) {
      beDealStage =
        hasQualityOp && mappedDealRowStages.every((s) => s === "Quality")
          ? "Quality"
          : "Operation";
    } else if (mappedDealRowStages.some((s) => s === "Legal")) {
      beDealStage = "Legal";
    } else {
      beDealStage = "Sales";
    }

    const prismaStage =
      beDealStage === "Sales" ? DealStage.NEGOTIATION : DealStage.CLOSED_WON;
    const accountsStatus =
      beDealStage === "Quality"
        ? "QUALITY"
        : beDealStage === "Operation"
          ? "SENT_TO_OPERATION"
          : beDealStage === "Legal"
            ? "SENT_TO_LEGAL"
            : "ACCOUNTS_VERIFIED";
    const internalLegalStatus =
      beDealStage === "Operation" || beDealStage === "Quality"
        ? LegalStatus.RECEIVED
        : beDealStage === "Legal"
          ? LegalStatus.IN_PROGRESS
          : LegalStatus.PENDING;

    // Collect Deal-side service rows & detect exact duplicates inside Deals sheet
    const dealServiceMap = new Map<string, RawDealRow>();
    const dealRowsByServiceSig = new Map<string, number>();

    for (const r of rows) {
      if (!r.schema) continue;
      const sKey = normalizeServiceKey(r.schema);
      dealRowsByServiceSig.set(sKey, (dealRowsByServiceSig.get(sKey) || 0) + 1);
      if (!dealServiceMap.has(sKey)) {
        dealServiceMap.set(sKey, r);
      } else {
        // Merge if sibling duplicate has richer TL/TM/app fields
        const prev = dealServiceMap.get(sKey)!;
        dealServiceMap.set(sKey, {
          ...prev,
          operationTl: prev.operationTl || r.operationTl,
          operationTm: prev.operationTm || r.operationTm,
          dprCreators: prev.dprCreators || r.dprCreators,
          dprDate: prev.dprDate || r.dprDate,
          dprStatus: prev.dprStatus || r.dprStatus,
          financeCreators: prev.financeCreators || r.financeCreators,
          financeDate: prev.financeDate || r.financeDate,
          financeStatus: prev.financeStatus || r.financeStatus,
          applicationSubmitters: prev.applicationSubmitters || r.applicationSubmitters,
          applicationDate: prev.applicationDate || r.applicationDate,
          applicationStatus: prev.applicationStatus || r.applicationStatus,
          idOfApplication: prev.idOfApplication || r.idOfApplication,
          password: prev.password || r.password,
          incubatorName: prev.incubatorName || r.incubatorName,
          projectsAssignDate: prev.projectsAssignDate || r.projectsAssignDate,
        });
      }
    }

    for (const [sKey, count] of dealRowsByServiceSig.entries()) {
      if (count > 1) {
        duplicateRowWarnings.push(
          `${firstRow.companyName} (${firstRow.bookingDate}): ${count} identical/duplicate Deals rows for "${sKey}" merged into 1 child record`
        );
      }
    }

    // Collect Ops-side rows for this Parent Deal
    const opsServiceMap = new Map<string, RawOpRow>();
    const nonStubOps = matchedOpsForDeal.filter((o) => o.serviceName);
    const hasNamedRealService =
      dealServiceMap.size > 0 || nonStubOps.some((o) => !isEmptyAutoStub(o));

    for (const op of nonStubOps) {
      if (hasNamedRealService && isEmptyAutoStub(op)) {
        continue;
      }
      const sKey = normalizeServiceKey(op.serviceName);
      if (!opsServiceMap.has(sKey)) {
        opsServiceMap.set(sKey, op);
      } else {
        const prev = opsServiceMap.get(sKey)!;
        const prevScore =
          (prev.teamLeader ? 2 : 0) + (prev.tag ? 2 : 0) + (prev.stages ? 1 : 0);
        const curScore =
          (op.teamLeader ? 2 : 0) + (op.tag ? 2 : 0) + (op.stages ? 1 : 0);
        if (curScore > prevScore) {
          opsServiceMap.set(sKey, op);
        }
      }
    }

    // Merge per (Parent Deal + Normalized Service Name)
    const allServiceKeys = new Set<string>([
      ...dealServiceMap.keys(),
      ...opsServiceMap.keys(),
    ]);

    const children: MergedChildOperation[] = [];
    for (const sKey of allServiceKeys) {
      const dRow = dealServiceMap.get(sKey);
      const oRow = opsServiceMap.get(sKey);
      const tag = oRow ? parseTagField(oRow.tag) : { tm: "", caCs1: "", caCs2: "" };

      const displayServiceName =
        dRow?.schema || oRow?.serviceName || "Business Advisory";

      // Prioritize richer / more advanced data across both sources
      const teamType = mapTeamType(oRow?.teamType || dRow?.internalTeamType);

      const dStageMapped = dRow ? mapOperationStage(dRow.operationStages, "") : null;
      const oStageMapped = oRow ? mapOperationStage(oRow.operationStage, oRow.stages) : null;

      // Never let default "Doc Collection" auto-stub overwrite Stage 5/7/Quality from Deals sheet
      let finalStageInfo = oStageMapped || dStageMapped || {
        beStage: OperationStage.OPERATION,
        internalStage: "Doc Collection",
        status: "In-process",
      };
      if (dStageMapped && oStageMapped) {
        if (oStageMapped.beStage === OperationStage.QUALITY) {
          finalStageInfo = oStageMapped;
        } else if (
          dStageMapped.internalStage !== "Doc Collection" &&
          oStageMapped.internalStage === "Doc Collection"
        ) {
          finalStageInfo = dStageMapped;
        } else if (dStageMapped.internalStage === "Closed Won") {
          finalStageInfo = dStageMapped;
        }
      }

      // If Parent Deal itself is Quality and there is only 1 child, promote to Quality
      if (beDealStage === "Quality" && allServiceKeys.size === 1) {
        finalStageInfo = {
          beStage: OperationStage.QUALITY,
          internalStage: "Closed Won",
          status: "Approved",
        };
      }

      const tlName = oRow?.teamLeader || dRow?.operationTl || "";
      const tmName = tag.tm || oRow?.teamMember || dRow?.operationTm || "";
      const caCs1Name = tag.caCs1 || oRow?.caCs1 || "";
      const caCs2Name = tag.caCs2 || oRow?.caCs2 || "";

      const tlEmp = resolver.resolve(tlName);
      const tmEmp = resolver.resolve(tmName);
      const ca1Emp = resolver.resolve(caCs1Name);
      const ca2Emp = resolver.resolve(caCs2Name);

      const { workflowData, stageEmployeeIds } = buildWorkflowData({
        teamType,
        dealRow: dRow,
        opRow: oRow,
        resolver,
        tlId: tlEmp?.id || null,
        tmId: tmEmp?.id || null,
      });

      const appId =
        cleanStr(oRow?.portalUserId) || cleanStr(dRow?.idOfApplication) || null;
      const appPass =
        cleanStr(oRow?.portalPassword) || cleanStr(dRow?.password) || null;
      const incubator = cleanStr(dRow?.incubatorName) || null;
      const assignDate = parseExcelDate(dRow?.projectsAssignDate);

      const involvedNames = [
        tlName,
        tmName,
        caCs1Name,
        caCs2Name,
        dRow?.dprCreators,
        dRow?.financeCreators,
        dRow?.applicationSubmitters,
        oRow?.docCollectionName,
        oRow?.dprName,
        oRow?.financeName,
        oRow?.appSubName,
        oRow?.nameAppName,
        oRow?.dscName,
        oRow?.finalFilingName,
        oRow?.boardResName,
        oRow?.directorItrName,
      ]
        .map((n) => cleanStr(n))
        .filter(Boolean);

      // Keep stage employee ids tracked
      void stageEmployeeIds;

      children.push({
        dealGroupKey: groupKey,
        serviceName: displayServiceName,
        normalizedServiceKey: sKey,
        teamType,
        beStage: finalStageInfo.beStage,
        internalStage: finalStageInfo.internalStage,
        status: finalStageInfo.status,
        projectAssignDate: assignDate,
        tlName,
        tmName,
        caCs1Name,
        caCs2Name,
        applicationId: appId,
        applicationPassword: appPass,
        incubatorName: incubator,
        completionDate:
          finalStageInfo.beStage === OperationStage.QUALITY
            ? parseExcelDate(dRow?.applicationDate) ||
            parseExcelDate(firstRow.bookingDate) ||
            new Date()
            : null,
        workflowData,
        sourceOrigin: dRow && oRow ? "MERGED" : dRow ? "DEALS_ONLY" : "OPS_ONLY",
        involvedNames,
      });
    }

    // Resolve BDM name eagerly so resolver reports all BDM names
    resolver.resolve(bdmName);

    const companyType =
      matchedOpsForDeal.find((o) => o.companyType)?.companyType || "PVT LTD";

    consolidatedDeals.push({
      groupKey,
      dealNumber,
      companyName: firstRow.companyName,
      companyUpper,
      bookingDateStr: firstRow.bookingDate,
      bookingDate: parseExcelDate(firstRow.bookingDate),
      dealNames: Array.from(new Set(rows.map((r) => r.dealName).filter(Boolean))),
      dealTitle: firstRow.companyName,
      clientName,
      clientEmail,
      clientPhone,
      bdmName,
      beDealStage,
      prismaStage,
      accountsStatus,
      internalLegalStatus,
      isQualityPassed: beDealStage === "Quality",
      companyType,
      children,
    });
  }

  // Compute unique Companies & Clients planned
  const uniqueCompanies = new Set(consolidatedDeals.map((d) => d.companyUpper));
  // Unique Client key in DB must respect Client.phone (@unique) + track unique (phone + company) pairs
  const uniqueClientPhones = new Set(
    consolidatedDeals.map((d) => d.clientPhone).filter(Boolean)
  );
  const uniqueClientPhoneCompanyPairs = new Set(
    consolidatedDeals.map((d) => `${d.clientPhone}::${d.companyUpper}`)
  );

  // Count breakdowns
  const dealsByStage: Record<string, number> = {
    Sales: 0,
    Legal: 0,
    Operation: 0,
    Quality: 0,
  };
  const opsByTeamType: Record<string, number> = {};
  const opsByOrigin: Record<string, number> = {
    DEALS_ONLY: 0,
    OPS_ONLY: 0,
    MERGED: 0,
  };
  let totalChildOps = 0;

  for (const deal of consolidatedDeals) {
    dealsByStage[deal.beDealStage] = (dealsByStage[deal.beDealStage] || 0) + 1;
    for (const c of deal.children) {
      totalChildOps++;
      opsByTeamType[c.teamType] = (opsByTeamType[c.teamType] || 0) + 1;
      opsByOrigin[c.sourceOrigin] = (opsByOrigin[c.sourceOrigin] || 0) + 1;
    }
  }

  // 4. Print Comprehensive Verification Summary
  console.log("\n--- SUMMARY COUNTS ---");
  console.log(`Source Deals Rows:                  ${dealRows.length}`);
  console.log(`Source Internal Ops Rows:           ${opRows.length}`);
  console.log(`  - Matched to November Deals:      ${matchedOpsCount}`);
  console.log(`  - Skipped (blank Parent Deal):    ${skippedBlankParentOps}`);
  console.log(`  - Skipped (out-of-month stubs):   ${skippedOutOfMonthOps} (with active work: ${unmatchedWithActiveWork})`);
  console.log(`Consolidated Unique Companies:      ${uniqueCompanies.size}`);
  console.log(`Unique Client Phone+Company Pairs:  ${uniqueClientPhoneCompanyPairs.size} (unique phones in DB: ${uniqueClientPhones.size})`);
  console.log(`Consolidated Parent Deals:          ${consolidatedDeals.length}`);
  console.log(`  - Stage Breakdown:`, dealsByStage);
  console.log(`Deal Subform Rows (Services/Legal): ${totalChildOps}`);
  console.log(`Child Internal Operations:          ${totalChildOps}`);
  console.log(`  - By Team Type:`, opsByTeamType);
  console.log(`  - By Source Origin:`, opsByOrigin);

  // Sample multi-service consolidations
  const topMulti = [...consolidatedDeals]
    .sort((a, b) => b.children.length - a.children.length)
    .slice(0, 5);
  console.log("\n--- TOP MULTI-SERVICE CONSOLIDATED PARENT DEALS ---");
  for (const d of topMulti) {
    console.log(
      `  ${d.dealNumber} | ${d.companyName} (${d.bookingDateStr}) | BDM: ${d.bdmName || "—"} | Stage: ${d.beDealStage} | Children: ${d.children.length}`
    );
  }

  if (duplicateRowWarnings.length > 0) {
    console.log(`\n--- DUPLICATE DEAL ROWS MERGED (${duplicateRowWarnings.length}) ---`);
    for (const w of duplicateRowWarnings) {
      console.log(`  * ${w}`);
    }
  }

  console.log(`\n--- RESOLVED EMPLOYEES (${resolver.resolvedLog.size}) ---`);
  for (const [raw, emp] of Array.from(resolver.resolvedLog.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    console.log(`  [MATCHED]   "${raw}" -> ${emp.fullName} <${emp.workEmail}> (${emp.department})`);
  }

  console.log(`\n--- AMBIGUOUS EMPLOYEES (${resolver.ambiguousMap.size}) ---`);
  for (const [raw, matches] of Array.from(resolver.ambiguousMap.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    console.log(
      `  [AMBIGUOUS] "${raw}" -> candidates: ${matches.map((m) => `${m.fullName} <${m.workEmail}>`).join(" | ")}`
    );
  }

  console.log(`\n--- UNRESOLVED EMPLOYEES (${resolver.unresolvedNames.size}) ---`);
  const uniqueUnresolved = Array.from(
    new Map(
      Array.from(resolver.unresolvedNames).map((n) => [n.toLowerCase(), n])
    ).values()
  ).sort((a, b) => a.localeCompare(b));
  for (const name of uniqueUnresolved) {
    console.log(`  [MISSING]   "${name}"`);
  }

  if (isDryRun) {
    console.log("\nDry-run complete. ZERO database writes were performed.");
    console.log(
      "Review EMPLOYEE_EMAIL_OVERRIDES & employee seeds, then re-run with --commit (or --commit --allow-unmapped)."
    );
    return;
  }

  // 5. Commit Mode Safeguard
  if (resolver.ambiguousMap.size > 0 && !allowUnmapped) {
    throw new Error(
      `Aborting commit: ${resolver.ambiguousMap.size} ambiguous employee name(s) detected. Populate EMPLOYEE_EMAIL_OVERRIDES or pass --allow-unmapped.`
    );
  }
  if (resolver.unresolvedNames.size > 0 && !allowUnmapped) {
    throw new Error(
      `Aborting commit: ${resolver.unresolvedNames.size} unresolved employee name(s) detected. Add them to DB or EMPLOYEE_EMAIL_OVERRIDES, or pass --allow-unmapped.`
    );
  }

  console.log("\n--- COMMITTING TO POSTGRESQL ---");

  // Load existing companies, clients, deals to preserve idempotency without duplicates
  const existingCompanies = await db.company.findMany();
  const companyMap = new Map(
    existingCompanies.map((c) => [c.name.toUpperCase().replace(/\s+/g, " ").trim(), c.id])
  );

  const existingClients = await db.client.findMany();
  const clientByPhoneMap = new Map(existingClients.map((c) => [c.phone, c]));

  let clientCounter = existingClients.length;
  let dealCreated = 0;
  let dealUpdated = 0;
  let subformSynced = 0;
  let opsSynced = 0;

  for (const deal of consolidatedDeals) {
    const bdmEmp = resolver.resolve(deal.bdmName);

    // 1. Upsert Company cleanly inside transaction
    let companyId = companyMap.get(deal.companyUpper);
    if (!companyId) {
      const createdCo = await db.company.create({
        data: {
          name: deal.companyName,
          companyType: deal.companyType,
          createdById: bdmEmp?.id || null,
        },
      });
      companyId = createdCo.id;
      companyMap.set(deal.companyUpper, companyId);
    }

    // 2. Upsert Client (reuse unique phone safely without cross-linking Company on Deal)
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

    // 3. Upsert Parent Deal + Subforms + Child InternalOperations atomically
    await db.$transaction(async (tx) => {
      const existingDeal = await tx.deal.findUnique({
        where: { dealNumber: deal.dealNumber },
        include: { services: true, internalOperations: true },
      });

      const dealPayload = {
        title: deal.dealTitle,
        value: new Prisma.Decimal(0),
        stage: deal.prismaStage,
        probability: deal.prismaStage === DealStage.CLOSED_WON ? 1.0 : 0.75,
        companyName: deal.companyName,
        contactName: deal.clientName,
        contactEmail: deal.clientEmail || null,
        contactPhone: deal.clientPhone || null,
        notes: `Zoho Nov-2026 Migration (${deal.dealNames.slice(0, 3).join(" | ")})`,
        clientId,
        companyId,
        subTotal: new Prisma.Decimal(0),
        gstRate: 18.0,
        gstAmount: new Prisma.Decimal(0),
        totalValue: new Prisma.Decimal(0),
        bookingDate: deal.bookingDate,
        accountsStatus: deal.accountsStatus,
        internalLegalStatus: deal.internalLegalStatus,
        isQualityPassed: deal.isQualityPassed,
        assignedEmployeeId: bdmEmp?.id || null,
      };

      const savedDeal = existingDeal
        ? await tx.deal.update({
          where: { id: existingDeal.id },
          data: dealPayload,
        })
        : await tx.deal.create({
          data: {
            dealNumber: deal.dealNumber,
            ...dealPayload,
          },
        });

      if (existingDeal) dealUpdated++;
      else dealCreated++;

      // Re-index existing subform rows and child operations for idempotent upsert
      const existingSubformsByKey = new Map(
        (existingDeal?.services || []).map((s) => [normalizeServiceKey(s.serviceName), s])
      );
      const existingOpsByNum = new Map(
        (existingDeal?.internalOperations || []).map((o) => [o.operationNumber, o])
      );

      for (let cIdx = 0; cIdx < deal.children.length; cIdx++) {
        const child = deal.children[cIdx];
        const catalogMatch = serviceCatalogMap.get(child.normalizedServiceKey);
        const unitPrice = catalogMatch?.minimumPrice || 0;

        // Upsert DealService (Services + Legal Subform row)
        const existingSub = existingSubformsByKey.get(child.normalizedServiceKey);
        const subformData = {
          dealId: savedDeal.id,
          serviceId: catalogMatch?.id || null,
          serviceName: catalogMatch?.name || child.serviceName,
          unitPrice: new Prisma.Decimal(unitPrice),
          quantity: 1,
          gstRate: 18.0,
          gstAmount: new Prisma.Decimal(0),
          withoutGstAmount: new Prisma.Decimal(0),
          totalPrice: new Prisma.Decimal(0),
          teamType: child.teamType,
          legalStatus: deal.internalLegalStatus,
        };

        const savedSubform = existingSub
          ? await tx.dealService.update({
            where: { id: existingSub.id },
            data: subformData,
          })
          : await tx.dealService.create({ data: subformData });
        subformSynced++;

        // Resolve RBAC Employee IDs for Child InternalOperation
        const tlId = resolver.resolve(child.tlName)?.id || null;
        const tmId = resolver.resolve(child.tmName)?.id || null;
        const caCs1Id = resolver.resolve(child.caCs1Name)?.id || null;
        const caCs2Id = resolver.resolve(child.caCs2Name)?.id || null;

        const allAssignedSet = new Set<string>();
        [tlId, tmId, caCs1Id, caCs2Id].forEach((id) => id && allAssignedSet.add(id));
        for (const empName of child.involvedNames) {
          const resolved = resolver.resolve(empName);
          if (resolved) allAssignedSet.add(resolved.id);
        }

        const operationNumber = `OP-${deal.dealNumber}-${String(cIdx + 1).padStart(2, "0")}`;
        const opPayload = {
          dealId: savedDeal.id,
          dealServiceId: savedSubform.id,
          serviceId: catalogMatch?.id || null,
          serviceName: child.serviceName,
          teamType: child.teamType,
          stage: child.beStage,
          internalStage: child.internalStage,
          status: child.status,
          assignedTlId: tlId,
          assignedTmId: tmId,
          caCs1Id,
          caCs2Id,
          assignedEmployeeIds: Array.from(allAssignedSet),
          workflowData: child.workflowData as Prisma.InputJsonValue,
          projectAssignDate: child.projectAssignDate,
          applicationId: child.applicationId,
          applicationPassword: child.applicationPassword,
          incubatorName: child.incubatorName,
          completionDate: child.completionDate,
        };

        const existingOp = existingOpsByNum.get(operationNumber);
        if (existingOp) {
          await tx.internalOperation.update({
            where: { id: existingOp.id },
            data: opPayload,
          });
        } else {
          await tx.internalOperation.create({
            data: {
              operationNumber,
              ...opPayload,
            },
          });
        }
        opsSynced++;
      }
    });
  }

  // Verify 0 orphan child records
  const orphanOpsCount = await db.internalOperation.count({
    where: {
      operationNumber: { startsWith: "OP-NOV26-" },
      dealServiceId: null,
    },
  });

  console.log("\n=== COMMIT COMPLETE ===");
  console.log({ dealCreated, dealUpdated, subformSynced, opsSynced, orphanOpsCount });
}

main()
  .catch((err) => {
    console.error("\nMigration Error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
