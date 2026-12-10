export const OPERATIONS_TEAM_TYPES = [
  "Incorporation",
  "Compliance",
  "Funding",
  "Certification",
  "Digital Marketing",
] as const;

export type OperationsTeamType = (typeof OPERATIONS_TEAM_TYPES)[number];

export const TEAM_STAGES_MAP: Record<OperationsTeamType, readonly string[]> = {
  Incorporation: [
    "Document pending from client",
    "Incorporation pending from client",
    "Name application filling",
    "DSC creation",
    "Final Filing",
    "Board resolution preparation",
    "Z-share certificate",
    "MSME",
    "ADT-1 Filing",
    "INC 20-A filing",
    "Process Completed",
    "Ineligible",
    "Hold",
    "Transfer",
    "Refund",
    "Cancel",
  ],
  Compliance: [
    "Document pending from client",
    "Incorporation pending from client",
    "Director ITR",
    "Accounting",
    "Audit",
    "Company ITR",
    "ADT1-PVT-LTD/Section8",
    "INC 20A-PVT-LTD/Section8",
    "Form3-LLP",
    "DPT-3-PVT-LTD/Section8",
    "AOC-4-PVT-LTD/Section8",
    "MGT7-PVT-LTD/Section8",
    "Form11-LLP",
    "Form8-LLP",
    "Application Submitted",
    "Ineligible",
    "Hold",
    "Annual Compliance",
    "Transfer",
    "Refund",
  ],
  Funding: [
    "Document pending from client",
    "Incorporation pending from client",
    "Draft work in progress",
    "Draft in review to client",
    "Draft approved from client",
    "Payment pending from client",
    "Application submitted",
    "Application resubmitted",
    "Ineligible",
    "Hold",
    "Transfer",
    "Refund",
    "Cancel",
  ],
  Certification: [
    "Document pending from client",
    "Incorporation pending from client",
    "DSC work in progress",
    "Draft work in progress",
    "Draft in review to client",
    "Draft approved from client",
    "Payment pending from client",
    "Application submitted",
    "Application resubmitted",
    "Selected",
    "Ineligible",
    "Hold",
    "Transfer",
    "Refund",
    "Cancel",
  ],
  "Digital Marketing": [
    "Document pending from client",
    "Incorporation pending from client",
    "Draft work in progress",
    "Draft in review to client",
    "Draft approved from client",
    "Payment pending from client",
    "Application submitted",
    "Application resubmitted",
    "Ineligible",
    "Hold",
    "Transfer",
    "Refund",
    "Cancel",
  ],
};

export const TEAM_PENDING_STAGES_MAP: Record<OperationsTeamType, readonly string[]> = {
  Incorporation: [
    "Document pending from client",
    "Name application filling",
    "DSC creation",
  ],
  Compliance: [
    "Document pending from client",
    "Director ITR",
    "Accounting",
    "Audit",
    "Company ITR",
    "ADT1-PVT-LTD/Section8",
    "INC 20A-PVT-LTD/Section8",
    "Form3-LLP",
    "DPT-3-PVT-LTD/Section8",
    "AOC-4-PVT-LTD/Section8",
    "MGT7-PVT-LTD/Section8",
    "Form11-LLP",
    "Form8-LLP",
  ],
  Funding: [
    "Document pending from client",
    "Draft work in progress",
    "Draft in review to client",
    "Draft approved from client",
  ],
  Certification: [
    "Document pending from client",
    "DSC work in progress",
    "Draft work in progress",
    "Draft in review to client",
    "Draft approved from client",
  ],
  "Digital Marketing": [
    "Document pending from client",
    "Draft work in progress",
    "Draft in review to client",
    "Draft approved from client",
  ],
};

export const AGEING_BUCKETS = [
  { key: "0_31", label: "0–31 days", severity: "Optimal", min: 0, max: 31 },
  { key: "31_62", label: "31–62 days", severity: "Normal", min: 32, max: 62 },
  { key: "62_93", label: "62–93 days", severity: "Attention", min: 63, max: 93 },
  { key: "93_124", label: "93–124 days", severity: "Elevated", min: 94, max: 124 },
  { key: "124_155", label: "124–155 days", severity: "High", min: 125, max: 155 },
  { key: "155_186", label: "155–186 days", severity: "Critical", min: 156, max: 186 },
  { key: "186_217", label: "186–217 days", severity: "Severe", min: 187, max: 217 },
  { key: "217_PLUS", label: "Other days (> 217 days)", severity: "Exceeded", min: 218, max: Number.POSITIVE_INFINITY },
] as const;

export type AgeingBucketKey = (typeof AGEING_BUCKETS)[number]["key"];

export function normalizeOperationsTeamType(raw?: string | null): OperationsTeamType {
  const val = (raw || "").trim().toLowerCase();
  if (val.includes("compliance")) return "Compliance";
  if (val.includes("fund")) return "Funding";
  if (val.includes("cert")) return "Certification";
  if (val.includes("digital") || val.includes("market")) return "Digital Marketing";
  return "Incorporation";
}

export function isStagePendingForTeam(teamType: OperationsTeamType, stage?: string | null): boolean {
  const normalized = (stage || "").trim().toLowerCase();
  if (!normalized) return false;
  return TEAM_PENDING_STAGES_MAP[teamType].some((s) => s.toLowerCase() === normalized);
}

export function getAgeingBucketForDays(days: number): (typeof AGEING_BUCKETS)[number] {
  const safeDays = Math.max(0, Math.floor(days));
  for (const b of AGEING_BUCKETS) {
    if (safeDays >= b.min && safeDays <= b.max) {
      return b;
    }
  }
  return AGEING_BUCKETS[AGEING_BUCKETS.length - 1];
}

