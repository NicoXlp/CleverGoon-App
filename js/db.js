// Datenschicht: Firebase Auth + Firestore.
//
// Datenmodell (Firestore):
//   users/{uid}                 { uid, username, usernameLower, createdAt, stats:{current,best,lastDay,total,lastGoonAt} }
//   users/{uid}/goons/{id}      { at, day, prev:{...stats}, goals:[{id,type,newDay}] }   – nur für einen selbst lesbar
//   usernames/{usernameLower}   { uid }                                                  – sorgt für eindeutige Namen
//   friendships/{uidA_uidB}     { users:[a,b], status:'pending'|'accepted', requestedBy, createdAt, acceptedAt }
//   goals/{id}                  { title, type:'count'|'streak', target, startDay, endDay, members:[uid],
//                                 createdBy, createdAt, counts:{uid:n}, days:{uid:[day]} }

import { applyGoon, dayKey, emptyStats, friendshipId, goalActiveOn, normalizeUsername, statsAfterDelete, validUsername } from './logic.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

let fs, au, db, auth;
// Wird erfüllt, sobald Firebase geladen ist. Aktionen (Eintragen, Anfragen …) warten darauf,
// damit sie auch funktionieren, wenn man schon tippt, während die App noch den gespeicherten Stand zeigt.
let markReady;
const ready = new Promise((r) => { markReady = r; });

export async function initFirebase(config, { emulator = false } = {}) {
  const [appMod, fsMod, authMod] = await Promise.all([
    import(FB + 'firebase-app.js'),
    import(FB + 'firebase-firestore.js'),
    import(FB + 'firebase-auth.js'),
  ]);
  fs = fsMod; au = authMod;
  const app = appMod.getApps()[0] || appMod.initializeApp(config);
  try {
    db = fs.initializeFirestore(app, emulator ? {} : {
      localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
    });
  } catch { db = fs.getFirestore(app); }
  auth = au.getAuth(app);
  if (emulator) {
    au.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  try { await au.setPersistence(auth, au.browserLocalPersistence); } catch { /* egal */ }
  // Rückkehr von der Google-Anmeldung nebenher prüfen – hält den Start nicht mehr auf
  au.getRedirectResult(auth).catch((e) => console.warn('Redirect-Login', e));
  markReady();
}

// ─── Anmeldung ──────────────────────────────────────────────────────────────

export const onAuth = (cb) => au.onAuthStateChanged(auth, cb);
export const currentUser = () => auth.currentUser;
export const signIn = async (email, pw) => { await ready; return au.signInWithEmailAndPassword(auth, email.trim(), pw); };
export const signUp = async (email, pw) => { await ready; return au.createUserWithEmailAndPassword(auth, email.trim(), pw); };
export const resetPassword = async (email) => { await ready; return au.sendPasswordResetEmail(auth, email.trim()); };
export const signOut = async () => { await ready; return au.signOut(auth); };

/**
 * Mit Google anmelden – immer über das Google-Fenster (Popup).
 * Die Weiterleitung klappt hier nicht zuverlässig: Die Anmeldeseite liegt auf clevergoon.firebaseapp.com, die App auf
 * nicoxlp.github.io, und Safari (auch als App vom Home-Bildschirm) trennt den Speicher beider Seiten. Das Ergebnis der
 * Weiterleitung geht dann verloren und man landet wieder bei der Anmeldung.
 * Wichtig: Das Fenster muss direkt beim Antippen geöffnet werden (kein await davor), sonst blockiert Safari es.
 */
export function signInGoogle() {
  if (!auth) return Promise.reject(Object.assign(new Error('not-ready'), { code: 'app/not-ready' }));
  const provider = new au.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const safari = /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent)
    || matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return au.signInWithPopup(auth, provider).catch((e) => {
    // Nur außerhalb von Safari auf die Weiterleitung ausweichen (dort funktioniert sie)
    if (!safari && ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) {
      return au.signInWithRedirect(auth, provider);
    }
    throw e;
  });
}

/** Verständliche Fehlermeldungen */
export function authError(e) {
  const map = {
    'auth/invalid-email': 'Die E-Mail-Adresse sieht nicht richtig aus.',
    'auth/missing-password': 'Bitte gib ein Passwort ein.',
    'auth/weak-password': 'Das Passwort muss mindestens 6 Zeichen haben.',
    'auth/email-already-in-use': 'Mit dieser E-Mail gibt es schon ein Konto. Melde dich einfach an.',
    'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.',
    'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.',
    'auth/user-not-found': 'Zu dieser E-Mail gibt es kein Konto.',
    'auth/too-many-requests': 'Zu viele Versuche. Warte kurz und probier es dann noch mal.',
    'auth/popup-closed-by-user': 'Die Google-Anmeldung wurde abgebrochen.',
    'auth/popup-blocked': 'Das Google-Fenster wurde blockiert. Erlaube Pop-ups für diese Seite (Einstellungen › Safari › Pop-ups blockieren aus) und tippe noch einmal.',
    'auth/operation-not-supported-in-this-environment': 'Die Google-Anmeldung geht hier gerade nicht. Melde dich bitte mit E-Mail und Passwort an.',
    'auth/web-storage-unsupported': 'Dein Browser blockiert den Speicher für die Anmeldung. Schalte den privaten Modus aus und versuch es noch einmal.',
    'app/not-ready': 'Einen Moment, CleverGoon startet noch. Tippe gleich noch einmal.',
    'auth/cancelled-popup-request': 'Die Google-Anmeldung wurde abgebrochen.',
    'auth/network-request-failed': 'Keine Verbindung zum Internet.',
    'auth/unauthorized-domain': 'Diese Adresse ist in Firebase noch nicht freigegeben (Authentication → Einstellungen → Autorisierte Domains).',
    'auth/operation-not-allowed': 'Diese Anmeldeart ist in Firebase noch nicht aktiviert.',
  };
  return map[e?.code] || e?.message || 'Da ist etwas schiefgelaufen.';
}

// ─── Profil ─────────────────────────────────────────────────────────────────

const userRef = (uid) => fs.doc(db, 'users', uid);

export function watchMe(uid, cb) {
  return fs.onSnapshot(userRef(uid), (s) => cb(s.exists() ? s.data() : null), (e) => console.error('Profil', e));
}

/** Benutzernamen reservieren und Profil anlegen. Wirft Error mit Klartext. */
export async function createProfile(uid, username) {
  await ready;
  const name = String(username).trim();
  const lower = normalizeUsername(name);
  if (!validUsername(lower)) throw new Error('3–20 Zeichen: Buchstaben, Zahlen, _ und Punkt.');
  const nameRef = fs.doc(db, 'usernames', lower);
  try {
    await fs.runTransaction(db, async (tx) => {
      const taken = await tx.get(nameRef);
      if (taken.exists()) throw Object.assign(new Error('taken'), { code: 'taken' });
      tx.set(nameRef, { uid });
      tx.set(userRef(uid), { uid, username: name, usernameLower: lower, createdAt: Date.now(), stats: emptyStats() });
    });
  } catch (e) {
    if (e.code === 'taken' || e.code === 'permission-denied') throw new Error(`„${name}“ ist leider schon vergeben.`);
    throw e;
  }
}

