"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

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
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef<"content" | "sticky" | null>(null);

  const [hasOverflow, setHasOverflow] = useState(false);
  const [dummyWidth, setDummyWidth] = useState(0);

  const measure = useCallback(() => {
    const contentEl = contentRef.current;
    if (!contentEl) return;

    const maxScroll = Math.max(0, contentEl.scrollWidth - contentEl.clientWidth);
    const overflow = maxScroll > 1;
    setHasOverflow(overflow);

    if (overflow) {
      const stickyClient = stickyBarRef.current?.clientWidth || contentEl.clientWidth;
      setDummyWidth(stickyClient + maxScroll);
    }
  }, []);

  useEffect(() => {
    const contentEl = contentRef.current;
    if (!contentEl) return;

    measure();

    const resizeObserver = new ResizeObserver(() => {
      measure();
    });
    resizeObserver.observe(contentEl);
    if (contentEl.firstElementChild) {
      resizeObserver.observe(contentEl.firstElementChild);
    }
    if (stickyBarRef.current) {
      resizeObserver.observe(stickyBarRef.current);
    }

    const mutationObserver = new MutationObserver(() => {
      measure();
    });
    mutationObserver.observe(contentEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    window.addEventListener("resize", measure);
    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, hasOverflow]);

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
    <div className={`relative w-full min-w-0 ${className}`}>
      <div
        ref={contentRef}
        onScroll={handleContentScroll}
        className={`w-full overflow-x-auto ${
          hasOverflow ? "be-hide-native-hscroll" : ""
        } ${scrollContainerClassName}`}
      >
        {children}
      </div>

      {hasOverflow && (
        <div className="sticky bottom-0 z-20 w-full bg-white/90 dark:bg-[#0E131F]/90 backdrop-blur-md border-t border-slate-200/70 dark:border-slate-800/80 py-1.5 px-2 sm:pr-64">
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
