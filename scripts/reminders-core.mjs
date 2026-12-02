// Ablauf der geplanten Mitteilungen – unabhängig von Firebase, damit er sich mit Testdaten prüfen lässt.
// Die echte Anbindung (Firestore, Versand) steckt in scripts/send-reminders.mjs.
import { localNow, streakReminderDue, streakReminderText, freshNews, newsPushText, pushPrefs, reviewDue, reviewPushText } from '../js/push-logic.js';

/**
 * io = {
 *   subs: [{ uid, id, endpoint, keys, tz, prefs }],
 *   getStats(uid) → stats | null,
 *   announced: string[] | null, setAnnounced(ids),
 *   reminded: { [uid]: day }, setReminded(uid, day),
 *   send(sub, payload) → { ok, status },
 *   removeSub(sub),
 * }
 */
export async function runReminders(io, { news, now = Date.now(), test = false, dry = false, log = () => {} }) {
  const fresh = test ? [] : freshNews(news, io.announced);
  const sent = { news: 0, streak: 0, review: 0, test: 0, removed: 0, failed: 0 };
  const reviewNow = new Map(); // uid → Monat, für den jetzt die Rückblick-Mitteilung geht (alle Geräte der Person)
  const remindNow = new Map(); // uid → Tag, an dem jetzt erinnert wird (alle Geräte der Person)
  const statsCache = new Map();
  const stats = async (uid) => { if (!statsCache.has(uid)) statsCache.set(uid, await io.getStats(uid)); return statsCache.get(uid); };

  const deliver = async (sub, payload, kind) => {
    if (dry) { log(`[Probelauf] ${kind} an ${sub.uid}: ${payload.title}`); sent[kind]++; return; }
    try {
      const r = await io.send(sub, payload);
      if (r.ok) { sent[kind]++; return; }
      if (r.status === 404 || r.status === 410) { sent.removed++; await io.removeSub(sub); return; }
      sent.failed++; log(`Fehlgeschlagen (${r.status}) für ${sub.uid}`);
    } catch (e) { sent.failed++; log(`Fehler für ${sub.uid}: ${e?.message || e}`); }
  };

  for (const sub of io.subs) {
    if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) continue;
    const prefs = pushPrefs(sub.prefs);
    if (test) {
      await deliver(sub, { title: '🔔 Test: Mitteilungen funktionieren!', body: 'Ab jetzt meldet sich CleverGoon bei Neuigkeiten und bevor deine Streak endet.', tag: 'push-test', tab: 'home' }, 'test');
      continue;
    }
    if (prefs.news) for (const n of fresh) await deliver(sub, newsPushText(n), 'news');
    if (prefs.streak) {
      const local = localNow(sub.tz, now);
      const already = remindNow.get(sub.uid) === local.day ? null : io.reminded[sub.uid];
      const st = await stats(sub.uid);
      if (remindNow.get(sub.uid) === local.day || streakReminderDue(st, local, already)) {
        remindNow.set(sub.uid, local.day);
        await deliver(sub, streakReminderText(st), 'streak');
      }
    }
    if (prefs.review && io.reviewed) {
      const local = localNow(sub.tz, now);
      const key = reviewNow.get(sub.uid) || reviewDue(local, io.reviewed[sub.uid]);
      // nur, wer CleverGoon schon nutzt (es gibt mindestens eine Goon-Session)
      if (key && (reviewNow.has(sub.uid) || (await stats(sub.uid))?.lastDay)) {
        reviewNow.set(sub.uid, key);
        await deliver(sub, reviewPushText(key), 'review');
      }
    }
  }
  if (!dry && !test) {
    if (fresh.length || !Array.isArray(io.announced)) await io.setAnnounced(news.map((n) => n.id));
    for (const [uid, day] of remindNow) await io.setReminded(uid, day);
    for (const [uid, key] of reviewNow) await io.setReviewed?.(uid, key);
  }
  return { ...sent, freshNews: fresh.map((n) => n.id) };
}
