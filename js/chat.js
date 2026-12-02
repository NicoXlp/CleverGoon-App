// ═══ Privatchats ═══════════════════════════════════════════════════════════════════════
// Nachrichten mit Reaktionen, Antworten (wischen), Löschen und „Gelesen“, Sprachnachrichten (antippen oder
// gedrückt halten), eigene Sticker (automatisch, mit Form oder frei ausschneiden), Fotos und Videos –
// und die Goon-Hilfe (Einmal-Foto/-Video, das sich nach dem Ansehen sofort löscht).
// Gespeichert in Firestore: messages, chatChunks (Medien in Stücken), chatAudio, users/{uid}/stickers.
import { giphyOn, openGiphy, giphyImg } from './giphy.js';
import { prepareFile, uploadMedia, loadMediaURL, cachedURL, removeMedia, forgetMedia, MAX_ITEMS } from './media.js';

let C = null;      // Verbindung zur App (initChat)
let store = null;  // Datenzugriff (db.chatStore)
const state = { me: null, members: [], messages: [], stickers: [], feed: [], tasks: [], feedback: [], house: {} };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const haptic = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* egal */ } };
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem('cg.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cg.' + k, JSON.stringify(v)); } catch { /* privat */ } },
};
const toast = (msg) => C?.toast(msg);
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const parseISO = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d, 12); };
const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 864e5);
const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
const DTF_CACHE = new Map();
const dtf = (o) => { const k = JSON.stringify(o); let f = DTF_CACHE.get(k); if (!f) { f = new Intl.DateTimeFormat('de-DE', o); DTF_CACHE.set(k, f); } return f; };
const fmt = (s, o) => dtf(o).format(parseISO(s));
function fmtDay(s) {
  const n = daysBetween(today(), s);
  if (n === 0) return 'Heute';
  if (n === -1) return 'Gestern';
  if (n > -7 && n < 0) return fmt(s, { weekday: 'long' });
  return fmt(s, { weekday: 'short', day: 'numeric', month: 'short' });
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const member = (id) => state.members.find((m) => m.id === id) || null;
const dn = (id) => member(id)?.name || C?.nameFor(id) || '…';
const nameOf = (id) => (id === state.me ? 'Du' : dn(id));
const myName = () => C?.myName() || 'Jemand';
const avatar = (id, size = 40) => C?.avatarFor(id, size) || '';
const presenceText = (id) => C?.presenceText(id) || '';
const membersSorted = () => [...state.members];
const richText = (t) => esc(t);
const snippet = (t, n = 80) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const ratio = (m) => Math.max(0.75, Math.min(1.9, (m.w || 4) / (m.h || 3))).toFixed(3);
const svg = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
// Neuzeichnen: offene Chat-Fenster auffrischen und der App Bescheid geben (Abzeichen ungelesener Nachrichten)
let rq = 0;
function render() {
  if (rq) return;
  rq = requestAnimationFrame(() => { rq = 0; [...sheets].forEach((s) => { try { s.refresh?.(s); } catch (e) { console.error(e); } }); C?.onChange?.(); });
}
/** Mitteilung an den Chatpartner */
function emit(pref, { title, body, to = null, tag } = {}) { if (to?.[0]) C?.sendDmPush({ to: to[0], title, body, tag }); }
function mutate(col, id, fn) {
  const i = state[col].findIndex((x) => x.id === id);
  if (i >= 0) { state[col][i] = { ...fn(structuredClone(state[col][i])), id }; render(); }
  store.update(col, id, fn).catch((e) => { console.error(e); toast('⚠️ Konnte nicht speichern'); });
}
function addDoc(col, obj) {
  const doc = { ...obj, id: obj.id || newId() };
  state[col] = [...state[col].filter((x) => x.id !== doc.id), doc];
  render();
  store.add(col, doc).catch((e) => { console.error(e); toast('⚠️ Konnte nicht speichern'); });
  return doc.id;
}
function removeDoc(col, id) {
  state[col] = state[col].filter((x) => x.id !== id);
  render();
  store.remove(col, id).catch((e) => { console.error(e); toast('⚠️ Konnte nicht löschen'); });
}

const I = {
  home: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>'),
  tasks: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="m8 12.2 2.6 2.6L16 9.4"/>'),
  trash: svg('<path d="M4 7h16"/><path d="M9.5 7V4.8c0-.4.4-.8.8-.8h3.4c.4 0 .8.4.8.8V7"/><path d="M6 7l1 12.2A2 2 0 0 0 9 21h6a2 2 0 0 0 2-1.8L18 7"/><path d="M10 11v6M14 11v6"/>'),
  board: svg('<path d="M20 15.5a2 2 0 0 1-2 2H8l-4.5 3.5V6a2 2 0 0 1 2-2H18a2 2 0 0 1 2 2Z"/><path d="M8 9h8M8 12.5h5"/>'),
  reply: svg('<path d="M9.5 6 4 11.5 9.5 17"/><path d="M4.5 11.5H14a6 6 0 0 1 6 6V19"/>'),
  dm: svg('<path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1.4-4.8A8.5 8.5 0 1 1 21 11.5Z"/><path d="M8.5 11.5h.01M12.5 11.5h.01M16.5 11.5h.01" stroke-width="2.6"/>'),
  people: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M15.5 14.3A5 5 0 0 1 21 19"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 2.6),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 3),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>', 2.4),
  heart: svg('<path d="M12 20.5s-7.5-4.4-9.2-9.4C1.6 7.4 4 4 7.4 4c2 0 3.6 1.2 4.6 2.8C13 5.2 14.6 4 16.6 4 20 4 22.4 7.4 21.2 11.1 19.5 16.1 12 20.5 12 20.5Z"/>'),
  heartFill: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.5s-7.5-4.4-9.2-9.4C1.6 7.4 4 4 7.4 4c2 0 3.6 1.2 4.6 2.8C13 5.2 14.6 4 16.6 4 20 4 22.4 7.4 21.2 11.1 19.5 16.1 12 20.5 12 20.5Z"/></svg>',
  comment: svg('<path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5A8.5 8.5 0 1 1 21 12Z"/>'),
  smile: svg('<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/><path d="M19 3v4M17 5h4"/>'),
  more: svg('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>', 2.2),
  cal: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  pin: svg('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>'),
  repeat: svg('<path d="M17 2.5 20.5 6 17 9.5"/><path d="M3.5 11.5V10a4 4 0 0 1 4-4h13"/><path d="M7 21.5 3.5 18 7 14.5"/><path d="M20.5 12.5V14a4 4 0 0 1-4 4h-13"/>'),
  chart: svg('<path d="M5 20V11M12 20V5M19 20v-6"/>', 2.6),
  pen: svg('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>'),
  send: svg('<path d="M12 19V5M6 11l6-6 6 6"/>', 2.6),
  chev: svg('<path d="m9 5 7 7-7 7"/>', 2.4),
  left: svg('<path d="m15 5-7 7 7 7"/>', 2.4),
  share: svg('<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  cloud: svg('<path d="M7 18.5a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.6 1.5A3.8 3.8 0 0 1 17.5 18.5Z"/>'),
  download: svg('<path d="M12 3v12M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19h14"/>'),
  upload: svg('<path d="M12 15V3M7.5 7.5 12 3l4.5 4.5"/><path d="M5 19h14"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>'),
  door: svg('<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16.5 14.5 12 10 7.5M14.5 12H3"/>'),
  star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/></svg>',
  bell: svg('<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z"/><path d="M10 21h4"/>'),
  pinned: svg('<path d="M9 3h6l-1 6 4 4H6l4-4Z"/><path d="M12 13v8"/>'),
  sparkle: svg('<path d="M12 3c.6 4.5 2.5 6.4 7 7-4.5.6-6.4 2.5-7 7-.6-4.5-2.5-6.4-7-7 4.5-.6 6.4-2.5 7-7Z"/>'),
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.2-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.4"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4"/></svg>',
  photo: svg('<rect x="3" y="5" width="18" height="15" rx="3.5"/><circle cx="12" cy="12.5" r="3.6"/><path d="M8.5 5 10 3h4l1.5 2"/>'),
  sticker: svg('<path d="M20.5 13.5V7A3.5 3.5 0 0 0 17 3.5H7A3.5 3.5 0 0 0 3.5 7v10A3.5 3.5 0 0 0 7 20.5h6.5z"/><path d="M13.5 20.5v-3.5a3.5 3.5 0 0 1 3.5-3.5h3.5"/><path d="M8.5 10h.01M14.5 10h.01M9 14c1.6 1.2 3.4 1.2 5 0"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
  house: svg('<path d="M3 11 12 4l9 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>'),
};

/* ═══════════════════════════════════════════════════════════════════════════
   Konstanten
   ═══════════════════════════════════════════════════════════════════════════ */
const TABS = [
  { id: 'home', label: 'Übersicht', icon: I.home },
  { id: 'tasks', label: 'Aufgaben', icon: I.tasks },
  { id: 'trash', label: 'Müll', icon: I.trash },
  { id: 'board', label: 'Social Hub', icon: I.board },
  { id: 'house', label: 'Haus', icon: I.people },
];
const MEMBER_EMOJIS = ['😀', '😎', '🥰', '🤓', '🦊', '🐼', '🐨', '🦁', '🐸', '🐙', '🦄', '🐝', '🐱', '🐶', '🌻', '🌈', '⭐', '🍕', '☕', '🎸', '👑', '💜', '🌸', '🍀'];
const MEMBER_COLORS = ['#ff6b6b', '#ff922b', '#fcc419', '#51cf66', '#20c997', '#339af0', '#5c7cfa', '#cc5de8', '#f06595', '#868e96'];
const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🎉', '🙏', '🔥'];


const sheets = [];
/* Hintergrund festhalten, solange ein Sheet offen ist.
   Ohne body{position:fixed} – das erzeugt auf iPhones (Home-Bildschirm-App) unten einen schwarzen Streifen.
   Stattdessen: overflow:hidden + Wisch-Gesten außerhalb der scrollbaren Sheet-Bereiche abfangen. */
let scrollLocked = false, lockY = 0;
function lockScroll() {
  if (scrollLocked) return;
  scrollLocked = true;
  lockY = window.scrollY;
  document.documentElement.classList.add('sheet-open');
}
function unlockScroll() {
  if (!scrollLocked) return;
  scrollLocked = false;
  document.documentElement.classList.remove('sheet-open');
  // Erst nach der Ausblend-Animation ausrichten – sonst ruckelt der Hintergrund beim Schließen
  if (Math.abs(window.scrollY - lockY) > 1) window.scrollTo(0, lockY);
  setTimeout(() => { if (!scrollLocked) settleViewport(); }, 320);
}


/* iPhone/iPad: Nach dem Schließen der Tastatur bleibt die Seite manchmal nach oben verschoben –
   unten erscheint dann ein schwarzer Balken, bis man die Seite antippt und zieht.
   Darum: sobald die Tastatur zu ist, Position zurücksetzen und neu ausrichten. */
const typing = () => !!document.activeElement?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, [contenteditable="true"]');
// Tastatur sichtbar? (iPhone verkleinert das App-Fenster oder den sichtbaren Bereich)
let kbFullH = window.innerHeight;
function syncKbOpen() {
  if (!typing()) kbFullH = window.innerHeight;
  const vv = window.visualViewport;
  const open = typing() && matchMedia('(hover: none) and (pointer: coarse)').matches
    && (kbFullH - window.innerHeight > 120 || (vv && window.innerHeight - vv.height > 120));
  document.documentElement.classList.toggle('kb-open', !!open);
}
addEventListener('resize', syncKbOpen);
window.visualViewport?.addEventListener('resize', syncKbOpen);
document.addEventListener('focusin', () => setTimeout(syncKbOpen, 60));
document.addEventListener('focusout', () => setTimeout(syncKbOpen, 60));
/** Senden-Knopf: sendet mit EINEM Tipp (sonst klappt die Tastatur zuerst zu und der Tipp geht daneben) */
function keepKeyboardOnSend(btn, form) {
  if (!btn) return;
  btn.addEventListener('mousedown', (e) => e.preventDefault()); // Maus: Fokus im Eingabefeld lassen
  // nur ein echter Tipp sendet – wer auf dem Knopf aufsetzt und wegwischt (z. B. zum Scrollen), sendet nicht
  let t0 = null;
  btn.addEventListener('touchstart', (e) => { const t = e.touches[0]; t0 = t ? { x: t.clientX, y: t.clientY } : null; }, { passive: true });
  btn.addEventListener('touchend', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0], r = btn.getBoundingClientRect();
    const tap = t0 && t && Math.hypot(t.clientX - t0.x, t.clientY - t0.y) < 12 && t.clientX >= r.left - 8 && t.clientX <= r.right + 8 && t.clientY >= r.top - 8 && t.clientY <= r.bottom + 8;
    t0 = null;
    if (tap && !btn.hidden && !btn.disabled) form.requestSubmit();
  }, { passive: false });
}
let settleTimer = 0;
function settleViewport() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    if (typing()) return;
    const y = scrollLocked ? lockY : window.scrollY;
    // Kurz „anstupsen“, damit Safari die Höhe des sichtbaren Bereichs neu berechnet
    const st = document.documentElement.style;
    st.minHeight = 'calc(100% + 2px)';
    window.scrollTo(0, y + 1);
    requestAnimationFrame(() => { st.minHeight = ''; window.scrollTo(0, y); });
  }, 80);
}
/* Auf allen Geräten: Manche Browser (v. a. Safari auf iPhone/iPad, teils auch Android-Browser)
   lassen den Bereich der App nach dem Schließen der Tastatur verkleinert – Navigationsleiste und
   Fenster sitzen dann zu hoch, bis man zieht. Wir merken uns die Höhe vor dem Tippen und gleichen
   eine danach fehlende Höhe sofort aus (--ios-gap). Ohne Tastatur passiert nichts – so stören
   ein- und ausblendende Adressleisten im Browser nicht. */
const isTextField = (el) => !!el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, [contenteditable="true"]');
let kbBaseH = null;      // Höhe vor dem Öffnen der Tastatur
let kbArmed = false;     // Tastatur war offen → auf zurückbleibende Lücke achten
let kbDisarm = 0, kbClosedAt = 0;
function setGap(px) { document.documentElement.style.setProperty('--ios-gap', px > 2 && px < 200 ? `${Math.round(px)}px` : '0px'); }
/** Wie weit ragt der sichtbare Bereich unten über den Layout-Bereich hinaus?
 *  (iOS lässt die Ansicht nach der Tastatur manchmal verschoben – dann sitzt alles Feste zu hoch.) */
function vvOverflow() {
  const vv = window.visualViewport;
  if (!vv) return 0;
  return Math.round(vv.offsetTop + vv.height - window.innerHeight);
}
let touching = false;
document.addEventListener('touchstart', () => { touching = true; }, { passive: true, capture: true });
document.addEventListener('touchend', () => { touching = false; }, { passive: true, capture: true });
document.addEventListener('touchcancel', () => { touching = false; }, { passive: true, capture: true });
function fixIosGap() {
  if (typing()) return;
  // Verschobene Ansicht nur direkt nach der Tastatur ausgleichen – NICHT beim normalen
  // Scrollen/Nachfedern am Seitenende (sonst rutscht die Navigationsleiste mit).
  const vvGap = kbArmed && !touching ? vvOverflow() : 0;
  if (vvGap > 2) { setGap(vvGap); return; }
  // Das App-Fenster selbst ist kleiner geworden (iPhone): dort kann die App nichts hinmalen –
  // also NICHT verschieben, sondern das iPhone dazu bringen, das Fenster wieder groß zu machen.
  setGap(0);
  if (!kbArmed || kbBaseH == null) return;
  const gap = kbBaseH - window.innerHeight;
  clearTimeout(kbDisarm);
  if (gap <= 2) {
    if (Date.now() - kbClosedAt > 400) kbArmed = false;
    else kbDisarm = setTimeout(fixIosGap, 450);
    return;
  }
  restoreWebview();
}
/* Ahmt das „Anziehen“ der Seite nach, das das iPhone zum Neuberechnen bringt:
   Scrollsperre kurz lösen, Seite minimal scrollbar machen, 1 px hin und zurück scrollen. */
let restoreTries = 0, restoreBusy = false;
function restoreWebview() {
  if (restoreBusy || typing() || restoreTries > 12) return;
  restoreBusy = true; restoreTries++;
  const html = document.documentElement, body = document.body;
  const locked = html.classList.contains('sheet-open');
  const y = window.scrollY;
  html.classList.remove('sheet-open');
  const prevMin = body.style.minHeight;
  body.style.minHeight = `calc(100vh + ${y + 4}px)`;
  window.scrollTo(0, y + 2);
  (document.scrollingElement || html).scrollTop = y + 2;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    window.scrollTo(0, y);
    (document.scrollingElement || html).scrollTop = y;
    body.style.minHeight = prevMin;
    if (locked && scrollLocked) html.classList.add('sheet-open');
    restoreBusy = false;
  }));
}
function nudgeViewport() {
  // Viewport-Angabe kurz neu setzen: bringt Safari dazu, die Höhe neu zu berechnen
  const vp = document.querySelector('meta[name=viewport]');
  if (!vp) return;
  const c = vp.getAttribute('content');
  vp.setAttribute('content', c + ', maximum-scale=1');
  requestAnimationFrame(() => { vp.setAttribute('content', c); fixIosGap(); });
}
document.addEventListener('focusin', (e) => {
  if (!isTextField(e.target) || !e.target.closest?.('.vt-wrap')) return;
  restoreTries = 0;
  if (!kbArmed) kbBaseH = window.innerHeight; // Höhe ohne Tastatur merken
  setGap(0);
});
window.addEventListener('resize', fixIosGap);
window.visualViewport?.addEventListener('resize', () => setTimeout(fixIosGap, 50));
window.visualViewport?.addEventListener('scroll', () => setTimeout(fixIosGap, 30));
let lastAngle = screen.orientation?.angle ?? window.orientation ?? 0;
window.addEventListener('orientationchange', () => {
  // Nur echtes Drehen des Geräts zählt (nicht das Verkleinern durch die Tastatur)
  const angle = screen.orientation?.angle ?? window.orientation ?? 0;
  if (angle === lastAngle || typing()) return;
  lastAngle = angle; kbArmed = false; kbBaseH = null; setGap(0);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(fixIosGap, 300); });
