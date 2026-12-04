import { addScrub } from './scrub.js';
// GoonHub (ab 18): Nacktfotos und Goon-Videos im Vollbild-Feed zum Durchwischen.
// Jeder sieht nur, was er selbst und seine bestätigten Buddys posten (abgesichert durch die Regeln).
// Beiträge werden wie alle Fotos und Videos nach 4 Wochen automatisch gelöscht (scripts/cleanup-media.mjs).
import { prepareFile, uploadMedia, loadMediaURL, cachedURL, removeMedia, sniffGif } from './media.js';
import { prepareVideo, unlockVideoAudio, videoErrorText } from './video.js';
import { giphyOn, openGiphy, giphyImg } from './giphy.js';
import { watchLenses } from './hublens.js';
import { renderDiscover, stopDiscover, discoverTap, topicsFor, prefetchDiscover, repaintDiscover, TOPIC_TAGS } from './discover.js';

let C = null; // Verbindung zur App: me(), buddies(), nameFor, avatarFor, ago, toast, store, loadFeed, addPost, deletePost, like, setAdult
export function initHub(ctx) { C = ctx; }

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const DENIED = 'cg.hubDenied';
// Tags für Beiträge (worum es im Foto/Video geht)
const TAG_GROUPS = [
  { title: '🙋 Solo Gooning', tags: ['SoloGooning', 'Wichsen', 'Edging', 'Cumshot', 'Toys', 'Dusche', 'Morgenlatte', 'Dickpic'] },
  { title: '🔥 Sexstellungen', tags: ['Missionar', 'Doggy', 'Reiten', 'Löffelchen', '69', 'Stehend', 'Anal'] },
  { title: '👄 Zu zweit', tags: ['Blowjob', 'Handjob', 'Rimming', 'GemeinsamGoonen', 'Küssen'] },
];
const ALL_TAGS = TAG_GROUPS.flatMap((g) => g.tags);
// Kategorie (Pflicht beim Posten) und Filter im Feed
const CATS = [
  { id: 'gay', icon: '🏳️‍🌈', label: 'Gay' },
  { id: 'bi', icon: '💜', label: 'Bi' },
  { id: 'hetero', icon: '❤️', label: 'Hetero' },
];
const CAT_KEY = 'cg.hubCats';
/** Filter: gespeichert, sonst passend zur eigenen Sexualität (schwul → Gay, hetero → Hetero, sonst alles) */
function catFilter() {
  try { const v = JSON.parse(lsGet(CAT_KEY) || 'null'); if (Array.isArray(v) && v.length && v.every((x) => CATS.some((c) => c.id === x))) return v; } catch { /* egal */ }
  const s = C.sexuality?.();
  return s === 'schwul' ? ['gay'] : s === 'hetero' ? ['hetero'] : CATS.map((c) => c.id);
}
const shownPosts = () => { const me = C.me().uid, f = catFilter(); return posts.filter((p) => p.uid === me || !p.cat || f.includes(p.cat)); };
function paintFilter() {
  const bar = hub && $('.hub-filter', hub);
  if (!bar) return;
  const f = catFilter();
  bar.hidden = false;
  bar.innerHTML = CATS.map((c) => `<button type="button" data-h="cat" data-cat="${c.id}" class="${f.includes(c.id) ? 'on' : ''}" aria-pressed="${f.includes(c.id)}">${c.icon} ${c.label}</button>`).join('');
}
const MAX_TAGS = 10;
const EMOS = ['🍆', '💦', '🍑', '👅', '🥵', '😈', '🤤', '🔥'];
/** „🍆 2  💦 1“: die häufigsten Reaktionen */
const reactSummary = (r = {}, max = 3) => {
  const n = {};
  Object.values(r).forEach((e) => { n[e] = (n[e] || 0) + 1; });
  return Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, max).map(([e, c]) => `<span>${e}${c > 1 ? ` ${c}` : ''}</span>`).join('');
};
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };

let hub = null;       // geöffnetes Vollbild-Element
let posts = [];
let soundOn = false;  // Ton der Videos (startet stumm, wie üblich)
let io = null;

export const hubOpen = () => !!hub;

/** GoonHub öffnen (fragt beim ersten Mal nach dem Alter) */
export function openHub() {
  if (hub || !C) return;
  hub = document.createElement('div');
  hub.className = 'hub';
  hub.setAttribute('role', 'dialog'); hub.setAttribute('aria-modal', 'true'); hub.setAttribute('aria-label', 'GoonHub');
  hub.innerHTML = `<header class="hub-bar">
      <button type="button" class="hub-btn" data-h="close" aria-label="Schließen">✕</button>
      <b class="hub-title">GoonHub <span class="hub-18">18+</span></b>
      <button type="button" class="hub-btn off" data-h="add" aria-label="Posten">＋</button>
    </header>
    <div class="hub-tops" hidden>
      <div class="hub-tabs" role="tablist"><button type="button" role="tab" data-h="mode" data-mode="buddies"><span class="e">👥</span> Buddys</button><button type="button" role="tab" data-h="mode" data-mode="discover"><span class="e">🔥</span> Entdecken</button><button type="button" role="tab" data-h="mode" data-mode="new"><span class="e">🆕</span> Neu</button><button type="button" role="tab" data-h="mode" data-mode="liked"><span class="e">❤️</span> Gefällt mir</button></div>
      <div class="hub-filter" role="group" aria-label="Kategorien" hidden></div>
      <div class="hub-topics" role="group" aria-label="Themen" hidden></div>
    </div>
    <div class="hub-feed" tabindex="-1"></div>`;
  document.body.appendChild(hub);
  document.documentElement.classList.add('hub-lock');
  requestAnimationFrame(() => hub?.classList.add('open'));
  hub.addEventListener('click', onClick);
  // Glas-Linsen in Reitern, Kategorien und Posten-Auswahl: gleiten und lassen sich ziehen
  hub._unlens = watchLenses(hub);
  hub.addEventListener('hublensmove', onLensMove);
  hub.addEventListener('dblclick', (e) => e.preventDefault());
  // Freie Sicht: nach ein paar Sekunden blendet sich alles aus, Antippen holt es zurück
  hub.addEventListener('pointerdown', () => { if (hub?.classList.contains('idle')) wokeTap = true; poke(); }, true);
  hub.addEventListener('click', (e) => { if (wokeTap) { wokeTap = false; e.stopPropagation(); e.preventDefault(); } }, true);
  hub.addEventListener('keydown', poke, true);
  poke();
  document.addEventListener('keydown', onKey);
  if (C.me()?.adult) start();
  else gate();
}

export function closeHub() {
  if (!hub) return;
  $$('[data-c="close"]', hub).forEach((x) => x.click());
  const el = hub; hub = null;
  el._unlens?.();
  clearTimeout(idleT);
  io?.disconnect(); io = null;
  stopDiscover();
  $$('video', el).forEach((v) => { try { v.pause(); } catch { /* egal */ } });
  el.classList.remove('open');
  document.documentElement.classList.remove('hub-lock');
  document.removeEventListener('keydown', onKey);
  setTimeout(() => el.remove(), 250);
}
/* ── Freie Sicht ── */
const IDLE_MS = 3500;
let idleT = 0, wokeTap = false;
function poke() {
  if (!hub) return;
  hub.classList.remove('idle');
  clearTimeout(idleT);
  idleT = setTimeout(goIdle, IDLE_MS);
}
function goIdle() {
  if (!hub) return;
  // nicht ausblenden, solange etwas offen ist oder gar kein Beitrag zu sehen ist
  if ($('.hub-sheet, .hub-emo', hub) || draft || !$('.hub-post', hub)) return poke();
  hub.classList.add('idle');
}

const onKey = (e) => {
  if (e.key !== 'Escape') return;
  if (hub && $('.hub-sheet', hub)) $('.hub-sheet', hub).remove();
  else closeHub();
};