export interface SerializedOpActivityRecord {
  id: string;
  operationNumber: string;
  dealId: string;
  dealNumber: string;
  companyName: string;
  clientName: string;
  serviceName: string;
  teamType: OperationsTeamType;
  operationStage: string;
  status: string;
  isPending: boolean;
  isActiveCase: boolean;
  tlId: string;
  tlName: string;
  tlEmployeeId: string;
  tmId: string;
  tmName: string;
  tmEmployeeId: string;
  projectAssignDate: string; // YYYY-MM-DD (IST)
  ageingDays: number;
  ageingBucketKey: AgeingBucketKey;
  rolesOnCase?: string[];
  isQualityCompleted?: boolean;
}

export interface EmployeeDirectoryOption {
  id: string;
  employeeId: string;
  name: string;
  designation: string;
  department: string;
  teams: OperationsTeamType[];
  totalCases: number;
  primaryRole: "TL" | "TM" | "Fulfillment";
}

export interface SelectedEmployeeSummary {
  id: string;
  employeeId: string;
  name: string;
  designation: string;
  department: string;
  teams: OperationsTeamType[];
  primaryRole: string;
  reportingTlName: string | null;
  assignedTmNames: string[];
  totalCases: number;
  inProgressCount: number;
  pendingCount: number;
  qualityCompletedCount: number;
  approvedSubTasksCount: number;
}

export interface DailyReportDetailChip {
  label: string;
  value: string;
}

export interface DailyReportEntry {
  id: string;
  operationId: string;
  operationNumber: string;
  dealNumber: string;
  companyName: string;
  clientName: string;
  serviceName: string;
  teamType: OperationsTeamType;
  sectionKey: string;
  sectionTitle: string;
  assigneeId: string;
  assigneeName: string;
  assigneeEmployeeId: string;
  assigneeRoleDept: string;
  workDate: string; // YYYY-MM-DD (IST)
  status: string;
  statusCategory: "APPROVED" | "IN_PROCESS" | "PENDING";
  details: DailyReportDetailChip[];
}

export const WORKFLOW_SECTION_LABELS: Record<string, string> = {
  docCollection: "Document Collection & Statutory Intake",
  nameApplication: "Name Application (RUN / SPICe+ Part A)",
  dscCreation: "DSC Creation & Registration",
  finalFiling: "Final Filing (SPICe+ Part B / FiLLiP)",
  boardResolution: "Board Resolution Preparation",
  shareCertificate: "Share Certificate",
  msmeCertificate: "MSME Certificate",
  adt1: "ADT-1 Filing",
  inc20a: "INC-20A Filing",
  llpAgreement: "LLP Agreement",
  form3: "Form 3 (LLP)",
  directorItr: "Director ITR",
  accounting: "Accounting",
  audit: "Audit",
  companyItr: "Company ITR",
  dpt3: "DPT-3 Filing",
  aoc4: "AOC-4 Filing",
  mgt7: "MGT-7 Filing",
  form11: "Form 11 (LLP)",
  form8: "Form 8 (LLP)",
  dprPitchDeck: "DPR / Pitch Deck Creation",
  finance: "Finance & Disbursement",
  applicationSubmission: "Application Submission",
  docCollectionDsc: "Document Collection & DSC",
  finalApplication: "Final Application",
  serviceScope: "Service Scope & Onboarding",
  executionTracker: "Execution Tracker",
};

export const DAILY_REPORT_SUBSECTIONS: Record<OperationsTeamType, readonly string[]> = {
  Incorporation: ["dscCreation", "finalFiling"],
  Funding: ["applicationSubmission"],
  Certification: ["finalApplication"],
  Compliance: [],
  "Digital Marketing": [],
};

export interface OperationsActivityPayload {
  teamType: OperationsTeamType;
  employeeSearch: string;
  kpis: {
    totalActiveCases: number;
    totalPendingCases: number;
    teamLeadersCount: number;
    teamMembersCount: number;
  };
  stageCounts: Array<{
    stage: string;
    count: number;
    isPendingStage: boolean;
  }>;
  ageingBuckets: Array<{
    key: AgeingBucketKey;
    label: string;
    severity: string;
    count: number;
  }>;
  pendingByTl: {
    tlCount: number;
    totalPending: number;
    groups: Array<{
      tlId: string;
      tlName: string;
      tlEmployeeId: string;
      pendingCount: number;
      teamMembers: Array<{
        tmId: string;
        tmName: string;
        tmEmployeeId: string;
        pendingCount: number;
      }>;
    }>;
  };
  ageingMatrix: {
    tlGroups: Array<{
      tlId: string;
      tlName: string;
      teamMembers: Array<{
        cellKey: string;
        tmId: string;
        tmName: string;
      }>;
    }>;
    rows: Array<{
      bucketKey: AgeingBucketKey;
      label: string;
      severity: string;
      cells: Record<string, number>;
      rowTotal: number;
    }>;
    columnTotals: Record<string, number>;
    grandTotal: number;
  };
  schemeSummary: Array<{
    schemeKey: string;
    schemeName: string;
    completedCount: number;
    pendingCount: number;
    totalCount: number;
  }>;
  dailyReportEntries: DailyReportEntry[];
  records: SerializedOpActivityRecord[];
  employeeDirectory?: EmployeeDirectoryOption[];
  selectedEmployee?: SelectedEmployeeSummary | null;
}
