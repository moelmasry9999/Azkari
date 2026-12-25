/*
  أذكاري — مرسل إشعارات Web Push على Cloudflare Worker
  -----------------------------------------------------
  الفكرة:
   • كل مستخدم مسجّل بيوصل له تذكير بأذكار الفترة الحالية (صباح/مساء)
     لو لسه مابدأش، كل ٣٠ دقيقة، بحد أقصى MAX_REMINDERS تذكيرات في الفترة.
   • أول ما المستخدم يدوس أي عداد في صفحة الفترة، الموقع بيبعت /progress
     فالتذكيرات بتقف عنه للفترة دي.
   • الفترات من مواقيت الصلاة: الصباح من الفجر للعصر، والمساء من العصر لفجر بكرة.

  إعدادات الـWorker:
    KV namespace باسم SUBS (مربوط كـ SUBS)
    Secret: ADMIN_KEY (لـ /send اليدوي)
  الـcron: كل ١٥ دقيقة (0,15,30,45)
*/

const CITY = 'Zagazig';
const COUNTRY = 'Egypt';
const METHOD = 5; // الهيئة المصرية العامة للمساحة

const MAX_REMINDERS = 4;          // أقصى عدد تذكيرات في الفترة الواحدة
const REMINDER_SPACING_MIN = 120; // المسافة بين كل تذكير والتاني (دقايق) — ساعتين

