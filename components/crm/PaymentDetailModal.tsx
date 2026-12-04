"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  CreditCard,
  Building2,
  CheckCircle2,
  ExternalLink,
  Eye,
  ShieldCheck,
  User,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  FileText,
  Pencil,
  Images,
} from "lucide-react";
import {
  SerializedPaymentRecord,
  normalizePaymentScreenshots,
} from "@/lib/validations/payment";
import { openDocumentPreview } from "@/components/modals/DocumentPreviewModal";

interface PaymentDetailModalProps {
  payment: SerializedPaymentRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConvertToDeal?: (paymentId: string) => void;
  isConverting?: boolean;
  canEdit?: boolean;
  onEdit?: (payment: SerializedPaymentRecord) => void;
}

export default function PaymentDetailModal({
  payment,
  open,
  onOpenChange,
  onConvertToDeal,
  isConverting = false,
  canEdit = false,
  onEdit,
}: PaymentDetailModalProps) {
  const [activeSlide, setActiveSlide] = useState(0);

  useEffect(() => {
    setActiveSlide(0);
  }, [payment?.id, open]);

  if (!payment) return null;

  const screenshots = normalizePaymentScreenshots(
    payment.screenshotUrls,
    payment.screenshotUrl
  );
  const safeSlideIdx =
    screenshots.length > 0 ? Math.min(activeSlide, screenshots.length - 1) : 0;
  const currentShot = screenshots[safeSlideIdx] || null;
  const isPdfUrl = (url: string) => /\.pdf($|\?)/i.test(url);

  const formatCurrency = (val?: number | null) => {
    return `₹${Number(val || 0).toLocaleString("en-IN")}`;
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "VERIFIED":
        return <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">Verified by Accounts</Badge>;
      case "REJECTED":
        return <Badge className="bg-rose-50 text-rose-700 border-rose-200">Rejected</Badge>;
      default:
        return <Badge className="bg-amber-50 text-amber-700 border-amber-200">Pending Verification</Badge>;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-white/95 backdrop-blur-xl border border-slate-200/80 shadow-2xl rounded-2xl p-6">
        <DialogHeader className="border-b border-slate-100 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#ACCAD5]/30 to-[#F0944D]/20 flex items-center justify-center text-slate-800">
                <CreditCard className="h-5 w-5 text-[#F0944D]" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <DialogTitle className="text-lg font-bold text-slate-900">
                    Payment Receipt
                  </DialogTitle>
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                    {payment.receiptNumber}
                  </span>
                </div>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  Recorded on {payment.paymentDate} • Entity: {payment.bankType}
                </DialogDescription>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {getStatusBadge(payment.status)}
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-5 pt-3 text-xs text-slate-700">
          {/* Amount Spotlight Banner */}
          <div className="rounded-xl border border-[#ACCAD5]/50 bg-gradient-to-r from-slate-50 to-[#ACCAD5]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Collected Amount</span>
              <p className="text-2xl font-black text-slate-900 tracking-tight mt-0.5">
                {formatCurrency(payment.amount)}
              </p>
              <span className="text-[11px] text-slate-500">
                Payment Type: <strong className="text-slate-700">{payment.paymentType.replace(/_/g, " ")}</strong> • Mode: <strong className="text-slate-700">{payment.paymentMode}</strong>
              </span>
            </div>

            {payment.dealId ? (
              <Link
                href={`/crm/deals?openDealId=${payment.dealId}`}
                className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 text-xs transition-colors"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <div>
                  <span className="text-[10px] uppercase font-bold text-emerald-600">View Deal</span>
                  <p className="font-semibold">{payment.dealNumber || "Deal Active"}</p>
                </div>
                <ExternalLink className="h-3.5 w-3.5 text-emerald-600 ml-1" />
              </Link>
            ) : onConvertToDeal ? (
              <Button
                size="sm"
                disabled={isConverting}
                onClick={() => {
                  onOpenChange(false);
                  onConvertToDeal(payment.id);
                }}
                className="h-8 text-xs font-semibold bg-gradient-to-r from-[#ACCAD5] to-[#F0944D] text-slate-900 shadow-xs hover:opacity-95 gap-1.5"
              >
                <Briefcase className="h-3.5 w-3.5" />
                {isConverting ? "Converting..." : "Convert to Deal"}
              </Button>
            ) : null}
          </div>

          {/* Client & Commercial Details */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4 space-y-2.5">
              <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2">
                <User className="h-4 w-4 text-[#F0944D]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">Client Info</h4>
              </div>
              <div className="space-y-1.5 text-xs">
                <div>
                  <span className="text-slate-400 text-[11px]">Client Name:</span>
                  <p className="font-semibold text-slate-800">{payment.clientName || "—"}</p>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px]">Phone:</span>
                  <p className="font-medium text-slate-700">{payment.clientPhone || "—"}</p>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px]">Email:</span>
                  <p className="font-medium text-slate-700 truncate">{payment.clientEmail || "—"}</p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4 space-y-2.5">
              <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2">
                <Building2 className="h-4 w-4 text-sky-600" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">Banking & Transaction</h4>
              </div>
              <div className="space-y-1.5 text-xs">
                <div>
                  <span className="text-slate-400 text-[11px]">Receiving Entity:</span>
                  <p className="font-semibold text-slate-800">{payment.bankType}</p>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px]">Transaction UTR / Ref:</span>
                  <p className="font-mono font-medium text-slate-800">{payment.transactionRef || "—"}</p>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px]">Payment Date:</span>
                  <p className="font-medium text-slate-700">{payment.paymentDate}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Audit & Staff Logs */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4 space-y-2.5">
            <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">Audit & Verification</h4>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-400 text-[11px]">Recorded By:</span>
                <p className="font-semibold text-slate-800">{payment.recordedByName || "System"}</p>
              </div>
              <div>
                <span className="text-slate-400 text-[11px]">Verified By (Accounts):</span>
                <p className="font-semibold text-slate-800">{payment.verifiedByName || "Pending"}</p>
              </div>
              <div>
                <span className="text-slate-400 text-[11px]">Verification Timestamp:</span>
                <p className="font-medium text-slate-700">{payment.verifiedAt || "—"}</p>
              </div>
            </div>
            {payment.remarks && (
              <div className="pt-2 border-t border-slate-200/60">
                <span className="text-slate-400 text-[11px]">Remarks / Staff Notes:</span>
                <p className="text-slate-700 mt-0.5">{payment.remarks}</p>
              </div>
            )}
          </div>

          {/* Proof Screenshots Gallery */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Payment Screenshot / Bank Slip
                </span>
                {screenshots.length > 1 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                    <Images className="h-3 w-3" />
                    {screenshots.length} Slips Attached
                  </span>
                )}
              </div>

              {screenshots.length > 1 && (
                <span className="text-[11px] font-mono font-semibold text-slate-500">
                  Slip {safeSlideIdx + 1} of {screenshots.length}
                </span>
              )}
            </div>

            {currentShot ? (
              <div className="space-y-3">
                {/* Active Slip Spotlight Carousel */}
                <div className="relative rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center p-2 min-h-[180px] max-h-64 overflow-hidden">
                  {screenshots.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSlide((prev) =>
                          prev === 0 ? screenshots.length - 1 : prev - 1
                        )
                      }
                      className="absolute left-2 top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full bg-white/95 border border-slate-200 shadow-sm hover:bg-white flex items-center justify-center text-slate-700 cursor-pointer"
                      title="Previous slip"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  )}

                  <div
                    onClick={() =>
                      openDocumentPreview(
                        currentShot,
                        `Payment Slip ${safeSlideIdx + 1} of ${screenshots.length} — ₹${payment.amount.toLocaleString("en-IN")}`,
                        isPdfUrl(currentShot) ? "pdf" : "image"
                      )
                    }
                    className="w-full max-h-56 flex items-center justify-center cursor-pointer hover:opacity-95"
                    title="Click to zoom full resolution"
                  >
                    {isPdfUrl(currentShot) ? (
                      <div className="flex flex-col items-center gap-2 py-8 text-slate-600">
                        <FileText className="h-10 w-10 text-rose-500" />
                        <span className="text-xs font-semibold">
                          PDF Bank Slip #{safeSlideIdx + 1} — Click to Preview
                        </span>
                      </div>
                    ) : (
                      <img
                        src={currentShot}
                        alt={`Payment Slip ${safeSlideIdx + 1} of ${screenshots.length}`}
                        className="max-h-56 max-w-full object-contain rounded"
                      />
                    )}
                  </div>

                  {screenshots.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSlide((prev) =>
                          prev === screenshots.length - 1 ? 0 : prev + 1
                        )
                      }
                      className="absolute right-2 top-1/2 -translate-y-1/2 z-10 h-8 w-8 rounded-full bg-white/95 border border-slate-200 shadow-sm hover:bg-white flex items-center justify-center text-slate-700 cursor-pointer"
                      title="Next slip"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openDocumentPreview(
                        currentShot,
                        `Payment Slip ${safeSlideIdx + 1} of ${screenshots.length} — ₹${payment.amount.toLocaleString("en-IN")}`,
                        isPdfUrl(currentShot) ? "pdf" : "image"
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 hover:text-sky-700 hover:underline cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    View Full Resolution {screenshots.length > 1 ? `(Slip ${safeSlideIdx + 1})` : "Screenshot"}
                  </button>
                </div>

                {/* Responsive Thumbnail Grid for Split Payments */}
                {screenshots.length > 1 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
                    {screenshots.map((url, idx) => {
                      const isSelected = idx === safeSlideIdx;
                      return (
                        <div
                          key={`${url}-${idx}`}
                          className={`rounded-lg border p-1.5 transition-all bg-slate-50/70 ${
                            isSelected
                              ? "border-[#F0944D] ring-2 ring-[#F0944D]/25 bg-orange-50/30"
                              : "border-slate-200 hover:border-slate-300"
                          }`}
                        >
                          <div
                            onClick={() => setActiveSlide(idx)}
                            className="h-20 w-full rounded overflow-hidden bg-white border border-slate-100 flex items-center justify-center cursor-pointer"
                            title={`Select Slip ${idx + 1} of ${screenshots.length}`}
                          >
                            {isPdfUrl(url) ? (
                              <FileText className="h-6 w-6 text-rose-500" />
                            ) : (
                              <img
                                src={url}
                                alt={`Slip ${idx + 1}`}
                                className="h-full w-full object-contain"
                              />
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1 pt-1.5 px-0.5">
                            <button
                              type="button"
                              onClick={() => setActiveSlide(idx)}
                              className="text-[10px] font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                            >
                              Slip {idx + 1} of {screenshots.length}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openDocumentPreview(
                                  url,
                                  `Payment Slip ${idx + 1} of ${screenshots.length} — ₹${payment.amount.toLocaleString("en-IN")}`,
                                  isPdfUrl(url) ? "pdf" : "image"
                                )
                              }
                              className="text-[10px] font-semibold text-sky-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                              title="Open full resolution"
                            >
                              <Eye className="h-2.5 w-2.5" />
                              Zoom
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-slate-400 italic text-xs">No screenshot uploaded for this payment.</p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-4 border-t border-slate-100 mt-3">
          <div>
            {canEdit && onEdit && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onOpenChange(false);
                  onEdit(payment);
                }}
                className="text-xs font-semibold text-slate-800 border-slate-300 hover:bg-slate-100 gap-1.5"
              >
                <Pencil className="h-3.5 w-3.5 text-[#F0944D]" />
                Edit Record
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="text-xs text-slate-600"
          >
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
