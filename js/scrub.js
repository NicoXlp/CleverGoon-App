// Spulen in Videos (GoonHub: Buddys und Entdecken): dünne Leiste unten im Beitrag, antippen oder ziehen.
// Beim Ziehen hält das Video an und zeigt die Zeit, danach läuft es weiter, wenn es vorher lief.
const fmt = (t) => { const s = Math.max(0, Math.floor(t || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Leiste in `host` (dem Beitrag) für das Video `v` anlegen, eine vorhandene wird ersetzt */
export function addScrub(host, v) {
  host.querySelector(':scope > .vscrub')?.remove();
  const el = document.createElement('div');
  el.className = 'vscrub';
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', 'Spulen');
  el.tabIndex = 0;
  el.innerHTML = '<span class="vscrub-time" hidden></span><div class="vscrub-track"><i class="vscrub-fill"></i><i class="vscrub-knob"></i></div>';
  host.appendChild(el);
  const track = el.querySelector('.vscrub-track'), fill = el.querySelector('.vscrub-fill'), knob = el.querySelector('.vscrub-knob'), time = el.querySelector('.vscrub-time');
  let drag = false, raf = 0, wasPlaying = false;
  const ok = () => v.duration && Number.isFinite(v.duration);
  const show = (f) => {
    const p = `${Math.max(0, Math.min(1, f)) * 100}%`;
    fill.style.width = p; knob.style.left = p;
    if (ok()) el.setAttribute('aria-valuetext', `${fmt(f * v.duration)} von ${fmt(v.duration)}`);
  };
  const tick = () => {
    raf = 0;
    if (!el.isConnected || !v.isConnected) return;
    if (!drag && ok()) show(v.currentTime / v.duration);
    if (!v.paused) raf = requestAnimationFrame(tick);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
  ['play', 'timeupdate', 'seeked', 'loadedmetadata'].forEach((e) => v.addEventListener(e, kick));
  const at = (e) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const seek = (f) => {
    if (!ok()) return;
    v.currentTime = Math.min(v.duration - 0.05, f * v.duration);
    show(f);
    time.textContent = `${fmt(f * v.duration)} / ${fmt(v.duration)}`;
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    drag = true; wasPlaying = !v.paused;
    el.classList.add('on'); time.hidden = false;
    v.pause();
    try { el.setPointerCapture(e.pointerId); } catch { /* egal */ }
    seek(at(e));
  });
  el.addEventListener('pointermove', (e) => { if (drag) { e.preventDefault(); seek(at(e)); } });
  const end = () => {
    if (!drag) return;
    drag = false; el.classList.remove('on'); time.hidden = true;
    if (wasPlaying) v.play().catch(() => {});
    kick();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  // Antippen der Leiste soll das Video nicht anhalten oder ein Herz geben
  ['click', 'dblclick'].forEach((t) => el.addEventListener(t, (e) => e.stopPropagation()));
  el.addEventListener('keydown', (e) => {
    if (!ok() || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    seek((v.currentTime + (e.key === 'ArrowRight' ? 2 : -2)) / v.duration);
  });
  kick();
  return el;
}