/** Benutzer nach Namensanfang suchen */
export async function searchUsers(prefix, myUid) {
  await ready;
  const p = normalizeUsername(prefix);
  if (p.length < 2) return [];
  const q = fs.query(fs.collection(db, 'users'), fs.where('usernameLower', '>=', p), fs.where('usernameLower', '<=', p + ''), fs.limit(10));
  const snap = await fs.getDocs(q);
  return snap.docs.map((d) => d.data()).filter((u) => u.uid !== myUid);
}

/** Profile mehrerer Nutzer live beobachten (in 30er-Paketen, Firestore-Grenze für 'in') */
export function watchUsers(uids, cb) {
  const result = {};
  const unsubs = [];
  for (let i = 0; i < uids.length; i += 30) {
    const chunk = uids.slice(i, i + 30);
    unsubs.push(fs.onSnapshot(fs.query(fs.collection(db, 'users'), fs.where('uid', 'in', chunk)), (snap) => {
      chunk.forEach((u) => delete result[u]);
      snap.docs.forEach((d) => { result[d.id] = d.data(); });
      cb({ ...result });
    }, (e) => console.error('Buddy-Profile', e)));
  }
  if (!uids.length) queueMicrotask(() => cb({}));
  return () => unsubs.forEach((u) => u());
}

// ─── Profilangaben ──────────────────────────────────────────────────────────
// Öffentlich (users/{uid}): Anzeigename, Profilbild, Farbe, Emoji – und Pronomen, Sexualität,
// Penisgröße nur, wenn man sie auf „öffentlich“ gestellt hat.
// Privat (users/{uid}/private/profile): Pronomen, Sexualität, Penisgröße samt Sichtbarkeit – nur für einen selbst.

const privateRef = (uid) => fs.doc(db, 'users', uid, 'private', 'profile');
// Statistik: normalerweise im Profil (Buddys sehen sie), privat gestellt nur in users/{uid}/private/stats
const privateStatsRef = (uid) => fs.doc(db, 'users', uid, 'private', 'stats');
const putStats = (batch, me, stats) => (me?.statsHidden ? batch.set(privateStatsRef(me.uid), { stats }) : batch.update(userRef(me.uid), { stats }));
export function watchPrivateStats(uid, cb) {
  return fs.onSnapshot(privateStatsRef(uid), (s) => cb(s.exists() ? s.data().stats : null), (e) => console.warn('Private Statistik', e.code || e));
}
/** Statistiken für Buddys sichtbar oder privat stellen */
export async function setStatsHidden(me, hidden, current) {
  await ready;
  const batch = fs.writeBatch(db);
  if (hidden) {
    batch.set(privateStatsRef(me.uid), { stats: current || emptyStats() });
    batch.update(userRef(me.uid), { statsHidden: true, stats: fs.deleteField() });
  } else {
    batch.update(userRef(me.uid), { statsHidden: false, stats: current || emptyStats() });
    batch.delete(privateStatsRef(me.uid));
  }
  await batch.commit();
}
export const SENSITIVE = ['pronouns', 'sexuality', 'penis', 'body'];

/** NSFW-Inhalte (GoonHub) anzeigen oder ausblenden, gilt auf allen Geräten */
export async function setNsfw(uid, on) {
  await ready;
  await fs.setDoc(privateRef(uid), { nsfw: !!on }, { merge: true });
}
export function watchPrivate(uid, cb) {
  return fs.onSnapshot(privateRef(uid), (s) => cb(s.exists() ? s.data() : {}), (e) => { console.error('Private Angaben', e); cb({}); });
}

/**
 * Profil speichern. `p` = { displayName, photo, color, emoji, pronouns, sexuality, penis, vis:{pronouns,sexuality,penis} }
 * vis[x] === true → Angabe erscheint öffentlich, sonst wird sie aus dem öffentlichen Profil entfernt.
 */
export async function saveProfile(uid, p) {
  await ready;
  const pub = {
    displayName: (p.displayName || '').trim().slice(0, 30),
    photo: p.photo || null,
    color: p.color,
    emoji: p.emoji,
  };
  for (const k of SENSITIVE) {
    const val = p[k];
    const has = val !== null && val !== undefined && val !== '';
    pub[k] = p.vis?.[k] && has ? val : fs.deleteField();
  }
  const priv = { vis: { pronouns: !!p.vis?.pronouns, sexuality: !!p.vis?.sexuality, penis: !!p.vis?.penis, body: !!p.vis?.body } };
  for (const k of SENSITIVE) priv[k] = p[k] === '' || p[k] === undefined ? null : p[k];
  const batch = fs.writeBatch(db);
  batch.update(userRef(uid), pub);
  batch.set(privateRef(uid), priv, { merge: true });
  await batch.commit();
}

// ─── Online-Status ──────────────────────────────────────────────────────────

const presenceRef = (uid) => fs.doc(db, 'presence', uid);

/** „Bin da“ melden (oder verbergen). Schlägt still fehl, wenn die Regeln noch nicht veröffentlicht sind. */
export async function setPresence(uid, { hidden, online }) {
  await ready;
  const d = hidden ? { uid, hidden: true } : { uid, hidden: false, online: !!online, lastSeen: Date.now() };
  return fs.setDoc(presenceRef(uid), d).catch((e) => console.warn('Online-Status', e.code || e));
}

/** Online-Status mehrerer Nutzer live (in 30er-Paketen) */
export function watchPresence(uids, cb) {
  const result = {};
  const unsubs = [];
  for (let i = 0; i < uids.length; i += 30) {
    const chunk = uids.slice(i, i + 30);
    unsubs.push(fs.onSnapshot(fs.query(fs.collection(db, 'presence'), fs.where('uid', 'in', chunk)), (snap) => {
      chunk.forEach((u) => delete result[u]);
      snap.docs.forEach((d) => { result[d.id] = d.data(); });
      cb({ ...result });
    }, (e) => console.warn('Online-Status', e.code || e)));
  }
  if (!uids.length) queueMicrotask(() => cb({}));
  return () => unsubs.forEach((u) => u());
}

// ─── Goons ──────────────────────────────────────────────────────────────────

const goonsCol = (uid) => fs.collection(db, 'users', uid, 'goons');

/**
 * Eintrag speichern. Als Batch statt Transaktion, damit es auch offline sofort klappt.
 * `me` = aktuelles Profil, `goals` = meine Ziele (für den gemeinsamen Fortschritt).
 */
