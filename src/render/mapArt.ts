import type { TerritoryDef, WorldState } from '../sim/types';
import { isLandKind } from '../sim/map';
import { MAP_H, MAP_W } from '../sim/constants';
import { drawContourEllipse, hatchFill, inkStroke, variableInkLoop, wobblePoly } from './ink';
import { P } from './palette';

let mapCache: HTMLCanvasElement | null = null;
let mapCacheKey = '';

export function invalidateMapCache(): void {
  mapCache = null;
  mapCacheKey = '';
}

export function getMapCanvas(world: WorldState): HTMLCanvasElement {
  const key = world.ownership.join(',') + '|' + world.territories.length;
  if (mapCache && mapCacheKey === key) return mapCache;

  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = Math.round(1200 * (MAP_H / MAP_W));
  const ctx = c.getContext('2d')!;
  const sx = c.width / MAP_W;
  const sy = c.height / MAP_H;

  // Deep water base with subtle ink grain
  ctx.fillStyle = P.seaDeep;
  ctx.fillRect(0, 0, c.width, c.height);
  const grain = ctx.getImageData(0, 0, c.width, c.height);
  for (let y = 0; y < c.height; y += 2) {
    for (let x = 0; x < c.width; x += 2) {
      const n = hash(x, y) * 14 - 7;
      const i = (y * c.width + x) * 4;
      grain.data[i] = Math.max(0, Math.min(255, grain.data[i]! + n));
      grain.data[i + 1] = Math.max(0, Math.min(255, grain.data[i + 1]! + n));
      grain.data[i + 2] = Math.max(0, Math.min(255, grain.data[i + 2]! + n * 0.6));
    }
  }
  ctx.putImageData(grain, 0, 0);

  // Chart graticule
  inkStroke(ctx, P.seaLight, 0.8, 0.22);
  ctx.beginPath();
  for (let x = 0; x < MAP_W; x += 200) {
    ctx.moveTo(x * sx, 0);
    ctx.lineTo(x * sx, c.height);
  }
  for (let y = 0; y < MAP_H; y += 200) {
    ctx.moveTo(0, y * sy);
    ctx.lineTo(c.width, y * sy);
  }
  ctx.stroke();

  // Bathymetric contours — denser, more readable at tactical zoom
  for (let i = 0; i < 28; i++) {
    const cx = (hash(i, 1) * MAP_W) * sx;
    const cy = (hash(i, 2) * MAP_H) * sy;
    const rx = (140 + hash(i, 3) * 520) * sx;
    const ry = (100 + hash(i, 4) * 380) * sy;
    drawContourEllipse(
      ctx,
      cx,
      cy,
      rx,
      ry,
      i + 20,
      i % 3 === 0 ? P.shallows : i % 2 === 0 ? P.seaMid : P.seaLight,
      0.42,
    );
  }

  // Shallows near land
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    const pts = t.poly.map((p) => ({ x: p.x * sx, y: p.y * sy }));
    ctx.save();
    wobblePoly(ctx, expandPoly(pts, 14), 1.5, t.id + 3);
    ctx.fillStyle = P.shallows;
    ctx.globalAlpha = 0.45;
    ctx.fill();
    ctx.restore();
  }

  // Sea zones — faint ownership wash
  for (const t of world.territories) {
    if (t.kind !== 'sea') continue;
    const owner = world.factions[world.ownership[t.id]!];
    if (!owner) continue;
    const pts = t.poly.map((p) => ({ x: p.x * sx, y: p.y * sy }));
    ctx.save();
    wobblePoly(ctx, pts, 2, t.id);
    ctx.fillStyle = owner.color;
    ctx.globalAlpha = 0.07;
    ctx.fill();
    inkStroke(ctx, P.inkFaint, 1, 0.2);
    ctx.stroke();
    ctx.restore();
  }

  // Land masses
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    drawLand(ctx, world, t, sx, sy);
  }

  // Chart frame ticks
  inkStroke(ctx, P.inkSoft, 1.2, 0.35);
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);

  mapCache = c;
  mapCacheKey = key;
  return c;
}

function drawLand(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  t: TerritoryDef,
  sx: number,
  sy: number,
): void {
  const pts = t.poly.map((p) => ({ x: p.x * sx, y: p.y * sy }));
  const owner = world.factions[world.ownership[t.id]!];
  const fill = t.kind === 'airbase' ? P.sand : t.kind === 'port' ? P.sandShadow : P.grass;

  ctx.save();
  wobblePoly(ctx, pts, 1.1, t.id + 7);
  ctx.fillStyle = fill;
  ctx.fill();
  // Ownership tint
  if (owner) {
    ctx.fillStyle = owner.color;
    ctx.globalAlpha = 0.28;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Hatch
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  wobblePoly(ctx, pts, 1.1, t.id + 7);
  ctx.clip();
  hatchFill(ctx, minX, minY, maxX - minX, maxY - minY, 6, 0.16, 0.4 + (t.id % 5) * 0.08);
  ctx.restore();

  variableInkLoop(ctx, pts, 1.9, P.ink, 0.92, t.id + 9);

  // Facility marks
  const dx = t.depot.x * sx;
  const dy = t.depot.y * sy;
  inkStroke(ctx, P.ink, 1.3, 0.85);
  if (t.kind === 'port') {
    ctx.beginPath();
    ctx.moveTo(dx - 5, dy);
    ctx.lineTo(dx + 5, dy);
    ctx.moveTo(dx, dy - 4);
    ctx.lineTo(dx, dy + 6);
    ctx.stroke();
    ctx.strokeRect(dx - 7, dy - 2, 8, 5);
  } else if (t.kind === 'airbase') {
    ctx.beginPath();
    ctx.moveTo(dx - 8, dy);
    ctx.lineTo(dx + 8, dy);
    ctx.moveTo(dx - 3, dy - 5);
    ctx.lineTo(dx + 5, dy + 4);
    ctx.stroke();
  }
}

function expandPoly(pts: Array<{ x: number; y: number }>, amt: number) {
  // Simple centroid inflate
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  return pts.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / len) * amt, y: p.y + (dy / len) * amt };
  });
}

function hash(i: number, s: number): number {
  const n = Math.imul(i + s * 17, 1597334677);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function drawTerritoryLabels(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  worldToScreen: (x: number, y: number) => { x: number; y: number },
  zoom: number,
): void {
  if (zoom < 0.35) {
    ctx.font = '600 11px "Barlow Condensed", sans-serif';
  } else if (zoom < 0.7) {
    ctx.font = '600 12px "Barlow Condensed", sans-serif';
  } else {
    return; // tactical view — labels clutter
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const t of world.territories) {
    let cx = 0;
    let cy = 0;
    for (const p of t.poly) {
      cx += p.x;
      cy += p.y;
    }
    cx /= t.poly.length;
    cy /= t.poly.length;
    const s = worldToScreen(cx, cy);
    ctx.fillStyle = P.paper;
    ctx.globalAlpha = 0.75;
    const w = ctx.measureText(t.name).width + 8;
    ctx.fillRect(s.x - w / 2, s.y - 7, w, 14);
    ctx.globalAlpha = 1;
    ctx.fillStyle = P.ink;
    ctx.fillText(t.name, s.x, s.y);
  }
}
