// Zaiqa service worker — real-app update + offline shell (v1.4.16).
// Shell/static: cache-first with background refresh. API: network-first
// (never serve stale prices/orders; /api/version is never cached).
// A new worker WAITS until the user presses Update in the app, which
// posts SKIP_WAITING; the page then does a small restart (reload) with
// the hash route + cart (localStorage) preserved — like a real app.
'use strict';
var VERSION = '1.4.16';
var CACHE = 'zaiqa-v' + VERSION;
var SHELL = ['/', '/index.html', '/styles.css', '/app.js', '/update.js',
  '/version.json', '/favicon.svg', '/icon.svg', '/icon-192.svg', '/icon-512.svg',
  '/icon-maskable.svg', '/bg.svg', '/site.webmanifest', '/placeholder.svg',
  '/privacy.html', '/terms.html', '/delete-account.html'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(SHELL); })
      .catch(function () { /* shell precache is best-effort */ })
  );
  // No skipWaiting here: the new version waits for the user's Update tap.
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (k) {
          return k === CACHE ? null : caches.delete(k);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data && event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION });
  }
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // images etc: browser default

  // API + version: network-first, never cached (update checks must be live).
  if (url.pathname.indexOf('/api/') === 0 || url.pathname === '/health' ||
      url.pathname === '/version.json' || url.pathname === '/sw.js') {
    event.respondWith(
      fetch(req).catch(function () {
        return new Response(JSON.stringify({ error: 'You are offline. Check your connection and try again.' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } });
      })
    );
    return;
  }

  // Page navigations: network-first, cached shell fallback (offline open).
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put('/index.html', copy); });
        return res;
      }).catch(function () {
        return caches.match('/index.html').then(function (hit) {
          return hit || caches.match('/');
        });
      })
    );
    return;
  }

  // Static assets: cache-first, refresh in background.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      var refresh = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || refresh;
    })
  );
});
