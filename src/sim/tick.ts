import { AUTOPILOT } from '../config';
import { perk, type GameState } from '../state';
import { autopilot } from './build';
import { tickCombat } from './combat';
import { tickEconomy } from './economy';
import { checkAchievements } from './prestige';
import { loseNight, startNight, winNight } from './waves';

/** Advances the whole game by one fixed step. Everything random comes from the state's own generator. */
export function tick(s: GameState, dt: number) {
  s.time += dt;
  tickEconomy(s, dt);
  if (s.phase === 'day') {
    s.autopilotT += dt;
    if (s.autopilotT >= AUTOPILOT.every) {
      s.autopilotT = 0;
      if (perk(s, 'autopilot') && s.settings.autopilot) autopilot(s);
      checkAchievements(s);
    }
    s.clock -= dt;
    if (s.clock <= 0) {
      s.clock = 0;
      startNight(s);
    }
    return;
  }
  s.clock += dt;
  const end = tickCombat(s, dt);
  if (end === 'won') winNight(s);
  else if (end === 'lost') loseNight(s);
}
