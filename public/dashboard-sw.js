// GrowDesk store-management app (PWA). Registered by src/app/(merchant)/dashboard/pwa-setup.tsx.
// It caches nothing on purpose: orders and stock must always come fresh from the server.
// Web Push for new orders: sent by the Edge Function order-push (migration 202612090015).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === "string" ? data.title : "GrowDesk";
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === "string" ? data.body : "Có đơn hàng mới.",
    icon: "/pwa/icon-192.png",
    badge: "/pwa/icon-192.png",
    // One notification per order: a repeat replaces it instead of stacking.
    tag: typeof data.tag === "string" ? data.tag : undefined,
    renotify: true,
    data: { url: typeof data.url === "string" && data.url.startsWith("/dashboard") ? data.url : "/dashboard" },
  }));
});

// Tapping the notification focuses an open GrowDesk window on that page, or opens one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/dashboard", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).pathname.startsWith("/dashboard"));
    if (open) {
      await open.focus();
      if ("navigate" in open) await open.navigate(url).catch(() => undefined);
      return;
    }
    await self.clients.openWindow(url);
  })());
});
