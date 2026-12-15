/**
 * Side-by-side visual regression: main vs current branch at fixed camera spots.
 * Spots: port close-up, seam island, max zoom-out, ICBM chart.
 */
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, copyFile, writeFile } from 'node:fs/promises';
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = '/opt/cursor/artifacts';
await mkdir(OUT, { recursive: true });

const SPOTS = [
  {
    id: 'port-close',
    label: 'Port Halloran close-up',
    focus: [1888, 3848, 1.15],
    strategic: false,
    icbm: false,
  },
  {
    id: 'seam',
    label: 'Port Seam (straddles x=0)',
    // Island center ~16400,5200 — view from just across the wrap
    focus: [200, 5200, 0.85],
    strategic: false,
    icbm: false,
  },
  {
    id: 'zoom-out',
    label: 'Max theater zoom',
    // strategicZoom(1280,800) ≈ 0.071 — set explicitly so freeCam doesn't keep tactical zoom
    focus: [8400, 5600, 0.071],
    strategic: true,
    icbm: false,
  },
  {
    id: 'icbm',
    label: 'ICBM targeting chart',
    focus: [1888, 3848, 1.0],
    strategic: false,
    icbm: true,
  },
];

async function serve(cwd, outDir, port) {
  const child = spawn(
    'npx',
    ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--outDir', outDir],
    { cwd, stdio: ['ignore', 'pipe', 'pipe'], shell: true },
  );
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`preview ${port} timeout`)), 30000);
    const onData = (d) => {
      const s = d.toString();
      if (s.includes('Local:') || s.includes(String(port))) {
        clearTimeout(t);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (c) => reject(new Error(`preview exited ${c}`)));
  });
  await new Promise((r) => setTimeout(r, 300));
  return child;
}

async function shoot(label, base, prefix) {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const paths = [];
  try {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__BWC && window.__BWC.ready(), null, { timeout: 120000 });
    await page.evaluate(() => {
      window.__BWC.setQuality('high');
      window.__BWC.start('war');
    });
    await page.waitForFunction(() => window.__BWC.world()?.phase === 'playing', null, { timeout: 30000 });
    await page.waitForTimeout(1200);

    for (const spot of SPOTS) {
      await page.evaluate((s) => {
        const w = window.__BWC.world();
        w.strategicView = !!s.strategic;
        if (s.focus[2] != null) window.__BWC.focus(s.focus[0], s.focus[1], s.focus[2]);
        else window.__BWC.focus(s.focus[0], s.focus[1]);
      }, spot);
      await page.waitForTimeout(900);

      if (spot.icbm) {
        // God mode applies on the next sim tick — wait before opening ICBM.
        await page.evaluate(() => window.__BWC.cmd('/god on'));
        await page.waitForTimeout(200);
        await page.waitForFunction(() => {
          const u = window.__BWC.world()?.units.find(
            (x) => x.id === window.__BWC.world()?.controlId,
          );
          return !!u?.godMode;
        }, null, { timeout: 5000 });
        await page.evaluate(() => window.__BWC.cmd('/icbm'));
        await page.waitForFunction(() => {
          const el = document.getElementById('icbm-chart');
          return el && !el.classList.contains('hidden');
        }, null, { timeout: 8000 });
        await page.waitForTimeout(500);
      } else {
        await page.evaluate(() => {
          const el = document.getElementById('icbm-chart');
          if (el) el.classList.add('hidden');
          const w = window.__BWC.world();
          if (w) w.strategicView = false;
        });
      }

      const name = `${prefix}-${spot.id}.png`;
      const dest = path.join(OUT, name);
      await page.screenshot({ path: dest, fullPage: false });
      paths.push({ spot: spot.id, path: dest, label: spot.label });
      console.log(label, 'saved', name);
    }

    const perf = await page.evaluate(() => {
      const samples = [];
      return new Promise((resolve) => {
        let n = 0;
        let last = performance.now();
        const hook = (now) => {
          n++;
          if (n > 30) {
            const p = window.__BWC.perf?.();
            if (p) samples.push(p.frameMs);
          }
          if (n < 120) requestAnimationFrame(hook);
          else {
            samples.sort((a, b) => a - b);
            const mean = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
            resolve({
              meanMs: mean,
              p50Ms: samples[Math.floor(samples.length * 0.5)] ?? mean,
              fps: mean > 0 ? 1000 / mean : 0,
              units: window.__BWC.world()?.units.filter((u) => u.alive).length,
              last: window.__BWC.perf?.(),
            });
          }
        };
        requestAnimationFrame(hook);
        void last;
      });
    });
    console.log(label, 'perf', JSON.stringify(perf));
    return { paths, perf };
  } finally {
    await browser.close();
  }
}

const WT = '/tmp/bwc-main-compare';
const skipBuild = process.argv.includes('--skip-build');

if (!skipBuild) {
  console.log('building branch preview…');
  spawnSync('npm', ['run', 'build:preview'], { cwd: ROOT, stdio: 'inherit', shell: true });

  spawnSync('git', ['worktree', 'prune'], { cwd: ROOT, stdio: 'inherit' });
  spawnSync('rm', ['-rf', WT], { stdio: 'inherit' });
  spawnSync('git', ['worktree', 'add', '--detach', WT, 'origin/main'], { cwd: ROOT, stdio: 'inherit' });
  console.log('building main preview…');
  spawnSync('npm', ['install'], { cwd: WT, stdio: 'inherit', shell: true });
  spawnSync('npm', ['run', 'build:preview'], { cwd: WT, stdio: 'inherit', shell: true });
}

const branchSrv = await serve(ROOT, 'preview', 4201);
const mainSrv = await serve(WT, 'preview', 4202);

try {
  const main = await shoot('main', 'http://127.0.0.1:4202/', 'cmp-main');
  const branch = await shoot('branch', 'http://127.0.0.1:4201/', 'cmp-branch');
  const report = { main: main.perf, branch: branch.perf, spots: SPOTS.map((s) => s.id) };
  await writeFile(path.join(OUT, 'cmp-report.json'), JSON.stringify(report, null, 2));
  console.log('report', JSON.stringify(report, null, 2));
} finally {
  branchSrv.kill('SIGTERM');
  mainSrv.kill('SIGTERM');
}
