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
const fail = (msg) => report.errors.push(msg);

const ready = (page) =>
  page.waitForFunction(() => window.__BWC && window.__BWC.ready(), null, { timeout: 60000 });

try {
  {
    const browser = await chromium.launch({ headless: true, args: ['--use-gl=swiftshader', '--no-sandbox'] });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (e) => fail(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') fail(m.text());
    });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await ready(page);
    await page.waitForTimeout(2500);
    await saveShot(page, 'desktop-menu.png');

    await page.locator('#diff button[data-diff="fleet"]').click();
    await page.locator('#btn-start').click();
    await page.waitForTimeout(1500);

    await page.keyboard.down('KeyW');
    await page.mouse.move(900, 300);
    await page.mouse.down();
    let shots = 0;
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(200);
      shots = Math.max(shots, await page.evaluate(() => window.__BWC.world().projectiles.length));
    }
    await page.mouse.up();
    if (shots === 0) fail('holding fire spawned no projectiles');
    await saveShot(page, 'desktop-play.png');

    await page.keyboard.press('Tab');
    await page.waitForTimeout(600);
    await saveShot(page, 'desktop-jump.png');

    await page.keyboard.press('KeyM');
    await page.waitForTimeout(1600);
    await saveShot(page, 'desktop-strategic.png');
    await page.keyboard.up('KeyW');

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await saveShot(page, 'desktop-pause.png');

    const telemetry = await page.evaluate(() => {
      const w = window.__BWC.world();
      return { tick: w?.tick, units: w?.units.length, strategic: w?.strategicView, factions: w?.factions.length, phase: w?.phase };
    });
    if (!telemetry.tick || telemetry.tick < 60) fail('simulation did not advance');
    report.desktop = { telemetry };
    await context.close();
    await browser.close();
  }

  {
    const browser = await chromium.launch({ headless: true, args: ['--use-gl=swiftshader', '--no-sandbox'] });
    const context = await browser.newContext({ ...devices['iPhone 12'] });
    const page = await context.newPage();
    page.on('pageerror', (e) => fail(String(e)));

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await ready(page);
    await page.waitForTimeout(2500);
    await saveShot(page, 'mobile-menu.png');
    await page.locator('#btn-start').tap();
    await page.waitForTimeout(1500);
    await page.locator('#btn-fire').tap();
    await page.waitForTimeout(1500);
    await saveShot(page, 'mobile-play.png');
    await page.locator('#btn-map').tap();
    await page.waitForTimeout(1800);
    const strategic = await page.evaluate(() => window.__BWC.world().strategicView);
    if (!strategic) fail('touch map button did not open the theater map');
    await saveShot(page, 'mobile-strategic.png');
    report.mobile = { strategic };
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
