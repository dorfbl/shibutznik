// Minimal push-only service worker — no offline caching, just Web Push
// display. Lives at the origin root (Vite copies public/ verbatim) so it
// can control the whole app (classic at / and the new app under /next/).

// No caches here, so a new version can take over at once: an updated sw.js
// (nginx serves it with no-cache) replaces the old one on the next visit
// instead of waiting for every tab to close.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "SQUADIO";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icon.svg",
      badge: "/icon.svg",
      dir: "rtl",
      lang: "he",
      data: { url: data.url || "/next/" }
    })
  );
});

// Where a tap goes: the new app under /next/, on the screen the push names
// (?go=…). Only same-origin /next/ addresses are accepted; anything else —
// including pushes sent before this version, which carry no address — opens
// /next/ itself. An open /next/ window is reused (navigated, then focused);
// otherwise a new one is opened — inside the installed app when /next/ is in
// its scope.
function destination(raw) {
  try {
    const url = new URL(raw || "/next/", self.location.origin);
    if (url.origin === self.location.origin && url.pathname.startsWith("/next/")) return url.href;
  } catch { /* fall through */ }
  return new URL("/next/", self.location.origin).href;
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = destination(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = windows.find((client) => new URL(client.url).pathname.startsWith("/next/"));
    if (app) {
      try {
        const navigated = "navigate" in app ? await app.navigate(target) : null;
        return (navigated || app).focus();
      } catch { /* not controlled by this worker yet — open a fresh window instead */ }
    }
    if (self.clients.openWindow) return self.clients.openWindow(target);
  })());
});
