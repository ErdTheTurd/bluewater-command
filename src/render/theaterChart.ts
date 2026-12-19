import { ownerFill, treatyChartSig } from './treatyPattern';
import { MAP_H, MAP_W, NEUTRAL_COLOR, NEUTRAL_OWNER } from '../sim/constants';
import { isLandKind } from '../sim/map';
import type { TerritoryDef, WorldState } from '../sim/types';
import { wrapDist } from '../sim/wrap';
import type { Terrain } from './terrain';
import { islandDrawOffsets, type View } from './ocean';

/** Offscreen theater chart: sea + islands + ownership. Rebuilds on ownership or contested-share change. */
const CHART_SCALE = 0.12;
const CONTESTED_POLL_TICKS = 30;
const NEUTRAL_SIDE = 7;

export interface ContestedSlice {
  side: number;
  /** Quantized weight (sum of weights across slices on an island is ~20). */
  weight: number;
}

let chart: HTMLCanvasElement | null = null;
let chartKey = '';
let cachedSlices = new Map<number, ContestedSlice[]>();
let cachedContestedIds: number[] = [];
let lastPollTick = -999;
let lastPollWorldSeed = -1;
let lastOwnershipSig = '';
let cachedSliceSig = '';

let islandReach: Float64Array | null = null;
let reachFor: TerritoryDef[] | null = null;

function computeContestedSlices(world: WorldState): Map<number, ContestedSlice[]> {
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
  // strength[tid * 8 + side]
  const strength = new Float32Array(n * 8);
  for (const u of world.units) {
    if (!u.alive || u.isEscort || u.embarkedOn > 0) continue;
    const side =
      u.kind === 'soldier' && u.homeTerritory >= 0 && world.ownership[u.homeTerritory] === NEUTRAL_OWNER
        ? NEUTRAL_SIDE
        : u.faction;
    if (side < 0 || side > 7) continue;
    const power = u.kind === 'soldier' ? Math.max(18, u.hp) : Math.max(20, u.hp);
    if (u.kind === 'soldier' && u.homeTerritory >= 0) {
      strength[u.homeTerritory * 8 + side] = (strength[u.homeTerritory * 8 + side] ?? 0) + power;
      continue;
    }
    for (const t of terr) {
      if (!isLandKind(t.kind)) continue;
      const reach = islandReach[t.id]!;
      if (wrapDist(u.x, u.y, t.depot.x, t.depot.y) <= reach) {
        strength[t.id * 8 + side] = (strength[t.id * 8 + side] ?? 0) + power;
      }
    }
  }

  const out = new Map<number, ContestedSlice[]>();
  for (const t of terr) {
    if (!isLandKind(t.kind)) continue;
    const base = t.id * 8;
    let total = 0;
    let present = 0;
    for (let s = 0; s < 8; s++) {
      const v = strength[base + s]!;
      if (v > 0) {
        total += v;
        present++;
      }
    }
    if (present < 2 || total <= 0) continue;

    const owner = world.ownership[t.id]!;
    const ownerSide = owner === NEUTRAL_OWNER || owner < 0 ? NEUTRAL_SIDE : owner;
    const raw: { side: number; val: number }[] = [];
    for (let s = 0; s < 8; s++) {
      const v = strength[base + s]!;
      if (v > 0 && v / total >= 0.04) raw.push({ side: s, val: v });
    }
    if (raw.length < 2) continue;
    // Owner first when present, then strongest challenger first.
    raw.sort((a, b) => {
      if (a.side === ownerSide) return -1;
      if (b.side === ownerSide) return 1;
      return b.val - a.val;
    });
    const keptTotal = raw.reduce((acc, r) => acc + r.val, 0);
    const slices: ContestedSlice[] = raw.map((r) => ({
      side: r.side,
      weight: Math.max(1, Math.round((r.val / keptTotal) * 20)),
    }));
    out.set(t.id, slices);
  }
  return out;
}

function refreshContestedIfNeeded(world: WorldState, ownershipSig: string): void {
  const seedChanged = world.config.seed !== lastPollWorldSeed || world.tick < lastPollTick;
  const ownerChanged = ownershipSig !== lastOwnershipSig;
  const stale = world.tick - lastPollTick >= CONTESTED_POLL_TICKS;
  if (!seedChanged && !ownerChanged && !stale) return;

  lastPollTick = world.tick;
  lastPollWorldSeed = world.config.seed;
  lastOwnershipSig = ownershipSig;
  cachedSlices = computeContestedSlices(world);
  cachedContestedIds = Array.from(cachedSlices.keys());
  let sig = '';
  for (const [tid, slices] of cachedSlices) {
    sig += tid + ':';
    for (const sl of slices) sig += sl.side + '.' + sl.weight + ',';
    sig += ';';
  }
  cachedSliceSig = sig;
}

function sideColor(world: WorldState, side: number): string {
  if (side === NEUTRAL_SIDE) return NEUTRAL_COLOR;
  return world.factions[side]?.color ?? NEUTRAL_COLOR;
}

