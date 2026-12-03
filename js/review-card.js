// Rückblick als Bild (zum Teilen oder Speichern in der Galerie), in mehreren Designs.
// Gezeichnet mit Canvas, ohne fremde Bibliotheken. Hochformat 4:5 (Monat) bzw. etwas höher (Jahr).

const W = 1080;
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, "Segoe UI", Roboto, sans-serif';
const LEVEL = { green: '#2fb350', yellow: '#f2b705', red: '#ff3b30', none: '#8e8e93' };

/** Designs: Hintergrund (Verlauf + weiche Farbflecken), Schriftfarbe (ink als „r,g,b“), Balkenfarbe */
export const CARD_THEMES = [
  { id: 'nacht', name: 'Nacht', icon: '🌌', ink: '255,255,255', bg: ['#1d0f2e', '#12223a', '#0b3a35'],
    blobs: [[0.15, 0.1, 520, 'rgba(255,59,92,.28)'], [0.9, 0.3, 560, 'rgba(46,196,182,.22)'], [0.48, 0.95, 640, 'rgba(138,43,226,.22)']], bar: 'rgba(46,196,182,.85)' },
  { id: 'sunset', name: 'Sonnenuntergang', icon: '🌅', ink: '255,255,255', bg: ['#ff7a45', '#e8407a', '#5b2a86'],
    blobs: [[0.85, 0.08, 520, 'rgba(255,214,102,.45)'], [0.1, 0.55, 600, 'rgba(255,94,98,.35)'], [0.7, 1, 700, 'rgba(60,20,110,.45)']], bar: 'rgba(255,230,150,.9)' },
  { id: 'ozean', name: 'Ozean', icon: '🌊', ink: '255,255,255', bg: ['#0a2a5e', '#0a5a8a', '#0aa3a8'],
    blobs: [[0.2, 0.15, 560, 'rgba(120,200,255,.3)'], [0.95, 0.6, 600, 'rgba(0,255,200,.18)'], [0.3, 1, 600, 'rgba(10,20,80,.45)']], bar: 'rgba(170,240,255,.9)' },
  { id: 'hell', name: 'Hell', icon: '☁️', ink: '24,26,32', bg: ['#fdfbf7', '#f1f4fb', '#e9f6f3'],
    blobs: [[0.1, 0.08, 520, 'rgba(255,170,190,.35)'], [0.95, 0.45, 560, 'rgba(140,210,230,.35)'], [0.4, 1, 640, 'rgba(200,180,255,.3)']], bar: 'rgba(14,140,150,.85)' },
  { id: 'neon', name: 'Neon', icon: '⚡', ink: '255,255,255', bg: ['#050508', '#0b0612', '#05080d'],
    blobs: [[0.05, 0.2, 480, 'rgba(255,0,170,.38)'], [1, 0.75, 520, 'rgba(0,229,255,.32)'], [0.55, 0.02, 360, 'rgba(160,80,255,.3)']], bar: 'rgba(0,240,255,.95)', glow: true },
];
export const themeById = (id) => CARD_THEMES.find((t) => t.id === id) || CARD_THEMES[0];

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
/** Text umbrechen, gibt die Zeilen zurück */
function wrap(ctx, text, max) {
  const words = String(text).split(' '); const lines = []; let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > max && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** Rückblick → Bild-Blob. theme = Design-id, scale < 1 für kleine Vorschauen */
export async function renderReviewCard(r, { theme = 'nacht', scale = 1, type = 'image/png' } = {}) {
  const T = themeById(theme);
  const ink = (a = 1) => `rgba(${T.ink},${a})`;
  const year = r.kind === 'year', week = r.kind === 'week';
  const H = (year || week ? 1720 : 1350) + (r.disc?.n ? 150 : 0);
  const c = document.createElement('canvas');
  c.width = Math.round(W * scale); c.height = Math.round(H * scale);
  const ctx = c.getContext('2d');
  ctx.scale(scale, scale);
  // Hintergrund mit weichen Farbflecken
  const bg = ctx.createLinearGradient(0, 0, W, H);
  T.bg.forEach((col, i) => bg.addColorStop(i / (T.bg.length - 1), col));
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  for (const [fx, fy, rad, col] of T.blobs) {
    const x = fx * W, y = fy * H, g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const tile = T.ink === '255,255,255' ? 'rgba(255,255,255,.09)' : 'rgba(255,255,255,.62)';
  const glow = (on) => { ctx.shadowColor = on && T.glow ? 'rgba(255,0,170,.65)' : 'transparent'; ctx.shadowBlur = on && T.glow ? 24 : 0; };

  const P = 80;
  ctx.textBaseline = 'alphabetic';
  // Kopf
  ctx.fillStyle = ink(0.75); ctx.font = `700 30px ${FONT}`;
  ctx.fillText('💦 CLEVERGOON', P, 112);
  ctx.fillStyle = ink(0.6);
  ctx.fillText(year ? 'JAHRESRÜCKBLICK' : week ? 'WOCHENRÜCKBLICK' : 'MONATSRÜCKBLICK', P, 196);
  glow(true);
  ctx.fillStyle = ink(1); ctx.font = `800 ${week ? 66 : 92}px ${FONT}`;
  ctx.fillText(year ? `Mein Jahr ${r.key.slice(0, 4)}` : week ? r.range : r.label, P, 290);
  if (week && r.running) { glow(false); ctx.fillStyle = ink(0.6); ctx.font = `600 28px ${FONT}`; ctx.fillText('Stand heute, die Woche läuft noch', P + 4, 336); }
  glow(false);

  // Bilanz
  const v = r.verdict;
  let y = 360;
  ctx.font = `500 32px ${FONT}`;
  const vLines = wrap(ctx, v.text, W - 2 * P - 150).slice(0, 3);
  const vh = 120 + vLines.length * 42;
  rr(ctx, P, y, W - 2 * P, vh, 36); ctx.fillStyle = tile; ctx.fill();
  ctx.fillStyle = LEVEL[v.level] || LEVEL.none;
  rr(ctx, P, y, 14, vh, 7); ctx.fill();
  ctx.font = `64px ${FONT}`; ctx.fillText(v.icon, P + 40, y + 96);
  ctx.fillStyle = ink(1); ctx.font = `800 46px ${FONT}`; ctx.fillText(v.title, P + 140, y + 76);
  ctx.fillStyle = ink(0.78); ctx.font = `500 32px ${FONT}`;
  vLines.forEach((l, i) => ctx.fillText(l, P + 140, y + 128 + i * 42));
  y += vh + 36;

  // Kacheln
  const num = (n) => Number(n || 0).toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const tiles = [
    ['💦', num(r.total), 'Goon-Sessions'], ['📊', num(r.perWeek), 'pro Woche im Schnitt'],
    ['📅', num(r.activeDays), 'Tage mit Session'], ['🌱', num(r.bestPause), 'Tage längste Pause'],
    ['🔥', num(r.bestStreak), 'Tage längste Serie'], ['💪', num(r.horny), 'stark geblieben'],
  ];
  const gap = 24, tw = (W - 2 * P - gap) / 2, th = 150;
  tiles.forEach(([ic, n, l], i) => {
    const x = P + (i % 2) * (tw + gap), ty = y + Math.floor(i / 2) * (th + gap);
    rr(ctx, x, ty, tw, th, 30); ctx.fillStyle = tile; ctx.fill();
    ctx.font = `52px ${FONT}`; ctx.fillStyle = ink(1); ctx.fillText(ic, x + 30, ty + 78);
    ctx.font = `800 60px ${FONT}`; ctx.fillText(n, x + 108, ty + 80);
    ctx.font = `500 28px ${FONT}`; ctx.fillStyle = ink(0.65); ctx.fillText(l, x + 32, ty + 124);
  });
  y += 3 * (th + gap) + 12;

  // Jahr: Monate als Balken, Woche: Tage als Balken
  const bars = year ? r.byMonth : week ? r.byDay : null;
  if (bars) {
    const ch = 230, max = Math.max(1, ...bars), bw = (W - 2 * P) / bars.length;
    rr(ctx, P, y, W - 2 * P, ch + 70, 30); ctx.fillStyle = tile; ctx.fill();
    const MON = year ? ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'] : ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    bars.forEach((n, i) => {
      const bh = Math.max(4, (n / max) * (ch - 60)), x = P + i * bw + bw * 0.22, by = y + ch - bh;
      if (T.glow) { ctx.shadowColor = T.bar; ctx.shadowBlur = 18; }
      rr(ctx, x, by, bw * 0.56, bh, 8); ctx.fillStyle = T.bar; ctx.fill();
      glow(false);
      ctx.textAlign = 'center';
      ctx.fillStyle = ink(0.7); ctx.font = `700 22px ${FONT}`;
      if (n) ctx.fillText(String(n), P + i * bw + bw / 2, by - 10);
      ctx.fillStyle = ink(0.5); ctx.font = `600 22px ${FONT}`;
      ctx.fillText(MON[i], P + i * bw + bw / 2, y + ch + 40);
      ctx.textAlign = 'left';
    });
    y += ch + 100;
  }

  // Entdecken: wie viele Beiträge, und was man damit gemacht hat (nur Zahlen, keine Bilder)
  const d = r.disc;
  if (d?.n) {
    const parts = [d.likes && `❤️ ${d.likes}`, d.reacts && `😈 ${d.reacts}`, d.goons && `💦 ${d.goons}`, d.horny && `🥵 ${d.horny}`].filter(Boolean).join('   ');
    rr(ctx, P, y, W - 2 * P, 120, 30); ctx.fillStyle = tile; ctx.fill();
    ctx.fillStyle = ink(1); ctx.font = `800 40px ${FONT}`;
    ctx.fillText(`🔥 ${d.n} ${d.n === 1 ? 'Beitrag' : 'Beiträge'} in Entdecken`, P + 32, y + 54);
    ctx.fillStyle = ink(0.7); ctx.font = `600 30px ${FONT}`;
    ctx.fillText(parts, P + 32, y + 96);
    y += 150;
  }
  // Ein Höhepunkt
  const tip = v.tips[0];
  if (tip) {
    ctx.fillStyle = ink(0.85); ctx.font = `600 32px ${FONT}`;
    wrap(ctx, tip, W - 2 * P).slice(0, 2).forEach((l, i) => ctx.fillText(l, P, y + 16 + i * 44));
  }
  return await new Promise((res) => c.toBlob(res, type, 0.85));
}
