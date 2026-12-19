import {
  AMPHIB_CARGO,
  DT,
  MAX_FUEL,
  SHIP_CRAWL_SPEED,
  SHIP_DRY_DRAG,
  SHIP_FUEL_FAST_BURN,
  SHIP_FUEL_IDLE_BURN,
  SHIP_FUEL_MAX,
  SHIP_FUEL_MAX_BURN,
  SHIP_SPEED_SAFETY,
  SHIP_SPOOL_TIME,
  SHIP_SUBSTEP_DIST,
  TAKEOFF_BOOST_SPEED,
  TANK_SINK_TIME,
  TICK_HZ,
  UNIT_NAMES,
  UNIT_STATS,
} from './constants';
import { angleDiff, clamp, dist, normAngle } from './math';
import { clampToMap, landAt, landNear, nearestShore } from './map';
import { jetFuelCap } from './veterancy';
import { seekersOnly, tryFireSeeker } from './seekers';
import { getSpatialHash } from './spatial';
import { wrapBearing, wrapDelta, wrapDist, wrapPos } from './wrap';
import type { FactionId, TerritoryDef, UnitCommand, UnitKind, UnitState, WorldState } from './types';
import type { Rng } from './rng';
import { constrainSoldier } from './garrison';
import { fireEscortVolley } from './powers/escorts';
import { isNeutralDefender, sparedByOwner } from './powers/spare';
import { areAllied } from './treaties';
import { effectiveStats } from './powers/stats';
import { nearCarrier } from './embark';

/** Scratch lists reused across terrain / spatial queries (sim is single-threaded). */
const landScratch: TerritoryDef[] = [];
const unitScratch: UnitState[] = [];
const enemyScratch: UnitState[] = [];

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
  const plate = kind === 'tank' ? 1 + world.shopTankPlate * 0.12 : 1;
  const maxHp = Math.round(stats.maxHp * plate);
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
    hp: maxHp,
    maxHp,
    reload: 0,
    cargo: kind === 'amphib' ? AMPHIB_CARGO : 0,
    embarkedOn: 0,
    runwayId: -1,
    takeoffBoost: 0,
    sortieTime: 0,
    vetLevel: 0,
    vetSpeed: 0,
    vetTurn: 0,
    vetHull: 0,
    vetAmmo: 0,
    vetFuel: 0,
    landingProgress: 0,
    landingPad: 0,
    aiTimer: rng.range(0.2, 1.2),
    aiTarget: 0,
    aiMode: kind === 'soldier' ? 'hold' : 'patrol',
    fuel: kind === 'fighter' ? MAX_FUEL : UNIT_STATS[kind].branch === 'sea' ? SHIP_FUEL_MAX : 0,
    throttleHold: 0,
    shipDock: 0,
    boardBlock: 0,
    seekers: kind === 'fighter' ? 2 : 0,
    maxSeekers: kind === 'fighter' ? 2 : 0,
    seekerReload: 0,
    dockAnchorX: 0,
    dockAnchorY: 0,
    dockAnchorSet: false,
    ammo: stats.maxAmmo,
    maxAmmo: stats.maxAmmo,
    resupply: 'none',
    bingoTimer: 0,
    sinkTimer: 0,
    alive: true,
    controlLock: 0,
    name,
    homeTerritory: -1,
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
    kills: 0,
  };
}

/**
 * Keep ships in water (hull margin so bows don't park on the beach) and nudge
 * tanks inland near the shore. Once a tank leaves land it starts sinking —
 * no rescue teleport. Jets ignore terrain. Ghost ships pass through.
 */
