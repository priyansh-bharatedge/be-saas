"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronUp,
  ChevronDown,
  Search,
  SquarePen,
  ExternalLink,
  Bot,
  Sparkles,
  Users,
  Loader2,
  MessageSquare,
  UserPlus,
} from "lucide-react";
import type { AuthUser } from "@/lib/auth/session";
import type { ConversationSummary } from "@/lib/actions/chat";
import { DockedChatWindow } from "./DockedChatWindow";
import { useChatNotifications } from "./ChatNotificationProvider";
import { ChatNotificationSettings } from "./ChatNotificationSettings";
import { NewGroupModal } from "./NewGroupModal";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";

interface GlobalChatWidgetProps {
  user?: AuthUser | null;
}

interface DockedBoxState {
  conversationId: string;
  minimized: boolean;
}

interface ColleagueSearchItem {
  id: string;
  name: string;
  department: string;
  designation: string;
  avatarUrl?: string | null;
  isOnline?: boolean;
}

function getInitials(name: string): string {
  const parts = (name || "U").trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (parts[0]?.slice(0, 2) || "U").toUpperCase();
}

function formatCompactTime(iso?: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffDays = Math.floor(diffMs / 86400000);
    if (diffDays === 0) {
      return d.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    }
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 7) return d.toLocaleDateString("en-IN", { weekday: "short" });
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  } catch {
    return "";
  }
}

