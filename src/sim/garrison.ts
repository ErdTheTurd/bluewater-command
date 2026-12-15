import {
  DT,
  GARRISON_AFTER_CAPTURE,
  GARRISON_CAP,
  GARRISON_GROW_INTERVAL,
  GARRISON_START_NEUTRAL,
  GARRISON_START_OWNED,
  NEUTRAL_OWNER,
} from './constants';
import { isLandKind, pointInTerritory } from './map';
import { dist } from './math';
import type { Rng } from './rng';
import type { FactionId, OwnerId, UnitState, WorldState } from './types';
import { createUnit, findSpawn } from './units';

/** Living soldiers defending a territory (any owner, including neutral). */
export function soldiersOnTerritory(world: WorldState, tid: number): UnitState[] {
  const out: UnitState[] = [];
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'soldier') continue;
    if (u.homeTerritory === tid) out.push(u);
  }
  return out;
}

export function enemySoldiersOnTerritory(
  world: WorldState,
  tid: number,
  faction: FactionId,
): UnitState[] {
  return soldiersOnTerritory(world, tid).filter((u) => u.faction !== faction);
}

export function countGarrison(world: WorldState, tid: number, owner: OwnerId): number {
  let n = 0;
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'soldier') continue;
    if (u.homeTerritory !== tid) continue;
    if (owner === NEUTRAL_OWNER) {
      // Neutral garrisons use faction 0 visually but are tagged home-only; treat all as defenders.
      n++;
    } else if (u.faction === owner) {
      n++;
    }
  }
  return n;
}

function scatterNearDepot(
  world: WorldState,
  rng: Rng,
  tid: number,
  spread: number,
): { x: number; y: number } {
  const t = world.territories[tid]!;
  const at = findSpawn(world, rng, 'soldier', t.depot.x, t.depot.y, spread);
  if (pointInTerritory(t, at.x, at.y)) return at;
  return { x: t.depot.x, y: t.depot.y };
}

/**
 * Spawn garrison infantry on a land territory.
 * Neutral islands use a sand-grey faction tint via faction 0 art + neutral ownership;
 * soldiers still carry a real faction id for combat (player cannot control them).
 * For neutrals we assign faction as the previous owner or a dedicated "holder"
 * — combat treats anyone not matching the capturer as enemy. We store soldiers
 * with faction = playerFaction's rivals' unused slot: use faction 0 for neutral
 * defenders but mark them so player control skips them (homeTerritory set, kind soldier).
 */
export function spawnGarrison(
  world: WorldState,
  rng: Rng,
  tid: number,
  owner: OwnerId,
  count: number,
): void {
  const t = world.territories[tid]!;
  if (!isLandKind(t.kind)) return;
  const n = Math.max(0, Math.min(GARRISON_CAP, Math.floor(count)));
  // Neutral defenders use faction 0 only for sprite baking; combat treats them
  // as hostile to every navy via isNeutralDefender().
  const faction: FactionId = owner === NEUTRAL_OWNER ? 0 : owner;
  for (let i = 0; i < n; i++) {
    const at = scatterNearDepot(world, rng, tid, 40 + i * 8);
    const ang = rng.range(0, Math.PI * 2);
    const u = createUnit(world, rng, faction, 'soldier', at.x, at.y, ang);
    u.homeTerritory = tid;
    u.aiMode = 'hold';
    u.aiTarget = tid;
    world.units.push(u);
  }
}

export function seedStartingGarrisons(world: WorldState, rng: Rng): void {
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    const owner = world.ownership[t.id]!;
    const base =
      owner === NEUTRAL_OWNER
        ? GARRISON_START_NEUTRAL
        : GARRISON_START_OWNED + (t.kind === 'port' || t.kind === 'airbase' ? 1 : 0);
    const jitter = rng.int(0, 1);
    spawnGarrison(world, rng, t.id, owner, base + jitter);
  }
}

/** After a successful capture, wipe old defenders and plant a fresh friendly garrison. */
export function reseatGarrison(
  world: WorldState,
  rng: Rng,
  tid: number,
  newOwner: FactionId,
): void {
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'soldier') continue;
    if (u.homeTerritory === tid) u.alive = false;
  }
  world.units = world.units.filter((u) => u.alive);
  spawnGarrison(world, rng, tid, newOwner, GARRISON_AFTER_CAPTURE);
}

/** Slowly reinforce friendly garrisons on owned land. */
export function tickGarrisonGrowth(world: WorldState, rng: Rng): void {
  // Stagger by territory id so growth is deterministic but not simultaneous.
  const slot = Math.floor(world.time / GARRISON_GROW_INTERVAL);
  const prev = Math.floor((world.time - DT) / GARRISON_GROW_INTERVAL);
  if (slot === prev) return;

  // One pass over friendly soldiers for counts (keyed by homeTerritory).
  const counts = new Map<number, number>();
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'soldier' || u.homeTerritory < 0) continue;
    const owner = world.ownership[u.homeTerritory];
    if (owner === undefined || owner === NEUTRAL_OWNER || u.faction !== owner) continue;
    counts.set(u.homeTerritory, (counts.get(u.homeTerritory) ?? 0) + 1);
  }
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    const owner = world.ownership[t.id]!;
    if (owner === NEUTRAL_OWNER) continue;
    // Only grow on the territory whose id matches this growth beat.
    if ((t.id + slot) % Math.max(3, Math.min(9, world.territories.length % 11 || 3)) !== 0) {
      continue;
    }
    const n = counts.get(t.id) ?? 0;
    if (n >= GARRISON_CAP) continue;
    // Skip growth while enemies occupy the island.
    const hostiles = world.units.some(
      (u) =>
        u.alive &&
        u.faction !== owner &&
        u.kind !== 'soldier' &&
        pointInTerritory(t, u.x, u.y),
    );
    if (hostiles) continue;
    spawnGarrison(world, rng, t.id, owner, 1);
  }
}

/** Keep garrison infantry on their home island, milling near the depot. */
export function constrainSoldier(world: WorldState, u: UnitState): void {
  if (u.kind !== 'soldier' || !u.alive) return;
  const tid = u.homeTerritory;
  if (tid < 0) return;
  const t = world.territories[tid];
  if (!t || !isLandKind(t.kind)) return;
  if (!pointInTerritory(t, u.x, u.y)) {
    // Nudge back toward depot if they slipped into the surf.
    const dx = t.depot.x - u.x;
    const dy = t.depot.y - u.y;
    const d = Math.hypot(dx, dy) || 1;
    u.x = t.depot.x - (dx / d) * 18;
    u.y = t.depot.y - (dy / d) * 18;
    u.vx *= 0.2;
    u.vy *= 0.2;
  }
  // Soft leash so they don't crowd the far tip of a long strip.
  const dDepot = dist(u.x, u.y, t.depot.x, t.depot.y);
  const leash = Math.max(70, Math.min(160, (t.bbox.x1 - t.bbox.x0 + t.bbox.y1 - t.bbox.y0) * 0.12));
  if (dDepot > leash) {
    const dx = t.depot.x - u.x;
    const dy = t.depot.y - u.y;
    const d = Math.hypot(dx, dy) || 1;
    u.vx += (dx / d) * 12 * DT;
    u.vy += (dy / d) * 12 * DT;
  }
}