function applyTerrainConstraints(world: WorldState, u: UnitState): void {
  if (u.ghost) return;
  if (u.branch === 'air') return;
  if (u.embarkedOn > 0) return;
  if (u.sinkTimer > 0) return;

  if (u.branch === 'sea') {
    // Docks sit ~80u offshore; a radius-scaled margin still lets ships kiss the pier.
    // /size grows the hull, so the beach clearance must grow with it.
    const scale = Math.max(0.35, u.cmdSize || 1);
    const margin = Math.max(12, UNIT_STATS[u.kind].radius * scale * 0.55);
    resolveSeaUnit(world, u, margin);
    return;
  }

  resolveLandUnit(world, u);
}

/** Push a sea unit into open water and kill the landward velocity component. */
function resolveSeaUnit(world: WorldState, u: UnitState, margin: number): void {
  const stats = UNIT_STATS[u.kind];
  const scale = Math.max(0.35, u.cmdSize || 1);
  const ca = Math.cos(u.angle);
  const sa = Math.sin(u.angle);
  // Center + bow/stern so long hulls cannot pivot onto the beach.
  const span = stats.length * scale * 0.38;
  // Only test islands whose bbox reaches the hull (+ iteration slack).
  const pad = margin + span + 24;

  for (let iter = 0; iter < 5; iter++) {
    const pts = [
      { x: u.x, y: u.y },
      { x: u.x + ca * span, y: u.y + sa * span },
      { x: u.x - ca * span * 0.7, y: u.y - sa * span * 0.7 },
    ];
    let pushX = 0;
    let pushY = 0;
    let nx = 0;
    let ny = 0;
    let hits = 0;
    for (const p of pts) {
      const near = landNear(world.territories, p.x, p.y, pad, landScratch);
      for (const t of near) {
        const shore = nearestShore(t.poly, p.x, p.y);
        const need = shore.inside ? shore.depth + margin : margin - shore.depth;
        if (need <= 0.05) continue;
        if (!shore.inside && shore.depth > margin + 4) continue;
        hits++;
        pushX += shore.nx * need;
        pushY += shore.ny * need;
        nx += shore.nx;
        ny += shore.ny;
      }
    }
    if (!hits) break;
    u.x += pushX / hits;
    u.y += pushY / hits;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    // Outward normal points land→water; negative dot means driving onto land.
    const into = u.vx * nx + u.vy * ny;
    if (into < 0) {
      u.vx -= into * nx;
      u.vy -= into * ny;
    }
  }

  const c = clampToMap(u.x, u.y);
  u.x = c.x;
  u.y = c.y;
}

/**
 * Keep tanks a few units inland while they still have ground under them.
 * Driving into open water starts a sink countdown (handled by tickTankSink).
 */
function resolveLandUnit(world: WorldState, u: UnitState): void {
  const here = landAt(world.territories, u.x, u.y);
  if (here) {
    const margin = 6;
    const shore = nearestShore(here.poly, u.x, u.y);
    if (shore.inside && shore.depth < margin) {
      const need = margin - shore.depth;
      u.x -= shore.nx * need;
      u.y -= shore.ny * need;
      const intoWater = u.vx * shore.nx + u.vy * shore.ny;
      if (intoWater > 0) {
        u.vx -= intoWater * shore.nx;
        u.vy -= intoWater * shore.ny;
      }
    }
    return;
  }

  // Off the shore — begin sinking unless god mode already covers this hull.
  if (u.godMode || u.kind !== 'tank') return;
  if (u.sinkTimer <= 0) {
    u.sinkTimer = TANK_SINK_TIME;
    beginTankSinkFx(world, u);
  }
}

/** First splash / ripple when a tank leaves solid ground. */
export function beginTankSinkFx(world: WorldState, u: UnitState): void {
  world.effects.push({
    id: world.nextId++,
    kind: 'sink',
    x: u.x,
    y: u.y,
    angle: u.angle,
    life: 0.85,
    maxLife: 0.85,
    scale: 1.05,
    faction: u.faction,
  });
  world.effects.push({
    id: world.nextId++,
    kind: 'splash',
    x: u.x + Math.cos(u.angle) * 6,
    y: u.y + Math.sin(u.angle) * 6,
    angle: u.angle,
    life: 0.55,
    maxLife: 0.55,
    scale: 0.85,
    faction: u.faction,
  });
}

