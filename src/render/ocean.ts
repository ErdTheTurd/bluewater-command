import { MAP_H, MAP_W } from '../sim/constants';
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
  ctx.drawImage(terrain.sea, 0, 0, MAP_W, MAP_H);

  const pats = getPatterns(ctx, terrain);
  const vx0 = Math.max(0, view.x0);
  const vy0 = Math.max(0, view.y0);
  const vx1 = Math.min(MAP_W, view.x1);
  const vy1 = Math.min(MAP_H, view.y1);
  if (vx1 <= vx0 || vy1 <= vy0) return;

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
      (vx0 - L.vx * time) / L.k,
      (vy0 - L.vy * time) / L.k,
      (vx1 - vx0) / L.k,
      (vy1 - vy0) / L.k,
    );
    ctx.restore();
  }

  if (fancy && zoom > 0.5) drawGlints(ctx, view, time, zoom);
}

function drawGlints(ctx: CanvasRenderingContext2D, view: View, time: number, zoom: number): void {
  const cell = 64;
  const gx0 = Math.floor(Math.max(0, view.x0) / cell);
  const gy0 = Math.floor(Math.max(0, view.y0) / cell);
  const gx1 = Math.ceil(Math.min(MAP_W, view.x1) / cell);
  const gy1 = Math.ceil(Math.min(MAP_H, view.y1) / cell);
  ctx.lineCap = 'round';
  const w = 1.5 / zoom;
  ctx.lineWidth = w;
  for (let gy = gy0; gy < gy1; gy++) {
    for (let gx = gx0; gx < gx1; gx++) {
      const h1 = hash2(gx, gy, 71);
      if (h1 > 0.55) continue;
      const phase = hash2(gx, gy, 72) * 40;
      const speed = 0.7 + hash2(gx, gy, 73) * 1.1;
      const s = Math.sin(time * speed + phase);
      if (s < 0.82) continue;
      const a = ((s - 0.82) / 0.18) ** 1.5 * 0.85;
      const x = (gx + hash2(gx, gy, 74)) * cell;
      const y = (gy + hash2(gx, gy, 75)) * cell;
      const len = 3 + hash2(gx, gy, 76) * 4;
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
export function drawSurf(ctx: CanvasRenderingContext2D, a: IslandArt, time: number, zoom: number): void {
  const pulse = 0.5 + 0.5 * Math.sin(time * 0.9 + a.t.id * 1.3);
  const s = 1 / Math.max(zoom, 0.2);
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = `rgba(214,244,238,${0.1 + pulse * 0.05})`;
  ctx.lineWidth = (18 + pulse * 6) * Math.min(s, 2.2);
  ctx.stroke(a.path);
  ctx.strokeStyle = `rgba(226,248,242,${0.16 + pulse * 0.06})`;
  ctx.lineWidth = (9 + pulse * 3) * Math.min(s, 2.2);
  ctx.stroke(a.path);
  ctx.restore();
}

export function drawLand(
  ctx: CanvasRenderingContext2D,
  a: IslandArt,
  owner: string,
  time: number,
  zoom: number,
  strategicMix: number,
): void {
  ctx.save();
  ctx.clip(a.path);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(a.canvas, a.x0, a.y0, a.w, a.h);
  const tint = 0.1 + strategicMix * 0.42;
  ctx.globalAlpha = tint;
  ctx.fillStyle = owner;
  ctx.fillRect(a.x0, a.y0, a.w, a.h);
  ctx.globalAlpha = 1;
  // Territory rim in the owner's color, hugging the shore on the land side.
  const rim = (3.4 + strategicMix * 7) * Math.max(1, 0.7 / Math.max(zoom, 0.14)) ** 0.7;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = owner;
  ctx.globalAlpha = 0.5 + strategicMix * 0.35;
  ctx.lineWidth = rim * 2;
  ctx.stroke(a.path);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(20,34,28,0.28)';
  ctx.lineWidth = 4;
  ctx.stroke(a.path);
  ctx.restore();

  // Wet shoreline and breaking foam on the water edge.
  ctx.save();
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

export function inView(a: IslandArt, v: View, margin = 40): boolean {
  return !(
    a.t.bbox.x1 + margin < v.x0 ||
    a.t.bbox.x0 - margin > v.x1 ||
    a.t.bbox.y1 + margin < v.y0 ||
    a.t.bbox.y0 - margin > v.y1
  );
}

export { MAP_H, MAP_W };
