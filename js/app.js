import { FIREBASE_CONFIG } from './config.js';
import * as db from './db.js';
import { addDays, dayKey, daysBetween, goalStatus, liveStreak, streakAtRisk, validUsername } from './logic.js';

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');
const $dialog = document.getElementById('dialog');

// Lokaler Test mit dem Firebase-Emulator: index.html?emu=1 auf localhost
const EMU = new URLSearchParams(location.search).has('emu') && ['localhost', '127.0.0.1'].includes(location.hostname);
const CONFIG = EMU ? { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-clevergoon', appId: 'demo' } : FIREBASE_CONFIG;

const S = {
  user: null,        // Firebase-Nutzer
  me: undefined,     // Profil (undefined = lädt, null = noch keins)
  goons: [],
  friendships: [],
  profiles: {},      // uid → Profil der Buddys / Anfragenden
  goals: [],
  tab: 'home',
  undo: null,        // { id, timer }
  busy: false,
  search: { q: '', results: [], loading: false },
  authMode: 'login',
  celebrated: new Set(JSON.parse(localStorage.getItem('cg.celebrated') || '[]')),
};
let unsubs = [];
let unwatchProfiles = () => {};
let watchedUids = '';

// ─── Hilfsfunktionen ──────────────────────────────────────────────────────────

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#8b6cff', '#ff4fa3', '#ff8a3d', '#3ddc97', '#35b6ff', '#f5c400', '#e05cff', '#ff5c7a'];
function avatar(p, cls = '') {
  const name = p?.username || '?';
  let h = 0; for (const ch of p?.uid || name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<span class="avatar ${cls}" style="background:${COLORS[h % COLORS.length]}" title="@${esc(name)}">${esc(name[0])}</span>`;
}
const profile = (uid) => (uid === S.user?.uid ? S.me : S.profiles[uid]) || { uid, username: '…' };
const nameOf = (uid) => (uid === S.user?.uid ? 'Du' : '@' + profile(uid).username);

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

let toastTimer;
function toast(msg, action) {
  clearTimeout(toastTimer);
  $toast.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) $toast.querySelector('button').onclick = () => { hideToast(); action.run(); };
  $toast.classList.add('show');
  toastTimer = setTimeout(hideToast, action?.ms || 3200);
}
function hideToast() { $toast.classList.remove('show'); }

function confirmDialog(title, text, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    $dialog.innerHTML = `<form method="dialog" class="dlg">
      <h3>${esc(title)}</h3><p class="muted" style="margin:0">${esc(text)}</p>
      <div class="actions"><button class="btn ghost" value="no">Abbrechen</button><button class="btn ${danger ? 'danger' : ''}" value="yes">${esc(okLabel)}</button></div>
    </form>`;
    $dialog.onclose = () => resolve($dialog.returnValue === 'yes');
    $dialog.showModal();
  });
}

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = COLORS[i % COLORS.length];
    p.style.animationDuration = 1.6 + Math.random() * 1.6 + 's';
    p.style.animationDelay = Math.random() * .4 + 's';
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3800);
}

// ─── Start ────────────────────────────────────────────────────────────────────

async function start() {
  if (!CONFIG) return renderSetup();
  try {
    await db.initFirebase(CONFIG, { emulator: EMU });
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="auth"><div class="card stack"><h2>Keine Verbindung</h2><p class="muted">CleverGoon konnte nicht geladen werden. Prüf deine Internetverbindung und lade die Seite neu.</p><button class="btn" onclick="location.reload()">Neu laden</button></div></div>`;
    return;
  }
  db.onAuth((user) => {
    unsubs.forEach((u) => u()); unsubs = [];
    unwatchProfiles(); watchedUids = '';
    Object.assign(S, { user, me: undefined, goons: [], friendships: [], profiles: {}, goals: [] });
    if (!user) return renderAuth();
    renderLoading();
    unsubs.push(db.watchMe(user.uid, (me) => { S.me = me; render(); }));
  });
}

/** Läuft, sobald ein Profil existiert */
function startData() {
  if (unsubs.length > 1) return;
  const uid = S.user.uid;
  unsubs.push(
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
  unwatchProfiles();
  unwatchProfiles = db.watchUsers(uids, (p) => { S.profiles = p; render(); });
}

function checkCelebrations() {
  for (const g of S.goals) {
    if (S.celebrated.has(g.id)) continue;
    if (goalStatus(g).state === 'done') {
      S.celebrated.add(g.id);
      if (g.createdAt > Date.now() - 1000 * 60 * 60 * 24 * 60) { confetti(); toast(`Ziel geschafft: ${g.title} 🎉`); }
    }
  }
  localStorage.setItem('cg.celebrated', JSON.stringify([...S.celebrated]));
}

// ─── Bildschirme ohne Anmeldung ──────────────────────────────────────────────

function renderSetup() {
  $app.innerHTML = `<div class="auth">
    <div class="logo"><img src="icons/icon.svg" alt=""><h1><span class="brand-text">CleverGoon</span></h1></div>
    <div class="card stack">
      <h3>Fast fertig 🛠️</h3>
      <p class="muted" style="margin:0">Es fehlt noch die Firebase-Konfiguration. Trag sie in <code>js/config.js</code> ein. Die Schritte stehen in der README unter „Firebase einrichten“.</p>
    </div>
  </div>`;
}

function renderLoading() {
  $app.innerHTML = `<div class="splash"><img src="icons/icon.svg" alt="" width="72" height="72"><p>Einen Moment …</p></div>`;
}

function renderAuth(error = '') {
  const reg = S.authMode === 'register';
  $app.innerHTML = `<div class="auth">
    <div class="logo"><img src="icons/icon.svg" alt=""><h1><span class="brand-text">CleverGoon</span></h1>
      <p class="muted" style="margin:0">Ein Knopf. Deine Streak. Deine Goon Buddys.</p></div>
    <form class="card stack" id="authForm" novalidate>
      <div class="seg"><button type="button" data-mode="login" class="${reg ? '' : 'on'}">Anmelden</button><button type="button" data-mode="register" class="${reg ? 'on' : ''}">Registrieren</button></div>
      <label class="field">E-Mail<input class="input" name="email" type="email" autocomplete="email" required></label>
      <label class="field">Passwort<input class="input" name="pw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" minlength="6" required></label>
      <div class="err" id="authErr">${esc(error)}</div>
      <button class="btn block" type="submit">${reg ? 'Konto erstellen' : 'Anmelden'}</button>
      ${reg ? '' : '<button class="btn link" type="button" id="forgot">Passwort vergessen?</button>'}
      <div class="divider">oder</div>
      <button class="btn block google" type="button" id="google">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.6 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.8-6.1C1 16.5 0 20.1 0 24s1 7.5 2.6 10.8l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
        Mit Google ${reg ? 'registrieren' : 'anmelden'}</button>
    </form>
  </div>`;
  const form = $app.querySelector('#authForm');
  const err = $app.querySelector('#authErr');
  form.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { S.authMode = b.dataset.mode; renderAuth(); });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true; err.textContent = '';
    try {
      if (reg) await db.signUp(form.email.value, form.pw.value);
      else await db.signIn(form.email.value, form.pw.value);
    } catch (ex) { err.textContent = db.authError(ex); btn.disabled = false; }
  };
  form.querySelector('#google').onclick = async () => {
    err.textContent = '';
    try { await db.signInGoogle(); } catch (ex) { err.textContent = db.authError(ex); }
  };
  form.querySelector('#forgot')?.addEventListener('click', async () => {
    if (!form.email.value) { err.textContent = 'Gib oben deine E-Mail ein, dann schicken wir dir einen Link.'; return; }
    try { await db.resetPassword(form.email.value); toast('Link zum Zurücksetzen ist unterwegs 📬'); } catch (ex) { err.textContent = db.authError(ex); }
  });
}

