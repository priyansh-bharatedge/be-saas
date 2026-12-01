"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { isHrAdminRole } from "@/lib/auth/rbac";
import { NotificationType } from "@prisma/client";
import { notifyAllUsers } from "@/lib/actions/notifications";

export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface SerializedSocialReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  reactors: string[];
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
  isPinned: boolean;
  authorId: string;
  authorName: string;
  authorDepartment: string;
  authorDesignation: string;
  authorAvatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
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
});

const commentSchema = z.object({
  postId: z.string().uuid("Invalid post ID"),
  content: z.string().trim().min(1, "Comment cannot be empty.").max(2000),
});

function canManageSocialPosts(user: Awaited<ReturnType<typeof getCurrentUser>>): boolean {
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
  }>
> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const canManage = canManageSocialPosts(user);

    const rawPosts = await db.socialPost.findMany({
      orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
      include: {
        author: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            department: true,
            designation: true,
            avatarUrl: true,
          },
        },
        reactions: {
          include: {
            employee: {
              select: { id: true, firstName: true, lastName: true },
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
    });

    const posts: SerializedSocialPost[] = rawPosts.map((p) => {
      // Group reactions by emoji
      const reactionMap = new Map<
        string,
        { count: number; reactedByMe: boolean; reactors: string[] }
      >();
      for (const r of p.reactions) {
        const entry = reactionMap.get(r.emoji) || {
          count: 0,
          reactedByMe: false,
          reactors: [],
        };
        entry.count += 1;
        if (r.employeeId === user.id) entry.reactedByMe = true;
        entry.reactors.push(`${r.employee.firstName} ${r.employee.lastName}`);
        reactionMap.set(r.emoji, entry);
      }

      const rawMedia = Array.isArray(p.mediaUrls) ? p.mediaUrls : [];
      const mediaUrls = rawMedia.map((m: unknown) => {
        if (typeof m === "string") return { url: m };
        if (m && typeof m === "object" && "url" in m) {
          const obj = m as { url: string; fileName?: string; mimeType?: string };
          return { url: obj.url, fileName: obj.fileName, mimeType: obj.mimeType };
        }
        return { url: "" };
      }).filter((m) => Boolean(m.url));

      return {
        id: p.id,
        content: p.content,
        mediaUrls,
        isPinned: p.isPinned,
        authorId: p.authorId,
        authorName: `${p.author.firstName} ${p.author.lastName}`,
        authorDepartment: p.author.department,
        authorDesignation: p.author.designation,
        authorAvatarUrl: p.author.avatarUrl,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        reactions: Array.from(reactionMap.entries()).map(([emoji, stats]) => ({
          emoji,
          ...stats,
        })),
        comments: p.comments.map((c) => ({
          id: c.id,
          postId: c.postId,
          employeeId: c.employeeId,
          authorName: `${c.employee.firstName} ${c.employee.lastName}`,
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
      },
    };
  } catch (error) {
    console.error("Error fetching social posts:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to load Social Wall feed.",
    };
  }
}

/**
 * HR Admin / HR HOD / Super Admin creates a new Social Wall announcement post
 */
export async function createSocialPostAction(input: {
  content: string;
  mediaUrls?: { url: string; fileName?: string; mimeType?: string }[];
  isPinned?: boolean;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!canManageSocialPosts(user)) {
      return {
        success: false,
        error: "Access Denied: Only HR Admin, HR HOD, or Super Admin can publish Social Wall posts.",
      };
    }

    const parsed = postSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid post data.",
      };
    }

    const post = await db.socialPost.create({
      data: {
        content: parsed.data.content,
        mediaUrls: parsed.data.mediaUrls,
        isPinned: parsed.data.isPinned,
        authorId: user!.id,
      },
    });

    // Notify active staff about new Social Wall announcement
    await notifyAllUsers({
      title: parsed.data.isPinned
        ? "New Pinned Announcement on Social Wall"
        : "New Post on HRMS Social Wall",
      message: `${user!.name || "HR"} shared: "${parsed.data.content.slice(0, 100)}${
        parsed.data.content.length > 100 ? "..." : ""
      }"`,
      type: NotificationType.INFO,
      actionUrl: "/hrms/social",
    });

    revalidatePath("/hrms/social");
    return { success: true, data: { id: post.id } };
  } catch (error) {
    console.error("Error creating social post:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to publish post.",
    };
  }
}

/**
 * HR Admin / HR HOD / Super Admin updates an existing Social Wall post
 */
export async function updateSocialPostAction(input: {
  id: string;
  content: string;
  mediaUrls?: { url: string; fileName?: string; mimeType?: string }[];
  isPinned?: boolean;
}): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!canManageSocialPosts(user)) {
      return { success: false, error: "Access Denied." };
    }

    const parsed = postSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid post data.",
      };
    }

    await db.socialPost.update({
      where: { id: input.id },
      data: {
        content: parsed.data.content,
        ...(input.mediaUrls !== undefined ? { mediaUrls: parsed.data.mediaUrls } : {}),
        ...(input.isPinned !== undefined ? { isPinned: parsed.data.isPinned } : {}),
      },
    });

    revalidatePath("/hrms/social");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error updating social post:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update post.",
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
    if (!canManageSocialPosts(user)) {
      return { success: false, error: "Access Denied." };
    }

    const existing = await db.socialPost.findUnique({
      where: { id: postId },
      select: { isPinned: true },
    });
    if (!existing) return { success: false, error: "Post not found." };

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
      error: error instanceof Error ? error.message : "Failed to update pin status.",
    };
  }
}

