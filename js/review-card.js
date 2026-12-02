// Rückblick als Bild (zum Teilen oder Speichern in der Galerie).
// Gezeichnet mit Canvas, ohne fremde Bibliotheken. Hochformat 4:5 (Monat) bzw. etwas höher (Jahr).

const W = 1080;
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, "Segoe UI", Roboto, sans-serif';
const LEVEL = { green: '#2fb350', yellow: '#f2b705', red: '#ff3b30', none: '#8e8e93' };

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

/** Rückblick → PNG-Blob */
export async function renderReviewCard(r, { name = '' } = {}) {
  const year = r.kind === 'year';
  const H = year ? 1720 : 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  // Hintergrund mit weichen Farbflecken
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1d0f2e'); bg.addColorStop(0.55, '#12223a'); bg.addColorStop(1, '#0b3a35');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const blob = (x, y, rad, col) => { const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); };
  blob(160, 140, 520, 'rgba(255,59,92,.28)'); blob(980, 420, 560, 'rgba(46,196,182,.22)'); blob(520, H - 120, 640, 'rgba(138,43,226,.22)');

  const P = 80;
  ctx.textBaseline = 'alphabetic';
  // Kopf
  ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = `700 30px ${FONT}`;
  ctx.fillText('💦 CLEVERGOON', P, 112);
  ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = `700 30px ${FONT}`;
  ctx.fillText(year ? 'JAHRESRÜCKBLICK' : 'MONATSRÜCKBLICK', P, 196);
  ctx.fillStyle = '#fff'; ctx.font = `800 92px ${FONT}`;
  ctx.fillText(year ? `Mein Jahr ${r.key.slice(0, 4)}` : r.label, P, 290);
  if (name) { ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = `500 32px ${FONT}`; ctx.fillText(name, P, 342); }

  // Bilanz
  const v = r.verdict;
  let y = name ? 390 : 360;
  ctx.font = `500 32px ${FONT}`;
  const vLines = wrap(ctx, v.text, W - 2 * P - 150).slice(0, 3);
  const vh = 120 + vLines.length * 42;
  rr(ctx, P, y, W - 2 * P, vh, 36);
  ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fill();
  ctx.fillStyle = LEVEL[v.level] || LEVEL.none;
  rr(ctx, P, y, 14, vh, 7); ctx.fill();
  ctx.font = `64px ${FONT}`; ctx.fillText(v.icon, P + 40, y + 96);
  ctx.fillStyle = '#fff'; ctx.font = `800 46px ${FONT}`; ctx.fillText(v.title, P + 140, y + 76);
  ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.font = `500 32px ${FONT}`;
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
    rr(ctx, x, ty, tw, th, 30); ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fill();
    ctx.font = `52px ${FONT}`; ctx.fillStyle = '#fff'; ctx.fillText(ic, x + 30, ty + 78);
    ctx.font = `800 60px ${FONT}`; ctx.fillText(n, x + 108, ty + 80);
    ctx.font = `500 28px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.fillText(l, x + 32, ty + 124);
  });
  y += 3 * (th + gap) + 12;

  // Jahr: Monate als Balken
  if (year && r.byMonth) {
    const ch = 230, max = Math.max(1, ...r.byMonth), bw = (W - 2 * P) / 12;
    rr(ctx, P, y, W - 2 * P, ch + 70, 30); ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fill();
    const MON = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
    r.byMonth.forEach((n, i) => {
      const bh = Math.max(4, (n / max) * (ch - 60)), x = P + i * bw + bw * 0.22, by = y + ch - bh;
      rr(ctx, x, by, bw * 0.56, bh, 8); ctx.fillStyle = 'rgba(46,196,182,.85)'; ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = `700 22px ${FONT}`; ctx.textAlign = 'center';
      if (n) ctx.fillText(String(n), P + i * bw + bw / 2, by - 10);
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = `600 22px ${FONT}`;
      ctx.fillText(MON[i], P + i * bw + bw / 2, y + ch + 40);
      ctx.textAlign = 'left';
    });
    y += ch + 100;
  }

  // Ein Höhepunkt
  const tip = v.tips[0];
  if (tip) {
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = `600 32px ${FONT}`;
    wrap(ctx, tip, W - 2 * P).slice(0, 2).forEach((l, i) => ctx.fillText(l, P, y + 16 + i * 44));
  }
  // Fuß
  ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.font = `500 26px ${FONT}`; ctx.textAlign = 'center';
  ctx.fillText('Erstellt mit CleverGoon', W / 2, H - 56);
  ctx.textAlign = 'left';
  return await new Promise((res) => c.toBlob(res, 'image/png'));
}
