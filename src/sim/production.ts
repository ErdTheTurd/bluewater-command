import { unitDisplayName } from './labels';
import {
  AIR_SOFT_CAP,
  DT,
  LAND_SOFT_CAP,
  REBUILD_DELAY,
  TANK_SINK_TIME,
} from './constants';
import { dist, normAngle } from './math';
import { clampToMap, isLandKind, landAt } from './map';
import type { FactionId, UnitKind, UnitState, WorldState } from './types';
import type { Rng } from './rng';
import { beginTankSinkFx, createUnit, findSpawn } from './units';
import { wrapBearing } from './wrap';

/** Queue a free rebuild when a tank or jet is lost (or a jet ditches). */
export function queueRebuild(
  world: WorldState,
  faction: FactionId,
  kind: 'fighter' | 'tank',
  nearX: number,
  nearY: number,
): void {
  const airN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'air').length;
  // Infantry garrisons do not consume the armor soft-cap.
  const landN = world.units.filter(
    (u) => u.alive && u.faction === faction && u.branch === 'land' && u.kind !== 'soldier',
  ).length;
  const pendingAir = world.builds.filter((b) => b.faction === faction && b.kind === 'fighter').length;
  const pendingLand = world.builds.filter((b) => b.faction === faction && b.kind === 'tank').length;
  if (kind === 'fighter' && airN + pendingAir >= AIR_SOFT_CAP) return;
  if (kind === 'tank' && landN + pendingLand >= LAND_SOFT_CAP) return;

  let bestId = -1;
  let bestD = Infinity;
  for (const t of world.territories) {
    if (world.ownership[t.id] !== faction) continue;
    if (kind === 'fighter' && t.kind !== 'airbase') continue;
    if (kind === 'tank' && !(t.kind === 'land' || t.kind === 'port' || t.kind === 'airbase')) continue;
    const d = dist(nearX, nearY, t.depot.x, t.depot.y);
    if (d < bestD) {
      bestD = d;
      bestId = t.id;
    }
  }
  if (bestId < 0) return;

  world.builds.push({
    id: world.nextId++,
    faction,
    kind,
    territoryId: bestId,
    readyAt: world.time + REBUILD_DELAY,
  });
  // Don't clobber a fresh death toast (sink / ditch / combat) from the same tick.
  if (faction === world.playerFaction && world.messageT < 1.2) {
    world.message =
      kind === 'fighter'
        ? 'A replacement jet is being prepared at your airfield.'
        : 'A replacement tank is being prepared at your base.';
    world.messageT = 2.2;
  }
}

/** Move an existing order to another friendly facility without soft-cap checks. */
function retargetBuild(
  world: WorldState,
  b: WorldState['builds'][number],
  nearX: number,
  nearY: number,
): boolean {
  let bestId = -1;
  let bestD = Infinity;
  for (const t of world.territories) {
    if (world.ownership[t.id] !== b.faction) continue;
    if (b.kind === 'fighter' && t.kind !== 'airbase') continue;
    if (b.kind === 'tank' && !(t.kind === 'land' || t.kind === 'port' || t.kind === 'airbase')) continue;
    if (t.id === b.territoryId) continue;
    const d = dist(nearX, nearY, t.depot.x, t.depot.y);
    if (d < bestD) {
      bestD = d;
      bestId = t.id;
    }
  }
  if (bestId < 0) return false;
  b.territoryId = bestId;
  b.readyAt = world.time + REBUILD_DELAY;
  return true;
}

/** Finish queued rebuilds at friendly bases / airfields. */
export function tickBuilds(world: WorldState, rng: Rng): void {
  if (world.builds.length === 0) return;
  const left = [];
  for (const b of world.builds) {
    if (world.time < b.readyAt) {
      left.push(b);
      continue;
    }
    const t = world.territories[b.territoryId];
    if (!t || world.ownership[t.id] !== b.faction) {
      if (retargetBuild(world, b, t?.depot.x ?? 0, t?.depot.y ?? 0)) left.push(b);
      continue;
    }
    const at = findSpawn(world, rng, b.kind, t.depot.x, t.depot.y, b.kind === 'fighter' ? 90 : 70);
    const u = createUnit(world, rng, b.faction, b.kind, at.x, at.y, t.axis || rng.range(0, Math.PI * 2));
    // Sticky team autodrive carries onto replacement tanks and jets.
    const fac = world.factions[b.faction];
    if (fac?.autoDrive) u.autoDrive = true;
    world.units.push(u);
    world.events.push({
      type: 'spawn',
      x: u.x,
      y: u.y,
      unitId: u.id,
      faction: b.faction,
      value: 0,
    });
    if (b.faction === world.playerFaction) {
      world.message =
        b.kind === 'fighter'
          ? `${u.name} is ready and airborne.`
          : `${u.name} is ready and rolling out.`;
      world.messageT = 2.4;
    }
  }
  world.builds = left;
}

