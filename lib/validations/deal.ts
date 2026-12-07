import { z } from "zod";
import { DealStage, LegalStatus, OperationStage } from "@prisma/client";
import { parseIstBusinessDate } from "@/lib/crm/date-utils";

export const dealServiceItemSchema = z.object({
  id: z.string().optional(),
  serviceId: z.string().optional().or(z.literal("")),
  serviceName: z.string().trim().min(2, "Please select or enter a service name"),
  minimumPrice: z.coerce.number().min(0).default(0),
  outsourceCost: z.coerce.number().min(0).default(0),
  totalAmount: z.coerce
    .number()
    .gt(0, "Service Total (₹) must be greater than ₹0"),
  withoutGstAmount: z.coerce.number().min(0).default(0),
  gstAmount: z.coerce.number().min(0).default(0),
  amountReceived: z.coerce.number().min(0).default(0),
  receivedWithoutGst: z.coerce.number().min(0).default(0),
  receivedGst: z.coerce.number().min(0).default(0),
  amountPending: z.coerce.number().min(0).default(0),
  remarks: z.string().trim().optional().or(z.literal("")),

  // Legal fields per service row
  teamType: z.string().default("Incorporation"),
  legalStatus: z.nativeEnum(LegalStatus).default(LegalStatus.PENDING),
  legalDocType: z.string().optional().or(z.literal("")),
  agreementTerms: z.string().optional().or(z.literal("")),
  legalRemarks: z.string().optional().or(z.literal("")),
});

export type DealServiceItemFormData = z.infer<typeof dealServiceItemSchema>;

export interface DealServiceLineDraft {
  uid?: string;
  id?: string;
  serviceId: string;
  serviceName: string;
  minimumPrice: number;
  outsourceCost: number;
  totalAmount: number | "";
  withoutGstAmount: number;
  gstAmount: number;
  amountReceived: number | "";
  receivedWithoutGst: number;
  receivedGst: number;
  amountPending: number;
  remarks: string;
  teamType: string;
  legalStatus: LegalStatus;
  legalDocType: string;
  agreementTerms: string;
  legalRemarks: string;
}

/**
 * Computes Excl. GST, GST, and Pending balance for a single service line synchronously.
 */
export function computeServiceLineBreakdown(params: {
  totalAmount: number | string | null | undefined;
  amountReceived: number | string | null | undefined;
  gstRatePercent?: number;
}) {
  const rate = (Number(params.gstRatePercent ?? 18) || 18) / 100;
  const total = Math.max(0, Number(params.totalAmount) || 0);
  const withoutGst =
    total > 0 ? Math.round((total / (1 + rate)) * 100) / 100 : 0;
  const gst =
    total > 0 ? Math.max(0, Math.round((total - withoutGst) * 100) / 100) : 0;

  const received = Math.max(0, Number(params.amountReceived) || 0);
  const receivedWithoutGst =
    received > 0 ? Math.round((received / (1 + rate)) * 100) / 100 : 0;
  const receivedGst =
    received > 0
      ? Math.max(0, Math.round((received - receivedWithoutGst) * 100) / 100)
      : 0;
  const pending = Math.max(0, Math.round((total - received) * 100) / 100);

  return {
    total,
    withoutGst,
    gst,
    received,
    receivedWithoutGst,
    receivedGst,
    pending,
  };
}

/**
 * Derives Section 8 Commercial Summary totals directly from the current serviceLines array.
 */
export function computeDealCommercialSummary(
  lines: ReadonlyArray<{
    totalAmount: number | string | null | undefined;
    withoutGstAmount?: number | string | null | undefined;
    gstAmount?: number | string | null | undefined;
    amountReceived: number | string | null | undefined;
  }>
) {
  let subTotal = 0;
  let gstAmount = 0;
  let totalValue = 0;
  let amountReceived = 0;

  for (const line of lines) {
    const tot = Math.max(0, Number(line.totalAmount) || 0);
    const rec = Math.max(0, Number(line.amountReceived) || 0);
    const calc = computeServiceLineBreakdown({
      totalAmount: tot,
      amountReceived: rec,
    });
    const rawWGst = Number(line.withoutGstAmount);
    const wGst =
      tot <= 0
        ? 0
        : Number.isFinite(rawWGst) && rawWGst > 0
          ? rawWGst
          : calc.withoutGst;
    const rawGst = Number(line.gstAmount);
    const g =
      tot <= 0
        ? 0
        : Number.isFinite(rawGst) &&
            rawGst >= 0 &&
            Math.abs(wGst + rawGst - tot) < 1
          ? rawGst
          : Math.max(0, Math.round((tot - wGst) * 100) / 100);

    subTotal += wGst;
    gstAmount += g;
    totalValue += tot;
    amountReceived += rec;
  }

  const roundedSub = Math.round(subTotal * 100) / 100;
  const roundedGst = Math.round(gstAmount * 100) / 100;
  const roundedTotal = Math.round(totalValue * 100) / 100;
  const roundedReceived = Math.round(amountReceived * 100) / 100;
  const roundedPending = Math.max(
    0,
    Math.round((roundedTotal - roundedReceived) * 100) / 100
  );

  return {
    subTotal: roundedSub,
    gstAmount: roundedGst,
    totalValue: roundedTotal,
    amountReceived: roundedReceived,
    amountPending: roundedPending,
  };
}

