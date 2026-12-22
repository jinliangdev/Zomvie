import type { GameState, Survivor } from '../state';
import { maxHp } from '../state';
import { jobOf, rates } from '../sim/economy';

const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** One short remark about what is actually going on. */
export function remark(s: GameState): { id: number; text: string } | null {
  if (!s.survivors.length) return null;
  const p = pick(s.survivors);
  return { id: p.id, text: pick(options(s, p)) };
}

function options(s: GameState, p: Survivor): string[] {
  const job = jobOf(s, p);
  const hq = s.buildings[0];
  if (p.injured > 0) return ['I can still count bullets, you know.', 'Two days in bed. Could be worse.', 'It only hurts when I laugh.'];
  if (s.phase === 'night') {
    if (hq.hp < maxHp(s, hq) * 0.5) return ['They are at the door!', 'HQ will not take much more!'];
    if (s.zombies.some((z) => z.kind === 'boss')) return ['That one is big.', 'Aim for the big one!', 'Is it looking at me?'];
    if (job && s.zombies.length) return ['Here they come.', 'Got one.', 'Keep them off the wall!', 'Reloading!'];
    return ['I hate this part.', 'Stay close to the lamps.', 'Listen. Hear that?'];
  }
  const out: string[] = [];
  const r = rates(s);
  if (s.res.food <= 1) return ['The cupboard is empty.', 'I can hear my stomach from here.'];
  if (r.food < 0) out.push('We are eating more than we grow.', 'Another farm would be nice.');
  if (s.clock < 15) out.push('Sun is going. Is everything ready?', 'Last chance to fix that gap.');
  if (s.buildings.some((b) => b.rubble)) out.push('We should clear that rubble.', 'That used to be a perfectly good building.');
  if (!job) out.push('Give me something to do.', 'I found some bolts. Better than nothing.', 'My hands are free, if you need them.');
  if (s.horde.counts.boss) out.push('Something heavy is coming tonight.', 'Save the airstrike for the big one.');
  if (s.losses) out.push('We will hold it this time.', 'Same horde, better walls.');
  if (job?.kind === 'farm') out.push('Carrots are coming in.', 'Talk to them. It helps.', 'Rain tomorrow, I think.');
  if (job?.kind === 'scrapyard') out.push('Found a whole bicycle today.', 'You would not believe what people threw away.', 'This will make a fine wall.');
  if (job?.kind === 'workshop') out.push('Measure twice, weld once.', 'Do not touch that. It is live.');
  if (job?.kind === 'clinic') out.push('Wash your hands, everyone.');
  if (job?.kind === 'radio') out.push('Static. More static. Wait...', 'Someone out there answered!');
  if (job && ['gun', 'flame', 'sniper', 'tesla'].includes(job.kind)) out.push('Clean, oiled, ready.', 'Good view from up here.', 'I named this turret Doris.');
  if (p.trait === 'leader') out.push('One more night, everyone.', 'We look after each other here.');
  if (p.trait === 'clumsy') out.push('That was already broken.', 'Nobody saw that, right?');
  if (p.trait === 'nightOwl') out.push('I do my best work after dark.');
  if (s.best >= 5) out.push(`${s.best} nights. Who would have thought?`);
  if (!out.length) out.push('Quiet, for once.', 'We could make something of this place.');
  return out;
}
