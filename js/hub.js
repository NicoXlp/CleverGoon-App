// GoonHub (ab 18): Nacktfotos und Goon-Videos im Vollbild-Feed zum Durchwischen.
// Jeder sieht nur, was er selbst und seine bestätigten Buddys posten (abgesichert durch die Regeln).
// Beiträge werden wie alle Fotos und Videos nach 4 Wochen automatisch gelöscht (scripts/cleanup-media.mjs).
import { prepareFile, uploadMedia, loadMediaURL } from './media.js';
import { prepareVideo, unlockVideoAudio, videoErrorText } from './video.js';

let C = null; // Verbindung zur App: me(), buddies(), nameFor, avatarFor, ago, toast, store, loadFeed, addPost, deletePost, like, setAdult
export function initHub(ctx) { C = ctx; }

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const DENIED = 'cg.hubDenied';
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
    <div class="hub-feed" tabindex="-1"></div>`;
  document.body.appendChild(hub);
  document.documentElement.classList.add('hub-lock');
  requestAnimationFrame(() => hub?.classList.add('open'));
  hub.addEventListener('click', onClick);
  hub.addEventListener('dblclick', (e) => e.preventDefault());
  document.addEventListener('keydown', onKey);
  if (C.me()?.adult) start();
  else gate();
}

export function closeHub() {
  if (!hub) return;
  const el = hub; hub = null;
  io?.disconnect(); io = null;
  $$('video', el).forEach((v) => { try { v.pause(); } catch { /* egal */ } });
  el.classList.remove('open');
  document.documentElement.classList.remove('hub-lock');
  document.removeEventListener('keydown', onKey);
  setTimeout(() => el.remove(), 250);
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
async function start() {
  if (!hub) return;
  $('[data-h="add"]', hub).classList.remove('off');
  const feed = $('.hub-feed', hub);
  feed.innerHTML = '<div class="hub-load"><div class="spinner"></div></div>';
  try { posts = await C.loadFeed([C.me().uid, ...C.buddies()]); } catch (e) { console.error(e); posts = []; }
  if (hub) renderFeed();
}

function renderFeed() {
  const feed = $('.hub-feed', hub);
  io?.disconnect();
  if (!posts.length) {
    feed.innerHTML = `<div class="hub-gate"><span class="big">🍆</span><h3>Noch nichts im GoonHub</h3>
      <p>Hier siehst du die Nacktfotos und Goon-Videos deiner Buddys. ${C.buddies().length ? 'Poste als Erstes etwas.' : 'Füge Buddys hinzu, damit du ihre Beiträge siehst.'}</p>
      <button type="button" class="btn" data-h="add">＋ Etwas posten</button></div>`;
    return;
  }
  feed.innerHTML = posts.map(postHtml).join('');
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
  const bg = p.media?.thumb || p.media?.poster;
  return `<article class="hub-post" data-id="${esc(p.id)}">
    ${bg ? `<div class="hub-bg" style="background-image:url('${esc(bg)}')"></div>` : '<div class="hub-bg"></div>'}
    <div class="hub-media"><div class="spinner"></div></div>
    <div class="hub-side">
      <button type="button" class="hub-act ${liked ? 'on' : ''}" data-h="like" aria-label="Herz"><span class="i">${liked ? '❤️' : '🤍'}</span><span class="n">${likes || ''}</span></button>
      ${p.media?.kind === 'video' ? `<button type="button" class="hub-act" data-h="sound" aria-label="Ton"><span class="i">${soundOn ? '🔊' : '🔇'}</span></button>` : ''}
      ${mine ? '<button type="button" class="hub-act" data-h="del" aria-label="Löschen"><span class="i">🗑️</span></button>' : ''}
    </div>
    <div class="hub-info">
      <div class="hub-who">${C.avatarFor(p.uid, 34)}<b>${mine ? 'Du' : esc(C.nameFor(p.uid))}</b><span>${esc(C.ago(p.createdAt))}</span></div>
      ${p.caption ? `<p>${esc(p.caption)}</p>` : ''}
    </div>
  </article>`;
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
  }).catch((e) => {
    console.warn('GoonHub laden', e);
    $('.hub-media', el).innerHTML = '<p class="hub-gone">Dieser Beitrag ist nicht mehr verfügbar 😕</p>';
  });
  return el._loading;
}

/* ── Antippen ── */
let lastTap = { t: 0, id: '' };
async function onClick(e) {
  const b = e.target.closest('[data-h]');
  const art = e.target.closest('.hub-post');
  if (b) {
    const h = b.dataset.h;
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
function paintLike(art, p) {
  const b = $('[data-h="like"]', art);
  const liked = !!p.likes?.[C.me().uid], n = Object.keys(p.likes || {}).length;
  b.classList.toggle('on', liked);
  $('.i', b).textContent = liked ? '❤️' : '🤍';
  $('.n', b).textContent = n || '';
}
async function removePost(art) {
  const p = posts.find((x) => x.id === art.dataset.id);
  if (!p || !(await ask('Beitrag löschen?', 'Er verschwindet sofort für alle deine Buddys.', 'Löschen'))) return;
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
    <label class="hub-pick"><input type="file" accept="image/*,video/*" hidden><span class="hub-prev"><span class="big">📷 🎬</span><span>Foto oder Goon-Video auswählen</span><span class="small muted">Videos bis 60 Sekunden</span></span></label>
    <textarea name="cap" maxlength="300" rows="2" placeholder="Beschreibung (freiwillig)"></textarea>
    <label class="hub-check"><input type="checkbox" name="ok"><span>Ich bin mindestens 18. Auf dem Foto oder Video sind nur Erwachsene zu sehen, die mit dem Teilen einverstanden sind.</span></label>
    <p class="small muted">🔒 Sehen nur deine bestätigten Buddys. Wird nach 4 Wochen automatisch gelöscht.</p>
    <div class="hub-progress" hidden><div class="bar"><i></i></div><span class="small muted"></span></div>
    <div class="hub-acts"><button type="button" class="btn ghost" data-a="cancel">Abbrechen</button><button type="submit" class="btn" disabled>Posten</button></div>
  </form>`;
  hub.appendChild(s);
  const form = $('form', s), input = $('input[type=file]', s), submit = $('[type=submit]', s);
  const sync = () => { submit.disabled = busy || !file || !form.ok.checked; };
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
    if (busy || !file || !form.ok.checked) return;
    busy = true; sync();
    $$('textarea, input', form).forEach((x) => { x.disabled = true; });
    try {
      let item;
      const isVid = file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(file.name);
      if (isVid) {
        progress('Video wird vorbereitet …', 0);
        const v = await prepareVideo(file, (p) => progress(`Video wird verkleinert … ${Math.round(p * 100)} %`, p * 0.5));
        const type = (v.blob.type || 'video/mp4').split(';')[0];
        item = await prepareFile(new File([v.blob], type.includes('webm') ? 'goon.webm' : 'goon.mp4', { type }));
        if (v.dur) item.dur = Math.round(v.dur * 10) / 10;
      } else item = await prepareFile(file);
      progress('Wird hochgeladen …', isVid ? 0.5 : 0);
      const media = await uploadMedia(C.store, item, { id: newId(), author: C.me().uid, onProgress: (p) => progress(`Wird hochgeladen … ${Math.round(p * 100)} %`, (isVid ? 0.5 : 0) + p * (isVid ? 0.5 : 1)) });
      if (item.preview && item.preview !== previewUrl) URL.revokeObjectURL(item.preview);
      const post = await C.addPost({ caption: form.cap.value.trim().slice(0, 300), media });
      posts = [post, ...posts.filter((x) => x.id !== post.id)];
      busy = false; close();
      renderFeed();
      $('.hub-feed', hub).scrollTop = 0;
      C.toast('🔥 Im GoonHub gepostet');
    } catch (ex) {
      console.error('GoonHub posten', ex);
      busy = false;
      $$('textarea, input', form).forEach((x) => { x.disabled = false; });
      $('.hub-progress', s).hidden = true;
      sync();
      C.toast(ex?.code ? videoErrorText(ex) : `⚠️ ${ex?.message || 'Posten hat nicht geklappt'}`);
    }
  };
}