export const dealDocumentItemSchema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(1, "Document title required"),
  docType: z.string().default("CLIENT_KYC"),
  fileUrl: z.string().min(1, "File URL required"),
  fileKey: z.string().optional().or(z.literal("")),
});

export type DealDocumentFormData = z.infer<typeof dealDocumentItemSchema>;

export const dealFormSchema = z.object({
  // Basic Info
  title: z.string().trim().min(2, "Deal title is required"),
  bookingDate: z
    .string()
    .trim()
    .min(1, "Booking date is required")
    .refine((v) => Boolean(parseIstBusinessDate(v)), "Invalid booking date format"),
  assignedEmployeeId: z.string().min(1, "Primary BDM is required"),
  partnerBdmId: z.string().optional().or(z.literal("")),
  panNumber: z
    .string()
    .trim()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, "Invalid PAN format (e.g. ABCDE1234F)")
    .optional()
    .or(z.literal("")),
  stage: z.nativeEnum(DealStage).default(DealStage.LEAD),

  // Client Section
  clientId: z.string().min(1, "Client is required"),
  clientName: z.string().trim().min(2, "Client name is required"),
  clientPhone: z.string().trim().min(10, "Client phone must be at least 10 digits"),
  clientEmail: z.string().trim().email("Valid email required").optional().or(z.literal("")),
  clientAlternatePhone: z.string().trim().optional().or(z.literal("")),
  clientGender: z.string().trim().optional().or(z.literal("")),
  clientState: z.string().trim().optional().or(z.literal("")),
  clientCity: z.string().trim().optional().or(z.literal("")),
  clientAddress: z.string().trim().optional().or(z.literal("")),

  // Company Section
  companyName: z.string().trim().min(2, "Company / Entity name is required"),
  companyId: z.string().optional().or(z.literal("")),
  companyType: z.string().trim().optional().or(z.literal("")),
  companyIncorporatedDate: z.string().optional().or(z.literal("")),
  companyAddress: z.string().trim().optional().or(z.literal("")),

  // Services Subform
  services: z.array(dealServiceItemSchema).min(1, "At least one service line-item is required"),

  // Financial Totals
  subTotal: z.coerce.number().min(0).default(0),
  gstRate: z.coerce.number().default(18),
  gstAmount: z.coerce.number().min(0).default(0),
  totalValue: z.coerce.number().min(0).default(0),
  amountReceived: z.coerce.number().min(0).default(0),
  amountPending: z.coerce.number().min(0).default(0),

  // Attachments & Screenshot (multi-file supported + backward compatible single URL)
  paymentScreenshotUrl: z.string().trim().optional().or(z.literal("")),
  paymentScreenshotKey: z.string().trim().optional().or(z.literal("")),
  paymentScreenshotUrls: z.array(z.string().trim()).default([]),
  paymentProofUrls: z.array(z.string().trim()).optional(),
  documents: z.array(dealDocumentItemSchema).default([]),

  // Legal Tracking & Workflow Fields
  agreementTerms: z.string().trim().optional().or(z.literal("")),
  legalRemarks: z.string().trim().optional().or(z.literal("")),
  legalDocSenderName: z.string().trim().optional().or(z.literal("")),
  legalDocSenderDate: z.string().optional().or(z.literal("")),
  legalDocReceiverName: z.string().trim().optional().or(z.literal("")),
  legalDocReceiverDate: z.string().optional().or(z.literal("")),

  accountsStatus: z.string().default("DRAFT"),
  isQualityPassed: z.boolean().default(false),
  qualityRemarks: z.string().trim().optional().or(z.literal("")),
  notes: z.string().trim().optional().or(z.literal("")),
});