/** Watch kills this tick and queue rebuilds. */
export function noteLosses(world: WorldState, before: UnitState[]): void {
  for (const prev of before) {
    if (prev.kind !== 'fighter' && prev.kind !== 'tank') continue;
    const now = world.units.find((u) => u.id === prev.id);
    if (now && now.alive) continue;
    queueRebuild(world, prev.faction, prev.kind, prev.x, prev.y);
  }
}

/** Jets that bingo too long ditch and rebuild. */
export function tickBingoDitch(world: WorldState, rng: Rng): void {
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'fighter') continue;
    if (u.godMode) continue;
    if (u.fuel > 0) continue;
    if (u.bingoTimer < 18) continue;
    u.alive = false;
    u.hp = 0;
    world.effects.push({
      id: world.nextId++,
      kind: 'explosion',
      x: u.x,
      y: u.y,
      angle: rng.range(0, Math.PI * 2),
      life: 0.7,
      maxLife: 0.7,
      scale: 0.9,
      faction: u.faction,
    });
    // No attacker faction — ditch is an environmental loss, not a kill credit.
    world.events.push({
      type: 'kill',
      x: u.x,
      y: u.y,
      unitId: u.id,
      value: 0,
    });
    if (u.faction === world.playerFaction) {
      world.message = `${unitDisplayName(world, u)} ran out of fuel and went down.`;
      world.messageT = 2.5;
    }
  }
  // noteLosses (called after) queues the replacement jet.
  world.units = world.units.filter((u) => u.alive);
}

/**
 * Tanks that drive into water slow, tip, bubble, then sink.
 * Environmental loss — same rebuild path as any other tank death.
 */
export function tickTankSink(world: WorldState, _rng: Rng): void {
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'tank') continue;
    if (u.embarkedOn > 0) {
      u.sinkTimer = 0;
      continue;
    }
    if (u.godMode) {
      u.sinkTimer = 0;
      continue;
    }

    const onLand = landAt(world.territories, u.x, u.y) !== null;
    if (u.sinkTimer <= 0) {
      if (onLand) continue;
      u.sinkTimer = TANK_SINK_TIME;
      beginTankSinkFx(world, u);
    }

    const prev = u.sinkTimer;
    u.sinkTimer = Math.max(0, u.sinkTimer - DT);
    const progress = 1 - u.sinkTimer / TANK_SINK_TIME;

    // Coast, then bog down hard so it reads as water taking the hull.
    const drag = 0.97 - progress * 0.12;
    u.vx *= drag;
    u.vy *= drag;
    // Tip sideways — sign is stable per unit id for deterministic multiplayer.
    const tip = ((u.id & 1) === 0 ? 1 : -1) * (0.55 + progress * 1.1) * DT;
    u.angle = normAngle(u.angle + tip);
    u.turret = normAngle(u.turret + tip * 0.35);

    u.x += u.vx * DT;
    u.y += u.vy * DT;
    const c = clampToMap(u.x, u.y);
    u.x = c.x;
    u.y = c.y;

    // Handful of ripples / bubbles while going under (phase from remaining time).
    const phase = Math.floor((TANK_SINK_TIME - u.sinkTimer) * 7);
    const prevPhase = Math.floor((TANK_SINK_TIME - prev) * 7);
    if (phase !== prevPhase) {
      const wobble = ((u.id * 17 + phase * 13) % 10) - 5;
      const along = ((u.id * 9 + phase * 7) % 11) - 5;
      world.effects.push({
        id: world.nextId++,
        kind: phase % 2 === 0 ? 'sink' : 'splash',
        x: u.x + along * 1.4,
        y: u.y + wobble * 1.2,
        angle: u.angle,
        life: 0.45 + (phase % 3) * 0.08,
        maxLife: 0.45 + (phase % 3) * 0.08,
        scale: 0.55 + progress * 0.55,
        faction: u.faction,
      });
    }

    if (u.sinkTimer > 0) continue;

    u.alive = false;
    u.hp = 0;
    world.effects.push({
      id: world.nextId++,
      kind: 'sink',
      x: u.x,
      y: u.y,
      angle: u.angle,
      life: 1.1,
      maxLife: 1.1,
      scale: 1.25,
      faction: u.faction,
    });
    world.effects.push({
      id: world.nextId++,
      kind: 'splash',
      x: u.x,
      y: u.y,
      angle: u.angle,
      life: 0.7,
      maxLife: 0.7,
      scale: 1.1,
      faction: u.faction,
    });
    // No attacker — drowning is an environmental loss, not a kill credit.
    world.events.push({
      type: 'kill',
      x: u.x,
      y: u.y,
      unitId: u.id,
      value: 0,
    });
    if (u.faction === world.playerFaction) {
      world.message = `${unitDisplayName(world, u)} drove into the water and sank.`;
      world.messageT = 2.6;
    }
  }
  world.units = world.units.filter((u) => u.alive);
}

