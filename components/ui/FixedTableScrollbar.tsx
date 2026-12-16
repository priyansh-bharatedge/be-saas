"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface FixedTableScrollbarProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  tableRef?: React.RefObject<HTMLTableElement | null>;
}

interface BoundsState {
  left: number;
  width: number;
  visible: boolean;
}

export function FixedTableScrollbar({
  scrollContainerRef,
  tableRef,
}: FixedTableScrollbarProps) {
  const fixedBarRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef<"container" | "fixed" | null>(null);
  const rafRef = useRef<number | null>(null);

  const [mounted, setMounted] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [spacerWidth, setSpacerWidth] = useState(0);
  const [bounds, setBounds] = useState<BoundsState>({
    left: 0,
    width: 0,
    visible: false,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  const measure = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const tableEl =
      tableRef?.current ??
      (container.querySelector("table") as HTMLTableElement | null);
    const tableWidth = tableEl ? tableEl.scrollWidth : container.scrollWidth;
    const containerWidth = container.clientWidth;
    const maxScroll = Math.max(0, tableWidth - containerWidth);
    const overflow = tableWidth > containerWidth + 1;

    setHasOverflow(overflow);

    const rect = container.getBoundingClientRect();
    const inView =
      overflow &&
      rect.width > 0 &&
      rect.bottom > 48 &&
      rect.top < window.innerHeight - 8;

    setBounds((prev) => {
      if (
        prev.visible === inView &&
        Math.abs(prev.left - rect.left) < 0.5 &&
        Math.abs(prev.width - rect.width) < 0.5
      ) {
        return prev;
      }
      return { left: rect.left, width: rect.width, visible: inView };
    });

    if (overflow) {
      const barClient = fixedBarRef.current?.clientWidth || containerWidth;
      setSpacerWidth(barClient + maxScroll);
    }
  }, [scrollContainerRef, tableRef]);

  useEffect(() => {
    if (!mounted) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const scheduleMeasure = () => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        measure();
      });
    };

    measure();

    const tableEl =
      tableRef?.current ??
      (container.querySelector("table") as HTMLTableElement | null);

    const resizeObserver = new ResizeObserver(scheduleMeasure);
    resizeObserver.observe(container);
    if (tableEl) resizeObserver.observe(tableEl);
    if (fixedBarRef.current) resizeObserver.observe(fixedBarRef.current);
    resizeObserver.observe(document.body);

    const mutationObserver = new MutationObserver(scheduleMeasure);
    mutationObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    const handleContainerScroll = () => {
      if (syncingRef.current === "fixed") return;
      const fixedEl = fixedBarRef.current;
      if (!fixedEl) return;
      syncingRef.current = "container";
      fixedEl.scrollLeft = container.scrollLeft;
      requestAnimationFrame(() => {
        if (syncingRef.current === "container") {
          syncingRef.current = null;
        }
      });
    };

    container.addEventListener("scroll", handleContainerScroll, { passive: true });
    window.addEventListener("scroll", scheduleMeasure, true);
    window.addEventListener("resize", scheduleMeasure);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      container.removeEventListener("scroll", handleContainerScroll);
      window.removeEventListener("scroll", scheduleMeasure, true);
      window.removeEventListener("resize", scheduleMeasure);
    };
  }, [mounted, measure, scrollContainerRef, tableRef, hasOverflow, bounds.visible]);

  useEffect(() => {
    if (bounds.visible && scrollContainerRef.current && fixedBarRef.current) {
      fixedBarRef.current.scrollLeft = scrollContainerRef.current.scrollLeft;
    }
  }, [bounds.visible, scrollContainerRef]);

  const handleFixedScroll = useCallback(() => {
    if (syncingRef.current === "container") return;
    const container = scrollContainerRef.current;
    const fixedEl = fixedBarRef.current;
    if (!container || !fixedEl) return;

    syncingRef.current = "fixed";
    container.scrollLeft = fixedEl.scrollLeft;
    requestAnimationFrame(() => {
      if (syncingRef.current === "fixed") {
        syncingRef.current = null;
      }
    });
  }, [scrollContainerRef]);

  if (!mounted || !hasOverflow || !bounds.visible) {
    return null;
  }

  return createPortal(
    <div
      style={{
        position: "fixed",
        bottom: 0,
        left: bounds.left,
        width: bounds.width,
        zIndex: 45,
      }}
      className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-t border-slate-200 dark:border-slate-800 py-1 px-2 pr-48 sm:pr-56 shadow-sm"
    >
      <div
        ref={fixedBarRef}
        onScroll={handleFixedScroll}
        className="w-full overflow-x-auto overflow-y-hidden h-3.5 be-table-scroll"
        aria-label="Horizontal table scrollbar"
      >
        <div style={{ width: spacerWidth, height: 1 }} />
      </div>
    </div>,
    document.body
  );
}
