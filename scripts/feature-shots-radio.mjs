/**
 * Screenshots: human team radio, autodrive reply, help all- cmds, FPS.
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
const PORT = 4198;
const BASE = `http://127.0.0.1:${PORT}/`;
const OUT = '/opt/cursor/artifacts';
const LOCAL = path.join(ROOT, 'artifacts');
const SEED = 66;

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

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__BWC && window.__BWC.ready(), null, { timeout: 180000 });
  await page.evaluate(() => window.__BWC.setQuality('high'));

  await page.evaluate(() => window.__BWC.openHelp());
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.help-row')].find((n) =>
      /all-nuke/i.test(n.textContent || ''),
    );
    row?.scrollIntoView?.({ block: 'center' });
  });
  await page.waitForTimeout(250);
  report.shots.push(await save(page, 'radio-help-all-commands.png'));
  await page.evaluate(() => {
    document.querySelector('#help-close')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  await page.evaluate((seed) => window.__BWC.start('fleet', seed), SEED);
  await page.waitForFunction(() => window.__BWC.world()?.phase === 'playing', null, {
    timeout: 30000,
  });
  await page.waitForTimeout(1200);

  const radio = await page.evaluate(async () => {
    const w = window.__BWC.world();
    const me = w.units.find((u) => u.id === w.controlId);
    const buddy = w.units.find(
      (u) => u.alive && u.faction === me.faction && u.id !== me.id && u.kind !== 'soldier',
    );
    const land = w.territories.find(
      (t) => (t.kind === 'land' || t.kind === 'port') && w.ownership[t.id] !== me.faction,
    );
    if (!buddy || !land || !me) return { ok: false };
    window.__BWC.queue({ k: 'autodrive', on: true });
    // Put autodrive on the buddy specifically after the control unit gets sticky from queue.
    await new Promise((r) => setTimeout(r, 120));
    buddy.autoDrive = true;
    // Human keeps manual control: clear auto on the controlled hull for the shot.
    me.autoDrive = false;
    w.factions[me.faction].autoDrive = true;

    const msg = `I need help at ${land.name}. Please capture it if you can.`;
    window.__BWC.queue({ k: 'teamRadio', text: msg });
    window.__BWC.focus((me.x + buddy.x) / 2, (me.y + buddy.y) / 2, 0.55);

    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 40));
      if (w.comms.some((c) => c.unitId === buddy.id)) break;
    }
    return {
      ok: true,
      place: land.name,
      human: msg,
      lines: w.comms.filter((c) => c.faction === me.faction).map((c) => `${c.name}: ${c.text}`),
      radioVisible: !document.getElementById('team-comms')?.classList.contains('empty'),
      buddyAuto: !!buddy.autoDrive,
      meGod: !!me.godMode,
      buddyGod: !!buddy.godMode,
    };
  });
  report.radio = radio;
  console.log('radio', radio);
  await page.waitForTimeout(700);
  report.shots.push(await save(page, 'radio-human-and-autodrive-reply.png'));

  await page.waitForTimeout(2000);
  await page.waitForFunction(() => {
    const el = document.getElementById('fps-readout');
    return el && /\d+\s*FPS/.test(el.textContent || '');
  }, null, { timeout: 15000 }).catch(() => {});
  report.fps = await page.evaluate(() => document.getElementById('fps-readout')?.textContent);
  report.perf = await page.evaluate(() => window.__BWC.perf());
  console.log('fps', report.fps, report.perf);
  report.shots.push(await save(page, 'radio-fps.png'));

  await writeFile(path.join(OUT, 'radio-shots.json'), JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
  preview.kill('SIGTERM');
}
