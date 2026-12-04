"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  CalendarClock,
  CheckCircle2,
  XCircle,
  Loader2,
  Building2,
  Phone,
  IndianRupee,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import type { PendingHodApprovalItem } from "@/lib/actions/sales-funnel";

interface FunnelHodApprovalsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  approvals: PendingHodApprovalItem[];
  onDecisionSuccess: () => void;
}

export default function FunnelHodApprovalsModal({
  open,
  onOpenChange,
  approvals,
  onDecisionSuccess,
}: FunnelHodApprovalsModalProps) {
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);

  const handleDecision = async (
    item: PendingHodApprovalItem,
    decision: "APPROVE" | "REJECT"
  ) => {
    setProcessingId(item.id);
    try {
      const note = (notesById[item.id] || "").trim();
      const res = await fetch(
        `/api/crm/sales-funnel/${encodeURIComponent(item.id)}/follow-up-approval`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            note: note || undefined,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to submit follow-up decision.");
        return;
      }

      if (decision === "APPROVE") {
        toast.success(
          `Approved >14-day follow-up for ${item.companyName || item.contactPersonName || "lead"}. Lead protected from Open Sheet rotation.`
        );
      } else {
        toast.success(
          `Rejected >14-day follow-up for ${item.companyName || item.contactPersonName || "lead"} — moved to Open Sheet.`
        );
      }
      setNotesById((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      onDecisionSuccess();
    } catch {
      toast.error("Network error while processing HOD approval.");
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl border-[#ACCAD5]/60 dark:border-slate-800">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <ShieldCheck className="w-5 h-5 text-[#F0944D]" />
            Extended Follow-Up Approvals (&gt;14 Days)
          </DialogTitle>
          <DialogDescription>
            Review BDM requests for follow-ups scheduled more than 14 days out. Approving protects the lead from Open Sheet auto-rotation until the approved follow-up date; rejecting moves it immediately to the Open Sheet. Unapproved requests auto-rotate after 3 days.
          </DialogDescription>
        </DialogHeader>

        {approvals.length === 0 ? (
          <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-900/30">
            <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              All caught up!
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No pending &gt;14-day follow-up approvals require Sales HOD review.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {approvals.map((item) => {
              const isBusy = processingId === item.id;
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/15 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-[#588594]" />
                          {item.companyName || item.contactPersonName || "Unnamed Lead"}
                        </span>
                        {item.companyName && item.contactPersonName && (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            ({item.contactPersonName})
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          {item.phone || "N/A"}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <IndianRupee className="w-3.5 h-3.5" />
                          {Number(item.ticketSize || 0).toLocaleString("en-IN")}
                        </span>
                        <span>
                          BDM: <strong className="text-slate-900 dark:text-white">{item.bdmName}</strong> ({item.bdmBranch})
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1">
                      <Badge className="bg-amber-600 hover:bg-amber-600 text-white text-[11px] gap-1">
                        <CalendarClock className="w-3 h-3" />
                        {item.requestedFollowUpDate || "N/A"} (+{item.daysOut} days)
                      </Badge>
                      <span className="text-[10px] text-slate-500">
                        Requested {item.followUpApprovalRequestedAt ? new Date(item.followUpApprovalRequestedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "recently"}
                      </span>
                    </div>
                  </div>

                  {item.remark && (
                    <div className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200">
                      <span className="font-semibold text-slate-500 mr-1.5">BDM Remark:</span>
                      {item.remark}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    <Input
                      value={notesById[item.id] || ""}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      disabled={isBusy}
                      placeholder="Optional HOD note (reason or instructions)..."
                      className="h-8 text-xs flex-1 bg-white dark:bg-slate-900"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleDecision(item, "APPROVE")}
                        className="h-8 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        Approve (Keep With BDM)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={isBusy}
                        onClick={() => handleDecision(item, "REJECT")}
                        className="h-8 text-xs font-semibold gap-1.5"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        Reject (Move to Open Sheet)
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
