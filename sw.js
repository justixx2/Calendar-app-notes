// Service worker: works offline, but always prefers fresh app code when online.
// Bump VERSION whenever app files change so old caches are cleared.
var VERSION = 'v32';
var APP_CACHE = 'task-calendar-app-' + VERSION;
var FONT_CACHE = 'task-calendar-fonts';

var APP_FILES = [
  './',
  './index.html',
  './css/app.css',
  './js/app.js',
  './js/dates.js',
  './js/util.js',
  './js/schedule.js',
  './js/model.js',
  './js/store.js',
  './js/icons.js',
  './js/journal.js',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];

var NETWORK_TIMEOUT_MS = 3000;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(APP_CACHE).then(function (c) { return c.addAll(APP_FILES); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== APP_CACHE && k !== FONT_CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

/** Network first, but give up after a few seconds on a bad connection and use the cache. */
function networkFirst(request) {
  return caches.open(APP_CACHE).then(function (cache) {
    // no-cache: always revalidate with the server, so the browser's HTTP cache can never
    // hand back an old stylesheet next to new code (that mix is what breaks the layout).
    var fresh = request.mode === 'navigate'
      ? fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
      : fetch(request, { cache: 'no-cache' });
    var network = fresh.then(function (res) {
      if (res && res.ok) cache.put(request, res.clone());
      return res;
    });
    var timeout = new Promise(function (resolve) {
      setTimeout(function () {
        cache.match(request, { ignoreSearch: true }).then(function (hit) { if (hit) resolve(hit); });
      }, NETWORK_TIMEOUT_MS);
    });
    return Promise.race([network, timeout]).catch(function () {
      return cache.match(request, { ignoreSearch: true }).then(function (hit) {
        return hit || (request.mode === 'navigate' ? cache.match('./index.html') : Response.error());
      });
    });
  });
}

/** Fonts never change: serve from cache, fetch once. */
function cacheFirst(request) {
  return caches.open(FONT_CACHE).then(function (cache) {
    return cache.match(request).then(function (hit) {
      return hit || fetch(request).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
        return res;
      });
    });
  });
}

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin === self.location.origin) {
    e.respondWith(networkFirst(e.request));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(e.request));
  }
});

// Tapping a journal reminder opens (or focuses) the app on that note.
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var noteId = e.notification.data && e.notification.data.note;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if ('focus' in list[i]) {
          if (noteId) list[i].postMessage({ openNote: noteId });
          return list[i].focus();
        }
      }
      return self.clients.openWindow(noteId ? './?note=' + noteId : './');
    })
  );
});
