"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { StickyHorizontalTable } from "@/components/ui/StickyHorizontalTable";
import { DynamicFilterBuilder } from "@/components/crm/DynamicFilterBuilder";
import {
  FilterCondition,
  FilterFieldDef,
  FilterLogic,
  evaluateDynamicFilters,
} from "@/lib/crm/dynamic-filter";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  IndianRupee,
  Plus,
  Search,
  UploadCloud,
  CheckCircle2,
  Clock,
  XCircle,
  Landmark,
  Building2,
  Phone,
  User,
  ShieldCheck,
  TrendingUp,
  FileText,
  ExternalLink,
  Sparkles,
  ArrowRight,
  Eye,
  Pencil,
  Trash2,
  Lock,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import PaymentRecordFormModal from "@/components/crm/PaymentRecordFormModal";
import PaymentDetailModal from "@/components/crm/PaymentDetailModal";
import EditPaymentModal from "@/components/crm/EditPaymentModal";
import AccountsPaymentVerifyModal from "@/components/crm/AccountsPaymentVerifyModal";
import BulkImportWizard from "@/components/shared/BulkImportWizard";
import BulkExportMenu from "@/components/shared/BulkExportMenu";
import SuperAdminBulkActionBar from "@/components/shared/SuperAdminBulkActionBar";
import { useIsSuperAdmin } from "@/hooks/useIsSuperAdmin";
import { usePermissions } from "@/hooks/usePermissions";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useSuperAdminBulkSelect } from "@/hooks/useSuperAdminBulkSelect";
import { openDocumentPreview } from "@/components/modals/DocumentPreviewModal";
import ConfirmationModal from "@/components/ui/confirmation-modal";
import {
  SerializedPaymentRecord,
  PaymentRecordFormData,
  PaymentMasterData,
  PaymentDealOption,
  normalizePaymentScreenshots,
} from "@/lib/validations/payment";
import {
  verifyPaymentRecordAction,
  rejectPaymentRecordAction,
  convertPaymentToDraftDealAction,
  bulkUploadPaymentsAction,
} from "@/lib/actions/payments";
import {
  PaymentVerificationStatus,
  PaymentType,
  SalaryEntity,
} from "@prisma/client";

interface PaymentsViewProps {
  initialPayments: SerializedPaymentRecord[];
  masterData: PaymentMasterData;
  isAccountsUser: boolean;
  canSwitchBankEntity?: boolean;
  canManageAll: boolean;
  currentUserId?: string;
}

