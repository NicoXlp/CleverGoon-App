// CleverGoon – Push-Mitteilungen an die Goon Buddys (Cloudflare Worker)
//
// POST /notify  { event: { title, body, tag } }
//   Authorization: Bearer <Firebase-ID-Token des Absenders>
//
// Der Worker liest mit dem Token des Absenders dessen bestätigte Buddys und deren Push-Abos aus
// Firestore. Die Firestore-Regeln prüfen dabei die Berechtigung: Abos lesen dürfen nur bestätigte
// Buddys. Danach werden die Mitteilungen sofort verschickt. Inhalte schickt die App nur, wenn sie
// öffentlich gestellt sind – private Angaben und Fotos werden nie übertragen.

import { sendPush } from './webpush.js';

const json = (data, status, cors) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors } });

function corsFor(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin);
  return ok ? {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  } : {};
}

// Firestore-REST-Werte → normale Objekte
function fromValue(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  return null;
}
const fromFields = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, fromValue(v)]));

/** Nutzer-ID aus dem Firebase-Token lesen. Geprüft wird das Token von Firestore bei jeder Abfrage. */
function uidFromToken(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4)));
    return typeof payload.user_id === 'string' ? payload.user_id : typeof payload.sub === 'string' ? payload.sub : null;
  } catch { return null; }
}

export default {
  async fetch(request, env, ctx, { fetchImpl = fetch } = {}) {
    const cors = corsFor(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/') return json({ ok: true, service: 'clevergoon-push' }, 200, cors);
    if (request.method !== 'POST' || url.pathname !== '/notify') return json({ error: 'not found' }, 404, cors);

    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const uid = uidFromToken(token);
    let input;
    try { input = await request.json(); } catch { return json({ error: 'bad json' }, 400, cors); }
    const event = input?.event;
    if (!token || !uid || !event?.title) return json({ error: 'bad request' }, 400, cors);
    const msg = { title: String(event.title).slice(0, 120), body: String(event.body || '').slice(0, 240), tag: String(event.tag || '').slice(0, 80), tab: 'buddies' };

    const root = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
    const auth = { Authorization: `Bearer ${token}` };

    // 1) Bestätigte Buddys des Absenders (Regeln: nur eigene Freundschaften lesbar)
    const q = await fetchImpl(`${root}:runQuery`, {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: 'friendships' }],
        where: { fieldFilter: { field: { fieldPath: 'users' }, op: 'ARRAY_CONTAINS', value: { stringValue: uid } } },
        limit: 300,
      } }),
    });
    if (q.status === 401 || q.status === 403) return json({ error: 'unauthorized' }, 401, cors);
    if (!q.ok) return json({ error: 'firestore', status: q.status }, 502, cors);
    const buddies = (await q.json())
      .map((r) => r.document && fromFields(r.document.fields || {}))
      .filter((f) => f && f.status === 'accepted' && Array.isArray(f.users))
      .map((f) => f.users.find((u) => u !== uid))
      .filter(Boolean);

    // 2) Push-Abos der Buddys lesen und verschicken
    const vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'https://nicoxlp.github.io/CleverGoon-App/' };
    let sent = 0, failed = 0, gone = 0;
    await Promise.all(buddies.map(async (fid) => {
      const r = await fetchImpl(`${root}/pushSubs/${encodeURIComponent(fid)}/subs?pageSize=20`, { headers: auth });
      if (!r.ok) return;
      const docs = (await r.json()).documents || [];
      await Promise.all(docs.map(async (d) => {
        const sub = fromFields(d.fields || {});
        if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return;
        if (sub.prefs?.buddies === false) return; // hat Mitteilungen zu Buddy-Sessions abgeschaltet
        try {
          const res = await sendPush({ endpoint: sub.endpoint, keys: sub.keys }, msg, vapid, { fetchImpl });
          if (res.ok) sent++;
          else if (res.status === 404 || res.status === 410) gone++; // Abo abgelaufen – räumt die App des Empfängers selbst auf
          else { failed++; console.log('Push fehlgeschlagen', res.status, res.text); }
        } catch (e) { failed++; console.log('Push-Fehler', e?.message); }
      }));
    }));
    return json({ ok: true, buddies: buddies.length, sent, failed, gone }, 200, cors);
  },
};
