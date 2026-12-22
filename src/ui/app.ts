import { BUILDINGS, BUILD_ORDER, DAY, OFFLINE, type BuildingKind, type PerkId } from '../config';
import { drain } from '../sim/events';
import {
  buildGhosts, expand, expandRefusal, fix, fixAll, fixAllCost, fixRefusal, move, moveRefusal, place, placeRefusal, saveBlueprint, sell, upgrade,
} from '../sim/build';
import { callStrike } from '../sim/combat';
import { buildingRate } from '../sim/economy';
import { buildingAt, land, lookup } from '../sim/grid';
import { ACHIEVEMENTS, applyOffline, buyPerk, carrySlots, evacuate } from '../sim/prestige';
import { assign, assignBest, autoAssign } from '../sim/survivors';
import { beginRun, startNight } from '../sim/waves';
import { newMeta, newSettings, owned, type GameState } from '../state';
import { awaySeconds, exportText, importText, load, store, wipe } from '../save';
import { Scene, type Mode, type View } from '../render/scene';
import { Sound } from './audio';
import { esc } from './html';
import { remark } from './lines';
import { bindInput } from './input';
import * as P from './panels';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Panel = P.Tab | 'building' | null;
type Card = 'report' | 'offline' | 'evacuate' | 'shop' | 'export' | 'import' | 'reset' | null;

const STEPS: { text: string; pick?: BuildingKind; done: (s: GameState) => boolean }[] = [
  { text: 'Tap Scrapyard below, then a free tile. Two people will start work at once.', pick: 'scrapyard', done: (s) => owned(s, 'scrapyard') > 0 },
  { text: 'People eat. Place a Farm before the food runs down.', pick: 'farm', done: (s) => owned(s, 'farm') > 0 },
  { text: 'The red arrow shows where tonight’s horde comes from. Save 75 scrap for a Gun turret on that side.', pick: 'gun', done: (s) => owned(s, 'gun') > 0 },
  { text: 'Drag to paint Walls. Leave a gap: they would rather walk round past your turrets than chew through.', pick: 'wall', done: (s) => owned(s, 'wall') >= 3 || s.phase === 'night' },
  { text: 'At night you have one Airstrike. Press it, then tap where they bunch up.', done: (s) => s.best >= 1 || (s.phase === 'night' && s.strikes === 0) },
];

/** Owns the game state and everything on screen. */
export class App {
  s!: GameState;
  readonly scene: Scene;
  readonly sound = new Sound();
  readonly view: View = { mode: { t: 'look' }, hover: null, selected: null, bubble: null };
  paused = false;
  panel: Panel = null;
  private card: Card = null;
  private chosen: number[] = [];
  private offline: ReturnType<typeof applyOffline> | null = null;
  private html = new Map<string, string>(); // what each region last showed
  private talkT = 6;
  private bubbleT = 0;
  private incomeT = 0;
  private autoT = 0;
  private hintT = 0;
  private hintText = '';
  private pressing = false;
  private camBefore: { x: number; y: number; zoom: number } | null = null; // view to go back to when the sheet closes

