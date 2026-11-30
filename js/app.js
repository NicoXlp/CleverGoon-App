import './compat.js';
import { FIREBASE_CONFIG } from './config.js';
import * as db from './db.js';
import { addDays, dayKey, daysBetween, goalStatus, liveStreak, streakAtRisk, validUsername } from './logic.js';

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
  tab: 'home',
  busy: false,
  search: { q: '', results: [], loading: false },
  authMode: 'login',
  celebrated: new Set(LS.get('celebrated', [])),
  checkShown: -1,    // zuletzt gezeigte Tageszahl am Knopf (für die Einblend-Animation)
};
let unsubs = [];
let unwatchProfiles = () => {};
let unwatchPresence = () => {};
let watchedUids = '';
let dataStarted = false;

// ─── Hilfsfunktionen ──────────────────────────────────────────────────────────

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const haptic = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* egal */ } };
// Persönliche Farbe und Emoji – dieselbe Auswahl wie im Vermietertagebuch
const MEMBER_EMOJIS = ['😀', '😎', '🥰', '🤓', '🦊', '🐼', '🐨', '🦁', '🐸', '🐙', '🦄', '🐝', '🐱', '🐶', '🌻', '🌈', '⭐', '🍕', '☕', '🎸', '👑', '💜', '🌸', '🍀'];
const MEMBER_COLORS = ['#ff6b6b', '#ff922b', '#fcc419', '#51cf66', '#20c997', '#339af0', '#5c7cfa', '#cc5de8', '#f06595', '#868e96'];
const SEXUALITY = { hetero: 'Hetero', schwul: 'Schwul', bi: 'Bi' };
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
function presenceOf(uid) {
  const p = S.presence[uid];
  if (!p || p.hidden || !p.lastSeen) return null;
  return { online: !!p.online && Date.now() - p.lastSeen < PRESENCE_TTL, lastSeen: p.lastSeen };
}
function lastSeenLabel(ts) {
  const diff = Date.now() - ts;
  if (diff < 60e3) return 'gerade eben';
  if (diff < 3600e3) return `vor ${Math.floor(diff / 60e3)} Min.`;
  const t = new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const n = daysBetween(dayKey(ts), dayKey());
  if (n === 0) return `heute um ${t}`;
  if (n === 1) return `gestern um ${t}`;
  return `am ${new Date(ts).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}`;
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
const fmtDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }); };
/** Begrüßung wie im Vermietertagebuch: morgens 5–11 Uhr, tagsüber 11–18 Uhr, abends 18–5 Uhr */
function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return 'Guten Morgen';
  if (h >= 11 && h < 18) return 'Guten Tag';
  return 'Guten Abend';
}
/** Datum lang, z. B. „Montag, 30. November“ */
const fmtLong = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }); };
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
function applyTheme() {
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
      goons: S.goons.slice(0, 400).map((g) => ({ id: g.id, day: g.day, at: g.at })),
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

async function start() {
  if (!CONFIG) return renderSetup();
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
    unsubs.forEach((u) => u()); unsubs = [];
    unwatchProfiles(); unwatchPresence(); watchedUids = ''; dataStarted = false;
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
    unsubs.push(db.watchMe(user.uid, (me) => { const first = !S.me && me; S.me = me; if (first) beat(true); render(); }));
  });
}

