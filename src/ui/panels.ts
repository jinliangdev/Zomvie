import {
  BOSSES, BUILDINGS, BUILD_ORDER, COSTS, DAY, HOUSING, OFFLINE, PERKS, PERK_FX, PRESTIGE, SPIKE_DPS, STORAGE, TRAITS, ZOMBIES,
  type BuildingKind, type PerkId, type Skill, type ZombieKind,
} from '../config';
import {
  buildCost, canAfford, caps, housing, isTurret, isUnlocked, levelMult, maxHp, perk, perkCost, strikeDamage, upgradeCost,
  type Building, type GameState, type Report, type Survivor,
} from '../state';
import {
  expandCost, expandRefusal, fixAllCost, fixCost, fixRefusal, fixable, moveRefusal, refund, sellRefusal, upgradeRefusal,
} from '../sim/build';
import { shotDamage } from '../sim/combat';
import { buildingRate, crew, jobOf, rates, xpNeeded } from '../sim/economy';
import { lookup } from '../sim/grid';
import { ACHIEVEMENTS, canEvacuate, carrySlots, payout, type OfflineGain } from '../sim/prestige';
import { fitness, freeSlots, guardMult } from '../sim/survivors';
import { nightReward } from '../sim/waves';
import { ICON, buildingImg, clock, cost, esc, num, plural, portrait, rate, resIcon, span, zombieImg } from './html';

export type Tab = 'camp' | 'people' | 'legacy' | 'menu';
export const TABS: { id: Tab; name: string; icon: string }[] = [
  { id: 'camp', name: 'Camp', icon: ICON.camp },
  { id: 'people', name: 'People', icon: ICON.people },
  { id: 'legacy', name: 'Legacy', icon: ICON.star },
  { id: 'menu', name: 'Menu', icon: ICON.menu },
];
const SIDE = { n: 'north', e: 'east', s: 'south', w: 'west' };
const SKILL: Record<Skill, string> = { labour: 'Labour', combat: 'Combat', tech: 'Tech' };
const btn = (act: string, arg: string | number, body: string, o: { cls?: string; off?: string | null; label?: string } = {}) =>
  `<button class="btn ${o.cls ?? ''}" data-act="${act}" data-arg="${arg}"${o.off ? ` aria-disabled="true" data-why="${esc(o.off)}"` : ''}${o.label ? ` aria-label="${esc(o.label)}"` : ''}>${body}</button>`;
export const head = (title: string, extra = '') =>
  `<header class="p-head"><h2>${title}</h2>${extra}<button class="icon-btn close" data-act="close" aria-label="Close panel">${ICON.close}</button></header>`;
const and = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

// ---- HUD ------------------------------------------------------------------

export function resources(s: GameState): string {
  const r = rates(s);
  const cap = caps(s);
  return (['scrap', 'food', 'parts'] as const).map((k) => {
    const full = s.res[k] >= cap[k] - 0.5;
    const net = r[k];
    const warn = k === 'food' && (s.res.food <= 0 || net < 0);
    return `<div class="res ${warn ? 'warn' : ''} ${full ? 'full' : ''}" title="${k}">${resIcon(k)}<b>${num(s.res[k])}</b><i>${
      full ? 'full' : k === 'food' && s.res.food <= 0 ? 'work at half speed' : rate(net)}</i></div>`;
  }).join('');
}

