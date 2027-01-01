const CACHE_NAME = "vyaj-cases-pro-v__RELEASE__";
const CORE_ASSETS = /*ASSETS*/[];
const SDK_ASSETS = /*SDK*/[];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(async (c) => {
      await c.addAll(CORE_ASSETS.length ? CORE_ASSETS : ["./index.html", "./manifest.json"]).catch(() => {});
      if (SDK_ASSETS.length) {
        await Promise.all(SDK_ASSETS.map((u) => fetch(u, { mode: "cors" }).then((r) => (r && r.ok ? c.put(u, r) : undefined)).catch(() => {})));
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isPinnedSdk = SDK_ASSETS.includes(e.request.url) || url.hostname === "www.gstatic.com";
  if (!isSameOrigin && !isPinnedSdk) return;
  if (isPinnedSdk) {
    e.respondWith(
      caches.match(e.request).then((cached) => cached || fetch(e.request).then((res) => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE_NAME).then((c) => c.put(e.request, copy)).catch(() => {}); }
        return res;
      }))
    );
    return;
  }
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || (e.request.mode === "navigate" ? caches.match("./index.html") : Response.error())))
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("./"));
});