function chartKeyFor(world: WorldState, terrain: Terrain): string {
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
  const ownershipSig = world.ownership.join(',');
  refreshContestedIfNeeded(world, ownershipSig);
  return `${ownershipSig}|${terrain.islands.length}|${landSig}|${cachedSliceSig}|${treatyChartSig(world)}`;
}

function drawProportionalSlices(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  t: TerritoryDef,
  path: Path2D,
  slices: ContestedSlice[],
): void {
  const b = t.bbox;
  const bw = b.x1 - b.x0;
  const bh = b.y1 - b.y0;
  // Project along the island's longer axis with a gentle chart diagonal tilt.
  const angle = bw >= bh ? 0.32 : Math.PI * 0.5 - 0.32;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const px = -uy;
  const py = ux;

  let tMin = Infinity;
  let tMax = -Infinity;
  let pMin = Infinity;
  let pMax = -Infinity;
  for (const pt of t.poly) {
    const proj = pt.x * ux + pt.y * uy;
    const perp = pt.x * px + pt.y * py;
    if (proj < tMin) tMin = proj;
    if (proj > tMax) tMax = proj;
    if (perp < pMin) pMin = perp;
    if (perp > pMax) pMax = perp;
  }
  const pad = 40;
  const span = Math.max(1, tMax - tMin);
  const totalW = slices.reduce((s, sl) => s + sl.weight, 0);

  ctx.save();
  ctx.clip(path);

  let cursor = tMin;
  const seamPos: number[] = [];
  for (let i = 0; i < slices.length; i++) {
    const sl = slices[i]!;
    const a0 = i === 0 ? tMin - pad : cursor;
    const next = i === slices.length - 1 ? tMax + pad : cursor + (span * sl.weight) / totalW;
    if (i < slices.length - 1) seamPos.push(next);
    const p0 = pMin - pad;
    const p1 = pMax + pad;

    ctx.fillStyle = sideColor(world, sl.side);
    ctx.beginPath();
    ctx.moveTo(a0 * ux + p0 * px, a0 * uy + p0 * py);
    ctx.lineTo(next * ux + p0 * px, next * uy + p0 * py);
    ctx.lineTo(next * ux + p1 * px, next * uy + p1 * py);
    ctx.lineTo(a0 * ux + p1 * px, a0 * uy + p1 * py);
    ctx.closePath();
    ctx.fill();
    cursor = next;
  }

  // Thin ink seams between slices so proportions read clearly on the chart.
  ctx.strokeStyle = 'rgba(12,18,22,0.58)';
  ctx.lineWidth = 1.6 / CHART_SCALE;
  for (const sp of seamPos) {
    const p0 = pMin - pad;
    const p1 = pMax + pad;
    ctx.beginPath();
    ctx.moveTo(sp * ux + p0 * px, sp * uy + p0 * py);
    ctx.lineTo(sp * ux + p1 * px, sp * uy + p1 * py);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Full-map chart for strategic zoom. One blit replaces per-island Path2D work.
 * Invalidates when ownership, coast geometry, or quantized contested shares change.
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

  ctx.drawImage(terrain.sea, 0, 0, cw, ch);
  ctx.fillStyle = 'rgba(4,16,30,0.22)';
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  ctx.scale(CHART_SCALE, CHART_SCALE);

  for (const a of terrain.islands) {
    const ownerId = world.ownership[a.t.id]!;
    const tint =
      ownerId === -1 ? NEUTRAL_COLOR : world.factions[ownerId]?.color ?? NEUTRAL_COLOR;
    const slices = cachedSlices.get(a.t.id);
    if (slices && slices.length >= 2) {
      drawProportionalSlices(ctx, world, a.t, a.path, slices);
    } else {
      ctx.fillStyle = ownerFill(ctx, world, ownerId, tint, 70);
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

/**
 * Cheap per-frame pulsing yellow highlight drawn over contested islands on the strategic map.
 */
export function drawContestedFlash(
  ctx: CanvasRenderingContext2D,
  terrain: Terrain,
  time: number,
  zoom: number,
  view: View,
): void {
  if (cachedContestedIds.length === 0) return;
  const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
  const strokeAlpha = 0.42 + 0.54 * pulse;
  const fillAlpha = 0.05 + 0.14 * pulse;
  const lineW = (2.6 + 1.8 * pulse) / Math.max(zoom, 0.04);

  ctx.save();
  ctx.lineJoin = 'round';
  for (const tid of cachedContestedIds) {
    const a = terrain.islands.find((isl) => isl.t.id === tid);
    if (!a) continue;
    const offs = islandDrawOffsets(a, view);
    if (!offs.length) continue;
    for (const { ox, oy } of offs) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.fillStyle = `rgba(250, 204, 21, ${fillAlpha.toFixed(3)})`;
      ctx.fill(a.path);
      ctx.strokeStyle = `rgba(250, 204, 21, ${strokeAlpha.toFixed(3)})`;
      ctx.lineWidth = lineW;
      ctx.stroke(a.path);
      ctx.restore();
    }
  }
  ctx.restore();
}

export function clearTheaterChart(): void {
  chartKey = '';
  lastPollTick = -999;
  lastOwnershipSig = '';
  cachedSliceSig = '';
  cachedSlices.clear();
  cachedContestedIds = [];
}
