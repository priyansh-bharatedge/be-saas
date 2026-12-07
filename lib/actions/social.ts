"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { isHrAdminRole } from "@/lib/auth/rbac";
import { NotificationType } from "@prisma/client";
import { createNotification, notifyAllUsers } from "@/lib/actions/notifications";
import {
  resolveSocialReaction,
  SOCIAL_REACTIONS,
} from "@/lib/hrms/social-helpers";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  statusCode?: number;
}

export interface SerializedSocialReactor {
  id: string;
  name: string;
  department: string;
  designation: string;
}

export interface SerializedSocialReaction {
  emoji: string;
  label: string;
  type: string;
  count: number;
  reactedByMe: boolean;
  reactors: SerializedSocialReactor[];
}

export interface SerializedSocialComment {
  id: string;
  postId: string;
  employeeId: string;
  authorName: string;
  authorDepartment: string;
  authorDesignation: string;
  authorAvatarUrl: string | null;
  content: string;
  createdAt: string;
  canDelete: boolean;
}

export interface SerializedSocialPost {
  id: string;
  content: string;
  mediaUrls: { url: string; fileName?: string; mimeType?: string }[];
  isAnnouncement: boolean;
  isPinned: boolean;
  authorId: string;
  authorName: string;
  authorDepartment: string;
  authorDesignation: string;
  authorBranch: string;
  authorAvatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
  canPin: boolean;
  reactions: SerializedSocialReaction[];
  comments: SerializedSocialComment[];
}

const postSchema = z.object({
  content: z.string().trim().min(1, "Post content cannot be empty.").max(10000),
  mediaUrls: z
    .array(
      z.object({
        url: z.string().min(1),
        fileName: z.string().optional(),
        mimeType: z.string().optional(),
      })
    )
    .optional()
    .default([]),
  isPinned: z.boolean().optional().default(false),
  isAnnouncement: z.boolean().optional().default(false),
});

const commentSchema = z.object({
  postId: z.string().uuid("Invalid post ID"),
  content: z.string().trim().min(1, "Comment cannot be empty.").max(2000),
});

function canManageSocialPosts(
  user: Awaited<ReturnType<typeof getCurrentUser>>
): boolean {
  if (!user) return false;
  return isHrAdminRole(user);
}

/**
 * Fetches all Social Wall posts ordered by pinned first, then newest.
 * Available to all authenticated organization employees.
 */
export async function getSocialPostsAction(): Promise<
  ActionResult<{
    posts: SerializedSocialPost[];
    canManagePosts: boolean;
    currentUserId: string;
    currentUserName: string;
    currentUserAvatarUrl: string | null;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }

    const canManage = canManageSocialPosts(user);

    const [rawPosts, meEmployee] = await Promise.all([
      db.socialPost.findMany({
        orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
        include: {
          author: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              department: true,
              designation: true,
              branch: true,
              avatarUrl: true,
            },
          },
          reactions: {
            include: {
              employee: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  department: true,
                  designation: true,
                },
              },
            },
          },
          comments: {
            orderBy: { createdAt: "asc" },
            include: {
              employee: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  department: true,
                  designation: true,
                  avatarUrl: true,
                },
              },
            },
          },
        },
      }),
      db.employee.findUnique({
        where: { id: user.id },
        select: { avatarUrl: true },
      }),
    ]);

    const posts: SerializedSocialPost[] = rawPosts.map((p) => {
      const reactionMap = new Map<
        string,
        {
          emoji: string;
          label: string;
          type: string;
          count: number;
          reactedByMe: boolean;
          reactors: SerializedSocialReactor[];
        }
      >();

      for (const def of SOCIAL_REACTIONS) {
        reactionMap.set(def.emoji, {
          emoji: def.emoji,
          label: def.label,
          type: def.type,
          count: 0,
          reactedByMe: false,
          reactors: [],
        });
      }

      for (const r of p.reactions) {
        const resolved = resolveSocialReaction(r.emoji);
        const key = resolved?.emoji || r.emoji;
        const entry = reactionMap.get(key) || {
          emoji: key,
          label: resolved?.label || key,
          type: resolved?.type || key,
          count: 0,
          reactedByMe: false,
          reactors: [],
        };
        entry.count += 1;
        if (r.employeeId === user.id) entry.reactedByMe = true;
        entry.reactors.push({
          id: r.employee.id,
          name: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
          department: r.employee.department,
          designation: r.employee.designation,
        });
        reactionMap.set(key, entry);
      }

      const rawMedia = Array.isArray(p.mediaUrls) ? p.mediaUrls : [];
      const mediaUrls = rawMedia
        .map((m: unknown) => {
          if (typeof m === "string") return { url: m };
          if (m && typeof m === "object" && "url" in m) {
            const obj = m as {
              url: string;
              fileName?: string;
              mimeType?: string;
            };
            return {
              url: obj.url,
              fileName: obj.fileName,
              mimeType: obj.mimeType,
            };
          }
          return { url: "" };
        })
        .filter((m) => Boolean(m.url));

      const isAuthor = p.authorId === user.id;

      return {
        id: p.id,
        content: p.content,
        mediaUrls,
        isAnnouncement: Boolean(p.isAnnouncement),
        isPinned: p.isPinned,
        authorId: p.authorId,
        authorName: `${p.author.firstName} ${p.author.lastName}`.trim(),
        authorDepartment: p.author.department,
        authorDesignation: p.author.designation,
        authorBranch: p.author.branch,
        authorAvatarUrl: p.author.avatarUrl,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        canEdit: isAuthor || canManage,
        canDelete: isAuthor || canManage,
        canPin: canManage,
        reactions: Array.from(reactionMap.values()),
        comments: p.comments.map((c) => ({
          id: c.id,
          postId: c.postId,
          employeeId: c.employeeId,
          authorName: `${c.employee.firstName} ${c.employee.lastName}`.trim(),
          authorDepartment: c.employee.department,
          authorDesignation: c.employee.designation,
          authorAvatarUrl: c.employee.avatarUrl,
          content: c.content,
          createdAt: c.createdAt.toISOString(),
          canDelete: c.employeeId === user.id || canManage,
        })),
      };
    });

    return {
      success: true,
      data: {
        posts,
        canManagePosts: canManage,
        currentUserId: user.id,
        currentUserName: user.name || "Team Member",
        currentUserAvatarUrl: meEmployee?.avatarUrl || null,
      },
    };
  } catch (error) {
    console.error("Error fetching social posts:", error);
    return {
      success: false,
      statusCode: 500,
      error:
        error instanceof Error
          ? error.message
          : "Failed to load Social Wall feed.",
    };
  }
}

