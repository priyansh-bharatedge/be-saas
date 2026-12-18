"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { ConversationSummary, MessageItem } from "@/lib/actions/chat";
import { AuditConversationSummary } from "@/lib/actions/chat-audit";
import { ConversationList } from "./ConversationList";
import { ChatWindow } from "./ChatWindow";
import { NewGroupModal } from "./NewGroupModal";
import { AddGroupMembersModal } from "./AddGroupMembersModal";
import { GroupInfoDrawer } from "./GroupInfoDrawer";
import { ContactInfoDrawer, ContactInfoProfile } from "./ContactInfoDrawer";
import { PhotoLightboxModal } from "./PhotoLightboxModal";
import { StagedAttachment } from "./MessageComposer";
import { playSendSound, playReceiveSound } from "@/lib/chat/audio";
import { toast } from "sonner";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { useChatNotifications } from "./ChatNotificationProvider";

interface ChatClientProps {
  initialConversations: ConversationSummary[];
  currentUserId: string;
  initialColleagues: {
    id: string;
    name: string;
    department: string;
    designation: string;
    avatarUrl?: string | null;
    isOnline?: boolean;
    lastSeen?: string | null;
  }[];
  isSuperAdmin?: boolean;
}

export function ChatClient({
  initialConversations,
  currentUserId,
  initialColleagues,
  isSuperAdmin = false,
}: ChatClientProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>(initialConversations);
  const searchParams = useSearchParams();
  const urlConvId = searchParams.get("c") || searchParams.get("conversationId");
  const { processIncomingConversations, setActiveConversationId } = useChatNotifications();

  // Mode Switcher for Super Admin: "MY_CHATS" vs "ALL_ORG_CHATS"
  const [chatMode, setChatMode] = useState<"MY_CHATS" | "ALL_ORG_CHATS">("MY_CHATS");

  // Super Admin Audit State
  const [auditConversations, setAuditConversations] = useState<AuditConversationSummary[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [auditTypeFilter, setAuditTypeFilter] = useState<"ALL" | "DMS" | "GROUPS">("ALL");
  const [auditDepartmentFilter, setAuditDepartmentFilter] = useState<string>("ALL");
  const [auditSearch, setAuditSearch] = useState("");
  const [debouncedAuditSearch, setDebouncedAuditSearch] = useState("");
  const [departmentsList, setDepartmentsList] = useState<string[]>([]);

  // Debounce audit search input cleanly so keystrokes don't thrash fetches or intervals
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedAuditSearch(auditSearch.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [auditSearch]);

  // Active chat state
  const [activeId, setActiveId] = useState<string | null>(urlConvId || null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [showMobileChat, setShowMobileChat] = useState(!!urlConvId);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [addMembersModalOpen, setAddMembersModalOpen] = useState(false);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);

  // WhatsApp-Style Contact Info Drawer state
  const [contactDrawerOpen, setContactDrawerOpen] = useState(false);
  const [selectedContact, setSelectedContact] = useState<ContactInfoProfile | null>(null);

  // AI Agent Copilot state
  const [isAiThinking, setIsAiThinking] = useState(false);

  // Full-Screen Photo Lightbox Modal state
  const [lightboxState, setLightboxState] = useState<{
    isOpen: boolean;
    photoUrl: string | null;
    title: string;
    subtitle?: string;
    canEdit?: boolean;
    onUpload?: (f: File) => Promise<void>;
    onRemove?: () => Promise<void>;
  }>({
    isOpen: false,
    photoUrl: null,
    title: "",
  });

  const handleOpenLightbox = useCallback(
    (
      photoUrl: string,
      title: string,
      subtitle?: string,
      canEdit?: boolean,
      onUpload?: (f: File) => Promise<void>,
      onRemove?: () => Promise<void>
    ) => {
      setLightboxState({
        isOpen: true,
        photoUrl,
        title,
        subtitle,
        canEdit,
        onUpload,
        onRemove,
      });
    },
    []
  );

  const handleCloseLightbox = useCallback(() => {
    setLightboxState((prev) => ({ ...prev, isOpen: false }));
  }, []);

  // Self photo update handlers for lightbox
  const handleSelfPhotoUpload = async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch("/api/user/profile-photo", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || "Failed to upload photo");
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("be_avatar_updated", {
          detail: { employeeId: currentUserId, avatarUrl: data.avatarUrl },
        })
      );
    }
    setLightboxState((prev) => ({ ...prev, photoUrl: data.avatarUrl }));
  };

  const handleSelfPhotoRemove = async () => {
    const res = await fetch("/api/user/profile-photo", {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || "Failed to remove photo");
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("be_avatar_updated", {
          detail: { employeeId: currentUserId, avatarUrl: null },
        })
      );
    }
    setLightboxState((prev) => ({ ...prev, isOpen: false, photoUrl: null }));
  };

  const activeIdRef = useRef<string | null>(activeId);
  activeIdRef.current = activeId;

  const chatModeRef = useRef<"MY_CHATS" | "ALL_ORG_CHATS">(chatMode);
  chatModeRef.current = chatMode;

  const auditTypeFilterRef = useRef(auditTypeFilter);
  auditTypeFilterRef.current = auditTypeFilter;

  const auditDepartmentFilterRef = useRef(auditDepartmentFilter);
  auditDepartmentFilterRef.current = auditDepartmentFilter;

  const debouncedAuditSearchRef = useRef(debouncedAuditSearch);
  debouncedAuditSearchRef.current = debouncedAuditSearch;

  const messagesAbortRef = useRef<AbortController | null>(null);
  const convsAbortRef = useRef<AbortController | null>(null);
  const auditConvsAbortRef = useRef<AbortController | null>(null);

  // Active conversation mapping based on mode
  const activeAuditConv = auditConversations.find((c) => c.id === activeId);
  const activeConversation: ConversationSummary | null =
    chatMode === "ALL_ORG_CHATS" && activeAuditConv
      ? {
          id: activeAuditConv.id,
          isGroup: activeAuditConv.isGroup,
          name: activeAuditConv.displayTitle,
          avatarUrl: activeAuditConv.avatarUrl,
          subtitle: activeAuditConv.displaySubtitle,
          unreadCount: 0,
          updatedAt: activeAuditConv.updatedAt,
          participants: activeAuditConv.participants.map((p) => ({
            id: p.id,
            employeeId: p.employeeId,
            name: p.name,
            email: p.email,
            department: p.department,
            designation: p.designation,
            role: p.role as any,
            canSendMessages: true,
            lastReadAt: null,
            isOnline: p.isOnline,
            lastSeen: p.lastSeen,
          })),
          isOnline: false,
          lastSeen: null,
        }
      : conversations.find((c) => c.id === activeId) || null;

  // Sync active conversation ID with notification provider (suppresses redundant alerts)
  useEffect(() => {
    setActiveConversationId(activeId);
    return () => setActiveConversationId(null);
  }, [activeId, setActiveConversationId]);

  // Switch conversation when clicking a bottom-right notification toast while on /chat
  useEffect(() => {
    const handler = (e: Event) => {
      const convId = (e as CustomEvent<{ conversationId?: string }>).detail?.conversationId;
      if (convId) {
        setActiveId(convId);
        setShowMobileChat(true);
      }
    };
    window.addEventListener("chat:open-conversation", handler);
    return () => window.removeEventListener("chat:open-conversation", handler);
  }, []);

  // Sync with URL query param ?c=... or ?conversationId=...
  useEffect(() => {
    if (urlConvId) {
      setActiveId((prev) => (prev === urlConvId ? prev : urlConvId));
      setShowMobileChat(true);
    }
  }, [urlConvId]);

  // Dispatch custom event to sync top bar chat icon instantly
  const dispatchTopBarUnread = useCallback((updatedConvs: ConversationSummary[]) => {
    if (typeof window !== "undefined") {
      const total = updatedConvs.reduce((acc, c) => acc + c.unreadCount, 0);
      window.dispatchEvent(
        new CustomEvent("chat:unread-updated", { detail: { unreadCount: total } })
      );
    }
  }, []);

  // Sound detection refs
  const prevMessageIdsRef = useRef<Set<string>>(new Set());
  const initialFetchDoneRef = useRef<boolean>(false);
  const prevTotalUnreadRef = useRef<number>(
    initialConversations.reduce((acc, c) => acc + c.unreadCount, 0)
  );

  // Fetch messages for active conversation in normal user mode
  const fetchMessages = useCallback(
    async (convId: string, showLoading = false) => {
      messagesAbortRef.current?.abort();
      const controller = new AbortController();
      messagesAbortRef.current = controller;

      if (showLoading) setIsLoadingMessages(true);
      try {
        const res = await fetch(`/api/chat/messages?conversationId=${convId}&limit=100`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted) return;

        if (data.success && data.messages) {
          const incoming: MessageItem[] = data.messages;

          // Detect new incoming messages from other participants to play sound
          if (initialFetchDoneRef.current) {
            const hasNewIncoming = incoming.some(
              (m) => !prevMessageIdsRef.current.has(m.id) && m.senderId !== currentUserId
            );
            if (hasNewIncoming) {
              playReceiveSound();
            }
          } else {
            initialFetchDoneRef.current = true;
          }

          prevMessageIdsRef.current = new Set(incoming.map((m) => m.id));
          setMessages((prev) =>
            JSON.stringify(prev) === JSON.stringify(incoming) ? prev : incoming
          );
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") return;
        console.error("Error fetching messages:", err);
      } finally {
        if (showLoading && !controller.signal.aborted) {
          setIsLoadingMessages(false);
        }
      }
    },
    [currentUserId]
  );

  // Fetch audit messages for Super Admin (SILENT: zero read receipt or unread count side effects)
  const fetchAuditMessages = useCallback(
    async (convId: string, showLoading = false) => {
      messagesAbortRef.current?.abort();
      const controller = new AbortController();
      messagesAbortRef.current = controller;

      if (showLoading) setIsLoadingMessages(true);
      try {
        const res = await fetch(
          `/api/chat/admin/conversations/${convId}/messages?limit=100`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (controller.signal.aborted) return;

        if (data.success && data.messages) {
          const incoming: MessageItem[] = data.messages;
          setMessages((prev) =>
            JSON.stringify(prev) === JSON.stringify(incoming) ? prev : incoming
          );
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") return;
        console.error("Error fetching audit messages:", err);
      } finally {
        if (showLoading && !controller.signal.aborted) {
          setIsLoadingMessages(false);
        }
      }
    },
    []
  );

  // Fetch conversations list in normal user mode
  const fetchConversations = useCallback(async () => {
    convsAbortRef.current?.abort();
    const controller = new AbortController();
    convsAbortRef.current = controller;

    try {
      const res = await fetch("/api/chat/conversations", {
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted) return;

      if (data.success && data.conversations) {
        const updatedList: ConversationSummary[] = data.conversations;
        prevTotalUnreadRef.current = updatedList.reduce((acc, c) => acc + c.unreadCount, 0);
        processIncomingConversations(updatedList);

        setConversations((prev) => {
          if (JSON.stringify(prev) === JSON.stringify(updatedList)) {
            return prev;
          }
          dispatchTopBarUnread(updatedList);
          return updatedList;
        });
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "AbortError") return;
      console.error("Error fetching conversations:", err);
    }
  }, [dispatchTopBarUnread, processIncomingConversations]);

  // Fetch audit conversations for Super Admin (showLoading=true only on mode/filter switch, NEVER during silent polling)
  const fetchAuditConversations = useCallback(
    async (showLoading = false) => {
      if (!isSuperAdmin) return;
      auditConvsAbortRef.current?.abort();
      const controller = new AbortController();
      auditConvsAbortRef.current = controller;

      if (showLoading) setIsLoadingAudit(true);
      try {
        const params = new URLSearchParams();
        if (auditTypeFilterRef.current !== "ALL") params.set("chatType", auditTypeFilterRef.current);
        if (auditDepartmentFilterRef.current !== "ALL") {
          params.set("department", auditDepartmentFilterRef.current);
        }
        if (debouncedAuditSearchRef.current) {
          params.set("search", debouncedAuditSearchRef.current);
        }

        const res = await fetch(`/api/chat/admin/conversations?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted) return;

        if (data.success && data.conversations) {
          const incoming: AuditConversationSummary[] = data.conversations;
          setAuditConversations((prev) =>
            JSON.stringify(prev) === JSON.stringify(incoming) ? prev : incoming
          );

          // Derive department list dynamically from conversations
          const depts = Array.from(
            new Set(incoming.flatMap((c) => c.departments).filter(Boolean))
          ).sort();
          setDepartmentsList((prev) =>
            JSON.stringify(prev) === JSON.stringify(depts) ? prev : depts
          );
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") return;
        console.error("Error fetching audit conversations:", err);
      } finally {
        if (showLoading && !controller.signal.aborted) {
          setIsLoadingAudit(false);
        }
      }
    },
    [isSuperAdmin]
  );

  // When activeId or chatMode changes, load messages based on mode (single source of truth)
  useEffect(() => {
    if (activeId) {
      if (chatMode === "ALL_ORG_CHATS") {
        // Silent oversight inspection
        fetchAuditMessages(activeId, true);
      } else {
        // Standard user view: loads messages and marks as read
        initialFetchDoneRef.current = false;
        fetchMessages(activeId, true);
        setConversations((prev) => {
          const target = prev.find((c) => c.id === activeId);
          if (!target || target.unreadCount === 0) return prev;
          const next = prev.map((c) => (c.id === activeId ? { ...c, unreadCount: 0 } : c));
          dispatchTopBarUnread(next);
          return next;
        });
        fetch("/api/chat/read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId: activeId }),
        }).catch((err) => console.error("Error marking read:", err));
      }
    } else {
      messagesAbortRef.current?.abort();
      setMessages([]);
      setIsLoadingMessages(false);
    }
  }, [activeId, chatMode, fetchMessages, fetchAuditMessages, dispatchTopBarUnread]);

  // When chatMode or audit filters change, show loading state only for explicit mode/filter transitions
  useEffect(() => {
    if (chatMode === "ALL_ORG_CHATS") {
      fetchAuditConversations(true);
    }
  }, [chatMode, auditTypeFilter, auditDepartmentFilter, debouncedAuditSearch, fetchAuditConversations]);

  // Silent background polling ticker (runs every 4.5 seconds without blinking skeletons)
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      if (chatModeRef.current === "ALL_ORG_CHATS") {
        fetchAuditConversations(false);
        if (activeIdRef.current) {
          fetchAuditMessages(activeIdRef.current, false);
        }
      } else {
        fetchConversations();
        if (activeIdRef.current) {
          fetchMessages(activeIdRef.current, false);
        }
      }
    }, 4500);

    return () => {
      clearInterval(timer);
      messagesAbortRef.current?.abort();
      convsAbortRef.current?.abort();
      auditConvsAbortRef.current?.abort();
    };
  }, [fetchConversations, fetchMessages, fetchAuditConversations, fetchAuditMessages]);

  // Handle switching mode between My Chats and All Org Chats
  const handleModeChange = (newMode: "MY_CHATS" | "ALL_ORG_CHATS") => {
    setChatMode(newMode);
    setActiveId(null);
    setMessages([]);
    setShowMobileChat(false);
  };

  // Handle closing / deselecting the active conversation (WhatsApp Web behavior)
  const handleCloseChat = useCallback(() => {
    setActiveId(null);
    setMessages([]);
    setShowMobileChat(false);
    setInfoDrawerOpen(false);
    setContactDrawerOpen(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("c")) {
        url.searchParams.delete("c");
        window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
      }
    }
  }, []);

  // WhatsApp-style Escape key shortcut listener (capture phase: intercepts even when focused on textarea / inputs)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      // Priority 1: If any popup / drawer / modal / picker overlay is open, close that overlay first
      // 1.1 Fullscreen Photo Lightbox Modal
      if (lightboxState.isOpen) {
        e.preventDefault();
        e.stopPropagation();
        setLightboxState((prev) => ({ ...prev, isOpen: false }));
        return;
      }

      // 1.2 New Group Modal
      if (groupModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        setGroupModalOpen(false);
        return;
      }

      // 1.3 Group Info Drawer
      if (infoDrawerOpen) {
        e.preventDefault();
        e.stopPropagation();
        setInfoDrawerOpen(false);
        return;
      }

      // 1.4 Contact Info Drawer
      if (contactDrawerOpen) {
        e.preventDefault();
        e.stopPropagation();
        setContactDrawerOpen(false);
        return;
      }

      // 1.5 Global Document Preview Modal (if open in DOM)
      const docPreviewCloseBtn = document.querySelector<HTMLButtonElement>(
        'button[title="Close (Esc)"]'
      );
      if (docPreviewCloseBtn) {
        e.preventDefault();
        e.stopPropagation();
        docPreviewCloseBtn.click();
        return;
      }

      // 1.6 Emoji Picker Popover (in MessageComposer or message reaction bubble)
      const emojiCloseBtn = document.querySelector<HTMLButtonElement>(
        'button[title="Close emoji picker"], [data-emoji-picker="true"] button'
      );
      if (emojiCloseBtn) {
        e.preventDefault();
        e.stopPropagation();
        emojiCloseBtn.click();
        window.dispatchEvent(new CustomEvent("chat:close-emoji-picker"));
        return;
      }

      // 1.7 Staged Attachment Previews in MessageComposer
      const stagedAttachmentCloseBtn = document.querySelector<HTMLButtonElement>(
        'button[title="Remove this attachment"], [data-staged-attachments="true"]'
      );
      if (stagedAttachmentCloseBtn) {
        e.preventDefault();
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent("chat:cancel-attachments"));
        return;
      }

      // 1.8 AI Test Trigger Menu in ChatWindow
      const testMenu = document.querySelector('[data-test-menu="true"]');
      if (testMenu) {
        e.preventDefault();
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent("chat:close-test-menu"));
        return;
      }

      // Priority 2: Active conversation is open -> Call exact same close handler as header X button
      if (activeIdRef.current) {
        e.preventDefault();
        e.stopPropagation();
        handleCloseChat();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    lightboxState.isOpen,
    groupModalOpen,
    infoDrawerOpen,
    contactDrawerOpen,
    handleCloseChat,
  ]);

  // Handle select conversation (activeId/chatMode effect handles message loading + read marking cleanly)
  const handleSelectConversation = (id: string) => {
    setActiveId(id);
    setShowMobileChat(true);
  };

  // Start 1-on-1 DM
  const handleStartDM = async (targetEmployeeId: string) => {
    try {
      const res = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isGroup: false, targetEmployeeId }),
      });
      const data = await res.json();
      if (data.success && data.conversationId) {
        await fetchConversations();
        setActiveId(data.conversationId);
        setShowMobileChat(true);
      }
    } catch (err) {
      console.error("Failed to start DM:", err);
    }
  };

  // On group created callback
  const handleGroupCreated = async (conversationId: string) => {
    await fetchConversations();
    setActiveId(conversationId);
    setShowMobileChat(true);
  };

  // Trigger On-Demand AI Scheduled Briefing (Dev Test Menu)
  const handleTriggerTestReport = async (reportSlug: string) => {
    if (!activeId) return;
    try {
      const res = await fetch(`/api/cron/ai-agent/${reportSlug}?force=true`, {
        method: "POST",
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Generated ${reportSlug.replace("-", " ")} briefing!`);
        await fetchMessages(activeId, false);
        await fetchConversations();
      } else {
        toast.error(data.error || "Failed to trigger report.");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to trigger report.");
    }
  };

  // Handle send message with optimistic UI and notification sound
  const handleSendMessage = async (payload: {
    content?: string;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentSize?: number;
    attachmentMimeType?: string;
    messageType?: "TEXT" | "IMAGE" | "DOCUMENT" | "FILE";
    attachments?: StagedAttachment[];
    mentions?: { mentionAll?: boolean; userIds?: string[] };
  }) => {
    // In Oversight Mode, message sending is blocked
    if (!activeId || chatMode === "ALL_ORG_CHATS") return;

    // AI Agent Conversation Handler
    if (activeConversation?.isAiAgent) {
      if (!payload.content?.trim()) return;

      playSendSound();

      const tempId = `temp-${Date.now()}`;
      const optimisticMsg: MessageItem = {
        id: tempId,
        conversationId: activeId,
        senderId: currentUserId,
        senderName: "You",
        senderInitials: "YO",
        content: payload.content || null,
        messageType: "TEXT",
        attachmentUrl: null,
        attachmentName: null,
        attachmentSize: null,
        attachmentMimeType: null,
        createdAt: new Date().toISOString(),
        isSelf: true,
        status: "SENT",
        reactions: [],
      };

      setMessages((prev) => [...prev, optimisticMsg]);
      prevMessageIdsRef.current.add(tempId);
      setIsAiThinking(true);

      try {
        const res = await fetch("/api/ai-agent/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: payload.content,
            conversationId: activeId,
          }),
        });

        const data = await res.json();
        if (data.success && data.data) {
          playReceiveSound();
          const userMsg: MessageItem = {
            id: data.data.userMessage.id,
            conversationId: activeId,
            senderId: currentUserId,
            senderName: data.data.userMessage.senderName,
            senderAvatarUrl: data.data.userMessage.senderAvatar,
            senderInitials: "YO",
            content: data.data.userMessage.content,
            messageType: data.data.userMessage.messageType,
            attachmentUrl: null,
            attachmentName: null,
            attachmentSize: null,
            attachmentMimeType: null,
            createdAt: data.data.userMessage.createdAt,
            isSelf: true,
            status: "SENT",
            reactions: [],
          };
          const botMsg: MessageItem = {
            id: data.data.botMessage.id,
            conversationId: activeId,
            senderId: data.data.botMessage.senderId,
            senderName: data.data.botMessage.senderName,
            senderAvatarUrl: data.data.botMessage.senderAvatar,
            senderInitials: "AI",
            content: data.data.botMessage.content,
            messageType: data.data.botMessage.messageType,
            attachmentUrl: null,
            attachmentName: null,
            attachmentSize: null,
            attachmentMimeType: null,
            createdAt: data.data.botMessage.createdAt,
            isSelf: false,
            status: "SENT",
            reactions: [],
          };

          setMessages((prev) => [
            ...prev.map((m) => (m.id === tempId ? userMsg : m)),
            botMsg,
          ]);
          prevMessageIdsRef.current.delete(tempId);
          prevMessageIdsRef.current.add(botMsg.id);
          fetchConversations();
        } else {
          toast.error(data.error || "Failed to get AI response.");
        }
      } catch (err: any) {
        console.error("AI chat error:", err);
        toast.error("Network error communicating with BharatEdge AI.");
      } finally {
        setIsAiThinking(false);
      }
      return;
    }

    playSendSound();

    const tempId = `temp-${Date.now()}`;
    const optimisticMsg: MessageItem = {
      id: tempId,
      conversationId: activeId,
      senderId: currentUserId,
      senderName: "You",
      senderInitials: "YO",
      content: payload.content || null,
      messageType: payload.messageType || "TEXT",
      attachmentUrl: payload.attachmentUrl || null,
      attachmentName: payload.attachmentName || null,
      attachmentSize: payload.attachmentSize || null,
      attachmentMimeType: payload.attachmentMimeType || null,
      attachments: payload.attachments,
      createdAt: new Date().toISOString(),
      isSelf: true,
      status: "SENT",
      reactions: [],
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    prevMessageIdsRef.current.add(tempId);

    try {
      const res = await fetch("/api/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: activeId,
          content: payload.content,
          attachmentUrl: payload.attachmentUrl,
          attachmentName: payload.attachmentName,
          attachmentSize: payload.attachmentSize,
          attachmentMimeType: payload.attachmentMimeType,
          messageType: payload.messageType,
          attachments: payload.attachments,
          mentions: payload.mentions,
        }),
      });

      const data = await res.json();
      if (data.success && data.message) {
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...data.message, isSelf: true } : m))
        );
        prevMessageIdsRef.current.delete(tempId);
        prevMessageIdsRef.current.add(data.message.id);
        fetchConversations();
      }
    } catch (err) {
      console.error("Error sending message:", err);
    }
  };

  // Handle toggle emoji reaction on a message (WhatsApp style)
  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (chatMode === "ALL_ORG_CHATS") return; // Read-only in oversight mode

    // 1. Optimistic UI update
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId) return msg;

        const currentReactions = msg.reactions || [];
        const existingMyReaction = currentReactions.find((r) => r.hasReacted);
        let nextReactions = [...currentReactions];

        if (existingMyReaction && existingMyReaction.emoji === emoji) {
          if (existingMyReaction.count <= 1) {
            nextReactions = nextReactions.filter((r) => r.emoji !== emoji);
          } else {
            nextReactions = nextReactions.map((r) =>
              r.emoji === emoji
                ? {
                    ...r,
                    count: r.count - 1,
                    hasReacted: false,
                    users: r.users.filter((u) => u.id !== currentUserId),
                  }
                : r
            );
          }
        } else {
          if (existingMyReaction) {
            if (existingMyReaction.count <= 1) {
              nextReactions = nextReactions.filter(
                (r) => r.emoji !== existingMyReaction.emoji
              );
            } else {
              nextReactions = nextReactions.map((r) =>
                r.emoji === existingMyReaction.emoji
                  ? {
                      ...r,
                      count: r.count - 1,
                      hasReacted: false,
                      users: r.users.filter((u) => u.id !== currentUserId),
                    }
                  : r
              );
            }
          }

          const targetGroup = nextReactions.find((r) => r.emoji === emoji);
          if (targetGroup) {
            nextReactions = nextReactions.map((r) =>
              r.emoji === emoji
                ? {
                    ...r,
                    count: r.count + 1,
                    hasReacted: true,
                    users: [...r.users, { id: currentUserId, name: "You" }],
                  }
                : r
            );
          } else {
            nextReactions.push({
              emoji,
              count: 1,
              hasReacted: true,
              users: [{ id: currentUserId, name: "You" }],
            });
          }
        }

        return { ...msg, reactions: nextReactions };
      })
    );

    // 2. Persist to PostgreSQL via /api/chat/reactions
    try {
      const res = await fetch("/api/chat/reactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId, emoji }),
      });
      const data = await res.json();
      if (data.success && data.reactions) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId ? { ...msg, reactions: data.reactions } : msg
          )
        );
      }
    } catch (err) {
      console.error("Error toggling message reaction:", err);
    }
  };

  // Handle updating group messaging permission (Only Admins / All Members)
  const handleUpdateGroupPermission = async (perm: "ALL_MEMBERS" | "ONLY_ADMINS") => {
    if (!activeId || chatMode === "ALL_ORG_CHATS") return;
    try {
      const res = await fetch("/api/chat/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "group", conversationId: activeId, permission: perm }),
      });
      const data = await res.json();
      if (data.success) {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === activeId ? { ...c, sendMessagePermission: perm } : c
          )
        );
        fetchMessages(activeId, false);
      }
    } catch (err) {
      console.error("Failed to update group permission:", err);
    }
  };

  // Handle restricting / allowing individual member messaging
  const handleUpdateMemberPermission = async (
    employeeId: string,
    canSendMessages: boolean
  ) => {
    if (!activeId || chatMode === "ALL_ORG_CHATS") return;
    try {
      const res = await fetch("/api/chat/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "member",
          conversationId: activeId,
          employeeId,
          canSendMessages,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== activeId) return c;
            return {
              ...c,
              participants: c.participants.map((p) =>
                p.employeeId === employeeId ? { ...p, canSendMessages } : p
              ),
            };
          })
        );
        fetchMessages(activeId, false);
      }
    } catch (err) {
      console.error("Failed to update member permission:", err);
    }
  };

  // Handle leave group
  const handleLeaveGroup = async () => {
    setInfoDrawerOpen(false);
    await fetchConversations();
    setActiveId(null);
    setShowMobileChat(false);
  };

  // Super Admin-only: delete conversation
  const handleDeleteConversation = async (conversationId: string) => {
    if (!isSuperAdmin) return;
    try {
      const res = await fetch(`/api/chat/conversations/${conversationId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete conversation.");
      }
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      if (activeId === conversationId) {
        setActiveId(null);
        setMessages([]);
        setShowMobileChat(false);
      }
      setInfoDrawerOpen(false);
    } catch (err) {
      console.error("Failed to delete conversation:", err);
    }
  };

  // Super Admin-only: delete message
  const handleDeleteMessage = async (messageId: string) => {
    if (!isSuperAdmin) return;
    try {
      const res = await fetch(`/api/chat/messages/${messageId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete message.");
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, isDeleted: true, content: "This message was deleted." }
            : m
        )
      );
    } catch (err) {
      console.error("Failed to delete message:", err);
    }
  };

  // Handle group avatar update
  const handleUpdateGroupAvatar = (newAvatarUrl: string | null) => {
    if (!activeId) return;
    setConversations((prev) =>
      prev.map((c) => (c.id === activeId ? { ...c, avatarUrl: newAvatarUrl } : c))
    );
    fetchMessages(activeId, false);
  };

  // Handle creator-only group rename
  const handleRenameGroup = async (conversationId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const res = await fetch(`/api/chat/conversations/${conversationId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Failed to rename group.");
    }
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              name: data.name || trimmed,
              updatedAt: data.updatedAt || new Date().toISOString(),
            }
          : c
      )
    );
    await Promise.all([fetchConversations(), fetchMessages(conversationId, true)]);
  };

  // Open Contact Info Drawer (WhatsApp style)
  const handleOpenContactInfo = useCallback(
    (contact?: ContactInfoProfile | null) => {
      if (contact) {
        setSelectedContact(contact);
        setContactDrawerOpen(true);
      } else if (activeConversation && !activeConversation.isGroup) {
        const other =
          activeConversation.otherParticipant ||
          activeConversation.participants.find((p) => p.employeeId !== currentUserId) ||
          activeConversation.participants[0];

        if (other) {
          setSelectedContact({
            id: other.employeeId,
            employeeId: other.employeeId,
            name: other.name,
            email: other.email,
            department: other.department,
            designation: other.designation,
            avatarUrl: other.avatarUrl || activeConversation.avatarUrl,
            isOnline: other.isOnline,
            lastSeen: other.lastSeen,
          });
          setContactDrawerOpen(true);
        }
      }
    },
    [activeConversation, currentUserId]
  );

  const handleCloseContactInfo = useCallback(() => {
    setContactDrawerOpen(false);
  }, []);

  // Real-time dynamic avatar synchronization across conversation list, chat window, and drawers
  useEffect(() => {
    const handleAvatarSync = (e: Event) => {
      const customEvt = e as CustomEvent<{ employeeId: string; avatarUrl: string | null }>;
      if (!customEvt.detail?.employeeId) return;
      const { employeeId, avatarUrl } = customEvt.detail;

      // 1. Update conversations
      setConversations((prev) =>
        prev.map((c) => {
          let updated = false;
          let newAvatarUrl = c.avatarUrl;
          if (
            !c.isGroup &&
            (c.otherParticipant?.employeeId === employeeId ||
              c.participants.some(
                (p) => p.employeeId === employeeId && p.employeeId !== currentUserId
              ))
          ) {
            newAvatarUrl = avatarUrl;
            updated = true;
          }
          const newParticipants = c.participants.map((p) => {
            if (p.employeeId === employeeId) {
              updated = true;
              return { ...p, avatarUrl };
            }
            return p;
          });

          const newOther =
            c.otherParticipant && c.otherParticipant.employeeId === employeeId
              ? { ...c.otherParticipant, avatarUrl }
              : c.otherParticipant;

          return updated
            ? {
                ...c,
                avatarUrl: newAvatarUrl,
                participants: newParticipants,
                otherParticipant: newOther,
              }
            : c;
        })
      );

      // 2. Update message bubbles
      setMessages((prev) =>
        prev.map((m) =>
          m.senderId === employeeId ? { ...m, senderAvatarUrl: avatarUrl } : m
        )
      );

      // 3. Update active contact drawer if open
      setSelectedContact((prev) => {
        if (!prev) return null;
        if (prev.employeeId === employeeId || prev.id === employeeId) {
          return { ...prev, avatarUrl };
        }
        return prev;
      });
    };

    window.addEventListener("be_avatar_updated", handleAvatarSync);
    return () => window.removeEventListener("be_avatar_updated", handleAvatarSync);
  }, [currentUserId]);

  return (
    <PermissionGuard product="CHAT" moduleKey="messaging">
    <div className="relative h-full w-full rounded-[24px] sm:rounded-[28px] lg:rounded-[32px] bg-white/75 backdrop-blur-2xl border border-white/80 shadow-[0_12px_40px_rgba(0,0,0,0.03)] overflow-hidden flex flex-row min-h-0">
      {/* Ambient background blur */}
      <div className="pointer-events-none absolute -left-20 -top-20 w-80 h-80 rounded-full bg-[#ACCAD5]/25 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 -bottom-20 w-80 h-80 rounded-full bg-[#F0944D]/15 blur-3xl" />

      {/* Left Pane: Conversations List */}
      <div
        className={`${
          showMobileChat ? "hidden md:flex" : "flex"
        } w-full md:w-auto h-full shrink-0 z-10`}
      >
        <ConversationList
          conversations={conversations}
          activeId={activeId}
          onSelect={handleSelectConversation}
          onOpenNewGroup={() => setGroupModalOpen(true)}
          onStartDM={handleStartDM}
          colleagues={initialColleagues}
          isSuperAdmin={isSuperAdmin}
          chatMode={chatMode}
          onModeChange={handleModeChange}
          auditConversations={auditConversations}
          isLoadingAudit={isLoadingAudit}
          auditTypeFilter={auditTypeFilter}
          onAuditTypeFilterChange={setAuditTypeFilter}
          auditDepartmentFilter={auditDepartmentFilter}
          onAuditDepartmentFilterChange={setAuditDepartmentFilter}
          auditSearch={auditSearch}
          onAuditSearchChange={setAuditSearch}
          departmentsList={departmentsList}
        />
      </div>

      {/* Right Pane: Active Chat Window */}
      <div
        className={`${
          showMobileChat ? "flex" : "hidden md:flex"
        } flex-1 h-full z-10 flex-col overflow-hidden min-h-0`}
      >
        <ChatWindow
          conversation={activeConversation}
          messages={messages}
          currentUserId={currentUserId}
          onSendMessage={handleSendMessage}
          onOpenAddMembers={() => setAddMembersModalOpen(true)}
          canAddMembers={Boolean(
            activeConversation?.isGroup &&
              (isSuperAdmin ||
                activeConversation.participants.some(
                  (p) =>
                    p.employeeId === currentUserId &&
                    (p.role === "ADMIN" ||
                      (activeConversation.sendMessagePermission === "ALL_MEMBERS" &&
                        p.canSendMessages !== false))
                ))
          )}
          onOpenInfo={() => {
            if (activeConversation?.isGroup) {
              setInfoDrawerOpen(true);
            } else {
              handleOpenContactInfo();
            }
          }}
          onOpenContactInfo={() => handleOpenContactInfo()}
          onOpenLightbox={handleOpenLightbox}
          onBackMobile={() => setShowMobileChat(false)}
          onCloseChat={handleCloseChat}
          isLoadingMessages={isLoadingMessages}
          onToggleReaction={handleToggleReaction}
          onDeleteConversation={isSuperAdmin ? handleDeleteConversation : undefined}
          onDeleteMessage={isSuperAdmin ? handleDeleteMessage : undefined}
          canDeleteChat={isSuperAdmin}
          isOversightMode={chatMode === "ALL_ORG_CHATS"}
          isAiThinking={isAiThinking}
          onTriggerTestReport={handleTriggerTestReport}
          onRenameGroup={handleRenameGroup}
        />
      </div>

      {/* New Group Modal */}
      <NewGroupModal
        isOpen={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        onGroupCreated={handleGroupCreated}
      />

      {/* Add Group Members Modal */}
      {activeConversation && activeConversation.isGroup && (
        <AddGroupMembersModal
          isOpen={addMembersModalOpen}
          onClose={() => setAddMembersModalOpen(false)}
          conversationId={activeConversation.id}
          conversationName={activeConversation.name}
          existingParticipantIds={activeConversation.participants.map(
            (p) => p.employeeId
          )}
          onMembersAdded={async () => {
            await Promise.all([
              fetchConversations(),
              fetchMessages(activeConversation.id, true),
            ]);
          }}
        />
      )}

      {/* Group Info Drawer */}
      {activeConversation && activeConversation.isGroup && (
        <GroupInfoDrawer
          isOpen={infoDrawerOpen}
          onClose={() => setInfoDrawerOpen(false)}
          conversationName={activeConversation.name}
          isGroup={activeConversation.isGroup}
          avatarUrl={activeConversation.avatarUrl}
          sendMessagePermission={activeConversation.sendMessagePermission}
          participants={activeConversation.participants}
          currentUserId={currentUserId}
          conversationId={activeConversation.id}
          onLeaveGroup={handleLeaveGroup}
          onUpdateGroupPermission={handleUpdateGroupPermission}
          onUpdateMemberPermission={handleUpdateMemberPermission}
          onUpdateGroupAvatar={handleUpdateGroupAvatar}
          isGroupCreator={Boolean(
            activeConversation.isGroup && activeConversation.createdById === currentUserId
          )}
          onRenameGroup={(newName) => handleRenameGroup(activeConversation.id, newName)}
          onSelectMember={(p) => handleOpenContactInfo(p)}
          canAddMembers={Boolean(
            isSuperAdmin ||
              activeConversation.participants.some(
                (p) =>
                  p.employeeId === currentUserId &&
                  (p.role === "ADMIN" ||
                    (activeConversation.sendMessagePermission === "ALL_MEMBERS" &&
                      p.canSendMessages !== false))
              )
          )}
          onOpenAddMembers={() => {
            setInfoDrawerOpen(false);
            setAddMembersModalOpen(true);
          }}
          onOpenLightbox={handleOpenLightbox}
        />
      )}

      {/* WhatsApp-Style Contact Info Drawer */}
      <ContactInfoDrawer
        isOpen={contactDrawerOpen}
        onClose={handleCloseContactInfo}
        contact={selectedContact}
        messages={messages}
        currentUserId={currentUserId}
        onOpenLightbox={(photoUrl, title, subtitle, canEdit) =>
          handleOpenLightbox(
            photoUrl,
            title,
            subtitle,
            canEdit,
            canEdit ? handleSelfPhotoUpload : undefined,
            canEdit ? handleSelfPhotoRemove : undefined
          )
        }
        onStartDM={handleStartDM}
      />

      {/* Full-Screen Photo Lightbox Modal */}
      <PhotoLightboxModal
        isOpen={lightboxState.isOpen}
        onClose={handleCloseLightbox}
        photoUrl={lightboxState.photoUrl}
        title={lightboxState.title}
        subtitle={lightboxState.subtitle}
        canEdit={lightboxState.canEdit}
        onUploadPhoto={lightboxState.onUpload}
        onRemovePhoto={lightboxState.onRemove}
      />
    </div>
    </PermissionGuard>
  );
}