document.addEventListener('focusout', (e) => {
  if (!e.target?.closest?.('.vt-wrap')) return;
  settleViewport();
  if (!isTextField(e.target) || kbBaseH == null) return;
  kbArmed = true; kbClosedAt = Date.now();
  setTimeout(() => { if (!typing()) { nudgeViewport(); fixIosGap(); } }, 120);
  [300, 500, 800, 1200, 2000, 3000].forEach((t) => setTimeout(fixIosGap, t));
});

window.visualViewport?.addEventListener('resize', () => { if (!typing() && sheets.length) settleViewport(); });
/* Handy: Tippt man in einem Fenster (z. B. Kommentare), schiebt das iPhone sonst die ganze Ansicht
   nach oben und das Fenster landet ganz oben. Stattdessen: Fenster genau über der Tastatur halten –
   es rückt nur so weit hoch wie nötig. (Privatchat füllt ohnehin die ganze Höhe und bleibt, wie er ist.) */
/** Fenster weich an die neue Stelle gleiten lassen statt springen (FLIP: alte Lage merken, umstellen, hingleiten) */
// Handys und Tablets (iPad) mit Bildschirmtastatur – PCs mit Maus bleiben unberührt
const TOUCH_MQ = '(hover: none) and (pointer: coarse)';
function glideSheet(wrap, change) {
  const sh = wrap?.querySelector('.vt-panel');
  if (!sh) { change(); return; }
  // Startpunkt = wo das Fenster gerade SICHTBAR ist (auch mitten in einer laufenden Gleitbewegung)
  const before = sh.getBoundingClientRect().top;
  sh.getAnimations?.().forEach((a) => { if (a.id === 'glide') a.cancel(); });
  change();
  const dy = before - sh.getBoundingClientRect().top;
  if (Math.abs(dy) < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // Weiche Kurve, etwa so lang wie die iPhone-Tastatur zum Hochfahren braucht
  sh.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { id: 'glide', duration: 340, easing: 'cubic-bezier(.25, .8, .25, 1)' });
}
function anchorSheetToKeyboard() {
  const vv = window.visualViewport;
  const wrap = document.activeElement?.closest?.('.vt-wrap:not(.dm-sheet)');
  const pre = (w) => Date.now() - (+w.dataset.preAt || 0) < 900; // gerade beim Antippen vorbereitet
  document.querySelectorAll('.vt-wrap.kb-anchored').forEach((w) => {
    if (w !== wrap && !pre(w)) glideSheet(w, () => { w.classList.remove('kb-anchored'); w.style.removeProperty('--kb-top'); w.style.removeProperty('--kb-h'); });
  });
  if (!vv || !wrap || !typing() || !matchMedia(TOUCH_MQ).matches) return;
  const open = window.innerHeight - vv.height > 120; // Tastatur sichtbar
  if (!open) { if (wrap.classList.contains('kb-anchored') && !pre(wrap)) glideSheet(wrap, () => wrap.classList.remove('kb-anchored')); return; }
  LS.set('kbH', Math.round(window.innerHeight - vv.height)); // Tastaturhöhe merken – nächstes Mal passt die Vorab-Position genau
  const top = `${Math.round(vv.offsetTop)}px`, h = `${Math.round(vv.height)}px`;
  // Nur umstellen, wenn sich wirklich etwas geändert hat (sonst unnötiges Neuzeichnen = Ruckeln)
  if (wrap.classList.contains('kb-anchored') && wrap.style.getPropertyValue('--kb-top') === top && wrap.style.getPropertyValue('--kb-h') === h) return;
  // Hat das iPhone nur die Ansicht verschoben (gleiche Höhe)? Dann sofort und unsichtbar ausgleichen –
  // das Fenster bleibt so auf dem Bildschirm ruhig stehen, statt mitzuhüpfen.
  if (wrap.classList.contains('kb-anchored') && wrap.style.getPropertyValue('--kb-h') === h) { wrap.style.setProperty('--kb-top', top); return; }
  // Während die Tastatur noch hochfährt, darf das Fenster nur nach oben wandern – nie kurz zurück nach unten
  const curH = parseFloat(wrap.style.getPropertyValue('--kb-h')) || Infinity;
  if (wrap.classList.contains('kb-anchored') && pre(wrap) && Math.round(vv.height) > curH) { wrap.style.setProperty('--kb-top', top); return; }
  glideSheet(wrap, () => {
    wrap.style.setProperty('--kb-top', top);
    wrap.style.setProperty('--kb-h', h);
    wrap.classList.add('kb-anchored');
  });
}
/* Schon beim Antippen (bevor die Tastatur kommt) das Fenster dorthin setzen, wo es über der Tastatur
   sitzen wird. Dann muss das iPhone die Ansicht nicht hochschieben – kein Springen, kein Gegeneinander. */
let lastTapEl = null, lastTapAt = 0;
document.addEventListener('touchend', (e) => { lastTapEl = e.target; lastTapAt = Date.now(); }, { passive: true, capture: true });
function preAnchorSheet(el) {
  if (!isTextField(el)) return;
  if (lastTapEl !== el || Date.now() - lastTapAt > 1000) return; // nur nach echtem Antippen
  const wrap = el.closest?.('.vt-wrap:not(.dm-sheet)');
  if (!wrap || wrap.classList.contains('kb-anchored') || !matchMedia(TOUCH_MQ).matches) return;
  const kbH = LS.get('kbH', 0) > 120 ? LS.get('kbH') : Math.round(window.innerHeight * 0.46);
  wrap.dataset.preAt = Date.now();
  setTimeout(anchorFrame, 1000); // Tastatur steht: einmal exakt nachjustieren (oder ohne Tastatur wieder normal hinsetzen)
  glideSheet(wrap, () => {
    wrap.style.setProperty('--kb-top', `${Math.round(window.visualViewport?.offsetTop || 0)}px`);
    wrap.style.setProperty('--kb-h', `${Math.max(240, window.innerHeight - kbH)}px`);
    wrap.classList.add('kb-anchored');
  });
}
let anchorRaf = 0, anchorStable = 0, vvSig = '';
const anchorFrame = () => { cancelAnimationFrame(anchorRaf); anchorRaf = requestAnimationFrame(anchorSheetToKeyboard); };
/* Während die Tastatur hoch- oder runterfährt, meldet das iPhone ständig neue Größen. Das Fenster
   wird erst neu gesetzt, wenn sich nichts mehr bewegt (kein Hin- und Herspringen dazwischen). */
const anchorWhenStill = () => {
  clearTimeout(anchorStable);
  const vv = window.visualViewport;
  const sig = vv ? `${Math.round(vv.height)}|${Math.round(vv.offsetTop)}` : '';
  anchorStable = setTimeout(() => {
    const now = vv ? `${Math.round(vv.height)}|${Math.round(vv.offsetTop)}` : '';
    if (now !== sig) return anchorWhenStill(); // bewegt sich noch
    vvSig = now; anchorFrame();
  }, 90);
};
const anchorSoon = () => { anchorWhenStill(); setTimeout(anchorWhenStill, 450); };
window.visualViewport?.addEventListener('resize', anchorWhenStill);
// Verschieben der Ansicht durch das iPhone: im selben Bild ausgleichen (kein Warten)
window.visualViewport?.addEventListener('scroll', () => { panFix(); anchorWhenStill(); });
function panFix() {
  const vv = window.visualViewport;
  const w = document.querySelector('.vt-wrap.kb-anchored');
  if (vv && w) w.style.setProperty('--kb-top', `${Math.round(vv.offsetTop)}px`);
}
// Beim Tippen in einem Fenster: Milchglas sofort abschalten – das iPhone muss es sonst während
// der Tastatur-Animation ständig neu berechnen (Ruckeln). Sieht fast gleich aus.
document.addEventListener('focusin', (e) => {
  if (isTextField(e.target) && e.target.closest?.('.vt-wrap')) document.documentElement.classList.add('typing-sheet');
  preAnchorSheet(e.target); // gleich beim Aktivieren, noch bevor die Tastatur hochfährt
  anchorSoon();
});
document.addEventListener('focusout', () => setTimeout(() => {
  if (!typing()) {
    document.documentElement.classList.remove('typing-sheet');
    document.querySelectorAll('.vt-wrap[data-pre-at]').forEach((w) => delete w.dataset.preAt);
  }
  anchorFrame();
}, 60));
// Während ein Fenster offen ist, darf die Seite dahinter nicht wegrutschen (iOS verschiebt sie beim Tippen)
window.addEventListener('scroll', () => {
  if (!scrollLocked || Math.abs(window.scrollY - lockY) <= 1) return;
  // Tippen in einem Fenster: iPhone schiebt sonst die Seite dahinter weg – und beim Schließen der
  // Tastatur springt sie sichtbar zurück (Ruckeln). Seite sofort festhalten; das Fenster selbst
  // sitzt dank anchorSheetToKeyboard ohnehin über der Tastatur.
  // Beim Tippen nicht gegen das iPhone ansteuern (das ließ das Fenster springen) – nach dem Tippen wird zurückgesetzt
  if (typing() && document.activeElement?.closest?.('.vt-wrap')) return;
  if (!typing()) settleViewport();
}, { passive: true });
// Tastatur geht zu → Seite dahinter ohne Verzögerung an ihren Platz (kein Nachruckeln)
document.addEventListener('focusout', (e) => {
  if (!scrollLocked || !e.target?.closest?.('.vt-wrap')) return;
  if (Math.abs(window.scrollY - lockY) > 1) window.scrollTo(0, lockY);
});
document.addEventListener('touchmove', (e) => {
  if (!scrollLocked) return;
  // Schieberegler (z. B. Zoom beim Sticker) und Flächen mit eigener Gestensteuerung nicht blockieren
  if (e.target?.closest?.('input[type=range]')) return;
  // Nächsten Bereich suchen, der wirklich scrollen kann – egal wo der Finger aufsetzt
  // (z. B. auf der Emoji-Auswahl oder den Farbpunkten im Profil). Nur wenn es keinen gibt: blockieren.
  for (let el = e.target; el && el !== document.body; el = el.parentElement) {
    if (el.classList?.contains('vt-wrap')) break;
    const cs = getComputedStyle(el);
    const canY = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
    const canX = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if (canY || canX || (el.tagName === 'TEXTAREA' && el.scrollHeight > el.clientHeight)) return;
  }
  e.preventDefault();
}, { passive: false });

function openSheet({ title, html, onMount, refresh, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'vt-wrap';
  wrap.innerHTML = `
    <div class="vt-backdrop"></div>
    <section class="vt-panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="grabber"></div>
      <header class="sheet-head"><h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="Schließen">${I.close}</button></header>
      <div class="sheet-body">${html}</div>
    </section>`;
  // Touch-Geräte: kein automatisches Aktivieren von Eingabefeldern (iPhone schiebt sonst das Fenster)
  if (!matchMedia('(hover: hover)').matches) wrap.querySelectorAll('[autofocus]').forEach((x) => x.removeAttribute('autofocus'));
  document.body.appendChild(wrap);
  const panel = $('.vt-panel', wrap);
  const api = { el: wrap, body: $('.sheet-body', wrap), close, refresh: refresh || null, closed: false };
  function close(fromBack = false) {
    if (api.closed) return;
    api.closed = true;
    // Eigenen Verlaufseintrag wieder entfernen (außer die Zurück-Taste hat ihn schon entfernt)
    if (fromBack !== true && history.state?.vtSheet) { skipPop++; history.back(); }
    try { onClose?.(api); } catch (e) { console.error(e); }
    panel.style.transform = '';
    wrap.classList.remove('open');
    wrap.classList.add('closing');
    setTimeout(() => wrap.remove(), 380);
    sheets.splice(sheets.indexOf(api), 1);
    setTimeout(fixIosGap, 50);
    if (!sheets.length) setTimeout(() => { if (!sheets.length) unlockScroll(); }, 0);
  }
  // Nur schließen, wenn der Finger auch AUF dem Hintergrund angesetzt hat (nicht, wenn das Fenster
  // währenddessen weggerückt ist, z. B. beim Antippen des Eingabefelds über der Tastatur)
  let downOnBackdrop = false;
  wrap.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target.classList.contains('vt-backdrop'); }, true);
  wrap.addEventListener('click', (e) => {
    if ((e.target.classList.contains('vt-backdrop') && downOnBackdrop) || e.target.closest('[data-close]')) close();
  });
  // Nach unten wischen zum Schließen
  let y0 = null, dy = 0;
  const head = $('.sheet-head', wrap), grab = $('.grabber', wrap);
  const start = (e) => { y0 = e.clientY; dy = 0; panel.style.transition = 'none'; e.target.setPointerCapture?.(e.pointerId); };
  const move = (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); panel.style.transform = `translateY(${dy}px)`; };
  const end = () => {
    if (y0 == null) return;
    y0 = null; panel.style.transition = '';
    if (dy > 110) close(); else panel.style.transform = '';
  };
  [head, grab].forEach((el) => {
    el.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) start(e); });
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });
  sheets.push(api);
  // Zurück-Taste/-Geste (Android, Browser) schließt das Fenster statt die ganze App
  try { history.pushState({ ...(history.state || {}), vtSheet: Date.now() }, ''); } catch { /* egal */ }
  lockScroll();
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  onMount?.(api);
  settleSegs(wrap);
  const first = $('[autofocus]', wrap);
  if (first && matchMedia('(hover: hover)').matches) setTimeout(() => first.focus(), 350);
  return api;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheets.length) sheets[sheets.length - 1].close(); });
let skipPop = 0;
window.addEventListener('popstate', (e) => {
  if (skipPop > 0) { skipPop--; return; }
  if (sheets.length) sheets[sheets.length - 1].close(true);
  // Übrig gebliebener Fenster-Eintrag ohne offenes Fenster → einfach weiter zurück
  else if (e.state?.vtSheet) history.back();
});

function confirmSheet(text, ok = 'Löschen', danger = true) {
  return new Promise((resolve) => {
    let done = false;
    const s = openSheet({
      title: 'Sicher?',
      html: `<p class="muted" style="margin:0 0 18px">${esc(text)}</p>
        <div class="sheet-actions"><button class="btn" data-close>Abbrechen</button>
        <button class="btn primary" ${danger ? 'style="background:var(--danger);box-shadow:none"' : ''} id="ok">${esc(ok)}</button></div>`,
      onMount: (api) => { $('#ok', api.el).onclick = () => { done = true; resolve(true); api.close(); }; },
    });
    const orig = s.close;
    s.close = () => { if (!done) resolve(false); orig(); };
    s.el.addEventListener('click', (e) => {
      if (!done && (e.target.classList.contains('vt-backdrop') || e.target.closest('[data-close]'))) { done = true; resolve(false); }
    }, true);
  });
}

function settleSegs() { /* im Chat nicht gebraucht */ }

function mediaGrid(p) {
  const m = p.media || [];
  if (!m.length) return '';
  const n = m.length;
  return `<div class="mgrid n${Math.min(n, 4)}" ${p.text ? '' : 'style="margin-top:0"'}>${m.slice(0, 4).map((x, i) => {
    const url = x.kind === 'image' ? cachedURL(x.id) : null;
    return `<button class="mtile ${x.kind}" data-act="media-open" data-id="${p.id}" data-i="${i}" ${n === 1 ? `style="aspect-ratio:${ratio(x)}"` : ''} aria-label="${x.kind === 'video' ? 'Video' : 'Foto'} öffnen">
      ${x.kind === 'image'
        ? `<img alt="" data-media="${x.id}" class="${url ? '' : 'blur'}" src="${esc(url || x.thumb || '')}">`
        : `${x.poster ? `<img alt="" src="${esc(x.poster)}">` : '<span class="vph"></span>'}<span class="vplay">${I.play}</span>${x.dur ? `<span class="vdur">${fmtDur(x.dur)}</span>` : ''}`}
      ${i === 3 && n > 4 ? `<span class="more">+${n - 4}</span>` : ''}
    </button>`;
  }).join('')}</div>`;
}
function findMedia(id) {
  for (const p of [...state.feed, ...state.messages, ...helpMedia()]) for (const m of p.media || []) if (m.id === id) return m;
  return null;
}
function hydrateOne(img) {
  const meta = findMedia(img.dataset.media);
  if (!meta) return;
  loadMediaURL(store, meta).then((u) => { img.src = u; img.classList.remove('blur'); }).catch(() => {});
}
const mediaObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { mediaObserver.unobserve(e.target); hydrateOne(e.target); }
  }), { rootMargin: '400px' })
  : null;