/**
 * Any authenticated active employee can publish a post to the Social Wall.
 * Only HR Admin / HR HOD / Super Admin may mark posts as Pinned or Official Announcements (403 otherwise).
 */
export async function createSocialPostAction(input: {
  content: string;
  mediaUrls?: { url: string; fileName?: string; mimeType?: string }[];
  isPinned?: boolean;
  isAnnouncement?: boolean;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }

    const canManage = canManageSocialPosts(user);
    const wantsPinned = Boolean(input.isPinned);
    const wantsAnnouncement = Boolean(input.isAnnouncement);

    if ((wantsPinned || wantsAnnouncement) && !canManage) {
      return {
        success: false,
        statusCode: 403,
        error:
          "Forbidden: Only HR Admin or Super Admin can pin posts or publish Official Announcements.",
      };
    }

    const employee = await db.employee.findUnique({
      where: { id: user.id },
      select: { id: true, status: true, firstName: true, lastName: true },
    });
    if (!employee || employee.status === "TERMINATED") {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: Active employee account required to publish posts.",
      };
    }

    const parsed = postSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        statusCode: 400,
        error: parsed.error.issues[0]?.message || "Invalid post data.",
      };
    }

    const post = await db.socialPost.create({
      data: {
        content: parsed.data.content,
        mediaUrls: parsed.data.mediaUrls,
        isPinned: canManage ? parsed.data.isPinned : false,
        isAnnouncement: canManage ? parsed.data.isAnnouncement : false,
        authorId: employee.id,
      },
    });

    // Notify all active staff when HR / Super Admin publishes an Official Announcement
    if (canManage && parsed.data.isAnnouncement) {
      const authorLabel =
        `${employee.firstName} ${employee.lastName}`.trim() ||
        user.name ||
        "HR";
      await notifyAllUsers({
        title: parsed.data.isPinned
          ? "New Pinned Announcement on Social Wall"
          : "New Official Announcement on Social Wall",
        message: `${authorLabel} posted: "${parsed.data.content.slice(0, 100)}${
          parsed.data.content.length > 100 ? "..." : ""
        }"`,
        type: NotificationType.INFO,
        actionUrl: "/hrms/social",
      });
    }

    revalidatePath("/hrms/social");
    return { success: true, statusCode: 201, data: { id: post.id } };
  } catch (error) {
    console.error("Error creating social post:", error);
    return {
      success: false,
      statusCode: 500,
      error:
        error instanceof Error ? error.message : "Failed to publish post.",
    };
  }
}

