/**
 * Toroidal (Asteroids-style) world math.
 * All positions live in [0, MAP_W) × [0, MAP_H). Crossing an edge continues
 * onto the opposite side with no teleport flash — callers wrap after motion
 * and use shortest-path deltas for distance, bearing, and collision.
 */

import { MAP_H, MAP_W } from './constants';
import type { Vec2 } from './types';

/** Wrap a scalar into [0, size). */
export function wrapCoord(v: number, size: number): number {
  const r = v % size;
  return r < 0 ? r + size : r;
}

/** Wrap a world point onto the map torus. */
export function wrapPos(x: number, y: number, w = MAP_W, h = MAP_H): Vec2 {
  return { x: wrapCoord(x, w), y: wrapCoord(y, h) };
}

/** Shortest signed delta on a circle of length `size` (result in [-size/2, size/2]). */
export function wrapDelta1(d: number, size: number): number {
  const half = size * 0.5;
  let r = d % size;
  if (r > half) r -= size;
  else if (r < -half) r += size;
  return r;
}

/** Shortest vector from (ax, ay) to (bx, by) on the torus. */
export function wrapDelta(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  w = MAP_W,
  h = MAP_H,
): Vec2 {
  return {
    x: wrapDelta1(bx - ax, w),
    y: wrapDelta1(by - ay, h),
  };
}

/** Euclidean distance using the wrapped shortest path. */
export function wrapDist(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  w = MAP_W,
  h = MAP_H,
): number {
  const d = wrapDelta(ax, ay, bx, by, w, h);
  return Math.hypot(d.x, d.y);
}

/** Bearing from A to B on the torus (atan2 of the shortest delta). */
export function wrapBearing(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  w = MAP_W,
  h = MAP_H,
): number {
  const d = wrapDelta(ax, ay, bx, by, w, h);
  return Math.atan2(d.y, d.x);
}

/** Squared wrapped distance (avoids hypot when only comparing). */
export function wrapDist2(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  w = MAP_W,
  h = MAP_H,
): number {
  const d = wrapDelta(ax, ay, bx, by, w, h);
  return d.x * d.x + d.y * d.y;
}

/**
 * Re-express (px, py) in the same image of the torus as the reference point,
 * so polygons that sit near or across a seam can be queried with ordinary
 * Euclidean point-in-poly / nearest-edge math.
 */
export function unwrapNear(
  px: number,
  py: number,
  refX: number,
  refY: number,
  w = MAP_W,
  h = MAP_H,
): Vec2 {
  return {
    x: refX + wrapDelta1(px - refX, w),
    y: refY + wrapDelta1(py - refY, h),
  };
}

/** Offset pairs used when drawing objects that sit near a wrap seam. */
export const WRAP_IMAGE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [MAP_W, 0],
  [-MAP_W, 0],
  [0, MAP_H],
  [0, -MAP_H],
  [MAP_W, MAP_H],
  [MAP_W, -MAP_H],
  [-MAP_W, MAP_H],
  [-MAP_W, -MAP_H],
];

/** Scratch for wrapDrawOffsets — copy ox/oy if you nest calls. */
const WRAP_OFF_SLOTS: Array<{ ox: number; oy: number }> = Array.from({ length: 9 }, () => ({
  ox: 0,
  oy: 0,
}));
const WRAP_OFF_VIEW: Array<{ ox: number; oy: number }> = [];

/**
 * Yield draw offsets where an axis-aligned box of half-extents (hx, hy)
 * centered at (x, y) intersects the view AABB. Always includes (0,0) when
 * the primary image is in view; otherwise may still return neighbor images.
 *
 * Returns a reused array — finish iterating before the next call (or copy ox/oy).
 */
export function wrapDrawOffsets(
  x: number,
  y: number,
  hx: number,
  hy: number,
  view: { x0: number; y0: number; x1: number; y1: number },
  w = MAP_W,
  h = MAP_H,
): Array<{ ox: number; oy: number }> {
  WRAP_OFF_VIEW.length = 0;
  const images: Array<readonly [number, number]> = [
    [0, 0],
    [w, 0],
    [-w, 0],
    [0, h],
    [0, -h],
    [w, h],
    [w, -h],
    [-w, h],
    [-w, -h],
  ];
  let n = 0;
  for (const [ox, oy] of images) {
    const cx = x + ox;
    const cy = y + oy;
    if (cx + hx < view.x0 || cx - hx > view.x1 || cy + hy < view.y0 || cy - hy > view.y1) continue;
    const slot = WRAP_OFF_SLOTS[n]!;
    slot.ox = ox;
    slot.oy = oy;
    WRAP_OFF_VIEW.push(slot);
    n++;
  }
  return WRAP_OFF_VIEW;
}

/** True when two AABBs overlap on the torus (using centres + half extents). */
export function wrapAabbOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  w = MAP_W,
  h = MAP_H,
): boolean {
  const dx = Math.abs(wrapDelta1(bx - ax, w));
  const dy = Math.abs(wrapDelta1(by - ay, h));
  return dx < (aw + bw) * 0.5 && dy < (ah + bh) * 0.5;
}
