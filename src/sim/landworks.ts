import {
  DT,
  GROW_BULGE,
  GROW_MATERIALS,
  GROW_MAX_PER_ISLAND,
  GROW_TREASURY_COST,
  MAP_H,
  MAP_W,
  NEUTRAL_OWNER,
  NEW_ISLAND_MATERIALS,
  NEW_ISLAND_MAX_PER_MATCH,
  NEW_ISLAND_MIN_GAP,
  NEW_ISLAND_TREASURY_COST,
} from './constants';
import { spawnGarrison } from './garrison';
import {
  isLandKind,
  landAt,
  makeIslandPoly,
  nearestShore,
  pointInTerritory,
  recomputeTerritoryGeom,
} from './map';
import { dist, polyCentroid } from './math';
import type { Rng } from './rng';
import type { FactionId, MaterialStock, TerritoryDef, Vec2, WorldState } from './types';
import { wrapDist, wrapPos } from './wrap';

function hasMaterials(stock: MaterialStock, need: MaterialStock): boolean {
  return (
    stock.sand >= need.sand &&
    stock.rock >= need.rock &&
    stock.metal >= need.metal &&
    stock.concrete >= need.concrete &&
    stock.water >= need.water
  );
}

function spendMaterials(stock: MaterialStock, need: MaterialStock): void {
  stock.sand -= need.sand;
  stock.rock -= need.rock;
  stock.metal -= need.metal;
  stock.concrete -= need.concrete;
  stock.water -= need.water;
}

function payForWorks(
  world: WorldState,
  faction: FactionId,
  need: MaterialStock,
  treasuryCost: number,
): { ok: boolean; message: string } {
  const f = world.factions[faction];
  if (!f || !f.alive) return { ok: false, message: 'That navy is out of the fight.' };
  // Player prefers shop/match materials stock; AI spends treasury.
  if (faction === world.playerFaction && hasMaterials(world.materials, need)) {
    spendMaterials(world.materials, need);
    return { ok: true, message: '' };
  }
  if (f.treasury >= treasuryCost) {
    f.treasury -= treasuryCost;
    return { ok: true, message: '' };
  }
  if (faction === world.playerFaction) {
    return {
      ok: false,
      message:
        'You need more fill materials in the shop, or a little more treasury, before you can shape the coast.',
    };
  }
  return { ok: false, message: 'Not enough treasury for fill work.' };
}

/**
 * Organic coastline bulge: pull nearby vertices toward a water target and
 * insert a smooth cape so the new shore does not look tiled.
 */
export function growPolyToward(poly: Vec2[], target: Vec2, bulge = GROW_BULGE): Vec2[] {
  const n = poly.length;
  if (n < 6) return poly.map((p) => ({ ...p }));
  let bestI = 0;
  let bestD = Infinity;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    const d = dist(p.x, p.y, target.x, target.y);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  const influence = Math.max(4, Math.floor(n * 0.12));
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    let ring = Math.abs(i - bestI);
    ring = Math.min(ring, n - ring);
    if (ring > influence) {
      out.push({ x: p.x, y: p.y });
      continue;
    }
    const w = 1 - ring / (influence + 0.01);
    const fall = w * w * (3 - 2 * w);
    const reach = bulge * (0.55 + 0.45 * fall);
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    // Move past the old shore toward the fill point, stronger near the hit vertex.
    const step = Math.min(reach, d * 0.92) * fall;
    out.push({ x: p.x + (dx / d) * step, y: p.y + (dy / d) * step });
  }
  // Insert two cape points around the hit so the outline gains a soft lobe.
  const hit = out[bestI]!;
  const prev = out[(bestI + n - 1) % n]!;
  const next = out[(bestI + 1) % n]!;
  const tx = target.x - hit.x;
  const ty = target.y - hit.y;
  const tl = Math.hypot(tx, ty) || 1;
  const px = -ty / tl;
  const py = tx / tl;
  const cape = bulge * 0.42;
  const a = {
    x: hit.x + (tx / tl) * cape * 0.85 + px * cape * 0.35,
    y: hit.y + (ty / tl) * cape * 0.85 + py * cape * 0.35,
  };
  const b = {
    x: hit.x + (tx / tl) * cape * 0.85 - px * cape * 0.35,
    y: hit.y + (ty / tl) * cape * 0.85 - py * cape * 0.35,
  };
  // Rebuild with cape inserted after bestI.
  const rebuilt: Vec2[] = [];
  for (let i = 0; i < out.length; i++) {
    rebuilt.push(out[i]!);
    if (i === bestI) {
      rebuilt.push(a, b);
    }
  }
  // One Laplacian pass keeps the new cape from looking spiky.
  const m = rebuilt.length;
  const smooth: Vec2[] = [];
  for (let i = 0; i < m; i++) {
    const a0 = rebuilt[(i + m - 1) % m]!;
    const b0 = rebuilt[i]!;
    const c0 = rebuilt[(i + 1) % m]!;
    // Keep the tip of the cape sharper than the flanks.
    const tip = i === bestI + 1 || i === bestI + 2;
    if (tip) {
      smooth.push({ x: (a0.x + b0.x * 3 + c0.x) / 5, y: (a0.y + b0.y * 3 + c0.y) / 5 });
    } else {
      smooth.push({ x: (a0.x + b0.x * 2 + c0.x) / 4, y: (a0.y + b0.y * 2 + c0.y) / 4 });
    }
  }
  void prev;
  void next;
  return smooth;
}

