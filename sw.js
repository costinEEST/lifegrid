const CACHE_NAME = "lifegrid-__LIFEGRID_BUILD_VERSION__";
const APP_SHELL = [
  "/",
  "/index.html",
  "/css/app.css",
  "/js/app.js",
  "/js/build-info.js",
  "/js/api.js",
  "/js/calendar.js",
  "/js/crypto.js",
  "/js/dates.js",
  "/js/editor-state.js",
  "/js/db.js",
  "/js/poster.js",
  "/js/secure-store.js",
  "/js/sync.js",
  "/js/timezones.js",
  "/manifest.json"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  if (new URL(event.request.url).pathname.startsWith("/api/")) return;
  event.respondWith(fetch(event.request).then(response => {
    const copy = response.clone();
    caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
    return response;
  }).catch(() => caches.match(event.request).then(response => response || caches.match("/index.html"))));
});
