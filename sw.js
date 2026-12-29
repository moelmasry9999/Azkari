const CACHE_NAME = 'azkari-pwa-v108';
const AZKARI_ABS_URL = 'https://moelmasry9999.github.io/Azkari/';

const CORE_ASSETS = [
  './',
  './index.html',
  './quran.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
  /* خطوط المصحف والواجهة (محلية بدل جوجل) عشان تشتغل أوفلاين */
  './fonts/UthmanicHafs1Ver18.woff2',
  './fonts/gf/amiriquran-400-arabic.woff2',
  './fonts/gf/amiriquran-400-latin.woff2',
  './fonts/gf/cairo-400-arabic.woff2',
  './fonts/gf/cairo-400-latin.woff2',
  './fonts/gf/cairo-400-latin-ext.woff2',
  './fonts/gf/cairo-600-arabic.woff2',
  './fonts/gf/cairo-600-latin.woff2',
  './fonts/gf/cairo-600-latin-ext.woff2',
  './fonts/gf/cairo-700-arabic.woff2',
  './fonts/gf/cairo-700-latin.woff2',
  './fonts/gf/cairo-700-latin-ext.woff2'
];


self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    /* كل ملف لوحده: لو واحد فشل ما يفشّلش التثبيت كله */
    await Promise.all(CORE_ASSETS.map(u => cache.add(u).catch(() => {})));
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


/* ===== تحميل ملفات المصحف للقراءة من غير نت بعد أول فتح ===== */
/* نص القرآن (quran-meta.json + ملف لكل جزء في qt/) + تخطيط الـ604 صفحة + بيانات التجويد (tj2) + التفسير.
   التلاوة (الصوت 18 ميجا) مش هنا — بتتحمّل بقرار من المستخدم من صفحة المصحف. */
function mushafUrls() {
  const urls = ['./quran-meta.json'];
  for (let j = 1; j <= 30; j++) urls.push('./qt/j' + j + '.json');
  for (let p = 1; p <= 604; p++) urls.push('./layout/p' + p + '.json');
  for (let j = 1; j <= 30; j++) urls.push('./tj2/j' + j + '.json');
  urls.push('./tafsir.json');
  return urls;
}

async function prefetchMushaf() {
  const conn = self.navigator && self.navigator.connection;
  if (conn && conn.saveData) return { skipped: 'saveData', done: 0, total: 0 };
  const cache = await caches.open(CACHE_NAME);
  const urls = mushafUrls();
  let i = 0, done = 0, failed = 0;
  const run = async () => {
    while (i < urls.length) {
      const u = urls[i++];
      try {
        const hit = await cache.match(u);
        if (hit) { done++; continue; }
        await cache.add(new Request(u, { cache: 'reload' }));
        done++;
      } catch (error) { failed++; }
    }
  };
  const lanes = [];
  for (let k = 0; k < 6; k++) lanes.push(run());
  await Promise.all(lanes);
  return { done: done, failed: failed, total: urls.length };
}

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type !== 'prefetch-mushaf') return;
  event.waitUntil((async () => {
    const r = await prefetchMushaf();
    try {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of list) {
        try { c.postMessage({ type: 'prefetch-mushaf-done', done: r.done, failed: r.failed, total: r.total, skipped: r.skipped || null }); } catch (e) {}
      }
    } catch (e) {}
  })());
});


/* ===== الصفحات: من النت الأول، ولو النت بطيء أو مقطوع نعرض المحفوظ ===== */
function pageKeyFor(url) {
  return url.pathname.endsWith('/quran.html') ? './quran.html' : './index.html';
}

async function pageResponse(event, url) {
  const pageKey = pageKeyFor(url);
  const cache = await caches.open(CACHE_NAME);
  const network = fetch(event.request, { cache: 'no-store' }).then(res => {
    if (res && res.ok) cache.put(pageKey, res.clone());
    return res;
  });
  let timer = null;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('slow')), 2500); });
  try {
    const res = await Promise.race([network, timeout]);
    clearTimeout(timer);
    return res;
  } catch (error) {
    clearTimeout(timer);
    const cached = await cache.match(pageKey);
    if (cached) {
      network.catch(() => {});
      return cached;
    }
    return network;
  }
}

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
    if (isPage) return pageResponse(event, url);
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
