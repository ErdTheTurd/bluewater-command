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
  // medium is far cheaper than high and looks identical at tactical zoom.
  ctx.imageSmoothingQuality = zoom < 0.45 ? 'low' : 'medium';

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
  // Coarser cells when zoomed out — same sparkle density on screen, fewer strokes.
  const cell = zoom > 0.9 ? 64 : zoom > 0.65 ? 80 : 112;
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
      // Hash by wrapped cell so glints match across the seam.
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
      const tw = Math.max(0.8, w);
      // fillRect glints — same sparkle, avoids stroke() in software canvases.
      ctx.globalAlpha = a;
      ctx.fillStyle = '#fffff8';
      ctx.fillRect(x - len, y - tw * 0.5, len * 2, tw);
      ctx.globalAlpha = a * 0.5;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - tw * 0.5, y - len * 0.7, tw, len * 1.4);
    }
  }
  ctx.globalAlpha = 1;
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
  // Theater map / mid zoom: foam rings are costly Path2D strokes — one pulse stroke is enough.
  if (zoom < 0.35) return;
  const pulse = 0.5 + 0.5 * Math.sin(time * 0.9 + a.t.id * 1.3);
  const s = 1 / Math.max(zoom, 0.2);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = `rgba(220,246,240,${0.14 + pulse * 0.07})`;
  ctx.lineWidth = (12 + pulse * 5) * Math.min(s, 2.2);
  ctx.stroke(a.path);
  ctx.restore();
}

/** Owner-tinted island body with static rims; dashed foam stroke stays live. */
const landBodyCache = new Map<string, HTMLCanvasElement>();

function getLandBody(a: IslandArt, owner: string, strategicMix: number, zoom: number): HTMLCanvasElement {
  const mixBucket = Math.round(strategicMix * 8);
  const zoomBucket = Math.round(zoom * 4);
  const key = `${a.t.id}|${owner}|${mixBucket}|${zoomBucket}`;
  let c = landBodyCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = a.canvas.width;
  c.height = a.canvas.height;
  const g = c.getContext('2d')!;
  const sx = a.canvas.width / a.w;
  const sy = a.canvas.height / a.h;
  g.setTransform(sx, 0, 0, sy, -a.x0 * sx, -a.y0 * sy);
  g.imageSmoothingEnabled = true;
  g.drawImage(a.canvas, a.x0, a.y0, a.w, a.h);
  g.save();
  g.clip(a.path);
  g.globalAlpha = 0.1 + strategicMix * 0.42;
  g.fillStyle = owner;
  g.fillRect(a.x0, a.y0, a.w, a.h);
  g.restore();
  const rim = (3.4 + strategicMix * 7) * Math.max(1, 0.7 / Math.max(zoom, 0.14)) ** 0.7;
  g.lineJoin = 'round';
  g.strokeStyle = owner;
  g.globalAlpha = 0.5 + strategicMix * 0.35;
  g.lineWidth = rim * 2;
  g.stroke(a.path);
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(20,34,28,0.28)';
  g.lineWidth = 4;
  g.stroke(a.path);
  g.strokeStyle = 'rgba(238,248,244,0.85)';
  g.lineWidth = 1.7;
  g.stroke(a.path);
  // Bake the soft outer foam that used to be the animated dash.
  g.strokeStyle = 'rgba(244,252,250,0.45)';
  g.lineWidth = 3.4;
  g.stroke(a.path);
  if (landBodyCache.size > 120) landBodyCache.clear();
  landBodyCache.set(key, c);
  return c;
}

export function drawLand(
  ctx: CanvasRenderingContext2D,
  a: IslandArt,
  owner: string,
  time: number,
  zoom: number,
  strategicMix: number,
  ox = 0,
  oy = 0,
): void {
  ctx.save();
  ctx.translate(ox, oy);

  // Full-theater pass: fill + single owner rim. Same colors, far fewer strokes.
  if (strategicMix > 0.72 || zoom < 0.22) {
    ctx.imageSmoothingEnabled = zoom > 0.12;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(a.canvas, a.x0, a.y0, a.w, a.h);
    ctx.globalAlpha = 0.1 + strategicMix * 0.42;
    ctx.fillStyle = owner;
    ctx.fill(a.path);
    ctx.globalAlpha = 0.5 + strategicMix * 0.35;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = owner;
    ctx.lineWidth = (3.4 + strategicMix * 7) * Math.max(1, 0.7 / Math.max(zoom, 0.14)) ** 0.7 * 2;
    ctx.stroke(a.path);
    ctx.globalAlpha = 1;
    ctx.restore();
    return;
  }

  // Tactical: blit cached tinted body + static rims (foam dash baked as solid rim).
  const body = getLandBody(a, owner, strategicMix, zoom);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(body, a.x0, a.y0, a.w, a.h);
  // Soft breathing highlight without Path2D stroke: cheap alpha pulse on the rim
  // is already in the surf pass; skip the animated dash stroke here.
  void time;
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

/** Draw offsets for an island that may sit across a seam. */
export function islandDrawOffsets(a: IslandArt, v: View, margin = 40): Array<{ ox: number; oy: number }> {
  const cx = (a.t.bbox.x0 + a.t.bbox.x1) * 0.5;
  const cy = (a.t.bbox.y0 + a.t.bbox.y1) * 0.5;
  const hx = (a.t.bbox.x1 - a.t.bbox.x0) * 0.5 + margin;
  const hy = (a.t.bbox.y1 - a.t.bbox.y0) * 0.5 + margin;
  return wrapDrawOffsets(cx, cy, hx, hy, v);
}

export { MAP_H, MAP_W };
