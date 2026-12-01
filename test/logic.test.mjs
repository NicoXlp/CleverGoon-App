import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, applyGoon, daysBetween, friendshipId, goalStatus, liveStreak, livePause, longestPause, statsAfterDelete, streakAtRisk, streakIce, validUsername } from '../js/logic.js';

test('Tage rechnen', () => {
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2026-03-29', 1), '2026-03-30'); // Zeitumstellung
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(daysBetween('2026-01-01', '2026-01-08'), 7);
});

test('Streak wächst, bleibt am selben Tag und läuft nach einer Lücke weiter (auf Eis)', () => {
  let s = applyGoon({}, '2026-11-01');
  assert.deepEqual([s.current, s.best, s.total], [1, 1, 1]);
  s = applyGoon(s, '2026-11-01');
  assert.deepEqual([s.current, s.total], [1, 2]);
  s = applyGoon(s, '2026-11-02');
  s = applyGoon(s, '2026-11-03');
  assert.equal(s.current, 3);
  s = applyGoon(s, '2026-11-05');
  assert.deepEqual([s.current, s.best, s.total], [4, 4, 5]);
});

test('Live-Streak und Warnung', () => {
  const s = { current: 4, lastDay: '2026-11-10' };
  assert.equal(liveStreak(s, '2026-11-10'), 4);
  assert.equal(liveStreak(s, '2026-11-11'), 4);
  assert.equal(liveStreak(s, '2026-11-12'), 4); // auf Eis, nicht weg
  assert.equal(streakIce(s, '2026-11-11'), 0);
  assert.equal(streakIce(s, '2026-11-12'), 1);
  assert.equal(streakIce(s, '2026-11-15'), 4);
  assert.equal(streakIce({ current: 0, lastDay: '2026-11-01' }, '2026-11-15'), 0);
  assert.equal(streakAtRisk(s, '2026-11-11'), true);
  assert.equal(streakAtRisk(s, '2026-11-10'), false);
  assert.equal(liveStreak(null), 0);
});

test('Anzahl-Ziel', () => {
  const g = { type: 'count', target: 10, startDay: '2026-11-01', endDay: '2026-11-07', members: ['a', 'b'], counts: { a: 4, b: 3 } };
  assert.equal(goalStatus(g, '2026-11-03').state, 'active');
  assert.equal(goalStatus(g, '2026-11-03').value, 7);
  assert.equal(goalStatus(g, '2026-11-08').state, 'failed');
  assert.equal(goalStatus({ ...g, counts: { a: 6, b: 5 } }, '2026-11-03').state, 'done');
  // Wer austritt, zählt nicht mehr mit
  assert.equal(goalStatus({ ...g, members: ['a'] }, '2026-11-03').value, 4);
});

test('Streak-Ziel', () => {
  const g = { type: 'streak', target: 3, startDay: '2026-11-01', endDay: '2026-11-03', members: ['a', 'b'],
    days: { a: ['2026-11-01', '2026-11-02'], b: ['2026-11-01'] } };
  let st = goalStatus(g, '2026-11-02');
  assert.equal(st.state, 'active');
  assert.equal(st.value, 1);
  assert.deepEqual(st.openToday, ['b']);
  assert.equal(goalStatus(g, '2026-11-03').state, 'failed'); // b hat den 2. verpasst
  const ok = { ...g, days: { a: ['2026-11-01', '2026-11-02', '2026-11-03'], b: ['2026-11-01', '2026-11-02', '2026-11-03'] } };
  assert.equal(goalStatus(ok, '2026-11-03').state, 'done');
  assert.equal(goalStatus(ok, '2026-11-10').state, 'done');
});

test('Benutzernamen und Freundschafts-ID', () => {
  assert.equal(validUsername('Goon_King.1'), true);
  assert.equal(validUsername('ab'), false);
  assert.equal(validUsername('mit leerzeichen'), false);
  assert.equal(friendshipId('b', 'a'), 'a_b');
  assert.equal(friendshipId('a', 'b'), 'a_b');
});

