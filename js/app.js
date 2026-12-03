import './compat.js';
import * as CONFIG_FILE from './config.js';
// Als Namensraum: fehlt ein Eintrag (z. B. ältere config.js im Zwischenspeicher), gilt er als „nicht gesetzt“
const FIREBASE_CONFIG = CONFIG_FILE.FIREBASE_CONFIG ?? null;
const VAPID_PUBLIC_KEY = CONFIG_FILE.VAPID_PUBLIC_KEY ?? null;
const FEEDBACK_OWNER = String(CONFIG_FILE.FEEDBACK_OWNER || '').toLowerCase();
const PUSH_WORKER_URL = CONFIG_FILE.PUSH_WORKER_URL ?? null;
import * as db from './db.js';
import { NEWS } from './news.js';
import { initChat, stopChat, syncMembers, openChat, openChatList, unreadCount } from './chat.js';
import { initHub, openHub, closeHub } from './hub.js';
import { initGiphy } from './giphy.js';
import { loadMediaURL } from './media.js';
import { availableReviews, dueReview, computeReview, period, prevKey } from './review.js';
import { renderReviewCard, CARD_THEMES, themeById } from './review-card.js';
import { prepareVideo, unlockVideoAudio, videoErrorText, VIDEO_MAX_SEC } from './video.js';
import { addDays, dayKey, daysBetween, goalStatus, liveStreak, streakAtRisk, streakIce, validUsername, livePause, longestPause } from './logic.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const $app = $('#app');
const $toast = $('#toast');
const $dialog = $('#dialog');

// Lokaler Test mit dem Firebase-Emulator: index.html?emu=1 auf localhost
const EMU = new URLSearchParams(location.search).has('emu') && ['localhost', '127.0.0.1'].includes(location.hostname);
const CONFIG = EMU ? { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-clevergoon', appId: 'demo' } : FIREBASE_CONFIG;

const LS = {
  get(k, d = null) { try { const v = localStorage.getItem('cg.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cg.' + k, JSON.stringify(v)); } catch { /* privat */ } },
};

const S = {
  user: null,        // Firebase-Nutzer
  me: undefined,     // Profil (undefined = lädt, null = noch keins)
  goons: [],
  friendships: [],
  profiles: {},      // uid → Profil der Buddys / Anfragenden
  goals: [],
  priv: {},          // eigene private Profilangaben (nur für mich lesbar)
  presence: {},      // uid → Online-Status der Buddys
  feedback: [],      // Wünsche & Anregungen (eigene; die zuständige Person sieht alle)
  horny: [],         // Horny-Momente (horny, aber nicht gegoont) – nur für einen selbst
  tab: 'home',
  busy: false,
  search: { q: '', results: [], loading: false },
  authMode: 'login',
  celebrated: new Set(LS.get('celebrated', [])),
};
let unsubs = [];
let unwatchProfiles = () => {};
let unwatchPresence = () => {};
let watchedUids = '';
let dataStarted = false;

// ─── Hilfsfunktionen ──────────────────────────────────────────────────────────

// Datumsformate einmal anlegen und wiederverwenden (toLocaleDateString baut jedes Mal ein neues, das kostet beim Start spürbar Zeit)
const DTF = new Map();
const dfmt = (d, opts) => { const k = JSON.stringify(opts); let f = DTF.get(k); if (!f) DTF.set(k, (f = new Intl.DateTimeFormat('de-DE', opts))); return f.format(d); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const haptic = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* egal */ } };
// Persönliche Farbe und Emoji – dieselbe Auswahl wie im Vermietertagebuch
const MEMBER_EMOJIS = ['😀', '😎', '🥰', '🤓', '🦊', '🐼', '🐨', '🦁', '🐸', '🐙', '🦄', '🐝', '🐱', '🐶', '🌻', '🌈', '⭐', '🍕', '☕', '🎸', '👑', '💜', '🌸', '🍀'];
const MEMBER_COLORS = ['#ff6b6b', '#ff922b', '#fcc419', '#51cf66', '#20c997', '#339af0', '#5c7cfa', '#cc5de8', '#f06595', '#868e96'];
const SEXUALITY = { hetero: 'Hetero', schwul: 'Schwul', bi: 'Bi' };
// Körperform: von schlank bis shredded, jeweils mit eigenem Oberkörper-Symbol (SVG, siehe torsoSvg)
// s = halbe Schulterbreite, w = halbe Taille, b = Bauch, a = Armdicke, d = Muskeln (pecs, abs, v)
const BODY = {
  schlank: { label: 'Schlank', s: 7, w: 5.5, b: 0, a: 2, d: '' },
  normal: { label: 'Normal', s: 8.5, w: 7.5, b: 1, a: 2.5, d: '' },
  kraeftig: { label: 'Kräftig', s: 10.5, w: 9, b: 7, a: 3.3, d: 'belly' },
  sportlich: { label: 'Sportlich', s: 10, w: 7, b: 0, a: 2.8, d: 'pecs' },
  athletisch: { label: 'Athletisch', s: 11.5, w: 7, b: 0, a: 3.2, d: 'pecs line' },
  muskuloes: { label: 'Muskulös', s: 13, w: 8.5, b: 0, a: 4.2, d: 'pecs line big' },
  shredded: { label: 'Shredded', s: 12, w: 6.3, b: 0, a: 3.5, d: 'pecs line abs v' },
};
/** Oberkörper von vorne (Kopf, Schultern, Arme, Rumpf) – Form aus den Werten oben */
function torsoSvg(k, size = 24) {
  const t = BODY[k];
  if (!t) return '';
  const cx = 20, top = 14, bot = 37, { s, w, b, a, d } = t;
  const sh = Math.min(s, 13.5);
  // Rumpf: Schultern rund, zur Taille hin schmaler (oder mit Bauch breiter)
  const torso = `M${cx - sh} ${top + 1.5} Q${cx - sh} ${top} ${cx - sh + 2} ${top} L${cx + sh - 2} ${top} Q${cx + sh} ${top} ${cx + sh} ${top + 1.5}
    C${cx + sh} ${top + 8} ${cx + w + b} ${top + 14} ${cx + w} ${bot} L${cx - w} ${bot} C${cx - w - b} ${top + 14} ${cx - sh} ${top + 8} ${cx - sh} ${top + 1.5} Z`;
  const arm = (side) => {
    const x = cx + side * (sh + a * 0.55);
    return `<path d="M${x - side * a * 0.2} ${top + 1} q${side * a} 1 ${side * a * 0.8} ${10} l${-side * 0.3} ${9} q${-side * a * 0.6} 1.5 ${-side * a * 1.2} 0 l${side * 0.2} ${-9} q${side * 0.1} ${-6} ${-side * a * 0.6} ${-9.5} z"/>`;
  };
  const line = (x1, y1, x2, y2) => `<path d="M${x1} ${y1} L${x2} ${y2}"/>`;
  let det = '';
  if (d.includes('pecs')) {
    const pw = Math.min(sh - 1.5, d.includes('big') ? 9 : 7.5), py = top + (d.includes('big') ? 7 : 6);
    det += `<path d="M${cx - 0.6} ${top + 2.5} Q${cx - pw * 0.5} ${py + 2} ${cx - pw} ${py - 1.5}"/><path d="M${cx + 0.6} ${top + 2.5} Q${cx + pw * 0.5} ${py + 2} ${cx + pw} ${py - 1.5}"/>`;
  }
  if (d.includes('line')) det += line(cx, top + 2, cx, d.includes('abs') ? bot - 2 : top + 10);
  if (d.includes('abs')) {
    for (const y of [top + 11, top + 14.5, top + 18]) det += line(cx - 3.2, y, cx + 3.2, y);
  }
  if (d.includes('v')) det += `<path d="M${cx - w - 0.5} ${bot - 6} L${cx - 1.5} ${bot - 0.5}"/><path d="M${cx + w + 0.5} ${bot - 6} L${cx + 1.5} ${bot - 0.5}"/>`;
  if (d.includes('belly')) det += `<path d="M${cx - 4} ${bot - 4} Q${cx} ${bot - 1.5} ${cx + 4} ${bot - 4}"/>`;
  return `<svg class="torso" viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true" focusable="false">
    <g class="torso-fill"><circle cx="${cx}" cy="7.2" r="4.6"/><path d="M${cx - 2.2} 10.5 h4.4 v4 h-4.4z"/>${arm(-1)}${arm(1)}<path d="${torso}"/></g>
    <g class="torso-det" fill="none" stroke-linecap="round">${det}</g></svg>`;
}
const bodyLabel = (k) => (BODY[k] ? `<span class="body-tag">${torsoSvg(k)}${BODY[k].label}</span>` : '');
const PRONOUN_SUGGESTIONS = ['er/ihm', 'sie/ihr', 'they/them', 'er/sie'];
/** Standardfarbe aus der Nutzer-ID (solange man selbst keine gewählt hat) */
function colorOf(p) {
  if (p?.color) return p.color;
  let h = 0; for (const ch of p?.uid || p?.username || '?') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MEMBER_COLORS[h % MEMBER_COLORS.length];
}
/** Profilbild: Foto, sonst Emoji bzw. Anfangsbuchstabe auf der persönlichen Farbe; grüner Punkt = online */
function avatar(p, cls = '') {
  const name = dn(p);
  const dot = p?.uid && p.uid !== S.user?.uid && presenceOf(p.uid)?.online ? '<i class="online-dot" aria-label="online"></i>' : '';
  if (p?.photo) return `<span class="avatar photo ${cls}" role="img" aria-label="${esc(name)}" title="${esc(name)}" style="background-color:${colorOf(p)};background-image:url(${esc(p.photo)})">${dot}</span>`;
  const sym = p?.emoji || (p?.displayName || p?.username || '?')[0];
  return `<span class="avatar ${p?.emoji ? 'emoji' : ''} ${cls}" style="background:${colorOf(p)}" title="${esc(name)}">${esc(sym)}${dot}</span>`;
}
/** Anzeigename, sonst @Benutzername */
const dn = (p) => (p?.displayName ? p.displayName : '@' + (p?.username || '…'));
const profile = (uid) => (uid === S.user?.uid ? S.me : S.profiles[uid]) || { uid, username: '…' };
const nameOf = (uid) => (uid === S.user?.uid ? 'Du' : dn(profile(uid)));

// ─── Online-Status (wie im Vermietertagebuch) ─────────────────────────────────
// Jede:r meldet einmal pro Minute „bin da“. Bleibt das länger als PRESENCE_TTL aus, gilt man als offline.
const PRESENCE_TTL = 150e3;
const presenceHidden = () => LS.get('presenceOff', false);
/** NSFW-Inhalte (GoonHub, Körperbilder) anzeigen? Standard an, im Profil abschaltbar */
const nsfwOn = () => S.priv?.nsfw !== false;
function presenceOf(uid) {
  const p = S.presence[uid];
  if (!p || p.hidden || !p.lastSeen) return null;
  return { online: !!p.online && Date.now() - p.lastSeen < PRESENCE_TTL, lastSeen: p.lastSeen };
}
function lastSeenLabel(ts) {
  const diff = Date.now() - ts;
  if (diff < 60e3) return 'gerade eben';
  if (diff < 3600e3) return `vor ${Math.floor(diff / 60e3)} Min.`;
  const t = dfmt(new Date(ts), { hour: '2-digit', minute: '2-digit' });
  const n = daysBetween(dayKey(ts), dayKey());
  if (n === 0) return `heute um ${t}`;
  if (n === 1) return `gestern um ${t}`;
  return `am ${dfmt(new Date(ts), { day: 'numeric', month: 'short' })}`;
}
function presenceText(uid) {
  if (uid === S.user?.uid) return presenceHidden() ? '<span class="presence off">Status verborgen</span>' : '<span class="presence on">Online</span>';
  const p = presenceOf(uid);
  if (!p) return '';
  return p.online ? '<span class="presence on">Online</span>' : `<span class="presence">Zuletzt online ${lastSeenLabel(p.lastSeen)}</span>`;
}
function beat(online = true) {
  if (!S.live || !S.user || !S.me) return;
  db.setPresence(S.user.uid, { hidden: presenceHidden(), online });
}
setInterval(() => { if (!document.hidden) beat(true); }, 60e3);
document.addEventListener('visibilitychange', () => beat(!document.hidden));
addEventListener('pagehide', () => beat(false));

function ago(ts) {
  if (!ts) return 'noch nie';
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  if (h < 24 && dayKey(ts) === dayKey()) return `vor ${h} Std.`;
  const d = daysBetween(dayKey(ts), dayKey());
  if (d === 1) return 'gestern';
  return `vor ${d} Tagen`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const weekday = (key) => { const [y, m, d] = key.split('-').map(Number); return WD[new Date(y, m - 1, d).getDay()]; };
const fmtDate = (key) => { const [y, m, d] = key.split('-').map(Number); return dfmt(new Date(y, m - 1, d), { day: 'numeric', month: 'short' }); };
/** Begrüßung wie im Vermietertagebuch: morgens 5–11 Uhr, tagsüber 11–18 Uhr, abends 18–5 Uhr */
function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return 'Guten Morgen';
  if (h >= 11 && h < 18) return 'Guten Tag';
  return 'Guten Abend';
}
/** Datum lang, z. B. „Montag, 30. November“ */
const fmtLong = (key) => { const [y, m, d] = key.split('-').map(Number); return dfmt(new Date(y, m - 1, d), { weekday: 'long', day: 'numeric', month: 'long' }); };
const header = (eyebrow, title, right = '') => `<header class="top"><div class="top-text"><p class="eyebrow">${eyebrow}</p><h1>${title}</h1></div>${right}</header>`;

let toastTimer;
function toast(msg, action) {
  clearTimeout(toastTimer);
  $toast.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  $toast.classList.toggle('plain', !action);
  if (action) $toast.querySelector('button').onclick = () => { hideToast(); action.run(); };
  $toast.classList.add('show');
  toastTimer = setTimeout(hideToast, action?.ms || 3200);
}
function hideToast() { $toast.classList.remove('show'); }

// ── Fenster („Sheets“) wie im Vermietertagebuch ──
// Eigenes Fenster statt <dialog>: schwebt am Handy zwischen Statusleiste und Navigationsleiste,
// die Seite dahinter scrollt nicht mit, öffnet und schließt mit derselben Bewegung wie im Vermietertagebuch.
// Nach außen verhält es sich wie ein <dialog> (showModal, close, open, returnValue, onclose).
const $sheetWrap = $('#sheetWrap');
{
  const html = document.documentElement;
  const backdrop = $('.sheet-backdrop', $sheetWrap);
  let lastValue = '', hideTimer = 0;
  $dialog.returnValue = '';
  $dialog.showModal = () => {
    clearTimeout(hideTimer);
    $sheetWrap.hidden = false;
    $sheetWrap.classList.remove('closing');
    $dialog.setAttribute('open', '');
    html.classList.add('sheet-open');
    void $sheetWrap.offsetWidth; // Ausgangslage übernehmen, dann sanft einblenden
    $sheetWrap.classList.add('open');
  };
  $dialog.close = (v) => {
    if (!$dialog.hasAttribute('open')) return;
    $dialog.returnValue = v ?? lastValue; lastValue = '';
    $dialog.removeAttribute('open');
    html.classList.remove('sheet-open');
    $sheetWrap.classList.remove('open');
    $sheetWrap.classList.add('closing');
    hideTimer = setTimeout(() => { $sheetWrap.hidden = true; $sheetWrap.classList.remove('closing'); }, 260);
    $dialog.onclose?.();
  };
  Object.defineProperty($dialog, 'open', { get: () => $dialog.hasAttribute('open') });
  // Knöpfe mit value (z. B. „yes“/„no“ in Bestätigungen) wie beim <dialog> zurückgeben
  $dialog.addEventListener('click', (e) => { const btn = e.target.closest('button'); if (btn) lastValue = btn.value || ''; }, true);
  $dialog.addEventListener('submit', (e) => { if (e.target.getAttribute('method') === 'dialog') { e.preventDefault(); $dialog.close(lastValue); } });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && $dialog.open) closeDialog(); });
  // Daneben tippen schließt – nur wenn der Finger auf dem Hintergrund aufgesetzt UND losgelassen wurde
  let downOnBackdrop = false;
  const isBackdrop = (t) => t === backdrop || t === $sheetWrap;
  $sheetWrap.addEventListener('pointerdown', (e) => { downOnBackdrop = isBackdrop(e.target); });
  $sheetWrap.addEventListener('click', (e) => {
    const go = downOnBackdrop && isBackdrop(e.target) && e.detail !== 0;
    downOnBackdrop = false;
    if (go) closeDialog();
  });
}
/** Offenes Fenster schließen, ohne dass dessen Rückruf noch etwas auslöst */
function closeDialog() {
  if (!$dialog.open) return;
  const cb = $dialog.onclose; $dialog.onclose = null;
  $dialog.returnValue = '';
  $dialog.close();
  cb?.call($dialog);
}
function openDialog() {
  try { $dialog.showModal(); } catch { $dialog.setAttribute('open', ''); }
}

function confirmDialog(title, text, okLabel = 'OK', danger = false) {
  closeDialog();
  return new Promise((resolve) => {
    $dialog.innerHTML = `<form method="dialog" class="dlg">
      <h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>
      <div class="actions"><button class="btn ghost" value="no">Abbrechen</button><button class="btn ${danger ? 'danger' : ''}" value="yes">${esc(okLabel)}</button></div>
    </form>`;
    $dialog.onclose = () => { $dialog.onclose = null; resolve($dialog.returnValue === 'yes'); };
    openDialog();
  });
}

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  const cs = getComputedStyle(document.documentElement);
  const cols = [cs.getPropertyValue('--accent'), cs.getPropertyValue('--accent-2'), '#ff8a3d', '#ffd25f', '#fff6e6', '#2fb350'];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = cols[i % cols.length];
    p.style.animationDuration = 1.6 + Math.random() * 1.6 + 's';
    p.style.animationDelay = Math.random() * .4 + 's';
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3800);
}

/** Glas-Umschalter mit gleitendem Daumen. items: [[wert, beschriftung], …] */
function seg(items, cur, name) {
  const i = Math.max(0, items.findIndex(([v]) => v === cur));
  return `<div class="seg" data-seg="${name}" style="--n:${items.length};--i:${i}"><div class="thumb"><div class="thumb-glass"></div></div>${items.map(([v, l]) =>
    `<button type="button" data-v="${esc(v)}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
/** Daumen erst gleiten lassen, dann umschalten (sonst verschluckt das Neuzeichnen die Bewegung) */
function bindSeg(root, name, cb) {
  const el = $(`[data-seg="${name}"]`, root);
  if (!el) return;
  $$('button', el).forEach((b, i) => b.onclick = () => {
    if (b.classList.contains('on')) return;
    haptic(6);
    el.style.setProperty('--i', i);
    $$('button', el).forEach((x) => x.classList.toggle('on', x === b));
    setTimeout(() => cb(b.dataset.v), 170);
  });
}

/** Ziehen der Linse in jedem Umschalter – wie in der Navigationsleiste (wie im Vermietertagebuch) */
(function segDrag() {
  let d = null;
  const geom = (seg) => {
    const n = +getComputedStyle(seg).getPropertyValue('--n') || $$('button', seg).length;
    return { n, w: (seg.clientWidth - 8) / n };
  };
  document.addEventListener('pointerdown', (e) => {
    const seg = e.target.closest('.seg');
    if (!seg || e.button > 0) return;
    const { w } = geom(seg);
    const i = +getComputedStyle(seg).getPropertyValue('--i') || 0;
    d = { seg, id: e.pointerId, x0: e.clientX, start: i * w, w, dragging: false, x: i * w };
    seg.classList.add('pressed');
  });
  document.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x0;
    if (!d.dragging) {
      if (Math.abs(dx) < 8) return;
      d.dragging = true;
      d.seg.classList.add('dragging');
      try { d.seg.setPointerCapture(e.pointerId); } catch { /* egal */ }
      // Linse dort anfassen, wo der Finger ist
      const r = d.seg.getBoundingClientRect();
      const fingerX = e.clientX - r.left - 4;
      if (fingerX < d.start || fingerX > d.start + d.w) d.start = Math.max(0, Math.min(fingerX - d.w / 2, (geom(d.seg).n - 1) * d.w));
      d.x0 = e.clientX;
      haptic(5);
    }
    const { n, w } = geom(d.seg);
    d.x = Math.max(0, Math.min((n - 1) * w, d.start + (e.clientX - d.x0)));
    $('.thumb', d.seg).style.transform = `translateX(${d.x}px)`;
    const hi = Math.round(d.x / w);
    $$('button', d.seg).forEach((b, k) => b.classList.toggle('hover', k === hi));
  });
  const end = (e, cancel) => {
    if (!d || e.pointerId !== d.id) return;
    const { seg, dragging, x } = d;
    d = null;
    seg.classList.remove('pressed');
    if (!dragging) return; // normales Tippen → der Klick übernimmt
    const { w } = geom(seg);
    const btns = $$('button', seg);
    const idx = Math.max(0, Math.min(btns.length - 1, Math.round(x / w)));
    btns.forEach((b) => b.classList.remove('hover'));
    seg.classList.remove('dragging');
    $('.thumb', seg).style.transform = '';
    seg.style.setProperty('--i', idx);
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    seg.addEventListener('click', swallow, { capture: true, once: true }); // Geister-Klick nach dem Ziehen verhindern
    setTimeout(() => seg.removeEventListener('click', swallow, { capture: true }), 400);
    if (!cancel && !btns[idx].classList.contains('on')) {
      seg.removeEventListener('click', swallow, { capture: true });
      btns[idx].click();
    } else if (cancel) {
      // abgebrochen: Linse zurück auf die gewählte Option
      seg.style.setProperty('--i', Math.max(0, btns.findIndex((b) => b.classList.contains('on'))));
    }
  };
  document.addEventListener('pointerup', (e) => end(e, false));
  document.addEventListener('pointercancel', (e) => end(e, true));
})();

// ─── Symbole ──────────────────────────────────────────────────────────────────

const svg = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  goon: svg('<path transform="translate(8 15) rotate(34)" d="M0 -7C2.9 -4 4.6 -1.4 4.6 1.1A4.6 4.6 0 0 1 -4.6 1.1C-4.6 -1.4 -2.9 -4 0 -7Z"/><path transform="translate(18.6 5.4) rotate(-140)" d="M0 -4.6C1.8 -2.5 2.9 -1 2.9 .6A2.9 2.9 0 0 1 -2.9 .6C-2.9 -1 -1.8 -2.5 0 -4.6Z"/><path transform="translate(19.4 17.6) rotate(-52)" d="M0 -4.2C1.7 -2.3 2.6 -.9 2.6 .6A2.6 2.6 0 0 1 -2.6 .6C-2.6 -.9 -1.7 -2.3 0 -4.2Z"/>'),
  buddies: svg('<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c.6-3.4 3.1-5.6 6.2-5.6s5.6 2.2 6.2 5.6"/><path d="M15.2 4.9a3.3 3.3 0 0 1 0 6.3"/><path d="M17.6 14.6c2 .7 3.3 2.6 3.6 5.4"/>'),
  goals: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>'),
  profile: svg('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.8-6.3 7.5-6.3s6.7 2.3 7.5 6.3"/>'),
};

// ─── Farbschemata ─────────────────────────────────────────────────────────────
// accent/accent2: Akzentfarben (hell, dunkel), light/dark: die vier Hintergrund-Farbflecken

const PALETTES = {
  lagune: { name: 'Lagune', accent: ['#0d8f9a', '#2cc6cf'], accent2: ['#6b3fa0', '#a67be0'],
    light: ['#7ad9dc', '#c9b2f0', '#a8ecd9', '#ffe2bd'], dark: ['#0b6c74', '#46286f', '#0d5a50', '#6b4f1d'] },
  aubergine: { name: 'Aubergine', accent: ['#7b3fbf', '#b48af0'], accent2: ['#2e9e7d', '#55d6ae'],
    light: ['#cdb4f5', '#f2b8e6', '#a9e8d6', '#ffe0c2'], dark: ['#4a2484', '#7a1f68', '#145e50', '#5e3d1a'] },
  indigo: { name: 'Indigo', accent: ['#0a7cff', '#3d9bff'], accent2: ['#5e5ce6', '#7d7aff'],
    light: ['#7cc4ff', '#ffb1d6', '#b9a7ff', '#ffd89a'], dark: ['#1f5fd1', '#a8326e', '#5a3fd1', '#b8701a'] },
  sunset: { name: 'Sonnenuntergang', label: 'Sonnen&shy;untergang', accent: ['#ea580c', '#fb8c3c'], accent2: ['#db2777', '#f472b6'],
    light: ['#fdba74', '#f9a8d4', '#fca5a5', '#fde68a'], dark: ['#9a3412', '#9d174d', '#7f1d1d', '#92400e'] },
  forest: { name: 'Wald', accent: ['#16a34a', '#34d36e'], accent2: ['#65a30d', '#a3e635'],
    light: ['#86efac', '#d9f99d', '#a7f3d0', '#fde68a'], dark: ['#14532d', '#3f6212', '#065f46', '#713f12'] },
  rose: { name: 'Rosé', accent: ['#e11d74', '#f472b6'], accent2: ['#a855f7', '#c084fc'],
    light: ['#fbcfe8', '#f5d0fe', '#fecdd3', '#ddd6fe'], dark: ['#831843', '#701a75', '#881337', '#4c1d95'] },
  graphite: { name: 'Graphit', accent: ['#3f3f46', '#d4d4d8'], accent2: ['#52525b', '#a1a1aa'],
    light: ['#d4d4d8', '#e4e4e7', '#cbd5e1', '#e7e5e4'], dark: ['#27272a', '#3f3f46', '#1e293b', '#292524'] },
  // Sonder-Farbschema Weihnachten – nur bis einschließlich 26.12.2026
  xmas: { name: 'Weihnachten', label: 'Weih&shy;nachten', until: '2026-12-27', badge: 'bis 26.12.', badgeBg: 'linear-gradient(90deg, #e23b45, #2fa35f)', accent: ['#c8202f', '#ff5a64'], accent2: ['#1d7f45', '#3fcf7c'],
    light: ['#ffb0b5', '#b7e4c4', '#ffe2a0', '#f6cfd4'], dark: ['#8c1b28', '#1b5a37', '#7f6116', '#5e1a28'] },
};
const DEFAULT_PALETTE = 'lagune';
const paletteAvailable = (p) => !!p && (!p.until || dayKey() < p.until);

