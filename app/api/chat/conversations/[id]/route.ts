import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ChatMessageType, SystemRole } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { logUserActivity } from "@/lib/activityLogger";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const renameGroupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Group name cannot be empty.")
    .max(80, "Group name must be 80 characters or less."),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const { id: conversationId } = await context.params;
    const rawBody = await req.json().catch(() => ({}));
    const parsed = renameGroupSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid group name." },
        { status: 400 }
      );
    }

    const conversation = await db.chatConversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        isGroup: true,
        name: true,
        createdById: true,
      },
    });

    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    if (!conversation.isGroup) {
      return NextResponse.json(
        { error: "Only group conversations can be renamed." },
        { status: 400 }
      );
    }

    if (conversation.createdById !== currentUser.id) {
      return NextResponse.json(
        { error: "Only the group creator can rename this group." },
        { status: 403 }
      );
    }

    const newName = parsed.data.name;
    if (newName === (conversation.name || "").trim()) {
      return NextResponse.json({
        success: true,
        name: newName,
      });
    }

    const actor = await db.employee.findUnique({
      where: { id: currentUser.id },
      select: { firstName: true, lastName: true },
    });
    const actorName = actor
      ? `${actor.firstName || ""} ${actor.lastName || ""}`.trim() || currentUser.name
      : currentUser.name;

    const systemText = `${actorName} renamed the group to "${newName}"`;
    const now = new Date();

    const [updatedConv, systemMsg] = await db.$transaction([
      db.chatConversation.update({
        where: { id: conversationId },
        data: { name: newName, updatedAt: now },
        select: { id: true, name: true, updatedAt: true },
      }),
      db.chatMessage.create({
        data: {
          conversationId,
          senderId: currentUser.id,
          content: systemText,
          messageType: ChatMessageType.TEXT,
        },
      }),
    ]);

    await logUserActivity({
      userId: currentUser.id,
      actorName,
      suite: "CHAT",
      module: "CHAT",
      action: "UPDATED",
      entityId: conversation.id,
      entityRef: newName,
      summary: `Renamed group "${conversation.name || "Group"}" to "${newName}"`,
      metadata: {
        previousName: conversation.name,
        newName,
        href: `/chat?c=${conversation.id}`,
      },
    });

    revalidatePath("/chat");

    return NextResponse.json({
      success: true,
      name: updatedConv.name,
      updatedAt: updatedConv.updatedAt.toISOString(),
      message: systemMsg,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to rename group.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    if (user.systemRole !== SystemRole.SUPER_ADMIN) {
      return NextResponse.json(
        { error: "Forbidden: Only Super Admins can delete conversations." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const conv = await db.chatConversation.findUnique({
      where: { id },
      select: { id: true, isAiAgent: true },
    });

    if (!conv) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    if (conv.isAiAgent) {
      return NextResponse.json(
        { error: "BharatEdge AI copilot conversation cannot be deleted." },
        { status: 400 }
      );
    }

    await db.chatConversation.delete({ where: { id } });
    revalidatePath("/chat");

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
