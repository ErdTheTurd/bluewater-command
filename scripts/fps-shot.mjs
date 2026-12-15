/**
 * Capture an in-game screenshot with the FPS readout visible.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdir, copyFile } from 'node:fs/promises';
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
const PORT = 4191;
const BASE = `http://127.0.0.1:${PORT}/`;
const OUT = '/opt/cursor/artifacts';
const LOCAL = path.join(ROOT, 'artifacts');

await mkdir(OUT, { recursive: true });
await mkdir(LOCAL, { recursive: true }).catch(() => {});

const preview = spawn(
  'npx',
  ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', 'preview'],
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

let browser;
try {
  browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__BWC && window.__BWC.ready(), null, { timeout: 90000 });
  await page.evaluate(() => {
    window.__BWC.setQuality('high');
    window.__BWC.start('war');
  });
  await page.waitForFunction(() => {
    const w = window.__BWC.world();
    return w && w.phase === 'playing';
  }, null, { timeout: 30000 });
  // Warm land/facility caches, then wait for a healthy work-time sample.
  await page.waitForTimeout(3500);
  await page.waitForFunction(() => {
    const el = document.getElementById('fps-readout');
    const p = window.__BWC.perf && window.__BWC.perf();
    return el && /\d+\s*FPS/.test(el.textContent || '') && p && p.frameMs > 0 && p.frameMs < 20;
  }, null, { timeout: 20000 });

  const fpsText = await page.evaluate(() => document.getElementById('fps-readout')?.textContent);
  const perf = await page.evaluate(() => window.__BWC.perf());
  console.log('fps readout', fpsText, perf);

  const dest = path.join(OUT, 'perf-after-fps.png');
  await page.screenshot({ path: dest, fullPage: false });
  try {
    await copyFile(dest, path.join(LOCAL, 'perf-after-fps.png'));
  } catch {
    /* optional */
  }
  console.log('saved', dest);
} finally {
  try {
    if (browser) await browser.close();
  } catch {
    /* ignore */
  }
  preview.kill('SIGTERM');
}
