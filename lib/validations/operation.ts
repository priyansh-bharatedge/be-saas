import { z } from "zod";
import { OperationStage } from "@prisma/client";

export const TEAM_TYPES = [
  "Incorporation",
  "Compliance",
  "Funding",
  "Certification",
  "Digital Marketing",
] as const;

export type TeamType = (typeof TEAM_TYPES)[number];

export function normalizeTeamType(teamType?: string | null): TeamType {
  if (!teamType) return "Incorporation";
  const t = teamType.trim();
  if (t.toLowerCase().includes("incorporation")) return "Incorporation";
  if (t.toLowerCase().includes("compliance")) return "Compliance";
  if (t.toLowerCase().includes("funding")) return "Funding";
  if (t.toLowerCase().includes("certif")) return "Certification";
  if (t.toLowerCase().includes("marketing") || t.toLowerCase().includes("digital")) return "Digital Marketing";
  return "Incorporation";
}

export const STANDARD_STATUSES = [
  "In-process",
  "In-review",
  "Pending",
  "Filed",
  "Approved",
  "Hold",
  "Refund",
  "Ineligible",
  "Transfer",
] as const;

export const RESUBMISSION_STATUSES = [
  "In-process",
  "In-review",
  "Pending",
  "Filed",
  "Approved",
  "Hold",
  "Refund",
  "Ineligible",
  "Transfer",
  "Rejected",
] as const;

export const TEAM_STAGES_BY_TYPE: Record<TeamType, readonly string[]> = {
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

export function getStagesForTeamType(teamType?: string | null): readonly string[] {
  return TEAM_STAGES_BY_TYPE[normalizeTeamType(teamType)];
}

export const ALL_OPERATION_STAGES: readonly string[] = Array.from(
  new Set(TEAM_TYPES.flatMap((t) => TEAM_STAGES_BY_TYPE[t]))
);

export const OPERATION_STAGES = ALL_OPERATION_STAGES;

export const fileAttachmentSchema = z.object({
  url: z.string().min(1, "File URL is required"),
  name: z.string().min(1, "File name is required"),
  size: z.number().optional(),
  key: z.string().optional(),
  mimeType: z.string().optional(),
});

export type FileAttachment = z.infer<typeof fileAttachmentSchema>;

export const socialMediaPostSchema = z.object({
  id: z.string(),
  postDate: z.string().min(1, "Post date is required"),
  platform: z.enum(["Instagram", "LinkedIn", "Facebook", "YouTube", "X"]),
  postType: z.string().default("Static Post"),
  caption: z.string().default(""),
  assets: z.array(fileAttachmentSchema).default([]),
  assignedEmployeeId: z.string().optional().or(z.literal("")),
  status: z.enum(["Draft", "In-Review", "Approved", "Scheduled", "Published"]).default("Draft"),
});

export type SocialMediaPost = z.infer<typeof socialMediaPostSchema>;

export function parseOptionalOperationDate(raw?: string | null): Date | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) {
    return new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])));
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function coerceEmptyToNull(val?: string | null): string | null {
  if (val === null || val === undefined) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export const operationFormSchema = z.object({
  teamType: z.string().optional(),
  assignedTlId: z.string().optional().or(z.literal("")),
  assignedTmId: z.string().optional().or(z.literal("")),
  caCs1Id: z.string().optional().or(z.literal("")),
  caCs2Id: z.string().optional().or(z.literal("")),
  internalStage: z.string().min(1, "Stage is required").default("Doc Collection"),
  status: z.string().default("IN_PROGRESS"),
  dueDate: z.string().optional().nullable().or(z.literal("")),
  completionDate: z.string().optional().nullable().or(z.literal("")),
  projectAssignDate: z
    .string()
    .trim()
    .refine(
      (v) => !v || !Number.isNaN(new Date(v).getTime()),
      "Invalid Project Assign Date"
    )
    .optional()
    .nullable()
    .or(z.literal("")),
  applicationId: z.string().trim().max(150).optional().nullable().or(z.literal("")),
  applicationPassword: z.string().max(255).optional().nullable().or(z.literal("")),
  incubatorName: z.string().trim().max(200).optional().nullable().or(z.literal("")),
  workflowData: z.record(z.string(), z.any()).default({}),
  qualityFeedback: z.string().trim().optional().or(z.literal("")),
});

export type OperationFormData = z.infer<typeof operationFormSchema>;

export const qualityAuditSchema = z.object({
  qualityScore: z.coerce.number().min(1, "Min score is 1").max(100, "Max score is 100"),
  qualityFeedback: z.string().trim().min(3, "Detailed quality audit feedback is required"),
  decision: z.enum(["APPROVE", "SEND_BACK"]),
});

export type QualityAuditFormData = z.infer<typeof qualityAuditSchema>;

export interface SerializedOperation {
  id: string;
  operationNumber: string;
  dealId: string;
  dealNumber: string;
  dealTitle: string;
  clientName: string;
  clientPhone: string;
  clientEmail?: string | null;
  alternatePhone?: string | null;
  companyName: string;
  companyType?: string | null;
  panNumber?: string | null;
  gstNumber?: string | null;
  city?: string | null;
  state?: string | null;
  bookingDate: string;
  dealValue?: number;
  serviceAmount?: number | null;
  primaryBdmName?: string | null;
  partnerBdmName?: string | null;
  branch?: string | null;
  remarks?: string | null;
  dealPaymentScreenshotUrls?: string[];

  dealServiceId: string | null;
  serviceId: string | null;
  serviceName: string;
  teamType: string;

  stage: OperationStage;
  internalStage: string;
  status: string;

  assignedTlId: string | null;
  assignedTlName?: string | null;
  assignedTmId: string | null;
  assignedTmName?: string | null;
  caCs1Id: string | null;
  caCs1Name?: string | null;
  caCs2Id: string | null;
  caCs2Name?: string | null;
  assignedEmployeeIds: string[];

  workflowData: Record<string, any>;
  qualityScore: number | null;
  qualityFeedback: string | null;
  dueDate: string | null;
  completionDate: string | null;
  projectAssignDate: string | null;
  applicationId: string | null;
  applicationPassword: string | null;
  incubatorName: string | null;

  createdAt: string;
  updatedAt: string;
}

export interface EmployeeLookupItem {
  id: string;
  name: string;
  department: string;
  designation: string;
}

export interface OperationMasterData {
  teamLeaders: { id: string; name: string; department: string }[];
  teamMembers: { id: string; name: string; department: string; reportingManagerId: string | null }[];
  qualityAuditors: { id: string; name: string; department: string }[];
  allEmployees: EmployeeLookupItem[];
  caCsList: EmployeeLookupItem[];
}

export const bulkOperationSchema = z.object({
  dealId: z.string().min(1, "Deal ID is required"),
  serviceName: z.string().min(1, "Service name is required"),
  teamType: z.string().default("Incorporation"),
  internalStage: z.string().default("Doc Collection"),
});

export type BulkOperationRow = z.infer<typeof bulkOperationSchema>;

export const OPERATION_TABLE_COLUMNS = [
  { key: "operationNumber", label: "Operation #", defaultVisible: true },
  { key: "parentDealCompany", label: "Parent Deal & Company", defaultVisible: true },
  { key: "serviceTeamType", label: "Service & Team Type", defaultVisible: true },
  { key: "incubatorAssign", label: "Incubator & Assign Date", defaultVisible: true },
  { key: "stage", label: "Stage", defaultVisible: true },
  { key: "operationStage", label: "Operation Stage", defaultVisible: true },
  { key: "assignedStaff", label: "Assigned TL & TM", defaultVisible: true },
  { key: "statusScore", label: "Status & Score", defaultVisible: true },
  { key: "dealValue", label: "Deal Value", defaultVisible: false },
  { key: "contactInfo", label: "Contact Phone / Email", defaultVisible: false },
  { key: "applicationId", label: "Application ID", defaultVisible: false },
  { key: "actions", label: "Actions", defaultVisible: true },
] as const;

export type OperationColumnKey = (typeof OPERATION_TABLE_COLUMNS)[number]["key"];

const VALID_COLUMN_KEYS = new Set<string>(OPERATION_TABLE_COLUMNS.map((c) => c.key));

export interface OperationsViewConfig {
  visibleColumns: OperationColumnKey[];
  columnOrder: OperationColumnKey[];
}

export const DEFAULT_OPERATIONS_VIEW_CONFIG: OperationsViewConfig = {
  visibleColumns: OPERATION_TABLE_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key),
  columnOrder: OPERATION_TABLE_COLUMNS.map((c) => c.key),
};

