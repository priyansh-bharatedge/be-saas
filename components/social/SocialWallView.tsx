"use client";

import { useState, useTransition } from "react";
import {
  SerializedSocialPost,
  getSocialPostsAction,
  createSocialPostAction,
  updateSocialPostAction,
  togglePinSocialPostAction,
  deleteSocialPostAction,
  toggleSocialReactionAction,
  addSocialCommentAction,
  deleteSocialCommentAction,
} from "@/lib/actions/social";
import {
  Pin,
  PinOff,
  ImagePlus,
  Send,
  Trash2,
  Edit3,
  MessageCircle,
  Sparkles,
  X,
  FileText,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import ConfirmationModal from "@/components/ui/confirmation-modal";
import { toast } from "sonner";

interface SocialWallViewProps {
  initialPosts: SerializedSocialPost[];
  canManagePosts: boolean;
  currentUserId: string;
}

const QUICK_REACTIONS = [
  { emoji: "👍", label: "Like" },
  { emoji: "🎉", label: "Celebrate" },
  { emoji: "❤️", label: "Heart" },
  { emoji: "👏", label: "Clap" },
];

export default function SocialWallView({
  initialPosts,
  canManagePosts,
}: SocialWallViewProps) {
  const [posts, setPosts] = useState<SerializedSocialPost[]>(initialPosts);
  const [isPending, startTransition] = useTransition();

  // Composer / Editor State (HR Admin / Super Admin only)
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [composerContent, setComposerContent] = useState("");
  const [composerPinned, setComposerPinned] = useState(false);
  const [composerMedia, setComposerMedia] = useState<
    { url: string; fileName?: string; mimeType?: string }[]
  >([]);
  const [isUploading, setIsUploading] = useState(false);

  // Per-post comment draft & delete confirmation
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [postToDelete, setPostToDelete] = useState<SerializedSocialPost | null>(null);

  const refreshFeed = async () => {
    const res = await getSocialPostsAction();
    if (res.success && res.data) {
      setPosts(res.data.posts);
    }
  };

  const handleUploadMedia = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      const uploaded: { url: string; fileName?: string; mimeType?: string }[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("folder", "social-wall");

        const res = await fetch("/api/upload", { method: "POST", body: fd });
        const data = await res.json();
        if (res.ok && data.success && data.url) {
          uploaded.push({
            url: data.url,
            fileName: data.fileName || file.name,
            mimeType: data.mimeType || file.type,
          });
        } else {
          toast.error(data.error || `Failed to upload ${file.name}`);
        }
      }
      if (uploaded.length > 0) {
        setComposerMedia((prev) => [...prev, ...uploaded]);
        toast.success(`Uploaded ${uploaded.length} media file(s).`);
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handlePublishOrUpdate = () => {
    if (!composerContent.trim()) {
      toast.error("Please write an announcement or message first.");
      return;
    }

    startTransition(async () => {
      const res = editingPostId
        ? await updateSocialPostAction({
            id: editingPostId,
            content: composerContent,
            mediaUrls: composerMedia,
            isPinned: composerPinned,
          })
        : await createSocialPostAction({
            content: composerContent,
            mediaUrls: composerMedia,
            isPinned: composerPinned,
          });

      if (res.success) {
        toast.success(editingPostId ? "Post updated!" : "Announcement posted to Social Wall!");
        setEditingPostId(null);
        setComposerContent("");
        setComposerPinned(false);
        setComposerMedia([]);
        await refreshFeed();
      } else {
        toast.error(res.error || "Failed to save post.");
      }
    });
  };

  const handleStartEdit = (post: SerializedSocialPost) => {
    setEditingPostId(post.id);
    setComposerContent(post.content);
    setComposerPinned(post.isPinned);
    setComposerMedia(post.mediaUrls || []);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleTogglePin = (postId: string) => {
    startTransition(async () => {
      const res = await togglePinSocialPostAction(postId);
      if (res.success) {
        toast.success(res.data?.isPinned ? "Post pinned to top." : "Post unpinned.");
        await refreshFeed();
      } else {
        toast.error(res.error || "Failed to toggle pin.");
      }
    });
  };

  const handleConfirmDeletePost = () => {
    if (!postToDelete) return;
    const id = postToDelete.id;
    startTransition(async () => {
      const res = await deleteSocialPostAction(id);
      if (res.success) {
        toast.success("Post removed from Social Wall.");
        setPostToDelete(null);
        setPosts((prev) => prev.filter((p) => p.id !== id));
      } else {
        toast.error(res.error || "Failed to delete post.");
      }
    });
  };

  const handleToggleReaction = (postId: string, emoji: string) => {
    startTransition(async () => {
      const res = await toggleSocialReactionAction({ postId, emoji });
      if (res.success) {
        await refreshFeed();
      } else {
        toast.error(res.error || "Failed to update reaction.");
      }
    });
  };

  const handleAddComment = (postId: string) => {
    const content = (commentDrafts[postId] || "").trim();
    if (!content) return;

    startTransition(async () => {
      const res = await addSocialCommentAction({ postId, content });
      if (res.success) {
        setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
        setExpandedComments((prev) => ({ ...prev, [postId]: true }));
        await refreshFeed();
      } else {
        toast.error(res.error || "Failed to post comment.");
      }
    });
  };

  const handleDeleteComment = (commentId: string) => {
    startTransition(async () => {
      const res = await deleteSocialCommentAction(commentId);
      if (res.success) {
        toast.success("Comment deleted.");
        await refreshFeed();
      } else {
        toast.error(res.error || "Failed to delete comment.");
      }
    });
  };

  const formatDateTime = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* HR Admin / HR HOD / Super Admin Post Composer */}
      {canManagePosts && (
        <div className="rounded-[32px] bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/90 dark:border-slate-800 shadow-[0_12px_40px_rgba(0,0,0,0.03)] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="h-9 w-9 rounded-2xl bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white flex items-center justify-center shadow-xs">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {editingPostId ? "Edit Social Wall Announcement" : "Share Organization Announcement"}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Visible to all employees across CRM, HRMS, and Support Desk
                </p>
              </div>
            </div>

            {editingPostId && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingPostId(null);
                  setComposerContent("");
                  setComposerPinned(false);
                  setComposerMedia([]);
                }}
                className="text-xs text-slate-500 rounded-full"
              >
                Cancel Edit
              </Button>
            )}
          </div>

          <Textarea
            placeholder="Share company milestones, shoutouts, event photos, or HR updates..."
            value={composerContent}
            onChange={(e) => setComposerContent(e.target.value)}
            className="min-h-[110px] rounded-2xl bg-slate-50/80 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 leading-relaxed resize-y"
          />

          {/* Attached Media Previews */}
          {composerMedia.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {composerMedia.map((m, idx) => {
                const isImage =
                  m.mimeType?.startsWith("image/") ||
                  /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(m.url);
                return (
                  <div
                    key={`${m.url}-${idx}`}
                    className="relative group rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {isImage ? (
                      <img
                        src={m.url}
                        alt={m.fileName || "Uploaded media"}
                        className="w-full h-28 object-cover"
                      />
                    ) : (
                      <div className="h-28 flex flex-col items-center justify-center p-3 text-center text-xs text-slate-600 dark:text-slate-300">
                        <FileText className="h-6 w-6 text-[#588594] mb-1" />
                        <span className="truncate w-full text-[11px]">
                          {m.fileName || "Attachment"}
                        </span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setComposerMedia((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-rose-600 transition-colors cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer transition-colors">
                {isUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F0944D]" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5 text-[#F0944D]" />
                )}
                <span>{isUploading ? "Uploading..." : "Add Photos / Media"}</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,video/*,.pdf"
                  disabled={isUploading}
                  onChange={(e) => {
                    handleUploadMedia(e.target.files);
                    e.target.value = "";
                  }}
                  className="hidden"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={composerPinned}
                  onChange={(e) => setComposerPinned(e.target.checked)}
                  className="rounded border-slate-300 text-[#F0944D] focus:ring-[#F0944D]"
                />
                <Pin className="h-3.5 w-3.5 text-[#F0944D]" />
                Pin to Top
              </label>
            </div>

            <Button
              onClick={handlePublishOrUpdate}
              disabled={isPending || isUploading || !composerContent.trim()}
              className="rounded-full bg-gradient-to-r from-[#588594] to-[#4A7280] hover:from-[#4A7280] hover:to-[#3D606C] text-white text-xs font-semibold px-6 shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              {isPending
                ? "Publishing..."
                : editingPostId
                ? "Update Post"
                : "Publish Post"}
            </Button>
          </div>
        </div>
      )}

      {/* Feed Stream */}
      {posts.length === 0 ? (
        <div className="rounded-[32px] bg-white/75 dark:bg-slate-900/75 border border-white/80 dark:border-slate-800 p-12 text-center space-y-2">
          <Sparkles className="h-8 w-8 text-[#ACCAD5] mx-auto" />
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Welcome to the BharatEdge Social Wall
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {canManagePosts
              ? "Publish your first announcement, team celebration, or milestone above!"
              : "No announcements posted yet. Check back soon for team celebrations and HR updates."}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {posts.map((post) => {
            const initials = post.authorName
              .split(" ")
              .map((n) => n[0])
              .slice(0, 2)
              .join("")
              .toUpperCase();
            const showComments =
              expandedComments[post.id] ?? post.comments.length <= 3;

            return (
              <article
                key={post.id}
                className={`rounded-[30px] bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border shadow-[0_10px_35px_rgba(0,0,0,0.03)] p-6 space-y-4 transition-all ${
                  post.isPinned
                    ? "border-[#F0944D]/50 ring-1 ring-[#F0944D]/20"
                    : "border-white/80 dark:border-slate-800"
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {post.authorAvatarUrl ? (
                      <img
                        src={post.authorAvatarUrl}
                        alt={post.authorName}
                        className="h-11 w-11 rounded-full object-cover border border-[#ACCAD5]/60"
                      />
                    ) : (
                      <div className="h-11 w-11 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white font-bold text-xs flex items-center justify-center shadow-2xs">
                        {initials}
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {post.authorName}
                        </span>
                        {post.isPinned && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950/50 border border-[#F0944D]/40 text-[#C66318] dark:text-[#F0944D] text-[10px] font-bold">
                            <Pin className="h-2.5 w-2.5" />
                            Pinned
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {post.authorDesignation} • {post.authorDepartment} •{" "}
                        {formatDateTime(post.createdAt)}
                      </div>
                    </div>
                  </div>

                  {canManagePosts && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleTogglePin(post.id)}
                        className="p-2 rounded-full text-slate-400 hover:text-[#F0944D] hover:bg-orange-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        title={post.isPinned ? "Unpin Post" : "Pin to Top"}
                      >
                        {post.isPinned ? (
                          <PinOff className="h-4 w-4" />
                        ) : (
                          <Pin className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartEdit(post)}
                        className="p-2 rounded-full text-slate-400 hover:text-[#588594] hover:bg-[#EBF3F6] dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        title="Edit Post"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPostToDelete(post)}
                        className="p-2 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        title="Delete Post"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Body Content */}
                <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {post.content}
                </div>

                {/* Media Grid */}
                {post.mediaUrls && post.mediaUrls.length > 0 && (
                  <div
                    className={`grid gap-2.5 ${
                      post.mediaUrls.length === 1
                        ? "grid-cols-1"
                        : "grid-cols-1 sm:grid-cols-2"
                    }`}
                  >
                    {post.mediaUrls.map((m, idx) => {
                      const isImage =
                        m.mimeType?.startsWith("image/") ||
                        /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(m.url);
                      if (isImage) {
                        return (
                          <a
                            key={`${m.url}-${idx}`}
                            href={m.url}
                            target="_blank"
                            rel="noreferrer"
                            className="block rounded-2xl overflow-hidden border border-slate-200/80 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          >
                            <img
                              src={m.url}
                              alt={m.fileName || "Post photo"}
                              className="w-full max-h-96 object-cover hover:scale-[1.01] transition-transform"
                            />
                          </a>
                        );
                      }
                      return (
                        <a
                          key={`${m.url}-${idx}`}
                          href={m.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-2.5 p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-[#588594] hover:underline"
                        >
                          <FileText className="h-4 w-4 shrink-0" />
                          <span className="truncate">{m.fileName || "View Attached File"}</span>
                        </a>
                      );
                    })}
                  </div>
                )}

                {/* Emoji Reaction Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_REACTIONS.map((item) => {
                      const stat = post.reactions.find((r) => r.emoji === item.emoji);
                      const count = stat?.count || 0;
                      const reacted = stat?.reactedByMe || false;

                      return (
                        <button
                          key={item.emoji}
                          type="button"
                          onClick={() => handleToggleReaction(post.id, item.emoji)}
                          title={
                            stat?.reactors.length
                              ? `${item.label}: ${stat.reactors.join(", ")}`
                              : item.label
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                            reacted
                              ? "bg-[#EBF3F6] dark:bg-sky-950/60 border-[#588594] text-[#274854] dark:text-[#ACCAD5]"
                              : "bg-slate-50 dark:bg-slate-800 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700"
                          }`}
                        >
                          <span>{item.emoji}</span>
                          {count > 0 && <span className="font-mono text-[11px]">{count}</span>}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedComments((prev) => ({
                        ...prev,
                        [post.id]: !showComments,
                      }))
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    {post.comments.length} Comment{post.comments.length === 1 ? "" : "s"}
                  </button>
                </div>

                {/* Comments Thread */}
                <div className="space-y-2.5 pt-2">
                  {showComments && post.comments.length > 0 && (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {post.comments.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-start justify-between gap-2.5 p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {c.authorName}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {c.authorDepartment} • {formatDateTime(c.createdAt)}
                              </span>
                            </div>
                            <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                              {c.content}
                            </p>
                          </div>
                          {c.canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteComment(c.id)}
                              className="p-1 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-slate-700 shrink-0 cursor-pointer"
                              title="Delete comment"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add Comment Input */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Write a comment or appreciation..."
                      value={commentDrafts[post.id] || ""}
                      onChange={(e) =>
                        setCommentDrafts((prev) => ({
                          ...prev,
                          [post.id]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleAddComment(post.id);
                        }
                      }}
                      className="flex-1 h-9 px-3.5 rounded-full bg-slate-50/90 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-[#588594]"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAddComment(post.id)}
                      disabled={isPending || !(commentDrafts[post.id] || "").trim()}
                      className="h-9 rounded-full px-4 text-xs font-semibold border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      Post
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        open={!!postToDelete}
        onOpenChange={(open) => !open && setPostToDelete(null)}
        title="Delete Social Wall Post"
        description="Are you sure you want to permanently remove this post along with its reactions and comments?"
        confirmLabel="Yes, Delete Post"
        cancelLabel="Cancel"
        isDestructive={true}
        isPending={isPending}
        onConfirm={handleConfirmDeletePost}
      />
    </div>
  );
}