export type DealFormData = z.infer<typeof dealFormSchema>;

export interface SyncedOperationStatus {
  id: string;
  operationNumber: string;
  stage: OperationStage;
  internalStage: string;
  status: string;
  assignedTlName: string | null;
  assignedTmName: string | null;
  updatedAt: string;
}

export interface SerializedDealService {
  id: string;
  subformExternalId?: string | null;
  dealId: string;
  serviceId: string | null;
  serviceName: string;
  minimumPrice: number;
  outsourceCost: number;
  totalPrice: number;
  withoutGstAmount: number;
  gstAmount: number;
  amountReceived: number;
  receivedGst: number;
  receivedWithoutGst: number;
  amountPending: number;
  paymentType?: string | null;
  paymentStage?: string | null;
  paymentReceivedDate?: string | null;
  successFeesPercent?: number | null;
  amountAfterDisbursement?: number | null;
  remarks: string | null;

  // Legal Subform
  teamType: string;
  legalStatus: LegalStatus;
  legalDocType: string | null;
  agreementTerms: string | null;
  legalRemarks: string | null;

  // Live Operation Child Sync
  operation?: SyncedOperationStatus | null;
}

export interface SerializedDealDocument {
  id: string;
  dealId: string;
  title: string;
  docType: string;
  fileUrl: string;
  fileKey: string;
  uploadedByName?: string | null;
  createdAt: string;
}

export interface SerializedLinkedOperation {
  id: string;
  operationNumber: string;
  serviceName: string;
  teamType: string;
  stage: string;
  internalStage: string;
  status: string;
  assignedTlName?: string | null;
  assignedTmName?: string | null;
  caCs1Name?: string | null;
  completionDate?: string | null;
}

export interface SerializedDeal {
  id: string;
  dealNumber: string;
  externalRefId?: string | null;
  importRefCode?: string | null;
  title: string;
  bookingDate: string;
  value: number;
  totalValue: number;
  subTotal: number;
  gstAmount: number;
  amountReceived: number;
  amountPending: number;
  currency: string;
  stage: DealStage;
  accountsStatus: string;
  internalLegalStatus: LegalStatus;
  panNumber: string | null;
  gstNumber?: string | null;
  state?: string | null;
  bankEntity?: string | null;
  paymentStatus?: string | null;
  r1ReceivedDate?: string | null;

  clientId: string | null;
  clientName: string;
  clientPhone: string;
  clientEmail: string | null;
  clientAlternatePhone: string | null;
  clientGender: string | null;
  clientState: string | null;
  clientCity: string | null;
  clientAddress: string | null;

  companyId: string | null;
  companyName: string;
  companyType: string | null;
  companyIncorporatedDate: string | null;
  companyAddress: string | null;

  assignedEmployeeId: string | null;
  assignedEmployeeName?: string | null;
  partnerBdmId: string | null;
  partnerBdmName?: string | null;

  paymentScreenshotUrl: string | null;
  paymentScreenshotKey: string | null;
  paymentScreenshotUrls: string[];

  // Legal Tracking Fields
  agreementTerms: string | null;
  legalRemarks: string | null;
  legalDocSenderName: string | null;
  legalDocSenderDate: string | null;
  legalDocReceiverName: string | null;
  legalDocReceiverDate: string | null;

  isQualityPassed: boolean;
  qualityRemarks: string | null;
  notes: string | null;

  services: SerializedDealService[];
  documents: SerializedDealDocument[];
  internalOperations?: SerializedLinkedOperation[];

  createdAt: string;
  updatedAt: string;
}

export interface DealMasterData {
  services: {
    id: string;
    name: string;
    minimumPrice: number;
    outsourcePrice: number;
    outsourceCost?: number;
    govtFee?: number;
    profFee?: number;
    remarks?: string | null;
    category?: string | null;
    defaultGstRate: number;
  }[];
  clients: {
    id: string;
    name: string;
    phone: string;
    alternatePhone: string | null;
    email: string | null;
    gender: string | null;
    state: string | null;
    city: string | null;
    address: string | null;
    companyId: string | null;
    companyName: string | null;
  }[];
  companies: {
    id: string;
    name: string;
    companyType: string | null;
    incorporatedDate: string | null;
    address: string | null;
  }[];
  employees: {
    id: string;
    name: string;
    department: string;
    systemRole: string;
  }[];
}
