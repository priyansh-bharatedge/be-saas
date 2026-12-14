import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { sendChatPushNotifications, isWebPushConfigured } from "@/lib/chat/web-push";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
    }

    const timestamp = new Date().toISOString();
    const pushConfigured = isWebPushConfigured();

    const result = await sendChatPushNotifications({
      recipientIds: [user.id],
      payload: {
        messageId: `test-${Date.now()}`,
        conversationId: "test-notification",
        title: "BharatEdge Team Chat",
        body: "Test notification: Desktop & in-app alerts are working!",
        senderName: user.name || "BharatEdge",
        senderAvatar: user.avatarUrl || null,
        url: "/chat",
        timestamp,
      },
    });

    return NextResponse.json({
      success: true,
      pushConfigured,
      ...result,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to send test notification.",
      },
      { status: 500 }
    );
  }
}
