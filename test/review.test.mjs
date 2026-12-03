// Tests für Wochen-, Monats- und Jahresrückblicke
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableReviews, dueReview, computeReview, period } from '../js/review.js';

const ym = ({ years, months }) => ({ years, months });
const g = (day, hour = 21, details) => ({ day, at: new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime(), ...(details ? { details } : {}) });

test('Zeiträume', () => {
  assert.deepEqual([period('2026-02').start, period('2026-02').end, period('2026-02').label], ['2026-02-01', '2026-02-28', 'Februar 2026']);
  assert.deepEqual([period('2026').start, period('2026').end, period('2026').kind], ['2026-01-01', '2026-12-31', 'year']);
});

test('Rückblicke gibt es erst ab dem Monatsletzten bzw. 31.12.', () => {
  assert.deepEqual(ym(availableReviews('2026-10-15', '2026-11-29')), { years: [], months: ['2026-10'] });
  assert.deepEqual(ym(availableReviews('2026-10-15', '2026-11-30')), { years: [], months: ['2026-11', '2026-10'] });
  assert.deepEqual(availableReviews('2026-10-15', '2026-12-31').years, ['2026']);
  assert.deepEqual(availableReviews('2025-12-20', '2027-01-05').years, ['2026', '2025']);
  assert.deepEqual(availableReviews(null, '2026-12-31'), { years: [], months: [], weeks: [] });
  assert.equal(dueReview('2026-10-15', '2026-11-30'), '2026-11');
  assert.equal(dueReview('2026-10-15', '2026-12-31'), '2026');
});

test('Monatsrückblick: Zahlen, Streak, Pause, Horny, Vergleich', () => {
  const goons = [g('2026-11-01'), g('2026-11-02'), g('2026-11-03'), g('2026-11-03', 8), g('2026-11-10'), g('2026-10-05')];
  const horny = [{ day: '2026-11-05' }, { day: '2026-11-06' }, { day: '2026-10-01' }];
  const r = computeReview('2026-11', goons, horny, { today: '2026-11-30', firstDay: '2026-10-05', prevGoons: goons });
  assert.equal(r.total, 5);
  assert.equal(r.activeDays, 4);
  assert.equal(r.days, 30);
  assert.equal(r.pauseDays, 26);
  assert.equal(r.multiDays, 1);
  assert.equal(r.bestStreak, 3);
  assert.equal(r.bestPause, 20); // 11.–30.
  assert.equal(r.horny, 2);
  assert.equal(r.prevTotal, 1);
  assert.equal(r.verdict.level, 'green');
});

test('Bilanz: grün, gelb, rot', () => {
  const many = (n, perDay = 1) => Array.from({ length: n }, (_, i) => Array.from({ length: perDay }, () => g(`2026-11-${String(i + 1).padStart(2, '0')}`))).flat();
  assert.equal(computeReview('2026-11', many(20), [], { today: '2026-11-30' }).verdict.level, 'green'); // ≈ 4,7× pro Woche
  assert.equal(computeReview('2026-11', many(30, 2), [], { today: '2026-11-30' }).verdict.level, 'red'); // 14× pro Woche, jeden Tag zweimal
  assert.equal(computeReview('2026-11', [...many(30), ...many(8)], [], { today: '2026-11-30' }).verdict.level, 'yellow'); // ≈ 8,9× pro Woche
  // viele schlechte Gefühle → gelb
  const sad = many(8).map((x) => ({ ...x, details: { feeling: '😔 Schlechtes Gewissen' } }));
  const r = computeReview('2026-11', sad, [], { today: '2026-11-30' });
  assert.equal(r.verdict.level, 'yellow');
  assert.ok(r.verdict.tips.some((t) => /leer oder schlecht/.test(t)));
});

test('Erst ab der ersten Session zählen Tage; Jahresrückblick mit Monaten', () => {
  const r = computeReview('2026', [g('2026-12-01'), g('2026-12-02'), g('2026-11-20')], [], { today: '2026-12-31', firstDay: '2026-11-20' });
  assert.equal(r.days, 42);
  assert.equal(r.byMonth[10], 1);
  assert.equal(r.byMonth[11], 2);
  assert.equal(r.total, 3);
});

test('Auswertung der Angaben', () => {
  const r = computeReview('2026-11', [
    g('2026-11-01', 23, { feeling: '😌 Entspannt', trigger: '😰 Stress', orgasm: true }),
    g('2026-11-02', 22, { feeling: '😌 Entspannt', trigger: '😰 Stress', orgasm: false }),
    g('2026-11-03', 9, { feeling: '😴 Müde', trigger: '🔥 Lust', orgasm: true }),
  ], [], { today: '2026-11-30' });
  assert.deepEqual(r.topFeeling, ['😌 Entspannt', 2]);
  assert.deepEqual(r.topTrigger, ['😰 Stress', 2]);
  assert.equal(Math.round(r.orgasmShare * 100), 67);
  assert.deepEqual(r.topPart, ['🌆 Abends', 2]);
  assert.ok(r.verdict.tips.some((t) => /Stress/.test(t)));
});

test('Kurzer Zeitraum (gerade erst angefangen): Bilanz rechnet mit mindestens einer Woche', () => {
  const r = computeReview('2026-11', [g('2026-11-30', 9), g('2026-11-30', 22)], [], { today: '2026-11-30', firstDay: '2026-11-30' });
  assert.equal(r.days, 1);
  assert.equal(r.perWeek, 2);
  assert.equal(r.verdict.level, 'green');
});

test('Wochenrückblick: sofort da, zeigt den Stand bis heute', () => {
  const p = period('W2026-11-30');
  assert.deepEqual([p.kind, p.start, p.end, p.short, p.range], ['week', '2026-11-30', '2026-12-06', 'KW 49', '30.11. bis 6.12.2026']);
  assert.equal(period('W2025-12-29').short, 'KW 1');
  assert.equal(period('W2026-12-28').short, 'KW 53');
  assert.deepEqual(availableReviews('2026-11-20', '2026-12-03').weeks, ['W2026-11-30', 'W2026-11-23', 'W2026-11-16']);
  const r = computeReview('W2026-11-30', [g('2026-11-30'), g('2026-12-02'), g('2026-12-02', 23), g('2026-11-25')], [], { today: '2026-12-03', firstDay: '2026-11-20', prevGoons: [g('2026-11-25'), g('2026-11-30')] });
  assert.equal(r.days, 4); // Montag bis heute (Donnerstag)
  assert.equal(r.total, 3);
  assert.deepEqual(r.byDay, [1, 0, 2, 0, 0, 0, 0]);
  assert.equal(r.prevTotal, 1);
  assert.equal(r.running, true);
});
