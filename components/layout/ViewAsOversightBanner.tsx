import Link from "next/link";
import { ArrowLeft, Eye, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { InspectedEmployeeMeta } from "@/lib/auth/view-as";

interface ViewAsOversightBannerProps {
  inspectedEmployee: InspectedEmployeeMeta;
  currentSurface: "CRM" | "HRMS" | "SUPPORT";
}

export default function ViewAsOversightBanner({
  inspectedEmployee,
  currentSurface,
}: ViewAsOversightBannerProps) {
  const encodedId = encodeURIComponent(inspectedEmployee.id);
  const deptLower = (inspectedEmployee.department || "").toLowerCase();
  const isNonCrmPrimary =
    deptLower === "hr" ||
    deptLower.includes("human resource") ||
    deptLower === "it" ||
    deptLower.startsWith("it ") ||
    deptLower.startsWith("it-");

  return (
    <div className="rounded-2xl bg-gradient-to-r from-[#ACCAD5]/30 via-white/85 to-[#F0944D]/20 dark:from-slate-900/90 dark:via-slate-900/80 dark:to-[#F0944D]/15 backdrop-blur-xl border border-[#ACCAD5]/70 dark:border-slate-700/80 shadow-sm px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-white/90 dark:bg-slate-800 border border-[#ACCAD5]/60 dark:border-slate-700 flex items-center justify-center text-[#3D6472] dark:text-[#ACCAD5] shrink-0 shadow-2xs">
          <Eye className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-[#C66318] dark:text-[#F0944D] border border-[#F0944D]/30">
              <ShieldCheck className="w-3 h-3" />
              Read-Only
            </span>
            <span>
              Viewing Dashboard As:{" "}
              <span className="font-extrabold text-slate-950 dark:text-white">
                {inspectedEmployee.name}
              </span>{" "}
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                ({inspectedEmployee.role} • {inspectedEmployee.department} •{" "}
                {inspectedEmployee.branch})
              </span>{" "}
              — Read-Only Oversight Mode
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Your executive session remains intact; attendance clock-in/out actions and portal heartbeats are disabled in inspection mode.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {!isNonCrmPrimary && (
          <Link href={`/crm/dashboard?viewAsUserId=${encodedId}`}>
            <Button
              type="button"
              size="sm"
              variant={currentSurface === "CRM" ? "default" : "outline"}
              className={`h-8 text-xs rounded-xl ${
                currentSurface === "CRM"
                  ? "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                  : "bg-white/80 dark:bg-slate-900/70"
              }`}
            >
              CRM Telemetry
            </Button>
          </Link>
        )}

        <Link href={`/hrms?viewAsUserId=${encodedId}`}>
          <Button
            type="button"
            size="sm"
            variant={currentSurface === "HRMS" ? "default" : "outline"}
            className={`h-8 text-xs rounded-xl ${
              currentSurface === "HRMS"
                ? "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                : "bg-white/80 dark:bg-slate-900/70"
            }`}
          >
            HRMS &amp; Attendance
          </Button>
        </Link>

        {deptLower.includes("support") && (
          <Link href={`/support?viewAsUserId=${encodedId}`}>
            <Button
              type="button"
              size="sm"
              variant={currentSurface === "SUPPORT" ? "default" : "outline"}
              className={`h-8 text-xs rounded-xl ${
                currentSurface === "SUPPORT"
                  ? "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                  : "bg-white/80 dark:bg-slate-900/70"
              }`}
            >
              Support Desk
            </Button>
          </Link>
        )}

        <Link href="/admin">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs font-bold rounded-xl gap-1.5 bg-white/90 dark:bg-slate-900 border-[#F0944D]/50 text-[#C66318] dark:text-[#F0944D] hover:bg-[#F0944D] hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Super Admin Command Center
          </Button>
        </Link>
      </div>
    </div>
  );
}
