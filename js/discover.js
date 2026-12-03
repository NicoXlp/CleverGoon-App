// GoonHub › Entdecken: Erwachsenen-GIFs von RedGIFs, nach Kategorie (Gay, Bi, Hetero) und Thema.
// Die Listen holt zweimal täglich eine GitHub Action (scripts/discover-sync.mjs) und legt sie in Firestore ab
// (die besten GIFs der letzten 7 Tage, ältere fallen dabei heraus). Videos und Vorschaubilder lädt das Handy selbst,
// ohne Referer, sonst blockiert RedGIFs sie. Bereits gesehene Videos werden wieder freigegeben (Speicher).
const PAGE = 15;

export const TOPICS = [
  ['cumshot', '💦 Cumshot'], ['popular', '🔥 Beliebt'], ['muscle', '💪 Muscle', 'gay'], ['suit', '👔 Anzüge', 'gay'],
  ['blowjob', '👄 Blowjob'], ['jerkoff', '✊ Wichsen'], ['anal', '🍑 Anal'], ['solo', '🙋 Solo'],
];
/** Themen, die zu den gewählten Kategorien passen (Muscle und Anzüge nur bei Gay) */
export const topicsFor = (cats) => TOPICS.filter((t) => !t[2] || cats.includes(t[2]));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okUrl = (u) => (typeof u === 'string' && /^https:\/\/media\.redgifs\.com\//.test(u) ? u : '');

/** „vor 3 Std.“, „vor 2 Tagen“ */
function ageText(sec) {
  const h = Math.max(0, (Date.now() / 1000 - sec) / 3600);
  if (h < 1) return 'gerade neu';
  if (h < 24) return `vor ${Math.round(h)} Std.`;
  const d = Math.round(h / 24);
  return d === 1 ? 'vor 1 Tag' : `vor ${d} Tagen`;
}

let st = null;
export const discoverActive = () => !!st;

export function stopDiscover() {
  if (!st) return;
  st.dead = true;
  st.io?.disconnect();
  st.feed.querySelectorAll('video').forEach((v) => { try { v.pause(); } catch { /* egal */ } });
  st.urls.forEach((u) => URL.revokeObjectURL(u));
  st = null;
}

/** Feed füllen. cats = ['gay', 'bi', 'hetero'], topic = TOPICS-id, sound() = Ton an? */
export function renderDiscover(feed, { cats, topic, sound = () => false, load }) {
  stopDiscover();
  const only = TOPICS.find((t) => t[0] === topic)?.[2];
  if (only) cats = cats.filter((c) => c === only); // Gay-Themen nur bei Gay abfragen
  const s = st = {
    feed, cats, topic, sound, load, lists: null, items: [], seen: new Set(), urls: new Map(), dead: false, loading: false,
    page: Object.fromEntries(cats.map((c) => [c, 1])), more: Object.fromEntries(cats.map((c) => [c, true])),
    order: {}, // je Kategorie: top7 (letzte 7 Tage) oder top28 (bei seltenen Themen), vom Push-Dienst festgelegt
  };
  feed.scrollTop = 0;
  feed.innerHTML = '<div class="hub-load"><div class="spinner"></div></div>';
  s.io = new IntersectionObserver((entries) => entries.forEach((en) => {
    if (en.isIntersecting && en.intersectionRatio >= 0.6) activate(s, en.target);
    else { const v = en.target.querySelector('video'); if (v && !v.paused) v.pause(); }
  }), { root: feed, threshold: [0, 0.6] });
  loadMore(s);
}

async function loadMore(s) {
  if (s.loading || s.dead) return;
  const cs = s.cats.filter((c) => s.more[c]);
  if (!cs.length) return;
  s.loading = true;
  // ganze Listen einmal laden (je Kategorie ein Eintrag in der Datenbank), dann in Häppchen zeigen
  if (!s.lists) {
    s.lists = {};
    await Promise.all(s.cats.map(async (c) => {
      try { const d = await s.load(c, s.topic); s.lists[c] = d?.items || []; } catch (e) { console.warn('Entdecken', c, e); s.lists[c] = null; }
    }));
    if (s.dead) return;
  }
  const lists = cs.map((c) => {
    const all = s.lists[c];
    if (!all) { s.more[c] = false; return null; }
    const from = (s.page[c] - 1) * PAGE;
    s.page[c]++;
    s.more[c] = from + PAGE < all.length;
    return all.slice(from, from + PAGE);
  });
  if (s.dead) return;
  // Kategorien abwechselnd mischen, doppelte weglassen
  const add = [];
  for (let i = 0; ; i++) {
    let any = false;
    for (const l of lists) {
      const it = l?.[i];
      if (!it) continue;
      any = true;
      if (!s.seen.has(it.id) && okUrl(it.sd)) { s.seen.add(it.id); add.push(it); }
    }
    if (!any) break;
  }
  const first = !s.items.length;
  if (first) s.feed.innerHTML = '';
  if (first && !add.length) {
    s.feed.innerHTML = lists.every((l) => l === null)
      ? '<div class="hub-gate"><span class="big">😕</span><h3>Gerade nicht erreichbar</h3><p>Die GIFs konnten nicht geladen werden. Versuch es gleich noch einmal.</p></div>'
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
    el.innerHTML = itemHtml(it, s.sound());
    s.feed.appendChild(el);
    s.io.observe(el);
  }
  s.loading = false;
}

function itemHtml(it, soundOn) {
  const poster = okUrl(it.poster);
  return `${poster ? `<img class="hub-bgimg" referrerpolicy="no-referrer" src="${esc(poster)}" alt="">` : '<div class="hub-bg"></div>'}
    <div class="hub-media">${poster ? `<img class="disc-poster" referrerpolicy="no-referrer" src="${esc(poster)}" alt="" draggable="false">` : ''}<div class="spinner"></div></div>
    <div class="hub-side">${it.audio ? `<button type="button" class="hub-act" data-h="sound" aria-label="Ton"><span class="i">${soundOn ? '🔊' : '🔇'}</span></button>` : ''}</div>
    <div class="hub-info">
      <div class="hub-who">${it.at && Date.now() / 1000 - it.at < 86400 ? '<span class="disc-new">🆕 Neu</span>' : ''}<b>@${esc(it.user || 'redgifs')}</b><span>${it.at ? esc(ageText(it.at)) : 'RedGIFs'}</span></div>
      ${(it.tags || []).length ? `<div class="hub-hts">${it.tags.slice(0, 4).map((t) => `<span>#${esc(String(t).replace(/\s+/g, ''))}</span>`).join('')}</div>` : ''}
    </div>`;
}

/** Sichtbar: Video laden und abspielen, das nächste vorladen, weit zurückliegende freigeben */
function activate(s, el) {
  const idx = s.items.indexOf(el._it);
  load(s, el).then(() => {
    if (s.dead || !el.isConnected) return;
    s.feed.querySelectorAll('video').forEach((v) => { if (!el.contains(v)) v.pause(); });
    const v = el.querySelector('video');
    if (v) { v.muted = !s.sound(); v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }
  });
  if (el.nextElementSibling) load(s, el.nextElementSibling);
  // Speicher: Videos, die mehr als 3 Beiträge zurückliegen, wieder freigeben
  [...s.feed.children].forEach((x, i) => {
    if (Math.abs(i - idx) > 3 && x._url) {
      URL.revokeObjectURL(x._url); s.urls.delete(x.dataset.id); x._url = null; x._loading = null;
      const poster = okUrl(x._it?.poster);
      x.querySelector('.hub-media').innerHTML = `${poster ? `<img class="disc-poster" referrerpolicy="no-referrer" src="${esc(poster)}" alt="">` : ''}<div class="spinner"></div>`;
    }
  });
  if (idx >= s.items.length - 4) loadMore(s);
}
function load(s, el) {
  if (el._loading) return el._loading;
  const it = el._it;
  if (!it) return Promise.resolve();
  el._loading = fetch(it.sd, { referrerPolicy: 'no-referrer', mode: 'cors' })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); })
    .then((b) => {
      if (s.dead || !el.isConnected) return;
      const url = URL.createObjectURL(b);
      el._url = url; s.urls.set(el.dataset.id, url);
      el.querySelector('.hub-media').innerHTML = `<video src="${url}" loop playsinline webkit-playsinline muted preload="auto" disablepictureinpicture controlslist="nodownload"></video>`;
    })
    .catch((e) => {
      console.warn('Entdecken Video', e);
      el._loading = null;
      const box = el.querySelector('.hub-media');
      if (box) box.innerHTML = '<p class="hub-gone">Dieses GIF konnte nicht geladen werden 😕</p>';
    });
  return el._loading;
}