function luminance(hex) {
  const m = String(hex).replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return 0.2;
  const [r, g, b] = m.slice(1).map((x) => { const c = parseInt(x, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const darken = (hex, t) => '#' + String(hex).replace('#', '').match(/../g).map((x) => Math.round(parseInt(x, 16) * (1 - t)).toString(16).padStart(2, '0')).join('');
/** Knopf-Farben: möglichst weiße Schrift (Knopf dafür etwas dunkler), sonst dunkle Schrift – Kontrast ≥ 4,5:1 */
function buttonColors(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return { bg: hex, fg: '#ffffff' };
  for (let t = 0; t <= 0.3; t += 0.02) {
    const bg = t ? darken(hex, t) : hex;
    if (contrast(bg, '#ffffff') >= 4.5) return { bg, fg: '#ffffff' };
  }
  return { bg: hex, fg: '#111216' };
}
const DARK_MQ = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => { const t = LS.get('theme', 'auto'); return t === 'dark' || (t === 'auto' && DARK_MQ.matches); };

function applyPalette() {
  let key = LS.get('palette', DEFAULT_PALETTE);
  if ((PALETTES[key] && !paletteAvailable(PALETTES[key])) || (!PALETTES[key] && key !== 'custom')) { key = DEFAULT_PALETTE; LS.set('palette', key); }
  const custom = LS.get('accentCustom', null);
  const p = PALETTES[key] || PALETTES[DEFAULT_PALETTE];
  const d = isDark() ? 1 : 0;
  const accent = key === 'custom' && custom ? custom : p.accent[d];
  const btn = buttonColors(accent);
  const blobs = key === 'custom' && custom
    ? [custom, `color-mix(in srgb, ${custom} 55%, ${d ? '#000' : '#fff'})`, `color-mix(in srgb, ${custom} 60%, #ff7ab6)`, `color-mix(in srgb, ${custom} 50%, #ffd27a)`]
    : p[d ? 'dark' : 'light'];
  const vars = {
    '--accent': accent,
    '--accent-btn': btn.bg,
    '--on-accent': btn.fg,
    '--accent-2': key === 'custom' && custom ? `color-mix(in srgb, ${custom} 70%, #7d7aff)` : p.accent2[d],
  };
  blobs.forEach((c, i) => { vars[`--blob-${i + 1}`] = c; });
  const st = document.documentElement.style;
  for (const k in vars) st.setProperty(k, vars[k]);
  LS.set('colors', vars); // für den nächsten Start: index.html setzt die Farben sofort, ohne Aufblitzen
}
/* ─── Winterzeit (wie im Vermietertagebuch): Weihnachtsmützen und leiser Schneefall – bis einschließlich 26.12.2026 ───
   Ab dem 27.12.2026 ist beides automatisch weg (ebenso das Farbschema „Weihnachten“). */
const XMAS_UNTIL = '2026-12-27';
const syncSeason = () => document.documentElement.classList.toggle('xmas', dayKey() < XMAS_UNTIL);
// Schnee: die Ebenen legt index.html an (schon für die Startanimation), hier nur ein- und ausschalten
function syncSnow() {
  const want = dayKey() < XMAS_UNTIL && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.getElementById('snow') || (want ? window.cgSnow?.() : null);
  if (el) el.hidden = !want;
}
function applyTheme() {
  syncSeason(); syncSnow();
  const t = LS.get('theme', 'auto');
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = t;
  applyPalette();
}
DARK_MQ.addEventListener?.('change', () => { applyPalette(); if (S.tab === 'profile') render(); });

function paletteHtml() {
  const cur = LS.get('palette', DEFAULT_PALETTE);
  const d = isDark() ? 1 : 0;
  return `<div class="palettes">${Object.entries(PALETTES).filter(([, p]) => paletteAvailable(p)).map(([k, p]) => `
    <button type="button" class="palette ${cur === k ? 'on' : ''}" data-palette="${k}" aria-label="Farbschema ${p.name}">${p.badge ? `<b class="pal-badge" style="background:${p.badgeBg}">${p.badge}</b>` : ''}
      <span class="pal-swatch" style="background:linear-gradient(135deg, ${p[d ? 'dark' : 'light'][0]}, ${p[d ? 'dark' : 'light'][1]} 55%, ${p[d ? 'dark' : 'light'][2]})"><i style="background:${p.accent[d]}"></i></span>
      <span class="pal-name">${p.label || p.name}</span></button>`).join('')}
    <label class="palette ${cur === 'custom' ? 'on' : ''}" aria-label="Eigene Farbe">
      <span class="pal-swatch custom" style="${LS.get('accentCustom') ? `background:${esc(LS.get('accentCustom'))}` : ''}"><input type="color" id="palCustom" value="${esc(LS.get('accentCustom', '#0d8f9a'))}"></span>
      <span class="pal-name">Eigene</span></label>
  </div>`;
}

applyTheme();

// ─── Start ────────────────────────────────────────────────────────────────────

// ── Sofortstart: letzter Stand liegt auf dem Gerät und wird ohne Warten angezeigt ──
// Firebase (Skripte laden, Anmeldung prüfen, Daten holen) braucht beim Kaltstart ein paar Sekunden.
// Bis dahin zeigt die App den zuletzt gesehenen Stand; die frischen Daten ersetzen ihn danach nahtlos.
const SNAP_KEY = 'snapshot';
let snapTimer = 0;
function saveSnapshot() {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(() => {
    if (!S.user || !S.me || !S.live) return;
    LS.set(SNAP_KEY, {
      v: 1, uid: S.user.uid, email: S.user.email || '', tab: S.tab, me: S.me,
      goons: S.goons.slice(0, 400).map((g, i) => ({ id: g.id, day: g.day, at: g.at, ...(i < 20 ? { details: g.details || null, hasPhoto: !!g.hasPhoto } : {}) })),
      friendships: S.friendships, profiles: S.profiles, goals: S.goals, priv: S.priv,
    });
  }, 800);
}
function restoreSnapshot() {
  const c = LS.get(SNAP_KEY, null);
  if (!c || c.v !== 1 || !c.uid || !c.me) return false;
  Object.assign(S, {
    user: { uid: c.uid, email: c.email }, me: c.me, goons: c.goons || [], friendships: c.friendships || [],
    profiles: c.profiles || {}, goals: c.goals || [], priv: c.priv || {}, tab: c.tab || 'home', fromSnapshot: true,
  });
  return true;
}
const clearSnapshot = () => { try { localStorage.removeItem('cg.' + SNAP_KEY); } catch { /* egal */ } };

/* iPhone-Web-App: Beim Kaltstart meldet Safari die Fensterhöhe manchmal zu klein (schwarzer Balken unten),
   bis man einmal zieht. Wie im Vermietertagebuch ahmen wir dieses „Anziehen“ nach: Seite minimal
   scrollbar machen, 2 px hin und zurück scrollen – das iPhone berechnet das Fenster dann neu. */
// Nur eingreifen, wenn das Fenster wirklich zu klein gemeldet wird – sonst würde die Seite beim Öffnen sichtbar zucken.
let nudges = 0;
function iosWindowTooSmall() {
  if (!navigator.standalone) return false;
  const full = matchMedia('(orientation: portrait)').matches ? screen.height : screen.width;
  return full - window.innerHeight > 2;
}
function nudgeIosViewport() {
  if (nudges > 2 || !iosWindowTooSmall()) return;
  nudges++;
  const body = document.body, y = window.scrollY, prev = body.style.minHeight;
  body.style.minHeight = `calc(100vh + ${y + 4}px)`;
  window.scrollTo(0, y + 2);
  requestAnimationFrame(() => requestAnimationFrame(() => { window.scrollTo(0, y); body.style.minHeight = prev; }));
}
addEventListener('pageshow', () => setTimeout(nudgeIosViewport, 250));
document.addEventListener('visibilitychange', () => { if (!document.hidden) { nudges = 0; setTimeout(nudgeIosViewport, 250); } });

/** Wartet, bis das erste Bild steht und der Browser kurz Luft hat – dann erst den schweren Firebase-Start */
const afterFirstPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => {
  if (window.requestIdleCallback) requestIdleCallback(r, { timeout: 700 }); else setTimeout(r, 120);
})));

/* ─── Startanimation (wie im Vermietertagebuch): mindestens bis die Tropfen gelandet sind, dann weich ausblenden ─── */
function hideSplash(now = false) {
  const el = document.getElementById('splash');
  if (!el) { document.documentElement.classList.remove('splashing'); return; }
  if (el.dataset.hiding) return;
  el.dataset.hiding = '1';
  const min = matchMedia('(prefers-reduced-motion: reduce)').matches ? 400 : 2250; // ab Seitenstart gezählt
  setTimeout(() => {
    document.documentElement.classList.remove('splashing'); // App darunter zeichnen, dann ausblenden
    requestAnimationFrame(() => el.classList.add('out'));
    setTimeout(() => el.remove(), 520);
  }, now ? 0 : Math.max(0, min - performance.now()));
}
document.getElementById('splash')?.addEventListener('click', () => { const el = document.getElementById('splash'); if (el) delete el.dataset.hiding; hideSplash(true); });
setTimeout(() => hideSplash(true), 7000); // Sicherheitsnetz

/** Während sich Ring und Tropfen der Startanimation zeichnen, nichts Schweres tun (sonst ruckelt sie).
    Die App wird danach gezeichnet, solange der Knopf gedrückt wird und hineinzoomt (das läuft auf dem Grafikchip). */
const SPLASH_DRAWN = 1500;
const splashDrawn = () => new Promise((r) => {
  const left = document.getElementById('splash') ? SPLASH_DRAWN - performance.now() : 0;
  if (left > 0) setTimeout(r, left); else r();
});

async function start() {
  if (!CONFIG) return renderSetup();
  await splashDrawn();
  // Sofort etwas zeigen – nicht erst auf Firebase warten. Firebase startet erst, wenn das erste Bild in Ruhe steht.
  if (restoreSnapshot()) { renderNow(); await afterFirstPaint(); }
  try {
    await db.initFirebase(CONFIG, { emulator: EMU });
  } catch (e) {
    console.error(e);
    if (S.fromSnapshot) { toast('Keine Verbindung – du siehst den zuletzt gespeicherten Stand.'); return; }
    showDock(false);
    $app.innerHTML = `<div class="auth"><div class="card stack"><h3>Keine Verbindung</h3><p class="muted">CleverGoon konnte nicht geladen werden. Prüf deine Internetverbindung und lade die Seite neu.</p><button class="btn" onclick="location.reload()">Neu laden</button></div></div>`;
    return;
  }
  db.onAuth((user) => {
    closeDialog();
    unsubs.forEach((u) => u()); unsubs = []; stopChat(); closeHub();
    unwatchProfiles(); unwatchPresence(); watchedUids = ''; dataStarted = false; S.feedback = []; S.horny = []; S.tags = {}; S.body = null;
    // Derselbe Nutzer wie im gespeicherten Stand: Anzeige stehen lassen, nur die Live-Daten anschließen
    const same = user && S.fromSnapshot && S.user?.uid === user.uid;
    S.fromSnapshot = false;
    S.live = !!user;
    if (same) {
      S.user = user;
    } else {
      lastHtml = '';
      Object.assign(S, { user, me: undefined, goons: [], friendships: [], profiles: {}, goals: [], priv: {}, presence: {} });
      if (!user) { clearSnapshot(); return renderAuth(); }
      showDock(false);
      $app.innerHTML = '';
    }
    unsubs.push(db.watchMe(user.uid, (me) => { const first = !S.me && me; S.meRaw = me; composeMe(); if (first) beat(true); render(); }));
    unsubs.push(db.watchPrivateStats(user.uid, (st) => { S.privStats = st; if (S.meRaw) { composeMe(); render(); } }));
  });
}

/** Läuft, sobald ein Profil existiert (und Firebase bereit ist) */
function startData() {
  if (!S.live || dataStarted) return;
  dataStarted = true;
  const uid = S.user.uid;
  initChat({
    uid, store: db.chatStore(uid), toast: (m) => toast(m),
    buddies: () => acceptedBuddies(),
    nameFor: (id) => (id === uid ? dn(S.me) : dn(profile(id))),
    myName: () => S.me?.displayName || '@' + (S.me?.username || ''),
    avatarFor: (id, px) => `<span class="dm-av" style="--s:${px}px">${avatar(id === uid ? S.me : profile(id))}</span>`,
    presenceText: (id) => (id === uid ? '' : presenceText(id)),
    sendDmPush,
    onChange: () => { syncTabbar(); if (S.tab === 'buddies') render(); },
  });
  initHub({
    me: () => S.me, buddies: () => acceptedBuddies(), toast: (m) => toast(m),
    nameFor: (id) => dn(profile(id)), ago: (t) => ago(t),
    avatarFor: (id, px) => `<span class="dm-av" style="--s:${px}px">${avatar(id === uid ? S.me : profile(id))}</span>`,
    store: db.hubStore(uid), loadFeed: (uids) => db.loadHubFeed(uids), addPost: (p) => db.addHubPost(uid, p),
    deletePost: (p) => db.deleteHubPost(p), like: (id, on) => db.likeHubPost(uid, id, on), setAdult: () => db.setAdult(uid),
    react: (id, emo) => db.reactHubPost(id, uid, emo), loadDiscover: (cat, topic) => db.loadDiscover(cat, topic),
    discLikes: () => db.loadDiscoverLikes(uid), discSetLike: (item, on) => db.saveDiscoverLike(uid, item, on),
    discReacts: (id) => db.loadDiscoverReacts(id), discReact: (id, ch) => db.setDiscoverReact(id, uid, ch), discReacted: (item, emo) => db.saveDiscoverAct(uid, item, emo), sexuality: () => S.priv?.sexuality || null, myName: () => S.me?.displayName || '@' + (S.me?.username || ''),
    watchComments: (pid, cb) => db.watchHubComments(pid, cb), addComment: (pid, c) => db.addHubComment(pid, c),
    deleteComment: (pid, cid) => db.deleteHubComment(pid, cid), likeComment: (pid, cid, on) => db.likeHubComment(pid, cid, uid, on),
    reactComment: (pid, cid, emo) => db.reactHubComment(pid, cid, uid, emo),
    goonFrom: (src) => goonFromPost(src), hornyFrom: (src) => hornyFromPost(src),
    notify: (to, body) => sendDmPush({ to, title: `🔞 ${S.me?.displayName || '@' + (S.me?.username || '')}`, body, tag: `hub-${uid}` }),
  });
  setTimeout(() => openPending(), 500);
  if (!EMU) initGiphy();
  setTimeout(() => openPendingBuddy(), 300);
  beat(true);
  refreshPush();
  unsubs.push(
    db.watchPrivate(uid, (d) => { S.priv = d || {}; if (!nsfwOn()) closeHub(); render(); }),
    db.watchMyGoons(uid, (g) => { S.goons = g; render(); maybeShowReview(); }),
    db.watchFriendships(uid, (f) => { S.friendships = f; syncProfiles(); render(); }),
    db.watchGoals(uid, (g) => { S.goals = g; syncProfiles(); checkCelebrations(); render(); }),
    db.watchFeedback(uid, fbIsOwner(), (f) => { S.feedback = f; render(); }),
    db.watchHorny(uid, (h) => { S.horny = h; render(); }),
    db.watchBuddyTags(uid, (t) => { S.tags = t || {}; render(); }),
    db.watchBodyPhoto(uid, (b) => { S.body = b; render(); }),
  );
}

/** Profile aller Buddys, Anfragenden und Ziel-Teilnehmer beobachten */
function syncProfiles() {
  const me = S.user.uid;
  const set = new Set();
  S.friendships.forEach((f) => f.users.forEach((u) => set.add(u)));
  S.goals.forEach((g) => g.members.forEach((u) => set.add(u)));
  set.delete(me);
  const uids = [...set].sort();
  const key = uids.join(',');
  if (key === watchedUids) return;
  watchedUids = key;
  unwatchProfiles(); unwatchPresence();
  unwatchProfiles = db.watchUsers(uids, (p) => { S.profiles = p; syncMembers(); render(); });
  unwatchPresence = db.watchPresence(uids, (p) => { S.presence = p; render(); });
}

function checkCelebrations() {
  for (const g of S.goals) {
    if (S.celebrated.has(g.id)) continue;
    const st = goalStatus(g);
    if (st.state === 'done') {
      S.celebrated.add(g.id);
      if (g.createdAt < Date.now() - 1000 * 60 * 60 * 24 * 60) continue;
      if (g.type === 'pause' && g.private) {
        if (st.value) toast(`🌿 „${g.title}“ ist vorbei – deine längste Pause: ${plural(st.value, 'Tag', 'Tage')}`);
      } else if (g.type === 'pause') {
        if (st.winners.includes(S.user.uid)) { confetti(); toast(`🏆 Du hast „${g.title}“ gewonnen – ${plural(st.value, 'Tag', 'Tage')} Pause!`); }
        else if (st.winners.length) toast(`🌿 „${g.title}“ ist vorbei – längste Pause: ${st.winners.map((u) => nameOf(u)).join(' & ')} (${plural(st.value, 'Tag', 'Tage')})`);
      } else { confetti(); toast(`Ziel geschafft: ${g.title} 🎉`); }
    }
  }
  LS.set('celebrated', [...S.celebrated]);
}

// ─── Bildschirme ohne Anmeldung ──────────────────────────────────────────────

const LOGO = (title) => `<div class="logo"><img src="icons/logo.png?v=4" alt="" width="96" height="96"><h1>${title}</h1>`;

function renderSetup() {
  showDock(false);
  $app.innerHTML = `<div class="auth">
    ${LOGO('<span class="brand-text">CleverGoon</span>')}</div>
    <div class="card stack">
      <h3>Fast fertig 🛠️</h3>
      <p class="muted">Es fehlt noch die Firebase-Konfiguration. Trag sie in <code>js/config.js</code> ein. Die Schritte stehen in der README unter „Firebase einrichten“.</p>
    </div>
  </div>`;
}

function renderAuth(error = '') {
  showDock(false);
  const reg = S.authMode === 'register';
  $app.innerHTML = `<div class="auth">
    ${LOGO('<span class="brand-text">CleverGoon</span>')}
      <p class="muted">Ein Knopf. Deine Streak. Deine Goon Buddys.</p></div>
    <form class="card stack" id="authForm" novalidate>
      ${seg([['login', 'Anmelden'], ['register', 'Registrieren']], S.authMode, 'mode')}
      <label class="field"><span>E-Mail</span><input class="input" name="email" type="email" autocomplete="email" required></label>
      <label class="field"><span>Passwort</span><input class="input" name="pw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" minlength="6" required></label>
      <div class="err" id="authErr">${esc(error)}</div>
      <button class="btn block" type="submit">${reg ? 'Konto erstellen' : 'Anmelden'}</button>
      ${reg ? '' : '<button class="btn link" type="button" id="forgot">Passwort vergessen?</button>'}
      <div class="divider">oder</div>
      <button class="btn block google" type="button" id="google">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.6 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.8-6.1C1 16.5 0 20.1 0 24s1 7.5 2.6 10.8l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
        Mit Google ${reg ? 'registrieren' : 'anmelden'}</button>
    </form>
  </div>`;
  const form = $('#authForm', $app);
  const err = $('#authErr', $app);
  bindSeg(form, 'mode', (v) => {
    S.authMode = v;
    const email = form.email.value;
    renderAuth();
    $('#authForm').email.value = email;
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true; err.textContent = '';
    try {
      if (reg) await db.signUp(form.email.value, form.pw.value);
      else await db.signIn(form.email.value, form.pw.value);
    } catch (ex) { err.textContent = db.authError(ex); btn.disabled = false; }
  };
  // Google-Fenster sofort beim Antippen öffnen (kein await davor, sonst blockiert Safari das Fenster)
  $('#google', form).onclick = () => {
    err.textContent = '';
    db.signInGoogle().catch((ex) => { console.warn('Google-Anmeldung', ex); err.textContent = db.authError(ex); });
  };
  $('#forgot', form)?.addEventListener('click', async () => {
    if (!form.email.value) { err.textContent = 'Gib oben deine E-Mail ein, dann schicken wir dir einen Link.'; return; }
    try { await db.resetPassword(form.email.value); toast('Link zum Zurücksetzen ist unterwegs 📬'); } catch (ex) { err.textContent = db.authError(ex); }
  });
}

function renderUsername(error = '') {
  showDock(false);
  $app.innerHTML = `<div class="auth">
    ${LOGO('Willkommen! 👋')}
      <p class="muted">Wie sollen dich deine Goon Buddys finden?</p></div>
    <form class="card stack" id="nameForm" novalidate>
      <label class="field"><span>Benutzername</span><input class="input" name="name" autocomplete="username" maxlength="20" placeholder="z. B. goonmaster3000" autocapitalize="none" spellcheck="false" required></label>
      <p class="muted small">3–20 Zeichen: Buchstaben, Zahlen, Unterstrich und Punkt.</p>
      <div class="err" id="nameErr">${esc(error)}</div>
      <button class="btn block" type="submit">Los geht's</button>
      <button class="btn link" type="button" id="out">Mit anderem Konto anmelden</button>
    </form>
  </div>`;
  const form = $('#nameForm', $app);
  form.name.focus();
  $('#out', form).onclick = () => db.signOut();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const err = $('#nameErr', form);
    if (!validUsername(name)) { err.textContent = '3–20 Zeichen: Buchstaben, Zahlen, _ und Punkt.'; return; }
    form.querySelector('[type=submit]').disabled = true;
    try { await db.createProfile(S.user.uid, name); } catch (ex) { renderUsername(ex.message); }
  };
}

// ─── Hauptansicht ─────────────────────────────────────────────────────────────

const TABS = [
  { id: 'home', label: 'Goon-Sessions', icon: I.goon },
  { id: 'buddies', label: 'Buddys', icon: I.buddies },
  { id: 'goals', label: 'Ziele', icon: I.goals },
  { id: 'profile', label: 'Profil', icon: I.profile },
];

let holdUntil = 0, holdTimer = 0; // während der Knopf-Animation nicht neu zeichnen
let animNext = false;
let lastHtml = '';      // zuletzt gezeichneter Inhalt – unveränderte Seiten werden nicht neu aufgebaut
let renderQueued = false;

/** Neu zeichnen – mehrere Datenänderungen kurz hintereinander werden zu einem Bild zusammengefasst */
function render() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderNow(); });
}

/** Sofort zeichnen. Ein Fehler beim Aufbau einer Seite darf die App nie lahmlegen. */
function renderNow() {
  queueMicrotask(() => hideSplash());
  try { paint(); } catch (e) {
    console.error('Anzeige', e);
    lastHtml = '';
    try { showDock(true); syncTabbar(); } catch { /* Leiste bleibt wie sie ist */ }
  }
}

function paint() {
  if (!S.user || S.me === undefined) return;
  if (S.me === null) {
    // Benutzernamen-Formular nur einmal aufbauen, sonst verschwindet beim Tippen die Eingabe
    if (lastHtml !== '#username') { lastHtml = '#username'; renderUsername(); }
    return;
  }
  startData();
  const wait = holdUntil - Date.now();
  if (wait > 0) { clearTimeout(holdTimer); holdTimer = setTimeout(render, wait); return; }

  const views = { home: viewHome, buddies: viewBuddies, goals: viewGoals, profile: viewProfile };
  const html = views[S.tab]();
  const key = S.tab + '|' + html;
  showDock(true);
  syncTabbar();
  // Nichts geändert → Seite bleibt stehen. So geht kein Antippen verloren und Scrollen läuft weiter.
  if (key === lastHtml && $('.view', $app)) return;
  lastHtml = key;

  // Fokus und Eingabe im Suchfeld beim Neuzeichnen erhalten
  const active = document.activeElement;
  const keepSearch = active?.id === 'search' ? { start: active.selectionStart } : null;
  const y = window.scrollY;

  $app.innerHTML = `<div class="view ${S.tab} ${animNext ? 'anim' : ''}">${html}</div>`;
  animNext = false;
  bind[S.tab]?.();

  if (keepSearch) {
    const el = $('#search');
    try { el?.focus({ preventScroll: true }); el?.setSelectionRange(keepSearch.start, keepSearch.start); } catch { /* egal */ }
  }
  // Scroll-Position nur zurücksetzen, wenn der Umbau sie verschoben hat (sonst stoppt das Wischen)
  if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
  saveSnapshot();
}

let tabRender = 0;
function switchTab(id) {
  if (S.tab === id) { window.scrollTo({ top: 0, behavior: 'smooth' }); syncTabbar(); return; }
  haptic(6);
  S.tab = id;
  animNext = true;
  holdUntil = 0;
  lastHtml = '';
  // Wie im Vermietertagebuch: erst die Linse losgleiten lassen, dann (zwei Bilder später) den neuen
  // Inhalt aufbauen – nicht mehr mitten im Antippen der Leiste. Das war ein Auslöser für Hänger am iPhone.
  syncTabbar();
  cancelAnimationFrame(tabRender);
  tabRender = requestAnimationFrame(() => {
    tabRender = requestAnimationFrame(() => { tabRender = 0; window.scrollTo(0, 0); renderNow(); });
  });
}

function showDock(on) {
  $('#dock').hidden = !on;
  document.body.classList.toggle('no-dock', !on);
}

// ── Navigationsleiste mit verschiebbarer Glas-Linse (wie im Vermietertagebuch) ──
const DOCK_VERTICAL_MQ = '(min-width: 700px) and (min-height: 500px)';
let syncTabbar = () => {};

function buildTabbar() {
  const bar = $('#tabbar');
  bar.insertAdjacentHTML('beforeend', TABS.map((t) =>
    `<button class="tab" type="button" data-tab="${t.id}" aria-label="${t.label}" title="${t.label}">${t.icon}</button>`).join(''));

  // Die Linse: äußeres Element verschiebt, inneres Glas skaliert – so stören sich Ziehen und Federn nicht
  const lens = $('#lens');
  const tabs = () => $$('.tab', bar);
  const activeIdx = () => Math.max(0, TABS.findIndex((t) => t.id === S.tab));
  // Senkrecht (iPad/Tablet/PC: Leiste rechts) oder waagerecht (Handy: Leiste unten)
  const VERT = matchMedia(DOCK_VERTICAL_MQ);
  const vert = () => VERT.matches && !document.documentElement.classList.contains('phone-ua');
  const along = (e) => (vert() ? e.clientY : e.clientX);
  const start = (r) => (vert() ? r.top : r.left);
  let barLen = 0; // gemerkte Größe – neu gemessen nur, wenn sich die Leiste wirklich ändert
  const len = () => barLen || (barLen = vert() ? bar.clientHeight : bar.clientWidth);
  let lensX = 0;
  const setX = (x) => { lensX = x; lens.style.transform = vert() ? `translate3d(0,${x}px,0)` : `translate3d(${x}px,0,0)`; };
  const geom = () => { const n = tabs().length; const pad = 4; return { pad, n, w: (len() - pad * 2) / n }; };
  let lensKey = '';
  const placeLens = (idx, animate = true) => {
    const { pad, w } = geom();
    lensKey = `${idx}|${barLen}|${vert()}`;
    if (vert()) { lens.style.height = `${w}px`; lens.style.width = ''; } else { lens.style.width = `${w}px`; lens.style.height = ''; }
    if (!animate) lens.classList.add('no-anim');
    setX(pad + idx * w);
    if (!animate) { void lens.offsetWidth; lens.classList.remove('no-anim'); }
  };

  let down = null, dragging = false, hoverIdx = -1, raf = 0, pendingX = null;
  const idxAt = (pos) => {
    const r = bar.getBoundingClientRect();
    const { pad, w, n } = geom();
    return Math.max(0, Math.min(n - 1, Math.floor((pos - start(r) - pad) / w)));
  };
  const setHover = (hi) => {
    if (hi === hoverIdx) return;
    hoverIdx = hi;
    tabs().forEach((t, i) => t.classList.toggle('hover', i === hi));
    if (dragging && hi >= 0) haptic(4);
  };
  bar.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    // Hängt noch ein alter Druck fest (Loslassen kam nie an), räumen wir ihn zuerst auf
    if (down) reset();
    down = { x: along(e), idx: idxAt(along(e)), id: e.pointerId, offset: 0 };
    dragging = false;
    bar.classList.add('pressed');
    try { bar.setPointerCapture(e.pointerId); } catch { /* egal */ }
  });
  bar.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const r = bar.getBoundingClientRect();
    const { pad, w } = geom();
    if (!dragging) {
      if (Math.abs(along(e) - down.x) < 8) return;
      dragging = true;
      // Linse dort „anfassen“, wo der Finger sie gerade hält – kein Springen
      down.offset = (down.x - start(r)) - lensX;
      if (down.offset < 0 || down.offset > w) down.offset = w / 2;
      bar.classList.add('dragging');
      haptic(5);
    }
    pendingX = Math.max(pad, Math.min(len() - pad - w, along(e) - start(r) - down.offset));
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (pendingX != null && dragging) setX(pendingX); });
    setHover(idxAt(start(r) + pendingX + w / 2));
  });
  const finish = (e, cancel) => {
    if (!down || (e && e.pointerId !== down.id)) return;
    const { w } = geom();
    const r = bar.getBoundingClientRect();
    const x = pendingX != null ? pendingX : lensX;
    const idx = cancel ? activeIdx() : dragging ? idxAt(start(r) + x + w / 2) : down.idx;
    cancelAnimationFrame(raf); raf = 0; pendingX = null;
    if (dragging) setX(x);
    const id = down.id;
    down = null; dragging = false;
    setHover(-1);
    bar.classList.remove('dragging', 'pressed');
    try { if (bar.hasPointerCapture?.(id)) bar.releasePointerCapture(id); } catch { /* egal */ }
    if (TABS[idx].id === S.tab) placeLens(idx); else switchTab(TABS[idx].id);
  };
  /** Leiste in den Ruhezustand zurück, ohne den Reiter zu wechseln */
  function reset() {
    if (!down) return;
    const id = down.id;
    cancelAnimationFrame(raf); raf = 0; pendingX = null;
    down = null; dragging = false;
    setHover(-1);
    bar.classList.remove('dragging', 'pressed');
    try { if (bar.hasPointerCapture?.(id)) bar.releasePointerCapture(id); } catch { /* egal */ }
    placeLens(activeIdx());
  }
  bar.addEventListener('pointerup', (e) => finish(e, false));
  bar.addEventListener('pointercancel', (e) => finish(e, true));
  bar.addEventListener('lostpointercapture', (e) => { if (down) finish(e, !dragging); });
  // Sicherheitsnetz: Loslassen irgendwo auf dem Bildschirm zählt auch (falls die Leiste es verpasst)
  addEventListener('pointerup', (e) => { if (down && e.pointerId === down.id) finish(e, false); }, true);
  addEventListener('pointercancel', (e) => { if (down && e.pointerId === down.id) finish(e, true); }, true);
  // App in den Hintergrund, Anruf, Kontrollzentrum … → Druck auf der Leiste verwerfen
  addEventListener('blur', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
  bar.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { const t = e.target.closest('.tab'); if (t) { e.preventDefault(); switchTab(t.dataset.tab); } }
  });

  // Lichtbrechung nur dort, wo der Browser SVG-Filter als backdrop-filter kann (Chromium)
  if (window.chrome && CSS.supports('backdrop-filter', 'url(#lg-refract)')) document.documentElement.classList.add('refract');

  let placed = false;
  // Leiste ändert ihre Größe (Drehen, Fenster, Wechsel unten/rechts) → neu messen und Linse setzen
  const resized = () => { barLen = 0; lensKey = ''; if (!dragging && !$('#dock').hidden) placeLens(activeIdx(), false); };
  try { new ResizeObserver(resized).observe(bar); } catch { addEventListener('resize', resized); }
  VERT.addEventListener?.('change', resized);
  syncTabbar = () => {
    const ai = activeIdx();
    tabs().forEach((t, i) => { t.classList.toggle('active', i === ai); t.setAttribute('aria-current', i === ai ? 'page' : 'false'); });
    if (!dragging && (!placed || lensKey !== `${ai}|${len()}|${vert()}`)) placeLens(ai, placed);
    placed = true;
    // offene Buddy-Anfragen als roter Punkt
    const incoming = S.friendships.filter((f) => f.status === 'pending' && f.requestedBy !== S.user.uid).length + unreadCount();
    const tb = tabs()[1];
    let b = $('.badge-dot', tb);
    if (incoming) { if (!b) { b = document.createElement('i'); b.className = 'badge-dot'; tb.appendChild(b); } b.textContent = incoming; } else b?.remove();
  };
}
buildTabbar();

