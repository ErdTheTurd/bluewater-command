import { MAP_H, MAP_W, UNIT_STATS } from '../sim/constants';
import { wrapDist } from '../sim/wrap';
import type { WorldState } from '../sim/types';
import { cosmeticFor } from './cosmetics';
import type { View } from './ocean';

interface Pt {
  x: number;
  y: number;
  t: number;
}

interface Trail {
  pts: Pt[];
  air: boolean;
  beam: number;
  speed: number;
  boost: boolean;
  faction: number;
  tank: boolean;
}

const trails = new Map<number, Trail>();

const SEA_LIFE = 3.2;
const AIR_LIFE = 2.4;
const TANK_LIFE = 4.5;

const BEAM: Record<string, number> = {
  destroyer: 11.5,
  frigate: 8.6,
  cruiser: 14,
  carrier: 30,
  amphib: 22,
};

export function clearTrails(): void {
  trails.clear();
}

const seenScratch = new Set<number>();

export function updateTrails(world: WorldState): void {
  const now = world.time;
  seenScratch.clear();
  for (const u of world.units) {
    if (!u.alive || u.kind === 'soldier') continue;
    if (u.branch === 'land' && (u.embarkedOn > 0 || !cosmeticFor('tankTrail', u.faction))) continue;
    seenScratch.add(u.id);
    const stats = UNIT_STATS[u.kind];
    const sp = Math.hypot(u.vx, u.vy);
    let tr = trails.get(u.id);
    if (!tr) {
      tr = { pts: [], air: u.branch === 'air', beam: BEAM[u.kind] ?? 8, speed: 0, boost: false, faction: u.faction, tank: u.branch === 'land' };
      trails.set(u.id, tr);
    }
    tr.speed = sp / stats.maxSpeed;
    tr.faction = u.faction;
    tr.boost = u.branch === 'air' && sp > stats.maxSpeed * 1.05;
    const back = u.branch === 'air' ? 15 : u.branch === 'land' ? stats.length * 0.45 : stats.length * 0.42;
    const x = u.x - Math.cos(u.angle) * back;
    const y = u.y - Math.sin(u.angle) * back;
    const last = tr.pts[tr.pts.length - 1];
    const moving = u.branch === 'air' ? sp > 30 : sp > 8;
    if (moving && last && wrapDist(last.x, last.y, x, y) > Math.min(MAP_W, MAP_H) * 0.25) {
      // Seam wrap would draw a ribbon across the whole map — start a fresh trail.
      tr.pts.length = 0;
    }
    if (moving && (!last || wrapDist(last.x, last.y, x, y) > 6)) tr.pts.push({ x, y, t: now });
  }
  for (const [id, tr] of trails) {
    const life = tr.air ? AIR_LIFE : tr.tank ? TANK_LIFE : SEA_LIFE;
    while (tr.pts.length && now - tr.pts[0]!.t > life) tr.pts.shift();
    // No length cap — matches pre-perf look for long wakes/ribbons.
    if (!seenScratch.has(id) && tr.pts.length === 0) trails.delete(id);
    else if (!seenScratch.has(id)) tr.speed = 0;
  }
}

function ribbon(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  now: number,
  life: number,
  w0: number,
  w1: number,
  rgb: string,
  alpha: number,
): void {
  if (pts.length < 2) return;
  const left: Array<[number, number]> = [];
  const right: Array<[number, number]> = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    // Skip drawing across a wrap gap (should already be cleared on update).
    if (wrapDist(a.x, a.y, b.x, b.y) > Math.min(MAP_W, MAP_H) * 0.2) continue;
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    const age = Math.min(1, (now - p.t) / life);
    const w = (w0 + (w1 - w0) * age) / 2;
    left.push([p.x - dy * w, p.y + dx * w]);
    right.push([p.x + dy * w, p.y - dx * w]);
  }
  const first = pts[pts.length - 1]!;
  const last = pts[0]!;
  const g = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.45})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(left[0]![0], left[0]![1]);
  for (let i = 1; i < left.length; i++) ctx.lineTo(left[i]![0], left[i]![1]);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i]![0], right[i]![1]);
  ctx.closePath();
  ctx.fill();
}

