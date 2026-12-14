import * as webpush from "web-push";
import { db } from "@/lib/db";

export interface ChatPushPayload {
  messageId: string;
  conversationId: string;
  title: string;
  body: string;
  senderName: string;
  senderAvatar?: string | null;
  url: string;
  timestamp: string;
}

let vapidConfigured = false;
let vapidMissingWarned = false;

function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:admin@bharat-edge.com";

  if (!publicKey || !privateKey) {
    if (!vapidMissingWarned) {
      vapidMissingWarned = true;
      console.warn(
        "[WebPush] NEXT_PUBLIC_VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY is not set; skipping server Web Push dispatch."
      );
    }
    return false;
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
    return true;
  } catch (err) {
    console.error("[WebPush] Failed to configure VAPID details:", err);
    return false;
  }
}

export function isWebPushConfigured(): boolean {
  return ensureVapidConfigured();
}

/**
 * Dispatches Web Push notifications to all eligible recipients asynchronously.
 * Never throws or blocks the caller's message send flow.
 */
export async function sendChatPushNotifications({
  recipientIds,
  senderId,
  payload,
}: {
  recipientIds: string[];
  senderId?: string;
  payload: ChatPushPayload;
}): Promise<{ sent: number; failed: number; cleaned: number; skippedReason?: string }> {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0, cleaned: 0, skippedReason: "VAPID_NOT_CONFIGURED" };
  }

  const targetIds = Array.from(
    new Set(recipientIds.filter((id) => Boolean(id) && id !== senderId))
  );
  if (targetIds.length === 0) {
    return { sent: 0, failed: 0, cleaned: 0 };
  }

  try {
    const [prefs, subscriptions] = await Promise.all([
      db.chatNotificationPreference.findMany({
        where: { employeeId: { in: targetIds } },
        select: {
          employeeId: true,
          desktopEnabled: true,
          showMessagePreview: true,
          mutedConversationIds: true,
        },
      }),
      db.pushSubscription.findMany({
        where: { employeeId: { in: targetIds } },
        select: {
          id: true,
          employeeId: true,
          endpoint: true,
          p256dh: true,
          auth: true,
        },
      }),
    ]);

    if (subscriptions.length === 0) {
      return { sent: 0, failed: 0, cleaned: 0 };
    }

    const prefByEmployee = new Map(prefs.map((p) => [p.employeeId, p]));
    const staleSubscriptionIds: string[] = [];
    let sent = 0;
    let failed = 0;

    const tasks = subscriptions.map(async (sub) => {
      const pref = prefByEmployee.get(sub.employeeId);
      if (pref && !pref.desktopEnabled) return;
      if (pref?.mutedConversationIds?.includes(payload.conversationId)) return;

      const body =
        pref && pref.showMessagePreview === false
          ? "New message"
          : payload.body;

      const notificationJson = JSON.stringify({
        ...payload,
        body,
      });

      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          notificationJson,
          { TTL: 60 * 60 * 12 }
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          staleSubscriptionIds.push(sub.id);
        }
      }
    });

    await Promise.allSettled(tasks);

    if (staleSubscriptionIds.length > 0) {
      await db.pushSubscription
        .deleteMany({ where: { id: { in: staleSubscriptionIds } } })
        .catch(() => {});
    }

    return { sent, failed, cleaned: staleSubscriptionIds.length };
  } catch (err) {
    console.error("[WebPush] Unexpected dispatch error:", err);
    return { sent: 0, failed: 0, cleaned: 0 };
  }
}
