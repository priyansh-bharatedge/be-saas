/* BharatEdge Team Chat Service Worker (Web Push + Click Routing) */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = {
      title: "BharatEdge Team Chat",
      body: event.data.text() || "New message",
      url: "/chat",
      conversationId: "general",
    };
  }

  const conversationId = payload.conversationId || "general";
  const title = payload.title || payload.senderName || "BharatEdge Team Chat";
  const body = payload.body || "New message";
  const icon = payload.senderAvatar || "/favicon.ico";
  const url = payload.url || (conversationId !== "general" ? `/chat?conversationId=${conversationId}` : "/chat");

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      const isActivelyViewingThread = windowClients.some((client) => {
        if (!client.focused) return false;
        const clientUrl = client.url || "";
        return (
          clientUrl.includes(`conversationId=${conversationId}`) ||
          clientUrl.includes(`c=${conversationId}`)
        );
      });

      if (isActivelyViewingThread) {
        return;
      }

      await self.registration.showNotification(title, {
        body,
        icon,
        badge: "/favicon.ico",
        tag: `chat-${conversationId}`,
        renotify: true,
        data: {
          url,
          conversationId,
          messageId: payload.messageId || null,
        },
      });
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const conversationId = data.conversationId || "";
  const targetUrl = data.url || (conversationId ? `/chat?conversationId=${conversationId}` : "/chat");

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      if (windowClients.length > 0) {
        const preferred =
          windowClients.find((c) => c.url && c.url.includes("/chat")) ||
          windowClients[0];

        await preferred.focus();
        preferred.postMessage({
          type: "CHAT_NOTIFICATION_CLICK",
          conversationId,
          url: targetUrl,
        });

        if ("navigate" in preferred && (!preferred.url || !preferred.url.includes(targetUrl))) {
          try {
            await preferred.navigate(targetUrl);
          } catch {
            // postMessage fallback handles navigation cleanly
          }
        }
        return;
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
