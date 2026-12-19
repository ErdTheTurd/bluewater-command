import { areAllied } from './treaties';
/**
 * Heat-seeking missiles. Every jet carries its own stock. A seeker locks onto
 * the hottest enemy in a forward cone, preferring jets and their engines, and
 * tracks with a limited turn rate so a hard turn or a hotter decoy can shake it.
 * Landing upgrades shift a jet's loadout toward seekers until, at level 8 and
 * up, it carries only heat seekers.
 */
import {
  DT,
  SEEKER_CONE,
  SEEKER_DAMAGE,
  SEEKER_DECOY_BIAS,
  SEEKER_LIFE,
  SEEKER_LOCK_RANGE,
  SEEKER_MAX_FULL,
  SEEKER_RELOAD,
  SEEKER_SPEED,
  SEEKER_START,
  SEEKER_TURN,
  SEEKER_ONLY_LEVEL,
} from './constants';
import { angleDiff, clamp } from './math';
import type { Rng } from './rng';
import { killDamageMul } from './powers/stats';
import type { UnitState, WorldState } from './types';
import { wrapBearing, wrapDist } from './wrap';

export function seekersOnly(u: UnitState): boolean {
  return u.kind === 'fighter' && (u.vetLevel || 0) >= SEEKER_ONLY_LEVEL;
}

/** Seeker capacity for a jet at its current upgrade level. */
export function seekerCapacity(u: UnitState): number {
  if (u.kind !== 'fighter') return 0;
  const lvl = Math.min(SEEKER_ONLY_LEVEL, u.vetLevel || 0);
  if (lvl >= SEEKER_ONLY_LEVEL) return SEEKER_MAX_FULL;
  return SEEKER_START + lvl;
}

/** Heat signature: jets and engines first, then ships, then tanks. */
export function heatOf(u: UnitState): number {
  if (u.kind === 'fighter') return 3 + (u.takeoffBoost > 0 ? 0.6 : 0);
  if (u.branch === 'sea') return u.kind === 'carrier' ? 2.2 : 1.8;
  if (u.kind === 'tank') return 1.1;
  return 0.4;
}

function hostile(_world: WorldState, u: UnitState, o: UnitState): boolean {
  if (!o.alive || o.ghost || o.id === u.id || o.isEscort) return false;
  if (o.faction === u.faction) return false;
  if (_world.treaties?.active.length && areAllied(_world, o.faction, u.faction)) return false;
  if (o.embarkedOn > 0 && o.kind === 'tank') return false;
  return true;
}

/** Hottest enemy inside the forward lock cone, or null. */
export function findSeekerLock(
  world: WorldState,
  jet: UnitState,
  heading = jet.angle,
  range = SEEKER_LOCK_RANGE,
  cone = SEEKER_CONE,
): UnitState | null {
  let best: UnitState | null = null;
  let bestScore = -Infinity;
  for (const o of world.units) {
    if (!hostile(world, jet, o)) continue;
    const d = wrapDist(jet.x, jet.y, o.x, o.y);
    if (d > range || d < 1) continue;
    const b = wrapBearing(jet.x, jet.y, o.x, o.y);
    if (Math.abs(angleDiff(heading, b)) > cone) continue;
    const score = heatOf(o) * 1000 - d;
    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}

export function tryFireSeeker(world: WorldState, jet: UnitState): boolean {
  if (jet.kind !== 'fighter' || !jet.alive) return false;
  if (jet.embarkedOn > 0 || jet.runwayId >= 0 || jet.landingProgress > 0) return false;
  if (jet.freezeTimer > 0) return false;
  if ((jet.seekerReload || 0) > 0) return false;
  if ((jet.seekers || 0) < 1 && !jet.godMode) return false;
  const target = findSeekerLock(world, jet);
  if (!target) {
    if (jet.faction === world.playerFaction && jet.id === world.controlId) {
      world.message = 'No heat signature in front of you to lock onto.';
      world.messageT = 1.6;
    }
    return false;
  }
  if (!jet.godMode) jet.seekers = Math.max(0, (jet.seekers || 0) - 1);
  jet.seekerReload = SEEKER_RELOAD;
  const ang = jet.angle;
  world.projectiles.push({
    id: world.nextId++,
    ownerId: jet.id,
    faction: jet.faction,
    x: jet.x + Math.cos(ang) * 18,
    y: jet.y + Math.sin(ang) * 18,
    vx: Math.cos(ang) * SEEKER_SPEED + jet.vx * 0.3,
    vy: Math.sin(ang) * SEEKER_SPEED + jet.vy * 0.3,
    life: SEEKER_LIFE,
    damage: SEEKER_DAMAGE * killDamageMul(jet),
    kind: 'seeker',
    homing: true,
    pathing: false,
    turnRate: SEEKER_TURN,
    targetId: target.id,
    blast: 0,
    ownerBranch: 'air',
  });
  world.events.push({ type: 'fire', x: jet.x, y: jet.y, unitId: jet.id, otherId: target.id, faction: jet.faction, weapon: 3 });
  return true;
}

/** Seeker guidance with decoys: a hotter target crossing its view can pull it off. */
export function steerSeeker(world: WorldState, p: WorldState['projectiles'][number], rng: Rng): void {
  const heading = Math.atan2(p.vy, p.vx);
  let target = world.units.find((u) => u.id === p.targetId && u.alive && !u.ghost);
  if ((world.tick + p.id) % 6 === 0) {
    let bestHeat = target ? heatOf(target) : 0;
    let pick: UnitState | null = null;
    for (const o of world.units) {
      if (!o.alive || o.ghost || o.isEscort || o.faction === p.faction || (world.treaties?.active.length && areAllied(world, o.faction, p.faction)) || o.id === p.targetId) continue;
      const d = wrapDist(p.x, p.y, o.x, o.y);
      if (d > 260) continue;
      const b = wrapBearing(p.x, p.y, o.x, o.y);
      if (Math.abs(angleDiff(heading, b)) > 0.9) continue;
      const h = heatOf(o);
      if (h > bestHeat * SEEKER_DECOY_BIAS) {
        bestHeat = h;
        pick = o;
      }
    }
    if (pick && rng.chance(0.5)) {
      p.targetId = pick.id;
      target = pick;
    }
  }
  if (!target) return;
  const want = wrapBearing(p.x, p.y, target.x, target.y);
  let da = angleDiff(heading, want);
  da = clamp(da, -p.turnRate * DT, p.turnRate * DT);
  const sp = Math.hypot(p.vx, p.vy) || 1;
  const na = heading + da;
  p.vx = Math.cos(na) * sp;
  p.vy = Math.sin(na) * sp;
}

/** Keep capacity in sync after an upgrade, adding the new slots loaded. */
export function syncSeekerCapacity(jet: UnitState): void {
  if (jet.kind !== 'fighter') return;
  const cap = seekerCapacity(jet);
  const prev = jet.maxSeekers || 0;
  if (cap > prev) jet.seekers = Math.min(cap, (jet.seekers || 0) + (cap - prev));
  jet.maxSeekers = cap;
  jet.seekers = Math.min(jet.seekers || 0, cap);
}

export function refillSeekers(jet: UnitState): void {
  if (jet.kind !== 'fighter') return;
  jet.maxSeekers = seekerCapacity(jet);
  jet.seekers = jet.maxSeekers;
}

export function tickSeekerReloads(world: WorldState): void {
  for (const u of world.units) {
    if (u.kind === 'fighter' && u.seekerReload > 0) u.seekerReload = Math.max(0, u.seekerReload - DT);
  }
}