function renderUsername(error = '') {
  $app.innerHTML = `<div class="auth">
    <div class="logo"><img src="icons/icon.svg" alt=""><h1>Willkommen! 👋</h1>
      <p class="muted" style="margin:0">Wie sollen dich deine Goon Buddys finden?</p></div>
    <form class="card stack" id="nameForm" novalidate>
      <label class="field">Benutzername<input class="input" name="name" autocomplete="username" maxlength="20" placeholder="z. B. goonmaster3000" autocapitalize="none" spellcheck="false" required></label>
      <p class="muted small" style="margin:0">3–20 Zeichen: Buchstaben, Zahlen, Unterstrich und Punkt.</p>
      <div class="err" id="nameErr">${esc(error)}</div>
      <button class="btn block" type="submit">Los geht's</button>
      <button class="btn link" type="button" id="out">Mit anderem Konto anmelden</button>
    </form>
  </div>`;
  const form = $app.querySelector('#nameForm');
  form.name.focus();
  form.querySelector('#out').onclick = () => db.signOut();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const err = form.querySelector('#nameErr');
    if (!validUsername(name)) { err.textContent = '3–20 Zeichen: Buchstaben, Zahlen, _ und Punkt.'; return; }
    form.querySelector('[type=submit]').disabled = true;
    try { await db.createProfile(S.user.uid, name); } catch (ex) { renderUsername(ex.message); }
  };
}

