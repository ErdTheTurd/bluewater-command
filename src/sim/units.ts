import { UNIT_NAMES, UNIT_STATS } from './constants';
import { angleDiff, clamp, dist, normAngle } from './math';
import { clampToMap, isLandKind, territoryAt } from './map';
import type { FactionId, UnitCommand, UnitKind, UnitState, WorldState } from './types';
import { DT } from './constants';
import type { Rng } from './rng';

export function createUnit(
  world: WorldState,
  rng: Rng,
  faction: FactionId,
  kind: UnitKind,
  x: number,
  y: number,
  angle = 0,
): UnitState {
  const stats = UNIT_STATS[kind];
  const pool = UNIT_NAMES[stats.branch];
  const name = `${stats.label} ${rng.pick(pool)}`;
  const id = world.nextId++;
  return {
    id,
    faction,
    kind,
    branch: stats.branch,
    x,
    y,
    vx: 0,
    vy: 0,
    angle,
    turret: angle,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    reload: 0,
    cargo: 0,
    aiTimer: rng.range(0.2, 1.2),
    aiTarget: 0,
    aiMode: 'patrol',
    fuel: kind === 'fighter' ? 45 : 0,
    alive: true,
    controlLock: 0,
    name,
  };
}

export function applyUnitCommand(world: WorldState, u: UnitState, cmd: UnitCommand): void {
  if (!u.alive || u.controlLock > 0) return;
  const stats = UNIT_STATS[u.kind];

  // Movement by branch
  if (u.branch === 'sea') {
    // Momentum + wide turning
    const throttle = clamp(cmd.throttle, -0.35, 1);
    const steer = clamp(cmd.steer, -1, 1);
    const speed = Math.hypot(u.vx, u.vy);
    const turnScale = 0.35 + 0.65 * (1 - clamp(speed / stats.maxSpeed, 0, 1) * 0.5);
    u.angle = normAngle(u.angle + steer * stats.turnRate * turnScale * DT);
    const ax = Math.cos(u.angle) * stats.accel * throttle;
    const ay = Math.sin(u.angle) * stats.accel * throttle;
    u.vx = (u.vx + ax * DT) * stats.drag;
    u.vy = (u.vy + ay * DT) * stats.drag;
    const sp = Math.hypot(u.vx, u.vy);
    if (sp > stats.maxSpeed) {
      u.vx = (u.vx / sp) * stats.maxSpeed;
      u.vy = (u.vy / sp) * stats.maxSpeed;
    }
  } else if (u.branch === 'air') {
    const throttle = clamp(cmd.throttle, 0.25, 1); // jets don't hover
    const afterburner = cmd.secondary ? 1.35 : 1;
    const steer = clamp(cmd.steer, -1, 1);
    // Bank: turn rate rises with afterburner
    u.angle = normAngle(u.angle + steer * stats.turnRate * (cmd.secondary ? 1.25 : 1) * DT);
    const targetSp = stats.maxSpeed * throttle * afterburner;
    const cur = Math.hypot(u.vx, u.vy);
    const next = cur + (targetSp - cur) * (1 - Math.pow(stats.drag, 60 * DT));
    u.vx = Math.cos(u.angle) * next;
    u.vy = Math.sin(u.angle) * next;
    u.fuel = Math.max(0, u.fuel - DT * (cmd.secondary ? 2.2 : 1));
  } else {
    // Tank: hull steers, turret aims independently
    const throttle = clamp(cmd.throttle, -0.5, 1);
    const steer = clamp(cmd.steer, -1, 1);
    u.angle = normAngle(u.angle + steer * stats.turnRate * DT);
    const ax = Math.cos(u.angle) * stats.accel * throttle;
    const ay = Math.sin(u.angle) * stats.accel * throttle;
    u.vx = (u.vx + ax * DT) * stats.drag;
    u.vy = (u.vy + ay * DT) * stats.drag;
    const sp = Math.hypot(u.vx, u.vy);
    if (sp > stats.maxSpeed) {
      u.vx = (u.vx / sp) * stats.maxSpeed;
      u.vy = (u.vy / sp) * stats.maxSpeed;
    }
    const aimAng = Math.atan2(cmd.aimY - u.y, cmd.aimX - u.x);
    const td = angleDiff(u.turret, aimAng);
    u.turret = normAngle(u.turret + clamp(td, -2.8 * DT, 2.8 * DT));
  }

  // Integrate
  u.x += u.vx * DT;
  u.y += u.vy * DT;
  const c = clampToMap(u.x, u.y);
  u.x = c.x;
  u.y = c.y;

  // Terrain constraints
  const terr = territoryAt(world.territories, u.x, u.y);
  if (u.branch === 'land') {
    if (!terr || !isLandKind(terr.kind)) {
      // Soft push back toward last land — slow and damage lightly at sea
      u.vx *= 0.5;
      u.vy *= 0.5;
      u.hp -= 8 * DT;
    }
  } else if (u.branch === 'sea') {
    if (terr && isLandKind(terr.kind) && u.kind !== 'amphib') {
      // Grounding — bounce off coast
      u.x -= u.vx * DT * 2;
      u.y -= u.vy * DT * 2;
      u.vx *= -0.3;
      u.vy *= -0.3;
    }
  }

  if (u.reload > 0) u.reload -= DT;
  if (u.controlLock > 0) u.controlLock -= DT;
}

