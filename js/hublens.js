// GoonHub: Glas-Linse in den Umschaltern (Reiter, Kategorien, Posten-Auswahl).
// Wie die Navigationsleiste: die Linse gleitet zur gewählten Option und lässt sich mit dem Finger ziehen.
//
// Einfachauswahl (.hub-tabs, .hub-seg): eine Linse, die zur Option mit .on gleitet. Loslassen über einer
// Option tippt sie an.
// Mehrfachauswahl (.hub-filter): jede gewählte Option hat ihre eigene Linse. Zieht man eine davon auf eine
// andere Option, wird die Auswahl dorthin verschoben (Ereignis „hublensmove“ mit { from, to }).

const SINGLE = '.hub-tabs, .hub-seg';
const MULTI = '.hub-filter';
const ALL = `${SINGLE}, ${MULTI}`;
const $$ = (s, r) => [...r.querySelectorAll(s)];
const btnsOf = (box) => $$(':scope > button', box);
const haptic = (ms) => { try { navigator.vibrate?.(ms); } catch { /* egal */ } };

/** Linse der Einfachauswahl auf die gewählte Option setzen */
function sync(box, animate = true) {
  if (!box.isConnected || box.classList.contains('lens-drag')) return;
  let lens = box.querySelector(':scope > .hub-lens');
  if (!lens) {
    lens = document.createElement('span');
    lens.className = 'hub-lens';
    lens.setAttribute('aria-hidden', 'true');
    lens.innerHTML = '<span class="hub-lens-glass"></span>';
    box.prepend(lens);
    animate = false;
  }
  const on = btnsOf(box).find((b) => b.classList.contains('on'));
  box.classList.add('has-lens');
  if (!on || !on.offsetWidth) { lens.style.opacity = '0'; return; }
  if (!animate || lens.style.opacity === '0') lens.classList.add('no-anim');
  lens.style.opacity = '';
  lens.style.width = `${on.offsetWidth}px`;
  lens.style.height = `${on.offsetHeight}px`;
  lens.style.transform = `translate3d(${on.offsetLeft}px, ${on.offsetTop}px, 0)`;
  if (lens.classList.contains('no-anim')) { void lens.offsetWidth; lens.classList.remove('no-anim'); }
}

/** Alle Einfachauswahlen in root beobachten und ihre Linse nachführen */
export function watchLenses(root) {
  const pending = new Set();
  let raf = 0;
  const later = (box) => {
    pending.add(box);
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; pending.forEach((b) => sync(b)); pending.clear(); });
  };
  const scan = () => $$(SINGLE, root).forEach((b) => { if (!b.querySelector(':scope > .hub-lens')) sync(b, false); else later(b); });
  const mo = new MutationObserver((list) => {
    let rescan = false;
    list.forEach((m) => {
      if (m.target.closest?.('.hub-lens')) return;
      const box = m.target.closest?.(SINGLE);
      if (box) later(box);
      if (m.type === 'childList') rescan = true;
    });
    if (rescan) scan();
  });
  mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  const ro = new ResizeObserver(() => $$(SINGLE, root).forEach((b) => sync(b, false)));
  ro.observe(root);
  scan();
  enableDrag(root);
  return () => { mo.disconnect(); ro.disconnect(); };
}