// ─── Hauptansicht ─────────────────────────────────────────────────────────────

const TABS = [
  ['home', '🔥', 'Goon'],
  ['buddies', '🤝', 'Buddys'],
  ['goals', '🎯', 'Ziele'],
  ['profile', '👤', 'Profil'],
];

function render() {
  if (!S.user) return;
  if (S.me === undefined) return;
  if (S.me === null) return renderUsername();
  startData();

  // Fokus und Eingabe im Suchfeld beim Neuzeichnen erhalten
  const active = document.activeElement;
  const keepSearch = active?.id === 'search' ? { start: active.selectionStart } : null;
  const scroll = window.scrollY;

  const incoming = S.friendships.filter((f) => f.status === 'pending' && f.requestedBy !== S.user.uid).length;
  const views = { home: viewHome, buddies: viewBuddies, goals: viewGoals, profile: viewProfile };
  $app.innerHTML = `<main class="screen">${views[S.tab]()}</main>
    <nav class="nav"><div class="nav-inner">${TABS.map(([id, ic, label]) => `
      <button type="button" data-tab="${id}" class="${S.tab === id ? 'on' : ''}"><span class="ic">${ic}</span>${label}
      ${id === 'buddies' && incoming ? `<span class="dot">${incoming}</span>` : ''}</button>`).join('')}
    </div></nav>`;
  $app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { S.tab = b.dataset.tab; render(); window.scrollTo(0, 0); });
  bind[S.tab]?.();

  if (keepSearch) { const el = document.getElementById('search'); el?.focus(); el?.setSelectionRange(keepSearch.start, keepSearch.start); }
  window.scrollTo(0, scroll);
}

const bind = {};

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
  else if (streakAtRisk(st, today)) hint = `<div class="hint warn">Heute eintragen, sonst ist deine Streak weg!</div>`;
  else hint = `<div class="hint muted">Drück den Knopf und starte eine neue Streak.</div>`;

  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((d) => `
    <div class="d ${d === today ? 'today' : ''}"><div class="c ${days.has(d) ? 'on' : ''}">${days.has(d) ? '🔥' : ''}</div>${d === today ? 'Heute' : weekday(d)}</div>`).join('');

  const activeGoals = S.goals.filter((g) => goalStatus(g, today).state === 'active');

  return `
    <div class="topbar"><div class="mini-logo"><img src="icons/icon.svg" alt=""><span class="brand-text">CleverGoon</span></div><span class="muted small">@${esc(S.me.username)}</span></div>
    <section class="card streak">
      <div class="flame ${streak ? '' : 'off'}">🔥</div>
      <div class="grow"><div class="row" style="gap:8px;align-items:baseline"><span class="num">${streak}</span><span class="lbl">${streak === 1 ? 'Tag' : 'Tage'} Streak</span></div>
        <div class="lbl">Rekord: ${plural(st.best || 0, 'Tag', 'Tage')}</div>${hint}</div>
    </section>
    <section class="goon-wrap">
      <button class="goon" id="goonBtn" type="button" ${S.busy ? 'disabled' : ''} aria-label="Goon eintragen">GOON<small>eintragen</small><span class="ring"></span></button>
      <div class="today-count">Heute: <b>${todayCount}×</b> · Insgesamt: <b>${st.total || 0}×</b></div>
    </section>
    <section class="card stack"><div class="week">${week}</div></section>
    ${buddies.length ? `<section class="card row between" data-go="buddies" style="cursor:pointer">
        <div class="avatars">${buddies.slice(0, 5).map((u) => avatar(profile(u), 'sm')).join('')}</div>
        <div class="grow small"><b>${buddiesToday} von ${buddies.length}</b> ${buddies.length === 1 ? 'Buddy war' : 'Buddys waren'} heute schon dabei</div><span class="muted">›</span>
      </section>` : `<section class="card row between" data-go="buddies" style="cursor:pointer"><div class="grow small">Noch allein unterwegs? <b>Füg deine Goon Buddys hinzu</b> 🤝</div><span class="muted">›</span></section>`}
    ${activeGoals.length ? `<section class="card row between" data-go="goals" style="cursor:pointer"><div class="grow small">🎯 <b>${plural(activeGoals.length, 'aktives Ziel', 'aktive Ziele')}</b> · ${esc(activeGoals[0].title)}${activeGoals.length > 1 ? ' …' : ''}</div><span class="muted">›</span></section>` : ''}
  `;
}

