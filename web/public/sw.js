// Offline support: cache the app shell so EquipWorthy opens without a connection.
// Card data and prices always come from the network (and the app's local storage).
const CACHE = "equipworthy-v2";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["./", "./index.html", "./manifest.webmanifest", "./favicon.svg"])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  // Night City Bingo Book lives under /cyberpunk/ on the same site. Leave it alone, or its page
  // would be saved as EquipWorthy's offline page.
  if (url.pathname.startsWith(new URL("./cyberpunk/", self.registration.scope).pathname)) return;
  if (req.mode === "navigate") {
    // Network first for the page so updates arrive; fall back to the cached shell.
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put("./index.html", copy));
      return res;
    }).catch(() => caches.match("./index.html")));
    return;
  }
  // Data files (the drop calendar) change: network first.
  if (url.pathname.endsWith(".json")) {
    e.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }
  // Hashed build assets never change: cache first.
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});
