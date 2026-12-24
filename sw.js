const CACHE_NAME = 'azkari-pwa-v72';
const CORE_ASSETS = [
  './',
  './index.html',
  './quran.html',
  './quran.json',
  './code_v2.json',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png'
];
const AUDIO_ASSETS = [
  './audio/afini-fi-badani.mp3',
  './audio/afw-wa-afiyah.mp3',
  './audio/akhir-albaqara.mp3',
  './audio/alim-alghayb.mp3',
  './audio/allahumma-bika-amsayna.mp3',
  './audio/allahumma-bika-asbahna.mp3',
  './audio/amsayna-mulk.mp3',
  './audio/asbahna-mulk.mp3',
  './audio/ashhaduka-sabah.mp3',
  './audio/ashhaduka.mp3',
  './audio/ayat-alkursi.mp3',
  './audio/bismillah-la-yadurr.mp3',
  './audio/falaq.mp3',
  './audio/fitrat-alislam-masaa.mp3',
  './audio/fitrat-alislam.mp3',
  './audio/hasbiyallah.mp3',
  './audio/ikhlas.mp3',
  './audio/ilm-nafi.mp3',
  './audio/intro.mp3',
  './audio/istighfar.mp3',
  './audio/kalamat-allah.mp3',
  './audio/la-ilaha-illallah-wahdah.mp3',
  './audio/ma-amsa-bini-nima.mp3',
  './audio/ma-asbaha-bini-nima.mp3',
  './audio/nas.mp3',
  './audio/raditu-billah.mp3',
  './audio/salawat.mp3',
  './audio/sayyid-alistighfar.mp3',
  './audio/subhanallah-adad-khalqih.mp3',
  './audio/subhanallah-wabihamdih.mp3',
  './audio/ya-hayyu-ya-qayyum.mp3'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_ASSETS);
    /* الصوتيات تتحمل واحدة واحدة، عشان لو ملف ناقص مايفشّلش التثبيت كله */
    await Promise.all(AUDIO_ASSETS.map(url => cache.add(url).catch(() => null)));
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