bind.home = () => {
  $app.querySelectorAll('[data-go]').forEach((el) => el.onclick = () => { S.tab = el.dataset.go; render(); });
  const btn = document.getElementById('goonBtn');
  btn.onclick = async () => {
    if (S.busy) return;
    S.busy = true;
    btn.disabled = true;
    btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
    navigator.vibrate?.(30);
    try {
      const before = liveStreak(S.me.stats);
      const { id, stats } = await db.logGoon(S.me, S.goals);
      const msg = stats.current > before ? `Eingetragen! 🔥 ${plural(stats.current, 'Tag', 'Tage')} Streak` : 'Eingetragen! 💦';
      toast(msg, { label: 'Rückgängig', ms: 7000, run: () => undo(id) });
      if (stats.current > 1 && stats.current % 7 === 0 && stats.current > before) confetti();
    } catch (e) {
      console.error(e);
      toast('Das hat nicht geklappt. Versuch es gleich noch mal.');
    } finally {
      setTimeout(() => { S.busy = false; render(); }, 1200); // schützt vor versehentlichem Doppeltippen
    }
  };
};

async function undo(id) {
  try { await db.undoGoon(S.user.uid, id); toast('Eintrag zurückgenommen'); } catch (e) { console.error(e); toast('Rückgängig hat nicht geklappt.'); }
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

  const sr = S.search;
  const results = sr.q.trim().length < 2 ? '' : sr.loading && !sr.results.length ? '<p class="muted small" style="margin:0">Suche …</p>'
    : !sr.results.length ? '<p class="muted small" style="margin:0">Niemanden gefunden.</p>'
    : `<div class="list">${sr.results.map((p) => {
      const rel = relationTo(p.uid);
      const action = { none: `<button class="btn sm" data-req="${p.uid}">Anfragen</button>`, sent: '<span class="badge">Angefragt</span>', received: `<button class="btn sm" data-accept="${p.uid}">Annehmen</button>`, buddy: '<span class="badge ok">Buddy ✓</span>' }[rel];
      return `<div class="item">${avatar(p)}<div class="grow"><div class="name">@${esc(p.username)}</div><div class="sub">🔥 ${liveStreak(p.stats, today)}</div></div>${action}</div>`;
    }).join('')}</div>`;

  return `
    <div class="topbar"><h2>Goon Buddys</h2></div>
    <section class="card stack">
      <input class="input" id="search" type="search" placeholder="Benutzername suchen …" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(sr.q)}">
      ${results}
    </section>
    ${incoming.length ? `<div class="section-title">Anfragen an dich</div><section class="card list">${incoming.map((u) => `
      <div class="item">${avatar(profile(u))}<div class="grow"><div class="name">@${esc(profile(u).username)}</div><div class="sub">möchte dein Goon Buddy sein</div></div>
      <button class="btn sm" data-accept="${u}">Annehmen</button><button class="btn sm ghost" data-remove="${u}" data-kind="decline" aria-label="Ablehnen">✕</button></div>`).join('')}</section>` : ''}
    <div class="section-title">Rangliste</div>
    <section class="card list">
      ${board.map((b, i) => `<div class="item"><span class="rank">${i + 1}</span>${avatar(b.p)}
        <div class="grow"><div class="name">${b.u === me ? 'Du' : '@' + esc(b.p.username)}</div>
          <div class="sub">${b.p.stats?.lastDay === today ? '✓ heute dabei' : 'zuletzt ' + ago(b.p.stats?.lastGoonAt)} · ${b.p.stats?.total || 0}× gesamt</div></div>
        <span class="badge flame">🔥 ${b.s}</span>
        ${b.u === me ? '' : `<button class="btn sm link" data-remove="${b.u}" data-kind="remove" aria-label="Buddy entfernen">⋯</button>`}</div>`).join('')}
      ${board.length === 1 ? '<div class="empty"><span class="big">🫂</span>Such oben nach dem Benutzernamen deiner Freunde und schick ihnen eine Anfrage.</div>' : ''}
    </section>
    ${outgoing.length ? `<div class="section-title">Gesendete Anfragen</div><section class="card list">${outgoing.map((u) => `
      <div class="item">${avatar(profile(u))}<div class="grow"><div class="name">@${esc(profile(u).username)}</div><div class="sub">wartet auf Antwort</div></div>
      <button class="btn sm ghost" data-remove="${u}" data-kind="cancel">Zurückziehen</button></div>`).join('')}</section>` : ''}
  `;
}