const bind = {};

// ── Symbol im Knopf: dasselbe 💦-Liniensymbol wie in der Navigationsleiste, nur groß ──
const GOON_ICON = `<svg viewBox="-0.4 -1.7 26 26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path transform="translate(8 15) rotate(34)" d="M0 -7C2.9 -4 4.6 -1.4 4.6 1.1A4.6 4.6 0 0 1 -4.6 1.1C-4.6 -1.4 -2.9 -4 0 -7Z"/><path transform="translate(18.6 5.4) rotate(-140)" d="M0 -4.6C1.8 -2.5 2.9 -1 2.9 .6A2.9 2.9 0 0 1 -2.9 .6C-2.9 -1 -1.8 -2.5 0 -4.6Z"/><path transform="translate(19.4 17.6) rotate(-52)" d="M0 -4.2C1.7 -2.3 2.6 -.9 2.6 .6A2.6 2.6 0 0 1 -2.6 .6C-2.6 -.9 -1.7 -2.3 0 -4.2Z"/></svg>`;

// ── Start: der Knopf ──
function viewHome() {
  const today = dayKey();
  const st = S.me.stats || {};
  const streak = liveStreak(st, today);
  const ice = streakIce(st, today);
  const doneToday = st.lastDay === today;
  const todayCount = S.goons.filter((g) => g.day === today).length;
  const days = new Set(S.goons.map((g) => g.day));
  const buddies = acceptedBuddies();

  let hint;
  if (doneToday) hint = `<div class="hint ok">Heute bist du dabei ✓</div>`;
  else if (streakAtRisk(st, today)) hint = `<div class="hint warn">Leg heute eine Goon-Session an, sonst geht deine Streak um Mitternacht auf Eis 🧊</div>`;
  else if (ice) hint = `<div class="hint ice">🧊 Deine Streak ist seit ${plural(ice, 'Tag', 'Tagen')} auf Eis. Mit deiner nächsten Goon-Session läuft sie bei ${streak + 1} weiter.</div>`;
  else hint = `<div class="hint muted">Leg eine Goon-Session an und starte deine Streak.</div>`;

  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((d) => `
    <div class="d ${d === today ? 'today' : ''}"><div class="c ${days.has(d) ? 'on' : ''}">${days.has(d) ? '🔥' : ''}</div>${d === today ? 'Heute' : weekday(d)}</div>`).join('');

  const activeGoals = S.goals.filter((g) => !g.private && goalStatus(g, today).state === 'active');
  return `
    ${header(fmtLong(today), `${greeting()}, ${esc(S.me.displayName || S.me.username)} 👋`, `<button class="me-btn" type="button" data-go="profile" aria-label="Profil">${avatar(S.me)}</button>`)}
    <div class="home-grid"><div class="home-col">
    <section class="goon-wrap">
      <div class="goon-stage" id="goonStage">
        <span class="goon-wave"></span><span class="goon-wave w2"></span>
        <button class="goon" id="goonBtn" type="button" aria-label="Neue Goon-Session" ${S.busy ? 'disabled' : ''}><span class="g-core"><span class="g-icon">${GOON_ICON}</span></span></button>
      </div>
      <div class="today-count">Heute: <b>${todayCount}×</b> · Insgesamt: <b>${st.total || 0}×</b></div>
      ${hornyButton(today)}
    </section>
    <section class="card streak">
      <div class="flame ${streak ? '' : 'off'} ${ice ? 'iced' : ''}">${ice ? '🧊' : '🔥'}</div>
      <div class="grow"><div class="row" style="gap:8px;align-items:baseline"><span class="num">${streak}</span><span class="lbl">${streak === 1 ? 'Tag' : 'Tage'} Streak${ice ? ' · auf Eis' : ''}</span></div>
        <div class="lbl">Rekord: ${plural(st.best || 0, 'Tag', 'Tage')}</div>${hint}</div>
    </section>
    ${pauseCard(st, today)}
    <section class="card"><div class="week">${week}</div></section>
    </div><div class="home-col">
    ${newsCard()}
    ${nsfwOn() ? hubTile() : ''}
    ${homeBuddies(buddies, today)}
    ${homeGoals(activeGoals, today)}
    ${homeSessions()}
    ${fbTile()}
    </div></div>
  `;
}

/** 🔥 7 oder 🧊 7 (Streak auf Eis) */
const streakBadge = (stats, s, today = dayKey()) => (streakIce(stats, today)
  ? `<span class="badge icebadge" title="Streak auf Eis">🧊 ${s}</span>` : `<span class="badge flame">🔥 ${s}</span>`);

// ── Startseite: Kacheln ──
/** Kachel „GoonHub“ (ab 18) */
const hubTile = () => `<section class="card hub-tile" id="hubTile" role="button" tabindex="0" aria-label="GoonHub öffnen">
    <span class="hub-tile-ico">🔞</span><div class="grow"><div class="name">GoonHub</div><div class="sub">Nacktfotos und Goon-Videos deiner Buddys</div></div><span class="chev">›</span></section>`;
const sectionTitle = (title, go, label = 'Alle') => `<h2 class="section-title">${title}${go ? `<button class="link" type="button" data-go="${go}">${label}</button>` : ''}</h2>`;

/** „Neues“ wie im Vermietertagebuch: neueste Meldung oben, ältere per Scrollen in der Kachel */
function newsCard() {
  if (!NEWS.length) return '';
  const entry = (n, i) => `<div class="news-entry">
      <div class="news-meta"><span class="news-badge ${i ? 'old' : ''} ${/wichtig/i.test(n.label || '') ? 'important' : ''}">${esc(n.label || '✨ Neue Funktionen')}</span><span class="small muted">${esc(fmtLongDate(n.date))}</span></div>
      <div class="news-list">${n.items.map((it) => `<div class="news-item"><span class="news-ico">${it.icon}</span>
        <div class="main"><div class="title">${esc(it.title)}</div><div class="small muted">${esc(it.text)}</div>
        ${it.go ? `<button class="link news-btn" type="button" data-go="${esc(it.go)}">${esc(it.btn || 'Ansehen')} ›</button>` : ''}${it.fb ? `<button class="link news-btn" type="button" data-fbnew="${esc(it.fb)}">${esc(it.btn || 'Los')} ›</button>` : ''}${it.hub && nsfwOn() ? `<button class="link news-btn" type="button" data-hub>${esc(it.btn || 'Öffnen')} ›</button>` : ''}</div></div>`).join('')}</div>
    </div>`;
  return `<section class="card news-card">
    <div class="news-head"><h2>Neues</h2>${NEWS.length > 1 ? `<span class="small muted">${NEWS.length} Updates · scrollen für ältere</span>` : ''}</div>
    <div class="news-scroll ${NEWS.length > 1 ? 'more' : ''}" tabindex="0" aria-label="Neuigkeiten">${NEWS.map(entry).join('')}</div>
  </section>`;
}
const fmtLongDate = (key) => { const [y, m, d] = key.split('-').map(Number); return dfmt(new Date(y, m - 1, d), { day: 'numeric', month: 'long' }); };
// Scroll-Position der Neuigkeiten über ein Neuzeichnen hinweg behalten; Schatten unten weg, wenn man unten ist
let newsScrollTop = 0;
document.addEventListener('scroll', (e) => {
  const el = e.target;
  if (el?.classList?.contains('news-scroll')) { newsScrollTop = el.scrollTop; el.classList.toggle('more', el.scrollTop + el.clientHeight < el.scrollHeight - 4); }
}, true);

/** Kachel „Buddys“: wer war heute schon dabei, Streak, online */
function homeBuddies(buddies, today) {
  if (!buddies.length) {
    return `${sectionTitle('Buddys')}
      <section class="card empty"><span class="big">🤝</span>Noch allein unterwegs? Such deine Freunde über ihren Benutzernamen.
        <br><button class="btn sm" type="button" data-go="buddies" style="margin-top:12px">Buddys finden</button></section>`;
  }
  const list = buddies.map((u) => ({ u, p: profile(u), hidden: !statsOpen(profile(u)), s: statsOpen(profile(u)) ? liveStreak(profile(u).stats, today) : -1 }))
    .sort((a, b) => (b.p.stats?.lastDay === today) - (a.p.stats?.lastDay === today) || b.s - a.s);
  const done = list.filter((x) => !x.hidden && x.p.stats?.lastDay === today).length;
  return `${sectionTitle(`Buddys <span class="st-when">${done} von ${list.length} heute dabei</span>`, 'buddies')}
    <section class="card list">${list.slice(0, 5).map(({ u, p, s, hidden }) => `<div class="item tap" data-buddy="${u}">${avatar(p)}
      <div class="grow"><div class="name">${esc(dn(p))}${tagMini(u)}</div><div class="sub">${hidden ? (presenceOf(u)?.online ? '<span class="presence on">Online</span> · ' : '') + 'Statistiken privat' : p.stats?.lastDay === today ? '✓ heute dabei' : presenceOf(u)?.online ? '<span class="presence on">Online</span>' : 'zuletzt ' + ago(p.stats?.lastGoonAt)}</div></div>
      ${hidden ? '<span class="badge">🔒</span>' : streakBadge(p.stats, s, today)}</div>`).join('')}
      ${list.length > 5 ? `<button class="btn link block" type="button" data-go="buddies">Alle ${list.length} Buddys ›</button>` : ''}</section>`;
}

/** Kachel „Buddy-Ziele“: aktive gemeinsame Ziele mit Fortschritt */
function homeGoals(active, today) {
  if (!active.length) {
    return `${sectionTitle('Buddy-Ziele', 'goals')}
      <section class="card empty"><span class="big">🎯</span>Kein aktives Ziel. Nehmt euch gemeinsam etwas vor!
        <br><button class="btn sm" type="button" data-newgoal style="margin-top:12px">Ziel anlegen</button></section>`;
  }
  return `${sectionTitle('Buddy-Ziele', 'goals')}
    <section class="card list">${active.slice(0, 3).map((g) => {
      const st = goalStatus(g, today);
      const left = daysBetween(today, g.endDay);
      const val = g.type === 'count' ? `${st.value} / ${st.target}`
        : g.type === 'pause' ? `Längste Pause: ${plural(st.value, 'Tag', 'Tage')}${st.value ? ` (${st.ranking.filter((r) => r.best === st.value).map((r) => esc(nameOf(r.uid))).join(', ')})` : ''}`
          : `${st.value} / ${plural(st.target, 'Tag', 'Tage')}`;
      return `<div class="item tap goal-mini" data-go="goals"><div class="grow">
        <div class="row between"><div class="name">${GOAL_ICON[g.type] || '🎯'} ${esc(g.title)}</div><span class="small muted">${left === 0 ? 'letzter Tag' : `noch ${plural(left + 1, 'Tag', 'Tage')}`}</span></div>
        <div class="bar"><i style="width:${st.pct * 100}%"></i></div>
        <div class="row between small"><span class="muted">${val}</span><span class="avatars">${g.members.slice(0, 5).map((u) => avatar(profile(u), 'sm')).join('')}</span></div>
      </div></div>`;
    }).join('')}
    ${active.length > 3 ? `<button class="btn link block" type="button" data-go="goals">Alle ${active.length} Ziele ›</button>` : ''}</section>`;
}

/** Pause-Streak: Tage seit der letzten Goon-Session, mit Rekord (längste Pause) */
function myBestPause(st, today) {
  return Math.max(st.bestPause || 0, longestPause(S.goons.map((g) => g.day), today), livePause(st, today));
}
function pauseCard(st, today) {
  const pause = livePause(st, today);
  const best = myBestPause(st, today);
  const hint = !st.lastDay ? '<div class="hint">Noch keine Goon-Session eingetragen.</div>'
    : pause === 0 ? '<div class="hint">Heute hattest du eine Goon-Session – ab morgen zählt deine Pause.</div>'
      : pause >= best && pause > 1 ? '<div class="hint ok">🎉 Neuer Pause-Rekord – stark!</div>'
        : '<div class="hint ok">Seit deiner letzten Goon-Session – weiter so! 💪</div>';
  return `<section class="card streak pause">
      <div class="flame ${pause ? '' : 'off'}">🌿</div>
      <div class="grow"><div class="row" style="gap:8px;align-items:baseline"><span class="num">${pause}</span><span class="lbl">${pause === 1 ? 'Tag' : 'Tage'} Pause</span></div>
        <div class="lbl">Rekord: ${plural(best, 'Tag', 'Tage')}</div>${hint}</div>
    </section>`;
}

/** Kachel „Deine Goon-Sessions“: die letzten Sessions mit ihren Details */
function homeSessions() {
  const list = S.goons.slice(0, 4);
  return `${sectionTitle('Deine Goon-Sessions', list.length ? 'profile' : '', 'Alle')}
    <section class="card list">${list.map((g) => `<div class="item tap" data-sess="${g.id}"><div class="grow"><div class="name">${whenLabel(g.at)}</div>
      ${sessionChips(g.details, { withVis: true, photo: g.hasPhoto, video: g.hasVideo }) || '<div class="sub">Keine Details – tippen zum Ergänzen</div>'}</div>${srcMini(g.src)}<span class="chev">›</span></div>`).join('')
      || '<div class="empty"><span class="big">💦</span>Noch keine Goon-Sessions. Drück oben auf den Knopf!</div>'}</section>`;
}

/* ─── Weihnachts-Überraschung im Goon-Knopf (bis einschließlich 26.12.2026) ───
   Beim Drücken hüpft der Weihnachtsmann aus dem Knopf, Schneeflocken, Sterne und Geschenke fliegen heraus.
   Eigene Ebene über der Seite, damit die Animation beim Neuzeichnen nicht abbricht. */
let xeggBusy = false;
function playXmasEgg(btn) {
  if (xeggBusy || !btn) return;
  xeggBusy = true;
  const r = btn.getBoundingClientRect();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fx = document.createElement('div');
  fx.className = `xg-fx ${calm ? 'calm' : ''}`;
  fx.setAttribute('aria-hidden', 'true');
  fx.style.setProperty('--x', `${r.left + r.width / 2}px`);
  fx.style.setProperty('--y', `${r.top + r.height / 2}px`);
  const bits = ['❄️', '⭐', '🎁', '✨', '❄️', '🔔', '⭐', '🎁', '✨', '❄️', '🍪', '⭐'];
  const far = Math.max(90, r.width * 0.55);
  fx.innerHTML = `<span class="xg-hop">🎅</span>
    ${bits.map((b, i) => { const a = (i / bits.length) * Math.PI * 2 + Math.random() * 0.4, d = far * 0.6 + Math.random() * far * 0.6;
      return `<span class="xg-bit" style="--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d - 30).toFixed(0)}px;--rot:${(Math.random() * 360 - 180).toFixed(0)}deg;--d:${(Math.random() * 0.25).toFixed(2)}s">${b}</span>`; }).join('')}`;
  document.body.appendChild(fx);
  setTimeout(() => { fx.classList.add('out'); }, 1350);
  setTimeout(() => { fx.remove(); xeggBusy = false; }, 1800);
}

/* ─── Horny-Counter: horny gewesen, aber nicht gegoont ─── */
const hornyOn = (day) => S.horny.filter((h) => h.day === day).length;
/** Sehen Buddys die Horny-Momente? Standard ja – unter Privatsphäre abschaltbar */
const hornyPublic = () => S.priv?.vis?.horny !== false;
const hornyButton = (today) => {
  const n = hornyOn(today);
  return `<button type="button" class="horny-btn" id="hornyBtn" aria-label="Horny${n ? ` (heute ${n}×)` : ''}"><span>🥵</span> Horny${n ? `<b>${n}×</b>` : ''}</button>`;
};
let hornyBusy = false;
async function logHornyMoment() {
  if (hornyBusy) return;
  hornyBusy = true;
  haptic(18);
  const btn = $('#hornyBtn');
  btn?.classList.remove('pop'); void btn?.offsetWidth; btn?.classList.add('pop');
  try {
    const id = await db.logHorny(S.user.uid, hornyPublic());
    const pause = livePause(S.me.stats, dayKey());
    toast(`🥵 Horny-Moment gezählt. Stark geblieben!${pause ? ` 🌿 ${plural(pause, 'Tag', 'Tage')} Pause` : ' 💪'}`, { label: 'Rückgängig', ms: 6000, run: () => db.deleteHorny(S.user.uid, id).then(() => toast('Horny-Moment zurückgenommen')).catch(() => toast('Das hat nicht geklappt.')) });
  } catch (e) { console.error(e); toast('Das hat nicht geklappt. Versuch es gleich noch mal.'); }
  setTimeout(() => { hornyBusy = false; }, 700);
}

/* ─── Lange Listen: erst ein paar zeigen, Rest mit „Mehr anzeigen“ ─── */
const MORE_OPEN = new Set(); // aufgeklappte Listen (bleiben beim Neuzeichnen offen)
/** items = HTML je Eintrag, n = so viele sichtbar. Gibt Einträge, Klasse für den Behälter und den Knopf (direkt nach dem Behälter) */
function more(items, n, key) {
  const extra = items.length - n;
  if (extra <= 0) return { html: items.join(''), cls: '', btn: '' };
  const open = MORE_OPEN.has(key);
  return {
    html: items.map((h, i) => (i < n ? h : h.replace(/^\s*<([a-z]+)/i, '<$1 data-more-x'))).join(''),
    cls: open ? 'more-open' : 'more-closed',
    btn: `<button type="button" class="btn link more-btn" data-more="${esc(key)}" data-n="${extra}" aria-expanded="${open}">${open ? 'Weniger anzeigen' : `Mehr anzeigen (${extra})`}</button>`,
  };
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-more]');
  if (!b) return;
  const box = b.previousElementSibling;
  if (!box) return;
  const open = !box.classList.contains('more-open');
  box.classList.toggle('more-open', open); box.classList.toggle('more-closed', !open);
  if (open) MORE_OPEN.add(b.dataset.more); else MORE_OPEN.delete(b.dataset.more);
  b.textContent = open ? 'Weniger anzeigen' : `Mehr anzeigen (${b.dataset.n})`;
  b.setAttribute('aria-expanded', String(open));
  haptic(6);
  if (!open) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

/* ─── Direkt an einem Beitrag im GoonHub (Buddys oder Entdecken) ─── */
/** Goon-Session anlegen und merken, bei welchem Beitrag es passiert ist */
async function goonFromPost(src) {
  if (S.busy) return;
  S.busy = true;
  haptic(30);
  try {
    const before = liveStreak(S.me.stats);
    const wasIce = streakIce(S.me.stats) > 0;
    const { id, stats, at, day } = await db.logGoon(S.me, S.goals, src);
    const streakUp = stats.current > before;
    const msg = wasIce && streakUp ? `🧊 Deine Streak ist aufgetaut! 🔥 ${plural(stats.current, 'Tag', 'Tage')} Streak`
      : streakUp ? `Goon-Session angelegt! 🔥 ${plural(stats.current, 'Tag', 'Tage')} Streak` : 'Goon-Session angelegt! 💦';
    if (stats.current > 1 && stats.current % 7 === 0 && streakUp) confetti();
    const after = stats.total > 0 && stats.total % 5 === 0 ? () => showPauseHint(stats.total) : null;
    openSessionDetails({ id, at, day, hasPhoto: false, details: null, src: db.cleanSrc(src) }, { isNew: true, msg, after });
  } catch (e) {
    console.error(e);
    toast('Das hat nicht geklappt. Versuch es gleich noch mal.');
  } finally {
    setTimeout(() => { S.busy = false; lastHtml = ''; render(); }, 1200);
  }
}
/** Horny-Moment merken, mit dem Beitrag, bei dem es passiert ist */
async function hornyFromPost(src) {
  if (hornyBusy) return;
  hornyBusy = true;
  haptic(18);
  try {
    const id = await db.logHorny(S.user.uid, hornyPublic(), src);
    toast('🥵 Horny-Moment gemerkt, mit diesem Beitrag', { label: 'Rückgängig', ms: 6000, run: () => db.deleteHorny(S.user.uid, id).then(() => toast('Horny-Moment zurückgenommen')).catch(() => toast('Das hat nicht geklappt.')) });
  } catch (e) { console.error(e); toast('Das hat nicht geklappt. Versuch es gleich noch mal.'); }
  setTimeout(() => { hornyBusy = false; }, 700);
}
const SRC = new Map(); // Schlüssel → Beitrag (zum Aufklappen)
const srcImg = (src) => { const u = src?.k === 'disc' ? src.poster : src?.thumb; return typeof u === 'string' && /^(https:\/\/|data:image\/)/.test(u) ? u : ''; };
const srcWho = (src) => (src.k === 'disc'
  ? { where: 'Entdecken', what: src.user ? `GIF von @${src.user}` : 'GIF aus Entdecken' }
  : { where: 'Buddys', what: src.by === S.user?.uid ? 'Dein eigener Beitrag' : `Beitrag von ${dn(profile(src.by))}` });
