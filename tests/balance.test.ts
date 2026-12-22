import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PRESTIGE } from '../src/config';
import { payout } from '../src/sim/prestige';
import { playSeeds } from './parallel';

const median = (a: number[]) => {
  const b = [...a].sort((x, y) => x - y);
  return b.length ? (b[Math.floor((b.length - 1) / 2)] + b[Math.ceil((b.length - 1) / 2)]) / 2 : NaN;
};
const min = (s: number | undefined) => (s === undefined ? '-' : (s / 60).toFixed(1));

it('the bot meets the pacing targets over 10 seeds', async () => {
  const runs = await playSeeds(Array.from({ length: 10 }, (_, i) => 1000 + i * 77), 110);
  if (process.env.EXPLORE) writeFileSync(process.env.EXPLORE, runs.map((r) => [`seed ${r.seed}`, ...r.first.trail, '-- run 2', ...(r.second?.trail ?? [])].join('\n')).join('\n\n'));
  const rows = runs.map(({ seed, first, second }) => {
    const a = first.cleared[15];
    const b = second?.cleared[15];
    return `| ${seed} | ${min(first.cleared[1])} | ${min(first.cleared[5])} | ${min(first.cleared[10])} | ${first.firstLoss ?? '-'} | ${first.losses} | ${min(a)} | ${min(b)} | ${a && b ? Math.round((1 - b / a) * 100) + '%' : '-'} | ${Math.round(first.longestWait)} |`;
  });
  const m = {
    n1: median(runs.map((r) => r.first.cleared[1] / 60)),
    n5: median(runs.map((r) => r.first.cleared[5] / 60)),
    loss: median(runs.map((r) => r.first.firstLoss ?? 99)),
    n15: median(runs.map((r) => (r.first.cleared[15] ?? Infinity) / 60)),
    // A first run that never got there counts as no gain, not as a missing number.
    faster: median(runs.map((r) => (r.first.cleared[15] && r.second?.cleared[15] ? 1 - r.second.cleared[15] / r.first.cleared[15] : 0))),
    wait: Math.max(...runs.map((r) => r.first.longestWait)),
  };
  const table = [
    '| Seed | Night 1 (min) | Night 5 | Night 10 | First loss (night) | Losses | Night 15 | Run 2, night 15 | Faster | Longest wait (s) |',
    '|---|---|---|---|---|---|---|---|---|---|', ...rows,
    `| **Median** | ${m.n1.toFixed(1)} | ${m.n5.toFixed(1)} | ${median(runs.map((r) => r.first.cleared[10] / 60)).toFixed(1)} | ${m.loss} | ${median(runs.map((r) => r.first.losses))} | ${m.n15.toFixed(1)} | ${median(runs.map((r) => (r.second?.cleared[15] ?? Infinity) / 60)).toFixed(1)} | ${Math.round(m.faster * 100)}% | ${Math.round(m.wait)} max |`,
    '',
    `Payout for night ${PRESTIGE.unlockNight}: ${payout(PRESTIGE.unlockNight)} Legacy`,
  ].join('\n');
  writeFileSync(new URL('./balance-results.md', import.meta.url), table + '\n');
  if (import.meta.env.MODE === 'balance') {
    // `npm run balance` also refreshes the table in the README.
    const readme = new URL('../README.md', import.meta.url);
    writeFileSync(readme, readFileSync(readme, 'utf8').replace(/(<!-- balance -->\n)[\s\S]*?(<!-- \/balance -->)/, (_, a, b) => `${a}${table}\n${b}`));
  }
  if (process.env.EXPLORE) return;
  expect(m.n1).toBeLessThan(3);
  expect(m.n5).toBeGreaterThan(9);
  expect(m.n5).toBeLessThan(15);
  expect(m.loss).toBeGreaterThanOrEqual(10);
  expect(m.loss).toBeLessThanOrEqual(14);
  expect(m.n15).toBeGreaterThanOrEqual(45);
  expect(m.n15).toBeLessThanOrEqual(70);
  expect(m.faster).toBeGreaterThanOrEqual(0.35);
  expect(m.wait).toBeLessThanOrEqual(75);
  // Losing is a setback, never a dead end: every base gets there in the end.
  for (const r of runs) expect(r.first.cleared[15], `seed ${r.seed}`).toBeDefined();
});
