const CACHE = "chess-trainer-v1";
const ASSETS = [
  "./", "index.html", "style.css", "app.js", "manifest.webmanifest",
  "vendor/chess.js", "vendor/stockfish-19-lite-single.js", "vendor/stockfish-19-lite-single.wasm",
  "pieces/wK.svg","pieces/wQ.svg","pieces/wR.svg","pieces/wB.svg","pieces/wN.svg","pieces/wP.svg",
  "pieces/bK.svg","pieces/bQ.svg","pieces/bR.svg","pieces/bB.svg","pieces/bN.svg","pieces/bP.svg"
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return res;
    }))
  );
});
