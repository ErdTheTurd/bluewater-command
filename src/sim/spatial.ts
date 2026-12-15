/**
 * Uniform-grid spatial hash for unit queries on the toroidal map.
 * Cell lookup expands to neighbour cells (including wrap neighbours).
 */

import { MAP_H, MAP_W } from './constants';
import { wrapCoord, wrapDelta1 } from './wrap';
import type { UnitState } from './types';

const CELL = 280;

export class SpatialHash {
  private cells = new Map<number, UnitState[]>();
  private readonly cols: number;
  private readonly rows: number;

  constructor(
    private readonly w = MAP_W,
    private readonly h = MAP_H,
    private readonly cell = CELL,
  ) {
    this.cols = Math.max(1, Math.ceil(w / cell));
    this.rows = Math.max(1, Math.ceil(h / cell));
  }

  clear(): void {
    this.cells.clear();
  }

  private key(cx: number, cy: number): number {
    const x = ((cx % this.cols) + this.cols) % this.cols;
    const y = ((cy % this.rows) + this.rows) % this.rows;
    return y * this.cols + x;
  }

  insert(u: UnitState): void {
    const cx = Math.floor(wrapCoord(u.x, this.w) / this.cell);
    const cy = Math.floor(wrapCoord(u.y, this.h) / this.cell);
    const k = this.key(cx, cy);
    let bucket = this.cells.get(k);
    if (!bucket) {
      bucket = [];
      this.cells.set(k, bucket);
    }
    bucket.push(u);
  }

  rebuild(units: readonly UnitState[]): void {
    this.clear();
    for (const u of units) {
      if (u.alive) this.insert(u);
    }
  }

  /** Collect alive units within `radius` of (x, y), using wrapped distance. */
  queryRadius(x: number, y: number, radius: number, out: UnitState[] = []): UnitState[] {
    out.length = 0;
    const r2 = radius * radius;
    const span = Math.ceil(radius / this.cell) + 1;
    const cx = Math.floor(wrapCoord(x, this.w) / this.cell);
    const cy = Math.floor(wrapCoord(y, this.h) / this.cell);
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const bucket = this.cells.get(this.key(cx + dx, cy + dy));
        if (!bucket) continue;
        for (const u of bucket) {
          if (!u.alive) continue;
          const wx = wrapDelta1(u.x - x, this.w);
          const wy = wrapDelta1(u.y - y, this.h);
          if (wx * wx + wy * wy <= r2) out.push(u);
        }
      }
    }
    return out;
  }
}

let shared: SpatialHash | null = null;

export function getSpatialHash(): SpatialHash {
  if (!shared) shared = new SpatialHash();
  return shared;
}
