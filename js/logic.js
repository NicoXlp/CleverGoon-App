// Reine Logik ohne Firebase: Tage, Streaks, Ziel-Fortschritt.
// Wird von der App und von den Tests (test/logic.test.mjs) genutzt.

/** Lokaler Kalendertag als 'YYYY-MM-DD' */
export function dayKey(date = new Date()) {
  const d = new Date(date);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Tag-Schlüssel um n Tage verschieben (mittags gerechnet, damit Zeitumstellungen egal sind) */
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n, 12));
}

/** Anzahl Tage von a bis b (b - a) */
export function daysBetween(a, b) {
  const t = (k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

export const emptyStats = () => ({ current: 0, best: 0, lastDay: null, total: 0, lastGoonAt: null, bestPause: 0 });

/** Neue Statistik nach einem Eintrag am Tag `today` */
export function applyGoon(stats, today, now = Date.now()) {
  const s = { ...emptyStats(), ...stats };
  let current;
  // Streak auf Eis: nach einer Lücke läuft sie dort weiter, wo sie aufgehört hat
  if (s.lastDay === today) current = Math.max(1, s.current);
  else current = (s.current || 0) + 1;
  // Pause, die mit diesem Eintrag endet: volle Tage ohne Goon-Session dazwischen
  const pause = s.lastDay && s.lastDay < today ? daysBetween(s.lastDay, today) - 1 : 0;
  return { current, best: Math.max(s.best, current), lastDay: today, total: s.total + 1, lastGoonAt: now, bestPause: Math.max(s.bestPause || 0, pause) };
}

/** Pause-Streak: Tage seit der letzten Goon-Session (heute ohne Session zählt mit) */
export function livePause(stats, today = dayKey()) {
  if (!stats?.lastDay) return 0;
  return Math.max(0, daysBetween(stats.lastDay, today));
}

/** Längste Pause aus einer Liste von Tagen (für Einträge von vor der Pause-Streak) */
export function longestPause(days, today = dayKey()) {
  const u = [...new Set(days)].sort();
  let best = 0;
  for (let i = 1; i < u.length; i++) best = Math.max(best, daysBetween(u[i - 1], u[i]) - 1);
  return best;
}

/** Aktuelle Streak. Sie verfällt nicht mehr, sondern geht nach einem verpassten Tag auf Eis (siehe streakIce). */
export function liveStreak(stats, today = dayKey()) {
  if (!stats?.lastDay) return 0;
  return stats.current || 0;
}

/** Streak auf Eis: wie viele volle Tage sie schon eingefroren ist (0 = sie läuft) */
export function streakIce(stats, today = dayKey()) {
  if (!stats?.lastDay || !(stats.current > 0)) return 0;
  return Math.max(0, daysBetween(stats.lastDay, today) - 1);
}

/** Geht die Streak heute um Mitternacht auf Eis (gestern eingetragen, heute noch nicht)? */
export function streakAtRisk(stats, today = dayKey()) {
  return !!stats?.lastDay && addDays(stats.lastDay, 1) === today && (stats.current || 0) > 0;
}

/** Ist ein Ziel an diesem Tag aktiv? */
export function goalActiveOn(goal, day) {
  return day >= goal.startDay && day <= goal.endDay;
}

/**
 * Status eines Ziels.
 *  count:  Alle Einträge der Teilnehmer im Zeitraum zählen zusammen.
 *  streak: Jeder Teilnehmer muss an jedem Tag des Zeitraums eintragen.
 * Rückgabe: { state: 'active'|'done'|'failed', value, target, pct, openToday: [uid] }
 */
export function goalStatus(goal, today = dayKey()) {
  const members = goal.members || [];
  if (goal.type === 'count') {
    const value = members.reduce((sum, u) => sum + (goal.counts?.[u] || 0), 0);
    const target = goal.target;
    const state = value >= target ? 'done' : today > goal.endDay ? 'failed' : 'active';
    return { state, value, target, pct: Math.min(1, value / target), openToday: [] };
  }
  if (goal.type === 'pause') return pauseGoalStatus(goal, today);
  // streak
  const target = daysBetween(goal.startDay, goal.endDay) + 1;
  const has = (u, d) => (goal.days?.[u] || []).includes(d);
  let failed = false;
  let complete = 0; // Tage, an denen alle eingetragen haben
  for (let d = goal.startDay; d <= goal.endDay && d <= today; d = addDays(d, 1)) {
    const all = members.every((u) => has(u, d));
    if (all) complete++;
    else if (d < today) failed = true;
  }
  const openToday = goalActiveOn(goal, today) ? members.filter((u) => !has(u, today)) : [];
  const state = failed ? 'failed' : complete >= target ? 'done' : 'active';
  return { state, value: complete, target, pct: Math.min(1, complete / target), openToday };
}

/**
 * Ziel „Längste Pausen-Streak“: Wer hat im Zeitraum die meisten Tage am Stück ohne Goon-Session?
 * goal.days[u] = Tage MIT Goon-Session. Heute zählt als Pausentag, solange heute nichts eingetragen ist.
 * Rückgabe zusätzlich: ranking [{ uid, best, current }] (absteigend), winners [uid] (nach Ablauf)
 */
export function pauseGoalStatus(goal, today = dayKey()) {
  const members = goal.members || [];
  const target = daysBetween(goal.startDay, goal.endDay) + 1;
  const last = today < goal.endDay ? today : goal.endDay;
  const ranking = members.map((uid) => {
    const had = new Set(goal.days?.[uid] || []);
    let best = 0, run = 0;
    if (last >= goal.startDay) {
      for (let d = goal.startDay; d <= last; d = addDays(d, 1)) {
        if (had.has(d)) run = 0; else { run++; if (run > best) best = run; }
      }
    }
    return { uid, best, current: run };
  }).sort((a, b) => b.best - a.best || b.current - a.current);
  const value = ranking[0]?.best || 0;
  const state = today > goal.endDay ? 'done' : 'active';
  const winners = state === 'done' && value > 0 ? ranking.filter((r) => r.best === value).map((r) => r.uid) : [];
  return { state, value, target, pct: Math.min(1, value / target), openToday: [], ranking, winners };
}

/** Benutzername prüfen: 3–20 Zeichen, a–z, 0–9, _ und . */
export function normalizeUsername(name) {
  return String(name || '').trim().toLowerCase();
}
export function validUsername(name) {
  return /^[a-z0-9_.]{3,20}$/.test(normalizeUsername(name));
}

/** ID einer Freundschaft: beide UIDs sortiert */
export function friendshipId(a, b) {
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

/**
 * Statistik nach dem Löschen einer Goon-Session neu berechnen.
 * rest = übrige Einträge [{ day, at }], old = bisherige Statistik,
 * full = rest ist der komplette Verlauf (dann werden auch die Rekorde neu berechnet, sonst bleiben sie).
 */
export function statsAfterDelete(rest, old = {}, full = true, deletedDay = null) {
  const o = { ...emptyStats(), ...old };
  const total = Math.max(0, (o.total || 0) - 1);
  const days = [...new Set(rest.map((g) => g.day).filter(Boolean))].sort();
  if (!days.length) return { current: 0, best: full ? 0 : o.best, lastDay: null, total, lastGoonAt: null, bestPause: full ? 0 : (o.bestPause || 0) };
  const lastDay = days[days.length - 1];
  const lastGoonAt = Math.max(...rest.map((g) => g.at || 0)) || null;
  // aktuelle Streak (auf Eis statt Neustart): nur einen Tag weniger, wenn an dem Tag keine Session mehr übrig ist
  const gone = !!deletedDay && !days.includes(deletedDay);
  const current = Math.max(1, (o.current || 1) - (gone ? 1 : 0));
  const best = gone && o.best === o.current ? current : Math.max(o.best || 0, current);
  const bestPause = full ? longestPause(days) : (o.bestPause || 0);
  return { current, best, lastDay, total, lastGoonAt, bestPause };
}
