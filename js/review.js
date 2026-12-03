// Wochen-, Monats- und Jahresrückblicke mit Bilanz.
// Monat und Jahr gibt es ab dem letzten Tag des Zeitraums (Monatsletzter bzw. 31.12.).
// Die Woche (Montag bis Sonntag) gibt es sofort, sie zeigt den Stand bis heute.
// Reine Berechnung ohne Firebase und ohne Seite, damit sie sich mit Testdaten prüfen lässt.
import { addDays, daysBetween } from './logic.js';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const NEGATIVE = ['😶 Leer', '😔 Schlechtes Gewissen', '😤 Nicht befriedigt'];

const pad = (n) => String(n).padStart(2, '0');
const lastDayOfMonth = (y, m) => new Date(y, m, 0).getDate(); // m = 1…12

const dateOf = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const keyOf = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
/** Montag der Woche, in der der Tag liegt */
export const mondayOf = (day) => { const dt = dateOf(day); dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); return keyOf(dt); };
/** Kalenderwoche nach ISO (die Woche mit dem ersten Donnerstag ist KW 1) */
function isoWeek(monday) {
  const th = dateOf(monday); th.setDate(th.getDate() + 3);
  const y = th.getFullYear(), jan4 = new Date(y, 0, 4);
  const w1 = new Date(y, 0, 4 - ((jan4.getDay() + 6) % 7));
  return { y, w: 1 + Math.round((th - w1) / 604800000) };
}
const shortDate = (k, year) => { const [y, m, d] = k.split('-').map(Number); return `${d}.${m}.${year ? y : ''}`; };
export const weekKey = (day) => `W${mondayOf(day)}`;

/** Zeitraum aus Schlüssel: 'W2026-11-30' (Woche ab Montag), '2026-11' (Monat) oder '2026' (Jahr) */
export function period(key) {
  if (/^W\d{4}-\d{2}-\d{2}$/.test(key)) {
    const start = key.slice(1), end = addDays(start, 6), { y, w } = isoWeek(start);
    const range = `${shortDate(start, start.slice(0, 4) !== end.slice(0, 4))} bis ${shortDate(end, true)}`;
    return { kind: 'week', key, y, w, start, end, range, label: `KW ${w} (${range})`, short: `KW ${w}` };
  }
  if (/^\d{4}-\d{2}$/.test(key)) {
    const [y, m] = key.split('-').map(Number);
    return { kind: 'month', key, y, m, start: `${key}-01`, end: `${key}-${pad(lastDayOfMonth(y, m))}`, label: `${MONTHS[m - 1]} ${y}`, short: MONTHS[m - 1] };
  }
  const y = Number(key);
  return { kind: 'year', key: String(y), y, start: `${y}-01-01`, end: `${y}-12-31`, label: `Jahr ${y}`, short: String(y) };
}
export const prevKey = (p) => (p.kind === 'week' ? `W${addDays(p.start, -7)}` : p.kind === 'year' ? String(p.y - 1) : p.m === 1 ? `${p.y - 1}-12` : `${p.y}-${pad(p.m - 1)}`);
/** Vergleichszeitraum in Worten */
export const prevName = (kind) => ({ week: 'der Vorwoche', month: 'dem Vormonat', year: 'dem Vorjahr' }[kind]);

/** Welche Rückblicke gibt es schon? Ab dem Monat bzw. Jahr der ersten Goon-Session bis heute, neueste zuerst. */
export function availableReviews(firstDay, today) {
  if (!firstDay || firstDay > today) return { years: [], months: [], weeks: [] };
  // Wochen: von der Woche der ersten Goon-Session bis zur aktuellen (die läuft noch und zeigt den Stand bis heute)
  const weeks = [];
  for (let m = mondayOf(firstDay); m <= today; m = addDays(m, 7)) weeks.push(`W${m}`);
  const months = [], years = [];
  let [y, m] = firstDay.split('-').map(Number);
  for (;;) {
    const p = period(`${y}-${pad(m)}`);
    if (p.end > today) break; // erst ab dem Monatsletzten
    months.push(p.key);
    if (++m > 12) { m = 1; y++; }
  }
  const fy = Number(firstDay.slice(0, 4));
  for (let yy = fy; `${yy}-12-31` <= today; yy++) years.push(String(yy));
  return { years: years.reverse(), months: months.reverse(), weeks: weeks.reverse() };
}

