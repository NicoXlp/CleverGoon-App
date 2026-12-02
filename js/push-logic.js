// Entscheidungen für die geplanten Mitteilungen („Neues“ und Streak-Erinnerung) – ohne Firebase und
// ohne Browser-APIs, damit sie auf dem Server laufen und sich einfach testen lassen.
import { addDays, streakAtRisk } from './logic.js';

/** Uhrzeit und Kalendertag in einer Zeitzone, z. B. { day: '2026-11-30', hour: 22, minute: 5 } */
export function localNow(tz = 'Europe/Berlin', now = Date.now()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
  } catch {
    return localNow('Europe/Berlin', now); // unbekannte Zeitzone → Deutschland
  }
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24, minute: Number(get('minute')) };
}

/** Ab wann am Abend erinnert wird: 22 Uhr – zwei Stunden, bevor die Streak um Mitternacht endet */
export const STREAK_REMINDER_HOUR = 22;

/**
 * Streak-Erinnerung fällig? Ja, wenn es dort gerade zwischen 22 und 24 Uhr ist, die Streak läuft,
 * heute noch keine Goon-Session eingetragen ist und heute noch nicht erinnert wurde.
 */
export function streakReminderDue(stats, local, remindedDay = null) {
  if (local.hour < STREAK_REMINDER_HOUR) return false;
  if (remindedDay === local.day) return false;
  return streakAtRisk(stats, local.day);
}

export function streakReminderText(stats) {
  const n = stats?.current || 0;
  return {
    title: '🧊 Deine Streak geht in 2 Stunden auf Eis',
    body: `Leg heute noch eine Goon-Session an, sonst friert deine ${n === 1 ? '1-Tages' : `${n}-Tage`}-Streak um Mitternacht ein.`,
    tag: 'streak-reminder',
    tab: 'home',
  };
}

/**
 * Welche „Neues“-Meldungen sind neu? stored = schon angekündigte IDs (null beim allerersten Lauf:
 * dann nur die neueste Meldung ankündigen und ältere still übernehmen – wie im Vermietertagebuch).
 * Höchstens zwei auf einmal, damit niemand mit Mitteilungen überschüttet wird.
 */
export function freshNews(news, stored) {
  const known = Array.isArray(stored) ? stored : news.slice(1).map((n) => n.id);
  return news.filter((n) => !known.includes(n.id)).slice(0, 2);
}

export function newsPushText(n) {
  const first = n.items?.[0];
  const more = (n.items?.length || 0) - 1;
  return {
    title: `${n.label || '✨ Neue Funktionen'} in CleverGoon`,
    body: first ? `${first.icon || ''} ${first.title}${more > 0 ? ` und ${more} weitere${more === 1 ? 's' : ''}` : ''} – tipp hier, um mehr zu lesen.`.trim() : 'Es gibt Neuigkeiten – tipp hier, um mehr zu lesen.',
    tag: `news-${n.id}`,
    tab: 'home',
  };
}

/** Mitteilungs-Einstellungen eines Geräts (fehlt etwas, ist es eingeschaltet) */
export const pushPrefs = (p) => ({ buddies: true, news: true, streak: true, review: true, ...(p || {}) });

/** Rückblick-Mitteilung: am Monatsletzten ab 20 Uhr, einmal pro Monat (am 31.12. mit Jahresrückblick) */
export const REVIEW_HOUR = 20;
export function reviewDue(local, lastKey = null) {
  if (local.hour < REVIEW_HOUR) return null;
  const [y, m, d] = local.day.split('-').map(Number);
  if (d !== new Date(y, m, 0).getDate()) return null; // nicht der Monatsletzte
  const key = local.day.slice(0, 7);
  return lastKey === key ? null : key;
}
export function reviewPushText(key) {
  const year = key.endsWith('-12');
  return year
    ? { title: `🎆 Dein Jahresrückblick ${key.slice(0, 4)} ist da`, body: 'Schau dir an, wie dein Jahr war, mit Bilanz und allen Zahlen. Dein Monatsrückblick für Dezember wartet auch schon.', tag: `review-${key}`, tab: `review:${key.slice(0, 4)}` }
    : { title: '📊 Dein Monatsrückblick ist da', body: 'Wie war dein Monat? Sieh dir deine Bilanz und alle Zahlen an.', tag: `review-${key}`, tab: `review:${key}` };
}

/** Die letzten Tage vor heute (für Tests und Anzeige) */
export const yesterdayOf = (day) => addDays(day, -1);