/* ── Altersabfrage ── */
function gate() {
  const feed = $('.hub-feed', hub);
  if (lsGet(DENIED)) {
    feed.innerHTML = `<div class="hub-gate"><span class="big">🔞</span><h3>GoonHub ist erst ab 18</h3>
      <p>Du bist leider noch zu jung für den GoonHub. Alles andere in CleverGoon kannst du wie gewohnt nutzen.</p>
      <button type="button" class="btn ghost" data-h="close">Zurück</button></div>`;
    return;
  }
  const max = new Date(); max.setFullYear(max.getFullYear() - 10);
  feed.innerHTML = `<form class="hub-gate" novalidate><span class="big">🔞</span><h3>GoonHub ist erst ab 18</h3>
    <p>Hier gibt es Nacktfotos und Goon-Videos deiner Buddys. Bitte bestätige mit deinem Geburtsdatum, dass du mindestens 18 Jahre alt bist.</p>
    <label class="hub-date"><span class="small muted">Geburtsdatum</span><input type="date" name="bd" required max="${max.toISOString().slice(0, 10)}" min="1900-01-01"></label>
    <p class="small muted">Dein Geburtsdatum wird nicht gespeichert, nur die Bestätigung „18+“.</p>
    <div class="hub-acts"><button type="button" class="btn ghost" data-h="close">Zurück</button><button type="submit" class="btn">Bestätigen</button></div></form>`;
  const form = $('form', feed);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = form.bd.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return C.toast('Bitte gib dein Geburtsdatum ein');
    const [y, m, d] = v.split('-').map(Number);
    const now = new Date();
    const age = now.getFullYear() - y - ((now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) ? 1 : 0);
    if (age < 18 || age > 120) {
      if (age < 18) lsSet(DENIED, '1');
      if (age < 18) return gate();
      return C.toast('Bitte prüfe dein Geburtsdatum');
    }
    $('[type=submit]', form).disabled = true;
    try { await C.setAdult(); start(); } catch (ex) { console.error(ex); C.toast('⚠️ Das hat nicht geklappt. Versuch es gleich noch einmal.'); $('[type=submit]', form).disabled = false; }
  };
}

/* ── Feed ── */
/* ── Reiter: Buddys (Beiträge der Buddys), Entdecken (RedGIFs) und Gefällt mir (eigene Herzen aus Entdecken) ── */
const MODE_KEY = 'cg.hubMode', TOPIC_KEY = 'cg.hubTopic', NEW_TOPIC_KEY = 'cg.hubNewTopic';
let mode = 'buddies', postsLoaded = false;
const MODES = ['buddies', 'discover', 'new', 'liked'];
const asMode = (m) => (MODES.includes(m) ? m : 'buddies');
const isDisc = () => mode === 'discover' || mode === 'new' || mode === 'liked'; // laufen alle über den Entdecken-Player
// Mehrere Themen gleichzeitig: es werden nur GIFs gezeigt, die zu allen gewählten passen (genauere Suche)
const MAX_TOPICS = 4;
// „Neu“ hat eine eigene Auswahl, leer heißt alle Themen
const isNew = () => mode === 'new';
const topicStore = () => (isNew() ? NEW_TOPIC_KEY : TOPIC_KEY);
const topics = () => {
  const ok = new Set(topicsFor(catFilter()).map((x) => x[0]));
  const ids = [...new Set(String(lsGet(topicStore()) || '').split(','))].filter((t) => ok.has(t)).slice(0, MAX_TOPICS);
  return ids.length ? ids : isNew() ? [] : ['cumshot'];
};
const topicKey = (ids) => (ids.length === 1 ? ids[0] : `multi:${ids.join(',')}`);
const topic = () => topicKey(topics());
/** Kategorien, in denen es alle gewählten Themen gibt (Muscle z. B. nur bei Gay) */
const catsFor = (ids) => catFilter().map((c) => DISC_CAT[c]).filter(Boolean)
  .filter((c) => { const has = new Set(topicsFor([c]).map((x) => x[0])); return ids.every((t) => has.has(t)); });
const DISC_CAT = { gay: 'gay', bi: 'bi', hetero: 'hetero' };
let discLiked = new Map(), likedP = null, likedReady = false; // gelikte Inhalte aus Entdecken (id → GIF)
function loadLiked() {
  if (likedP) return likedP;
  likedP = Promise.resolve(C.discLikes()).then((m) => {
    Object.entries(m || {}).forEach(([k, v]) => { if (!discLiked.has(k)) discLiked.set(k, v); });
  }).catch((e) => console.warn('Gefällt mir', e)).finally(() => { likedReady = true; repaintDiscover(); });
  return likedP;
}
async function start() {
  if (!hub) return;
  tagView = null;
  discLiked = new Map(); likedP = null; likedReady = false;
  loadLiked();
  // Entdecken-Liste schon jetzt holen, auch wenn erst Buddys offen ist
  {
    const ids = topics();
    ids.forEach((t) => prefetchDiscover((c, tp) => C.loadDiscover(c, tp), catsFor(ids), t));
  }
  $('.hub-tops', hub).hidden = false;
  paintFilter();
  mode = asMode(lsGet(MODE_KEY));
  showMode();
}
async function showMode() {
  if (!hub) return;
  if (mode !== 'discover' && !isNew()) draft = null;
  $$('[data-h="mode"]', hub).forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  $('[data-h="add"]', hub).classList.toggle('off', mode !== 'buddies');
  const tp = $('.hub-topics', hub);
  tp.hidden = mode !== 'discover' && !isNew();
  // „Gefällt mir“ zeigt alles, was man gelikt hat, ohne Kategorien
  $('.hub-filter', hub).hidden = mode === 'liked';
  const feed = $('.hub-feed', hub);
  if (isDisc()) {
    io?.disconnect();
    if (mode === 'discover' || isNew()) paintTopics();
    loadLiked();
    // „Neu“: die neuesten Videos je Kategorie, mit Thema die neuesten Videos dieses Themas
    const t = mode === 'liked' ? 'liked' : isNew() ? (topics().length ? `new:${topics().join(',')}` : 'newest') : tagView ? `tag:${tagView}` : topic();
    // nur „Gefällt mir“ muss auf die eigenen Herzen warten, alles andere startet sofort
    if (t === 'liked' && !likedReady) {
      stopDiscover();
      feed.innerHTML = '<div class="hub-load"><div class="spinner"></div></div>';
      await likedP;
      if (!hub || mode !== 'liked') return;
    }
    const cats = t === 'liked' ? ['liked'] : t.startsWith('multi:') ? catsFor(t.slice(6).split(',')) : t.startsWith('new:') ? catsFor(t.slice(4).split(',')) : catFilter().map((c) => DISC_CAT[c]).filter(Boolean);
    if (!cats.length) {
      stopDiscover();
      feed.innerHTML = '<div class="hub-gate"><span class="big">🔎</span><h3>Passt nicht zusammen</h3><p>Diese Themen gibt es nicht gemeinsam in deinen Kategorien. Wähl ein Thema ab oder eine weitere Kategorie dazu.</p></div>';
      return;
    }
    renderDiscover(feed, {
      cats, topic: t, sound: () => soundOn,
      api: {
        me: () => C.me().uid, toast: C.toast, liked: () => discLiked, reacts: C.discReacts, react: C.discReact, setLike: C.discSetLike,
        reacted: (item, emo) => Promise.resolve(C.discReacted?.(item, emo)).catch((e) => console.warn('Reaktion merken', e)),
        onTag: (tag) => { tagView = tag; if (mode !== 'discover') { mode = 'discover'; lsSet(MODE_KEY, mode); } $('.hub-feed', hub).scrollTop = 0; showMode(); },
        load: (cat, tp2) => (tp2 === 'liked'
          ? { items: [...discLiked.values()].sort((a, b) => (b.liked || 0) - (a.liked || 0)) }
          : tp2.startsWith('tag:') ? loadTag(cat, tp2.slice(4))
            : tp2.startsWith('new:') ? loadNew(cat, tp2.slice(4).split(','))
            : tp2.startsWith('multi:') ? loadMulti(cat, tp2.slice(6).split(',')) : C.loadDiscover(cat, tp2)),
      },
    });
    return;
  }
  stopDiscover();
  if (!postsLoaded) {
    feed.innerHTML = '<div class="hub-load"><div class="spinner"></div></div>';
    try { posts = await C.loadFeed([C.me().uid, ...C.buddies()]); } catch (e) { console.error(e); posts = []; }
    postsLoaded = true;
    if (!hub || mode !== 'buddies') return;
  }
  renderFeed();
}

