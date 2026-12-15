/**
 * Pure-Node sim microbench (no canvas) to isolate sim hotspots.
 */
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

// Use tsx to load TS modules
const { spawnSync } = await import('node:child_process');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const code = `
import { createWorld, stepWorld, DT } from './src/sim/sim.ts';
import { emptyCommand } from './src/sim/commands.ts';
import { nearestEnemy, separateUnits, shoreClearance } from './src/sim/units.ts';
import { landAt, nearestShore } from './src/sim/map.ts';
import { tickAi } from './src/sim/ai.ts';
import { Rng } from './src/sim/rng.ts';

const world = createWorld(42, 'war');
const cmd = emptyCommand(world.controlId);
const n = 120; // 2 seconds of sim

function time(label, fn) {
  const t0 = performance.now();
  fn();
  const ms = performance.now() - t0;
  return { label, ms, perTick: ms / n };
}

// Warmup
for (let i = 0; i < 10; i++) stepWorld(world, cmd);

const units = () => world.units.filter((u) => u.alive).length;
console.log(JSON.stringify({ units: units(), tick: world.tick }));

const results = [];

results.push(time('stepWorld_full', () => {
  for (let i = 0; i < n; i++) stepWorld(world, cmd);
}));
console.log('after full', units(), 'units', world.tick);

// Reset-ish: recreate for isolated benches
const w2 = createWorld(42, 'war');
for (let i = 0; i < 10; i++) stepWorld(w2, emptyCommand(w2.controlId));

results.push(time('landAt_allUnits', () => {
  for (let i = 0; i < n; i++) {
    for (const u of w2.units) {
      if (u.alive) landAt(w2.territories, u.x, u.y);
    }
  }
}));

results.push(time('nearestShore_seaUnits_allLand', () => {
  const land = w2.territories.filter((t) => t.kind !== 'sea');
  for (let i = 0; i < n; i++) {
    for (const u of w2.units) {
      if (!u.alive || u.branch !== 'sea') continue;
      for (const t of land) nearestShore(t.poly, u.x, u.y);
    }
  }
}));

results.push(time('nearestEnemy_all', () => {
  for (let i = 0; i < n; i++) {
    for (const u of w2.units) {
      if (u.alive) nearestEnemy(w2, u, 780);
    }
  }
}));

results.push(time('separateUnits', () => {
  for (let i = 0; i < n; i++) separateUnits(w2);
}));

results.push(time('tickAi_only', () => {
  const rng = new Rng(w2.rngSeed);
  for (let i = 0; i < n; i++) {
    tickAi(w2, rng, () => {}, new Set([w2.controlId]));
  }
}));

results.push(time('shoreClearance_seaNudges', () => {
  for (let i = 0; i < n; i++) {
    for (const u of w2.units) {
      if (!u.alive || u.branch !== 'sea') continue;
      shoreClearance(w2, u.x, u.y);
    }
  }
}));

console.log(JSON.stringify(results, null, 2));
`;

const r = spawnSync('npx', ['tsx', '-e', code], { cwd: ROOT, encoding: 'utf8', maxBuffer: 10e6 });
process.stdout.write(r.stdout);
process.stderr.write(r.stderr);
process.exit(r.status ?? 1);
