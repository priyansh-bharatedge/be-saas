"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import type { ConversationSummary } from "@/lib/actions/chat";
import {
  BrowserPermissionState,
  ChatNotificationPreferencesState,
  claimNotificationForMessage,
  DEFAULT_CHAT_NOTIFICATION_PREFS,
  getNotificationPermissionState,
  playChatNotificationChime,
  registerChatServiceWorker,
  requestDesktopNotificationPermission,
  showNativeDesktopNotification,
  syncExistingPushSubscription,
  unsubscribeDesktopPush,
} from "@/lib/chat/notification-client";
import { ChatToastItem, ChatToastStack } from "./ChatToastStack";

interface ChatNotificationContextValue {
  preferences: ChatNotificationPreferencesState;
  permissionState: BrowserPermissionState;
  updatePreferences: (patch: Partial<ChatNotificationPreferencesState>) => Promise<void>;
  toggleMuteConversation: (conversationId: string) => Promise<void>;
  enableDesktopNotifications: () => Promise<BrowserPermissionState>;
  sendTestNotification: () => Promise<void>;
  setActiveConversationId: (conversationId: string | null) => void;
  processIncomingConversations: (conversations: ConversationSummary[]) => void;
}

const ChatNotificationContext = createContext<ChatNotificationContextValue>({
  preferences: DEFAULT_CHAT_NOTIFICATION_PREFS,
  permissionState: "default",
  updatePreferences: async () => {},
  toggleMuteConversation: async () => {},
  enableDesktopNotifications: async () => "default",
  sendTestNotification: async () => {},
  setActiveConversationId: () => {},
  processIncomingConversations: () => {},
});

function formatIstClock(iso?: string): string {
  try {
    const dt = iso ? new Date(iso) : new Date();
    return dt.toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "";
  }
}

