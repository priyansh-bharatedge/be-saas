"use client";

import { useMemo, useState, useTransition } from "react";
import { SerializedSocialPost } from "@/lib/actions/social";
import {
  SOCIAL_REACTIONS,
  formatSocialIstTimestamp,
} from "@/lib/hrms/social-helpers";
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
  Megaphone,
  Users,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import ConfirmationModal from "@/components/ui/confirmation-modal";
import { openDocumentPreview } from "@/components/modals/DocumentPreviewModal";
import { toast } from "sonner";

interface SocialWallViewProps {
  initialPosts: SerializedSocialPost[];
  canManagePosts: boolean;
  currentUserId: string;
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export default function SocialWallView({
  initialPosts,
  canManagePosts,
  currentUserId,
}: SocialWallViewProps) {
  const [posts, setPosts] = useState<SerializedSocialPost[]>(initialPosts);
  const [isPending, startTransition] = useTransition();

  // Open Composer State (Available to ALL active employees; Pin & Official Announcement restricted to HR/Super Admin)
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [composerContent, setComposerContent] = useState("");
  const [composerPinned, setComposerPinned] = useState(false);
  const [composerAnnouncement, setComposerAnnouncement] = useState(false);
  const [composerMedia, setComposerMedia] = useState<
    { url: string; fileName?: string; mimeType?: string }[]
  >([]);
  const [isUploading, setIsUploading] = useState(false);

  // Per-post comment draft, reaction popover & delete confirmation
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [openReactorKey, setOpenReactorKey] = useState<string | null>(null);
  const [postToDelete, setPostToDelete] = useState<SerializedSocialPost | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; alt: string } | null>(null);
  const [carouselIndexByPost, setCarouselIndexByPost] = useState<Record<string, number>>({});
  const [feedFilter, setFeedFilter] = useState<"ALL" | "PINNED" | "ANNOUNCEMENTS">("ALL");

  const {
    pinnedPosts,
    announcementPosts,
    filteredPosts,
  } = useMemo(() => {
    const pinned = posts.filter((p) => p.isPinned);
    const announcements = posts.filter((p) => p.isAnnouncement);
    const filtered =
      feedFilter === "PINNED"
        ? pinned
        : feedFilter === "ANNOUNCEMENTS"
          ? announcements
          : posts;

    return {
      pinnedPosts: pinned,
      announcementPosts: announcements,
      filteredPosts: filtered,
    };
  }, [posts, feedFilter]);

  const refreshFeed = async () => {
    const res = await fetch("/api/hrms/social", { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.success && json?.data?.posts) {
      setPosts(json.data.posts);
    }
  };

  const resetComposer = () => {
    setEditingPostId(null);
    setComposerContent("");
    setComposerPinned(false);
    setComposerAnnouncement(false);
    setComposerMedia([]);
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
        toast.success(`Uploaded ${uploaded.length} media file(s) to Cloudflare R2.`);
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handlePublishOrUpdate = () => {
    if (!composerContent.trim()) {
      toast.error("Please write a message, shoutout, or announcement first.");
      return;
    }

    startTransition(async () => {
      const payload: Record<string, unknown> = {
        content: composerContent,
        mediaUrls: composerMedia,
      };
      if (canManagePosts) {
        payload.isPinned = composerPinned;
        payload.isAnnouncement = composerAnnouncement;
      }

      const endpoint = editingPostId
        ? `/api/hrms/social/${editingPostId}`
        : "/api/hrms/social";
      const method = editingPostId ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));

      if (res.ok && json.success) {
        toast.success(
          editingPostId
            ? "Post updated cleanly!"
            : canManagePosts && composerAnnouncement
              ? "Official announcement published and staff notified!"
              : "Post published to BharatEdge Social Wall!"
        );
        resetComposer();
        await refreshFeed();
      } else {
        toast.error(json.error || "Failed to save post.");
      }
    });
  };

