import { mkdtempSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { build } from 'vite';
import type { playTwoRuns } from './bot';

export type SeedResult = ReturnType<typeof playTwoRuns>;

/** Bundles the bot once and plays each seed in its own worker thread. */
export async function playSeeds(seeds: number[], minutes: number): Promise<SeedResult[]> {
  const dir = mkdtempSync(join(tmpdir(), 'last-block-'));
  await build({
    configFile: false, logLevel: 'silent',
    build: { outDir: dir, minify: false, lib: { entry: new URL('./bot.ts', import.meta.url).pathname, formats: ['es'], fileName: () => 'bot.mjs' } },
  });
  const url = pathToFileURL(join(dir, 'bot.mjs')).href;
  const code = `const { parentPort, workerData: w } = require('node:worker_threads');
    import(w.url).then((m) => parentPort.on('message', (seed) => parentPort.postMessage(m.playTwoRuns(seed, w.minutes))));`;
  const out: SeedResult[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(seeds.length, cpus().length) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(code, { eval: true, workerData: { url, minutes } });
    let i = -1;
    const go = () => {
      i = next++;
      if (i < seeds.length) w.postMessage(seeds[i]);
      else void w.terminate().then(() => done());
    };
    w.on('message', (r: SeedResult) => { out[i] = r; go(); });
    w.on('error', fail);
    go();
  })));
  rmSync(dir, { recursive: true });
  return out;
}
