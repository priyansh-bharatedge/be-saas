"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface StickyHorizontalTableProps {
  children: React.ReactNode;
  className?: string;
  scrollContainerClassName?: string;
}

interface BarRect {
  left: number;
  width: number;
  visible: boolean;
}

export function StickyHorizontalTable({
  children,
  className = "",
  scrollContainerClassName = "",
}: StickyHorizontalTableProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef<"content" | "sticky" | null>(null);
  const rafRef = useRef<number | null>(null);

  const [hasOverflow, setHasOverflow] = useState(false);
  const [dummyWidth, setDummyWidth] = useState(0);
  const [barRect, setBarRect] = useState<BarRect>({
    left: 0,
    width: 0,
    visible: false,
  });

  const measure = useCallback(() => {
    const wrapperEl = wrapperRef.current;
    const contentEl = contentRef.current;
    if (!wrapperEl || !contentEl) return;

    const maxScroll = Math.max(0, contentEl.scrollWidth - contentEl.clientWidth);
    const overflow = maxScroll > 1;
    setHasOverflow(overflow);

    const rect = wrapperEl.getBoundingClientRect();
    const inViewport =
      overflow &&
      rect.width > 0 &&
      rect.bottom > 48 &&
      rect.top < window.innerHeight - 16;

    setBarRect((prev) => {
      if (
        prev.visible === inViewport &&
        Math.abs(prev.left - rect.left) < 0.5 &&
        Math.abs(prev.width - rect.width) < 0.5
      ) {
        return prev;
      }
      return { left: rect.left, width: rect.width, visible: inViewport };
    });

    if (overflow) {
      const stickyClient =
        stickyBarRef.current?.clientWidth || contentEl.clientWidth;
      setDummyWidth(stickyClient + maxScroll);
    }
  }, []);

  useEffect(() => {
    const wrapperEl = wrapperRef.current;
    const contentEl = contentRef.current;
    if (!wrapperEl || !contentEl) return;

    const scheduleMeasure = () => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        measure();
      });
    };

    measure();

    const resizeObserver = new ResizeObserver(scheduleMeasure);
    resizeObserver.observe(wrapperEl);
    resizeObserver.observe(contentEl);
    if (contentEl.firstElementChild) {
      resizeObserver.observe(contentEl.firstElementChild);
    }
    if (stickyBarRef.current) {
      resizeObserver.observe(stickyBarRef.current);
    }

    const mutationObserver = new MutationObserver(scheduleMeasure);
    mutationObserver.observe(contentEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    // Capture scroll events from any scrolling ancestor (e.g., <main>)
    window.addEventListener("scroll", scheduleMeasure, true);
    window.addEventListener("resize", scheduleMeasure);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("scroll", scheduleMeasure, true);
      window.removeEventListener("resize", scheduleMeasure);
    };
  }, [measure, hasOverflow, barRect.visible]);

  // Keep sticky bar's scrollLeft synced when it mounts/becomes visible
  useEffect(() => {
    if (barRect.visible && contentRef.current && stickyBarRef.current) {
      stickyBarRef.current.scrollLeft = contentRef.current.scrollLeft;
    }
  }, [barRect.visible]);

  const handleContentScroll = useCallback(() => {
    if (syncingRef.current === "sticky") return;
    const contentEl = contentRef.current;
    const stickyEl = stickyBarRef.current;
    if (!contentEl || !stickyEl) return;

    syncingRef.current = "content";
    stickyEl.scrollLeft = contentEl.scrollLeft;
    requestAnimationFrame(() => {
      if (syncingRef.current === "content") {
        syncingRef.current = null;
      }
    });
  }, []);

  const handleStickyScroll = useCallback(() => {
    if (syncingRef.current === "content") return;
    const contentEl = contentRef.current;
    const stickyEl = stickyBarRef.current;
    if (!contentEl || !stickyEl) return;

    syncingRef.current = "sticky";
    contentEl.scrollLeft = stickyEl.scrollLeft;
    requestAnimationFrame(() => {
      if (syncingRef.current === "sticky") {
        syncingRef.current = null;
      }
    });
  }, []);

  return (
    <div ref={wrapperRef} className={`relative w-full min-w-0 ${className}`}>
      <div
        ref={contentRef}
        onScroll={handleContentScroll}
        className={`w-full overflow-x-auto ${
          hasOverflow ? "be-hide-native-hscroll" : ""
        } ${scrollContainerClassName}`}
      >
        {children}
      </div>

      {hasOverflow && barRect.visible && (
        <div
          style={{
            left: `${barRect.left}px`,
            width: `${barRect.width}px`,
          }}
          className="fixed bottom-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-700/80 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] py-1.5 px-3 sm:pr-64"
        >
          <div
            ref={stickyBarRef}
            onScroll={handleStickyScroll}
            className="w-full overflow-x-auto overflow-y-hidden be-sticky-hscroll"
            aria-label="Horizontal table scrollbar"
          >
            <div style={{ width: `${dummyWidth}px`, height: "1px" }} />
          </div>
        </div>
      )}
    </div>
  );
}
