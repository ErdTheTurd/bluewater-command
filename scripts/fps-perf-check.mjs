/**
 * Measure in-browser FPS before and after landworks (post perf fix).
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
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

const ROOT = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const PORT = 4195;
const OUT = '/opt/cursor/artifacts';
const SEED = 42;

await mkdir(OUT, { recursive: true });

const preview = spawn(
  'npx',
  ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', 'dist'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
);

await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('preview timeout')), 60000);
  const onData = (d) => {
    const s = d.toString();
    if (/Port .+ is already in use/i.test(s) || /EADDRINUSE/i.test(s)) {
      clearTimeout(t);
      reject(new Error(s.trim()));
      return;
    }
    // Vite prints "Local: http://127.0.0.1:PORT/" on successful bind.
    if (s.includes('Local:')) {
      clearTimeout(t);
      resolve();
    }
  };
  preview.stdout.on('data', onData);
  preview.stderr.on('data', onData);
  preview.on('exit', (c) => reject(new Error(`preview exited ${c}`)));
});
await new Promise((r) => setTimeout(r, 500));

async function save(page, name) {
  const dest = path.join(OUT, name);
  await page.screenshot({ path: dest, fullPage: false });
  try {
    await copyFile(dest, path.join(ROOT, 'artifacts', name));
  } catch {
    /* optional */
  }
  console.log('saved', dest);
}

async function samplePerf(page, samples = 8) {
  const rows = [];
  for (let i = 0; i < samples; i++) {
    await page.waitForTimeout(400);
    rows.push(await page.evaluate(() => window.__BWC.perf()));
  }
  const avg = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
  return {
    fps: avg('fps'),
    frameMs: avg('frameMs'),
    simMs: avg('simMs'),
    renderMs: avg('renderMs'),
    quality: rows[rows.length - 1].quality,
    readout: await page.evaluate(() => document.getElementById('fps-readout')?.textContent),
  };
}

let browser;
const report = { seed: SEED };
try {
  browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__BWC?.ready(), null, { timeout: 180000 });
  await page.evaluate(() => {
    window.__BWC.setQuality('high');
    const raw = localStorage.getItem('bwc_coins_v1');
    const s = raw ? JSON.parse(raw) : { coins: 0, icbmUses: 0, homing: 0, pathing: false, upgrades: {} };
    s.coins = Math.max(s.coins || 0, 5_000_000);
    s.upgrades = {
      ...(s.upgrades || {}),
      materialSand: 20,
      materialRock: 20,
      materialMetal: 20,
      materialConcrete: 20,
      materialWater: 20,
    };
    localStorage.setItem('bwc_coins_v1', JSON.stringify(s));
  });

  await page.evaluate((seed) => window.__BWC.start('fleet', seed), SEED);
  await page.waitForFunction(() => window.__BWC.world()?.phase === 'playing', null, {
    timeout: 30000,
  });

  await page.evaluate(() => {
    const w = window.__BWC.world();
    const land = w.territories.find(
      (t) => t.kind === 'land' && w.ownership[t.id] === w.playerFaction,
    );
    window.__BWC.focus(land.depot.x, land.depot.y, 1.05);
    window.__BWC.setQuality('high');
  });
  await page.waitForTimeout(3500);
  // Keep quality high for a fair sample (auto-drop can trip under SwiftShader).
  await page.evaluate(() => window.__BWC.setQuality('high'));
  report.before = await samplePerf(page);
  console.log('before', report.before);
  await save(page, 'screenshot_fps_before_perf_fix.png');

  const landInfo = await page.evaluate(async () => {
    const w = window.__BWC.world();
    w.materials = { sand: 40, rock: 40, metal: 40, concrete: 40, water: 40 };
    const land = w.territories.find(
      (t) => t.kind === 'land' && w.ownership[t.id] === w.playerFaction,
    );
    const u = w.units.find((x) => x.alive && x.faction === 0);
    if (u) w.controlId = u.id;
    const ang = land.dockAngle;
    window.__BWC.queue({
      k: 'growLand',
      territoryId: land.id,
      x: land.quay.x + Math.cos(ang) * 55,
      y: land.quay.y + Math.sin(ang) * 55,
    });
    await new Promise((r) => setTimeout(r, 350));
    const before = w.builtIslands;
    let nx = 0;
    let ny = 0;
    let ok = false;
    outer: for (let r = 520; r <= 2400; r += 60) {
      for (let a = 0; a < Math.PI * 2; a += 0.2) {
        const x = land.depot.x + Math.cos(a) * r;
        const y = land.depot.y + Math.sin(a) * r;
        let near = false;
        for (const t of w.territories) {
          if (t.kind === 'sea') continue;
          if (Math.hypot(t.depot.x - x, t.depot.y - y) < 380) {
            near = true;
            break;
          }
        }
        if (near) continue;
        window.__BWC.queue({ k: 'newIsland', x, y });
        await new Promise((res) => setTimeout(res, 120));
        if (w.builtIslands > before) {
          nx = x;
          ny = y;
          ok = true;
          break outer;
        }
      }
    }
    window.__BWC.focus(land.depot.x, land.depot.y, 1.05);
    window.__BWC.setQuality('high');
    return { growthCount: land.growthCount, built: w.builtIslands, ok, nx, ny };
  });
  report.landInfo = landInfo;
  console.log('land', landInfo);
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.__BWC.setQuality('high'));
  report.after = await samplePerf(page);
  console.log('after', report.after);
  await save(page, 'screenshot_fps_after_perf_fix.png');

  await writeFile(path.join(OUT, 'feature-shots-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  try {
    if (browser) await browser.close();
  } catch {
    /* ignore */
  }
  preview.kill('SIGTERM');
  setTimeout(() => preview.kill('SIGKILL'), 1500);
}