export function when(s: GameState): string {
  const total = Object.values(s.horde.counts).reduce((a, b) => a + b, 0);
  if (s.phase === 'day') {
    const t = 1 - s.clock / DAY.length;
    const chips = (Object.entries(s.horde.counts) as [ZombieKind, number][]).filter(([, n]) => n)
      .map(([k, n]) => `<span class="chip">${zombieImg(k, s.horde.boss)}${n}</span>`).join('');
    return `<span class="when-row"><b>Day ${s.night}</b><span class="sky" style="--t:${t.toFixed(3)}"><i></i></span><b class="count">${clock(Math.ceil(s.clock))}</b></span>
      <span class="when-row horde"><em>Tonight</em>${chips}</span>`;
  }
  const left = s.zombies.length + s.spawns.length;
  const hq = s.buildings[0];
  const share = Math.max(0, hq.hp / maxHp(s, hq));
  return `<span class="when-row"><b>Night ${s.night}</b><span class="meter danger"><i style="width:${(100 * left) / Math.max(total, left)}%"></i></span><b class="count">${left} left</b></span>
    <span class="when-row horde"><em>HQ</em><span class="meter ${share < 0.35 ? 'danger' : ''}"><i style="width:${share * 100}%"></i></span><b class="count">${num(Math.ceil(share * 100))}%</b></span>`;
}

// ---- dock -----------------------------------------------------------------

export function controls(s: GameState, paused: boolean): string {
  const speeds = ([1, 2, 3] as const).map((v) =>
    `<button data-act="speed" data-arg="${v}" aria-pressed="${s.settings.speed === v}" aria-label="Speed ${v}x">${v}×</button>`).join('');
  const broken = fixable(s);
  const total = fixAllCost(s);
  const fix = broken.length
    ? btn('fixAll', '', `${ICON.fix}<span>${broken.some((b) => b.rubble) ? 'Rebuild' : 'Repair'}</span>${cost({ scrap: total, parts: 0 }, s.res)}`, { cls: 'fix', off: s.res.scrap < 1 ? 'No scrap to repair with' : null })
    : '';
  const main = s.phase === 'day'
    ? btn('startNight', '', 'Start night', { cls: 'primary' })
    : btn('strike', '', `${ICON.strike}<span>Airstrike${s.strikes > 1 ? ` ×${s.strikes}` : ''}</span>`, { cls: 'primary strike', off: s.strikes ? null : 'Already used tonight' });
  return `<div class="speeds"><button data-act="pause" aria-pressed="${paused}" aria-label="${paused ? 'Resume' : 'Pause'}">${paused ? ICON.play : ICON.pause}</button>${speeds}</div>${fix}${main}`;
}

export function bar(s: GameState, active: BuildingKind | null): string {
  if (s.phase === 'night') return '<p class="bar-note">Building waits until dawn. You can repair, and call one airstrike.</p>';
  let locked = 0;
  return BUILD_ORDER.map((k, i) => {
    const d = BUILDINGS[k];
    if (!isUnlocked(s, k)) {
      if (locked++ > 1) return '';
      return `<button class="card locked" data-act="lockedCard" data-arg="${k}" aria-disabled="true">${buildingImg(k)}<span>${d.name}</span><small>Night ${d.unlock}</small></button>`;
    }
    const c = buildCost(s, k);
    const key = i < 10 ? `<kbd>${(i + 1) % 10}</kbd>` : '';
    return `<button class="card${canAfford(s, c) ? '' : ' poor'}" data-act="pick" data-arg="${k}" aria-pressed="${active === k}">${key}${buildingImg(k)}<span>${d.name}</span><small>${cost(c, s.res)}</small></button>`;
  }).join('');
}

// ---- panels ---------------------------------------------------------------

