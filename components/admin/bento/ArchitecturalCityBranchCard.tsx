"use client";

import { useMemo } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { BentoBranchData } from "@/lib/actions/super-admin-bento";
import { formatCompactINR } from "./bento-utils";

interface ArchitecturalCityBranchCardProps {
  branch: BentoBranchData;
  isSelected: boolean;
  onSelect: () => void;
}

// Minimalist wing-flexing bird SVG with strokeWidth="2"
function MinimalistBird({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size * 0.55}
      viewBox="0 0 16 8"
      className="overflow-visible"
      fill="none"
    >
      <path
        d="M 1 6 Q 5 1 8 5 Q 11 1 15 6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="animate-wing-flap"
      />
    </svg>
  );
}

// Delicate flock of 5 animated soaring birds floating diagonally upward toward top-right sky
function SoaringBirdsFlock({ cityCode }: { cityCode: string }) {
  const tintClass =
    cityCode === "JAI"
      ? "text-[#9A3412] opacity-75 group-hover:opacity-95 transition-opacity" // Jaipur dark terracotta
      : cityCode === "AMD"
      ? "text-[#78350F] opacity-75 group-hover:opacity-95 transition-opacity" // Ahmedabad dark heritage amber
      : "text-[#0F766E] opacity-75 group-hover:opacity-95 transition-opacity"; // Chennai dark coastal teal

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden z-[1]">
      {/* Bird 1: Lead bird, 22px */}
      <div
        className={cn("absolute animate-soar-up-1 drop-shadow-[0_2px_3px_rgba(0,0,0,0.15)]", tintClass)}
        style={{ left: "46%", bottom: "50%" }}
      >
        <MinimalistBird size={22} />
      </div>

      {/* Bird 2: Higher companion, 18px */}
      <div
        className={cn("absolute animate-soar-up-2 drop-shadow-[0_2px_3px_rgba(0,0,0,0.15)]", tintClass)}
        style={{ left: "62%", bottom: "58%" }}
      >
        <MinimalistBird size={18} />
      </div>

      {/* Bird 3: Trail bird, 24px */}
      <div
        className={cn("absolute animate-soar-up-3 drop-shadow-[0_2px_3px_rgba(0,0,0,0.15)]", tintClass)}
        style={{ left: "36%", bottom: "42%" }}
      >
        <MinimalistBird size={24} />
      </div>

      {/* Bird 4: Far distant bird, 19px */}
      <div
        className={cn("absolute animate-soar-up-4 drop-shadow-[0_2px_3px_rgba(0,0,0,0.15)]", tintClass)}
        style={{ left: "74%", bottom: "64%" }}
      >
        <MinimalistBird size={19} />
      </div>

      {/* Bird 5: Wingman bird, 21px */}
      <div
        className={cn("absolute animate-soar-up-5 drop-shadow-[0_2px_3px_rgba(0,0,0,0.15)]", tintClass)}
        style={{ left: "54%", bottom: "36%" }}
      >
        <MinimalistBird size={21} />
      </div>
    </div>
  );
}