/** Thema: ein Knopf mit dem aktuellen Thema, darunter klappt die Auswahl auf (nichts wird am Rand abgeschnitten) */
/** Hashtag angetippt: alle Listen der Kategorie nach diesem Tag durchsuchen */
let tagView = null;
const normTag = (t) => String(t).toLowerCase().replace(/\s+/g, '');
async function loadTag(cat, tag) {
  const want = normTag(tag);
  const ids = topicsFor([cat]).map((x) => x[0]).filter((id) => id !== 'liked');
  const lists = await Promise.all(ids.map((id) => C.loadDiscover(cat, id).catch(() => null)));
  const seen = new Set(), items = [];
  lists.forEach((d) => (d?.items || []).forEach((it) => {
    if (seen.has(it.id) || !(it.tags || []).some((x) => normTag(x) === want)) return;
    seen.add(it.id); items.push(it);
  }));
  items.sort((a, b) => (b.at || 0) - (a.at || 0));
  return { items };
}
/** Mehrere Themen: GIFs, die zu allen passen (in der Liste des Themas oder mit passenden Hashtags) */
async function loadMulti(cat, ids) {
  const lists = await Promise.all(ids.map((id) => C.loadDiscover(cat, id).catch(() => null)));
  if (lists.every((d) => !d)) throw new Error('Listen nicht erreichbar');
  const inList = lists.map((d) => new Set((d?.items || []).map((x) => x.id)));
  const fits = (it, i) => inList[i].has(it.id) || (TOPIC_TAGS[ids[i]] && (it.tags || []).some((t) => TOPIC_TAGS[ids[i]].test(t)));
  const seen = new Set(), items = [];
  lists.forEach((d) => (d?.items || []).forEach((it) => {
    if (seen.has(it.id)) return;
    seen.add(it.id);
    if (ids.every((_, i) => fits(it, i))) items.push({ it, n: inList.filter((x) => x.has(it.id)).length });
  }));
  // zuerst die, die in mehreren Themenlisten stehen
  items.sort((a, b) => b.n - a.n || (b.it.at || 0) - (a.it.at || 0));
  return { items: items.map((x) => x.it) };
}
/** „Neu“ mit Thema: die Themenliste und passende Videos aus den neuesten der Kategorie, neueste zuerst */
const NEW_NO_MIX = new Set(['popular']); // hier reicht ein Hashtag nicht, um sicher zu passen
async function loadNew(cat, ids) {
  const [base, fresh] = await Promise.all([
    ids.length === 1 ? C.loadDiscover(cat, ids[0]) : loadMulti(cat, ids),
    C.loadDiscover(cat, 'newest').catch(() => null),
  ]);
  const seen = new Set(), items = [];
  const add = (it) => { if (it?.id && !seen.has(it.id)) { seen.add(it.id); items.push(it); } };
  (base?.items || []).forEach(add);
  if (!ids.some((t) => NEW_NO_MIX.has(t) || !TOPIC_TAGS[t])) {
    (fresh?.items || []).filter((it) => ids.every((t) => (it.tags || []).some((x) => TOPIC_TAGS[t].test(x)))).forEach(add);
  }
  items.sort((a, b) => (b.at || 0) - (a.at || 0));
  return { items };
}
/** Themen: ein Knopf mit der Auswahl, darunter klappt eine Liste mit Häkchen auf (gleich große Zeilen, scrollbar) */
let draft = null; // Auswahl, solange die Liste offen ist
function topicLabel(ids) {
  const all = new Map(topicsFor(['gay', 'bi', 'hetero']).map((x) => [x[0], x[1]]));
  if (!ids.length) return '🆕 Alle Themen';
  if (ids.length === 1) return esc(all.get(ids[0]) || '');
  const emo = ids.map((t) => String(all.get(t) || '').split(' ')[0]).join('');
  return `${emo} ${ids.length} Themen`;
}
function paintTopics() {
  const tp = $('.hub-topics', hub);
  if (tagView && !isNew()) {
    draft = null;
    tp.innerHTML = `<button type="button" class="hub-topicbtn tag" data-h="untag" aria-label="Hashtag-Filter beenden">#${esc(tagView.replace(/\s+/g, ''))}<span class="chev">✕</span></button>`;
    return;
  }
  const open = !!draft, sel = draft || topics();
  const list = topicsFor(catFilter());
  tp.innerHTML = `<button type="button" class="hub-topicbtn ${open ? 'open' : ''}" data-h="topics" aria-expanded="${open}" aria-haspopup="listbox">${topicLabel(topics())}<span class="chev">▾</span></button>
    ${open ? `<div class="hub-topiclist" role="listbox" aria-multiselectable="true" aria-label="Themen">
      <p class="hub-topichint">Mehrere wählen grenzt die Suche ein (bis ${MAX_TOPICS})</p>
      <div class="hub-topicrows">${isNew() ? `<button type="button" role="option" aria-selected="${!sel.length}" class="${sel.length ? '' : 'on'}" data-h="tall"><span class="l">🆕 Alle Themen</span><span class="ck">${sel.length ? '' : '✓'}</span></button>` : ''}${list.map(([id, l]) => { const on = sel.includes(id); return `<button type="button" role="option" aria-selected="${on}" class="${on ? 'on' : ''}" data-h="tpick" data-topic="${id}"><span class="l">${esc(l)}</span><span class="ck">${on ? '✓' : ''}</span></button>`; }).join('')}</div>
      <button type="button" class="hub-topicdone" data-h="tdone">Fertig</button>
    </div>` : ''}`;
  if (open) $('.hub-topicrows .on', tp)?.scrollIntoView({ block: 'nearest' });
}
/** Liste zu: Auswahl übernehmen und laden, wenn sich etwas geändert hat */
function applyTopics() {
  if (!draft) return;
  const next = draft.length || isNew() ? draft : topics();
  draft = null;
  const changed = next.join() !== topics().join();
  if (changed) { lsSet(topicStore(), next.join(',')); if (!isNew()) tagView = null; $('.hub-feed', hub).scrollTop = 0; showMode(); } else paintTopics();
}

function renderFeed() {
  const feed = $('.hub-feed', hub);
  io?.disconnect();
  const shown = shownPosts();
  if (posts.length && !shown.length) {
    feed.innerHTML = `<div class="hub-gate"><span class="big">🔎</span><h3>Nichts in deinen Kategorien</h3>
      <p>Deine Buddys haben in den gewählten Kategorien noch nichts gepostet. Oben kannst du weitere Kategorien einschalten.</p></div>`;
    return;
  }
  if (!posts.length) {
    feed.innerHTML = `<div class="hub-gate"><span class="big">🍆</span><h3>Noch nichts im GoonHub</h3>
      <p>Hier siehst du die Nacktfotos und Goon-Videos deiner Buddys. ${C.buddies().length ? 'Poste als Erstes etwas.' : 'Füge Buddys hinzu, damit du ihre Beiträge siehst.'}</p>
      <button type="button" class="btn" data-h="add">＋ Etwas posten</button></div>`;
    return;
  }
  feed.innerHTML = shown.map(postHtml).join('');
  io = new IntersectionObserver((entries) => entries.forEach((en) => {
    const el = en.target;
    if (en.isIntersecting && en.intersectionRatio >= 0.6) activate(el);
    else { const v = $('video', el); if (v && !v.paused) v.pause(); }
  }), { root: feed, threshold: [0, 0.6] });
  $$('.hub-post', feed).forEach((el) => io.observe(el));
}