function hydrateMedia() {
  $$('img[data-media].blur').forEach((img) => (mediaObserver ? mediaObserver.observe(img) : hydrateOne(img)));
}

/** Vollbild-Ansicht für Fotos & Videos (wischen, Pfeiltasten, speichern) */
function openViewer(postId, start = 0) {
  const p = state.feed.find((x) => x.id === postId) || state.messages.find((x) => x.id === postId);
  const items = p?.media || [];
  if (!items.length) return;
  let i = Math.min(start, items.length - 1);
  const wrap = document.createElement('div');
  wrap.className = 'viewer';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.innerHTML = `
    <div class="vbar">
      <button class="vbtn" data-v="close" aria-label="Schließen">${I.close}</button>
      <span class="vcount"></span>
      <a class="vbtn" data-v="save" aria-label="Speichern">${I.download}</a>
    </div>
    <div class="vstage"></div>
    ${items.length > 1 ? `<button class="vbtn vnav prev" data-v="prev" aria-label="Zurück">${I.left}</button><button class="vbtn vnav next" data-v="next" aria-label="Weiter">${I.chev}</button>` : ''}`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  const stage = $('.vstage', wrap);
  const save = $('[data-v=save]', wrap);
  const show = async () => {
    const m = items[i];
    $('.vcount', wrap).textContent = items.length > 1 ? `${i + 1} / ${items.length}` : '';
    save.removeAttribute('href');
    stage.innerHTML = m.kind === 'image'
      ? `<img alt="" class="${cachedURL(m.id) ? '' : 'blur'}" src="${esc(cachedURL(m.id) || m.thumb || '')}">`
      : `<div class="vload">${m.poster ? `<img alt="" src="${esc(m.poster)}">` : ''}<div class="spinner"></div></div>`;
    try {
      const u = await loadMediaURL(store, m);
      if (items[i] !== m || !wrap.isConnected) return;
      if (m.kind === 'image') { const img = $('img', stage); img.src = u; img.classList.remove('blur'); }
      else stage.innerHTML = `<video src="${u}" controls playsinline autoplay></video>`;
      const ext = m.kind === 'image' ? 'jpg' : ((m.mime || '').split('/')[1] || 'mp4').replace('quicktime', 'mov');
      save.href = u;
      save.download = `vermietertagebuch-${m.id}.${ext}`;
    } catch (e) {
      console.error(e);
      if (items[i] === m) stage.innerHTML = '<p class="muted center">Die Datei konnte nicht geladen werden 😕</p>';
    }
  };
  const close = () => {
    $('video', wrap)?.pause();
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 260);
    document.removeEventListener('keydown', key, true);
  };
  const go = (d) => { if (items.length < 2) return; $('video', wrap)?.pause(); i = (i + d + items.length) % items.length; show(); };
  const key = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'ArrowRight') go(1);
    if (e.key === 'ArrowLeft') go(-1);
  };
  document.addEventListener('keydown', key, true);
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) { if (e.target === wrap || e.target === stage) close(); return; }
    if (b.dataset.v === 'close') close();
    if (b.dataset.v === 'prev') go(-1);
    if (b.dataset.v === 'next') go(1);
    if (b.dataset.v === 'save' && !b.href) e.preventDefault();
  });
  let x0 = null, y0 = null;
  stage.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) close();
    x0 = null;
  });
  show();
}

/* ─── Sprachnachrichten ─────────────────────────────────────────────────── */
const fmtDur = (sec) => { const x = Math.max(0, Math.round(sec || 0)); return `${Math.floor(x / 60)}:${pad(x % 60)}`; };
const audioCache = new Map();
const player = { audio: null, id: null };

function voiceBody(p) {
  const v = p.voice || {};
  const peaks = v.peaks?.length ? v.peaks : Array(40).fill(0.3);
  const heard = (v.heard || []).filter((id) => id !== p.author);
  return `${p.text ? `<div class="post-text" style="margin-bottom:10px">${richText(p.text)}</div>` : ''}
    <div class="voice" data-voice="${p.id}">
      <button class="play" data-act="voice-play" data-id="${p.id}" aria-label="Abspielen/Pause">${I.play}</button>
      <div class="wave" data-id="${p.id}" role="slider" aria-label="Spulen" tabindex="0">${peaks.map((h) => `<i style="--h:${Math.max(0.12, h).toFixed(2)}"></i>`).join('')}</div>
      <span class="dur">${fmtDur(v.duration)}</span>
    </div>
    ${heard.length ? `<div class="small muted" style="margin-top:6px">🎧 Gehört von ${heard.map((id) => (id === state.me ? 'dir' : esc(nameOf(id)))).join(', ')}</div>` : ''}`;
}

function updateVoiceUI() {
  $$('[data-voice]').forEach((el) => {
    const id = el.dataset.voice;
    if (scrub && el.contains(scrub.el)) return;
    const p = state.feed.find((x) => x.id === id) || state.messages.find((x) => x.id === id);
    const a = player.id === id ? player.audio : null;
    const playing = !!a && !a.paused;
    el.classList.toggle('playing', playing);
    const btn = $('.play', el);
    const want = playing ? 'pause' : 'play';
    if (btn.dataset.icon !== want) { btn.innerHTML = I[want]; btn.dataset.icon = want; }
    const total = (a && isFinite(a.duration) && a.duration > 0 ? a.duration : p?.voice?.duration) || 1;
    const t = a ? a.currentTime : 0;
    const bars = $$('.wave i', el);
    const n = Math.round((t / total) * bars.length);
    bars.forEach((b, i) => b.classList.toggle('on', i < n));
    $('.dur', el).textContent = a ? fmtDur(t) : fmtDur(p?.voice?.duration);
  });
}

function stopVoice() {
  if (player.audio) { player.audio.pause(); player.audio.src = ''; }
  player.audio = null; player.id = null;
  updateVoiceUI();
}

async function playVoice(id, frac = null) {
  const col = state.feed.some((x) => x.id === id) ? 'feed' : 'messages';
  const p = state[col].find((x) => x.id === id);
  if (!p?.voice) return;
  if (player.id === id && player.audio) {
    const a = player.audio;
    if (frac != null) { a.currentTime = frac * (isFinite(a.duration) ? a.duration : p.voice.duration); if (a.paused) a.play(); }
    else if (a.paused) a.play(); else a.pause();
    return;
  }
  stopVoice();
  const el = $(`[data-voice="${id}"]`);
  el?.classList.add('loading');
  let src = audioCache.get(p.voice.audioId);
  if (!src) {
    const doc = await store.get('audio', p.voice.audioId).catch(() => null);
    el?.classList.remove('loading');
    if (!doc) return toast('Sprachnachricht nicht gefunden 🤔');
    src = doc.data;
    audioCache.set(p.voice.audioId, src);
  }
  const a = new Audio(src);
  player.audio = a; player.id = id;
  a.ontimeupdate = a.onplay = a.onpause = updateVoiceUI;
  a.onended = () => { player.audio = null; player.id = null; updateVoiceUI(); };
  a.onerror = () => { if (player.audio === a) { toast('⚠️ Dieses Audioformat kann dein Gerät leider nicht abspielen', 4000); stopVoice(); } };
  if (frac != null) a.addEventListener('loadedmetadata', () => { a.currentTime = frac * (isFinite(a.duration) ? a.duration : p.voice.duration); }, { once: true });
  try { await a.play(); } catch (e) { console.error(e); }
  if (p.author !== state.me && !(p.voice.heard || []).includes(state.me)) {
    mutate(col, id, (x) => ({ ...x, voice: { ...x.voice, heard: [...new Set([...(x.voice.heard || []), state.me])] } }));
  }
}

/* Spulen: auf der Wellenform tippen oder ziehen (Finger/Maus), Pfeiltasten ±5 s */
let scrub = null;
const waveFrac = (el, x) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)); };
function voiceTotal(id) {
  const p = state.feed.find((x) => x.id === id) || state.messages.find((x) => x.id === id);
  const a = player.id === id ? player.audio : null;
  return (a && isFinite(a.duration) && a.duration > 0 ? a.duration : p?.voice?.duration) || 1;
}
function showScrub(el, frac) {
  const bars = $$('i', el);
  const n = Math.round(frac * bars.length);
  bars.forEach((b, i) => b.classList.toggle('on', i < n));
  const dur = $('.dur', el.closest('.voice'));
  if (dur) dur.textContent = fmtDur(frac * voiceTotal(el.dataset.id));
}
document.addEventListener('pointerdown', (e) => {
  const w = e.target.closest('.wave[data-id]');
  if (!w || (e.pointerType === 'mouse' && e.button !== 0)) return;
  scrub = { el: w, id: e.pointerId, frac: waveFrac(w, e.clientX) };
  try { w.setPointerCapture(e.pointerId); } catch { /* egal */ }
  w.classList.add('scrubbing');
  showScrub(w, scrub.frac);
});
document.addEventListener('pointermove', (e) => {
  if (!scrub || e.pointerId !== scrub.id) return;
  scrub.frac = waveFrac(scrub.el, e.clientX);
  showScrub(scrub.el, scrub.frac);
});
const endScrub = (e) => {
  if (!scrub || e.pointerId !== scrub.id) return;
  const { el, frac } = scrub;
  scrub = null;
  el.classList.remove('scrubbing');
  if (e.type === 'pointerup') playVoice(el.dataset.id, frac);
};
document.addEventListener('pointerup', endScrub);
document.addEventListener('pointercancel', endScrub);
document.addEventListener('keydown', (e) => {
  const w = e.target.closest?.('.wave[data-id]');
  if (!w || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const id = w.dataset.id, total = voiceTotal(id);
  const cur = player.id === id && player.audio ? player.audio.currentTime : 0;
  playVoice(id, Math.max(0, Math.min(1, (cur + (e.key === 'ArrowRight' ? 5 : -5)) / total)));
});

const blobToDataURL = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

/** Aufnahme-Steuerung im Erstellen-Sheet */
/* ─── Gemeinsames Mikrofon ──────────────────────────────────────────────────────────────────────
   iOS fragt bei Web-Apps bei JEDER neuen Mikrofon-Anfrage erneut nach der Erlaubnis. Deshalb wird das
   Mikrofon nur einmal angefordert und danach wiederverwendet; zwischen Aufnahmen ist es stummgeschaltet.
   Nach 10 Minuten ohne Aufnahme (oder beim Verlassen der Seite) wird es ganz freigegeben. */
const MIC = { stream: null, ctx: null, src: null, an: null, idle: 0, pending: null };
const micLive = () => !!MIC.stream && MIC.stream.getAudioTracks().some((t) => t.readyState === 'live');
async function getMic() {
  clearTimeout(MIC.idle);
  if (micLive()) { MIC.stream.getAudioTracks().forEach((t) => { t.enabled = true; }); MIC.ctx?.resume?.().catch(() => {}); return MIC.stream; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw Object.assign(new Error('Dein Browser unterstützt leider keine Sprachaufnahmen'), { code: 'unsupported' });
  // gleichzeitige Anfragen bündeln (z. B. Vorwärmen beim Antippen + eigentliche Aufnahme)
  MIC.pending ||= navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    .finally(() => { MIC.pending = null; });
  let stream;
  try { stream = await MIC.pending; } catch (e) { throw Object.assign(new Error('🎤 Kein Mikrofon-Zugriff – bitte in den Einstellungen erlauben'), { code: 'denied', cause: e }); }
  if (MIC.stream !== stream) {
    MIC.stream = stream;
    try {
      MIC.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
      MIC.src?.disconnect();
      MIC.src = MIC.ctx.createMediaStreamSource(stream);
      MIC.an = MIC.ctx.createAnalyser(); MIC.an.fftSize = 1024;
      MIC.src.connect(MIC.an);
      MIC.ctx.resume?.().catch(() => {});
    } catch (e) { console.error(e); MIC.an = null; }
  }
  return stream;
}
/** Nach einer Aufnahme: stummschalten statt freigeben (sonst fragt iOS beim nächsten Mal wieder) */
function pauseMic() {
  MIC.stream?.getAudioTracks().forEach((t) => { t.enabled = false; });
  clearTimeout(MIC.idle);
  MIC.idle = setTimeout(releaseMic, 10 * 60 * 1000);
}
function releaseMic() {
  clearTimeout(MIC.idle);
  MIC.stream?.getTracks().forEach((t) => t.stop());
  MIC.src?.disconnect();
  MIC.stream = null; MIC.src = null; MIC.an = null;
}
addEventListener('pagehide', releaseMic);

function setupRecorder(root) {
  const btn = $('#r-btn', root), time = $('#rt', root), hint = $('#r-hint', root);
  const playBtn = $('#r-play', root), discard = $('#r-del', root), bars = $$('#rw i', root);
  const MAX_BYTES = 650_000, MAX_SEC = 180;
  const mime = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
    .find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
  let mr = null, stream = null, ctx = null, raf = 0, t0 = 0, levels = [], chunks = [], size = 0, result = null, preview = null;

  const draw = (arr) => {
    const last = arr.slice(-bars.length);
    const off = bars.length - last.length;
    bars.forEach((b, i) => b.style.setProperty('--h', (i >= off ? Math.max(0.1, Math.min(1, last[i - off])) : 0.1).toFixed(2)));
  };
  const setPreviewIcon = (playing) => { playBtn.innerHTML = playing ? I.pause : I.play; };

  async function start() {
    try { stream = await getMic(); } catch (e) { return toast(e.message, 4500); }
    preview?.pause();
    chunks = []; size = 0; levels = []; result = null;
    root.classList.remove('has');
    playBtn.hidden = discard.hidden = true;
    const opts = { audioBitsPerSecond: 32000 };
    if (mime) opts.mimeType = mime;
    mr = new MediaRecorder(stream, opts);
    mr.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data); size += e.data.size;
      if (size > MAX_BYTES && mr.state === 'recording') { stop(); toast('Maximale Länge erreicht'); }
    };
    mr.onstop = finish;
    mr.start(400);
    try {
      const an = MIC.an;
      if (!an) throw new Error('kein Analyser');
      const buf = new Uint8Array(an.fftSize);
      let lastPush = 0;
      const loop = (ts) => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const x of buf) { const d = (x - 128) / 128; sum += d * d; }
        if (ts - lastPush > 90) { levels.push(Math.min(1, Math.sqrt(sum / buf.length) * 5)); lastPush = ts; draw(levels); }
        const sec = (performance.now() - t0) / 1000;
        time.textContent = fmtDur(sec);
        if (sec >= MAX_SEC) { stop(); return; }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    } catch (e) { console.error(e); }
    t0 = performance.now();
    root.classList.add('recording');
    btn.setAttribute('aria-label', 'Aufnahme beenden');
    hint.textContent = 'Aufnahme läuft … tippen zum Beenden';
    haptic(15);
  }
  function stop() {
    if (mr && mr.state !== 'inactive') mr.stop();
    cancelAnimationFrame(raf);
    pauseMic();
    ctx = null; stream = null;
    root.classList.remove('recording');
    btn.setAttribute('aria-label', 'Neu aufnehmen');
    haptic(10);
  }
  function finish() {
    const duration = (performance.now() - t0) / 1000;
    if (duration < 0.8 || !chunks.length) { hint.textContent = 'Zu kurz – halte die Aufnahme etwas länger 🙂'; time.textContent = '0:00'; draw([]); return; }
    const blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' });
    const n = 40, peaks = [];
    for (let i = 0; i < n; i++) {
      const sl = levels.slice(Math.floor((i * levels.length) / n), Math.floor(((i + 1) * levels.length) / n));
      peaks.push(sl.length ? Math.max(...sl) : 0);
    }
    const mx = Math.max(0.05, ...peaks);
    const norm = peaks.map((v) => +(v / mx).toFixed(2));
    result = { blob, duration: Math.round(duration * 10) / 10, peaks: norm, mime: blob.type };
    bars.forEach((b, i) => b.style.setProperty('--h', Math.max(0.12, norm[i]).toFixed(2)));
    time.textContent = fmtDur(duration);
    hint.textContent = 'Fertig! Anhören, neu aufnehmen oder veröffentlichen.';
    playBtn.hidden = discard.hidden = false;
    setPreviewIcon(false);
    root.classList.add('has');
  }
  playBtn.onclick = () => {
    if (!result) return;
    if (!preview) {
      preview = new Audio(URL.createObjectURL(result.blob));
      preview.onended = preview.onpause = () => setPreviewIcon(false);
      preview.onplay = () => setPreviewIcon(true);
    }
    if (preview.paused) preview.play().catch(() => {}); else preview.pause();
  };
  discard.onclick = () => {
    preview?.pause(); preview = null; result = null;
    draw([]); time.textContent = '0:00';
    playBtn.hidden = discard.hidden = true;
    root.classList.remove('has');
    hint.textContent = 'Tippe auf den Knopf, um aufzunehmen';
  };
  // Neue Aufnahme → alte Vorschau verwerfen
  const origStart = start;
  btn.onclick = () => { if (mr?.state === 'recording') stop(); else { preview?.pause(); preview = null; origStart(); } };
  return { get: () => result, cleanup: () => { stop(); preview?.pause(); } };
}

