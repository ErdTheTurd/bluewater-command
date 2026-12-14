import { UNIT_NAMES, UNIT_STATS } from './constants';
import { angleDiff, clamp, dist, normAngle } from './math';
import { clampToMap, isLandKind, landAt, territoryAt } from './map';
import type { FactionId, UnitCommand, UnitKind, UnitState, WorldState } from './types';
import { DT } from './constants';
import type { Rng } from './rng';
import { fireEscortVolley } from './powers/escorts';
import { sparedByOwner } from './powers/spare';
import { effectiveStats } from './powers/stats';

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
  const pool = UNIT_NAMES[faction]?.[stats.branch] ?? UNIT_NAMES[0]![stats.branch];
  const name = rng.pick(pool);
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
    cargo: kind === 'amphib' ? 2 : 0,
    aiTimer: rng.range(0.2, 1.2),
    aiTarget: 0,
    aiMode: 'patrol',
    fuel: kind === 'fighter' ? 45 : 0,
    ammo: stats.maxAmmo,
    maxAmmo: stats.maxAmmo,
    alive: true,
    controlLock: 0,
    name,
    godMode: false,
    angel: false,
    ghost: false,
    friendly: false,
    cmdMagnet: false,
    fleetOn: false,
    autoDrive: false,
    cmdSpeed: 1,
    cmdSize: 1,
    gunsOverride: 0,
    freezeTimer: 0,
    invuln: 0,
    nukeReadyAt: 0,
    mineReadyAt: 0,
    swapReadyAt: 0,
    sinceHit: 99,
    isBoss: false,
    isEscort: false,
  };
}

function applyTerrainConstraints(world: WorldState, u: UnitState): void {
  if (u.ghost) return;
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
}

export function applyUnitCommand(world: WorldState, u: UnitState, cmd: UnitCommand): void {
  if (!u.alive) return;
  if (u.invuln > 0) u.invuln = Math.max(0, u.invuln - DT);
  if (u.freezeTimer > 0) {
    u.freezeTimer = Math.max(0, u.freezeTimer - DT);
    u.vx *= 0.9;
    u.vy *= 0.9;
    u.x += u.vx * DT;
    u.y += u.vy * DT;
    if (u.reload > 0) u.reload = Math.max(0, u.reload - DT);
    return;
  }
  // controlLock must tick even while blocking input — otherwise a jump permanently
  // freezes helm and reload (early return used to skip the decrements below).
  if (u.controlLock > 0) {
    u.controlLock = Math.max(0, u.controlLock - DT);
    if (u.reload > 0) u.reload = Math.max(0, u.reload - DT);
    u.x += u.vx * DT;
    u.y += u.vy * DT;
    const c = clampToMap(u.x, u.y);
    u.x = c.x;
    u.y = c.y;
    applyTerrainConstraints(world, u);
    return;
  }
  const stats = effectiveStats(u, world.shopHoming, world.shopPathing);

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
    u.vx = (u.vx + ax * DT) * UNIT_STATS[u.kind].drag;
    u.vy = (u.vy + ay * DT) * UNIT_STATS[u.kind].drag;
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
    const next = cur + (targetSp - cur) * (1 - Math.pow(UNIT_STATS[u.kind].drag, 60 * DT));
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
    u.vx = (u.vx + ax * DT) * UNIT_STATS[u.kind].drag;
    u.vy = (u.vy + ay * DT) * UNIT_STATS[u.kind].drag;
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

  applyTerrainConstraints(world, u);

  if (u.reload > 0) u.reload -= DT;
}

