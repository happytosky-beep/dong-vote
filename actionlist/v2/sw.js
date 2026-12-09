/* 3단지 라운지 — 앱 설치용 서비스 워커
 * 화면 파일은 "인터넷 먼저, 안 되면 저장본" 방식이라 업데이트가 바로 반영됨.
 * 데이터(구글 Apps Script)는 다른 주소라 여기서 저장하지 않음 (로그인 정보 보호). */
const CACHE = "lounge-v12";
const SHELL = ["./", "./index.html", "./theme.css", "./resident.js", "./faq.js", "./faq.json", "./pwa.js", "./tour.js", "./land3d.js", "./guide.html", "../minutes.js",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png", "./manifest.webmanifest"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;   // 같은 사이트 파일만
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("./")))
  );
});