export function campPanel(s: GameState): string {
  const h = s.horde;
  const kinds = (Object.entries(h.counts) as [ZombieKind, number][]).filter(([, n]) => n);
  const rows = kinds.map(([k, n]) => {
    const z = ZOMBIES[k];
    const boss = k === 'boss' ? BOSSES[h.boss] : null;
    return `<li>${zombieImg(k, h.boss)}<div><b>${boss ? boss.name : `${n} ${z.name.toLowerCase()}${n > 1 ? 's' : ''}`}</b><span>${boss ? `Boss. It ${boss.text}.` : z.text}</span></div><em>${num(Math.ceil(z.hp * h.hpMult))} HP</em></li>`;
  }).join('');
  const land = expandCost(s);
  const beds = housing(s);
  const cap = caps(s);
  const auto = s.best + 1 >= DAY.autoNightFrom || s.settings.autoNight;
  return `${head(s.phase === 'day' ? `Night ${s.night} is coming` : `Night ${s.night}`)}
    <p>From the <b class="danger">${and(h.sides.map((d) => SIDE[d]))}</b>. Holding pays ${num(nightReward(s.night))} scrap.</p>
    <ul class="horde-list">${rows}</ul>
    ${s.losses ? `<p class="note">You have lost this night ${plural(s.losses, 'time')}. The horde has been thinned a little.</p>` : ''}
    ${s.ghosts.length ? `<section><h3>Blueprint</h3><p>${plural(s.ghosts.length, 'building')} from your saved layout still to place.</p>${btn('ghosts', '', 'Build what I can afford', { cls: 'wide', off: s.phase === 'night' ? 'Building waits until dawn' : null })}${btn('dropGhosts', '', 'Clear the plan', { cls: 'wide quiet' })}</section>` : ''}
    <section><h3>Land</h3>${land === null ? '<p>You hold the whole block.</p>' : `<p>Push the fence out by one tile on every side.</p>${btn('expand', '', `Expand ${cost({ scrap: land, parts: 0 }, s.res)}`, { cls: 'wide', off: land > cap.scrap && s.res.scrap < land ? `Storage holds only ${num(cap.scrap)} scrap. Build a Storehouse or upgrade the HQ` : expandRefusal(s) })}`}</section>
    <section><h3>Camp</h3><dl class="facts"><dt>People</dt><dd>${s.survivors.length} in ${plural(beds, 'bed')}</dd><dt>Storage</dt><dd>${num(cap.scrap)} scrap, ${num(cap.food)} food, ${num(cap.parts)} parts</dd><dt>Airstrike</dt><dd>${num(strikeDamage(s))} damage</dd></dl>
    ${auto ? toggle('autoNight', s.settings.autoNight, 'Start nights by themselves', 'Begins the next night as soon as repairs are done') : `<p class="note">Automatic nights open at night ${DAY.autoNightFrom}.</p>`}</section>`;
}

const toggle = (id: string, on: boolean, name: string, text = '') =>
  `<button class="toggle" role="switch" aria-checked="${on}" data-act="toggle" data-arg="${id}"><span><b>${name}</b>${text ? `<small>${text}</small>` : ''}</span><i></i></button>`;

const skills = (p: Survivor, mark?: Skill) => `<span class="skills">${(['labour', 'combat', 'tech'] as Skill[]).map((k) =>
  `<span class="${k === mark ? 'on' : ''}" title="${SKILL[k]} level ${p.skills[k]}"><small>${SKILL[k]}</small><b>${p.skills[k]}</b><i style="--w:${Math.min(100, (100 * p.xp[k]) / xpNeeded(p.skills[k])).toFixed(0)}%"></i></span>`).join('')}</span>`;

const JOB: Partial<Record<BuildingKind, string>> = { scrapyard: 'Scrapyard', farm: 'Farm', workshop: 'Workshop', clinic: 'Clinic', radio: 'Radio mast', gun: 'Guard, gun turret', flame: 'Guard, flame tower', sniper: 'Guard, sniper tower', tesla: 'Guard, tesla coil' };