  const handleStartEdit = (post: SerializedSocialPost) => {
    setEditingPostId(post.id);
    setComposerContent(post.content);
    setComposerPinned(post.isPinned);
    setComposerAnnouncement(post.isAnnouncement);
    setComposerMedia(post.mediaUrls || []);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleTogglePin = (postId: string) => {
    startTransition(async () => {
      const res = await fetch(`/api/hrms/social/${postId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_pin" }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        toast.success(json.data?.isPinned ? "Post pinned to top." : "Post unpinned.");
        await refreshFeed();
      } else {
        toast.error(json.error || "Failed to toggle pin.");
      }
    });
  };

  const handleConfirmDeletePost = () => {
    if (!postToDelete) return;
    const id = postToDelete.id;
    startTransition(async () => {
      const res = await fetch(`/api/hrms/social/${id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        toast.success("Post removed from Social Wall.");
        setPostToDelete(null);
        setPosts((prev) => prev.filter((p) => p.id !== id));
      } else {
        toast.error(json.error || "Failed to delete post.");
      }
    });
  };

  const handleToggleReaction = (postId: string, emoji: string, type: string) => {
    startTransition(async () => {
      const res = await fetch(`/api/hrms/social/${postId}/react`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emoji, type }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        await refreshFeed();
      } else {
        toast.error(json.error || "Failed to update reaction.");
      }
    });
  };

  const handleAddComment = (postId: string) => {
    const content = (commentDrafts[postId] || "").trim();
    if (!content) return;

    startTransition(async () => {
      const res = await fetch(`/api/hrms/social/${postId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
        setExpandedComments((prev) => ({ ...prev, [postId]: true }));
        await refreshFeed();
      } else {
        toast.error(json.error || "Failed to post comment.");
      }
    });
  };

  const handleDeleteComment = (commentId: string) => {
    startTransition(async () => {
      const res = await fetch(`/api/hrms/social/comments/${commentId}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        toast.success("Comment deleted.");
        await refreshFeed();
      } else {
        toast.error(json.error || "Failed to delete comment.");
      }
    });
  };

  return (
    <div className="w-full max-w-[680px] mx-auto px-4 space-y-4">
      {/* Open Employee Social Wall Composer (Compact) */}
      <div className="w-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-2xl bg-gradient-to-br from-[#ACCAD5] to-[#F0944D] text-white flex items-center justify-center shadow-xs">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {editingPostId
                  ? "Edit Social Wall Post"
                  : "Share an Update, Shoutout, or Announcement"}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Visible to all employees across Ahmedabad, Jaipur, and Chennai — CRM, HRMS, and Support Desk
              </p>
            </div>
          </div>

          {editingPostId && (
            <Button
              variant="ghost"
              size="sm"
              onClick={resetComposer}
              className="text-xs text-slate-500 rounded-full"
            >
              Cancel Edit
            </Button>
          )}
        </div>

        <Textarea
          placeholder="Share team wins, work updates, shoutouts, event photos, or announcements..."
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
                    title="Remove media"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-3">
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

            {canManagePosts && (
              <>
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

                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={composerAnnouncement}
                    onChange={(e) => setComposerAnnouncement(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <Megaphone className="h-3.5 w-3.5 text-indigo-600" />
                  Official Announcement
                </label>
              </>
            )}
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
                ? "UPDATE POST"
                : "PUBLISH POST"}
          </Button>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: "ALL", label: `All Posts (${posts.length})` },
            { id: "PINNED", label: `Pinned (${pinnedPosts.length})` },
            { id: "ANNOUNCEMENTS", label: `Official Announcements (${announcementPosts.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFeedFilter(tab.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
              feedFilter === tab.id
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Feed Stream */}
      {filteredPosts.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-12 text-center space-y-2 shadow-sm">
          <Sparkles className="h-8 w-8 text-[#ACCAD5] mx-auto" />
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            {posts.length === 0
              ? "Welcome to the BharatEdge Social Wall"
              : "No posts match this filter"}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {posts.length === 0
              ? "Publish your first team update, shoutout, celebration, or announcement above!"
              : "Switch back to All Posts to view the full feed."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post) => {
            const initials = getInitials(post.authorName);
            const showComments =
              expandedComments[post.id] ?? post.comments.length <= 3;
            const isAuthor = post.authorId === currentUserId;
            const allowEdit = post.canEdit ?? (isAuthor || canManagePosts);
            const allowDelete = post.canDelete ?? (isAuthor || canManagePosts);
            const allowPin = post.canPin ?? canManagePosts;

            const imageAttachments = (post.mediaUrls || []).filter(
              (m) =>
                m.mimeType?.startsWith("image/") ||
                /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(m.url)
            );
            const fileAttachments = (post.mediaUrls || []).filter(
              (m) =>
                !(
                  m.mimeType?.startsWith("image/") ||
                  /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(m.url)
                )
            );
            const rawIdx = carouselIndexByPost[post.id] ?? 0;
            const activeImageIdx =
              imageAttachments.length > 0
                ? Math.max(0, Math.min(rawIdx, imageAttachments.length - 1))
                : 0;
            const activeImage = imageAttachments[activeImageIdx] || null;

            return (
              <article
                key={post.id}
                id={`social-post-${post.id}`}
                className={`bg-white dark:bg-slate-900 border rounded-2xl shadow-sm overflow-hidden transition-all ${
                  post.isPinned
                    ? "border-[#F0944D]/60 ring-1 ring-[#F0944D]/20"
                    : post.isAnnouncement
                      ? "border-indigo-300/70 ring-1 ring-indigo-200/40"
                      : "border-slate-200/80 dark:border-slate-800"
                }`}
              >
                {/* Instagram-Style Card Header */}
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-[2px] rounded-full bg-gradient-to-tr from-[#F0944D] to-amber-300 shrink-0">
                      {post.authorAvatarUrl ? (
                        <img
                          src={post.authorAvatarUrl}
                          alt={post.authorName}
                          className="h-11 w-11 rounded-full object-cover bg-white"
                        />
                      ) : (
                        <div className="h-11 w-11 rounded-full bg-white dark:bg-slate-900 text-[#C66318] font-bold text-xs flex items-center justify-center">
                          {initials}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {post.authorName}
                        </span>
                        {post.isAnnouncement && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                            <Megaphone className="h-2.5 w-2.5" />
                            Official
                          </span>
                        )}
                        {post.isPinned && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950/50 border border-[#F0944D]/40 text-[#C66318] dark:text-[#F0944D] text-[10px] font-bold">
                            <Pin className="h-2.5 w-2.5" />
                            Pinned
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {post.authorDesignation} • {post.authorDepartment} •{" "}
                        {formatSocialIstTimestamp(post.createdAt)}
                      </div>
                    </div>
                  </div>

                  {(allowPin || allowEdit || allowDelete) && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      {allowPin && (
                        <button
                          type="button"
                          onClick={() => handleTogglePin(post.id)}
                          className="p-1.5 rounded-full text-slate-400 hover:text-[#F0944D] hover:bg-orange-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title={post.isPinned ? "Unpin Post" : "Pin to Top"}
                        >
                          {post.isPinned ? (
                            <PinOff className="h-4 w-4" />
                          ) : (
                            <Pin className="h-4 w-4" />
                          )}
                        </button>
                      )}
                      {allowEdit && (
                        <button
                          type="button"
                          onClick={() => handleStartEdit(post)}
                          className="p-1.5 rounded-full text-slate-400 hover:text-[#588594] hover:bg-[#EBF3F6] dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title="Edit Post"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      )}
                      {allowDelete && (
                        <button
                          type="button"
                          onClick={() => setPostToDelete(post)}
                          className="p-1.5 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title="Delete Post"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Caption Above the Image (LinkedIn Style) */}
                {post.content?.trim() && (
                  <div className="px-4 pb-3 text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {post.content}
                  </div>
                )}

                {/* Edge-to-Edge Media Frame with Soft Blurred Backdrop */}
                {activeImage && (
                  <div className="w-full relative overflow-hidden bg-slate-100/80 dark:bg-slate-950/40 flex items-center justify-center">
                    <img
                      src={activeImage.url}
                      alt=""
                      aria-hidden="true"
                      className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-30 scale-110 pointer-events-none"
                    />
                    <img
                      src={activeImage.url}
                      alt={activeImage.fileName || "Post attachment"}
                      onClick={() =>
                        setLightboxImage({
                          url: activeImage.url,
                          alt:
                            activeImage.fileName ||
                            `${post.authorName} — Photo ${activeImageIdx + 1}`,
                        })
                      }
                      className="relative z-10 w-full h-auto max-h-[480px] object-contain cursor-pointer"
                    />

                    {imageAttachments.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setCarouselIndexByPost((prev) => ({
                              ...prev,
                              [post.id]:
                                (activeImageIdx - 1 + imageAttachments.length) %
                                imageAttachments.length,
                            }))
                          }
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 h-8 w-8 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors cursor-pointer"
                          aria-label="Previous photo"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCarouselIndexByPost((prev) => ({
                              ...prev,
                              [post.id]:
                                (activeImageIdx + 1) % imageAttachments.length,
                            }))
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 h-8 w-8 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors cursor-pointer"
                          aria-label="Next photo"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                        <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-xs">
                          {imageAttachments.map((_, dotIdx) => (
                            <button
                              key={dotIdx}
                              type="button"
                              onClick={() =>
                                setCarouselIndexByPost((prev) => ({
                                  ...prev,
                                  [post.id]: dotIdx,
                                }))
                              }
                              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                dotIdx === activeImageIdx
                                  ? "w-4 bg-[#F0944D]"
                                  : "w-1.5 bg-white/60 hover:bg-white"
                              }`}
                              aria-label={`Go to photo ${dotIdx + 1}`}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Non-Image File Attachments */}
                {fileAttachments.length > 0 && (
                  <div className="px-4 py-2 space-y-1.5">
                    {fileAttachments.map((m, idx) => (
                      <a
                        key={`${m.url}-${idx}`}
                        href={m.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-[#588594] hover:underline"
                      >
                        <FileText className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {m.fileName || "View Attached File"}
                        </span>
                      </a>
                    ))}
                  </div>
                )}

                {/* Interactive Emoji Reaction Bar & Comments Toggle */}
                <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 relative">
                    {SOCIAL_REACTIONS.map((item) => {
                      const stat = post.reactions.find(
                        (r) => r.emoji === item.emoji || r.type === item.type
                      );
                      const count = stat?.count || 0;
                      const reacted = stat?.reactedByMe || false;
                      const popoverKey = `${post.id}-${item.type}`;
                      const isPopoverOpen = openReactorKey === popoverKey && count > 0;

                      return (
                        <div key={item.type} className="relative flex items-center">
                          <div className="inline-flex items-center rounded-full border overflow-hidden transition-all shadow-2xs border-slate-200/80 dark:border-slate-700">
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleReaction(post.id, item.emoji, item.type)
                              }
                              title={
                                count > 0
                                  ? `${item.label} (${count}) — Click to react or toggle`
                                  : item.label
                              }
                              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                reacted
                                  ? "bg-[#EBF3F6] dark:bg-sky-950/60 text-[#274854] dark:text-[#ACCAD5]"
                                  : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700"
                              }`}
                            >
                              <span>{item.emoji}</span>
                              <span>{item.label}</span>
                              {count > 0 && (
                                <span className="font-mono text-[11px] font-bold">
                                  {count}
                                </span>
                              )}
                            </button>

                            {count > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenReactorKey((prev) =>
                                    prev === popoverKey ? null : popoverKey
                                  )
                                }
                                className="px-1.5 py-1 bg-white/80 dark:bg-slate-800 border-l border-slate-200/80 dark:border-slate-700 text-slate-400 hover:text-slate-700 cursor-pointer"
                                title="See who reacted"
                              >
                                <Users className="h-3 w-3" />
                              </button>
                            )}
                          </div>

                          {isPopoverOpen && stat && (
                            <div className="absolute bottom-full left-0 mb-2 z-30 w-56 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200 dark:border-slate-700 shadow-xl p-2.5 text-xs">
                              <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
                                <span className="font-bold text-slate-800 dark:text-slate-100">
                                  {item.emoji} {item.label} ({count})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setOpenReactorKey(null)}
                                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                              <ul className="space-y-1 max-h-36 overflow-y-auto">
                                {stat.reactors.map((r) => (
                                  <li
                                    key={r.id}
                                    className="flex items-center justify-between gap-2 text-[11px]"
                                  >
                                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                      {r.name}
                                    </span>
                                    <span className="text-[10px] text-slate-400 shrink-0">
                                      {r.department}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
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
                    Comments ({post.comments.length})
                  </button>
                </div>

                {/* Comments Thread */}
                <div className="space-y-2">
                  {showComments && post.comments.length > 0 && (
                    <div className="px-4 pb-2 space-y-2 max-h-64 overflow-y-auto">
                      {post.comments.map((c) => {
                        const commentInitials = getInitials(c.authorName);
                        const allowCommentDelete =
                          c.canDelete ||
                          c.employeeId === currentUserId ||
                          canManagePosts;

                        return (
                          <div
                            key={c.id}
                            className="flex items-start justify-between gap-2.5 p-2.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 text-xs"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              {c.authorAvatarUrl ? (
                                <img
                                  src={c.authorAvatarUrl}
                                  alt={c.authorName}
                                  className="h-7 w-7 rounded-full object-cover border border-[#ACCAD5]/60 shrink-0 mt-0.5"
                                />
                              ) : (
                                <div className="h-7 w-7 rounded-full bg-gradient-to-br from-[#ACCAD5] to-[#588594] text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                                  {commentInitials}
                                </div>
                              )}
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-900 dark:text-slate-100">
                                    {c.authorName}
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    • {formatSocialIstTimestamp(c.createdAt)}
                                  </span>
                                </div>
                                <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                                  {c.content}
                                </p>
                              </div>
                            </div>

                            {allowCommentDelete && (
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
                        );
                      })}
                    </div>
                  )}

                  {/* Minimal Comment Input */}
                  <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-2.5 flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Add a comment..."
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
                      className="flex-1 bg-transparent text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddComment(post.id)}
                      disabled={isPending || !(commentDrafts[post.id] || "").trim()}
                      className="text-xs font-semibold text-[#F0944D] hover:text-[#D96E24] disabled:text-slate-300 dark:disabled:text-slate-600 transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      Post
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full-Screen Image Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 h-10 w-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Close image preview"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.alt}
            onClick={(e) => e.stopPropagation()}
            className="max-w-[95vw] max-h-[92vh] object-contain rounded-lg shadow-2xl"
          />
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
