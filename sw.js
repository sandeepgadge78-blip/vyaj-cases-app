const CACHE_NAME = "vyaj-cases-pro-v2-5-0";
const CORE_ASSETS = [
  "./index.html",
  "./manifest.json",
  "./css/design-system.css",
  "./css/themes-enterprise.css",
  "./css/print-a4.css",
  "./src/main.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(CORE_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow("./"));
});