/**
 * Author can edit their own post; HR Admin / Super Admin can edit/moderate any post.
 * Only HR Admin / Super Admin can modify isPinned or isAnnouncement.
 */
export async function updateSocialPostAction(input: {
  id: string;
  content: string;
  mediaUrls?: { url: string; fileName?: string; mimeType?: string }[];
  isPinned?: boolean;
  isAnnouncement?: boolean;
}): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }

    const existing = await db.socialPost.findUnique({
      where: { id: input.id },
      select: { id: true, authorId: true, isAnnouncement: true, isPinned: true },
    });
    if (!existing) {
      return { success: false, statusCode: 404, error: "Post not found." };
    }

    const canManage = canManageSocialPosts(user);
    if (existing.authorId !== user.id && !canManage) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: You can only edit your own Social Wall posts.",
      };
    }

    if (
      !canManage &&
      ((input.isPinned !== undefined && input.isPinned !== existing.isPinned) ||
        (input.isAnnouncement !== undefined &&
          input.isAnnouncement !== existing.isAnnouncement))
    ) {
      return {
        success: false,
        statusCode: 403,
        error:
          "Forbidden: Only HR Admin or Super Admin can change Pin or Official Announcement flags.",
      };
    }

    const parsed = postSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        statusCode: 400,
        error: parsed.error.issues[0]?.message || "Invalid post data.",
      };
    }

    const becomingAnnouncement =
      canManage &&
      input.isAnnouncement === true &&
      !existing.isAnnouncement;

    await db.socialPost.update({
      where: { id: input.id },
      data: {
        content: parsed.data.content,
        ...(input.mediaUrls !== undefined
          ? { mediaUrls: parsed.data.mediaUrls }
          : {}),
        ...(canManage && input.isPinned !== undefined
          ? { isPinned: parsed.data.isPinned }
          : {}),
        ...(canManage && input.isAnnouncement !== undefined
          ? { isAnnouncement: parsed.data.isAnnouncement }
          : {}),
      },
    });

    if (becomingAnnouncement) {
      await notifyAllUsers({
        title: "New Official Announcement on Social Wall",
        message: `${user.name || "HR"} announced: "${parsed.data.content.slice(0, 100)}${
          parsed.data.content.length > 100 ? "..." : ""
        }"`,
        type: NotificationType.INFO,
        actionUrl: "/hrms/social",
      });
    }

    revalidatePath("/hrms/social");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error updating social post:", error);
    return {
      success: false,
      statusCode: 500,
      error:
        error instanceof Error ? error.message : "Failed to update post.",
    };
  }
}

/**
 * HR Admin / HR HOD / Super Admin pins or unpins a Social Wall post
 */
export async function togglePinSocialPostAction(
  postId: string
): Promise<ActionResult<{ isPinned: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }
    if (!canManageSocialPosts(user)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: Only HR Admin or Super Admin can pin posts.",
      };
    }

    const existing = await db.socialPost.findUnique({
      where: { id: postId },
      select: { isPinned: true },
    });
    if (!existing) {
      return { success: false, statusCode: 404, error: "Post not found." };
    }

    const updated = await db.socialPost.update({
      where: { id: postId },
      data: { isPinned: !existing.isPinned },
    });

    revalidatePath("/hrms/social");
    return { success: true, data: { isPinned: updated.isPinned } };
  } catch (error) {
    console.error("Error toggling post pin:", error);
    return {
      success: false,
      statusCode: 500,
      error:
        error instanceof Error ? error.message : "Failed to update pin status.",
    };
  }
}

/**
 * Author can delete their own post; HR Admin / Super Admin can delete any post.
 */
export async function deleteSocialPostAction(
  postId: string
): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }

    const existing = await db.socialPost.findUnique({
      where: { id: postId },
      select: { authorId: true },
    });
    if (!existing) {
      return { success: false, statusCode: 404, error: "Post not found." };
    }

    if (existing.authorId !== user.id && !canManageSocialPosts(user)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: You can only delete your own posts.",
      };
    }

    await db.socialPost.delete({ where: { id: postId } });

    revalidatePath("/hrms/social");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error deleting social post:", error);
    return {
      success: false,
      statusCode: 500,
      error:
        error instanceof Error ? error.message : "Failed to delete post.",
    };
  }
}

/**
 * Any authenticated employee can toggle or switch their single emoji reaction on a post.
 * Clicking the same reaction toggles it off; clicking a different reaction switches it atomically.
 * Notifies the post author (excluding self-reactions).
 */