export function canGrowLand(
  world: WorldState,
  faction: FactionId,
  tid: number,
  x: number,
  y: number,
): { ok: boolean; message: string } {
  const t = world.territories[tid];
  if (!t || !isLandKind(t.kind)) {
    return { ok: false, message: 'You can only extend an island you already hold.' };
  }
  if (world.ownership[tid] !== faction) {
    return { ok: false, message: 'That coastline belongs to someone else.' };
  }
  if ((t.growthCount ?? 0) >= GROW_MAX_PER_ISLAND) {
    return {
      ok: false,
      message: 'This island has already been filled out about as far as it should go.',
    };
  }
  const pos = wrapPos(x, y);
  if (landAt(world.territories, pos.x, pos.y)) {
    return { ok: false, message: 'That spot is already dry land.' };
  }
  const shore = nearestShore(t.poly, pos.x, pos.y);
  if (shore.inside || shore.depth > GROW_BULGE * 1.15) {
    return {
      ok: false,
      message: 'Fill work needs shallow water right next to your own coast.',
    };
  }
  // Keep a little breathing room from other islands.
  for (const o of world.territories) {
    if (o.id === tid || o.kind === 'sea') continue;
    const d = nearestShore(o.poly, pos.x, pos.y).depth;
    if (d < 90) {
      return {
        ok: false,
        message: 'That fill would crowd another island. Leave a little open water between them.',
      };
    }
  }
  return { ok: true, message: '' };
}

export function applyGrowLand(
  world: WorldState,
  faction: FactionId,
  tid: number,
  x: number,
  y: number,
): { ok: boolean; message: string } {
  const gate = canGrowLand(world, faction, tid, x, y);
  if (!gate.ok) return gate;
  const pay = payForWorks(world, faction, GROW_MATERIALS, GROW_TREASURY_COST);
  if (!pay.ok) return pay;
  const t = world.territories[tid]!;
  const pos = wrapPos(x, y);
  t.poly = growPolyToward(t.poly, pos, GROW_BULGE * (0.85 + (tid % 5) * 0.04));
  t.growthCount = (t.growthCount ?? 0) + 1;
  t.bornAt = world.time;
  recomputeTerritoryGeom(t);
  const c = polyCentroid(t.poly);
  world.events.push({
    type: 'landgrow',
    x: c.x,
    y: c.y,
    faction,
    territoryId: tid,
    value: t.growthCount,
  });
  return {
    ok: true,
    message: `You pushed new shoreline out from ${t.name}. Ships will have to steer around the fresh coast.`,
  };
}

export function canBuildIsland(
  world: WorldState,
  faction: FactionId,
  x: number,
  y: number,
): { ok: boolean; message: string } {
  if (world.builtIslands >= NEW_ISLAND_MAX_PER_MATCH) {
    return {
      ok: false,
      message: 'You have already raised as many new islands as this match will allow.',
    };
  }
  const pos = wrapPos(x, y);
  if (landAt(world.territories, pos.x, pos.y)) {
    return { ok: false, message: 'That spot is already an island.' };
  }
  for (const t of world.territories) {
    if (t.kind === 'sea') continue;
    const d = nearestShore(t.poly, pos.x, pos.y).depth;
    if (d < NEW_ISLAND_MIN_GAP) {
      return {
        ok: false,
        message: 'New islands need a wide stretch of open sea so the map stays readable.',
      };
    }
  }
  // Stay off the very edge of sea-zone logic; just require open water margin from map? torus — fine.
  void faction;
  return { ok: true, message: '' };
}