const srcThumb = (src) => { const u = srcImg(src); return u ? `<img class="src-th" src="${esc(u)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : `<span class="src-th none">${src.k === 'disc' ? '🔥' : '👥'}</span>`; };
/** Karte mit dem Beitrag, tippen klappt ihn auf */
function srcHtml(src) {
  if (!src?.id) return '';
  const key = `${src.k}:${src.id}:${src.at || 0}`;
  SRC.set(key, src);
  const w = srcWho(src);
  return `<button type="button" class="src-card" data-srckey="${esc(key)}" aria-label="Beitrag ansehen">${srcThumb(src)}
    <span class="src-t"><b>${src.k === 'disc' ? '🔥' : '👥'} ${esc(w.where)}</b><span>${esc(w.what)}</span><span>Tippen zum Ansehen</span></span></button>`;
}
/** Kleines Vorschaubild in Listen (nur Hinweis, kein eigener Knopf) */
const srcMini = (src) => (src?.id ? `<span class="src-card mini" aria-label="bei einem Beitrag">${srcThumb(src)}</span>` : '');
function toggleSrcView(card, src) {
  const open = card.nextElementSibling?.classList.contains('src-view') ? card.nextElementSibling : null;
  if (open) { open.querySelector('video')?.pause(); open.remove(); return; }
  const box = document.createElement('div');
  box.className = 'src-view';
  card.after(box);
  const gone = (what) => { if (box.isConnected) box.innerHTML = `<p>${what} ist nicht mehr verfügbar 😕</p>`; };
  if (src.k === 'disc') {
    if (!src.sd) return gone('Dieses GIF');
    const poster = srcImg(src);
    box.innerHTML = `<video src="${esc(src.sd)}" ${poster ? `poster="${esc(poster)}"` : ''} autoplay loop muted playsinline webkit-playsinline controls disablepictureinpicture controlslist="nodownload"></video>`;
    box.querySelector('video').onerror = () => gone('Dieses GIF');
    return;
  }
  if (!src.media?.id) return gone('Dieser Beitrag');
  box.innerHTML = '<p>Wird geladen …</p>';
  loadMediaURL(db.hubStore(S.user.uid), src.media).then((url) => {
    if (!box.isConnected) return;
    box.innerHTML = src.media.kind === 'video'
      ? `<video src="${url}" autoplay loop muted playsinline webkit-playsinline controls disablepictureinpicture controlslist="nodownload"></video>`
      : `<img src="${url}" alt="">`;
  }).catch(() => gone('Dieser Beitrag'));
}
document.addEventListener('click', (e) => {
  const c = e.target.closest?.('[data-srckey]');
  if (!c) return;
  e.preventDefault(); e.stopPropagation();
  const src = SRC.get(c.dataset.srckey);
  if (src) toggleSrcView(c, src);
}, true);
/** Alle Horny-Momente, die an einem Beitrag gemerkt wurden */
function openHornyList() {
  const list = S.horny.filter((h) => h.src?.id);
  closeDialog();
  $dialog.innerHTML = `<div class="dlg">
    <div><h3>🥵 Wo du horny geworden bist</h3><p class="small muted" style="margin-top:4px">${list.length ? plural(list.length, 'Horny-Moment', 'Horny-Momente') + ' an einem Beitrag' : 'Noch keine'}</p></div>
    ${list.length ? (() => { const m = more(list.slice(0, 500).map((h) => `<div class="item"><div class="grow stack" style="gap:6px"><div class="name">${esc(whenLabel(h.at))}</div>${srcHtml(h.src)}</div>
      <button type="button" class="btn sm ghost" data-delhorny="${h.id}" aria-label="Horny-Moment löschen">🗑️</button></div>`), 10, 'horny-list'); return `<div class="card list ${m.cls}">${m.html}</div>${m.btn}`; })()
      : '<p class="muted">Tipp im GoonHub bei einem Beitrag auf 💦 und dann auf „Horny“. Hier siehst du danach, bei welchem Beitrag es war.</p>'}
    <div class="actions"><button type="button" class="btn ghost" id="hlClose">Schließen</button></div>
  </div>`;
  $$('[data-delhorny]', $dialog).forEach((el) => el.onclick = async () => {
    el.disabled = true;
    try { await db.deleteHorny(S.user.uid, el.dataset.delhorny); toast('Horny-Moment gelöscht'); el.closest('.item')?.remove(); }
    catch (e) { console.error(e); el.disabled = false; toast('Das hat nicht geklappt.'); }
  });
  $('#hlClose', $dialog).onclick = () => closeDialog();
  $dialog.onclose = null;
  openDialog();
}

function splash(stage) {
  stage.classList.remove('pop'); void stage.offsetWidth; stage.classList.add('pop');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < 12; i++) {
    const d = document.createElement('i');
    d.className = 'goon-drop';
    d.style.setProperty('--r', `${i * 30 + Math.random() * 18 - 9}deg`);
    d.style.setProperty('--d', `${11 + Math.random() * 8}px`);
    d.style.animationDuration = `${.7 + Math.random() * .3}s`;
    stage.appendChild(d);
    setTimeout(() => d.remove(), 1000);
  }
}

bind.home = () => {
  $$('[data-go]', $app).forEach((el) => el.onclick = () => switchTab(el.dataset.go));
  $$('[data-buddy]', $app).forEach((el) => el.onclick = () => openBuddyProfile(el.dataset.buddy));
  $$('[data-sess]', $app).forEach((el) => el.onclick = () => { const g = S.goons.find((x) => x.id === el.dataset.sess); if (g) openSessionDetails(g); });
  $('[data-newgoal]', $app)?.addEventListener('click', () => { switchTab('goals'); setTimeout(openGoalDialog, 120); });
  bindFeedback($app);
  $('#hornyBtn', $app)?.addEventListener('click', logHornyMoment);
  $$('#hubTile, [data-hub]', $app).forEach((el) => { el.onclick = () => (nsfwOn() ? openHub() : toast('🔞 NSFW-Inhalte sind aus. Du kannst sie im Profil wieder anschalten.')); });
  $('#hubTile', $app)?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openHub(); } });
  // Neuigkeiten: Scroll-Position nach dem Neuzeichnen wiederherstellen
  const ns = $('.news-scroll', $app);
  if (ns && newsScrollTop) { ns.scrollTop = newsScrollTop; ns.classList.toggle('more', ns.scrollTop + ns.clientHeight < ns.scrollHeight - 4); }
  const btn = $('#goonBtn');
  btn.onclick = async () => {
    if (S.busy) return;
    S.busy = true;
    btn.disabled = true;
    holdUntil = Date.now() + 1000; // Animation ausspielen lassen, erst danach neu zeichnen
    splash($('#goonStage'));
    const xmasFx = dayKey() < XMAS_UNTIL;
    if (xmasFx) playXmasEgg(btn); // Winterzeit: der Weihnachtsmann hüpft aus dem Knopf
    haptic(30);
    try {
      const before = liveStreak(S.me.stats);
      const wasIce = streakIce(S.me.stats) > 0;
      const { id, stats, at, day } = await db.logGoon(S.me, S.goals);
      const streakUp = stats.current > before;
      const msg = wasIce && streakUp ? `🧊 Deine Streak ist aufgetaut! 🔥 ${plural(stats.current, 'Tag', 'Tage')} Streak`
        : streakUp ? `Goon-Session angelegt! 🔥 ${plural(stats.current, 'Tag', 'Tage')} Streak` : 'Goon-Session angelegt! 💦';
      if (stats.current > 1 && stats.current % 7 === 0 && streakUp) confetti();
      // Nach der Knopf-Animation: Fenster für die Details öffnen
      // Jede 5. Goon-Session: nach dem Details-Fenster an eine Goon-Pause erinnern
      const after = stats.total > 0 && stats.total % 5 === 0 ? () => showPauseHint(stats.total) : null;
      setTimeout(() => openSessionDetails({ id, at, day, hasPhoto: false, details: null }, { isNew: true, msg, after }), xmasFx ? 1500 : 650); // erst den Weihnachtsmann fertig hüpfen lassen
    } catch (e) {
      console.error(e);
      toast('Das hat nicht geklappt. Versuch es gleich noch mal.');
    } finally {
      // schützt vor versehentlichem Doppeltippen; danach den Knopf sicher wieder freigeben
      setTimeout(() => { S.busy = false; lastHtml = ''; render(); }, 1200);
    }
  };
};

/** Goon-Session endgültig löschen (nach Rückfrage) */
async function deleteSession(goon) {
  const when = whenLabel(goon.at);
  if (!(await confirmDialog('Goon-Session löschen?', `${when} wird endgültig gelöscht, samt Details, Foto und Video. Streak und Statistik werden neu berechnet.`, 'Löschen', true))) return;
  try {
    const rest = S.goons.filter((g) => g.id !== goon.id);
    const full = S.goons.length < 400 || (S.me.stats?.total || 0) <= S.goons.length; // kompletter Verlauf geladen?
    await db.deleteGoon(S.me, goon.id, rest, full, S.goals);
    haptic(10);
    toast('🗑️ Goon-Session gelöscht');
  } catch (e) { console.error(e); toast('Das Löschen hat nicht geklappt. Versuch es gleich noch mal.'); }
}

async function undo(id) {
  try { await db.undoGoon(S.me, id); toast('Goon-Session zurückgenommen'); } catch (e) { console.error(e); toast('Rückgängig hat nicht geklappt.'); }
}

// ── Details zu einer Goon-Session ──
const FEELINGS = ['😌 Entspannt', '😊 Zufrieden', '🤩 Euphorisch', '😴 Müde', '😐 Neutral', '😶 Leer', '😔 Schlechtes Gewissen', '😤 Nicht befriedigt'];
const TRIGGERS = ['🔥 Lust', '🥱 Langeweile', '😰 Stress', '🌙 Zum Einschlafen', '📱 Etwas gesehen', '💭 An jemanden gedacht', '⏰ Gewohnheit', '🫠 Einsamkeit'];
const AMOUNTS = { wenig: '💧 Eher wenig', viel: '💦 Eher viel' };
const SESS_VIS_DEFAULT = { feeling: false, trigger: false, orgasm: false, amount: false, photo: false, video: false };

/** Zeitpunkt kurz: „Heute, 14:32“, „Gestern, 22:10“, „28. Nov., 09:15“ */
function whenLabel(at) {
  const d = new Date(at), t = dfmt(d, { hour: '2-digit', minute: '2-digit' });
  const n = daysBetween(dayKey(at), dayKey());
  if (n === 0) return `Heute, ${t}`;
  if (n === 1) return `Gestern, ${t}`;
  return `${dfmt(d, { day: 'numeric', month: 'short' })}, ${t}`;
}
/** Angaben als kleine Chips. withVis: eigene Ansicht mit 🔒/🌍 je Angabe */
function sessionChips(d, { withVis = false, photo = false, video = false } = {}) {
  if (!d) return '';
  const vis = d.vis || {};
  const lock = (k) => (withVis ? ` <i class="sv">${vis[k] ? (Array.isArray(d.aud?.[k]) ? '👥' : '🌍') : '🔒'}</i>` : '');
  const out = [];
  if (d.feeling || d.feelingText) out.push(`<span class="sc">${esc([d.feeling, d.feelingText].filter(Boolean).join(' – '))}${lock('feeling')}</span>`);
  if (d.trigger || d.triggerText) out.push(`<span class="sc">${esc([d.trigger, d.triggerText].filter(Boolean).join(' – '))}${lock('trigger')}</span>`);
  if (d.orgasm === true || d.orgasm === false) out.push(`<span class="sc">${d.orgasm ? '💥 Orgasmus' : '🚫 Kein Orgasmus'}${lock('orgasm')}</span>`);
  if (d.amount) out.push(`<span class="sc">${AMOUNTS[d.amount] || ''}${lock('amount')}</span>`);
  if (photo) out.push(`<span class="sc">📷 Foto${lock('photo')}</span>`);
  if (video) out.push(`<span class="sc">🎬 Video${lock('video')}</span>`);
  return out.length ? `<div class="schips">${out.join('')}</div>` : '';
}

/** Hinweis alle 5 Goon-Sessions: auch mal eine Goon-Pause einlegen (lässt sich wegklicken) */
function showPauseHint(total) {
  if ($dialog.open) return; // nicht über ein anderes Fenster legen
  $dialog.innerHTML = `<form method="dialog" class="dlg pause-hint">
    <div class="pause-ico" aria-hidden="true">🧘</div>
    <h3>Zeit für eine Goon-Pause</h3>
    <p class="muted">Das war schon deine <b>${total}.</b> Goon-Session. Denk dran: Du musst auch mal eine Goon-Pause einlegen – dein Körper und dein Kopf brauchen zwischendurch Erholung. 💙</p>
    <div class="actions"><button class="btn" value="ok">Verstanden</button></div>
  </form>`;
  $dialog.onclose = null;
  haptic(12);
  openDialog();
}

/** Video-Player (spielt inline, zeigt das erste Bild als Vorschau) */
const videoTag = (url) => `<video class="sess-video" src="${esc(url)}#t=0.1" controls playsinline preload="metadata"></video>`;

/** Foto verkleinern (längste Seite 960 px, JPEG) – passt sicher in die Datenbank */
function compressPhoto(file, max = 960) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); toast('⚠️ Dieses Bild kann nicht geöffnet werden'); resolve(null); };
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      let out = c.toDataURL('image/jpeg', 0.8);
      if (out.length > 850000) out = c.toDataURL('image/jpeg', 0.6);
      URL.revokeObjectURL(url);
      resolve(out.length > 880000 ? null : out);
    };
    img.src = url;
  });
}

/**
 * Fenster „Goon-Session“: Gefühl danach, Auslöser, Orgasmus, Menge, Foto, Video – je Angabe privat oder öffentlich.
 * isNew: direkt nach dem Drücken (mit „Zurücknehmen“ und Benachrichtigung der Buddys beim Schließen).
 */
function openSessionDetails(goon, { isNew = false, msg = '', after = null } = {}) {
  let undone = false;
  const old = goon.details || {};
  const v = {
    feeling: old.feeling || '', feelingText: old.feelingText || '', trigger: old.trigger || '', triggerText: old.triggerText || '',
    orgasm: old.orgasm ?? null, amount: old.amount || '',
    vis: { ...SESS_VIS_DEFAULT, ...(isNew ? LS.get('sessVis', {}) : {}), ...(old.vis || {}) },
    // Wer sieht Foto/Video: 'all' = alle Buddys, sonst Liste ausgewählter Buddys
    aud: { photo: old.aud?.photo ?? 'all', video: old.aud?.video ?? 'all' },
  };
  const buddies = acceptedBuddies();
  for (const k of ['photo', 'video']) if (Array.isArray(v.aud[k])) v.aud[k] = v.aud[k].filter((u) => buddies.includes(u));
  const audName = (u) => esc(dn(profile(u)));
  const audRow = (k) => {
    if (!v.vis[k]) return '';
    if (!buddies.length) return '<p class="small muted aud-none">Du hast noch keine Buddys.</p>';
    const all = v.aud[k] === 'all';
    const sel = new Set(all ? [] : v.aud[k]);
    return `<div class="aud"><span class="small muted">Wer darf es sehen?</span><div class="chips">
      <button type="button" class="chip ${all ? 'on' : ''}" data-aud="${k}" data-who="all">👥 Alle Buddys</button>
      ${buddies.map((u) => `<button type="button" class="chip aud-chip ${sel.has(u) ? 'on' : ''}" data-aud="${k}" data-who="${esc(u)}">${avatar(profile(u), 'xs')}${audName(u)}</button>`).join('')}
    </div></div>`;
  };
  let photo; // undefined = unverändert, null = entfernen, Data-URL = neu
  let video; // undefined = unverändert, null = entfernen, { blob, dur, w, h } = neu
  let vidUrl = null, vidBusy = '', vidPct = 0;
  const hasVideoNow = () => (video === undefined ? !!goon.hasVideo : !!video);
  // Öffentlich nur, wenn auch jemand ausgewählt ist
  const vidPublic = () => !!v.vis.video && (v.aud.video === 'all' || v.aud.video.length > 0);
  const audKey = (a) => (a === undefined || a === 'all' ? 'all' : [...a].sort().join(','));
  // Neu zeichnen mit den Eingaben aus dem AKTUELLEN Formular (nach langer Wartezeit, z. B. beim Video)
  const refresh = () => { const cf = $('#sessForm', $dialog); if (!$dialog.open || !cf) return; v.feelingText = cf.feelingText.value; v.triggerText = cf.triggerText.value; const y = $('.dlg', $dialog)?.scrollTop || 0; draw(); const d = $('.dlg', $dialog); if (d) d.scrollTop = y; };
  const visHint = (k, what) => {
    if (!v.vis[k]) return `<p class="small vis-hint">🔒 Nur du siehst ${what}. Tipp oben auf „Privat“, um es deinen Buddys zu zeigen.</p>`;
    if (v.aud[k] === 'all') return `<p class="small vis-hint pub">🌍 Alle deine Buddys können ${what} sehen.</p>`;
    if (!v.aud[k].length) return `<p class="small vis-hint warn">Niemand ausgewählt – dann siehst nur du ${what}.</p>`;
    const names = v.aud[k].map(audName);
    return `<p class="small vis-hint pub">👥 Nur ${names.length > 1 ? names.slice(0, -1).join(', ') + ' und ' + names[names.length - 1] : names[0]} ${names.length > 1 ? 'können' : 'kann'} ${what} sehen.</p>`;
  };
  let preview = null;
  let notified = !isNew; // Buddys nur bei neuen Sessions benachrichtigen – genau einmal
  const notifyOnce = (pub) => { if (notified) return; notified = true; notifyBuddies(goon, pub || {}); };
  const visBtn = (k) => `<button type="button" class="vis ${v.vis[k] ? 'pub' : ''}" data-vis="${k}" aria-pressed="${v.vis[k]}">${v.vis[k] ? '🌍 Öffentlich' : '🔒 Privat'}</button>`;
  const chipRow = (list, cur, attr) => `<div class="chips">${list.map((x) => `<button type="button" class="chip ${cur === x ? 'on' : ''}" data-${attr}="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
  const draw = () => {
    const showPhoto = photo === undefined ? (preview || (goon.hasPhoto ? 'loading' : null)) : photo;
    const hasVid = hasVideoNow();
    $dialog.innerHTML = `<form class="dlg" id="sessForm" novalidate>
      <div><h3>${isNew ? 'Goon-Session 💦' : 'Goon-Session bearbeiten'}</h3>
        <p class="small muted" style="margin-top:4px">${esc(isNew && msg ? msg : whenLabel(goon.at))} · Alles freiwillig – du kannst auch einfach überspringen.</p></div>
      ${goon.src?.id ? `<div class="pf-field"><span class="field-label">📍 Hier ist es passiert</span>${srcHtml(goon.src)}</div>` : ''}

      <div class="pf-field"><div class="row between"><span class="field-label">Wie fühlst du dich danach?</span>${visBtn('feeling')}</div>
        ${chipRow(FEELINGS, v.feeling, 'feel')}
        <input class="input" name="feelingText" maxlength="120" placeholder="Oder selbst beschreiben …" value="${esc(v.feelingText)}"></div>

      <div class="pf-field"><div class="row between"><span class="field-label">Was hat dich dazu gebracht?</span>${visBtn('trigger')}</div>
        ${chipRow(TRIGGERS, v.trigger, 'trig')}
        <input class="input" name="triggerText" maxlength="120" placeholder="Oder selbst beschreiben …" value="${esc(v.triggerText)}"></div>

      <div class="pf-field"><div class="row between"><span class="field-label">Orgasmus</span>${visBtn('orgasm')}</div>
        <div class="chips"><button type="button" class="chip ${v.orgasm === true ? 'on' : ''}" data-org="1">💥 Ja</button><button type="button" class="chip ${v.orgasm === false ? 'on' : ''}" data-org="0">🚫 Nein</button></div></div>

      <div class="pf-field"><div class="row between"><span class="field-label">Wie viel Sperma?</span>${visBtn('amount')}</div>
        <div class="chips">${Object.entries(AMOUNTS).map(([k, l]) => `<button type="button" class="chip ${v.amount === k ? 'on' : ''}" data-amt="${k}">${l}</button>`).join('')}</div></div>

      <div class="pf-field"><div class="row between"><span class="field-label">Foto</span>${visBtn('photo')}</div>
        ${showPhoto === 'loading' ? '<p class="small muted">Foto wird geladen …</p>' : showPhoto ? `<img class="sess-photo" src="${esc(showPhoto)}" alt="Foto der Goon-Session">` : ''}
        ${showPhoto && showPhoto !== 'loading' ? audRow('photo') + visHint('photo', 'das Foto') : ''}
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <label class="btn sm ghost">📷 ${showPhoto ? 'Foto ändern' : 'Foto hinzufügen'}<input type="file" id="sessFile" accept="image/*" hidden></label>
          ${showPhoto && showPhoto !== 'loading' ? '<button type="button" class="btn sm danger" id="sessPhotoDel">Entfernen</button>' : ''}
        </div></div>

      <div class="pf-field"><div class="row between"><span class="field-label">Video</span>${visBtn('video')}</div>
        ${vidBusy ? `<div class="vid-busy"><p class="small">${esc(vidBusy)}</p><div class="bar"><i style="width:${Math.round(vidPct * 100)}%"></i></div></div>`
          : vidUrl ? videoTag(vidUrl) : hasVid ? '<button type="button" class="btn sm ghost" id="sessVidShow">▶️ Gespeichertes Video ansehen</button>' : ''}
        ${hasVid && !vidBusy ? audRow('video') + visHint('video', 'das Video') : ''}
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <label class="btn sm ghost ${vidBusy ? 'disabled' : ''}" id="sessVidPick">🎬 ${hasVid ? 'Video ändern' : 'Video hinzufügen'}<input type="file" id="sessVidFile" accept="video/*" hidden ${vidBusy ? 'disabled' : ''}></label>
          ${hasVid && !vidBusy ? '<button type="button" class="btn sm danger" id="sessVidDel">Entfernen</button>' : ''}
        </div>
        ${!hasVid && !vidBusy ? `<p class="small muted">Bis ${VIDEO_MAX_SEC} Sekunden – wird automatisch verkleinert.</p>` : ''}</div>

      <div class="err" id="sessErr"></div>
      <div class="actions"><button type="button" class="btn ghost" id="sessSkip">${isNew ? 'Überspringen' : 'Abbrechen'}</button><button class="btn" type="submit">Speichern</button></div>
      ${isNew ? '<button type="button" class="btn link" id="sessUndo">↩︎ Goon-Session zurücknehmen</button>' : '<button type="button" class="btn link danger-text sess-del" id="sessDelete">🗑️ Goon-Session löschen</button>'}
    </form>`;
    const f = $('#sessForm', $dialog);
    const keep = () => { v.feelingText = f.feelingText.value; v.triggerText = f.triggerText.value; };
    const redraw = () => { keep(); const y = $('.dlg', $dialog)?.scrollTop || 0; draw(); const d = $('.dlg', $dialog); if (d) d.scrollTop = y; };
    f.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.feel !== undefined) { v.feeling = v.feeling === t.dataset.feel ? '' : t.dataset.feel; return redraw(); }
      if (t.dataset.trig !== undefined) { v.trigger = v.trigger === t.dataset.trig ? '' : t.dataset.trig; return redraw(); }
      if (t.dataset.org !== undefined) { const val = t.dataset.org === '1'; v.orgasm = v.orgasm === val ? null : val; return redraw(); }
      if (t.dataset.amt !== undefined) { v.amount = v.amount === t.dataset.amt ? '' : t.dataset.amt; return redraw(); }
      if (t.dataset.vis !== undefined) { haptic(6); v.vis[t.dataset.vis] = !v.vis[t.dataset.vis]; return redraw(); }
      if (t.dataset.aud !== undefined) {
        haptic(6);
        const k = t.dataset.aud, who = t.dataset.who;
        if (who === 'all') v.aud[k] = 'all';
        else {
          const set = new Set(v.aud[k] === 'all' ? [] : v.aud[k]);
          set.has(who) ? set.delete(who) : set.add(who);
          v.aud[k] = [...set];
        }
        return redraw();
      }
    });
    $('#sessFile', f).onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      keep();
      const ph = await compressPhoto(file);
      if (ph) { photo = ph; }
      if ($dialog.open && $('#sessForm', $dialog)) draw();
    };
    $('#sessPhotoDel', f)?.addEventListener('click', () => { keep(); photo = null; preview = null; draw(); });
    // Video: Ton beim Verkleinern freischalten (iOS erlaubt das nur direkt nach dem Antippen)
    $('#sessVidPick', f).addEventListener('click', () => unlockVideoAudio());
    $('#sessVidFile', f).onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file || vidBusy) return;
      keep();
      vidBusy = 'Video wird vorbereitet …'; vidPct = 0; redraw();
      let last = 0;
      try {
        const res = await prepareVideo(file, (p) => {
          vidPct = p;
          const bar = $('.vid-busy .bar i', $dialog);
          if (bar) bar.style.width = Math.round(p * 100) + '%';
          if (p - last > 0.2 && $('.vid-busy p', $dialog)) { last = p; $('.vid-busy p', $dialog).textContent = `Video wird verkleinert … ${Math.round(p * 100)} %`; }
        });
        video = res;
        if (vidUrl) URL.revokeObjectURL(vidUrl);
        vidUrl = URL.createObjectURL(res.blob);
      } catch (ex) { console.warn('Video', ex); toast(videoErrorText(ex)); }
      vidBusy = '';
      refresh();
    };
    $('#sessVidDel', f)?.addEventListener('click', () => { keep(); video = null; if (vidUrl) URL.revokeObjectURL(vidUrl); vidUrl = null; redraw(); });
    $('#sessVidShow', f)?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Video wird geladen …';
      try {
        const blob = await db.loadSessionVideo(goon.id);
        if (!blob) { b.textContent = 'Video nicht verfügbar'; return; }
        vidUrl = URL.createObjectURL(blob);
        refresh();
      } catch { b.textContent = 'Video nicht verfügbar'; }
    });
    $('#sessSkip', f).onclick = () => closeDialog();
    $('#sessUndo', f)?.addEventListener('click', () => { notified = true; undone = true; closeDialog(); undo(goon.id); });
    $('#sessDelete', f)?.addEventListener('click', () => deleteSession(goon));
    f.onsubmit = async (e) => {
      e.preventDefault(); keep();
      const btn = f.querySelector('[type=submit]'); btn.disabled = true;
      const err = $('#sessErr', f); err.textContent = '';
      if (vidBusy) { btn.disabled = false; err.textContent = 'Einen Moment – das Video wird noch vorbereitet.'; return; }
      try {
        const d = { ...v, feelingText: v.feelingText.trim(), triggerText: v.triggerText.trim() };
        // Video zuerst: hochladen, entfernen oder nur die Sichtbarkeit ändern
        if (video) {
          await db.saveSessionVideo(S.user.uid, goon.id, video, vidPublic(), (p) => { btn.textContent = `Video wird hochgeladen … ${Math.round(p * 100)} %`; }, v.aud.video);
        } else if (video === null && goon.hasVideo) {
          await db.deleteSessionVideo(goon.id);
        } else if (video === undefined && goon.hasVideo && (!!(goon.details?.vis?.video) !== vidPublic() || audKey(goon.details?.aud?.video) !== audKey(v.aud.video))) {
          await db.setVideoPublic(goon.id, vidPublic(), v.aud.video);
        }
        const pub = await db.saveSessionDetails(S.user.uid, goon, d, photo, video === undefined ? undefined : !!video);
        if (isNew) LS.set('sessVis', v.vis); // Sichtbarkeit fürs nächste Mal merken
        notifyOnce(pub);
        closeDialog();
        toast(isNew ? `${msg || 'Goon-Session angelegt! 💦'} Details gespeichert ✓` : 'Details gespeichert ✓');
      } catch (ex) {
        console.error(ex);
        err.textContent = video ? 'Das Video konnte nicht hochgeladen werden. Prüf deine Verbindung und versuch es noch mal.' : 'Die Details konnten nicht gespeichert werden. Versuch es gleich noch mal.';
        btn.disabled = false; btn.textContent = 'Speichern';
      }
    };
  };
  closeDialog();
  draw();
  // Schließen ohne Speichern (Überspringen, daneben tippen): Buddys trotzdem über die Session informieren
  $dialog.onclose = () => {
    if (!notified) {
      notifyOnce(null);
      if (isNew) toast(msg || 'Goon-Session angelegt! 💦', { label: 'Rückgängig', ms: 7000, run: () => undo(goon.id) });
    }
    if (after && !undone) setTimeout(after, 380); // erst wenn das Fenster zu ist
  };
  openDialog();
  // Vorhandenes Foto nachladen (nur beim Bearbeiten)
  if (goon.hasPhoto && photo === undefined) {
    db.loadOwnSessionPhoto(S.user.uid, goon.id).then((ph) => {
      preview = ph;
      if ($dialog.open && $('#sessForm', $dialog) && photo === undefined) { const keepY = $('.dlg', $dialog)?.scrollTop || 0; const f = $('#sessForm', $dialog); v.feelingText = f.feelingText.value; v.triggerText = f.triggerText.value; draw(); $('.dlg', $dialog).scrollTop = keepY; }
    }).catch(() => {});
  }
}

/** Buddys benachrichtigen – nur mit den öffentlich gestellten Angaben (Foto/Video selbst werden nie verschickt, nur erwähnt) */
function notifyBuddies(goon, pub) {
  const name = S.me.displayName || '@' + S.me.username;
  // Statistiken privat gestellt: Buddys erfahren nur, dass es eine Goon-Session gab – ohne Details
  if (S.me.statsHidden) pub = {};
  const parts = [];
  if (pub.feeling || pub.feelingText) parts.push([pub.feeling, pub.feelingText].filter(Boolean).join(' – '));
  if (pub.trigger || pub.triggerText) parts.push([pub.trigger, pub.triggerText].filter(Boolean).join(' – '));
  if (pub.orgasm === true) parts.push('💥 Orgasmus'); else if (pub.orgasm === false) parts.push('🚫 Kein Orgasmus');
  if (pub.amount) parts.push(AMOUNTS[pub.amount]);
  if (pub.photo) parts.push('📷 Foto');
  if (pub.video) parts.push('🎬 Video');
  const body = `hatte gerade eine Goon-Session${parts.length ? ` · ${parts.join(' · ')}` : ''}`;
  sendBuddyPush({ title: `💦 ${name}`, body, tag: `session-${goon.id}` });
}

// ── Push-Mitteilungen (wie im Vermietertagebuch: Web Push über einen kleinen Cloudflare-Dienst) ──
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushOn = () => LS.get('pushOn', false) && pushSupported() && Notification.permission === 'granted';
/** Welche Mitteilungen dieses Gerät bekommen möchte (wie im Vermietertagebuch einzeln abschaltbar) */
const pushPrefs = () => ({ buddies: true, news: true, streak: true, dm: true, review: true, ...LS.get('pushPrefs', {}) });
function b64uToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
async function currentSubscription(create) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(VAPID_PUBLIC_KEY) });
  return sub;
}
async function enablePush() {
  if (!pushSupported()) {
    toast(isIos() && !isStandalone()
      ? 'Auf dem iPhone gehen Mitteilungen nur, wenn CleverGoon auf dem Home-Bildschirm liegt (Safari → Teilen → „Zum Home-Bildschirm“).'
      : 'Dieser Browser unterstützt leider keine Mitteilungen.', { ms: 6000 });
    return false;
  }
  if (!VAPID_PUBLIC_KEY || EMU) { toast('Mitteilungen sind noch nicht eingerichtet.'); return false; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Mitteilungen wurden nicht erlaubt. Du kannst sie in den Einstellungen deines Geräts einschalten.', { ms: 6000 }); return false; }
  try {
    const sub = await currentSubscription(true);
    await db.savePushSub(S.user.uid, sub.toJSON(), pushPrefs());
    LS.set('pushOn', true);
    toast('🔔 Mitteilungen sind an – du kannst unten auswählen, welche du bekommen möchtest');
    return true;
  } catch (e) {
    console.error('Push einschalten', e);
    toast(e?.code === 'permission-denied' ? 'Bitte zuerst die neuen Sicherheitsregeln in Firebase veröffentlichen.' : 'Mitteilungen konnten nicht eingeschaltet werden.');
    return false;
  }
}
async function disablePush({ quiet = false } = {}) {
  LS.set('pushOn', false);
  try {
    if (pushSupported() && !EMU) {
      const sub = await currentSubscription(false);
      if (sub) { await db.removePushSub(S.user.uid, sub.endpoint); await sub.unsubscribe().catch(() => {}); }
    }
  } catch (e) { console.warn('Push ausschalten', e); }
  if (!quiet) toast('🔕 Mitteilungen ausgeschaltet');
}
/** Beim Start: Abo auffrischen (Browser erneuern es manchmal) */
async function refreshPush() {
  if (EMU || !pushOn() || !VAPID_PUBLIC_KEY) return;
  try { const sub = await currentSubscription(true); await db.savePushSub(S.user.uid, sub.toJSON(), pushPrefs()); } catch (e) { console.warn('Push auffrischen', e); }
}
/** Buddys benachrichtigen lassen (der Push-Dienst prüft die Anmeldung und schickt an alle bestätigten Buddys) */
/* ═══ Wünsche & Anregungen (wie im Vermietertagebuch: Bugs melden, Funktionen wünschen) ═══
   Neue Meldungen kommen bei der zuständigen Person (FEEDBACK_OWNER) als Mitteilung an;
   wer etwas gemeldet hat, erfährt, wenn sich der Status ändert. Jede:r sieht nur die eigenen Meldungen. */
const FB_KIND = { bug: ['🐞', 'Bug'], wish: ['💡', 'Wunsch'] };
const FB_STATUS = { open: ['Offen', ''], doing: ['In Arbeit', 'blue'], done: ['Erledigt', 'green'] };
const fbIsOwner = () => !!FEEDBACK_OWNER && String(S.me?.username || '').toLowerCase() === FEEDBACK_OWNER;
const fbSorted = () => [...S.feedback].sort((a, b) => (a.status === 'done') - (b.status === 'done') || (b.createdAt || 0) - (a.createdAt || 0));
function fbRow(f, compact = false) {
  const [ico, label] = FB_KIND[f.kind] || FB_KIND.wish;
  const [stTxt, stCls] = FB_STATUS[f.status] || FB_STATUS.open;
  return `<div class="item tap fb-item ${f.status === 'done' ? 'done' : ''}" data-fb="${esc(f.id)}">
    <span class="fb-ico" title="${label}">${ico}</span>
    <div class="grow"><div class="name">${esc(f.title)}</div>
      <div class="sub fb-sub"><span class="pill ${stCls}">${stTxt}</span><span>${fbIsOwner() && f.author !== S.user.uid ? `${esc(f.authorName || '')} · ` : ''}${ago(f.createdAt)}</span></div>
      ${!compact && f.text ? `<div class="fb-text">${esc(f.text)}</div>` : ''}</div><span class="chev">›</span></div>`;
}
function fbTile() {
  const open = S.feedback.filter((f) => f.status !== 'done');
  const top = fbSorted().filter((f) => f.status !== 'done').slice(0, 3);
  const owner = fbIsOwner();
  return `<h2 class="section-title">Wünsche & Anregungen${S.feedback.length ? `<button class="link" type="button" data-fblist>${owner ? 'Alle' : 'Meine'} (${S.feedback.length})</button>` : ''}</h2>
    <section class="card fb-card">
      <p class="small muted fb-intro">${owner
        ? 'Hier landen alle Bugs & Wünsche – neue kommen bei dir auch als Mitteilung an.'
        : 'Etwas funktioniert nicht oder dir fehlt eine Funktion? Sag Bescheid. 🔒 Deine Meldungen siehst nur du – und der Entwickler zum Bearbeiten.'}</p>
      <div class="fb-actions">
        <button class="btn sm" type="button" data-fbnew="bug">🐞 Bug melden</button>
        <button class="btn sm" type="button" data-fbnew="wish">💡 Wunsch äußern</button>
      </div>
      ${top.length ? `<div class="list fb-list">${top.map((f) => fbRow(f, true)).join('')}</div>` : ''}
      ${open.length > 3 ? `<button class="link fb-more" type="button" data-fblist>+ ${open.length - 3} weitere offene</button>` : ''}
    </section>`;
}
function bindFeedback(root) {
  $$('[data-fbnew]', root).forEach((b) => b.onclick = () => openFeedbackDialog(b.dataset.fbnew));
  $$('[data-fb]', root).forEach((b) => b.onclick = () => openFeedbackDialog(null, b.dataset.fb));
  $$('[data-fblist]', root).forEach((b) => b.onclick = () => openFeedbackList());
}
/** Mitteilung über den Push-Dienst anstoßen – den Text baut der Dienst aus der Meldung selbst */
async function sendFeedbackPush(id) {
  if (!PUSH_WORKER_URL || !S.live || EMU) return;
  try {
    const token = await db.idToken();
    if (!token) return;
    await fetch(PUSH_WORKER_URL + '/feedback', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ id }) });
  } catch (e) { console.warn('Push senden', e); }
}
function openFeedbackDialog(kind = 'wish', id = null) {
  const f = id ? S.feedback.find((x) => x.id === id) : null;
  if (id && !f) return;
  const owner = fbIsOwner();
  const mine = !f || f.author === S.user.uid;
  const st = { kind: f?.kind || kind || 'wish', title: f?.title || '', text: f?.text || '', status: f?.status || 'open' };
  const draw = () => {
    const bug = st.kind === 'bug';
    const editable = mine || owner;
    $dialog.innerHTML = `<form class="dlg" id="fbForm" novalidate>
      <h3>${f ? (editable ? 'Eintrag bearbeiten' : 'Deine Meldung') : 'Wünsche & Anregungen'}</h3>
      ${f && owner && !mine ? `<p class="small muted" style="margin:-4px 2px 0">Von ${esc(f.authorName || '')} · ${ago(f.createdAt)}</p>` : ''}
      ${seg([['bug', '🐞 Bug melden'], ['wish', '💡 Wunsch']], st.kind, 'fbkind')}
      <label class="field"><span>${bug ? 'Was funktioniert nicht?' : 'Was wünschst du dir?'}</span>
        <input class="input" name="title" maxlength="120" value="${esc(st.title)}" placeholder="${bug ? 'z. B. Knopf reagiert nicht' : 'z. B. Statistik pro Monat'}"></label>
      <label class="field"><span>Details (optional)</span>
        <textarea class="input fb-area" name="text" maxlength="2000" rows="4" placeholder="${bug ? 'Wo ist es passiert? Was hast du gemacht? Welches Gerät?' : 'Wie stellst du dir das vor?'}">${esc(st.text)}</textarea></label>
      ${f && owner ? `<div class="stack" style="gap:8px"><span class="field-label">Status</span>${seg(Object.entries(FB_STATUS).map(([v, [l]]) => [v, l]), st.status, 'fbstatus')}</div>` : ''}
      ${f && !owner ? `<p class="small" style="margin:0 4px">Status: <span class="pill ${(FB_STATUS[f.status] || FB_STATUS.open)[1]}">${(FB_STATUS[f.status] || FB_STATUS.open)[0]}</span></p>` : ''}
      <div class="err" id="fbErr"></div>
      <div class="actions">${f ? '<button type="button" class="btn ghost danger-text" id="fbDel">Löschen</button>' : '<button type="button" class="btn ghost" id="fbCancel">Abbrechen</button>'}
        <button class="btn" type="submit">${f ? 'Speichern' : 'Absenden'}</button></div>
    </form>`;
    const form = $('#fbForm', $dialog);
    const keep = () => { st.title = form.title.value; st.text = form.text.value; };
    bindSeg(form, 'fbkind', (v) => { keep(); st.kind = v; draw(); });
    bindSeg(form, 'fbstatus', (v) => { st.status = v; });
    form.title.addEventListener('input', () => { $('#fbErr', form).textContent = ''; });
    $('#fbCancel', form)?.addEventListener('click', () => $dialog.close());
    $('#fbDel', form)?.addEventListener('click', async () => {
      if (!(await confirmDialog('Meldung löschen?', `„${f.title}“ wird endgültig gelöscht.`, 'Löschen', true))) return;
      try { await db.deleteFeedback(f.id); toast('Gelöscht'); } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); }
    });
    form.onsubmit = async (e) => {
      e.preventDefault(); keep();
      const title = st.title.trim(), text = st.text.trim();
      const err = $('#fbErr', form);
      if (!title) { err.textContent = st.kind === 'bug' ? 'Bitte beschreib kurz, was nicht funktioniert.' : 'Bitte schreib kurz, was du dir wünschst.'; form.title.focus(); return; }
      form.querySelector('[type=submit]').disabled = true;
      try {
        if (f) {
          const patch = { kind: st.kind, title, text };
          const statusChanged = owner && st.status !== (f.status || 'open');
          if (statusChanged) Object.assign(patch, { status: st.status, statusAt: Date.now() });
          await db.updateFeedback(f.id, patch);
          if (statusChanged && f.author !== S.user.uid) sendFeedbackPush(f.id);
          toast('Gespeichert');
        } else {
          const nid = await db.addFeedback(S.me, { kind: st.kind, title, text });
          if (!owner) sendFeedbackPush(nid);
          toast(st.kind === 'bug' ? '🐞 Danke fürs Melden!' : '💡 Danke für deinen Wunsch!');
        }
        haptic(10);
        $dialog.close();
      } catch (ex) { console.error(ex); err.textContent = 'Das konnte nicht gespeichert werden. Versuch es gleich noch mal.'; form.querySelector('[type=submit]').disabled = false; }
    };
  };
  closeDialog();
  draw();
  $dialog.onclose = null;
  openDialog();
}
function openFeedbackList() {
  let filter = 'all';
  const owner = fbIsOwner();
  const draw = () => {
    const list = fbSorted().filter((f) => filter === 'all' || f.kind === filter);
    $dialog.innerHTML = `<div class="dlg">
      <h3>${owner ? 'Alle Meldungen' : 'Meine Meldungen'}</h3>
      ${seg([['all', 'Alle'], ['bug', '🐞 Bugs'], ['wish', '💡 Wünsche']], filter, 'fbfilter')}
      <div class="fb-actions">
        <button class="btn sm" type="button" data-fbnew="bug">🐞 Bug melden</button>
        <button class="btn sm" type="button" data-fbnew="wish">💡 Wunsch äußern</button>
      </div>
      ${list.length ? (() => { const m = more(list.map((f) => fbRow(f)), 10, `fb-${filter}`); return `<div class="list fb-list ${m.cls}">${m.html}</div>${m.btn}`; })()
        : `<div class="empty"><span class="big">💬</span>${owner ? 'Noch keine Meldungen.' : 'Du hast noch nichts gemeldet.'}</div>`}
      <p class="small muted" style="text-align:center;margin:0 6px">${owner ? 'Tippe auf einen Eintrag, um den Status zu ändern – die meldende Person bekommt Bescheid.' : '🔒 Nur du siehst deine Meldungen. Du bekommst Bescheid, sobald sich der Status ändert.'}</p>
      <div class="actions"><button type="button" class="btn ghost" id="fbClose">Schließen</button></div>
    </div>`;
    bindSeg($dialog, 'fbfilter', (v) => { filter = v; draw(); });
    bindFeedback($dialog);
    $('#fbClose', $dialog).onclick = () => $dialog.close();
  };
  closeDialog();
  draw();
  $dialog.onclose = null;
  openDialog();
}

/** Chat-Mitteilung an genau einen Buddy (Privatchat) */
async function sendDmPush({ to, title, body, tag }) {
  if (!PUSH_WORKER_URL || !S.live || EMU) return;
  try {
    const token = await db.idToken();
    if (!token) return;
    await fetch(PUSH_WORKER_URL + '/dm', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ to, title, body, tag }) });
  } catch (e) { console.warn('Push senden', e); }
}
/** Aus einer Mitteilung geöffnet: Chat bzw. Reiter zeigen */
let pendingOpen = null;
try { const u = new URL(location.href); const o = u.searchParams.get('open'); if (o) { pendingOpen = o; u.searchParams.delete('open'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); } } catch { /* egal */ }
function openPending(tab = pendingOpen) {
  if (!tab) return;
  if (!S.me || !dataStarted) { pendingOpen = tab; return; }
  pendingOpen = null;
  if (tab.startsWith('chat:')) { const id = tab.slice(5); if (acceptedBuddies().includes(id)) { closeDialog(); openChat(id); } }
  else if (tab.startsWith('review:')) { switchTab('profile'); setTimeout(() => openReview(tab.slice(7)), 250); }
  else if (['home', 'buddies', 'goals', 'profile'].includes(tab)) switchTab(tab);
}
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'open') openPending(e.data.tab); });

async function sendBuddyPush(event) {
  if (!PUSH_WORKER_URL || !S.live || EMU) return;
  try {
    const token = await db.idToken();
    if (!token) return;
    await fetch(PUSH_WORKER_URL + '/notify', {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ event }),
    });
  } catch (e) { console.warn('Push senden', e); }
}

// ── Buddys ──
/** Eigene Tags für Buddys (sieht nur man selbst) */
const BUDDY_TAGS = [
  ['sex', '🔥', 'Würde Sex haben wollen'],
  ['bjgive', '👄', 'Würde einen Blowjob geben'],
  ['bjget', '🍆', 'Hätte gern einen Blowjob'],
  ['goon', '🤝', 'Würde gemeinsam goonen'],
  ['hot', '😍', 'Finde ich heiß'],
  ['kiss', '💋', 'Würde knutschen'],
  ['pics', '📸', 'Will mehr Fotos sehen'],
  ['crush', '🫣', 'Heimlicher Crush'],
  ['friend', '🤗', 'Nur Freundschaft'],
];
const tagsOf = (uid) => (S.tags?.[uid] || []).filter((k) => BUDDY_TAGS.some((t) => t[0] === k));
const tagMini = (uid) => {
  const list = tagsOf(uid);
  if (!list.length) return '';
  const labels = list.map((k) => BUDDY_TAGS.find((t) => t[0] === k)[2]).join(', ');
  return `<span class="tag-mini" title="${esc(labels)}" aria-label="Deine Tags: ${esc(labels)}">${list.map((k) => BUDDY_TAGS.find((t) => t[0] === k)[1]).join('')}</span>`;
};
function acceptedBuddies() {
  const me = S.user.uid;
  return S.friendships.filter((f) => f.status === 'accepted').map((f) => f.users.find((u) => u !== me));
}
function relationTo(uid) {
  const f = S.friendships.find((x) => x.users.includes(uid));
  if (!f) return 'none';
  if (f.status === 'accepted') return 'buddy';
  return f.requestedBy === S.user.uid ? 'sent' : 'received';
}

const rankMode = () => (LS.get('rankMode', 'streak') === 'pause' ? 'pause' : 'streak');
function viewBuddies() {
  const me = S.user.uid;
  const today = dayKey();
  const incoming = S.friendships.filter((f) => f.status === 'pending' && f.requestedBy !== me).map((f) => f.users.find((u) => u !== me));
  const outgoing = S.friendships.filter((f) => f.status === 'pending' && f.requestedBy === me).map((f) => f.users.find((u) => u !== me));
  // Rangliste inkl. mir selbst: nach aktueller Streak oder nach aktueller Pause-Streak
  const mode = rankMode();
  const pauseBest = (u, st) => (u === me ? myBestPause(st || {}, today) : Math.max(st?.bestPause || 0, livePause(st, today)));
  const board = [me, ...acceptedBuddies()].map((u) => {
    const st = profile(u).stats;
    const hidden = u !== me && !statsOpen(profile(u));
    return { u, p: profile(u), hidden, s: hidden ? -1 : liveStreak(st, today), pz: hidden ? -1 : livePause(st, today), pb: hidden ? -1 : pauseBest(u, st) };
  }).sort(mode === 'pause'
    ? (a, b) => b.pz - a.pz || b.pb - a.pb || (a.p.stats?.total || 0) - (b.p.stats?.total || 0)
    : (a, b) => b.s - a.s || (b.p.stats?.total || 0) - (a.p.stats?.total || 0));

  return `
    ${header('Gemeinsam', 'Goon Buddys', `<button class="btn sm chats-btn" type="button" id="chatsBtn">💬 Chats${unreadCount() ? `<i class="badge-dot">${unreadCount()}</i>` : ''}</button>`)}
    <section class="card stack">
      <input class="input" id="search" type="search" enterkeyhint="search" placeholder="Benutzername suchen …" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(S.search.q)}">
      <div id="results">${searchResultsHtml()}</div>
    </section>
    ${incoming.length ? `<h2 class="section-title">Anfragen an dich</h2><section class="card list">${incoming.map((u) => `
      <div class="item tap" data-profile="${u}">${avatar(profile(u))}<div class="grow"><div class="name">${esc(dn(profile(u)))}</div><div class="sub">möchte dein Goon Buddy sein</div></div>
      <button class="btn sm" data-accept="${u}">Annehmen</button><button class="btn sm ghost" data-remove="${u}" data-kind="decline" aria-label="Ablehnen">✕</button></div>`).join('')}</section>` : ''}
    <h2 class="section-title">Rangliste</h2>
    ${seg([['streak', '🔥 Streak'], ['pause', '🌿 Pause-Streak']], mode, 'rank')}
    <section class="card list">
      ${board.map((b, i) => `<div class="item tap ${b.u === me ? 'me' : ''}" data-profile="${b.u}"><span class="rank">${i + 1}</span>${avatar(b.p)}
        <div class="grow"><div class="name">${b.u === me ? 'Du' : esc(dn(b.p)) + tagMini(b.u)}</div>
          <div class="sub">${b.hidden ? 'Statistiken privat' : mode === 'pause'
            ? `${b.p.stats?.lastDay ? (b.pz ? `Pause seit ${plural(b.pz, 'Tag', 'Tagen')}` : 'heute eine Goon-Session') : 'noch keine Goon-Session'} · Rekord ${plural(b.pb, 'Tag', 'Tage')}`
            : `${b.p.stats?.lastDay === today ? '✓ heute dabei' : 'zuletzt ' + ago(b.p.stats?.lastGoonAt)} · ${b.p.stats?.total || 0}× gesamt`}</div></div>
        ${b.hidden ? '<span class="badge">🔒</span>' : mode === 'pause' ? `<span class="badge pausebadge">🌿 ${b.pz}</span>` : streakBadge(b.p.stats, b.s, today)}
        ${b.u === me ? '' : `<button class="btn sm link" data-remove="${b.u}" data-kind="remove" aria-label="Buddy entfernen">⋯</button>`}</div>`).join('')}
      ${board.length === 1 ? '<div class="empty"><span class="big">🫂</span>Such oben nach dem Benutzernamen deiner Freunde und schick ihnen eine Anfrage.</div>' : ''}
    </section>
    ${outgoing.length ? `<h2 class="section-title">Gesendete Anfragen</h2><section class="card list">${outgoing.map((u) => `
      <div class="item">${avatar(profile(u))}<div class="grow"><div class="name">@${esc(profile(u).username)}</div><div class="sub">wartet auf Antwort</div></div>
      <button class="btn sm ghost" data-remove="${u}" data-kind="cancel">Zurückziehen</button></div>`).join('')}</section>` : ''}
  `;
}

function searchResultsHtml() {
  const sr = S.search;
  const today = dayKey();
  if (sr.q.trim().length < 2) return '';
  if (sr.loading && !sr.results.length) return '<p class="muted small">Suche …</p>';
  if (!sr.results.length) return '<p class="muted small">Niemanden gefunden.</p>';
  return `<div class="list">${sr.results.map((p) => {
    const rel = relationTo(p.uid);
    const action = { none: `<button class="btn sm" data-req="${p.uid}">Anfragen</button>`, sent: '<span class="badge">Angefragt</span>', received: `<button class="btn sm" data-accept="${p.uid}">Annehmen</button>`, buddy: '<span class="badge ok">Buddy ✓</span>' }[rel];
    return `<div class="item tap" data-profile="${p.uid}">${avatar(p)}<div class="grow"><div class="name">${esc(dn(p))}</div><div class="sub">🔥 ${liveStreak(p.stats, today)}</div></div>${action}</div>`;
  }).join('')}</div>`;
}
/** Nur die Trefferliste erneuern – das Eingabefeld bleibt, Tastatur und Cursor bleiben ruhig */
function updateSearchResults() {
  const box = $('#results');
  if (!box || S.tab !== 'buddies') return;
  box.innerHTML = searchResultsHtml();
  bindBuddyActions(box);
  // Gespeicherter Stand passt nun nicht mehr zur Seite → beim nächsten Datenbild neu vergleichen
  lastHtml = '';
}

let searchTimer;
bind.buddies = () => {
  $('#chatsBtn')?.addEventListener('click', () => openChatList());
  bindSeg($app, 'rank', (v) => { LS.set('rankMode', v); lastHtml = ''; render(); });
  const input = $('#search');
  input.oninput = () => {
    S.search.q = input.value;
    clearTimeout(searchTimer);
    if (input.value.trim().length < 2) { S.search.results = []; S.search.loading = false; updateSearchResults(); return; }
    S.search.loading = true;
    searchTimer = setTimeout(async () => {
      const q = input.value;
      try {
        const r = await db.searchUsers(q, S.user.uid);
        if (S.search.q === q) { S.search.results = r; S.search.loading = false; updateSearchResults(); }
      } catch (e) { console.error(e); S.search.loading = false; updateSearchResults(); }
    }, 250);
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
  bindBuddyActions($app);
};

function bindBuddyActions(root) {
  // Zeile antippen → Profil ansehen (Knöpfe in der Zeile behalten ihre eigene Aufgabe)
  $$('[data-profile]', root).forEach((el) => el.onclick = (e) => {
    if (e.target.closest('button')) return;
    const u = el.dataset.profile;
    if (u === S.user.uid) return switchTab('profile');
    openBuddyProfile(u, S.profiles[u] || S.search.results.find((x) => x.uid === u));
  });
  $$('[data-req]', root).forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await db.requestBuddy(S.user.uid, b.dataset.req); toast('Anfrage gesendet 📨'); } catch (e) { console.error(e); toast('Anfrage konnte nicht gesendet werden.'); b.disabled = false; }
  });
  $$('[data-accept]', root).forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await db.acceptBuddy(S.user.uid, b.dataset.accept); toast('Ihr seid jetzt Goon Buddys 🤝'); } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); b.disabled = false; }
  });
  $$('[data-remove]', root).forEach((b) => b.onclick = async () => {
    const uid = b.dataset.remove; const kind = b.dataset.kind;
    if (kind === 'remove' && !(await confirmDialog('Buddy entfernen?', `Möchtest du @${profile(uid).username} wirklich als Buddy entfernen?`, 'Entfernen', true))) return;
    try { await db.removeBuddy(S.user.uid, uid); toast({ decline: 'Anfrage abgelehnt', cancel: 'Anfrage zurückgezogen', remove: 'Buddy entfernt' }[kind]); } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); }
  });
}

// ── Ziele ──
const goalTab = () => (LS.get('goalTab', 'shared') === 'private' ? 'private' : 'shared');
function viewGoals() {
  const today = dayKey();
  const tab = goalTab();
  const list = S.goals.filter((g) => (tab === 'private') === !!g.private)
    .map((g) => ({ g, st: goalStatus(g, today) })).sort((a, b) => b.g.createdAt - a.g.createdAt);
  const active = list.filter((x) => x.st.state === 'active');
  const past = list.filter((x) => x.st.state !== 'active');
  return `
    ${header(tab === 'private' ? 'Nur für dich' : 'Gemeinsam', 'Goon-Ziele', '<button class="btn sm" id="newGoal">＋ Neues Ziel</button>')}
    ${seg([['shared', '👥 Gemeinsam'], ['private', '🔒 Privat']], tab, 'goaltab')}
    ${!list.length ? (tab === 'private'
      ? `<section class="card empty"><span class="big">🔒</span>Noch keine privaten Ziele. Nimm dir etwas nur für dich vor – niemand sonst sieht es.</section>`
      : `<section class="card empty"><span class="big">🎯</span>Noch keine gemeinsamen Ziele. Leg ein Ziel an und erreicht es gemeinsam mit euren Buddys!</section>`) : ''}
    ${active.map(goalCard).join('')}
    ${past.length ? `<h2 class="section-title">Abgeschlossen</h2>${past.map(goalCard).join('')}` : ''}
  `;
}

const GOAL_ICON = { count: '🔢', streak: '🔥', pause: '🌿' };
const GOAL_KIND = { count: 'Gemeinsame Anzahl', streak: 'Gemeinsame Streak', pause: 'Längste Pausen-Streak' };
const GOAL_KIND_PRIVATE = { count: 'Anzahl', streak: 'Streak', pause: 'Pausen-Streak' };
function goalCard({ g, st }) {
  const today = dayKey();
  const me = S.user.uid;
  const left = daysBetween(today, g.endDay);
  const state = g.type === 'pause' && st.state === 'done' ? `<span class="badge ok">${st.winners.length ? '🏆 Beendet' : 'Beendet'}</span>`
    : st.state === 'done' ? '<span class="badge ok">Geschafft 🎉</span>' : st.state === 'failed' ? '<span class="badge bad">Verpasst</span>'
    : `<span class="badge">${left === 0 ? 'letzter Tag' : `noch ${plural(left + 1, 'Tag', 'Tage')}`}</span>`;
  let body;
  if (g.type === 'count') {
    const per = g.members.map((u) => ({ u, n: g.counts?.[u] || 0 })).sort((a, b) => b.n - a.n);
    body = `<div class="row between small"><b>${st.value} / ${st.target} Goon-Sessions</b><span class="muted">${fmtDate(g.startDay)} – ${fmtDate(g.endDay)}</span></div>
      <div class="bar"><i style="width:${st.pct * 100}%"></i></div>
      ${g.private ? '' : `<div class="muted small">${per.map((x) => `${esc(nameOf(x.u))}: ${x.n}`).join(' · ')}</div>`}`;
  } else if (g.type === 'pause') {
    // Rangliste: längste Pause im Zeitraum, darunter je Tag grün = Pause, rot = Goon-Session
    const allDays = Array.from({ length: st.target }, (_, i) => addDays(g.startDay, i));
    const medal = ['🥇', '🥈', '🥉'];
    const rank = st.ranking.map((r, i) => {
      const lead = r.best > 0 && r.best === st.value;
      const running = st.state === 'active' && r.current > 0 && r.current === r.best;
      return `<div class="prank ${lead ? 'lead' : ''}"><span class="pm">${r.best ? medal[st.ranking.findIndex((x) => x.best === r.best)] || `${i + 1}.` : '–'}</span>
        <span class="who">${esc(nameOf(r.uid))}</span><b>${plural(r.best, 'Tag', 'Tage')}</b>${running ? '<span class="small muted">läuft 🌿</span>' : ''}</div>`;
    }).join('');
    const rows = g.members.map((u) => `<div class="r"><span class="who">${esc(nameOf(u))}</span><span class="cells">${allDays.map((d) => {
      const had = (g.days?.[u] || []).includes(d);
      const cls = d > today ? '' : had ? 'miss' : 'on';
      return `<i class="cell ${cls} ${d === today ? 'today' : ''}" title="${fmtDate(d)}: ${had ? 'Goon-Session' : 'Pause'}"></i>`;
    }).join('')}</span></div>`).join('');
    const win = st.state === 'done' && g.private ? `<div class="hint ok small">🌿 Deine längste Pause: ${plural(st.value, 'Tag', 'Tage')}</div>`
      : st.state === 'done' ? (st.winners.length
      ? `<div class="hint ok small">🏆 Längste Pause: ${st.winners.map((u) => esc(nameOf(u))).join(' & ')} mit ${plural(st.value, 'Tag', 'Tage')}</div>`
      : '<div class="hint small">Niemand hat eine Pause geschafft.</div>') : '';
    body = `<div class="row between small"><b>Längste Pause: ${plural(st.value, 'Tag', 'Tage')}</b><span class="muted">${fmtDate(g.startDay)} – ${fmtDate(g.endDay)}</span></div>
      <div class="bar pausebar"><i style="width:${st.pct * 100}%"></i></div>
      ${g.private ? (st.state === 'active' && st.ranking[0]?.current ? `<div class="hint ok small">🌿 Deine Pause läuft seit ${plural(st.ranking[0].current, 'Tag', 'Tagen')}</div>` : '') : `<div class="pranks">${rank}</div>`}<div class="streak-grid pausegrid">${rows}</div>${win}`;
  } else {
    const allDays = Array.from({ length: st.target }, (_, i) => addDays(g.startDay, i));
    const rows = g.members.map((u) => `<div class="r"><span class="who">${esc(nameOf(u))}</span><span class="cells">${allDays.map((d) => {
      const on = (g.days?.[u] || []).includes(d);
      const cls = on ? 'on' : d < today ? 'miss' : '';
      return `<i class="cell ${cls} ${d === today ? 'today' : ''}" title="${fmtDate(d)}"></i>`;
    }).join('')}</span></div>`).join('');
    const open = st.state === 'active' && st.openToday.length ? (g.private ? '<div class="hint warn small">Heute fehlt noch deine Goon-Session.</div>'
      : `<div class="hint warn small">Heute fehlen noch: ${st.openToday.map((u) => esc(nameOf(u))).join(', ')}</div>`) : '';
    body = `<div class="row between small"><b>${st.value} / ${plural(st.target, 'Tag', 'Tage')} alle dabei</b><span class="muted">${fmtDate(g.startDay)} – ${fmtDate(g.endDay)}</span></div>
      <div class="bar"><i style="width:${st.pct * 100}%"></i></div><div class="streak-grid">${rows}</div>${open}`;
  }
  return `<section class="card goal ${st.state}">
    <div class="row between"><div class="grow"><h3>${esc(g.title)}</h3><div class="muted small">${GOAL_ICON[g.type] || '🎯'} ${(g.private ? GOAL_KIND_PRIVATE : GOAL_KIND)[g.type] || 'Ziel'}${g.private ? ' · 🔒 Privat' : ''}</div></div>${state}</div>
    ${body}
    <div class="row between">${g.private ? '<span class="small muted">🔒 Nur du siehst dieses Ziel</span>' : `<div class="avatars">${g.members.map((u) => avatar(profile(u), 'sm')).join('')}</div>`}
      ${g.createdBy === me ? `<button class="btn sm link" data-del="${g.id}">Löschen</button>` : `<button class="btn sm link" data-leave="${g.id}">Verlassen</button>`}</div>
  </section>`;
}

bind.goals = () => {
  $('#newGoal').onclick = () => openGoalDialog(goalTab() === 'private');
  bindSeg($app, 'goaltab', (v) => { LS.set('goalTab', v); lastHtml = ''; render(); });
  $$('[data-del]', $app).forEach((b) => b.onclick = async () => {
    const g = S.goals.find((x) => x.id === b.dataset.del);
    if (await confirmDialog('Ziel löschen?', `„${g.title}“ wird für alle Teilnehmer gelöscht.`, 'Löschen', true)) {
      try { await db.deleteGoal(g.id); toast('Ziel gelöscht'); } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); }
    }
  });
  $$('[data-leave]', $app).forEach((b) => b.onclick = async () => {
    const g = S.goals.find((x) => x.id === b.dataset.leave);
    if (await confirmDialog('Ziel verlassen?', `Du verlässt „${g.title}“. Deine bisherigen Einträge bleiben im Ziel.`, 'Verlassen', true)) {
      try { await db.leaveGoal(g.id, S.user.uid); toast('Ziel verlassen'); } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); }
    }
  });
};

function openGoalDialog(priv = false) {
  const buddies = priv ? [] : acceptedBuddies();
  const f = { type: 'count', title: '', target: 20, days: 7, members: new Set(buddies) };
  const draw = () => {
    const count = f.type === 'count';
    const pauseT = f.type === 'pause';
    $dialog.innerHTML = `<form class="dlg" id="goalForm" novalidate>
      <h3>${priv ? 'Neues privates Ziel 🔒' : 'Neues Goon-Ziel'}</h3>
      ${seg([['count', '🔢 Anzahl'], ['streak', '🔥 Streak'], ['pause', '🌿 Pause']], f.type, 'type')}
      <p class="muted small">${priv ? (count ? 'Deine Goon-Sessions im Zeitraum zählen. Schaffst du die Zahl?'
          : pauseT ? 'Wie lange schaffst du eine Pause? Gezählt werden die Tage am Stück ohne Goon-Session im Zeitraum.'
            : 'Du legst jeden Tag mindestens eine Goon-Session an. Fällt ein Tag aus, ist das Ziel verpasst.') + ' 🔒 Nur du siehst dieses Ziel.'
        : count ? 'Alle Goon-Sessions der Teilnehmer zählen zusammen. Schafft ihr die Zahl im Zeitraum?'
        : pauseT ? 'Wer schafft die längste Pause? Gezählt werden die Tage am Stück ohne Goon-Session im Zeitraum. Wer am Ende die längste Pausen-Streak hat, gewinnt. 🏆'
          : 'Jeder Teilnehmer muss jeden Tag mindestens eine Goon-Session anlegen. Fällt einer aus, ist das Ziel verpasst.'}</p>
      <label class="field"><span>Name</span><input class="input" name="title" maxlength="60" placeholder="${count ? 'z. B. 50 Goon-Sessions diese Woche' : pauseT ? (priv ? 'z. B. Eine Woche Pause' : 'z. B. Wer hält am längsten durch?') : 'z. B. Eine Woche durchziehen'}" value="${esc(f.title)}"></label>
      ${count ? `<label class="field"><span>${priv ? 'Anzahl' : 'Gemeinsame Anzahl'}</span><input class="input" name="target" type="number" min="1" max="10000" inputmode="numeric" value="${f.target}"></label>` : ''}
      <div class="stack" style="gap:8px"><span class="field-label">${count || pauseT ? 'Zeitraum' : 'Wie viele Tage am Stück?'}</span>
        <div class="chips">${[3, 7, 14, 30].map((d) => `<button type="button" class="chip ${f.days === d ? 'on' : ''}" data-days="${d}">${d} Tage</button>`).join('')}</div></div>
      ${priv ? '' : `<div class="stack" style="gap:8px"><span class="field-label">Mit wem?</span>
        ${buddies.length ? `<div class="chips">${buddies.map((u) => `<button type="button" class="chip ${f.members.has(u) ? 'on' : ''}" data-member="${u}">@${esc(profile(u).username)}</button>`).join('')}</div>`
          : '<span class="small muted">Du hast noch keine Buddys. Such sie im Reiter „Buddys“ – oder leg unter „🔒 Privat“ ein Ziel nur für dich an.</span>'}</div>`}
      <div class="err" id="goalErr"></div>
      <div class="actions"><button type="button" class="btn ghost" id="cancel">Abbrechen</button><button class="btn" type="submit">Ziel starten</button></div>
    </form>`;
    const form = $('form', $dialog);
    const keep = () => { f.title = form.title.value; if (form.target) f.target = Number(form.target.value); };
    bindSeg(form, 'type', (v) => { keep(); f.type = v; draw(); });
    $$('[data-days]', form).forEach((b) => b.onclick = () => { keep(); f.days = Number(b.dataset.days); draw(); });
    $$('[data-member]', form).forEach((b) => b.onclick = () => { keep(); const u = b.dataset.member; f.members.has(u) ? f.members.delete(u) : f.members.add(u); draw(); });
    $('#cancel', form).onclick = () => $dialog.close();
    form.onsubmit = async (e) => {
      e.preventDefault(); keep();
      const err = $('#goalErr', form);
      const target = count ? Math.round(f.target) : f.days;
      if (count && !(target >= 1 && target <= 10000)) { err.textContent = 'Bitte gib eine Anzahl zwischen 1 und 10.000 ein.'; return; }
      const title = f.title.trim() || (count ? `${target} Goon-Sessions in ${f.days} Tagen` : pauseT ? `Längste Pause in ${f.days} Tagen` : `${f.days} Tage Streak`);
      const startDay = dayKey();
      const members = [S.user.uid, ...[...f.members].filter((u) => buddies.includes(u))];
      if (!priv && members.length < 2) { err.textContent = 'Wähle mindestens einen Buddy – oder leg das Ziel unter „🔒 Privat“ nur für dich an.'; return; }
      const doneToday = members.filter((u) => profile(u).stats?.lastDay === startDay);
      form.querySelector('[type=submit]').disabled = true;
      try {
        await db.createGoal({ title, type: f.type, target, startDay, endDay: addDays(startDay, f.days - 1), members, createdBy: S.user.uid, doneToday, private: priv });
        $dialog.close();
        toast(priv ? 'Privates Ziel gestartet 🔒' : 'Ziel gestartet 🎯');
      } catch (ex) { console.error(ex); err.textContent = 'Das Ziel konnte nicht gespeichert werden.'; form.querySelector('[type=submit]').disabled = false; }
    };
  };
  closeDialog();
  draw();
  $dialog.onclose = null;
  openDialog();
}

// ── Profil ──
const toggle = (id, label, checked) => `<label class="toggle-row" for="${id}"><span>${label}</span><span class="switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}><span></span></span></label>`;
const fmtCm = (n) => `${String(Math.round(n * 10) / 10).replace('.', ',')} cm`;

/** Persönliche Angaben als kleine Kacheln. own = eigene (mit Sichtbarkeit), sonst nur öffentliche Angaben */
function factsHtml(d, own) {
  const rows = [
    ['pronouns', 'Pronomen', d.pronouns ? esc(d.pronouns) : ''],
    ['sexuality', 'Sexualität', d.sexuality ? SEXUALITY[d.sexuality] || '' : ''],
    ['penis', 'Penisgröße', d.penis ? fmtCm(d.penis) : ''],
    ['body', 'Körperform', d.body ? bodyLabel(d.body) : ''],
  ].filter(([, , v]) => v);
  if (!rows.length) return own ? '<p class="small muted ph-hint">Noch keine persönlichen Angaben – tipp auf „Profil bearbeiten“.</p>' : '';
  return `<div class="facts n${rows.length}">${rows.map(([k, l, v]) => `<div class="fact"><span class="fl">${l}</span><b>${v}</b>${own ? `<span class="fv ${d.vis?.[k] ? 'pub' : ''}">${d.vis?.[k] ? '🌍 öffentlich' : '🔒 privat'}</span>` : ''}</div>`).join('')}</div>`;
}

/** Körperbild verkleinern (längste Seite höchstens 1280 px, JPEG, unter 900 KB) → Data-URL */
async function bodyImage(file) {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|heic|webp|gif)$/i.test(file.name)) throw new Error('Bitte wähle ein Foto aus');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Das Foto konnte nicht gelesen werden')); i.src = url; });
    for (const [max, q] of [[1280, 0.82], [1100, 0.78], [960, 0.72], [800, 0.68]]) {
      const f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', q);
      if (d.length < 900000) return d;
    }
    throw new Error('Das Foto ist zu groß');
  } finally { URL.revokeObjectURL(url); }
}