export const operationsViewConfigSchema = z.object({
  visibleColumns: z.array(z.string()).min(1, "Select at least one column"),
  columnOrder: z.array(z.string()).min(1),
});

export function normalizeOperationsViewConfig(raw: unknown): OperationsViewConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_OPERATIONS_VIEW_CONFIG;
  const obj = raw as { visibleColumns?: unknown; columnOrder?: unknown };
  const rawOrder = Array.isArray(obj.columnOrder)
    ? obj.columnOrder.filter((k): k is OperationColumnKey => typeof k === "string" && VALID_COLUMN_KEYS.has(k))
    : [];
  const dedupOrder = Array.from(new Set(rawOrder));
  for (const col of OPERATION_TABLE_COLUMNS) {
    if (!dedupOrder.includes(col.key)) dedupOrder.push(col.key);
  }

  const rawVisible = Array.isArray(obj.visibleColumns)
    ? obj.visibleColumns.filter((k): k is OperationColumnKey => typeof k === "string" && VALID_COLUMN_KEYS.has(k))
    : DEFAULT_OPERATIONS_VIEW_CONFIG.visibleColumns;
  const visibleColumns = Array.from(new Set(rawVisible));

  return {
    visibleColumns: visibleColumns.length > 0 ? visibleColumns : DEFAULT_OPERATIONS_VIEW_CONFIG.visibleColumns,
    columnOrder: dedupOrder,
  };
}
