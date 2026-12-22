import type { SimEvent } from '../sim/events';

type Shape = OscillatorType | 'noise';

/** Small synthesised sounds. Nothing plays until the first tap, as browsers require. */
export class Sound {
  muted = false;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<string, number>();

  unlock() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return; // no audio device: stay silent
      }
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.32;
      const squash = this.ctx.createDynamicsCompressor();
      this.out.connect(squash).connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate / 2, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private play(shape: Shape, from: number, to: number, len: number, vol: number, delay = 0) {
    const { ctx, out } = this;
    if (!ctx || !out || this.muted || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + len);
    if (shape === 'noise') {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(from, t);
      f.frequency.exponentialRampToValueAtTime(to, t + len);
      n.connect(f).connect(g).connect(out);
      n.start(t, Math.random() * 0.2, len);
    } else {
      const o = ctx.createOscillator();
      o.type = shape;
      o.frequency.setValueAtTime(from, t);
      o.frequency.exponentialRampToValueAtTime(to, t + len);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + len);
    }
  }

  /** At most one of each kind per gap, so forty turrets stay bearable. */
  private once(key: string, gap: number): boolean {
    const now = performance.now();
    if (now - (this.last.get(key) ?? -1e9) < gap) return false;
    this.last.set(key, now);
    return true;
  }

  click() { this.play('triangle', 520, 380, 0.05, 0.25); }
  refuse() { if (this.once('no', 150)) this.play('square', 150, 110, 0.12, 0.12); }

  event(e: SimEvent) {
    switch (e.t) {
      case 'shot':
        if (e.kind === 'flame') { if (this.once('flame', 160)) this.play('noise', 900, 300, 0.2, 0.12); }
        else if (e.kind === 'sniper') { if (this.once('sniper', 120)) { this.play('noise', 5000, 200, 0.25, 0.4); this.play('triangle', 300, 60, 0.2, 0.3); } }
        else if (this.once('gun', 70)) this.play('noise', 2600, 500, 0.06, 0.16);
        break;
      case 'arc': if (this.once('arc', 120)) this.play('sawtooth', 1400, 200, 0.12, 0.09); break;
      case 'spit': if (this.once('spit', 200)) this.play('sine', 300, 700, 0.12, 0.12); break;
      case 'kill': if (this.once('kill', 60)) this.play('triangle', 200, 70, 0.14, 0.22); break;
      case 'destroyed': if (this.once('boom', 90)) { this.play('noise', 1200, 80, 0.4, 0.5); this.play('triangle', 110, 40, 0.3, 0.4); } break;
      case 'blast': if (this.once('blast', 90)) { this.play('noise', 2400, 60, 0.7, 0.8); this.play('sine', 120, 30, 0.6, 0.8); } break;
      case 'strikeCalled': this.play('sine', 1500, 300, 0.65, 0.18); break;
      case 'bossMove': if (this.once('boss', 400)) this.play('sawtooth', 90, 55, 0.6, 0.3); break;
      case 'built': if (this.once('built', 50)) { this.play('triangle', 180, 120, 0.09, 0.4); this.play('noise', 1500, 400, 0.05, 0.18); } break;
      case 'upgraded': this.play('triangle', 440, 440, 0.09, 0.25); this.play('triangle', 660, 660, 0.14, 0.25, 0.08); break;
      case 'nightStart': [196, 185, 147].forEach((f, i) => this.play('sawtooth', f, f * 0.98, 0.45, 0.14, i * 0.28)); break;
      case 'nightEnd':
        (e.won ? [392, 494, 587, 784] : [294, 262, 220, 165]).forEach((f, i) => this.play('triangle', f, f, 0.3, 0.28, i * 0.13));
        break;
      case 'achievement': [659, 880].forEach((f, i) => this.play('triangle', f, f, 0.25, 0.2, i * 0.1)); break;
    }
  }
}
