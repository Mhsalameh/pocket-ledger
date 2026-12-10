/* sw.js — lets the app open offline. Your data is in IndexedDB, not here; this only caches the app's own files. */
const CACHE = "pocket-ledger-v1";
const SHELL = ["./", "./index.html", "./screens.js", "./ledger.js", "./money.js", "./store.js", "./sms.js", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url), same = url.origin === location.origin;
  if (same && req.mode === "navigate") { // app page: always serve the cached shell, so shared texts (?text=) open offline too
    e.respondWith(fetch(req).then(r => { caches.open(CACHE).then(c => c.put("./", r.clone())); return r; }).catch(() => caches.match("./")));
    return;
  }
  if (same || /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) { // stale-while-revalidate
    e.respondWith(caches.match(req).then(hit => { const net = fetch(req).then(r => { if (r && (r.ok || r.type === "opaque")) caches.open(CACHE).then(c => c.put(req, r.clone())); return r; }).catch(() => hit); return hit || net; }));
  }
});