export function applyUnitCommand(world: WorldState, u: UnitState, cmd: UnitCommand): void {
  if (!u.alive) return;
  if (u.invuln > 0) u.invuln = Math.max(0, u.invuln - DT);
  // Docked ships stay tied up until they undock.
  if (u.branch === 'sea' && u.shipDock !== 0) {
    u.vx = 0;
    u.vy = 0;
    if (u.reload > 0) u.reload = Math.max(0, u.reload - DT);
    return;
  }
  // Parked jets and embarked tanks ride their host; embark tick owns pose.
  if (u.embarkedOn > 0 || u.runwayId >= 0) {
    if (u.reload > 0) u.reload = Math.max(0, u.reload - DT);
    if (u.controlLock > 0) u.controlLock = Math.max(0, u.controlLock - DT);
    return;
  }
  // Soft landing approach is steered by tickEmbark.
  if (u.kind === 'fighter' && u.landingProgress > 0) {
    if (u.reload > 0) u.reload = Math.max(0, u.reload - DT);
    return;
  }
  // Sinking tanks ignore helm — tickTankSink owns their motion.
  if (u.sinkTimer > 0) {
    if (u.reload > 0) u.reload = Math.max(0, u.reload - DT);
    return;
  }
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
    // Momentum + wide turning. No top speed: holding forward keeps building speed,
    // and acceleration grows the longer the throttle is held.
    const dry = u.fuel <= 0 && !u.godMode;
    let throttle = clamp(cmd.throttle, -0.35, 1);
    if (dry) throttle = Math.min(throttle, 0.35);
    const steer = clamp(cmd.steer, -1, 1);
    const speed = Math.hypot(u.vx, u.vy);
    const turnScale = 0.35 + 0.65 * (1 - clamp(speed / stats.maxSpeed, 0, 1) * 0.5);
    u.angle = normAngle(u.angle + steer * stats.turnRate * turnScale * DT);
    if (throttle > 0.05) u.throttleHold = (u.throttleHold || 0) + DT;
    else u.throttleHold = Math.max(0, (u.throttleHold || 0) - DT * 3);
    const spool = throttle > 0 ? 1 + (u.throttleHold || 0) / SHIP_SPOOL_TIME : 1;
    const ax = Math.cos(u.angle) * stats.accel * throttle * spool;
    const ay = Math.sin(u.angle) * stats.accel * throttle * spool;
    const drag = dry ? SHIP_DRY_DRAG : UNIT_STATS[u.kind].drag;
    u.vx = (u.vx + ax * DT) * drag;
    u.vy = (u.vy + ay * DT) * drag;
    let sp = Math.hypot(u.vx, u.vy);
    if (dry && sp > SHIP_CRAWL_SPEED) {
      u.vx = (u.vx / sp) * SHIP_CRAWL_SPEED;
      u.vy = (u.vy / sp) * SHIP_CRAWL_SPEED;
      sp = SHIP_CRAWL_SPEED;
    }
    const ceiling = SHIP_SPEED_SAFETY * Math.max(1, Math.min(5, u.cmdSpeed || 1));
    if (sp > ceiling) {
      u.vx = (u.vx / sp) * ceiling;
      u.vy = (u.vy / sp) * ceiling;
      sp = ceiling;
    }
    if (!u.godMode && u.fuel > 0) {
      // Normal cruise burns the tank in about ten minutes; faster runs burn more.
      // Normal cruise is the speed a ship settles at on full throttle before spooling up.
      const kd = UNIT_STATS[u.kind];
      const cruise = Math.max(1, (kd.accel / TICK_HZ) * kd.drag / (1 - kd.drag));
      const ratio = sp / cruise;
      const burn =
        ratio <= 1
          ? SHIP_FUEL_IDLE_BURN + (1 - SHIP_FUEL_IDLE_BURN) * ratio
          : Math.min(SHIP_FUEL_MAX_BURN, 1 + (ratio - 1) * SHIP_FUEL_FAST_BURN);
      u.fuel = Math.max(0, u.fuel - DT * burn);
      if (u.fuel <= 0 && u.faction === world.playerFaction && u.id === world.controlId) {
        world.message = `${u.name} ran out of fuel and can only crawl now. Dock somewhere friendly and press E to refuel.`;
        world.messageT = 4;
      }
    }
  } else if (u.branch === 'air') {
    const dry = u.fuel <= 0;
    const throttle = clamp(cmd.throttle, dry ? 0.15 : 0.2, dry ? 0.42 : 1);
    const boostMul =
      u.takeoffBoost > 0 ? 1 + (TAKEOFF_BOOST_SPEED - 1) * clamp(u.takeoffBoost / 2.5, 0, 1) : 1;
    const afterburner = !dry && (cmd.secondary || u.takeoffBoost > 0) ? 1.35 : 1;
    const steer = clamp(cmd.steer, -1, 1);
    // Bank: turn rate rises with afterburner
    u.angle = normAngle(u.angle + steer * stats.turnRate * (afterburner > 1 ? 1.25 : 1) * DT);
    const targetSp = stats.maxSpeed * throttle * afterburner * boostMul;
    const cur = Math.hypot(u.vx, u.vy);
    const next = cur + (targetSp - cur) * (1 - Math.pow(UNIT_STATS[u.kind].drag, 60 * DT));
    u.vx = Math.cos(u.angle) * next;
    u.vy = Math.sin(u.angle) * next;
    if (!u.godMode) {
      // Takeoff boost burns no extra fuel for the first couple of seconds.
      const burn = afterburner > 1 && u.takeoffBoost <= 0 ? 2.2 : u.takeoffBoost > 0 ? 0.55 : 1;
      u.fuel = Math.max(0, u.fuel - DT * burn);
    }
    if (dry) {
      u.bingoTimer += DT;
    } else {
      u.bingoTimer = 0;
    }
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
    const aimAng = wrapBearing(u.x, u.y, cmd.aimX, cmd.aimY);
    const td = angleDiff(u.turret, aimAng);
    u.turret = normAngle(u.turret + clamp(td, -2.8 * DT, 2.8 * DT));
  }

  // Integrate. Fast ships move in short sub-steps so they cannot skip past islands.
  const moveDist = Math.hypot(u.vx, u.vy) * DT;
  if (u.branch === 'sea' && moveDist > SHIP_SUBSTEP_DIST) {
    const steps = Math.min(64, Math.ceil(moveDist / SHIP_SUBSTEP_DIST));
    for (let i = 0; i < steps; i++) {
      u.x += (u.vx * DT) / steps;
      u.y += (u.vy * DT) / steps;
      const c = clampToMap(u.x, u.y);
      u.x = c.x;
      u.y = c.y;
      applyTerrainConstraints(world, u);
    }
  } else {
    u.x += u.vx * DT;
    u.y += u.vy * DT;
    const c = clampToMap(u.x, u.y);
    u.x = c.x;
    u.y = c.y;
  }

  // Soldiers stay on their home pad via constrainSoldier — skip landAt probes.
  if (u.kind === 'soldier') constrainSoldier(world, u);
  else applyTerrainConstraints(world, u);

  if (u.reload > 0) u.reload -= DT;
}

