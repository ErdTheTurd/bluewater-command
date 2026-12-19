import { MAP_H, MAP_W } from '../sim/constants';
import { WRAP_IMAGE_OFFSETS, wrapDrawOffsets } from '../sim/wrap';
import { hash2 } from './noise';
import type { IslandArt, Terrain } from './terrain';

export interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface PatternCache {
  ctx: CanvasRenderingContext2D;
  patterns: CanvasPattern[];
}
let patterns: PatternCache | null = null;

function getPatterns(ctx: CanvasRenderingContext2D, terrain: Terrain): CanvasPattern[] {
  if (patterns && patterns.ctx === ctx) return patterns.patterns;
  const list = terrain.waves.map((w) => ctx.createPattern(w, 'repeat')!);
  patterns = { ctx, patterns: list };
  return list;
}

/** Draw the cached sea, tiling across the view so wrap seams stay continuous. */
export function drawOcean(
  ctx: CanvasRenderingContext2D,
  terrain: Terrain,
  view: View,
  time: number,
  zoom: number,
  fancy: boolean,
): void {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (const [ox, oy] of WRAP_IMAGE_OFFSETS) {
    if (ox + MAP_W < view.x0 || ox > view.x1 || oy + MAP_H < view.y0 || oy > view.y1) continue;
    ctx.drawImage(terrain.sea, ox, oy, MAP_W, MAP_H);
  }

  const pats = getPatterns(ctx, terrain);
  const fade = Math.min(1, Math.max(0, (zoom - 0.3) / 0.6)) * 0.9 + 0.1;
  const layers = fancy
    ? [
        { k: 1.7, vx: 9, vy: 4, a: 0.075 },
        { k: 1.05, vx: -5, vy: 7, a: 0.045 },
      ]
    : [{ k: 1.5, vx: 6, vy: 3, a: 0.06 }];
  for (let i = 0; i < layers.length; i++) {
    const L = layers[i]!;
    ctx.save();
    ctx.globalAlpha = L.a * fade;
    ctx.translate(L.vx * time, L.vy * time);
    ctx.scale(L.k, L.k);
    ctx.fillStyle = pats[i]!;
    ctx.fillRect(
      (view.x0 - L.vx * time) / L.k,
      (view.y0 - L.vy * time) / L.k,
      (view.x1 - view.x0) / L.k,
      (view.y1 - view.y0) / L.k,
    );
    ctx.restore();
  }

  if (fancy && zoom > 0.5) drawGlints(ctx, view, time, zoom);
}

