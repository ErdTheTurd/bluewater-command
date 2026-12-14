import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  pw = require('/tmp/pw/node_modules/playwright');
}
const { chromium, devices } = pw;

const PORT = 4177;
const BASE = `http://127.0.0.1:${PORT}/bluewater-command/`;
const OUT = '/opt/cursor/artifacts';
const LOCAL = '/workspace/artifacts';

await mkdir(OUT, { recursive: true });
await mkdir(LOCAL, { recursive: true });

const preview = spawn(
  'npx',
  ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { cwd: '/workspace', stdio: ['ignore', 'pipe', 'pipe'] },
);

await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('preview timeout')), 25000);
  const onData = (d) => {
    const s = d.toString();
    if (s.includes('Local:') || s.includes(String(PORT))) {
      clearTimeout(t);
      resolve();
    }
  };
  preview.stdout.on('data', onData);
  preview.stderr.on('data', (d) => {
    process.stderr.write(d);
    onData(d);
  });
  preview.on('exit', (c) => reject(new Error(`preview exited ${c}`)));
});

await new Promise((r) => setTimeout(r, 500));

async function saveShot(page, name) {
  const outPath = path.join(OUT, name);
  await page.screenshot({ path: outPath, fullPage: false });
  await copyFile(outPath, path.join(LOCAL, name));
  console.log('saved', name);
}

const report = { desktop: {}, mobile: {}, errors: [] };

try {
  {
    const browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=swiftshader', '--no-sandbox'],
    });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') report.errors.push(m.text());
    });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await saveShot(page, 'desktop-menu.png');

    await page.locator('.seg-btn[data-diff="fleet"]').click();
    await page.locator('.seg-btn[data-q="high"]').click();
    await page.locator('#btn-start').click();
    await page.waitForTimeout(600);

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(900);
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(700);
    await page.keyboard.up('KeyD');
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    // Seed readable combat FX around the controlled unit
    await page.evaluate(() => {
      const w = window.__BWC.world();
      if (!w) return;
      const u = w.units.find((x) => x.id === w.controlId);
      if (!u) return;
      w.effects.push(
        { id: w.nextId++, kind: 'muzzle', x: u.x + Math.cos(u.angle) * 36, y: u.y + Math.sin(u.angle) * 36, angle: u.angle, life: 0.9, maxLife: 1.0, scale: 1.8, faction: u.faction },
        { id: w.nextId++, kind: 'splash', x: u.x + Math.cos(u.angle) * 110, y: u.y + Math.sin(u.angle) * 110, angle: 0, life: 1.2, maxLife: 1.2, scale: 1.8, faction: u.faction },
        { id: w.nextId++, kind: 'smoke', x: u.x - Math.cos(u.angle) * 50, y: u.y - Math.sin(u.angle) * 50, angle: 0, life: 3.0, maxLife: 3.0, scale: 1.5, faction: u.faction },
        { id: w.nextId++, kind: 'wake', x: u.x - Math.cos(u.angle) * 28, y: u.y - Math.sin(u.angle) * 28, angle: u.angle, life: 2.0, maxLife: 2.0, scale: 1.6, faction: u.faction },
      );
    });
    await page.waitForTimeout(250);
    await saveShot(page, 'desktop-play.png');

    await page.keyboard.press('Tab');
    await page.waitForTimeout(350);
    await page.keyboard.press('Tab');
    await page.waitForTimeout(350);
    await saveShot(page, 'desktop-jump.png');

    await page.keyboard.press('KeyM');
    await page.waitForTimeout(500);
    await saveShot(page, 'desktop-strategic.png');
    await page.keyboard.up('KeyW');

    const telemetry = await page.evaluate(() => {
      const w = window.__BWC.world();
      return {
        tick: w?.tick,
        units: w?.units.length,
        controlId: w?.controlId,
        strategic: w?.strategicView,
        factions: w?.factions.length,
        phase: w?.phase,
      };
    });
    report.desktop = { telemetry };
    await context.close();
    await browser.close();
  }

  {
    const browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=swiftshader', '--no-sandbox'],
    });
    const iPhone = devices['iPhone 12'];
    const context = await browser.newContext({ ...iPhone, hasTouch: true });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.errors.push(String(e)));

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await saveShot(page, 'mobile-menu.png');
    await page.locator('#btn-start').tap();
    await page.waitForTimeout(700);
    // Wake touch UI via a canvas tap, then use HUD buttons
    await page.locator('#game').tap({ position: { x: 80, y: 600 } });
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      const touch = document.getElementById('hud-touch');
      touch?.classList.remove('hidden');
    });
    await page.locator('#btn-jump').tap({ force: true });
    await page.waitForTimeout(300);
    await page.locator('#btn-map').tap({ force: true });
    await page.waitForTimeout(500);
    await saveShot(page, 'mobile-play.png');
    report.mobile = { ok: true };
    await context.close();
    await browser.close();
  }
} finally {
  try {
    preview.kill('SIGTERM');
  } catch {
    /* ignore */
  }
  setTimeout(() => process.exit(report.errors.length ? 1 : 0), 200);
}

console.log(JSON.stringify(report, null, 2));
if (report.errors.length) {
  console.error('page errors', report.errors);
  process.exit(1);
}
