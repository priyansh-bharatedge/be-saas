"use client";

import { useState } from "react";
import { Filter, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { BentoFunnelStage } from "@/lib/actions/super-admin-bento";

interface SalesFunnel3DCardProps {
  stages: BentoFunnelStage[];
  className?: string;
}

// 7 Stacked Trapezoid Tiers with Clean Horizontal Gaps
// BharatEdge Brand Frosted-Glass Palette: Burnt Orange (#E86C2C) -> Amber -> Slate -> Emerald Green (#10B981)
const TRAPEZOID_TIERS = [
  {
    idx: 0,
    yT: 23,
    yB: 79,
    midY: 51,
    xLT: 85.0,
    xRT: 575.0,
    xLB: 102.4,
    xRB: 557.6,
    // Leads Flow: Soft BharatEdge burnt-orange glass
    stops: ["rgba(232, 108, 44, 0.28)", "rgba(254, 215, 170, 0.55)", "rgba(232, 108, 44, 0.28)"],
    hoverStops: ["rgba(232, 108, 44, 0.40)", "rgba(254, 215, 170, 0.70)", "rgba(232, 108, 44, 0.40)"],
    stroke: "rgba(251, 146, 60, 0.85)", // border-orange-300/85
    glowColor: "#E86C2C",
  },
  {
    idx: 1,
    yT: 86,
    yB: 142,
    midY: 114,
    xLT: 104.6,
    xRT: 555.4,
    xLB: 122.0,
    xRB: 538.0,
    // Master Prospects: Warm tangerine-amber glass
    stops: ["rgba(251, 146, 60, 0.30)", "rgba(254, 243, 199, 0.65)", "rgba(251, 146, 60, 0.30)"],
    hoverStops: ["rgba(251, 146, 60, 0.42)", "rgba(254, 243, 199, 0.78)", "rgba(251, 146, 60, 0.42)"],
    stroke: "rgba(252, 211, 77, 0.80)", // border-amber-300/80
    glowColor: "#F59E0B",
  },
  {
    idx: 2,
    yT: 149,
    yB: 205,
    midY: 177,
    xLT: 124.2,
    xRT: 535.8,
    xLB: 141.6,
    xRB: 518.4,
    // Quotation Issued: Soft champagne-gold glass
    stops: ["rgba(253, 230, 138, 0.40)", "rgba(254, 252, 232, 0.80)", "rgba(253, 230, 138, 0.40)"],
    hoverStops: ["rgba(253, 230, 138, 0.52)", "rgba(254, 252, 232, 0.90)", "rgba(253, 230, 138, 0.52)"],
    stroke: "rgba(251, 191, 36, 0.75)", // border-amber-200/75
    glowColor: "#FBBF24",
  },
  {
    idx: 3,
    yT: 212,
    yB: 268,
    midY: 240,
    xLT: 143.8,
    xRT: 516.2,
    xLB: 161.2,
    xRB: 498.8,
    // Payment Collected: Crisp alabaster-slate glass
    stops: ["rgba(226, 232, 240, 0.45)", "rgba(255, 255, 255, 0.90)", "rgba(226, 232, 240, 0.45)"],
    hoverStops: ["rgba(226, 232, 240, 0.60)", "rgba(255, 255, 255, 0.98)", "rgba(226, 232, 240, 0.60)"],
    stroke: "rgba(203, 213, 225, 0.80)", // border-slate-300/80
    glowColor: "#94A3B8",
  },
  {
    idx: 4,
    yT: 275,
    yB: 331,
    midY: 303,
    xLT: 163.4,
    xRT: 496.6,
    xLB: 180.8,
    xRB: 479.2,
    // Booked Deals: Soft warm-teal/mint glass
    stops: ["rgba(204, 251, 241, 0.45)", "rgba(236, 253, 245, 0.75)", "rgba(204, 251, 241, 0.45)"],
    hoverStops: ["rgba(204, 251, 241, 0.60)", "rgba(236, 253, 245, 0.88)", "rgba(204, 251, 241, 0.60)"],
    stroke: "rgba(153, 246, 228, 0.75)", // border-teal-200/75
    glowColor: "#14B8A6",
  },
  {
    idx: 5,
    yT: 338,
    yB: 394,
    midY: 366,
    xLT: 183.0,
    xRT: 477.0,
    xLB: 200.4,
    xRB: 459.6,
    // Operation Executed: Light sage-emerald glass
    stops: ["rgba(209, 250, 229, 0.55)", "rgba(236, 253, 245, 0.85)", "rgba(209, 250, 229, 0.55)"],
    hoverStops: ["rgba(209, 250, 229, 0.70)", "rgba(236, 253, 245, 0.95)", "rgba(209, 250, 229, 0.70)"],
    stroke: "rgba(167, 243, 208, 0.80)", // border-emerald-200/80
    glowColor: "#10B981",
  },
  {
    idx: 6,
    yT: 401,
    yB: 457,
    midY: 429,
    xLT: 202.6,
    xRT: 457.4,
    xLB: 220.0,
    xRB: 440.0,
    // Quality Audit Passed: Luminous emerald-mint glass
    stops: ["rgba(167, 243, 208, 0.60)", "rgba(204, 251, 241, 0.85)", "rgba(167, 243, 208, 0.60)"],
    hoverStops: ["rgba(167, 243, 208, 0.75)", "rgba(204, 251, 241, 0.95)", "rgba(167, 243, 208, 0.75)"],
    stroke: "rgba(110, 231, 183, 0.85)", // border-emerald-300/85
    glowColor: "#059669",
  },
];

export function SalesFunnel3DCard({ stages, className }: SalesFunnel3DCardProps) {
  const [hoveredStage, setHoveredStage] = useState<string | null>(null);
  const cx = 330;

  // Conversion rates relative to the top of the funnel (Leads Flow)
  const topStageCount = stages[0]?.count > 0 ? stages[0].count : 1;

  return (
    <div
      className={cn(
        "rounded-3xl p-5 md:p-6 bg-white/60 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_8px_28px_rgba(15,23,42,0.05)] flex flex-col justify-between min-h-[560px] relative select-none",
        className
      )}
    >
      {/* Soft Ambient Brand Glow in Center (Burnt Orange to Emerald Gradient Wash) */}
      <div className="absolute inset-0 bg-radial from-orange-50/25 via-emerald-50/15 to-transparent pointer-events-none rounded-3xl" />

      {/* Header */}
      <div className="relative z-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-orange-50 text-[#E86C2C] flex items-center justify-center border border-orange-200/60 shadow-2xs">
              <Filter className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                Sales & Operations Funnel
              </h3>
              <p className="text-[10px] text-slate-400 font-medium">
                7 sequential enterprise conversion tiers (End-to-End Pipeline)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
              Live Flow
            </span>
          </div>
        </div>
      </div>

      {/* Stacked Trapezoid Funnel SVG with Right-Aligned Conversion Column */}
      <div className="relative py-3 flex flex-col items-center justify-center my-auto w-full z-10">
        <svg
          viewBox="0 0 820 480"
          className="w-full max-w-[820px] h-auto drop-shadow-xs overflow-visible"
        >
          <defs>
            {/* 7 Translucent Frosted Glass Gradients */}
            {TRAPEZOID_TIERS.map((geom) => (
              <linearGradient
                key={geom.idx}
                id={`frosted-glass-${geom.idx}`}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor={geom.stops[0]} />
                <stop offset="50%" stopColor={geom.stops[1]} />
                <stop offset="100%" stopColor={geom.stops[2]} />
              </linearGradient>
            ))}

            {/* Hover Gradients (Slightly Richer Vibrancy) */}
            {TRAPEZOID_TIERS.map((geom) => (
              <linearGradient
                key={`hover-${geom.idx}`}
                id={`frosted-glass-hover-${geom.idx}`}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor={geom.hoverStops[0]} />
                <stop offset="50%" stopColor={geom.hoverStops[1]} />
                <stop offset="100%" stopColor={geom.hoverStops[2]} />
              </linearGradient>
            ))}

            {/* Ambient Acrylic Shadow Filter */}
            <filter id="frosted-ambient-shadow" x="-5%" y="-10%" width="110%" height="125%">
              <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="#0F172A" floodOpacity="0.04" />
            </filter>

            {/* Hover Glow Filter */}
            <filter id="trapezoid-hover-glow" x="-8%" y="-15%" width="116%" height="135%">
              <feDropShadow dx="0" dy="4" stdDeviation="8" floodColor="#E86C2C" floodOpacity="0.18" />
            </filter>
          </defs>

          {/* 7 Stacked Translucent Frosted-Glass Trapezoid Tiers */}
          {TRAPEZOID_TIERS.map((geom, idx) => {
            const stage = stages[idx] || {
              stageId: `STAGE_${idx}`,
              label: `STAGE ${idx + 1}`,
              count: 0,
            };
            const isHovered = hoveredStage === stage.stageId;

            // Live conversion percentage relative to Stage 0 (Leads Flow)
            const conversionPct =
              idx === 0
                ? 100
                : topStageCount > 0
                ? Math.round((stage.count / topStageCount) * 100)
                : 0;

            const polygonPoints = `${geom.xLT},${geom.yT} ${geom.xRT},${geom.yT} ${geom.xRB},${geom.yB} ${geom.xLB},${geom.yB}`;

            return (
              <g
                key={stage.stageId}
                onMouseEnter={() => setHoveredStage(stage.stageId)}
                onMouseLeave={() => setHoveredStage(null)}
                className="transition-all duration-300 cursor-pointer group"
                style={{
                  transformOrigin: `${cx}px ${geom.midY}px`,
                  transform: isHovered ? "scale(1.018)" : "scale(1)",
                  filter: isHovered ? "url(#trapezoid-hover-glow)" : "url(#frosted-ambient-shadow)",
                }}
              >
                {/* 1. Translucent Frosted Glass Trapezoid Body */}
                <polygon
                  points={polygonPoints}
                  fill={`url(#${isHovered ? `frosted-glass-hover-${geom.idx}` : `frosted-glass-${geom.idx}`})`}
                  stroke={geom.stroke}
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                  className="transition-all duration-300"
                />

                {/* 2. Top-Edge Luminous Inner Glass Highlight (Polished Acrylic Edge) */}
                <line
                  x1={geom.xLT + 3}
                  y1={geom.yT + 1.25}
                  x2={geom.xRT - 3}
                  y2={geom.yT + 1.25}
                  stroke="rgba(255, 255, 255, 0.95)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  className="pointer-events-none"
                />

                {/* 3. Centered High-Contrast Stage Count (Deep Charcoal #18181B) */}
                <text
                  x={cx}
                  y={geom.midY - 6}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="font-black text-[18px] fill-[#18181B] pointer-events-none select-none tabular-nums"
                  style={{
                    fontWeight: 900,
                    fontFamily:
                      "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                  }}
                >
                  {stage.count.toLocaleString("en-IN")}
                </text>

                {/* 4. Centered High-Contrast Stage Title (Slate-700 #334155) */}
                <text
                  x={cx}
                  y={geom.midY + 13}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="font-bold text-[11px] fill-[#334155] uppercase tracking-wider pointer-events-none select-none"
                  style={{
                    fontWeight: 700,
                    fontFamily:
                      "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                  }}
                >
                  {stage.label}
                </text>

                {/* 5. Subtle Dashed Connecting Guide Line to Right Column */}
                <line
                  x1={geom.xRB + 12}
                  y1={geom.midY}
                  x2={600}
                  y2={geom.midY}
                  stroke="#CBD5E1"
                  strokeWidth="1.25"
                  strokeDasharray="3 3"
                  opacity={isHovered ? 0.9 : 0.55}
                  className="transition-opacity duration-300 pointer-events-none"
                />

                {/* 6. Right-Aligned Conversion Percentage & Exact Count Column */}
                <g>
                  {/* Percentage in Bold Tabular Numerals (Deep Charcoal #18181B) */}
                  <text
                    x={615}
                    y={geom.midY - 5}
                    textAnchor="start"
                    dominantBaseline="central"
                    className="font-black text-[19px] fill-[#18181B] tabular-nums pointer-events-none select-none"
                    style={{
                      fontWeight: 900,
                      fontFamily:
                        "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                    }}
                  >
                    {conversionPct}%
                  </text>

                  {/* Exact Count / Record Unit in Muted Slate */}
                  <text
                    x={615}
                    y={geom.midY + 14}
                    textAnchor="start"
                    dominantBaseline="central"
                    className="font-bold text-[11px] fill-slate-400 uppercase tracking-wider tabular-nums pointer-events-none select-none"
                    style={{
                      fontWeight: 700,
                      fontFamily:
                        "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                    }}
                  >
                    {stage.count.toLocaleString("en-IN")} {stage.count === 1 ? "Record" : "Records"}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>

        {/* Floating Tooltip Callout on Hover */}
        {hoveredStage &&
          (() => {
            const hIdx = stages.findIndex((s) => s.stageId === hoveredStage);
            const hStage = stages[hIdx];
            const hGeom = TRAPEZOID_TIERS[hIdx];
            if (!hStage || !hGeom) return null;
            const topPct = (hGeom.midY / 480) * 100;
            const hConversion =
              hIdx === 0
                ? 100
                : topStageCount > 0
                ? Math.round((hStage.count / topStageCount) * 100)
                : 0;

            return (
              <div
                className="absolute right-4 sm:right-6 bg-slate-900/95 backdrop-blur-md text-white text-[11px] font-bold px-3.5 py-2 rounded-xl shadow-xl whitespace-nowrap z-40 pointer-events-none border border-slate-700 transition-all"
                style={{
                  top: `${topPct}%`,
                  transform: "translateY(-50%)",
                }}
              >
                <div className="text-slate-300 font-medium">{hStage.label}</div>
                <div className="text-orange-400 font-black text-xs">
                  {hStage.count} Live Records ({hConversion}% of Leads)
                </div>
              </div>
            );
          })()}
      </div>

      {/* Footer Info Pill */}
      <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400 relative z-10">
        <span className="flex items-center gap-1.5 font-medium">
          <Layers className="w-3.5 h-3.5 text-[#E86C2C]" />
          <span>Stage 1 to 7 Pipeline Telemetry</span>
        </span>
        <span className="font-mono text-slate-500 font-bold">100% Live DB Stream</span>
      </div>
    </div>
  );
}
