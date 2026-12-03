// GoonHub › Entdecken: Erwachsenen-GIFs von RedGIFs, nach Kategorie (Gay, Bi, Hetero) und Thema.
// Die Listen holt zweimal täglich eine GitHub Action (scripts/discover-sync.mjs) und legt sie in Firestore ab
// (die besten GIFs der letzten 7 Tage, ältere fallen dabei heraus).
// Videos werden direkt gestreamt (startet sofort, ohne erst alles herunterzuladen). RedGIFs sperrt Anfragen mit
// fremdem Referer, deshalb sendet die Seite keinen, solange Entdecken offen ist. Klappt das Streamen auf einem Gerät
// nicht, lädt das Handy die Videos ohne Referer selbst herunter (wie vorher) und merkt sich das.
// Herz und Reaktionen: discoverReacts/{id} (für alle sichtbar), gelikte GIFs privat und dauerhaft in users/{uid}/discoverLikes.
import { PUSH_WORKER_URL } from './config.js';
const PAGE = 15;
const AHEAD = 1;      // so viele Videos im Voraus laden (erst, wenn das aktuelle läuft, damit es die volle Leitung hat)
const KEEP = 3;       // weiter entfernte Videos wieder freigeben (Speicher)
const TIMEOUT = 6000;
const STALL = 6000; // läuft das aktuelle Video so lange nicht an, über den anderen Weg neu laden
// Ladeweg je Gerät: 'direct' (direkt von RedGIFs), 'proxy' (über den Push-Dienst, ohne Referer) oder 'blob' (ganz herunterladen)
const MODE_KEY = 'cg.discMode2'; // neu: alte Geräte hingen durch einen iPhone-Fehler oft auf dem langsamen Weg fest
const LIST_KEY = 'cg.discLists3'; // Nummer erhöhen, wenn alte gespeicherte Listen nicht mehr gezeigt werden sollen
const RG_PROXY = `${PUSH_WORKER_URL}/rg/`;
const viaProxy = (u) => RG_PROXY + u.replace(/^https:\/\/media\.redgifs\.com\//, '');
const DEFAULT_REF = 'strict-origin-when-cross-origin';
const EMOS = ['🍆', '💦', '🍑', '👅', '🥵', '😈', '🤤', '🔥'];

// [id, Beschriftung, nur für diese Kategorien]
export const TOPICS = [
  ['cumshot', '💦 Cumshot'], ['popular', '🔥 Beliebt'], ['muscle', '💪 Muscle', ['gay']], ['suit', '👔 Anzüge', ['gay']],
  ['shredded', '⚡ Shredded', ['gay']], ['sixpack', '🍫 Sixpack', ['gay']], ['bigdick', '🍆 Big Dick', ['gay']],
  ['hairychest', '🐻 Hairy Chest', ['gay', 'bi']], ['hairy', '🧔 Hairy', ['gay', 'bi']],
  ['blowjob', '👄 Blowjob'], ['jerkoff', '✊ Wichsen'], ['anal', '🍑 Anal'], ['solo', '🙋 Solo'],
  ['gangbang', '👥 Gang Bang'], ['bukkake', '🌊 Bukkake'], ['facecum', '😮 Facecum'], ['cum', '💧 Cum'], ['mencum', '👨 Men Cum', ['gay']], ['uniform', '🎖️ Uniform'], ['incar', '🚗 Im Auto'], ['carsolo', '🚙 Im Auto Solo'], ['driving', '🛣️ Beim Fahren'], ['police', '👮 Police', ['gay']], ['fireman', '🚒 Feuerwehrmann', ['gay']],
  ['heteromensolo', '🙋‍♂️ Hetero Men Solo', ['hetero']], ['heterocarsolo', '🚘 Hetero Men im Auto Solo', ['hetero']],
  ['german', '🇩🇪 German'], ['germanmuscle', '🇩🇪 German Muscle', ['gay']],
  ['americanmuscle', '🇺🇸 American Muscle', ['gay']], ['americancum', '🇺🇸 American Cum'],
  ['canadianmuscle', '🇨🇦 Canadian Muscle', ['gay']], ['canadiancum', '🇨🇦 Canadian Cum'],
  ['sauna', '🧖 Sauna', ['gay']], ['gym', '🏋️ Gym', ['gay']], ['outdoor', '🌳 Outdoor', ['gay']], ['mutualjerk', '🤝 Gemeinsames Wichsen', ['gay']],
];
// KI-erstellte GIFs nie zeigen (die Listen sind schon gefiltert, das hier fängt ältere Listen und „Gefällt mir“ ab)
const AI_RE = /(^|[^a-z])(ai|a\.i\.)([^a-z]|$)|ai[ -]?generated|artificial intelligence|stable ?diffusion|midjourney|deepfake|\bgenerated\b|ai ?(art|porn|girls?|boys?|guys?|men|model|hunks?|muscle|gay|nsfw|video|animation|creat\w*)|(^|[^a-z])(aiart|aiporn|aigenerated|aigen|aigay|nsfwai|unstable ?diffusion|sdxl|comfyui|dall-?e|novelai|faceswap|face ?swap|synthetic|hentai|anime|cartoons?|animated|animation|3d|cgi|rendered|render|sfm|blender|rule ?34|koikatsu|daz ?3d|virt-?a-?mate|vam|honey ?select|digital ?art|fake)([^a-z]|$)/i;
// Transgender, Furry, Femboy und Asia ausblenden, wenn es ausdrücklich in den Hashtags steht
const BLOCK_RE = /(^|[^a-z])(trans|transgender|transsexual|trans ?(wom[ae]n|m[ae]n|girls?|guys?)|tgirls?|ts|shemales?|ladyboys?|tranny|ftm|mtf|furry|furries|yiff|femboys?|fembois?|girl ?dick|girl ?cock|futa|futanari|asians?|asia|japan|japanese|jav|chinese|china|korean?s?|thai|thailand|filipin[ao]s?|pinay|pinoy|vietnam(ese)?|indonesian?|malaysian?|cambodian|taiwan(ese)?|hong ?kong)([^a-z]|$)/i;
const FEMALE_RE = /(^|[^a-z])(pussy|tits|titties|boobs?|girls?|girlfriends?|wom[ae]n|milfs?|wife|wives|hotwife|lesbians?|straight|str8|hetero|females?|ffm|mmf|latinas?|babes?|stepmom|stepsis(ter)?|schoolgirls?|cougars?|bbw|futa|futanari|busty|curvy|petite|pawg|thicc|cowgirl|squirt(s|ing)?|booty|blondes?|brunettes?|redheads?|her|she|gf|wifey|camgirls?|e-?girls?|goddess|mistress|dominatrix|femdom|pegging|strap ?on|tribbing|scissoring|cuckqueen|hotwifing|vixen|bimbo|nympho|slutwife|creampie ?pussy)([^a-z]|$)/i;
const hasFemale = (it) => (it?.tags || []).some((t) => FEMALE_RE.test(String(t).replace(/boy[ -]?pussy|man[ -]?tits|moobs/gi, '')));
// Für immer gesperrte Accounts (klein geschrieben), ihre GIFs werden nie gezeigt
export const BANNED_USERS = new Set(['mydirtylife']);
const isAi = (it) => BANNED_USERS.has(String(it?.user || '').toLowerCase()) || (it?.tags || []).some((t) => AI_RE.test(String(t)) || BLOCK_RE.test(String(t)));
export const LIKED = ['liked', '❤️ Gefällt mir'];
/** Hashtags je Thema: bei mehreren Themen zählt ein GIF auch dann zu einem Thema, wenn es passende Hashtags hat */
export const TOPIC_TAGS = {
  cumshot: /cum/i, cum: /cum/i, mencum: /cum|orgasm/i, facecum: /facial|face/i, bukkake: /bukkake/i,
  muscle: /muscle|muscular|bodybuild|hunk|jacked|beefy/i, shredded: /ripped|shredded|abs|fitness|\bfit\b/i, sixpack: /abs|six ?pack/i,
  suit: /suit|office|business/i, bigdick: /(big|huge|thick) ?(dick|cock)|hung|bbc/i, hairychest: /hairy ?chest/i, hairy: /hairy|bear/i,
  blowjob: /blow ?job|suck|oral|deepthroat/i, jerkoff: /jerk|stroking|masturbat|wank/i, anal: /anal|bareback|fuck/i, solo: /solo/i,
  gangbang: /gang ?bang|group|orgy/i, uniform: /uniform|military|police|cop|army|soldier/i, police: /police|cop\b/i, fireman: /fire ?(fighter|man)/i,
  german: /german/i, germanmuscle: /german/i, americanmuscle: /american|usa/i, americancum: /american|usa/i,
  canadianmuscle: /canad/i, canadiancum: /canad/i, sauna: /sauna|steam/i, gym: /gym|locker/i,
  incar: /\bcar\b|in car|car sex|backseat|vehicle/i, carsolo: /\bcar\b|in car|backseat|vehicle/i, driving: /driving|driver/i,
  heteromensolo: /solo|jerk|masturbat|stroking/i, heterocarsolo: /\bcar\b|in car|backseat|vehicle/i,
  outdoor: /outdoor|outside|nature|public|forest|beach/i, mutualjerk: /mutual|circle ?jerk|jerking together/i,
};
/** Themen, die zu den gewählten Kategorien passen (Muscle und Anzüge nur bei Gay). „Gefällt mir“ ist ein eigener Reiter. */
export const topicsFor = (cats) => TOPICS.filter((t) => !t[2] || t[2].some((c) => cats.includes(c)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okUrl = (u) => (typeof u === 'string' && /^https:\/\/media\.redgifs\.com\//.test(u) ? u : '');
/** kleines Vorschaubild (rund 60 KB statt 190 KB beim großen Poster) */
const thumb = (it) => okUrl(it.poster).replace(/-poster\.jpg$/, '-mobile.jpg');
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
const reactSummary = (r = {}, max = 3) => {
  const n = {};
  Object.values(r).forEach((e) => { n[e] = (n[e] || 0) + 1; });
  return Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, max).map(([e, c]) => `<span>${e}${c > 1 ? ` ${c}` : ''}</span>`).join('');
};

/** „vor 3 Std.“, „vor 2 Tagen“ */
function ageText(sec) {
  const h = Math.max(0, (Date.now() / 1000 - sec) / 3600);
  if (h < 1) return 'gerade neu';
  if (h < 24) return `vor ${Math.round(h)} Std.`;
  const d = Math.round(h / 24);
  return d === 1 ? 'vor 1 Tag' : `vor ${d} Tagen`;
}

/** Referer abschalten, solange Entdecken offen ist (sonst sperrt RedGIFs die Videos) */
function setReferrer(v) {
  let m = document.querySelector('meta[name="referrer"][data-disc]');
  if (!m) {
    if (v === DEFAULT_REF) return;
    m = document.createElement('meta');
    m.name = 'referrer'; m.dataset.disc = '1'; m.content = v;
    document.head.appendChild(m);
    return;
  }
  m.content = v;
}
let preconnected = false;
function preconnect() {
  if (preconnected) return;
  preconnected = true;
  const l = document.createElement('link');
  l.rel = 'preconnect'; l.href = 'https://media.redgifs.com'; l.crossOrigin = 'anonymous';
  document.head.appendChild(l);
  const l2 = document.createElement('link');
  l2.rel = 'preconnect'; l2.href = PUSH_WORKER_URL;
  document.head.appendChild(l2);
}

// Listen kurz im Speicher behalten, damit Themenwechsel hin und zurück sofort geht
const listCache = new Map();
const LIST_TTL = 20 * 60 * 1000;
// Auf dem Gerät gespeicherte Listen: Entdecken zeigt sofort die letzte Liste und holt im Hintergrund die neue
function diskGet(key) {
  try { return JSON.parse(localStorage.getItem(LIST_KEY) || '{}')[key] || null; } catch { return null; }
}
function diskSet(key, items) {
  try {
    const all = JSON.parse(localStorage.getItem(LIST_KEY) || '{}');
    all[key] = { t: Date.now(), items };
    // nur die zuletzt benutzten 8 Listen behalten
    const keep = Object.entries(all).sort((a, b) => b[1].t - a[1].t).slice(0, 8);
    localStorage.setItem(LIST_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* voll oder privat, egal */ }
}
/** Liste schon vorab laden (beim Öffnen des GoonHubs), damit Entdecken sofort da ist */
export function prefetchDiscover(load, cats, topic) {
  cats.forEach((c) => {
    const key = `${c}_${topic}`;
    if (c === 'liked' || topic.startsWith('tag:')) return;
    const hit = listCache.get(key);
    if (hit && Date.now() - hit.t < LIST_TTL) return;
    Promise.resolve(load(c, topic)).then((d) => {
      const items = d?.items || [];
      listCache.set(key, { t: Date.now(), items });
      diskSet(key, items);
      const first = items[0];
      if (first?.poster) { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = okUrl(first.poster).replace(/-poster\.jpg$/, '-mobile.jpg'); }
    }).catch(() => {});
  });
}

let st = null;
export const discoverActive = () => !!st;

export function stopDiscover() {
  if (!st) return;
  const s = st;
  st = null;
  s.dead = true;
  s.io?.disconnect();
  clearTimeout(s.tapTimer); clearTimeout(s.wdT); clearTimeout(s.aheadT);
  document.removeEventListener('visibilitychange', s.onVis);
  s.feed.querySelectorAll('video').forEach((v) => { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* egal */ } });
  s.urls.forEach((u) => URL.revokeObjectURL(u));
  setReferrer(DEFAULT_REF);
}

/**
 * Feed füllen. cats = ['gay', 'bi', 'hetero'] (bei „Gefällt mir“: ['liked']), topic = TOPICS-id, sound() = Ton an?
 * api: { me, load(cat, topic), liked() → Map id→GIF, setLike(item, on), react(id, { like } | { emo }), reacts(id), toast }
 */
export function renderDiscover(feed, { cats, topic, sound = () => false, api }) {
  stopDiscover();
  const only = TOPICS.find((t) => t[0] === topic)?.[2];
  if (only) cats = cats.filter((c) => only.includes(c)); // z. B. Muscle nur bei Gay abfragen
  const s = st = {
    feed, cats, topic, sound, api, lists: null, items: [], seen: new Set(), urls: new Map(), dead: false, loading: false,
    page: Object.fromEntries(cats.map((c) => [c, 1])), more: Object.fromEntries(cats.map((c) => [c, true])),
    mode: ['direct', 'proxy', 'blob'].includes(lsGet(MODE_KEY)) ? lsGet(MODE_KEY) : 'direct', directFails: 0, current: null, lastTap: { t: 0, id: '' },
  };
  setReferrer('no-referrer');
  preconnect();
  s.onVis = () => {
    const v = s.current?.querySelector('video');
    if (!v) return;
    if (document.hidden) v.pause(); else v.play().catch(() => {});
  };
  document.addEventListener('visibilitychange', s.onVis);
  feed.scrollTop = 0;
  feed.innerHTML = '<div class="hub-load"><div class="spinner"></div></div>';
  s.io = new IntersectionObserver((entries) => entries.forEach((en) => {
    if (en.isIntersecting && en.intersectionRatio >= 0.6) activate(s, en.target);
    else { const v = en.target.querySelector('video'); if (v && !v.paused) v.pause(); }
  }), { root: feed, threshold: [0, 0.6] });
  loadMore(s);
}

async function getList(s, c) {
  const key = `${c}_${s.topic}`;
  const cacheable = c !== 'liked' && !s.topic.startsWith('tag:');
  const hit = listCache.get(key);
  if (hit && Date.now() - hit.t < LIST_TTL && cacheable) return hit.items;
  // vom Gerät: sofort zeigen, neue Liste im Hintergrund holen (fürs nächste Mal)
  const disk = cacheable && diskGet(key);
  if (disk?.items?.length) {
    listCache.set(key, { t: Date.now(), items: disk.items });
    if (Date.now() - disk.t > 30 * 60 * 1000) {
      Promise.resolve(s.api.load(c, s.topic)).then((d) => { if (d?.items?.length) { diskSet(key, d.items); listCache.set(key, { t: Date.now(), items: d.items }); } }).catch(() => {});
    }
    return disk.items;
  }
  for (let i = 0; i < 2; i++) {
    try {
      const d = await s.api.load(c, s.topic);
      const items = d?.items || [];
      if (cacheable) { listCache.set(key, { t: Date.now(), items }); diskSet(key, items); }
      return items;
    } catch (e) {
      console.warn('Entdecken', c, e);
      if (i === 0) await new Promise((r) => setTimeout(r, 1200));
    }
  }
  return null;
}

async function loadMore(s) {
  if (s.loading || s.dead) return;
  const cs = s.cats.filter((c) => s.more[c]);
  if (!cs.length) return;
  s.loading = true;
  // ganze Listen einmal laden (je Kategorie ein Eintrag in der Datenbank), dann in Häppchen zeigen
  if (!s.lists) {
    s.lists = {};
    await Promise.all(s.cats.map(async (c) => { s.lists[c] = await getList(s, c); }));
    if (s.dead) return;
  }
  const lists = cs.map((c) => {
    const all = s.lists[c];
    if (!all) { s.more[c] = false; return null; }
    const from = (s.page[c] - 1) * PAGE;
    s.page[c]++;
    s.more[c] = from + PAGE < all.length;
    const page = all.slice(from, from + PAGE);
    return c === 'gay' ? page.filter((it) => !hasFemale(it)) : page; // bei Gay nie Frauen oder Hetero
  });
  // Kategorien abwechselnd mischen, doppelte weglassen
  const add = [];
  for (let i = 0; ; i++) {
    let any = false;
    for (const l of lists) {
      const it = l?.[i];
      if (!it) continue;
      any = true;
      if (!s.seen.has(it.id) && okUrl(it.sd) && !isAi(it)) { s.seen.add(it.id); add.push(it); }
    }
    if (!any) break;
  }
  const first = !s.items.length;
  if (first) s.feed.innerHTML = '';
  if (first && !add.length) {
    s.feed.innerHTML = s.topic === 'liked'
      ? '<div class="hub-gate"><span class="big">🤍</span><h3>Noch nichts dabei</h3><p>Tipp doppelt auf ein GIF oder auf das Herz, dann findest du es hier wieder.</p></div>'
      : lists.every((l) => l === null)
        ? '<div class="hub-gate"><span class="big">😕</span><h3>Gerade nicht erreichbar</h3><p>Die GIFs konnten nicht geladen werden. Versuch es gleich noch einmal.</p><button type="button" class="btn" data-d="reload">Nochmal versuchen</button></div>'
        : '<div class="hub-gate"><span class="big">🔎</span><h3>Nichts gefunden</h3><p>Probier ein anderes Thema oder eine weitere Kategorie.</p></div>';
    s.loading = false;
    return;
  }
  for (const it of add) {
    s.items.push(it);
    const el = document.createElement('article');
    el.className = 'hub-post disc';
    el.dataset.id = `rg-${it.id}`;
    el._it = it;
    el.innerHTML = itemHtml(s, it);
    s.feed.appendChild(el);
    s.io.observe(el);
  }
  s.loading = false;
  // das erste Video sofort anstoßen, nicht erst auf den Beobachter warten
  if (first && s.feed.firstElementChild) { load(s, s.feed.firstElementChild); thumbs(s, 0); }
}

function itemHtml(s, it) {
  const t = thumb(it);
  const liked = s.api.liked().has(it.id);
  return `${t ? `<img class="hub-bgimg" referrerpolicy="no-referrer" src="${esc(t)}" alt="" decoding="async" loading="lazy">` : '<div class="hub-bg"></div>'}
    <div class="hub-media">${posterHtml(it)}</div>
    <div class="hub-side">
      <button type="button" class="hub-act ${liked ? 'on' : ''}" data-d="like" aria-label="Herz"><span class="i">${liked ? '❤️' : '🤍'}</span><span class="n"></span></button>
      <button type="button" class="hub-act" data-d="react" aria-label="Reagieren"><span class="i">😈</span><span class="n"></span></button>
      <button type="button" class="hub-act" data-h="goon" aria-label="Goon-Session oder Horny bei diesem Beitrag" aria-haspopup="menu"><span class="i">💦</span></button>
      ${it.audio ? `<button type="button" class="hub-act" data-h="sound" aria-label="Ton"><span class="i">${s.sound() ? '🔊' : '🔇'}</span></button>` : ''}
    </div>
    <div class="hub-info">
      <div class="hub-who">${it.at && Date.now() / 1000 - it.at < 86400 ? '<span class="disc-new">🆕 Neu</span>' : ''}${it.user ? `<button type="button" class="disc-user" data-d="user" aria-label="Profil von ${esc(it.user)} bei RedGIFs öffnen">@${esc(it.user)}</button>` : '<b>@redgifs</b>'}<span>${it.at ? esc(ageText(it.at)) : 'RedGIFs'}</span></div>
      ${(it.tags || []).length ? `<div class="hub-hts">${it.tags.slice(0, 4).map((t) => `<button type="button" class="disc-tag" data-d="tag" data-tag="${esc(t)}">#${esc(String(t).replace(/\s+/g, ''))}</button>`).join('')}</div>` : ''}
      <div class="hub-reacts"></div>
    </div>`;
}
const posterHtml = (it) => {
  const t = thumb(it);
  return `${t ? `<img class="disc-poster" referrerpolicy="no-referrer" src="${esc(t)}" alt="" draggable="false" decoding="async" loading="lazy">` : ''}<div class="spinner"></div>`;
};
/** Vorschaubilder der nächsten Beiträge schon laden (klein, macht das Wischen flüssig) */
function thumbs(s, idx) {
  for (let i = idx + 1; i <= idx + 4 && i < s.items.length; i++) {
    const t = thumb(s.items[i]);
    if (t) { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = t; }
  }
}

/** Sichtbar: Video abspielen, die nächsten vorladen, weit zurückliegende freigeben */
function activate(s, el) {
  if (s.dead) return;
  s.current = el;
  const kids = [...s.feed.children];
  const idx = kids.indexOf(el);
  play(s, el);
  // die nächsten erst vorladen, wenn das aktuelle läuft (oder spätestens nach 2,5 Sekunden)
  const ahead = () => { if (s.current !== el || s.dead) return; for (let i = 1; i <= AHEAD; i++) if (kids[idx + i]) load(s, kids[idx + i]); };
  clearTimeout(s.aheadT);
  s.aheadT = setTimeout(ahead, 2500);
  (el._loading || Promise.resolve()).then(() => { const v = el.querySelector('video'); if (!v) return; if (!v.paused && v.readyState >= 3) ahead(); else v.addEventListener('playing', ahead, { once: true }); });
  thumbs(s, s.items.indexOf(el._it));
  kids.forEach((x, i) => {
    const d = Math.abs(i - idx);
    if (d > KEEP) unload(s, x);
    // Vorschaubilder weit weg freigeben (sonst sammeln sich beim Wischen Hunderte im Speicher), nahe wieder laden
    imgs(x, d <= IMG_NEAR);
  });
  loadReacts(s, el);
  if (s.items.indexOf(el._it) >= s.items.length - 5) loadMore(s);
}
function play(s, el) {
  load(s, el).then(() => {
    if (s.dead || !el.isConnected || s.current !== el) return;
    s.feed.querySelectorAll('video').forEach((v) => { if (!el.contains(v) && !v.paused) v.pause(); });
    const v = el.querySelector('video');
    if (!v) return;
    v.muted = !s.sound();
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    watchdog(s, el, v);
  });
}
/** Hängt das aktuelle Video (lädt nicht an), einmal über den anderen Weg neu laden */
function watchdog(s, el, v) {
  clearTimeout(s.wdT);
  if (el._retried) return;
  s.wdT = setTimeout(() => {
    if (s.dead || s.current !== el || !v.isConnected || v.readyState >= 3 || document.hidden) return;
    const cur = v.currentSrc || v.src || '';
    if (cur.startsWith('blob:')) return;
    el._retried = true;
    const src = cur.startsWith(RG_PROXY) ? okUrl(el._it.sd) : viaProxy(el._it.sd);
    if (!src) return;
    const t = v.currentTime;
    v.src = src;
    try { if (t) v.currentTime = t; } catch { /* egal */ }
    v.muted = !s.sound();
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  }, STALL);
}
const IMG_NEAR = 6;
function imgs(x, on) {
  x.querySelectorAll('img.hub-bgimg, img.disc-poster').forEach((im) => {
    if (on) { if (im.dataset.src && !im.getAttribute('src')) { im.src = im.dataset.src; delete im.dataset.src; } }
    else if (im.getAttribute('src')) { im.dataset.src = im.getAttribute('src'); im.removeAttribute('src'); }
  });
}
function unload(s, x) {
  if (!x._loading) return;
  const v = x.querySelector('video');
  if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* egal */ } }
  if (x._url) { URL.revokeObjectURL(x._url); s.urls.delete(x.dataset.id); x._url = null; }
  x._loading = null; x._retried = false;
  const box = x.querySelector('.hub-media');
  if (box && x._it) box.innerHTML = posterHtml(x._it);
}

/** Video bereitstellen: erst streamen, bei Problemen herunterladen (ohne Referer) */
function load(s, el) {
  if (el._loading) return el._loading;
  const it = el._it;
  if (!it) return Promise.resolve();
  const gone = () => (s.dead || !el.isConnected ? Promise.reject(new Error('weg')) : null);
  // direkt streamen → über den Push-Dienst streamen → ganz herunterladen
  const viaProxyStream = () => gone() || viaStream(s, el, it, viaProxy(it.sd)).then(() => {
    if (s.mode === 'direct' && ++s.directFails >= 2) { s.mode = 'proxy'; lsSet(MODE_KEY, 'proxy'); }
  });
  const p = (s.mode === 'blob' ? viaBlob(s, el, it)
    : s.mode === 'proxy' ? viaStream(s, el, it, viaProxy(it.sd)).catch(() => gone() || viaBlob(s, el, it))
      : viaStream(s, el, it, it.sd).catch(viaProxyStream).catch(() => gone() || viaBlob(s, el, it))
  ).catch((e) => {
    if (s.dead || !el.isConnected) return;
    console.warn('Entdecken Video', e);
    el._loading = null;
    const box = el.querySelector('.hub-media');
    if (box) box.innerHTML = `<div class="hub-gone"><p>Dieses GIF konnte nicht geladen werden 😕</p>${s.topic === 'liked' ? '<p class="small">Vielleicht wurde es bei RedGIFs gelöscht.</p>' : ''}<button type="button" class="btn ghost" data-d="retry">Nochmal versuchen</button></div>`;
  });
  el._loading = p;
  return p;
}
function mountVideo(el, src) {
  const box = el.querySelector('.hub-media');
  box.querySelector('video')?.remove();
  const v = document.createElement('video');
  v.className = 'disc-video';
  v.loop = true; v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
  v.setAttribute('disablepictureinpicture', ''); v.setAttribute('controlslist', 'nodownload');
  // Ladekreis nur, solange wirklich gewartet wird
  v.addEventListener('waiting', () => el.classList.add('buffering'));
  v.addEventListener('playing', () => { el.classList.remove('buffering'); el.classList.add('ready'); });
  v.src = src;
  box.appendChild(v);
  return v;
}
const OK_EVENTS = ['loadedmetadata', 'loadeddata', 'canplay', 'playing'];
function viaStream(s, el, it, src) {
  return new Promise((resolve, reject) => {
    const v = mountVideo(el, src);
    let done = false;
    const end = (ok) => {
      if (done) return;
      done = true; clearTimeout(t);
      OK_EVENTS.forEach((e) => v.removeEventListener(e, onOk)); v.removeEventListener('error', onErr);
      if (ok) resolve(); else { v.remove(); reject(new Error('Stream')); }
    };
    // Erfolg, sobald die Datei antwortet (Kopfdaten da). Die Dateien sind fürs Streaming vorbereitet, das geht in Bruchteilen einer Sekunde.
    const onOk = () => end(true), onErr = () => end(false);
    const t = setTimeout(() => end(v.readyState >= 1), TIMEOUT);
    OK_EVENTS.forEach((e) => v.addEventListener(e, onOk));
    v.addEventListener('error', onErr);
    if (v.readyState >= 1) end(true);
    // iPhones laden erst, wenn abgespielt wird. Deshalb sofort stumm starten (nicht erst warten),
    // und wenn das Video gerade nicht dran ist (vorladen), gleich wieder anhalten.
    v.play().then(() => { if (s.current !== el || s.dead) v.pause(); }).catch(() => {});
  });
}
async function viaBlob(s, el, it) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT * 2);
  try {
    const r = await fetch(it.sd, { referrerPolicy: 'no-referrer', mode: 'cors', signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = await r.blob();
    if (s.dead || !el.isConnected) return;
    const url = URL.createObjectURL(b);
    el._url = url; s.urls.set(el.dataset.id, url);
    mountVideo(el, url);
    el.classList.add('ready');
  } finally { clearTimeout(t); }
}

/* ── Herz und Reaktionen ── */
async function loadReacts(s, el) {
  if (el._r) return paint(s, el);
  if (el._rLoading) return;
  el._rLoading = true;
  try { el._r = (await s.api.reacts(el._it.id)) || {}; } catch (e) { console.warn('Entdecken Reaktionen', e); el._r = {}; }
  el._rLoading = false;
  if (!s.dead) paint(s, el);
}
function paint(s, el) {
  const me = s.api.me(), r = el._r || {}, id = el._it.id;
  const likes = { ...(r.likes || {}) };
  if (s.api.liked().has(id)) likes[me] = true; else delete likes[me];
  const liked = !!likes[me], nL = Object.keys(likes).length;
  const lb = el.querySelector('[data-d="like"]');
  lb.classList.toggle('on', liked);
  lb.querySelector('.i').textContent = liked ? '❤️' : '🤍';
  lb.querySelector('.n').textContent = nL || '';
  const mine = r.reactions?.[me], nR = Object.keys(r.reactions || {}).length;
  const rb = el.querySelector('[data-d="react"]');
  rb.classList.toggle('on', !!mine);
  rb.querySelector('.i').textContent = mine || '😈';
  rb.querySelector('.n').textContent = nR || '';
  const box = el.querySelector('.hub-reacts');
  if (box) box.innerHTML = reactSummary(r.reactions);
}
async function toggleLike(s, el, force) {
  const it = el._it, me = s.api.me();
  const on = force ?? !s.api.liked().has(it.id);
  if (on === s.api.liked().has(it.id)) return;
  const set = (v) => {
    if (v) s.api.liked().set(it.id, { ...it, liked: Date.now() }); else s.api.liked().delete(it.id);
    el._r = { ...(el._r || {}), likes: { ...(el._r?.likes || {}) } };
    if (v) el._r.likes[me] = true; else delete el._r.likes[me];
    paint(s, el);
  };
  set(on);
  navigator.vibrate?.(10);
  try { await Promise.all([s.api.setLike(it, on), s.api.react(it.id, { like: on })]); } catch (e) {
    console.warn(e);
    set(!on);
    s.api.toast('⚠️ Das Herz konnte nicht gespeichert werden');
  }
}
async function setReaction(s, el, emo) {
  const me = s.api.me();
  el._r = { ...(el._r || {}), reactions: { ...(el._r?.reactions || {}) } };
  const before = el._r.reactions[me] || null;
  const next = before === emo ? null : emo;
  if (next) el._r.reactions[me] = next; else delete el._r.reactions[me];
  paint(s, el);
  if (next) burst(el, next);
  try { await s.api.react(el._it.id, { emo: next }); s.api.reacted?.(el._it, next); } catch (e) {
    console.warn(e);
    if (before) el._r.reactions[me] = before; else delete el._r.reactions[me];
    paint(s, el);
    s.api.toast('⚠️ Die Reaktion konnte nicht gespeichert werden');
  }
}
function closeEmo() { st?.feed.querySelectorAll('.hub-emo').forEach((x) => x.remove()); }
function openEmo(s, el) {
  closeEmo();
  const mine = el._r?.reactions?.[s.api.me()];
  const m = document.createElement('div');
  m.className = 'hub-emo';
  m.setAttribute('role', 'menu');
  m.innerHTML = EMOS.map((e) => `<button type="button" role="menuitem" data-d="emo" data-emo="${e}" class="${e === mine ? 'on' : ''}" aria-label="Mit ${e} reagieren">${e}</button>`).join('');
  el.appendChild(m);
  navigator.vibrate?.(8);
}
function burst(el, emo, e) {
  const r = el.getBoundingClientRect();
  const h = document.createElement('span');
  h.className = 'hub-burst'; h.textContent = emo;
  h.style.left = e?.clientX ? `${e.clientX - r.left}px` : '50%';
  h.style.top = e?.clientY ? `${e.clientY - r.top}px` : '45%';
  el.appendChild(h);
  setTimeout(() => h.remove(), 900);
}

/** Antippen im Entdecken-Feed. true = erledigt (der GoonHub macht dann nichts mehr damit) */
export function discoverTap(e) {
  const s = st;
  if (!s) return false;
  const b = e.target.closest('[data-d]');
  const el = e.target.closest('.hub-post.disc');
  if (!e.target.closest('.hub-emo') && b?.dataset.d !== 'react') closeEmo();
  if (b) {
    const d = b.dataset.d;
    if (d === 'reload') { listCache.clear(); renderDiscover(s.feed, { cats: s.cats, topic: s.topic, sound: s.sound, api: s.api }); return true; }
    if (!el) return true;
    if (d === 'user') {
      // Profil des Creators bei RedGIFs (neuer Tab, ohne Referer)
      window.open(`https://www.redgifs.com/users/${encodeURIComponent(el._it.user)}`, '_blank', 'noopener,noreferrer');
      return true;
    }
    if (d === 'tag') { s.api.onTag?.(b.dataset.tag); return true; }
    if (d === 'like') { toggleLike(s, el); if (!b.classList.contains('on')) burst(el, '❤️'); return true; }
    if (d === 'react') { if (el.querySelector('.hub-emo')) closeEmo(); else openEmo(s, el); return true; }
    if (d === 'emo') { closeEmo(); setReaction(s, el, b.dataset.emo); return true; }
    if (d === 'retry') { el._loading = null; el.querySelector('.hub-media').innerHTML = posterHtml(el._it); play(s, el); return true; }
    return true;
  }
  if (!el || e.target.closest('[data-h]') || e.target.closest('.hub-info')) return false;
  // Doppeltippen = Herz, einfaches Tippen = Pause/weiter
  const now = Date.now();
  if (now - s.lastTap.t < 320 && s.lastTap.id === el.dataset.id) {
    clearTimeout(s.tapTimer);
    s.lastTap = { t: 0, id: '' };
    burst(el, '❤️', e);
    toggleLike(s, el, true);
    return true;
  }
  s.lastTap = { t: now, id: el.dataset.id };
  const v = el.querySelector('video');
  clearTimeout(s.tapTimer);
  if (v) s.tapTimer = setTimeout(() => { if (v.paused) v.play().catch(() => {}); else v.pause(); }, 320);
  return true;
}

/** Herzen neu zeichnen (z. B. wenn die eigenen Likes nachträglich geladen wurden) */
export function repaintDiscover() {
  const s = st;
  if (!s) return;
  s.feed.querySelectorAll('.hub-post.disc').forEach((el) => { if (el._it) paint(s, el); });
}
