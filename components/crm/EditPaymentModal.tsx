"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Eye,
  FileText,
  Images,
  Loader2,
  Pencil,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import {
  PaymentType,
  PaymentVerificationStatus,
  SalaryEntity,
} from "@prisma/client";
import {
  PaymentDealOption,
  PaymentMasterData,
  SerializedPaymentRecord,
  normalizePaymentScreenshots,
} from "@/lib/validations/payment";
import {
  matchClientDealCriteria,
  formatLinkedDealOptionLabel,
} from "@/lib/crm/phone-utils";
import { openDocumentPreview } from "@/components/modals/DocumentPreviewModal";
import { toast } from "sonner";

interface EditPaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payment: SerializedPaymentRecord | null;
  masterData: PaymentMasterData;
  isSuperAdmin?: boolean;
  canSwitchBankEntity?: boolean;
  onSuccess: (updated: SerializedPaymentRecord) => void;
}

const STANDARD_PAYMENT_MODES = [
  { value: "UPI", label: "UPI / QR Code" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "NEFT_RTGS", label: "NEFT / RTGS" },
  { value: "CASH", label: "Cash" },
  { value: "CHEQUE", label: "Cheque" },
  { value: "PAYMENT_GATEWAY", label: "Online Gateway / Card" },
];

export default function EditPaymentModal({
  open,
  onOpenChange,
  payment,
  masterData,
  isSuperAdmin = false,
  canSwitchBankEntity = false,
  onSuccess,
}: EditPaymentModalProps) {
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [amount, setAmount] = useState<string>("");
  const [paymentType, setPaymentType] = useState<PaymentType>(PaymentType.FIRST_PAYMENT);
  const [paymentMode, setPaymentMode] = useState<string>("UPI");
  const [bankType, setBankType] = useState<SalaryEntity>(SalaryEntity.BSPL);
  const [transactionRef, setTransactionRef] = useState("");
  const [paymentDate, setPaymentDate] = useState("");
  const [status, setStatus] = useState<PaymentVerificationStatus>(
    PaymentVerificationStatus.UNVERIFIED
  );
  const [recordedById, setRecordedById] = useState("");
  const [dealId, setDealId] = useState("");
  const [remarks, setRemarks] = useState("");
  const [screenshots, setScreenshots] = useState<string[]>([]);
  const [primaryKey, setPrimaryKey] = useState<string>("");
  const [liveMatchedDeals, setLiveMatchedDeals] = useState<PaymentDealOption[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (open && payment) {
      setClientName(payment.clientName || "");
      setClientPhone(payment.clientPhone || "");
      setClientEmail(payment.clientEmail || "");
      setAmount(String(payment.amount ?? ""));
      setPaymentType(payment.paymentType);
      setPaymentMode(payment.paymentMode || "BANK_TRANSFER");
      setBankType(payment.bankType);
      setTransactionRef(payment.transactionRef || "");
      setPaymentDate(payment.paymentDate || new Date().toISOString().split("T")[0]);
      setStatus(payment.status);
      setRecordedById(payment.recordedById || "");
      setDealId(payment.dealId || "");
      setRemarks(payment.remarks || "");
      setScreenshots(
        normalizePaymentScreenshots(payment.screenshotUrls, payment.screenshotUrl)
      );
      setPrimaryKey(payment.screenshotKey || "");
    } else if (!open || !payment) {
      setClientName("");
      setClientPhone("");
      setClientEmail("");
      setAmount("");
      setPaymentType(PaymentType.FIRST_PAYMENT);
      setPaymentMode("BANK_TRANSFER");
      setBankType(SalaryEntity.BSPL);
      setTransactionRef("");
      setPaymentDate("");
      setStatus(PaymentVerificationStatus.UNVERIFIED);
      setRecordedById("");
      setDealId("");
      setRemarks("");
      setScreenshots([]);
      setPrimaryKey("");
    }
  }, [open, payment]);

  useEffect(() => {
    if (!open || !payment?.clientId) {
      setLiveMatchedDeals([]);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const loadDeals = async () => {
      try {
        const clientRecord = masterData.clients.find((c) => c.id === payment.clientId);
        const params = new URLSearchParams({
          matchClient: "true",
          clientId: payment.clientId,
        });
        if (clientRecord?.companyId) params.set("companyId", clientRecord.companyId);
        if (payment.clientPhone || clientRecord?.phone) {
          params.set("phone", payment.clientPhone || clientRecord?.phone || "");
        }
        if (payment.clientEmail || clientRecord?.email) {
          params.set("email", payment.clientEmail || clientRecord?.email || "");
        }
        if (clientRecord?.companyName) params.set("companyName", clientRecord.companyName);

        const res = await fetch(`/api/crm/deals?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const json = await res.json();
        if (!cancelled && res.ok && json.success && Array.isArray(json.data?.deals)) {
          setLiveMatchedDeals(json.data.deals);
        }
      } catch {
        // Ignore abort/transient errors; local matching remains active
      }
    };

    loadDeals();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, payment?.clientId, payment?.clientPhone, payment?.clientEmail, masterData.clients]);

  const clientDeals = useMemo(() => {
    if (!payment) return [];
    const clientRecord = masterData.clients.find((c) => c.id === payment.clientId);
    const clientCandidate = {
      id: payment.clientId,
      phone: payment.clientPhone || clientRecord?.phone || null,
      email: payment.clientEmail || clientRecord?.email || null,
      companyId: clientRecord?.companyId || null,
      companyName: clientRecord?.companyName || null,
    };

    const byId = new Map<string, PaymentDealOption>();
    for (const d of liveMatchedDeals) byId.set(d.id, d);
    for (const d of masterData.deals) {
      if (d.id === dealId || matchClientDealCriteria(d, clientCandidate)) {
        if (!byId.has(d.id)) byId.set(d.id, d);
      }
    }
    return Array.from(byId.values());
  }, [payment, masterData.clients, masterData.deals, liveMatchedDeals, dealId]);

  if (!payment) return null;

  const isPdfUrl = (url: string) => /\.pdf($|\?)/i.test(url);

  const employees = masterData.employees || [];
  const hasCurrentBdm =
    !recordedById || employees.some((e) => e.id === recordedById);

  const handleUploadMore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    try {
      const results = await Promise.all(
        Array.from(files).map(async (file) => {
          const formData = new FormData();
          formData.append("file", file);
          formData.append("folder", "payments");

          const res = await fetch("/api/upload", {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (res.ok && data.success && data.url) {
            return { url: data.url as string, key: (data.key as string) || "" };
          }
          return null;
        })
      );

      const valid = results.filter(
        (item): item is { url: string; key: string } => item !== null
      );

      if (valid.length > 0) {
        setScreenshots((prev) => {
          const seen = new Set(prev);
          const merged = [...prev];
          for (const item of valid) {
            if (!seen.has(item.url)) {
              seen.add(item.url);
              merged.push(item.url);
            }
          }
          return merged;
        });
        if (!primaryKey && valid[0]?.key) {
          setPrimaryKey(valid[0].key);
        }
        toast.success(`${valid.length} screenshot(s) uploaded to Cloudflare R2!`);
      } else {
        toast.error("Failed to upload selected screenshot(s).");
      }
    } catch {
      toast.error("Network error while uploading screenshots.");
    } finally {
      setIsUploading(false);
      e.target.value = "";
    }
  };

  const handleRemoveScreenshot = (idx: number) => {
    setScreenshots((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isUploading) return;

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error("Please enter a valid positive collected amount.");
      return;
    }

    setIsSaving(true);
    try {
      const payload: Record<string, unknown> = {
        clientId: payment.clientId,
        clientName: clientName.trim(),
        clientPhone: clientPhone.trim(),
        clientEmail: clientEmail.trim(),
        dealId: dealId || "",
        amount: numericAmount,
        bankType,
        paymentType,
        paymentMode,
        transactionRef: transactionRef.trim(),
        paymentDate,
        screenshotUrls: screenshots,
        screenshotUrl: screenshots[0] || "",
        screenshotKey: primaryKey || "",
        remarks: remarks.trim(),
      };
      if (isSuperAdmin) {
        payload.status = status;
        payload.recordedById = recordedById || "";
      }

      const res = await fetch(`/api/crm/payments/${payment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success || !data.data) {
        toast.error(data.error || "Failed to update payment record.");
        return;
      }

      toast.success(`Payment ${data.data.receiptNumber} updated cleanly!`);
      setRemarks("");
      onSuccess(data.data);
      onOpenChange(false);
    } catch {
      toast.error("Network error while saving payment changes.");
    } finally {
      setIsSaving(false);
    }
  };

  const hasCustomMode =
    paymentMode && !STANDARD_PAYMENT_MODES.some((m) => m.value === paymentMode);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setRemarks("");
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-w-3xl max-h-[90vh] p-0 flex flex-col overflow-hidden bg-white/95 backdrop-blur-xl border border-slate-200/80 shadow-2xl rounded-2xl">
        {/* Fixed Header */}
        <DialogHeader className="shrink-0 border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center justify-between gap-3 pr-6">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#ACCAD5]/30 to-[#F0944D]/25 flex items-center justify-center text-slate-800">
                <Pencil className="h-4 w-4 text-[#C66318]" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <DialogTitle className="text-base font-bold text-slate-900">
                    Edit Payment Record
                  </DialogTitle>
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {payment.receiptNumber}
                  </span>
                  {isSuperAdmin ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      SUPER_ADMIN
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                      Pending Accounts
                    </span>
                  )}
                </div>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  {isSuperAdmin
                    ? "Update client info, collected amount, bank entity, verification status, assigned BDM, or payment screenshots."
                    : "Update client details, collected amount, entity, transaction reference, or payment screenshots before Accounts verification."}
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        {/* Scrollable Form Body */}
        <form
          id="super-admin-edit-payment-form"
          onSubmit={handleSave}
          className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5"
        >
          {/* Client Details */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2">
              <User className="h-4 w-4 text-[#F0944D]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Client Details
              </h4>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700">Client Name *</Label>
                <Input
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="mt-1 text-xs h-9 bg-white"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Phone *</Label>
                <Input
                  required
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  className="mt-1 text-xs h-9 bg-white"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700">Email</Label>
                <Input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 text-xs h-9 bg-white"
                />
              </div>
            </div>
          </div>

          {/* Commercial & Banking Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs font-semibold text-slate-700">
                Collected Amount (₹) *
              </Label>
              <Input
                type="number"
                step="any"
                min={1}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 text-sm font-bold text-slate-900 h-9"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">Payment Type *</Label>
              <select
                value={paymentType}
                onChange={(e) => setPaymentType(e.target.value as PaymentType)}
                className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
              >
                <option value={PaymentType.FIRST_PAYMENT}>First Payment</option>
                <option value={PaymentType.REMAINING_PAYMENT}>
                  Remaining Payment (Installment / Settlement)
                </option>
              </select>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">Payment Mode *</Label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
              >
                {hasCustomMode && (
                  <option value={paymentMode}>{paymentMode}</option>
                )}
                {STANDARD_PAYMENT_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">
                Receiving Entity *
              </Label>
              <select
                value={bankType}
                disabled={!(canSwitchBankEntity || isSuperAdmin)}
                onChange={(e) => setBankType(e.target.value as SalaryEntity)}
                className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
              >
                <option value={SalaryEntity.BSPL}>BSPL</option>
                <option value={SalaryEntity.BSAPL}>BSAPL</option>
              </select>
              {!(canSwitchBankEntity || isSuperAdmin) && (
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Only Accounts / Super Admin can change Bank Entity.
                </p>
              )}
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">
                Transaction UTR / Ref
              </Label>
              <Input
                value={transactionRef}
                onChange={(e) => setTransactionRef(e.target.value)}
                placeholder="UTR / Reference #"
                className="mt-1 text-xs h-9 font-mono"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700">Payment Date *</Label>
              <Input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="mt-1 text-xs h-9"
              />
            </div>
          </div>

          {/* Audit Status, BDM & Linked Deal */}
          {(isSuperAdmin || paymentType === PaymentType.REMAINING_PAYMENT || clientDeals.length > 0) && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  {isSuperAdmin ? "Verification & Assignment" : "Linked Client Deal"}
                </h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {isSuperAdmin && (
                  <>
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">
                        Verification Status *
                      </Label>
                      <select
                        value={status}
                        onChange={(e) =>
                          setStatus(e.target.value as PaymentVerificationStatus)
                        }
                        className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
                      >
                        <option value={PaymentVerificationStatus.UNVERIFIED}>
                          Pending Accounts
                        </option>
                        <option value={PaymentVerificationStatus.VERIFIED}>Verified</option>
                        <option value={PaymentVerificationStatus.REJECTED}>Rejected</option>
                      </select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold text-slate-700">
                        Assigned BDM
                      </Label>
                      <select
                        value={recordedById}
                        onChange={(e) => setRecordedById(e.target.value)}
                        className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
                      >
                        <option value="">Unassigned</option>
                        {!hasCurrentBdm && recordedById && (
                          <option value={recordedById}>
                            {payment.recordedByName || "Assigned Staff"}
                          </option>
                        )}
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name} ({emp.department})
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                {(paymentType === PaymentType.REMAINING_PAYMENT || clientDeals.length > 0) && (
                  <div className="sm:col-span-2">
                    <Label className="text-xs font-semibold text-slate-700">
                      Linked Deal {paymentType === PaymentType.REMAINING_PAYMENT ? "*" : "(Optional)"}
                    </Label>
                    <select
                      value={dealId}
                      onChange={(e) => setDealId(e.target.value)}
                      className="w-full mt-1 h-9 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#F0944D]/20"
                    >
                      <option value="">No linked deal</option>
                      {clientDeals.map((d) => (
                        <option key={d.id} value={d.id}>
                          {formatLinkedDealOptionLabel(d)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Payment Screenshots Manager */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Images className="h-4 w-4 text-sky-600" />
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Payment Screenshots Manager ({screenshots.length})
                </Label>
              </div>
            </div>

            <div>
              <input
                type="file"
                multiple
                accept="image/*,application/pdf"
                onChange={handleUploadMore}
                disabled={isUploading}
                className="block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-gradient-to-r file:from-[#ACCAD5]/25 file:to-[#F0944D]/25 file:text-slate-800 hover:file:opacity-90 cursor-pointer"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Upload additional screenshots to Cloudflare R2 or remove individual attached slips below.
              </p>
            </div>

            {isUploading && (
              <div className="flex items-center gap-2 text-xs text-[#F0944D] bg-[#F0944D]/10 p-2.5 rounded-lg border border-[#F0944D]/20">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Uploading screenshot(s) to Cloudflare R2...</span>
              </div>
            )}

            {screenshots.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {screenshots.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="relative rounded-xl border border-slate-200 bg-white p-2 flex items-center gap-2 shadow-2xs"
                  >
                    <div
                      onClick={() =>
                        openDocumentPreview(
                          url,
                          `Payment Slip ${idx + 1} of ${screenshots.length}`,
                          isPdfUrl(url) ? "pdf" : "image"
                        )
                      }
                      className="h-11 w-11 rounded-lg bg-slate-100 border border-slate-100 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer"
                      title="Preview slip"
                    >
                      {isPdfUrl(url) ? (
                        <FileText className="h-5 w-5 text-rose-500" />
                      ) : (
                        <img
                          src={url}
                          alt={`Slip ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 pr-5">
                      <p className="text-[11px] font-semibold text-slate-800 truncate">
                        Slip {idx + 1} of {screenshots.length}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          openDocumentPreview(
                            url,
                            `Payment Slip ${idx + 1} of ${screenshots.length}`,
                            isPdfUrl(url) ? "pdf" : "image"
                          )
                        }
                        className="text-[10px] text-sky-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="h-2.5 w-2.5" />
                        Zoom
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveScreenshot(idx)}
                      className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 flex items-center justify-center transition-colors cursor-pointer"
                      title="Remove slip"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic">No screenshots currently attached.</p>
            )}
          </div>

          {/* Remarks */}
          <div>
            <Label className="text-xs font-semibold text-slate-700">
              Remarks / Staff Notes
            </Label>
            <Textarea
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional notes..."
              className="mt-1 text-xs"
            />
          </div>
        </form>

        {/* Fixed Non-Overlapping Footer */}
        <div className="shrink-0 border-t border-slate-200 bg-white px-6 py-4 flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="text-xs text-slate-600"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="super-admin-edit-payment-form"
            disabled={isSaving || isUploading}
            className="text-xs bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 font-semibold shadow-xs hover:opacity-95"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                Saving Changes...
              </>
            ) : (
              "Save Payment Changes"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
