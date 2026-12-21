import type { BuildingKind, Res, ZombieKind } from '../config';
import type { GameState } from '../state';

/** Things worth showing or hearing. The simulation never reads these back. */
export type SimEvent =
  | { t: 'shot'; kind: BuildingKind; x: number; y: number; tx: number; ty: number }
  | { t: 'arc'; pts: number[] }
  | { t: 'spit'; x: number; y: number; tx: number; ty: number }
  | { t: 'kill'; kind: ZombieKind; x: number; y: number }
  | { t: 'destroyed'; kind: BuildingKind; x: number; y: number }
  | { t: 'blast'; x: number; y: number; r: number; big: boolean }
  | { t: 'strikeCalled'; x: number; y: number }
  | { t: 'bossMove'; name: string; move: string; x: number; y: number }
  | { t: 'gain'; res: Res; amount: number; x: number; y: number }
  | { t: 'built'; kind: BuildingKind; x: number; y: number }
  | { t: 'upgraded'; x: number; y: number; level: number }
  | { t: 'levelUp'; name: string; skill: string; level: number }
  | { t: 'nightStart' }
  | { t: 'nightEnd'; won: boolean }
  | { t: 'injured'; name: string }
  | { t: 'achievement'; id: string };

const queues = new WeakMap<GameState, SimEvent[]>();

export function emit(s: GameState, e: SimEvent) {
  let q = queues.get(s);
  if (!q) queues.set(s, (q = []));
  if (q.length < 400) q.push(e); // headless runs never drain, so stop growing
}

export function drain(s: GameState): SimEvent[] {
  const q = queues.get(s);
  if (!q || !q.length) return [];
  queues.set(s, []);
  return q;
}