function ensureDmSub() {
  if (!store || !state.me || dmSubFor === state.me) return;
  dmUnsub?.();
  dmSubFor = state.me;
  state.messages = [];
  dmUnsub = store.subscribe('messages', (list) => { state.messages = list; render(); }, { field: 'members', contains: state.me });
}
const dmWith = (id) => state.messages
  .filter((m) => id !== state.me && m.members?.includes(id) && m.members?.includes(state.me))
  .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
const dmUnread = (id = null) => state.messages.filter((m) => m.to === state.me && !m.read && (!id || m.author === id)).length;
function dmMarkRead(id) {
  state.messages.filter((m) => m.author === id && m.to === state.me && !m.read)
    .forEach((m) => mutate('messages', m.id, (x) => ({ ...x, read: true, readAt: Date.now() })));
}
const hhmm = (ts) => dtf({ hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
function shortTime(ts) {
  const d = iso(new Date(ts));
  if (d === today()) return hhmm(ts);
  if (d === addDays(today(), -1)) return 'Gestern';
  return dtf({ day: '2-digit', month: '2-digit' }).format(new Date(ts));
}
function dmPreview(m) {
  const who = m.author === state.me ? 'Du: ' : '';
  if (m.sticker) return `${who}🌟 Sticker`;
  if (m.giphy) return `${who}🎞️ GIF`;
  if (m.voice) return `${who}🎤 Sprachnachricht (${fmtDur(m.voice.duration)})`;
  if (m.expired && !m.help) return `${who}${m.expired === 'video' ? '🎬 Video' : '📷 Foto'} (gelöscht)`;
  if (m.media?.length) return `${who}${m.media.every((x) => x.kind === 'video') ? '🎬 Video' : '📷 Foto'}${m.media.length > 1 ? ` (${m.media.length})` : ''}${m.text ? ` · ${snippet(m.text, 40)}` : ''}`;
  if (m.meet) return `${who}${m.meet.reply ? (m.meet.reply === 'yes' ? '✅ Treffen zugesagt' : '❌ Treffen abgelehnt') : '📅 Einladung zum Treffen'}`;
  if (m.help) return `${who}${m.help.kind === 'req' ? '🆘 Goon-Hilfe angefragt' : m.help.kind === 'no' ? '❌ Goon-Hilfe abgelehnt' : '🔥 Goon-Hilfe'}`;
  return who + snippet(m.text, 60);
}
function sendDm(to, data, { push = true, pushBody = null } = {}) {
  addDoc('messages', { members: [state.me, to].sort(), author: state.me, to, createdAt: Date.now(), read: false, text: '', ...data });
  haptic(8);
  if (push) {
    const body = pushBody || (data.voice ? `🎤 Sprachnachricht (${fmtDur(data.voice.duration)})` : snippet(data.text, 160));
    emit('dm', { title: `💬 ${myName()}`, body, to: [to], tab: `dm:${state.me}`, tag: `dm-${state.me}` });
  }
}


function dmMessagesHtml(id, ui = {}) {
  const list = dmWith(id);
  if (!list.length) {
    return `<div class="empty dm-empty">${avatar(id, 64)}<p>Schreib ${esc(dn(id))} die erste Nachricht 👋</p>
      <p class="small muted">Nur ihr beide seht diesen Chat.</p></div>`;
  }
  let day = '';
  const lastMine = [...list].reverse().find((m) => m.author === state.me);
  return list.map((m) => {
    const mine = m.author === state.me;
    const d = iso(new Date(m.createdAt));
    const sep = d !== day ? `<div class="dm-day">${esc(fmtDay(d))}</div>` : '';
    day = d;
    const kind = m.sticker ? 'bare sticker' : m.giphy ? 'bare sticker' : m.voice ? 'bare' : (m.help || m.meet) ? 'rich help' : m.media?.length ? 'media' : '';
    const cap = m.text ? `<div class="txt">${richText(m.text)}</div>` : '';
    const body = m.sticker ? `<img class="dm-sticker" alt="Sticker" src="${esc(m.sticker.data)}" style="${stickerBox(m.sticker, 150)}">`
      : m.giphy ? giphyImg(m.giphy, 'dm-giphy')
      : m.voice ? voiceBody(m)
      : m.help ? helpCard(m)
      : m.meet ? meetCard(m)
        : m.media?.length ? mediaGrid({ ...m, text: '' }) + cap
          : m.expired ? `<div class="dm-expired">${m.expired === 'video' ? '🎬 Video' : '📷 Foto'} nach 4 Wochen automatisch gelöscht</div>${cap}`
            : richText(m.text);
    const q = m.replyTo ? state.messages.find((x) => x.id === m.replyTo) : null;
    const quote = m.replyTo ? `<button class="dm-quote" data-jump="${esc(m.replyTo)}"><b>${q ? esc(q.author === state.me ? 'Du' : dn(q.author)) : ''}</b><span>${q ? esc(dmPreview({ ...q, author: '' })) : 'Nachricht gelöscht'}</span></button>` : '';
    const reacts = Object.entries(m.reactions || {});
    const counts = {};
    reacts.forEach(([, e]) => { counts[e] = (counts[e] || 0) + 1; });
    const seen = mine && m === lastMine ? (m.read ? ' · Gelesen' : ' · Gesendet') : '';
    const sel = ui.sel === m.id;
    return `${sep}<div class="dm-msg ${mine ? 'me' : ''} ${sel ? 'sel' : ''}" data-mid="${m.id}">
      <span class="dm-swipe-ico" aria-hidden="true">${I.reply}</span>
      ${sel ? `<div class="dm-actions">
        <div class="dm-emo" role="toolbar" aria-label="Reagieren">${QUICK_REACTIONS.slice(0, 6).map((e) => `<button data-react="${e}" class="${m.reactions?.[state.me] === e ? 'on' : ''}" aria-label="Mit ${e} reagieren">${e}</button>`).join('')}</div>
        <div class="dm-ops">
          <button data-reply="${m.id}">${I.reply}Antworten</button>
          ${m.text ? `<button data-copy="${m.id}">${I.copy}Kopieren</button>` : ''}
          ${m.sticker && !stickerLibOf().some((x) => x.data === m.sticker.data) ? `<button data-stksave="${m.id}">${I.sticker}Speichern</button>` : ''}
          ${mine ? `<button class="danger" data-dmdel="${m.id}">${I.trash}Löschen</button>` : ''}
        </div>
      </div>` : ''}
      <div class="dm-bubble ${kind} ${quote ? 'has-quote' : ''}">${quote}${body}</div>
      ${reacts.length ? `<button class="dm-reacts" data-react-list="${m.id}" title="${esc(reacts.map(([who, e]) => `${e} ${nameOf(who)}`).join(', '))}">${Object.entries(counts).map(([e, n]) => `${e}${n > 1 ? `<small>${n}</small>` : ''}`).join('')}</button>` : ''}
      <div class="dm-meta"><span>${hhmm(m.createdAt)}${seen}</span></div>
    </div>`;
  }).join('');
}

function dmReact(msgId, emoji) {
  const m = state.messages.find((x) => x.id === msgId);
  if (!m) return;
  const removing = m.reactions?.[state.me] === emoji;
  mutate('messages', msgId, (x) => {
    const r = { ...(x.reactions || {}) };
    if (r[state.me] === emoji) delete r[state.me]; else r[state.me] = emoji;
    return { ...x, reactions: r };
  });
  haptic(8);
  if (!removing && m.author !== state.me) {
    emit('dm', { title: `${emoji} ${myName()} hat reagiert`, body: snippet(dmPreview({ ...m, author: '' }), 120), to: [m.author], tab: `dm:${state.me}`, tag: `dmr-${msgId}` });
  }
}
function dmDelete(m) {
  removeDoc('messages', m.id);
  (m.media || []).forEach((x) => removeMedia(store, x));
  if (m.voice?.audioId) store.remove('audio', m.voice.audioId).catch(() => {});
}


function chatSheet(id) {
  const other = member(id);
  if (!other || id === state.me) return;
  if (sheets.some((s) => s.dmWith === id)) return;
  let lastHtml = '';
  const ui = { sel: null, reply: null };
  let root = null; // Sheet-Element (steht schon in onMount bereit)
  let holdRec = null; // laufende Aufnahme per Gedrückthalten
  let stick = true; // unten bleiben (beim Öffnen und solange man nicht selbst hochscrollt)
  const api = openSheet({
    title: dn(id),
    onClose: () => holdRec?.cancel(),
    html: `<div class="dm-pres small muted" id="dm-pres">${presenceText(id)}</div>
      <div class="dm-list" id="dmlist"></div>
      <div class="dm-replybar" id="dm-rb" hidden></div>
      <form class="composer dm-bar" id="dmf">
        <button type="button" class="icon-btn dm-tool dm-help-btn" id="dm-help" aria-label="Goon-Hilfe anfragen" title="Goon-Hilfe anfragen">🆘</button>
        <button type="button" class="icon-btn dm-tool dm-help-btn" id="dm-meet" aria-label="Zum Treffen einladen" title="Treffen ausmachen">📅</button>
        <label class="icon-btn dm-tool" aria-label="Foto, GIF oder Video senden" title="Foto, GIF oder Video senden">${I.photo}<input type="file" id="dm-file" accept="image/*,video/*" multiple hidden></label>
        <button type="button" class="icon-btn dm-tool" id="dm-stk" aria-label="Sticker senden" title="Sticker">${I.sticker}</button>
        <div id="dmt" class="dm-input" contenteditable="true" role="textbox" aria-multiline="true" spellcheck="true" autocapitalize="sentences" data-ph="Nachricht …" aria-label="Nachricht an ${esc(dn(id))}"></div>
        <button type="button" class="send" id="dm-mic" aria-label="Sprachnachricht aufnehmen">${I.mic}</button>
        <button type="submit" class="send" id="dm-send" aria-label="Senden" hidden>${I.send}</button>
      </form>`,
    refresh: (api) => {
      if (!member(id)) return api.close();
      $('#dm-pres', api.el).innerHTML = presenceText(id);
      const h2 = $('.sheet-head h2', api.el); if (h2.textContent !== dn(id)) h2.textContent = dn(id);
      paint();
      if (!document.hidden) dmMarkRead(id);
    },
    onMount: (api) => {
      root = api.el;
      api.el.classList.add('dm-sheet');
      const f = $('#dmf', api.el), ta = $('#dmt', api.el), list = $('#dmlist', api.el);
      keepKeyboardOnSend($('#dm-send', f), f);
      ensureStickerSub();
      // Nachgeladene Bilder, Sticker & Videos machen den Chat höher → dann wieder ganz nach unten
      const toBottom = () => { if (stick && !ui.sel) list.scrollTop = list.scrollHeight; };
      list.addEventListener('scroll', () => { stick = list.scrollHeight - list.scrollTop - list.clientHeight < 60; }, { passive: true });
      list.addEventListener('load', toBottom, true);
      list.addEventListener('loadedmetadata', toBottom, true);
      try { new ResizeObserver(toBottom).observe(list); } catch { /* ältere Browser */ }
      const textOf = () => (ta.innerText || '').replace(/\u00a0/g, ' ').replace(/\n$/, '');
      const sync = () => { const has = !!textOf().trim(); $('#dm-send', f).hidden = !has; $('#dm-mic', f).hidden = has; };
      // Sticker/Bilder aus der Tastatur (iPhone-Sticker, Genmoji, Gboard) oder eingefügte Bilder → als Sticker senden
      const sendKbSticker = async (src) => {
        try {
          const st = await imageToSticker(src);
          sendDm(id, { sticker: st, ...replyData() }, { pushBody: '🌟 Sticker' });
          setReply(null);
          setTimeout(() => { list.scrollTop = list.scrollHeight; }, 80);
        } catch (err) { console.error(err); toast('⚠️ Der Sticker konnte nicht gesendet werden'); }
      };
      const imgFiles = (dt) => [...(dt?.files || [])].filter((x) => x.type.startsWith('image/'));
      const sendFiles = (files) => files.slice(0, 4).forEach((x) => { const u = URL.createObjectURL(x); sendKbSticker(u).finally(() => setTimeout(() => URL.revokeObjectURL(u), 4000)); });
      ta.addEventListener('beforeinput', (e) => {
        const files = imgFiles(e.dataTransfer);
        if (files.length) { e.preventDefault(); sendFiles(files); }
      });
      ta.addEventListener('paste', (e) => {
        e.preventDefault();
        const files = imgFiles(e.clipboardData);
        if (files.length) return sendFiles(files);
        const text = e.clipboardData?.getData('text/plain') || '';
        if (text) document.execCommand('insertText', false, text);
      });
      ta.addEventListener('drop', (e) => {
        const files = imgFiles(e.dataTransfer);
        e.preventDefault();
        if (files.length) sendFiles(files);
      });
      ta.addEventListener('input', () => {
        // eingefügte Bilder herausnehmen und als Sticker senden
        ta.querySelectorAll('img, picture').forEach((el) => {
          const im = el.tagName === 'IMG' ? el : el.querySelector('img');
          const src = im?.currentSrc || im?.src;
          el.remove();
          if (src) sendKbSticker(src);
        });
        // nur reiner Text: Formatierungen entfernen, leeres Feld wirklich leer (Platzhalter)
        if (ta.querySelector(':not(br):not(div):not(span)')) { const t = textOf(); ta.textContent = t; placeCaretEnd(ta); }
        if (!textOf().trim() && !ta.querySelector('img')) ta.innerHTML = '';
        sync();
      });
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(hover: hover)').matches) { e.preventDefault(); f.requestSubmit(); } });
      f.onsubmit = (e) => {
        e.preventDefault();
        const text = textOf().trim().slice(0, 2000);
        if (!text) return;
        ta.innerHTML = ''; sync();
        sendDm(id, { text, ...replyData() });
        setReply(null);
        setTimeout(() => { list.scrollTop = list.scrollHeight; }, 60);
        // Handy/Tablet: Tastatur nach dem Senden schließen (öffnet sich nur durch Antippen des Felds); PC: weiterschreiben
        if (matchMedia('(hover: none) and (pointer: coarse)').matches) ta.blur(); else ta.focus();
      };
      holdRec = attachHoldToRecord({
        form: f, mic: $('#dm-mic', f), to: id,
        onTap: () => dmVoiceSheet(id, replyData(), () => setReply(null)),
        getExtra: replyData,
        onSent: () => { setReply(null); setTimeout(() => { list.scrollTop = list.scrollHeight; }, 80); },
      });
      $('#dm-stk', f).onclick = () => stickerPanel(id, replyData(), () => { setReply(null); setTimeout(() => { list.scrollTop = list.scrollHeight; }, 80); });
      $('#dm-file', f).onchange = (e) => {
        const files = [...e.target.files];
        e.target.value = '';
        if (files.length) dmMediaSheet(id, files, replyData(), () => setReply(null));
      };
      $('#dm-help', f).onclick = () => requestHelp(id);
      $('#dm-meet', f).onclick = () => meetSheet(id);
      // Goon-Hilfe: Datei für eine Anfrage gewählt / Einmal-Foto oder -Video öffnen
      list.addEventListener('change', (e) => {
        const inp = e.target.closest('[data-help-file]');
        if (!inp) return;
        const file = inp.files?.[0]; const req = inp.dataset.helpFile; inp.value = '';
        if (file) sendHelp(id, req, file);
      });
      $('#dm-rb', api.el).addEventListener('click', (e) => { if (e.target.closest('[data-rb-x]')) setReply(null); });

      // Gedrückt halten → Menü (Reaktionen, Antworten, Kopieren, Löschen)
      // Tippen auf eine Antwort → zur zitierten Nachricht springen
      let swiped = false;
      const jumpTo = (mid) => {
        const t = $(`[data-mid="${CSS.escape(mid)}"]`, list);
        if (!t) return toast('Die Nachricht gibt es nicht mehr');
        t.scrollIntoView({ behavior: 'smooth', block: 'center' });
        t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
        setTimeout(() => t.classList.remove('flash'), 1500);
      };
      const openMenu = (mid) => { ui.sel = mid; haptic(15); getSelection()?.removeAllRanges(); paint(); };
      list.addEventListener('contextmenu', (e) => {
        const msg = e.target.closest('.dm-msg');
        if (!msg || e.target.closest('video')) return;
        e.preventDefault();
        openMenu(msg.dataset.mid);
      });
      list.addEventListener('click', async (e) => {
        if (swiped) { swiped = false; return; }
        if (Date.now() - lpAt < 450 && !e.target.closest('.dm-actions')) return;
        const cp = e.target.closest('[data-copy]');
        if (cp) {
          const m = state.messages.find((x) => x.id === cp.dataset.copy);
          ui.sel = null; paint();
          try { await navigator.clipboard.writeText(m?.text || ''); toast('📋 Kopiert'); } catch { toast('Kopieren hat nicht geklappt'); }
          return;
        }
        const sv = e.target.closest('[data-stksave]');
        if (sv) {
          const m = state.messages.find((x) => x.id === sv.dataset.stksave);
          ui.sel = null; paint();
          if (m?.sticker) saveSticker(m.sticker.data, m.sticker.w, m.sticker.h);
          return;
        }
        const r = e.target.closest('[data-react]');
        if (r) { dmReact(ui.sel, r.dataset.react); ui.sel = null; return paint(); }
        const rp = e.target.closest('[data-reply]');
        if (rp) { ui.sel = null; setReply(rp.dataset.reply); return paint(); }
        const d = e.target.closest('[data-dmdel]');
        if (d) {
          const m = state.messages.find((x) => x.id === d.dataset.dmdel);
          if (m && await confirmSheet('Nachricht für euch beide löschen?')) { ui.sel = null; dmDelete(m); }
          return;
        }
        if (ui.sel && !e.target.closest('.dm-actions')) { ui.sel = null; paint(); return; }
        const my = e.target.closest('[data-meet-yes]');
        if (my) return answerMeet(id, my.dataset.meetYes, true);
        const mn = e.target.closest('[data-meet-no]');
        if (mn) return answerMeet(id, mn.dataset.meetNo, false);
        const mc = e.target.closest('[data-meet-cancel]');
        if (mc) {
          const m = state.messages.find((x) => x.id === mc.dataset.meetCancel);
          if (m && await confirmSheet('Einladung zurückziehen? Sie verschwindet für euch beide.', 'Zurückziehen')) dmDelete(m);
          return;
        }
        const ho = e.target.closest('[data-help-open]');
        if (ho) return openOnce(ho.dataset.helpOpen);
        const hn = e.target.closest('[data-help-no]');
        if (hn) return declineHelp(id, hn.dataset.helpNo);
        if (e.target.closest('[data-help-file]') || e.target.closest('.dm-help-acts')) return;
        const j = e.target.closest('[data-jump]');
        if (j) return jumpTo(j.dataset.jump);
        if (e.target.closest('[data-react-list]')) {
          const m = state.messages.find((x) => x.id === e.target.closest('[data-react-list]').dataset.reactList);
          if (m) toast(Object.entries(m.reactions || {}).map(([who, em]) => `${em} ${nameOf(who)}`).join(' · '));
          return;
        }
        // Antwort-Nachricht antippen (nicht auf Knöpfe/Tonspur) → zum Original
        const msg = e.target.closest('.dm-msg');
        const m = msg && state.messages.find((x) => x.id === msg.dataset.mid);
        if (m?.replyTo && e.target.closest('.dm-bubble') && !e.target.closest('button, a, .wave, video')) jumpTo(m.replyTo);
      });

      // Nach rechts wischen → antworten
      let sw = null, lp = 0, lpAt = 0;
      const cancelLp = () => { clearTimeout(lp); lp = 0; };
      list.addEventListener('pointerdown', (e) => {
        const msg = e.target.closest('.dm-msg');
        if (!msg || e.target.closest('.wave, .dm-actions, .dm-help-acts, [data-help-open]') || (e.pointerType === 'mouse' && e.button !== 0)) return;
        sw = { el: msg, x: e.clientX, y: e.clientY, dx: 0, on: false, id: e.pointerId };
        cancelLp();
        if (e.target.closest('.dm-bubble')) {
          lp = setTimeout(() => {
            lp = 0;
            if (!sw || sw.on) return;
            sw = null;
            lpAt = Date.now(); // den Klick beim Loslassen ignorieren
            openMenu(msg.dataset.mid);
          }, 450);
        }
      });
      list.addEventListener('pointermove', (e) => {
        if (!sw || e.pointerId !== sw.id) return;
        const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) cancelLp();
        if (!sw.on) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }
          if (dx > 12 && dx > Math.abs(dy) * 1.5) { sw.on = true; sw.el.classList.add('swiping'); getSelection()?.removeAllRanges(); try { list.setPointerCapture(e.pointerId); } catch { /* egal */ } }
          else return;
        }
        e.preventDefault();
        sw.dx = Math.max(0, Math.min(90, dx));
        sw.el.style.setProperty('--sx', `${sw.dx}px`);
        sw.el.classList.toggle('armed', sw.dx > 60);
      });
      const end = () => {
        cancelLp();
        if (!sw) return;
        const { el, on, dx } = sw;
        sw = null;
        if (!on) return;
        swiped = true;
        setTimeout(() => { swiped = false; }, 350);
        el.classList.remove('swiping', 'armed');
        el.style.removeProperty('--sx');
        if (dx > 60) { haptic(12); setReply(el.dataset.mid); ta.focus(); }
      };
      list.addEventListener('pointerup', end);
      list.addEventListener('pointercancel', end);
      list.addEventListener('scroll', cancelLp, { passive: true });

      api.refresh(api);
    },
  });
  api.dmWith = id;

  function replyData() { return ui.reply ? { replyTo: ui.reply } : {}; }
  function setReply(mid) {
    ui.reply = mid;
    const bar = $('#dm-rb', root);
    const m = mid && state.messages.find((x) => x.id === mid);
    bar.hidden = !m;
    if (m) {
      bar.innerHTML = `<span class="dm-rb-ico">${I.reply}</span><div class="dm-rb-txt"><b>Antwort an ${esc(m.author === state.me ? 'dich selbst' : dn(m.author))}</b><span>${esc(dmPreview({ ...m, author: '' }))}</span></div>
        <button type="button" class="icon-btn" data-rb-x aria-label="Antwort abbrechen">${I.close}</button>`;
    }
  }
  function paint() {
    const l = root && $('#dmlist', root);
    if (!l) return;
    const html = dmMessagesHtml(id, ui);
    if (html === lastHtml) return;
    const atBottom = !lastHtml || stick || l.scrollHeight - l.scrollTop - l.clientHeight < 60;
    lastHtml = html;
    l.innerHTML = html;
    updateVoiceUI();
    hydrateMedia();
    if (atBottom && !ui.sel) l.scrollTop = l.scrollHeight;
  }
}