export function tryFire(
  world: WorldState,
  u: UnitState,
  aimX: number,
  aimY: number,
): boolean {
  if (!u.alive || u.reload > 0) return false;
  const stats = UNIT_STATS[u.kind];
  const ang =
    u.branch === 'land'
      ? u.turret
      : u.branch === 'air'
        ? u.angle
        : Math.atan2(aimY - u.y, aimX - u.x);

  // Sea guns have limited traverse from bow
  if (u.branch === 'sea') {
    const bearing = angleDiff(u.angle, ang);
    if (Math.abs(bearing) > 1.35 && u.kind !== 'carrier') {
      // still allow but with facing preference — fire along aim if within hemisphere
      if (Math.abs(bearing) > 2.2) return false;
    }
  }

  const d = dist(u.x, u.y, aimX, aimY);
  if (d > stats.fireRange * 1.15 && u.branch !== 'air') {
    // Fire along facing if aim out of range
  }

  const speed = stats.projectileSpeed;
  const kind =
    u.branch === 'air' ? 'missile' : u.branch === 'land' ? 'cannon' : 'shell';

  world.projectiles.push({
    id: world.nextId++,
    ownerId: u.id,
    faction: u.faction,
    x: u.x + Math.cos(ang) * (stats.radius + 6),
    y: u.y + Math.sin(ang) * (stats.radius + 6),
    vx: Math.cos(ang) * speed + u.vx * 0.2,
    vy: Math.sin(ang) * speed + u.vy * 0.2,
    life: stats.projectileLife,
    damage: stats.fireDamage,
    kind,
  });

  world.effects.push({
    id: world.nextId++,
    kind: 'muzzle',
    x: u.x + Math.cos(ang) * stats.radius,
    y: u.y + Math.sin(ang) * stats.radius,
    angle: ang,
    life: 0.12,
    maxLife: 0.12,
    scale: 1,
    faction: u.faction,
  });

  world.events.push({
    type: 'fire',
    x: u.x,
    y: u.y,
    unitId: u.id,
    faction: u.faction,
  });

  u.reload = stats.fireCooldown;
  return true;
}

export function friendlyUnits(world: WorldState, faction: FactionId): UnitState[] {
  return world.units.filter((u) => u.alive && u.faction === faction);
}

export function cycleControl(
  world: WorldState,
  faction: FactionId,
  currentId: number,
  dir: 1 | -1,
): number {
  const list = friendlyUnits(world, faction).sort((a, b) => a.id - b.id);
  if (list.length === 0) return 0;
  const idx = list.findIndex((u) => u.id === currentId);
  const next = list[(idx + dir + list.length) % list.length]!;
  return next.id;
}

export function nearestEnemy(
  world: WorldState,
  u: UnitState,
  maxRange = 800,
): UnitState | null {
  let best: UnitState | null = null;
  let bestD = maxRange;
  for (const o of world.units) {
    if (!o.alive || o.faction === u.faction) continue;
    const d = dist(u.x, u.y, o.x, o.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}
