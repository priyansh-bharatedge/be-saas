"use client";

import { useState, useRef, useEffect, useMemo, KeyboardEvent } from "react";
import { SendHorizonal, Paperclip, X, Loader2, File, Image as ImageIcon, FileText, Smile, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmojiPickerPopover } from "./EmojiPickerPopover";
import type { ChatParticipantInfo } from "@/lib/actions/chat";

export interface StagedAttachment {
  url: string;
  name: string;
  size: number;
  mimeType: string;
  messageType: "IMAGE" | "DOCUMENT" | "FILE";
}

interface MessageComposerProps {
  conversationId: string;
  participants?: ChatParticipantInfo[];
  isGroup?: boolean;
  currentUserId?: string;
  canMentionEveryone?: boolean;
  onSendMessage: (payload: {
    content?: string;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentSize?: number;
    attachmentMimeType?: string;
    messageType?: "TEXT" | "IMAGE" | "DOCUMENT" | "FILE";
    attachments?: StagedAttachment[];
    mentions?: { mentionAll?: boolean; userIds?: string[] };
  }) => Promise<void>;
  disabled?: boolean;
}

interface MentionOption {
  id: string;
  name: string;
  subtitle: string;
  avatarUrl?: string | null;
  isEveryone?: boolean;
}

export function MessageComposer({
  conversationId,
  participants = [],
  isGroup = false,
  currentUserId,
  canMentionEveryone = false,
  onSendMessage,
  disabled = false,
}: MessageComposerProps) {
  const [text, setText] = useState("");
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number>(-1);
  const [highlightedMentionIdx, setHighlightedMentionIdx] = useState(0);
  const mentionedMapRef = useRef<Map<string, string>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const mentionCandidates = useMemo<MentionOption[]>(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const list: MentionOption[] = [];

    if (isGroup && canMentionEveryone && "everyone".includes(q)) {
      list.push({
        id: "__everyone__",
        name: "Everyone",
        subtitle: "Notify all members in this group",
        isEveryone: true,
      });
    }

    for (const p of participants) {
      if (currentUserId && p.employeeId === currentUserId) continue;
      const matches =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.designation || "").toLowerCase().includes(q) ||
        (p.department || "").toLowerCase().includes(q);
      if (matches) {
        list.push({
          id: p.employeeId,
          name: p.name,
          subtitle: `${p.designation} • ${p.department}`,
          avatarUrl: p.avatarUrl,
        });
      }
    }

    return list;
  }, [mentionQuery, isGroup, canMentionEveryone, participants, currentUserId]);

  useEffect(() => {
    setHighlightedMentionIdx(0);
  }, [mentionQuery, mentionCandidates.length]);

  // Reset mention state and auto-focus composer when switching conversations
  useEffect(() => {
    setMentionQuery(null);
    setMentionStartIndex(-1);
    mentionedMapRef.current.clear();
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [conversationId]);

  // WhatsApp-style: Clear staged attachments preview on cancel event
  useEffect(() => {
    const handleCancelAttachments = () => {
      setStagedAttachments([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
    };
    window.addEventListener("chat:cancel-attachments", handleCancelAttachments);
    return () => {
      window.removeEventListener("chat:cancel-attachments", handleCancelAttachments);
    };
  }, []);

  const handleInsertEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setText((prev) => prev + emoji);
      return;
    }

    const start = textarea.selectionStart ?? text.length;
    const end = textarea.selectionEnd ?? text.length;
    const nextText = text.substring(0, start) + emoji + text.substring(end);
    setText(nextText);

    // Keep textarea focused and place cursor immediately after inserted emoji
    setTimeout(() => {
      textarea.focus();
      const newCursorPos = start + emoji.length;
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 10);
  };

  const updateMentionTrigger = (val: string, cursorPos: number | null) => {
    if (participants.length === 0) {
      setMentionQuery(null);
      setMentionStartIndex(-1);
      return;
    }
    const pos = cursorPos ?? val.length;
    const beforeCursor = val.slice(0, pos);
    const match = beforeCursor.match(/(?:^|\s)@([^@\n]{0,30})$/);
    if (match && match.index !== undefined) {
      const atOffset = beforeCursor.lastIndexOf("@");
      setMentionQuery(match[1]);
      setMentionStartIndex(atOffset);
    } else {
      setMentionQuery(null);
      setMentionStartIndex(-1);
    }
  };

  const handleInsertMention = (option: MentionOption) => {
    const textarea = textareaRef.current;
    const cursorPos = textarea?.selectionStart ?? text.length;
    const startIdx = mentionStartIndex >= 0 ? mentionStartIndex : text.lastIndexOf("@", cursorPos);
    if (startIdx < 0) return;

    const inserted = `@${option.name} `;
    const nextText = text.slice(0, startIdx) + inserted + text.slice(cursorPos);
    setText(nextText);
    if (!option.isEveryone) {
      mentionedMapRef.current.set(option.id, option.name);
    }
    setMentionQuery(null);
    setMentionStartIndex(-1);

    setTimeout(() => {
      if (textarea) {
        textarea.focus();
        const nextPos = startIdx + inserted.length;
        textarea.setSelectionRange(nextPos, nextPos);
      }
    }, 10);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionCandidates.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedMentionIdx((prev) => (prev + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedMentionIdx(
          (prev) => (prev - 1 + mentionCandidates.length) % mentionCandidates.length
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const chosen = mentionCandidates[highlightedMentionIdx] || mentionCandidates[0];
        if (chosen) handleInsertMention(chosen);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionQuery(null);
        setMentionStartIndex(-1);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setIsUploading(true);
    setUploadStatus(files.length === 1 ? "Uploading file..." : `Uploading ${files.length} files...`);

    try {
      const uploadPromises = files.map(async (file) => {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("conversationId", conversationId);

        const res = await fetch("/api/chat/upload", {
          method: "POST",
          body: formData,
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || `Upload failed for ${file.name}`);
        }

        return {
          url: data.url as string,
          name: data.fileName as string,
          size: data.fileSize as number,
          mimeType: data.mimeType as string,
          messageType: data.messageType as "IMAGE" | "DOCUMENT" | "FILE",
        };
      });

      const uploadedResults = await Promise.all(uploadPromises);
      setStagedAttachments((prev) => [...prev, ...uploadedResults]);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to upload file(s).");
    } finally {
      setIsUploading(false);
      setUploadStatus(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemoveStaged = (indexToRemove: number) => {
    setStagedAttachments((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if (!trimmed && stagedAttachments.length === 0) return;
    if (isSending || isUploading) return;

    const attachmentsToSend = [...stagedAttachments];
    const firstAtt = attachmentsToSend[0];
    const lowerTrimmed = trimmed.toLowerCase();
    const mentionAll = /@everyone\b/i.test(trimmed);
    const mentionedIds: string[] = [];
    mentionedMapRef.current.forEach((name, empId) => {
      if (lowerTrimmed.includes(`@${name.toLowerCase()}`)) {
        mentionedIds.push(empId);
      }
    });

    // Clear composer immediately so user can keep typing without losing focus
    setText("");
    setStagedAttachments([]);
    setIsEmojiPickerOpen(false);
    setMentionQuery(null);
    setMentionStartIndex(-1);
    mentionedMapRef.current.clear();
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });

    setIsSending(true);
    try {
      await onSendMessage({
        content: trimmed || undefined,
        attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
        attachmentUrl: firstAtt?.url,
        attachmentName: firstAtt?.name,
        attachmentSize: firstAtt?.size,
        attachmentMimeType: firstAtt?.mimeType,
        mentions:
          mentionAll || mentionedIds.length > 0
            ? { mentionAll, userIds: mentionedIds }
            : undefined,
        messageType:
          firstAtt?.messageType === "IMAGE"
            ? "IMAGE"
            : firstAtt?.messageType === "DOCUMENT"
            ? "DOCUMENT"
            : firstAtt
            ? "FILE"
            : "TEXT",
      });
    } catch (err) {
      console.error(err);
    } finally {
      setIsSending(false);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  };

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setText(val);
    updateMentionTrigger(val, e.target.selectionStart);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const canSend =
    !disabled &&
    !isUploading &&
    (Boolean(text.trim()) || stagedAttachments.length > 0);

  return (
    <div className="relative px-4 py-3 bg-white border-t border-slate-200/80 shrink-0">
      {/* WhatsApp-Style @ Mention Autocomplete Popover */}
      {mentionQuery !== null && mentionCandidates.length > 0 && (
        <div className="absolute bottom-full left-3 right-3 sm:left-4 sm:right-auto sm:w-80 mb-2 z-50 bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
          {mentionCandidates.map((opt, idx) => {
            const isHighlighted = idx === highlightedMentionIdx;
            return (
              <button
                key={opt.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleInsertMention(opt);
                }}
                onMouseEnter={() => setHighlightedMentionIdx(idx)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors cursor-pointer ${
                  isHighlighted ? "bg-orange-50/90" : "hover:bg-slate-50"
                }`}
              >
                {opt.isEveryone ? (
                  <div className="w-7 h-7 rounded-full bg-orange-100 text-[#D97724] flex items-center justify-center shrink-0">
                    <Users className="w-3.5 h-3.5" />
                  </div>
                ) : (
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white flex items-center justify-center font-bold text-[10px] shrink-0 overflow-hidden">
                    {opt.avatarUrl ? (
                      <img
                        src={opt.avatarUrl}
                        alt={opt.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      opt.name.charAt(0).toUpperCase()
                    )}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    @{opt.name}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">{opt.subtitle}</div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {/* Uploading Progress Indicator */}
      {isUploading && (
        <div className="mb-2 px-3 py-1.5 rounded-xl bg-[#EBF3F6] border border-[#ACCAD5]/50 flex items-center gap-2 text-xs text-[#3D6472] animate-in fade-in">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#588594]" />
          <span>{uploadStatus || "Uploading attachments..."}</span>
        </div>
      )}

      {/* Multiple Staged Attachments Preview Carousel / Chips */}
      {stagedAttachments.length > 0 && (
        <div
          data-staged-attachments="true"
          className="mb-2 flex flex-wrap gap-2 max-h-32 overflow-y-auto p-1 animate-in fade-in"
        >
          {stagedAttachments.map((att, idx) => {
            const isImg = att.messageType === "IMAGE" || att.mimeType.startsWith("image/");
            return (
              <div
                key={idx}
                className="group relative flex items-center gap-2 p-1.5 pr-2 rounded-xl bg-white border border-slate-200 shadow-2xs text-xs max-w-[220px]"
              >
                {isImg ? (
                  <img
                    src={att.url}
                    alt={att.name}
                    className="w-7 h-7 rounded-lg object-cover border border-slate-200/80 shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-lg bg-[#EBF3F6] border border-[#ACCAD5]/40 flex items-center justify-center shrink-0">
                    <FileText className="h-3.5 w-3.5 text-[#588594]" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-800 text-[11px] truncate">
                    {att.name}
                  </p>
                  <p className="text-[9px] text-slate-400 font-mono">
                    {formatSize(att.size)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveStaged(idx)}
                  className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                  title="Remove this attachment"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Input Row */}
      <div className="flex items-center gap-2.5">
        {/* Hidden File Input with 'multiple' enabled */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileSelect}
          className="hidden"
          accept="image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain,text/csv,application/zip"
        />

        {/* Paperclip Button */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled || isUploading || isSending}
          className="h-10 w-10 rounded-2xl text-slate-500 hover:text-[#588594] hover:bg-[#EBF3F6]/80 shrink-0 transition-colors"
          title="Attach photos, documents, or spreadsheets (supports multiple files)"
        >
          {isUploading ? (
            <Loader2 className="h-5 w-5 animate-spin text-[#588594]" />
          ) : (
            <Paperclip className="h-5 w-5" />
          )}
        </Button>

        {/* Emoji Picker Button & Popover */}
        <div className="relative shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setIsEmojiPickerOpen((prev) => !prev)}
            disabled={disabled}
            className={`h-10 w-10 rounded-2xl shrink-0 transition-colors ${
              isEmojiPickerOpen
                ? "text-[#588594] bg-[#EBF3F6]"
                : "text-slate-500 hover:text-[#588594] hover:bg-[#EBF3F6]/80"
            }`}
            title="Insert emoji"
          >
            <Smile className="h-5 w-5" />
          </Button>

          <EmojiPickerPopover
            isOpen={isEmojiPickerOpen}
            onClose={() => setIsEmojiPickerOpen(false)}
            onSelectEmoji={handleInsertEmoji}
            position="top-left"
            title="Emojis"
          />
        </div>

        {/* Textarea */}
        <div className="flex-1 rounded-2xl bg-slate-50/90 border border-slate-200/90 focus-within:border-[#F0944D] focus-within:ring-2 focus-within:ring-[#F0944D]/20 focus-within:bg-white transition-all overflow-hidden px-3 py-1.5 flex items-center">
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            placeholder="Type a message... (Shift+Enter for new line)"
            className="w-full bg-transparent px-1 py-1 text-xs text-slate-900 placeholder:text-slate-400 resize-none focus:outline-none max-h-28 overflow-y-auto"
          />
        </div>

        {/* Send Button (Icon-Only Circle) */}
        <button
          type="button"
          aria-label="Send message"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleSubmit}
          disabled={!canSend || isSending}
          className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center p-0 transition-all duration-150 ${
            canSend || isSending
              ? "bg-gradient-to-r from-[#F0944D] to-[#E57F35] hover:from-[#E57F35] hover:to-[#D96E24] text-white shadow-sm shadow-orange-500/25 hover:shadow-md hover:shadow-orange-500/30 active:scale-95 cursor-pointer"
              : "bg-slate-100 text-slate-400 border border-slate-200/80 cursor-default"
          }`}
          title="Send message (Enter)"
        >
          {isSending ? (
            <Loader2 className="w-[18px] h-[18px] animate-spin" />
          ) : (
            <SendHorizonal className="w-[18px] h-[18px] stroke-[2.2]" />
          )}
        </button>
      </div>
    </div>
  );
}