/* ─── Sticker: eigene Sticker aus Fotos zuschneiden und im Privatchat senden ──────────────────
   Gespeichert in „stickers“ (je Person, owners: [id]). Eine Nachricht trägt das Bild selbst mit,
   damit gesendete Sticker auch dann sichtbar bleiben, wenn sie aus der Sammlung gelöscht werden. */
let stickerUnsub = null, stickerFor = null;
const stickerLibOf = () => [...(state.stickers || [])].filter((x) => x.owners?.includes(state.me)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
const stickerListeners = new Set();
function ensureStickerSub() {
  if (!store || !state.me || stickerFor === state.me) return;
  stickerUnsub?.();
  stickerFor = state.me; state.stickers = [];
  stickerUnsub = store.subscribe('stickers', (list) => {
    state.stickers = list;
    stickerListeners.forEach((f) => f());
  }, { field: 'owners', contains: state.me });
}
function saveSticker(data, w, h) {
  ensureStickerSub();
  state.stickers ||= [];
  if (stickerLibOf().some((s) => s.data === data)) return toast('Den Sticker hast du schon 😊');
  addDoc('stickers', { owners: [state.me], data, w, h, createdAt: Date.now() });
  stickerListeners.forEach((f) => f());
  toast('🌟 Sticker gespeichert');
}

function stickerPanel(to, extra = {}, onSent, { hint = '', onPick = null } = {}) {
  ensureStickerSub();
  let editing = false, draw = null;
  openSheet({
    title: '🌟 Sticker',
    html: `<div class="stk-top"><span class="small muted">${esc(hint || `Antippen zum Senden an ${dn(to)}`)}</span><button type="button" class="link-btn" id="stk-edit" hidden>Bearbeiten</button></div>
      ${giphyOn() && !onPick ? '<button type="button" class="giphy-open" id="stk-gif">🔍 GIF suchen <small>GIPHY</small></button>' : ''}
      <div class="stk-grid" id="stk-grid"></div>`,
    onClose: () => stickerListeners.delete(draw),
    onMount: (api) => {
      const grid = $('#stk-grid', api.el), editBtn = $('#stk-edit', api.el);
      draw = () => {
        editBtn.hidden = !stickerLibOf().length;
        editBtn.textContent = editing ? 'Fertig' : 'Bearbeiten';
        grid.classList.toggle('editing', editing);
        // Lückenlos „schlau aneinandergereiht“ (wie eine Fotogalerie): jede Zeile wird mit Stickern in ihrem
        // echten Format gefüllt und dann genau so hoch gemacht, dass sie die Breite exakt ausfüllt – keine Löcher.
        const lib = stickerLibOf();
        const W = Math.floor(grid.clientWidth || api.body.clientWidth - 32 || 320), GAP = 8, H = W < 420 ? 92 : 108;
        const items = [{ ar: 1, html: `<label class="stk-tile stk-new" aria-label="Neuen Sticker erstellen"><span>${I.plus}</span><small>Neuer Sticker</small><input type="file" accept="image/*" hidden id="stk-file"></label>` }]
          .concat(lib.map((st) => ({
            ar: Math.max(0.5, Math.min(2.2, (+st.w || 1) / (+st.h || 1))), // sehr schmale/breite Sticker etwas begrenzen
            html: `<button type="button" class="stk-tile" data-stk="${st.id}" aria-label="Sticker senden"><img alt="" src="${esc(st.data)}">${editing ? `<span class="stk-x" aria-label="Löschen">${I.close}</span>` : ''}</button>`,
          })));
        const rows = []; let row = [];
        const rowW = (r, h) => r.reduce((a, it) => a + it.ar * h, 0) + GAP * (r.length - 1);
        for (const it of items) {
          row.push(it);
          if (rowW(row, H) >= W) { rows.push({ items: row, full: true }); row = []; }
        }
        if (row.length) {
          // dünn besetzte letzte Zeile (viel Leerraum) in die Zeile davor ziehen – die wird dafür etwas niedriger
          const prev = rows[rows.length - 1];
          const merged = prev && [...prev.items, ...row];
          if (prev && rowW(row, H) < W * 0.6 && (W - GAP * (merged.length - 1)) / merged.reduce((a, it) => a + it.ar, 0) >= 58) prev.items = merged;
          else rows.push({ items: row, full: false });
        }
        const rowsHtml = rows.map((r) => {
          const sumAr = r.items.reduce((a, it) => a + it.ar, 0);
          if (r.full) {
            // volle Zeile: Höhe passend zur Breite; Breiten anteilig nach Format → füllt die Zeile immer exakt
            const h = (W - GAP * (r.items.length - 1)) / sumAr;
            return `<div class="stk-line" style="height:${h.toFixed(1)}px">${r.items.map((it) => it.html.replace(/^<(label|button) /, `<$1 style="flex:${it.ar.toFixed(4)} 1 0" `)).join('')}</div>`;
          }
          const h = Math.min(H, (W - GAP * (r.items.length - 1)) / sumAr); // letzte Zeile: normale Höhe, linksbündig
          return `<div class="stk-line" style="height:${h.toFixed(1)}px">${r.items.map((it) => it.html.replace(/^<(label|button) /, `<$1 style="width:${(it.ar * h).toFixed(1)}px" `)).join('')}</div>`;
        }).join('');
        grid.innerHTML = `<div class="stk-rows">${rowsHtml}</div>`
          + (lib.length ? '' : '<p class="small muted stk-hint">Erstelle deinen ersten Sticker aus einem Foto: automatisch, mit einer Form oder frei mit dem Finger ausschneiden ✂️</p>');
        $('#stk-file', grid).onchange = (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) stickerEditor(file); };
      };
      stickerListeners.add(draw);
      draw();
      let lastW = grid.clientWidth;
      try { new ResizeObserver(() => { if (Math.abs(grid.clientWidth - lastW) > 2) { lastW = grid.clientWidth; draw(); } }).observe(grid); } catch { /* ältere Browser */ }
      editBtn.onclick = () => { editing = !editing; draw(); };
      $('#stk-gif', api.el)?.addEventListener('click', () => {
        api.close();
        openGiphy({ onPick: (g) => { sendDm(to, { giphy: g, ...extra }, { pushBody: '🎞️ GIF' }); onSent?.(); } });
      });
      grid.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-stk]');
        if (!b) return;
        const s = stickerLibOf().find((x) => x.id === b.dataset.stk);
        if (!s) return;
        if (editing) {
          if (await confirmSheet('Diesen Sticker aus deiner Sammlung löschen?')) { removeDoc('stickers', s.id); draw(); }
          return;
        }
        if (onPick) { onPick({ data: s.data, w: s.w || 1, h: s.h || 1 }); api.close(); return; }
        sendDm(to, { sticker: { data: s.data, w: s.w || 1, h: s.h || 1 }, ...extra }, { pushBody: '🌟 Sticker' });
        onSent?.();
        api.close();
      });
    },
  });
}

