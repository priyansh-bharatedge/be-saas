"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronRight,
  Search,
  Users,
  Briefcase,
  CheckCircle2,
  Clock,
  Sparkles,
  TrendingUp,
  MapPin,
  X,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getEmployeeOversightDashboardHref } from "@/lib/auth/view-as-route";
import {
  SuperAdminBentoData,
  BentoBranchData,
  BentoHODData,
  BentoTLData,
  BentoTMData,
} from "@/lib/actions/super-admin-bento";
import { formatCompactINR } from "./bento-utils";
import { ArchitecturalCityBranchCard } from "./ArchitecturalCityBranchCard";

export type BentoHierarchySelection =
  | { tier: "all" }
  | { tier: "branch"; branchId: string }
  | { tier: "hod"; branchId: string; hodId: string }
  | { tier: "tl"; branchId: string; hodId: string; tlId: string }
  | { tier: "tm"; branchId: string; hodId: string; tlId: string; tmId: string };

interface TierHierarchyDrillDownProps {
  data: SuperAdminBentoData;
  selection: BentoHierarchySelection;
  onSelect: (selection: BentoHierarchySelection) => void;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  workforceSnapshot?: {
    totalWorkforce: number;
    currentlyActive: number;
    inMeeting: number;
    onBreak: number;
    idle: number;
    clockedOut: number;
  };
}

