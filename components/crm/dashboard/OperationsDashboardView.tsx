"use client";

import { useState } from "react";
import {
  GitBranch,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Award,
  Users,
  ArrowRight,
  Layers,
  ExternalLink,
  ListChecks,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import Link from "next/link";
import {
  OperationDrillItem,
  OperationsDashboardMetrics,
} from "@/lib/validations/dashboard";
import { TEAM_TYPES } from "@/lib/validations/operation";

interface OperationsDashboardViewProps {
  metrics: OperationsDashboardMetrics;
  showMemberBreakdown?: boolean;
}

export default function OperationsDashboardView({
  metrics,
  showMemberBreakdown = true,
}: OperationsDashboardViewProps) {
  const [drillModal, setDrillModal] = useState<{
    title: string;
    subtitle: string;
    files: OperationDrillItem[];
  } | null>(null);

  const teams = TEAM_TYPES.map((t) => ({
    key: t,
    name:
      t === "Incorporation"
        ? "Incorporation & Corporate Affairs"
        : t === "Funding"
        ? "Investment & VC Funding"
        : t === "Compliance"
        ? "Statutory ROC & Tax Compliance"
        : t === "Certification"
        ? "Certifications & Registrations"
        : "Digital Strategy & Growth",
  }));

  return (
    <div className="space-y-6">
      {/* 1. OPERATIONS INTERACTIVE DRILL-DOWN METRICS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() =>
            setDrillModal({
              title: "Total Files Handled",
              subtitle: "All operations files handled in the active period & scope",
              files: metrics.allHandledFiles || metrics.recentOperations,
            })
          }
          className="text-left cursor-pointer group"
        >
          <Card className="bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-slate-200/80 dark:border-slate-800 shadow-xs group-hover:border-[#588594] transition-all">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Total Files Handled
                </p>
                <h3 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                  {metrics.totalFilesHandled}
                </h3>
                <p className="text-[10px] text-[#588594] font-semibold mt-0.5">
                  Click to view files →
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200">
                <Layers className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() =>
            setDrillModal({
              title: "Active Execution Files",
              subtitle: "Files currently in Operations TM / TL execution stage",
              files: metrics.activeFilesList || [],
            })
          }
          className="text-left cursor-pointer group"
        >
          <Card className="bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-slate-200/80 dark:border-slate-800 shadow-xs group-hover:border-[#F0944D] transition-all">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  In-Progress Files
                </p>
                <h3 className="text-2xl font-bold text-[#F0944D] mt-1">
                  {metrics.activeFilesCount}
                </h3>
                <p className="text-[10px] text-[#F0944D] font-semibold mt-0.5">
                  Click to drill down →
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-[#F0944D]/20 flex items-center justify-center text-[#F0944D]">
                <Clock className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() =>
            setDrillModal({
              title: "Sent to Quality / Closed Won",
              subtitle: "Files forwarded to Quality stage or marked Completed",
              files: metrics.sentToQualityFilesList || [],
            })
          }
          className="text-left cursor-pointer group"
        >
          <Card className="bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-slate-200/80 dark:border-slate-800 shadow-xs group-hover:border-purple-400 transition-all">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Sent to Quality
                </p>
                <h3 className="text-2xl font-bold text-purple-700 dark:text-purple-400 mt-1">
                  {metrics.sentToQualityCount}
                </h3>
                <p className="text-[10px] text-purple-600 font-semibold mt-0.5">
                  Click to view queue →
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200 flex items-center justify-center text-purple-600">
                <Award className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() =>
            setDrillModal({
              title: "Completed Deliverables",
              subtitle: "Files that cleared Quality audit / Closed Won",
              files: metrics.completedFilesList || [],
            })
          }
          className="text-left cursor-pointer group"
        >
          <Card className="bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-slate-200/80 dark:border-slate-800 shadow-xs group-hover:border-emerald-400 transition-all">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Completed Files
                </p>
                <h3 className="text-2xl font-bold text-emerald-600 mt-1">
                  {metrics.completedFilesCount}
                </h3>
                <p className="text-[10px] text-emerald-600 font-semibold mt-0.5">
                  Click to view completed →
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </button>

        <Card className="bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border-slate-200/80 dark:border-slate-800 shadow-xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Unassigned / Rework
              </p>
              <h3 className="text-2xl font-bold text-rose-600 mt-1">
                {metrics.unassignedQueueCount}
              </h3>
              <p className="text-[10px] text-rose-600 font-medium mt-0.5">
                {metrics.revisionNeededCount} returned for rework
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 2. STEP-BY-STEP WORKFLOW ACTIVITY + TEAM VERTICALS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Step-by-Step Workflow Attribution */}
        <Card className="lg:col-span-5 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-slate-200/80 dark:border-slate-800 shadow-xs">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <ListChecks className="h-4 w-4 text-[#F0944D]" />
                Workflow Step Activity (Click Step to Inspect)
              </h4>
              <Badge variant="outline" className="text-[10px] font-semibold">
                {metrics.stepActivity?.length || 0} Active Steps
              </Badge>
            </div>

            {!metrics.stepActivity || metrics.stepActivity.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No completed workflow steps attributed in this period &amp; scope.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {metrics.stepActivity.map((step) => (
                  <button
                    key={step.stepKey}
                    type="button"
                    onClick={() =>
                      setDrillModal({
                        title: `Step: ${step.stepLabel}`,
                        subtitle: `${step.count} operation file(s) with "${step.stepLabel}" completed in period`,
                        files: step.files,
                      })
                    }
                    className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/70 hover:bg-[#ACCAD5]/15 border border-slate-200/70 dark:border-slate-700 text-xs transition-all cursor-pointer"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {step.stepLabel}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge className="bg-[#588594] text-white text-[10px] font-bold">
                        {step.count} {step.count === 1 ? "file" : "files"}
                      </Badge>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Team-Type Workload Distribution */}
        <div className="lg:col-span-7 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <Users className="h-4 w-4 text-[#F0944D]" />
            Departmental Workload by Team Type
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {teams.map((t) => {
              const data = metrics.workloadByTeam[t.key] || {
                total: 0,
                active: 0,
                quality: 0,
                completed: 0,
              };

              return (
                <div
                  key={t.key}
                  className="p-3.5 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2.5"
                >
                  <div>
                    <Badge variant="outline" className="text-[10px] font-bold mb-1">
                      {t.key}
                    </Badge>
                    <h4 className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">
                      {t.name}
                    </h4>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Active</span>
                      <span className="font-extrabold text-[#F0944D] text-sm">
                        {data.active}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Quality</span>
                      <span className="font-extrabold text-purple-700 dark:text-purple-400 text-sm">
                        {data.quality}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Done</span>
                      <span className="font-extrabold text-emerald-600 text-sm">
                        {data.completed}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. PER-MEMBER OPERATIONS BREAKDOWN (TL / HOD / ADMIN) */}
      {showMemberBreakdown && metrics.memberBreakdown && metrics.memberBreakdown.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <Users className="h-4 w-4 text-[#588594]" />
            Operations Team Member Output Breakdown
          </h4>
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">Team Member</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4 text-right">Files Handled</th>
                    <th className="py-3 px-4 text-right">Active Exec</th>
                    <th className="py-3 px-4 text-right">Sent to Quality</th>
                    <th className="py-3 px-4 text-right">Completed</th>
                    <th className="py-3 px-4 text-right">Steps Submitted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {metrics.memberBreakdown.map((m) => (
                    <tr key={m.employeeId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100">
                        {m.employeeName}
                      </td>
                      <td className="py-2.5 px-4 text-[11px] text-slate-500">
                        {m.role.replace(/_/g, " ")}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold">
                        {m.filesHandled}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-[#F0944D] font-bold">
                        {m.activeCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-purple-600 font-bold">
                        {m.qualityCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-emerald-600 font-bold">
                        {m.completedCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-[#588594]">
                        {m.stepsCompleted}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. RECENT OPERATIONS FILES TABLE */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <GitBranch className="h-4 w-4 text-[#ACCAD5]" />
            Recent Service Fulfillment Files
          </h4>
          <Link href="/crm/operations">
            <Button variant="ghost" size="sm" className="h-7 text-xs text-slate-600 hover:text-slate-900 gap-1">
              Go to Operations Hub
              <ArrowRight className="h-3 w-3" />
            </Button>
          </Link>
        </div>

        <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-slate-500 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4">Operation #</th>
                  <th className="py-3 px-4">Parent Deal &amp; Company</th>
                  <th className="py-3 px-4">Service &amp; Team Type</th>
                  <th className="py-3 px-4">Stage</th>
                  <th className="py-3 px-4">Internal Stage</th>
                  <th className="py-3 px-4">Assigned TL &amp; TM</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {metrics.recentOperations.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      No operational files found in selected period &amp; scope.
                    </td>
                  </tr>
                ) : (
                  metrics.recentOperations.map((op) => (
                    <tr key={op.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">
                        {op.operationNumber}
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono text-slate-600 dark:text-slate-300 block">
                          {op.dealNumber}
                        </span>
                        <span className="text-[10px] text-slate-400 truncate max-w-[160px] block">
                          {op.companyName}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 block truncate max-w-[180px]">
                          {op.serviceName}
                        </span>
                        <Badge
                          variant="outline"
                          className="bg-amber-50 text-amber-800 border-amber-300 text-[9px] font-bold mt-0.5"
                        >
                          {op.teamType}
                        </Badge>
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          variant="outline"
                          className={
                            op.stage === "QUALITY"
                              ? "bg-purple-50 text-purple-800 border-purple-300 font-bold"
                              : "bg-sky-50 text-sky-800 border-sky-300 font-bold"
                          }
                        >
                          {op.stage}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 truncate max-w-[150px]">
                        {op.internalStage}
                      </td>
                      <td className="py-3 px-4">
                        <span className="block text-[11px] text-slate-700 dark:text-slate-300 font-medium">
                          TL: {op.assignedTlName || "Unassigned"}
                        </span>
                        <span className="block text-[11px] text-slate-700 dark:text-slate-300 font-medium">
                          TM: {op.assignedTmName || "Unassigned"}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          variant="outline"
                          className={
                            op.status === "COMPLETED"
                              ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                              : op.status === "REJECTED"
                              ? "bg-rose-50 text-rose-800 border-rose-300"
                              : "bg-sky-50 text-sky-800 border-sky-300"
                          }
                        >
                          {op.status}
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 5. INTERACTIVE DRILL-DOWN MODAL */}
      <Dialog open={Boolean(drillModal)} onOpenChange={(open) => !open && setDrillModal(null)}>
        <DialogContent className="sm:max-w-[820px] max-h-[85vh] overflow-y-auto rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-[#F0944D]" />
              {drillModal?.title}
            </DialogTitle>
            <p className="text-xs text-slate-500">{drillModal?.subtitle}</p>
          </DialogHeader>

          {!drillModal || drillModal.files.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No operation files match this selection.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200/80 dark:border-slate-800 rounded-2xl mt-2">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3">Op # / Deal</th>
                    <th className="py-2.5 px-3">Company &amp; Service</th>
                    <th className="py-2.5 px-3">Team &amp; Stage</th>
                    <th className="py-2.5 px-3">Assigned</th>
                    <th className="py-2.5 px-3 text-right">Links</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {drillModal.files.map((f) => (
                    <tr key={f.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3">
                        <span className="font-mono font-bold text-slate-900 dark:text-white block">
                          {f.operationNumber}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {f.dealNumber}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-slate-800 dark:text-slate-200 block truncate max-w-[200px]">
                          {f.companyName}
                        </span>
                        <span className="text-[11px] text-slate-500 block truncate max-w-[200px]">
                          {f.serviceName}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-[10px] font-bold text-amber-700 block">
                          {f.teamType}
                        </span>
                        <span className="text-[11px] text-slate-600 dark:text-slate-300">
                          {f.internalStage} ({f.status})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                        <div>TL: {f.assignedTlName || "—"}</div>
                        <div>TM: {f.assignedTmName || "—"}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link href="/crm/operations">
                            <Button size="sm" variant="outline" className="h-7 text-[10px] gap-1">
                              Ops <ExternalLink className="h-2.5 w-2.5" />
                            </Button>
                          </Link>
                          <Link href={`/crm/deals?openDealId=${f.dealId}`}>
                            <Button size="sm" variant="ghost" className="h-7 text-[10px] gap-1">
                              Deal <ExternalLink className="h-2.5 w-2.5" />
                            </Button>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