export function tryFire(
  world: WorldState,
  u: UnitState,
  aimX: number,
  aimY: number,
): boolean {
  // Fully upgraded jets carry only heat seekers, so the gun trigger launches one.
  if (seekersOnly(u)) return tryFireSeeker(world, u);
  if (
    !u.alive ||
    u.reload > 0 ||
    u.ammo < 1 ||
    u.freezeTimer > 0 ||
    u.sinkTimer > 0 ||
    u.embarkedOn > 0 ||
    u.runwayId >= 0 ||
    u.landingProgress > 0
  )
    return false;
  const stats = effectiveStats(u, world.shopHoming, world.shopPathing);
  const ang =
    u.branch === 'land'
      ? u.turret
      : u.branch === 'air'
        ? u.angle
        : wrapBearing(u.x, u.y, aimX, aimY);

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
  // Jets get light seek on rockets so strikes land on ships and armor.
  const jetSeek = u.branch === 'air';
  const shopSeek = stats.homing && (u.godMode || u.angel || u.branch === 'air' || u.branch === 'sea');
  const useHoming = shopSeek || jetSeek;
  const guns = Math.max(1, stats.guns + (u.kind === 'fighter' && world.shopRockets > 0 ? world.shopRockets : 0));
  const spread = guns > 1 ? 0.08 : jetSeek ? 0.04 : 0;

  let targetId = 0;
  if (useHoming) {
    let best: UnitState | null = null;
    const lockRange = (stats.homingRange || stats.fireRange) * (jetSeek && !shopSeek ? 1.15 : 1);
    let bestD = lockRange;
    // Jet prefer weights go as low as 0.75 for ships — widen the raw query so
    // weighted acceptance still sees those candidates.
    const queryR = jetSeek && !shopSeek ? lockRange / 0.75 : lockRange;
    getSpatialHash().queryRadius(u.x, u.y, queryR, enemyScratch);
    for (const o of enemyScratch) {
      if (!o.alive || o.isEscort) continue;
      if (sparedByOwner(world, u.id, o)) continue;
      if (o.faction === u.faction) continue;
      if (world.treaties?.active.length && areAllied(world, o.faction, u.faction)) continue;
      if (o.ghost) continue;
      // Jets prefer ships and tanks for strike lock.
      const prefer =
        jetSeek && !shopSeek
          ? o.branch === 'sea'
            ? 0.75
            : o.branch === 'land'
              ? 0.85
              : 1.1
          : 1;
      const d = wrapDist(u.x, u.y, o.x, o.y) * prefer;
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    targetId = best?.id ?? 0;
  }

  const rocketMul = 1 + world.shopRockets * 0.18;
  for (let i = 0; i < guns; i++) {
    const frac = guns === 1 ? 0 : i / (guns - 1) - 0.5;
    const shotAng = ang + frac * spread * guns;
    const dmg =
      (stats.fireDamage * (u.branch === 'air' ? rocketMul : 1)) / Math.sqrt(guns);
    world.projectiles.push({
      id: world.nextId++,
      ownerId: u.id,
      faction: u.faction,
      x: u.x + Math.cos(shotAng) * (stats.radius + 6),
      y: u.y + Math.sin(shotAng) * (stats.radius + 6),
      vx: Math.cos(shotAng) * speed + u.vx * 0.2,
      vy: Math.sin(shotAng) * speed + u.vy * 0.2,
      life: stats.projectileLife,
      damage: dmg,
      kind: shopSeek ? 'homing' : baseKind,
      homing: useHoming,
      pathing: stats.pathing,
      turnRate: shopSeek ? stats.homingTurn : jetSeek ? 1.55 : 0,
      targetId,
      blast: 0,
      ownerBranch: u.branch,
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
  // Infantry garrisons are not cycled as the player's helm.
  return world.units.filter(
    (u) => u.alive && u.faction === faction && u.kind !== 'soldier',
  );
}

/** Alive friendly jets. Used by the J hotkey. */
export function ownedJets(world: WorldState, faction: FactionId): UnitState[] {
  return friendlyUnits(world, faction).filter((u) => u.kind === 'fighter');
}

/**
 * Pick a random owned jet to jump into.
 * Prefers jets other than `currentId` when any exist; returns null if none owned.
 */
export function pickRandomOwnedJet(
  world: WorldState,
  faction: FactionId,
  currentId: number,
  rand: () => number = Math.random,
): UnitState | null {
  const jets = ownedJets(world, faction);
  if (jets.length === 0) return null;
  const others = jets.filter((u) => u.id !== currentId);
  const pool = others.length > 0 ? others : jets;
  const i = Math.floor(rand() * pool.length) % pool.length;
  return pool[i] ?? null;
}

export function cycleControl(
  world: WorldState,
  faction: FactionId,
  currentId: number,
  dir: 1 | -1,
  skip?: ReadonlySet<number>,
  strictSkip = false,
): number {
  const all = friendlyUnits(world, faction).sort((a, b) => a.id - b.id);
  if (all.length === 0) return 0;
  const free = skip && skip.size > 0 ? all.filter((u) => u.id === currentId || !skip.has(u.id)) : all;
  if (strictSkip && free.length === 0) return 0;
  const list = free.length > 0 ? free : all;
  const idx = list.findIndex((u) => u.id === currentId);
  const next = list[(idx + dir + list.length) % list.length]!;
  return next.id;
}

export function nearestEnemy(
  world: WorldState,
  u: UnitState,
  maxRange = 800,
): UnitState | null {
  // Spatial hash keeps garrison-scale unit counts (~300 soldiers) off the O(n²) path.
  // Tie-break by id so host/client AI picks stay deterministic.
  const hash = getSpatialHash();
  hash.queryRadius(u.x, u.y, maxRange, enemyScratch);
  let best: UnitState | null = null;
  let bestD = maxRange;
  let bestId = 0;
  for (const o of enemyScratch) {
    if (!o.alive || o.id === u.id || o.ghost || o.isEscort) continue;
    const neutral = isNeutralDefender(world, o);
    if (o.faction === u.faction && !neutral) continue;
    if (!neutral && world.treaties?.active.length && o.faction !== u.faction && areAllied(world, o.faction, u.faction)) continue;
    // Neutral defenders do not target each other.
    if (u.kind === 'soldier' && neutral && o.kind === 'soldier') continue;
    const d = wrapDist(u.x, u.y, o.x, o.y);
    if (d < bestD || (d === bestD && (!best || o.id < bestId))) {
      bestD = d;
      best = o;
      bestId = o.id;
    }
  }
  return best;
}


/** Distance to the nearest shoreline; negative when the point is inland. */
export function shoreClearance(world: WorldState, x: number, y: number): number {
  let best = Infinity;
  // Progressive bbox cull: once we have a candidate, skip farther islands.
  const near = landNear(world.territories, x, y, 2400, landScratch);
  for (const t of near) {
    const shore = nearestShore(t.poly, x, y);
    if (shore.inside) return -shore.depth;
    if (shore.depth < best) best = shore.depth;
  }
  return best === Infinity ? 9999 : best;
}

/** True when a unit of this branch may stand at the point. */
export function validSpot(world: WorldState, branch: UnitState['branch'], x: number, y: number): boolean {
  // Toroidal map — no edge pads; wrap first so seam-adjacent water stays valid.
  const p = wrapPos(x, y, world.config.mapWidth, world.config.mapHeight);
  if (branch === 'air') return true;
  const onLand = landAt(world.territories, p.x, p.y) !== null;
  if (branch === 'land') return onLand;
  // Sea: open water with beach clearance so hulls (and teleports) never spawn ashore.
  return !onLand && shoreClearance(world, p.x, p.y) >= 14;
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
  const hash = getSpatialHash();
  hash.rebuild(world.units);
  // Pair keys as a*N+b — ids stay well below 1e5 in a match.
  const seen = new Set<number>();
  for (const a of world.units) {
    if (!a.alive || a.ghost || a.sinkTimer > 0 || a.embarkedOn > 0 || a.runwayId >= 0) continue;
    // Skip soldier↔soldier separation — garrisons cluster on pads by design.
    if (a.kind === 'soldier') continue;
    const ra = UNIT_STATS[a.kind].radius * (a.cmdSize || 1);
    hash.queryRadius(a.x, a.y, ra * 3 + 40, unitScratch);
    for (const b of unitScratch) {
      if (
        b.id <= a.id ||
        b.ghost ||
        b.sinkTimer > 0 ||
        b.embarkedOn > 0 ||
        b.runwayId >= 0 ||
        b.branch !== a.branch
      )
        continue;
      if (b.kind === 'soldier') continue;
      const pair = a.id * 100000 + b.id;
      if (seen.has(pair)) continue;
      seen.add(pair);
      const minD = (ra + UNIT_STATS[b.kind].radius * (b.cmdSize || 1)) * (a.branch === 'air' ? 0.9 : 0.82);
      const dlt = wrapDelta(a.x, a.y, b.x, b.y);
      const dx = dlt.x;
      const dy = dlt.y;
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
  const p = wrapPos(u.x + dx, u.y + dy);
  if (u.branch !== 'air' && u.kind !== 'amphib' && !validSpot(world, u.branch, p.x, p.y)) return;
  u.x = p.x;
  u.y = p.y;
}

/** Nearest friendly carrier deck under a jet (hover / overfly). */
export function nearFriendlyCarrier(
  world: WorldState,
  u: UnitState,
  radius = 95,
): UnitState | null {
  return nearCarrier(world, u, radius, true);
}

/**
 * Magazine, fuel, and hull work at friendly pads.
 * Jets: airfield apron or carrier deck. Tanks: depot / base. Ships: port pier.
 */
export function tickSupply(world: WorldState): void {
  for (const u of world.units) {
    if (!u.alive) continue;
    const stats = UNIT_STATS[u.kind];
    const home = landAt(world.territories, u.x, u.y);
    const friendly = home !== null && world.ownership[home.id] === u.faction;
    let state: UnitState['resupply'] = 'none';

    if (u.kind === 'fighter') {
      // Parked jets are serviced in tickEmbark; hovering over a friendly pad still tops off.
      if (u.embarkedOn > 0 || u.runwayId >= 0) {
        u.resupply =
          u.hp < u.maxHp ? 'repairing' : u.fuel < jetFuelCap(u) ? 'refueling' : u.ammo < u.maxAmmo ? 'rearming' : 'refueling';
        continue;
      }
      const onField =
        friendly &&
        home !== null &&
        (home.kind === 'airbase' || home.hasRunway);
      const onDeck = nearFriendlyCarrier(world, u) !== null;
      const pad = onField || onDeck;
      if (pad) {
        if (u.fuel < jetFuelCap(u)) {
          u.fuel = Math.min(jetFuelCap(u), u.fuel + (onDeck ? 11 : 14) * DT);
          state = 'refueling';
        }
        if (u.ammo < u.maxAmmo) {
          u.ammo = Math.min(u.maxAmmo, u.ammo + stats.ammoRegen * 6 * DT);
          if (state === 'none') state = 'rearming';
        }
        if (u.hp < u.maxHp) {
          u.hp = Math.min(u.maxHp, u.hp + 10 * DT);
          if (state === 'none') state = 'repairing';
        }
        u.bingoTimer = 0;
      } else if (u.ammo < u.maxAmmo) {
        u.ammo = Math.min(u.maxAmmo, u.ammo + stats.ammoRegen * DT);
      }
    } else if (u.branch === 'land') {
      if (u.embarkedOn > 0) {
        u.resupply = 'none';
        continue;
      }
      const atDepot =
        friendly &&
        home !== null &&
        (home.kind === 'land' || home.kind === 'port' || home.kind === 'airbase') &&
        dist(u.x, u.y, home.depot.x, home.depot.y) < 78;
      if (atDepot) {
        if (u.ammo < u.maxAmmo) {
          u.ammo = Math.min(u.maxAmmo, u.ammo + stats.ammoRegen * 7 * DT);
          state = 'rearming';
        }
        if (u.hp < u.maxHp) {
          u.hp = Math.min(u.maxHp, u.hp + 14 * DT);
          state = state === 'none' ? 'repairing' : state;
        }
      } else if (u.ammo < u.maxAmmo) {
        u.ammo = Math.min(u.maxAmmo, u.ammo + stats.ammoRegen * (friendly ? 3 : 1) * DT);
      }
    } else {
      // Ships rearm at friendly piers; slow trickle elsewhere.
      const atPort =
        friendly &&
        home !== null &&
        home.kind === 'port' &&
        dist(u.x, u.y, home.dock.x, home.dock.y) < 160;
      const nearPier = !atPort && nearFriendlyPortDock(world, u, 150);
      if (atPort || nearPier) {
        if (u.ammo < u.maxAmmo) {
          u.ammo = Math.min(u.maxAmmo, u.ammo + stats.ammoRegen * 6 * DT);
          state = 'rearming';
        }
        if (u.hp < u.maxHp) {
          u.hp = Math.min(u.maxHp, u.hp + 6 * DT);
          if (state === 'none') state = 'repairing';
        }
      } else if (u.ammo < u.maxAmmo) {
        u.ammo = Math.min(u.maxAmmo, u.ammo + stats.ammoRegen * DT);
      }
    }

    u.resupply = state;
  }
}

function nearFriendlyPortDock(world: WorldState, u: UnitState, radius: number): boolean {
  for (const t of world.territories) {
    if (t.kind !== 'port' || world.ownership[t.id] !== u.faction) continue;
    if (dist(u.x, u.y, t.dock.x, t.dock.y) < radius) return true;
  }
  return false;
}

/**
 * Landing ships unload from the waterline (they no longer drive inland) and
 * rearm cargo at friendly ports.
 */
export function tickLandings(world: WorldState, rng: Rng): void {
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'amphib') continue;
    const beach = nearestHostileShore(world, u.faction, u.x, u.y, 70);
    if (beach) {
      if (u.cargo > 0 && Math.hypot(u.vx, u.vy) < 45 && (world.tick + u.id) % 40 === 0) {
        const ax = beach.x - beach.nx * 28;
        const ay = beach.y - beach.ny * 28;
        const spot = findSpawn(world, rng, 'tank', ax, ay, 110);
        if (validSpot(world, 'land', spot.x, spot.y)) {
          const t = createUnit(world, rng, u.faction, 'tank', spot.x, spot.y, u.angle);
          t.aiMode = 'capture';
          const landed = landAt(world.territories, spot.x, spot.y);
          if (landed) t.aiTarget = landed.id;
          world.units.push(t);
          u.cargo -= 1;
          world.events.push({ type: 'land', x: spot.x, y: spot.y, unitId: t.id, faction: u.faction });
          if (u.faction === world.playerFaction) {
            world.message = 'Your tanks are ashore.';
            world.messageT = 2.5;
          }
        }
      }
    } else if (u.cargo < AMPHIB_CARGO && (world.tick + u.id) % 220 === 0) {
      for (const t of world.territories) {
        if (t.kind === 'port' && world.ownership[t.id] === u.faction && dist(u.x, u.y, t.dock.x, t.dock.y) < 200) {
          u.cargo += 1;
          break;
        }
      }
    }
  }
}

function nearestHostileShore(
  world: WorldState,
  faction: FactionId,
  x: number,
  y: number,
  maxDist: number,
): { x: number; y: number; nx: number; ny: number } | null {
  let best: { x: number; y: number; nx: number; ny: number; d: number } | null = null;
  for (const t of world.territories) {
    if (t.kind === 'sea') continue;
    if (world.ownership[t.id] === faction) continue;
    const shore = nearestShore(t.poly, x, y);
    if (shore.depth > maxDist) continue;
    if (!best || shore.depth < best.d) {
      best = { x: shore.x, y: shore.y, nx: shore.nx, ny: shore.ny, d: shore.depth };
    }
  }
  return best;
}
