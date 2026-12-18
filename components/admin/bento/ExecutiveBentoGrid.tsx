"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getEmployeeOversightDashboardHref } from "@/lib/auth/view-as-route";
import {
  ArrowUpRight,
  Clock,
  Play,
  Pause,
  CheckCircle2,
  Calendar,
  Building2,
  Users,
  Briefcase,
  TrendingUp,
  Award,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  IndianRupee,
  Sparkles,
  FileText,
  BadgePercent,
  Layers,
  MapPin,
  User,
  Eye,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import {
  SuperAdminBentoData,
  BentoBranchData,
  BentoHODData,
  BentoBMData,
  BentoTLData,
  BentoTMData,
  BentoRosterMember,
  BentoCrmSalesTelemetry,
} from "@/lib/actions/super-admin-bento";
import { BentoHierarchySelection } from "./TierHierarchyDrillDown";
import { formatINR, formatCompactINR } from "./bento-utils";
import {
  IndividualTelemetryModal,
  IndividualTelemetryData,
} from "./IndividualTelemetryModal";
import {
  TeamRollUpModal,
  TeamRollUpData,
} from "./TeamRollUpModal";
import { WeeklyRevenueCard } from "./WeeklyRevenueCard";
import { TargetTrackerCard } from "./TargetTrackerCard";
import { FunnelPotentialRevenueCard } from "./FunnelPotentialRevenueCard";
import { QuotationExpectedReceivableCard } from "./QuotationExpectedReceivableCard";
import { SalesFunnel3DCard } from "./SalesFunnel3DCard";
import { TeamPerformanceSection } from "./TeamPerformanceSection";
import { AdminCrmSalesTelemetrySection } from "./AdminCrmSalesTelemetrySection";

// Helper to format names into proper Title Case (e.g. "mishal bhatia" -> "Mishal Bhatia")
function toTitleCase(str?: string | null): string {
  if (!str) return "";
  return str
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

// Deterministic monogram gradient palettes
const AVATAR_GRADIENTS = [
  "from-violet-600 to-indigo-700",
  "from-teal-500 to-emerald-700",
  "from-amber-500 to-orange-600",
  "from-sky-500 to-blue-700",
  "from-rose-500 to-pink-600",
  "from-indigo-500 to-purple-700",
  "from-cyan-600 to-teal-700",
  "from-fuchsia-600 to-rose-700",
];

function getGradientClass(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash << 5) - hash + key.charCodeAt(i);
    hash |= 0;
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function getInitials(name: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase();
}

function RosterAvatar({
  name,
  id,
  avatarUrl,
  attendanceStatus,
  size = "md",
}: {
  name: string;
  id: string;
  avatarUrl?: string | null;
  attendanceStatus: string;
  size?: "sm" | "md" | "lg";
}) {
  const isOnline = attendanceStatus === "ACTIVE" || attendanceStatus === "MEETING_MODE";
  const isIdle = attendanceStatus === "IDLE" || attendanceStatus === "ON_BREAK";
  const initials = getInitials(name);
  const gradient = getGradientClass(name || id);

  const sizeClasses =
    size === "lg"
      ? "w-10 h-10 text-xs"
      : size === "md"
        ? "w-9 h-9 text-[11px]"
        : "w-7 h-7 text-[9px]";

  const ringClass = isOnline
    ? "ring-2 ring-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]"
    : isIdle
      ? "ring-2 ring-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.5)]"
      : "ring-2 ring-slate-200";

  const dotSize = size === "lg" ? "w-2.5 h-2.5" : size === "md" ? "w-2.5 h-2.5" : "w-2 h-2";

  return (
    <div className={cn("relative shrink-0 rounded-full", sizeClasses, ringClass)}>
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={name}
          className="w-full h-full object-cover rounded-full"
        />
      ) : (
        <div
          className={cn(
            "w-full h-full rounded-full bg-gradient-to-tr text-white font-black flex items-center justify-center uppercase tracking-wider shadow-inner",
            gradient
          )}
        >
          {initials}
        </div>
      )}

      {/* Online Status Beacon */}
      <span
        className={cn(
          "absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-white",
          dotSize,
          isOnline
            ? "bg-emerald-500"
            : isIdle
              ? "bg-amber-500"
              : "bg-slate-400"
        )}
      />
    </div>
  );
}

interface ExecutiveBentoGridProps {
  data: SuperAdminBentoData;
  selection: BentoHierarchySelection;
  onSelectSubordinate: (member: BentoRosterMember) => void;
  onFilterChange?: (params: { range: string; from?: string; to?: string }) => void;
  onRefresh?: () => void;
  searchQuery?: string;
}