export function peoplePanel(s: GameState): string {
  const beds = housing(s);
  const idle = s.survivors.filter((p) => !jobOf(s, p) && p.injured <= 0).length;
  const order = [...s.survivors].sort((a, b) => Number(!!jobOf(s, a)) - Number(!!jobOf(s, b)) || a.id - b.id);
  // One entry per kind of work, pointing at the best building with room.
  const open = new Map<BuildingKind, Building>();
  for (const b of [...s.buildings].sort((a, c) => c.level - a.level)) if (BUILDINGS[b.kind].slots && freeSlots(s, b) > 0 && !open.has(b.kind)) open.set(b.kind, b);
  const rows = order.map((p) => {
    const job = jobOf(s, p);
    const opts = [`<option value="">${p.injured ? 'Resting' : 'No job (scavenges)'}</option>`];
    if (job) opts.push(`<option value="${job.id}" selected>${JOB[job.kind]}</option>`);
    for (const [k, b] of open) if (k !== job?.kind) opts.push(`<option value="${b.id}">${JOB[k]} (${Math.round((fitness(p, k) - 1) * 100) >= 0 ? '+' : ''}${Math.round((fitness(p, k) - 1) * 100)}%)</option>`);
    const t = TRAITS[p.trait];
    return `<li class="${p.injured ? 'hurt' : job ? '' : 'idle'}">${portrait(p.look, p.injured > 0)}<div class="who"><b>${esc(p.name)}</b><span><em>${t.name}</em> ${t.text}</span></div>
      ${skills(p, job ? BUILDINGS[job.kind].skill : undefined)}
      ${p.injured ? `<span class="note">Back in ${plural(p.injured, 'day')}</span>` : `<select data-act="job" data-arg="${p.id}" aria-label="Job for ${esc(p.name)}">${opts.join('')}</select>`}</li>`;
  }).join('');
  return `${head('People')}<p>${plural(s.survivors.length, 'person', 'people')}, ${plural(beds, 'bed')}${idle ? `, <b>${idle} without a job</b>` : ''}.${s.owed ? ' Someone is waiting for a bed. Build a Bunkhouse.' : s.survivors.length >= beds ? ' No room for newcomers until you build a Bunkhouse.' : ''}</p>
    ${btn('autoAssign', '', 'Auto-assign everyone', { cls: 'wide' })}<ul class="people">${rows}</ul>`;
}

export function legacyPanel(s: GameState): string {
  const pay = payout(s.best);
  const next = [...Array(60).keys()].map((i) => s.best + i + 1).find((n) => payout(n) > pay)!;
  const ready = s.best >= PRESTIGE.unlockNight;
  const done = ACHIEVEMENTS.filter((a) => s.meta.achievements.includes(a.id)).length;
  return `${head('Legacy', `<span class="cost big">${ICON.legacy}${num(s.meta.legacy)}</span>`)}
    <section><h3>Evacuate</h3>${ready
    ? `<p>Leave now with <b>${pay} Legacy</b>. Clear night ${next} for ${payout(next)}. You keep your perks and one survivor, and start again on a new block.</p>${btn('evacuate', '', `Evacuate for ${pay} Legacy`, { cls: 'wide primary', off: canEvacuate(s) ? null : 'Wait for dawn' })}`
    : `<p>After you clear night ${PRESTIGE.unlockNight} you can abandon this base for Legacy, which buys permanent perks. Night ${PRESTIGE.unlockNight} is worth ${payout(PRESTIGE.unlockNight)}.</p><div class="meter"><i style="width:${(100 * s.best) / PRESTIGE.unlockNight}%"></i></div>`}
    ${s.meta.earned ? `<p class="note">${num(s.meta.earned)} Legacy earned so far: +${Math.round(s.meta.earned * PRESTIGE.perLegacy * 100)}% production, spent or not.</p>` : ''}</section>
    ${perk(s, 'blueprint') ? `<section><h3>Blueprint</h3><p>${s.meta.blueprint.length ? `Saved layout: ${plural(s.meta.blueprint.length, 'building')}.` : 'No layout saved yet.'}</p>${btn('saveBlueprint', '', 'Save this layout', { cls: 'wide' })}</section>` : ''}
    <section><h3>Perks</h3>${perks(s)}</section>
    <section><h3>Achievements, ${done} of ${ACHIEVEMENTS.length}</h3><p class="note">Each one adds 1% to production for good.</p><ul class="ach">${ACHIEVEMENTS.map((a) => `<li class="${s.meta.achievements.includes(a.id) ? 'done' : ''}">${ICON.star}<b>${a.name}</b><span>${a.text}</span></li>`).join('')}</ul></section>`;
}

