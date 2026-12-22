import { BUILDINGS, OFFLINE, TRAITS, ZOMBIES } from './config';
import { newMeta, newSettings, newTally, type GameState } from './state';
import { composeHorde } from './sim/waves';

export const SAVE_KEY = 'last-block.save';
export const BACKUP_KEY = 'last-block.backup';
export const SAVE_VERSION = 2;

export interface SaveFile { version: number; savedAt: number; state: GameState }

export function encode(s: GameState, now: number): string {
  return JSON.stringify({ version: SAVE_VERSION, savedAt: now, state: s } satisfies SaveFile);
}

/** Upgrades by version: entry n turns a version n save into version n + 1. */
const MIGRATIONS: Record<number, (f: any) => void> = {
  // Version 1 had no evacuation: no blueprint, ghosts or autopilot.
  1: (f) => {
    f.state.meta = { ...newMeta(), ...f.state.meta };
    f.state.settings = { ...newSettings(), ...f.state.settings };
    f.state.ghosts ??= [];
    f.state.autopilotT ??= 0;
    f.state.carried ??= 0;
  },
};

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const known = (table: object, key: unknown) => typeof key === 'string' && Object.hasOwn(table, key);

/** Throws unless the state has everything the simulation relies on. */
function check(s: GameState) {
  const need = (ok: boolean, what: string) => { if (!ok) throw new Error(`Bad save: ${what}`); };
  need(num(s.seed) && num(s.rng) && num(s.time) && num(s.clock) && num(s.nextId), 'numbers');
  need(s.phase === 'day' || s.phase === 'night', 'phase');
  need(Number.isInteger(s.night) && s.night >= 1 && num(s.best) && num(s.ring), 'night');
  need(num(s.res.scrap) && num(s.res.food) && num(s.res.parts), 'resources');
  need(s.buildings.filter((b) => b.kind === 'hq').length === 1, 'HQ');
  need(s.buildings.every((b) => known(BUILDINGS, b.kind) && Number.isInteger(b.x) && Number.isInteger(b.y)
    && num(b.hp) && num(b.id) && Number.isInteger(b.level) && b.level >= 1), 'buildings');
  need(s.survivors.every((p) => typeof p.name === 'string' && known(TRAITS, p.trait) && num(p.id)
    && num(p.skills.labour) && num(p.skills.combat) && num(p.skills.tech) && num(p.xp.labour)), 'survivors');
  need(s.zombies.every((z) => known(ZOMBIES, z.kind) && num(z.x) && num(z.y) && num(z.hp)), 'zombies');
  need(num(s.meta.legacy) && num(s.meta.earned) && Array.isArray(s.meta.achievements), 'legacy');
  need([1, 2, 3].includes(s.settings.speed), 'settings');
  need(Array.isArray(s.spawns) && Array.isArray(s.pendingStrikes) && Array.isArray(s.ghosts), 'night');
}

export function decode(text: string): SaveFile | null {
  try {
    const f = JSON.parse(text) as SaveFile;
    if (!num(f.version) || f.version > SAVE_VERSION) return null;
    while (f.version < SAVE_VERSION) {
      MIGRATIONS[f.version](f);
      f.version++;
    }
    f.state.tally ??= newTally();
    f.state.horde ??= composeHorde(f.state.seed, f.state.night);
    if (!num(f.savedAt)) f.savedAt = Date.now();
    check(f.state);
    return f;
  } catch {
    return null;
  }
}

// ---- text export ----------------------------------------------------------

export function exportText(s: GameState, now: number): string {
  const bytes = new TextEncoder().encode(encode(s, now));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function importText(text: string): SaveFile | null {
  try {
    const bin = atob(text.replace(/\s+/g, ''));
    return decode(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

// ---- browser storage ------------------------------------------------------

/** Writes the save, first moving the previous good one to the backup slot. */
export function store(s: GameState, now = Date.now()): boolean {
  try {
    const old = localStorage.getItem(SAVE_KEY);
    if (old) localStorage.setItem(BACKUP_KEY, old);
    localStorage.setItem(SAVE_KEY, encode(s, now));
    return true;
  } catch {
    return false; // private browsing or full storage: the game still runs
  }
}

export function load(): SaveFile | null {
  try {
    for (const key of [SAVE_KEY, BACKUP_KEY]) {
      const text = localStorage.getItem(key);
      const f = text ? decode(text) : null;
      if (f) return f;
    }
  } catch { /* storage blocked */ }
  return null;
}

export function wipe() {
  try {
    localStorage.removeItem(SAVE_KEY);
    localStorage.removeItem(BACKUP_KEY);
  } catch { /* storage blocked */ }
}

/** Seconds away, or 0 when the gap is too short to matter or the clock went backwards. */
export function awaySeconds(savedAt: number, now: number): number {
  const s = (now - savedAt) / 1000;
  return s >= OFFLINE.minSeconds ? s : 0;
}