/** Der neueste Rückblick, der heute fertig wird bzw. gerade fertig ist (für die Meldung zum Monatsende) */
export function dueReview(firstDay, today) {
  const a = availableReviews(firstDay, today);
  if (a.years[0] && `${a.years[0]}-12-31` === today) return a.years[0];
  return a.months[0] || null;
}

const tally = (list) => { const n = {}; list.forEach((x) => { if (x) n[x] = (n[x] || 0) + 1; }); return Object.entries(n).sort((a, b) => b[1] - a[1]); };
const runs = (days, from, to, active) => {
  let best = 0, cur = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) { if (active(d)) { cur++; best = Math.max(best, cur); } else cur = 0; }
  return best;
};
const dayPart = (h) => (h < 6 ? '🌙 Nachts' : h < 12 ? '🌅 Morgens' : h < 18 ? '☀️ Nachmittags' : '🌆 Abends');

/**
 * Rückblick berechnen.
 * goons = [{ day, at, details? }], horny = [{ day, at }], prevGoons = Einträge des Zeitraums davor (zum Vergleich)
 * firstDay = Tag der allerersten Goon-Session (Tage davor zählen nicht als Pause)
 */
export function computeReview(key, goons, horny = [], { today, firstDay = null, prevGoons = null } = {}) {
  const p = period(key);
  const inP = (d) => d >= p.start && d <= p.end;
  const g = goons.filter((x) => inP(x.day));
  const h = horny.filter((x) => inP(x.day));
  const from = firstDay && firstDay > p.start ? firstDay : p.start;
  const to = today && today < p.end ? today : p.end;
  const days = from <= to ? daysBetween(from, to) + 1 : 0;
  const perDay = {};
  g.forEach((x) => { perDay[x.day] = (perDay[x.day] || 0) + 1; });
  const activeDays = Object.keys(perDay).length;
  const multiDays = Object.values(perDay).filter((n) => n > 1).length;
  const maxDay = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0] || null;
  const total = g.length;
  // Für Durchschnitt und Bilanz mindestens eine Woche zugrunde legen (sonst wirken 2 Sessions am ersten Tag wie „zu viel“)
  const rateDays = days ? Math.max(days, 7) : 0;
  const perWeek = rateDays ? (total / rateDays) * 7 : 0;
  const det = g.map((x) => x.details || {});
  const feelings = tally(det.map((d) => d.feeling));
  const triggers = tally(det.map((d) => d.trigger));
  const withFeeling = det.filter((d) => d.feeling).length;
  const negative = det.filter((d) => NEGATIVE.includes(d.feeling)).length;
  const orgasmKnown = det.filter((d) => d.orgasm === true || d.orgasm === false).length;
  const orgasms = det.filter((d) => d.orgasm === true).length;
  const weekday = tally(g.map((x) => WEEKDAYS[new Date(x.at || `${x.day}T12:00:00`).getDay()]))[0] || null;
  const part = tally(g.filter((x) => x.at).map((x) => dayPart(new Date(x.at).getHours())))[0] || null;
  const prevTotal = prevGoons ? prevGoons.filter((x) => { const q = period(prevKey(p)); return x.day >= q.start && x.day <= q.end; }).length : null;
  // Monate im Jahr (für das Balkendiagramm)
  const byMonth = p.kind === 'year' ? Array.from({ length: 12 }, (_, i) => g.filter((x) => Number(x.day.slice(5, 7)) === i + 1).length) : null;
  // Wochentage in der Woche (Montag bis Sonntag)
  const byDay = p.kind === 'week' ? Array.from({ length: 7 }, (_, i) => perDay[addDays(p.start, i)] || 0) : null;

  const r = {
    key: p.key, kind: p.kind, label: p.label, short: p.short, start: p.start, end: p.end,
    days, total, activeDays, pauseDays: Math.max(0, days - activeDays), multiDays, maxDay,
    perWeek: Math.round(perWeek * 10) / 10, perDayAvg: rateDays ? Math.round((total / rateDays) * 100) / 100 : 0, rateDays,
    bestStreak: days ? runs(perDay, from, to, (d) => !!perDay[d]) : 0,
    bestPause: days ? runs(perDay, from, to, (d) => !perDay[d]) : 0,
    horny: h.length,
    topFeeling: feelings[0] || null, topTrigger: triggers[0] || null,
    negativeShare: withFeeling ? negative / withFeeling : null,
    orgasmShare: orgasmKnown ? orgasms / orgasmKnown : null,
    topWeekday: weekday, topPart: part, prevTotal, byMonth, byDay,
    range: p.range || '', running: !!(today && today < p.end), today: today || null,
  };
  r.verdict = verdict(r);
  return r;
}