const LATER: PerkId[] = ['headStart', 'veterans', 'skipAhead'];
export function perks(s: GameState, shop = false): string {
  return `<ul class="perks">${(Object.keys(PERKS) as PerkId[]).map((id) => {
    const d = PERKS[id];
    const have = perk(s, id);
    const c = perkCost(s, id);
    return `<li class="${have ? 'have' : ''}"><div><b>${d.name}</b>${d.costs.length > 1 ? `<span class="pips">${d.costs.map((_, i) => `<i class="${i < have ? 'on' : ''}"></i>`).join('')}</span>` : ''}<span>${d.text}${!shop && LATER.includes(id) ? ' Counts from your next run.' : ''}</span></div>${
      c === null ? '<em>Owned</em>' : btn('perk', id, `${ICON.legacy}${c}`, { off: s.meta.legacy < c ? `Needs ${c - s.meta.legacy} more Legacy` : null, label: `Buy ${d.name} for ${c} Legacy` })}</li>`;
  }).join('')}</ul>`;
}

export function menuPanel(s: GameState): string {
  return `${head('Menu')}<div class="stack">
    ${toggle('mute', !s.settings.mute, 'Sound')}
    ${perk(s, 'autopilot') ? toggle('autopilot', s.settings.autopilot, 'Autopilot', 'Upgrades your cheapest building when there is scrap') : ''}
    ${btn('tutorial', '', 'Show the first steps again', { cls: 'wide' })}
    ${btn('export', '', 'Copy save as text', { cls: 'wide' })}${btn('import', '', 'Load save from text', { cls: 'wide' })}
    ${btn('reset', '', 'Erase everything', { cls: 'wide quiet' })}</div>
    <section class="keys"><h3>Keys</h3><dl class="facts"><dt>1 to 0</dt><dd>Pick a building</dd><dt>Space</dt><dd>Pause</dd><dt>N</dt><dd>Start night, or aim the airstrike</dd><dt>R</dt><dd>Repair</dd><dt>Esc</dt><dd>Cancel</dd><dt>Scroll, drag</dt><dd>Zoom and look around</dd></dl></section>
    <section><h3>This run</h3><dl class="facts"><dt>Time</dt><dd>${span(s.time)}</dd><dt>Best night ever</dt><dd>${s.meta.bestEver}</dd><dt>Zombies stopped</dt><dd>${num(s.meta.kills)}</dd><dt>Evacuations</dt><dd>${s.meta.runs}</dd></dl>
    <p class="note">Hordes only come while the game is open. While you are away, people keep working at half pace for up to ${OFFLINE.hours + PERK_FX.longHaulHours * perk(s, 'longHaul')} hours.</p></section>`;
}

/** Numbers that matter for one building: now, and after the next upgrade. */
function stats(s: GameState, b: Building): [string, string, string?][] {
  const d = BUILDINGS[b.kind];
  const up = b.level < COSTS.maxLevel && !b.rubble;
  const next = { ...b, level: b.level + 1 };
  const k = COSTS.statPerLevel;
  const out: [string, string, string?][] = [];
  if (d.turret) {
    const dps = shotDamage(s, b) / d.turret.every;
    const f = (n: number) => (n < 100 ? n.toFixed(1) : num(n));
    out.push([d.turret.cone ? 'Damage/s to each' : d.turret.chain ? `Damage/s, ${d.turret.chain} targets` : 'Damage/s', f(dps), f(dps * k)]);
    out.push(['Range', `${d.turret.range} tiles`]);
  }
  if (b.kind === 'spikes') out.push(['Damage/s', num(SPIKE_DPS * levelMult(b.level)), num(SPIKE_DPS * levelMult(b.level + 1))]);
  if (d.output) {
    const now = buildingRate(s, b);
    out.push(['Makes', `${rate(now)} ${b.kind === 'farm' ? 'food' : b.kind === 'workshop' ? 'parts' : 'scrap'}`, rate(now * k)]);
  }
  if (b.kind === 'hq' || b.kind === 'storehouse') out.push(['Holds', num(STORAGE[b.kind] * levelMult(b.level)), num(STORAGE[b.kind] * levelMult(b.level + 1))]);
  if (b.kind === 'hq' || b.kind === 'bunkhouse') out.push(['Beds', `${HOUSING[b.kind] + b.level - 1}`, `${HOUSING[b.kind] + b.level}`]);
  if (b.kind !== 'spikes') out.push(['HP', `${num(Math.ceil(b.hp))} / ${num(maxHp(s, b))}`, num(maxHp(s, next))]);
  return up ? out : out.map(([a, v]) => [a, v]);
}

