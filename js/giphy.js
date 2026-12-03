// GIF-Suche über GIPHY (für Privatchat und GoonHub-Kommentare).
// GIFs werden nicht hochgeladen: Gespeichert wird nur ein Verweis auf GIPHY ({ id, url, w, h, title }).
// Der Schlüssel liegt geheim beim Push-Dienst (Cloudflare-Secret GIPHY_API_KEY), die App fragt über /gifs.
// Alternativ geht ein öffentlicher Schlüssel in config.js (GIPHY_API_KEY). GIPHY verlangt den Hinweis „Powered by GIPHY“.
import { GIPHY_API_KEY, PUSH_WORKER_URL } from './config.js';

let viaWorker = false;
export const giphyOn = () => !!GIPHY_API_KEY || viaWorker;
/** Beim Start: Ist die GIF-Suche beim Push-Dienst eingerichtet? */
export async function initGiphy() {
  if (GIPHY_API_KEY || !PUSH_WORKER_URL) return;
  try {
    const r = await fetch(`${PUSH_WORKER_URL}/gifs?type=status`);
    viaWorker = r.ok && !!(await r.json()).ok;
  } catch { viaWorker = false; }
}
const API = 'https://api.giphy.com/v1/gifs';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okUrl = (u) => typeof u === 'string' && /^https:\/\/(media\d*|i)\.giphy\.com\//.test(u);
// Dasselbe GIF als WebP: meist 3 bis 5 Mal kleiner, lädt also viel schneller. Klappt WebP nicht, wird das GIF genommen.
const webpOf = (u) => (okUrl(u) ? u.replace(/\.gif(\?|$)/, '.webp$1') : u);
const imgSrc = (u) => { const w = webpOf(u); return w !== u ? `src="${esc(w)}" data-gif="${esc(u)}"` : `src="${esc(u)}"`; };
if (typeof document !== 'undefined' && !window.__giphyFallback) {
  window.__giphyFallback = true;
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t?.tagName === 'IMG' && t.dataset.gif && t.getAttribute('src') !== t.dataset.gif) t.src = t.dataset.gif;
  }, true);
}

/** Ein GIF aus der GIPHY-Antwort in das gespeicherte Format bringen */
function pick(g) {
  const im = g.images || {};
  const big = im.fixed_width || im.downsized || im.original || {};
  const small = im.fixed_width_small || im.fixed_width_downsampled || big;
  if (!okUrl(big.url)) return null;
  return {
    id: String(g.id || ''), title: String(g.title || '').slice(0, 80),
    url: big.url, w: +big.width || 200, h: +big.height || 200,
    preview: okUrl(small.url) ? small.url : big.url,
  };
}
async function query(path, params) {
  const u = GIPHY_API_KEY ? new URL(`${API}/${path}`) : new URL(`${PUSH_WORKER_URL}/gifs`);
  const p = GIPHY_API_KEY ? { api_key: GIPHY_API_KEY, limit: 24, rating: 'r', lang: 'de', ...params } : { type: path, ...params };
  Object.entries(p).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u);
  if (!r.ok) throw new Error(`GIPHY ${r.status}`);
  const j = await r.json();
  return (j.data || []).map(pick).filter(Boolean);
}
export const searchGifs = (q, offset = 0) => query('search', { q, offset });
export const trendingGifs = (offset = 0) => query('trending', { offset });

/** Gespeicherten Verweis prüfen und für die Anzeige als <img> aufbereiten */
export function giphyImg(g, cls = '') {
  if (!g || !okUrl(g.url)) return '';
  const ar = `${Math.max(1, +g.w || 1)}/${Math.max(1, +g.h || 1)}`;
  return `<img class="giphy-img ${cls}" ${imgSrc(g.url)} alt="${esc(g.title || 'GIF')}" loading="lazy" decoding="async" style="aspect-ratio:${ar}">`;
}
/** Nur die Felder speichern, die wir brauchen */
export const giphyRef = (g) => ({ id: g.id, url: g.url, w: g.w, h: g.h, title: g.title || '' });

/**
 * Such-Fenster öffnen. onPick(gif) beim Antippen.
 * own: optional { label, onClick } für „Eigenes GIF vom Handy“.
 */
export function openGiphy({ onPick, own = null } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'giphy-sheet';
  wrap.innerHTML = `<div class="giphy-card" role="dialog" aria-label="GIF suchen">
    <div class="giphy-top"><b>🎞️ GIF suchen</b><button type="button" class="giphy-x" data-g="close" aria-label="Schließen">✕</button></div>
    <div class="giphy-search"><input type="search" enterkeyhint="search" placeholder="Auf GIPHY suchen …" autocomplete="off" maxlength="50"></div>
    ${own ? `<label class="giphy-own">📁 ${esc(own.label || 'Eigenes GIF vom Handy')}<input type="file" accept="image/*" hidden data-g="ownfile"></label>` : ''}
    <div class="giphy-grid"><div class="giphy-msg">Lädt …</div></div>
    <div class="giphy-foot">Powered by <b>GIPHY</b></div>
  </div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  const grid = wrap.querySelector('.giphy-grid'), input = wrap.querySelector('input');
  let items = [], q = '', loading = false, done = false, seq = 0;
  const close = () => { wrap.classList.remove('open'); setTimeout(() => wrap.remove(), 200); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  const paint = () => {
    if (!items.length) { grid.innerHTML = `<div class="giphy-msg">${q ? 'Keine GIFs gefunden 😕' : 'Lädt …'}</div>`; return; }
    grid.innerHTML = items.map((g, i) => `<button type="button" class="giphy-tile" data-i="${i}" aria-label="${esc(g.title || 'GIF')}"><img ${imgSrc(g.preview)} alt="" loading="lazy" decoding="async" style="aspect-ratio:${g.w}/${g.h}"></button>`).join('');
  };
  const load = async (more = false) => {
    if (loading || (more && done)) return;
    loading = true;
    const my = ++seq;
    try {
      const res = q ? await searchGifs(q, more ? items.length : 0) : await trendingGifs(more ? items.length : 0);
      if (my !== seq) return;
      items = more ? items.concat(res) : res;
      done = res.length < 24;
      paint();
    } catch (e) {
      console.warn('GIPHY', e);
      if (my === seq) grid.innerHTML = '<div class="giphy-msg">GIPHY ist gerade nicht erreichbar 😕</div>';
    } finally { if (my === seq) loading = false; }
  };
  let t = null;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { q = input.value.trim(); items = []; done = false; loading = false; grid.scrollTop = 0; paint(); load(); }, 350);
  });
  grid.addEventListener('scroll', () => { if (grid.scrollTop + grid.clientHeight > grid.scrollHeight - 300) load(true); });
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-g="close"]')) return close();

    const tile = e.target.closest('[data-i]');
    if (tile) { const g = items[+tile.dataset.i]; if (g) { close(); onPick?.(giphyRef(g)); } }
  });
  // Eigenes GIF: Dateiauswahl direkt über das Label (ein Umweg per Programm wird vom iPhone manchmal blockiert)
  wrap.querySelector('[data-g="ownfile"]')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    close();
    if (f) own?.onFile?.(f);
  });
  load();
  setTimeout(() => input.focus({ preventScroll: true }), 250);
}
