import { MAP_H, MAP_W, UNIT_STATS } from '../sim/constants';
import { wrapDist } from '../sim/wrap';
import type { WorldState } from '../sim/types';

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
}

const trails = new Map<number, Trail>();

const SEA_LIFE = 3.2;
const AIR_LIFE = 2.4;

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
    if (!u.alive || u.branch === 'land') continue;
    seenScratch.add(u.id);
    const stats = UNIT_STATS[u.kind];
    const sp = Math.hypot(u.vx, u.vy);
    let tr = trails.get(u.id);
    if (!tr) {
      tr = { pts: [], air: u.branch === 'air', beam: BEAM[u.kind] ?? 8, speed: 0, boost: false };
      trails.set(u.id, tr);
    }
    tr.speed = sp / stats.maxSpeed;
    tr.boost = u.branch === 'air' && sp > stats.maxSpeed * 1.05;
    const back = u.branch === 'air' ? 15 : stats.length * 0.42;
    const x = u.x - Math.cos(u.angle) * back;
    const y = u.y - Math.sin(u.angle) * back;
    const last = tr.pts[tr.pts.length - 1];
    const moving = u.branch === 'air' ? sp > 30 : sp > 10;
    if (moving && last && wrapDist(last.x, last.y, x, y) > Math.min(MAP_W, MAP_H) * 0.25) {
      // Seam wrap would draw a ribbon across the whole map — start a fresh trail.
      tr.pts.length = 0;
    }
    if (moving && (!last || wrapDist(last.x, last.y, x, y) > 6)) tr.pts.push({ x, y, t: now });
  }
  for (const [id, tr] of trails) {
    const life = tr.air ? AIR_LIFE : SEA_LIFE;
    while (tr.pts.length && now - tr.pts[0]!.t > life) tr.pts.shift();
    // Cap ribbon length so late-game fleets cannot balloon GPU fill cost.
    const cap = tr.air ? 28 : 36;
    if (tr.pts.length > cap) tr.pts.splice(0, tr.pts.length - cap);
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

export function drawWakes(ctx: CanvasRenderingContext2D, now: number): void {
  for (const tr of trails.values()) {
    if (tr.air || tr.pts.length < 2) continue;
    const s = Math.min(1, 0.35 + tr.speed * 0.8);
    ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.55, tr.beam * 2.3, '232,250,246', 0.34 * s);
    ribbon(ctx, tr.pts, now, SEA_LIFE, tr.beam * 0.28, tr.beam * 0.8, '246,254,252', 0.46 * s);
  }
}

export function drawContrails(ctx: CanvasRenderingContext2D, now: number): void {
  for (const tr of trails.values()) {
    if (!tr.air || tr.pts.length < 2) continue;
    const boost = tr.boost ? 1.45 : 1;
    ribbon(ctx, tr.pts, now, AIR_LIFE, 2.2 * boost, 9 * boost, '240,246,250', 0.55);
    ribbon(ctx, tr.pts, now, AIR_LIFE, 0.9, 3.4, '255,255,255', 0.5);
  }
}