/** Ziehen mit dem Finger */
function enableDrag(root) {
  let d = null;
  const hit = (box, x) => {
    const bs = btnsOf(box);
    let best = -1, dist = Infinity;
    bs.forEach((b, i) => {
      const r = b.getBoundingClientRect();
      const c = Math.abs(x - (r.left + r.width / 2));
      if (c < dist) { dist = c; best = i; }
    });
    return bs[best];
  };
  root.addEventListener('pointerdown', (e) => {
    const box = e.target.closest(ALL);
    if (!box || e.button > 0 || !root.contains(box)) return;
    const multi = box.matches(MULTI);
    const btn = e.target.closest('button');
    // Mehrfachauswahl: nur eine gewählte Option lässt sich ziehen
    if (multi && !(btn && btn.parentElement === box && btn.classList.contains('on'))) return;
    d = { box, multi, from: btn, id: e.pointerId, x0: e.clientX, y0: e.clientY, dragging: false };
    box.classList.add('lens-pressed');
  });
  root.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x0;
    if (!d.dragging) {
      if (Math.abs(dx) < 8) {
        if (Math.abs(e.clientY - d.y0) > 12) { d.box.classList.remove('lens-pressed'); d = null; }
        return;
      }
      start(e);
    }
    const br = d.box.getBoundingClientRect();
    const min = d.minX, max = br.width - d.w - d.minX;
    const x = Math.max(min, Math.min(max, e.clientX - br.left - d.grab));
    d.lens.style.transform = `translate3d(${x}px, ${d.y}px, 0)`;
    const h = hit(d.box, br.left + x + d.w / 2);
    if (h !== d.hover) {
      d.hover?.classList.remove('lens-hover');
      d.hover = h; h?.classList.add('lens-hover');
      haptic(3);
    }
  });
  function start(e) {
    const { box } = d;
    d.dragging = true;
    box.classList.add('lens-drag');
    try { box.setPointerCapture(e.pointerId); } catch { /* egal */ }
    const br = box.getBoundingClientRect();
    if (d.multi) {
      // eigene schwebende Linse für die angefasste Option
      const r = d.from.getBoundingClientRect();
      const lens = document.createElement('span');
      lens.className = 'hub-lens float';
      lens.innerHTML = '<span class="hub-lens-glass"></span>';
      lens.style.width = `${r.width}px`; lens.style.height = `${r.height}px`;
      box.prepend(lens);
      d.from.classList.add('lens-lifted');
      d.lens = lens; d.w = r.width; d.y = r.top - br.top;
      d.grab = d.x0 - r.left;
    } else {
      const lens = box.querySelector(':scope > .hub-lens');
      if (!lens) { d.box.classList.remove('lens-drag', 'lens-pressed'); d = null; return; }
      const on = btnsOf(box).find((b) => b.classList.contains('on'));
      const lr = lens.getBoundingClientRect();
      d.lens = lens; d.w = lr.width || on?.offsetWidth || 80; d.y = (on?.offsetTop) ?? 0;
      lens.style.opacity = '';
      // Linse dort anfassen, wo der Finger ist; liegt er daneben, springt sie unter den Finger
      const inLens = lr.width && d.x0 >= lr.left && d.x0 <= lr.right;
      d.grab = inLens ? d.x0 - lr.left : d.w / 2;
    }
    d.minX = btnsOf(box)[0]?.offsetLeft ?? 0;
    d.x0 = e.clientX;
    haptic(5);
  }
  const end = (e, cancel) => {
    if (!d || e.pointerId !== d.id) return;
    const { box, dragging, multi, from, hover, lens } = d;
    d = null;
    box.classList.remove('lens-pressed');
    if (!dragging) return; // normales Tippen → der Klick übernimmt
    box.classList.remove('lens-drag');
    hover?.classList.remove('lens-hover');
    // Geister-Klick nach dem Ziehen verhindern
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    box.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => box.removeEventListener('click', swallow, { capture: true }), 400);
    if (multi) {
      from.classList.remove('lens-lifted');
      lens.remove();
      if (!cancel && hover && hover !== from && !hover.classList.contains('on')) {
        box.dispatchEvent(new CustomEvent('hublensmove', { bubbles: true, detail: { from, to: hover } }));
      }
      return;
    }
    if (!cancel && hover && !hover.classList.contains('on')) {
      box.removeEventListener('click', swallow, { capture: true });
      hover.click();
    }
    sync(box);
  };
  root.addEventListener('pointerup', (e) => end(e, false));
  root.addEventListener('pointercancel', (e) => end(e, true));
}
