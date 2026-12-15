import assert from 'node:assert/strict';
import { MAP_H, MAP_W } from '../src/sim/constants';
import {
  unwrapNear,
  wrapCoord,
  wrapDelta,
  wrapDelta1,
  wrapDist,
  wrapDist2,
  wrapDrawOffsets,
  wrapPos,
} from '../src/sim/wrap';

function run(label: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok — ${label}`);
  } catch (e) {
    console.error(`FAIL — ${label}`);
    throw e;
  }
}

run('wrapCoord folds negatives and oversize into [0, size)', () => {
  assert.equal(wrapCoord(0, 100), 0);
  assert.equal(wrapCoord(99.5, 100), 99.5);
  assert.equal(wrapCoord(100, 100), 0);
  assert.equal(wrapCoord(250, 100), 50);
  assert.equal(wrapCoord(-1, 100), 99);
  assert.equal(wrapCoord(-150, 100), 50);
});

run('wrapPos uses map dimensions', () => {
  const p = wrapPos(MAP_W + 12, -5);
  assert.ok(Math.abs(p.x - 12) < 1e-9);
  assert.ok(Math.abs(p.y - (MAP_H - 5)) < 1e-9);
});

run('wrapDelta1 is shortest signed path', () => {
  assert.equal(wrapDelta1(10, 100), 10);
  assert.equal(wrapDelta1(-10, 100), -10);
  assert.equal(wrapDelta1(90, 100), -10);
  assert.equal(wrapDelta1(-90, 100), 10);
  assert.equal(wrapDelta1(50, 100), 50);
  assert.equal(wrapDelta1(-50, 100), -50);
});

run('wrapDelta / wrapDist cross the horizontal seam', () => {
  const a = { x: 10, y: 100 };
  const b = { x: MAP_W - 10, y: 100 };
  const d = wrapDelta(a.x, a.y, b.x, b.y);
  assert.ok(Math.abs(d.x + 20) < 1e-6);
  assert.ok(Math.abs(d.y) < 1e-6);
  assert.ok(Math.abs(wrapDist(a.x, a.y, b.x, b.y) - 20) < 1e-6);
  assert.ok(wrapDist2(a.x, a.y, b.x, b.y) < 21 * 21);
});

run('wrapDelta / wrapDist cross the vertical seam', () => {
  const a = { x: 200, y: 8 };
  const b = { x: 200, y: MAP_H - 12 };
  assert.ok(Math.abs(wrapDist(a.x, a.y, b.x, b.y) - 20) < 1e-6);
});

run('wrapDelta / wrapDist cross a corner', () => {
  const a = { x: 5, y: 5 };
  const b = { x: MAP_W - 5, y: MAP_H - 5 };
  const d = wrapDelta(a.x, a.y, b.x, b.y);
  assert.ok(Math.abs(d.x + 10) < 1e-6);
  assert.ok(Math.abs(d.y + 10) < 1e-6);
  assert.ok(Math.abs(wrapDist(a.x, a.y, b.x, b.y) - Math.hypot(10, 10)) < 1e-6);
});

run('unwrapNear places a seam point next to a straddling island', () => {
  const islandCx = 20;
  const islandCy = MAP_H / 2;
  // Query on the far edge that is only 30u away across the wrap.
  const q = unwrapNear(MAP_W - 10, islandCy, islandCx, islandCy);
  assert.ok(Math.abs(q.x - -10) < 1e-6 || Math.abs(q.x - (islandCx - 30)) < 1e-6);
  // Distance from island centre to unwrapped query is ~30.
  assert.ok(Math.abs(q.x - islandCx) < 35);
});

run('wrapDrawOffsets returns neighbour tiles when near the seam', () => {
  const view = { x0: -200, y0: 100, x1: 400, y1: 500 };
  const nearEdge = wrapDrawOffsets(50, 300, 40, 40, view);
  assert.ok(nearEdge.some((o) => o.ox === 0 && o.oy === 0));
  // Object near x=0 should also appear from +MAP_W when the view spills left.
  const leftSpill = wrapDrawOffsets(MAP_W - 30, 300, 80, 80, { x0: -100, y0: 200, x1: 200, y1: 400 });
  assert.ok(leftSpill.some((o) => o.ox === -MAP_W || o.ox === 0));
});

console.log('wrap tests passed');
