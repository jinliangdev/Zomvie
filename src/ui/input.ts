import type { App } from './app';

const SLOP = 7; // CSS pixels a press may wander and still count as a tap

/**
 * Mouse: click acts, drag looks around (or paints walls), wheel zooms, right button cancels.
 * Touch: one finger looks around, or positions a building while one is picked; two fingers pan and zoom.
 */
export function bindInput(app: App, canvas: HTMLElement) {
  const { cam } = app.scene;
  const down = new Map<number, { x: number; y: number; x0: number; y0: number; moved: boolean }>();
  let painted = '';
  let pinched = false;
  let panning = false;

  const at = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const paints = () => { const m = app.view.mode; return m.t === 'place' && (m.kind === 'wall' || m.kind === 'spikes'); };
  const aims = () => app.view.mode.t !== 'look';
  const hover = (p: { x: number; y: number }) => { if (aims()) app.view.hover = cam.toWorld(p.x, p.y); };
  const paintTo = (from: { x: number; y: number }, to: { x: number; y: number }, first: boolean) => {
    const a = cam.toWorld(from.x, from.y);
    const b = cam.toWorld(to.x, to.y);
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 3));
    for (let i = first ? n : 1; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n;
      const y = a.y + ((b.y - a.y) * i) / n;
      const key = `${Math.floor(x)},${Math.floor(y)}`;
      if (key === painted) continue;
      painted = key;
      app.tapWorld(x, y, !first);
    }
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true });
    const p = at(e);
    if (e.button === 2) { app.setMode({ t: 'look' }); return; }
    canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { ...p, x0: p.x, y0: p.y, moved: false });
    if (down.size > 1) { pinched = true; app.view.hover = null; return; }
    pinched = false;
    panning = e.button === 1;
    painted = '';
    hover(p);
    // A mouse paints from the first tile; a finger waits, in case a second one lands to pan.
    if (paints() && e.pointerType === 'mouse' && !panning) paintTo(p, p, true);
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = at(e);
    const d = down.get(e.pointerId);
    if (!d) { hover(p); return; }
    const before = { x: d.x, y: d.y };
    if (down.size === 2) {
      const other = [...down.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(before.x - other.x, before.y - other.y) || 1;
      const d1 = Math.hypot(p.x - other.x, p.y - other.y) || 1;
      cam.pan((p.x - before.x) / 2, (p.y - before.y) / 2);
      cam.zoomAt((p.x + other.x) / 2, (p.y + other.y) / 2, d1 / d0);
    }
    d.x = p.x;
    d.y = p.y;
    if (Math.hypot(p.x - d.x0, p.y - d.y0) > SLOP) d.moved = true;
    if (down.size > 1 || pinched) return;
    if (paints() && !panning) {
      if (d.moved) paintTo(before, p, false);
      hover(p);
    } else if (panning || !aims() || e.pointerType === 'mouse') {
      if (d.moved) cam.pan(p.x - before.x, p.y - before.y);
      hover(p);
    } else hover(p);
  });

  const up = (e: PointerEvent, act: boolean) => {
    const d = down.get(e.pointerId);
    if (!d) return;
    down.delete(e.pointerId);
    if (!act || pinched || panning) { if (!down.size) { pinched = panning = false; if (e.pointerType !== 'mouse') app.view.hover = null; } return; }
    const w = cam.toWorld(d.x, d.y);
    if (paints()) { if (!d.moved && e.pointerType !== 'mouse') app.tapWorld(w.x, w.y); }
    else if (!d.moved || (aims() && e.pointerType !== 'mouse')) app.tapWorld(w.x, w.y);
    if (e.pointerType !== 'mouse') app.view.hover = null;
  };
  canvas.addEventListener('pointerup', (e) => up(e, true));
  canvas.addEventListener('pointercancel', (e) => up(e, false));
  canvas.addEventListener('pointerleave', () => { if (!down.size) app.view.hover = null; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = at(e);
    cam.zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
  }, { passive: false });
  window.addEventListener('keydown', (e) => app.key(e));
}
