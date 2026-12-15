import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  ChatMessageType,
  ChatParticipantRole,
  EmployeeStatus,
  GroupSendMessagePermission,
  SystemRole,
} from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { AI_AGENT_EMAIL } from "@/lib/ai/agent";
import { sendChatPushNotifications } from "@/lib/chat/web-push";

export const dynamic = "force-dynamic";

const addMembersSchema = z.object({
  memberIds: z.array(z.string().min(1)).min(1, "Select at least one member to add."),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 });
    }

    const { id: conversationId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = addMembersSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid member list." },
        { status: 400 }
      );
    }

    const conv = await db.chatConversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        isGroup: true,
        isAiAgent: true,
        name: true,
        sendMessagePermission: true,
        participants: {
          select: {
            employeeId: true,
            role: true,
            canSendMessages: true,
          },
        },
      },
    });

    if (!conv) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }
    if (!conv.isGroup || conv.isAiAgent) {
      return NextResponse.json(
        { error: "Members can only be added to group conversations." },
        { status: 400 }
      );
    }

    const currentParticipant = conv.participants.find((p) => p.employeeId === user.id);
    const isSuperAdmin = user.systemRole === SystemRole.SUPER_ADMIN;
    const isGroupAdmin = currentParticipant?.role === ChatParticipantRole.ADMIN;
    const canMemberAdd =
      Boolean(currentParticipant) &&
      conv.sendMessagePermission === GroupSendMessagePermission.ALL_MEMBERS &&
      currentParticipant?.canSendMessages !== false;

    if (!isSuperAdmin && !isGroupAdmin && !canMemberAdd) {
      return NextResponse.json(
        { error: "Forbidden: Only group admins or authorized members can add participants." },
        { status: 403 }
      );
    }

    const existingIds = new Set(conv.participants.map((p) => p.employeeId));
    const uniqueNewIds = Array.from(new Set(parsed.data.memberIds)).filter(
      (empId) => !existingIds.has(empId)
    );

    if (uniqueNewIds.length === 0) {
      return NextResponse.json({
        success: true,
        addedCount: 0,
        message: "All selected employees are already in this group.",
      });
    }

    const employeesToAdd = await db.employee.findMany({
      where: {
        id: { in: uniqueNewIds },
        status: EmployeeStatus.ACTIVE,
        workEmail: { not: AI_AGENT_EMAIL },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        department: true,
        designation: true,
        avatarUrl: true,
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });

    if (employeesToAdd.length === 0) {
      return NextResponse.json(
        { error: "No valid active employees found to add." },
        { status: 400 }
      );
    }

    const actor = await db.employee.findUnique({
      where: { id: user.id },
      select: { firstName: true, lastName: true },
    });
    const actorName = actor
      ? `${actor.firstName || ""} ${actor.lastName || ""}`.trim() || "An admin"
      : "An admin";

    const addedNames = employeesToAdd
      .map((e) => `${e.firstName || ""} ${e.lastName || ""}`.trim())
      .filter(Boolean);
    const systemText = `${actorName} added ${addedNames.join(", ")} to the group`;
    const now = new Date();

    const [, systemMsg] = await db.$transaction([
      db.chatParticipant.createMany({
        data: employeesToAdd.map((emp) => ({
          conversationId,
          employeeId: emp.id,
          role: ChatParticipantRole.MEMBER,
          canSendMessages: true,
        })),
        skipDuplicates: true,
      }),
      db.chatMessage.create({
        data: {
          conversationId,
          senderId: user.id,
          content: systemText,
          messageType: ChatMessageType.TEXT,
        },
      }),
      db.chatConversation.update({
        where: { id: conversationId },
        data: { updatedAt: now },
      }),
    ]);

    const groupTitle = conv.name || "Group";
    try {
      await db.notification.createMany({
        data: employeesToAdd.map((emp) => ({
          recipientId: emp.id,
          title: `Added to ${groupTitle}`,
          message: `${actorName} added you to ${groupTitle}`,
          type: "INFO",
          actionUrl: `/chat?c=${conversationId}`,
        })),
      });

      void sendChatPushNotifications({
        recipientIds: employeesToAdd.map((e) => e.id),
        senderId: user.id,
        payload: {
          messageId: systemMsg.id,
          conversationId,
          title: `${groupTitle}`,
          body: `${actorName} added you to ${groupTitle}`,
          senderName: actorName,
          url: `/chat?c=${conversationId}`,
          timestamp: now.toISOString(),
        },
      }).catch(() => {});
    } catch {
      // Non-blocking notification failure
    }

    revalidatePath("/chat");

    return NextResponse.json({
      success: true,
      addedCount: employeesToAdd.length,
      systemMessage: systemText,
      addedNames,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to add members.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
