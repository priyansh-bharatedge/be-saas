"use client";

export type BrowserPermissionState =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

export interface ChatNotificationPreferencesState {
  desktopEnabled: boolean;
  inAppPopupEnabled: boolean;
  soundEnabled: boolean;
  showMessagePreview: boolean;
  mutedConversationIds: string[];
}

export const DEFAULT_CHAT_NOTIFICATION_PREFS: ChatNotificationPreferencesState = {
  desktopEnabled: true,
  inAppPopupEnabled: true,
  soundEnabled: true,
  showMessagePreview: true,
  mutedConversationIds: [],
};

const CHANNEL_NAME = "be-saas-chat-notify";
const seenMessageIds = new Set<string>();
let broadcastChannel: BroadcastChannel | null = null;
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let sharedAudioCtx: AudioContext | null = null;

function ensureBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
    broadcastChannel.onmessage = (event) => {
      if (event.data?.type === "SEEN_MESSAGE" && typeof event.data.messageId === "string") {
        rememberMessageId(event.data.messageId);
      }
    };
  }
  return broadcastChannel;
}

function rememberMessageId(messageId: string) {
  seenMessageIds.add(messageId);
  if (seenMessageIds.size > 500) {
    const first = seenMessageIds.values().next().value;
    if (first) seenMessageIds.delete(first);
  }
}

/**
 * Multi-tab deduplication: returns true only once across all open tabs
 * for a given messageId so sound & OS/in-app alerts never double-fire.
 */
export function claimNotificationForMessage(messageId: string): boolean {
  if (!messageId) return false;
  ensureBroadcastChannel();
  if (seenMessageIds.has(messageId)) {
    return false;
  }
  rememberMessageId(messageId);
  try {
    broadcastChannel?.postMessage({ type: "SEEN_MESSAGE", messageId });
  } catch {
    // Ignore closed channel
  }
  return true;
}

export function getNotificationPermissionState(): BrowserPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerChatServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator)
  ) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch((err) => {
        console.warn("[ChatNotify] Service worker registration skipped:", err);
        return null;
      });
  }
  return swRegistrationPromise;
}

async function subscribePushOnRegistration(
  registration: ServiceWorkerRegistration
): Promise<boolean> {
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  if (!vapidPublicKey || !("pushManager" in registration)) {
    return false;
  }

  try {
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });
    }

    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return false;
    }

    const res = await fetch("/api/chat/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: json.endpoint,
        keys: {
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
        },
        userAgent: navigator.userAgent,
      }),
    });
    return res.ok;
  } catch (err) {
    console.warn("[ChatNotify] Push subscription failed:", err);
    return false;
  }
}

export async function syncExistingPushSubscription(): Promise<void> {
  if (getNotificationPermissionState() !== "granted") return;
  const reg = await registerChatServiceWorker();
  if (reg) {
    await subscribePushOnRegistration(reg);
  }
}

/**
 * Must be called from an explicit user gesture (button click) to comply with Chrome.
 */
export async function requestDesktopNotificationPermission(): Promise<{
  permission: BrowserPermissionState;
  subscribed: boolean;
}> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { permission: "unsupported", subscribed: false };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }

  if (permission !== "granted") {
    return { permission, subscribed: false };
  }

  const reg = await registerChatServiceWorker();
  const subscribed = reg ? await subscribePushOnRegistration(reg) : false;
  return { permission, subscribed };
}

export async function unsubscribeDesktopPush(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
      await fetch("/api/chat/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      }).catch(() => {});
    }
  } catch {
    // Best-effort cleanup on logout/disable
  }
}

export async function showNativeDesktopNotification({
  title,
  body,
  icon,
  conversationId,
  url,
  onClick,
}: {
  title: string;
  body: string;
  icon?: string | null;
  conversationId: string;
  url: string;
  onClick?: () => void;
}): Promise<boolean> {
  if (getNotificationPermissionState() !== "granted") return false;

  const reg = await registerChatServiceWorker();
  if (reg && "showNotification" in reg) {
    try {
      await reg.showNotification(title, {
        body,
        icon: icon || "/favicon.ico",
        badge: "/favicon.ico",
        tag: `chat-${conversationId}`,
        data: { url, conversationId },
      });
      return true;
    } catch {
      // Fall through to window.Notification
    }
  }

  try {
    const n = new Notification(title, {
      body,
      icon: icon || "/favicon.ico",
      tag: `chat-${conversationId}`,
    });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

/**
 * Generates a subtle 2-note WhatsApp-inspired chime via Web Audio API.
 */
export function playChatNotificationChime(): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }

    const now = sharedAudioCtx.currentTime;
    const notes = [
      { freq: 880, start: 0, duration: 0.09 },
      { freq: 1174.66, start: 0.095, duration: 0.14 },
    ];

    for (const note of notes) {
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.08, now + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + note.start + note.duration
      );

      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  } catch {
    // Ignore autoplay restrictions before first user interaction
  }
}
