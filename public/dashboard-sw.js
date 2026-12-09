// GrowDesk store-management app (PWA). Registered by src/app/(merchant)/dashboard/pwa-setup.tsx.
// It caches nothing on purpose: orders and stock must always come fresh from the server.
// Push notifications for new orders will be added here later (Web Push).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
