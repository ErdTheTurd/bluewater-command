/**
 * Headless frame + CPU profile for a full AI match at tactical zoom.
 * Usage: node scripts/profile.mjs [outPrefix]
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  pw = require('/tmp/pw/node_modules/playwright');
}
const { chromium } = pw;

const ROOT = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const PORT = 4188;
const BASE = `http://127.0.0.1:${PORT}/bluewater-command/`;
const OUT = '/opt/cursor/artifacts';
const PREFIX = process.argv[2] || 'perf-before';

await mkdir(OUT, { recursive: true });

const preview = spawn(
  'npx',
  ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
);

await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('preview timeout')), 30000);
  const onData = (d) => {
    const s = d.toString();
    if (s.includes('Local:') || s.includes(String(PORT))) {
      clearTimeout(t);
      resolve();
    }
  };
  preview.stdout.on('data', onData);
  preview.stderr.on('data', onData);
  preview.on('exit', (c) => reject(new Error(`preview exited ${c}`)));
});
await new Promise((r) => setTimeout(r, 400));

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=swiftshader', '--no-sandbox', '--enable-precise-memory-info'],
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
page.on('pageerror', (e) => console.error('pageerror', e));

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__BWC && window.__BWC.ready(), null, { timeout: 90000 });
  await page.waitForTimeout(800);

  // High quality + full AI match; force tactical view.
  await page.evaluate(() => {
    window.__BWC.setQuality('high');
    window.__BWC.start('war');
  });
  await page.waitForFunction(() => {
    const w = window.__BWC.world();
    return w && w.phase === 'playing' && w.units.length > 40;
  }, null, { timeout: 30000 });

  // Warm caches (land body / facilities) then sample.
  await page.waitForTimeout(1500);
  const spawned = await page.evaluate(() => {
    const w = window.__BWC.world();
    const alive = w.units.filter((u) => u.alive).length;
    return { units: alive, tick: w.tick, projectiles: w.projectiles.length, effects: w.effects.length };
  });
  console.log('start state', spawned);

  // Sample work time via __BWC.perf (sim+render), not rAF interval —
  // headless Chromium often caps rAF at ~30 Hz even when frames finish early.
  await page.evaluate(() => {
    window.__PERF_SAMPLES = [];
    window.__PERF_WORK = [];
    window.__PERF_DONE = false;
    let last = performance.now();
    let frames = 0;
    const start = performance.now();
    const hook = (now) => {
      const dt = now - last;
      last = now;
      frames++;
      if (frames > 20) {
        window.__PERF_SAMPLES.push(dt);
        const p = window.__BWC.perf && window.__BWC.perf();
        if (p) window.__PERF_WORK.push(p.frameMs || p.simMs + p.renderMs);
      }
      if (now - start < 4500) requestAnimationFrame(hook);
      else window.__PERF_DONE = true;
    };
    requestAnimationFrame(hook);
  });

  const cdp = await context.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
  await cdp.send('Profiler.start');

  // Drive a bit of combat while sampling.
  await page.keyboard.down('KeyW');
  await page.mouse.move(960, 360);
  for (let i = 0; i < 8; i++) {
    await page.mouse.down();
    await page.waitForTimeout(120);
    await page.mouse.up();
    await page.waitForTimeout(80);
  }
  await page.waitForFunction(() => window.__PERF_DONE === true, null, { timeout: 20000 });
  await page.keyboard.up('KeyW');

  const { profile } = await cdp.send('Profiler.stop');

  const stats = await page.evaluate(() => {
    const summarize = (arr) => {
      const s = arr.slice().sort((a, b) => a - b);
      const pct = (p) => s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
      const mean = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length);
      return {
        frames: s.length,
        meanMs: mean,
        p50Ms: pct(50),
        p90Ms: pct(90),
        p99Ms: pct(99),
        fps: mean > 0 ? 1000 / mean : 0,
      };
    };
    const w = window.__BWC.world();
    const perf = window.__BWC.perf ? window.__BWC.perf() : null;
    return {
      raf: summarize(window.__PERF_SAMPLES),
      work: summarize(window.__PERF_WORK),
      units: w.units.filter((u) => u.alive).length,
      projectiles: w.projectiles.length,
      effects: w.effects.length,
      tick: w.tick,
      quality: 'high',
      perf,
    };
  });
  console.log('frame stats', JSON.stringify(stats, null, 2));

  // Aggregate CPU profile by function name.
  const nodes = profile.nodes || [];
  const idToNode = new Map(nodes.map((n) => [n.id, n]));
  const selfMs = new Map();
  const samples = profile.samples || [];
  const timestamps = profile.timeDeltas || [];
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    const id = samples[i];
    const dt = (timestamps[i] || 0) / 1000; // microseconds -> ms? actually timeDeltas are microseconds
    // CDP timeDeltas are in microseconds
    const ms = dt / 1000;
    total += ms;
    selfMs.set(id, (selfMs.get(id) || 0) + ms);
  }

  const rows = [];
  for (const [id, ms] of selfMs) {
    const n = idToNode.get(id);
    if (!n) continue;
    const fn = n.callFrame.functionName || '(anonymous)';
    const url = (n.callFrame.url || '').split('/').pop() || '';
    const line = n.callFrame.lineNumber ?? -1;
    rows.push({ fn, url, line, ms, pct: total ? (ms / total) * 100 : 0 });
  }
  rows.sort((a, b) => b.ms - a.ms);
  const top = rows.slice(0, 40);
  console.log('top CPU:');
  for (const r of top.slice(0, 25)) {
    console.log(
      `${r.pct.toFixed(1).padStart(5)}%  ${r.ms.toFixed(1).padStart(7)}ms  ${r.fn}  ${r.url}:${r.line}`,
    );
  }

  // Merge same function names
  const byName = new Map();
  for (const r of rows) {
    const key = `${r.fn}@${r.url}`;
    const cur = byName.get(key) || { fn: r.fn, url: r.url, ms: 0, pct: 0 };
    cur.ms += r.ms;
    byName.set(key, cur);
  }
  const merged = [...byName.values()].map((r) => ({ ...r, pct: total ? (r.ms / total) * 100 : 0 }));
  merged.sort((a, b) => b.ms - a.ms);

  const report = { stats, top: merged.slice(0, 50), totalMs: total };
  await writeFile(path.join(OUT, `${PREFIX}-report.json`), JSON.stringify(report, null, 2));
  await writeFile(path.join(OUT, `${PREFIX}-cpu.json`), JSON.stringify(profile));
  await page.screenshot({ path: path.join(OUT, `${PREFIX}-game.png`) });
  console.log('wrote', `${PREFIX}-report.json`);
} finally {
  await browser.close();
  preview.kill('SIGTERM');
}