export function buildingPanel(s: GameState, id: number): string | null {
  const b = lookup(s).byId.get(id);
  if (!b) return null;
  const d = BUILDINGS[b.kind];
  const top = b.level >= COSTS.maxLevel;
  const back = refund(b);
  const people = crew(s, b);
  const slots = b.rubble ? '' : [...Array(d.slots).keys()].map((i) => {
    const p = people[i];
    const role = isTurret(b.kind) ? 'guard' : 'worker';
    if (!p) return `<li class="empty"><span>No ${role}</span>${btn('best', b.id, 'Best for this job')}</li>`;
    const bonus = Math.round(((isTurret(b.kind) ? guardMult(p) : fitness(p, b.kind)) - 1) * 100);
    return `<li>${portrait(p.look)}<div class="who"><b>${esc(p.name)}</b><span>${SKILL[d.skill!]} ${p.skills[d.skill!]}, ${bonus >= 0 ? '+' : ''}${bonus}% ${isTurret(b.kind) ? 'damage' : 'output'}</span></div>${btn('unassign', p.id, ICON.close, { cls: 'icon-btn', label: `Relieve ${p.name}` })}</li>`;
  }).join('');
  const fix = fixCost(s, b);
  return `${head(b.rubble ? `${d.name}, in ruins` : d.name, `<span class="lvl">${b.rubble ? '' : `Level ${b.level}`}</span>`)}
    <p class="lead">${buildingImg(b.kind, b.level)}<span>${d.text}</span></p>
    ${b.rubble ? '' : `<dl class="facts stats">${stats(s, b).map(([a, v, n]) => `<dt>${a}</dt><dd>${v}${n ? `<ins>${n}</ins>` : ''}</dd>`).join('')}</dl>`}
    ${fix ? btn('fix', b.id, `${ICON.fix}${b.rubble ? 'Rebuild' : 'Repair'} ${cost({ scrap: fix, parts: 0 }, s.res)}`, { cls: 'wide', off: fixRefusal(s, b) }) : ''}
    ${b.rubble ? '' : top ? '<p class="note">At the top level.</p>' : btn('upgrade', b.id, `Upgrade ${cost(upgradeCost(b), s.res)}`, { cls: 'wide primary', off: upgradeRefusal(s, b) })}
    ${slots ? `<ul class="crew">${slots}</ul>` : ''}
    ${b.kind === 'hq' ? '' : `<div class="pair">${btn('move', b.id, 'Move', { off: s.phase === 'night' || b.rubble ? moveRefusal(s, b, -1, -1) : null })}${btn('sell', b.id, `Sell <span class="cost">${ICON.scrap}${num(back.scrap)}</span>${back.parts ? `<span class="cost">${ICON.parts}${num(back.parts)}</span>` : ''}`, { off: sellRefusal(s, b) })}</div>`}`;
}

// ---- cards ----------------------------------------------------------------

const got = (k: 'scrap' | 'food' | 'parts', n: number) => (n ? `<span class="cost ${n < 0 ? 'lost' : ''}">${ICON[k]}${n > 0 ? '+' : '−'}${num(Math.abs(n))}</span>` : '');

