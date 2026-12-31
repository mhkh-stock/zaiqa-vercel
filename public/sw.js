// Zaiqa service worker — real-app update + offline shell (v1.4.93).
// Shell/static: cache-first with background refresh.
// Public API (restaurants/menus/categories/plans): network-first, then
// the last saved copy offline, stamped so the app can warn it is stale.
// Private API (account/orders/dashboard/auth): NEVER cached here — the
// app keeps a role-scoped snapshot on the device and clears it on
// logout; /api/version is never cached (update checks must be live).
// A new worker WAITS until the user presses Update in the app, which
// posts SKIP_WAITING; the page then does a small restart (reload) with
// the hash route + cart (localStorage) preserved — like a real app.
'use strict';
var VERSION = '1.4.93';
var CACHE = 'zaiqa-v' + VERSION;
var PUBLIC_CACHE = 'zaiqa-public-v' + VERSION;
var SHELL = ['/', '/index.html', '/styles.css', '/app.js', '/update.js',
  '/favicon.svg', '/icon.svg', '/icon-192.svg', '/icon-512.svg',
  '/icon-maskable.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable.png',
  '/apple-touch-icon.png', '/bg.svg', '/site.webmanifest', '/placeholder.svg',
  '/privacy.html', '/terms.html', '/delete-account.html', '/404.html'];
var PUBLIC_API = [/^\/api\/vendors$/, /^\/api\/vendors\/\d+$/, /^\/api\/categories$/, /^\/api\/plans$/];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) {
        return Promise.allSettled(SHELL.map(function (u) { return cache.add(u); }));
      })
      .catch(function () { /* shell precache is best-effort */ })
  );
  // No skipWaiting here: the new version waits for the user's Update tap.
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (k) {
          return (k === CACHE || k === PUBLIC_CACHE) ? null : caches.delete(k);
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

// Cache a clone of a successful response; the caller passes the
// returned promise to event.waitUntil so the worker is not killed
// before the put lands.
function cachePut(cacheName, key, resPromise) {
  return resPromise.then(function (res) {
    if (!res || !res.ok) return null;
    var copy = res.clone();
    return caches.open(cacheName).then(function (c) { return c.put(key, copy); });
  }).catch(function () { return null; });
}

function offlineJson(message) {
  return new Response(JSON.stringify({ error: message, offline: true }),
    { status: 503, headers: { 'Content-Type': 'application/json', 'X-Zaiqa-Offline': '1' } });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return; // mutations: app queues drafts itself
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // images etc: browser default

  var isPublicApi = PUBLIC_API.some(function (re) { return re.test(url.pathname); });
  if (isPublicApi) {
    // Network-first; offline serves the last saved public copy with a
    // stamp header. Search queries fall back to the unfiltered saved
    // list and the app filters it locally (cached search).
    var apiFetch = fetch(req);
    event.waitUntil(cachePut(PUBLIC_CACHE, req, apiFetch));
    event.respondWith(
      apiFetch.catch(function () {
        return caches.open(PUBLIC_CACHE).then(function (cache) {
          return cache.match(req, { ignoreSearch: true }).then(function (hit) {
            if (!hit) return offlineJson('You are offline and this was not saved on this device yet. Connect once to save it.');
            var headers = new Headers(hit.headers);
            headers.set('X-Zaiqa-Offline', '1');
            return hit.blob().then(function (body) {
              return new Response(body, { status: 200, headers: headers });
            });
          });
        });
      })
    );
    return;
  }

  // Private API + version: network only, never cached in the worker.
  if (url.pathname.indexOf('/api/') === 0 || url.pathname === '/health' ||
      url.pathname === '/version.json' || url.pathname === '/sw.js') {
    event.respondWith(
      fetch(req).catch(function () {
        return offlineJson('You are offline. Check your connection and try again.');
      })
    );
    return;
  }

  // Page navigations: network-first, cached shell fallback (offline open).
  if (req.mode === 'navigate') {
    var navFetch = fetch(req);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      event.waitUntil(cachePut(CACHE, '/index.html', navFetch));
    }
    event.respondWith(
      navFetch.catch(function () {
        return caches.match(url.pathname).then(function (exact) {
          if (exact) return exact;
          if (url.pathname !== '/' && url.pathname !== '/index.html') {
            return offlineJson('You are offline. Check your connection and try again.');
          }
          return caches.match('/index.html').then(function (hit) {
            return hit || caches.match('/');
          });
        });
      })
    );
    return;
  }

  // Static assets: cache-first, refresh in background.
  var staticFetch = fetch(req);
  event.waitUntil(cachePut(CACHE, req, staticFetch));
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      return hit || staticFetch.catch(function () { return hit; });
    })
  );
});