function drawGlints(ctx: CanvasRenderingContext2D, view: View, time: number, zoom: number): void {
  const cell = 64;
  const gx0 = Math.floor(view.x0 / cell) - 1;
  const gy0 = Math.floor(view.y0 / cell) - 1;
  const gx1 = Math.ceil(view.x1 / cell) + 1;
  const gy1 = Math.ceil(view.y1 / cell) + 1;
  const cols = Math.ceil(MAP_W / cell);
  const rows = Math.ceil(MAP_H / cell);
  ctx.lineCap = 'round';
  const w = 1.5 / zoom;
  ctx.lineWidth = w;
  for (let gy = gy0; gy < gy1; gy++) {
    for (let gx = gx0; gx < gx1; gx++) {
      const hx = ((gx % cols) + cols) % cols;
      const hy = ((gy % rows) + rows) % rows;
      const h1 = hash2(hx, hy, 71);
      if (h1 > 0.55) continue;
      const phase = hash2(hx, hy, 72) * 40;
      const speed = 0.7 + hash2(hx, hy, 73) * 1.1;
      const s = Math.sin(time * speed + phase);
      if (s < 0.82) continue;
      const a = ((s - 0.82) / 0.18) ** 1.5 * 0.85;
      const x = (gx + hash2(hx, hy, 74)) * cell;
      const y = (gy + hash2(hx, hy, 75)) * cell;
      const len = 3 + hash2(hx, hy, 76) * 4;
      ctx.strokeStyle = `rgba(255,255,248,${a})`;
      ctx.beginPath();
      ctx.moveTo(x - len, y + 0.6);
      ctx.lineTo(x + len, y - 0.6);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${a * 0.5})`;
      ctx.beginPath();
      ctx.moveTo(x, y - len * 0.7);
      ctx.lineTo(x, y + len * 0.7);
      ctx.stroke();
    }
  }
}

/** Soft surf under the land edge. Call before drawing the island raster. */
export function drawSurf(
  ctx: CanvasRenderingContext2D,
  a: IslandArt,
  time: number,
  zoom: number,
  ox = 0,
  oy = 0,
): void {
  const pulse = 0.5 + 0.5 * Math.sin(time * 0.9 + a.t.id * 1.3);
  const s = 1 / Math.max(zoom, 0.2);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.lineJoin = 'round';
  if (zoom < 0.22) {
    // One thin halo at theater zoom — same color language, far less stroke work.
    ctx.strokeStyle = `rgba(214,244,238,${0.14 + pulse * 0.04})`;
    ctx.lineWidth = 10 * Math.min(s, 2.2);
    ctx.stroke(a.path);
  } else {
    ctx.strokeStyle = `rgba(214,244,238,${0.1 + pulse * 0.05})`;
    ctx.lineWidth = (18 + pulse * 6) * Math.min(s, 2.2);
    ctx.stroke(a.path);
    ctx.strokeStyle = `rgba(226,248,242,${0.16 + pulse * 0.06})`;
    ctx.lineWidth = (9 + pulse * 3) * Math.min(s, 2.2);
    ctx.stroke(a.path);
  }
  ctx.restore();
}

/**
 * Draw land as before the perf PR: coast-clipped raster + owner tint + rims.
 * Canvases are transparent outside the path, so far/strategic draws can skip the
 * clip (and the dash pass, which is invisible at theater zoom) without sand AABBs.
 */
export function drawLand(
  ctx: CanvasRenderingContext2D,
  a: IslandArt,
  owner: string | CanvasPattern,
  time: number,
  zoom: number,
  strategicMix: number,
  ox = 0,
  oy = 0,
): void {
  // Dash + multi-stroke coasts are unpaid work below ~0.22 — pixels are sub-hairline.
  const far = zoom < 0.22 || strategicMix > 0.6;
  ctx.save();
  ctx.translate(ox, oy);
  if (!far) ctx.clip(a.path);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(a.canvas, a.x0, a.y0, a.w, a.h);
  // Subtle ownership wash — chart-like rim, not a flat faction blob.
  const tint = far ? 0.12 + strategicMix * 0.12 : 0.1 + strategicMix * 0.42;
  ctx.globalAlpha = tint;
  ctx.fillStyle = owner;
  if (far) {
    ctx.fill(a.path);
  } else {
    ctx.fillRect(a.x0, a.y0, a.w, a.h);
  }
  ctx.globalAlpha = 1;
  const rim = (3.4 + strategicMix * (far ? 3 : 7)) * Math.max(1, 0.7 / Math.max(zoom, 0.14)) ** 0.7;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = owner;
  ctx.globalAlpha = far ? 0.45 + strategicMix * 0.2 : 0.5 + strategicMix * 0.35;
  ctx.lineWidth = far ? Math.min(rim * 1.4, 10) : rim * 2;
  ctx.stroke(a.path);
  if (!far) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(20,34,28,0.28)';
    ctx.lineWidth = 4;
    ctx.stroke(a.path);
  }
  ctx.restore();

  if (far) return;

  ctx.save();
  ctx.translate(ox, oy);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(238,248,244,0.85)';
  ctx.lineWidth = 1.7;
  ctx.stroke(a.path);
  ctx.strokeStyle = 'rgba(244,252,250,0.55)';
  ctx.lineWidth = 3.4;
  ctx.setLineDash([16, 11, 5, 13]);
  ctx.lineDashOffset = -time * 5 + a.t.id * 40;
  ctx.stroke(a.path);
  ctx.restore();
}

/** True when any wrap image of the island bbox intersects the view. */
export function inView(a: IslandArt, v: View, margin = 40): boolean {
  const cx = (a.t.bbox.x0 + a.t.bbox.x1) * 0.5;
  const cy = (a.t.bbox.y0 + a.t.bbox.y1) * 0.5;
  const hx = (a.t.bbox.x1 - a.t.bbox.x0) * 0.5 + margin;
  const hy = (a.t.bbox.y1 - a.t.bbox.y0) * 0.5 + margin;
  return wrapDrawOffsets(cx, cy, hx, hy, v).length > 0;
}

/** Draw offsets for an island that may sit across a seam. Pad for surf glow. */
export function islandDrawOffsets(a: IslandArt, v: View, margin = 40): Array<{ ox: number; oy: number }> {
  const surfPad = 28;
  const cx = (a.t.bbox.x0 + a.t.bbox.x1) * 0.5;
  const cy = (a.t.bbox.y0 + a.t.bbox.y1) * 0.5;
  const hx = (a.t.bbox.x1 - a.t.bbox.x0) * 0.5 + margin + surfPad;
  const hy = (a.t.bbox.y1 - a.t.bbox.y0) * 0.5 + margin + surfPad;
  return wrapDrawOffsets(cx, cy, hx, hy, v);
}

export { MAP_H, MAP_W };