let searchTimer;
bind.buddies = () => {
  const input = document.getElementById('search');
  input.oninput = () => {
    S.search.q = input.value;
    clearTimeout(searchTimer);
    if (input.value.trim().length < 2) { S.search.results = []; render(); return; }
    S.search.loading = true;
    searchTimer = setTimeout(async () => {
      const q = input.value;
      try {
        const r = await db.searchUsers(q, S.user.uid);
        if (S.search.q === q) { S.search.results = r; S.search.loading = false; render(); }
      } catch (e) { console.error(e); S.search.loading = false; render(); }
    }, 250);
  };
  $app.querySelectorAll('[data-req]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await db.requestBuddy(S.user.uid, b.dataset.req); toast('Anfrage gesendet 📨'); } catch (e) { console.error(e); toast('Anfrage konnte nicht gesendet werden.'); b.disabled = false; }
  });
  $app.querySelectorAll('[data-accept]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await db.acceptBuddy(S.user.uid, b.dataset.accept); toast('Ihr seid jetzt Goon Buddys 🤝'); } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); b.disabled = false; }
  });
  $app.querySelectorAll('[data-remove]').forEach((b) => b.onclick = async () => {
    const uid = b.dataset.remove; const kind = b.dataset.kind;
    if (kind === 'remove' && !(await confirmDialog('Buddy entfernen?', `Möchtest du @${profile(uid).username} wirklich als Buddy entfernen?`, 'Entfernen', true))) return;
    try { await db.removeBuddy(S.user.uid, uid); toast({ decline: 'Anfrage abgelehnt', cancel: 'Anfrage zurückgezogen', remove: 'Buddy entfernt' }[kind]); } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); }
  });
};