/** Läuft, sobald ein Profil existiert (und Firebase bereit ist) */
function startData() {
  if (!S.live || dataStarted) return;
  dataStarted = true;
  const uid = S.user.uid;
  beat(true);
  unsubs.push(
    db.watchPrivate(uid, (d) => { S.priv = d || {}; render(); }),
    db.watchMyGoons(uid, (g) => { S.goons = g; render(); }),
    db.watchFriendships(uid, (f) => { S.friendships = f; syncProfiles(); render(); }),
    db.watchGoals(uid, (g) => { S.goals = g; syncProfiles(); checkCelebrations(); render(); }),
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
  unwatchProfiles = db.watchUsers(uids, (p) => { S.profiles = p; render(); });
  unwatchPresence = db.watchPresence(uids, (p) => { S.presence = p; render(); });
}

function checkCelebrations() {
  for (const g of S.goals) {
    if (S.celebrated.has(g.id)) continue;
    if (goalStatus(g).state === 'done') {
      S.celebrated.add(g.id);
      if (g.createdAt > Date.now() - 1000 * 60 * 60 * 24 * 60) { confetti(); toast(`Ziel geschafft: ${g.title} 🎉`); }
    }
  }
  LS.set('celebrated', [...S.celebrated]);
}

// ─── Bildschirme ohne Anmeldung ──────────────────────────────────────────────

const LOGO = (title) => `<div class="logo"><img src="icons/logo.png?v=2" alt="" width="96" height="96"><h1>${title}</h1>`;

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
  $('#google', form).onclick = async () => {
    err.textContent = '';
    try { await db.signInGoogle(); } catch (ex) { err.textContent = db.authError(ex); }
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
    const incoming = S.friendships.filter((f) => f.status === 'pending' && f.requestedBy !== S.user.uid).length;
    const tb = tabs()[1];
    let b = $('.badge-dot', tb);
    if (incoming) { if (!b) { b = document.createElement('i'); b.className = 'badge-dot'; tb.appendChild(b); } b.textContent = incoming; } else b?.remove();
  };
}
buildTabbar();

const bind = {};

// ── Zuckerguss auf der Glaskugel ──
// Eine einzige durchgehende Form: Decke oben, daraus hervorgehende lange Nasen mit Tropfenbauch,
// die über die Kugel herunterlaufen. Ein gemeinsamer Farbverlauf für alles (userSpaceOnUse),
// damit Decke und Nasen exakt dieselbe Farbe haben. Steht still – schont den Akku.
// Koordinaten: Kugel = Kreis (100|100), Radius 100.
const GLAZE = `<svg class="glaze" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
  <defs>
    <clipPath id="gzClip"><circle cx="100" cy="100" r="100"/></clipPath>
    <linearGradient id="gzFill" gradientUnits="userSpaceOnUse" x1="60" y1="0" x2="90" y2="150">
      <stop offset="0" stop-color="#fffdf9"/><stop offset=".5" stop-color="#fbf2e3"/><stop offset="1" stop-color="#efdfc6"/>
    </linearGradient>
    <radialGradient id="gzShine" cx=".35" cy=".25" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <filter id="gzShadow" x="-15%" y="-15%" width="130%" height="140%"><feDropShadow dx="0" dy="2.4" stdDeviation="2.2" flood-color="#1b0f05" flood-opacity=".3"/></filter>
  </defs>
  <g filter="url(#gzShadow)">
    <path clip-path="url(#gzClip)" fill="url(#gzFill)" d="M-6 -6H206V67.1L200.5 71.9C196 71.9 195 76.4 195 81.9C194.3 85.2 194.3 89.2 195.9 94.4A4.9 4.9 0 0 1 186.1 94.4C187.7 89.2 187.7 85.2 187 81.9C187 76.4 186 71.4 181.5 71.4L182 71.5C177.5 71.5 176.5 74.5 176.5 80C175.8 93.2 175.8 105.8 177.4 113A6.4 6.4 0 0 1 164.6 113C166.2 105.8 166.2 93.2 165.5 80C165.5 74.5 164.5 68.6 160 68.6L157 65.9C152.5 65.9 151.5 62.7 151.5 68.2C150.8 93.1 150.8 117.8 152.4 126.2A7.4 7.4 0 0 1 137.6 126.2C139.2 117.8 139.2 93.1 138.5 68.2C138.5 62.7 137.5 65.2 133 65.2L127.5 65.1C123 65.1 122 67.9 122 73.4C121.3 82.1 121.3 90.4 122.9 96.9A5.9 5.9 0 0 1 111.1 96.9C112.7 90.4 112.7 82.1 112 73.4C112 67.9 111 74 106.5 74L103.5 75.6C99 75.6 98 74.7 98 80.2C97.3 97 97.3 112.9 98.9 120.7A6.9 6.9 0 0 1 85.1 120.7C86.7 112.9 86.7 97 86 80.2C86 74.7 85 69.7 80.5 69.7L76 70.1C71.5 70.1 70.5 68.2 70.5 73.7C69.8 79.7 69.8 85.9 71.4 91.7A5.4 5.4 0 0 1 60.6 91.7C62.2 85.9 62.2 79.7 61.5 73.7C61.5 68.2 60.5 59.8 56 59.8L53 59.7C48.5 59.7 47.5 68.1 47.5 73.6C46.8 95.8 46.8 117.2 48.4 125.6A7.4 7.4 0 0 1 33.6 125.6C35.2 117.2 35.2 95.8 34.5 73.6C34.5 68.1 33.5 67.3 29 67.3L26.5 67.4C22 67.4 21 74.9 21 80.4C20.3 90 20.3 99.4 21.9 105.9A5.9 5.9 0 0 1 10.1 105.9C11.7 99.4 11.7 90 11 80.4C11 74.9 10 76.1 5.5 76.1L1.7 74.2L-2.2 71.4L-6 68.9Z"/>
  </g>
  <ellipse cx="68" cy="26" rx="36" ry="12" fill="url(#gzShine)" transform="rotate(-14 68 26)"/>
  <g fill="#fff" opacity=".75"><ellipse cx="13.6" cy="105.4" rx="1.5" ry="2.7"/><ellipse cx="38" cy="125.1" rx="1.9" ry="3.3"/><ellipse cx="63.8" cy="91.2" rx="1.4" ry="2.4"/><ellipse cx="89.2" cy="120.2" rx="1.8" ry="3.1"/><ellipse cx="114.6" cy="96.4" rx="1.5" ry="2.7"/><ellipse cx="142" cy="125.7" rx="1.9" ry="3.3"/><ellipse cx="168.4" cy="112.5" rx="1.7" ry="2.9"/><ellipse cx="189" cy="93.9" rx="1.3" ry="2.2"/></g>
</svg>`;