/** Beitrag, bei dem eine Goon-Session oder ein Horny-Moment passiert ist (Buddys oder Entdecken), klein und sauber */
const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
const img = (x, n) => (typeof x === 'string' && x.length <= n && /^(https:\/\/|data:image\/)/.test(x) ? x : '');
export function cleanSrc(s) {
  if (!s || typeof s !== 'object') return null;
  const k = s.k === 'buddy' ? 'buddy' : 'disc';
  const out = { k, id: str(s.id, 80), at: Date.now() };
  if (!out.id) return null;
  if (k === 'disc') {
    Object.assign(out, { user: str(s.user, 60), poster: img(s.poster, 600), sd: /^https:\/\/media\.redgifs\.com\//.test(s.sd || '') ? str(s.sd, 600) : '', w: Number(s.w) || 9, h: Number(s.h) || 16 });
  } else {
    Object.assign(out, { by: str(s.by, 80), thumb: img(s.thumb, 120000), kind: s.kind === 'video' ? 'video' : 'image' });
    const m = s.media;
    if (m && typeof m === 'object' && m.id) out.media = { id: str(m.id, 80), mime: str(m.mime, 40), chunks: Math.min(Number(m.chunks) || 0, 200), kind: m.kind === 'video' ? 'video' : 'image' };
  }
  return out;
}

export async function logGoon(me, goals, src = null) {
  await ready;
  const now = Date.now();
  const today = dayKey(now);
  const prev = { ...emptyStats(), ...me.stats };
  const next = applyGoon(prev, today, now);
  const newDay = prev.lastDay !== today;
  const affected = goals.filter((g) => goalActiveOn(g, today) && g.members.includes(me.uid));

  const batch = fs.writeBatch(db);
  const ref = fs.doc(goonsCol(me.uid));
  const from = cleanSrc(src);
  batch.set(ref, { at: now, day: today, prev, goals: affected.map((g) => ({ id: g.id, type: g.type, newDay })), ...(from ? { src: from } : {}) });
  putStats(batch, me, next);
  for (const g of affected) {
    const gRef = fs.doc(db, 'goals', g.id);
    if (g.type === 'count') batch.update(gRef, { [`counts.${me.uid}`]: fs.increment(1) });
    else if (newDay) batch.update(gRef, { [`days.${me.uid}`]: fs.arrayUnion(today) });
  }
  const done = batch.commit();
  // Offline wartet commit() bis zur Verbindung – die Änderung ist aber lokal schon sichtbar.
  await Promise.race([done, new Promise((r) => setTimeout(r, 1500))]);
  done.catch((e) => console.error('Eintrag nicht gespeichert', e));
  // Eintrag für die Buddys (nur Zeitpunkt, Details folgen nur, wenn man sie öffentlich stellt).
  // Getrennt gespeichert: Schlägt er fehl (z. B. Regeln noch nicht veröffentlicht), bleibt die Goon-Session trotzdem.
  fs.setDoc(sessionRef(ref.id), { uid: me.uid, at: now, day: today, pub: {} }).catch((e) => console.warn('Buddy-Eintrag', e.code || e));
  return { id: ref.id, stats: next, at: now, day: today };
}

/** Letzten Eintrag rückgängig machen */
export async function undoGoon(meOrUid, goonId) {
  await ready;
  const me = typeof meOrUid === 'string' ? { uid: meOrUid } : meOrUid;
  const uid = me.uid;
  const ref = fs.doc(goonsCol(uid), goonId);
  const snap = await fs.getDoc(ref);
  if (!snap.exists()) return;
  const g = snap.data();
  const batch = fs.writeBatch(db);
  batch.delete(ref);
  putStats(batch, me, g.prev);
  for (const goal of g.goals || []) {
    const gRef = fs.doc(db, 'goals', goal.id);
    if (goal.type === 'count') batch.update(gRef, { [`counts.${uid}`]: fs.increment(-1) });
    else if (goal.newDay) batch.update(gRef, { [`days.${uid}`]: fs.arrayRemove(g.day) });
  }
  await batch.commit().catch(async (e) => {
    // Ziel wurde evtl. inzwischen gelöscht oder verlassen → nur den Eintrag selbst zurücknehmen
    console.warn('Rückgängig mit Zielen fehlgeschlagen', e);
    const b2 = fs.writeBatch(db);
    b2.delete(ref);
    putStats(b2, me, g.prev);
    await b2.commit();
  });
  // Buddy-Eintrag, Fotos und Video ebenfalls entfernen
  await Promise.all([
    fs.deleteDoc(sessionRef(goonId)), fs.deleteDoc(privatePhotoRef(uid, goonId)), fs.deleteDoc(publicPhotoRef(goonId)), deleteSessionVideo(goonId), syncGrants(uid, goonId, {}),
  ].map((x) => x.catch(() => {})));
}

// ─── Details zu einer Goon-Session ─────────────────────────────────────────
// Privat (nur für einen selbst): alles im Eintrag users/{uid}/goons/{id}, Foto in users/{uid}/goonPhotos/{id}.
// Für Buddys: sessions/{id} mit NUR den öffentlich gestellten Angaben, öffentliches Foto in sessionPhotos/{id}.
// Lesen dürfen das nur bestätigte Buddys (Sicherheitsregeln).

const sessionRef = (id) => fs.doc(db, 'sessions', id);
const privatePhotoRef = (uid, id) => fs.doc(db, 'users', uid, 'goonPhotos', id);
const publicPhotoRef = (id) => fs.doc(db, 'sessionPhotos', id);
export const SESSION_FIELDS = ['feeling', 'feelingText', 'trigger', 'triggerText', 'orgasm', 'amount'];
// Sichtbarkeit gilt je Gruppe: Gefühl (feeling + Text), Auslöser (trigger + Text), Orgasmus, Menge, Foto
const VIS_OF = { feeling: 'feeling', feelingText: 'feeling', trigger: 'trigger', triggerText: 'trigger', orgasm: 'orgasm', amount: 'amount' };

/**
 * Details speichern. d = { feeling, feelingText, trigger, triggerText, orgasm, amount, vis:{feeling,trigger,orgasm,amount,photo} }
 * photo: Data-URL = neues Foto, null = Foto entfernen, undefined = Foto unverändert.
 */
export async function saveSessionDetails(uid, goon, d, photo, video) {
  await ready;
  const details = { vis: { ...d.vis } };
  for (const k of SESSION_FIELDS) details[k] = d[k] === '' || d[k] === undefined ? null : d[k];
  const hasPhoto = photo === undefined ? !!goon.hasPhoto : !!photo;
  const pub = {};
  for (const k of SESSION_FIELDS) if (details.vis[VIS_OF[k]] && details[k] !== null) pub[k] = details[k];
  const hasVideo = video === undefined ? !!goon.hasVideo : !!video;
  // Wer sieht Foto/Video? 'all' = alle Buddys, sonst Liste ausgewählter Buddys (leer = niemand → privat)
  const aud = { photo: d.aud?.photo ?? 'all', video: d.aud?.video ?? 'all' };
  for (const k of ['photo', 'video']) if (Array.isArray(aud[k]) && !aud[k].length) details.vis[k] = false;
  details.aud = aud;
  // Nur „für alle“ steht im Eintrag für die Buddys – Einzelfreigaben verrät er nicht
  if (hasPhoto && details.vis.photo && aud.photo === 'all') pub.photo = true;
  if (hasVideo && details.vis.video && aud.video === 'all') pub.video = true;
  // Privater Teil (muss klappen)
  const batch = fs.writeBatch(db);
  batch.update(fs.doc(goonsCol(uid), goon.id), { details, hasPhoto, hasVideo });
  if (photo) batch.set(privatePhotoRef(uid, goon.id), { photo });
  else if (photo === null) batch.delete(privatePhotoRef(uid, goon.id));
  await batch.commit();
  // Teil für die Buddys (schlägt still fehl, falls die Regeln noch nicht veröffentlicht sind)
  try {
    const b2 = fs.writeBatch(db);
    b2.set(sessionRef(goon.id), { uid, at: goon.at, day: goon.day, pub });
    if (hasPhoto && details.vis.photo) {
      const ph = photo || (await fs.getDoc(privatePhotoRef(uid, goon.id))).data()?.photo;
      if (ph) b2.set(publicPhotoRef(goon.id), { uid, photo: ph, aud: aud.photo === 'all' ? 'all' : 'some' });
    } else b2.delete(publicPhotoRef(goon.id));
    await b2.commit();
  } catch (e) { console.warn('Buddy-Eintrag', e.code || e); }
  // Einzelfreigaben für ausgewählte Buddys abgleichen
  const want = {};
  if (hasPhoto && details.vis.photo && Array.isArray(aud.photo)) aud.photo.forEach((u) => { (want[u] ||= { photo: false, video: false }).photo = true; });
  if (hasVideo && details.vis.video && Array.isArray(aud.video)) aud.video.forEach((u) => { (want[u] ||= { photo: false, video: false }).video = true; });
  await syncGrants(uid, goon.id, want);
  return pub;
}

/** Eigenes Foto einer Goon-Session laden */
export async function loadOwnSessionPhoto(uid, id) {
  await ready;
  const s = await fs.getDoc(privatePhotoRef(uid, id));
  return s.exists() ? s.data().photo : null;
}
/** Öffentliches Foto einer Goon-Session eines Buddys laden */
export async function loadPublicSessionPhoto(id) {
  await ready;
  const s = await fs.getDoc(publicPhotoRef(id));
  return s.exists() ? s.data().photo : null;
}
/** Letzte Goon-Sessions eines Buddys (nur öffentliche Angaben), neueste zuerst */
export async function loadBuddySessions(fid, max = 12) {
  await ready;
  const [snap, grants] = await Promise.all([
    fs.getDocs(fs.query(fs.collection(db, 'sessions'), fs.where('uid', '==', fid), fs.limit(60))),
    myGrantsFrom(fid),
  ]);
  // Einzeln für mich freigegebene Fotos/Videos ergänzen
  return snap.docs.map((x) => {
    const s = { id: x.id, ...x.data() };
    const g = grants[x.id];
    if (g) s.pub = { ...s.pub, ...(g.photo ? { photo: true } : {}), ...(g.video ? { video: true } : {}) };
    return s;
  }).sort((a, b) => b.at - a.at).slice(0, max);
}

// ─── Freigaben für einzelne Buddys ─────────────────────────────────────────
// mediaGrants/{sid}_{viewer}: { owner, sid, viewer, photo, video } – nur Besitzer und Buddy können sie lesen.
const grantsCol = () => fs.collection(db, 'mediaGrants');
async function syncGrants(uid, sid, want) {
  const have = await fs.getDocs(fs.query(grantsCol(), fs.where('owner', '==', uid), fs.where('sid', '==', sid))).catch(() => null);
  const ops = [];
  have?.docs.forEach((d) => { if (!want[d.data().viewer]) ops.push(fs.deleteDoc(d.ref)); });
  for (const [viewer, g] of Object.entries(want)) {
    const cur = have?.docs.find((d) => d.data().viewer === viewer)?.data();
    if (!cur || cur.photo !== g.photo || cur.video !== g.video) ops.push(fs.setDoc(fs.doc(grantsCol(), `${sid}_${viewer}`), { owner: uid, sid, viewer, photo: g.photo, video: g.video }));
  }
  const res = await Promise.allSettled(ops);
  res.filter((r) => r.status === 'rejected').forEach((r) => console.warn('Freigabe', r.reason?.code || r.reason));
}
/** Welche Sessions eines Buddys hat er mir einzeln freigegeben? → { sid: { photo, video } } */
async function myGrantsFrom(owner) {
  const snap = await fs.getDocs(fs.query(grantsCol(), fs.where('viewer', '==', auth.currentUser.uid), fs.where('owner', '==', owner))).catch(() => null);
  return Object.fromEntries((snap?.docs || []).map((d) => [d.data().sid, d.data()]));
}

// ─── Videos zu Goon-Sessions ───────────────────────────────────────────────
// videos/{id}: { uid, public, type, size, chunks, dur, w, h, at } – das Video selbst in Stücken unter
// videos/{id}/chunks/{0…n-1} { data: Bytes } (ein Firestore-Dokument fasst höchstens 1 MB).
// Lesen: man selbst; bestätigte Buddys nur, wenn public = true. Schreiben nur man selbst.
const videoRef = (id) => fs.doc(db, 'videos', id);
const videoChunkRef = (id, i) => fs.doc(db, 'videos', id, 'chunks', String(i));
const VIDEO_CHUNK = 900000;
/** Video hochladen (ersetzt ein vorhandenes). onProgress(0…1) */
export async function saveSessionVideo(uid, goonId, video, isPublic, onProgress = () => {}, aud = 'all') {
  await ready;
  await deleteSessionVideo(goonId).catch(() => {});
  const buf = new Uint8Array(await video.blob.arrayBuffer());
  const n = Math.ceil(buf.length / VIDEO_CHUNK);
  await fs.setDoc(videoRef(goonId), {
    uid, public: !!isPublic, aud: aud === 'all' ? 'all' : 'some', type: (video.blob.type || 'video/mp4').split(';')[0], size: buf.length, chunks: n,
    dur: Math.round((video.dur || 0) * 10) / 10, w: video.w || 0, h: video.h || 0, at: Date.now(),
  });
  try {
    for (let i = 0; i < n; i++) {
      await fs.setDoc(videoChunkRef(goonId, i), { data: fs.Bytes.fromUint8Array(buf.subarray(i * VIDEO_CHUNK, (i + 1) * VIDEO_CHUNK)) });
      onProgress((i + 1) / n);
    }
  } catch (e) { await deleteSessionVideo(goonId).catch(() => {}); throw e; }
}
/** Sichtbarkeit eines vorhandenen Videos ändern */
export const setVideoPublic = async (goonId, isPublic, aud = 'all') => { await ready; return fs.updateDoc(videoRef(goonId), { public: !!isPublic, aud: aud === 'all' ? 'all' : 'some' }); };
/** Video laden (eigenes oder öffentlich gestelltes eines Buddys) → Blob */
export async function loadSessionVideo(goonId) {
  await ready;
  const meta = await fs.getDoc(videoRef(goonId));
  if (!meta.exists()) return null;
  const { chunks, type } = meta.data();
  const parts = await Promise.all(Array.from({ length: chunks }, (_, i) => fs.getDoc(videoChunkRef(goonId, i))));
  if (parts.some((p) => !p.exists())) return null;
  return new Blob(parts.map((p) => p.data().data.toUint8Array()), { type: type || 'video/mp4' });
}
/** Video samt aller Stücke löschen (erst die Stücke, dann den Eintrag – sonst greifen die Regeln nicht mehr) */
export async function deleteSessionVideo(goonId) {
  await ready;
  const meta = await fs.getDoc(videoRef(goonId)).catch(() => null);
  if (!meta?.exists()) return;
  const n = meta.data().chunks || 0;
  await Promise.all(Array.from({ length: n }, (_, i) => fs.deleteDoc(videoChunkRef(goonId, i)).catch(() => {})));
  await fs.deleteDoc(videoRef(goonId));
}

/**
 * Eine beliebige Goon-Session endgültig löschen – samt Details, Foto, Video und Freigaben.
 * Streak, Rekorde, Pause-Rekord und Gesamtzahl werden aus den übrigen Einträgen neu berechnet,
 * Ziele werden angepasst (Anzahl −1; Tag nur entfernen, wenn an dem Tag keine andere Session mehr ist).
 * rest = übrige eigene Einträge, full = rest ist der komplette Verlauf, goals = aktuelle Ziele
 */
export async function deleteGoon(me, goonId, rest, full, goals = []) {
  await ready;
  const uid = me.uid;
  const ref = fs.doc(goonsCol(uid), goonId);
  const snap = await fs.getDoc(ref);
  if (!snap.exists()) return;
  const g = snap.data();
  const batch = fs.writeBatch(db);
  batch.delete(ref);
  putStats(batch, me, statsAfterDelete(rest, me.stats, full, g.day));
  await batch.commit();
  // Ziele: einzeln, damit ein inzwischen gelöschtes oder verlassenes Ziel nichts blockiert
  const stillThatDay = rest.some((x) => x.day === g.day);
  await Promise.all((g.goals || []).filter((x) => goals.some((y) => y.id === x.id && y.members?.includes(uid))).map((x) => {
    const gRef = fs.doc(db, 'goals', x.id);
    if (x.type === 'count') return fs.updateDoc(gRef, { [`counts.${uid}`]: fs.increment(-1) }).catch(() => {});
    if (!stillThatDay) return fs.updateDoc(gRef, { [`days.${uid}`]: fs.arrayRemove(g.day) }).catch(() => {});
    return null;
  }));
  await Promise.all([
    fs.deleteDoc(sessionRef(goonId)), fs.deleteDoc(privatePhotoRef(uid, goonId)), fs.deleteDoc(publicPhotoRef(goonId)), deleteSessionVideo(goonId), syncGrants(uid, goonId, {}),
  ].map((x) => x.catch(() => {})));
}

// ─── Horny-Momente: horny, aber nicht gegoont (nur für einen selbst) ─────────
const hornyCol = (uid) => fs.collection(db, 'users', uid, 'horny');
export async function logHorny(uid, pub = true, src = null) {
  await ready;
  const now = Date.now();
  const ref = fs.doc(hornyCol(uid));
  const from = cleanSrc(src);
  const done = fs.setDoc(ref, { at: now, day: dayKey(now), pub: !!pub, ...(from ? { src: from } : {}) });
  // Offline wartet setDoc() bis zur Verbindung – lokal ist der Eintrag aber schon sichtbar
  await Promise.race([done, new Promise((r) => setTimeout(r, 1500))]);
  done.catch((e) => console.error('Horny-Moment nicht gespeichert', e));
  return ref.id;
}
export const deleteHorny = async (uid, id) => { await ready; return fs.deleteDoc(fs.doc(hornyCol(uid), id)); };
/** Sichtbarkeit für Buddys: Einstellung merken und alle bisherigen Horny-Momente umstellen */
export async function setHornyPublic(uid, pub, priv = {}) {
  await ready;
  await fs.setDoc(privateRef(uid), { vis: { ...(priv.vis || {}), horny: !!pub } }, { merge: true });
  const snap = await fs.getDocs(hornyCol(uid));
  const docs = snap.docs.filter((d) => d.data().pub !== !!pub);
  for (let i = 0; i < docs.length; i += 400) {
    const b = fs.writeBatch(db);
    docs.slice(i, i + 400).forEach((d) => b.update(d.ref, { pub: !!pub }));
    await b.commit();
  }
}
/** Sichtbare Horny-Momente eines Buddys (neueste zuerst) */
export async function loadBuddyHorny(fid) {
  await ready;
  const snap = await fs.getDocs(fs.query(hornyCol(fid), fs.where('pub', '==', true), fs.limit(1000)));
  return snap.docs.map((d) => d.data()).sort((a, b) => b.at - a.at);
}
export function watchHorny(uid, cb, max = 1000) {
  const q = fs.query(hornyCol(uid), fs.orderBy('at', 'desc'), fs.limit(max));
  return fs.onSnapshot(q, (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.error('Horny', e));
}

/** Eigene Einträge (die letzten `max`) live */
export function watchMyGoons(uid, cb, max = 400) {
  const q = fs.query(goonsCol(uid), fs.orderBy('at', 'desc'), fs.limit(max));
  return fs.onSnapshot(q, (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.error('Goons', e));
}

// ─── Buddys ─────────────────────────────────────────────────────────────────

const friendRef = (a, b) => fs.doc(db, 'friendships', friendshipId(a, b));

export function watchFriendships(uid, cb) {
  const q = fs.query(fs.collection(db, 'friendships'), fs.where('users', 'array-contains', uid));
  return fs.onSnapshot(q, (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.error('Buddys', e));
}

export async function requestBuddy(myUid, otherUid) {
  await ready;
  const users = [myUid, otherUid].sort();
  return fs.setDoc(friendRef(myUid, otherUid), { users, status: 'pending', requestedBy: myUid, createdAt: Date.now() });
}

export const acceptBuddy = async (myUid, otherUid) => { await ready; return fs.updateDoc(friendRef(myUid, otherUid), { status: 'accepted', acceptedAt: Date.now() }); };
export const removeBuddy = async (myUid, otherUid) => { await ready; return fs.deleteDoc(friendRef(myUid, otherUid)); };

// ─── Ziele ──────────────────────────────────────────────────────────────────

export function watchGoals(uid, cb) {
  const q = fs.query(fs.collection(db, 'goals'), fs.where('members', 'array-contains', uid));
  return fs.onSnapshot(q, (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.error('Ziele', e));
}

/**
 * Neues Ziel. Anzahl-Ziele zählen ab jetzt. Bei Streak-Zielen gilt der heutige Tag schon
 * für alle, die heute bereits eingetragen haben (`doneToday`).
 */
export async function createGoal({ title, type, target, startDay, endDay, members, createdBy, doneToday = [], private: priv = false }) {
  await ready;
  const counts = {}; const days = {};
  for (const u of members) { counts[u] = 0; days[u] = (type === 'streak' || type === 'pause') && doneToday.includes(u) ? [startDay] : []; }
  const ref = fs.doc(fs.collection(db, 'goals'));
  await fs.setDoc(ref, { title, type, target, startDay, endDay, members: priv ? [createdBy] : members, createdBy, createdAt: Date.now(), counts, days, ...(priv ? { private: true } : {}) });
  return ref.id;
}

export const deleteGoal = async (id) => { await ready; return fs.deleteDoc(fs.doc(db, 'goals', id)); };
export const leaveGoal = async (id, uid) => { await ready; return fs.updateDoc(fs.doc(db, 'goals', id), { members: fs.arrayRemove(uid) }); };

// ─── Push-Mitteilungen ──────────────────────────────────────────────────────
// Abo je Gerät unter pushSubs/{uid}/subs/{id}. Lesen dürfen es nur man selbst und bestätigte Buddys
// (der Push-Dienst liest es mit der Anmeldung des Absenders).
const subRef = (uid, id) => fs.doc(db, 'pushSubs', uid, 'subs', id);
/** Kurze, feste ID aus der Abo-Adresse (gleiches Gerät → gleiche ID) */
async function subId(endpoint) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function savePushSub(uid, sub, prefs = {}) {
  await ready;
  const id = await subId(sub.endpoint);
  let tz = 'Europe/Berlin';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch { /* Standard */ }
  await fs.setDoc(subRef(uid, id), {
    endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, at: Date.now(), ua: navigator.userAgent.slice(0, 120),
    tz: tz.slice(0, 64), prefs: { buddies: prefs.buddies !== false, news: prefs.news !== false, streak: prefs.streak !== false, dm: prefs.dm !== false, review: prefs.review !== false },
  });
  return id;
}
export async function removePushSub(uid, endpoint) {
  await ready;
  await fs.deleteDoc(subRef(uid, await subId(endpoint))).catch(() => {});
}
/** Anmelde-Token für den Push-Dienst */
export async function idToken() {
  await ready;
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}

// ─── Wünsche & Anregungen ───────────────────────────────────────────────────
// feedback/{id}: { kind: 'bug'|'wish', title, text, author, authorName, createdAt, status: 'open'|'doing'|'done', statusAt? }
// Jede:r sieht nur die eigenen Meldungen, die zuständige Person (FEEDBACK_OWNER) sieht alle.
export function watchFeedback(uid, isOwner, cb) {
  const col = fs.collection(db, 'feedback');
  const q = isOwner ? fs.query(col, fs.orderBy('createdAt', 'desc'), fs.limit(300)) : fs.query(col, fs.where('author', '==', uid), fs.limit(100));
  return fs.onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.error('Wünsche', e));
}
export async function addFeedback(me, { kind, title, text }) {
  await ready;
  const ref = fs.doc(fs.collection(db, 'feedback'));
  await fs.setDoc(ref, { kind, title, text, author: me.uid, authorName: (me.displayName || '@' + me.username).slice(0, 60), createdAt: Date.now(), status: 'open' });
  return ref.id;
}
export const updateFeedback = async (id, patch) => { await ready; return fs.updateDoc(fs.doc(db, 'feedback', id), patch); };
export const deleteFeedback = async (id) => { await ready; return fs.deleteDoc(fs.doc(db, 'feedback', id)); };

// ─── Privatchats ────────────────────────────────────────────────────────────
// messages/{id}: { members: [a, b] (sortiert), author, to, createdAt, read, text, sticker?, voice?, media?, help?, … }
// chatChunks/{medienId_i}: Fotos/Videos in Stücken (Base64), chatAudio/{id}: Sprachnachrichten,
// users/{uid}/stickers/{id}: eigene Sticker. Lesen dürfen nur die beiden Chatpartner (Regeln).
const CHAT_COL = { messages: 'messages', chunks: 'chatChunks', audio: 'chatAudio' };
export function chatStore(uid) {
  const st = { peer: null, once: false };
  const col = (c) => (c === 'stickers' ? fs.collection(db, 'users', uid, 'stickers') : fs.collection(db, CHAT_COL[c]));
  const ref = (c, id) => (c === 'stickers' ? fs.doc(db, 'users', uid, 'stickers', id) : fs.doc(db, CHAT_COL[c], id));
  const clean = (o) => JSON.parse(JSON.stringify(o));
  // Medien und Sprachnachrichten gehören zu genau einem Chat (beide Partner dürfen sie lesen)
  const extra = (c) => (c === 'chunks' || c === 'audio'
    ? { members: [uid, st.peer].sort(), ...(c === 'chunks' && st.once ? { once: true } : {}) } : {});
  return Object.assign(st, {
    subscribe(c, f) {
      let stop = () => {};
      ready.then(() => {
        const src = c === 'messages' ? fs.query(col(c), fs.where('members', 'array-contains', uid)) : col(c);
        stop = fs.onSnapshot(src, { includeMetadataChanges: true },
          (snap) => f(snap.docs.map((d) => ({ ...d.data(), id: d.id })), { fromCache: snap.metadata.fromCache }),
          (err) => console.error('Chat', c, err));
      });
      return () => stop();
    },
    async get(c, id) { await ready; const s = await fs.getDoc(ref(c, id)); return s.exists() ? { ...s.data(), id } : null; },
    async add(c, obj) { await ready; const id = obj.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)); await fs.setDoc(ref(c, id), clean({ ...obj, ...extra(c), id })); return id; },
    async set(c, id, obj) { await ready; await fs.setDoc(ref(c, id), clean({ ...obj, ...extra(c), id })); },
    async update(c, id, fn) {
      await ready;
      const r = ref(c, id);
      const snap = await fs.getDoc(r);
      if (!snap.exists()) return;
      const next = clean({ ...fn(snap.data()), id });
      // nur geänderte Felder schreiben (die Regeln erlauben je nach Person nur bestimmte Felder)
      const cur = snap.data(), patch = {};
      for (const k of new Set([...Object.keys(cur), ...Object.keys(next)])) {
        if (JSON.stringify(cur[k]) !== JSON.stringify(next[k])) patch[k] = k in next ? next[k] : fs.deleteField();
      }
      if (Object.keys(patch).length) await fs.updateDoc(r, patch);
    },
    async remove(c, id) { await ready; await fs.deleteDoc(ref(c, id)); },
  });
}

// ─── GoonHub (ab 18) ────────────────────────────────────────────────────────
// hub/{id}: { uid, createdAt, caption, media: {id, kind, mime, chunks, w, h, dur?, thumb, poster}, likes: {uid: true}, consent,
//            people: { solo } | { solo: false, tagged: [{uid, name}], uids: [uid], external: [{name, informed}] } }
// hubChunks/{medienId_i}: Foto/Video in Stücken. Lesen dürfen nur man selbst und bestätigte Buddys,
// beide müssen bestätigt haben, dass sie mindestens 18 sind (users/{uid}.adult). Siehe Regeln.
const hubCol = () => fs.collection(db, 'hub');
const hubChunkRef = (id) => fs.doc(db, 'hubChunks', id);
/** Speicher für media.js (uploadMedia / loadMediaURL) */
export function hubStore(uid) {
  return {
    async get(c, id) { await ready; const s = await fs.getDoc(hubChunkRef(id)); return s.exists() ? s.data() : null; },
    async set(c, id, obj) { await ready; await fs.setDoc(hubChunkRef(id), { ...obj, author: uid }); },
    async remove(c, id) { await ready; await fs.deleteDoc(hubChunkRef(id)); },
  };
}
/** Beiträge von mir und meinen Buddys, neueste zuerst */
export async function loadHubFeed(uids) {
  await ready;
  const lists = await Promise.all(uids.map((u) => fs.getDocs(fs.query(hubCol(), fs.where('uid', '==', u), fs.limit(60)))
    .then((s) => s.docs.map((d) => ({ ...d.data(), id: d.id })))
    .catch((e) => { console.warn('GoonHub', u, e.code || e); return []; })));
  return lists.flat().sort((a, b) => b.createdAt - a.createdAt);
}
export async function addHubPost(uid, { caption, media, people, tags, cat }) {
  await ready;
  const ref = fs.doc(hubCol());
  const post = JSON.parse(JSON.stringify({ uid, createdAt: Date.now(), caption: caption || '', media, people: people || { solo: true }, tags: tags || [], ...(cat ? { cat } : {}), likes: {}, consent: true }));
  await fs.setDoc(ref, post);
  return { ...post, id: ref.id };
}
/** Beitrag löschen (erst Kommentare und Stücke, soweit erlaubt, dann den Beitrag) */
export async function deleteHubPost(post) {
  await ready;
  try {
    const cs = await fs.getDocs(hubCommentsCol(post.id));
    await Promise.all(cs.docs.map((d) => fs.deleteDoc(d.ref).catch(() => {})));
  } catch { /* Reste räumt das nächtliche Aufräumen weg */ }
  await Promise.all(Array.from({ length: post.media?.chunks || 0 }, (_, i) => fs.deleteDoc(hubChunkRef(`${post.media.id}_${i}`)).catch(() => {})));
  await fs.deleteDoc(fs.doc(db, 'hub', post.id));
}
export async function likeHubPost(uid, id, on) {
  await ready;
  await fs.updateDoc(fs.doc(db, 'hub', id), { [`likes.${uid}`]: on ? true : fs.deleteField() });
}
/** Bestätigt: mindestens 18 Jahre alt (das Geburtsdatum selbst wird nicht gespeichert) */
export async function setAdult(uid) { await ready; await fs.updateDoc(userRef(uid), { adult: true }); }

// ─── Tags für Buddys (nur für einen selbst sichtbar) ───────────────────────
// users/{uid}/private/tags: { tags: { buddyUid: ['sex', 'kiss', …] } }
const tagsRef = (uid) => fs.doc(db, 'users', uid, 'private', 'tags');
export function watchBuddyTags(uid, cb) {
  return fs.onSnapshot(tagsRef(uid), (s) => cb(s.exists() ? (s.data().tags || {}) : {}), (e) => { console.warn('Tags', e.code || e); cb({}); });
}
export async function setBuddyTags(uid, buddy, list) {
  await ready;
  await fs.setDoc(tagsRef(uid), { tags: { [buddy]: list } }, { merge: true });
}

// GoonHub: Reaktionen und Kommentare
// hub/{id}.reactions: { uid: '🍆' }, hub/{id}.nComments: Anzahl
// hub/{id}/comments/{cid}: { uid, name, text, createdAt, replyTo (cid oder null), likes: {uid: true}, reactions: {uid: '💦'} }
const hubCommentsCol = (pid) => fs.collection(db, 'hub', pid, 'comments');
export async function reactHubPost(pid, uid, emoji) {
  await ready;
  await fs.updateDoc(fs.doc(db, 'hub', pid), { [`reactions.${uid}`]: emoji || fs.deleteField() });
}
export function watchHubComments(pid, cb) {
  let stop = () => {};
  ready.then(() => {
    stop = fs.onSnapshot(hubCommentsCol(pid), (s) => cb(s.docs.map((d) => ({ ...d.data(), id: d.id }))),
      (e) => { console.warn('Kommentare', e.code || e); cb(null); });
  });
  return () => stop();
}
export async function addHubComment(pid, c) {
  await ready;
  const ref = fs.doc(hubCommentsCol(pid));
  const data = { uid: c.uid, name: c.name || '', text: c.text || '', replyTo: c.replyTo || null, ...(c.gif ? { gif: c.gif } : {}), ...(c.giphy ? { giphy: c.giphy } : {}), createdAt: Date.now(), likes: {}, reactions: {} };
  const b = fs.writeBatch(db);
  b.set(ref, data);
  b.update(fs.doc(db, 'hub', pid), { nComments: fs.increment(1) });
  await b.commit();
  return { ...data, id: ref.id };
}
export async function deleteHubComment(pid, cid) {
  await ready;
  const b = fs.writeBatch(db);
  b.delete(fs.doc(hubCommentsCol(pid), cid));
  b.update(fs.doc(db, 'hub', pid), { nComments: fs.increment(-1) });
  await b.commit();
}
export async function likeHubComment(pid, cid, uid, on) {
  await ready;
  await fs.updateDoc(fs.doc(hubCommentsCol(pid), cid), { [`likes.${uid}`]: on ? true : fs.deleteField() });
}
export async function reactHubComment(pid, cid, uid, emoji) {
  await ready;
  await fs.updateDoc(fs.doc(hubCommentsCol(pid), cid), { [`reactions.${uid}`]: emoji || fs.deleteField() });
}


// ─── Rückblicke: alle eigenen Einträge eines Zeitraums (unabhängig von der Begrenzung der Live-Liste) ───
export async function loadMyRange(uid, from, to) {
  await ready;
  const q = (col) => fs.getDocs(fs.query(col, fs.where('day', '>=', from), fs.where('day', '<=', to)));
  const [g, h] = await Promise.all([q(goonsCol(uid)), q(hornyCol(uid)).catch(() => ({ docs: [] }))]);
  return { goons: g.docs.map((d) => ({ id: d.id, ...d.data() })), horny: h.docs.map((d) => ({ id: d.id, ...d.data() })) };
}

// ─── GoonHub › Entdecken: täglich aktualisierte Listen (GitHub Action) ─────
export async function loadDiscover(cat, topic) {
  await ready;
  const s = await fs.getDoc(fs.doc(db, 'discover', `${cat}_${topic}`));
  return s.exists() ? s.data() : null;
}

// GoonHub › Entdecken: Herz und Reaktionen (für alle sichtbar), gelikte GIFs nur für einen selbst
// discoverReacts/{id}: { likes: { uid: true }, reactions: { uid: '🍆' } }
// users/{uid}/private/discover: { likes: { id: { …GIF, liked } } }
// ─── Kommentare zu GIFs aus Entdecken ───
// discoverComments/{gid}/comments/{cid}: { uid, name, text, replyTo, giphy?, createdAt, likes, reactions }
// Der Zähler steht in discoverReacts/{gid}.nComments.
const discComCol = (gid) => fs.collection(db, 'discoverComments', gid, 'comments');
export function watchDiscoverComments(gid, cb) {
  let stop = () => {};
  ready.then(() => {
    stop = fs.onSnapshot(discComCol(gid), (s) => cb(s.docs.map((d) => ({ ...d.data(), id: d.id }))),
      (e) => { console.warn('Kommentare Entdecken', e.code || e); cb(null); });
  });
  return () => stop();
}
export async function addDiscoverComment(gid, c) {
  await ready;
  const ref = fs.doc(discComCol(gid));
  const data = { uid: c.uid, name: c.name || '', text: c.text || '', replyTo: c.replyTo || null, ...(c.giphy ? { giphy: c.giphy } : {}), createdAt: Date.now(), likes: {}, reactions: {} };
  const b = fs.writeBatch(db);
  b.set(ref, data);
  b.set(fs.doc(db, 'discoverReacts', gid), { nComments: fs.increment(1) }, { merge: true });
  await b.commit();
  return { ...data, id: ref.id };
}
export async function deleteDiscoverComment(gid, cid) {
  await ready;
  const b = fs.writeBatch(db);
  b.delete(fs.doc(discComCol(gid), cid));
  b.set(fs.doc(db, 'discoverReacts', gid), { nComments: fs.increment(-1) }, { merge: true });
  await b.commit();
}
export async function likeDiscoverComment(gid, cid, uid, on) {
  await ready;
  await fs.updateDoc(fs.doc(discComCol(gid), cid), { [`likes.${uid}`]: on ? true : fs.deleteField() });
}
export async function reactDiscoverComment(gid, cid, uid, emoji) {
  await ready;
  await fs.updateDoc(fs.doc(discComCol(gid), cid), { [`reactions.${uid}`]: emoji || fs.deleteField() });
}
export async function loadDiscoverReacts(id) {
  await ready;
  const s = await fs.getDoc(fs.doc(db, 'discoverReacts', id));
  return s.exists() ? s.data() : {};
}
export async function setDiscoverReact(id, uid, { like, emo }) {
  await ready;
  const data = {};
  if (like !== undefined) data.likes = { [uid]: like ? true : fs.deleteField() };
  if (emo !== undefined) data.reactions = { [uid]: emo || fs.deleteField() };
  await fs.setDoc(fs.doc(db, 'discoverReacts', id), data, { merge: true });
}
// Gelikte GIFs: users/{uid}/discoverLikes/{id}, bleiben für immer (werden nie automatisch gelöscht).
// Ältere Herzen lagen in users/{uid}/private/discover und werden beim Laden mit übernommen.
const discLikesRef = (uid) => fs.doc(db, 'users', uid, 'private', 'discover');
const discLikeCol = (uid) => fs.collection(db, 'users', uid, 'discoverLikes');
export async function loadDiscoverLikes(uid) {
  await ready;
  const [old, list] = await Promise.all([
    fs.getDoc(discLikesRef(uid)).catch(() => null),
    fs.getDocs(discLikeCol(uid)),
  ]);
  const out = { ...(old?.exists() ? (old.data().likes || {}) : {}) };
  list.docs.forEach((d) => { out[d.id] = d.data(); });
  return out;
}
const discActCol = (uid) => fs.collection(db, 'users', uid, 'discoverActs');
/** Eigene Reaktion auf ein GIF merken (für die Rückblicke), emo leer = entfernen */
export async function saveDiscoverAct(uid, item, emo) {
  await ready;
  const id = String(item?.id || '');
  if (!/^[a-z0-9]{3,100}$/.test(id)) return;
  if (!emo) { await fs.deleteDoc(fs.doc(discActCol(uid), id)).catch(() => {}); return; }
  if (!/^https:\/\/media\.redgifs\.com\//.test(item.sd || '')) return;
  await fs.setDoc(fs.doc(discActCol(uid), id), {
    id, w: item.w || 9, h: item.h || 16, sd: item.sd, poster: item.poster || '', tags: (item.tags || []).slice(0, 5).map(String), user: item.user || '', emo: String(emo).slice(0, 16), acted: Date.now(),
  });
}
export async function loadDiscoverActs(uid) {
  await ready;
  const s = await fs.getDocs(discActCol(uid));
  return s.docs.map((d) => d.data());
}
export async function saveDiscoverLike(uid, item, on) {
  await ready;
  const keep = on ? {
    id: String(item.id), w: item.w || 9, h: item.h || 16, dur: item.dur || 0, audio: !!item.audio, sd: item.sd, poster: item.poster || '',
    tags: (item.tags || []).slice(0, 5), user: item.user || '', at: item.at || 0, liked: Date.now(),
  } : fs.deleteField();
  const id = String(item.id);
  if (on) { await fs.setDoc(fs.doc(discLikeCol(uid), id), keep); return; }
  await fs.deleteDoc(fs.doc(discLikeCol(uid), id));
  await fs.updateDoc(discLikesRef(uid), { [`likes.${id}`]: fs.deleteField() }).catch(() => {});
}
