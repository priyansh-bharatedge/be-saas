"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

export interface ChatToastItem {
  id: string;
  messageId: string;
  conversationId: string;
  title: string;
  subtitle?: string;
  body: string;
  avatarUrl?: string | null;
  initials: string;
  istTime: string;
  isGroup: boolean;
}

interface ChatToastStackProps {
  toasts: ChatToastItem[];
  onDismiss: (id: string) => void;
  onSelect: (toast: ChatToastItem) => void;
}

const AUTO_DISMISS_MS = 6000;

function ChatToastCard({
  item,
  onDismiss,
  onSelect,
}: {
  item: ChatToastItem;
  onDismiss: (id: string) => void;
  onSelect: (toast: ChatToastItem) => void;
}) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => {
      onDismiss(item.id);
    }, AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [item.id, paused, onDismiss]);

  return (
    <div
      role="button"
      tabIndex={0}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onClick={() => onSelect(item)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(item);
        }
      }}
      className="pointer-events-auto group relative overflow-hidden rounded-2xl border border-[#ACCAD5]/60 dark:border-slate-700/80 bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl shadow-[0_14px_40px_rgba(15,23,42,0.16)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.55)] p-3 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:border-[#F0944D]/70 animate-in slide-in-from-right-5 fade-in"
    >
      <div className="flex items-start gap-2.5">
        {/* Avatar */}
        <div className="relative shrink-0 mt-0.5">
          {item.avatarUrl ? (
            <img
              src={item.avatarUrl}
              alt={item.title}
              className="w-9 h-9 rounded-full object-cover border border-white dark:border-slate-700 shadow-2xs"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white font-bold text-xs flex items-center justify-center shadow-2xs">
              {item.initials}
            </div>
          )}
          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0E131F]" />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 pr-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
              {item.title}
            </span>
            <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 shrink-0">
              {item.istTime}
            </span>
          </div>

          {item.subtitle && (
            <p className="text-[10px] font-medium text-[#3D6472] dark:text-[#ACCAD5] truncate">
              {item.subtitle}
            </p>
          )}

          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5 leading-snug">
            {item.body}
          </p>
        </div>

        {/* Close Button */}
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss(item.id);
          }}
          className="absolute top-2.5 right-2.5 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Auto-dismiss progress bar */}
      <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-[#ACCAD5] to-[#F0944D]"
          style={{
            width: paused ? "100%" : "0%",
            transition: paused ? "none" : `width ${AUTO_DISMISS_MS}ms linear`,
          }}
        />
      </div>
    </div>
  );
}

export function ChatToastStack({
  toasts,
  onDismiss,
  onSelect,
}: ChatToastStackProps) {
  if (toasts.length === 0) return null;

  const visibleToasts = toasts.slice(-3);

  return (
    <div
      aria-live="polite"
      className="fixed bottom-16 right-4 z-[90] flex flex-col-reverse gap-2.5 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none"
    >
      {visibleToasts.map((item) => (
        <ChatToastCard
          key={item.id}
          item={item}
          onDismiss={onDismiss}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