export function reportCard(r: Report, s: GameState): string {
  const hurt = r.injured.length ? `<li>${esc(and(r.injured))} ${r.injured.length > 1 ? 'are' : 'is'} injured</li>` : '';
  return `<h2>${r.won ? `Dawn. Night ${r.night} held.` : `The HQ fell on night ${r.night}`}</h2>
    ${r.won ? '' : '<p>Everyone got out. The base is patched up enough to try again.</p>'}
    <div class="gains">${got('scrap', r.scrap)}${got('food', r.food)}${got('parts', r.parts)}</div>
    <ul class="report"><li>${plural(r.kills, 'zombie')} stopped</li>
    ${r.destroyed ? `<li>${plural(r.destroyed, 'building')} lost, ${r.damaged} damaged</li>` : r.damaged ? `<li>${plural(r.damaged, 'building')} damaged</li>` : '<li>Not a scratch on the base</li>'}
    ${hurt}${r.arrivals.map((n) => { const p = s.survivors.find((q) => q.name === n); return `<li class="new">${p ? portrait(p.look) : ''}<span><b>${esc(n)}</b> joined you${p ? `. ${TRAITS[p.trait].name}: ${TRAITS[p.trait].text}` : ''}</span></li>`; }).join('')}
    ${r.noBeds ? '<li>Someone came to the gate but there was no bed. Build a Bunkhouse.</li>' : ''}
    ${r.unlocked.map((k) => `<li class="new">${buildingImg(k)}<span><b>${BUILDINGS[k].name}</b> can now be built</span></li>`).join('')}</ul>
    ${r.tip ? `<p class="tip">${r.tip}</p>` : ''}
    <button class="btn primary wide" data-act="dismiss" autofocus>${r.won ? `Begin day ${s.night}` : 'Rebuild'}</button>`;
}

export function offlineCard(g: OfflineGain): string {
  const any = g.scrap || g.food || g.parts;
  return `<h2>While you were away</h2><p>${span(g.seconds)} passed.${g.counted < g.seconds ? ` Work counts for up to ${span(g.counted)}.` : ''} ${any ? 'Your people brought in:' : 'Nobody had a job, so nothing came in. Give people work before you leave.'}</p>
    <div class="gains">${got('scrap', g.scrap)}${got('food', g.food)}${got('parts', g.parts)}</div>
    <button class="btn primary wide" data-act="dismiss" autofocus>Back to work</button>`;
}

export function evacuateCard(s: GameState, chosen: number[]): string {
  const slots = carrySlots(s);
  const sum = (p: Survivor) => p.skills.labour + p.skills.combat + p.skills.tech;
  return `<h2>Leave this block?</h2><p>You take <b>${payout(s.best)} Legacy</b> for reaching night ${s.best}, all your perks, and ${slots > 1 ? 'two people' : 'one person'}. The base, supplies and everyone else stay behind.</p>
    <h3>Who comes with you?</h3><ul class="people pick">${[...s.survivors].sort((a, b) => sum(b) - sum(a)).map((p) =>
    `<li><button data-act="choose" data-arg="${p.id}" aria-pressed="${chosen.includes(p.id)}">${portrait(p.look)}<span class="who"><b>${esc(p.name)}</b><span><em>${TRAITS[p.trait].name}</em> ${TRAITS[p.trait].text}</span></span>${skills(p)}</button></li>`).join('')}</ul>
    <div class="pair"><button class="btn" data-act="dismiss">Stay</button>${btn('confirmEvacuate', '', 'Evacuate', { cls: 'primary', off: chosen.length ? null : 'Choose someone first' })}</div>`;
}

export function shopCard(s: GameState): string {
  return `<h2>A new block</h2><p>Spend Legacy before you begin. Whatever you keep still adds ${Math.round(PRESTIGE.perLegacy * 100)}% production each, and you can buy more later.</p>
    <p class="cost big">${ICON.legacy}${num(s.meta.legacy)} to spend</p>${perks(s, true)}
    <button class="btn primary wide" data-act="beginRun">Begin day 1</button>`;
}