// ── Ziele ──
function viewGoals() {
  const today = dayKey();
  const list = S.goals.map((g) => ({ g, st: goalStatus(g, today) })).sort((a, b) => b.g.createdAt - a.g.createdAt);
  const active = list.filter((x) => x.st.state === 'active');
  const past = list.filter((x) => x.st.state !== 'active');
  return `
    <div class="topbar"><h2>Goon-Ziele</h2><button class="btn sm" id="newGoal">＋ Neues Ziel</button></div>
    ${!list.length ? `<section class="card empty"><span class="big">🎯</span>Noch keine Ziele. Leg ein Ziel an und erreicht es gemeinsam mit euren Buddys!</section>` : ''}
    ${active.map(goalCard).join('')}
    ${past.length ? `<div class="section-title">Abgeschlossen</div>${past.map(goalCard).join('')}` : ''}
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
    body = `<div class="row between small"><b>${st.value} / ${st.target} Goons</b><span class="muted">${fmtDate(g.startDay)} – ${fmtDate(g.endDay)}</span></div>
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
  document.getElementById('newGoal').onclick = openGoalDialog;
  $app.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    const g = S.goals.find((x) => x.id === b.dataset.del);
    if (await confirmDialog('Ziel löschen?', `„${g.title}“ wird für alle Teilnehmer gelöscht.`, 'Löschen', true)) {
      try { await db.deleteGoal(g.id); toast('Ziel gelöscht'); } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); }
    }
  });
  $app.querySelectorAll('[data-leave]').forEach((b) => b.onclick = async () => {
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
      <div class="seg"><button type="button" data-type="count" class="${count ? 'on' : ''}">🔢 Anzahl</button><button type="button" data-type="streak" class="${count ? '' : 'on'}">🔥 Streak</button></div>
      <p class="muted small" style="margin:0">${count ? 'Alle Goons der Teilnehmer zählen zusammen. Schafft ihr die Zahl im Zeitraum?' : 'Jeder Teilnehmer muss jeden Tag mindestens einmal eintragen. Fällt einer aus, ist das Ziel verpasst.'}</p>
      <label class="field">Name<input class="input" name="title" maxlength="60" placeholder="${count ? 'z. B. 50 Goons diese Woche' : 'z. B. Eine Woche durchziehen'}" value="${esc(f.title)}"></label>
      ${count ? `<label class="field">Gemeinsame Anzahl<input class="input" name="target" type="number" min="1" max="10000" inputmode="numeric" value="${f.target}"></label>` : ''}
      <div class="field">${count ? 'Zeitraum' : 'Wie viele Tage am Stück?'}
        <div class="chips">${[3, 7, 14, 30].map((d) => `<button type="button" class="chip ${f.days === d ? 'on' : ''}" data-days="${d}">${d} Tage</button>`).join('')}</div></div>
      <div class="field">Mit wem?
        ${buddies.length ? `<div class="chips">${buddies.map((u) => `<button type="button" class="chip ${f.members.has(u) ? 'on' : ''}" data-member="${u}">@${esc(profile(u).username)}</button>`).join('')}</div>`
          : '<span class="small">Du hast noch keine Buddys. Du kannst das Ziel auch erstmal allein starten.</span>'}</div>
      <div class="err" id="goalErr"></div>
      <div class="actions"><button type="button" class="btn ghost" id="cancel">Abbrechen</button><button class="btn" type="submit">Ziel starten</button></div>
    </form>`;
    const form = $dialog.querySelector('form');
    const keep = () => { f.title = form.title.value; if (form.target) f.target = Number(form.target.value); };
    form.querySelectorAll('[data-type]').forEach((b) => b.onclick = () => { keep(); f.type = b.dataset.type; draw(); });
    form.querySelectorAll('[data-days]').forEach((b) => b.onclick = () => { keep(); f.days = Number(b.dataset.days); draw(); });
    form.querySelectorAll('[data-member]').forEach((b) => b.onclick = () => { keep(); const u = b.dataset.member; f.members.has(u) ? f.members.delete(u) : f.members.add(u); draw(); });
    form.querySelector('#cancel').onclick = () => $dialog.close();
    form.onsubmit = async (e) => {
      e.preventDefault(); keep();
      const err = form.querySelector('#goalErr');
      const target = count ? Math.round(f.target) : f.days;
      if (count && !(target >= 1 && target <= 10000)) { err.textContent = 'Bitte gib eine Anzahl zwischen 1 und 10.000 ein.'; return; }
      const title = f.title.trim() || (count ? `${target} Goons in ${f.days} Tagen` : `${f.days} Tage Streak`);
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
  draw();
  $dialog.onclose = null;
  $dialog.showModal();
}

// ── Profil ──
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
    <div class="topbar"><h2>Profil</h2></div>
    <section class="card row">${avatar(S.me)}<div class="grow"><div class="name" style="font-weight:700">@${esc(S.me.username)}</div><div class="muted small">${esc(S.user.email || '')}</div></div></section>
    <section class="stats">
      <div class="stat"><b>🔥 ${liveStreak(st, today)}</b><span>Aktuelle Streak</span></div>
      <div class="stat"><b>🏆 ${st.best || 0}</b><span>Längste Streak</span></div>
      <div class="stat"><b>${st.total || 0}</b><span>Goons insgesamt</span></div>
      <div class="stat"><b>${thisWeek}</b><span>Letzte 7 Tage</span></div>
    </section>
    <section class="card stack"><div class="row between"><b>Verlauf</b><span class="muted small">${plural(activeDays, 'aktiver Tag', 'aktive Tage')}</span></div><div class="heat">${cells}</div></section>
    <section class="card stack">
      <button class="btn ghost block" id="install" ${installPrompt ? '' : 'hidden'}>📲 App installieren</button>
      <p class="muted small" style="margin:0">Tipp: Auf dem iPhone in Safari auf „Teilen“ → „Zum Home-Bildschirm“ tippen, dann startet CleverGoon wie eine richtige App.</p>
      <button class="btn danger block" id="logout">Abmelden</button>
    </section>
  `;
}

bind.profile = () => {
  document.getElementById('logout').onclick = async () => {
    if (await confirmDialog('Abmelden?', 'Du kannst dich jederzeit wieder anmelden.', 'Abmelden')) db.signOut();
  };
  document.getElementById('install').onclick = async () => { installPrompt?.prompt(); installPrompt = null; render(); };
};

let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (S.tab === 'profile') render(); });

// Um Mitternacht (bzw. beim Zurückkehren in die App) neu zeichnen, damit „heute“ stimmt
let lastDay = dayKey();
document.addEventListener('visibilitychange', () => { if (!document.hidden && dayKey() !== lastDay) { lastDay = dayKey(); render(); } });
setInterval(() => { if (dayKey() !== lastDay) { lastDay = dayKey(); render(); } }, 60000);

if ('serviceWorker' in navigator && !EMU) navigator.serviceWorker.register('sw.js').catch(() => {});

start();
