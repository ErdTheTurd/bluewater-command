/**
 * Spawn picker: move a human's controlled unit to a land territory their side
 * owns, or onto an enemy-held island where the defenders open fire right away.
 */
import { NEUTRAL_OWNER } from './constants';
import { unitDisplayName } from './labels';
import { isLandKind, landAt } from './map';
import type { Rng } from './rng';
import type { FactionId, TerritoryDef, UnitState, WorldState } from './types';
import { findSpawn, validSpot } from './units';
import { wrapDelta, wrapDist, wrapPos } from './wrap';

/** Short shield after spawning on an island your side owns. Enemy spawns get none. */
export const SPAWN_SHIELD = 3;

export type SpawnKind = 'own' | 'enemy';

/** Whether `faction` may pick this territory as a spawn, and what kind it is. */
export function spawnKindFor(world: WorldState, faction: FactionId, t: TerritoryDef): SpawnKind | null {
  if (!isLandKind(t.kind)) return null;
  const owner = world.ownership[t.id];
  if (owner === faction) return 'own';
  if (owner === undefined || owner === NEUTRAL_OWNER || owner < 0) return null;
  return 'enemy';
}

/**
 * For a ship on an enemy island, sit just off the beach nearest the garrison so
 * the soldiers can reach it. Falls back to the normal dock.
 */
function beachSpot(world: WorldState, t: TerritoryDef): { x: number; y: number } | null {
  for (let r = 20; r <= 420; r += 14) {
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2 + (r % 28 === 6 ? 0.1 : 0);
      const x = t.depot.x + Math.cos(a) * r;
      const y = t.depot.y + Math.sin(a) * r;
      const p = wrapPos(x, y);
      if (landAt(world.territories, p.x, p.y)) continue;
      if (!validSpot(world, 'sea', p.x, p.y)) continue;
      return p;
    }
  }
  return null;
}

export function applySpawnAt(
  world: WorldState,
  rng: Rng,
  u: UnitState,
  territoryId: number,
): { ok: boolean; message: string } {
  const t = world.territories[territoryId];
  if (!t) return { ok: false, message: 'That island is not on the map.' };
  const kind = spawnKindFor(world, u.faction, t);
  if (!kind) {
    return {
      ok: false,
      message: 'You can only spawn on an island your side owns or one an enemy holds.',
    };
  }
  if (u.kind === 'soldier') return { ok: false, message: 'You need a unit for that.' };

  // Leave any deck, runway or transport before moving.
  if (u.embarkedOn > 0) u.embarkedOn = 0;
  if (u.runwayId >= 0) u.runwayId = -1;
  u.landingProgress = 0;
  u.landingPad = 0;

  let spot: { x: number; y: number };
  if (u.branch === 'sea') {
    const near = kind === 'enemy' ? beachSpot(world, t) : null;
    spot = near ?? findSpawn(world, rng, u.kind, t.dock.x, t.dock.y, 120);
  } else if (u.branch === 'land') {
    spot = findSpawn(world, rng, u.kind, t.depot.x, t.depot.y, 70);
  } else {
    spot = { x: t.depot.x, y: t.depot.y };
    if (kind === 'own' && t.hasRunway) {
      // Friendly airbase: arrive parked on the strip.
      u.runwayId = t.id;
    }
  }
  const from = { x: u.x, y: u.y };
  u.x = spot.x;
  u.y = spot.y;
  u.vx = 0;
  u.vy = 0;
  u.sinkTimer = 0;
  if (u.branch === 'sea') {
    const d = wrapDelta(u.x, u.y, t.depot.x, t.depot.y);
    u.angle = Math.atan2(d.y, d.x);
  }
  world.effects.push({
    id: world.nextId++,
    kind: 'ring',
    x: from.x,
    y: from.y,
    angle: 0,
    life: 0.5,
    maxLife: 0.5,
    scale: 1.1,
    faction: u.faction,
  });
  world.effects.push({
    id: world.nextId++,
    kind: 'ring',
    x: u.x,
    y: u.y,
    angle: 0,
    life: 0.6,
    maxLife: 0.6,
    scale: 1.5,
    faction: u.faction,
  });

  if (kind === 'own') {
    u.invuln = Math.max(u.invuln, SPAWN_SHIELD);
    return { ok: true, message: `${unitDisplayName(world, u)} spawned at ${t.name}.` };
  }

  // Enemy island: no shield, and everyone nearby reacts at once.
  u.invuln = 0;
  for (const o of world.units) {
    if (!o.alive || o.faction === u.faction || o.isEscort) continue;
    if (wrapDist(o.x, o.y, u.x, u.y) > 1100) continue;
    o.aiTimer = 0;
    if (o.kind !== 'soldier') o.aiTarget = u.id;
  }
  if (world.aaTimer[t.id] !== undefined) world.aaTimer[t.id] = 0;
  return {
    ok: true,
    message: `${unitDisplayName(world, u)} spawned on ${t.name}, which the enemy holds. They are already shooting at you.`,
  };
}