/**
 * Bilanz: Es gibt keine feste Grenze, ab der Selbstbefriedigung ungesund ist – entscheidend ist, ob sie einem guttut.
 * Als Richtwert: bis etwa einmal am Tag im Schnitt und selten mehrmals täglich gilt als gesunder Rahmen.
 */
export function verdict(r) {
  if (!r.days) return { level: 'none', icon: '📭', title: 'Noch keine Daten', text: 'In diesem Zeitraum gibt es noch nichts auszuwerten.', tips: [] };
  const multiShare = r.rateDays ? r.multiDays / r.rateDays : 0;
  let level = 'green';
  if (r.perWeek > 14 || multiShare > 0.35) level = 'red';
  else if (r.perWeek > 7 || multiShare > 0.15) level = 'yellow';
  if (level === 'green' && r.negativeShare !== null && r.negativeShare >= 0.5 && r.total >= 4) level = 'yellow';
  const per = r.perWeek.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const base = {
    green: { icon: '🟢', title: 'Im gesunden Rahmen', text: `Im Schnitt ${per}× pro Woche. Das ist ein entspanntes Maß, weiter so.` },
    yellow: { icon: '🟡', title: 'Eher viel', text: `Im Schnitt ${per}× pro Woche. Das ist mehr als üblich. Achte darauf, ob es dir wirklich guttut, und gönn dir ruhig öfter eine Pause.` },
    red: { icon: '🔴', title: 'Zu viel', text: `Im Schnitt ${per}× pro Woche. Das ist deutlich zu viel. Nimm dir bewusst Pausen vor, zum Beispiel mit einem Pausen-Ziel, und schau unter Profil › Hilfe & Infos, wo es Unterstützung gibt.` },
  }[level];
  const tips = [];
  if (r.bestPause >= 3) tips.push(`🌿 Deine längste Pause waren ${r.bestPause} Tage, darauf kannst du stolz sein.`);
  if (r.horny) tips.push(`💪 ${r.horny}× warst du horny und bist trotzdem stark geblieben.`);
  if (r.multiDays) tips.push(`📌 An ${r.multiDays} ${r.multiDays === 1 ? 'Tag' : 'Tagen'} hattest du mehr als eine Goon-Session.`);
  if (r.negativeShare !== null && r.negativeShare >= 0.5 && r.total >= 4) tips.push('🪞 Danach hast du dich oft leer oder schlecht gefühlt. Nimm das als Signal ernst.');
  if (r.topTrigger && ['🥱 Langeweile', '😰 Stress', '⏰ Gewohnheit', '🫠 Einsamkeit'].includes(r.topTrigger[0])) tips.push(`🎯 Häufigster Auslöser war ${r.topTrigger[0]}. Überleg dir, was du stattdessen tun kannst.`);
  if (r.prevTotal !== null && r.prevTotal > 0) {
    const diff = r.total - r.prevTotal;
    if (diff < 0) tips.push(`📉 ${-diff} weniger als in ${prevName(r.kind)}. Stark!`);
    else if (diff > 0 && !r.running) tips.push(`📈 ${diff} mehr als in ${prevName(r.kind)}.`);
  }
  return { level, ...base, tips };
}

/** Zeitraum als lesbare Zeitspanne für Meldungen */
export const reviewTitle = (key) => { const p = period(key); return p.kind === 'week' ? `📆 Dein Wochenrückblick ${p.label}` : p.kind === 'year' ? `🎆 Dein Jahresrückblick ${key}` : `📊 Dein Monatsrückblick ${p.label}`; };
