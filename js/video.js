// Videos für Goon-Sessions: vor dem Hochladen auf Handy-Qualität verkleinern (längste Seite 640 px,
// höchstens 60 Sekunden), damit sie klein bleiben und auf allen Geräten abspielbar sind.
// Kurze, schon kleine MP4/WebM-Videos werden unverändert übernommen.

export const VIDEO_MAX_SEC = 60;
export const VIDEO_MAX_BYTES = 15_000_000; // 1 Minute verkleinert ist meist 5–8 MB, manche iPhones liefern mehr
const KEEP_AS_IS_BYTES = 3_000_000;
const MAX_EDGE = 640;

/** Erstes Format, das dieses Gerät aufnehmen kann – MP4 (H.264) bevorzugt, weil es überall abspielbar ist */
function recorderType() {
  if (!window.MediaRecorder?.isTypeSupported) return '';
  return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm']
    .find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

// Ton beim Verkleinern: braucht einen Audio-Kontext, den iOS nur nach einem Antippen erlaubt.
let actx = null;
/** Beim Antippen von „Video hinzufügen“ aufrufen (vor der Dateiauswahl) */
export function unlockVideoAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    actx = actx || new AC();
    actx.resume?.();
  } catch { /* dann eben ohne Ton */ }
}

function videoEl(url) {
  const v = document.createElement('video');
  v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
  v.style.cssText = 'position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
  v.src = url;
  document.body.appendChild(v);
  return v;
}
const once = (el, ok, ms, bad = 'error') => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'unreadable' })), ms);
  el.addEventListener(ok, () => { clearTimeout(t); resolve(); }, { once: true });
  el.addEventListener(bad, () => { clearTimeout(t); reject(Object.assign(new Error('unreadable'), { code: 'unreadable' })); }, { once: true });
});

/**
 * Video aus der Dateiauswahl vorbereiten. Ergebnis: { blob, dur, w, h }.
 * Fehler mit code: 'too-long' | 'too-big' | 'unsupported' | 'unreadable'
 */
export async function prepareVideo(file, onProgress = () => {}) {
  const url = URL.createObjectURL(file);
  const v = videoEl(url);
  try {
    v.muted = true;
    await once(v, 'loadedmetadata', 20000);
    const dur = v.duration;
    const w = v.videoWidth, h = v.videoHeight;
    if (!w || !h) throw Object.assign(new Error('unreadable'), { code: 'unreadable' });
    if (Number.isFinite(dur) && dur > VIDEO_MAX_SEC + 0.5) throw Object.assign(new Error('too-long'), { code: 'too-long' });
    if (file.size <= KEEP_AS_IS_BYTES && /^video\/(mp4|webm)$/.test(file.type) && Math.max(w, h) <= 1280 && Number.isFinite(dur)) {
      return { blob: file, dur, w, h };
    }
    const type = recorderType();
    if (!type || !HTMLCanvasElement.prototype.captureStream) throw Object.assign(new Error('unsupported'), { code: 'unsupported' });
    return await transcode(v, { dur, w, h, type }, onProgress);
  } finally {
    v.pause(); v.removeAttribute('src'); v.load?.(); v.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

async function transcode(v, { dur, w, h, type }, onProgress) {
  const k = Math.min(1, MAX_EDGE / Math.max(w, h));
  const cw = Math.max(2, Math.round((w * k) / 2) * 2), ch = Math.max(2, Math.round((h * k) / 2) * 2);
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d');
  const tracks = [...c.captureStream(30).getVideoTracks()];
  let src = null;
  if (actx) {
    try {
      src = actx.createMediaElementSource(v);
      const dest = actx.createMediaStreamDestination();
      src.connect(dest); // nur in die Aufnahme, nicht in den Lautsprecher
      tracks.push(...dest.stream.getAudioTracks());
      v.muted = false;
    } catch { src = null; }
  }
  const rec = new MediaRecorder(new MediaStream(tracks), { mimeType: type, videoBitsPerSecond: 700_000, audioBitsPerSecond: 64_000 });
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });

  v.currentTime = 0;
  try { await v.play(); } catch { v.muted = true; await v.play(); } // ohne Ton, falls das Gerät es nicht erlaubt
  g.drawImage(v, 0, 0, cw, ch);
  rec.start(1000);
  let live = true;
  const frame = () => {
    if (!live) return;
    g.drawImage(v, 0, 0, cw, ch);
    if (Number.isFinite(dur) && dur > 0) onProgress(Math.min(1, v.currentTime / dur));
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(frame); else requestAnimationFrame(frame);
  };
  frame();
  const limit = (Number.isFinite(dur) ? dur : VIDEO_MAX_SEC) * 1000 * 2 + 15000;
  await new Promise((resolve) => {
    const t = setTimeout(resolve, limit);
    v.addEventListener('ended', () => { clearTimeout(t); resolve(); }, { once: true });
    v.addEventListener('timeupdate', () => { if (v.currentTime >= VIDEO_MAX_SEC) { clearTimeout(t); resolve(); } });
  });
  live = false;
  v.pause();
  rec.stop();
  await stopped;
  tracks.forEach((t) => t.stop());
  try { src?.disconnect(); } catch { /* egal */ }
  onProgress(1);
  const blob = new Blob(parts, { type: type.split(';')[0] });
  if (!blob.size) throw Object.assign(new Error('unreadable'), { code: 'unreadable' });
  if (blob.size > VIDEO_MAX_BYTES) throw Object.assign(new Error('too-big'), { code: 'too-big' });
  return { blob, dur: Math.min(Number.isFinite(dur) ? dur : VIDEO_MAX_SEC, VIDEO_MAX_SEC), w: cw, h: ch };
}

export function videoErrorText(e) {
  return {
    'too-long': `⚠️ Das Video ist zu lang – höchstens ${VIDEO_MAX_SEC} Sekunden.`,
    'too-big': '⚠️ Das Video ist auch verkleinert noch zu groß. Versuch ein kürzeres.',
    unsupported: '⚠️ Dein Gerät kann dieses Video nicht verkleinern. Versuch ein kürzeres Video.',
  }[e?.code] || '⚠️ Dieses Video kann nicht geöffnet werden.';
}