function postHtml(p) {
  const me = C.me().uid, mine = p.uid === me;
  const likes = Object.keys(p.likes || {}).length, liked = !!p.likes?.[me];
  const myR = p.reactions?.[me], nR = Object.keys(p.reactions || {}).length;
  const bg = p.media?.thumb || p.media?.poster;
  return `<article class="hub-post" data-id="${esc(p.id)}">
    ${bg ? `<div class="hub-bg" style="background-image:url('${esc(bg)}')"></div>` : '<div class="hub-bg"></div>'}
    <div class="hub-media"><div class="spinner"></div></div>
    <div class="hub-side">
      <button type="button" class="hub-act ${liked ? 'on' : ''}" data-h="like" aria-label="Herz"><span class="i">${liked ? '❤️' : '🤍'}</span><span class="n">${likes || ''}</span></button>
      <button type="button" class="hub-act ${myR ? 'on' : ''}" data-h="react" aria-label="Reagieren"><span class="i">${myR || '😈'}</span><span class="n">${nR || ''}</span></button>
      <button type="button" class="hub-act" data-h="comments" aria-label="Kommentare"><span class="i">💬</span><span class="n">${p.nComments || ''}</span></button>
      <button type="button" class="hub-act" data-h="goon" aria-label="Goon-Session oder Horny bei diesem Beitrag" aria-haspopup="menu"><span class="i">💦</span></button>
      ${p.media?.kind === 'video' ? `<button type="button" class="hub-act" data-h="sound" aria-label="Ton"><span class="i">${soundOn ? '🔊' : '🔇'}</span></button>` : ''}
      ${mine ? '<button type="button" class="hub-act" data-h="del" aria-label="Löschen"><span class="i">🗑️</span></button>' : ''}
      ${!mine && p.people?.uids?.includes(me) ? '<button type="button" class="hub-act" data-h="untag" aria-label="Ich bin markiert und nicht einverstanden"><span class="i">🚫</span><span class="n">Markiert</span></button>' : ''}
    </div>
    <div class="hub-info">
      <div class="hub-who">${C.avatarFor(p.uid, 34)}<b>${mine ? 'Du' : esc(C.nameFor(p.uid))}</b><span>${esc(C.ago(p.createdAt))}</span></div>
      ${withLine(p)}
      ${hashtags(p)}
      <div class="hub-reacts">${reactSummary(p.reactions)}</div>
      ${p.caption ? `<p>${esc(p.caption)}</p>` : ''}
    </div>
  </article>`;
}

/** #Gay #Blowjob … (Kategorie zuerst) */
function hashtags(p) {
  const cat = CATS.find((c) => c.id === p.cat);
  const tags = (p.tags || []).filter((t) => ALL_TAGS.includes(t));
  if (!cat && !tags.length) return '';
  return `<div class="hub-hts">${cat ? `<span class="cat">#${cat.label}</span>` : ''}${tags.map((t) => `<span>#${esc(t)}</span>`).join('')}</div>`;
}
/** „mit Max, Leon und 1 Person ohne CleverGoon“ */
function withLine(p) {
  const pe = p.people;
  if (!pe || pe.solo) return '';
  const me = C.me().uid;
  const names = (pe.tagged || []).map((t) => (t.uid === me ? 'dir' : esc(t.name || 'einem Buddy')));
  const ext = pe.external || [];
  ext.filter((x) => x.name).forEach((x) => names.push(`${esc(x.name)} (ohne CleverGoon)`));
  const anon = ext.filter((x) => !x.name).length;
  if (anon) names.push(anon === 1 ? 'einer Person ohne CleverGoon' : `${anon} Personen ohne CleverGoon`);
  if (!names.length) return '';
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : names[0];
  return `<div class="hub-with">👥 mit ${list}</div>`;
}

/** Sichtbarer Beitrag: laden, Video abspielen, den nächsten schon vorladen */
function activate(el) {
  load(el).then(() => {
    if (!hub || !el.isConnected) return;
    $$('.hub-post video', hub).forEach((v) => { if (!el.contains(v)) v.pause(); });
    const v = $('video', el);
    if (v) { v.muted = !soundOn; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }
  });
  const next = el.nextElementSibling;
  if (next) load(next);
  // weiter entfernte Beiträge freigeben: jedes geladene Video belegt Speicher, zu viele bringen das iPhone zum Absturz
  const kids = $$('.hub-post', el.parentElement || hub);
  const idx = kids.indexOf(el);
  kids.forEach((x, i) => { if (Math.abs(i - idx) > 2 && x._loading) unloadPost(x); });
}
function unloadPost(x) {
  const v = $('video', x);
  if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* egal */ } }
  x._loading = null;
  const box = $('.hub-media', x);
  if (box && !$('.hub-gone', box)) box.innerHTML = '<div class="spinner"></div>';
}
function load(el) {
  if (el._loading) return el._loading;
  const p = posts.find((x) => x.id === el.dataset.id);
  if (!p?.media) return Promise.resolve();
  el._loading = loadMediaURL(C.store, p.media).then((url) => {
    const box = $('.hub-media', el);
    box.innerHTML = p.media.kind === 'video'
      ? `<video src="${url}" loop playsinline webkit-playsinline muted preload="auto" disablepictureinpicture controlslist="nodownload"></video>`
      : `<img src="${url}" alt="" draggable="false">`;
    const v = $('video', box);
    if (v) addScrub(el, v);
  }).catch((e) => {
    console.warn('GoonHub laden', e);
    $('.hub-media', el).innerHTML = '<p class="hub-gone">Dieser Beitrag ist nicht mehr verfügbar 😕</p>';
  });
  return el._loading;
}

/** Kategorie-Linse auf eine andere Kategorie gezogen: Auswahl dorthin verschieben */
function onLensMove(e) {
  const { from, to } = e.detail || {};
  if (!from?.dataset.cat || !to?.dataset.cat) return;
  const next = [...catFilter().filter((x) => x !== from.dataset.cat), to.dataset.cat];
  lsSet(CAT_KEY, JSON.stringify(CATS.map((c) => c.id).filter((x) => next.includes(x))));
  paintFilter();
  if (isDisc()) showMode(); else { renderFeed(); $('.hub-feed', hub).scrollTop = 0; }
}

/* ── Goon-Session oder Horny direkt am Beitrag ── */
function closeGoonMenu() { hub?.querySelectorAll('.hub-gmenu').forEach((x) => x.remove()); }
function openGoonMenu(art) {
  closeGoonMenu(); closePicker();
  const m = document.createElement('div');
  m.className = 'hub-gmenu';
  m.setAttribute('role', 'menu');
  m.innerHTML = `<button type="button" role="menuitem" data-h="gsess"><span>💦</span>Goon-Session</button>
    <button type="button" role="menuitem" data-h="ghorny"><span>🥵</span>Horny</button>`;
  art.appendChild(m);
  navigator.vibrate?.(8);
}
/** Was über den Beitrag gespeichert wird, damit man später sieht, wo es passiert ist */
function srcOf(art) {
  if (art.classList.contains('disc')) {
    const it = art._it;
    return it ? { k: 'disc', id: it.id, user: it.user || '', poster: it.poster || '', sd: it.sd || '', w: it.w, h: it.h } : null;
  }
  const p = posts.find((x) => x.id === art.dataset.id);
  if (!p) return null;
  const big = p.media?.poster && p.media.poster.length < 120000 ? p.media.poster : '';
  return { k: 'buddy', id: p.id, by: p.uid, thumb: big || p.media?.thumb || '', kind: p.media?.kind || 'image', media: p.media ? { id: p.media.id, mime: p.media.mime, chunks: p.media.chunks, kind: p.media.kind } : null };
}