/** Bild (z. B. Sticker aus der Tastatur) → Sticker-Daten, höchstens 384 px, Transparenz bleibt erhalten */
async function imageToSticker(src, { max = 384, limit = 260_000 } = {}) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild nicht lesbar')); i.src = src; });
  const enc = (max) => {
    const f = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * f)); c.height = Math.max(1, Math.round(img.naturalHeight * f));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    let d = c.toDataURL('image/webp', 0.86);
    if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/png');
    return { data: d, w: c.width, h: c.height };
  };
  // so lange verkleinern, bis das Bild klein genug ist (Safari speichert nur PNG – das wird schnell groß)
  let size = max, out = enc(size);
  while (out.data.length > limit && size > 96) { size = Math.round(size * 0.8); out = enc(size); }
  return out;
}
function placeCaretEnd(el) {
  try { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch { /* egal */ }
}

/* ─── Automatisch ausschneiden: Motiv-Erkennung direkt auf dem Gerät (MediaPipe, kostenlos, ohne Upload) ───
   Wird erst beim ersten Benutzen geladen (einmalig ca. 16 MB, danach im Browser-Speicher). */
const MP_VER = '0.10.21';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}`;
const MP_MODEL = 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite';
let segVisionP = null; const segByDelegate = {};
let segmenterP = null; // „schon einmal geladen?“ (für den Hinweis beim ersten Mal)
function loadVision() {
  segVisionP ||= (async () => {
    const vision = await import(`${MP_BASE}/vision_bundle.mjs`);
    const files = await vision.FilesetResolver.forVisionTasks(`${MP_BASE}/wasm`);
    return { vision, files };
  })().catch((e) => { segVisionP = null; throw e; });
  return segVisionP;
}
/** Segmentierer mit CPU (Standard – läuft auf allen Geräten gleich) oder GPU (Ersatzweg) */
function getSegmenter(delegate = 'CPU') {
  segByDelegate[delegate] ||= (async () => {
    const { vision, files } = await loadVision();
    return vision.InteractiveSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: MP_MODEL, delegate }, outputCategoryMask: false, outputConfidenceMasks: true,
    });
  })().catch((e) => { delete segByDelegate[delegate]; throw e; });
  segmenterP = segByDelegate[delegate];
  return segByDelegate[delegate];
}
/** Erkennung mit einem bestimmten Weg; liefert Maske (Canvas in Größe von `small`) + Begrenzung oder null */
async function segmentWith(delegate, small, nx, ny) {
  const seg = await getSegmenter(delegate);
  const res = seg.segment(small, { keypoint: { x: nx, y: ny } });
  try {
    const m = res?.confidenceMasks?.[0];
    if (!m) return null;
    const w = m.width, h = m.height, conf = m.getAsFloat32Array();
    if (!conf?.length) return null;
    const mc = document.createElement('canvas'); mc.width = w; mc.height = h;
    const mx = mc.getContext('2d'), id = mx.createImageData(w, h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
    for (let i = 0; i < conf.length; i++) {
      const a = Math.max(0, Math.min(1, (conf[i] - 0.35) / 0.3)); // weiche Kante
      id.data[i * 4 + 3] = Math.round(a * 255);
      if (a > 0.5) { n++; const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    // nichts oder (fast) alles erkannt → als Fehlversuch werten (typisch für einen hakenden Grafik-Weg)
    if (x1 < 0 || n < conf.length * 0.002 || n >= conf.length * 0.999) return null;
    mx.putImageData(id, 0, 0);
    return { mc, w, h, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
  } finally { res?.close?.(); }
}
/** Motiv an Stelle (nx, ny) (0…1) erkennen → Maske (Canvas in Bildgröße, Alpha = Motiv) + Begrenzung */
async function segmentAt(imgCanvas, nx, ny) {
  // für die Erkennung verkleinern (schneller, weniger Speicher – wichtig auf Handys)
  const f = Math.min(1, 1024 / Math.max(imgCanvas.width, imgCanvas.height));
  let small = imgCanvas;
  if (f < 1) {
    small = document.createElement('canvas'); small.width = Math.round(imgCanvas.width * f); small.height = Math.round(imgCanvas.height * f);
    small.getContext('2d').drawImage(imgCanvas, 0, 0, small.width, small.height);
  }
  let r = null, lastErr = null;
  for (const delegate of ['CPU', 'GPU']) {
    try { r = await segmentWith(delegate, small, nx, ny); } catch (e) { lastErr = e; console.error('Erkennung', delegate, e); r = null; }
    if (r) break;
  }
  if (!r) { if (lastErr) throw lastErr; return null; }
  // Maske auf volle Bildgröße bringen
  const mask = document.createElement('canvas'); mask.width = imgCanvas.width; mask.height = imgCanvas.height;
  const mctx = mask.getContext('2d'); mctx.imageSmoothingQuality = 'high';
  mctx.drawImage(r.mc, 0, 0, mask.width, mask.height);
  const sx = imgCanvas.width / r.w, sy = imgCanvas.height / r.h;
  return { mask, box: { x: r.box.x * sx, y: r.box.y * sy, w: r.box.w * sx, h: r.box.h * sy } };
}

/** Zuschneiden: Form wählen (Kreis, Quadrat, Herz) oder frei mit dem Finger ausschneiden */
async function stickerEditor(file) {
  let img;
  try {
    const url = URL.createObjectURL(file);
    img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Das Bild konnte nicht geöffnet werden')); i.src = url; });
    // große Fotos verkleinern – flüssigeres Verschieben
    const max = 1600, f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    img = c;
  } catch (e) { return toast(`⚠️ ${e.message}`, 4000); }
  const SHAPES = [['auto', '✨', 'Auto'], ['full', '🖼️', 'Ganz'], ['circle', '⭕', 'Kreis'], ['square', '⬜', 'Quadrat'], ['heart', '❤️', 'Herz'], ['free', '✂️', 'Frei']];
  const st = { shape: 'circle', z: 1, ox: 0, oy: 0, border: true, lasso: [], drawing: false, cut: null, busy: false, loadMsg: '' };
  openSheet({
    title: '✂️ Zuschneiden',
    html: `<div class="stk-stage" id="stk-stage"><canvas id="stk-cv"></canvas><canvas class="stk-loupe" id="stk-loupe" aria-hidden="true" hidden></canvas></div>
      <div class="stk-shapes" role="radiogroup" aria-label="Form">${SHAPES.map(([k, e, n]) => `<button type="button" class="chip" data-shape="${k}" role="radio"><span class="e">${e}</span><span>${n}</span></button>`).join('')}</div>
      <p class="small muted center stk-tip" id="stk-tip"></p>
      <div class="stk-row"><span class="small muted">Zoom</span><input type="range" id="stk-zoom" min="1" max="4" step="0.01" value="1" aria-label="Zoom"><label class="stk-border"><input type="checkbox" id="stk-border" checked><span>Rand</span></label></div>
      <div class="sheet-actions"><button class="btn" type="button" data-close>Abbrechen</button><button class="btn primary" type="button" id="stk-save">Speichern</button></div>`,
    onMount: (api) => {
      const stage = $('#stk-stage', api.el), cv = $('#stk-cv', api.el), ctx = cv.getContext('2d');
      const zoom = $('#stk-zoom', api.el), tip = $('#stk-tip', api.el);
      let S = 300, dpr = 1;
      // Lupe beim freien Ausschneiden: zeigt die Stelle unter dem Finger vergrößert (wie beim iPhone)
      const loupe = $('#stk-loupe', api.el), lctx = loupe.getContext('2d');
      const LOUPE = 104, LZOOM = 2.6;
      const showLoupe = ([x, y]) => {
        const ld = Math.min(3, devicePixelRatio || 1);
        if (loupe.width !== LOUPE * ld) { loupe.width = loupe.height = LOUPE * ld; }
        // Finger links oben? → Lupe rechts oben, sonst links oben (nie unter dem Finger)
        loupe.classList.toggle('right', x < LOUPE + 30 && y < LOUPE + 40);
        loupe.hidden = false;
        const src = LOUPE / LZOOM; // Ausschnitt in CSS-Pixeln
        const k = dpr; // Leinwand-Pixel pro CSS-Pixel
        const sx = (x - src / 2) * k, sy = (y - src / 2) * k, sw = src * k;
        lctx.setTransform(1, 0, 0, 1, 0, 0);
        lctx.fillStyle = '#16161c'; lctx.fillRect(0, 0, loupe.width, loupe.height);
        // nur den Teil kopieren, der wirklich auf der Leinwand liegt (am Rand nicht verzerren)
        const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(cv.width, sx + sw), y1 = Math.min(cv.height, sy + sw);
        if (x1 > x0 && y1 > y0) {
          const f = loupe.width / sw;
          lctx.imageSmoothingQuality = 'high';
          lctx.drawImage(cv, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * f, (y0 - sy) * f, (x1 - x0) * f, (y1 - y0) * f);
        }
        // Fadenkreuz in der Mitte = genau dort schneidet der Finger
        const c = loupe.width / 2, r = 7 * ld;
        lctx.lineWidth = 1.6 * ld; lctx.strokeStyle = 'rgba(0,0,0,.55)';
        lctx.beginPath(); lctx.arc(c, c, r + 1.2 * ld, 0, Math.PI * 2); lctx.stroke();
        lctx.strokeStyle = '#fff';
        lctx.beginPath(); lctx.arc(c, c, r, 0, Math.PI * 2); lctx.moveTo(c - r * 2, c); lctx.lineTo(c - r * 1.2, c); lctx.moveTo(c + r * 1.2, c); lctx.lineTo(c + r * 2, c);
        lctx.moveTo(c, c - r * 2); lctx.lineTo(c, c - r * 1.2); lctx.moveTo(c, c + r * 1.2); lctx.lineTo(c, c + r * 2); lctx.stroke();
      };
      const hideLoupe = () => { loupe.hidden = true; };
      const size = () => { S = stage.clientWidth || 300; dpr = Math.min(3, devicePixelRatio || 1); cv.width = S * dpr; cv.height = S * dpr; paint(); };
      // Bildlage: „cover“ in der Fläche, dann Zoom und Verschiebung
      const geo = () => {
        // „Ganz“: komplettes Bild sichtbar (einpassen), sonst Fläche füllen + Zoom/Verschieben
        if (st.shape === 'full') { const m = S * 0.07, sc = Math.min((S - 2 * m) / img.width, (S - 2 * m) / img.height), dw = img.width * sc, dh = img.height * sc; return { sc, x: (S - dw) / 2, y: (S - dh) / 2, dw, dh }; }
        // „Frei“: ganzes Foto sichtbar (nichts abgeschnitten) – sonst füllt das Foto die Fläche
        const base = st.shape === 'free' || st.shape === 'auto' ? Math.min(S / img.width, S / img.height) : Math.max(S / img.width, S / img.height);
        const sc = base * st.z, dw = img.width * sc, dh = img.height * sc;
        return { sc, x: S / 2 - dw / 2 + st.ox, y: S / 2 - dh / 2 + st.oy, dw, dh }; };
      const clampPan = () => { const g = geo(); const mx = Math.max(0, (g.dw - S) / 2), my = Math.max(0, (g.dh - S) / 2); st.ox = Math.max(-mx, Math.min(mx, st.ox)); st.oy = Math.max(-my, Math.min(my, st.oy)); };
      const shapePath = (shape = st.shape) => {
        const p = new Path2D(), m = S * 0.07, w = S - 2 * m;
        if (shape === 'full') { const g = geo(), r = Math.min(g.dw, g.dh) * 0.08, x0 = g.x, y0 = g.y, x1 = g.x + g.dw, y1 = g.y + g.dh; p.moveTo(x0 + r, y0); p.arcTo(x1, y0, x1, y1, r); p.arcTo(x1, y1, x0, y1, r); p.arcTo(x0, y1, x0, y0, r); p.arcTo(x0, y0, x1, y0, r); p.closePath(); }
        else if (shape === 'circle') p.arc(S / 2, S / 2, w / 2, 0, Math.PI * 2);
        else if (shape === 'square') { const r = w * 0.2; p.moveTo(m + r, m); p.arcTo(m + w, m, m + w, m + w, r); p.arcTo(m + w, m + w, m, m + w, r); p.arcTo(m, m + w, m, m, r); p.arcTo(m, m, m + w, m, r); p.closePath(); }
        else if (shape === 'heart') {
          const X = (u) => m + u * w, Y = (v) => m + v * w;
          p.moveTo(X(.5), Y(.97));
          p.bezierCurveTo(X(.12), Y(.72), X(-.04), Y(.46), X(.05), Y(.26));
          p.bezierCurveTo(X(.14), Y(.05), X(.42), Y(.02), X(.5), Y(.24));
          p.bezierCurveTo(X(.58), Y(.02), X(.86), Y(.05), X(.95), Y(.26));
          p.bezierCurveTo(X(1.04), Y(.46), X(.88), Y(.72), X(.5), Y(.97));
          p.closePath();
        } else {
          // Freihand: Punkte liegen in Bildkoordinaten (bleiben beim Zoomen am Motiv)
          const g = geo();
          st.lasso.forEach(([ix, iy], i) => { const x = g.x + ix * g.sc, y = g.y + iy * g.sc; if (i) p.lineTo(x, y); else p.moveTo(x, y); });
          if (!st.drawing) p.closePath();
        }
        return p;
      };
      const lassoOk = () => st.lasso.length > 8;
      function paint() {
        const g = geo();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, S, S);
        ctx.drawImage(img, g.x, g.y, g.dw, g.dh);
        if (st.shape === 'auto') {
          if (st.cut) {
            // außerhalb des erkannten Motivs abdunkeln
            const o = document.createElement('canvas'); o.width = cv.width; o.height = cv.height;
            const ox = o.getContext('2d'); ox.setTransform(dpr, 0, 0, dpr, 0, 0);
            ox.fillStyle = 'rgba(0,0,0,.6)'; ox.fillRect(0, 0, S, S);
            ox.globalCompositeOperation = 'destination-out'; ox.drawImage(st.cut.mask, g.x, g.y, g.dw, g.dh);
            ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(o, 0, 0); ctx.restore();
          }
          zoom.disabled = false; zoom.closest('.stk-row').classList.remove('off');
          tip.textContent = st.busy ? (st.loadMsg || 'Motiv wird erkannt …') : st.cut ? 'Fertig ✨ Anderes Motiv? Einfach antippen' : 'Tippe auf das Motiv, das ausgeschnitten werden soll';
          api.el.querySelectorAll('[data-shape]').forEach((b) => { const on = b.dataset.shape === st.shape; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
          stage.classList.toggle('busy', st.busy);
          return;
        }
        stage.classList.remove('busy');
        const has = st.shape !== 'free' || (lassoOk() && !st.drawing);
        if (has) {
          // außerhalb abdunkeln
          const outside = new Path2D(); outside.rect(0, 0, S, S); outside.addPath(shapePath());
          ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fill(outside, 'evenodd');
        }
        if (st.shape !== 'free' || st.lasso.length > 1) {
          ctx.save(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.setLineDash(st.drawing ? [] : [7, 6]); ctx.lineJoin = ctx.lineCap = 'round';
          ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 3; ctx.stroke(shapePath()); ctx.restore();
        }
        zoom.disabled = st.shape === 'full'; zoom.closest('.stk-row').classList.toggle('off', st.shape === 'full');
        tip.textContent = st.shape === 'full' ? 'Das komplette Bild wird zum Sticker 🖼️' : st.shape === 'free'
          ? (lassoOk() && !st.drawing ? 'Fertig ausgeschnitten ✂️ Nochmal zeichnen, um neu anzufangen' : 'Fahre mit dem Finger einmal um das Motiv herum')
          : 'Ziehen zum Verschieben · mit zwei Fingern oder dem Regler zoomen';
        api.el.querySelectorAll('[data-shape]').forEach((b) => { const on = b.dataset.shape === st.shape; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      }
      $('.stk-shapes', api.el).addEventListener('click', (e) => { const b = e.target.closest('[data-shape]'); if (b) { st.shape = b.dataset.shape; clampPan(); haptic(8); paint(); } });
      zoom.oninput = () => { st.z = +zoom.value; clampPan(); paint(); };
      $('#stk-border', api.el).onchange = (e) => { st.border = e.target.checked; };

      // Gesten: 1 Finger = verschieben (Form) bzw. ausschneiden (Frei), 2 Finger = zoomen und verschieben
      const pts = new Map(); let last = null;
      const local = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const pinch = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; };
      stage.addEventListener('pointerdown', (e) => {
        // Beim Ausschneiden: weitere Finger (z. B. Handballen) ignorieren – sonst zoomt das Bild plötzlich
        if (st.shape === 'free' && st.drawing && pts.size) return;
        try { stage.setPointerCapture(e.pointerId); } catch { /* egal */ }
        pts.set(e.pointerId, local(e));
        if (pts.size === 2) { st.drawing = false; if (st.shape === 'free' && !lassoOk()) st.lasso = []; last = { ...pinch(), z: st.z }; paint(); return; }
        last = null;
        if (st.shape === 'free') { const g = geo(), [x, y] = local(e); st.lasso = [[(x - g.x) / g.sc, (y - g.y) / g.sc]]; st.drawing = true; paint(); showLoupe([x, y]); }
      });
      stage.addEventListener('pointermove', (e) => {
        if (!pts.has(e.pointerId)) return;
        const prev = pts.get(e.pointerId), cur = local(e); pts.set(e.pointerId, cur);
        if (st.shape === 'full') return;
        if (pts.size === 2 && last) {
          const p = pinch();
          st.z = Math.max(1, Math.min(4, last.z * p.d / (last.d || 1))); zoom.value = st.z;
          st.ox += p.cx - last.cx; st.oy += p.cy - last.cy; last = { ...p, z: last.z, d: last.d };
          clampPan(); paint(); return;
        }
        if (pts.size !== 1) return;
        if (st.shape === 'free') {
          if (!st.drawing) return;
          const g = geo(), q = [(cur[0] - g.x) / g.sc, (cur[1] - g.y) / g.sc], l = st.lasso[st.lasso.length - 1];
          if (Math.hypot((q[0] - l[0]) * g.sc, (q[1] - l[1]) * g.sc) >= 3) { st.lasso.push(q); paint(); }
          showLoupe(cur);
        } else if (st.shape !== 'auto') { st.ox += cur[0] - prev[0]; st.oy += cur[1] - prev[1]; clampPan(); paint(); }
      });
      let tapStart = null;
      stage.addEventListener('pointerdown', (e) => { tapStart = pts.size <= 1 ? { x: e.clientX, y: e.clientY, t: Date.now() } : null; }, true);
      const autoCut = async ([x, y]) => {
        if (st.busy) return;
        const g = geo(), nx = (x - g.x) / g.dw, ny = (y - g.y) / g.dh;
        if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return toast('Tippe direkt auf das Foto');
        st.busy = true; st.loadMsg = segmenterP ? '' : 'Erkennung wird geladen … (nur beim ersten Mal)'; paint();
        try {
          const cut = await segmentAt(img, nx, ny);
          if (!cut) toast('Hier wurde kein Motiv erkannt – tippe direkt auf das Motiv 🙂', 3500);
          else { st.cut = cut; haptic(12); }
        } catch (err) {
          console.error(err);
          const why = String(err?.message || err || '').replace(/\s+/g, ' ').slice(0, 80);
          toast(navigator.onLine === false ? 'Für das erste Mal braucht die Erkennung Internet 📶' : `Automatisch ausschneiden hat nicht geklappt – versuch „Frei“ ✂️${why ? ` (${why})` : ''}`, 6000);
        } finally { st.busy = false; st.loadMsg = ''; if (!api.closed) paint(); }
      };
      const up = (e) => {
        if (st.shape === 'auto' && tapStart && !last && pts.size === 1 && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 10 && Date.now() - tapStart.t < 600) autoCut(local(e));
        pts.delete(e.pointerId);
        if (pts.size < 2) last = null;
        if (!pts.size) hideLoupe();
        if (st.drawing && !pts.size) { st.drawing = false; if (!lassoOk()) st.lasso = []; else haptic(12); paint(); }
      };
      stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
      stage.addEventListener('wheel', (e) => { e.preventDefault(); if (st.shape === 'full') return; st.z = Math.max(1, Math.min(4, st.z * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); zoom.value = st.z; clampPan(); paint(); }, { passive: false });

      $('#stk-save', api.el).onclick = () => {
        if (st.shape === 'auto') {
          if (st.busy) return toast('Moment, das Motiv wird noch erkannt …');
          if (!st.cut) return toast('Tippe zuerst auf das Motiv ✨');
          const { mask, box } = st.cut;
          const enc = (O) => {
            const b = st.border ? O * 0.035 : 0, pad = Math.ceil(b) + 2, k = (O - 2 * pad) / Math.max(box.w, box.h);
            const cw = Math.max(1, Math.round(box.w * k)), ch = Math.max(1, Math.round(box.h * k));
            // Motiv mit weicher Kante freistellen
            const cut = document.createElement('canvas'); cut.width = cw; cut.height = ch;
            const cx = cut.getContext('2d');
            cx.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, cw, ch);
            cx.globalCompositeOperation = 'destination-in';
            cx.drawImage(mask, box.x, box.y, box.w, box.h, 0, 0, cw, ch);
            const c = document.createElement('canvas'); c.width = cw + 2 * pad; c.height = ch + 2 * pad;
            const x = c.getContext('2d');
            if (b) {
              // weißer Rand: Umriss rundherum versetzt weiß zeichnen
              const sil = document.createElement('canvas'); sil.width = cw; sil.height = ch;
              const sx = sil.getContext('2d'); sx.drawImage(cut, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#fff'; sx.fillRect(0, 0, cw, ch);
              for (let a = 0; a < 360; a += 12) x.drawImage(sil, pad + Math.cos(a * Math.PI / 180) * b, pad + Math.sin(a * Math.PI / 180) * b);
            }
            x.drawImage(cut, pad, pad);
            let d = c.toDataURL('image/webp', 0.86);
            if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/png');
            return { d, w: c.width, h: c.height };
          };
          let out = enc(384), O = 384;
          while (out.d.length > 260_000 && O > 160) { O = Math.round(O * 0.8); out = enc(O); }
          saveSticker(out.d, out.w, out.h);
          api.close();
          return;
        }
        if (st.shape === 'free' && !lassoOk()) return toast('Schneide zuerst etwas aus ✂️');
        const path = shapePath();
        // Begrenzung der Form
        let bx, by, bw, bh;
        if (st.shape === 'free') {
          const g = geo(), xs = st.lasso.map((p) => g.x + p[0] * g.sc), ys = st.lasso.map((p) => g.y + p[1] * g.sc);
          bx = Math.min(...xs); by = Math.min(...ys); bw = Math.max(...xs) - bx; bh = Math.max(...ys) - by;
          if (Math.min(bw, bh) < 24) return toast('Das Stück ist zu klein – zeichne etwas größer');
        } else if (st.shape === 'full') { const g = geo(); bx = g.x; by = g.y; bw = g.dw; bh = g.dh; } else { const m = S * 0.07; bx = by = m; bw = bh = S - 2 * m; }
        const encode = (O) => {
          const b = st.border ? O * 0.035 : 0, pad = b + 2, k = (O - 2 * pad) / Math.max(bw, bh);
          const c = document.createElement('canvas'); c.width = Math.round(bw * k + 2 * pad); c.height = Math.round(bh * k + 2 * pad);
          const x = c.getContext('2d');
          x.translate(pad - bx * k, pad - by * k); x.scale(k, k);
          if (b) { x.save(); x.lineJoin = 'round'; x.lineWidth = (2 * b) / k; x.strokeStyle = x.fillStyle = '#fff'; x.stroke(path); x.fill(path); x.restore(); }
          x.save(); x.clip(path); const g = geo(); x.drawImage(img, g.x, g.y, g.dw, g.dh); x.restore();
          let d = c.toDataURL('image/webp', 0.86);
          if (!d.startsWith('data:image/webp')) d = c.toDataURL('image/png');
          return { d, w: c.width, h: c.height };
        };
        let out = encode(384);
        if (out.d.length > 260_000) out = encode(288);
        if (out.d.length > 260_000) out = encode(224);
        saveSticker(out.d, out.w, out.h);
        api.close();
      };
      requestAnimationFrame(size);
    },
  });
}

function dmMediaSheet(to, files, extra = {}, onSent) {
  const items = [];
  let processing = 0;
  openSheet({
    title: `📷 An ${dn(to)}`,
    html: `<form id="mf2"><div class="attach" id="dm-att"></div>
      <div class="field"><label for="dm-cap">Text dazu (optional)</label><input id="dm-cap" maxlength="500" placeholder="z. B. Schau mal 😄"></div>
      <div class="sheet-actions"><button class="btn primary" type="submit">${I.send}Senden</button></div></form>`,
    onMount: async (api) => {
      const f = $('#mf2', api.el), att = $('#dm-att', f);
      const draw = () => {
        att.innerHTML = items.map((a, i) => `<div class="att">${(a.kind === 'image' ? a.preview : a.poster) ? `<img alt="" src="${esc(a.kind === 'image' ? a.preview : a.poster)}">` : '<span class="vph"></span>'}${a.kind === 'video' ? `<span class="vplay sm">${I.play}</span>` : ''}<button type="button" class="att-x" data-att-del="${i}" aria-label="Entfernen">${I.close}</button></div>`).join('')
          + '<div class="att loading"><div class="spinner"></div></div>'.repeat(processing);
      };
      att.addEventListener('click', (e) => { const x = e.target.closest('[data-att-del]'); if (x) { items.splice(+x.dataset.attDel, 1); draw(); if (!items.length && !processing) api.close(); } });
      f.onsubmit = async (e) => {
        e.preventDefault();
        if (processing) return toast('Moment, die Dateien werden noch vorbereitet …');
        if (!items.length) return api.close();
        const submit = $('button[type=submit]', f);
        submit.disabled = true;
        try {
          const total = items.reduce((n, a) => n + a.blob.size, 0) || 1;
          let doneBytes = 0;
          const metas = [];
          store.peer = to;
          for (const a of items) {
            metas.push(await uploadMedia(store, a, {
              id: newId(), author: state.me,
              onProgress: (fr) => { submit.textContent = `Sende … ${Math.round(((doneBytes + fr * a.blob.size) / total) * 100)} %`; },
            }));
            doneBytes += a.blob.size;
          }
          const n = metas.length, vids = metas.filter((m) => m.kind === 'video').length;
          sendDm(to, { media: metas, text: $('#dm-cap', f).value.trim(), ...extra }, { pushBody: vids === n ? (n > 1 ? `🎬 ${n} Videos` : '🎬 Video') : vids ? `📷 ${n} Fotos & Videos` : n > 1 ? `📷 ${n} Fotos` : '📷 Foto' });
          onSent?.();
          api.close();
        } catch (err) {
          console.error(err);
          submit.disabled = false;
          submit.innerHTML = `${I.send}Senden`;
          toast(`⚠️ ${err.message || 'Senden fehlgeschlagen'}`, 4500);
        }
      };
      for (const file of files.slice(0, MAX_ITEMS)) {
        processing++; draw();
        try { items.push(await prepareFile(file)); } catch (e) { toast(`⚠️ ${e.message}`, 4500); }
        processing--; draw();
      }
      if (files.length > MAX_ITEMS) toast(`Maximal ${MAX_ITEMS} Fotos/Videos auf einmal`);
      if (!items.length) api.close();
    },
  });
}

function dmVoiceSheet(to, extra = {}, onSent) {
  let recorder = null;
  openSheet({
    title: `🎤 An ${dn(to)}`,
    onClose: () => recorder?.cleanup(),
    html: `<form id="vf"><div data-k="voice">
        <div class="recorder card">
          <div class="rec-wave" id="rw">${'<i></i>'.repeat(40)}</div>
          <div class="rec-time" id="rt">0:00</div>
          <div class="rec-ctrl">
            <button type="button" class="icon-btn lg" id="r-del" hidden aria-label="Verwerfen">${I.trash}</button>
            <button type="button" class="rec-btn" id="r-btn" aria-label="Aufnahme starten"><span class="dot"></span>${I.mic}</button>
            <button type="button" class="icon-btn lg" id="r-play" hidden aria-label="Anhören">${I.play}</button>
          </div>
          <p class="small muted center" id="r-hint" style="margin:10px 0 0">Tippe auf den Knopf, um aufzunehmen</p>
        </div></div>
      <div class="sheet-actions"><button class="btn primary" type="submit">${I.send}Senden</button></div></form>`,
    onMount: (api) => {
      const f = $('#vf', api.el);
      recorder = setupRecorder($('[data-k=voice]', f));
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const r = recorder?.get();
        if (!r) return toast('Nimm zuerst eine Sprachnachricht auf 🎤');
        const submit = $('button[type=submit]', f);
        submit.disabled = true;
        try {
          await sendVoiceDm(to, r, extra);
          onSent?.();
          api.close();
        } catch (e) {
          console.error(e);
          submit.disabled = false;
          toast(`⚠️ ${e.message || 'Konnte die Sprachnachricht nicht speichern'}`, 4500);
        }
      };
    },
  });
}

/* ─── Sprachnachricht per Gedrückthalten (Privatchat) ────────────────────────────────────────
   Gedrückt halten = aufnehmen, loslassen = senden, nach links wischen = abbrechen,
   nach oben wischen = einrasten (freihändig weiter sprechen). Kurzes Antippen öffnet weiter das Aufnahmefenster. */
function createVoiceRecorder({ onTick, onAutoStop } = {}) {
  const MAX_BYTES = 650_000, MAX_SEC = 180;
  const mime = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
    .find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
  let mr = null, stream = null, raf = 0, t0 = 0, levels = [], chunks = [], size = 0, done = null, cancelled = false;
  const cleanup = () => {
    cancelAnimationFrame(raf);
    if (stream) pauseMic();
    stream = null;
  };
  return {
    async start() {
      try { stream = await getMic(); } catch (e) { toast(e.message, 4500); return false; }
      if (cancelled) { cleanup(); return false; }
      chunks = []; size = 0; levels = [];
      const opts = { audioBitsPerSecond: 32000 };
      if (mime) opts.mimeType = mime;
      mr = new MediaRecorder(stream, opts);
      done = new Promise((res) => { mr.onstop = () => res(); });
      mr.ondataavailable = (e) => {
        if (!e.data.size) return;
        chunks.push(e.data); size += e.data.size;
        if (size > MAX_BYTES && mr.state === 'recording') { toast('Maximale Länge erreicht'); onAutoStop?.(); }
      };
      mr.start(400);
      t0 = performance.now();
      try {
        const an = MIC.an;
        if (!an) throw new Error('kein Analyser');
        const buf = new Uint8Array(an.fftSize); let lastPush = 0, lastSec = -1;
        const loop = (ts) => {
          an.getByteTimeDomainData(buf);
          let sum = 0; for (const x of buf) { const d = (x - 128) / 128; sum += d * d; }
          const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 5);
          if (ts - lastPush > 90) { levels.push(lvl); lastPush = ts; }
          const sec = (performance.now() - t0) / 1000;
          if (Math.floor(sec) !== lastSec) { lastSec = Math.floor(sec); onTick?.(sec, lvl); }
          if (sec >= MAX_SEC) { onAutoStop?.(); return; }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        console.error(e);
        const tick = () => { if (!stream) return; const sec = (performance.now() - t0) / 1000; onTick?.(sec, 0); if (sec >= MAX_SEC) { onAutoStop?.(); return; } setTimeout(tick, 200); };
        tick();
      }
      return true;
    },
    /** Beenden und Ergebnis liefern (null = zu kurz / nichts aufgenommen) */
    async stop() {
      const duration = (performance.now() - t0) / 1000;
      if (mr && mr.state !== 'inactive') { mr.stop(); await done; }
      cleanup();
      if (!mr || duration < 0.8 || !chunks.length) return null;
      const blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' });
      const n = 40, peaks = [];
      for (let i = 0; i < n; i++) {
        const sl = levels.slice(Math.floor((i * levels.length) / n), Math.floor(((i + 1) * levels.length) / n));
        peaks.push(sl.length ? Math.max(...sl) : 0);
      }
      const mx = Math.max(0.05, ...peaks);
      return { blob, duration: Math.round(duration * 10) / 10, peaks: peaks.map((v) => +(v / mx).toFixed(2)), mime: blob.type };
    },
    cancel() { cancelled = true; if (mr && mr.state !== 'inactive') mr.stop(); cleanup(); },
  };
}

/** Sprachnachricht speichern und im Privatchat senden */
async function sendVoiceDm(to, r, extra = {}) {
  const data = await blobToDataURL(r.blob);
  if (data.length > 950_000) throw new Error('Die Aufnahme ist zu lang – bitte kürzer aufnehmen');
  const audioId = newId();
  audioCache.set(audioId, data);
  store.peer = to;
  await Promise.race([
    store.add('audio', { id: audioId, data, mime: r.mime, duration: r.duration, author: state.me, createdAt: Date.now() }),
    new Promise((res) => setTimeout(res, 4000)),
  ]);
  sendDm(to, { voice: { audioId, duration: r.duration, peaks: r.peaks, mime: r.mime, heard: [] }, ...extra });
}

/** Mikrofon-Knopf im Chat: Antippen → Aufnahmefenster, Gedrückthalten → direkt aufnehmen */
function attachHoldToRecord({ form, mic, to, onTap, getExtra, onSent }) {
  const bar = document.createElement('div');
  bar.className = 'dm-rec'; bar.hidden = true;
  bar.innerHTML = `<button type="button" class="icon-btn dmr-del" aria-label="Aufnahme verwerfen" hidden>${I.trash}</button>
    <span class="dmr-dot" aria-hidden="true"></span><span class="dmr-time">0:00</span>
    <span class="dmr-hint">‹ Abbrechen</span>`;
  const lock = document.createElement('div');
  lock.className = 'dm-lock'; lock.hidden = true;
  lock.innerHTML = '<span class="lk-ico">🔒</span><span class="lk-arrow">⌃</span>';
  form.append(bar, lock);
  const timeEl = $('.dmr-time', bar), hintEl = $('.dmr-hint', bar), delBtn = $('.dmr-del', bar);
  let st = 'idle', rec = null, holdTimer = 0, sx = 0, sy = 0, pid = null, busy = false, lockUpAt = 0, moveRaf = 0;
  const micIcon = mic.innerHTML;
  const ui = (on) => {
    bar.hidden = !on; lock.hidden = !on || st === 'locked';
    form.classList.toggle('recording', on);
    form.classList.toggle('rec-locked', on && st === 'locked');
    delBtn.hidden = st !== 'locked';
    hintEl.textContent = st === 'locked' ? 'Freihändig' : '‹ Abbrechen';
    mic.innerHTML = on && st === 'locked' ? I.send : micIcon;
    mic.setAttribute('aria-label', on && st === 'locked' ? 'Sprachnachricht senden' : 'Sprachnachricht aufnehmen');
    if (!on) { mic.style.removeProperty('--rx'); lock.style.removeProperty('--ly'); timeEl.textContent = '0:00'; }
  };
  const reset = () => { st = 'idle'; rec = null; pid = null; ui(false); };
  const cancel = (msg) => { rec?.cancel(); reset(); haptic(10); if (msg) toast(msg); };
  const finish = async () => {
    if (!rec || busy) return;
    const r0 = rec; st = 'sending'; busy = true;
    try {
      const r = await r0.stop();
      reset();
      if (!r) { toast('Zu kurz – halte den Knopf etwas länger gedrückt 🎤'); return; }
      await sendVoiceDm(to, r, getExtra?.() || {});
      onSent?.();
    } catch (e) { console.error(e); reset(); toast(`⚠️ ${e.message || 'Konnte die Sprachnachricht nicht speichern'}`, 4500); }
    finally { busy = false; }
  };
  const begin = async () => {
    st = 'starting';
    rec = createVoiceRecorder({
      onTick: (sec) => { timeEl.textContent = fmtDur(sec); },
      onAutoStop: () => finish(),
    });
    ui(true);
    haptic(15);
    const ok = await rec.start();
    if (!ok) { reset(); return; }
    if (st === 'starting') st = 'hold';
    else if (st === 'released') { // schon losgelassen, bevor das Mikrofon bereit war (z. B. Erlaubnis-Abfrage)
      rec.cancel(); reset(); toast('Halte den Mikrofon-Knopf gedrückt, solange du sprichst 🎤', 3500);
    }
  };
  mic.addEventListener('contextmenu', (e) => e.preventDefault());
  mic.addEventListener('pointerdown', (e) => {
    if (busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (st === 'locked') return; // eingerastet: Klick sendet (siehe click)
    e.preventDefault();
    sx = e.clientX; sy = e.clientY; pid = e.pointerId;
    try { mic.setPointerCapture(e.pointerId); } catch { /* egal */ }
    clearTimeout(holdTimer);
    st = 'arming';
    getMic().then(() => { if (st === 'arming' || st === 'idle') pauseMic(); }).catch(() => {}); // vorwärmen – ohne Nachfrage beim nächsten Mal
    holdTimer = setTimeout(() => { if (st === 'arming') begin(); }, 180);
  });
  mic.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid || !['hold', 'starting'].includes(st)) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    const rx = Math.max(-140, Math.min(0, dx)), ly = Math.max(-60, Math.min(0, dy));
    if (!moveRaf) moveRaf = requestAnimationFrame(() => { moveRaf = 0; mic.style.setProperty('--rx', `${rx}px`); lock.style.setProperty('--ly', `${ly}px`); });
    if (dy < -70 && st === 'hold') { st = 'locked'; haptic(20); ui(true); return; }
    if (dx < -110) cancel('Aufnahme verworfen');
  });
  const up = (e) => {
    if (e.pointerId !== pid) return;
    clearTimeout(holdTimer);
    if (st === 'arming') { st = 'idle'; pid = null; onTap(); return; }
    if (st === 'starting') { st = 'released'; return; }
    if (st === 'hold') finish();
    else if (st === 'locked') lockUpAt = Date.now(); // Loslassen nach dem Einrasten ist kein „Senden“
    pid = null;
  };
  mic.addEventListener('pointerup', up);
  mic.addEventListener('pointercancel', (e) => { if (e.pointerId !== pid) return; clearTimeout(holdTimer); if (st === 'arming') { st = 'idle'; return; } if (st === 'hold' || st === 'starting') cancel(); });
  mic.addEventListener('click', (e) => {
    e.preventDefault();
    if (Date.now() - lockUpAt < 400) return;
    if (st === 'locked') finish();
    else if (st === 'idle' && e.detail === 0) onTap(); // Tastatur (Enter/Leertaste)
  });
  delBtn.addEventListener('click', () => cancel('Aufnahme verworfen'));
  return { cancel: () => { if (st !== 'idle') cancel(); } };
}

function dmListSheet() {
  const html = () => {
    const others = membersSorted().filter((m) => m.id !== state.me);
    if (!others.length) return '<div class="empty"><div class="big">💬</div>Noch keine Goon Buddys. Such deine Freunde im Reiter Buddys.</div>';
    const last = (id) => dmWith(id).at(-1);
    others.sort((a, b) => (last(b.id)?.createdAt || 0) - (last(a.id)?.createdAt || 0));
    return `<div class="list card tight">${others.map((m) => {
      const l = last(m.id), n = dmUnread(m.id);
      return `<button class="list-item" data-dm="${m.id}">
        ${avatar(m.id, 44)}
        <div class="main"><div class="title">${esc(dn(m.id))}</div>
          <div class="sub ${n ? 'strong' : ''}">${l ? esc(dmPreview(l)) : 'Noch keine Nachrichten'}</div></div>
        <div class="dm-side">${l ? `<span class="small muted">${esc(shortTime(l.createdAt))}</span>` : ''}${n ? `<b class="badge">${n}</b>` : ''}</div>
      </button>`;
    }).join('')}</div>
    <p class="small muted center" style="margin:14px 8px 0">🔒 Privatnachrichten sehen nur ihr beide.</p>`;
  };
  openSheet({
    title: 'Nachrichten',
    html: `<div id="dml">${html()}</div>`,
    refresh: (api) => { $('#dml', api.el).innerHTML = html(); },
    onMount: (api) => {
      api.body.addEventListener('click', (e) => { const b = e.target.closest('[data-dm]'); if (b) chatSheet(b.dataset.dm); });
    },
  });
}



/** Feste Anzeigegröße eines Stickers (Platz ist schon vor dem Laden reserviert → Chat springt nicht) */
function stickerBox(st, max) {
  const w = +st?.w || 1, h = +st?.h || 1, k = max / Math.max(w, h);
  return `width:${Math.round(w * k)}px;height:${Math.round(h * k)}px`;
}


/* ═══ Treffen ausmachen ═══════════════════════════════════════════════════════════════════
   Einladung im Chat (Sex und/oder Blowjob, Zeitpunkt, Ort, Nachricht). Der Buddy sagt zu oder lehnt ab,
   die Antwort ist eine eigene Nachricht. Die eigene, noch offene Einladung lässt sich zurückziehen. */
const MEET_KINDS = { sex: '🔥 Sex', bj: '👄 Blowjob', goon: '🤝 Gemeinsam goonen' };
const meetWhat = (k = []) => { const l = k.map((x) => MEET_KINDS[x]).filter(Boolean); return l.length > 1 ? `${l.slice(0, -1).join(', ')} und ${l.at(-1)}` : l[0] || '📅 Treffen'; };
const meetAnswer = (reqId) => state.messages.find((x) => x.meet?.reply && x.meet.req === reqId) || null;
const fmtMeet = (ts) => new Date(ts).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' Uhr';
const localInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
function meetSheet(to) {
  const d = new Date(Date.now() + 2 * 3600e3); d.setMinutes(0, 0, 0);
  openSheet({
    title: `📅 Treffen mit ${dn(to)}`,
    html: `<form id="mtf">
      <div class="field"><label>Wofür?</label><div class="meet-kinds">
        <label class="meet-chip"><input type="checkbox" name="k" value="sex" checked><span>🔥 Sex</span></label>
        <label class="meet-chip"><input type="checkbox" name="k" value="bj"><span>👄 Blowjob</span></label>
        <label class="meet-chip"><input type="checkbox" name="k" value="goon"><span>🤝 Gemeinsam goonen</span></label></div></div>
      <div class="field"><label for="mt-at">Wann?</label><input id="mt-at" type="datetime-local" required value="${localInput(d)}"></div>
      <div class="field"><label for="mt-place">Wo? (optional)</label><input id="mt-place" maxlength="80" placeholder="z. B. bei mir"></div>
      <div class="field"><label for="mt-note">Nachricht (optional)</label><input id="mt-note" maxlength="200" placeholder="z. B. Lust auf heute Abend? 😏"></div>
      <p class="small muted meet-hint">🔒 Nur ihr beide seht die Einladung. ${esc(dn(to))} kann zusagen oder ablehnen, ganz ohne Druck.</p>
      <div class="sheet-actions"><button class="btn primary" type="submit">📅 Einladung senden</button></div></form>`,
    onMount: (api) => {
      const f = $('#mtf', api.el);
      f.onsubmit = (e) => {
        e.preventDefault();
        const kinds = [...f.querySelectorAll('[name=k]:checked')].map((x) => x.value);
        if (!kinds.length) return toast('Wähle aus, wofür ihr euch treffen wollt');
        const at = new Date($('#mt-at', f).value).getTime();
        if (!at || Number.isNaN(at)) return toast('Bitte wähle einen Zeitpunkt');
        if (at < Date.now() - 10 * 60e3) return toast('Der Zeitpunkt liegt in der Vergangenheit');
        const place = $('#mt-place', f).value.trim().slice(0, 80), note = $('#mt-note', f).value.trim().slice(0, 200);
        sendDm(to, { meet: { kinds, at, ...(place ? { place } : {}), ...(note ? { note } : {}) } }, { pushBody: `📅 lädt dich ein. ${meetWhat(kinds)}, ${fmtMeet(at)}` });
        api.close();
        toast('📅 Einladung gesendet');
      };
    },
  });
}
function answerMeet(to, reqId, yes) {
  if (meetAnswer(reqId)) return;
  sendDm(to, { meet: { reply: yes ? 'yes' : 'no', req: reqId } }, { pushBody: yes ? '✅ hat deiner Einladung zugesagt' : '❌ hat deine Einladung abgelehnt' });
  toast(yes ? '✅ Zugesagt' : 'Einladung abgelehnt');
}
function meetCard(m) {
  const mine = m.author === state.me, x = m.meet || {};
  if (x.reply) {
    const req = state.messages.find((r) => r.id === x.req);
    const what = req?.meet ? `${meetWhat(req.meet.kinds)}, ${fmtMeet(req.meet.at)}` : 'Treffen';
    const who = mine ? 'Du hast' : `${esc(dn(m.author))} hat`;
    return `<div class="dm-help-card meet done"><div class="eyebrow-s">📅 Treffen</div><div class="title">${who} ${x.reply === 'yes' ? 'zugesagt ✅' : 'abgelehnt'}</div><div class="sub">${esc(what)}</div></div>`;
  }
  const ans = meetAnswer(m.id), past = (x.at || 0) < Date.now();
  const info = `<div class="title">${esc(meetWhat(x.kinds))}</div><div class="sub">🕒 ${esc(fmtMeet(x.at))}${x.place ? `<br>📍 ${esc(x.place)}` : ''}</div>${x.note ? `<div class="meet-note">„${esc(x.note)}“</div>` : ''}`;
  const status = ans ? (ans.meet.reply === 'yes' ? '✅ Zugesagt' : '❌ Abgelehnt') : past ? '⌛ Termin ist vorbei' : '';
  if (mine) {
    return `<div class="dm-help-card meet"><div class="eyebrow-s">📅 Deine Einladung</div>${info}<div class="sub meet-st">${status || 'Wartet auf Antwort …'}</div>
      ${!ans && !past ? `<div class="dm-help-acts"><button type="button" class="btn sm ghost" data-meet-cancel="${m.id}">Zurückziehen</button></div>` : ''}</div>`;
  }
  return `<div class="dm-help-card meet"><div class="eyebrow-s">📅 ${esc(dn(m.author))} lädt dich ein</div>${info}
    ${status ? `<div class="sub meet-st">${status}</div>` : `<div class="dm-help-acts"><button type="button" class="btn sm" data-meet-yes="${m.id}">✅ Zusagen</button><button type="button" class="btn sm ghost" data-meet-no="${m.id}">Ablehnen</button></div>`}</div>`;
}

/* ═══ Goon-Hilfe ═══════════════════════════════════════════════════════════════════════════
   Anfrage im Chat → der Buddy schickt ein Dickpic oder Goon-Video. Es lässt sich genau einmal öffnen
   und wird beim Schließen sofort gelöscht (auch der Zwischenspeicher). Ohne Vorschaubild im Chat. */
function helpMedia() { return []; } // Einmal-Medien werden nie über die normale Vorschau geladen
function requestHelp(to) {
  const open = state.messages.some((m) => m.author === state.me && m.to === to && m.help?.kind === 'req'
    && !helpAnswer(m.id) && Date.now() - (m.createdAt || 0) < 6 * 3600e3);
  if (open) return toast('Du hast schon um Goon-Hilfe gebeten 🙂');
  sendDm(to, { help: { kind: 'req' } }, { pushBody: '🆘 bittet dich um Goon-Hilfe' });
  toast('🆘 Goon-Hilfe angefragt');
}
/** Antwort auf eine Anfrage: gesendetes Einmal-Medium oder Ablehnung */
const helpAnswer = (reqId) => state.messages.find((x) => (x.help?.kind === 'once' || x.help?.kind === 'no') && x.help.req === reqId) || null;
function declineHelp(to, reqId) {
  if (helpAnswer(reqId)) return;
  sendDm(to, { help: { kind: 'no', req: reqId } }, { pushBody: '❌ hat deine Anfrage auf Goon-Hilfe abgelehnt' });
  toast('Anfrage abgelehnt');
}
function helpCard(m) {
  const mine = m.author === state.me, h = m.help || {};
  if (h.kind === 'req') {
    const ans = helpAnswer(m.id);
    const status = !ans ? '' : ans.help.kind === 'no' ? 'no' : 'yes';
    if (mine) return `<div class="dm-help-card"><div class="eyebrow-s">🆘 Goon-Hilfe</div><div class="title">Du hast um Goon-Hilfe gebeten</div><div class="sub">${status === 'yes' ? '✓ Beantwortet' : status === 'no' ? '❌ Abgelehnt' : 'Wartet auf Antwort …'}</div></div>`;
    return `<div class="dm-help-card"><div class="eyebrow-s">🆘 Goon-Hilfe</div><div class="title">${esc(dn(m.author))} bittet um Goon-Hilfe</div>
      ${status === 'yes' ? '<div class="sub">✓ Du hast geholfen</div>' : status === 'no' ? '<div class="sub">❌ Du hast abgelehnt</div>' : `<div class="dm-help-acts">
        <label class="btn sm">📷 Dickpic senden<input type="file" accept="image/*" hidden data-help-file="${m.id}"></label>
        <label class="btn sm">🎬 Goon-Video senden<input type="file" accept="video/*" hidden data-help-file="${m.id}"></label>
        <button type="button" class="btn sm ghost" data-help-no="${m.id}">Ablehnen</button></div>
        <div class="sub">👁 Kann nur einmal angesehen werden und löscht sich danach.</div>`}</div>`;
  }
  if (h.kind === 'no') return `<div class="dm-help-card done"><div class="eyebrow-s">🆘 Goon-Hilfe</div><div class="title">${mine ? 'Du hast die Anfrage abgelehnt' : `${esc(dn(m.author))} hat abgelehnt`}</div><div class="sub">❌ Diesmal keine Goon-Hilfe</div></div>`;
  const what = h.media?.kind === 'video' ? 'Goon-Video' : 'Dickpic';
  if (m.expired && !m.viewedAt) return `<div class="dm-help-card done"><div class="eyebrow-s">🔥 Goon-Hilfe</div><div class="title">${what}${mine ? '' : ` von ${esc(dn(m.author))}`}</div><div class="sub">⌛ Nach 4 Wochen abgelaufen und gelöscht</div></div>`;
  if (mine) return `<div class="dm-help-card"><div class="eyebrow-s">🔥 Goon-Hilfe</div><div class="title">${what} gesendet</div><div class="sub">${m.viewedAt ? '✓ Angesehen und gelöscht' : '👁 Noch nicht angesehen'}</div></div>`;
  if (m.viewedAt) return `<div class="dm-help-card done"><div class="eyebrow-s">🔥 Goon-Hilfe</div><div class="title">${what} von ${esc(dn(m.author))}</div><div class="sub">✓ Angesehen und gelöscht</div></div>`;
  return `<button type="button" class="dm-help-card open" data-help-open="${m.id}"><div class="eyebrow-s">🔥 Goon-Hilfe</div><div class="title">${what} von ${esc(dn(m.author))} ansehen</div><div class="sub">👁 Nur einmal ansehbar, danach wird es gelöscht</div></button>`;
}
async function sendHelp(to, reqId, file) {
  let item;
  if (file.type.startsWith('video/')) toast('🎬 Video wird vorbereitet …', 4000);
  try { item = await prepareFile(file); } catch (e) { return toast(`⚠️ ${e.message}`); }
  toast('🔥 Goon-Hilfe wird gesendet …');
  try {
    store.peer = to; store.once = true;
    const meta = await uploadMedia(store, item, { id: newId(), author: state.me });
    meta.thumb = null; meta.poster = null; // keine Vorschau im Chat – nur einmal ansehbar
    sendDm(to, { help: { kind: 'once', req: reqId, media: meta } }, { pushBody: '🔥 hat dir Goon-Hilfe geschickt' });
    toast('🔥 Goon-Hilfe gesendet');
  } catch (e) { console.error(e); toast(`⚠️ ${e.message || 'Senden fehlgeschlagen'}`); }
  finally { store.once = false; if (item?.preview) URL.revokeObjectURL(item.preview); }
}
let onceOpen = false;
async function openOnce(mid) {
  const m = state.messages.find((x) => x.id === mid);
  if (!m || onceOpen || m.author === state.me || m.viewedAt || m.expired || m.help?.kind !== 'once') return;
  const meta = m.help.media;
  if (!(await confirmSheet('Du kannst es nur dieses eine Mal ansehen. Beim Schließen wird es sofort gelöscht.', 'Jetzt ansehen', false))) return;
  onceOpen = true;
  mutate('messages', mid, (x) => ({ ...x, viewedAt: Date.now() })); // sofort als angesehen markieren
  const wrap = document.createElement('div');
  wrap.className = 'viewer once';
  wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
  wrap.innerHTML = `<div class="vbar"><button class="vbtn" data-v="close" aria-label="Schließen und löschen">${I.close}</button><span class="vcount">🔥 Nur einmal · wird beim Schließen gelöscht</span><span></span></div>
    <div class="vstage"><div class="vload"><div class="spinner"></div></div></div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  const stage = $('.vstage', wrap);
  try {
    const u = await loadMediaURL(store, meta);
    if (wrap.isConnected) stage.innerHTML = meta.kind === 'video'
      ? `<video src="${u}" autoplay playsinline controls controlslist="nodownload noplaybackrate" disablepictureinpicture></video>`
      : `<img alt="" src="${u}" draggable="false">`;
  } catch (e) { console.error(e); stage.innerHTML = '<p class="muted center">Das ist nicht mehr verfügbar 😕</p>'; }
  const close = () => {
    $('video', wrap)?.pause();
    stage.innerHTML = '';
    forgetMedia(meta.id);
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 260);
    onceOpen = false;
    removeMedia(store, meta).catch(() => {});
    mutate('messages', mid, (x) => ({ ...x, helpDone: true }));
  };
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-v="close"]')) close(); });
  wrap.addEventListener('contextmenu', (e) => e.preventDefault());
}
/** Angesehene, aber (z. B. wegen geschlossener App) noch nicht gelöschte Einmal-Medien aufräumen */
const swept = new Set();
function sweepOnce() {
  for (const m of state.messages) {
    if (m.to !== state.me || m.help?.kind !== 'once' || m.expired || !m.viewedAt || m.helpDone || swept.has(m.id) || onceOpen) continue;
    swept.add(m.id);
    removeMedia(store, m.help.media).catch(() => {});
    mutate('messages', m.id, (x) => ({ ...x, helpDone: true }));
  }
}

