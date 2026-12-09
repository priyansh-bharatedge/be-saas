"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SerializedOpActivityRecord } from "@/lib/admin/operations-activity-config";
import {
  Briefcase,
  Building2,
  Calendar,
  ExternalLink,
  Search,
  User,
  Users,
} from "lucide-react";

interface OperationsCaseDrillDownModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  records: SerializedOpActivityRecord[];
}

export function OperationsCaseDrillDownModal({
  open,
  onOpenChange,
  title,
  subtitle,
  records,
}: OperationsCaseDrillDownModalProps) {
  const [modalSearch, setModalSearch] = useState("");

  const filtered = useMemo(() => {
    const q = modalSearch.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.operationNumber.toLowerCase().includes(q) ||
        r.companyName.toLowerCase().includes(q) ||
        r.clientName.toLowerCase().includes(q) ||
        r.serviceName.toLowerCase().includes(q) ||
        r.operationStage.toLowerCase().includes(q) ||
        r.tlName.toLowerCase().includes(q) ||
        r.tmName.toLowerCase().includes(q) ||
        r.dealNumber.toLowerCase().includes(q)
    );
  }, [records, modalSearch]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setModalSearch("");
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-5xl w-[95vw] max-h-[88vh] flex flex-col bg-white/95 backdrop-blur-xl border border-slate-200/90 shadow-2xl rounded-2xl p-6">
        <DialogHeader className="border-b border-slate-100 pb-4 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <DialogTitle className="text-base font-bold text-slate-900">
                  {title}
                </DialogTitle>
                <Badge
                  variant="outline"
                  className="bg-slate-900 text-white border-slate-900 text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                >
                  {filtered.length === records.length
                    ? `${records.length} Cases`
                    : `${filtered.length} of ${records.length} Cases`}
                </Badge>
              </div>
              {subtitle && (
                <DialogDescription className="text-xs text-slate-500 mt-1">
                  {subtitle}
                </DialogDescription>
              )}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <Input
                type="text"
                value={modalSearch}
                onChange={(e) => setModalSearch(e.target.value)}
                placeholder="Filter by Op #, client, scheme, stage..."
                className="pl-8 h-8 text-xs bg-white rounded-xl border-slate-200"
              />
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-auto mt-3 rounded-xl border border-slate-200/80">
          <table className="w-full min-w-[920px] text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-3 px-3">Operation #</th>
                <th className="py-3 px-3">Client / Company</th>
                <th className="py-3 px-3">Scheme / Service</th>
                <th className="py-3 px-3">Operation Stage</th>
                <th className="py-3 px-3">Team Leader (TL)</th>
                <th className="py-3 px-3">Team Member (TM)</th>
                <th className="py-3 px-3 whitespace-nowrap">Assign Date</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Ageing</th>
                <th className="py-3 px-3 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    No matching operation records found.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Briefcase className="h-3 w-3 text-[#F0944D]" />
                        <span>{r.operationNumber}</span>
                      </div>
                      {r.dealNumber && (
                        <div className="text-[10px] font-sans text-slate-400">
                          Deal: {r.dealNumber}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-800 flex items-center gap-1">
                        <Building2 className="h-3 w-3 text-slate-400 shrink-0" />
                        <span className="truncate max-w-[180px]" title={r.companyName}>
                          {r.companyName}
                        </span>
                      </div>
                      {r.clientName && (
                        <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <User className="h-2.5 w-2.5 text-slate-400" />
                          <span>{r.clientName}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-700">
                      <span className="line-clamp-2 max-w-[180px]" title={r.serviceName}>
                        {r.serviceName}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          r.isPending
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        }`}
                      >
                        {r.operationStage}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3 text-purple-500" />
                        {r.tlName}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      {r.tmName}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3 text-slate-400" />
                        {r.projectAssignDate}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.ageingDays > 217
                            ? "bg-rose-100 text-rose-800"
                            : r.ageingDays > 124
                            ? "bg-amber-100 text-amber-800"
                            : r.ageingDays > 62
                            ? "bg-sky-50 text-sky-700"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {r.ageingDays}d
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <Link
                        href={`/crm/operations?search=${encodeURIComponent(r.operationNumber)}`}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:text-sky-900 hover:underline"
                      >
                        Open
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-end pt-3 border-t border-slate-100 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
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
