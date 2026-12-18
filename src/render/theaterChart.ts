import { MAP_H, MAP_W, NEUTRAL_COLOR } from '../sim/constants';
import { NEUTRAL_OWNER } from '../sim/constants';
import { isLandKind } from '../sim/map';
import type { TerritoryDef, WorldState } from '../sim/types';
import { wrapDist } from '../sim/wrap';
import type { Terrain } from './terrain';

/** Offscreen theater chart: sea + islands + subtle ownership. Rebuild on ownership change. */
const CHART_SCALE = 0.12;
let chart: HTMLCanvasElement | null = null;
let chartKey = '';
let lastPairs: Uint8Array | null = null;


/**
 * Contested islands: two sides have units on or right next to the same island.
 * Returns, per territory id, the packed pair of sides (a * 8 + b) or 0.
 * Side ids: faction id, or 7 for neutral defenders.
 */
const NEUTRAL_SIDE = 7;
let islandReach: Float64Array | null = null;
let reachFor: TerritoryDef[] | null = null;
const sideCount = new Int32Array(8);

function contestedPairs(world: WorldState): Uint8Array {
  const terr = world.territories;
  if (!islandReach || reachFor !== terr || islandReach.length !== terr.length) {
    islandReach = new Float64Array(terr.length);
    for (const t of terr) {
      const hx = (t.bbox.x1 - t.bbox.x0) * 0.5;
      const hy = (t.bbox.y1 - t.bbox.y0) * 0.5;
      islandReach[t.id] = Math.hypot(hx, hy) + 150;
    }
    reachFor = terr;
  }
  const n = terr.length;
  // counts[tid * 8 + side]
  const counts = new Int16Array(n * 8);
  for (const u of world.units) {
    if (!u.alive || u.isEscort || u.embarkedOn > 0) continue;
    const side =
      u.kind === 'soldier' && u.homeTerritory >= 0 && world.ownership[u.homeTerritory] === NEUTRAL_OWNER
        ? NEUTRAL_SIDE
        : u.faction;
    if (side < 0 || side > 7) continue;
    if (u.kind === 'soldier' && u.homeTerritory >= 0) {
      counts[u.homeTerritory * 8 + side]!++;
      continue;
    }
    for (const t of terr) {
      if (!isLandKind(t.kind)) continue;
      const reach = islandReach[t.id]!;
      if (wrapDist(u.x, u.y, t.depot.x, t.depot.y) <= reach) counts[t.id * 8 + side]!++;
    }
  }
  const out = new Uint8Array(n);
  for (const t of terr) {
    if (!isLandKind(t.kind)) continue;
    const owner = world.ownership[t.id]!;
    const ownerSide = owner === NEUTRAL_OWNER || owner < 0 ? NEUTRAL_SIDE : owner;
    let first = -1;
    let second = -1;
    let sides = 0;
    for (let s = 0; s < 8; s++) {
      const c = counts[t.id * 8 + s]!;
      sideCount[s] = c;
      if (c > 0) sides++;
    }
    if (sides < 2) continue;
    // Prefer the owner as one half, then the side with the most units there.
    if (sideCount[ownerSide]! > 0) first = ownerSide;
    for (let s = 0; s < 8; s++) {
      if (sideCount[s]! === 0 || s === first) continue;
      if (first < 0) {
        first = s;
        continue;
      }
      if (second < 0 || sideCount[s]! > sideCount[second]!) second = s;
    }
    if (first < 0 || second < 0) continue;
    out[t.id] = first * 8 + second + 1;
  }
  return out;
}

function sideColor(world: WorldState, side: number): string {
  if (side === NEUTRAL_SIDE) return NEUTRAL_COLOR;
  return world.factions[side]?.color ?? NEUTRAL_COLOR;
}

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
  const pairs = contestedPairs(world);
  lastPairs = pairs;
  return `${world.ownership.join(',')}|${terrain.islands.length}|${landSig}|${pairs.join('')}`;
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

  const pairs = lastPairs ?? contestedPairs(world);
  for (const a of terrain.islands) {
    const ownerId = world.ownership[a.t.id]!;
    const tint =
      ownerId === -1 ? NEUTRAL_COLOR : world.factions[ownerId]?.color ?? NEUTRAL_COLOR;
    // Just the island shape, filled solid with the owner's color.
    const packed = pairs[a.t.id] ?? 0;
    if (packed > 0) {
      const v = packed - 1;
      const ca = sideColor(world, Math.floor(v / 8));
      const cb = sideColor(world, v % 8);
      const b = a.t.bbox;
      ctx.save();
      ctx.clip(a.path);
      ctx.fillStyle = ca;
      ctx.fillRect(b.x0 - 40, b.y0 - 40, b.x1 - b.x0 + 80, b.y1 - b.y0 + 80);
      // Clean diagonal split, clipped to the coast.
      ctx.fillStyle = cb;
      ctx.beginPath();
      ctx.moveTo(b.x1 + 40, b.y0 - 40);
      ctx.lineTo(b.x1 + 40, b.y1 + 40);
      ctx.lineTo(b.x0 - 40, b.y1 + 40);
      ctx.closePath();
      ctx.fill();
      // Thin ink seam so the split reads like a chart boundary.
      ctx.beginPath();
      ctx.moveTo(b.x1 + 40, b.y0 - 40);
      ctx.lineTo(b.x0 - 40, b.y1 + 40);
      ctx.strokeStyle = 'rgba(12,18,22,0.55)';
      ctx.lineWidth = 1.6 / CHART_SCALE;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = tint;
      ctx.fill(a.path);
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10,16,20,0.7)';
    ctx.lineWidth = 2.2 / CHART_SCALE;
    ctx.stroke(a.path);
    ctx.strokeStyle = 'rgba(238,248,244,0.35)';
    ctx.lineWidth = 0.9 / CHART_SCALE;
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
