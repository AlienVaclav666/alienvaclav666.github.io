const CACHE_NAME = 'midi-arp-v41';
const ASSETS = [
  './midiSeqArp.html',
  './midiSeqArp.css',
  './main.js',
  './js/state.js',
  './js/audio.js',
  './js/metronome.js',
  './js/freehand-timeline-helpers.js',
  './js/freehand-timeline.js',
  './js/freehand-playback.js',
  './js/freehand-edit.js',
  './js/freehand.js',
  './js/patterns.js',
  './js/step-output.js',
  './js/scheduler.js',
  './js/midi-clock.js',
  './js/midi-devices.js',
  './js/midi-messages.js',
  './js/ui-sync.js',
  './js/ui-tabs.js',
  './js/ui-tempo.js',
  './js/ui-mode-events.js',
  './js/ui-setup-events.js',
  './js/ui-midi-events.js',
  './manifest.json',
  './icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
    .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.map((key) => {
        if (key !== CACHE_NAME) return caches.delete(key);
      })
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  e.respondWith(
    fetch(e.request).then((response) => {
      if (response.status === 200) {
        const responseClone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(e.request, responseClone));
      }
      return response;
    }).catch(() => caches.match(e.request))
  );
});