/* ── Antippen ── */
let lastTap = { t: 0, id: '' };
async function onClick(e) {
  // Themenliste offen und daneben getippt: Auswahl übernehmen
  if (draft && !e.target.closest('.hub-topics')) { applyTopics(); return; }
  if (!e.target.closest('.hub-gmenu') && e.target.closest('[data-h]')?.dataset.h !== 'goon') closeGoonMenu();
  if (isDisc() && discoverTap(e)) return;
  const b = e.target.closest('[data-h]');
  const art = e.target.closest('.hub-post');
  if (!e.target.closest('.hub-emo') && b?.dataset.h !== 'react') closePicker();
  if (b) {
    const h = b.dataset.h;
    if (h === 'cat') {
      const id = b.dataset.cat, f = catFilter();
      const next = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
      if (!next.length) return C.toast('Mindestens eine Kategorie muss an sein');
      lsSet(CAT_KEY, JSON.stringify(CATS.map((c) => c.id).filter((x) => next.includes(x))));
      paintFilter();
      if (mode === 'discover' || mode === 'new') { $('.hub-feed', hub).scrollTop = 0; showMode(); } else if (mode === 'buddies') { renderFeed(); $('.hub-feed', hub).scrollTop = 0; }
      return;
    }
    if (h === 'mode') {
      if (b.dataset.mode === mode) return;
      mode = asMode(b.dataset.mode);
      lsSet(MODE_KEY, mode);
      draft = null;
      $('.hub-feed', hub).scrollTop = 0;
      return showMode();
    }
    if (h === 'untag') { tagView = null; return showMode(); }
    if (h === 'topics') { if (draft) return applyTopics(); draft = topics(); return paintTopics(); }
    if (h === 'tdone') return applyTopics();
    // „Alle Themen“ bei „Neu“: Auswahl leeren
    if (h === 'tall' && draft) { draft = []; return paintTopics(); }
    if (h === 'tpick' && draft) {
      const id = b.dataset.topic;
      if (draft.includes(id)) draft = draft.filter((x) => x !== id);
      else if (draft.length >= MAX_TOPICS) return C.toast(`Höchstens ${MAX_TOPICS} Themen gleichzeitig`);
      else draft = [...draft, id];
      const on = draft.includes(id);
      b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); $('.ck', b).textContent = on ? '✓' : '';
      const all = $('[data-h="tall"]', hub);
      if (all) { all.classList.toggle('on', !draft.length); all.setAttribute('aria-selected', String(!draft.length)); $('.ck', all).textContent = draft.length ? '' : '✓'; }
      return;
    }
    if (h === 'react' && art) return $('.hub-emo', art) ? closePicker() : openPicker(art);
    if (h === 'emo' && art) { closePicker(); return setReaction(art, b.dataset.emo); }
    if (h === 'comments' && art) {
      // Entdecken: Kommentare zum GIF, für alle ab 18 in CleverGoon sichtbar
      if (art.classList.contains('disc')) { const it = art._it; return it && openComments({ id: it.id, uid: '' }, art, discComments(it.id)); }
      const p = posts.find((x) => x.id === art.dataset.id); return p && openComments(p, art);
    }
    if (h === 'goon' && art) return $('.hub-gmenu', art) ? closeGoonMenu() : openGoonMenu(art);
    if ((h === 'gsess' || h === 'ghorny') && art) {
      closeGoonMenu();
      const src = srcOf(art);
      if (!src) return C.toast('Dieser Beitrag lässt sich gerade nicht verknüpfen');
      const v = $('video', art);
      if (h === 'gsess') { if (v && !v.paused) v.pause(); return C.goonFrom(src); }
      return C.hornyFrom(src);
    }
    if (h === 'close') return closeHub();
    if (h === 'add') return compose();
    if (h === 'like' && art) return toggleLike(art);
    if (h === 'sound') {
      soundOn = !soundOn;
      $$('[data-h="sound"] .i', hub).forEach((x) => { x.textContent = soundOn ? '🔊' : '🔇'; });
      const v = art && $('video', art);
      if (v) { v.muted = !soundOn; if (v.paused) v.play().catch(() => {}); }
      return;
    }
    if (h === 'del' && art) return removePost(art);
    if (h === 'untag' && art) return removePost(art, true);
    return;
  }
  if (!art || e.target.closest('.hub-info')) return;
  // Doppeltippen = Herz, einfaches Tippen auf ein Video = Pause/weiter
  const now = Date.now();
  if (now - lastTap.t < 320 && lastTap.id === art.dataset.id) {
    clearTimeout(lastTap.timer);
    lastTap = { t: 0, id: '' };
    burst(art, e);
    const p = posts.find((x) => x.id === art.dataset.id);
    if (p && !p.likes?.[C.me().uid]) toggleLike(art);
    return;
  }
  const v = $('video', art);
  lastTap = { t: now, id: art.dataset.id, timer: v ? setTimeout(() => { if (v.paused) v.play().catch(() => {}); else v.pause(); }, 320) : 0 };
}
function burst(art, e) {
  const r = art.getBoundingClientRect();
  const h = document.createElement('span');
  h.className = 'hub-burst'; h.textContent = '❤️';
  h.style.left = `${(e.clientX || r.left + r.width / 2) - r.left}px`;
  h.style.top = `${(e.clientY || r.top + r.height / 2) - r.top}px`;
  art.appendChild(h);
  setTimeout(() => h.remove(), 900);
  navigator.vibrate?.(10);
}
async function toggleLike(art) {
  const me = C.me().uid;
  const p = posts.find((x) => x.id === art.dataset.id);
  if (!p) return;
  const on = !p.likes?.[me];
  p.likes = { ...(p.likes || {}) };
  if (on) p.likes[me] = true; else delete p.likes[me];
  paintLike(art, p);
  try { await C.like(p.id, on); } catch (e) {
    console.warn(e);
    if (on) delete p.likes[me]; else p.likes[me] = true;
    paintLike(art, p);
    C.toast('⚠️ Das Herz konnte nicht gespeichert werden');
  }
}
/* ── Reaktionen auf Beiträge ── */
function closePicker() { $$('.hub-emo', hub || document).forEach((x) => x.remove()); }
function openPicker(art) {
  closePicker();
  const p = posts.find((x) => x.id === art.dataset.id);
  const mine = p?.reactions?.[C.me().uid];
  const el = document.createElement('div');
  el.className = 'hub-emo';
  el.setAttribute('role', 'menu');
  el.innerHTML = EMOS.map((e) => `<button type="button" role="menuitem" data-h="emo" data-emo="${e}" class="${e === mine ? 'on' : ''}" aria-label="Mit ${e} reagieren">${e}</button>`).join('');
  art.appendChild(el);
  navigator.vibrate?.(8);
}
async function setReaction(art, emo) {
  const me = C.me().uid;
  const p = posts.find((x) => x.id === art.dataset.id);
  if (!p) return;
  const before = p.reactions?.[me] || null;
  const next = before === emo ? null : emo;
  p.reactions = { ...(p.reactions || {}) };
  if (next) p.reactions[me] = next; else delete p.reactions[me];
  paintReact(art, p);
  if (next) burstAt(art, next);
  try { await C.react(p.id, next); } catch (e) {
    console.warn(e);
    if (before) p.reactions[me] = before; else delete p.reactions[me];
    paintReact(art, p);
    C.toast('⚠️ Die Reaktion konnte nicht gespeichert werden');
  }
}
function paintReact(art, p) {
  const b = $('[data-h="react"]', art), mine = p.reactions?.[C.me().uid];
  b.classList.toggle('on', !!mine);
  $('.i', b).textContent = mine || '😈';
  $('.n', b).textContent = Object.keys(p.reactions || {}).length || '';
  const box = $('.hub-reacts', art);
  if (box) box.innerHTML = reactSummary(p.reactions);
}
function burstAt(art, emo) {
  const h = document.createElement('span');
  h.className = 'hub-burst'; h.textContent = emo;
  h.style.left = '50%'; h.style.top = '45%';
  art.appendChild(h);
  setTimeout(() => h.remove(), 900);
}

