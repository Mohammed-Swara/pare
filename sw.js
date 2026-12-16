/* ==========================================================================
   PARE - SERVICE WORKER FOR MOBILE WEB APP (PWA) INSTALLABILITY
   Network-first so live accounting sheets stay fresh, with offline fallback.
   ========================================================================== */

var CACHE_NAME = "pare-pwa-v2";
var ASSETS = [
  "./",
  "./index.html",
  "./history.html",
  "./taxi.html",
  "./settings.html",
  "./styles.css",
  "./config.js",
  "./i18n.js",
  "./store.js",
  "./ui-common.js",
  "./ledger.js",
  "./history.js",
  "./taxi.js",
  "./settings.js",
  "./manifest.json"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request)
      .then(function (res) {
        if (res && res.status === 200 && event.request.url.indexOf("script.google.com") === -1) {
          var clone = res.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, clone);
          });
        }
        return res;
      })
      .catch(function () {
        return caches.match(event.request);
      })
  );
});