export function TierHierarchyDrillDown({
  data,
  selection,
  onSelect,
  searchQuery: controlledSearchQuery,
  onSearchChange,
  workforceSnapshot,
}: TierHierarchyDrillDownProps) {
  const router = useRouter();
  const [internalSearchQuery, setInternalSearchQuery] = useState("");
  const searchQuery =
    controlledSearchQuery !== undefined ? controlledSearchQuery : internalSearchQuery;
  const setSearchQuery = (q: string) => {
    setInternalSearchQuery(q);
    onSearchChange?.(q);
  };
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Close hierarchy dropdown cleanly on click outside or Escape key
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsSearchFocused(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Active Branch
  const activeBranch = useMemo(() => {
    if (selection.tier === "all") return null;
    return data.branches.find((b) => b.id === selection.branchId) || null;
  }, [selection, data.branches]);

  // Active HOD
  const activeHOD = useMemo(() => {
    if (selection.tier === "all" || selection.tier === "branch") return null;
    if (!activeBranch) return null;
    return activeBranch.hods.find((h) => h.id === selection.hodId) || null;
  }, [selection, activeBranch]);

  // Active TL
  const activeTL = useMemo(() => {
    if (selection.tier !== "tl" && selection.tier !== "tm") return null;
    if (!activeHOD) return null;
    return activeHOD.teamLeaders.find((t) => t.id === selection.tlId) || null;
  }, [selection, activeHOD]);

  // Active TM
  const activeTM = useMemo(() => {
    if (selection.tier !== "tm") return null;
    if (activeTL) {
      const found = activeTL.teamMembers.find((m) => m.id === selection.tmId);
      if (found) return found;
    }
    if (activeHOD) {
      const pool = [
        ...(activeHOD.directMembers || []),
        ...(activeHOD.unassignedMembers || []),
      ];
      return pool.find((m) => m.id === selection.tmId) || null;
    }
    return null;
  }, [selection, activeTL, activeHOD]);

  // Filtered search list
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
    return data.allEmployeesLookup
      .filter(
        (e) =>
          e.name.toLowerCase().includes(q) ||
          e.designation.toLowerCase().includes(q) ||
          (e.department || "").toLowerCase().includes(q) ||
          e.branch.toLowerCase().includes(q) ||
          e.systemRole.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [searchQuery, data.allEmployeesLookup]);

  const handleSelectSearchResult = (item: (typeof data.allEmployeesLookup)[0]) => {
    setIsSearchFocused(false);
    setSearchQuery("");
    router.push(getEmployeeOversightDashboardHref(item.id, item.department));
  };

  return (
    <div className="relative z-30 space-y-4">
      {/* Top Header: Breadcrumbs & Quick Search */}
      <div className="relative z-50 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white/60 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] rounded-2xl p-3">
        {/* Breadcrumb Bar */}
        <div className="flex items-center flex-wrap gap-1.5 text-xs">
          <button
            onClick={() => onSelect({ tier: "all" })}
            className={cn(
              "px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5",
              selection.tier === "all"
                ? "bg-[#18181B] text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
          >
            <Building2 className="w-3.5 h-3.5 text-[#E86C2C]" />
            <span>All Branches</span>
          </button>

          {activeBranch && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              <button
                onClick={() =>
                  onSelect({
                    tier: "branch",
                    branchId: activeBranch.id,
                  })
                }
                className={cn(
                  "px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5",
                  selection.tier === "branch"
                    ? "bg-[#18181B] text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <MapPin className="w-3.5 h-3.5 text-[#E86C2C]" />
                <span>{activeBranch.name} Hub</span>
              </button>
            </>
          )}

          {activeHOD && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              <button
                onClick={() =>
                  onSelect({
                    tier: "hod",
                    branchId: activeBranch!.id,
                    hodId: activeHOD.id,
                  })
                }
                className={cn(
                  "px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5",
                  selection.tier === "hod"
                    ? "bg-[#18181B] text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span className="text-slate-400 font-medium">HOD:</span>
                <span>{activeHOD.name}</span>
              </button>
            </>
          )}

          {activeTL && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              <button
                onClick={() =>
                  onSelect({
                    tier: "tl",
                    branchId: activeBranch!.id,
                    hodId: activeHOD!.id,
                    tlId: activeTL.id,
                  })
                }
                className={cn(
                  "px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5",
                  selection.tier === "tl"
                    ? "bg-[#18181B] text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                )}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                <span className="text-slate-400 font-medium">TL:</span>
                <span>{activeTL.name}</span>
              </button>
            </>
          )}

          {activeTM && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              <div className="px-3 py-1.5 rounded-xl font-bold bg-[#E86C2C] text-white shadow-xs flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-white" />
                <span className="opacity-80 font-medium">TM:</span>
                <span>{activeTM.name}</span>
              </div>
            </>
          )}
        </div>

        {/* Right side: Live Telemetry Status & Quick Search */}
        <div className="flex items-center gap-2.5 w-full md:w-auto">
          <div ref={searchContainerRef} className="relative z-50 w-full md:w-72">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setHighlightedIndex(0);
                  setIsSearchFocused(true);
                }}
                onFocus={() => setIsSearchFocused(true)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" && searchResults.length > 0) {
                    e.preventDefault();
                    setIsSearchFocused(true);
                    setHighlightedIndex((prev) => (prev + 1) % searchResults.length);
                  } else if (e.key === "ArrowUp" && searchResults.length > 0) {
                    e.preventDefault();
                    setIsSearchFocused(true);
                    setHighlightedIndex(
                      (prev) => (prev - 1 + searchResults.length) % searchResults.length
                    );
                  } else if (e.key === "Enter" && searchResults.length > 0) {
                    e.preventDefault();
                    const selected = searchResults[highlightedIndex] || searchResults[0];
                    if (selected) handleSelectSearchResult(selected);
                  } else if (e.key === "Escape") {
                    setIsSearchFocused(false);
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                placeholder="Search employee by name or role..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white/60 backdrop-blur-md border border-slate-200/80 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-[#E86C2C]/30 focus:border-[#E86C2C] placeholder:text-slate-400 font-medium transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setHighlightedIndex(0);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Search Dropdown */}
            {isSearchFocused && searchResults.length > 0 && (
              <div className="absolute top-full right-0 mt-2 w-96 max-w-[calc(100vw-2rem)] bg-white/95 backdrop-blur-xl border border-slate-200/90 rounded-xl shadow-2xl p-2 z-[9999] max-h-80 overflow-y-auto space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 py-1">
                  Hierarchy Matches ({searchResults.length})
                </div>
                {searchResults.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelectSearchResult(item)}
                    className={cn(
                      "w-full p-2 rounded-xl text-left hover:bg-slate-50 flex items-center justify-between gap-2 group transition-colors cursor-pointer",
                      idx === highlightedIndex && "bg-slate-50"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0">
                        {item.name.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {item.name}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {item.designation} • {item.branch}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={cn(
                          "text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md shrink-0",
                          item.tier === "HOD" && "bg-purple-100 text-purple-700",
                          item.tier === "BM" && "bg-indigo-100 text-indigo-700",
                          item.tier === "TL" && "bg-amber-100 text-amber-700",
                          item.tier === "TM" && "bg-blue-100 text-blue-700"
                        )}
                      >
                        {item.tier}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#C66318] opacity-80 group-hover:opacity-100 whitespace-nowrap">
                        Open Dashboard
                        <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Level 1 — Branches (Always Visible: Jaipur, Ahmedabad, Chennai) */}
      <div className="relative z-10">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              Level 1 — Operational Branches
            </span>
            <span className="text-[10px] bg-slate-100/90 text-slate-600 px-1.5 py-0.5 rounded-full font-bold">
              Always Active
            </span>
            {workforceSnapshot && (
              <div className="flex flex-wrap items-center gap-1.5 ml-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[10px] font-bold tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Active ({workforceSnapshot.currentlyActive})
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100/90 text-emerald-900 border border-emerald-300 text-[10px] font-bold tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                  In Meeting ({workforceSnapshot.inMeeting})
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FDEFE6] text-[#C66318] border border-[#F0944D]/40 text-[10px] font-bold tabular-nums">
                  Idle ({workforceSnapshot.idle})
                </span>
                {workforceSnapshot.onBreak > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold tabular-nums">
                    Break ({workforceSnapshot.onBreak})
                  </span>
                )}
              </div>
            )}
          </div>
          <span className="text-[10px] text-slate-400 font-medium">
            Click branch to filter hierarchy tree below
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {data.branches.map((b) => {
            const isSelected =
              selection.tier !== "all" && selection.branchId === b.id;

            return (
              <ArchitecturalCityBranchCard
                key={b.id}
                branch={b}
                isSelected={isSelected}
                onSelect={() =>
                  onSelect({
                    tier: "branch",
                    branchId: b.id,
                  })
                }
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