export default function PaymentsView({
  initialPayments,
  masterData,
  isAccountsUser,
  canSwitchBankEntity = false,
  canManageAll,
  currentUserId = "",
}: PaymentsViewProps) {
  const router = useRouter();
  const [payments, setPayments] = useState<SerializedPaymentRecord[]>(initialPayments);
  const [masterDataState, setMasterDataState] = useState<PaymentMasterData>(masterData);
  const [activeTab, setActiveTab] = useState<"ALL" | "VERIFIED" | "PENDING">("ALL");

  useEffect(() => {
    setMasterDataState(masterData);
  }, [masterData]);
  const [search, setSearch] = useState("");
  const [bankFilter, setBankFilter] = useState<string>("ALL");
  const [dynLogic, setDynLogic] = useState<FilterLogic>("AND");
  const [dynConditions, setDynConditions] = useState<FilterCondition[]>([]);
  const [activeSavedFilterId, setActiveSavedFilterId] = useState<string | null>(null);

  // Modal States
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [viewPayment, setViewPayment] = useState<SerializedPaymentRecord | null>(null);
  const [editTarget, setEditTarget] = useState<SerializedPaymentRecord | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [verifyTarget, setVerifyTarget] = useState<SerializedPaymentRecord | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<SerializedPaymentRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const isSuperAdmin = useIsSuperAdmin();
  const { can } = usePermissions();
  const canCreatePayment = can("CRM", "payment_records", "canCreate");
  const canDeletePayment = can("CRM", "payment_records", "canDelete");
  const canImportPayment = can("CRM", "payment_records", "canImport");
  const canExportPayment = can("CRM", "payment_records", "canExport");
  const canApprovePayment = can("CRM", "payment_records", "canApprove");
  const canCreateDealFromPayment = can("CRM", "deals", "canCreate");
  const canBulkDeletePayment = isSuperAdmin && canDeletePayment;
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const {
    selectedIds: selectedPaymentIds,
    isDeleting: isBulkDeleting,
    toggleOne: togglePaymentOne,
    togglePageAll: togglePaymentAll,
    clearSelection: clearPaymentSelection,
    getPageSelectionState: getPaymentSelectionState,
    runBulkDelete: runPaymentBulkDelete,
  } = useSuperAdminBulkSelect();

  // Convert to deal loading & inline Bank Entity switching
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [bankSwitchingId, setBankSwitchingId] = useState<string | null>(null);
  const allowBankEntitySwitch = Boolean(canSwitchBankEntity || isSuperAdmin);

  // Transitions
  const [isPending, startTransition] = useTransition();

  // Metrics Calculations
  const totalAmountCollected = payments.reduce((acc, p) => acc + p.amount, 0);
  const verifiedAmount = payments
    .filter((p) => p.status === PaymentVerificationStatus.VERIFIED)
    .reduce((acc, p) => acc + p.amount, 0);
  const pendingCount = payments.filter(
    (p) => p.status === PaymentVerificationStatus.UNVERIFIED
  ).length;
  const pendingAmount = payments
    .filter((p) => p.status === PaymentVerificationStatus.UNVERIFIED)
    .reduce((acc, p) => acc + p.amount, 0);

  const bsplTotal = payments
    .filter((p) => p.bankType === SalaryEntity.BSPL && p.status === PaymentVerificationStatus.VERIFIED)
    .reduce((acc, p) => acc + p.amount, 0);

  const bsaplTotal = payments
    .filter((p) => p.bankType === SalaryEntity.BSAPL && p.status === PaymentVerificationStatus.VERIFIED)
    .reduce((acc, p) => acc + p.amount, 0);

  const paymentFilterFields = useMemo<FilterFieldDef<SerializedPaymentRecord>[]>(
    () => [
      // Core & Verification
      { key: "receiptNumber", label: "Receipt #", type: "text", group: "Core & Verification", accessor: (p) => p.receiptNumber },
      { key: "dealNumber", label: "Deal #", type: "text", group: "Core & Verification", accessor: (p) => p.dealNumber || "" },
      {
        key: "paymentType",
        label: "Payment Type",
        type: "select",
        group: "Core & Verification",
        options: [
          { label: "First Payment", value: PaymentType.FIRST_PAYMENT },
          { label: "Remaining Payment", value: PaymentType.REMAINING_PAYMENT },
        ],
        accessor: (p) => p.paymentType,
      },
      { key: "paymentMode", label: "Payment Mode", type: "select", group: "Core & Verification", accessor: (p) => p.paymentMode },
      {
        key: "bankType",
        label: "Bank Entity",
        type: "select",
        group: "Core & Verification",
        options: [
          { label: "BSPL", value: SalaryEntity.BSPL },
          { label: "BSAPL", value: SalaryEntity.BSAPL },
        ],
        accessor: (p) => p.bankType,
      },
      {
        key: "transactionRef",
        label: "UTR / Transaction Reference #",
        type: "text",
        group: "Core & Verification",
        accessor: (p) => p.transactionRef || "",
      },
      {
        key: "status",
        label: "Verification Status",
        type: "select",
        group: "Core & Verification",
        options: [
          { label: "Pending Accounts", value: PaymentVerificationStatus.UNVERIFIED },
          { label: "Verified", value: PaymentVerificationStatus.VERIFIED },
          { label: "Rejected", value: PaymentVerificationStatus.REJECTED },
        ],
        accessor: (p) => p.status,
      },
      {
        key: "hasProof",
        label: "Has Payment Proof",
        type: "select",
        group: "Core & Verification",
        options: [
          { label: "Yes", value: "Yes" },
          { label: "No", value: "No" },
        ],
        accessor: (p) =>
          normalizePaymentScreenshots(p.screenshotUrls, p.screenshotUrl).length > 0
            ? "Yes"
            : "No",
      },
      { key: "remarks", label: "Remarks / Notes", type: "text", group: "Core & Verification", accessor: (p) => p.remarks || "" },

      // Client & Company Details
      { key: "clientName", label: "Client Name", type: "text", group: "Client & Company Details", accessor: (p) => p.clientName },
      { key: "companyName", label: "Company Name", type: "text", group: "Client & Company Details", accessor: (p) => p.companyName || "" },
      { key: "clientEmail", label: "Email", type: "text", group: "Client & Company Details", accessor: (p) => p.clientEmail || "" },
      {
        key: "clientPhone",
        label: "Phone / Mobile Number",
        type: "text",
        group: "Client & Company Details",
        normalizePhone: true,
        accessor: (p) => p.clientPhone,
      },
      { key: "panNumber", label: "PAN Number", type: "text", group: "Client & Company Details", accessor: (p) => p.panNumber || "" },
      { key: "gstNumber", label: "GST Number", type: "text", group: "Client & Company Details", accessor: (p) => p.gstNumber || "" },

      // Staff & Dates
      {
        key: "recordedByName",
        label: "Staff / Primary BDM",
        type: "select",
        group: "Staff & Dates",
        accessor: (p) => p.recordedByName || "",
      },
      {
        key: "partnerBdmName",
        label: "Partner BDM",
        type: "select",
        group: "Staff & Dates",
        accessor: (p) => p.partnerBdmName || "",
      },
      { key: "branch", label: "Branch", type: "select", group: "Staff & Dates", accessor: (p) => p.branch || "" },
      {
        key: "verifiedByName",
        label: "Verified By",
        type: "select",
        group: "Staff & Dates",
        accessor: (p) => p.verifiedByName || "",
      },
      { key: "paymentDate", label: "Payment Date", type: "date", group: "Staff & Dates", accessor: (p) => p.paymentDate },
      { key: "verifiedAt", label: "Verified Date", type: "date", group: "Staff & Dates", accessor: (p) => p.verifiedAt },
      { key: "createdAt", label: "Created Date", type: "date", group: "Staff & Dates", accessor: (p) => p.createdAt },

      // Financials
      { key: "amount", label: "Amount (₹)", type: "number", group: "Financials", accessor: (p) => p.amount },
      { key: "gstAmount", label: "GST Portion (₹)", type: "number", group: "Financials", accessor: (p) => p.gstAmount ?? 0 },
      { key: "baseAmount", label: "Base Amount (Excl. GST)", type: "number", group: "Financials", accessor: (p) => p.baseAmount ?? p.amount },
    ],
    []
  );

  // Filtered List based on Tab, Bank Type, Search, and Dynamic Filter Builder
  const baseFilteredPayments = payments.filter((p) => {
    // Tab filter
    if (activeTab === "VERIFIED" && p.status !== PaymentVerificationStatus.VERIFIED) return false;
    if (activeTab === "PENDING" && p.status !== PaymentVerificationStatus.UNVERIFIED) return false;

    // Bank filter
    if (bankFilter !== "ALL" && p.bankType !== bankFilter) return false;

    // Search filter
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      const match =
        p.receiptNumber.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.clientPhone.includes(q) ||
        (p.transactionRef && p.transactionRef.toLowerCase().includes(q)) ||
        (p.dealNumber && p.dealNumber.toLowerCase().includes(q));
      if (!match) return false;
    }

    return true;
  });

  const filteredPayments = useMemo(
    () =>
      evaluateDynamicFilters(
        baseFilteredPayments,
        paymentFilterFields,
        dynLogic,
        dynConditions
      ),
    [baseFilteredPayments, paymentFilterFields, dynLogic, dynConditions]
  );

  // Handle Form Submit via /api/crm/payments (POST)
  const handleCreatePayment = async (data: PaymentRecordFormData) => {
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/crm/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const res = await response.json();
      if (response.ok && res.success && res.data) {
        setPayments((prev) => [res.data!, ...prev]);
        toast.success(`Payment receipt ${res.data.receiptNumber} recorded! Accounts notified.`);
        setIsFormOpen(false);
        router.refresh();
      } else {
        toast.error(res.error || "Failed to save payment record.");
      }
    } catch (err: any) {
      toast.error(err.message || "An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Accounts Verification
  const handleVerifyPayment = async (
    paymentId: string,
    bankType: SalaryEntity,
    remarks?: string
  ) => {
    setIsVerifying(true);
    try {
      const res = await verifyPaymentRecordAction(paymentId, bankType, remarks);
      if (res.success && res.data) {
        setPayments((prev) =>
          prev.map((item) => (item.id === paymentId ? res.data! : item))
        );
        toast.success(
          res.data.dealNumber
            ? `Receipt ${res.data.receiptNumber} verified under ${bankType}! Linked to Deal ${res.data.dealNumber}.`
            : `Receipt ${res.data.receiptNumber} verified under ${bankType}!`
        );
        setVerifyTarget(null);
        router.refresh();
      } else {
        toast.error(res.error || "Verification failed.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setIsVerifying(false);
    }
  };

  // Handle Accounts Rejection
  const handleRejectPayment = async (paymentId: string, reason: string) => {
    setIsVerifying(true);
    try {
      const res = await rejectPaymentRecordAction(paymentId, reason);
      if (res.success) {
        setPayments((prev) =>
          prev.map((item) =>
            item.id === paymentId
              ? {
                  ...item,
                  status: PaymentVerificationStatus.REJECTED,
                  remarks: reason ? `[Rejected]: ${reason}` : item.remarks,
                }
              : item
          )
        );
        toast.success("Payment receipt marked as rejected.");
        setVerifyTarget(null);
      } else {
        toast.error(res.error || "Rejection failed.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setIsVerifying(false);
    }
  };

  // Handle 1-Click Convert to Deal
  const handleConvertToDeal = async (payment: SerializedPaymentRecord) => {
    if (convertingId) return;
    setConvertingId(payment.id);
    try {
      const res = await convertPaymentToDraftDealAction(payment.id);
      if (res.success && res.data?.dealId) {
        const { dealId, dealNumber, alreadyConverted } = res.data;
        setPayments((prev) =>
          prev.map((p) =>
            p.id === payment.id
              ? {
                  ...p,
                  isConvertedToDeal: true,
                  dealId,
                  dealNumber: dealNumber || p.dealNumber,
                }
              : p
          )
        );
        router.refresh();
        toast.success(
          alreadyConverted
            ? `Linked to existing Deal ${dealNumber || ""}! Redirecting...`.trim()
            : `Draft deal ${dealNumber || ""} created! Redirecting to Deal builder...`.trim()
        );
        router.push(`/crm/deals?openDealId=${dealId}`);
      } else {
        toast.error(res.error || "Failed to convert payment to Deal.");
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setConvertingId(null);
    }
  };

  // Inline Bank Entity switch (Accounts / Super Admin only)
  const handleBankEntitySwitch = async (
    payment: SerializedPaymentRecord,
    nextBankType: SalaryEntity
  ) => {
    if (!allowBankEntitySwitch || payment.bankType === nextBankType || bankSwitchingId) {
      return;
    }
    setBankSwitchingId(payment.id);
    try {
      const response = await fetch(`/api/crm/payments/${payment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankType: nextBankType }),
      });
      const res = await response.json();
      if (response.ok && res.success && res.data) {
        setPayments((prev) =>
          prev.map((item) => (item.id === payment.id ? res.data! : item))
        );
        setViewPayment((prev) => (prev?.id === payment.id ? res.data! : prev));
        toast.success(`Bank Entity updated to ${nextBankType} for ${payment.receiptNumber}.`);
        router.refresh();
      } else {
        toast.error(res.error || "Failed to update Bank Entity.");
      }
    } catch {
      toast.error("Network error while updating Bank Entity.");
    } finally {
      setBankSwitchingId(null);
    }
  };

  // Handle Delete via DELETE /api/crm/payments/[id]
  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/crm/payments/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const res = await response.json();
      if (response.ok && res.success) {
        setPayments((prev) => prev.filter((p) => p.id !== deleteTarget.id));
        toast.success(`Receipt #${deleteTarget.receiptNumber} deleted.`);
        setDeleteTarget(null);
        router.refresh();
      } else {
        toast.error(res.error || "Failed to delete payment.");
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred.");
    } finally {
      setIsDeleting(false);
    }
  };

  const getStatusBadge = (status: PaymentVerificationStatus) => {
    switch (status) {
      case PaymentVerificationStatus.VERIFIED:
        return (
          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300">
            Verified
          </Badge>
        );
      case PaymentVerificationStatus.UNVERIFIED:
        return (
          <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-300">
            Pending Accounts
          </Badge>
        );
      case PaymentVerificationStatus.REJECTED:
        return (
          <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-300">
            Declined
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <PermissionGuard product="CRM" moduleKey="payment_records">
    <div className="space-y-6">
      {/* 1. FINANCIAL METRIC CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Total Collections
              </p>
              <h3 className="text-2xl font-bold text-slate-900 mt-1">
                ₹{totalAmountCollected.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">{payments.length} total receipts logged</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700">
              <IndianRupee className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Accounts Verified
              </p>
              <h3 className="text-2xl font-bold text-emerald-700 mt-1">
                ₹{verifiedAmount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">Credited to corporate accounts</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Pending Verification
              </p>
              <h3 className="text-2xl font-bold text-amber-600 mt-1">
                ₹{pendingAmount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h3>
              <p className="text-[11px] text-amber-600 font-medium mt-0.5">
                {pendingCount} receipt{pendingCount === 1 ? "" : "s"} await statement check
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <Clock className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/70 backdrop-blur-md border-slate-200/80 shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                BSPL vs BSAPL Split
              </p>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs font-bold text-[#F0944D]">
                  BSPL: ₹{bsplTotal.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                </span>
                <span className="text-slate-300">|</span>
                <span className="text-xs font-bold text-sky-700">
                  BSAPL: ₹{bsaplTotal.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">Verified entity totals</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-700">
              <Landmark className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 2. DYNAMIC 3-TAB NAVIGATION (ACCOUNTS VIEW) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200/80 pb-2 gap-2">
        <div className="w-full overflow-x-auto flex items-center gap-2 whitespace-nowrap py-0.5">
          <button
            type="button"
            onClick={() => setActiveTab("ALL")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === "ALL"
                ? "bg-gradient-to-r from-[#ACCAD5]/30 to-[#F0944D]/20 text-slate-900 border border-slate-300/80 shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            All Records ({payments.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("VERIFIED")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === "VERIFIED"
                ? "bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Verified Records ({payments.filter((p) => p.status === PaymentVerificationStatus.VERIFIED).length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("PENDING")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === "PENDING"
                ? "bg-amber-50 text-amber-800 border border-amber-300 shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Pending Verification ({pendingCount})
          </button>
        </div>

        {isAccountsUser && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
            <ShieldCheck className="h-3.5 w-3.5" />
            Accounts Verification Authority Active
          </span>
        )}
      </div>

      {/* 3. FILTER & ACTION TOOLBAR */}
      <div className="relative z-50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200/80 shadow-xs">
        <div className="flex flex-1 items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search by receipt #, client, phone, UTR #, or deal..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 text-xs bg-white/80 border-slate-200/80 shadow-2xs h-9"
            />
          </div>

          <select
            value={bankFilter}
            onChange={(e) => setBankFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white/90 px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
          >
            <option value="ALL">All Bank Entities</option>
            <option value={SalaryEntity.BSPL}>BSPL</option>
            <option value={SalaryEntity.BSAPL}>BSAPL</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {canBulkDeletePayment && selectedPaymentIds.length > 0 && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-50 border border-orange-200 text-xs text-[#F0944D] font-semibold">
              <span>{selectedPaymentIds.length} selected</span>
              <button
                type="button"
                onClick={clearPaymentSelection}
                className="text-[10px] underline hover:text-orange-700 ml-1 cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}

          {canExportPayment && (
            <BulkExportMenu
              moduleKey="payments"
              selectedIds={selectedPaymentIds}
              totalCount={filteredPayments.length}
              searchQuery={search}
            />
          )}

          {canImportPayment && (
            <Button
              variant="outline"
              onClick={() => setIsBulkOpen(true)}
              className="h-9 text-xs gap-1.5 text-slate-700 border-slate-200/80 shadow-2xs font-medium"
            >
              <UploadCloud className="h-3.5 w-3.5 text-[#F0944D]" />
              Import Payments
            </Button>
          )}

          {canCreatePayment && (
            <Button
              onClick={() => setIsFormOpen(true)}
              className="h-9 text-xs font-semibold bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 shadow-xs hover:opacity-95"
            >
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              Log New Payment
            </Button>
          )}
        </div>
      </div>

      {/* Zoho-Style Dynamic Filter Builder & Private Saved Filters */}
      <DynamicFilterBuilder
        module="PAYMENTS"
        fields={paymentFilterFields}
        rows={payments}
        logic={dynLogic}
        conditions={dynConditions}
        activeSavedFilterId={activeSavedFilterId}
        onApply={(nextLogic, nextConds, nextSavedId) => {
          setDynLogic(nextLogic);
          setDynConditions(nextConds);
          setActiveSavedFilterId(nextSavedId ?? null);
        }}
      />

      {/* 4. PAYMENTS DATA TABLE */}
      <div className="rounded-2xl border border-slate-200/80 bg-white/70 backdrop-blur-md shadow-xs overflow-x-clip">
        <StickyHorizontalTable>
          <table className="w-full min-w-[1200px] text-left text-xs text-slate-600">
            <thead className="bg-slate-50/80 border-b border-slate-200 text-[11px] uppercase tracking-wider font-semibold text-slate-700">
              <tr>
                {canBulkDeletePayment && (
                  <th className="py-3 px-3 w-10 text-center">
                    <input
                      ref={(el) => {
                        if (el) {
                          el.indeterminate = getPaymentSelectionState(filteredPayments.map((p) => p.id)).isIndeterminate;
                        }
                      }}
                      type="checkbox"
                      checked={getPaymentSelectionState(filteredPayments.map((p) => p.id)).isAllPageSelected}
                      onChange={() => togglePaymentAll(filteredPayments.map((p) => p.id))}
                      className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                    />
                  </th>
                )}
                <th className="px-4 py-3.5">Receipt #</th>
                <th className="px-4 py-3.5">Client & Contact</th>
                <th className="px-4 py-3.5">Amount</th>
                <th className="px-4 py-3.5">Bank Entity</th>
                <th className="px-4 py-3.5">Payment Type</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Proof</th>
                <th className="px-4 py-3.5">Staff / BDM</th>
                <th className="px-4 py-3.5">Remarks</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPayments.length === 0 ? (
                <tr>
                  <td colSpan={canBulkDeletePayment ? 11 : 10} className="px-4 py-12 text-center text-slate-400">
                    <IndianRupee className="h-8 w-8 mx-auto mb-2 text-slate-300" />
                    <p className="font-medium text-slate-600">No payment receipts found</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Log your first advance or installment payment receipt using the button above.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 transition-colors group">
                    {canBulkDeletePayment && (
                      <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedPaymentIds.includes(p.id)}
                          onChange={() => togglePaymentOne(p.id)}
                          className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D] cursor-pointer"
                        />
                      </td>
                    )}
                    {/* Receipt Ref & Date */}
                    <td className="px-4 py-3.5 font-medium text-slate-900">
                      <div className="flex flex-col">
                        <span className="font-semibold text-slate-900 tracking-tight flex items-center gap-1.5">
                          <IndianRupee className="h-3.5 w-3.5 text-[#F0944D]" />
                          {p.receiptNumber}
                        </span>
                        <span className="text-[10px] text-slate-400 mt-0.5">
                          {p.paymentDate}
                        </span>
                      </div>
                    </td>

                    {/* Client Name & Phone */}
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col">
                        <span className="font-medium text-slate-800">{p.clientName}</span>
                        <span className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {p.clientPhone}
                        </span>
                      </div>
                    </td>

                    {/* Amount */}
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col">
                        <span className="font-bold text-slate-900 text-sm">
                          ₹{p.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-[10px] text-slate-400 capitalize">
                          {p.paymentMode.toLowerCase().replace("_", " ")}
                        </span>
                      </div>
                    </td>

                    {/* Bank Entity */}
                    <td className="px-4 py-3.5">
                      {allowBankEntitySwitch ? (
                        <select
                          aria-label={`Bank Entity for ${p.receiptNumber}`}
                          value={p.bankType}
                          disabled={bankSwitchingId === p.id}
                          onChange={(e) =>
                            handleBankEntitySwitch(p, e.target.value as SalaryEntity)
                          }
                          className={`h-7 rounded-md border px-2 text-[11px] font-semibold shadow-2xs focus:outline-none focus:ring-2 cursor-pointer transition-colors disabled:opacity-60 ${
                            p.bankType === SalaryEntity.BSPL
                              ? "bg-amber-50 text-amber-800 border-amber-200 focus:ring-amber-300"
                              : "bg-sky-50 text-sky-800 border-sky-200 focus:ring-sky-300"
                          }`}
                        >
                          <option value={SalaryEntity.BSPL}>BSPL</option>
                          <option value={SalaryEntity.BSAPL}>BSAPL</option>
                        </select>
                      ) : p.bankType === SalaryEntity.BSPL ? (
                        <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200">
                          BSPL
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-200">
                          BSAPL
                        </Badge>
                      )}
                    </td>

                    {/* Payment Type & Linked Deal */}
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col space-y-1">
                        <span className="inline-block text-[11px] font-semibold text-slate-700">
                          {p.paymentType === PaymentType.FIRST_PAYMENT ? "First Payment" : "Remaining"}
                        </span>
                        {p.dealNumber && (
                          <span className="text-[10px] text-sky-600 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200 w-fit">
                            Deal: {p.dealNumber}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Status */}
                    <td className="px-4 py-3.5">{getStatusBadge(p.status)}</td>

                    {/* Proof Screenshot */}
                    <td className="px-4 py-3.5">
                      {(() => {
                        const screenshots = normalizePaymentScreenshots(
                          p.screenshotUrls,
                          p.screenshotUrl
                        );
                        if (screenshots.length === 0) {
                          return <span className="text-slate-400 text-[11px] italic">None</span>;
                        }
                        if (screenshots.length > 1) {
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewPayment(p);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 hover:text-sky-800 hover:underline cursor-pointer"
                              title="View all attached payment screenshots"
                            >
                              <Eye className="h-3 w-3" />
                              Screenshots ({screenshots.length})
                            </button>
                          );
                        }
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDocumentPreview(
                                screenshots[0],
                                `Payment Proof — ${p.clientName} (₹${p.amount.toLocaleString("en-IN")})`,
                                /\.pdf($|\?)/i.test(screenshots[0]) ? "pdf" : "image"
                              );
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 hover:text-sky-800 hover:underline cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            Screenshot
                          </button>
                        );
                      })()}
                    </td>

                    {/* Staff / BDM & Accounts */}
                    <td className="px-4 py-3.5 text-slate-600">
                      <div className="flex flex-col">
                        <span className="text-[11px] font-medium text-slate-800">
                          {p.recordedByName || "Sales TM"}
                        </span>
                        {p.verifiedByName && (
                          <span className="text-[10px] text-emerald-600">
                            Verified: {p.verifiedByName}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Remarks */}
                    <td className="px-4 py-3.5 max-w-[200px]">
                      {p.remarks?.trim() ? (
                        <p
                          className="text-[11px] text-slate-600 truncate"
                          title={p.remarks}
                        >
                          {p.remarks}
                        </p>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">—</span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3.5 text-right">
                      {(() => {
                        const isOwner = Boolean(currentUserId && p.recordedById === currentUserId);
                        const isPendingAccounts = p.status === PaymentVerificationStatus.UNVERIFIED;
                        const canEditRow = isSuperAdmin || (isOwner && isPendingAccounts);
                        const canDeleteRow = isSuperAdmin || (isOwner && isPendingAccounts);
                        const showVerifiedLock =
                          !isSuperAdmin &&
                          isOwner &&
                          p.status === PaymentVerificationStatus.VERIFIED;

                        return (
                          <div className="flex items-center justify-end gap-1.5">
                            {/* View Payment Receipt */}
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setViewPayment(p)}
                              className="h-7 w-7 text-slate-500 hover:text-sky-600 hover:bg-sky-50 transition-colors"
                              title="View Payment Details"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>

                            {/* Edit Record (SUPER_ADMIN always, or creator BDM while Pending Accounts) */}
                            {canEditRow && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setEditTarget(p)}
                                className="h-7 w-7 text-slate-500 hover:text-[#C66318] hover:bg-orange-50 transition-colors"
                                title={
                                  isSuperAdmin
                                    ? "Edit Payment Record (Super Admin)"
                                    : "Edit Pending Payment Record"
                                }
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}

                            {/* Lock indicator once verified for non-Super Admin owner */}
                            {showVerifiedLock && (
                              <span
                                title="Verified records can only be modified by Super Admin"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-300 cursor-not-allowed"
                              >
                                <Lock className="h-3.5 w-3.5" />
                              </span>
                            )}

                            {/* 1-Click Convert to Deal or View Linked Deal */}
                            {p.dealId ? (
                              <Link
                                href={`/crm/deals?openDealId=${p.dealId}`}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 transition-colors"
                                title="Open Linked Deal"
                              >
                                <ExternalLink className="h-3 w-3" />
                                View Deal{p.dealNumber ? ` (${p.dealNumber})` : ""}
                              </Link>
                            ) : (
                              canCreateDealFromPayment &&
                              p.paymentType === PaymentType.FIRST_PAYMENT &&
                              !p.isConvertedToDeal &&
                              p.status === PaymentVerificationStatus.VERIFIED && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={Boolean(convertingId)}
                                  onClick={() => handleConvertToDeal(p)}
                                  className="h-7 text-[11px] font-semibold text-amber-700 border-amber-300 hover:bg-amber-50 gap-1"
                                  title="Convert Verified Payment into a Deal"
                                >
                                  {convertingId === p.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="h-3 w-3 text-amber-600" />
                                  )}
                                  {convertingId === p.id ? "Converting..." : "Convert to Deal"}
                                </Button>
                              )
                            )}

                            {/* Accounts Review & Verify Button */}
                            {isAccountsUser && canApprovePayment && isPendingAccounts && (
                              <Button
                                size="sm"
                                onClick={() => setVerifyTarget(p)}
                                className="h-7 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                              >
                                <ShieldCheck className="h-3 w-3" />
                                Verify
                              </Button>
                            )}

                            {/* Delete Button (Super Admin Only) */}
                            {isSuperAdmin && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setDeleteTarget(p)}
                                className="h-7 w-7 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                                title="Delete receipt"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </StickyHorizontalTable>
      </div>

      {/* 5. MODALS */}
      <PaymentDetailModal
        open={Boolean(viewPayment)}
        onOpenChange={(open) => !open && setViewPayment(null)}
        payment={viewPayment}
        isConverting={Boolean(viewPayment && convertingId === viewPayment.id)}
        canEdit={Boolean(
          viewPayment &&
            (isSuperAdmin ||
              (Boolean(currentUserId && viewPayment.recordedById === currentUserId) &&
                viewPayment.status === PaymentVerificationStatus.UNVERIFIED))
        )}
        onEdit={(p) => setEditTarget(p)}
        onConvertToDeal={
          canCreateDealFromPayment &&
          viewPayment &&
          viewPayment.paymentType === PaymentType.FIRST_PAYMENT &&
          viewPayment.status === PaymentVerificationStatus.VERIFIED &&
          !viewPayment.dealId
            ? (paymentId) => {
                const match = payments.find((p) => p.id === paymentId);
                if (match) handleConvertToDeal(match);
              }
            : undefined
        }
      />

      <EditPaymentModal
        key={editTarget?.id || "closed"}
        open={Boolean(editTarget)}
        onOpenChange={(open) => !open && setEditTarget(null)}
        payment={editTarget}
        masterData={masterDataState}
        isSuperAdmin={isSuperAdmin}
        canSwitchBankEntity={allowBankEntitySwitch}
        onSuccess={(updated) => {
          setPayments((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item))
          );
          setViewPayment((prev) => (prev?.id === updated.id ? updated : prev));
          window.dispatchEvent(new Event("sidebar-counts-refresh"));
          router.refresh();
        }}
      />

      <PaymentRecordFormModal
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        masterData={masterDataState}
        onSubmit={handleCreatePayment}
        onClientCreated={(newClient) => {
          setMasterDataState((prev) => ({
            ...prev,
            clients: [newClient, ...prev.clients.filter((c) => c.id !== newClient.id)],
          }));
        }}
        onDealCreated={(newDeal: PaymentDealOption) => {
          setMasterDataState((prev) => ({
            ...prev,
            deals: [newDeal, ...prev.deals.filter((d) => d.id !== newDeal.id)],
          }));
        }}
        isSubmitting={isSubmitting}
      />

      <AccountsPaymentVerifyModal
        open={Boolean(verifyTarget)}
        onOpenChange={(open) => !open && setVerifyTarget(null)}
        payment={verifyTarget}
        onVerify={handleVerifyPayment}
        onReject={handleRejectPayment}
        isProcessing={isVerifying}
      />

      <ConfirmationModal
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Payment Receipt"
        description={`Are you sure you want to delete Receipt #${deleteTarget?.receiptNumber}? This action cannot be undone.`}
        confirmLabel="Delete Receipt"
        isDestructive={true}
        onConfirm={handleDeleteConfirm}
        isPending={isDeleting}
      />

      {/* Bulk Import Wizard Modal */}
      {canImportPayment && (
        <BulkImportWizard
          open={isBulkOpen}
          onOpenChange={setIsBulkOpen}
          moduleKey="payments"
          onSuccess={() => window.location.reload()}
        />
      )}

      <SuperAdminBulkActionBar
        isSuperAdmin={canBulkDeletePayment}
        selectedCount={selectedPaymentIds.length}
        moduleName="Payment"
        onClear={clearPaymentSelection}
        isDeleting={isBulkDeleting}
        onConfirmDelete={() =>
          runPaymentBulkDelete({
            moduleKey: "payments",
            onDeleted: (deletedIds) => {
              setPayments((prev) => prev.filter((item) => !deletedIds.includes(item.id)));
              router.refresh();
            },
          })
        }
      />
    </div>
    </PermissionGuard>
  );
}
