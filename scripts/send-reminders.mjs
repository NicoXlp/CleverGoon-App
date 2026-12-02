// Verschickt die geplanten Mitteilungen als Web-Push (wie im Vermietertagebuch):
//   – neue „Neues“-Meldungen genau einmal an alle
//   – Streak-Erinnerung ab 22 Uhr (Zeitzone des Geräts), wenn heute noch keine Goon-Session eingetragen ist
// Läuft alle 15 Minuten und direkt nach jeder Veröffentlichung per GitHub Action (.github/workflows/reminders.yml).
//
// Benötigte GitHub-Secrets:
//   FIREBASE_SERVICE_ACCOUNT – JSON des Firebase-Dienstkontos (liest alle Push-Abos und Streaks)
//   VAPID_PRIVATE_KEY        – geheimer VAPID-Schlüssel (derselbe wie beim Push-Dienst)
// Aufruf lokal: node scripts/send-reminders.mjs [--dry-run] [--test]

import admin from 'firebase-admin';
import { sendPush } from '../push-worker/src/webpush.js';
import { NEWS } from '../js/news.js';
import { VAPID_PUBLIC_KEY } from '../js/config.js';
import { runReminders } from './reminders-core.mjs';

const { FIREBASE_SERVICE_ACCOUNT, VAPID_PRIVATE_KEY } = process.env;
const DRY = process.argv.includes('--dry-run');
const TEST = process.env.PUSH_TEST === '1' || process.argv.includes('--test');
if (!FIREBASE_SERVICE_ACCOUNT || !VAPID_PRIVATE_KEY) {
  console.log('Geplante Mitteilungen sind nicht eingerichtet (Secrets fehlen) – nichts zu tun.');
  process.exit(0);
}

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore();
const vapid = { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: 'https://nicoxlp.github.io/CleverGoon-App/' };

// Alle Push-Abos: pushSubs/{uid}/subs/{id}
const snap = await db.collectionGroup('subs').get();
const subs = snap.docs
  .filter((d) => d.ref.parent.parent?.parent?.id === 'pushSubs')
  .map((d) => ({ ...d.data(), id: d.id, uid: d.ref.parent.parent.id, ref: d.ref }));

const newsRef = db.doc('meta/news');
const nSnap = await newsRef.get();
const remSnap = await db.collection('streakReminders').get();
const reminded = Object.fromEntries(remSnap.docs.map((d) => [d.id, d.data().day]));
const revSnap = await db.collection('reviewReminders').get();
const reviewed = Object.fromEntries(revSnap.docs.map((d) => [d.id, d.data().month]));

const result = await runReminders({
  subs,
  getStats: async (uid) => (await db.doc(`users/${uid}`).get()).data()?.stats || (await db.doc(`users/${uid}/private/stats`).get()).data()?.stats || null,
  announced: nSnap.exists ? nSnap.data().announced : null,
  setAnnounced: (ids) => newsRef.set({ announced: ids, at: Date.now() }),
  reminded,
  setReminded: (uid, day) => db.doc(`streakReminders/${uid}`).set({ day, at: Date.now() }),
  reviewed,
  setReviewed: (uid, month) => db.doc(`reviewReminders/${uid}`).set({ month, at: Date.now() }),
  send: (sub, payload) => sendPush({ endpoint: sub.endpoint, keys: sub.keys }, payload, vapid, { ttl: 4 * 3600 }),
  removeSub: (sub) => sub.ref.delete(),
}, { news: NEWS, test: TEST, dry: DRY, log: console.log });

console.log(`Abos: ${subs.length} · Neues: ${result.news} (${result.freshNews.join(', ') || 'keine neuen Meldungen'}) · Streak-Erinnerungen: ${result.streak} · Rückblicke: ${result.review} · Test: ${result.test} · entfernt: ${result.removed} · fehlgeschlagen: ${result.failed}`);
process.exit(0);