test('Pause-Streak und Pause-Rekord', () => {
  let s = applyGoon({}, '2026-11-01');
  assert.equal(s.bestPause, 0);
  assert.equal(livePause(s, '2026-11-01'), 0);
  assert.equal(livePause(s, '2026-11-02'), 1);
  assert.equal(livePause(s, '2026-11-05'), 4);
  s = applyGoon(s, '2026-11-02'); // direkt am nächsten Tag: keine volle Pause
  assert.equal(s.bestPause, 0);
  s = applyGoon(s, '2026-11-06'); // 3., 4., 5. ohne Session
  assert.equal(s.bestPause, 3);
  s = applyGoon(s, '2026-11-07');
  assert.equal(s.bestPause, 3);
  assert.equal(livePause(null), 0);
  assert.equal(longestPause(['2026-11-01', '2026-11-01', '2026-11-10', '2026-11-04'], '2026-11-12'), 5);
  assert.equal(longestPause([]), 0);
});

test('Ziel „Längste Pausen-Streak“', () => {
  const g = { type: 'pause', startDay: '2026-11-01', endDay: '2026-11-10', members: ['a', 'b', 'c'],
    days: { a: ['2026-11-01', '2026-11-05'], b: ['2026-11-03'], c: [] } };
  let st = goalStatus(g, '2026-11-06');
  // a: 2.–4. = 3, 6. = 1 läuft; b: 1.–2. = 2, 4.–6. = 3 läuft; c: 1.–6. = 6
  assert.equal(st.state, 'active');
  assert.equal(st.value, 6);
  assert.deepEqual(st.ranking.map((r) => [r.uid, r.best, r.current]), [['c', 6, 6], ['b', 3, 3], ['a', 3, 1]]);
  assert.deepEqual(st.winners, []);
  st = goalStatus({ ...g, days: { ...g.days, c: ['2026-11-04'] } }, '2026-11-12');
  // nach Ablauf: a 2.–4. + 6.–10. = 5; b 4.–10. = 7; c 5.–10. = 6
  assert.equal(st.state, 'done');
  assert.deepEqual(st.winners, ['b']);
  assert.equal(st.value, 7);
  assert.equal(goalStatus(g, '2026-10-30').value, 0); // noch nicht begonnen
});

test('Statistik nach dem Löschen einer Goon-Session', () => {
  const g = (day, at) => ({ day, at });
  const old = { current: 4, best: 4, lastDay: '2026-11-10', total: 6, lastGoonAt: 99, bestPause: 3 };
  // Verlauf: 1., 2., (Pause 3.–5.), 6., 7., 8., 9., 10. → wir löschen die einzige Session am 8.: ein Streak-Tag weniger
  let s = statsAfterDelete([g('2026-11-01', 1), g('2026-11-02', 2), g('2026-11-06', 6), g('2026-11-07', 7), g('2026-11-09', 9), g('2026-11-10', 10)], old, true, '2026-11-08');
  assert.deepEqual([s.current, s.best, s.lastDay, s.total, s.lastGoonAt, s.bestPause], [3, 3, '2026-11-10', 5, 10, 3]);
  // an dem Tag gibt es noch eine Session → Streak bleibt
  s = statsAfterDelete([g('2026-11-09', 9), g('2026-11-10', 10), g('2026-11-10', 11)], old, true, '2026-11-10');
  assert.equal(s.current, 4);
  // letzte Session gelöscht → letzter Tag rückt zurück
  s = statsAfterDelete([g('2026-11-01', 1), g('2026-11-02', 2)], old, true, '2026-11-10');
  assert.deepEqual([s.current, s.lastDay, s.lastGoonAt], [3, '2026-11-02', 2]);
  // alles gelöscht
  s = statsAfterDelete([], { ...old, total: 1 }, true);
  assert.deepEqual([s.current, s.best, s.lastDay, s.total, s.bestPause], [0, 0, null, 0, 0]);
  // unvollständiger Verlauf → Rekorde bleiben
  s = statsAfterDelete([g('2026-11-10', 10)], { ...old, best: 30, bestPause: 9 }, false, '2026-11-09');
  assert.deepEqual([s.best, s.bestPause, s.current], [30, 9, 3]);
});