/* ── Kommentare ── */
/** Kommentare zu einem GIF aus Entdecken (eigene GIFs gehen hier nicht, nur die GIF-Suche) */
const discComments = (gid) => ({
  watch: (cb) => C.discWatchComments(gid, cb), add: (c) => C.discAddComment(gid, c), del: (cid) => C.discDelComment(gid, cid),
  like: (cid, on) => C.discLikeComment(gid, cid, on), react: (cid, emo) => C.discReactComment(gid, cid, emo), ownGif: false, where: 'in Entdecken',
});
/** Kommentare: Buddy-Beitrag (p) oder, mit api, ein GIF aus Entdecken */
function openComments(p, art, api = null) {
  if (!hub || $('.hub-sheet', hub)) return;
  const me = C.me().uid;
  const A = api || {
    watch: (cb) => C.watchComments(p.id, cb), add: (c) => C.addComment(p.id, c), del: (cid) => C.deleteComment(p.id, cid),
    like: (cid, on) => C.likeComment(p.id, cid, on), react: (cid, emo) => C.reactComment(p.id, cid, emo), ownGif: true, where: 'im GoonHub',
  };
  let list = [], replyTo = null, stop = () => {}, sending = false, picker = null;
  const s = document.createElement('div');
  s.className = 'hub-sheet';
  s.innerHTML = `<div class="hub-card hub-comments" role="dialog" aria-label="Kommentare">
    <div class="hc-top"><h3>💬 Kommentare</h3><button type="button" class="hub-btn sm" data-c="close" aria-label="Schließen">✕</button></div>
    <div class="hc-list"><div class="hub-load"><div class="spinner"></div></div></div>
    <form class="hc-form" novalidate>
      <div class="hc-replying" hidden><span></span><button type="button" data-c="unreply" aria-label="Antwort abbrechen">✕</button></div>
      <div class="hc-gifprev" hidden></div>
      <div class="hc-row">${giphyOn() ? '<button type="button" class="hc-gif" data-c="giphy" aria-label="GIF suchen" title="GIF suchen">GIF</button>' : !A.ownGif ? '' : '<label class="hc-gif" aria-label="GIF anhängen" title="GIF anhängen">GIF<input type="file" accept="image/*" hidden data-c="gif"></label>'}<input name="t" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="Kommentieren …"><button type="submit" class="hc-send" aria-label="Senden">➤</button></div>
    </form></div>`;
  hub.appendChild(s);
  const box = $('.hc-list', s), form = $('form', s), input = form.t;
  const close = () => { stop(); s.remove(); };
  const av = (c) => (c.uid === me || C.buddies().includes(c.uid) ? C.avatarFor(c.uid, 32) : `<span class="hc-init">${esc((c.name || '?').replace(/^@/, '').slice(0, 1).toUpperCase())}</span>`);
  const nameOf = (c) => (c.uid === me ? 'Du' : C.buddies().includes(c.uid) ? C.nameFor(c.uid) : (c.name || 'Jemand'));
  const item = (c, reply) => {
    const liked = !!c.likes?.[me], nl = Object.keys(c.likes || {}).length, myR = c.reactions?.[me];
    const canDel = c.uid === me || p.uid === me;
    return `<div class="hc ${reply ? 'reply' : ''}" data-cid="${esc(c.id)}">
      <div class="hc-av">${av(c)}</div>
      <div class="hc-main">
        <div class="hc-head"><b>${esc(nameOf(c))}</b><span>${esc(C.ago(c.createdAt))}</span>${p.uid === c.uid ? '<i class="hc-op">Beitrag</i>' : ''}</div>
        ${c.text ? `<div class="hc-text">${esc(c.text)}</div>` : ''}
        ${c.giphy ? giphyImg(c.giphy, 'hc-gifimg') : ''}
        ${c.gif?.id ? `<img class="hc-gifimg" alt="GIF" data-gif="${esc(c.id)}" src="${esc(cachedURL(c.gif.id) || c.gif.thumb || '')}" style="aspect-ratio:${Number(c.gif.w) || 1}/${Number(c.gif.h) || 1}">` : ''}
        <div class="hc-acts"><button type="button" data-c="reply">Antworten</button><button type="button" data-c="react" class="${myR ? 'on' : ''}" aria-label="Reagieren">${myR || '😈'}</button><span class="hc-rs">${reactSummary(c.reactions, 4)}</span>${canDel ? '<button type="button" data-c="del">Löschen</button>' : ''}</div>
      </div>
      <button type="button" class="hc-like ${liked ? 'on' : ''}" data-c="like" aria-label="Gefällt mir"><span>${liked ? '❤️' : '🤍'}</span><small>${nl || ''}</small></button>
    </div>`;
  };
  const paint = () => {
    if (!list.length) { box.innerHTML = '<p class="hc-empty">Noch keine Kommentare. Schreib den ersten! 😈</p>'; return; }
    const ids = new Set(list.map((c) => c.id));
    const asc = [...list].sort((a, b) => a.createdAt - b.createdAt);
    const tops = asc.filter((c) => !c.replyTo || !ids.has(c.replyTo));
    const y = box.scrollTop;
    box.innerHTML = tops.map((c) => item(c, false) + asc.filter((r) => r.replyTo === c.id).map((r) => item(r, true)).join('')).join('');
    box.scrollTop = y;
    // GIFs nachladen
    $$('[data-gif]', box).forEach((im) => {
      const c = list.find((x) => x.id === im.dataset.gif);
      if (!c?.gif || cachedURL(c.gif.id)) return;
      loadMediaURL(C.store, c.gif).then((u) => { if (im.isConnected) im.src = u; }).catch(() => { im.replaceWith(Object.assign(document.createElement('div'), { className: 'hc-text hc-gone', textContent: 'GIF nicht mehr verfügbar' })); });
    });
    picker = null;
  };
  const setReply = (c) => {
    replyTo = c ? (c.replyTo && list.some((x) => x.id === c.replyTo) ? c.replyTo : c.id) : null;
    const bar = $('.hc-replying', s);
    bar.hidden = !c;
    if (c) {
      $('span', bar).textContent = `Antwort an ${nameOf(c)}`;
      if (c.uid !== me && c.replyTo) input.value = `@${nameOf(c)} ${input.value}`.replace(/\s+$/, ' ');
      input.focus();
    }
  };
  stop = A.watch((cs) => {
    if (cs === null) { box.innerHTML = '<p class="hc-empty">Kommentare konnten nicht geladen werden 😕</p>'; return; }
    list = cs;
    paint();
    p.nComments = cs.length;
    const n = art && $('[data-h="comments"] .n', art);
    if (n) n.textContent = cs.length || '';
    if (art?._r) art._r.nComments = cs.length;
  });
  s.addEventListener('click', async (e) => {
    if (e.target === s || e.target.closest('[data-c="close"]')) { e.stopPropagation(); return close(); }
    const a = e.target.closest('[data-c]')?.dataset.c;
    const row = e.target.closest('.hc');
    const c = row && list.find((x) => x.id === row.dataset.cid);
    if (!e.target.closest('.hc-emo') && a !== 'react') { $$('.hc-emo', s).forEach((x) => x.remove()); }
    if (a === 'unreply') return setReply(null);
    if (!c) return;
    if (a === 'reply') return setReply(c);
    if (a === 'like') {
      const on = !c.likes?.[me];
      c.likes = { ...(c.likes || {}) }; if (on) c.likes[me] = true; else delete c.likes[me];
      paint();
      try { await A.like(c.id, on); } catch (ex) { console.warn(ex); C.toast('⚠️ Das hat nicht geklappt'); }
      return;
    }
    if (a === 'react') {
      if ($('.hc-emo', row)) { $('.hc-emo', row).remove(); return; }
      $$('.hc-emo', s).forEach((x) => x.remove());
      const el = document.createElement('div');
      el.className = 'hc-emo';
      el.innerHTML = EMOS.map((x) => `<button type="button" data-c="emo" data-emo="${x}" class="${x === c.reactions?.[me] ? 'on' : ''}">${x}</button>`).join('');
      $('.hc-main', row).appendChild(el);
      return;
    }
    if (a === 'emo') {
      const emo = e.target.closest('[data-emo]').dataset.emo;
      const next = c.reactions?.[me] === emo ? null : emo;
      c.reactions = { ...(c.reactions || {}) }; if (next) c.reactions[me] = next; else delete c.reactions[me];
      paint();
      try { await A.react(c.id, next); } catch (ex) { console.warn(ex); C.toast('⚠️ Das hat nicht geklappt'); }
      return;
    }
    if (a === 'del') {
      if (!(await ask('Kommentar löschen?', 'Er verschwindet für alle.', 'Löschen'))) return;
      try {
        await A.del(c.id);
        if (c.gif && c.uid === me) removeMedia(C.store, c.gif).catch(() => {});
        // Antworten darauf löscht mit, wer den Beitrag gepostet hat (sonst bleiben sie stehen)
        if (!c.replyTo && p.uid === me) await Promise.all(list.filter((r) => r.replyTo === c.id).map((r) => A.del(r.id).catch(() => {})));
      } catch (ex) { console.warn(ex); C.toast('⚠️ Löschen hat nicht geklappt'); }
    }
  });
  // GIF für den Kommentar auswählen (vom Handy oder über die GIPHY-Suche)
  let gifItem = null, giphy = null;
  const gifPrev = $('.hc-gifprev', s);
  const clearGif = () => { if (gifItem?.preview) URL.revokeObjectURL(gifItem.preview); gifItem = null; giphy = null; gifPrev.hidden = true; gifPrev.innerHTML = ''; };
  $('[data-c="giphy"]', s)?.addEventListener('click', () => openGiphy({
    onPick: (g) => { clearGif(); giphy = g; gifPrev.innerHTML = `${giphyImg(g)}<button type="button" data-c="gifx" aria-label="GIF entfernen">✕</button>`; gifPrev.hidden = false; input.focus({ preventScroll: true }); },
    own: A.ownGif ? { label: 'Eigenes GIF vom Handy', onFile: (f) => useGifFile(f) } : null,
  }));
  const useGifFile = async (f) => {
    if (!(await sniffGif(f))) return C.toast('Das ist kein GIF. Wähle ein GIF aus deinen Bildern oder nutze die GIF-Suche.', 4500);
    try {
      clearGif();
      gifItem = await prepareFile(f, { maxGifMb: 8 });
      gifPrev.innerHTML = `<img src="${gifItem.preview}" alt="GIF"><button type="button" data-c="gifx" aria-label="GIF entfernen">✕</button>`;
      gifPrev.hidden = false;
    } catch (ex) { C.toast(`⚠️ ${ex.message}`); }
  };
  $('[data-c="gif"]', s)?.addEventListener('change', (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (f) useGifFile(f);
  });
  gifPrev.addEventListener('click', (e) => { if (e.target.closest('[data-c="gifx"]')) { e.stopPropagation(); clearGif(); } });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim().slice(0, 500);
    if ((!text && !gifItem && !giphy) || sending) return;
    sending = true;
    const target = replyTo ? list.find((x) => x.id === replyTo) : null;
    try {
      let gif = null;
      if (gifItem) {
        // Stücke gehören zum Beitrag: sehen dürfen sie alle, die den Beitrag sehen dürfen
        const store = { ...C.store, set: (c, id, obj) => C.store.set(c, id, { ...obj, post: p.id }) };
        const m = await uploadMedia(store, gifItem, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), author: me });
        gif = { id: m.id, mime: m.mime, chunks: m.chunks, w: m.w, h: m.h, thumb: m.thumb };
      }
      await A.add({ uid: me, name: C.myName(), text, replyTo, ...(gif ? { gif } : {}), ...(giphy ? { giphy } : {}) });
      input.value = ''; setReply(null); clearGif();
      setTimeout(() => { if (!replyTo) box.scrollTop = box.scrollHeight; }, 60);
      // Mitteilungen: an die Person, die gepostet hat, und an die, der man antwortet
      const short = !text ? 'GIF' : text.length > 80 ? text.slice(0, 79) + '…' : text;
      if (p.uid && p.uid !== me) C.notify?.(p.uid, `💬 hat deinen GoonHub-Beitrag kommentiert. „${short}“`);
      if (target && target.uid !== me && target.uid !== p.uid) C.notify?.(target.uid, `↩️ hat dir ${A.where} geantwortet. „${short}“`);
    } catch (ex) { console.error(ex); C.toast('⚠️ Kommentar konnte nicht gesendet werden'); }
    sending = false;
  };
  setTimeout(() => input.focus({ preventScroll: true }), 250);
}

