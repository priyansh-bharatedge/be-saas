"use client";

import { useState } from "react";
import {
  Target,
  TrendingUp,
  DollarSign,
  PhoneCall,
  Clock,
  CreditCard,
  Award,
  FileText,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BentoCrmSalesTelemetry } from "@/lib/actions/super-admin-bento";
import { SalesTargetFormData } from "@/lib/validations/dashboard";
import { upsertSalesTargetAction } from "@/lib/actions/dashboard";
import SalesTargetModal from "@/components/crm/dashboard/SalesTargetModal";
import { toast } from "sonner";

function formatTt(mins?: number): string {
  const m = Math.round(mins || 0);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h === 0 ? `${rem}m` : `${h}h ${rem}m`;
}

interface AdminCrmSalesTelemetrySectionProps {
  metrics: BentoCrmSalesTelemetry;
  scopeBadgeLabel: string;
  periodLabel: string;
  targetMonth: number;
  targetYear: number;
  bdmsList: Array<{ id: string; name: string; department: string }>;
  onTargetAssigned?: () => void;
}

export function AdminCrmSalesTelemetrySection({
  metrics,
  scopeBadgeLabel,
  periodLabel,
  targetMonth,
  targetYear,
  bdmsList,
  onTargetAssigned,
}: AdminCrmSalesTelemetrySectionProps) {
  const [isTargetModalOpen, setIsTargetModalOpen] = useState(false);
  const [isSubmittingTarget, setIsSubmittingTarget] = useState(false);

  const handleTargetSubmit = async (formData: SalesTargetFormData) => {
    setIsSubmittingTarget(true);
    try {
      const res = await upsertSalesTargetAction(formData);
      if (res.success) {
        toast.success("Monthly sales target updated!");
        setIsTargetModalOpen(false);
        onTargetAssigned?.();
      } else {
        toast.error(res.error || "Failed to assign monthly target.");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to assign monthly target.";
      toast.error(message);
    } finally {
      setIsSubmittingTarget(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. ORGANIZATION SALES ATTAINMENT BANNER + BOOKED DEALS WON & TARGET ASSIGNMENT */}
      <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-amber-500/10 via-[#ACCAD5]/20 to-sky-500/10 border border-white/90 backdrop-blur-xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge
                variant="outline"
                className="bg-[#F0944D]/15 text-[#c66518] border-[#F0944D]/30 text-[10px] font-extrabold uppercase tracking-wider"
              >
                {scopeBadgeLabel}
              </Badge>
              <span className="text-xs font-semibold text-slate-500">
                Period: {periodLabel}
              </span>
            </div>

            <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              ₹{metrics.achievedAmount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}{" "}
              <span className="text-sm font-semibold text-slate-500">
                achieved of ₹
                {metrics.targetAmount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}{" "}
                target
              </span>
            </h3>

            {/* Target Progress Bar */}
            <div className="space-y-1.5 pt-1">
              <div className="w-full h-3 rounded-full bg-slate-200/80 overflow-hidden flex shadow-inner">
                <div
                  className="h-full bg-gradient-to-r from-[#ACCAD5] via-[#F0944D] to-emerald-500 transition-all duration-700 rounded-full"
                  style={{ width: `${Math.min(100, metrics.achievementRate)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs gap-4">
                <span className="font-bold text-slate-700 flex items-center gap-1">
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                  {metrics.achievementRate}% Target Realized
                </span>
                <span className="text-slate-500 font-medium">
                  {metrics.shortfallAmount > 0 ? (
                    <span className="text-rose-600 font-bold">
                      Shortfall: ₹
                      {metrics.shortfallAmount.toLocaleString("en-IN", {
                        maximumFractionDigits: 0,
                      })}
                    </span>
                  ) : (
                    <span className="text-emerald-600 font-bold">Target Surpassed!</span>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Booked Deals Won + Assign BDM Monthly Targets CTA */}
          <div className="flex flex-col sm:flex-row lg:flex-col items-start lg:items-end justify-center gap-2.5 shrink-0">
            <div className="text-left lg:text-right">
              <span className="text-[11px] font-semibold text-slate-400 block uppercase tracking-wider">
                Booked Deals Won
              </span>
              <p className="text-lg font-bold text-slate-800">
                {metrics.achievedDealsCount}{" "}
                {metrics.achievedDealsCount === 1 ? "Deal" : "Deals"} Won
              </p>
            </div>

            <Button
              type="button"
              onClick={() => setIsTargetModalOpen(true)}
              className="h-9 text-xs font-semibold bg-[#F0944D] hover:bg-[#d87c35] text-white shadow-xs gap-1.5 cursor-pointer"
            >
              <Target className="h-4 w-4" />
              Assign BDM Monthly Targets
            </Button>
          </div>
        </div>
      </div>

      {/* 2. COMMERCIAL DEAL REVENUE (50%-50% SPLIT FACTORED) — 6-CARD GRID */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <DollarSign className="h-4 w-4 text-[#F0944D]" />
            Commercial Deal Revenue (50%–50% Split Factored)
          </h4>
          <span className="text-[11px] font-medium text-slate-400">
            *Partner BDM deals split 50% revenue &amp; taxes strictly
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Booked Deals Value
              </p>
              <h4 className="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
                ₹{metrics.bookedDealAmount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5">Total pipeline value</p>
            </CardContent>
          </Card>

          <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Excl. GST Amount
              </p>
              <h4 className="text-lg font-extrabold text-slate-800 mt-0.5 tabular-nums">
                ₹{metrics.totalWithoutGst.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5">Net commercial base</p>
            </CardContent>
          </Card>

          <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Total GST (18%)
              </p>
              <h4 className="text-lg font-extrabold text-[#F0944D] mt-0.5 tabular-nums">
                ₹{metrics.totalGst.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5">Indian statutory tax</p>
            </CardContent>
          </Card>

          <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Received Excl. GST
              </p>
              <h4 className="text-lg font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                ₹{metrics.receivedWithoutGst.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h4>
              <p className="text-[10px] text-emerald-600 font-medium mt-0.5">Realized base cash</p>
            </CardContent>
          </Card>

          <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Received GST
              </p>
              <h4 className="text-lg font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                ₹{metrics.receivedGst.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h4>
              <p className="text-[10px] text-emerald-600 font-medium mt-0.5">Tax deposited</p>
            </CardContent>
          </Card>

          <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
            <CardContent className="p-3.5">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Outsource Cost
              </p>
              <h4 className="text-lg font-extrabold text-purple-700 mt-0.5 tabular-nums">
                ₹{metrics.totalOutsourceCost.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h4>
              <p className="text-[10px] text-purple-600 font-medium mt-0.5">Third-party cost</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* 3. CALL TELEMETRY & PIPELINE COUNTERS — 4-CARD ROW */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Today&apos;s Total Calls
              </p>
              <h4 className="text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                {(metrics.dailyCalls || 0).toLocaleString("en-IN")}
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5">Daily cumulative snapshot</p>
            </div>
            <div className="h-9 w-9 rounded-xl bg-orange-50 text-[#F0944D] flex items-center justify-center shrink-0">
              <PhoneCall className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Today&apos;s Talk Time
              </p>
              <h4 className="text-xl font-extrabold text-[#588594] mt-0.5 tabular-nums">
                {formatTt(metrics.dailyTalkTimeMinutes)}
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {(metrics.dailyTalkTimeMinutes || 0).toFixed(0)} mins logged today
              </p>
            </div>
            <div className="h-9 w-9 rounded-xl bg-[#EBF3F6] text-[#588594] flex items-center justify-center shrink-0">
              <Clock className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Monthly Total Calls
              </p>
              <h4 className="text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                {(metrics.monthlyCalls || 0).toLocaleString("en-IN")}
              </h4>
              <p className="text-[10px] text-emerald-600 font-medium mt-0.5 truncate max-w-[165px]">
                {periodLabel} cumulative
              </p>
            </div>
            <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <PhoneCall className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Monthly Talk Time
              </p>
              <h4 className="text-xl font-extrabold text-[#F0944D] mt-0.5 tabular-nums">
                {formatTt(metrics.monthlyTalkTimeMinutes)}
              </h4>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5 truncate max-w-[165px]">
                {(metrics.monthlyTalkTimeMinutes || 0).toFixed(0)} mins in {periodLabel}
              </p>
            </div>
            <div className="h-9 w-9 rounded-xl bg-orange-50 text-[#F0944D] flex items-center justify-center shrink-0">
              <Clock className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 4. PAYMENTS, VERIFICATION, PENDING & QUOTATIONS — 4-CARD ROW */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Payment Records
              </p>
              <h3 className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {metrics.totalPaymentRecords}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                ₹{metrics.totalRevenue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}{" "}
                collected
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 shrink-0">
              <CreditCard className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Accounts Verified
              </p>
              <h3 className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">
                ₹{metrics.verifiedRevenue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </h3>
              <p className="text-[11px] text-amber-600 font-medium mt-0.5">
                Unverified: ₹
                {metrics.unverifiedRevenue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
              <Award className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                CRM Pending First Pay
              </p>
              <h3 className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                {metrics.crmPendingCount}
              </h3>
              <p className="text-[11px] text-amber-600 font-medium mt-0.5">
                Awaiting deal conversion
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
              <Clock className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white/75 backdrop-blur-xl border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_4px_16px_rgba(15,23,42,0.04)] rounded-2xl">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Proposals Dispatched
              </p>
              <h3 className="text-2xl font-bold text-sky-600 mt-1 tabular-nums">
                {metrics.totalQuotations}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">Formal client quotations</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-600 shrink-0">
              <FileText className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Assign BDM Monthly Targets Modal */}
      <SalesTargetModal
        open={isTargetModalOpen}
        onOpenChange={setIsTargetModalOpen}
        bdmsList={bdmsList}
        defaultMonth={targetMonth}
        defaultYear={targetYear}
        onSubmit={handleTargetSubmit}
        isSubmitting={isSubmittingTarget}
      />
    </div>
  );
}
export default AdminCrmSalesTelemetrySection;