export function ArchitecturalCityBranchCard({
  branch,
  isSelected,
  onSelect,
}: ArchitecturalCityBranchCardProps) {
  const cityKey = branch.id.toLowerCase();

  // City configuration: architectural skyline artwork & metadata
  const cityMeta = useMemo(() => {
    if (cityKey.includes("jaipur") || branch.code === "JAI") {
      return {
        name: "Jaipur",
        code: "JAI",
        landmark: "Hawa Mahal & Pink City Palace Skyline",
        skylineUrl: "/landmarks/jaipur-skyline-v2.png?v=3",
      };
    }
    if (cityKey.includes("ahmedabad") || branch.code === "AMD") {
      return {
        name: "Ahmedabad",
        code: "AMD",
        landmark: "Sabarmati Heritage Architectural Skyline",
        skylineUrl: "/landmarks/ahmedabad-skyline-v2.png?v=3",
      };
    }
    // Default Chennai
    return {
      name: "Chennai",
      code: "CHE",
      landmark: "Ripon Building & Chennai Central Skyline",
      skylineUrl: "/landmarks/chennai-skyline-v2.png?v=3",
    };
  }, [cityKey, branch.code]);

  return (
    <div
      onClick={onSelect}
      className={cn(
        "group relative p-4 sm:p-5 rounded-2xl transition-all duration-300 cursor-pointer select-none overflow-hidden flex flex-col justify-between min-h-[175px]",
        "perspective-1000 hover:-translate-y-1",
        "bg-white/85 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)]",
        isSelected
          ? "border-[#E86C2C] ring-2 ring-[#E86C2C]/25 shadow-[0_16px_36px_-10px_rgba(232,108,44,0.22),inset_0_1px_1px_rgba(255,255,255,0.95)]"
          : "hover:border-[#E86C2C]/40 hover:shadow-[0_16px_36px_-10px_rgba(232,108,44,0.18)]"
      )}
    >
      {/* -------------------------------------------------------------------
          1. CITY ARCHITECTURAL SKYLINE LINE-ART & SOARING ANIMATED BIRDS
         ------------------------------------------------------------------- */}
      <div className="pointer-events-none absolute inset-0 w-full h-full overflow-hidden z-[1] rounded-2xl">
        {/* Architectural Skyline Line-Art with baseline removed */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={cityMeta.skylineUrl}
          alt={cityMeta.landmark}
          className={cn(
            "absolute bottom-0 inset-x-0 w-full h-[100px] sm:h-[115px] object-cover object-bottom transition-all duration-500 ease-out contrast-125",
            "group-hover:scale-[1.03] transition-transform",
            isSelected
              ? "opacity-75"
              : "opacity-55 group-hover:opacity-75"
          )}
        />

        {/* Delicate flock of animated soaring birds ascending toward top-right sky */}
        <SoaringBirdsFlock cityCode={cityMeta.code} />
      </div>

      {/* -------------------------------------------------------------------
          2. TOP ROW: Minimal City Title + Tag & Live Online Pill (z-10)
         ------------------------------------------------------------------- */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="relative flex items-center gap-2">
          {/* Subtle soft radial white glow behind title tag */}
          <div className="absolute -left-2 -top-1 w-32 h-8 bg-white/75 rounded-full blur-sm -z-10 pointer-events-none" />
          <h3 className="text-sm font-bold text-slate-900 tracking-tight">
            {branch.name}
          </h3>
          <span className="text-[10px] font-bold text-slate-700 bg-white/95 border border-slate-200/80 px-1.5 py-0.5 rounded-md uppercase tracking-wider backdrop-blur-sm shadow-xs">
            {cityMeta.code}
          </span>
          {isSelected && (
            <span className="text-[9px] font-black uppercase text-[#E86C2C] bg-[#E86C2C]/10 border border-[#E86C2C]/20 px-1.5 py-0.5 rounded-md flex items-center gap-1 backdrop-blur-sm shadow-xs">
              <Check className="w-2.5 h-2.5" />
              <span>Active</span>
            </span>
          )}
        </div>

        {/* Live Online & In Meeting Badges */}
        <div
          className="flex flex-wrap items-center justify-end gap-1.5"
          title={`Active: ${branch.onlineActiveCount ?? branch.activeStaffCount} • In Meeting: ${branch.inMeetingCount ?? 0} • Break: ${branch.onBreakCount ?? 0} • Idle: ${branch.idleCount ?? 0}`}
        >
          {(branch.inMeetingCount ?? 0) > 0 && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50/95 backdrop-blur-md border border-emerald-300/90 text-[10px] font-bold text-emerald-800 shadow-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
              <span>{branch.inMeetingCount} In Meeting</span>
            </div>
          )}
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/90 backdrop-blur-md border border-emerald-200/80 text-[10px] font-bold text-emerald-700 shadow-xs">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>{branch.activeStaffCount} online</span>
          </div>
        </div>
      </div>

      {/* -------------------------------------------------------------------
          3. MIDDLE METRIC: Clean Tabular Booked Revenue & Staff Count (z-10)
             Soft radial white glow behind metric cluster for 100% crisp readability
         ------------------------------------------------------------------- */}
      <div className="relative z-10 my-3">
        {/* Subtle soft radial white glow behind left metric cluster */}
        <div className="absolute -left-3 -top-2 w-48 h-16 bg-white/85 rounded-full blur-md -z-10 pointer-events-none" />
        <div className="text-2xl font-black text-slate-900 tracking-tight drop-shadow-xs">
          {formatCompactINR(branch.bookedRevenue)}
        </div>
        <div className="text-xs text-slate-700 font-semibold mt-0.5">
          {branch.hods.length} HOD • {branch.totalStaffCount} Staff
        </div>
      </div>
    </div>
  );
}
