/**
 * Spawn picker: move a human's controlled unit to a land territory their side
 * owns, or onto an enemy-held island where the defenders open fire right away.
 * On single-island KOTH maps, navies that only hold sea zones may also spawn
 * in their own sea approach or assault the central island.
 */
import { unitDisplayName } from './labels';
import { isLandKind, landAt } from './map';
import type { Rng } from './rng';
import type { FactionId, TerritoryDef, UnitKind, UnitState, WorldState } from './types';
import { createUnit, findSpawn, validSpot } from './units';
import { wrapDelta, wrapDist, wrapPos } from './wrap';

/** Short shield after spawning on an island your side owns. Enemy spawns get none. */
export const SPAWN_SHIELD = 3;

export type SpawnKind = 'own' | 'enemy';

function isSingleIslandMap(world: WorldState): boolean {
  let lands = 0;
  for (const t of world.territories) {
    if (isLandKind(t.kind)) lands++;
    if (lands > 1) return false;
  }
  return lands === 1;
}

/** Whether `faction` may pick this territory as a spawn, and what kind it is. */
export function spawnKindFor(world: WorldState, faction: FactionId, t: TerritoryDef): SpawnKind | null {
  const owner = world.ownership[t.id];
  if (isLandKind(t.kind)) {
    if (owner === faction) return 'own';
    if (owner === undefined || owner < 0) {
      // On single-island KOTH, allow assaulting the neutral central hill directly.
      return isSingleIslandMap(world) ? 'enemy' : null;
    }
    return 'enemy';
  }
  if (t.kind === 'sea' && isSingleIslandMap(world) && owner === faction) {
    return 'own';
  }
  return null;
}