export function GlobalChatWidget({ user }: GlobalChatWidgetProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { can } = usePermissions();
  const canViewChat = can("CHAT", "messaging", "canView");
  const isSuperAdmin = user?.systemRole === "SUPER_ADMIN";
  const storageKey = user ? `bharatedge_chat_dock_${user.id}` : null;
  const { processIncomingConversations, setActiveConversationId } = useChatNotifications();

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [openBoxes, setOpenBoxes] = useState<DockedBoxState[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [isLoadingConvs, setIsLoadingConvs] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<"ALL" | "UNREAD" | "GROUPS">("ALL");
  const [colleagues, setColleagues] = useState<ColleagueSearchItem[]>([]);
  const [isSearchingColleagues, setIsSearchingColleagues] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const convsAbortRef = useRef<AbortController | null>(null);

  const shouldHide = !user || pathname.startsWith("/chat") || !canViewChat;

  // Track responsive viewport cap (2 boxes desktop, 1 box mobile)
  useEffect(() => {
    const checkViewport = () => {
      const mobile = window.innerWidth < 768;
      setIsMobileViewport(mobile);
      setOpenBoxes((prev) => {
        const cap = mobile ? 1 : 2;
        return prev.length > cap ? prev.slice(prev.length - cap) : prev;
      });
    };
    checkViewport();
    window.addEventListener("resize", checkViewport);
    return () => window.removeEventListener("resize", checkViewport);
  }, []);

  // Restore persisted open drawer/boxes per user
  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.isDrawerOpen === "boolean") {
          setIsDrawerOpen(parsed.isDrawerOpen);
        }
        if (Array.isArray(parsed.openBoxes)) {
          setOpenBoxes(parsed.openBoxes.slice(0, 2));
        }
      }
    } catch {
      // Ignore corrupted sessionStorage
    }
  }, [storageKey]);

  // Persist dock state cleanly
  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ isDrawerOpen, openBoxes })
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [storageKey, isDrawerOpen, openBoxes]);

  const fetchConversations = useCallback(
    async (showLoader = false) => {
      if (!user || pathname.startsWith("/chat")) return;
      convsAbortRef.current?.abort();
      const controller = new AbortController();
      convsAbortRef.current = controller;

      if (showLoader) setIsLoadingConvs(true);
      try {
        const res = await fetch("/api/chat/conversations", {
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted) return;

        if (data.success && Array.isArray(data.conversations)) {
          const list: ConversationSummary[] = data.conversations.filter(
            (c: ConversationSummary) => (!c.isAiAgent ? true : isSuperAdmin)
          );
          setConversations((prev) =>
            JSON.stringify(prev) === JSON.stringify(list) ? prev : list
          );
          processIncomingConversations(list);

          const totalUnread = list.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("chat:unread-updated", { detail: { unreadCount: totalUnread } })
            );
          }
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") return;
        // Silent background poll failure
      } finally {
        if (showLoader && !controller.signal.aborted) setIsLoadingConvs(false);
      }
    },
    [user, pathname, isSuperAdmin, processIncomingConversations]
  );

  useEffect(() => {
    if (shouldHide) return;
    fetchConversations(true);
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      fetchConversations(false);
    }, 10000);
    return () => {
      clearInterval(interval);
      convsAbortRef.current?.abort();
    };
  }, [shouldHide, fetchConversations]);

  // Search colleagues to start a fresh 1-on-1 DM when typing in drawer search
  useEffect(() => {
    if (!isDrawerOpen || !searchQuery.trim()) {
      setColleagues([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingColleagues(true);
      try {
        const res = await fetch(
          `/api/chat/search?q=${encodeURIComponent(searchQuery.trim())}`
        );
        const data = await res.json();
        if (data.success && Array.isArray(data.employees)) {
          setColleagues(data.employees);
        }
      } catch {
        // Ignore search error
      } finally {
        setIsSearchingColleagues(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [isDrawerOpen, searchQuery]);

  const totalUnreadCount = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations]
  );

  const visibleConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (c.isAiAgent && !isSuperAdmin) return false;
      if (filterTab === "UNREAD" && !(c.unreadCount > 0)) return false;
      if (filterTab === "GROUPS" && !c.isGroup) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        (c.lastMessage?.content || "").toLowerCase().includes(q)
      );
    });
  }, [conversations, searchQuery, filterTab, isSuperAdmin]);

  // Separate pinned BharatEdge AI conversation strictly for SUPER_ADMIN
  const aiConversation = useMemo(
    () => (isSuperAdmin ? visibleConversations.find((c) => c.isAiAgent) || null : null),
    [isSuperAdmin, visibleConversations]
  );

  const standardConversations = useMemo(
    () => visibleConversations.filter((c) => !c.isAiAgent),
    [visibleConversations]
  );

  // Filter colleague quick-start results to exclude already-listed DM targets unless needed
  const unmatchedColleagues = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const existingDmUserIds = new Set(
      conversations
        .filter((c) => !c.isGroup && !c.isAiAgent && c.otherParticipant)
        .map((c) => c.otherParticipant!.id)
    );
    return colleagues.filter((col) => !existingDmUserIds.has(col.id)).slice(0, 6);
  }, [colleagues, conversations, searchQuery]);

  const openConversationBox = useCallback(
    (conversationId: string) => {
      const cap = isMobileViewport ? 1 : 2;
      setOpenBoxes((prev) => {
        const existing = prev.find((b) => b.conversationId === conversationId);
        if (existing) {
          return prev.map((b) =>
            b.conversationId === conversationId ? { ...b, minimized: false } : b
          );
        }
        const next = [...prev, { conversationId, minimized: false }];
        return next.length > cap ? next.slice(next.length - cap) : next;
      });
    },
    [isMobileViewport]
  );

  // Sync active docked conversation for notification suppression
  useEffect(() => {
    if (shouldHide) return;
    const activeBox = [...openBoxes].reverse().find((b) => !b.minimized);
    setActiveConversationId(activeBox ? activeBox.conversationId : null);
    return () => setActiveConversationId(null);
  }, [openBoxes, shouldHide, setActiveConversationId]);

  // Open docked conversation when user clicks a bottom-right notification toast
  useEffect(() => {
    if (shouldHide) return;
    const handler = (e: Event) => {
      const convId = (e as CustomEvent<{ conversationId?: string }>).detail?.conversationId;
      if (convId) {
        openConversationBox(convId);
      }
    };
    window.addEventListener("chat:open-conversation", handler);
    return () => window.removeEventListener("chat:open-conversation", handler);
  }, [shouldHide, openConversationBox]);

  const handleStartDMWithColleague = async (targetEmployeeId: string) => {
    try {
      const res = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetEmployeeId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.conversationId) {
        toast.error(data.error || "Could not start direct message.");
        return;
      }
      await fetchConversations(false);
      openConversationBox(data.conversationId);
      setSearchQuery("");
    } catch {
      toast.error("Failed to open conversation.");
    }
  };

  if (shouldHide || !user) return null;

  const userDisplayName = user.name?.trim() || user.email;

  return (
    <div className="fixed bottom-0 right-3 sm:right-5 z-40 pointer-events-none flex items-end gap-2.5 sm:gap-3">
      {/* Docked Mini-Chat Boxes (rendered left of main drawer) */}
      <AnimatePresence>
        {openBoxes.map((box) => {
          const conv = conversations.find((c) => c.id === box.conversationId);
          if (!conv) return null;
          if (conv.isAiAgent && !isSuperAdmin) return null;

          return (
            <DockedChatWindow
              key={conv.id}
              conversation={conv}
              currentUserId={user.id}
              isSuperAdmin={isSuperAdmin}
              minimized={box.minimized}
              onToggleMinimize={() =>
                setOpenBoxes((prev) =>
                  prev.map((item) =>
                    item.conversationId === conv.id
                      ? { ...item, minimized: !item.minimized }
                      : item
                  )
                )
              }
              onClose={() =>
                setOpenBoxes((prev) =>
                  prev.filter((item) => item.conversationId !== conv.id)
                )
              }
              onRefreshConversations={() => fetchConversations(false)}
            />
          );
        })}
      </AnimatePresence>

      {/* Main LinkedIn-Style Messaging Dock + Slide-Up Drawer */}
      <div className="w-[276px] sm:w-[300px] flex flex-col rounded-t-2xl border border-b-0 border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl shadow-[0_-6px_32px_rgba(15,23,42,0.14)] dark:shadow-[0_-6px_36px_rgba(0,0,0,0.55)] overflow-hidden pointer-events-auto">
        {/* Collapsed / Sticky Top Dock Header */}
        <div
          onClick={() => setIsDrawerOpen((prev) => !prev)}
          className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer select-none border-b border-slate-200/70 dark:border-slate-800/80 bg-gradient-to-r from-white/95 via-slate-50/90 to-[#ACCAD5]/15 dark:from-[#131B2E]/95 dark:via-[#0E131F]/95 dark:to-[#17223B]/95 hover:bg-slate-50 dark:hover:bg-[#141C2F] transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative shrink-0">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={userDisplayName}
                  className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#7DA6B5] text-slate-900 font-bold text-xs flex items-center justify-center">
                  {getInitials(userDisplayName)}
                </div>
              )}
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0E131F]" />
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13.5px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Messaging
              </span>
              {totalUnreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none bg-[#F0944D] text-white shadow-xs">
                  {totalUnreadCount > 99 ? "99+" : totalUnreadCount}
                </span>
              )}
            </div>
          </div>

          <div
            className="flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <ChatNotificationSettings compact />
            <button
              type="button"
              title="Search or start new chat"
              onClick={() => {
                setIsDrawerOpen(true);
                setTimeout(() => searchInputRef.current?.focus(), 160);
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:text-[#F0944D] dark:text-slate-400 dark:hover:text-[#F0944D] hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors"
            >
              <SquarePen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Open full Team Chat"
              onClick={() => router.push("/chat")}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={isDrawerOpen ? "Collapse Messaging" : "Expand Messaging"}
              onClick={() => setIsDrawerOpen((prev) => !prev)}
              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors"
            >
              {isDrawerOpen ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Expanded Framer Motion Slide-Up Conversation Drawer */}
        <AnimatePresence initial={false}>
          {isDrawerOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 420, opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="flex flex-col overflow-hidden"
            >
              {/* Search Bar + Filter Tabs */}
              <div className="p-2.5 border-b border-slate-200/70 dark:border-slate-800/80 space-y-2 bg-slate-50/70 dark:bg-[#0B101B]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search chats or teammates..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-[#131B2E] text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#F0944D]"
                  />
                </div>

                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    {(["ALL", "UNREAD", "GROUPS"] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setFilterTab(tab)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${filterTab === tab
                          ? "bg-[#F0944D] text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/70"
                          }`}
                      >
                        {tab === "ALL" ? "All" : tab === "UNREAD" ? "Unread" : "Groups"}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setGroupModalOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer shrink-0"
                    title="Create new group chat"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>+ New Group</span>
                  </button>
                </div>
              </div>

              {/* Conversation List */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
                {isLoadingConvs && conversations.length === 0 ? (
                  <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400 py-10">
                    <Loader2 className="w-4 h-4 animate-spin text-[#F0944D]" />
                    <span>Loading messages...</span>
                  </div>
                ) : (
                  <>
                    {/* Pinned BharatEdge AI Chat (SUPER_ADMIN only) */}
                    {isSuperAdmin && aiConversation && (
                      <button
                        type="button"
                        onClick={() => openConversationBox(aiConversation.id)}
                        className="w-full text-left px-3 py-2.5 flex items-center gap-2.5 bg-gradient-to-r from-[#F0944D]/10 via-amber-50/40 to-transparent dark:from-[#F0944D]/15 dark:via-[#172137]/40 dark:to-transparent hover:from-[#F0944D]/20 transition-colors"
                      >
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#F0944D] to-[#D97706] text-white flex items-center justify-center shrink-0 shadow-xs">
                          <Bot className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[12.5px] font-bold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1">
                              {aiConversation.name}
                              <Sparkles className="w-3 h-3 text-[#F0944D] shrink-0" />
                            </span>
                            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#F0944D]/20 text-[#C66318] dark:text-[#F0944D]">
                              Pinned
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {aiConversation.lastMessage?.content || "Executive AI Copilot"}
                          </p>
                        </div>
                      </button>
                    )}

                    {standardConversations.map((conv) => {
                      const previewText = conv.lastMessage?.content
                        ? conv.lastMessage.content
                        : conv.lastMessage?.messageType && conv.lastMessage.messageType !== "TEXT"
                          ? `[${conv.lastMessage.messageType}]`
                          : conv.subtitle;

                      return (
                        <button
                          key={conv.id}
                          type="button"
                          onClick={() => openConversationBox(conv.id)}
                          className="w-full text-left px-3 py-2.5 flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-[#141D31] transition-colors"
                        >
                          <div className="relative shrink-0">
                            {conv.avatarUrl ? (
                              <img
                                src={conv.avatarUrl}
                                alt={conv.name}
                                className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-[#ACCAD5]/35 dark:bg-[#ACCAD5]/20 text-slate-800 dark:text-slate-100 font-semibold text-xs flex items-center justify-center border border-[#ACCAD5]/50">
                                {conv.isGroup ? (
                                  <Users className="w-4 h-4 text-[#C66318] dark:text-[#F0944D]" />
                                ) : (
                                  getInitials(conv.name)
                                )}
                              </div>
                            )}
                            {conv.isOnline && (
                              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0E131F]" />
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1.5">
                              <span
                                className={`text-[12.5px] truncate ${conv.unreadCount > 0
                                  ? "font-bold text-slate-950 dark:text-white"
                                  : "font-semibold text-slate-800 dark:text-slate-200"
                                  }`}
                              >
                                {conv.name}
                              </span>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {formatCompactTime(conv.lastMessage?.createdAt || conv.updatedAt)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-1.5 mt-0.5">
                              <p
                                className={`text-[11px] truncate ${conv.unreadCount > 0
                                  ? "font-medium text-slate-700 dark:text-slate-200"
                                  : "text-slate-500 dark:text-slate-400"
                                  }`}
                              >
                                {previewText}
                              </p>
                              {conv.unreadCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none bg-[#F0944D] text-white shrink-0">
                                  {conv.unreadCount}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}

                    {/* Quick DM suggestions from Employee Directory when searching */}
                    {searchQuery.trim() && (unmatchedColleagues.length > 0 || isSearchingColleagues) && (
                      <div className="p-2 bg-slate-50/70 dark:bg-[#0B101B]">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1.5 pb-1">
                          Start Direct Message
                        </p>
                        {isSearchingColleagues ? (
                          <div className="flex items-center gap-1.5 px-2 py-2 text-xs text-slate-400">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Searching directory...</span>
                          </div>
                        ) : (
                          unmatchedColleagues.map((col) => (
                            <button
                              key={col.id}
                              type="button"
                              onClick={() => handleStartDMWithColleague(col.id)}
                              className="w-full text-left px-2 py-1.5 rounded-lg flex items-center gap-2 hover:bg-white dark:hover:bg-[#141D31] transition-colors"
                            >
                              <div className="w-7 h-7 rounded-full bg-[#ACCAD5]/30 text-slate-700 dark:text-slate-200 text-[10px] font-bold flex items-center justify-center shrink-0">
                                {getInitials(col.name)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                                  {col.name}
                                </p>
                                <p className="text-[10px] text-slate-400 truncate">
                                  {col.department} • {col.designation}
                                </p>
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )}

                    {!aiConversation &&
                      standardConversations.length === 0 &&
                      unmatchedColleagues.length === 0 &&
                      !isSearchingColleagues && (
                        <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                          <MessageSquare className="w-7 h-7 text-slate-300 dark:text-slate-600 mb-2" />
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            No conversations found
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Search a colleague&apos;s name to start a DM.
                          </p>
                        </div>
                      )}
                  </>
                )}
              </div>

              {/* Drawer Footer */}
              <div className="px-3 py-2 border-t border-slate-200/70 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0B101B] flex items-center justify-between">
                <span className="text-[11px] text-slate-400">
                  {openBoxes.length}/{isMobileViewport ? 1 : 2} open docks
                </span>
                <button
                  type="button"
                  onClick={() => router.push("/chat")}
                  className="text-[11px] font-semibold text-[#C66318] dark:text-[#F0944D] hover:underline flex items-center gap-1"
                >
                  <span>Full Team Chat</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <NewGroupModal
        isOpen={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        onGroupCreated={async (conversationId) => {
          await fetchConversations();
          openConversationBox(conversationId);
        }}
      />
    </div>
  );
}
export default GlobalChatWidget;
