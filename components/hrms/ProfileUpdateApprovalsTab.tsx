"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Check,
  Clock,
  Loader2,
  RefreshCw,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";

export interface ProfileUpdateRequestItem {
  id: string;
  employeeId: string;
  requestedChanges: Record<string, { oldValue?: string | null; newValue?: string | null }>;
  reason?: string | null;
  status: string;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  employee: {
    id: string;
    employeeId: string;
    firstName: string;
    lastName: string;
    workEmail: string;
    department: string;
    designation: string;
    branch?: string | null;
  };
  reviewedBy?: {
    id: string;
    firstName: string;
    lastName: string;
    employeeId: string;
  } | null;
}

const FIELD_LABELS: Record<string, string> = {
  firstName: "First Name",
  middleName: "Middle Name",
  lastName: "Last Name",
  contactNumber: "Contact Number",
  phone: "Alternate Phone",
  personalEmail: "Personal Email",
  dateOfBirth: "Date of Birth",
  gender: "Gender",
  currentAddress: "Current Address",
  permanentAddress: "Permanent Address",
  emergencyFirstName: "Emergency Contact First Name",
  emergencyLastName: "Emergency Contact Last Name",
  emergencyNumber: "Emergency Contact Number",
  emergencyRelationship: "Emergency Relationship",
  avatarUrl: "Profile Photo",
  passportPhotoUrl: "Passport Photo",
};

function formatIstDateTime(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "—";
  }
}

export default function ProfileUpdateApprovalsTab({
  onPendingCountChange,
}: {
  onPendingCountChange?: (count: number) => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<ProfileUpdateRequestItem[]>([]);
  const [filter, setFilter] = useState<"PENDING" | "HISTORY">("PENDING");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/hrms/profile/requests", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data?.success) {
        const list: ProfileUpdateRequestItem[] = data.requests || [];
        setRequests(list);
        onPendingCountChange?.(list.filter((r) => r.status === "PENDING").length);
      } else {
        toast.error(data?.error || "Failed to load profile update requests.");
      }
    } catch {
      toast.error("Network error loading profile update requests.");
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const handleAction = async (requestId: string, action: "APPROVE" | "REJECT") => {
    setProcessingId(requestId);
    try {
      const res = await fetch("/api/hrms/profile/requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId,
          action,
          reviewNote: reviewNotes[requestId]?.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Failed to process request.");
        return;
      }
      toast.success(
        data.message ||
          (action === "APPROVE"
            ? "Profile changes approved and applied."
            : "Profile update request rejected.")
      );
      await fetchRequests();
      router.refresh();
    } catch {
      toast.error("Network error processing request.");
    } finally {
      setProcessingId(null);
    }
  };

  const pendingList = requests.filter((r) => r.status === "PENDING");
  const historyList = requests.filter((r) => r.status !== "PENDING");
  const visibleList = filter === "PENDING" ? pendingList : historyList;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-xl bg-slate-100/90 p-1 border border-slate-200/70">
          <button
            type="button"
            onClick={() => setFilter("PENDING")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              filter === "PENDING"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Pending ({pendingList.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("HISTORY")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              filter === "HISTORY"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Reviewed History ({historyList.length})
          </button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={fetchRequests}
          disabled={loading}
          className="h-8 text-xs gap-1.5 bg-white"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-[#F0944D]" />
          Loading profile update requests...
        </div>
      ) : visibleList.length === 0 ? (
        <div className="py-12 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50">
          <UserCheck className="h-8 w-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-700">
            {filter === "PENDING"
              ? "No pending profile update requests"
              : "No reviewed profile update requests yet"}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Employee self-service profile edits will appear here for HR verification.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleList.map((req) => {
            const entries = Object.entries(req.requestedChanges || {});
            const isPending = req.status === "PENDING";
            const isBusy = processingId === req.id;

            return (
              <div
                key={req.id}
                className="rounded-2xl border border-slate-200/80 bg-white/90 p-4 sm:p-5 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900">
                        {req.employee.firstName} {req.employee.lastName}
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                        {req.employee.employeeId}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                          req.status === "PENDING"
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : req.status === "APPROVED"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-rose-50 text-rose-700 border-rose-200"
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {req.employee.designation} • {req.employee.department}
                      {req.employee.branch ? ` • ${req.employee.branch}` : ""}
                    </p>
                  </div>

                  <div className="text-right text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    <span>Submitted {formatIstDateTime(req.createdAt)} IST</span>
                  </div>
                </div>

                {/* Side-by-side Diff Table */}
                <div className="overflow-x-auto rounded-xl border border-slate-200/70">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/90 border-b border-slate-200/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="px-3 py-2">Field</th>
                        <th className="px-3 py-2">Current Value</th>
                        <th className="px-3 py-2">Requested Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {entries.map(([field, diff]) => (
                        <tr key={field} className="bg-white">
                          <td className="px-3 py-2 font-semibold text-slate-800 whitespace-nowrap">
                            {FIELD_LABELS[field] || field}
                          </td>
                          <td className="px-3 py-2 text-slate-500">
                            {diff?.oldValue ? String(diff.oldValue) : "—"}
                          </td>
                          <td className="px-3 py-2 font-semibold text-[#D96E24]">
                            {diff?.newValue ? String(diff.newValue) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {isPending ? (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                    <Input
                      value={reviewNotes[req.id] || ""}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      placeholder="Optional HR review note or rejection reason..."
                      className="h-9 text-xs bg-white sm:max-w-md"
                    />
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleAction(req.id, "REJECT")}
                        className="h-9 px-3.5 text-xs font-semibold text-rose-700 border-rose-200 hover:bg-rose-50 gap-1.5"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <X className="h-3.5 w-3.5" />
                        )}
                        Reject
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleAction(req.id, "APPROVE")}
                        className="h-9 px-4 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        Approve &amp; Apply
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
                    <span>
                      Reviewed by{" "}
                      <strong className="text-slate-700">
                        {req.reviewedBy
                          ? `${req.reviewedBy.firstName} ${req.reviewedBy.lastName}`
                          : "HR"}
                      </strong>{" "}
                      on {formatIstDateTime(req.reviewedAt)} IST
                    </span>
                    {req.reviewNote && (
                      <span className="italic text-slate-600">Note: &ldquo;{req.reviewNote}&rdquo;</span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