export function tryFire(
  world: WorldState,
  u: UnitState,
  aimX: number,
  aimY: number,
): boolean {
  if (!u.alive || u.reload > 0 || u.ammo < 1 || u.freezeTimer > 0) return false;
  const stats = effectiveStats(u, world.shopHoming, world.shopPathing);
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
      if (Math.abs(bearing) > 2.2) return false;
    }
  }

  const speed = stats.projectileSpeed;
  const baseKind =
    u.branch === 'air' ? 'missile' : u.branch === 'land' ? 'cannon' : 'shell';
  const useHoming = stats.homing && (u.godMode || u.angel || u.branch === 'air' || u.branch === 'sea');
  const guns = Math.max(1, stats.guns);
  const spread = guns > 1 ? 0.08 : 0;

  let targetId = 0;
  if (useHoming) {
    let best: UnitState | null = null;
    let bestD = stats.homingRange || stats.fireRange;
    for (const o of world.units) {
      if (!o.alive || o.isEscort) continue;
      if (sparedByOwner(world, u.id, o)) continue;
      if (o.faction === u.faction) continue;
      if (o.ghost) continue;
      const d = dist(u.x, u.y, o.x, o.y);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    targetId = best?.id ?? 0;
  }

  for (let i = 0; i < guns; i++) {
    const frac = guns === 1 ? 0 : i / (guns - 1) - 0.5;
    const shotAng = ang + frac * spread * guns;
    world.projectiles.push({
      id: world.nextId++,
      ownerId: u.id,
      faction: u.faction,
      x: u.x + Math.cos(shotAng) * (stats.radius + 6),
      y: u.y + Math.sin(shotAng) * (stats.radius + 6),
      vx: Math.cos(shotAng) * speed + u.vx * 0.2,
      vy: Math.sin(shotAng) * speed + u.vy * 0.2,
      life: stats.projectileLife,
      damage: stats.fireDamage / Math.sqrt(guns),
      kind: useHoming ? 'homing' : baseKind,
      homing: useHoming,
      pathing: stats.pathing,
      turnRate: stats.homingTurn,
      targetId,
      blast: 0,
    });
  }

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

  if (u.fleetOn) fireEscortVolley(world, u, aimX, aimY, stats.fireDamage);

  u.reload = stats.fireCooldown;
  u.ammo -= u.godMode ? 0 : 1;
  if (u.godMode) u.ammo = Math.max(u.ammo, u.maxAmmo);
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
    if (!o.alive || o.faction === u.faction || o.ghost || o.isEscort) continue;
    const d = dist(u.x, u.y, o.x, o.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}


/** True when a unit of this branch may stand at the point. */
export function validSpot(world: WorldState, branch: UnitState['branch'], x: number, y: number): boolean {
  if (x < 60 || y < 60 || x > world.config.mapWidth - 60 || y > world.config.mapHeight - 60) return false;
  if (branch === 'air') return true;
  const onLand = landAt(world.territories, x, y) !== null;
  return branch === 'land' ? onLand : !onLand;
}

/**
 * Find a free, terrain-valid spawn near (cx, cy). Spirals outward so a crowded
 * dock never stacks hulls on top of each other or on the shore.
 */
export function findSpawn(
  world: WorldState,
  rng: Rng,
  kind: UnitKind,
  cx: number,
  cy: number,
  spread: number,
): { x: number; y: number } {
  const stats = UNIT_STATS[kind];
  let fallback = { x: cx, y: cy };
  for (let i = 0; i < 90; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = i === 0 ? 0 : Math.sqrt(i / 90) * spread * 1.6 + rng.range(0, 8);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (!validSpot(world, stats.branch, x, y)) continue;
    fallback = { x, y };
    let clear = true;
    for (const o of world.units) {
      if (!o.alive || o.branch !== stats.branch) continue;
      if (dist(x, y, o.x, o.y) < (stats.radius + UNIT_STATS[o.kind].radius) * 1.05) {
        clear = false;
        break;
      }
    }
    if (clear) return { x, y };
  }
  return fallback;
}

/** Soft positional relaxation so hulls, tracks and airframes never overlap. */
export function separateUnits(world: WorldState): void {
  const us = world.units;
  for (let i = 0; i < us.length; i++) {
    const a = us[i]!;
    if (!a.alive || a.ghost) continue;
    const ra = UNIT_STATS[a.kind].radius * (a.cmdSize || 1);
    for (let j = i + 1; j < us.length; j++) {
      const b = us[j]!;
      if (!b.alive || b.ghost || b.branch !== a.branch) continue;
      const minD = (ra + UNIT_STATS[b.kind].radius * (b.cmdSize || 1)) * (a.branch === 'air' ? 0.9 : 0.82);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.abs(dx) > minD || Math.abs(dy) > minD) continue;
      let d = Math.hypot(dx, dy);
      if (d >= minD) continue;
      let nx: number;
      let ny: number;
      if (d < 0.001) {
        const ang = (a.id * 2.399 + b.id) % (Math.PI * 2);
        nx = Math.cos(ang);
        ny = Math.sin(ang);
        d = 0;
      } else {
        nx = dx / d;
        ny = dy / d;
      }
      const push = (minD - d) * 0.3;
      // The unit the player is steering is nudged less so the helm feels solid.
      const wa = a.id === world.controlId ? 0.25 : 0.5;
      const wb = b.id === world.controlId ? 0.25 : 0.5;
      nudge(world, a, -nx * push * wa * 2, -ny * push * wa * 2);
      nudge(world, b, nx * push * wb * 2, ny * push * wb * 2);
    }
  }
}

function nudge(world: WorldState, u: UnitState, dx: number, dy: number): void {
  const nx = u.x + dx;
  const ny = u.y + dy;
  if (u.branch !== 'air' && u.kind !== 'amphib' && !validSpot(world, u.branch, nx, ny)) return;
  u.x = nx;
  u.y = ny;
}

/** Magazine and fuel regeneration; friendly bases resupply four times faster. */
export function tickSupply(world: WorldState): void {
  for (const u of world.units) {
    if (!u.alive) continue;
    const stats = UNIT_STATS[u.kind];
    const home = landAt(world.territories, u.x, u.y);
    const friendly = home !== null && world.ownership[home.id] === u.faction;
    if (u.ammo < u.maxAmmo) {
      u.ammo = Math.min(u.maxAmmo, u.ammo + stats.ammoRegen * (friendly ? 4 : 1) * DT);
    }
    if (u.kind === 'fighter' && friendly && home && home.kind === 'airbase') {
      u.fuel = Math.min(45, u.fuel + 9 * DT);
    }
  }
}

/** Landing ships beach, unload their tanks onto hostile shore, and rearm at friendly ports. */
export function tickLandings(world: WorldState, rng: Rng): void {
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'amphib') continue;
    const shore = landAt(world.territories, u.x, u.y);
    if (shore && world.ownership[shore.id] !== u.faction) {
      if (u.cargo > 0 && Math.hypot(u.vx, u.vy) < 45 && (world.tick + u.id) % 80 === 0) {
        const spot = findSpawn(world, rng, 'tank', u.x, u.y, 70);
        if (validSpot(world, 'land', spot.x, spot.y)) {
          const t = createUnit(world, rng, u.faction, 'tank', spot.x, spot.y, u.angle);
          world.units.push(t);
          u.cargo -= 1;
          world.events.push({ type: 'land', x: spot.x, y: spot.y, unitId: t.id, faction: u.faction });
          if (u.faction === world.playerFaction) {
            world.message = 'Tanks on the beach.';
            world.messageT = 2;
          }
        }
      }
    } else if (u.cargo < 2 && (world.tick + u.id) % 300 === 0) {
      for (const t of world.territories) {
        if (t.kind === 'port' && world.ownership[t.id] === u.faction && dist(u.x, u.y, t.dock.x, t.dock.y) < 200) {
          u.cargo += 1;
          break;
        }
      }
    }
  }
}