/**
 * HR Admin / HR HOD / Super Admin deletes a Social Wall post
 */
export async function deleteSocialPostAction(
  postId: string
): Promise<ActionResult<{ success: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!canManageSocialPosts(user)) {
      return { success: false, error: "Access Denied." };
    }

    await db.socialPost.delete({ where: { id: postId } });

    revalidatePath("/hrms/social");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error deleting social post:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to delete post.",
    };
  }
}

/**
 * Any authenticated employee can toggle an emoji reaction on a Social Wall post
 */
export async function toggleSocialReactionAction(input: {
  postId: string;
  emoji: string;
}): Promise<ActionResult<{ added: boolean }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const emoji = input.emoji.trim();
    if (!emoji) return { success: false, error: "Emoji is required." };

    const existing = await db.socialReaction.findUnique({
      where: {
        postId_employeeId_emoji: {
          postId: input.postId,
          employeeId: user.id,
          emoji,
        },
      },
    });

    if (existing) {
      await db.socialReaction.delete({ where: { id: existing.id } });
      revalidatePath("/hrms/social");
      return { success: true, data: { added: false } };
    }

    await db.socialReaction.create({
      data: {
        postId: input.postId,
        employeeId: user.id,
        emoji,
      },
    });

    revalidatePath("/hrms/social");
    return { success: true, data: { added: true } };
  } catch (error) {
    console.error("Error toggling reaction:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to toggle reaction.",
    };
  }
}

/**
 * Any authenticated employee can add a comment to a Social Wall post
 */
export async function addSocialCommentAction(input: {
  postId: string;
  content: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, error: "Unauthorized." };

    const parsed = commentSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid comment.",
      };
    }

    const comment = await db.socialComment.create({
      data: {
        postId: parsed.data.postId,
        employeeId: user.id,
        content: parsed.data.content,
      },
    });

    revalidatePath("/hrms/social");
    return { success: true, data: { id: comment.id } };
  } catch (error) {
    console.error("Error adding comment:", error);
    return {
      success: false,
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
    if (!user) return { success: false, error: "Unauthorized." };

    const existing = await db.socialComment.findUnique({
      where: { id: commentId },
      select: { employeeId: true },
    });
    if (!existing) return { success: false, error: "Comment not found." };

    if (existing.employeeId !== user.id && !canManageSocialPosts(user)) {
      return { success: false, error: "Access Denied: You can only delete your own comments." };
    }

    await db.socialComment.delete({ where: { id: commentId } });
    revalidatePath("/hrms/social");
    return { success: true, data: { success: true } };
  } catch (error) {
    console.error("Error deleting comment:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to delete comment.",
    };
  }
}

