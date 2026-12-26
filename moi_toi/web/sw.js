// Luôn ưu tiên bản mới từ mạng. Bộ nhớ đệm chỉ dùng khi mất mạng, và không bao giờ giữ dữ liệu cá nhân.
const CACHE = "moitoi-2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !(url.pathname === "/app" || url.pathname.startsWith("/static/"))) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(async () => (await caches.match(e.request)) ?? Response.error()));
});