function paintLike(art, p) {
  const b = $('[data-h="like"]', art);
  const liked = !!p.likes?.[C.me().uid], n = Object.keys(p.likes || {}).length;
  b.classList.toggle('on', liked);
  $('.i', b).textContent = liked ? '❤️' : '🤍';
  $('.n', b).textContent = n || '';
}
async function removePost(art, tagged = false) {
  const p = posts.find((x) => x.id === art.dataset.id);
  const q = tagged
    ? ['Du bist auf diesem Beitrag markiert', 'Bist du nicht einverstanden, dass er gezeigt wird? Dann kannst du ihn für alle entfernen.', 'Beitrag entfernen']
    : ['Beitrag löschen?', 'Er verschwindet sofort für alle deine Buddys.', 'Löschen'];
  if (!p || !(await ask(...q))) return;
  try {
    await C.deletePost(p);
    posts = posts.filter((x) => x !== p);
    renderFeed();
    C.toast('🗑️ Beitrag gelöscht');
  } catch (e) { console.error(e); C.toast('⚠️ Löschen hat nicht geklappt'); }
}

/** Kleine Rückfrage im GoonHub (liegt über dem Feed) */
function ask(title, text, ok) {
  return new Promise((resolve) => {
    const s = document.createElement('div');
    s.className = 'hub-sheet';
    s.innerHTML = `<div class="hub-card"><h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>
      <div class="hub-acts"><button type="button" class="btn ghost" data-a="no">Abbrechen</button><button type="button" class="btn danger" data-a="yes">${esc(ok)}</button></div></div>`;
    s.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a || (e.target === s ? 'no' : '');
      if (!a) return;
      e.stopPropagation();
      s.remove(); resolve(a === 'yes');
    });
    hub.appendChild(s);
  });
}