// ── Start: der Knopf ──
function viewHome() {
  const today = dayKey();
  const st = S.me.stats || {};
  const streak = liveStreak(st, today);
  const doneToday = st.lastDay === today;
  const todayCount = S.goons.filter((g) => g.day === today).length;
  const days = new Set(S.goons.map((g) => g.day));
  const buddies = acceptedBuddies();
  const buddiesToday = buddies.filter((u) => profile(u).stats?.lastDay === today).length;

  let hint;
  if (doneToday) hint = `<div class="hint ok">Heute bist du dabei ✓</div>`;
  else if (streakAtRisk(st, today)) hint = `<div class="hint warn">Leg heute eine Goon-Session an, sonst ist deine Streak weg!</div>`;
  else hint = `<div class="hint muted">Leg eine Goon-Session an und starte eine neue Streak.</div>`;

  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((d) => `
    <div class="d ${d === today ? 'today' : ''}"><div class="c ${days.has(d) ? 'on' : ''}">${days.has(d) ? '🔥' : ''}</div>${d === today ? 'Heute' : weekday(d)}</div>`).join('');

  const activeGoals = S.goals.filter((g) => goalStatus(g, today).state === 'active');
  return `
    ${header(fmtLong(today), `${greeting()}, ${esc(S.me.displayName || S.me.username)} 👋`, `<button class="me-btn" type="button" data-go="profile" aria-label="Profil">${avatar(S.me)}</button>`)}
    <section class="goon-wrap">
      <div class="goon-stage" id="goonStage">
        <div class="goon-glow"></div>
        <div class="goon-orbit"></div>
        <span class="goon-wave"></span><span class="goon-wave w2"></span>
        <button class="goon" id="goonBtn" type="button" ${S.busy ? 'disabled' : ''} >${GLAZE}<span class="g-label">Neue<br>Goon-Session</span></button>
        ${todayCount ? `<span class="goon-check" aria-label="Heute ${plural(todayCount, 'Goon-Session', 'Goon-Sessions')}">✓${todayCount > 1 ? ` ${todayCount}×` : ''}</span>` : ''}
      </div>
      <div class="today-count">Heute: <b>${todayCount}×</b> · Insgesamt: <b>${st.total || 0}×</b></div>
    </section>
    <section class="card streak">
      <div class="flame ${streak ? '' : 'off'}">🔥</div>
      <div class="grow"><div class="row" style="gap:8px;align-items:baseline"><span class="num">${streak}</span><span class="lbl">${streak === 1 ? 'Tag' : 'Tage'} Streak</span></div>
        <div class="lbl">Rekord: ${plural(st.best || 0, 'Tag', 'Tage')}</div>${hint}</div>
    </section>
    <section class="card"><div class="week">${week}</div></section>
    ${buddies.length ? `<section class="card link row" data-go="buddies">
        <div class="avatars">${buddies.slice(0, 5).map((u) => avatar(profile(u), 'sm')).join('')}</div>
        <div class="grow small"><b>${buddiesToday} von ${buddies.length}</b> ${buddies.length === 1 ? 'Buddy war' : 'Buddys waren'} heute schon dabei</div><span class="chev">›</span>
      </section>` : `<section class="card link row" data-go="buddies"><div class="grow small">Noch allein unterwegs? <b>Füg deine Goon Buddys hinzu</b> 🤝</div><span class="chev">›</span></section>`}
    ${activeGoals.length ? `<section class="card link row" data-go="goals"><div class="grow small">🎯 <b>${plural(activeGoals.length, 'aktives Ziel', 'aktive Ziele')}</b> · ${esc(activeGoals[0].title)}${activeGoals.length > 1 ? ' …' : ''}</div><span class="chev">›</span></section>` : ''}
  `;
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
  // Häkchen nur einblenden, wenn sich die Zahl gerade geändert hat
  const n = S.goons.filter((g) => g.day === dayKey()).length;
  if (S.checkShown !== -1 && n !== S.checkShown) $('.goon-check')?.classList.add('new');
  S.checkShown = n;
  $$('[data-go]', $app).forEach((el) => el.onclick = () => switchTab(el.dataset.go));
  const btn = $('#goonBtn');
  btn.onclick = async () => {
    if (S.busy) return;
    S.busy = true;
    btn.disabled = true;
    holdUntil = Date.now() + 1000; // Animation ausspielen lassen, erst danach neu zeichnen
    splash($('#goonStage'));
    haptic(30);
    try {
      const before = liveStreak(S.me.stats);
      const { id, stats } = await db.logGoon(S.me, S.goals);
      const msg = stats.current > before ? `Goon-Session angelegt! 🔥 ${plural(stats.current, 'Tag', 'Tage')} Streak` : 'Goon-Session angelegt! 💦';
      toast(msg, { label: 'Rückgängig', ms: 7000, run: () => undo(id) });
      if (stats.current > 1 && stats.current % 7 === 0 && stats.current > before) confetti();
    } catch (e) {
      console.error(e);
      toast('Das hat nicht geklappt. Versuch es gleich noch mal.');
    } finally {
      // schützt vor versehentlichem Doppeltippen; danach den Knopf sicher wieder freigeben
      setTimeout(() => { S.busy = false; lastHtml = ''; render(); }, 1200);
    }
  };
};

