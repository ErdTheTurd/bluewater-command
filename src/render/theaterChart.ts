import { MAP_H, MAP_W, NEUTRAL_COLOR } from '../sim/constants';
import type { WorldState } from '../sim/types';
import type { Terrain } from './terrain';

/** Offscreen theater chart: sea + islands + subtle ownership. Rebuild on ownership change. */
const CHART_SCALE = 0.12;
let chart: HTMLCanvasElement | null = null;
let chartKey = '';

function chartKeyFor(world: WorldState, terrain: Terrain): string {
  // Ownership plus a cheap land signature so grown/new coasts rebuild once.
  let landSig = 0;
  for (const a of terrain.islands) {
    const t = a.t;
    landSig =
      (Math.imul(landSig, 33) +
        t.id * 17 +
        (t.growthCount ?? 0) * 13 +
        t.poly.length +
        Math.floor((t.bornAt ?? 0) * 10)) |
      0;
  }
  return `${world.ownership.join(',')}|${terrain.islands.length}|${landSig}`;
}

/**
 * Full-map chart for strategic zoom. One blit replaces per-island Path2D work.
 * Invalidates when ownership or coast geometry changes.
 */
export function ensureTheaterChart(terrain: Terrain, world: WorldState): HTMLCanvasElement {
  const key = chartKeyFor(world, terrain);
  if (chart && chartKey === key) return chart;

  const cw = Math.max(1, Math.round(MAP_W * CHART_SCALE));
  const ch = Math.max(1, Math.round(MAP_H * CHART_SCALE));
  if (!chart || chart.width !== cw || chart.height !== ch) {
    chart = document.createElement('canvas');
    chart.width = cw;
    chart.height = ch;
  }
  const ctx = chart.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Continuous sea — same tile as the close-up, scaled once.
  ctx.drawImage(terrain.sea, 0, 0, cw, ch);
  // Soft depth wash (uniform, not per-zone rectangles).
  ctx.fillStyle = 'rgba(4,16,30,0.22)';
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  ctx.scale(CHART_SCALE, CHART_SCALE);

  for (const a of terrain.islands) {
    const ownerId = world.ownership[a.t.id]!;
    const tint =
      ownerId === -1 ? NEUTRAL_COLOR : world.factions[ownerId]?.color ?? NEUTRAL_COLOR;
    // Transparent outside coast — organic shapes, no sand AABB.
    ctx.drawImage(a.canvas, a.x0, a.y0, a.w, a.h);
    // Soft wash + thin coast rim — reads as chart ink, not a faction blob.
    ctx.globalAlpha = ownerId === -1 ? 0.16 : 0.12;
    ctx.fillStyle = tint;
    ctx.fill(a.path);
    ctx.globalAlpha = ownerId === -1 ? 0.4 : 0.55;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.4 / CHART_SCALE;
    ctx.strokeStyle = tint;
    ctx.stroke(a.path);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(238,248,244,0.28)';
    ctx.lineWidth = 1.1 / CHART_SCALE;
    ctx.stroke(a.path);
  }

  // Hostile fronts only between ports/airbases — sparse chart threads.
  ctx.setLineDash([16 / CHART_SCALE, 22 / CHART_SCALE]);
  ctx.lineWidth = 1.2 / CHART_SCALE;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineCap = 'round';
  for (const t of world.territories) {
    if (t.kind !== 'port' && t.kind !== 'airbase') continue;
    for (const n of t.neighbors) {
      if (n < t.id) continue;
      const o = world.territories[n]!;
      if (o.kind !== 'port' && o.kind !== 'airbase') continue;
      if (world.ownership[n] === world.ownership[t.id]) continue;
      ctx.beginPath();
      ctx.moveTo(t.depot.x, t.depot.y);
      ctx.lineTo(o.depot.x, o.depot.y);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  ctx.restore();

  chartKey = key;
  return chart;
}

export function theaterChartScale(): number {
  return CHART_SCALE;
}

export function clearTheaterChart(): void {
  chart = null;
  chartKey = '';
}
