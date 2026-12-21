import { type GameState } from './state';

export const SAVE_KEY = 'last-block.save';
export const BACKUP_KEY = 'last-block.backup';
export const SAVE_VERSION = 1;

interface SaveFile { version: number; savedAt: number; state: GameState }

export function encode(s: GameState, now: number): string {
  return JSON.stringify({ version: SAVE_VERSION, savedAt: now, state: s } satisfies SaveFile);
}

/** Upgrades by version: entry n turns a version n save into version n + 1. */
const MIGRATIONS: Record<number, (f: any) => void> = {};

export function decode(text: string): SaveFile | null {
  try {
    const f = JSON.parse(text);
    while (f.version < SAVE_VERSION) {
      MIGRATIONS[f.version](f);
      f.version++;
    }
    return f.version === SAVE_VERSION ? f : null;
  } catch {
    return null;
  }
}