async function undo(id) {
  try { await db.undoGoon(S.user.uid, id); toast('Goon-Session zurückgenommen'); } catch (e) { console.error(e); toast('Rückgängig hat nicht geklappt.'); }
}

// ── Buddys ──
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

function viewBuddies() {
  const me = S.user.uid;
  const today = dayKey();
  const incoming = S.friendships.filter((f) => f.status === 'pending' && f.requestedBy !== me).map((f) => f.users.find((u) => u !== me));
  const outgoing = S.friendships.filter((f) => f.status === 'pending' && f.requestedBy === me).map((f) => f.users.find((u) => u !== me));
  // Rangliste inkl. mir selbst, nach aktueller Streak
  const board = [me, ...acceptedBuddies()].map((u) => ({ u, p: profile(u), s: liveStreak(profile(u).stats, today) }))
    .sort((a, b) => b.s - a.s || (b.p.stats?.total || 0) - (a.p.stats?.total || 0));

  return `
    ${header('Gemeinsam', 'Goon Buddys')}
    <section class="card stack">
      <input class="input" id="search" type="search" enterkeyhint="search" placeholder="Benutzername suchen …" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(S.search.q)}">
      <div id="results">${searchResultsHtml()}</div>
    </section>
    ${incoming.length ? `<h2 class="section-title">Anfragen an dich</h2><section class="card list">${incoming.map((u) => `
      <div class="item tap" data-profile="${u}">${avatar(profile(u))}<div class="grow"><div class="name">${esc(dn(profile(u)))}</div><div class="sub">möchte dein Goon Buddy sein</div></div>
      <button class="btn sm" data-accept="${u}">Annehmen</button><button class="btn sm ghost" data-remove="${u}" data-kind="decline" aria-label="Ablehnen">✕</button></div>`).join('')}</section>` : ''}
    <h2 class="section-title">Rangliste</h2>
    <section class="card list">
      ${board.map((b, i) => `<div class="item tap ${b.u === me ? 'me' : ''}" data-profile="${b.u}"><span class="rank">${i + 1}</span>${avatar(b.p)}
        <div class="grow"><div class="name">${b.u === me ? 'Du' : esc(dn(b.p))}</div>
          <div class="sub">${b.p.stats?.lastDay === today ? '✓ heute dabei' : 'zuletzt ' + ago(b.p.stats?.lastGoonAt)} · ${b.p.stats?.total || 0}× gesamt</div></div>
        <span class="badge flame">🔥 ${b.s}</span>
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
function viewGoals() {
  const today = dayKey();
  const list = S.goals.map((g) => ({ g, st: goalStatus(g, today) })).sort((a, b) => b.g.createdAt - a.g.createdAt);
  const active = list.filter((x) => x.st.state === 'active');
  const past = list.filter((x) => x.st.state !== 'active');
  return `
    ${header('Gemeinsam', 'Goon-Ziele', '<button class="btn sm" id="newGoal">＋ Neues Ziel</button>')}
    ${!list.length ? `<section class="card empty"><span class="big">🎯</span>Noch keine Ziele. Leg ein Ziel an und erreicht es gemeinsam mit euren Buddys!</section>` : ''}
    ${active.map(goalCard).join('')}
    ${past.length ? `<h2 class="section-title">Abgeschlossen</h2>${past.map(goalCard).join('')}` : ''}
  `;
}

function goalCard({ g, st }) {
  const today = dayKey();
  const me = S.user.uid;
  const left = daysBetween(today, g.endDay);
  const state = st.state === 'done' ? '<span class="badge ok">Geschafft 🎉</span>' : st.state === 'failed' ? '<span class="badge bad">Verpasst</span>'
    : `<span class="badge">${left === 0 ? 'letzter Tag' : `noch ${plural(left + 1, 'Tag', 'Tage')}`}</span>`;
  let body;
  if (g.type === 'count') {
    const per = g.members.map((u) => ({ u, n: g.counts?.[u] || 0 })).sort((a, b) => b.n - a.n);
    body = `<div class="row between small"><b>${st.value} / ${st.target} Goon-Sessions</b><span class="muted">${fmtDate(g.startDay)} – ${fmtDate(g.endDay)}</span></div>
      <div class="bar"><i style="width:${st.pct * 100}%"></i></div>
      <div class="muted small">${per.map((x) => `${esc(nameOf(x.u))}: ${x.n}`).join(' · ')}</div>`;
  } else {
    const allDays = Array.from({ length: st.target }, (_, i) => addDays(g.startDay, i));
    const rows = g.members.map((u) => `<div class="r"><span class="who">${esc(nameOf(u))}</span><span class="cells">${allDays.map((d) => {
      const on = (g.days?.[u] || []).includes(d);
      const cls = on ? 'on' : d < today ? 'miss' : '';
      return `<i class="cell ${cls} ${d === today ? 'today' : ''}" title="${fmtDate(d)}"></i>`;
    }).join('')}</span></div>`).join('');
    const open = st.state === 'active' && st.openToday.length ? `<div class="hint warn small">Heute fehlen noch: ${st.openToday.map((u) => esc(nameOf(u))).join(', ')}</div>` : '';
    body = `<div class="row between small"><b>${st.value} / ${plural(st.target, 'Tag', 'Tage')} alle dabei</b><span class="muted">${fmtDate(g.startDay)} – ${fmtDate(g.endDay)}</span></div>
      <div class="bar"><i style="width:${st.pct * 100}%"></i></div><div class="streak-grid">${rows}</div>${open}`;
  }
  return `<section class="card goal ${st.state}">
    <div class="row between"><div class="grow"><h3>${esc(g.title)}</h3><div class="muted small">${g.type === 'count' ? '🔢 Gemeinsame Anzahl' : '🔥 Gemeinsame Streak'}</div></div>${state}</div>
    ${body}
    <div class="row between"><div class="avatars">${g.members.map((u) => avatar(profile(u), 'sm')).join('')}</div>
      ${g.createdBy === me ? `<button class="btn sm link" data-del="${g.id}">Löschen</button>` : `<button class="btn sm link" data-leave="${g.id}">Verlassen</button>`}</div>
  </section>`;
}

bind.goals = () => {
  $('#newGoal').onclick = openGoalDialog;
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

function openGoalDialog() {
  const buddies = acceptedBuddies();
  const f = { type: 'count', title: '', target: 20, days: 7, members: new Set(buddies) };
  const draw = () => {
    const count = f.type === 'count';
    $dialog.innerHTML = `<form class="dlg" id="goalForm" novalidate>
      <h3>Neues Goon-Ziel</h3>
      ${seg([['count', '🔢 Anzahl'], ['streak', '🔥 Streak']], f.type, 'type')}
      <p class="muted small">${count ? 'Alle Goon-Sessions der Teilnehmer zählen zusammen. Schafft ihr die Zahl im Zeitraum?' : 'Jeder Teilnehmer muss jeden Tag mindestens eine Goon-Session anlegen. Fällt einer aus, ist das Ziel verpasst.'}</p>
      <label class="field"><span>Name</span><input class="input" name="title" maxlength="60" placeholder="${count ? 'z. B. 50 Goon-Sessions diese Woche' : 'z. B. Eine Woche durchziehen'}" value="${esc(f.title)}"></label>
      ${count ? `<label class="field"><span>Gemeinsame Anzahl</span><input class="input" name="target" type="number" min="1" max="10000" inputmode="numeric" value="${f.target}"></label>` : ''}
      <div class="stack" style="gap:8px"><span class="field-label">${count ? 'Zeitraum' : 'Wie viele Tage am Stück?'}</span>
        <div class="chips">${[3, 7, 14, 30].map((d) => `<button type="button" class="chip ${f.days === d ? 'on' : ''}" data-days="${d}">${d} Tage</button>`).join('')}</div></div>
      <div class="stack" style="gap:8px"><span class="field-label">Mit wem?</span>
        ${buddies.length ? `<div class="chips">${buddies.map((u) => `<button type="button" class="chip ${f.members.has(u) ? 'on' : ''}" data-member="${u}">@${esc(profile(u).username)}</button>`).join('')}</div>`
          : '<span class="small muted">Du hast noch keine Buddys. Du kannst das Ziel auch erstmal allein starten.</span>'}</div>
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
      const title = f.title.trim() || (count ? `${target} Goon-Sessions in ${f.days} Tagen` : `${f.days} Tage Streak`);
      const startDay = dayKey();
      const members = [S.user.uid, ...[...f.members].filter((u) => buddies.includes(u))];
      const doneToday = members.filter((u) => profile(u).stats?.lastDay === startDay);
      form.querySelector('[type=submit]').disabled = true;
      try {
        await db.createGoal({ title, type: f.type, target, startDay, endDay: addDays(startDay, f.days - 1), members, createdBy: S.user.uid, doneToday });
        $dialog.close();
        toast('Ziel gestartet 🎯');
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
  ].filter(([, , v]) => v);
  if (!rows.length) return own ? '<p class="small muted ph-hint">Noch keine persönlichen Angaben – tipp auf „Profil bearbeiten“.</p>' : '';
  return `<div class="facts">${rows.map(([k, l, v]) => `<div class="fact"><span class="fl">${l}</span><b>${v}</b>${own ? `<span class="fv ${d.vis?.[k] ? 'pub' : ''}">${d.vis?.[k] ? '🌍 öffentlich' : '🔒 privat'}</span>` : ''}</div>`).join('')}</div>`;
}

// ── Profil bearbeiten ──
function openProfileDialog() {
  const me = S.me; const pr = S.priv || {};
  const v = {
    displayName: me.displayName || '', photo: me.photo || null, color: colorOf(me), emoji: me.emoji || '',
    pronouns: pr.pronouns || '', sexuality: pr.sexuality || '', penis: pr.penis ?? '',
    vis: { pronouns: !!pr.vis?.pronouns, sexuality: !!pr.vis?.sexuality, penis: !!pr.vis?.penis },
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

      <div class="err" id="pfErr"></div>
      <div class="actions"><button type="button" class="btn ghost" id="pfCancel">Abbrechen</button><button class="btn" type="submit">Speichern</button></div>
    </form>`;
    const f = $('#profForm', $dialog);
    const keep = () => { v.displayName = f.displayName.value; v.pronouns = f.pronouns.value; v.penis = f.penis.value.trim(); };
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
      const btn = f.querySelector('[type=submit]'); btn.disabled = true; err.textContent = '';
      try {
        await db.saveProfile(S.user.uid, { ...v, pronouns: v.pronouns.trim() || null, sexuality: v.sexuality || null, penis });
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
    </div>
    <div class="stats">
      <div class="card stat"><b>🔥 ${liveStreak(st, dayKey())}</b><span>Aktuelle Streak</span></div>
      <div class="card stat"><b>${st.total || 0}</b><span>Goon-Sessions insgesamt</span></div>
    </div>
    <div class="actions"><button type="button" class="btn ghost" id="bpClose">Schließen</button></div>
  </div>`;
  $('#bpClose', $dialog).onclick = () => closeDialog();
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
      <button class="btn ghost sm" id="editProfile" type="button">✏️ Profil bearbeiten</button>
    </section>
    <section class="stats">
      <div class="card stat"><b>🔥 ${liveStreak(st, today)}</b><span>Aktuelle Streak</span></div>
      <div class="card stat"><b>🏆 ${st.best || 0}</b><span>Längste Streak</span></div>
      <div class="card stat"><b>${st.total || 0}</b><span>Goon-Sessions insgesamt</span></div>
      <div class="card stat"><b>${thisWeek}</b><span>Letzte 7 Tage</span></div>
    </section>
    <section class="card stack"><div class="row between"><b>Verlauf</b><span class="muted small">${plural(activeDays, 'aktiver Tag', 'aktive Tage')}</span></div><div class="heat">${cells}</div></section>

    <h2 class="section-title">Privatsphäre</h2>
    ${toggle('presenceOn', '🟢 Online-Status anzeigen', !presenceHidden())}
    <p class="small muted" style="margin:-6px 6px 0">Wenn aus, sehen deine Buddys nicht, ob du gerade online bist oder wann du zuletzt da warst.</p>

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
  $('#editProfile').onclick = openProfileDialog;
  $('#presenceOn').onchange = (e) => {
    LS.set('presenceOff', !e.target.checked);
    beat(true);
    toast(e.target.checked ? '🟢 Deine Buddys sehen jetzt, wann du online bist' : '🙈 Dein Online-Status ist jetzt verborgen');
    render();
  };
  $('#logout').onclick = async () => {
    if (await confirmDialog('Abmelden?', 'Du kannst dich jederzeit wieder anmelden.', 'Abmelden')) db.signOut();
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
  if (dayKey() !== lastDay || greeting() !== lastGreeting) { lastDay = dayKey(); lastGreeting = greeting(); applyPalette(); render(); }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) newDay(); });
setInterval(newDay, 60000);

if ('serviceWorker' in navigator && !EMU) navigator.serviceWorker.register('sw.js').catch(() => {});

start();