/* ═══ Knöpfe in Nachrichten (Sprachnachricht abspielen, Foto/Video öffnen) ═══ */
document.addEventListener('click', (e) => {
  const b = e.target.closest('.vt-wrap [data-act]');
  if (!b) return;
  if (b.dataset.act === 'voice-play') { e.preventDefault(); playVoice(b.dataset.id); }
  if (b.dataset.act === 'media-open') { e.preventDefault(); openViewer(b.dataset.id, +b.dataset.i || 0); }
});

/* ═══ Verbindung zur App ═══════════════════════════════════════════════════════════════════ */
let unsub = null;
/** Nach der Anmeldung: Chats für diese Person laden. ctx liefert Namen, Profilbilder, Online-Status, Mitteilungen … */
export function initChat(ctx) {
  C = ctx;
  if (state.me === ctx.uid && unsub) return;
  unsub?.(); stickerUnsub?.(); stickerFor = null;
  state.me = ctx.uid; state.messages = []; state.stickers = [];
  store = ctx.store;
  syncMembers();
  unsub = store.subscribe('messages', (list) => { state.messages = list; sweepOnce(); render(); }, { field: 'members', contains: state.me });
}
export function stopChat() {
  unsub?.(); unsub = null; stickerUnsub?.(); stickerUnsub = null; stickerFor = null;
  state.me = null; state.messages = []; state.stickers = [];
  [...sheets].forEach((s) => s.close());
}
/** Buddys (und man selbst) als Chatpartner – nach Änderungen an Freundschaften/Profilen aufrufen */
export function syncMembers() {
  if (!C) return;
  state.members = [state.me, ...C.buddies()].filter(Boolean).map((id) => ({ id, name: C.nameFor(id) }));
  render();
}
export const openChat = (id) => chatSheet(id);
export const openChatList = () => dmListSheet();
export const unreadCount = (id = null) => (state.me ? dmUnread(id) : 0);
export const lastMessageWith = (id) => dmWith(id).at(-1) || null;
export const chatOpen = () => sheets.length > 0;
