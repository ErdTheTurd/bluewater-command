/**
 * Capture screenshots for conquest / neutrals / materials / landworks + FPS.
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
const PORT = 4193;
const BASE = `http://127.0.0.1:${PORT}/`;
const OUT = '/opt/cursor/artifacts';
const LOCAL = path.join(ROOT, 'artifacts');
const SEED = 42;

await mkdir(OUT, { recursive: true });
await mkdir(LOCAL, { recursive: true }).catch(() => {});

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
await new Promise((r) => setTimeout(r, 600));

async function save(page, name) {
  const dest = path.join(OUT, name);
  await page.screenshot({ path: dest, fullPage: false });
  try {
    await copyFile(dest, path.join(LOCAL, name));
  } catch {
    /* optional */
  }
  console.log('saved', dest);
}

let browser;
const report = { seed: SEED };
try {
  browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('PAGE ERR', m.text());
  });

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__BWC && window.__BWC.ready(), null, { timeout: 180000 });
  await page.evaluate(() => {
    window.__BWC.setQuality('high');
    const raw = localStorage.getItem('bwc_coins_v1');
    const s = raw ? JSON.parse(raw) : { coins: 0, icbmUses: 0, homing: 0, pathing: false, upgrades: {} };
    s.coins = Math.max(s.coins || 0, 5_000_000);
    s.upgrades = s.upgrades || {};
    s.upgrades.materialSand = 20;
    s.upgrades.materialRock = 20;
    s.upgrades.materialMetal = 20;
    s.upgrades.materialConcrete = 20;
    s.upgrades.materialWater = 20;
    localStorage.setItem('bwc_coins_v1', JSON.stringify(s));
  });

  await page.evaluate(() => window.__BWC.openShop());
  await page.waitForTimeout(800);
  // Scroll materials into view if needed.
  await page.evaluate(() => {
    const el = document.querySelector('#shop-panel, .shop, #shop');
    const sand = [...document.querySelectorAll('*')].find((n) =>
      /Soft fill for a natural beach/i.test(n.textContent || ''),
    );
    sand?.scrollIntoView?.({ block: 'center' });
    void el;
  });
  await page.waitForTimeout(400);
  await save(page, 'screenshot_materials_shop.png');
  await page.evaluate(() => document.getElementById('shop-close')?.click());
  await page.waitForTimeout(200);

  await page.evaluate((seed) => window.__BWC.start('fleet', seed), SEED);
  await page.waitForFunction(() => {
    const w = window.__BWC.world();
    return w && w.phase === 'playing';
  }, null, { timeout: 30000 });

  await page.waitForTimeout(3500);
  await page.waitForFunction(() => {
    const el = document.getElementById('fps-readout');
    const p = window.__BWC.perf && window.__BWC.perf();
    return el && /\d+\s*FPS/.test(el.textContent || '') && p && p.frameMs > 0;
  }, null, { timeout: 20000 });

  report.fpsBefore = await page.evaluate(() => document.getElementById('fps-readout')?.textContent);
  report.perfBefore = await page.evaluate(() => window.__BWC.perf());
  console.log('fps before', report.fpsBefore, report.perfBefore);
  await save(page, 'screenshot_fps_before.png');

  // Soldiers on an owned land island — zoom tight on garrison.
  const soldierFocus = await page.evaluate(() => {
    const w = window.__BWC.world();
    const land =
      w.territories.find(
        (t) => t.kind === 'land' && w.ownership[t.id] === w.playerFaction,
      ) ||
      w.territories.find(
        (t) =>
          (t.kind === 'land' || t.kind === 'port' || t.kind === 'airbase') &&
          w.ownership[t.id] === w.playerFaction,
      );
    if (!land) return null;
    const soldiers = w.units.filter(
      (u) => u.alive && u.kind === 'soldier' && u.homeTerritory === land.id,
    );
    const anchor = soldiers[0] || { x: land.depot.x, y: land.depot.y };
    window.__BWC.focus(anchor.x, anchor.y, 1.65);
    return {
      id: land.id,
      name: land.name,
      soldiers: soldiers.length,
      x: anchor.x,
      y: anchor.y,
    };
  });
  console.log('soldier focus', soldierFocus);
  await page.waitForTimeout(1000);
  await save(page, 'screenshot_soldiers_on_island.png');

  // Capture prompt.
  const captureInfo = await page.evaluate(() => {
    const w = window.__BWC.world();
    const target = w.territories.find(
      (t) =>
        (t.kind === 'land' || t.kind === 'port') &&
        w.ownership[t.id] !== w.playerFaction,
    );
    if (!target) return { ok: false };
    for (const u of w.units) {
      if (u.homeTerritory === target.id) u.alive = false;
      if (
        u.alive &&
        u.faction !== w.playerFaction &&
        Math.hypot(u.x - target.depot.x, u.y - target.depot.y) < 240
      ) {
        u.alive = false;
      }
    }
    w.units = w.units.filter((u) => u.alive);
    let tank = w.units.find((u) => u.alive && u.faction === 0 && u.kind === 'tank');
    if (!tank) tank = w.units.find((u) => u.alive && u.faction === 0 && u.branch !== 'air');
    if (tank) {
      tank.x = target.depot.x;
      tank.y = target.depot.y;
      w.controlId = tank.id;
    }
    window.__BWC.focus(target.depot.x, target.depot.y, 1.2);
    return { ok: true, name: target.name, id: target.id, owner: w.ownership[target.id] };
  });
  console.log('capture setup', captureInfo);
  await page.waitForFunction(() => window.__BWC.world()?.capturePromptId >= 0, null, {
    timeout: 8000,
  });
  await page.waitForTimeout(600);
  report.capturePrompt = await page.evaluate(
    () => document.getElementById('capture-prompt')?.textContent,
  );
  console.log('capture prompt', report.capturePrompt);
  await save(page, 'screenshot_capture_prompt.png');

  // Neutral island — move tank away so capture prompt clears, then focus a small cay.
  const neutralInfo = await page.evaluate(() => {
    const w = window.__BWC.world();
    const tank = w.units.find((u) => u.id === w.controlId);
    if (tank) {
      tank.x = 50;
      tank.y = 50;
    }
    w.capturePromptId = -1;
    // Prefer a compact neutral land away from the prior capture target.
    const neutrals = w.territories.filter(
      (t) => w.ownership[t.id] === -1 && t.kind === 'land',
    );
    neutrals.sort((a, b) => a.w ?? a.bbox.x1 - a.bbox.x0 - (b.bbox.x1 - b.bbox.x0));
    const n =
      neutrals.find((t) => /Keys|Atoll|Downs|March|Barrens|Copper|Ash|Moss|Salt/i.test(t.name)) ||
      neutrals[0];
    if (!n) return null;
    const soldiers = w.units.filter(
      (u) => u.alive && u.kind === 'soldier' && u.homeTerritory === n.id,
    );
    const ax = soldiers[0]?.x ?? n.depot.x;
    const ay = soldiers[0]?.y ?? n.depot.y;
    window.__BWC.focus(ax, ay, 1.35);
    return {
      name: n.name,
      soldiers: soldiers.length,
      count: neutrals.length,
      x: ax,
      y: ay,
    };
  });
  console.log('neutral', neutralInfo);
  await page.waitForTimeout(900);
  await save(page, 'screenshot_neutral_island.png');

  // Grow + new island side by side.
  const landInfo = await page.evaluate(() => {
    const w = window.__BWC.world();
    w.materials = { sand: 40, rock: 40, metal: 40, concrete: 40, water: 40 };
    const land =
      w.territories.find(
        (t) =>
          t.kind === 'land' &&
          w.ownership[t.id] === w.playerFaction &&
          (t.growthCount || 0) < 3,
      ) ||
      w.territories.find(
        (t) =>
          (t.kind === 'land' || t.kind === 'port') &&
          w.ownership[t.id] === w.playerFaction &&
          (t.growthCount || 0) < 3,
      );
    if (!land) return { ok: false, reason: 'no land' };
    const u =
      w.units.find((x) => x.alive && x.faction === 0 && x.kind === 'destroyer') ||
      w.units.find((x) => x.alive && x.faction === 0);
    if (u) w.controlId = u.id;

    const ang = land.dockAngle;
    const gx = land.quay.x + Math.cos(ang) * 55;
    const gy = land.quay.y + Math.sin(ang) * 55;
    const grow = window.__BWC.queue({ k: 'growLand', territoryId: land.id, x: gx, y: gy });

    let nx = 0;
    let ny = 0;
    let found = false;
    for (let r = 700; r <= 1800 && !found; r += 80) {
      for (let a = 0; a < Math.PI * 2; a += 0.25) {
        const x = land.depot.x + Math.cos(a) * r;
        const y = land.depot.y + Math.sin(a) * r;
        const hit = w.territories.some((t) => {
          if (t.kind === 'sea') return false;
          return Math.hypot(t.depot.x - x, t.depot.y - y) < 450;
        });
        if (!hit) {
          nx = x;
          ny = y;
          found = true;
          break;
        }
      }
    }
    const neu = found
      ? window.__BWC.queue({ k: 'newIsland', x: nx, y: ny })
      : { ok: false, message: 'no open sea' };

    return {
      ok: true,
      land: land.name,
      grow,
      neu,
      nx,
      ny,
      depot: { x: land.depot.x, y: land.depot.y },
      growthCount: land.growthCount,
      built: w.builtIslands,
    };
  });
  console.log('landworks queued', landInfo);
  // Wait for sim to apply cmds + rebake (a few frames).
  await page.waitForTimeout(1500);
  const after = await page.evaluate((info) => {
    const w = window.__BWC.world();
    const grown = w.territories.find((t) => t.name === info.land);
    const cay = w.territories[w.territories.length - 1];
    const midX = info.found === false ? grown.depot.x : (grown.depot.x + (info.nx || grown.depot.x)) / 2;
    const midY =
      info.nx != null ? (grown.depot.y + info.ny) / 2 : grown.depot.y;
    // Frame both: grown shore + new cay.
    window.__BWC.focus(
      info.nx ? (grown.depot.x + info.nx) / 2 : grown.depot.x,
      info.ny ? (grown.depot.y + info.ny) / 2 : grown.depot.y,
      0.55,
    );
    return {
      growthCount: grown?.growthCount,
      built: w.builtIslands,
      cay: cay?.name,
      cayId: cay?.id,
      message: w.message,
      midX,
      midY,
    };
  }, landInfo);
  console.log('landworks after', after);
  report.landInfo = { ...landInfo, after };
  await page.waitForTimeout(800);
  await save(page, 'screenshot_grown_and_new_island.png');

  await page.waitForTimeout(2000);
  report.fpsAfter = await page.evaluate(() => document.getElementById('fps-readout')?.textContent);
  report.perfAfter = await page.evaluate(() => window.__BWC.perf());
  console.log('fps after', report.fpsAfter, report.perfAfter);
  await save(page, 'screenshot_fps_after.png');

  await writeFile(path.join(OUT, 'feature-shots-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  try {
    if (browser) await browser.close();
  } catch {
    /* ignore */
  }
  preview.kill('SIGTERM');
}
