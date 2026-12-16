"use client";

import React, { useCallback, useEffect, useRef } from "react";
import { FixedTableScrollbar } from "./FixedTableScrollbar";

interface StickyHorizontalTableProps {
  children: React.ReactNode;
  className?: string;
  scrollContainerClassName?: string;
}

export function StickyHorizontalTable({
  children,
  className = "",
  scrollContainerClassName = "",
}: StickyHorizontalTableProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);

  useEffect(() => {
    tableRef.current =
      (contentRef.current?.querySelector("table") as HTMLTableElement | null) ??
      null;
  }, [children]);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const contentEl = contentRef.current;
    if (!contentEl) return;
    if (e.shiftKey && Math.abs(e.deltaY) > 0 && Math.abs(e.deltaX) === 0) {
      contentEl.scrollLeft += e.deltaY;
    }
  }, []);

  const hasCustomOverflowY = scrollContainerClassName.includes("overflow-y-");

  return (
    <div className={`relative w-full min-w-0 max-w-full ${className}`}>
      <div
        ref={contentRef}
        onWheel={handleWheel}
        className={`w-full max-w-full overflow-x-auto ${hasCustomOverflowY ? "" : "overflow-y-visible"} [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${scrollContainerClassName}`}
      >
        {children}
      </div>
      <FixedTableScrollbar
        scrollContainerRef={contentRef}
        tableRef={tableRef}
      />
    </div>
  );
}