function formatMessagePreview(
  conv: ConversationSummary,
  showPreview: boolean
): string {
  if (!showPreview) return "New message";
  const last = conv.lastMessage;
  if (!last) return "New message";
  if (last.messageType === "IMAGE") return "📷 Photo";
  if (last.messageType === "DOCUMENT" || last.messageType === "FILE") {
    return "📎 Document";
  }
  const text = (last.content || "").trim();
  if (!text) return "New message";
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

export function ChatNotificationProvider({
  userId,
  children,
}: {
  userId?: string | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [preferences, setPreferences] = useState<ChatNotificationPreferencesState>(
    DEFAULT_CHAT_NOTIFICATION_PREFS
  );
  const [permissionState, setPermissionState] =
    useState<BrowserPermissionState>("default");
  const [toasts, setToasts] = useState<ChatToastItem[]>([]);

  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const permissionRef = useRef(permissionState);
  permissionRef.current = permissionState;
  const activeConversationIdRef = useRef<string | null>(null);
  const lastSeenByConvRef = useRef<Map<string, string>>(new Map());
  const hasBaselineRef = useRef(false);

  // Reset baseline when user changes
  useEffect(() => {
    hasBaselineRef.current = false;
    lastSeenByConvRef.current.clear();
  }, [userId]);

  // Register Service Worker, sync existing subscription, and load user preferences
  useEffect(() => {
    if (!userId) return;

    setPermissionState(getNotificationPermissionState());
    registerChatServiceWorker().then(() => {
      syncExistingPushSubscription();
    });

    fetch("/api/chat/notification-preferences")
      .then((res) => res.json())
      .then((data) => {
        if (data?.success && data.preferences) {
          setPreferences({
            desktopEnabled: data.preferences.desktopEnabled ?? true,
            inAppPopupEnabled: data.preferences.inAppPopupEnabled ?? true,
            soundEnabled: data.preferences.soundEnabled ?? true,
            showMessagePreview: data.preferences.showMessagePreview ?? true,
            mutedConversationIds: Array.isArray(data.preferences.mutedConversationIds)
              ? data.preferences.mutedConversationIds
              : [],
          });
        }
      })
      .catch(() => {});
  }, [userId]);

  const navigateToConversation = useCallback(
    (conversationId: string) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("chat:open-conversation", {
            detail: { conversationId },
          })
        );
        if (window.location.pathname.startsWith("/chat")) {
          return;
        }
      }
      router.push(`/chat?c=${encodeURIComponent(conversationId)}`);
    },
    [router]
  );

  // Handle Service Worker notification clicks while a tab is open
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const handler = (event: MessageEvent) => {
      if (
        event.data?.type === "CHAT_NOTIFICATION_CLICK" &&
        typeof event.data.conversationId === "string" &&
        event.data.conversationId
      ) {
        navigateToConversation(event.data.conversationId);
      }
    };
    navigator.serviceWorker.addEventListener("message", handler);
    return () => navigator.serviceWorker.removeEventListener("message", handler);
  }, [navigateToConversation]);

  const setActiveConversationId = useCallback((conversationId: string | null) => {
    activeConversationIdRef.current = conversationId;
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleToastClick = useCallback(
    (item: ChatToastItem) => {
      dismissToast(item.id);
      if (item.conversationId && item.conversationId !== "test-notification") {
        navigateToConversation(item.conversationId);
      }
    },
    [dismissToast, navigateToConversation]
  );

  const updatePreferences = useCallback(
    async (patch: Partial<ChatNotificationPreferencesState>) => {
      setPreferences((prev) => ({ ...prev, ...patch }));
      if (patch.desktopEnabled === false) {
        await unsubscribeDesktopPush();
      } else if (patch.desktopEnabled === true) {
        await syncExistingPushSubscription();
      }
      try {
        const res = await fetch("/api/chat/notification-preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (data?.success && data.preferences) {
          setPreferences(data.preferences);
        }
      } catch {
        // Ignore transient network error
      }
    },
    []
  );

  const toggleMuteConversation = useCallback(async (conversationId: string) => {
    try {
      const res = await fetch("/api/chat/notification-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toggleMuteConversationId: conversationId }),
      });
      const data = await res.json();
      if (data?.success && data.preferences) {
        setPreferences(data.preferences);
      }
    } catch {
      // Ignore transient network error
    }
  }, []);

  const enableDesktopNotifications = useCallback(async () => {
    const { permission } = await requestDesktopNotificationPermission();
    setPermissionState(permission);
    if (permission === "granted") {
      await updatePreferences({ desktopEnabled: true });
    }
    return permission;
  }, [updatePreferences]);

  const sendTestNotification = useCallback(async () => {
    const prefs = preferencesRef.current;
    if (prefs.soundEnabled) {
      playChatNotificationChime();
    }

    const res = await fetch("/api/chat/push/test", { method: "POST" }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;

    if (prefs.inAppPopupEnabled) {
      setToasts((prev) => [
        ...prev.slice(-2),
        {
          id: `test-${Date.now()}`,
          messageId: `test-${Date.now()}`,
          conversationId: "test-notification",
          title: "BharatEdge Team Chat",
          subtitle: "Notification Test",
          body: "In-app & desktop notifications are active!",
          initials: "BE",
          istTime: formatIstClock(),
          isGroup: false,
        },
      ]);
    }

    // If server push wasn't sent (e.g., VAPID keys not set in .env), fire native client notification
    if (
      prefs.desktopEnabled &&
      permissionRef.current === "granted" &&
      (!data?.pushConfigured || !data?.sent)
    ) {
      await showNativeDesktopNotification({
        title: "BharatEdge Team Chat",
        body: "Desktop notifications are working!",
        conversationId: "test-notification",
        url: "/chat",
      });
    }
  }, []);

  const processIncomingConversations = useCallback(
    (conversations: ConversationSummary[]) => {
      if (!userId || !Array.isArray(conversations)) return;

      if (!hasBaselineRef.current) {
        for (const conv of conversations) {
          if (conv.lastMessage?.id) {
            lastSeenByConvRef.current.set(conv.id, conv.lastMessage.id);
          }
        }
        hasBaselineRef.current = true;
        return;
      }

      const prefs = preferencesRef.current;
      const isTabFocused =
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        document.hasFocus();

      for (const conv of conversations) {
        const last = conv.lastMessage;
        if (!last?.id) continue;

        const prevId = lastSeenByConvRef.current.get(conv.id);
        if (prevId === last.id) continue;
        lastSeenByConvRef.current.set(conv.id, last.id);

        if (
          last.senderId === userId ||
          (last as { isDeleted?: boolean }).isDeleted ||
          conv.unreadCount <= 0
        ) {
          continue;
        }
        if (prefs.mutedConversationIds.includes(conv.id)) {
          continue;
        }
        if (!claimNotificationForMessage(last.id)) {
          continue;
        }

        const isViewingThisThread =
          isTabFocused && activeConversationIdRef.current === conv.id;
        if (isViewingThisThread) {
          continue;
        }

        if (prefs.soundEnabled) {
          playChatNotificationChime();
        }

        const preview = formatMessagePreview(conv, prefs.showMessagePreview);
        const meParticipant = conv.participants?.find((p) => p.employeeId === userId);
        const rawText = (last.content || "").toLowerCase();
        const isMentioned =
          conv.isGroup &&
          Boolean(last.content) &&
          (/@everyone\b/i.test(last.content || "") ||
            (meParticipant?.name
              ? rawText.includes(`@${meParticipant.name.toLowerCase()}`)
              : false));
        const title = conv.isGroup
          ? isMentioned
            ? `${last.senderName} mentioned you in ${conv.name}`
            : `${conv.name} · ${last.senderName}`
          : last.senderName || conv.name;

        if (isTabFocused && prefs.inAppPopupEnabled) {
          setToasts((prev) => [
            ...prev.slice(-2),
            {
              id: `${last.id}-${Date.now()}`,
              messageId: last.id,
              conversationId: conv.id,
              title,
              subtitle: conv.isGroup ? conv.subtitle : undefined,
              body: preview,
              avatarUrl: conv.avatarUrl || conv.otherParticipant?.avatarUrl || null,
              initials: (conv.name || "C").slice(0, 2).toUpperCase(),
              istTime: formatIstClock(last.createdAt),
              isGroup: conv.isGroup,
            },
          ]);
        } else if (
          !isTabFocused &&
          prefs.desktopEnabled &&
          permissionRef.current === "granted"
        ) {
          showNativeDesktopNotification({
            title,
            body: preview,
            icon: conv.avatarUrl || conv.otherParticipant?.avatarUrl || null,
            conversationId: conv.id,
            url: `/chat?c=${encodeURIComponent(conv.id)}`,
            onClick: () => navigateToConversation(conv.id),
          });
        }
      }
    },
    [userId, navigateToConversation]
  );

  return (
    <ChatNotificationContext.Provider
      value={{
        preferences,
        permissionState,
        updatePreferences,
        toggleMuteConversation,
        enableDesktopNotifications,
        sendTestNotification,
        setActiveConversationId,
        processIncomingConversations,
      }}
    >
      {children}
      <ChatToastStack
        toasts={toasts}
        onDismiss={dismissToast}
        onSelect={handleToastClick}
      />
    </ChatNotificationContext.Provider>
  );
}

export function useChatNotifications() {
  return useContext(ChatNotificationContext);
}