/**
 * Ground AA at owned bases: flak vs enemy jets over the tile.
 * Ships already counter air with gun damage multipliers.
 */
export function tickAa(world: WorldState, rng: Rng): void {
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    const owner = world.ownership[t.id]!;
    if (owner === -1) continue;
    if (world.aaTimer[t.id] === undefined) world.aaTimer[t.id] = 0;
    world.aaTimer[t.id]! -= DT;
    if (world.aaTimer[t.id]! > 0) continue;

    let target: UnitState | null = null;
    let bestD = t.kind === 'airbase' ? 320 : 260;
    for (const u of world.units) {
      if (!u.alive || u.branch !== 'air' || u.faction === owner || u.ghost) continue;
      const d = dist(t.depot.x, t.depot.y, u.x, u.y);
      if (d < bestD) {
        bestD = d;
        target = u;
      }
    }
    if (!target) continue;

    world.aaTimer[t.id] = t.kind === 'airbase' ? 0.55 : 0.85;
    const ang = wrapBearing(t.depot.x, t.depot.y, target.x, target.y);
    const jitter = rng.range(-0.12, 0.12);
    const a = ang + jitter;
    const sp = 480;
    world.projectiles.push({
      id: world.nextId++,
      ownerId: 0,
      faction: owner,
      x: t.depot.x + Math.cos(a) * 18,
      y: t.depot.y + Math.sin(a) * 18,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 0.85,
      damage: t.kind === 'airbase' ? 18 : 12,
      kind: 'shell',
      homing: true,
      pathing: false,
      turnRate: 2.2,
      targetId: target.id,
      blast: 0,
      ownerBranch: 'aa',
    });
    world.effects.push({
      id: world.nextId++,
      kind: 'muzzle',
      x: t.depot.x,
      y: t.depot.y,
      angle: a,
      life: 0.1,
      maxLife: 0.1,
      scale: 0.7,
      faction: owner,
    });
  }
}

/** Manual shop / income spawn of a unit at a friendly facility. */
export function spawnAtFacility(
  world: WorldState,
  rng: Rng,
  faction: FactionId,
  kind: UnitKind,
): UnitState | null {
  const want =
    kind === 'fighter'
      ? world.territories.filter((t) => t.kind === 'airbase' && world.ownership[t.id] === faction)
      : kind === 'tank'
        ? world.territories.filter(
            (t) => isLandKind(t.kind) && world.ownership[t.id] === faction,
          )
        : world.territories.filter((t) => t.kind === 'port' && world.ownership[t.id] === faction);
  const t = want[0];
  if (!t) return null;
  const at = findSpawn(world, rng, kind, kind === 'fighter' || kind === 'tank' ? t.depot.x : t.dock.x, kind === 'fighter' || kind === 'tank' ? t.depot.y : t.dock.y, 90);
  const u = createUnit(world, rng, faction, kind, at.x, at.y, t.axis || 0);
  world.units.push(u);
  return u;
}
