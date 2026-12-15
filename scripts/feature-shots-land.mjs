/**
 * Retake grown+new island and FPS-after shots with a proper open-sea search.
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
const PORT = 4194;
const BASE = `http://127.0.0.1:${PORT}/`;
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
    if (s.includes('Local:') || s.includes(String(PORT))) {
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

let browser;
const report = {};
try {
  browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__BWC && window.__BWC.ready(), null, { timeout: 180000 });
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
  await page.waitForTimeout(2500);

  const landInfo = await page.evaluate(async () => {
    const w = window.__BWC.world();
    w.materials = { sand: 40, rock: 40, metal: 40, concrete: 40, water: 40 };
    const land = w.territories.find(
      (t) => t.kind === 'land' && w.ownership[t.id] === w.playerFaction,
    );
    const u =
      w.units.find((x) => x.alive && x.faction === 0 && x.kind === 'destroyer') ||
      w.units.find((x) => x.alive && x.faction === 0);
    if (u) w.controlId = u.id;

    const ang = land.dockAngle;
    const gx = land.quay.x + Math.cos(ang) * 55;
    const gy = land.quay.y + Math.sin(ang) * 55;
    window.__BWC.queue({ k: 'growLand', territoryId: land.id, x: gx, y: gy });

    // Wait for a few animation frames so the queued grow applies.
    await new Promise((r) => setTimeout(r, 400));

    // Probe open sea with increasing radius; accept the first spot that sticks.
    let nx = 0;
    let ny = 0;
    let builtOk = false;
    const before = w.builtIslands;
    outer: for (let r = 520; r <= 2400; r += 60) {
      for (let a = 0; a < Math.PI * 2; a += 0.2) {
        const x = land.depot.x + Math.cos(a) * r;
        const y = land.depot.y + Math.sin(a) * r;
        // Cheap reject: too close to any depot.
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
          builtOk = true;
          break outer;
        }
      }
    }

    const cay = w.territories[w.territories.length - 1];
    window.__BWC.focus(
      builtOk ? (land.depot.x + nx) / 2 : land.depot.x,
      builtOk ? (land.depot.y + ny) / 2 : land.depot.y,
      0.52,
    );

    return {
      land: land.name,
      growthCount: land.growthCount,
      built: w.builtIslands,
      builtOk,
      nx,
      ny,
      cay: cay?.name,
      cayId: cay?.id,
      message: w.message,
      depot: { ...land.depot },
    };
  });

  console.log('landworks', landInfo);
  report.landInfo = landInfo;
  await page.waitForTimeout(1000);
  await save(page, 'screenshot_grown_and_new_island_v2.png');

  // Zoom back to a normal combat view for a fair FPS-after sample.
  await page.evaluate(() => {
    const w = window.__BWC.world();
    const land = w.territories.find(
      (t) => t.kind === 'land' && w.ownership[t.id] === w.playerFaction,
    );
    window.__BWC.focus(land.depot.x, land.depot.y, 1.05);
  });
  await page.waitForTimeout(3500);
  await page.waitForFunction(() => {
    const p = window.__BWC.perf();
    return p && p.frameMs > 0 && p.frameMs < 80;
  }, null, { timeout: 15000 }).catch(() => {});

  report.fpsAfter = await page.evaluate(() => document.getElementById('fps-readout')?.textContent);
  report.perfAfter = await page.evaluate(() => window.__BWC.perf());
  console.log('fps after', report.fpsAfter, report.perfAfter);
  await save(page, 'screenshot_fps_after_v2.png');

  await writeFile(path.join(OUT, 'feature-shots-land-report.json'), JSON.stringify(report, null, 2));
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