export function ExecutiveBentoGrid({
  data,
  selection,
  onSelectSubordinate,
  onFilterChange,
  onRefresh,
  searchQuery = "",
}: ExecutiveBentoGridProps) {
  const router = useRouter();
  const [selectedTeam, setSelectedTeam] = useState<TeamRollUpData | null>(null);

  const openEmployeeDashboard = (employeeId: string, department?: string | null) => {
    router.push(getEmployeeOversightDashboardHref(employeeId, department));
  };

  // Progressive Hierarchy Tree Expansions (Branch -> HOD -> TL -> TM)
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if ("hodId" in selection && selection.hodId) initial.add(selection.hodId);
    if ("tlId" in selection && selection.tlId) initial.add(selection.tlId);
    return initial;
  });

  const toggleNode = (nodeId: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  // Determine active target node based on selection
  const activeBranch =
    selection.tier !== "all"
      ? data.branches.find((b) => b.id === selection.branchId)
      : null;

  const activeHOD =
    selection.tier === "hod" || selection.tier === "tl" || selection.tier === "tm"
      ? (activeBranch?.hods || data.company.hods || data.branches.flatMap((b) => b.hods)).find(
          (h) => h.id === selection.hodId
        ) || null
      : null;

  const activeTL =
    (selection.tier === "tl" || selection.tier === "tm") && activeHOD
      ? activeHOD.teamLeaders.find((t) => t.id === selection.tlId) || null
      : null;

  const activeTM =
    selection.tier === "tm"
      ? activeTL?.teamMembers.find((m) => m.id === selection.tmId) ||
        [...(activeHOD?.directMembers || []), ...(activeHOD?.unassignedMembers || [])].find(
          (m) => m.id === selection.tmId
        ) ||
        null
      : null;

  // Resolve current active metrics
  const isIndividualTM = selection.tier === "tm" && !!activeTM;
  const isTL = selection.tier === "tl" && !!activeTL;
  const isHOD = selection.tier === "hod" && !!activeHOD;
  const isBranch = selection.tier === "branch" && !!activeBranch;
  const isAll = selection.tier === "all";

  // Unified active values
  const profileName = activeTM
    ? toTitleCase(activeTM.name)
    : activeTL
      ? toTitleCase(activeTL.name)
      : activeHOD
        ? toTitleCase(activeHOD.name)
        : activeBranch
          ? `${activeBranch.name} Hub`
          : "BharatEdge Enterprise";

  const profileSubtitle = activeTM
    ? `${activeTM.designation} • ${activeTM.branch}`
    : activeTL
      ? `${activeTL.designation} • ${activeTL.branch}`
      : activeHOD
        ? `${activeHOD.designation} • ${activeHOD.branch}`
        : activeBranch
          ? `Operational Branch • ${activeBranch.totalStaffCount} Staff`
          : "Executive Command Center • All Branches";

  const bookedRevenue = activeTM
    ? activeTM.bookedRevenue
    : activeTL
      ? activeTL.teamBookedRevenue
      : activeHOD
        ? activeHOD.teamBookedRevenue
        : activeBranch
          ? activeBranch.bookedRevenue
          : data.company.bookedRevenue;

  const receivedRevenue = activeTM
    ? activeTM.receivedRevenue
    : activeTL
      ? activeTL.teamReceivedRevenue
      : activeHOD
        ? activeHOD.teamReceivedRevenue
        : activeBranch
          ? activeBranch.receivedRevenue
          : data.company.receivedRevenue;

  const pendingReceivables = activeTM
    ? activeTM.pendingReceivables
    : activeTL
      ? activeTL.teamPendingReceivables
      : activeHOD
        ? activeHOD.teamPendingReceivables
        : activeBranch
          ? activeBranch.pendingReceivables
          : data.company.pendingReceivables;

  const bookedRevenueExclGst = activeTM
    ? (activeTM.bookedRevenueExclGst ?? Math.round(activeTM.bookedRevenue / 1.18))
    : activeTL
      ? (activeTL.teamBookedRevenueExclGst ?? Math.round(activeTL.teamBookedRevenue / 1.18))
      : activeHOD
        ? (activeHOD.teamBookedRevenueExclGst ?? Math.round(activeHOD.teamBookedRevenue / 1.18))
        : activeBranch
          ? (activeBranch.bookedRevenueExclGst ?? Math.round(activeBranch.bookedRevenue / 1.18))
          : (data.company.bookedRevenueExclGst ?? Math.round(data.company.bookedRevenue / 1.18));

  const receivedRevenueExclGst = activeTM
    ? (activeTM.receivedRevenueExclGst ?? Math.round(activeTM.receivedRevenue / 1.18))
    : activeTL
      ? (activeTL.teamReceivedRevenueExclGst ?? Math.round(activeTL.teamReceivedRevenue / 1.18))
      : activeHOD
        ? (activeHOD.teamReceivedRevenueExclGst ?? Math.round(activeHOD.teamReceivedRevenue / 1.18))
        : activeBranch
          ? (activeBranch.receivedRevenueExclGst ?? Math.round(activeBranch.receivedRevenue / 1.18))
          : (data.company.receivedRevenueExclGst ?? Math.round(data.company.receivedRevenue / 1.18));

  const pendingReceivablesExclGst = activeTM
    ? (activeTM.pendingReceivablesExclGst ?? Math.round(activeTM.pendingReceivables / 1.18))
    : activeTL
      ? (activeTL.teamPendingReceivablesExclGst ?? Math.round(activeTL.teamPendingReceivables / 1.18))
      : activeHOD
        ? (activeHOD.teamPendingReceivablesExclGst ?? Math.round(activeHOD.teamPendingReceivables / 1.18))
        : activeBranch
          ? (activeBranch.pendingReceivablesExclGst ?? Math.round(activeBranch.pendingReceivables / 1.18))
          : (data.company.pendingReceivablesExclGst ?? Math.round(data.company.pendingReceivables / 1.18));

  const targetAmount = activeTM
    ? activeTM.targetAmount
    : activeTL
      ? activeTL.teamTargetAmount
      : activeHOD
        ? activeHOD.teamTargetAmount
        : activeBranch
          ? activeBranch.targetAmount
          : data.company.targetAmount;

  const dealsClosed = activeTM
    ? activeTM.dealsClosedCount
    : activeTL
      ? activeTL.teamDealsClosedCount
      : activeHOD
        ? activeHOD.teamDealsClosedCount
        : activeBranch
          ? activeBranch.dealsClosedCount
          : data.company.dealsClosedCount;

  const totalDeals = activeTM
    ? activeTM.totalDealsCount
    : activeTL
      ? activeTL.teamTotalDealsCount
      : activeHOD
        ? activeHOD.teamTotalDealsCount
        : activeBranch
          ? activeBranch.totalDealsCount
          : data.company.totalDealsCount;

  const activeStaff = activeTM
    ? activeTM.attendanceStatus === "ACTIVE" || activeTM.attendanceStatus === "MEETING_MODE"
      ? 1
      : 0
    : activeTL
      ? activeTL.teamActiveStaffCount
      : activeHOD
        ? activeHOD.teamActiveStaffCount
        : activeBranch
          ? activeBranch.activeStaffCount
          : data.company.activeStaffCount;

  const totalStaff = activeTM
    ? 1
    : activeTL
      ? activeTL.teamTotalStaffCount
      : activeHOD
        ? activeHOD.teamTotalStaffCount
        : activeBranch
          ? activeBranch.totalStaffCount
          : data.company.totalStaffCount;

  const attendanceHours = activeTM
    ? activeTM.formattedActiveHours
    : activeTL
      ? activeTL.formattedActiveHours
      : activeHOD
        ? activeHOD.formattedActiveHours
        : "07:15";

  const attendanceStatus = activeTM
    ? activeTM.attendanceStatus
    : activeTL
      ? activeTL.attendanceStatus
      : activeHOD
        ? activeHOD.attendanceStatus
        : "ACTIVE";

  const attendanceRate = activeTM
    ? activeTM.monthlyAttendanceRate
    : activeTL
      ? activeTL.monthlyAttendanceRate
      : activeHOD
        ? activeHOD.monthlyAttendanceRate
        : activeBranch
          ? activeBranch.attendancePercent
          : data.company.attendancePercent;

  const timelineBars = activeTM
    ? activeTM.activityTimeline
    : activeTL
      ? activeTL.activityTimeline
      : activeHOD
        ? activeHOD.activityTimeline
        : activeBranch
          ? activeBranch.activityTimeline
          : data.company.activityTimeline;

  const recentMilestones = activeTM
    ? activeTM.recentMilestones
    : activeTL
      ? activeTL.recentMilestones
      : activeHOD
        ? activeHOD.recentMilestones
        : activeBranch
          ? activeBranch.recentMilestones
          : data.company.recentMilestones;

  // Subordinate roster (for HOD / TL / Branch)
  const roster: BentoRosterMember[] = activeTL
    ? activeTL.subordinateRoster
    : activeHOD
      ? activeHOD.subordinateRoster
      : activeBranch
        ? activeBranch.hods.flatMap((h) => h.subordinateRoster)
        : data.branches.flatMap((b) => b.hods.flatMap((h) => h.subordinateRoster));

  // Helpers to convert Bento hierarchy models to Telemetry & Modal types
  const hodToIndividualTelemetry = (h: BentoHODData): IndividualTelemetryData => ({
    id: h.id,
    employeeId: h.employeeId,
    name: h.name,
    email: h.email,
    avatarUrl: h.avatarUrl,
    designation: h.designation,
    department: h.department,
    branch: h.branch,
    systemRole: h.systemRole,
    tier: "HOD",
    bookedRevenue: h.personalBookedRevenue,
    dealsClosedCount: h.personalDealsWon,
    targetAmount: h.details?.monthlyTarget || 0,
    attainmentRate: h.details?.monthlyTarget
      ? Math.round((h.personalBookedRevenue / h.details.monthlyTarget) * 100)
      : 0,
    attendanceStatus: h.attendanceStatus,
    isOnline: h.isOnline,
    formattedActiveHours: h.formattedActiveHours,
    monthlyAttendanceRate: h.monthlyAttendanceRate,
    dailyCalls: h.dailyCalls,
    dailyTalkTimeMinutes: h.dailyTalkTimeMinutes,
    monthlyCalls: h.monthlyCalls,
    monthlyTalkTimeMinutes: h.monthlyTalkTimeMinutes,
    details: h.details,
    departmentTelemetry: h.departmentTelemetry,
  });

  const hodToTeamRollUp = (h: BentoHODData): TeamRollUpData => ({
    leaderId: h.id,
    leaderName: h.name,
    leaderDesignation: h.designation,
    leaderBranch: h.branch,
    leaderTier: "HOD",
    teamBookedRevenue: h.teamBookedRevenue,
    teamReceivedRevenue: h.teamReceivedRevenue,
    teamPendingReceivables: h.teamPendingReceivables,
    teamTargetAmount: h.teamTargetAmount,
    teamAttainmentRate: h.teamAttainmentRate,
    teamActiveStaffCount: h.teamActiveStaffCount,
    teamTotalStaffCount: h.teamTotalStaffCount,
    teamDealsClosedCount: h.teamDealsClosedCount,
    teamTotalDealsCount: h.teamTotalDealsCount,
    dailyCalls: h.dailyCalls,
    dailyTalkTimeMinutes: h.dailyTalkTimeMinutes,
    monthlyCalls: h.monthlyCalls,
    monthlyTalkTimeMinutes: h.monthlyTalkTimeMinutes,
    subordinates: [
      ...h.teamLeaders.map((tl) => ({
        id: tl.id,
        name: tl.name,
        designation: tl.designation,
        tier: "TL" as const,
        bookedRevenue: tl.teamBookedRevenue,
        targetAmount: tl.teamTargetAmount,
        attainmentRate: tl.teamAttainmentRate,
        attendanceStatus: tl.attendanceStatus,
        isOnline: tl.isOnline,
        dealsClosedCount: tl.teamDealsClosedCount,
      })),
      ...[...(h.directMembers || []), ...(h.unassignedMembers || [])].map((m) => ({
        id: m.id,
        name: m.name,
        designation: m.designation,
        tier: "TM" as const,
        bookedRevenue: m.bookedRevenue,
        targetAmount: m.targetAmount,
        attainmentRate: m.attainmentRate,
        attendanceStatus: m.attendanceStatus,
        isOnline: m.isOnline,
        dealsClosedCount: m.dealsClosedCount,
      })),
    ],
  });

  const tlToIndividualTelemetry = (tl: BentoTLData): IndividualTelemetryData => ({
    id: tl.id,
    employeeId: tl.employeeId,
    name: tl.name,
    email: tl.email,
    avatarUrl: tl.avatarUrl,
    designation: tl.designation,
    department: tl.department,
    branch: tl.branch,
    systemRole: tl.systemRole,
    tier: "TL",
    bookedRevenue: tl.personalBookedRevenue,
    dealsClosedCount: tl.personalDealsWon,
    targetAmount: tl.details?.monthlyTarget || 0,
    attainmentRate: tl.details?.monthlyTarget
      ? Math.round((tl.personalBookedRevenue / tl.details.monthlyTarget) * 100)
      : 0,
    attendanceStatus: tl.attendanceStatus,
    isOnline: tl.isOnline,
    formattedActiveHours: tl.formattedActiveHours,
    monthlyAttendanceRate: tl.monthlyAttendanceRate,
    dailyCalls: tl.dailyCalls,
    dailyTalkTimeMinutes: tl.dailyTalkTimeMinutes,
    monthlyCalls: tl.monthlyCalls,
    monthlyTalkTimeMinutes: tl.monthlyTalkTimeMinutes,
    details: tl.details,
    departmentTelemetry: tl.departmentTelemetry,
  });

  const tlToTeamRollUp = (tl: BentoTLData): TeamRollUpData => ({
    leaderId: tl.id,
    leaderName: tl.name,
    leaderDesignation: tl.designation,
    leaderBranch: tl.branch,
    leaderTier: "TL",
    teamBookedRevenue: tl.teamBookedRevenue,
    teamReceivedRevenue: tl.teamReceivedRevenue,
    teamPendingReceivables: tl.teamPendingReceivables,
    teamTargetAmount: tl.teamTargetAmount,
    teamAttainmentRate: tl.teamAttainmentRate,
    teamActiveStaffCount: tl.teamActiveStaffCount,
    teamTotalStaffCount: tl.teamTotalStaffCount,
    teamDealsClosedCount: tl.teamDealsClosedCount,
    teamTotalDealsCount: tl.teamTotalDealsCount,
    dailyCalls: tl.dailyCalls,
    dailyTalkTimeMinutes: tl.dailyTalkTimeMinutes,
    monthlyCalls: tl.monthlyCalls,
    monthlyTalkTimeMinutes: tl.monthlyTalkTimeMinutes,
    subordinates: tl.teamMembers.map((tm) => ({
      id: tm.id,
      name: tm.name,
      designation: tm.designation,
      tier: "TM" as const,
      bookedRevenue: tm.bookedRevenue,
      targetAmount: tm.targetAmount,
      attainmentRate: tm.attainmentRate,
      attendanceStatus: tm.attendanceStatus,
      isOnline: tm.isOnline,
      dealsClosedCount: tm.dealsClosedCount,
    })),
  });

  const tmToIndividualTelemetry = (tm: BentoTMData): IndividualTelemetryData => ({
    id: tm.id,
    employeeId: tm.employeeId,
    name: tm.name,
    email: tm.email,
    avatarUrl: tm.avatarUrl,
    designation: tm.designation,
    department: tm.department,
    branch: tm.branch,
    systemRole: tm.systemRole,
    tier: "TM",
    bookedRevenue: tm.bookedRevenue,
    dealsClosedCount: tm.dealsClosedCount,
    targetAmount: tm.targetAmount,
    attainmentRate: tm.attainmentRate,
    attendanceStatus: tm.attendanceStatus,
    isOnline: tm.isOnline,
    formattedActiveHours: tm.formattedActiveHours,
    monthlyAttendanceRate: tm.monthlyAttendanceRate,
    dailyCalls: tm.dailyCalls,
    dailyTalkTimeMinutes: tm.dailyTalkTimeMinutes,
    monthlyCalls: tm.monthlyCalls,
    monthlyTalkTimeMinutes: tm.monthlyTalkTimeMinutes,
    details: tm.details,
    activeDealsChecklist: tm.activeDealsChecklist,
    departmentTelemetry: tm.departmentTelemetry,
  });

  const hodToRosterMember = (h: BentoHODData): BentoRosterMember => ({
    id: h.id,
    employeeId: h.employeeId,
    name: h.name,
    designation: h.designation,
    branch: h.branch,
    tier: "HOD",
    bookedRevenue: h.personalBookedRevenue,
    targetAmount: h.details?.monthlyTarget || 0,
    attainmentRate: h.details?.monthlyTarget ? Math.round((h.personalBookedRevenue / h.details.monthlyTarget) * 100) : 0,
    attendanceStatus: h.attendanceStatus,
    isOnline: h.isOnline,
    avatarUrl: h.avatarUrl,
  });

  const tlToRosterMember = (t: BentoTLData): BentoRosterMember => ({
    id: t.id,
    employeeId: t.employeeId,
    name: t.name,
    designation: t.designation,
    branch: t.branch,
    tier: "TL",
    bookedRevenue: t.personalBookedRevenue,
    targetAmount: t.teamTargetAmount || t.details?.monthlyTarget || 0,
    attainmentRate: t.details?.monthlyTarget ? Math.round((t.personalBookedRevenue / t.details.monthlyTarget) * 100) : 0,
    attendanceStatus: t.attendanceStatus,
    isOnline: t.isOnline,
    avatarUrl: t.avatarUrl,
  });

  const tmToRosterMember = (m: BentoTMData): BentoRosterMember => ({
    id: m.id,
    employeeId: m.employeeId,
    name: m.name,
    designation: m.designation,
    branch: m.branch,
    tier: "TM",
    bookedRevenue: m.bookedRevenue,
    targetAmount: m.targetAmount || m.details?.monthlyTarget || 0,
    attainmentRate: m.attainmentRate,
    attendanceStatus: m.attendanceStatus,
    isOnline: m.isOnline,
    avatarUrl: m.avatarUrl,
  });

  // Checklist for TM
  const tmChecklist = activeTM ? activeTM.activeDealsChecklist : [];

  // Active target tracker calculations for Card B (strictly aligned with Booked Revenue)
  const activeTargetTracker = {
    targetAmount: targetAmount,
    achievedRevenue: bookedRevenue,
    shortfallAmount: Math.max(0, targetAmount - bookedRevenue),
    attainmentRate:
      targetAmount > 0
        ? Math.round((bookedRevenue / targetAmount) * 1000) / 10
        : bookedRevenue > 0
          ? 100
          : 0,
  };

  // Segmented progress calculations
  const totalFinancialBase = Math.max(targetAmount, bookedRevenue + pendingReceivables, 1);
  const receivedPct = Math.min(100, Math.round((receivedRevenue / totalFinancialBase) * 100));
  const pendingPct = Math.min(100 - receivedPct, Math.round((pendingReceivables / totalFinancialBase) * 100));
  const gapPct = Math.max(0, 100 - (receivedPct + pendingPct));

  const activeCrmSalesTelemetry: BentoCrmSalesTelemetry =
    (activeTM?.crmSalesTelemetry) ||
    (activeTL?.crmSalesTelemetry) ||
    (activeHOD?.crmSalesTelemetry) ||
    (activeBranch?.crmSalesTelemetry) ||
    data.company.crmSalesTelemetry || {
      targetAmount,
      achievedAmount: bookedRevenue,
      achievedDealsCount: dealsClosed,
      shortfallAmount: Math.max(0, targetAmount - bookedRevenue),
      achievementRate: targetAmount > 0 ? Math.round((bookedRevenue / targetAmount) * 1000) / 10 : 0,
      bookedDealAmount: bookedRevenue,
      totalWithoutGst: bookedRevenueExclGst,
      totalGst: Math.max(0, bookedRevenue - bookedRevenueExclGst),
      receivedWithoutGst: receivedRevenueExclGst,
      receivedGst: Math.max(0, receivedRevenue - receivedRevenueExclGst),
      totalOutsourceCost: 0,
      dailyCalls: 0,
      dailyTalkTimeMinutes: 0,
      monthlyCalls: 0,
      monthlyTalkTimeMinutes: 0,
      totalPaymentRecords: 0,
      totalRevenue: receivedRevenue,
      verifiedRevenue: receivedRevenue,
      unverifiedRevenue: 0,
      crmPendingCount: 0,
      totalQuotations: 0,
    };

  const crmScopeBadgeLabel = isIndividualTM
    ? `${activeTM?.name || "Member"} Attainment`
    : isTL
      ? `${activeTL?.name || "Team"} Attainment`
      : isHOD
        ? `${activeHOD?.name || "HOD"} Team Attainment`
        : isBranch
          ? `${activeBranch?.name || "Branch"} Sales Attainment`
          : "Organization Sales Attainment";

  return (
    <div className="space-y-6">
      {/* =========================================================================
          ROW 1: PRIMARY EXECUTIVE BENTO CARDS (Full-Width 3-Column Grid)
         ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* -------------------------------------------------------------
            CARD 1 — Executive Portrait Card (Spacious Full-Width Column)
           ------------------------------------------------------------- */}
        <div className="rounded-3xl overflow-hidden relative p-6 bg-gradient-to-b from-sky-100/35 via-white/60 to-white/50 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] flex flex-col justify-between min-h-[340px]">
          {/* Background ambient lighting */}
          <div className="pointer-events-none absolute -top-10 -right-10 w-44 h-44 bg-[#ACCAD5]/30 rounded-full blur-3xl" />
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-28 bg-gradient-to-t from-slate-900/5 to-transparent" />

          {/* Top Profile Avatar & Status Pill */}
          <div className="relative z-10">
            <div className="flex items-center justify-between">
              <div className="relative">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-slate-900 via-slate-800 to-slate-700 text-white flex items-center justify-center text-2xl font-black shadow-lg ring-4 ring-white/90">
                  {isBranch ? (
                    <Building2 className="w-8 h-8 text-[#E86C2C]" />
                  ) : (
                    profileName.charAt(0)
                  )}
                </div>
                {/* Live Online Beacon */}
                <span
                  className={cn(
                    "absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white flex items-center justify-center shadow-xs",
                    attendanceStatus === "ACTIVE"
                      ? "bg-emerald-500"
                      : attendanceStatus === "IDLE"
                        ? "bg-amber-500"
                        : "bg-slate-400"
                  )}
                />
              </div>

              {!isBranch && (
                <span className="text-[10px] font-extrabold uppercase px-3 py-1 rounded-full bg-white/90 backdrop-blur-md border border-slate-200 text-slate-700 shadow-xs flex items-center gap-1.5">
                  <span
                    className={cn(
                      "w-1.5 h-1.5 rounded-full",
                      isHOD ? "bg-purple-500" : isTL ? "bg-amber-500" : "bg-blue-500"
                    )}
                  />
                  <span>{isHOD ? "HOD" : isTL ? "Team Lead" : "Member"}</span>
                </span>
              )}
            </div>

            <div className="mt-5">
              <h3 className="text-xl font-black text-slate-900 tracking-tight leading-snug">
                {profileName}
              </h3>
              <p className="text-xs text-slate-500 font-medium mt-1">
                {profileSubtitle}
              </p>
            </div>
          </div>

          {/* Bottom Frosted Glass Pill Badge: Booked Revenue */}
          <div className="relative z-10 mt-6 pt-3 border-t border-slate-100/90 flex items-center justify-between">
            <div>
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                Booked Revenue
              </span>
              <div className="text-base font-black text-slate-900 tracking-tight">
                {formatINR(bookedRevenue)}
              </div>
            </div>

            {/* Translucent Frosted Glass Pill Badge */}
            <div className="px-4 py-2 rounded-2xl bg-white/80 backdrop-blur-xl border border-white/80 text-xs font-black text-slate-900 shadow-[0_4px_16px_rgba(0,0,0,0.06)] ring-1 ring-slate-900/5 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>{formatCompactINR(bookedRevenue)}</span>
            </div>
          </div>
        </div>

        {/* -------------------------------------------------------------
            CARD 2 — Collections / Period Cashflow Timeline
           ------------------------------------------------------------- */}
        <WeeklyRevenueCard
          timeline={activeBranch ? activeBranch.weeklyRevenueTimeline : data.weeklyRevenueTimeline}
          periodStartDate={data.filter.startDate}
          periodEndDate={data.filter.endDate}
          onDateRangeChange={
            onFilterChange
              ? (from, to) => onFilterChange({ range: "custom", from, to })
              : undefined
          }
          className="w-full"
        />

        {/* -------------------------------------------------------------
            CARD 3 — Target Tracker Radial Gauge (Full-Width Column)
           ------------------------------------------------------------- */}
        <TargetTrackerCard
          tracker={activeTargetTracker}
          periodLabel={data.filter.label}
          className="w-full"
        />
      </div>

      {/* =========================================================================
          ROW 1A: POTENTIAL REVENUE FROM SALES FUNNEL (Live IST Ticket Size + ₹0)
         ========================================================================= */}
      <FunnelPotentialRevenueCard
        selectedBranch={activeBranch?.name || "ALL"}
      />

      {/* =========================================================================
          ROW 1A-2: EXPECTED RECEIVABLE FROM QUOTATION (Live IST Net Payable)
         ========================================================================= */}
      <QuotationExpectedReceivableCard
        selectedBranch={activeBranch?.name || "ALL"}
      />

      {/* =========================================================================
          ROW 1B: CRM SALES & TARGETS TELEMETRY (Attainment, 50/50 Revenue, Calls, Payments)
         ========================================================================= */}
      <AdminCrmSalesTelemetrySection
        metrics={activeCrmSalesTelemetry}
        scopeBadgeLabel={crmScopeBadgeLabel}
        periodLabel={data.filter.label}
        targetMonth={data.activePeriodTargetMonth || new Date().getMonth() + 1}
        targetYear={data.activePeriodTargetYear || new Date().getFullYear()}
        bdmsList={data.salesBdmsList || []}
        onTargetAssigned={onRefresh}
      />

      {/* =========================================================================
          ROW 2: HIERARCHY ROLL-UP / SUBORDINATE TEAM ROSTER (Full-Width Horizontal Section)
         ========================================================================= */}
      <div className="rounded-3xl p-6 bg-white/75 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] flex flex-col justify-between select-none">
        {/* Top Section */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {isIndividualTM ? "Personal Checklist" : "Hierarchy Roll-Up"}
                </span>
                <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-orange-50 text-[#E86C2C] border border-orange-200/60">
                  {isIndividualTM
                    ? `${tmChecklist.filter((c) => c.isClosed).length}/${tmChecklist.length} Closed`
                    : `${roster.length} Staff Members`}
                </span>
              </div>
              <h4 className="text-base font-extrabold text-slate-900 mt-0.5">
                {isIndividualTM ? "Active Deals & Quotations" : "Subordinate Team Roster"}
              </h4>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {isIndividualTM
                  ? "Stage progression and quotation tracking for current period"
                  : "Interactive departmental hierarchy: Department Heads (HOD) → Branch Managers (BM) → Team Leaders (TL) → Team Members (TM)"}
              </p>
            </div>

            {/* If HOD or TL: Summary Badges */}
            {!isIndividualTM && (
              <div className="flex items-center gap-3 flex-wrap">
                <div className="px-4 py-2 rounded-2xl bg-white/90 border border-slate-200/70 text-center shadow-2xs min-w-[90px]">
                  <div className="text-[9px] text-slate-400 uppercase font-bold tracking-wider">Revenue</div>
                  <div className="text-xs font-black text-slate-900 mt-0.5">
                    {formatCompactINR(bookedRevenue)}
                  </div>
                </div>
                <div className="px-4 py-2 rounded-2xl bg-white/90 border border-slate-200/70 text-center shadow-2xs min-w-[90px]">
                  <div className="text-[9px] text-slate-400 uppercase font-bold tracking-wider">Attainment</div>
                  <div className="text-xs font-black text-[#E86C2C] mt-0.5">
                    {Math.round((bookedRevenue / Math.max(targetAmount, 1)) * 100)}%
                  </div>
                </div>
                <div className="px-4 py-2 rounded-2xl bg-white/90 border border-slate-200/70 text-center shadow-2xs min-w-[90px]">
                  <div className="text-[9px] text-slate-400 uppercase font-bold tracking-wider">Online Staff</div>
                  <div className="text-xs font-black text-emerald-600 mt-0.5">
                    {activeStaff}/{totalStaff}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* List / Checklist Container (Full width, no truncation, max-h-[500px]) */}
          <div className="mt-4 space-y-2.5 max-h-[500px] overflow-y-auto pr-1 scrollbar-none [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            {isIndividualTM ? (
              /* Checklist for TM */
              tmChecklist.length === 0 ? (
                <div className="text-center py-10 text-xs text-slate-400">
                  No active deals in this period.
                </div>
              ) : (
                tmChecklist.map((deal) => (
                  <div
                    key={deal.id}
                    className="p-3.5 rounded-2xl bg-white/85 hover:bg-white border border-slate-200/70 hover:border-orange-300 transition-colors flex items-center justify-between gap-3 shadow-2xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "w-5 h-5 rounded-full border flex items-center justify-center shrink-0",
                          deal.isClosed
                            ? "border-emerald-500 bg-emerald-50 text-emerald-600"
                            : "border-slate-300 text-transparent"
                        )}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900">
                          {deal.title}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {deal.companyName} • {deal.dealNumber}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xs font-black text-slate-900">
                        {formatCompactINR(deal.value)}
                      </div>
                      <span
                        className={cn(
                          "text-[8px] font-black uppercase px-2 py-0.5 rounded-md",
                          deal.isClosed
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-blue-50 text-blue-700 border border-blue-200"
                        )}
                      >
                        {deal.stage}
                      </span>
                    </div>
                  </div>
                ))
              )
            ) : (
              /* Progressive Tree: Department -> HOD -> TL -> TM (+ Direct / Unassigned) */
              (() => {
                const rawHODs =
                  selection.tier !== "all" && activeBranch
                    ? activeBranch.hods
                    : data.company.hods || data.branches.flatMap((b) => b.hods);

                const q = searchQuery.trim().toLowerCase();
                const matchesQuery = (fields: Array<string | undefined | null>) =>
                  !q || fields.some((f) => (f || "").toLowerCase().includes(q));

                const renderMemberRow = (tm: BentoTMData, keyPrefix: string) => {
                  const tmFormattedName = toTitleCase(tm.name);
                  const tmAttainment = tm.attainmentRate;
                  return (
                    <div key={`${keyPrefix}-${tm.id}`} className="relative">
                      {/* Curved L-connector from Spine to TM Row */}
                      <div className="absolute -left-6 sm:-left-10 top-4 w-5 sm:w-8 h-4 border-b-2 border-l-2 border-slate-300/80 rounded-bl-xl pointer-events-none" />

                      {/* TM Row (Soft Sky/Mint Frosted Tint with Sky/Emerald Left Accent Bar) */}
                      <div
                        onClick={() => openEmployeeDashboard(tm.id, tm.department)}
                        className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-r from-sky-50/80 via-white/90 to-emerald-50/45 border border-sky-200/70 border-l-[3px] border-l-sky-500 shadow-2xs hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 flex items-center justify-between gap-3 cursor-pointer group/tm"
                        title="Open Employee Full Dashboard (Read-Only)"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="w-6 h-6 rounded-full bg-white text-slate-700 shadow-2xs flex items-center justify-center group-hover/tm:bg-sky-500 group-hover/tm:text-white transition-all shrink-0 border border-slate-200/80">
                            <Eye className="w-3 h-3" />
                          </div>

                          <RosterAvatar
                            name={tmFormattedName}
                            id={tm.id}
                            avatarUrl={tm.avatarUrl}
                            attendanceStatus={tm.attendanceStatus}
                            size="sm"
                          />

                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 group-hover/tm:text-sky-700 transition-colors">
                              <span>{tmFormattedName}</span>
                              <span className="text-[8px] px-1.5 py-0.2 rounded-full bg-sky-100 text-sky-800 font-extrabold uppercase border border-sky-300 shrink-0">
                                TM
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {tm.designation} • {tm.branch}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 min-w-[85px] sm:min-w-[95px]">
                          <div className="text-xs font-black text-slate-900 leading-tight">
                            {formatCompactINR(tm.bookedRevenue)}
                          </div>
                          <div className="text-[9px] font-bold text-emerald-600 mt-0.5">
                            {tm.dealsClosedCount} Won • {tmAttainment}%
                          </div>
                          {/* Inline Attainment Micro-Bar */}
                          <div className="w-16 sm:w-20 h-1 bg-slate-100 rounded-full overflow-hidden mt-1 ml-auto shadow-inner">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all duration-700",
                                tmAttainment >= 100
                                  ? "bg-emerald-500"
                                  : tmAttainment >= 50
                                    ? "bg-emerald-400"
                                    : tmAttainment >= 20
                                      ? "bg-amber-500"
                                      : tmAttainment > 0
                                        ? "bg-[#E86C2C]"
                                        : "bg-slate-200"
                              )}
                              style={{
                                width: `${Math.min(100, Math.max(tmAttainment > 0 ? 8 : 0, tmAttainment))}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                };

                // Filter HODs, BMs, TLs, and TMs by top searchQuery and remember which branches auto-expand
                const filterTlList = (tls: BentoTLData[], parentMatched: boolean) =>
                  tls
                    .map((tl) => {
                      const tlMatchesSelf = matchesQuery([
                        tl.name,
                        tl.designation,
                        tl.department,
                        tl.branch,
                        tl.systemRole,
                      ]);
                      const matchedMembers =
                        !q || parentMatched || tlMatchesSelf
                          ? tl.teamMembers
                          : tl.teamMembers.filter((tm) =>
                              matchesQuery([
                                tm.name,
                                tm.designation,
                                tm.department,
                                tm.branch,
                                tm.systemRole,
                              ])
                            );

                      if (!q || parentMatched || tlMatchesSelf || matchedMembers.length > 0) {
                        return {
                          tl,
                          members: matchedMembers,
                          hasMemberMatch: Boolean(q) && matchedMembers.length > 0 && !tlMatchesSelf,
                        };
                      }
                      return null;
                    })
                    .filter((x): x is NonNullable<typeof x> => x !== null);

                const filteredEntries = rawHODs
                  .map((hod) => {
                    const hodMatchesSelf = matchesQuery([
                      hod.name,
                      hod.designation,
                      hod.department,
                      hod.branch,
                      hod.systemRole,
                    ]);

                    const filteredBms = (hod.branchManagers || [])
                      .map((bm) => {
                        const bmMatchesSelf = matchesQuery([
                          bm.name,
                          bm.designation,
                          bm.department,
                          bm.branch,
                          bm.systemRole,
                        ]);
                        const bmTls = filterTlList(bm.teamLeaders || [], hodMatchesSelf || bmMatchesSelf);
                        const bmDirects =
                          !q || hodMatchesSelf || bmMatchesSelf
                            ? bm.directMembers || []
                            : (bm.directMembers || []).filter((m) =>
                                matchesQuery([m.name, m.designation, m.department, m.branch, m.systemRole])
                              );
                        const hasBmChildMatch = bmTls.length > 0 || bmDirects.length > 0;
                        if (!q || hodMatchesSelf || bmMatchesSelf || hasBmChildMatch) {
                          return {
                            bm,
                            filteredTls: bmTls,
                            filteredDirect: bmDirects,
                            hasChildMatch: Boolean(q) && hasBmChildMatch && !bmMatchesSelf,
                          };
                        }
                        return null;
                      })
                      .filter((x): x is NonNullable<typeof x> => x !== null);

                    const filteredTls = filterTlList(hod.teamLeaders, hodMatchesSelf);

                    const rawDirect = hod.directMembers || [];
                    const filteredDirect =
                      !q || hodMatchesSelf
                        ? rawDirect
                        : rawDirect.filter((m) =>
                            matchesQuery([m.name, m.designation, m.department, m.branch, m.systemRole])
                          );

                    const rawUnassigned = hod.unassignedMembers || [];
                    const filteredUnassigned =
                      !q || hodMatchesSelf
                        ? rawUnassigned
                        : rawUnassigned.filter((m) =>
                            matchesQuery([m.name, m.designation, m.department, m.branch, m.systemRole])
                          );

                    const hasChildMatch =
                      Boolean(q) &&
                      (filteredBms.length > 0 ||
                        filteredTls.length > 0 ||
                        filteredDirect.length > 0 ||
                        filteredUnassigned.length > 0);

                    if (!q || hodMatchesSelf || hasChildMatch) {
                      return {
                        hod,
                        filteredBms,
                        filteredTls,
                        filteredDirect,
                        filteredUnassigned,
                        autoExpandHod: Boolean(q) && hasChildMatch,
                      };
                    }
                    return null;
                  })
                  .filter((x): x is NonNullable<typeof x> => x !== null);

                if (filteredEntries.length === 0) {
                  return (
                    <div className="text-center py-10 text-xs text-slate-400">
                      {q
                        ? `No employees or teams match "${searchQuery}".`
                        : "No active departments registered for this branch."}
                    </div>
                  );
                }

                // Group filtered HODs cleanly by Department
                const deptGroups: Array<{
                  department: string;
                  items: typeof filteredEntries;
                  totalStaff: number;
                  onlineStaff: number;
                }> = [];
                const deptGroupMap = new Map<string, (typeof deptGroups)[number]>();

                for (const entry of filteredEntries) {
                  const deptName = entry.hod.department || "General";
                  let grp = deptGroupMap.get(deptName);
                  if (!grp) {
                    grp = {
                      department: deptName,
                      items: [],
                      totalStaff: 0,
                      onlineStaff: 0,
                    };
                    deptGroupMap.set(deptName, grp);
                    deptGroups.push(grp);
                  }
                  grp.items.push(entry);
                  grp.totalStaff += entry.hod.teamTotalStaffCount;
                  grp.onlineStaff += entry.hod.teamActiveStaffCount;
                }

                return deptGroups.map((deptGrp) => (
                  <div key={deptGrp.department} className="space-y-3">
                    {/* Department Banner Pill */}
                    <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-900/[0.04] border border-slate-200/70">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-[#E86C2C]" />
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
                          {deptGrp.department} Department
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-slate-500">
                        {deptGrp.onlineStaff} / {deptGrp.totalStaff} Online
                      </span>
                    </div>

                    {deptGrp.items.map(({ hod, filteredBms, filteredTls, filteredDirect, filteredUnassigned, autoExpandHod }) => {
                      const isHODExpanded = autoExpandHod || expandedNodes.has(hod.id);
                      const hodFormattedName = toTitleCase(hod.name);
                      const hodAttainment = hod.teamAttainmentRate;
                      const totalSubordinates =
                        hod.subordinateCount ??
                        Math.max(
                          0,
                          hod.teamTotalStaffCount - (hod.isSyntheticDeptNode ? 0 : 1)
                        );
                      const unassignedGroupId = `unassigned-${hod.id}`;
                      const isUnassignedExpanded =
                        (Boolean(q) && filteredUnassigned.length > 0) ||
                        expandedNodes.has(unassignedGroupId);

                      const renderTlBlock = (tl: BentoTLData, members: BentoTMData[], hasMemberMatch: boolean) => {
                        const isTLExpanded = hasMemberMatch || expandedNodes.has(tl.id);
                        const tlFormattedName = toTitleCase(tl.name);
                        const tlAttainment = tl.teamAttainmentRate;

                        return (
                          <div key={tl.id} className="relative space-y-2">
                            <div className="absolute -left-6 sm:-left-10 top-5 w-5 sm:w-8 h-4 border-b-2 border-l-2 border-slate-300/80 rounded-bl-xl pointer-events-none" />

                            <div className="p-3 rounded-2xl bg-gradient-to-r from-amber-50/80 via-white/90 to-orange-50/45 border border-amber-200/70 border-l-[3px] border-l-[#E86C2C] shadow-2xs hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 group/tl">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEmployeeDashboard(tl.id, tl.department);
                                  }}
                                  title="Open TL Full Dashboard (Read-Only)"
                                  className="w-7 h-7 rounded-full bg-white text-slate-700 shadow-2xs flex items-center justify-center hover:bg-[#E86C2C] hover:text-white transition-all shrink-0 cursor-pointer border border-slate-200/80"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>

                                <div
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEmployeeDashboard(tl.id, tl.department);
                                  }}
                                  className="cursor-pointer shrink-0"
                                  title="Open TL Full Dashboard (Read-Only)"
                                >
                                  <RosterAvatar
                                    name={tlFormattedName}
                                    id={tl.id}
                                    avatarUrl={tl.avatarUrl}
                                    attendanceStatus={tl.attendanceStatus}
                                    size="sm"
                                  />
                                </div>

                                <div
                                  onClick={() => onSelectSubordinate(tlToRosterMember(tl))}
                                  className="min-w-0 cursor-pointer group/title flex-1"
                                  title="Drill into Bento Grid"
                                >
                                  <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5 group-hover/title:text-[#E86C2C] transition-colors">
                                    <span>{tlFormattedName}</span>
                                    <span className="text-[7px] px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-900 font-extrabold uppercase border border-amber-300 shrink-0">
                                      TL
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-500 font-medium">
                                    {tl.designation} • {tl.branch}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-3 text-right shrink-0">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedTeam(tlToTeamRollUp(tl));
                                  }}
                                  title="View Team Members Roll-Up"
                                  className="px-3 py-1 rounded-full bg-orange-50 hover:bg-[#E86C2C] text-[10px] font-bold text-orange-800 hover:text-white border border-orange-200/70 flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                                >
                                  <Users className="w-3 h-3 text-[#E86C2C]" />
                                  <span>Team ({tl.teamMembers.length})</span>
                                </button>

                                <div className="min-w-[88px] sm:min-w-[95px]">
                                  <div className="text-xs font-black text-slate-900 leading-tight">
                                    {formatCompactINR(tl.teamBookedRevenue)}
                                  </div>
                                  <div className="text-[9px] font-semibold text-slate-500 mt-0.5">
                                    {tlAttainment}% Target
                                  </div>
                                  <div className="w-18 sm:w-20 h-1 bg-slate-100 rounded-full overflow-hidden mt-1 ml-auto shadow-inner">
                                    <div
                                      className={cn(
                                        "h-full rounded-full transition-all duration-700",
                                        tlAttainment >= 100
                                          ? "bg-emerald-500"
                                          : tlAttainment >= 50
                                            ? "bg-emerald-400"
                                            : tlAttainment >= 20
                                              ? "bg-amber-500"
                                              : tlAttainment > 0
                                                ? "bg-[#E86C2C]"
                                                : "bg-slate-200"
                                      )}
                                      style={{
                                        width: `${Math.min(100, Math.max(tlAttainment > 0 ? 8 : 0, tlAttainment))}%`,
                                      }}
                                    />
                                  </div>
                                </div>

                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleNode(tl.id);
                                  }}
                                  title={isTLExpanded ? "Collapse Team Members" : "Expand Team Members"}
                                  className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                                >
                                  <ChevronDown
                                    className={cn(
                                      "w-3.5 h-3.5 transition-transform duration-200",
                                      isTLExpanded && "rotate-180 text-slate-900"
                                    )}
                                  />
                                </button>
                              </div>
                            </div>

                            {isTLExpanded && (
                              <div className="relative pl-6 sm:pl-10 ml-4 sm:ml-5 space-y-2 py-2">
                                <div className="absolute left-0 top-0 bottom-4 w-0.5 bg-gradient-to-b from-amber-400/80 via-amber-300/50 to-transparent" />
                                {members.length === 0 ? (
                                  <div className="text-[11px] text-slate-400 italic py-1 pl-2">
                                    No direct reporting Team Members.
                                  </div>
                                ) : (
                                  members.map((tm) => renderMemberRow(tm, `tl-${tl.id}`))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      };

                      return (
                        <div key={hod.id} className="space-y-2.5">
                          {/* HOD Row (Soft Lavender/Indigo Frosted Tint with Violet Left Accent Bar) */}
                          <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-violet-50/85 via-white/90 to-indigo-50/50 border border-violet-200/70 border-l-[3px] border-l-violet-600 shadow-2xs hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 group/hod">
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              {/* Circular White Action Button (Full Employee Dashboard Oversight Trigger) */}
                              {!hod.isSyntheticDeptNode && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEmployeeDashboard(hod.id, hod.department);
                                  }}
                                  title="Open Employee Full Dashboard (Read-Only)"
                                  className="w-8 h-8 rounded-full bg-white text-slate-700 shadow-2xs flex items-center justify-center hover:bg-violet-600 hover:text-white transition-all shrink-0 cursor-pointer group-hover/hod:scale-105 border border-slate-200/80"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                              )}

                              {/* Monogram Gradient Avatar / Real Photo with Glowing Live Attendance Ring */}
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!hod.isSyntheticDeptNode) {
                                    openEmployeeDashboard(hod.id, hod.department);
                                  } else {
                                    toggleNode(hod.id);
                                  }
                                }}
                                className="cursor-pointer shrink-0"
                                title={
                                  hod.isSyntheticDeptNode
                                    ? "Expand Department Staff"
                                    : "Open Employee Full Dashboard (Read-Only)"
                                }
                              >
                                <RosterAvatar
                                  name={hodFormattedName}
                                  id={hod.id}
                                  avatarUrl={hod.avatarUrl}
                                  attendanceStatus={hod.attendanceStatus}
                                  size="md"
                                />
                              </div>

                              {/* Name & Role (Title Case, Full Text, Zero Truncation) */}
                              <div
                                onClick={() => {
                                  if (!hod.isSyntheticDeptNode) {
                                    onSelectSubordinate(hodToRosterMember(hod));
                                  } else {
                                    toggleNode(hod.id);
                                  }
                                }}
                                className="min-w-0 cursor-pointer group/title flex-1"
                                title={hod.isSyntheticDeptNode ? "Expand Department Team" : "Drill into Bento Grid"}
                              >
                                <div className="text-sm font-bold text-slate-900 flex items-center gap-2 flex-wrap group-hover/title:text-violet-700 transition-colors">
                                  <span className="font-extrabold">{hodFormattedName}</span>
                                  <span className="text-[8px] px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 border border-violet-300 font-extrabold uppercase shrink-0">
                                    {hod.isSyntheticDeptNode
                                      ? "DEPT LEAD"
                                      : hod.systemRole === "HR_ADMIN"
                                        ? "HR ADMIN"
                                        : "HOD"}
                                  </span>
                                  <span className="text-[8px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-bold uppercase shrink-0">
                                    {hod.department}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-500 font-medium mt-0.5 flex items-center gap-1.5 flex-wrap">
                                  <span>{hod.designation}</span>
                                  <span className="text-slate-300">•</span>
                                  <span className="text-slate-600 font-semibold">{hod.branch}</span>
                                </div>
                              </div>
                            </div>

                            {/* Right Controls: Team Button + Revenue + Inline Attainment Micro-Bar + Expand Chevron */}
                            <div className="flex items-center gap-3 sm:gap-4 shrink-0 sm:self-center">
                              {/* Team Roll-Up Trigger */}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedTeam(hodToTeamRollUp(hod));
                                }}
                                title="View Team Roll-Up Telemetry"
                                className="px-3.5 py-1.5 rounded-full bg-orange-50/90 hover:bg-[#E86C2C] text-xs font-bold text-orange-800 hover:text-white border border-orange-200/80 flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                              >
                                <Users className="w-3.5 h-3.5 text-[#E86C2C] group-hover:text-white" />
                                <span>Team ({totalSubordinates})</span>
                              </button>

                              {/* Revenue & Attainment with Slim 4px Inline Micro-Bar */}
                              <div className="text-right min-w-[96px] sm:min-w-[105px]">
                                <div className="text-sm font-black text-slate-900 leading-tight">
                                  {formatCompactINR(hod.teamBookedRevenue)}
                                </div>
                                <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                                  {hodAttainment}% Target
                                </div>
                                {/* Inline Attainment Micro-Bar */}
                                <div className="w-20 sm:w-24 h-1 bg-slate-100 rounded-full overflow-hidden mt-1 ml-auto shadow-inner">
                                  <div
                                    className={cn(
                                      "h-full rounded-full transition-all duration-700",
                                      hodAttainment >= 100
                                        ? "bg-emerald-500"
                                        : hodAttainment >= 50
                                          ? "bg-emerald-400"
                                          : hodAttainment >= 20
                                            ? "bg-amber-500"
                                            : hodAttainment > 0
                                              ? "bg-[#E86C2C]"
                                              : "bg-slate-200"
                                    )}
                                    style={{
                                      width: `${Math.min(100, Math.max(hodAttainment > 0 ? 8 : 0, hodAttainment))}%`,
                                    }}
                                  />
                                </div>
                              </div>

                              {/* Expand / Collapse Chevron */}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleNode(hod.id);
                                }}
                                title={isHODExpanded ? "Collapse Team Leads" : "Expand Team Leads"}
                                className="w-7 h-7 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                              >
                                <ChevronDown
                                  className={cn(
                                    "w-4 h-4 transition-transform duration-200",
                                    isHODExpanded && "rotate-180 text-slate-900"
                                  )}
                                />
                              </button>
                            </div>
                          </div>

                          {/* When HOD is expanded: render Branch Managers, TLs, direct reports & collapsible Unassigned group */}
                          {isHODExpanded && (
                            <div className="relative pl-6 sm:pl-10 ml-4 sm:ml-5 space-y-3 pt-2 pb-1">
                              {/* Continuous Tree Spine */}
                              <div className="absolute left-0 top-0 bottom-4 w-0.5 bg-gradient-to-b from-violet-400/80 via-violet-300/50 to-transparent" />

                              {filteredBms.length === 0 &&
                              filteredTls.length === 0 &&
                              filteredDirect.length === 0 &&
                              filteredUnassigned.length === 0 ? (
                                <div className="text-xs text-slate-400 italic py-2 pl-2">
                                  No direct reporting staff under this HOD.
                                </div>
                              ) : (
                                <>
                                  {filteredBms.map(({ bm, filteredTls: bmTls, filteredDirect: bmDirects, hasChildMatch }) => {
                                    const isBMExpanded = hasChildMatch || expandedNodes.has(bm.id);
                                    const bmFormattedName = toTitleCase(bm.name);
                                    const bmAttainment = bm.teamAttainmentRate;
                                    return (
                                      <div key={bm.id} className="relative space-y-2">
                                        <div className="absolute -left-6 sm:-left-10 top-5 w-5 sm:w-8 h-4 border-b-2 border-l-2 border-teal-300/80 rounded-bl-xl pointer-events-none" />

                                        <div className="p-3 rounded-2xl bg-gradient-to-r from-teal-50/85 via-white/90 to-emerald-50/45 border border-teal-200/80 border-l-[3px] border-l-teal-600 shadow-2xs hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                openEmployeeDashboard(bm.id, bm.department);
                                              }}
                                              title="Open Branch Manager Full Dashboard (Read-Only)"
                                              className="w-7 h-7 rounded-full bg-white text-slate-700 shadow-2xs flex items-center justify-center hover:bg-teal-600 hover:text-white transition-all shrink-0 cursor-pointer border border-slate-200/80"
                                            >
                                              <Eye className="w-3.5 h-3.5" />
                                            </button>

                                            <div
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                openEmployeeDashboard(bm.id, bm.department);
                                              }}
                                              className="cursor-pointer shrink-0"
                                            >
                                              <RosterAvatar
                                                name={bmFormattedName}
                                                id={bm.id}
                                                avatarUrl={bm.avatarUrl}
                                                attendanceStatus={bm.attendanceStatus}
                                                size="sm"
                                              />
                                            </div>

                                            <div
                                              onClick={() => toggleNode(bm.id)}
                                              className="min-w-0 cursor-pointer flex-1"
                                            >
                                              <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                                <span>{bmFormattedName}</span>
                                                <span className="text-[7px] px-1.5 py-0.2 rounded-full bg-teal-100 text-teal-900 font-extrabold uppercase border border-teal-300 shrink-0">
                                                  BM
                                                </span>
                                              </div>
                                              <div className="text-xs text-slate-500 font-medium">
                                                {bm.designation} • {bm.branch}
                                              </div>
                                            </div>
                                          </div>

                                          <div className="flex items-center gap-3 text-right shrink-0">
                                            <span className="px-3 py-1 rounded-full bg-teal-50 text-[10px] font-bold text-teal-800 border border-teal-200/70 flex items-center gap-1.5">
                                              <Users className="w-3 h-3 text-teal-600" />
                                              <span>{bm.teamLeaders.length} TLs</span>
                                            </span>
                                            <div className="min-w-[88px] sm:min-w-[95px]">
                                              <div className="text-xs font-black text-slate-900 leading-tight">
                                                {formatCompactINR(bm.teamBookedRevenue)}
                                              </div>
                                              <div className="text-[9px] font-semibold text-slate-500 mt-0.5">
                                                {bmAttainment}% Target
                                              </div>
                                            </div>
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                toggleNode(bm.id);
                                              }}
                                              className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                                            >
                                              <ChevronDown
                                                className={cn(
                                                  "w-3.5 h-3.5 transition-transform duration-200",
                                                  isBMExpanded && "rotate-180 text-slate-900"
                                                )}
                                              />
                                            </button>
                                          </div>
                                        </div>

                                        {isBMExpanded && (
                                          <div className="relative pl-6 sm:pl-10 ml-4 sm:ml-5 space-y-2.5 py-2">
                                            <div className="absolute left-0 top-0 bottom-4 w-0.5 bg-gradient-to-b from-teal-400/80 via-teal-300/50 to-transparent" />
                                            {bmTls.map(({ tl, members, hasMemberMatch }) =>
                                              renderTlBlock(tl, members, hasMemberMatch)
                                            )}
                                            {bmDirects.map((tm) => renderMemberRow(tm, `bm-direct-${bm.id}`))}
                                            {bmTls.length === 0 && bmDirects.length === 0 && (
                                              <div className="text-[11px] text-slate-400 italic py-1 pl-2">
                                                No Team Leaders or staff currently assigned under this Branch Manager.
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}

                                  {filteredTls.map(({ tl, members, hasMemberMatch }) =>
                                    renderTlBlock(tl, members, hasMemberMatch)
                                  )}

                                  {/* Direct Reports under HOD (no intermediate TL) */}
                                  {filteredDirect.map((tm) => renderMemberRow(tm, `hod-direct-${hod.id}`))}

                                  {/* Collapsible Direct / Unassigned Team Members sub-group inside HOD */}
                                  {filteredUnassigned.length > 0 && (
                                    <div className="relative space-y-2 pt-1">
                                      <div className="absolute -left-6 sm:-left-10 top-4 w-5 sm:w-8 h-4 border-b-2 border-l-2 border-slate-300/80 rounded-bl-xl pointer-events-none" />
                                      <button
                                        onClick={() => toggleNode(unassignedGroupId)}
                                        className="w-full p-2.5 sm:p-3 rounded-xl bg-slate-100/80 hover:bg-slate-100 border border-slate-200/80 flex items-center justify-between text-xs font-bold text-slate-700 transition-colors cursor-pointer"
                                      >
                                        <span className="flex items-center gap-2">
                                          <Users className="w-3.5 h-3.5 text-slate-500" />
                                          Direct / Unassigned Team Members ({filteredUnassigned.length})
                                        </span>
                                        <ChevronDown
                                          className={cn(
                                            "w-4 h-4 text-slate-500 transition-transform duration-200",
                                            isUnassignedExpanded && "rotate-180 text-slate-800"
                                          )}
                                        />
                                      </button>

                                      {isUnassignedExpanded && (
                                        <div className="relative pl-6 sm:pl-10 ml-4 sm:ml-5 space-y-2 py-1">
                                          <div className="absolute left-0 top-0 bottom-4 w-0.5 bg-slate-300/60" />
                                          {filteredUnassigned.map((tm) =>
                                            renderMemberRow(tm, `hod-unassigned-${hod.id}`)
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ));
              })()
            )}
          </div>
        </div>

        {/* Bottom Footnote on Full-Width Light Frosted Card */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
          <span>Select avatar or eye to inspect full employee dashboard • Click Team for roll-up</span>

        </div>
      </div>

      {/* =========================================================================
          ROW 3: 3D SALES & OPERATIONS FUNNEL
         ========================================================================= */}
      <div className="w-full">
        <SalesFunnel3DCard stages={data.funnel3D} />
      </div>

      {/* =========================================================================
          BRANCH-SELECTED / TEAM PERFORMANCE SECTION (Below Bento Grid)
          1. Zero-Revenue Sales Team Report (Today | Weekly | Monthly)
          2. BDM-Wise Performance Table
          3. Top Revenue Services
         ========================================================================= */}
      {data.teamPerformance && (
        <TeamPerformanceSection
          performance={data.teamPerformance}
          branchName={activeBranch ? activeBranch.name : "All Branches"}
        />
      )}

      {/* =========================================================================
          TEAM ROLL-UP MODAL
         ========================================================================= */}
      <TeamRollUpModal
        isOpen={!!selectedTeam}
        onClose={() => setSelectedTeam(null)}
        team={selectedTeam}
        onSelectMember={(memberId) => {
          for (const branch of data.branches) {
            for (const hod of branch.hods) {
              if (hod.id === memberId) {
                setSelectedTeam(null);
                openEmployeeDashboard(hod.id, hod.department);
                return;
              }
              for (const tl of hod.teamLeaders) {
                if (tl.id === memberId) {
                  setSelectedTeam(null);
                  openEmployeeDashboard(tl.id, tl.department);
                  return;
                }
                for (const tm of tl.teamMembers) {
                  if (tm.id === memberId) {
                    setSelectedTeam(null);
                    openEmployeeDashboard(tm.id, tm.department);
                    return;
                  }
                }
              }
              for (const m of [...(hod.directMembers || []), ...(hod.unassignedMembers || [])]) {
                if (m.id === memberId) {
                  setSelectedTeam(null);
                  openEmployeeDashboard(m.id, m.department);
                  return;
                }
              }
            }
          }
        }}
      />
    </div>
  );
}
