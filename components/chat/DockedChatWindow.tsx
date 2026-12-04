"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Minus,
  X,
  Maximize2,
  Send,
  Paperclip,
  Loader2,
  Sparkles,
  FileText,
  Download,
  Users,
  Bot,
} from "lucide-react";
import type { ConversationSummary, MessageItem } from "@/lib/actions/chat";
import { toast } from "sonner";

interface DockedChatWindowProps {
  conversation: ConversationSummary;
  currentUserId: string;
  isSuperAdmin: boolean;
  minimized: boolean;
  onToggleMinimize: () => void;
  onClose: () => void;
  onRefreshConversations: () => void;
}

interface StagedFile {
  url: string;
  name: string;
  size: number;
  mimeType: string;
  messageType: "IMAGE" | "DOCUMENT" | "FILE";
}

function getInitials(name: string): string {
  const parts = (name || "U").trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (parts[0]?.slice(0, 2) || "U").toUpperCase();
}

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "";
  }
}

export function DockedChatWindow({
  conversation,
  currentUserId,
  isSuperAdmin,
  minimized,
  onToggleMinimize,
  onClose,
  onRefreshConversations,
}: DockedChatWindowProps) {
  const router = useRouter();
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [text, setText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [stagedFile, setStagedFile] = useState<StagedFile | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const markedReadRef = useRef(false);
  const minimizedRef = useRef(minimized);
  minimizedRef.current = minimized;
  const unreadCountRef = useRef(conversation.unreadCount);
  unreadCountRef.current = conversation.unreadCount;
  const messagesAbortRef = useRef<AbortController | null>(null);

  const isAiChat = Boolean(conversation.isAiAgent);

  const markAsRead = useCallback(async () => {
    try {
      await fetch("/api/chat/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: conversation.id }),
      });
      onRefreshConversations();
    } catch {
      // Ignore silent read error
    }
  }, [conversation.id, onRefreshConversations]);

  const fetchMessages = useCallback(
    async (initial = false) => {
      messagesAbortRef.current?.abort();
      const controller = new AbortController();
      messagesAbortRef.current = controller;

      if (initial) setIsLoading(true);
      try {
        const res = await fetch(
          `/api/chat/messages?conversationId=${encodeURIComponent(conversation.id)}&limit=45`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (controller.signal.aborted) return;

        if (data.success && Array.isArray(data.messages)) {
          setMessages((prev) =>
            JSON.stringify(prev) === JSON.stringify(data.messages) ? prev : data.messages
          );
          if (!minimizedRef.current && (!markedReadRef.current || unreadCountRef.current > 0)) {
            markedReadRef.current = true;
            markAsRead();
          }
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") return;
        // Silent background fetch failure
      } finally {
        if (initial && !controller.signal.aborted) setIsLoading(false);
      }
    },
    [conversation.id, markAsRead]
  );

  useEffect(() => {
    fetchMessages(true);
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (!minimizedRef.current) fetchMessages(false);
    }, 5000);
    return () => {
      clearInterval(interval);
      messagesAbortRef.current?.abort();
    };
  }, [fetchMessages]);

  useEffect(() => {
    if (!minimized) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, minimized]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("conversationId", conversation.id);

      const res = await fetch("/api/chat/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Failed to upload attachment.");
        return;
      }

      setStagedFile({
        url: data.url,
        name: data.fileName,
        size: data.fileSize,
        mimeType: data.mimeType,
        messageType: data.messageType === "IMAGE" ? "IMAGE" : data.messageType === "DOCUMENT" ? "DOCUMENT" : "FILE",
      });
    } catch {
      toast.error("Upload failed. Please try again.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed && !stagedFile) return;
    if (isSending) return;

    // Enforce RBAC isolation if somehow mounted for AI without SUPER_ADMIN
    if (isAiChat && !isSuperAdmin) {
      toast.error("BharatEdge AI Copilot is restricted to Super Administrators.");
      return;
    }

    setIsSending(true);
    const pendingContent = trimmed;
    const pendingFile = stagedFile;
    setText("");
    setStagedFile(null);

    if (isAiChat) {
      const tempId = `temp-ai-${Date.now()}`;
      const optimisticUser: MessageItem = {
        id: tempId,
        conversationId: conversation.id,
        senderId: currentUserId,
        senderName: "You",
        senderInitials: "YO",
        content: pendingContent,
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
      setMessages((prev) => [...prev, optimisticUser]);

      try {
        const res = await fetch("/api/ai-agent/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: pendingContent,
            conversationId: conversation.id,
          }),
        });
        const data = await res.json();
        if (data.success && data.data) {
          const userMsg: MessageItem = {
            id: data.data.userMessage.id,
            conversationId: conversation.id,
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
            conversationId: conversation.id,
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
          onRefreshConversations();
        } else {
          toast.error(data.error || "BharatEdge AI failed to respond.");
        }
      } catch {
        toast.error("Network error contacting BharatEdge AI.");
      } finally {
        setIsSending(false);
      }
      return;
    }

    const tempId = `temp-${Date.now()}`;
    const optimisticMsg: MessageItem = {
      id: tempId,
      conversationId: conversation.id,
      senderId: currentUserId,
      senderName: "You",
      senderInitials: "YO",
      content: pendingContent || null,
      messageType: pendingFile ? pendingFile.messageType : "TEXT",
      attachmentUrl: pendingFile?.url || null,
      attachmentName: pendingFile?.name || null,
      attachmentSize: pendingFile?.size || null,
      attachmentMimeType: pendingFile?.mimeType || null,
      createdAt: new Date().toISOString(),
      isSelf: true,
      status: "SENT",
      reactions: [],
    };
    setMessages((prev) => [...prev, optimisticMsg]);

    try {
      const res = await fetch("/api/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: conversation.id,
          content: pendingContent || undefined,
          messageType: pendingFile ? pendingFile.messageType : "TEXT",
          attachmentUrl: pendingFile?.url,
          attachmentName: pendingFile?.name,
          attachmentSize: pendingFile?.size,
          attachmentMimeType: pendingFile?.mimeType,
        }),
      });
      const data = await res.json();
      if (data.success && data.message) {
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...data.message, isSelf: true } : m))
        );
        onRefreshConversations();
      } else {
        toast.error(data.error || "Failed to send message.");
      }
    } catch {
      toast.error("Network error sending message.");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 24, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.96 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className="w-[320px] sm:w-[340px] flex flex-col rounded-t-2xl border border-b-0 border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-[#0E131F]/95 backdrop-blur-xl shadow-[0_-4px_32px_rgba(15,23,42,0.14)] dark:shadow-[0_-4px_36px_rgba(0,0,0,0.55)] overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div
        onClick={onToggleMinimize}
        className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer select-none border-b border-slate-200/70 dark:border-slate-800/80 bg-gradient-to-r from-slate-50/90 to-white/90 dark:from-[#131B2E]/95 dark:to-[#0E131F]/95 hover:from-slate-100/80 dark:hover:from-[#172137] transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            {isAiChat ? (
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#F0944D] to-[#D97706] text-white flex items-center justify-center shadow-sm">
                <Bot className="w-4 h-4" />
              </div>
            ) : conversation.avatarUrl ? (
              <img
                src={conversation.avatarUrl}
                alt={conversation.name}
                className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#ACCAD5]/35 dark:bg-[#ACCAD5]/20 text-slate-800 dark:text-slate-100 font-semibold text-xs flex items-center justify-center border border-[#ACCAD5]/50">
                {conversation.isGroup ? (
                  <Users className="w-4 h-4 text-[#C66318] dark:text-[#F0944D]" />
                ) : (
                  getInitials(conversation.name)
                )}
              </div>
            )}
            {conversation.isOnline && !isAiChat && (
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0E131F]" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                {conversation.name}
              </p>
              {isAiChat && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-[#F0944D]/15 text-[#C66318] dark:text-[#F0944D]">
                  <Sparkles className="w-2.5 h-2.5" /> AI
                </span>
              )}
              {conversation.unreadCount > 0 && minimized && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-[#F0944D] text-white">
                  {conversation.unreadCount}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isAiChat
                ? "Executive Copilot"
                : conversation.isOnline
                ? "Active now"
                : conversation.subtitle}
            </p>
          </div>
        </div>

        <div
          className="flex items-center gap-0.5 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title="Pop out to full Team Chat"
            onClick={() => router.push(`/chat?c=${encodeURIComponent(conversation.id)}`)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={minimized ? "Expand" : "Minimize"}
            onClick={onToggleMinimize}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Close chat"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Expandable Body */}
      <AnimatePresence initial={false}>
        {!minimized && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 390, opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="flex flex-col overflow-hidden"
          >
            {/* Message Thread */}
            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 bg-slate-50/50 dark:bg-[#090D16]/60">
              {isLoading ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#F0944D]" />
                  <span>Loading messages...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4">
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    No messages yet
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                    {isAiChat
                      ? "Ask BharatEdge AI about live revenue, deals, or attendance."
                      : `Start a quick conversation with ${conversation.name}.`}
                  </p>
                </div>
              ) : (
                messages
                  .filter((m) => !m.isDeleted)
                  .map((msg) => {
                    const isSelf = msg.isSelf || msg.senderId === currentUserId;
                    const primaryAttachment =
                      msg.attachments && msg.attachments.length > 0
                        ? msg.attachments[0]
                        : msg.attachmentUrl
                        ? {
                            url: msg.attachmentUrl,
                            name: msg.attachmentName || "Attachment",
                            size: msg.attachmentSize || 0,
                            mimeType: msg.attachmentMimeType || "",
                            messageType: msg.messageType,
                          }
                        : null;

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isSelf ? "items-end" : "items-start"}`}
                      >
                        {!isSelf && conversation.isGroup && (
                          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5 px-1">
                            {msg.senderName}
                          </span>
                        )}
                        <div
                          className={`max-w-[85%] rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed shadow-xs ${
                            isSelf
                              ? "bg-[#F0944D] text-white rounded-br-sm"
                              : "bg-white dark:bg-[#172033] text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/70 rounded-bl-sm"
                          }`}
                        >
                          {primaryAttachment && (
                            <div className="mb-1.5">
                              {primaryAttachment.messageType === "IMAGE" ? (
                                <a
                                  href={primaryAttachment.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="block rounded-lg overflow-hidden border border-black/10"
                                >
                                  <img
                                    src={primaryAttachment.url}
                                    alt={primaryAttachment.name}
                                    className="max-h-40 w-auto object-cover"
                                  />
                                </a>
                              ) : (
                                <a
                                  href={primaryAttachment.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                                    isSelf
                                      ? "bg-white/20 text-white hover:bg-white/30"
                                      : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80"
                                  }`}
                                >
                                  <FileText className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate max-w-[160px]">
                                    {primaryAttachment.name}
                                  </span>
                                  <Download className="w-3 h-3 shrink-0 opacity-80" />
                                </a>
                              )}
                            </div>
                          )}

                          {msg.content && (
                            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 px-1">
                          {formatShortTime(msg.createdAt)}
                        </span>
                      </div>
                    );
                  })
              )}

              {isAiChat && isSending && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F0944D]" />
                  <span>BharatEdge AI is analyzing live data...</span>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Staged Attachment Pill */}
            {stagedFile && (
              <div className="px-3 py-1.5 border-t border-slate-200/70 dark:border-slate-800 bg-orange-50/70 dark:bg-slate-800/60 flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 min-w-0 text-slate-700 dark:text-slate-200">
                  <FileText className="w-3.5 h-3.5 text-[#F0944D] shrink-0" />
                  <span className="truncate">{stagedFile.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStagedFile(null)}
                  className="text-slate-400 hover:text-rose-500 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Composer */}
            <div className="p-2.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0E131F] flex items-end gap-1.5">
              {!isAiChat && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploading || isSending}
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach file or image (R2)"
                    className="p-2 rounded-xl text-slate-500 hover:text-[#F0944D] dark:text-slate-400 dark:hover:text-[#F0944D] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                  >
                    {isUploading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Paperclip className="w-4 h-4" />
                    )}
                  </button>
                </>
              )}

              <textarea
                rows={1}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder={isAiChat ? "Ask BharatEdge AI..." : "Write a message..."}
                className="flex-1 resize-none rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#141B2D] px-3 py-1.5 text-[12.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#F0944D] max-h-24"
              />

              <button
                type="button"
                disabled={isSending || isUploading || (!text.trim() && !stagedFile)}
                onClick={handleSend}
                title="Send message"
                className="p-2 rounded-xl bg-[#F0944D] hover:bg-[#e08239] text-white shadow-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                {isSending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

