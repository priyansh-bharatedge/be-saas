import { z } from "zod";
import { PaymentType, PaymentVerificationStatus, SalaryEntity } from "@prisma/client";

export const quickClientSchema = z.object({
  name: z.string().trim().min(2, "Client name is required"),
  phone: z
    .string()
    .trim()
    .min(10, "Phone number must be at least 10 digits")
    .max(15, "Phone number cannot exceed 15 digits"),
  email: z.string().trim().email("Valid email required").optional().or(z.literal("")),
});

export type QuickClientFormData = z.infer<typeof quickClientSchema>;

export const paymentRecordSchema = z.object({
  clientId: z.string().min(1, "Please select or create a client"),
  clientName: z.string().optional().or(z.literal("")),
  clientPhone: z.string().optional().or(z.literal("")),
  clientEmail: z.string().optional().or(z.literal("")),

  dealId: z.string().optional().or(z.literal("")),

  amount: z.coerce
    .number()
    .positive("Received amount must be greater than 0")
    .min(1, "Amount must be at least ₹1"),

  bankType: z.nativeEnum(SalaryEntity),
  paymentType: z.nativeEnum(PaymentType),
  paymentMode: z.string().default("BANK_TRANSFER"),
  transactionRef: z.string().trim().optional().or(z.literal("")),
  screenshotUrl: z.string().trim().optional().or(z.literal("")),
  screenshotKey: z.string().trim().optional().or(z.literal("")),
  screenshotUrls: z.array(z.string()).default([]),
  paymentDate: z.string().min(1, "Payment date is required"),
  remarks: z.string().trim().optional().or(z.literal("")),
});

export type PaymentRecordFormData = z.infer<typeof paymentRecordSchema>;

export const superAdminEditPaymentSchema = z.object({
  clientId: z.string().optional().or(z.literal("")),
  clientName: z.string().trim().min(2, "Client name must be at least 2 characters"),
  clientPhone: z
    .string()
    .trim()
    .min(10, "Phone number must be at least 10 digits")
    .max(20, "Phone number cannot exceed 20 digits"),
  clientEmail: z
    .string()
    .trim()
    .email("Valid email address required")
    .optional()
    .or(z.literal("")),
  dealId: z.string().optional().or(z.literal("")),
  amount: z.coerce
    .number()
    .positive("Collected amount must be greater than 0")
    .min(1, "Amount must be at least ₹1"),
  bankType: z.nativeEnum(SalaryEntity),
  paymentType: z.nativeEnum(PaymentType),
  paymentMode: z.string().trim().min(1, "Payment mode is required"),
  transactionRef: z.string().trim().optional().or(z.literal("")),
  paymentDate: z.string().min(1, "Payment date is required"),
  status: z.nativeEnum(PaymentVerificationStatus).optional(),
  recordedById: z.string().optional().or(z.literal("")),
  screenshotUrl: z.string().trim().optional().or(z.literal("")),
  screenshotKey: z.string().trim().optional().or(z.literal("")),
  screenshotUrls: z.array(z.string().trim()).default([]),
  remarks: z.string().trim().optional().or(z.literal("")),
});

export type SuperAdminEditPaymentData = z.infer<typeof superAdminEditPaymentSchema>;

/**
 * Normalizes multi-screenshot URLs alongside legacy single `screenshotUrl`
 * into a deduplicated ordered array without mutating legacy records.
 */
export function normalizePaymentScreenshots(
  screenshotUrls?: unknown,
  screenshotUrl?: string | null
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushUrl = (raw?: unknown) => {
    if (typeof raw !== "string") return;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    result.push(trimmed);
  };

  if (Array.isArray(screenshotUrls)) {
    for (const url of screenshotUrls) pushUrl(url);
  } else if (typeof screenshotUrls === "string" && screenshotUrls.trim()) {
    try {
      const parsed = JSON.parse(screenshotUrls);
      if (Array.isArray(parsed)) {
        for (const url of parsed) pushUrl(url);
      } else {
        pushUrl(screenshotUrls);
      }
    } catch {
      pushUrl(screenshotUrls);
    }
  }

  pushUrl(screenshotUrl);
  return result;
}

export interface SerializedPaymentRecord {
  id: string;
  receiptNumber: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string | null;
  companyName?: string | null;
  panNumber?: string | null;
  gstNumber?: string | null;
  dealId: string | null;
  dealNumber?: string | null;
  dealTitle?: string | null;
  amount: number;
  baseAmount?: number;
  gstAmount?: number;
  bankType: SalaryEntity;
  paymentType: PaymentType;
  status: PaymentVerificationStatus;
  paymentMode: string;
  transactionRef: string | null;
  screenshotUrl: string | null;
  screenshotKey: string | null;
  screenshotUrls?: string[];
  aiVerificationStatus?: "PENDING" | "MATCHED" | "MISMATCH" | "UNREADABLE";
  aiDetectedAmount?: number | null;
  aiAuditSummary?: string | null;
  aiAuditedAt?: string | null;
  paymentDate: string;
  remarks: string | null;
  isConvertedToDeal: boolean;
  verifiedById: string | null;
  verifiedByName?: string | null;
  verifiedAt: string | null;
  recordedById: string | null;
  recordedByName?: string | null;
  partnerBdmName?: string | null;
  branch?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentDealOption {
  id: string;
  dealNumber: string | null;
  title: string;
  clientId: string | null;
  companyId?: string | null;
  companyName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  clientName?: string | null;
  totalValue: number;
  amountReceived: number;
  amountPending: number;
  stage?: string;
  accountsStatus?: string;
}

export interface UnconvertedFirstPaymentOption {
  id: string;
  receiptNumber: string;
  amount: number;
  bankType: SalaryEntity;
  paymentDate: string;
  status: PaymentVerificationStatus;
}

export interface PaymentMasterData {
  clients: {
    id: string;
    name: string;
    phone: string;
    email: string | null;
    companyId?: string | null;
    companyName: string | null;
  }[];
  deals: PaymentDealOption[];
  employees?: {
    id: string;
    name: string;
    department: string;
    employeeId: string;
  }[];
}