export function applyNewIsland(
  world: WorldState,
  rng: Rng,
  faction: FactionId,
  x: number,
  y: number,
): { ok: boolean; message: string; territoryId?: number } {
  const gate = canBuildIsland(world, faction, x, y);
  if (!gate.ok) return gate;
  const pay = payForWorks(world, faction, NEW_ISLAND_MATERIALS, NEW_ISLAND_TREASURY_COST);
  if (!pay.ok) return pay;
  const pos = wrapPos(x, y);
  const seed = (world.nextId * 17 + Math.floor(pos.x) + Math.floor(pos.y) * 13) | 0;
  const w = 140 + (seed % 50);
  const h = 110 + ((seed >> 3) % 40);
  const rot = ((seed % 628) / 100) * 0.5;
  const poly = makeIslandPoly(pos.x, pos.y, w, h, seed, rot);
  const id = world.territories.length;
  const name = `Cay ${id - 40}`;
  const t: TerritoryDef = {
    id,
    name,
    kind: 'land',
    poly,
    neighbors: [],
    income: 4,
    depot: { x: pos.x, y: pos.y },
    dock: { x: pos.x, y: pos.y },
    quay: { x: pos.x, y: pos.y },
    dockAngle: 0,
    axis: rot,
    hasRunway: false,
    bbox: { x0: 0, y0: 0, x1: 0, y1: 0 },
    bornAt: world.time,
    growthCount: 0,
  };
  recomputeTerritoryGeom(t);
  // Place dock in open water off the new cay.
  const ang = seed % 2 === 0 ? 0.4 : 2.2;
  const quay = nearestShore(t.poly, pos.x + Math.cos(ang) * 400, pos.y + Math.sin(ang) * 400);
  t.quay = { x: quay.x, y: quay.y };
  t.dockAngle = Math.atan2(quay.ny, quay.nx);
  t.dock = {
    x: quay.x + quay.nx * 90,
    y: quay.y + quay.ny * 90,
  };
  t.depot = { x: pos.x, y: pos.y };
  // Neighbor links by proximity.
  for (const o of world.territories) {
    if (o.kind === 'sea') continue;
    const oc = polyCentroid(o.poly);
    if (wrapDist(pos.x, pos.y, oc.x, oc.y) < 1600) {
      t.neighbors.push(o.id);
      o.neighbors.push(id);
    }
  }
  world.territories.push(t);
  world.ownership.push(faction);
  world.aaTimer.push(0);
  world.captures.push({ territoryId: id, byFaction: faction, progress: 0 });
  world.builtIslands += 1;
  spawnGarrison(world, rng, id, faction, 3);
  world.events.push({
    type: 'landnew',
    x: pos.x,
    y: pos.y,
    faction,
    territoryId: id,
  });
  return {
    ok: true,
    message: `You raised a new cay called ${name}. It is yours, with a small garrison already ashore.`,
    territoryId: id,
  };
}

/** AI occasionally grows or builds when flush with treasury and pressure is low. */
export function maybeAiLandworks(world: WorldState, rng: Rng, faction: FactionId): void {
  const f = world.factions[faction];
  if (!f || !f.alive || f.isPlayer) return;
  // Once every ~12s per faction, phase-staggered so they do not all fire together.
  const period = 12;
  const nF = Math.max(1, world.factions.length);
  const phase = ((faction % nF) * period) / nF;
  const t0 = world.time - phase;
  const beat = Math.floor(t0 / period);
  const prev = Math.floor((t0 - DT) / period);
  if (beat === prev) return;
  if (!rng.chance(0.22)) return;
  if (f.treasury < GROW_TREASURY_COST + 40) return;

  // Prefer a small grow on an owned land tip near an enemy.
  const owned = world.territories.filter(
    (t) => isLandKind(t.kind) && world.ownership[t.id] === faction && (t.growthCount ?? 0) < 3,
  );
  if (owned.length === 0) return;
  const t = rng.pick(owned);
  const c = polyCentroid(t.poly);
  const ang = rng.range(0, Math.PI * 2);
  const x = c.x + Math.cos(ang) * (60 + rng.range(0, 50));
  const y = c.y + Math.sin(ang) * (60 + rng.range(0, 50));
  if (canGrowLand(world, faction, t.id, x, y).ok) {
    applyGrowLand(world, faction, t.id, x, y);
    return;
  }
  if (f.treasury < NEW_ISLAND_TREASURY_COST + 80) return;
  if (world.builtIslands >= NEW_ISLAND_MAX_PER_MATCH) return;
  if (!rng.chance(0.25)) return;
  const nx = ((c.x + rng.range(-900, 900)) % MAP_W + MAP_W) % MAP_W;
  const ny = ((c.y + rng.range(-700, 700)) % MAP_H + MAP_H) % MAP_H;
  if (canBuildIsland(world, faction, nx, ny).ok) {
    applyNewIsland(world, rng, faction, nx, ny);
  }
}

void NEUTRAL_OWNER;
void pointInTerritory;