/** Two narrow ribbons offset to either side of the track line. */
function twinRibbon(
  ctx: CanvasRenderingContext2D,
  tr: Trail,
  now: number,
  life: number,
  offset: number,
  width: number,
  rgb: string,
  alpha: number,
): void {
  for (const side of [-1, 1]) {
    const pts: Pt[] = [];
    const src = tr.pts;
    for (let i = 0; i < src.length; i++) {
      const p = src[i]!;
      const a = src[Math.max(0, i - 1)]!;
      const b = src[Math.min(src.length - 1, i + 1)]!;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l;
      dy /= l;
      pts.push({ x: p.x - dy * offset * side, y: p.y + dx * offset * side, t: p.t });
    }
    ribbon(ctx, pts, now, life, width, width * 1.3, rgb, alpha);
  }
}

function trailInView(pts: Pt[], view: View | undefined, pad: number): boolean {
  if (!view) return true;
  const x0 = view.x0 - pad;
  const x1 = view.x1 + pad;
  const y0 = view.y0 - pad;
  const y1 = view.y1 + pad;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) return true;
  }
  return false;
}

export function drawWakes(ctx: CanvasRenderingContext2D, now: number, view?: View): void {
  for (const tr of trails.values()) {
    if (tr.air || tr.tank || tr.pts.length < 2) continue;
    if (!trailInView(tr.pts, view, tr.beam * 3 + 40)) continue;
    const s = Math.min(1, 0.35 + tr.speed * 0.8);
    const c = cosmeticFor('shipTrail', tr.faction);
    if (c?.id === 'wake-foam') {
      ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.8, tr.beam * 2.9, c.rgb, 0.42 * s);
      ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.36, tr.beam * 1.0, '250,255,253', 0.5 * s);
    } else if (c?.id === 'wake-twin') {
      twinRibbon(ctx, tr, now, SEA_LIFE, tr.beam * 0.32, tr.beam * 0.34, c.rgb, 0.5 * s);
      ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.5, tr.beam * 2.0, '232,250,246', 0.16 * s);
    } else if (c?.id === 'wake-teal') {
      ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.55, tr.beam * 2.3, c.rgb, 0.36 * s);
      ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.28, tr.beam * 0.8, '226,248,242', 0.42 * s);
    } else {
      ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.55, tr.beam * 2.3, '232,250,246', 0.34 * s);
      ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.28, tr.beam * 0.8, '246,254,252', 0.46 * s);
    }
  }
}

/** Tank track marks or dust, only for your tanks when a track cosmetic is equipped. */
export function drawTankTrails(ctx: CanvasRenderingContext2D, now: number, view?: View): void {
  for (const tr of trails.values()) {
    if (!tr.tank || tr.pts.length < 2) continue;
    if (!trailInView(tr.pts, view, tr.beam * 3 + 30)) continue;
    const c = cosmeticFor('tankTrail', tr.faction);
    if (!c) continue;
    const s = Math.min(1, 0.4 + tr.speed * 0.7);
    if (c.id === 'tank-dust') {
      ribbon(ctx, tr.pts, now, TANK_LIFE, tr.beam * 0.9, tr.beam * 2.4, c.rgb, 0.3 * s);
    } else {
      twinRibbon(ctx, tr, now, TANK_LIFE, tr.beam * 0.42, tr.beam * 0.36, c.rgb, (c.id === 'tank-mud' ? 0.42 : 0.34) * s);
    }
  }
}

export function drawContrails(ctx: CanvasRenderingContext2D, now: number, view?: View): void {
  for (const tr of trails.values()) {
    if (!tr.air || tr.pts.length < 2) continue;
    if (!trailInView(tr.pts, view, 40)) continue;
    const boost = tr.boost ? 1.45 : 1;
    const c = cosmeticFor('jetTrail', tr.faction);
    if (c) {
      ribbon(ctx, tr.pts, now, AIR_LIFE, 2.2 * boost, 9 * boost, c.rgb, c.id === 'jet-grey' ? 0.42 : 0.55);
      ribbon(ctx, tr.pts, now, AIR_LIFE, 0.9, 3.4, c.rgb, 0.5);
      continue;
    }
    ribbon(ctx, tr.pts, now, AIR_LIFE, 2.2 * boost, 9 * boost, '240,246,250', 0.55);
    ribbon(ctx, tr.pts, now, AIR_LIFE, 0.9, 3.4, '255,255,255', 0.5);
  }
}