/* ── Posten ── */
function compose() {
  if (!hub || $('.hub-sheet', hub)) return;
  let file = null, busy = false, previewUrl = '';
  const s = document.createElement('div');
  s.className = 'hub-sheet';
  s.innerHTML = `<form class="hub-card hub-compose" novalidate>
    <h3>Im GoonHub posten</h3>
    <label class="hub-pick"><input type="file" accept="image/*,video/*" hidden><span class="hub-prev"><span class="big">📷 🎬</span><span>Foto, GIF oder Goon-Video auswählen</span><span class="small muted">Videos bis 60 Sekunden, GIFs bis 15 MB</span></span></label>
    <textarea name="cap" maxlength="300" rows="2" placeholder="Beschreibung (freiwillig)"></textarea>
    <div class="hub-catsec">
      <div class="hub-q">Kategorie <span class="hub-q-sub">Pflicht</span></div>
      <div class="hub-seg three" role="radiogroup">${CATS.map((c) => `<button type="button" data-cat="${c.id}" role="radio" aria-checked="false">${c.icon} ${c.label}</button>`).join('')}</div>
      <p class="hub-catneed small" hidden>Bitte wähle eine Kategorie, damit der Beitrag bei den richtigen Buddys landet.</p>
    </div>
    <div class="hub-tagsec">
      <div class="hub-q">Tags <span class="hub-q-sub">freiwillig, mehrere möglich</span></div>
      ${TAG_GROUPS.map((g) => `<div class="hub-tg"><div class="hub-tgh">${g.title}</div><div class="hub-tgl">${g.tags.map((t) => `<button type="button" class="hub-ht" data-ht="${esc(t)}" aria-pressed="false">#${esc(t)}</button>`).join('')}</div></div>`).join('')}
    </div>
    <div class="hub-who-sec">
      <div class="hub-q">Wer ist zu sehen?</div>
      <div class="hub-seg" role="radiogroup"><button type="button" class="on" data-solo="1" role="radio" aria-checked="true">🙋 Nur ich</button><button type="button" data-solo="0" role="radio" aria-checked="false">👥 Ich mit anderen</button></div>
      <div class="hub-people" hidden>
        <p class="small muted">Jede weitere Person musst du markieren.</p>
        ${C.buddies().length ? `<div class="hub-tags">${C.buddies().map((u) => `<button type="button" class="hub-tag" data-tag="${esc(u)}" aria-pressed="false">${C.avatarFor(u, 24)}<span>${esc(C.nameFor(u))}</span></button>`).join('')}</div>`
          : '<p class="small muted">Du hast noch keine Buddys. Personen ohne CleverGoon gibst du unten an.</p>'}
        <div class="hub-ext"></div>
        <button type="button" class="hub-addext" data-a="ext">＋ Person ohne CleverGoon</button>
        <p class="hub-need small" hidden>Markiere mindestens eine Person.</p>
      </div>
    </div>
    <label class="hub-check"><input type="checkbox" name="ok"><span>Ich bin mindestens 18. Auf dem Foto oder Video sind nur Erwachsene zu sehen, die mit dem Teilen einverstanden sind.</span></label>
    <p class="small muted">🔒 Sehen nur deine bestätigten Buddys. Wird nach 4 Wochen automatisch gelöscht.</p>
    <div class="hub-progress" hidden><div class="bar"><i></i></div><span class="small muted"></span></div>
    <div class="hub-acts"><button type="button" class="btn ghost" data-a="cancel">Abbrechen</button><button type="submit" class="btn" disabled>Posten</button></div>
  </form>`;
  hub.appendChild(s);
  const form = $('form', s), input = $('input[type=file]', s), submit = $('[type=submit]', s);
  let solo = true;
  const tagged = new Set();
  const htags = new Set();
  let cat = '';
  const extRows = () => $$('.hub-extrow', s);
  const peopleOk = () => solo || ((tagged.size + extRows().length) > 0 && extRows().every((r) => $('[data-informed]', r).checked));
  const sync = () => {
    submit.disabled = busy || !file || !cat || !form.ok.checked || !peopleOk();
    $('.hub-catneed', s).hidden = !!cat || !file;
    const need = $('.hub-need', s);
    if (need) {
      need.hidden = solo || peopleOk();
      need.textContent = !solo && !(tagged.size + extRows().length) ? 'Markiere mindestens eine Person.' : 'Bestätige bei jeder Person ohne CleverGoon, dass sie informiert wurde.';
    }
  };
  s.addEventListener('change', (e) => { if (e.target.matches('[data-informed]')) sync(); });
  s.addEventListener('click', (e) => {
    const so = e.target.closest('[data-solo]');
    if (so) {
      solo = so.dataset.solo === '1';
      $$('[data-solo]', s).forEach((b) => { b.classList.toggle('on', b === so); b.setAttribute('aria-checked', String(b === so)); });
      $('.hub-people', s).hidden = solo;
      return sync();
    }
    const ca = e.target.closest('.hub-catsec [data-cat]');
    if (ca) {
      cat = ca.dataset.cat;
      $$('.hub-catsec [data-cat]', s).forEach((x) => { x.classList.toggle('on', x === ca); x.setAttribute('aria-checked', String(x === ca)); });
      return sync();
    }
    const ht = e.target.closest('[data-ht]');
    if (ht) {
      const t = ht.dataset.ht;
      if (htags.has(t)) htags.delete(t);
      else if (htags.size >= MAX_TAGS) return C.toast(`Höchstens ${MAX_TAGS} Tags`);
      else htags.add(t);
      ht.classList.toggle('on', htags.has(t)); ht.setAttribute('aria-pressed', String(htags.has(t)));
      return;
    }
    const tg = e.target.closest('[data-tag]');
    if (tg) {
      const u = tg.dataset.tag;
      if (tagged.has(u)) tagged.delete(u); else tagged.add(u);
      tg.classList.toggle('on', tagged.has(u)); tg.setAttribute('aria-pressed', String(tagged.has(u)));
      return sync();
    }
    if (e.target.closest('[data-a="ext"]')) {
      if (extRows().length >= 5) return C.toast('Höchstens 5 Personen ohne CleverGoon');
      const row = document.createElement('div');
      row.className = 'hub-extrow';
      row.innerHTML = `<div class="hub-extline"><input class="hub-extname" maxlength="30" placeholder="Name oder Spitzname (freiwillig)"><button type="button" class="hub-extx" data-a="extdel" aria-label="Entfernen">✕</button></div>
        <label class="hub-check sm"><input type="checkbox" data-informed><span>Diese Person ist nicht auf CleverGoon und wurde über den Beitrag informiert.</span></label>`;
      $('.hub-ext', s).appendChild(row);
      $('input', row).focus({ preventScroll: true });
      return sync();
    }
    const xd = e.target.closest('[data-a="extdel"]');
    if (xd) { xd.closest('.hub-extrow').remove(); return sync(); }
  });
  const close = () => { if (busy) return; if (previewUrl) URL.revokeObjectURL(previewUrl); s.remove(); };
  form.ok.onchange = sync;
  $('.hub-pick', s).addEventListener('click', () => unlockVideoAudio());
  input.onchange = () => {
    const f = input.files?.[0];
    if (!f) return;
    file = f;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(f);
    const isVid = f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(f.name);
    $('.hub-prev', s).innerHTML = isVid ? `<video src="${previewUrl}" muted playsinline autoplay loop></video>` : `<img src="${previewUrl}" alt="">`;
    sync();
  };
  s.addEventListener('click', (e) => {
    if (e.target === s || e.target.closest('[data-a="cancel"]')) { e.stopPropagation(); close(); }
  });
  const progress = (txt, p) => {
    const box = $('.hub-progress', s); box.hidden = false;
    $('.bar i', box).style.width = `${Math.round(p * 100)}%`;
    $('span', box).textContent = txt;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy || !file || !cat || !form.ok.checked || !peopleOk()) return;
    busy = true; sync();
    $$('textarea, input, .hub-who-sec button, .hub-tagsec button, .hub-catsec button', form).forEach((x) => { x.disabled = true; });
    try {
      let item;
      const isVid = file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(file.name);
      if (isVid) {
        progress('Video wird vorbereitet …', 0);
        const v = await prepareVideo(file, (p) => progress(`Video wird verkleinert … ${Math.round(p * 100)} %`, p * 0.5));
        const type = (v.blob.type || 'video/mp4').split(';')[0];
        item = await prepareFile(new File([v.blob], type.includes('webm') ? 'goon.webm' : 'goon.mp4', { type }), { prepared: true });
        if (v.dur) item.dur = Math.round(v.dur * 10) / 10;
      } else item = await prepareFile(file);
      progress('Wird hochgeladen …', isVid ? 0.5 : 0);
      const media = await uploadMedia(C.store, item, { id: newId(), author: C.me().uid, onProgress: (p) => progress(`Wird hochgeladen … ${Math.round(p * 100)} %`, (isVid ? 0.5 : 0) + p * (isVid ? 0.5 : 1)) });
      if (item.preview && item.preview !== previewUrl) URL.revokeObjectURL(item.preview);
      const tagList = [...tagged].map((uid) => ({ uid, name: C.nameFor(uid) }));
      const people = solo ? { solo: true } : {
        solo: false, tagged: tagList, uids: tagList.map((t) => t.uid),
        external: extRows().map((r) => ({ name: $('.hub-extname', r).value.trim().slice(0, 30), informed: true })),
      };
      const tags = ALL_TAGS.filter((t) => htags.has(t));
      const post = await C.addPost({ caption: form.cap.value.trim().slice(0, 300), media, people, tags, cat });
      tagList.forEach((t) => C.notify?.(t.uid, '🔞 hat dich in einem GoonHub-Beitrag markiert'));
      posts = [post, ...posts.filter((x) => x.id !== post.id)];
      if (mode !== 'buddies') { mode = 'buddies'; lsSet(MODE_KEY, mode); stopDiscover(); $$('[data-h="mode"]', hub).forEach((x) => x.classList.toggle('on', x.dataset.mode === 'buddies')); $('.hub-topics', hub).hidden = true; $('.hub-filter', hub).hidden = false; }
      busy = false; close();
      renderFeed();
      $('.hub-feed', hub).scrollTop = 0;
      C.toast('🔥 Im GoonHub gepostet');
    } catch (ex) {
      console.error('GoonHub posten', ex);
      busy = false;
      $$('textarea, input, .hub-who-sec button, .hub-tagsec button, .hub-catsec button', form).forEach((x) => { x.disabled = false; });
      $('.hub-progress', s).hidden = true;
      sync();
      C.toast(ex?.code ? videoErrorText(ex) : `⚠️ ${ex?.message || 'Posten hat nicht geklappt'}`);
    }
  };
}