  constructor() {
    this.scene = new Scene($<HTMLCanvasElement>('map'));
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.scene.fx.calm = calm.matches;
    calm.addEventListener('change', () => (this.scene.fx.calm = calm.matches));
    document.addEventListener('click', (e) => this.onClick(e));
    document.addEventListener('change', (e) => this.onChange(e));
    document.addEventListener('pointerdown', () => { this.pressing = true; this.sound.unlock(); }, true);
    for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => (this.pressing = false), true);
    $('modal').addEventListener('cancel', (e) => { e.preventDefault(); this.dismiss(); });
    bindInput(this, $('map'));
  }

  // ---- lifecycle ----------------------------------------------------------

  start() {
    const f = load();
    this.adopt(f ? f.state : beginRun((Math.random() * 2 ** 31) | 0));
    if (f) this.returned(awaySeconds(f.savedAt, Date.now()));
    if (this.wide) this.panel = 'camp';
    this.resize();
    this.frame();
    this.pickCard();
  }

  /** Swaps in another state: a new run, an import or a reset. */
  adopt(s: GameState) {
    this.s = s;
    this.sound.muted = s.settings.mute;
    this.view.mode = { t: 'look' };
    this.view.selected = null;
    this.view.bubble = null;
    if (this.panel === 'building') this.panel = this.wide ? 'camp' : null;
    this.scene.reset();
    this.html.clear();
  }

  get wide() { return matchMedia('(min-width: 900px)').matches; }

  frame() {
    const { min, max } = land(this.s);
    this.scene.cam.frame(min, max);
  }

  resize() { this.scene.resize(); }

  save() { store(this.s); }

  returned(seconds: number) {
    if (seconds < OFFLINE.minSeconds) return;
    const g = applyOffline(this.s, seconds);
    if (seconds >= OFFLINE.cardSeconds) this.offline = g;
    this.save();
    this.pickCard();
  }

  /** The world stands still behind a card or while paused. */
  get running() { return !this.paused && this.card === null; }

  // ---- every frame --------------------------------------------------------

  update(dt: number, simDt: number) {
    for (const e of drain(this.s)) {
      this.scene.fx.handle(e);
      this.sound.event(e);
      if (e.t === 'nightStart') { this.setMode({ t: 'look' }); if (!this.wide) this.closePanel(); }
      else if (e.t === 'nightEnd') { this.setMode({ t: 'look' }); this.save(); this.pickCard(); this.autoT = 0; }
      else if (e.t === 'injured') this.toast(`${e.name} was hurt when the turret fell`, true);
      else if (e.t === 'achievement') this.toast(`Achievement: ${ACHIEVEMENTS.find((a) => a.id === e.id)?.name}`);
      else if (e.t === 'levelUp' && e.level % 5 === 0) this.toast(`${e.name} reached ${e.skill} level ${e.level}`);
      else if (e.t === 'bossMove') { /* the label over its head is enough */ }
    }
    this.income(simDt);
    this.talk(dt);
    this.teach();
    const s = this.s;
    if (s.settings.autoNight && s.phase === 'day' && this.running) {
      this.autoT += simDt;
      if (this.autoT > 8) { this.autoT = 0; fixAll(s); if (!fixAllCost(s)) startNight(s); }
    }
    if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) this.hintText = ''; }
  }

  private income(simDt: number) {
    this.incomeT += simDt;
    if (this.incomeT < 4) return;
    this.incomeT = 0;
    for (const b of this.s.buildings) {
      if (!BUILDINGS[b.kind].output || b.rubble) continue;
      const n = buildingRate(this.s, b) * 4;
      const res = b.kind === 'farm' ? 'food' : b.kind === 'workshop' ? 'parts' : 'scrap';
      if (n >= 0.3) this.scene.fx.label(b.x + 0.5, b.y - 0.1, `+${n < 10 ? n.toFixed(1) : Math.round(n)}`, { food: '#9be08a', parts: '#8fc7f0', scrap: '#ffc867' }[res]);
    }
  }

  private talk(dt: number) {
    if (!this.running) return;
    if (this.bubbleT > 0) { this.bubbleT -= dt; if (this.bubbleT <= 0) this.view.bubble = null; return; }
    this.talkT -= dt;
    if (this.talkT > 0) return;
    this.view.bubble = remark(this.s);
    this.bubbleT = 3.8;
    this.talkT = 9 + Math.random() * 8;
  }

  private teach() {
    const s = this.s;
    while (s.tutorial >= 0 && s.tutorial < STEPS.length && STEPS[s.tutorial].done(s)) s.tutorial++;
    if (s.tutorial >= STEPS.length) s.tutorial = -1;
  }

  /** Chooses the card that should be on screen, if any. */
  private pickCard() {
    if (this.card === 'evacuate' || this.card === 'import' || this.card === 'export' || this.card === 'reset') return;
    if (this.offline) return this.open('offline');
    if (this.s.time === 0 && this.s.meta.runs > 0) return this.open('shop');
    if (this.s.report && !this.s.settings.autoNight) return this.open('report');
    if (this.s.report) {
      const r = this.s.report;
      this.toast(r.won ? `Night ${r.night} held. +${r.scrap} scrap${r.arrivals.length ? `. ${r.arrivals.join(' and ')} joined` : ''}` : r.tip ?? `Night ${r.night} was lost`, !r.won);
      this.s.report = null;
    }
    this.open(null);
  }

  private open(card: Card) {
    this.card = card;
    const m = $<HTMLDialogElement>('modal');
    this.html.delete('modal');
    if (!card) { if (m.open) m.close(); return; }
    this.drawCard();
    if (!m.open) m.showModal();
    m.scrollTop = 0;
  }

  private dismiss() {
    if (this.card === 'shop') return this.beginRun();
    if (this.card === 'report') this.s.report = null;
    if (this.card === 'offline') this.offline = null;
    this.card = null;
    this.save();
    this.pickCard();
  }

  // ---- drawing the interface ----------------------------------------------

  private set(id: string, html: string) {
    if (this.html.get(id) === html) return;
    const el = $(id);
    const held = document.activeElement as HTMLElement | null;
    const inside = !!held && el.contains(held);
    // Never pull a button out from under a finger or close an open drop-down.
    if (this.pressing || (inside && held!.tagName === 'SELECT')) return;
    const key = inside ? [held!.dataset.act, held!.dataset.arg] : null;
    el.innerHTML = html;
    this.html.set(id, html);
    if (key?.[0]) el.querySelector<HTMLElement>(`[data-act="${key[0]}"][data-arg="${key[1] ?? ''}"]`)?.focus({ preventScroll: true });
  }

  drawInterface() {
    const { s } = this;
    this.set('res', P.resources(s));
    this.set('when', P.when(s));
    this.set('controls', P.controls(s, this.paused));
    this.set('bar', P.bar(s, this.view.mode.t === 'place' ? this.view.mode.kind : null));
    const idle = s.survivors.filter((p) => p.job === null && p.injured <= 0).length;
    this.set('nav', P.TABS.map((t) => `<button data-act="tab" data-arg="${t.id}" aria-pressed="${this.panel === t.id}">${t.icon}<span>${t.name}</span>${t.id === 'people' && idle ? `<i class="badge">${idle}</i>` : ''}</button>`).join(''));
    if (this.panel === 'building' && (this.view.selected === null || !lookup(s).byId.has(this.view.selected))) this.closePanel();
    const p = this.panel;
    const body = p === 'camp' ? P.campPanel(s) : p === 'people' ? P.peoplePanel(s) : p === 'legacy' ? P.legacyPanel(s)
      : p === 'menu' ? P.menuPanel(s) : p === 'building' ? P.buildingPanel(s, this.view.selected!) : '';
    $('panel').hidden = !p;
    if (body) this.set('panel-body', body);
    document.body.classList.toggle('night', s.phase === 'night');
    document.body.classList.toggle('busy', this.view.mode.t !== 'look');
    this.drawHint();
    const step = STEPS[s.tutorial];
    for (const el of document.querySelectorAll<HTMLElement>('#bar .card')) el.classList.toggle('nudge', !!step?.pick && el.dataset.arg === step.pick && this.view.mode.t === 'look');
    if (this.card) this.drawCard();
  }

  private drawHint() {
    const { s, view } = this;
    let html = '';
    const cancel = '<button class="btn small" data-act="cancel">Done</button>';
    const m = view.mode;
    if (this.hintText) html = `<span class="danger">${esc(this.hintText)}</span>${m.t === 'look' ? '' : cancel}`;
    else if (m.t === 'place' || m.t === 'move') {
      const b = m.t === 'move' ? lookup(s).byId.get(m.id) : undefined;
      const kind = m.t === 'place' ? m.kind : b?.kind ?? 'wall';
      const at = view.hover && { x: Math.floor(view.hover.x), y: Math.floor(view.hover.y) };
      const why = at ? (m.t === 'place' ? placeRefusal(s, kind, at.x, at.y) : b ? moveRefusal(s, b, at.x, at.y) : null) : null;
      const paint = kind === 'wall' || kind === 'spikes';
      const same = m.t === 'place' && !!at && buildingAt(s, at.x, at.y)?.kind === kind;
      const step = STEPS[s.tutorial];
      html = why && !same ? `<span class="danger">${why}</span>${cancel}`
        : step?.pick === kind && kind === 'wall' ? `<span>${step.text}</span>${cancel}`
        : `<span><b>${BUILDINGS[kind].name}</b> ${m.t === 'move' ? 'Tap its new place.' : paint ? 'Tap or drag to build.' : 'Tap a tile to build.'} <em>Dotted red: their route.</em></span>${cancel}`;
    } else if (m.t === 'strike') html = `<span>Tap where the airstrike should land.</span>${cancel}`;
    else if (s.tutorial >= 0 && STEPS[s.tutorial] && !(s.tutorial === 4 && s.phase === 'day')) {
      html = `<span>${STEPS[s.tutorial].text}</span><button class="btn small" data-act="skipTutorial">Skip</button>`;
    } else if (s.tutorial === 4) html = '<span>Ready? Press Start night, or use the rest of the day to earn more.</span><button class="btn small" data-act="skipTutorial">Skip</button>';
    $('hint').hidden = !html;
    if (html) this.set('hint', html);
  }

  private drawCard() {
    const { s } = this;
    const c = this.card;
    if (c === 'report' && s.report) this.set('modal', P.reportCard(s.report, s));
    else if (c === 'offline' && this.offline) this.set('modal', P.offlineCard(this.offline));
    else if (c === 'evacuate') this.set('modal', P.evacuateCard(s, this.chosen));
    else if (c === 'shop') this.set('modal', P.shopCard(s));
    else if (c === 'reset') this.set('modal', '<h2>Erase everything?</h2><p>This deletes your base, Legacy, perks and achievements from this device. It cannot be undone.</p><div class="pair"><button class="btn" data-act="dismiss" autofocus>Keep playing</button><button class="btn harm" data-act="confirmReset">Erase it all</button></div>');
    else if (c === 'import' && !this.html.has('modal')) this.set('modal', '<h2>Load save from text</h2><p>Paste a save. It replaces the game on this device.</p><textarea id="save-text" rows="6" aria-label="Save text" autocomplete="off" spellcheck="false"></textarea><p id="import-note" class="danger" role="alert"></p><div class="pair"><button class="btn" data-act="dismiss">Cancel</button><button class="btn primary" data-act="confirmImport">Load</button></div>');
    else if (c === 'export' && !this.html.has('modal')) {
      this.set('modal', `<h2>Your save</h2><p id="export-note">Copy this text and keep it somewhere safe.</p><textarea id="save-text" rows="6" readonly aria-label="Save text">${exportText(s, Date.now())}</textarea><div class="pair"><button class="btn" data-act="dismiss">Close</button><button class="btn primary" data-act="copy">Copy</button></div>`);
    }
  }

  toast(text: string, bad = false) {
    const el = document.createElement('div');
    el.className = `toast${bad ? ' bad' : ''}`;
    el.textContent = text;
    const box = $('toasts');
    box.append(el);
    while (box.children.length > 3) box.firstElementChild!.remove();
    setTimeout(() => el.remove(), 4200);
  }

  /** Explains why something did not happen. */
  refuse(why: string) {
    if (this.card) {
      // The hint line sits behind the card, so say it on the card itself.
      const m = $('modal');
      m.querySelector('.card-note')?.remove();
      const note = Object.assign(document.createElement('p'), { className: 'card-note', textContent: why });
      note.setAttribute('role', 'alert');
      m.append(note);
      setTimeout(() => note.remove(), 2600);
      return this.sound.refuse();
    }
    this.hintText = why;
    this.hintT = 2.2;
    this.sound.refuse();
  }

  // ---- actions ------------------------------------------------------------

  setMode(m: Mode) {
    this.view.mode = m;
    if (m.t !== 'look') { this.view.selected = null; if (!this.wide || this.panel === 'building') this.closePanel(); }
    if (m.t === 'look') this.view.hover = null;
  }

  closePanel() {
    if (this.camBefore) { Object.assign(this.scene.cam, this.camBefore); this.camBefore = null; }
    this.view.selected = null;
    this.panel = this.wide ? 'camp' : null;
  }

  select(id: number | null) {
    this.view.selected = id;
    if (id === null) { if (this.panel === 'building') this.closePanel(); return; }
    this.panel = 'building';
    this.sound.click();
    if (!this.wide) {
      // Keep the building in sight above the sheet.
      const b = lookup(this.s).byId.get(id)!;
      const { cam } = this.scene;
      this.camBefore ??= { x: cam.x, y: cam.y, zoom: cam.zoom };
      const p = cam.toScreen(b.x + 0.5, b.y + 0.5);
      if (p.y > cam.h * 0.4) { cam.y += (p.y - cam.h * 0.3) / cam.zoom; cam.clamp(); }
    }
  }

  /** A tap or click on the map. `quiet` drops the complaint while dragging walls. */
  tapWorld(x: number, y: number, quiet = false) {
    const { s, view } = this;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const m = view.mode;
    if (m.t === 'strike') { callStrike(s, x, y); this.setMode({ t: 'look' }); return; }
    if (m.t === 'move') {
      const b = lookup(s).byId.get(m.id);
      const why = b ? moveRefusal(s, b, tx, ty) : 'It is gone';
      if (why) return this.refuse(why);
      move(s, b!, tx, ty);
      return this.setMode({ t: 'look' });
    }
    if (m.t === 'place') {
      const why = placeRefusal(s, m.kind, tx, ty);
      if (why) { if (!quiet) this.refuse(why); return; }
      place(s, m.kind, tx, ty);
      if (m.kind !== 'wall' && m.kind !== 'spikes') this.setMode({ t: 'look' });
      return;
    }
    const g = s.ghosts.find((q) => q.x === tx && q.y === ty);
    if (g) { const why = placeRefusal(s, g.kind, tx, ty); if (why) this.refuse(why); else place(s, g.kind, tx, ty); return; }
    this.select(buildingAt(s, tx, ty)?.id ?? null);
  }

  private beginRun() {
    const { s } = this;
    const kept = s.survivors.slice(0, s.carried);
    this.adopt(beginRun(s.seed, s.meta, s.settings, kept));
    this.s.time = 0.001; // the run has begun; the perk card stays closed after a reload
    this.card = null;
    this.open(null);
    this.frame();
    this.save();
  }

  key(e: KeyboardEvent) {
    if (this.card || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === ' ') { e.preventDefault(); this.act('pause', ''); }
    else if (e.key === 'Escape') { if (this.view.mode.t !== 'look') this.setMode({ t: 'look' }); else this.closePanel(); }
    else if (/^[0-9]$/.test(e.key)) { const k = BUILD_ORDER[(Number(e.key) + 9) % 10]; if (k) this.act('pick', k); }
    else if (e.key === 'n') this.act(this.s.phase === 'day' ? 'startNight' : 'strike', '');
    else if (e.key === 'r') this.act('fixAll', '');
    else if (e.key === '+' || e.key === '=') this.act('zoom', '1.3');
    else if (e.key === '-') this.act('zoom', '0.77');
    else if (e.key.startsWith('Arrow')) {
      const d = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
      if (d) { this.scene.cam.pan(d[0], d[1]); e.preventDefault(); }
    }
  }

  private onClick(e: MouseEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!el || el.tagName === 'SELECT') return;
    if (el.dataset.why) return this.refuse(el.dataset.why);
    this.act(el.dataset.act!, el.dataset.arg ?? '');
    this.drawInterface();
  }

  private onChange(e: Event) {
    const el = e.target as HTMLSelectElement;
    if (el.dataset?.act !== 'job') return;
    if (!assign(this.s, Number(el.dataset.arg), el.value ? Number(el.value) : null)) this.refuse('That job is already filled');
    el.blur();
    this.html.delete('panel-body');
    this.sound.click();
  }

  private act(act: string, arg: string) {
    const { s } = this;
    const b = () => lookup(s).byId.get(Number(arg));
    this.sound.click();
    switch (act) {
      case 'tab': {
        const t = arg as P.Tab;
        if (this.panel === 'building') this.closePanel();
        this.view.selected = null;
        this.panel = this.panel === t && !this.wide ? null : t;
        this.html.delete('panel-body');
        $('panel').scrollTop = 0;
        if (this.panel && !this.wide) this.setMode({ t: 'look' });
        break;
      }
      case 'close': this.closePanel(); break;
      case 'zoom': this.scene.cam.zoomAt(this.scene.cam.w / 2, this.scene.cam.h / 2, Number(arg)); break;
      case 'frame': this.frame(); break;
      case 'pause': this.paused = !this.paused; break;
      case 'speed': s.settings.speed = Number(arg) as 1 | 2 | 3; this.paused = false; break;
      case 'fixAll': {
        if (!fixAllCost(s)) { this.refuse('Nothing to repair'); break; }
        const n = fixAll(s);
        if (!n) this.refuse('Not enough scrap to repair anything');
        else if (fixAllCost(s)) this.toast('Repaired what you could afford');
        break;
      }
      case 'startNight': startNight(s); break;
      case 'strike':
        if (s.phase !== 'night') break;
        if (!s.strikes) this.refuse('Already used tonight');
        else this.setMode(this.view.mode.t === 'strike' ? { t: 'look' } : { t: 'strike' });
        break;
      case 'pick': {
        const k = arg as BuildingKind;
        if (s.phase === 'night') { this.refuse('Building waits until dawn'); break; }
        if (s.night < BUILDINGS[k].unlock) { this.refuse(`${BUILDINGS[k].name} opens on night ${BUILDINGS[k].unlock}`); break; }
        const same = this.view.mode.t === 'place' && this.view.mode.kind === k;
        this.setMode(same ? { t: 'look' } : { t: 'place', kind: k });
        break;
      }
      case 'lockedCard': { const k = arg as BuildingKind; this.refuse(`${BUILDINGS[k].name} opens on night ${BUILDINGS[k].unlock}. ${BUILDINGS[k].text}`); break; }
      case 'cancel': this.setMode({ t: 'look' }); this.hintText = ''; break;
      case 'skipTutorial': s.tutorial = -1; break;
      case 'tutorial': s.tutorial = 0; if (!this.wide) this.panel = null; this.toast(owned(s, 'wall') >= 3 && owned(s, 'gun') ? 'You have already done these. Walls steer, turrets shoot, farms feed.' : 'First steps are back'); break;
      case 'upgrade': { const x = b(); if (x) upgrade(s, x); break; }
      case 'fix': { const x = b(); if (x) { const why = fixRefusal(s, x); if (why) this.refuse(why); else fix(s, x); } break; }
      case 'move': this.setMode({ t: 'move', id: Number(arg) }); break;
      case 'sell': { const x = b(); if (x && sell(s, x)) this.closePanel(); break; }
      case 'best': { const x = b(); if (x && !assignBest(s, x)) this.refuse('Nobody is free for this'); break; }
      case 'unassign': assign(s, Number(arg), null); break;
      case 'autoAssign': autoAssign(s); this.toast('Everyone has been given their best job'); break;
      case 'expand': { const why = expandRefusal(s); if (why) this.refuse(why); else { expand(s); this.frame(); } break; }
      case 'ghosts': {
        const n = buildGhosts(s);
        this.toast(n ? `Built ${n} from your blueprint` : 'Not enough scrap for the next one yet', !n);
        break;
      }
      case 'dropGhosts': s.ghosts = []; break;
      case 'saveBlueprint': saveBlueprint(s); this.toast('Layout saved'); break;
      case 'toggle':
        if (arg === 'mute') { s.settings.mute = !s.settings.mute; this.sound.muted = s.settings.mute; }
        if (arg === 'autoNight' && (s.best + 1 >= DAY.autoNightFrom || s.settings.autoNight)) { s.settings.autoNight = !s.settings.autoNight; this.autoT = 0; }
        if (arg === 'autopilot') s.settings.autopilot = !s.settings.autopilot;
        break;
      case 'perk': if (buyPerk(s, arg as PerkId)) this.toast('Perk bought'); this.save(); break;
      case 'evacuate': this.chosen = []; this.open('evacuate'); break;
      case 'choose': {
        const id = Number(arg);
        this.chosen = this.chosen.includes(id) ? this.chosen.filter((c) => c !== id) : [...this.chosen, id].slice(-carrySlots(s));
        break;
      }
      case 'confirmEvacuate': {
        const next = evacuate(s, this.chosen);
        this.card = null;
        this.adopt(next);
        this.frame();
        this.save();
        this.pickCard();
        break;
      }
      case 'beginRun': this.beginRun(); break;
      case 'dismiss': this.dismiss(); break;
      case 'export': this.open('export'); break;
      case 'import': this.open('import'); break;
      case 'reset': this.open('reset'); break;
      case 'copy': {
        const t = $<HTMLTextAreaElement>('save-text');
        const note = $('export-note');
        const done = () => { note.textContent = 'Copied.'; };
        t.select();
        if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(done, () => { note.textContent = 'Selected. Use your device’s copy command.'; });
        else note.textContent = 'Selected. Use your device’s copy command.';
        break;
      }
      case 'confirmImport': {
        const f = importText($<HTMLTextAreaElement>('save-text').value);
        if (!f) { $('import-note').textContent = 'That text is not a complete Last Block save. Copy all of it and try again.'; break; }
        this.card = null;
        this.adopt(f.state);
        this.frame();
        this.save();
        this.pickCard();
        this.toast('Save loaded');
        break;
      }
      case 'confirmReset':
        wipe();
        this.card = null;
        this.offline = null;
        this.adopt(beginRun((Math.random() * 2 ** 31) | 0, newMeta(), newSettings()));
        this.frame();
        this.save();
        this.open(null);
        break;
    }
  }
}