function beachSpot(world: WorldState, t: TerritoryDef): { x: number; y: number } | null {
  const maxR = Math.min(2600, Math.max(420, Math.hypot(t.bbox.x1 - t.bbox.x0, t.bbox.y1 - t.bbox.y0) * 0.65));
  const stepR = maxR > 600 ? 48 : 14;
  for (let r = 20; r <= maxR; r += stepR) {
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

/** Home territory for a default respawn: an owned port first, then any owned land, then owned sea. */
export function homeTerritoryFor(world: WorldState, faction: FactionId): number {
  const owned = world.territories.filter((t) => isLandKind(t.kind) && world.ownership[t.id] === faction);
  const port = owned.find((t) => t.kind === 'port') ?? owned.find((t) => t.kind === 'airbase') ?? owned[0];
  if (port) return port.id;
  const sea = world.territories.find((t) => t.kind === 'sea' && world.ownership[t.id] === faction);
  return sea ? sea.id : -1;
}

/** Unit IDs currently claimed by other human drivers (never steal these on respawn). */
function claimedByOtherHumans(world: WorldState, excludeUnitId: number): Set<number> {
  const claimed = new Set<number>();
  if (world.controlId > 0 && world.controlId !== excludeUnitId) claimed.add(world.controlId);
  if (world.humanDrivers) {
    for (const key of Object.keys(world.humanDrivers)) {
      const id = Number(key);
      if (id > 0 && id !== excludeUnitId) claimed.add(id);
    }
  }
  if (world.unitToDriver) {
    for (const key of Object.keys(world.unitToDriver)) {
      const id = Number(key);
      if (id > 0 && id !== excludeUnitId) claimed.add(id);
    }
  }
  if (world.respawnRedirects) {
    for (const targetId of Object.values(world.respawnRedirects)) {
      if (targetId > 0 && targetId !== excludeUnitId) claimed.add(targetId);
    }
  }
  return claimed;
}

/**
 * After a loss, bring back the same kind the driver had. Reuse an unclaimed spare
 * unit of that kind if the faction has one, otherwise roll out a new one.
 */
function unitForRespawn(world: WorldState, rng: Rng, current: UnitState, want: UnitKind): UnitState {
  if (current.kind === want) return current;
  const claimed = claimedByOtherHumans(world, current.id);
  const spare = world.units
    .filter(
      (o) =>
        o.alive &&
        o.faction === current.faction &&
        o.kind === want &&
        o.id !== current.id &&
        !claimed.has(o.id) &&
        !o.isEscort &&
        o.embarkedOn <= 0,
    )
    .sort((a, b) => a.id - b.id)[0];
  if (spare) return spare;
  const fresh = createUnit(world, rng, current.faction, want, current.x, current.y, current.angle);
  const fac = world.factions[current.faction];
  if (fac?.autoDrive) fresh.autoDrive = true;
  world.units.push(fresh);
  if (want === 'fighter' || want === 'tank') {
    const i = world.builds.findIndex((b) => b.faction === current.faction && b.kind === want);
    if (i >= 0) world.builds.splice(i, 1);
  }
  return fresh;
}

function consumeDriverRespawnKind(world: WorldState, u: UnitState): UnitKind | null {
  const driverKey = world.unitToDriver?.[u.id];
  if (driverKey && world.driverKinds?.[driverKey]?.respawn) {
    const want = world.driverKinds[driverKey]!.respawn ?? null;
    world.driverKinds[driverKey]!.respawn = null;
    // Keep faction field in sync for solo HUD callers.
    const fac = world.factions[u.faction];
    if (fac && driverKey === 'local') fac.respawnKind = null;
    return want;
  }
  const fac = world.factions[u.faction];
  const want = fac?.respawnKind ?? null;
  if (fac) fac.respawnKind = null;
  return want;
}

function recordRespawnRedirect(world: WorldState, oldId: number, newId: number, faction: FactionId): void {
  if (newId === oldId) return;
  world.respawnRedirects ??= {};
  world.respawnRedirects[oldId] = newId;
  // Also preserve legacy faction field only when there is a single driver on this faction.
  const driverKey = world.unitToDriver?.[oldId];
  if (!driverKey || driverKey === 'local') {
    const fac = world.factions[faction];
    if (fac) fac.respawnControlId = newId;
  }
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

  const oldId = u.id;
  const want = consumeDriverRespawnKind(world, u);
  if (want && want !== 'soldier') {
    const next = unitForRespawn(world, rng, u, want);
    if (next.id !== oldId) {
      recordRespawnRedirect(world, oldId, next.id, u.faction);
    }
    u = next;
  }

  if (u.embarkedOn > 0) u.embarkedOn = 0;
  if (u.runwayId >= 0) u.runwayId = -1;
  u.landingProgress = 0;
  u.landingPad = 0;

  let spot: { x: number; y: number };
  if (u.branch === 'sea') {
    const near = kind === 'enemy' && isLandKind(t.kind) ? beachSpot(world, t) : null;
    spot = near ?? findSpawn(world, rng, u.kind, t.dock.x, t.dock.y, 120);
  } else if (u.branch === 'land') {
    const landTarget = isLandKind(t.kind) ? t : world.territories.find((x) => isLandKind(x.kind)) ?? t;
    spot = findSpawn(world, rng, u.kind, landTarget.depot.x, landTarget.depot.y, 90);
  } else {
    spot = { x: t.depot.x, y: t.depot.y };
  }
  const from = { x: u.x, y: u.y };
  u.x = spot.x;
  u.y = spot.y;
  u.vx = 0;
  u.vy = 0;
  u.sinkTimer = 0;
  if (u.branch === 'sea') {
    const d = wrapDelta(u.x, u.y, t.depot.x, t.depot.y);
    if (d.x * d.x + d.y * d.y > 4) u.angle = Math.atan2(d.y, d.x);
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

/** Default respawn after a loss: same kind, at a home island or home sea approach. */
export function applyRespawnHome(
  world: WorldState,
  rng: Rng,
  u: UnitState,
): { ok: boolean; message: string } {
  const driverKey = world.unitToDriver?.[u.id];
  const pendingKind =
    (driverKey ? world.driverKinds?.[driverKey]?.respawn : null) ??
    world.factions[u.faction]?.respawnKind ??
    null;
  if (!pendingKind) return { ok: true, message: '' };
  const home = homeTerritoryFor(world, u.faction);
  if (home < 0) {
    const oldId = u.id;
    const want = consumeDriverRespawnKind(world, u);
    if (!want) return { ok: true, message: '' };
    const next = unitForRespawn(world, rng, u, want);
    if (next.id !== oldId) recordRespawnRedirect(world, oldId, next.id, u.faction);
    return { ok: true, message: next.name + ' is back in the fight.' };
  }
  return applySpawnAt(world, rng, u, home);
}
