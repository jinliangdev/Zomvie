import { SAVE, TICK } from './config';
import { awaySeconds } from './save';
import { tick } from './sim/tick';
import { App } from './ui/app';
import './ui/style.css';

const app = new App();
app.start();

let last = performance.now();
let acc = 0;
let uiT = 0;
let saveT = 0;
let hiddenAt = 0;

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  let ran = 0;
  if (app.running) {
    acc += dt * app.s.settings.speed;
    // A card can open halfway through a frame, so check again before every step.
    while (acc >= TICK && app.running) {
      const night = app.s.phase === 'night';
      tick(app.s, TICK);
      acc -= TICK;
      ran += TICK;
      if (night && app.s.phase === 'day') { acc = 0; break; } // let dawn be shown before time moves on
    }
  }
  app.update(dt, app.running || ran ? dt * app.s.settings.speed : 0);
  app.scene.draw(app.s, app.view, dt, app.running ? dt * app.s.settings.speed : 0);
  uiT += dt;
  if (uiT > 0.15) { uiT = 0; app.drawInterface(); }
  saveT += dt;
  if (saveT > SAVE.every) { saveT = 0; app.save(); }
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    app.save();
  } else if (hiddenAt) {
    app.returned(awaySeconds(hiddenAt, Date.now()));
    hiddenAt = 0;
    last = performance.now();
  }
});
window.addEventListener('pagehide', () => app.save());
new ResizeObserver(() => app.resize()).observe(document.getElementById('stage')!);

if (import.meta.env.DEV) Object.assign(window, { app });