/* ===== تذكير الصلاة على النبي يوم الجمعة ===== */
const SALAWAT_ENABLED = true;
const SALAWAT_EVERY_MIN = 30;                     // كل نص ساعة
const SALAWAT_WINDOW_START = 'thursday_maghrib';  // أو 'friday_fajr'
const SALAWAT_WINDOW_END = 'friday_maghrib';     // نهاية النافذة: مغرب الجمعة ('friday_midnight' لو عايزها لآخر الليل)
const SALAWAT_URL = 'https://moelmasry9999.github.io/Azkari/?tasbeeh=salawat';
const SALAWAT_PHRASE = 'اللهم صل وسلم وبارك على نبينا محمد';
/* لفظ البيهقي — الحديث اللي بيفتتح به تذكير يوم الجمعة */
const FRIDAY_HADITH = 'أكثروا الصلاة عليّ يوم الجمعة وليلة الجمعة، فمن صلّى عليّ صلاةً صلّى الله عليه عشرًا.';
const SALAWAT_VIRTUES = [
 "مَن صلّى عليّ واحدةً صلّى الله عليه عشرًا.",
 "مَن صلّى عليّ صلاةً واحدةً صلّى الله عليه عشرَ صلوات، وحُطّت عنه عشرُ خطيئات، ورُفعت له عشرُ درجات.",
 "مَن صلّى عليّ صلاةً صلّى الله عليه بها عشرًا، ثم سَلوا الله لي الوسيلة؛ فمَن سأل لي الوسيلة حلّت له الشفاعة.",
 "لا يُصلّي عليّ أحدٌ إلا صلّى الله عليه عشرًا، ولا يسلّم عليّ أحدٌ إلا سلّم الله عليه عشرًا.",
 "إن لله ملائكةً سيّاحين في الأرض يبلّغوني من أمتي السلام.",
 "ما من أحدٍ يسلّم عليّ إلا ردّ الله عليّ روحي حتى أردّ عليه السلام.",
 "صلّوا عليّ، فإن صلاتكم تبلغني حيث كنتم.",
 "إن من أفضل أيامكم يوم الجمعة، فأكثروا عليّ من الصلاة فيه، فإن صلاتكم معروضة عليّ.",
 "أكثروا الصلاة عليّ يوم الجمعة وليلة الجمعة، فمَن صلّى عليّ صلاةً صلّى الله عليه عشرًا.",
 "البخيلُ مَن ذُكرتُ عنده فلم يُصلّ عليّ.",
 "رغم أنفُ رجلٍ ذُكرتُ عنده فلم يُصلّ عليّ.",
 "بُعدًا لمن ذُكرتَ عنده فلم يُصلّ عليك — قالها جبريل، وأمّن عليها النبي ﷺ.",
 "ما جلس قومٌ مجلسًا لم يذكروا الله فيه ولم يُصلّوا على نبيهم إلا كان عليهم تِرة.",
 "أولى الناس بي يوم القيامة أكثرهم عليّ صلاة.",
 "ما من مسلمٍ يُصلّي عليّ إلا صلّت عليه الملائكة ما صلّى عليّ.",
 "إذا صلّى عليّ رجلٌ من أمتي قال لي الملك: يا محمد، إن فلانًا صلّى عليك الساعة.",
 "إذا دعا أحدكم فليبدأ بتحميد الله والثناء عليه، ثم ليُصلّ على النبي ﷺ، ثم ليدعُ بعدُ بما شاء.",
 "إذا جعلتَ صلاتك كلها لي، قال: إذًا تُكفى همّك ويُغفر لك ذنبك.",
 "إن الله وملائكته يصلون على النبي، يا أيها الذين آمنوا صلّوا عليه وسلّموا تسليمًا.",
 "الصلاة على النبي موافقةٌ لله سبحانه في الصلاة عليه؛ فصلاتنا دعاءٌ وسؤال، وصلاة الله ثناءٌ وتشريف. — ابن القيم",
 "الصلاة على النبي موافقةٌ لملائكته الكرام الذين يصلّون على النبي ﷺ. — ابن القيم",
 "الصلاة على النبي سببٌ لشفاعته ﷺ يوم القيامة. — ابن القيم",
 "الصلاة على النبي سببٌ لغفران الذنوب. — ابن القيم",
 "الصلاة على النبي سببٌ لكفاية الله العبد ما أهمّه. — ابن القيم",
 "الصلاة على النبي سببٌ لصلاة الله وملائكته على العبد. — ابن القيم",
 "من فوائد الصلاة على النبي: أنها تنفي عن العبد اسم البخل إذا صلّى عليه عند ذكره ﷺ. — ابن القيم",
 "الصلاة على النبي سببٌ لردّ النبي ﷺ الصلاة والسلام على المصلّي. — ابن القيم",
 "الصلاة على النبي سببٌ لرجاء إجابة الدعاء إذا قدّمها أمامه. — ابن القيم",
 "الصلاة على النبي سببٌ لطِيب المجلس، وألّا يكون حسرةً على أهله يوم القيامة. — ابن القيم",
 "من فوائدها: أنها تُخرج العبد من الجفاء. — ابن القيم",
 "الصلاة على النبي سببٌ لأن يُثني الله على العبد بين أهل السماء والأرض. — ابن القيم",
 "من فوائدها: البركة في العبد وعمله وعمره. — ابن القيم",
 "الصلاة على النبي سببٌ لنيل رحمة الله. — ابن القيم",
 "الصلاة على النبي سببٌ لدوام محبة النبي ﷺ وزيادتها. — ابن القيم",
 "الصلاة على النبي سببٌ لمحبة النبي ﷺ للعبد. — ابن القيم",
 "الصلاة على النبي سببٌ لهداية العبد وحياة قلبه. — ابن القيم",
 "الصلاة على النبي سببٌ لعرض اسم العبد وذكره عند النبي ﷺ. — ابن القيم",
 "من فوائدها: أنها أداءٌ لأقل القليل من حقه، وشكرٌ لله على نعمة إرساله. — ابن القيم",
 "الصلاة على النبي متضمّنةٌ لذكر الله وشكره، وللإقرار بأصول الإيمان. — ابن القيم",
 "من فوائدها: أنها إيثارٌ لما يحبه الله ورسوله على حوائج النفس. — ابن القيم"
];


