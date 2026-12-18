"use client";

import { useState } from "react";
import { ShieldCheck, UserCheck } from "lucide-react";
import LeaveApprovalQueue from "@/components/leave/LeaveApprovalQueue";
import ProfileUpdateApprovalsTab from "@/components/hrms/ProfileUpdateApprovalsTab";

interface HrApprovalsSectionProps {
  tlQueue: any[];
  hrQueue: any[];
  isHR: boolean;
  isTL: boolean;
  canApproveProfileUpdates: boolean;
  initialTab?: string;
  initialProfilePendingCount?: number;
}

export default function HrApprovalsSection({
  tlQueue,
  hrQueue,
  isHR,
  isTL,
  canApproveProfileUpdates,
  initialTab,
  initialProfilePendingCount = 0,
}: HrApprovalsSectionProps) {
  const leaveCount = (isTL ? tlQueue.length : 0) + (isHR ? hrQueue.length : 0);
  const [profilePendingCount, setProfilePendingCount] = useState(initialProfilePendingCount);
  const [activeTab, setActiveTab] = useState<"leave" | "profile-updates">(
    initialTab === "profile-updates" && canApproveProfileUpdates
      ? "profile-updates"
      : leaveCount === 0 && canApproveProfileUpdates && initialProfilePendingCount > 0
      ? "profile-updates"
      : "leave"
  );

  return (
    <div className="rounded-[32px] bg-white/75 backdrop-blur-2xl border border-white/80 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-center text-amber-600">
            {activeTab === "profile-updates" ? (
              <UserCheck className="h-5 w-5" />
            ) : (
              <ShieldCheck className="h-5 w-5" />
            )}
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {activeTab === "profile-updates"
                ? "Employee Profile Update Approvals"
                : "Pending Review Queue"}
            </h3>
            <p className="text-xs text-slate-500">
              {activeTab === "profile-updates"
                ? "Verify employee self-service profile changes before updating official records."
                : `Requests awaiting your authorization as ${isHR ? "HR Admin" : "Team Leader"}.`}
            </p>
          </div>
        </div>

        {canApproveProfileUpdates && (
          <div className="inline-flex items-center rounded-xl bg-slate-100/90 p-1 border border-slate-200/70 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setActiveTab("leave")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                activeTab === "leave"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Leave Approvals
              {leaveCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                  {leaveCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("profile-updates")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                activeTab === "profile-updates"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Profile Updates
              {profilePendingCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#F0944D]/20 text-[#C8601A]">
                  {profilePendingCount}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {activeTab === "profile-updates" && canApproveProfileUpdates ? (
        <ProfileUpdateApprovalsTab onPendingCountChange={setProfilePendingCount} />
      ) : leaveCount > 0 ? (
        <LeaveApprovalQueue
          tlQueue={tlQueue}
          hrQueue={hrQueue}
          isHR={isHR}
          isTL={isTL}
        />
      ) : (
        <div className="py-10 text-center text-xs text-slate-500">
          No pending leave approvals at the moment.
        </div>
      )}
    </div>
  );
}
