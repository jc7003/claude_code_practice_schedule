// 先抓網路、失敗才用快取：班表永遠最新，離線時顯示上次看過的內容。
// data/ 是加密檔，快取起來沒有隱私問題。
const CACHE = "v2";
const PRECACHE = ["./", "index.html", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }))
  );
});

// 班表更新推播（Firebase Cloud Messaging，由 tools/notify.mjs 送出）。
// 收到就顯示通知；內容只有日期，不含姓名。
self.addEventListener("push", e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (err) {}
  const d = p.data || p.notification || {};
  e.waitUntil(self.registration.showNotification(d.title || "班表已更新", {
    body: d.body || "", icon: "icons/icon-192.png", tag: "schedule-update",
    data: { url: d.url || self.registration.scope }
  }));
});

// 點通知：網站已開著就切過去，否則開新視窗
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    for (const w of ws) if (w.url.startsWith(self.registration.scope) && "focus" in w) return w.focus();
    return clients.openWindow(url);
  }));
});
