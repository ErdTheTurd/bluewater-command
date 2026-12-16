/**
 * Screenshots: autodrive capture, team radio, help all- commands, FPS.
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
const LOCAL = path.join(ROOT, 'artifacts');
const SEED = 55;

await mkdir(OUT, { recursive: true });
await mkdir(LOCAL, { recursive: true }).catch(() => {});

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
  try {
    await copyFile(dest, path.join(LOCAL, name));
  } catch {
    /* optional */
  }
  console.log('saved', dest);
  return dest;
}

let browser;
const report = { seed: SEED, shots: [] };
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
  await page.evaluate(() => window.__BWC.setQuality('high'));

  // Help panel with all- commands
  await page.evaluate(() => window.__BWC.openHelp());
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.help-row')].find((n) =>
      /all-god-mode|all-auto-drive|all-nuke/i.test(n.textContent || ''),
    );
    row?.scrollIntoView?.({ block: 'center' });
  });
  await page.waitForTimeout(300);
  report.shots.push(await save(page, 'autodrive-help-all-commands.png'));
  await page.evaluate(() => {
    document.querySelector('#help-close')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await page.waitForTimeout(200);

  await page.evaluate((seed) => window.__BWC.start('fleet', seed), SEED);
  await page.waitForFunction(() => window.__BWC.world()?.phase === 'playing', null, {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);

  // Stage a clear island capture under autodrive + force a radio line.
  const captureInfo = await page.evaluate(async () => {
    const w = window.__BWC.world();
    const meFac = w.playerFaction;
    const land = w.territories.find(
      (t) => (t.kind === 'land' || t.kind === 'port') && w.ownership[t.id] !== meFac,
    );
    if (!land) return { ok: false, reason: 'no land' };
    for (const u of w.units) {
      if (u.homeTerritory === land.id) u.alive = false;
    }
    w.units = w.units.filter((u) => u.alive);
    let tank = w.units.find((u) => u.alive && u.faction === meFac && u.kind === 'tank');
    if (!tank) {
      tank = w.units.find((u) => u.alive && u.faction === meFac && u.kind !== 'soldier');
    }
    if (!tank) return { ok: false, reason: 'no unit' };
    tank.x = land.depot.x;
    tank.y = land.depot.y;
    w.controlId = tank.id;
    window.__BWC.focus(tank.x, tank.y, 1.15);
    window.__BWC.queue({ k: 'autodrive', on: true });
    // Wait for queue flush + capture step.
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 50));
      if (w.ownership[land.id] === meFac) break;
    }
    return {
      ok: true,
      tid: land.id,
      name: land.name,
      owned: w.ownership[land.id] === meFac,
      auto: !!tank.autoDrive,
      chips: document.getElementById('power-chips')?.textContent || '',
      comms: (w.comms || []).filter((c) => c.faction === meFac).map((c) => c.text),
      radioVisible: !document.getElementById('team-comms')?.classList.contains('empty'),
    };
  });
  report.capture = captureInfo;
  console.log('capture', captureInfo);
  await page.waitForTimeout(800);
  report.shots.push(await save(page, 'autodrive-capture-land.png'));

  // Ensure team radio panel has lines for the shot.
  await page.evaluate(() => {
    const w = window.__BWC.world();
    const u = w.units.find((x) => x.id === w.controlId) || w.units.find((x) => x.faction === w.playerFaction);
    if (!u) return;
    w.comms.push({
      id: w.nextId++,
      faction: w.playerFaction,
      unitId: u.id,
      name: u.name,
      text: 'I claimed this island. A fresh garrison is moving in.',
      time: w.time,
    });
    w.comms.push({
      id: w.nextId++,
      faction: w.playerFaction,
      unitId: u.id,
      name: u.name,
      text: 'I am clearing soldiers nearby. Call if you can join the attack.',
      time: w.time,
    });
    w.message = `${u.name}: I claimed this island. A fresh garrison is moving in.`;
    w.messageT = 3;
  });
  await page.waitForTimeout(600);
  report.shots.push(await save(page, 'autodrive-team-comms.png'));

  // FPS readout after a short warm period.
  await page.waitForTimeout(2500);
  await page.waitForFunction(() => {
    const el = document.getElementById('fps-readout');
    return el && /\d+\s*FPS/.test(el.textContent || '');
  }, null, { timeout: 20000 }).catch(() => {});
  const fpsText = await page.evaluate(() => document.getElementById('fps-readout')?.textContent);
  const perf = await page.evaluate(() => window.__BWC.perf());
  report.fps = fpsText;
  report.perf = perf;
  console.log('fps', fpsText, perf);
  report.shots.push(await save(page, 'autodrive-fps.png'));

  await writeFile(path.join(OUT, 'autodrive-shots.json'), JSON.stringify(report, null, 2));
  console.log('report', report);
} finally {
  if (browser) await browser.close();
  preview.kill('SIGTERM');
}