function b64urlToU8(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function u8ToB64url(u8) {
  let s = '';
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getKeys(env) {
  const stored = await env.SUBS.get('vapid');
  if (stored) return JSON.parse(stored);
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const keys = { pub: u8ToB64url(pubRaw), priv: jwk.d };
  await env.SUBS.put('vapid', JSON.stringify(keys));
  return keys;
}

async function vapidAuth(endpoint, env) {
  const aud = new URL(endpoint).origin;
  const header = { typ: 'JWT', alg: 'ES256' };
  const payload = {
    aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: 'https://moelmasry9999.github.io/Azkari/'
  };
  const enc = (o) => u8ToB64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = enc(header) + '.' + enc(payload);
  const k = await getKeys(env);
  const raw = b64urlToU8(k.pub);
  const key = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC', crv: 'P-256', d: k.priv,
      x: u8ToB64url(raw.slice(1, 33)),
      y: u8ToB64url(raw.slice(33, 65))
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${u8ToB64url(new Uint8Array(sig))}, k=${k.pub}`;
}

/* ===== تشفير الحمولة (RFC 8291 + aes128gcm) ===== */
function concatBytes(...arrays) {
  let len = 0;
  for (const a of arrays) len += a.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8);
  return new Uint8Array(bits);
}

async function encryptPayload(sub, payloadObj) {
  const plaintext = new TextEncoder().encode(JSON.stringify(payloadObj));
  const uaPublic = b64urlToU8(sub.keys.p256dh);
  const authSecret = b64urlToU8(sub.keys.auth);

  const asKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey, 256));

  const info = concatBytes(new TextEncoder().encode('WebPush: info'), new Uint8Array([0]), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdh, info, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, new TextEncoder().encode('Content-Encoding: aes128gcm\u0000'), 16);
  const nonce = await hkdf(salt, ikm, new TextEncoder().encode('Content-Encoding: nonce\u0000'), 12);

  const cekKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const padded = concatBytes(plaintext, new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cekKey, padded));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  const header = concatBytes(salt, rs, new Uint8Array([asPublic.length]), asPublic);
  return concatBytes(header, ciphertext);
}

async function sendPush(sub, env, payload) {
  const auth = await vapidAuth(sub.endpoint, env);
  /* TTL ١٢ ساعة: لو التليفون نايم أو النت مقطوع، الرسالة تستنى وتوصل متأخرة بدل ما تضيع */
  const headers = { Authorization: auth, TTL: '43200', Urgency: 'high' };
  let body;
  if (payload && sub.keys && sub.keys.p256dh && sub.keys.auth) {
    try {
      body = await encryptPayload(sub, payload);
      headers['Content-Encoding'] = 'aes128gcm';
      headers['Content-Type'] = 'application/octet-stream';
    } catch (e) { body = undefined; }
  }
  const res = await fetch(sub.endpoint, { method: 'POST', headers, body });
  return res.status;
}

function reminderPayload(period) {
  const body = period === 'morning'
    ? 'وقت أذكار الصباح — افتح أذكاري واقراها'
    : 'وقت أذكار المساء — افتح أذكاري واقراها';
  return { title: 'أذكاري', body, icon: './icon-192.png', url: 'https://moelmasry9999.github.io/Azkari/', tag: 'azkari-reminder' };
}

async function listSubs(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: 'sub:', cursor });
    for (const k of page.keys) {
      const v = await env.SUBS.get(k.name);
      if (v) { try { out.push({ key: k.name, sub: JSON.parse(v) }); } catch (e) {} }
    }
    cursor = page.cursor;
  } while (cursor);
  return out;
}

async function broadcast(env, period) {
  const subs = await listSubs(env);
  let ok = 0, dead = 0;
  for (const { key, sub } of subs) {
    try {
      const st = await sendPush(sub, env, reminderPayload(period || 'evening'));
      if (st === 404 || st === 410) { await env.SUBS.delete(key); dead++; }
      else if (st >= 200 && st < 300) ok++;
    } catch (e) { /* نتجاهل ونكمل */ }
  }
  return { total: subs.length, ok, dead };
}

/* ===== الوقت والتواريخ بتوقيت القاهرة ===== */
function cairoParts(ts) {
  const d = ts ? new Date(ts) : new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t).value;
  const y = +get('year'), m = +get('month'), day = +get('day'), h = +get('hour'), mi = +get('minute');
  const wdName = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short' }).format(d);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wdName);
  return { y, m, d: day, h, mi, wd, mins: h * 60 + mi, date: `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}` };
}

function shiftDate(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + days);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

async function todayTimings(now) {
  const dd = String(now.d).padStart(2, '0');
  const mm = String(now.m).padStart(2, '0');
  const r = await fetch(`https://api.aladhan.com/v1/timingsByCity/${dd}-${mm}-${now.y}?city=${CITY}&country=${COUNTRY}&method=${METHOD}`);
  const j = await r.json();
  return j.data.timings;
}
const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

/* الفترة الحالية: صباح من الفجر للعصر، ومساء من العصر لفجر اليوم اللي بعده */
function periodFor(now, timings) {
  const fajr = hm(timings.Fajr);
  const asr = hm(timings.Asr);
  if (now.mins >= asr) return { period: 'evening', date: now.date };
  if (now.mins >= fajr) return { period: 'morning', date: now.date };
  return { period: 'evening', date: shiftDate(now.date, -1) };
}

/* ===== إعدادات كل جهاز ===== */
const SALAWAT_MIN_EVERY = 5;
const SALAWAT_ALLOWED_EVERY = [5, 15, 30, 60];
const SALAWAT_DEFAULT_FROM = 8;
const SALAWAT_DEFAULT_TO = 23;

function normaliseSettings(input) {
  if (!input || typeof input !== 'object') return null;
  const on = !!input.on;
  let every = Number(input.everyMin);
  if (!SALAWAT_ALLOWED_EVERY.includes(every)) every = 30;
  if (every < SALAWAT_MIN_EVERY) every = SALAWAT_MIN_EVERY;
  let from = Number(input.fromHour);
  let to = Number(input.toHour);
  if (!Number.isInteger(from) || from < 0 || from > 23) from = SALAWAT_DEFAULT_FROM;
  if (!Number.isInteger(to) || to < 0 || to > 24) to = SALAWAT_DEFAULT_TO;
  if (to === 0) to = 24;
  return { on, everyMin: every, fromHour: from, toHour: to };
}

function hourInWindow(h, from, to) {
  if (from === to) return true;
  if (from < to) return h >= from && h < to;
  return h >= from || h < to;
}

function salawatPayloadForIndex(idx, isFriday) {
  if (isFriday && idx === 0) {
    return { title: 'الصلاة على النبي ﷺ', body: FRIDAY_HADITH, icon: './icon-192.png', url: SALAWAT_URL, tag: 'azkari-salawat' };
  }
  const n = isFriday ? idx - 1 : idx;
  const v = SALAWAT_VIRTUES[((n % SALAWAT_VIRTUES.length) + SALAWAT_VIRTUES.length) % SALAWAT_VIRTUES.length];
  return { title: 'الصلاة على النبي ﷺ', body: v, icon: './icon-192.png', url: SALAWAT_URL, tag: 'azkari-salawat' };
}

/* ===== نافذة الجمعة ===== */
function salawatWindow(now, timings) {
  const fajr = hm(timings.Fajr);
  const maghrib = hm(timings.Maghrib);
  if (now.wd === 5) { /* الجمعة */
    const startOk = (SALAWAT_WINDOW_START === 'friday_fajr') ? now.mins >= fajr : true;
    const endOk = (SALAWAT_WINDOW_END === 'friday_maghrib') ? now.mins < maghrib : true; /* friday_midnight = طول يوم الجمعة */
    return { open: startOk && endOk, key: now.date };
  }
  if (now.wd === 4) { /* الخميس بعد المغرب = ليلة الجمعة */
    if (SALAWAT_WINDOW_START !== 'thursday_maghrib') return { open: false };
    return { open: now.mins >= maghrib, key: shiftDate(now.date, 1) };
  }
  return { open: false };
}

function salawatPayload(sent) {
  if (sent === 0) return { title: 'الصلاة على النبي ﷺ', body: FRIDAY_HADITH, icon: './icon-192.png', url: SALAWAT_URL, tag: 'azkari-salawat' };
  const v = SALAWAT_VIRTUES[(sent - 1) % SALAWAT_VIRTUES.length];
  return { title: 'الصلاة على النبي ﷺ', body: v, icon: './icon-192.png', url: SALAWAT_URL, tag: 'azkari-salawat' };
}

async function sendSalawatTick(env, key) {
  const st = await readState(env, 'salawat:' + key);
  const sent = st.sent || 0;
  if (sent > SALAWAT_VIRTUES.length) return { done: true, sent };
  const payload = salawatPayload(sent);
  const subs = (await listSubs(env)).filter((item) => item.sub.salawat !== false);
  let ok = 0, dead = 0, failed = 0;
  for (const item of subs) {
    try {
      const status = await sendPush(item.sub, env, payload);
      if (status === 404 || status === 410) { await env.SUBS.delete(item.key); dead++; continue; }
      if (status >= 200 && status < 300) ok++; else failed++;
    } catch (e) { failed++; }
  }
  if (ok > 0) {
    st.sent = sent + 1;
    st.at = new Date().toISOString();
    await env.SUBS.put('salawat:' + key, JSON.stringify(st));
  }
  return { done: false, sent, ok, dead, failed, index: sent === 0 ? 'hadith' : sent };
}

/* ===== حالة المستخدم ===== */
async function readState(env, key) {
  try { const v = await env.SUBS.get(key); return v ? JSON.parse(v) : {}; } catch (e) { return {}; }
}

function userKeyFor(item) {
  const uid = item.sub && item.sub.uid;
  return uid ? ('u:' + String(uid).slice(0, 64)) : ('s:' + item.key.slice(4));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Allow-Methods': 'POST,OPTIONS,GET'
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'content-type': 'application/json' } });

    if (url.pathname === '/subscribe' && req.method === 'POST') {
      const body = await req.json();
      const sub = body.sub || body;
      if (!sub || !sub.endpoint) return new Response('bad', { status: 400, headers: cors });
      const id = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint));
      const key = 'sub:' + u8ToB64url(new Uint8Array(id)).slice(0, 32);
      const already = await env.SUBS.get(key);
      const uid = body.uid ? String(body.uid).slice(0, 64) : '';
      let salawat = true;
      if (already) { try { const prev = JSON.parse(already); if (prev && prev.salawat === false) salawat = false; } catch (e) {} }
      await env.SUBS.put(key, JSON.stringify({ ...sub, uid, salawat }));
      /* إشعار تجريبي فوري أول مرة بس — التسجيل المتكرر من الموقع ميبعتش إشعار كل مرة */
      let st = 0;
      if (!already) { try { st = await sendPush(sub, env, reminderPayload('evening')); } catch (e) { st = -1; } }
      try {
        await env.SUBS.put('lastpush', JSON.stringify({ at: new Date().toISOString(), status: st, host: new URL(sub.endpoint).host }));
      } catch (e) {}
      return json({ ok: true, push: st });
    }

    /* الموقع بيقول إن المستخدم بدأ أذكار الفترة */
    if (url.pathname === '/progress' && req.method === 'POST') {
      let body = {};
      try { body = await req.json(); } catch (e) { return json({ ok: false }, 400); }
      const now = cairoParts();
      let timings;
      try { timings = await todayTimings(now); } catch (e) { timings = null; }
      const p = timings ? periodFor(now, timings) : { period: (body.period === 'evening' ? 'evening' : 'morning'), date: now.date };
      const period = (body.period === 'morning' || body.period === 'evening') ? body.period : p.period;
      let uk = null;
      if (body.uid) uk = 'u:' + String(body.uid).slice(0, 64);
      else if (body.endpoint) {
        const id = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.endpoint));
        uk = 's:' + u8ToB64url(new Uint8Array(id)).slice(0, 32);
      }
      if (!uk) return json({ ok: false, reason: 'no user' }, 400);
      const sk = `st:${uk}:${p.date}:${period}`;
      const st = await readState(env, sk);
      st.started = 1;
      st.at = new Date().toISOString();
      await env.SUBS.put(sk, JSON.stringify(st));
      return json({ ok: true, period, date: p.date, key: sk });
    }

    /* قراءة وحفظ إعدادات تذكير الصلاة على النبي لجهاز */
    if (url.pathname === '/settings') {
      const endpoint = url.searchParams.get('endpoint') || '';
      if (req.method === 'GET') {
        if (!endpoint) return json({ ok: false, reason: 'no endpoint' }, 400);
        const id = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
        const key = 'sub:' + u8ToB64url(new Uint8Array(id)).slice(0, 32);
        const raw = await env.SUBS.get(key);
        if (!raw) return json({ ok: false, reason: 'not subscribed' }, 404);
        let rec = {};
        try { rec = JSON.parse(raw); } catch (e) {}
        return json({ ok: true, settings: rec.settings || null });
      }
      if (req.method === 'POST') {
        let body = {};
        try { body = await req.json(); } catch (e) { return json({ ok: false }, 400); }
        if (!body.endpoint) return json({ ok: false, reason: 'no endpoint' }, 400);
        const id = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.endpoint));
        const key = 'sub:' + u8ToB64url(new Uint8Array(id)).slice(0, 32);
        const raw = await env.SUBS.get(key);
        if (!raw) return json({ ok: false, reason: 'not subscribed' }, 404);
        let rec = {};
        try { rec = JSON.parse(raw); } catch (e) {}
        if (body.everyMin != null && Number(body.everyMin) < SALAWAT_MIN_EVERY) {
          return json({ ok: false, reason: 'too frequent' }, 400);
        }
        const settings = normaliseSettings(body);
        if (!settings) return json({ ok: false, reason: 'bad settings' }, 400);
        rec.settings = settings;
        rec.salawat = settings.on;
        await env.SUBS.put(key, JSON.stringify(rec));
        return json({ ok: true, settings });
      }
    }

    /* تشغيل/إيقاف تذكير الصلاة على النبي لجهاز معيّن */
    if (url.pathname === '/salawat' && req.method === 'POST') {
      let body = {};
      try { body = await req.json(); } catch (e) { return json({ ok: false }, 400); }
      if (!body.endpoint) return json({ ok: false, reason: 'no endpoint' }, 400);
      const id = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.endpoint));
      const key = 'sub:' + u8ToB64url(new Uint8Array(id)).slice(0, 32);
      const raw = await env.SUBS.get(key);
      if (!raw) return json({ ok: false, reason: 'not subscribed' }, 404);
      let rec = {};
      try { rec = JSON.parse(raw); } catch (e) { return json({ ok: false }, 500); }
      rec.salawat = !!body.on;
      await env.SUBS.put(key, JSON.stringify(rec));
      return json({ ok: true, salawat: rec.salawat });
    }

    if (url.pathname === '/send' && (req.method === 'POST' || req.method === 'GET')) {
      if (url.searchParams.get('key') !== env.ADMIN_KEY) return new Response('no', { status: 403 });
      const r = await broadcast(env);
      return json(r);
    }

    if (url.pathname === '/vapid') {
      const k = await getKeys(env);
      return new Response(k.pub, { headers: { ...cors, 'content-type': 'text/plain' } });
    }

    if (url.pathname === '/count') {
      const subs = await listSubs(env);
      return json({ count: subs.length });
    }

    return new Response('azkari push worker', { headers: cors });
  },

  async scheduled(event, env, ctx) {
    /* طلب إرسال تجريبي من برة (بيتحط في KV ويتنفذ هنا) */
    const flag = await env.SUBS.get('sendnow');
    if (flag) {
      await env.SUBS.delete('sendnow');
      let res = null;
      try { res = await broadcast(env); } catch (e) { res = { error: String(e) }; }
      await env.SUBS.put('lastsend', JSON.stringify({ at: new Date().toISOString(), res }));
      return;
    }

    const now = cairoParts();
    const trace = { at: new Date().toISOString(), mins: now.mins };
    try {
      const timings = await todayTimings(now);
      const isFriday = now.wd === 5;
      const subs = await listSubs(env);
      const gotSalawat = new Set();

      /* ١) الأجهزة اللي عندها إعدادات خاصة: كل يوم جوه نافذتها */
      let dailySent = 0;
      for (const item of subs) {
        const cfg = item.sub.settings;
        if (!cfg || !cfg.on || item.sub.salawat === false) continue;
        if (!hourInWindow(now.h, cfg.fromHour, cfg.toHour)) continue;
        const key = 'sal:' + item.key.slice(4) + ':' + now.date;
        const st = await readState(env, key);
        if (st.lastMs && (Date.now() - st.lastMs) < cfg.everyMin * 60000) continue;
        const idx = st.sent || 0;
        try {
          const status = await sendPush(item.sub, env, salawatPayloadForIndex(idx, isFriday));
          if (status === 404 || status === 410) { await env.SUBS.delete(item.key); continue; }
          if (status >= 200 && status < 300) {
            st.sent = idx + 1;
            st.lastMs = Date.now();
            st.at = new Date().toISOString();
            await env.SUBS.put(key, JSON.stringify(st));
            gotSalawat.add(item.key);
            dailySent++;
          }
        } catch (e) { trace.salawatError = String(e); }
      }
      if (dailySent) trace.dailySent = dailySent;

      /* ٢) الأجهزة من غير إعدادات: سلوك الجمعة القديم (نافذة الخميس مغرب → الجمعة مغرب) */
      const win = salawatWindow(now, timings);
      if (SALAWAT_ENABLED && win.open && now.mi % SALAWAT_EVERY_MIN === 0) {
        const legacy = subs.filter((x) => !x.sub.settings && x.sub.salawat !== false);
        if (legacy.length) {
          const st = await readState(env, 'salawat:' + win.key);
          const sent = st.sent || 0;
          if (sent <= SALAWAT_VIRTUES.length) {
            const payload = salawatPayload(sent);
            let ok = 0;
            for (const item of legacy) {
              try {
                const status = await sendPush(item.sub, env, payload);
                if (status === 404 || status === 410) { await env.SUBS.delete(item.key); continue; }
                if (status >= 200 && status < 300) { ok++; gotSalawat.add(item.key); }
              } catch (e) {}
            }
            if (ok > 0) {
              st.sent = sent + 1;
              st.at = new Date().toISOString();
              await env.SUBS.put('salawat:' + win.key, JSON.stringify(st));
            }
            trace.legacySent = ok;
          }
        }
      }

      /* ٣) تذكير الأذكار — بس لأي جهاز ما استلمش صلاة على النبي في نفس الدورة */
      const p = periodFor(now, timings);
      const fajrMins = hm(timings.Fajr);
      const periodStart = p.period === 'morning' ? fajrMins : hm(timings.Asr);
      const elapsed = (p.period === 'evening' && now.mins < fajrMins)
        ? (now.mins + 1440 - periodStart)
        : (now.mins - periodStart);
      trace.period = p.period;
      trace.date = p.date;

      const groups = new Map();
      for (const item of subs) {
        if (gotSalawat.has(item.key)) continue;
        const uk = userKeyFor(item);
        if (!groups.has(uk)) groups.set(uk, []);
        groups.get(uk).push(item);
      }

      let sentUsers = 0, skippedStarted = 0, skippedCap = 0, skippedNotDue = 0, dead = 0, failed = 0, delivered = 0;
      for (const [uk, items] of groups) {
        const sk = `st:${uk}:${p.date}:${p.period}`;
        const st = await readState(env, sk);
        if (st.started) { skippedStarted++; continue; }
        if ((st.sent || 0) >= MAX_REMINDERS) { skippedCap++; continue; }
        if (elapsed < (st.sent || 0) * REMINDER_SPACING_MIN) { skippedNotDue++; continue; }
        if (st.sent && st.lastMs && (Date.now() - st.lastMs) < REMINDER_SPACING_MIN * 60000) { skippedNotDue++; continue; }
        let okAny = false;
        for (const item of items) {
          try {
            const status = await sendPush(item.sub, env, reminderPayload(p.period));
            if (status === 404 || status === 410) { await env.SUBS.delete(item.key); dead++; continue; }
            if (status >= 200 && status < 300) { okAny = true; delivered++; }
            else failed++;
          } catch (e) { failed++; }
        }
        if (okAny) {
          st.sent = (st.sent || 0) + 1;
          st.lastMs = Date.now();
          st.at = new Date().toISOString();
          st.period = p.period;
          await env.SUBS.put(sk, JSON.stringify(st));
          sentUsers++;
        }
      }
      trace.sent = sentUsers;
      trace.devices = delivered;
      trace.skippedStarted = skippedStarted;
      trace.skippedCap = skippedCap;
      trace.skippedNotDue = skippedNotDue;
      trace.dead = dead;
      trace.failed = failed;
      await env.SUBS.put('lastcron', JSON.stringify(trace));
      if (sentUsers > 0) {
        await env.SUBS.put('lastprayer', JSON.stringify({ at: new Date().toISOString(), prayer: p.period, res: { total: groups.size, ok: delivered, dead } }));
      }
    } catch (e) {
      trace.error = String(e);
      await env.SUBS.put('lastcron', JSON.stringify(trace));
    }
  }
};
