/*
  أذكاري — مرسل إشعارات Web Push على Cloudflare Worker
  -----------------------------------------------------
  المتطلبات في إعدادات الـWorker:
    KV namespace  باسم SUBS  (مربوط كـ SUBS)
    Secrets:  VAPID_PRIVATE  (المفتاح الخاص base64url)
              VAPID_PUBLIC   (المفتاح العام base64url)
              ADMIN_KEY      (أي كلمة سر تختارها لاستخدام /send للتجربة)
  الـcron: كل ١٥ دقيقة (0,15,30,45 في كل ساعة)
*/

const CITY = 'Zagazig';
const COUNTRY = 'Egypt';
const METHOD = 5; // الهيئة المصرية العامة للمساحة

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
    sub: 'mailto:azkari@example.com'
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

async function sendPush(sub, env) {
  const auth = await vapidAuth(sub.endpoint, env);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: auth, TTL: '3600', Urgency: 'normal' }
  });
  return res.status;
}

async function listSubs(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ cursor });
    for (const k of page.keys) {
      const v = await env.SUBS.get(k.name);
      if (v) { try { out.push({ key: k.name, sub: JSON.parse(v) }); } catch (e) {} }
    }
    cursor = page.cursor;
  } while (cursor);
  return out;
}

async function broadcast(env) {
  const subs = await listSubs(env);
  let ok = 0, dead = 0;
  for (const { key, sub } of subs) {
    try {
      const st = await sendPush(sub, env);
      if (st === 404 || st === 410) { await env.SUBS.delete(key); dead++; }
      else if (st >= 200 && st < 300) ok++;
    } catch (e) { /* نتجاهل ونكمل */ }
  }
  return { total: subs.length, ok, dead };
}

function cairoNow() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(new Date());
  const h = +parts.find((p) => p.type === 'hour').value;
  const m = +parts.find((p) => p.type === 'minute').value;
  return { h, m, mins: h * 60 + m };
}

async function todayTimings() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = d.getFullYear();
  const r = await fetch(`https://api.aladhan.com/v1/timingsByCity/${dd}-${mm}-${yy}?city=${CITY}&country=${COUNTRY}&method=${METHOD}`);
  const j = await r.json();
  return j.data.timings;
}
const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Allow-Methods': 'POST,OPTIONS'
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    if (url.pathname === '/subscribe' && req.method === 'POST') {
      const body = await req.json();
      const sub = body.sub || body;
      if (!sub || !sub.endpoint) return new Response('bad', { status: 400, headers: cors });
      const id = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint));
      const key = 'sub:' + u8ToB64url(new Uint8Array(id)).slice(0, 32);
      await env.SUBS.put(key, JSON.stringify(sub));
      return new Response(JSON.stringify({ ok: true }), { headers: { ...cors, 'content-type': 'application/json' } });
    }

    if (url.pathname === '/send' && req.method === 'POST') {
      if (url.searchParams.get('key') !== env.ADMIN_KEY) return new Response('no', { status: 403 });
      const r = await broadcast(env);
      return new Response(JSON.stringify(r), { headers: { 'content-type': 'application/json' } });
    }

    if (url.pathname === '/vapid') {
      const k = await getKeys(env);
      return new Response(k.pub, { headers: { ...cors, 'content-type': 'text/plain' } });
    }

    if (url.pathname === '/count') {
      const subs = await listSubs(env);
      return new Response(JSON.stringify({ count: subs.length }), { headers: { ...cors, 'content-type': 'application/json' } });
    }

    return new Response('azkari push worker', { headers: cors });
  },

  async scheduled(event, env, ctx) {
    const now = cairoNow();
    const t = await todayTimings();
    const targets = [
      { name: 'fajr', at: hm(t.Fajr) },
      { name: 'dhuhr', at: hm(t.Dhuhr) },
      { name: 'asr', at: hm(t.Asr) },
      { name: 'maghrib', at: hm(t.Maghrib) },
      { name: 'isha', at: hm(t.Isha) }
    ];
    const hit = targets.find((x) => now.mins >= x.at && now.mins < x.at + 15);
    if (hit) ctx.waitUntil(broadcast(env));
  }
};
