/* Service worker: precaches the whole app so the installed PWA works offline.
   Bump CACHE_NAME whenever the lists below or any cached asset changes. */
'use strict';

const CACHE_NAME = 'salawat-reminder-v10';

/* Core files: installation fails if any of these is missing. */
const APP_SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './manifest.webmanifest',
  './assets/favicon.svg',
  './assets/apple-touch-icon.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png'
];

/* Voice clips are cached best-effort so a clip that has not been recorded yet
   (such as audio/9.mp3) never blocks installation or offline support. A missing
   clip simply falls back to the visual reminder and chime; once it is added to
   audio/ it is picked up on the next worker install or cached on first play.
   audio/7.mp3 is still cached even though its dhikr is no longer in rotation. */
const AUDIO_FILES = [
  './audio/0.mp3',
  './audio/1.mp3',
  './audio/2.mp3',
  './audio/3.mp3',
  './audio/4.mp3',
  './audio/5.mp3',
  './audio/6.mp3',
  './audio/7.mp3',
  './audio/8.mp3',
  './audio/keepalive.mp3'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache
          .addAll(APP_SHELL)
          .then(() =>
            Promise.all(AUDIO_FILES.map((url) => cache.add(url).catch(() => {})))
          )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  /* Pages: try the network so updates show up, fall back to the cached shell offline. */
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  /* Static assets (CSS, JS, icons, audio): cache first, then network as a fallback. */
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;

      return fetch(request).then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    })
  );
});