export async function toggleSocialReactionAction(input: {
  postId: string;
  emoji?: string;
  type?: string;
}): Promise<
  ActionResult<{
    action: "added" | "switched" | "removed";
    added: boolean;
    emoji: string | null;
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }

    const rawReaction = input.emoji || input.type || "";
    const resolved = resolveSocialReaction(rawReaction);
    const canonicalEmoji = resolved?.emoji || rawReaction.trim();
    if (!canonicalEmoji) {
      return {
        success: false,
        statusCode: 400,
        error: "Valid reaction type or emoji is required.",
      };
    }

    const post = await db.socialPost.findUnique({
      where: { id: input.postId },
      select: { id: true, authorId: true },
    });
    if (!post) {
      return { success: false, statusCode: 404, error: "Post not found." };
    }

    const existing = await db.socialReaction.findUnique({
      where: {
        postId_employeeId: {
          postId: input.postId,
          employeeId: user.id,
        },
      },
    });

    if (existing && existing.emoji === canonicalEmoji) {
      await db.socialReaction.delete({ where: { id: existing.id } });
      revalidatePath("/hrms/social");
      return {
        success: true,
        data: { action: "removed", added: false, emoji: null },
      };
    }

    let actionType: "added" | "switched" = "added";
    if (existing) {
      await db.socialReaction.update({
        where: { id: existing.id },
        data: { emoji: canonicalEmoji },
      });
      actionType = "switched";
    } else {
      await db.socialReaction.create({
        data: {
          postId: input.postId,
          employeeId: user.id,
          emoji: canonicalEmoji,
        },
      });
    }

    if (post.authorId !== user.id) {
      const reactorName = user.name || "A teammate";
      await createNotification({
        recipientUserId: post.authorId,
        title: "New Reaction on Your Social Wall Post",
        message: `${reactorName} reacted ${canonicalEmoji} to your Social Wall post.`,
        type: NotificationType.INFO,
        actionUrl: "/hrms/social",
      });
    }

    revalidatePath("/hrms/social");
    return {
      success: true,
      data: { action: actionType, added: true, emoji: canonicalEmoji },
    };
  } catch (error) {
    console.error("Error toggling reaction:", error);
    return {
      success: false,
      statusCode: 500,
      error:
        error instanceof Error ? error.message : "Failed to toggle reaction.",
    };
  }
}

/**
 * Any authenticated employee can add a comment to a Social Wall post.
 * Notifies the post author (excluding self-comments).
 */
export async function addSocialCommentAction(input: {
  postId: string;
  content: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }

    const parsed = commentSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        statusCode: 400,
        error: parsed.error.issues[0]?.message || "Invalid comment.",
      };
    }

    const post = await db.socialPost.findUnique({
      where: { id: parsed.data.postId },
      select: { id: true, authorId: true },
    });
    if (!post) {
      return { success: false, statusCode: 404, error: "Post not found." };
    }

    const comment = await db.socialComment.create({
      data: {
        postId: parsed.data.postId,
        employeeId: user.id,
        content: parsed.data.content,
      },
    });

    if (post.authorId !== user.id) {
      const commenterName = user.name || "A teammate";
      await createNotification({
        recipientUserId: post.authorId,
        title: "New Comment on Your Social Wall Post",
        message: `${commenterName} commented on your Social Wall post: "${parsed.data.content.slice(0, 90)}${
          parsed.data.content.length > 90 ? "..." : ""
        }"`,
        type: NotificationType.INFO,
        actionUrl: "/hrms/social",
      });
    }

    revalidatePath("/hrms/social");
    return { success: true, statusCode: 201, data: { id: comment.id } };
  } catch (error) {
    console.error("Error adding comment:", error);
    return {
      success: false,
      statusCode: 500,
      error: error instanceof Error ? error.message : "Failed to add comment.",
    };
  }
}

/**
 * Employees can delete their own comments; HR Admin / Super Admin can moderate any comment
 */
export async function deleteSocialCommentAction(
  commentId: string
): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, statusCode: 401, error: "Unauthorized." };
    }

    const existing = await db.socialComment.findUnique({
      where: { id: commentId },
      select: { employeeId: true },
    });
    if (!existing) {
      return { success: false, statusCode: 404, error: "Comment not found." };
    }

    if (existing.employeeId !== user.id && !canManageSocialPosts(user)) {
      return {
        success: false,
        statusCode: 403,
        error: "Forbidden: You can only delete your own comments.",
      };
    }

    await db.socialComment.delete({ where: { id: commentId } });
    revalidatePath("/hrms/social");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error deleting comment:", error);
    return {
      success: false,
      statusCode: 500,
      error:
        error instanceof Error ? error.message : "Failed to delete comment.",
    };
  }
}