// ── Profil bearbeiten ──
function openProfileDialog() {
  const me = S.me; const pr = S.priv || {};
  const v = {
    displayName: me.displayName || '', photo: me.photo || null, color: colorOf(me), emoji: me.emoji || '',
    pronouns: pr.pronouns || '', sexuality: pr.sexuality || '', penis: pr.penis ?? '', body: pr.body || '',
    vis: { pronouns: !!pr.vis?.pronouns, sexuality: !!pr.vis?.sexuality, penis: !!pr.vis?.penis, body: !!pr.vis?.body, bodyPhoto: !!S.body?.pub },
    bodyPhoto: S.body?.photo || null, bodyNew: null, bodyDel: false,
  };
  const visBtn = (k) => `<button type="button" class="vis ${v.vis[k] ? 'pub' : ''}" data-vis="${k}" aria-pressed="${v.vis[k]}">${v.vis[k] ? '🌍 Öffentlich' : '🔒 Privat'}</button>`;
  const preview = () => avatar({ ...me, ...v, uid: me.uid }, 'xl');
  const draw = () => {
    $dialog.innerHTML = `<form class="dlg" id="profForm" novalidate>
      <h3>Profil bearbeiten</h3>
      <div class="pf-photo"><div id="pfPrev">${preview()}</div>
        <div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap">
          <label class="btn sm ghost">📷 ${v.photo ? 'Foto ändern' : 'Profilbild wählen'}<input type="file" id="pfFile" accept="image/*" hidden></label>
          ${v.photo ? '<button type="button" class="btn sm danger" id="pfDel">Entfernen</button>' : ''}
        </div></div>
      <label class="field"><span>Anzeigename</span><input class="input" name="displayName" maxlength="30" placeholder="So sehen dich deine Buddys" value="${esc(v.displayName)}"></label>
      <p class="small muted" style="margin:-6px 4px 0">Dein Benutzername bleibt @${esc(me.username)} – darüber finden dich andere.</p>
      <div class="stack" style="gap:8px"><span class="field-label">Emoji</span>
        <div class="emoji-pick">${MEMBER_EMOJIS.map((e) => `<button type="button" class="${e === v.emoji ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
      <div class="stack" style="gap:8px"><span class="field-label">Farbe</span>
        <div class="swatches">${MEMBER_COLORS.map((c) => `<button type="button" class="swatch ${c === v.color ? 'on' : ''}" style="--c:${c}" data-c="${c}" aria-label="Farbe ${c}"></button>`).join('')}</div></div>

      <div class="pf-sep"><b>Persönliches</b><span class="small muted">Standardmäßig privat – nur du siehst es. Mit „Öffentlich“ sehen es alle, die dein Profil öffnen.</span></div>
      <div class="pf-field"><div class="row between"><span class="field-label">Pronomen</span>${visBtn('pronouns')}</div>
        <input class="input" name="pronouns" maxlength="30" placeholder="z. B. er/ihm" value="${esc(v.pronouns)}">
        <div class="chips">${PRONOUN_SUGGESTIONS.map((x) => `<button type="button" class="chip ${v.pronouns === x ? 'on' : ''}" data-pron="${x}">${x}</button>`).join('')}</div></div>
      <div class="pf-field"><div class="row between"><span class="field-label">Sexualität</span>${visBtn('sexuality')}</div>
        <div class="chips">${[['', 'Keine Angabe'], ...Object.entries(SEXUALITY)].map(([k, l]) => `<button type="button" class="chip ${v.sexuality === k ? 'on' : ''}" data-sex="${k}">${l}</button>`).join('')}</div></div>
      <div class="pf-field"><div class="row between"><span class="field-label">Penisgröße</span>${visBtn('penis')}</div>
        <div class="unit-input"><input class="input" name="penis" inputmode="decimal" placeholder="z. B. 15" value="${v.penis === '' ? '' : esc(String(v.penis).replace('.', ','))}"><span>cm</span></div></div>
      <div class="pf-field"><div class="row between"><span class="field-label">Körperform</span>${visBtn('body')}</div>
        <div class="chips">${[['', 'Keine Angabe'], ...Object.keys(BODY).map((k) => [k, bodyLabel(k)])].map(([k, l]) => `<button type="button" class="chip ${v.body === k ? 'on' : ''}" data-body="${k}">${l}</button>`).join('')}</div></div>
      <div class="pf-field"><div class="row between"><span class="field-label">Körperbild 🔞</span>${(v.bodyNew || (v.bodyPhoto && !v.bodyDel)) ? visBtn('bodyPhoto') : ''}</div>
        ${(v.bodyNew || (v.bodyPhoto && !v.bodyDel)) ? (nsfwOn() || v.bodyNew ? `<div class="pf-bodyprev"><img src="${v.bodyNew || v.bodyPhoto}" alt="Dein Körperbild"></div>` : '<p class="small muted">🔞 Vorschau ausgeblendet, weil NSFW-Inhalte aus sind.</p>') : ''}
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <label class="btn sm ghost">📷 ${(v.bodyNew || (v.bodyPhoto && !v.bodyDel)) ? 'Anderes Bild' : 'Körperbild wählen'}<input type="file" id="pfBody" accept="image/*" hidden></label>
          ${(v.bodyNew || (v.bodyPhoto && !v.bodyDel)) ? '<button type="button" class="btn sm danger" id="pfBodyDel">Entfernen</button>' : ''}
        </div>
        <p class="small muted" style="margin:0">Auf dem Bild müssen dein ganzer Oberkörper und dein Penisbereich zu sehen sein. 🔒 Privat siehst nur du es, 🌍 Öffentlich sehen es deine bestätigten Buddys ab 18.</p>
        ${v.bodyNew ? `<label class="pf-check"><input type="checkbox" name="bodyOk" ${v.bodyOk ? 'checked' : ''}><span>Ich bin mindestens 18. Auf dem Bild sind mein ganzer Oberkörper und mein Penisbereich zu sehen, und nur ich bin darauf.</span></label>` : ''}</div>

      <div class="err" id="pfErr"></div>
      <div class="actions"><button type="button" class="btn ghost" id="pfCancel">Abbrechen</button><button class="btn" type="submit">Speichern</button></div>
    </form>`;
    const f = $('#profForm', $dialog);
    const keep = () => { v.displayName = f.displayName.value; v.pronouns = f.pronouns.value; v.penis = f.penis.value.trim(); if (f.bodyOk) v.bodyOk = f.bodyOk.checked; };
    // Neu zeichnen, ohne die Scroll-Position im Fenster zu verlieren (gescrollt wird der Inhalt, nicht das Fenster)
    const redraw = () => {
      keep();
      const y = $('.dlg', $dialog)?.scrollTop || 0;
      draw();
      const d = $('.dlg', $dialog); if (d) d.scrollTop = y;
    };
    f.addEventListener('click', (e) => {
      const em = e.target.closest('[data-e]'); if (em) { v.emoji = v.emoji === em.dataset.e ? '' : em.dataset.e; return redraw(); }
      const c = e.target.closest('[data-c]'); if (c) { v.color = c.dataset.c; return redraw(); }
      // Vorschlag direkt ins Feld schreiben – sonst würde redraw() ihn mit dem alten Feldinhalt überschreiben
      const pn = e.target.closest('[data-pron]'); if (pn) { haptic(6); f.pronouns.value = pn.dataset.pron; return redraw(); }
      const sx = e.target.closest('[data-sex]'); if (sx) { v.sexuality = sx.dataset.sex; return redraw(); }
      const bd = e.target.closest('[data-body]'); if (bd) { haptic(6); v.body = bd.dataset.body; return redraw(); }
      const vb = e.target.closest('[data-vis]'); if (vb) { haptic(6); v.vis[vb.dataset.vis] = !v.vis[vb.dataset.vis]; return redraw(); }
    });
    $('#pfFile', f).onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      keep();
      const photo = await cropPhoto(file);
      if (photo) v.photo = photo;
      draw();
    };
    $('#pfDel', f)?.addEventListener('click', () => { keep(); v.photo = null; draw(); });
    $('#pfBody', f).onchange = async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      keep();
      try { v.bodyNew = await bodyImage(file); v.bodyDel = false; v.bodyOk = false; } catch (ex) { toast(`⚠️ ${ex.message}`); }
      redraw();
    };
    $('#pfBodyDel', f)?.addEventListener('click', () => { keep(); v.bodyNew = null; v.bodyDel = true; redraw(); });
    $('#pfCancel', f).onclick = () => closeDialog();
    f.onsubmit = async (e) => {
      e.preventDefault(); keep();
      const err = $('#pfErr', f);
      let penis = null;
      if (v.penis !== '') {
        penis = Number(String(v.penis).replace(',', '.'));
        if (!Number.isFinite(penis) || penis < 1 || penis > 40) { err.textContent = 'Bitte gib die Penisgröße in cm zwischen 1 und 40 an.'; return; }
        penis = Math.round(penis * 10) / 10;
      }
      if (v.bodyNew && !v.bodyOk) { err.textContent = 'Bitte bestätige unten beim Körperbild, dass du mindestens 18 bist und das Bild passt.'; return; }
      const btn = f.querySelector('[type=submit]'); btn.disabled = true; err.textContent = '';
      try {
        const { bodyPhoto, bodyNew, bodyDel, bodyOk, ...prof } = v;
        await db.saveProfile(S.user.uid, { ...prof, vis: { pronouns: v.vis.pronouns, sexuality: v.vis.sexuality, penis: v.vis.penis, body: v.vis.body }, pronouns: v.pronouns.trim() || null, sexuality: v.sexuality || null, penis, body: v.body || null });
        // Körperbild (eigene Ablage, ab 18)
        if (bodyNew) {
          if (!S.me.adult) await db.setAdult(S.user.uid);
          await db.saveBodyPhoto(S.user.uid, bodyNew, v.vis.bodyPhoto);
        } else if (bodyDel && bodyPhoto) await db.deleteBodyPhoto(S.user.uid);
        else if (bodyPhoto && !!S.body?.pub !== v.vis.bodyPhoto) await db.setBodyPhotoPublic(S.user.uid, v.vis.bodyPhoto);
        closeDialog();
        toast('Profil gespeichert ✓');
      } catch (ex) {
        console.error(ex);
        err.textContent = ex?.code === 'permission-denied'
          ? 'Speichern nicht erlaubt: Bitte die neuen Sicherheitsregeln in Firebase veröffentlichen (Firestore → Regeln).'
          : 'Das Profil konnte nicht gespeichert werden. Versuch es gleich noch mal.';
        btn.disabled = false;
      }
    };
  };
  closeDialog();
  draw();
  $dialog.onclose = null;
  openDialog();
}

/** Profilbild zuschneiden (wie im Vermietertagebuch): verschieben, zoomen (Regler, zwei Finger, Mausrad).
 *  Liefert ein quadratisches JPEG (320 px) als Data-URL oder null. Läuft im offenen Fenster. */
function cropPhoto(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); toast('⚠️ Dieses Bild kann nicht geöffnet werden'); resolve(null); };
    img.onload = () => {
      const done = (val) => { URL.revokeObjectURL(url); resolve(val); };
      $dialog.innerHTML = `<div class="dlg">
        <h3>Profilbild zuschneiden</h3>
        <p class="small muted center">Verschieben mit dem Finger, zoomen mit dem Regler oder zwei Fingern.</p>
        <div class="crop-stage" id="cs"><img id="ci" alt="" draggable="false"><div class="crop-mask"></div></div>
        <input type="range" id="cz" class="crop-zoom" min="1" max="4" step="0.01" value="1" aria-label="Zoom">
        <div class="actions"><button type="button" class="btn ghost" id="cno">Abbrechen</button><button type="button" class="btn" id="cok">Übernehmen</button></div>
      </div>`;
      const stage = $('#cs', $dialog), el = $('#ci', $dialog), zoomIn = $('#cz', $dialog);
      el.src = url;
      const W = img.naturalWidth, H = img.naturalHeight;
      let Sz = stage.clientWidth || 280, z = 1, ox = 0, oy = 0;
      const base = () => Sz / Math.min(W, H);
      const clamp = () => {
        const dw = W * base() * z, dh = H * base() * z;
        ox = Math.max(-(dw - Sz) / 2, Math.min((dw - Sz) / 2, ox));
        oy = Math.max(-(dh - Sz) / 2, Math.min((dh - Sz) / 2, oy));
      };
      const drawImg = () => {
        clamp();
        const dw = W * base() * z, dh = H * base() * z;
        el.style.width = `${dw}px`; el.style.height = `${dh}px`;
        el.style.transform = `translate3d(${(Sz - dw) / 2 + ox}px, ${(Sz - dh) / 2 + oy}px, 0)`;
      };
      const setZoom = (nz) => { z = Math.max(1, Math.min(4, nz)); zoomIn.value = z; drawImg(); };
      requestAnimationFrame(() => { Sz = stage.clientWidth || Sz; drawImg(); });
      drawImg();
      zoomIn.oninput = () => setZoom(+zoomIn.value);
      stage.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); setZoom(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
      const pts = new Map(); let pinch = null;
      stage.addEventListener('pointerdown', (e) => {
        try { stage.setPointerCapture(e.pointerId); } catch { /* egal */ }
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z }; }
      });
      stage.addEventListener('pointermove', (e) => {
        const prev = pts.get(e.pointerId); if (!prev) return;
        const cur = { x: e.clientX, y: e.clientY }; pts.set(e.pointerId, cur);
        if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()]; setZoom(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d)); }
        else if (pts.size === 1) { ox += cur.x - prev.x; oy += cur.y - prev.y; drawImg(); }
      });
      const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
      stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
      $('#cno', $dialog).onclick = () => done(null);
      $('#cok', $dialog).onclick = () => {
        const k = base() * z, dw = W * k, dh = H * k;
        const left = (Sz - dw) / 2 + ox, top = (Sz - dh) / 2 + oy;
        const c = document.createElement('canvas'); c.width = c.height = 320;
        const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, -left / k, -top / k, Sz / k, Sz / k, 0, 0, 320, 320);
        done(c.toDataURL('image/jpeg', 0.86));
      };
    };
    img.src = url;
  });
}

// ── Profil eines Buddys ansehen ──
function openBuddyProfile(uid, obj) {
  const p = obj || profile(uid);
  const st = p.stats || {};
  closeDialog();
  $dialog.innerHTML = `<div class="dlg">
    <div class="profile-hero in-dlg">
      ${avatar(p, 'xl')}
      <div class="ph-name">${esc(p.displayName || p.username)}</div>
      <div class="ph-sub">@${esc(p.username)}${p.pronouns ? ` · ${esc(p.pronouns)}` : ''}</div>
      <div class="ph-status">${presenceText(uid)}</div>
      ${factsHtml(p, false)}
      ${p.bodyPub && acceptedBuddies().includes(uid) && nsfwOn() ? '<div class="body-photo" id="bpBody"><div class="body-photo-msg">Körperbild wird geladen …</div></div>' : ''}
    </div>
    ${statsOpen(p) ? `<div class="stats">
      <div class="card stat"><b>${streakIce(st, dayKey()) ? '🧊' : '🔥'} ${liveStreak(st, dayKey())}</b><span>${streakIce(st, dayKey()) ? 'Streak auf Eis' : 'Aktuelle Streak'}</span></div>
      <div class="card stat"><b>🏆 ${st.best || 0}</b><span>Längste Streak</span></div>
      <div class="card stat"><b>💦 ${st.total || 0}</b><span>Goon-Sessions insgesamt</span></div>
      <div class="card stat"><b>📅 <span id="bpWeek">…</span></b><span>Letzte 7 Tage</span></div>
      <div class="card stat"><b>🌿 ${livePause(st, dayKey())}</b><span>Aktuelle Pause (Tage)</span></div>
      <div class="card stat"><b>🌱 ${Math.max(st.bestPause || 0, livePause(st, dayKey()))}</b><span>Längste Pause (Tage)</span></div>
    </div>
    <div id="bpHorny"></div>
    <div id="bpCal"></div>
    <span class="field-label">Letzte Goon-Sessions</span>
    <div id="bpSessions" class="card list"><p class="small muted" style="padding:12px 0">Wird geladen …</p></div>`
    : `<div class="card bp-locked"><span class="big">🔒</span><b>${esc(dn(p))} hat die Statistiken privat gestellt.</b><span class="small muted">Gemeinsame Ziele siehst du trotzdem im Reiter Ziele.</span></div>`}
    ${acceptedBuddies().includes(uid) ? `<div class="bp-tags"><span class="field-label">🏷️ Deine Tags <span class="bp-tags-note">nur für dich sichtbar</span></span>
      <div class="card tag-chips">${BUDDY_TAGS.map(([k, e, l]) => `<button type="button" class="tag-chip ${tagsOf(uid).includes(k) ? 'on' : ''}" data-tag="${k}" aria-pressed="${tagsOf(uid).includes(k)}">${e} ${esc(l)}</button>`).join('')}</div></div>` : ''}
    <div class="actions"><button type="button" class="btn ghost" id="bpClose">Schließen</button>${acceptedBuddies().includes(uid) ? '<button type="button" class="btn bp-chat" id="bpChat">💬 Nachricht</button>' : ''}</div>
  </div>`;
  $$('[data-tag]', $dialog).forEach((b) => b.addEventListener('click', async () => {
    const k = b.dataset.tag, before = tagsOf(uid);
    const next = before.includes(k) ? before.filter((x) => x !== k) : [...before, k];
    S.tags = { ...(S.tags || {}), [uid]: next };
    b.classList.toggle('on', next.includes(k)); b.setAttribute('aria-pressed', String(next.includes(k)));
    haptic(8);
    try { await db.setBuddyTags(S.user.uid, uid, next); } catch (e) {
      console.warn('Tags', e); S.tags = { ...S.tags, [uid]: before };
      b.classList.toggle('on', before.includes(k)); toast('⚠️ Tag konnte nicht gespeichert werden');
    }
  }));
  $('#bpClose', $dialog).onclick = () => closeDialog();
  if ($('#bpBody', $dialog)) {
    db.loadBodyPhoto(uid).then((bp) => {
      const box = $('#bpBody', $dialog);
      if (!box) return;
      if (bp?.photo) box.innerHTML = `<img src="${esc(bp.photo)}" alt="Körperbild von ${esc(dn(p))}">`;
      else if (bp?.denied) box.innerHTML = `<div class="body-photo-msg">🔞 ${esc(dn(p))} zeigt ein Körperbild für Buddys ab 18. Bestätige dein Alter einmal im GoonHub, dann siehst du es hier.</div>`;
      else box.remove();
    });
  }
  $('#bpChat', $dialog)?.addEventListener('click', () => { closeDialog(); setTimeout(() => openChat(uid), 280); });
  $dialog.onclose = null;
  openDialog();
  if (!statsOpen(p)) return;
  let bpHorny = [], bpSess = [], bpMonth = null;
  const drawBpCal = () => {
    const box = $('#bpCal', $dialog);
    if (!box) return;
    const perDay = {}, perH = {};
    bpSess.forEach((x) => { perDay[x.day] = (perDay[x.day] || 0) + 1; });
    bpHorny.forEach((x) => { perH[x.day] = (perH[x.day] || 0) + 1; });
    const first = bpSess.length ? bpSess[bpSess.length - 1].day : null;
    box.innerHTML = `<span class="field-label">Verlauf</span><div class="card stack bp-cal">${monthCal(perDay, dayKey(), { perH, firstDay: first, month: bpMonth, interactive: false, nav: 'bpnav' })}</div>`;
    $$('[data-bpnav]', box).forEach((b) => b.onclick = () => { haptic(6); bpMonth = shiftMonth(b.dataset.m, Number(b.dataset.bpnav)); drawBpCal(); });
  };
  db.loadBuddyHorny(uid).then((h) => {
    bpHorny = h; drawBpCal();
    const box = $('#bpHorny', $dialog);
    if (!box || !h.length) return;
    const week = addDays(dayKey(), -6);
    box.innerHTML = `<div class="stats bp-horny"><div class="card stat"><b>🥵 ${h.length}</b><span>Horny, aber nicht gegoont</span></div>
      <div class="card stat"><b>🥵 ${h.filter((x) => x.day >= week).length}</b><span>Letzte 7 Tage · zuletzt ${ago(h[0].at)}</span></div></div>`;
  }).catch(() => {});
  db.loadBuddySessions(uid, 400).then((all) => {
    bpSess = all; drawBpCal();
    const wk = $('#bpWeek', $dialog);
    if (wk) { const from = addDays(dayKey(), -6); wk.textContent = all.filter((x) => x.day >= from).length; }
    const list = all.slice(0, 120);
    const box = $('#bpSessions', $dialog);
    if (!box) return;
    const m = more(list.map((x) => `<div class="item"><div class="grow"><div class="name">${whenLabel(x.at)}</div>
        ${sessionChips(x.pub, { photo: x.pub?.photo, video: x.pub?.video }) || '<div class="sub">Keine öffentlichen Details</div>'}
        ${x.pub?.photo ? `<button type="button" class="btn sm ghost" data-photo="${x.id}" style="margin-top:8px">📷 Foto ansehen</button><div class="bp-photo" id="ph-${x.id}"></div>` : ''}
        ${x.pub?.video ? `<button type="button" class="btn sm ghost" data-video="${x.id}" style="margin-top:8px">🎬 Video ansehen</button><div class="bp-photo" id="vid-${x.id}"></div>` : ''}</div></div>`), 6, 'bp-sess');
    box.innerHTML = list.length ? m.html
      : '<p class="small muted" style="padding:12px 0">Noch keine Goon-Sessions.</p>';
    box.classList.add(...(m.cls ? [m.cls] : []));
    if (m.btn && !box.nextElementSibling?.matches('[data-more]')) box.insertAdjacentHTML('afterend', m.btn);
    $$('[data-video]', box).forEach((b) => b.onclick = async () => {
      b.disabled = true; b.textContent = 'Video wird geladen …';
      try {
        const blob = await db.loadSessionVideo(b.dataset.video);
        const holder = $('#vid-' + b.dataset.video, box);
        if (blob && holder) { holder.innerHTML = videoTag(URL.createObjectURL(blob)); b.remove(); }
        else { b.textContent = 'Video nicht verfügbar'; }
      } catch { b.textContent = 'Video nicht verfügbar'; }
    });
    $$('[data-photo]', box).forEach((b) => b.onclick = async () => {
      b.disabled = true; b.textContent = 'Foto wird geladen …';
      try {
        const ph = await db.loadPublicSessionPhoto(b.dataset.photo);
        const holder = $('#ph-' + b.dataset.photo, box);
        if (ph && holder) { holder.innerHTML = `<img class="sess-photo" src="${esc(ph)}" alt="Foto der Goon-Session">`; b.remove(); }
        else { b.textContent = 'Foto nicht verfügbar'; }
      } catch { b.textContent = 'Foto nicht verfügbar'; }
    });
  }).catch((e) => {
    console.warn('Buddy-Sessions', e.code || e);
    const box = $('#bpSessions', $dialog);
    if (box) box.innerHTML = '<p class="small muted" style="padding:12px 0">Konnte nicht geladen werden.</p>';
  });
}

/** Eigenes Profil: bei privat gestellter Statistik kommt sie aus dem privaten Teil */
function composeMe() {
  const m = S.meRaw;
  S.me = m ? { ...m, stats: m.statsHidden ? (S.privStats || m.stats || {}) : m.stats } : m;
}
const statsOpen = (p) => !p?.statsHidden; // Statistik für Buddys sichtbar?

/* ── Monatsansicht im Verlauf: Kalender mit Blättern, Tage nach Anzahl eingefärbt, Tippen zeigt die Sessions ── */
let calMonth = null; // 'JJJJ-MM' oder null = aktueller Monat
const WD_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
function monthCal(perDay, today, o = {}) {
  const perH = o.perH || {};
  if (!o.perH) S.horny.forEach((h) => { perH[h.day] = (perH[h.day] || 0) + 1; });
  const interactive = o.interactive !== false;
  const navAttr = o.nav || 'calnav';
  const cur = today.slice(0, 7);
  const firstAll = o.firstDay !== undefined ? o.firstDay : (S.goons.length ? S.goons[S.goons.length - 1].day : null);
  const oldest = firstAll ? firstAll.slice(0, 7) : cur;
  const want = o.month !== undefined ? o.month : calMonth;
  const m = want && want <= cur && want >= oldest ? want : cur;
  const [y, mo] = m.split('-').map(Number);
  const daysIn = new Date(y, mo, 0).getDate();
  const lead = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
  const label = dfmt(new Date(y, mo - 1, 1), { month: 'long', year: 'numeric' });
  let total = 0, active = 0, run = 0, bestRun = 0, iceMonth = 0;
  const firstDay = firstAll;
  const days = Array.from({ length: daysIn }, (_, i) => {
    const key = `${m}-${String(i + 1).padStart(2, '0')}`;
    const n = perDay[key] || 0;
    const hz = perH[key] || 0;
    total += n; if (n) active++;
    // Horny: dezente orange Striche unten im Tag (1, 2 oder 3 – bei mehr bleibt es bei 3)
    const hzTag = hz ? `<i class="cal-hz" title="${plural(hz, 'Horny-Moment', 'Horny-Momente')}">${'<span></span>'.repeat(Math.min(hz, 3))}</i>` : '';
    // Pausentag: kein Eintrag, nach der ersten Goon-Session und nicht in der Zukunft
    const pause = !n && firstDay && key > firstDay && key <= today;
    // Streak auf Eis: verpasster Tag (vor heute) – die Streak war an diesem Tag eingefroren
    const iced = pause && key < today;
    if (iced) iceMonth++;
    if (pause) { run++; bestRun = Math.max(bestRun, run); } else if (key <= today) run = 0;
    const l = n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : 3;
    const cls = [key === today ? 'today' : '', key > today ? 'future' : '', pause ? 'pause' : '', iced ? 'iced' : ''].join(' ').trim();
    return (n || hz) && interactive
      ? `<button type="button" class="cal-day ${cls}" data-l="${l}" data-calday="${key}" aria-label="${fmtDate(key)}: ${[n ? plural(n, 'Goon-Session', 'Goon-Sessions') : '', hz ? plural(hz, 'Horny-Moment', 'Horny-Momente') : ''].filter(Boolean).join(', ')}"><span>${i + 1}</span>${n > 1 ? `<b>${n}×</b>` : ''}${hzTag}</button>`
      : n || hz ? `<span class="cal-day ${cls}" data-l="${l}"><span>${i + 1}</span>${n > 1 ? `<b>${n}×</b>` : ''}${hzTag}</span>`
        : `<span class="cal-day ${cls}" data-l="0" ${pause ? `title="${fmtDate(key)}: Pause${iced ? ', Streak auf Eis' : ''}"` : ''}><span>${i + 1}</span></span>`;
  });
  return `<div class="cal" ${interactive ? 'id="cal"' : ''}>
    <div class="cal-head">
      <button type="button" class="cal-nav" data-${navAttr}="-1" data-m="${m}" aria-label="Vorheriger Monat" ${m <= oldest ? 'disabled' : ''}>‹</button>
      <div class="cal-title"><b>${label}</b><span class="small muted">${total ? `${plural(total, 'Goon-Session', 'Goon-Sessions')} an ${plural(active, 'Tag', 'Tagen')}` : 'Keine Goon-Sessions'}</span></div>
      <button type="button" class="cal-nav" data-${navAttr}="1" data-m="${m}" aria-label="Nächster Monat" ${m >= cur ? 'disabled' : ''}>›</button>
    </div>
    <div class="cal-grid">${WD_SHORT.map((d) => `<span class="cal-wd">${d}</span>`).join('')}${'<span></span>'.repeat(lead)}${days.join('')}</div>
    <div class="cal-foot">
      <div class="cal-legend"><span class="cal-leg"><i class="s"></i>Goon-Session</span><span class="cal-leg"><i class="p"></i>Pause</span><span class="cal-leg"><i class="ice"></i>Streak auf Eis</span><span class="cal-leg"><i class="h"></i>Horny</span></div>
      <div class="cal-sums">
        <div class="cal-sum"><span class="cal-sum-ico">🌿</span><span class="cal-sum-txt"><b>${plural(bestRun, 'Tag', 'Tage')}</b><small>Längste Pause im Monat</small></span></div>
        <div class="cal-sum"><span class="cal-sum-ico">🧊</span><span class="cal-sum-txt"><b>${plural(iceMonth, 'Tag', 'Tage')}</b><small>Streak auf Eis im Monat</small></span></div>
      </div></div>
  </div>`;
}
/** Tage auf Eis insgesamt: verpasste Tage seit der ersten Goon-Session (ohne heute) */
function iceDaysTotal(days, today = dayKey()) {
  const u = [...new Set(days)].sort();
  if (!u.length) return 0;
  const span = daysBetween(u[0], today); // Tage vom ersten Eintrag bis gestern
  return Math.max(0, span - u.filter((d) => d < today).length);
}
// ── Rückblicke (Monat und Jahr) mit Bilanz ──
const firstGoonDay = () => (S.goons.length ? S.goons[S.goons.length - 1].day : null);
const fmtDayLong = (k) => { const [y, m, d] = k.split('-').map(Number); return dfmt(new Date(y, m - 1, d), { day: 'numeric', month: 'long', year: 'numeric' }); };
function reviewsSection(today) {
  const a = availableReviews(firstGoonDay(), today);
  const complete = S.goons.length < 400; // sonst sind ältere Einträge nicht geladen → Bilanz erst beim Öffnen
  const item = (k) => {
    const p = period(k);
    const r = complete || p.start >= firstGoonDay() ? computeReview(k, S.goons, S.horny, { today, firstDay: firstGoonDay() }) : null;
    const name = p.kind === 'year' ? `Jahresrückblick ${p.y}` : p.kind === 'week' && today <= p.end ? `Diese Woche, ${p.range}` : p.label;
    return `<button type="button" class="item tap rv-item" data-review="${k}"><span class="rv-ico">${p.kind === 'year' ? '🎆' : p.kind === 'week' ? '📆' : '🗓️'}</span>
      <div class="grow"><div class="name">${esc(name)}</div>${r ? `<div class="sub">${plural(r.total, 'Goon-Session', 'Goon-Sessions')} · ${esc(r.verdict.title)}</div>` : ''}</div>
      ${r ? `<span class="rv-dot">${r.verdict.icon}</span>` : ''}<span class="chev">›</span></button>`;
  };
  const y = today.slice(0, 4), m = today.slice(0, 7);
  const group = (list, n, key, empty) => { const x = more(list.map(item), n, key); return `<section class="card list ${x.cls}">${list.length ? x.html : `<div class="empty small">${empty}</div>`}</section>${x.btn}`; };
  return `<h2 class="section-title">Rückblicke</h2>
    <div class="rv-group"><div class="rv-h">🎆 Jahresrückblicke</div>
      ${group(a.years, 3, 'rv-years', `Dein Jahresrückblick ${y} kommt am 31. Dezember.`)}</div>
    <div class="rv-group"><div class="rv-h">🗓️ Monatsrückblicke</div>
      ${group(a.months, 4, 'rv-months', `Dein erster Monatsrückblick kommt am ${esc(fmtDayLong(period(m).end))}.`)}</div>
    <div class="rv-group"><div class="rv-h">📆 Wochenrückblicke</div>
      ${group(a.weeks || [], 4, 'rv-weeks', 'Dein erster Wochenrückblick kommt mit deiner ersten Goon-Session.')}</div>`;
}
/** Zum Monatsende (bzw. 31.12.) den neuen Rückblick einmal von selbst zeigen */
let reviewChecked = false;
function maybeShowReview() {
  if (reviewChecked || !S.goons.length) return;
  reviewChecked = true;
  const today = dayKey();
  const key = dueReview(firstGoonDay(), today);
  if (!key || daysBetween(period(key).end, today) > 7) return;
  const seen = LS.get('reviewSeen', []);
  if (seen.includes(key)) return;
  setTimeout(() => {
    if ($dialog.open || document.querySelector('.hub, .vt-wrap')) return;
    LS.set('reviewSeen', [...seen, key].slice(-40));
    openReview(key, { fresh: true });
  }, 1800);
}
async function openReview(key, { fresh = false } = {}) {
  const p = period(key);
  if (!/^(\d{4}(-\d{2})?|W\d{4}-\d{2}-\d{2})$/.test(key)) return;
  closeDialog();
  $dialog.innerHTML = `<div class="dlg review"><div class="rv-loading"><div class="spinner"></div><p class="muted">Rückblick wird erstellt …</p></div></div>`;
  $dialog.onclose = null;
  openDialog();
  const today = dayKey();
  const prev = period(prevKey(p));
  let data;
  try { data = await db.loadMyRange(S.user.uid, prev.start, p.end); } catch (e) { console.warn('Rückblick', e); data = { goons: S.goons, horny: S.horny }; }
  if (!$dialog.open || !$('.dlg.review', $dialog)) return;
  const first = [firstGoonDay(), ...data.goons.map((g) => g.day)].filter(Boolean).sort()[0] || null;
  const r = computeReview(key, data.goons, data.horny, { today, firstDay: first, prevGoons: data.goons });
  if (nsfwOn()) r.disc = await discoverInReview(p, data).catch((e) => { console.warn('Rückblick Entdecken', e); return null; });
  if (!$dialog.open || !$('.dlg.review', $dialog)) return;
  $dialog.innerHTML = reviewHtml(r, fresh);
  bindReviewDisc(r);
  $('#rvClose', $dialog).onclick = () => closeDialog();
  $('#rvShare', $dialog).onclick = () => openCardPicker(r);
}
/** Alle Beiträge aus Entdecken, mit denen man im Zeitraum etwas gemacht hat: Herz, Reaktion, Goon-Session, Horny */
async function discoverInReview(p, data) {
  const inP = (t) => { if (!t) return false; const d = dayKey(t); return d >= p.start && d <= p.end; };
  const [likes, acts] = await Promise.all([db.loadDiscoverLikes(S.user.uid).catch(() => ({})), db.loadDiscoverActs(S.user.uid).catch(() => [])]);
  const map = new Map();
  const get = (it) => {
    if (!it?.id) return null;
    if (!map.has(it.id)) map.set(it.id, { id: it.id, sd: it.sd || '', poster: it.poster || '', user: it.user || '', w: it.w, h: it.h, liked: false, emo: '', goons: 0, horny: 0, last: 0 });
    const x = map.get(it.id);
    if (!x.sd && it.sd) x.sd = it.sd;
    if (!x.poster && it.poster) x.poster = it.poster;
    return x;
  };
  Object.values(likes || {}).forEach((it) => { if (inP(it.liked)) { const x = get(it); x.liked = true; x.last = Math.max(x.last, it.liked); } });
  (acts || []).forEach((it) => { if (inP(it.acted)) { const x = get(it); x.emo = it.emo; x.last = Math.max(x.last, it.acted); } });
  const inDay = (d) => d >= p.start && d <= p.end;
  (data.goons || []).forEach((g) => { if (g.src?.k === 'disc' && inDay(g.day)) { const x = get(g.src); x.goons++; x.last = Math.max(x.last, g.at || 0); } });
  (data.horny || []).forEach((h) => { if (h.src?.k === 'disc' && inDay(h.day)) { const x = get(h.src); x.horny++; x.last = Math.max(x.last, h.at || 0); } });
  const items = [...map.values()].sort((a, b) => b.last - a.last);
  const sum = (f) => items.reduce((n, x) => n + f(x), 0);
  return { n: items.length, likes: sum((x) => (x.liked ? 1 : 0)), reacts: sum((x) => (x.emo ? 1 : 0)), goons: sum((x) => x.goons), horny: sum((x) => x.horny), items };
}
function reviewDiscHtml(d) {
  if (!d?.n) return '';
  const counts = [d.likes && `❤️ ${d.likes}`, d.reacts && `😈 ${d.reacts}`, d.goons && `💦 ${d.goons}`, d.horny && `🥵 ${d.horny}`].filter(Boolean).join(' · ');
  const tiles = more(d.items.map((x, i) => {
      const u = /^https:\/\//.test(x.poster) ? x.poster : '';
      const badges = [x.liked && '❤️', x.emo, x.goons && (x.goons > 1 ? `💦${x.goons}` : '💦'), x.horny && (x.horny > 1 ? `🥵${x.horny}` : '🥵')].filter(Boolean).join('');
      return `<button type="button" class="rv-disc-t" data-rvdisc="${i}" aria-label="GIF${x.user ? ` von @${esc(x.user)}` : ''} ansehen">${u ? `<img src="${esc(u)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : '<span>🔥</span>'}<i>${esc(badges)}</i></button>`;
    }), 8, 'rv-disc');
  return `<div class="rv-disc">
    <div class="row between"><b>🔥 Entdecken</b><span class="small muted">${plural(d.n, 'Beitrag', 'Beiträge')}</span></div>
    <p class="small muted">${esc(counts)}</p>
    <div class="rv-disc-grid ${tiles.cls}">${tiles.html}</div>${tiles.btn}
    <div class="rv-disc-view" hidden></div>
  </div>`;
}
function bindReviewDisc(r) {
  const box = $('.rv-disc', $dialog);
  if (!box || !r.disc) return;
  const view = $('.rv-disc-view', box);
  let cur = -1;
  box.addEventListener('click', (e) => {
    const t = e.target.closest('[data-rvdisc]');
    if (!t) return;
    const i = Number(t.dataset.rvdisc), x = r.disc.items[i];
    $$('.rv-disc-t.on', box).forEach((b) => b.classList.remove('on'));
    view.querySelector('video')?.pause();
    if (cur === i || !x) { cur = -1; view.hidden = true; view.innerHTML = ''; return; }
    cur = i; t.classList.add('on');
    const what = [x.liked && '❤️ Herz gegeben', x.emo && `${x.emo} reagiert`, x.goons && `💦 ${plural(x.goons, 'Goon-Session', 'Goon-Sessions')}`, x.horny && `🥵 ${plural(x.horny, 'Horny-Moment', 'Horny-Momente')}`].filter(Boolean).join(' · ');
    view.hidden = false;
    view.innerHTML = `${/^https:\/\/media\.redgifs\.com\//.test(x.sd) ? `<video src="${esc(x.sd)}" ${x.poster ? `poster="${esc(x.poster)}"` : ''} autoplay loop muted playsinline webkit-playsinline controls disablepictureinpicture controlslist="nodownload"></video>` : '<p>Dieses GIF ist nicht mehr verfügbar 😕</p>'}
      <div class="rv-disc-cap">${x.user ? `<b>@${esc(x.user)}</b>` : ''}<span>${esc(what)}</span></div>`;
    const v = view.querySelector('video');
    if (v) v.onerror = () => { v.outerHTML = '<p>Dieses GIF ist nicht mehr verfügbar 😕</p>'; };
    view.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}
/** Design fürs Rückblick-Bild wählen, groß ansehen, dann teilen oder speichern */
function openCardPicker(r) {
  const dlg = $('.dlg.review', $dialog);
  if (!dlg || $('.rv-picker', dlg)) return;
  let theme = themeById(LS.get('cardTheme', 'nacht')).id, file = null, bigUrl = '', seq = 0;
  const box = document.createElement('div');
  box.className = 'rv-picker';
  box.innerHTML = `<div class="rv-pick-h"><b>Design wählen</b><button type="button" class="icon-btn" data-x aria-label="Schließen">✕</button></div>
    <div class="rv-pick-row" role="radiogroup" aria-label="Designs">${CARD_THEMES.map((t) => `<button type="button" class="rv-th ${t.id === theme ? 'on' : ''}" data-theme="${t.id}" role="radio" aria-checked="${t.id === theme}"><span class="rv-th-img"><span class="spinner"></span></span><span class="rv-th-name">${t.icon} ${esc(t.name)}</span></button>`).join('')}</div>
    <div class="rv-pick-big"><div class="spinner"></div></div>
    <div class="actions"><button type="button" class="btn" id="rvGo" disabled>Bild wird erstellt …</button></div>`;
  dlg.insertBefore(box, $('.actions', dlg));
  box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const go = $('#rvGo', box);
  // kleine Vorschauen aller Designs
  CARD_THEMES.forEach((t) => renderReviewCard(r, { theme: t.id, scale: 0.22, type: 'image/jpeg' }).then((b) => {
    const el = $(`[data-theme="${t.id}"] .rv-th-img`, box);
    if (b && el) el.innerHTML = `<img alt="" src="${URL.createObjectURL(b)}">`;
  }));
  // großes Bild im gewählten Design (fertig, bevor man auf Teilen tippt – sonst blockiert Safari das Teilen-Menü)
  const build = async () => {
    const my = ++seq;
    file = null; go.disabled = true; go.textContent = 'Bild wird erstellt …';
    const blob = await renderReviewCard(r, { theme });
    if (my !== seq || !blob || !box.isConnected) return;
    file = new File([blob], `CleverGoon-Rueckblick-${r.key}-${theme}.png`, { type: 'image/png' });
    if (bigUrl) URL.revokeObjectURL(bigUrl);
    bigUrl = URL.createObjectURL(blob);
    $('.rv-pick-big', box).innerHTML = `<img alt="Rückblick als Bild" src="${bigUrl}">`;
    go.disabled = false;
    go.textContent = navigator.canShare?.({ files: [file] }) ? '📤 Teilen oder speichern' : '📥 Bild speichern';
  };
  box.addEventListener('click', (e) => {
    if (e.target.closest('[data-x]')) { box.remove(); return; }
    const th = e.target.closest('[data-theme]');
    if (th && th.dataset.theme !== theme) {
      theme = th.dataset.theme; LS.set('cardTheme', theme);
      $$('[data-theme]', box).forEach((x) => { x.classList.toggle('on', x === th); x.setAttribute('aria-checked', String(x === th)); });
      build();
    }
  });
  go.onclick = () => {
    if (!file) return;
    const title = r.kind === 'year' ? `Mein Jahresrückblick ${r.key}` : r.kind === 'week' ? `Mein Wochenrückblick ${r.label}` : `Mein Monatsrückblick ${r.label}`;
    if (navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file], title }).catch((e) => { if (e?.name !== 'AbortError') downloadFile(file); });
    } else downloadFile(file);
  };
  build();
}
function downloadFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('📥 Bild gespeichert');
}
function reviewHtml(r, fresh) {
  const v = r.verdict, year = r.kind === 'year', week = r.kind === 'week';
  const num = (n) => Number(n || 0).toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const pct = (x) => (x === null ? '–' : `${Math.round(x * 100)} %`);
  const stats = [
    ['💦', num(r.total), 'Goon-Sessions'], ['📊', num(r.perWeek), 'pro Woche im Schnitt'],
    ['📅', num(r.activeDays), 'Tage mit Session'], ['🌿', num(r.pauseDays), 'Tage ohne Session'],
    ['🔥', num(r.bestStreak), 'Tage längste Serie'], ['🌱', num(r.bestPause), 'Tage längste Pause'],
    ['💪', num(r.horny), 'horny, aber stark geblieben'], ['📌', r.maxDay ? `${r.maxDay[1]}×` : '–', r.maxDay ? `Rekord am ${fmtDayLong(r.maxDay[0]).replace(/ \d{4}$/, '')}` : 'Rekord an einem Tag'],
  ];
  const facts = [
    r.topFeeling && ['Häufigstes Gefühl danach', `${r.topFeeling[0]} (${r.topFeeling[1]}×)`],
    r.topTrigger && ['Häufigster Auslöser', `${r.topTrigger[0]} (${r.topTrigger[1]}×)`],
    r.orgasmShare !== null && ['Mit Orgasmus', pct(r.orgasmShare)],
    r.topWeekday && ['Häufigster Wochentag', r.topWeekday[0]],
    r.topPart && ['Häufigste Tageszeit', r.topPart[0]],
    r.prevTotal !== null && [year ? 'Im Vorjahr' : week ? 'In der Vorwoche' : 'Im Vormonat', plural(r.prevTotal, 'Goon-Session', 'Goon-Sessions')],
  ].filter(Boolean);
  const maxM = year ? Math.max(1, ...r.byMonth) : 1;
  const MON = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  return `<div class="dlg review">
    <div class="rv-head"><span class="eyebrow">${year ? '🎆 Jahresrückblick' : week ? '📆 Wochenrückblick' : '🗓️ Monatsrückblick'}</span><h3>${esc(year ? `Dein Jahr ${r.key.slice(0, 4)}` : week ? r.range : r.label)}</h3>
      ${r.running ? `<p class="small muted">Stand heute, ${esc(fmtDayLong(r.today))}. Die Woche läuft noch.</p>` : ''}
      ${fresh ? '<p class="small muted">Neu für dich. Du findest jeden Rückblick später im Profil unter „Rückblicke“.</p>' : ''}</div>
    <div class="rv-verdict lv-${v.level}"><span class="rv-vico">${v.icon}</span><div><b>${esc(v.title)}</b><p>${esc(v.text)}</p></div></div>
    ${v.tips.length ? `<ul class="rv-tips">${v.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    <div class="stats rv-stats">${stats.map(([i, n, l]) => `<div class="card stat"><b>${i} ${esc(String(n))}</b><span>${esc(l)}</span></div>`).join('')}</div>
    ${week ? `<div class="rv-chart" aria-label="Goon-Sessions pro Tag">${r.byDay.map((n, i) => `<div class="rv-bar"><span class="n">${n || ''}</span><i style="height:${Math.round((n / Math.max(1, ...r.byDay)) * 100)}%"></i><span class="m">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][i]}</span></div>`).join('')}</div>` : ''}
    ${year ? `<div class="rv-chart" aria-label="Goon-Sessions pro Monat">${r.byMonth.map((n, i) => `<div class="rv-bar"><span class="n">${n || ''}</span><i style="height:${Math.round((n / maxM) * 100)}%"></i><span class="m">${MON[i]}</span></div>`).join('')}</div>` : ''}
    ${reviewDiscHtml(r.disc)}
    ${facts.length ? `<div class="card rv-facts">${facts.map(([l, x]) => `<div class="rv-fact"><span>${esc(l)}</span><b>${esc(x)}</b></div>`).join('')}</div>` : ''}
    <p class="small muted rv-note">Es gibt keine feste Grenze, ab der Goonen ungesund ist. Entscheidend ist, ob es dir guttut. Die Bilanz ist ein Richtwert.</p>
    <div class="actions"><button type="button" class="btn ghost" id="rvClose">Schließen</button><button type="button" class="btn" id="rvShare">📸 Als Bild teilen</button></div>
  </div>`;
}

const shiftMonth = (m, by) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function openDaySessions(day) {
  const list = S.goons.filter((g) => g.day === day);
  const hl = S.horny.filter((h) => h.day === day).sort((a, b) => a.at - b.at);
  if (!list.length && !hl.length) return;
  const tm = (at) => dfmt(new Date(at), { hour: '2-digit', minute: '2-digit' });
  const [y, m, d] = day.split('-').map(Number);
  const title = dfmt(new Date(y, m - 1, d), { weekday: 'long', day: 'numeric', month: 'long' });
  closeDialog();
  $dialog.innerHTML = `<div class="dlg">
    <div><h3>${esc(title)}</h3><p class="small muted" style="margin-top:4px">${[list.length ? plural(list.length, 'Goon-Session', 'Goon-Sessions') : 'Keine Goon-Session', hl.length ? plural(hl.length, 'Horny-Moment', 'Horny-Momente') : ''].filter(Boolean).join(' · ')}</p></div>
    ${list.length ? `<div class="card list">${list.map((g) => `<div class="item tap" data-daysess="${g.id}"><div class="grow"><div class="name">${tm(g.at)} Uhr</div>
      ${sessionChips(g.details, { withVis: true, photo: g.hasPhoto, video: g.hasVideo }) || '<div class="sub">Keine Details – tippen zum Ergänzen</div>'}</div>${srcMini(g.src)}<span class="chev">›</span></div>`).join('')}</div>` : ''}
    ${hl.length ? `<span class="field-label">🥵 Horny, aber nicht gegoont</span><div class="card list">${hl.map((h) => `<div class="item"><div class="grow stack" style="gap:6px"><div><div class="name">${tm(h.at)} Uhr</div><div class="sub">${h.src?.id ? 'Bei diesem Beitrag' : 'Stark geblieben 💪'}</div></div>${srcHtml(h.src)}</div>
      <button type="button" class="btn sm ghost" data-delhorny="${h.id}" aria-label="Horny-Moment löschen">🗑️</button></div>`).join('')}</div>` : ''}
    <div class="actions"><button type="button" class="btn ghost" id="dayClose">Schließen</button></div>
  </div>`;
  $$('[data-daysess]', $dialog).forEach((el) => el.onclick = () => { const g = S.goons.find((x) => x.id === el.dataset.daysess); if (g) openSessionDetails(g); });
  $$('[data-delhorny]', $dialog).forEach((el) => el.onclick = async () => {
    el.disabled = true;
    try { await db.deleteHorny(S.user.uid, el.dataset.delhorny); toast('Horny-Moment gelöscht'); el.closest('.item')?.remove(); }
    catch (e) { console.error(e); el.disabled = false; toast('Das hat nicht geklappt.'); }
  });
  $('#dayClose', $dialog).onclick = () => closeDialog();
  $dialog.onclose = null;
  openDialog();
}

/* ── CleverGoon teilen: Link zur App, der den eigenen Benutzernamen gleich in die Buddy-Suche einträgt ── */
const canShare = () => typeof navigator.share === 'function';
function appLink() {
  const base = location.origin + location.pathname.replace(/index\.html$/, '');
  return `${base}?buddy=${encodeURIComponent(S.me?.username || '')}`;
}
async function shareApp() {
  haptic(8);
  try {
    await navigator.share({ title: 'CleverGoon', text: `Komm zu CleverGoon 💦 Such mich als @${S.me.username} und werde mein Goon Buddy!`, url: appLink() });
  } catch (e) { if (e?.name !== 'AbortError') copyAppLink(); }
}
async function copyAppLink() {
  haptic(8);
  try { await navigator.clipboard.writeText(appLink()); toast('🔗 Link kopiert – schick ihn deinen Freunden'); }
  catch { prompt('Link zu CleverGoon:', appLink()); }
}
// Über einen geteilten Link geöffnet (…?buddy=name): merken, Adresse aufräumen, nach der Anmeldung in die Buddy-Suche
try {
  const u = new URL(location.href);
  const b = (u.searchParams.get('buddy') || '').trim().toLowerCase();
  if (b) {
    if (/^[a-z0-9_.]{3,20}$/.test(b)) LS.set('pendingBuddy', b);
    u.searchParams.delete('buddy');
    history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
  }
} catch { /* egal */ }
function openPendingBuddy(tries = 0) {
  const name = LS.get('pendingBuddy', '');
  if (!name || !S.user) return;
  if (!S.me) { if (tries < 20) setTimeout(() => openPendingBuddy(tries + 1), 500); return; }
  try { localStorage.removeItem('cg.pendingBuddy'); } catch { /* egal */ }
  if (name === String(S.me.username || '').toLowerCase()) return; // eigener Link
  switchTab('buddies');
  setTimeout(() => {
    const input = $('#search');
    if (!input) return;
    input.value = name;
    input.dispatchEvent(new Event('input'));
  }, 450);
}

/* ── Hilfe & Infos: warum CleverGoon helfen kann und wo es Hilfe gibt ── */
const HELP_WHY = [
  ['👀', 'Sichtbar machen statt verdrängen', 'Jede Goon-Session wird mit einem Tipp festgehalten. Verlauf und Monatsansicht zeigen schwarz auf weiß, wie oft es wirklich passiert – viele unterschätzen das. Sich selbst zu beobachten ist ein bewährter erster Schritt, um ein Verhalten zu verändern.'],
  ['🎯', 'Auslöser erkennen', 'Halte fest, was dich dazu gebracht hat – Langeweile, Stress, Einsamkeit, Gewohnheit oder etwas Gesehenes. Mit der Zeit erkennst du Muster. Wer seine Auslöser kennt, kann gezielt gegensteuern: Sport, ein Spaziergang, ein Anruf bei einem Freund oder das Handy außer Reichweite.'],
  ['🪞', 'Ehrlich auf das Gefühl danach schauen', 'Wie fühlst du dich danach – entspannt, leer, müde oder mit schlechtem Gewissen? Fühlt es sich oft schlecht an, ist das ein wichtiges Signal. Deine früheren Antworten machen das greifbar.'],
  ['🌿', 'Pausen sichtbar belohnen', 'Die Pause-Streak zählt die Tage seit deiner letzten Goon-Session, der Pause-Rekord zeigt deine längste Pause. So wird jeder Tag ohne Goon-Session zu einem kleinen Erfolg.'],
  ['🧘', 'Regelmäßige Erinnerung an Pausen', 'Nach jeder 5. Goon-Session erinnert dich CleverGoon an eine Goon-Pause. Das unterbricht den Autopiloten und gibt dir einen Moment zum Nachdenken.'],
  ['🫂', 'Nicht allein damit sein', 'Mit deinen Goon Buddys könnt ihr euch gegenseitig begleiten und bei euren Pause-Streaks anfeuern. Offen über ein Tabuthema zu sprechen nimmt Scham und Druck.'],
  ['🆘', 'Goon-Hilfe statt endlosem Scrollen', 'Statt allein stundenlang durch Pornos zu scrollen, fragst du im Privatchat einen echten Menschen, dem du vertraust. Die Goon-Hilfe ist bewusst begrenzt. Ein Bild oder Video, nur einmal ansehbar, danach ist es weg. Kein endloser Nachschub, der dich weiter hineinzieht. Und schon das Anfragen ist ein kurzer Moment zum Innehalten. Dein Buddy kann auch ablehnen und dir stattdessen schreiben, dass du stark bleiben sollst.'],
  ['🔞', 'GoonHub, bewusst statt endlos', 'Große Pornoseiten sind darauf ausgelegt, dass du nicht mehr aufhörst, mit endlosem und immer extremerem Nachschub. Der GoonHub ist bewusst kleiner. Unter Buddys siehst du nur, was echte Freunde posten, statt anonymer Masse. Entdecken zeigt eine überschaubare Auswahl der besten GIFs der Woche, ohne KI-Fakes, und du legst vorher fest, was du sehen willst, statt dich treiben zu lassen. Deine Streak, Pause-Streak und der Horny-Knopf sind gleich nebenan, so behältst du deine Zahlen im Blick. Und wenn du eine Pause willst, schaltest du den GoonHub unter Profil › Inhalte einfach ganz ab.'],
  ['❤️‍🔥', 'Echte Nähe statt Bildschirm', 'Sex mit einem echten Menschen ist etwas anderes als allein vor Pornos. Mit den Tags hältst du nur für dich fest, wen du heiß findest und mit wem du dir Sex oder einen Blowjob vorstellen kannst. Das hilft dir, ehrlich zu dir selbst zu sein. Im Chat kannst du dann ein Treffen vorschlagen. Jede Einladung lässt sich ohne Begründung ablehnen, denn es zählt nur ein klares Ja von beiden. Achtet auf Einvernehmen und Safer Sex.'],
  ['💪', 'Stark bleiben zählt', 'Mit dem Knopf „Horny“ hältst du fest, wenn du Lust hattest, aber widerstanden hast. So siehst du nicht nur deine Goon-Sessions, sondern auch jedes Mal, wenn du stark geblieben bist.'],
  ['🔒', 'Privatsphäre schützt die Ehrlichkeit', 'Alle Angaben sind standardmäßig privat und einzeln einstellbar. Nur wer sich sicher fühlt, trägt ehrlich ein – und nur ehrliche Einträge helfen.'],
];
function openHelp(which) {
  closeDialog();
  const why = which === 'why';
  $dialog.innerHTML = `<div class="dlg help">
    <div><h3>${why ? 'Wie CleverGoon helfen kann' : 'Hilfe holen'}</h3>
      <p class="small muted" style="margin-top:4px">${why ? 'CleverGoon wertet nicht und verbietet nichts. Die App macht sichtbar, was sonst im Verborgenen bleibt.' : 'Wenn Selbstbefriedigung deinen Alltag, deine Beziehungen, deine Arbeit oder dein Wohlbefinden belastet und du es allein nicht in den Griff bekommst: Hol dir Unterstützung. Das ist keine Schwäche.'}</p></div>
    ${why ? `<div class="help-points">${HELP_WHY.map(([i, t, x]) => `<div class="help-pt"><span class="help-ico">${i}</span><div><b>${t}</b><p class="small muted">${x}</p></div></div>`).join('')}</div>
      <p class="small help-note">CleverGoon ersetzt keine Therapie. <button type="button" class="link" id="helpGo">Wo es Hilfe gibt ›</button></p>`
    : `<div class="help-points">
        <div class="help-pt"><span class="help-ico">☎️</span><div><b>TelefonSeelsorge – anonym, kostenlos, rund um die Uhr</b>
          <p class="small muted">In Deutschland erreichbar unter:</p>
          <div class="help-calls"><a class="btn sm" href="tel:08001110111">📞 0800 111 0 111</a><a class="btn sm" href="tel:08001110222">📞 0800 111 0 222</a></div></div></div>
        <div class="help-pt"><span class="help-ico">🩺</span><div><b>Hausärztin oder Hausarzt</b><p class="small muted">Ein guter erster Ansprechpartner, der mit dir besprechen kann, welche Hilfe zu dir passt.</p></div></div>
        <div class="help-pt"><span class="help-ico">🧠</span><div><b>Psychotherapie</b><p class="small muted">Psychotherapeutinnen und Psychotherapeuten helfen dabei, zwanghaftes Verhalten zu verstehen und zu verändern. Eine Überweisung brauchst du dafür nicht – du kannst direkt einen Termin für eine Sprechstunde vereinbaren.</p></div></div>
        <div class="help-pt"><span class="help-ico">🏠</span><div><b>Suchtberatungsstelle</b><p class="small muted">Beratungsstellen in deiner Nähe helfen kostenlos und vertraulich weiter.</p></div></div>
        <div class="help-pt"><span class="help-ico">👥</span><div><b>Selbsthilfegruppe</b><p class="small muted">Sich mit anderen auszutauschen, denen es genauso geht, kann sehr entlasten.</p></div></div>
      </div>`}
    <div class="actions"><button type="button" class="btn ghost" id="helpClose">Schließen</button></div>
  </div>`;
  $('#helpClose', $dialog).onclick = () => closeDialog();
  $('#helpGo', $dialog)?.addEventListener('click', () => openHelp('support'));
  $dialog.onclose = null;
  openDialog();
}

function viewProfile() {
  const today = dayKey();
  const st = S.me.stats || {};
  const perDay = {};
  S.goons.forEach((g) => { perDay[g.day] = (perDay[g.day] || 0) + 1; });
  const weekStart = addDays(today, -6);
  const thisWeek = S.goons.filter((g) => g.day >= weekStart).length;
  const activeDays = Object.keys(perDay).length;

  // Kalender der letzten 17 Wochen, Spalten = Wochen (Mo–So)
  const dow = (new Date().getDay() + 6) % 7; // 0 = Montag
  const first = addDays(today, -(16 * 7 + dow));
  const cells = Array.from({ length: 17 * 7 }, (_, i) => {
    const d = addDays(first, i);
    const n = perDay[d] || 0;
    const l = n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : 3;
    return `<i data-l="${l}" class="${d > today ? 'future' : ''}" title="${fmtDate(d)}: ${n}×"></i>`;
  }).join('');

  return `
    ${header('Du', 'Profil')}
    <section class="card profile-hero">
      ${avatar(S.me, 'xl')}
      <div class="ph-name">${esc(S.me.displayName || S.me.username)}</div>
      <div class="ph-sub">@${esc(S.me.username)}${S.priv.pronouns ? ` · ${esc(S.priv.pronouns)}` : ''}</div>
      <div class="ph-status">${presenceText(S.user.uid)}</div>
      ${factsHtml(S.priv, true)}
      ${S.body?.photo && nsfwOn() ? `<div class="body-photo"><img src="${S.body.photo}" alt="Dein Körperbild"><span class="fv ${S.body.pub ? 'pub' : ''}">${S.body.pub ? '🌍 Körperbild für Buddys ab 18' : '🔒 Körperbild privat'}</span></div>` : ''}
      <button class="btn ghost sm" id="editProfile" type="button">✏️ Profil bearbeiten</button>
    </section>
    <section class="stats">
      <div class="card stat"><b>${streakIce(st, today) ? '🧊' : '🔥'} ${liveStreak(st, today)}</b><span>${streakIce(st, today) ? `Streak auf Eis seit ${plural(streakIce(st, today), 'Tag', 'Tagen')}` : 'Aktuelle Streak'}</span></div>
      <div class="card stat"><b>🧊 ${iceDaysTotal(S.goons.map((g) => g.day), today)}</b><span>Tage auf Eis insgesamt</span></div>
      <div class="card stat"><b>🏆 ${st.best || 0}</b><span>Längste Streak</span></div>
      <div class="card stat"><b>💦 ${st.total || 0}</b><span>Goon-Sessions insgesamt</span></div>
      <div class="card stat"><b>📅 ${thisWeek}</b><span>Letzte 7 Tage</span></div>
      <div class="card stat"><b>🌿 ${livePause(st, today)}</b><span>Aktuelle Pause (Tage)</span></div>
      <div class="card stat"><b>🌱 ${myBestPause(st, today)}</b><span>Längste Pause (Tage)</span></div>
      <div class="card stat tap" id="hornyList" role="button" tabindex="0" aria-label="Horny-Momente an Beiträgen ansehen"><b>🥵 ${S.horny.length}</b><span>Horny, aber nicht gegoont ›</span></div>
      <div class="card stat"><b>🥵 ${S.horny.filter((h) => h.day >= weekStart).length}</b><span>Horny-Momente (7 Tage)</span></div>
    </section>
    <section class="card stack"><div class="row between"><b>Verlauf</b><span class="muted small">${plural(activeDays, 'aktiver Tag', 'aktive Tage')}</span></div><div class="heat">${cells}</div>${monthCal(perDay, today)}</section>

    ${reviewsSection(today)}

    <h2 class="section-title">Letzte Goon-Sessions</h2>
    ${(() => { const m = more(S.goons.slice(0, 60).map((g) => `<div class="item tap" data-sess="${g.id}"><div class="grow"><div class="name">${whenLabel(g.at)}</div>
        ${sessionChips(g.details, { withVis: true, photo: g.hasPhoto, video: g.hasVideo }) || '<div class="sub">Keine Details – tippen zum Ergänzen</div>'}</div>${srcMini(g.src)}<span class="chev">›</span></div>`), 8, 'prof-sess');
      return `<section class="card list ${m.cls}">${m.html || '<div class="empty"><span class="big">💦</span>Noch keine Goon-Sessions.</div>'}</section>${m.btn}`; })()}

    <h2 class="section-title">CleverGoon teilen</h2>
    <section class="card share-card">
      <div class="share-row"><span class="help-ico">💦</span><div class="grow"><b>Lade deine Freunde ein</b>
        <p class="small muted">Schick ihnen den Link zur App. Wer ihn öffnet, findet dich nach der Anmeldung direkt als @${esc(S.me.username)} in der Buddy-Suche.</p></div></div>
      <div class="share-actions">${canShare() ? '<button class="btn" type="button" id="shareApp">📤 Teilen</button>' : ''}<button class="btn ghost" type="button" id="copyApp">🔗 Link kopieren</button></div>
    </section>

    <h2 class="section-title">Hilfe & Infos</h2>
    <section class="card list help-list">
      <div class="item tap" data-help="why"><span class="help-ico">💙</span><div class="grow"><div class="name">Wie CleverGoon helfen kann</div><div class="sub">Gegen die Sucht nach Selbstbefriedigung</div></div><span class="chev">›</span></div>
      <div class="item tap" data-help="support"><span class="help-ico">🤝</span><div class="grow"><div class="name">Hilfe holen</div><div class="sub">Anlaufstellen, wenn es dich belastet</div></div><span class="chev">›</span></div>
    </section>

    <h2 class="section-title">Mitteilungen</h2>
    ${toggle('pushOnT', '🔔 Mitteilungen', pushOn())}
    ${pushOn() ? `<div class="push-prefs">
      ${toggle('ppBuddies', '💦 Goon-Sessions deiner Buddys', pushPrefs().buddies)}
      ${toggle('ppStreak', '🔥 Streak-Erinnerung um 22 Uhr', pushPrefs().streak)}
      ${toggle('ppDm', '💬 Privatnachrichten', pushPrefs().dm)}
      ${toggle('ppReview', '📊 Rückblicke zum Monatsende', pushPrefs().review)}
      ${toggle('ppNews', '✨ Neues in CleverGoon', pushPrefs().news)}
    </div>` : ''}
    <p class="small muted" style="margin:-6px 6px 0">${isIos() && !isStandalone() ? 'Auf dem iPhone gehen Mitteilungen nur, wenn CleverGoon auf dem Home-Bildschirm liegt (Safari → Teilen → „Zum Home-Bildschirm“).' : 'Private Angaben und Fotos stehen nie in einer Mitteilung – deine Buddys erfahren nur, was du öffentlich stellst.'}</p>

    <h2 class="section-title">Privatsphäre</h2>
    ${toggle('statsPub', '📊 Statistiken für Buddys sichtbar', statsOpen(S.me))}
    <p class="small muted" style="margin:-6px 6px 0">Wenn aus, sehen deine Buddys weder Streak, Pause und Zahlen noch deinen Kalender, deine Goon-Sessions und Horny-Momente. Gemeinsame Ziele zählen weiter.</p>
    ${toggle('presenceOn', '🟢 Online-Status anzeigen', !presenceHidden())}
    <p class="small muted" style="margin:-6px 6px 0">Wenn aus, sehen deine Buddys nicht, ob du gerade online bist oder wann du zuletzt da warst.</p>
    ${toggle('hornyPub', '🥵 Horny-Momente für Buddys sichtbar', hornyPublic())}
    <p class="small muted" style="margin:-6px 6px 0">Wenn aus, sehen deine Buddys nicht, wann und wie oft du horny warst.</p>

    <h2 class="section-title">Inhalte</h2>
    ${toggle('nsfwOn', '🔞 NSFW-Inhalte anzeigen', nsfwOn())}
    <p class="small muted" style="margin:-6px 6px 0">Wenn aus, siehst du weder den GoonHub noch Körperbilder, auch nicht dein eigenes. Du kannst es jederzeit wieder anschalten.</p>

    <h2 class="section-title">Darstellung</h2>
    ${seg([['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']], LS.get('theme', 'auto'), 'theme')}
    <span class="field-label">Farbschema</span>
    ${paletteHtml()}

    <h2 class="section-title">App</h2>
    <section class="card stack">
      <button class="btn ghost block" id="install" ${installPrompt ? '' : 'hidden'}>📲 App installieren</button>
      <p class="muted small">Tipp: Auf dem iPhone in Safari auf „Teilen“ → „Zum Home-Bildschirm“ tippen, dann startet CleverGoon wie eine richtige App.</p>
      <button class="btn danger block" id="logout">Abmelden</button>
    </section>
  `;
}

bind.profile = () => {
  $('#hornyList', $app)?.addEventListener('click', openHornyList);
  $('#hornyList', $app)?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openHornyList(); } });
  $('#editProfile').onclick = openProfileDialog;
  $$('[data-review]', $app).forEach((el) => { el.onclick = () => openReview(el.dataset.review); });
  $$('[data-help]', $app).forEach((el) => el.onclick = () => openHelp(el.dataset.help));
  $('#shareApp')?.addEventListener('click', shareApp);
  $('#copyApp')?.addEventListener('click', copyAppLink);
  $$('[data-calnav]', $app).forEach((b) => b.onclick = () => {
    haptic(6);
    calMonth = shiftMonth(calMonth || dayKey().slice(0, 7), Number(b.dataset.calnav));
    render();
  });
  $$('[data-calday]', $app).forEach((b) => b.onclick = () => openDaySessions(b.dataset.calday));
  $$('[data-sess]', $app).forEach((el) => el.onclick = () => {
    const g = S.goons.find((x) => x.id === el.dataset.sess);
    if (g) openSessionDetails(g);
  });
  $('#pushOnT').onchange = async (e) => {
    const t = e.target; t.disabled = true;
    if (t.checked) { if (!(await enablePush())) t.checked = false; } else await disablePush();
    t.disabled = false; lastHtml = ''; render();
  };
  // Einzelne Mitteilungsarten: Einstellung merken und am Abo dieses Geräts speichern
  for (const [id, key] of [['ppBuddies', 'buddies'], ['ppStreak', 'streak'], ['ppDm', 'dm'], ['ppReview', 'review'], ['ppNews', 'news']]) {
    const el = $('#' + id); if (!el) continue;
    el.onchange = async () => {
      LS.set('pushPrefs', { ...pushPrefs(), [key]: el.checked });
      try { const sub = await currentSubscription(false); if (sub) await db.savePushSub(S.user.uid, sub.toJSON(), pushPrefs()); } catch (e) { console.warn('Mitteilungs-Einstellung', e); }
      haptic(6);
    };
  }
  $('#statsPub').onchange = async (e) => {
    const t = e.target; t.disabled = true;
    try {
      await db.setStatsHidden(S.me, !t.checked, S.me.stats);
      toast(t.checked ? '📊 Deine Buddys sehen jetzt deine Statistiken' : '🔒 Deine Statistiken sind jetzt privat');
    } catch (ex) { console.error(ex); t.checked = !t.checked; toast('Das hat nicht geklappt. Versuch es gleich noch mal.'); }
    t.disabled = false; haptic(6);
  };
  $('#nsfwOn').onchange = async (e) => {
    const t = e.target; t.disabled = true;
    try {
      await db.setNsfw(S.user.uid, t.checked);
      S.priv = { ...S.priv, nsfw: t.checked };
      if (!t.checked) closeHub();
      toast(t.checked ? '🔞 NSFW-Inhalte werden wieder angezeigt' : '🙈 NSFW-Inhalte sind jetzt ausgeblendet');
      render();
    } catch (ex) { console.error(ex); t.checked = !t.checked; toast('Das hat nicht geklappt. Versuch es gleich noch mal.'); }
    t.disabled = false; haptic(6);
  };
  $('#hornyPub').onchange = async (e) => {
    const t = e.target; t.disabled = true;
    try {
      await db.setHornyPublic(S.user.uid, t.checked, S.priv);
      S.priv = { ...S.priv, vis: { ...(S.priv?.vis || {}), horny: t.checked } };
      toast(t.checked ? '🥵 Deine Buddys sehen jetzt, wann du horny warst' : '🙈 Deine Horny-Momente sind jetzt privat');
    } catch (ex) { console.error(ex); t.checked = !t.checked; toast('Das hat nicht geklappt. Versuch es gleich noch mal.'); }
    t.disabled = false; haptic(6);
  };
  $('#presenceOn').onchange = (e) => {
    LS.set('presenceOff', !e.target.checked);
    beat(true);
    toast(e.target.checked ? '🟢 Deine Buddys sehen jetzt, wann du online bist' : '🙈 Dein Online-Status ist jetzt verborgen');
    render();
  };
  $('#logout').onclick = async () => {
    if (await confirmDialog('Abmelden?', 'Du kannst dich jederzeit wieder anmelden.', 'Abmelden')) { await disablePush({ quiet: true }); db.signOut(); }
  };
  $('#install').onclick = async () => { installPrompt?.prompt(); installPrompt = null; render(); };
  bindSeg($app, 'theme', (v) => { LS.set('theme', v); applyTheme(); render(); });
  $$('[data-palette]', $app).forEach((b) => b.onclick = () => { haptic(8); LS.set('palette', b.dataset.palette); applyPalette(); render(); });
  const custom = $('#palCustom');
  custom.oninput = () => { LS.set('accentCustom', custom.value); LS.set('palette', 'custom'); applyPalette(); };
  custom.onchange = () => render();
};

let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (S.tab === 'profile') render(); });

// Um Mitternacht, beim Wechsel der Begrüßung (bzw. beim Zurückkehren in die App) neu zeichnen,
// damit „heute“, Datum und „Guten Morgen/Tag/Abend“ stimmen
let lastDay = dayKey();
let lastGreeting = greeting();
const newDay = () => {
  if (dayKey() !== lastDay || greeting() !== lastGreeting) { lastDay = dayKey(); lastGreeting = greeting(); syncSeason(); syncSnow(); applyPalette(); render(); }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) newDay(); });
setInterval(newDay, 60000);

if ('serviceWorker' in navigator && !EMU) {
  // Neue Version kurz nach dem Start bereit: einmal neu laden, damit Updates sofort ankommen (später nicht mehr, um nicht zu stören)
  const hadSW = !!navigator.serviceWorker.controller, bootAt = Date.now();
  let swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadSW || swReloaded || Date.now() - bootAt > 15000) return;
    swReloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').then((r) => r.update?.()).catch(() => {});
}

start();
