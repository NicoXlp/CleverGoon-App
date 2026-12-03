// CleverGoon – Push-Mitteilungen an die Goon Buddys (Cloudflare Worker)
//
// POST /notify  { event: { title, body, tag } }
//   Authorization: Bearer <Firebase-ID-Token des Absenders>
// POST /dm  { to, title, body, tag }  – Privatchat: Mitteilung an genau einen bestätigten Buddy
// POST /feedback  { id }  – Wünsche & Anregungen: neue Meldung → zuständige Person,
//   neuer Status → meldende Person. Der Text wird aus der Meldung selbst gebaut, nicht vom Absender.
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
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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

/** GIPHY-Suche weiterreichen: type = status | trending | search, q, offset */
// ─── Entdecken: RedGIFs ──────────────────────────────────────────────────────
// Die Suche braucht einen Zugangsschlüssel im Header; die Vorab-Anfrage des Browsers erlaubt RedGIFs nur für die
// eigene Seite. Deshalb sucht der Push-Dienst und gibt eine schlanke Liste zurück. Videos und Vorschaubilder lädt
// das Handy selbst (ohne Referer, das erlaubt RedGIFs für die App).
const RG = 'https://api.redgifs.com/v2';
const RG_TOPICS = { popular: '', cumshot: 'Cumshot', blowjob: 'Blowjob', jerkoff: 'Jerk Off', anal: 'Anal', solo: 'Solo Male', muscle: 'Muscle', suit: 'Suit|Office|Business' };
const RG_GAY_ONLY = ['muscle', 'suit']; // nur bei Gay (z. B. Anzüge gibt es kaum, „Office“ kommt dem am nächsten)
const RG_CATS = {
  gay: { tag: 'Gay', popular: 'Gay', keep: (s) => s.includes('gay') },
  bi: { tag: 'Bisexual', popular: 'Bisexual', keep: (s) => s.includes('bisexual') },
  hetero: { tag: '', popular: 'Straight', keep: (s) => s.includes('straight') && !s.includes('gay') },
};
let rgToken = null;
const rgLog = []; // letzte Statuscodes (für die Fehlersuche, ohne Inhalte)
const RG_HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; CleverGoon/1.0)', Accept: 'application/json' };
async function rgFetch(path, fetchImpl, tries = 4) {
  for (let i = 0; i < tries; i++) {
    if (!rgToken || i > 0) {
      const t = await fetchImpl(`${RG}/auth/temporary`, { headers: RG_HEADERS });
      const tj = await t.json().catch(() => ({}));
      rgLog.push(`token ${t.status}${tj.token ? '' : ' ohne'}`);
      rgToken = tj.token;
      if (!rgToken) continue;
    }
    const r = await fetchImpl(`${RG}/${path}`, { headers: { ...RG_HEADERS, Authorization: `Bearer ${rgToken}` } });
    rgLog.push(`suche ${r.status}`);
    if (r.status === 401) continue; // Schlüssel gehört zu einem anderen Gerät/IP → neu holen
    return r;
  }
  return null;
}
export async function discover(url, cors, fetchImpl, { tries = 4 } = {}) {
  if (!cors['Access-Control-Allow-Origin']) return json({ error: 'forbidden' }, 403, cors);
  const cat = RG_CATS[url.searchParams.get('cat')] ? url.searchParams.get('cat') : 'gay';
  const topic = url.searchParams.get('topic') in RG_TOPICS ? url.searchParams.get('topic') : 'cumshot';
  const page = Math.max(1, Math.min(100, parseInt(url.searchParams.get('page') || '1', 10) || 1));
  // Täglich frisch: die besten GIFs der letzten 7 Tage (ältere fallen jeden Tag heraus).
  // Seltene Themen liefern in 7 Tagen zu wenig → dann die letzten 28 Tage.
  const asked = url.searchParams.get('order');
  const c = RG_CATS[cat];
  if (RG_GAY_ONLY.includes(topic) && cat !== 'gay') return json({ items: [], page, more: false }, 200, cors);
  // ein Thema kann mehrere Tags haben (z. B. Anzüge: Suit, Office, Business) → nacheinander abfragen und mischen
  const variants = topic === 'popular' ? [c.popular] : RG_TOPICS[topic].split('|').map((t) => [c.tag, t].filter(Boolean).join(','));
  const search = async (order) => {
    const bodies = [];
    for (const tags of variants) {
      const r = await rgFetch(`gifs/search?tags=${encodeURIComponent(tags)}&order=${order}&count=40&page=${page}`, fetchImpl, tries);
      if (r?.ok) bodies.push(await r.json());
    }
    return bodies.length ? { gifs: bodies.flatMap((b) => b.gifs || []), pages: Math.max(...bodies.map((b) => b.pages || 1)) } : null;
  };
  let order = asked === 'top28' ? 'top28' : 'top7';
  let body = await search(order);
  if (order === 'top7' && page === 1 && body && body.gifs.filter((g) => c.keep(g.sexuality || [])).length < 8) {
    const wider = await search('top28');
    if (wider) { body = wider; order = 'top28'; }
  }
  if (!body) return json({ error: 'redgifs', status: 502, log: rgLog.splice(0).slice(-12) }, 502, cors);
  rgLog.length = 0;
  const okUrl = (u) => (typeof u === 'string' && /^https:\/\/media\.redgifs\.com\//.test(u) ? u : null);
  const items = (body.gifs || [])
    .filter((g) => g.type === 1 && c.keep(g.sexuality || []) && okUrl(g.urls?.sd))
    .map((g) => ({
      id: String(g.id), w: g.width || 9, h: g.height || 16, dur: g.duration || 0, audio: !!g.hasAudio,
      sd: okUrl(g.urls.sd), poster: okUrl(g.urls.poster) || okUrl(g.urls.thumbnail), tags: (g.tags || []).slice(0, 5), user: String(g.userName || ''),
      at: Number(g.createDate) || 0,
    }));
  return new Response(JSON.stringify({ items, page, order, more: page < (body.pages || 1) }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600', ...cors } });
}

async function gifs(url, env, cors, fetchImpl) {
  if (!cors['Access-Control-Allow-Origin']) return json({ error: 'forbidden' }, 403, cors);
  const type = url.searchParams.get('type') || 'trending';
  if (type === 'status') return json({ ok: !!env.GIPHY_API_KEY }, 200, cors);
  if (!env.GIPHY_API_KEY) return json({ error: 'not configured' }, 503, cors);
  if (!['trending', 'search'].includes(type)) return json({ error: 'bad request' }, 400, cors);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 50);
  if (type === 'search' && !q) return json({ error: 'bad request' }, 400, cors);
  const offset = Math.max(0, Math.min(4999, parseInt(url.searchParams.get('offset') || '0', 10) || 0));
  const g = new URL(`https://api.giphy.com/v1/gifs/${type}`);
  Object.entries({ api_key: env.GIPHY_API_KEY, limit: 24, offset, rating: 'r', lang: 'de', ...(q ? { q } : {}) }).forEach(([k, v]) => g.searchParams.set(k, v));
  const r = await fetchImpl(g.toString());
  if (!r.ok) return json({ error: 'giphy', status: r.status }, 502, cors);
  const body = await r.json();
  // Nur die Felder zurückgeben, die die App braucht
  const keep = (im) => (im?.url ? { url: im.url, width: im.width, height: im.height } : undefined);
  const data = (body.data || []).map((x) => ({ id: x.id, title: x.title, images: { fixed_width: keep(x.images?.fixed_width), fixed_width_small: keep(x.images?.fixed_width_small) } }));
  return new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', ...cors } });
}

/** Datei von media.redgifs.com streamen (mit Range, damit Videos sofort starten), nur Video- und Bilddateien */
const RG_FILE = /^[A-Za-z0-9]{3,80}(-mobile|-silent|-poster)?\.(mp4|jpg)$/;
async function rgMedia(request, url, fetchImpl) {
  const name = url.pathname.slice(4);
  if (!RG_FILE.test(name)) return new Response('not found', { status: 404 });
  const headers = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' };
  const range = request.headers.get('Range');
  if (range) headers.Range = range;
  const r = await fetchImpl(`https://media.redgifs.com/${name}`, { headers });
  const out = new Headers();
  for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) { const v = r.headers.get(k); if (v) out.set(k, v); }
  out.set('Cache-Control', 'public, max-age=86400');
  out.set('Access-Control-Allow-Origin', '*');
  out.set('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  return new Response(r.body, { status: r.status, headers: out });
}

export default {
  async fetch(request, env, ctx, { fetchImpl = fetch } = {}) {
    const cors = corsFor(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/') return json({ ok: true, service: 'clevergoon-push' }, 200, cors);
    // GIF-Suche: Der GIPHY-Schlüssel bleibt geheim (Secret GIPHY_API_KEY), nur Anfragen von der App
    if (request.method === 'GET' && url.pathname === '/gifs') return gifs(url, env, cors, fetchImpl);
    // Entdecken im GoonHub: Erwachsenen-GIFs von RedGIFs (nur für die App)
    if (request.method === 'GET' && url.pathname === '/discover') return discover(url, cors, fetchImpl);
    // Entdecken: Videos und Vorschaubilder ohne Referer weiterreichen (Ausweichweg, falls das Handy den Referer mitschickt)
    if (request.method === 'GET' && url.pathname.startsWith('/rg/')) return rgMedia(request, url, fetchImpl);
    if (request.method !== 'POST' || !['/notify', '/feedback', '/dm'].includes(url.pathname)) return json({ error: 'not found' }, 404, cors);

    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const uid = uidFromToken(token);
    let input;
    try { input = await request.json(); } catch { return json({ error: 'bad json' }, 400, cors); }
    if (!token || !uid) return json({ error: 'bad request' }, 400, cors);
    const root = `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
    const auth = { Authorization: `Bearer ${token}` };
    const vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'https://nicoxlp.github.io/CleverGoon-App/' };
    const stats = { sent: 0, failed: 0, gone: 0 };
    /** Alle Geräte einer Person benachrichtigen (die Regeln entscheiden, ob der Absender deren Abos lesen darf) */
    const sendTo = async (to, msg, wants = () => true) => {
      const r = await fetchImpl(`${root}/pushSubs/${encodeURIComponent(to)}/subs?pageSize=20`, { headers: auth });
      if (!r.ok) return;
      const docs = (await r.json()).documents || [];
      await Promise.all(docs.map(async (d) => {
        const sub = fromFields(d.fields || {});
        if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || !wants(sub)) return;
        try {
          const res = await sendPush({ endpoint: sub.endpoint, keys: sub.keys }, msg, vapid, { fetchImpl });
          if (res.ok) stats.sent++;
          else if (res.status === 404 || res.status === 410) stats.gone++; // Abo abgelaufen – räumt die App des Empfängers selbst auf
          else { stats.failed++; console.log('Push fehlgeschlagen', res.status, res.text); }
        } catch (e) { stats.failed++; console.log('Push-Fehler', e?.message); }
      }));
    };

    if (url.pathname === '/dm') {
      const to = String(input?.to || '');
      if (!/^[A-Za-z0-9]{1,128}$/.test(to) || to === uid || !input?.title) return json({ error: 'bad request' }, 400, cors);
      // Nur an bestätigte Buddys (Freundschaft mit der Anmeldung des Absenders lesen)
      const fid = uid < to ? `${uid}_${to}` : `${to}_${uid}`;
      const fr = await fetchImpl(`${root}/friendships/${fid}`, { headers: auth });
      if (fr.status === 401 || fr.status === 403) return json({ error: 'unauthorized' }, 401, cors);
      const f = fr.ok ? fromFields((await fr.json()).fields || {}) : null;
      if (!f || f.status !== 'accepted') return json({ error: 'not a buddy' }, 403, cors);
      const dm = { title: String(input.title).slice(0, 120), body: String(input.body || '').slice(0, 240), tag: String(input.tag || '').slice(0, 80), tab: `chat:${uid}` };
      await sendTo(to, dm, (sub) => sub.prefs?.dm !== false);
      return json({ ok: true, ...stats }, 200, cors);
    }

    if (url.pathname === '/feedback') {
      const id = String(input?.id || '');
      if (!/^[A-Za-z0-9]{1,40}$/.test(id)) return json({ error: 'bad request' }, 400, cors);
      const fr = await fetchImpl(`${root}/feedback/${id}`, { headers: auth });
      if (fr.status === 401 || fr.status === 403) return json({ error: 'unauthorized' }, 401, cors);
      if (!fr.ok) return json({ error: 'not found' }, 404, cors);
      const f = fromFields((await fr.json()).fields || {});
      const or = await fetchImpl(`${root}/usernames/${encodeURIComponent(String(env.FEEDBACK_OWNER || '').toLowerCase())}`, { headers: auth });
      const owner = or.ok ? fromFields((await or.json()).fields || {}).uid : null;
      if (!owner) return json({ error: 'no owner' }, 404, cors);
      const fresh = (t) => typeof t === 'number' && Math.abs(Date.now() - t) < 15 * 60e3; // nur gerade eben Geschehenes – kein Wiederholen alter Meldungen
      const bug = f.kind === 'bug';
      const snippet = (s, n) => (String(s || '').length > n ? String(s).slice(0, n - 1) + '…' : String(s || ''));
      if (f.author === uid && uid !== owner && fresh(f.createdAt) && !f.statusAt) {
        await sendTo(owner, { title: `${bug ? '🐞 Bug gemeldet' : '💡 Neuer Wunsch'} von ${snippet(f.authorName || 'jemandem', 40)}`, body: snippet(f.title + (f.text ? ` – ${f.text}` : ''), 200), tag: `fb-${id}`, tab: 'home' });
      } else if (uid === owner && f.author && f.author !== owner && fresh(f.statusAt)) {
        const st = { open: '↩️ wieder offen', doing: '🛠️ in Arbeit', done: '✅ erledigt' }[f.status] || 'aktualisiert';
        await sendTo(f.author, { title: `${bug ? 'Dein Bug' : 'Dein Wunsch'} ist ${st}`, body: snippet(f.title, 140), tag: `fb-${id}`, tab: 'home' });
      } else return json({ ok: true, skipped: true }, 200, cors);
      return json({ ok: true, ...stats }, 200, cors);
    }

    const event = input?.event;
    if (!event?.title) return json({ error: 'bad request' }, 400, cors);
    const msg = { title: String(event.title).slice(0, 120), body: String(event.body || '').slice(0, 240), tag: String(event.tag || '').slice(0, 80), tab: 'buddies' };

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

    // 2) Push-Abos der Buddys lesen und verschicken (wer Buddy-Mitteilungen abgeschaltet hat, bekommt keine)
    await Promise.all(buddies.map((fid) => sendTo(fid, msg, (sub) => sub.prefs?.buddies !== false)));
    return json({ ok: true, buddies: buddies.length, ...stats }, 200, cors);
  },
};
