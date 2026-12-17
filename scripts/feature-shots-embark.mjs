/**
 * Screenshots: jet on carrier, enemy CIWS, tanks aboard, jet on runway, FPS.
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
const PORT = 4196;
const BASE = `http://127.0.0.1:${PORT}/`;
const OUT = '/opt/cursor/artifacts';
const SEED = 42;

await mkdir(OUT, { recursive: true });

const preview = spawn(
  'npx',
  ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', 'preview'],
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
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__BWC && window.__BWC.ready(), null, { timeout: 180000 });
  await page.evaluate(() => window.__BWC.setQuality('high'));
  await page.evaluate((seed) => window.__BWC.start('fleet', seed), SEED);
  await page.waitForFunction(() => window.__BWC.world()?.phase === 'playing', null, {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);

  // —— Jet parked on friendly carrier ——
  const carrierShot = await page.evaluate(() => {
    const w = window.__BWC.world();
    const port = w.territories.find((t) => t.kind === 'port' && w.ownership[t.id] === 0);
    let carrier = w.units.find((u) => u.alive && u.faction === 0 && u.kind === 'carrier');
    if (!carrier) {
      // Spawn one near the home pier via god teleport of an existing ship is awkward;
      // reuse any sea unit spot by converting through create is unavailable — move a destroyer
      // and treat as visual only? Prefer finding fleet carrier from seed.
      carrier = w.units.find((u) => u.alive && u.kind === 'carrier' && u.faction === 0);
    }
    if (!carrier && port) {
      // Soft place: move a frigate aside; screenshots need a carrier — find any friendly sea and skip.
      return { ok: false, reason: 'no carrier' };
    }
    const jet =
      w.units.find((u) => u.alive && u.faction === 0 && u.kind === 'fighter') ||
      w.units.find((u) => u.alive && u.kind === 'fighter');
    if (!carrier || !jet) return { ok: false, reason: 'missing units' };
    carrier.x = port.dock.x;
    carrier.y = port.dock.y;
    carrier.vx = 0;
    carrier.vy = 0;
    carrier.angle = port.dockAngle + Math.PI;
    jet.faction = 0;
    jet.embarkedOn = carrier.id;
    jet.runwayId = -1;
    jet.landingProgress = 1;
    jet.fuel = 60;
    jet.ammo = jet.maxAmmo;
    jet.hp = jet.maxHp;
    jet.vx = 0;
    jet.vy = 0;
    const along = -20;
    const side = -6;
    const ca = Math.cos(carrier.angle);
    const sa = Math.sin(carrier.angle);
    jet.x = carrier.x + ca * along - sa * side;
    jet.y = carrier.y + sa * along + ca * side;
    jet.angle = carrier.angle - 0.18;
    carrier.cargo = 1;
    w.controlId = jet.id;
    window.__BWC.focus(carrier.x, carrier.y, 1.35);
    return { ok: true, cx: carrier.x, cy: carrier.y, jet: jet.name, carrier: carrier.name };
  });
  report.carrier = carrierShot;
  await page.waitForTimeout(700);
  await save(page, 'embark-jet-on-carrier.png');

  // —— Enemy carrier CIWS ——
  const ciwsShot = await page.evaluate(() => {
    const w = window.__BWC.world();
    const foe = w.units.find((u) => u.alive && u.kind === 'carrier' && u.faction !== 0) ||
      w.units.find((u) => u.alive && u.kind === 'destroyer' && u.faction !== 0);
    // Place an enemy carrier in open water and hover a player jet.
    let carrier = w.units.find((u) => u.alive && u.kind === 'carrier' && u.faction !== 0);
    if (!carrier) {
      carrier = w.units.find((u) => u.alive && u.kind === 'carrier');
      if (carrier) carrier.faction = 1;
    }
    const jet = w.units.find((u) => u.alive && u.kind === 'fighter' && u.faction === 0);
    if (!carrier || !jet) return { ok: false };
    carrier.x = 2400;
    carrier.y = 2400;
    carrier.vx = 0;
    carrier.vy = 0;
    carrier.embarkedOn = 0;
    jet.embarkedOn = 0;
    jet.runwayId = -1;
    jet.landingProgress = 0;
    jet.x = carrier.x + 25;
    jet.y = carrier.y + 8;
    jet.vx = 40;
    jet.vy = 10;
    w.controlId = jet.id;
    // Seed a few CIWS shells for the visual.
    for (let i = 0; i < 4; i++) {
      const a = Math.atan2(jet.y - carrier.y, jet.x - carrier.x) + (i - 1.5) * 0.05;
      w.projectiles.push({
        id: w.nextId++,
        ownerId: carrier.id,
        faction: carrier.faction,
        x: carrier.x + Math.cos(a) * 30,
        y: carrier.y + Math.sin(a) * 30,
        vx: Math.cos(a) * 480,
        vy: Math.sin(a) * 480,
        life: 0.5,
        damage: 16,
        kind: 'shell',
        homing: true,
        pathing: false,
        turnRate: 3,
        targetId: jet.id,
        blast: 0,
        ownerBranch: 'aa',
      });
      w.effects.push({
        id: w.nextId++,
        kind: 'muzzle',
        x: carrier.x + Math.cos(a) * 22,
        y: carrier.y + Math.sin(a) * 22,
        angle: a,
        life: 0.15,
        maxLife: 0.15,
        scale: 1.1,
        faction: carrier.faction,
      });
    }
    window.__BWC.focus(carrier.x, carrier.y, 1.4);
    return { ok: true, carrier: carrier.name, jet: jet.name };
  });
  report.ciws = ciwsShot;
  await page.waitForTimeout(500);
  await save(page, 'embark-enemy-carrier-ciws.png');

  // —— Tanks loaded on a docked ship ——
  const tankShot = await page.evaluate(() => {
    const w = window.__BWC.world();
    const port = w.territories.find((t) => t.kind === 'port' && w.ownership[t.id] === 0);
    const ship =
      w.units.find((u) => u.alive && u.faction === 0 && u.kind === 'cruiser') ||
      w.units.find((u) => u.alive && u.faction === 0 && u.branch === 'sea');
    const tanks = w.units.filter((u) => u.alive && u.faction === 0 && u.kind === 'tank').slice(0, 2);
    if (!port || !ship || tanks.length < 1) return { ok: false };
    ship.x = port.dock.x;
    ship.y = port.dock.y;
    ship.angle = port.dockAngle;
    ship.vx = 0;
    ship.vy = 0;
    tanks.forEach((t, i) => {
      t.embarkedOn = ship.id;
      t.sinkTimer = 0;
      t.vx = 0;
      t.vy = 0;
      const L = 70;
      const along = -20 + i * 18;
      const side = i % 2 === 0 ? -6 : 6;
      const ca = Math.cos(ship.angle);
      const sa = Math.sin(ship.angle);
      t.x = ship.x + ca * along - sa * side;
      t.y = ship.y + sa * along + ca * side;
      t.angle = ship.angle;
    });
    ship.cargo = tanks.length;
    w.controlId = ship.id;
    window.__BWC.focus(ship.x, ship.y, 1.25);
    return { ok: true, ship: ship.name, tanks: tanks.length };
  });
  report.tanks = tankShot;
  await page.waitForTimeout(600);
  await save(page, 'embark-tanks-on-ship.png');

  // —— Jet parked on island runway ——
  const runwayShot = await page.evaluate(() => {
    const w = window.__BWC.world();
    const field =
      w.territories.find((t) => t.kind === 'airbase' && t.hasRunway && w.ownership[t.id] === 0) ||
      w.territories.find((t) => t.hasRunway && w.ownership[t.id] === 0);
    const jet = w.units.find((u) => u.alive && u.faction === 0 && u.kind === 'fighter');
    if (!field || !jet) return { ok: false };
    w.ownership[field.id] = 0;
    jet.embarkedOn = 0;
    jet.runwayId = field.id;
    jet.landingProgress = 1;
    jet.fuel = 60;
    jet.ammo = jet.maxAmmo;
    jet.hp = jet.maxHp;
    jet.vx = 0;
    jet.vy = 0;
    const along = -30;
    const side = field.kind === 'airbase' ? 18 : -52;
    const ca = Math.cos(field.axis);
    const sa = Math.sin(field.axis);
    jet.x = field.depot.x + ca * along - sa * side;
    jet.y = field.depot.y + sa * along + ca * side;
    jet.angle = field.axis;
    w.controlId = jet.id;
    window.__BWC.focus(jet.x, jet.y, 1.45);
    return { ok: true, field: field.name, jet: jet.name };
  });
  report.runway = runwayShot;
  await page.waitForTimeout(700);
  await save(page, 'embark-jet-on-runway.png');

  // —— FPS sample ——
  await page.waitForTimeout(2500);
  const perf = await page.evaluate(() => window.__BWC.perf());
  report.perf = perf;
  await page.evaluate(() => {
    const w = window.__BWC.world();
    const me = w.units.find((u) => u.id === w.controlId) || w.units.find((u) => u.alive && u.faction === 0);
    if (me) window.__BWC.focus(me.x, me.y, 0.55);
  });
  await page.waitForTimeout(400);
  await save(page, 'embark-fps.png');

  await writeFile(path.join(OUT, 'embark-shots.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
  preview.kill('SIGTERM');
}
