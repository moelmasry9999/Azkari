const CACHE_NAME = 'azkari-pwa-v107';
const AZKARI_ABS_URL = 'https://moelmasry9999.github.io/Azkari/';

const CORE_ASSETS = [
  './',
  './index.html',
  './quran.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png'
];


self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_ASSETS);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => (key.startsWith('azkari-pwa-') || key.startsWith('azkari-mushaf-')) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});


/* تحميل نص المصحف والتجويد والتفسير للأوفلاين بعد أول فتح */
self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type !== 'prefetch-mushaf') return;
  const conn = self.navigator && self.navigator.connection;
  if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const urls = [];
    for (let j = 1; j <= 30; j++) urls.push('./tj/j' + j + '.json');
    urls.push('./tafsir.json');
    for (const u of urls) {
      try {
        const hit = await cache.match(u);
        if (!hit) await cache.add(u);
      } catch (error) { /* نكمل الباقي */ }
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);



  /* خطوط صفحات المصحف المدني: كاش أول مرة وبعدها أوفلاين */
  if (url.hostname === 'verses.quran.foundation' && url.pathname.indexOf('/fonts/') !== -1) {
    event.respondWith((async () => {
      const cache = await caches.open('azkari-qcf-fonts');
      const hit = await cache.match(request);
      if (hit) return hit;
      try {
        const res = await fetch(request);
        if (res && res.ok) cache.put(request, res.clone());
        return res;
      } catch (e) { return hit || Response.error(); }
    })());
    return;
  }

  /* تلاوة القرآن: تتقرأ من الكاش لو اتحملت، وإلا من النت */
  if (url.hostname === 'everyayah.com') {
    event.respondWith((async () => {
      const key = url.origin + url.pathname;
      const cache = await caches.open('azkari-quran-audio');
      const hit = await cache.match(key);
      if (hit) return hit;
      return fetch(request);
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  /* الصوت: يتقرأ من الكاش بالمسار بس، عشان طلبات Range بتاعة <audio> */
  if (url.pathname.indexOf('/audio/') !== -1) {
    event.respondWith((async () => {
      const key = url.origin + url.pathname;
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(key, { ignoreSearch: true, ignoreVary: true });
      if (cached) return cached;
      try {
        const response = await fetch(key, { cache: 'no-store' });
        if (response && response.ok) cache.put(key, response.clone());
        return response;
      } catch (error) {
        throw error;
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const isPage = request.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/quran.html');
    if (isPage) {
      const pageKey = url.pathname.endsWith('/quran.html') ? './quran.html' : './index.html';
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(pageKey, response.clone());
        }
        return response;
      } catch (error) {
        const fallback = await caches.match(pageKey);
        if (fallback) return fallback;
        throw error;
      }
    }
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok && (response.type === 'basic' || response.type === 'default')) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      throw error;
    }
  })());
});

/* ===== إشعارات Web Push ===== */
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  let defTitle = 'أذكاري', defBody = 'وقت الأذكار';
  try {
    const h = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hour12: false }).format(new Date());
    if (h >= 4 && h < 11) { defBody = 'وقت أذكار الصباح — افتح أذكاري واقراها'; }
    else if (h >= 15 && h < 21) { defBody = 'وقت أذكار المساء — افتح أذكاري واقراها'; }
    else { defBody = 'فاضل شوية على أذكارك — افتح أذكاري'; }
  } catch (e) {}
  const title = d.title || defTitle;
  const opts = {
    body: d.body || defBody,
    icon: './icon-192.png',
    badge: './icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: d.tag || 'azkari-reminder',
    renotify: true,
    data: { url: d.url || AZKARI_ABS_URL }
  };
  event.waitUntil((async () => {
    try { await self.registration.showNotification(title, opts); } catch (e) {}
    /* بلّغ أي تاب مفتوح للموقع بالنص اللي وصل، عشان الصفحة تنطقه */
    try {
      const list = await clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of list) {
        try { c.postMessage({ type: 'azkari-push', title, body: opts.body, tag: opts.tag }); } catch (e) {}
      }
    } catch (e) {}
  })());
});

self.addEventListener('notificationclick', event => {
  try { event.notification.close(); } catch (e) {}
  let target = AZKARI_ABS_URL;
  try {
    const d = event.notification.data || {};
    if (d.url) target = new URL(d.url, self.registration.scope).href;
  } catch (e) { target = AZKARI_ABS_URL; }

  event.waitUntil((async () => {
    /* نسيّب أثر للنيّة قبل فتح الصفحة، عشان لو النظام فتح التطبيق من غير الـ query */
    try {
      const c = await caches.open('azkari-intent');
      await c.put('/__intent', new Response(JSON.stringify({ url: target, at: Date.now() }), { headers: { 'content-type': 'application/json' } }));
    } catch (e) {}

    /* ١) لو فيه تاب مفتوح للموقع: روح عليه */
    try {
      const list = await clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of list) {
        if (c.url.indexOf(self.registration.scope) === 0 && 'focus' in c) {
          try { await c.navigate(target); } catch (e) {}
          try { return await c.focus(); } catch (e) {}
          return;
        }
      }
    } catch (e) {}

    /* ٢) مفيش تاب: افتح واحد — بالرابط الكامل، وبعدين بالرابط المختصر */
    try { if (clients.openWindow) return await clients.openWindow(target); } catch (e) {}
    try { if (clients.openWindow) return await clients.openWindow(AZKARI_ABS_URL); } catch (e) {}
  })());
});
