// Tests für die geplanten Mitteilungen („Neues“ und Streak-Erinnerung)
import test from 'node:test';
import assert from 'node:assert/strict';
import { localNow, streakReminderDue, freshNews, newsPushText } from '../js/push-logic.js';
import { runReminders } from '../scripts/reminders-core.mjs';

// 30.11.2026, 22:05 Uhr in Berlin (= 21:05 UTC)
const AT_2205 = Date.UTC(2026, 10, 30, 21, 5);
const AT_2100 = Date.UTC(2026, 10, 30, 20, 0);
const news = [
  { id: 'n3', label: '✨ Neue Funktionen', items: [{ icon: '🏠', title: 'Neue Startseite' }, { icon: '💦', title: 'Details' }] },
  { id: 'n2', label: '🛠️ Bug-Fixes', items: [{ icon: '⚡', title: 'Schneller' }] },
  { id: 'n1', label: '❗ Wichtiges', items: [{ icon: '🔔', title: 'Mitteilungen' }] },
];
const sub = (uid, extra = {}) => ({ uid, id: uid + '-1', endpoint: 'https://push.example/' + uid, keys: { p256dh: 'p', auth: 'a' }, tz: 'Europe/Berlin', ...extra });
const atRisk = { current: 5, best: 9, lastDay: '2026-11-29', total: 40 }; // gestern dabei, heute noch nicht
const doneToday = { current: 6, best: 9, lastDay: '2026-11-30', total: 41 };

function fakeIo({ subs, stats = {}, announced = ['n3', 'n2', 'n1'], reminded = {} }) {
  const io = {
    subs, announced, reminded, sent: [], removed: [], setA: null, setR: {},
    getStats: async (uid) => stats[uid] || null,
    setAnnounced: async (ids) => { io.setA = ids; },
    setReminded: async (uid, day) => { io.setR[uid] = day; },
    send: async (s, p) => { io.sent.push({ uid: s.uid, ...p }); return { ok: !s.gone, status: s.gone ? 410 : 201 }; },
    removeSub: async (s) => { io.removed.push(s.id); },
  };
  return io;
}

test('Uhrzeit in der Zeitzone des Geräts', () => {
  assert.deepEqual(localNow('Europe/Berlin', AT_2205), { day: '2026-11-30', hour: 22, minute: 5 });
  assert.equal(localNow('America/New_York', AT_2205).hour, 16);
  assert.equal(localNow('Kaputt/Zone', AT_2205).hour, 22); // Rückfall: Deutschland
});

test('Streak-Erinnerung nur ab 22 Uhr, nur wenn die Streak heute endet, nur einmal am Tag', () => {
  const l = localNow('Europe/Berlin', AT_2205);
  assert.equal(streakReminderDue(atRisk, l), true);
  assert.equal(streakReminderDue(atRisk, localNow('Europe/Berlin', AT_2100)), false); // 21 Uhr: zu früh
  assert.equal(streakReminderDue(doneToday, l), false); // heute schon dabei
  assert.equal(streakReminderDue({ current: 0, lastDay: '2026-11-20' }, l), false); // keine Streak
  assert.equal(streakReminderDue(atRisk, l, '2026-11-30'), false); // heute schon erinnert
});

test('„Neues“: beim ersten Lauf nur die neueste Meldung, danach nur neue, höchstens zwei', () => {
  assert.deepEqual(freshNews(news, null).map((n) => n.id), ['n3']);
  assert.deepEqual(freshNews(news, ['n1']).map((n) => n.id), ['n3', 'n2']);
  assert.deepEqual(freshNews(news, ['n3', 'n2', 'n1']), []);
  const t = newsPushText(news[0]);
  assert.match(t.title, /Neue Funktionen in CleverGoon/);
  assert.match(t.body, /Neue Startseite und 1 weiteres/);
});

test('Ablauf: neue Meldung an alle, Streak-Erinnerung nur an Gefährdete, Einstellungen werden beachtet', async () => {
  const io = fakeIo({
    subs: [sub('nico'), sub('max'), sub('lea', { prefs: { news: false } }), sub('tom', { prefs: { streak: false } })],
    stats: { nico: atRisk, max: doneToday, lea: atRisk, tom: atRisk },
    announced: ['n2', 'n1'],
  });
  const r = await runReminders(io, { news, now: AT_2205 });
  const newsTo = io.sent.filter((s) => s.tag === 'news-n3').map((s) => s.uid);
  const streakTo = io.sent.filter((s) => s.tag === 'streak-reminder').map((s) => s.uid);
  assert.deepEqual(newsTo, ['nico', 'max', 'tom']); // lea hat „Neues“ abgeschaltet
  assert.deepEqual(streakTo, ['nico', 'lea']); // max war heute dabei, tom hat Erinnerungen aus
  assert.deepEqual(io.setA, ['n3', 'n2', 'n1']);
  assert.deepEqual(io.setR, { nico: '2026-11-30', lea: '2026-11-30' });
  assert.equal(r.news, 3); assert.equal(r.streak, 2);
});

test('Ablauf: zweiter Lauf am selben Abend erinnert nicht noch einmal', async () => {
  const io = fakeIo({ subs: [sub('nico')], stats: { nico: atRisk }, reminded: { nico: '2026-11-30' } });
  await runReminders(io, { news, now: AT_2205 + 15 * 60e3 });
  assert.equal(io.sent.length, 0);
});

test('Ablauf: alle Geräte einer Person werden erinnert, abgelaufene Abos entfernt', async () => {
  const io = fakeIo({ subs: [sub('nico'), { ...sub('nico'), id: 'nico-2', gone: true }], stats: { nico: atRisk } });
  const r = await runReminders(io, { news, now: AT_2205 });
  assert.equal(io.sent.filter((s) => s.tag === 'streak-reminder').length, 2);
  assert.deepEqual(io.removed, ['nico-2']);
  assert.equal(r.removed, 1);
});

test('Probelauf und Test-Mitteilung ändern nichts', async () => {
  const io = fakeIo({ subs: [sub('nico')], stats: { nico: atRisk }, announced: null });
  await runReminders(io, { news, now: AT_2205, dry: true });
  assert.equal(io.sent.length, 0); assert.equal(io.setA, null); assert.deepEqual(io.setR, {});
  const io2 = fakeIo({ subs: [sub('nico')], stats: { nico: atRisk } });
  await runReminders(io2, { news, now: AT_2205, test: true });
  assert.equal(io2.sent.length, 1); assert.equal(io2.sent[0].tag, 'push-test'); assert.deepEqual(io2.setR, {});
});
