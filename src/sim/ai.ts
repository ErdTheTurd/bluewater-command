import {
  CARRIER_JET_CAP,
  DIFFICULTIES,
  type DifficultyTuning,
  DT,
  RUNWAY_PAD_RADIUS,
  UNIT_STATS,
} from './constants';
import { angleDiff, clamp, dist, normAngle, polyCentroid } from './math';
import { isLandKind, landAt } from './map';
import { SHIP_FUEL_MAX } from './constants';
import { jetFuelCap } from './veterancy';
import { findSeekerLock, tryFireSeeker } from './seekers';
import { dockTargetFor, isDocked, nearestShipRefuelPoint, shipNeedsFuel } from './shipfuel';
import type { UnitCommand, UnitState, WorldState } from './types';
import { emptyCommand } from './commands';
import { nearestEnemy, nearFriendlyCarrier, tryFire } from './units';
import {
  findLoadShip,
  findUnloadShoreTarget,
  nearFriendlyRunway,
  parkedJetsOn,
  parkedJetsOnRunway,
  runwayCap,
  shipCanUnload,
  tanksAboard,
  tankCapFor,
} from './embark';
import { getSpatialHash } from './spatial';
import type { Rng } from './rng';
import { gameModeOf, modeObjectiveZones } from './modes';
import { areAllied } from './treaties';
import { wrapBearing } from './wrap';
import { isNeutralDefender } from './powers/spare';
import { autodriveCommand } from './powers/autodrive';

/** Drive a non-player unit through the shared command interface. */
export function aiCommand(
  world: WorldState,
  u: UnitState,
  rng: Rng,
): UnitCommand {
  const cmd = emptyCommand(u.id);
  if (isDocked(u)) {
    // Cast off once fueled and, if tanks were waiting, once loaded or no room left.
    const full = u.fuel >= SHIP_FUEL_MAX - 1 && u.hp >= u.maxHp - 1;
    const aboard = tanksAboard(world, u.id).length;
    if (full && (aboard > 0 || rng.chance(0.08))) cmd.throttle = 1;
    return cmd;
  }
  if (u.sinkTimer > 0) {
    cmd.throttle = 0;
    return cmd;
  }
  const diff = DIFFICULTIES[world.config.difficulty] ?? DIFFICULTIES.fleet;
  // Parked jet: finish pad work, then launch.
  if (u.kind === 'fighter' && (u.embarkedOn > 0 || u.runwayId >= 0)) {
    const ready = u.fuel >= jetFuelCap(u) - 1 && u.ammo >= u.maxAmmo - 1 && u.hp >= u.maxHp - 1;
    if (ready && rng.chance(diff.aiLaunchChance)) cmd.throttle = 1;
    return cmd;
  }
  // Embarked tank: wait for a docked drop near enemy land, then unload.
  if (u.kind === 'tank' && u.embarkedOn > 0) {
    const ship = world.units.find((s) => s.id === u.embarkedOn && s.alive);
    if (ship && shipCanUnload(world, ship)) {
      const drop = findUnloadShoreTarget(world, ship, u.faction);
      if (drop && dist(ship.x, ship.y, drop.x, drop.y) < 220 && rng.chance(diff.aiUnloadChance)) {
        cmd.interact = true;
      }
    }
    return cmd;
  }
  // Garrison infantry — including neutral island defenders — hold and shoot.
  if (u.kind === 'soldier' || isNeutralDefender(world, u)) {
    return soldierCommand(world, u, rng, diff);
  }

  u.aiTimer -= DT;
  if (u.aiTimer <= 0) {
    pickMode(world, u, rng, diff);
    focusModeObjective(world, u, rng);
    u.aiTimer = rng.range(diff.aiReactMin, diff.aiReactMax);
  }

  const targetPos = resolveTarget(world, u);
  const enemy = nearestEnemy(world, u, u.branch === 'air' ? 780 : 520);

  if (targetPos) {
    const desired = wrapBearing(u.x, u.y, targetPos.x, targetPos.y);
    const ad = angleDiff(u.angle, desired);
    cmd.steer = clamp(ad * 1.8, -1, 1);
    const d = dist(u.x, u.y, targetPos.x, targetPos.y);
    if (u.branch === 'air') {
      cmd.throttle = d > 180 ? 1 : 0.55;
      cmd.secondary =
        d > 400 &&
        Math.abs(ad) < 0.4 &&
        u.fuel > 14 &&
        (diff.aiAfterburnerChance >= 1 || rng.chance(diff.aiAfterburnerChance));
    } else if (u.branch === 'sea') {
      cmd.throttle = d > 120 ? (Math.abs(ad) < 0.9 ? 1 : 0.45) : 0.15;
    } else {
      cmd.throttle = d > 60 ? (Math.abs(ad) < 0.7 ? 1 : 0.45) : 0.08;
    }
  } else {
    cmd.throttle = u.branch === 'air' ? 0.6 : 0.2;
    cmd.steer = Math.sin(world.time * 0.4 + u.id) * 0.3;
  }

  // Aim / fire
  if (enemy) {
    const stats = UNIT_STATS[u.kind];
    const range = stats.fireRange;
    const d = dist(u.x, u.y, enemy.x, enemy.y);
    const jitter = diff.aiAimJitter;
    const lead =
      diff.aiBallisticLead > 0
        ? Math.min(1.15, d / Math.max(1, stats.projectileSpeed)) * diff.aiBallisticLead
        : (0.15 + enemy.hp * 0.0005) * diff.aiLeadFactor;
    const ax = enemy.x + enemy.vx * lead + rng.range(-jitter, jitter);
    const ay = enemy.y + enemy.vy * lead + rng.range(-jitter, jitter);
    cmd.aimX = ax;
    cmd.aimY = ay;
    const facing =
      u.branch === 'land'
        ? Math.abs(angleDiff(u.turret, wrapBearing(u.x, u.y, ax, ay)))
        : Math.abs(angleDiff(u.angle, wrapBearing(u.x, u.y, ax, ay)));
    if (d < range && facing < (u.branch === 'sea' ? 1.4 : 0.55)) {
      const fireProb =
        diff.aiAggro < 0.85
          ? clamp(0.28 + diff.aiAggro * 0.56, 0.34, 0.76)
          : clamp(0.55 + diff.aiAggro * 0.25, 0.55, 0.98);
      cmd.fire = rng.chance(fireProb);
    }
    // Engage overrides soft patrol
    if (u.aiMode === 'patrol' || u.aiMode === 'hold' || u.aiMode === 'cover') {
      if (d < range * 1.3) {
        const desired = wrapBearing(u.x, u.y, enemy.x, enemy.y);
        const ad = angleDiff(u.angle, desired);
        if (u.branch === 'sea') {
          const side = desired + (ad > 0 ? Math.PI / 2 : -Math.PI / 2);
          const sad = angleDiff(u.angle, side);
          cmd.steer = clamp(sad * 1.5, -1, 1);
          cmd.throttle = d < range * 0.5 ? 0.35 : 0.8;
        } else {
          cmd.steer = clamp(ad * 2, -1, 1);
          cmd.throttle = d < range * 0.4 ? 0.5 : 1;
        }
      }
    }
  } else {
    cmd.aimX = u.x + Math.cos(u.angle) * 200;
    cmd.aimY = u.y + Math.sin(u.angle) * 200;
  }

  // Fighter bingo fuel → return to field or carrier
  if (u.kind === 'fighter' && u.fuel < 14) {
    u.aiMode = 'return';
  }

  // Request a pad landing once close and slow over a friendly carrier or runway.
  if (u.kind === 'fighter' && u.aiMode === 'return' && u.landingProgress <= 0) {
    const strip = nearFriendlyRunway(world, u, RUNWAY_PAD_RADIUS);
    if (strip && parkedJetsOnRunway(world, strip.id).length < runwayCap(strip)) {
      const sp = Math.hypot(u.vx, u.vy);
      if (sp < 140 && rng.chance(0.55)) cmd.interact = true;
    }
    const deck = nearFriendlyCarrier(world, u, 90);
    if (deck && parkedJetsOn(world, deck.id).length < CARRIER_JET_CAP) {
      const sp = Math.hypot(u.vx, u.vy);
      if (sp < 140 && rng.chance(0.55)) cmd.interact = true;
    }
  }

  // Tanks board a docked friendly ship when headed for another island.
  if (u.kind === 'tank' && u.embarkedOn <= 0 && (u.aiMode === 'capture' || u.aiMode === 'patrol')) {
    const ship = findLoadShip(world, u);
    if (ship && dist(u.x, u.y, ship.x, ship.y) < 80 && rng.chance(0.45)) {
      cmd.interact = true;
    } else if (ship && dist(u.x, u.y, ship.x, ship.y) < 360) {
      // Steer toward the ramp.
      const desired = wrapBearing(u.x, u.y, ship.x, ship.y);
      cmd.steer = clamp(angleDiff(u.angle, desired) * 1.8, -1, 1);
      cmd.throttle = 0.7;
    }
  }

  // Transports with armor aboard sail toward enemy shores and unload.
  if (u.branch === 'sea' && tanksAboard(world, u.id).length > 0) {
    const drop = findUnloadShoreTarget(world, u, u.faction);
    if (drop) {
      const desired = wrapBearing(u.x, u.y, drop.x, drop.y);
      cmd.steer = clamp(angleDiff(u.angle, desired) * 1.6, -1, 1);
      cmd.throttle = dist(u.x, u.y, drop.x, drop.y) > 140 ? 0.85 : 0.2;
      if (shipCanUnload(world, u) && dist(u.x, u.y, drop.x, drop.y) < 200 && rng.chance(0.5)) {
        cmd.interact = true;
      }
    }
  }

  // Ships low on fuel, or waiting to pick up tanks at a friendly port, dock with E.
  if (u.branch === 'sea' && u.embarkedOn <= 0) {
    const wantsTanks =
      u.aiMode === 'return' &&
      tanksAboard(world, u.id).length < tankCapFor(u.kind) &&
      world.units.some(
        (t) => t.alive && t.kind === 'tank' && t.faction === u.faction && t.embarkedOn <= 0 && dist(t.x, t.y, u.x, u.y) < 500,
      );
    const wantsDock = shipNeedsFuel(u) || u.hp < u.maxHp * 0.6 || wantsTanks;
    const target = wantsDock ? dockTargetFor(world, u) : null;
    if (target) {
      cmd.interact = true;
      cmd.throttle = 0;
    } else if (shipNeedsFuel(u) || wantsTanks) {
      const spot = nearestShipRefuelPoint(world, u);
      if (spot) {
        const desired = wrapBearing(u.x, u.y, spot.x, spot.y);
        const ad = angleDiff(u.angle, desired);
        const d = dist(u.x, u.y, spot.x, spot.y);
        cmd.steer = clamp(ad * 1.8, -1, 1);
        cmd.throttle = d > 220 ? (Math.abs(ad) < 0.9 ? 1 : 0.45) : 0.3;
      }
    }
  }

  avoidTerrain(world, u, cmd);
  return cmd;
}

function blockedAt(world: WorldState, u: UnitState, x: number, y: number): boolean {
  if (u.branch === 'air') return false;
  const land = landAt(world.territories, x, y) !== null;
  return u.branch === 'land' ? !land : land;
}

/** Look-ahead steering: ships keep off the beach, tanks keep off the water. */
function avoidTerrain(world: WorldState, u: UnitState, cmd: UnitCommand): void {
  if (u.branch === 'air') return;
  if (u.sinkTimer > 0) {
    cmd.throttle = 0;
    cmd.steer = 0;
    return;
  }
  const sp = Math.hypot(u.vx, u.vy);
  const r = UNIT_STATS[u.kind].radius;
  // Tanks look farther and sample more bearings so they never nose into the surf.
  const look =
    u.branch === 'land'
      ? 52 + r + Math.min(40, sp * 0.45)
      : Math.max(90, sp * 1.9 + r * 1.4);
  const probe = (a: number, dist = look) =>
    blockedAt(
      world,
      u,
      u.x + Math.cos(u.angle + a) * dist,
      u.y + Math.sin(u.angle + a) * dist,
    );
  const near = u.branch === 'land' ? look * 0.55 : look;
  const ahead =
    probe(0) ||
    probe(0.35) ||
    probe(-0.35) ||
    (u.branch === 'land' && (probe(0, near) || probe(0.55) || probe(-0.55)));
  if (!ahead && !probe(0.5) && !probe(-0.5)) return;
  const left = probe(-0.9) || (u.branch === 'land' && probe(-1.15));
  const right = probe(0.9) || (u.branch === 'land' && probe(1.15));
  if (right && !left) cmd.steer = -1;
  else if (left && !right) cmd.steer = 1;
  else cmd.steer = probe(0.5) && !probe(-0.5) ? -1 : 1;
  if (u.branch === 'land') {
    // Hard brake when water is dead ahead — drowning is not a valid AI plan.
    cmd.throttle = probe(0) || probe(0, near) ? 0 : Math.min(cmd.throttle, 0.22);
  } else {
    cmd.throttle = Math.min(cmd.throttle, 0.45);
  }
}

/** Hold the home island and fire on anything hostile that comes close. */
function soldierCommand(world: WorldState, u: UnitState, rng: Rng, diff: DifficultyTuning): UnitCommand {
  const cmd = emptyCommand(u.id);
  const home = u.homeTerritory >= 0 ? world.territories[u.homeTerritory] : null;
  // tickAi already staggers which soldiers run; when we do, always reacquire.
  // Skip avoidTerrain — constrainSoldier keeps them on the pad cheaply.
  const enemy = nearestEnemy(world, u, UNIT_STATS.soldier.fireRange * 1.35);
  if (enemy) {
    const ax = enemy.x + enemy.vx * 0.1;
    const ay = enemy.y + enemy.vy * 0.1;
    cmd.aimX = ax;
    cmd.aimY = ay;
    const desired = wrapBearing(u.x, u.y, ax, ay);
    const ad = angleDiff(u.angle, desired);
    cmd.steer = clamp(ad * 2.2, -1, 1);
    const d = dist(u.x, u.y, enemy.x, enemy.y);
    cmd.throttle = d > 70 ? 0.55 : 0.05;
    const facing = Math.abs(angleDiff(u.turret, desired));
    if (d < UNIT_STATS.soldier.fireRange && facing < 0.5) {
      const p = diff.id === 'fleet' ? 0.7 : clamp(0.35 + diff.aiAggro * 0.38, 0.38, 0.94);
      cmd.fire = rng.chance(p);
    }
  } else if (home) {
    const desired = wrapBearing(u.x, u.y, home.depot.x, home.depot.y);
    const ad = angleDiff(u.angle, desired);
    cmd.steer = clamp(ad * 1.4, -1, 1);
    const d = dist(u.x, u.y, home.depot.x, home.depot.y);
    cmd.throttle = d > 36 ? 0.35 : 0;
    cmd.aimX = u.x + Math.cos(u.angle) * 80;
    cmd.aimY = u.y + Math.sin(u.angle) * 80;
  }
  return cmd;
}

function pickMode(
  world: WorldState,
  u: UnitState,
  rng: Rng,
  diff: DifficultyTuning,
): void {
  const aggro = diff.aiAggro;
  const coord = diff.aiCoord;
  const owned = world.territories.filter((t) => world.ownership[t.id] === u.faction);
  const enemyLand = world.territories.filter(
    (t) =>
      isLandKind(t.kind) &&
      world.ownership[t.id] !== u.faction,
  );
  const scanRange = coord >= 0.85 ? 1250 : 900;
  const enemy = nearestEnemy(world, u, scanRange);
  const islandThreat =
    coord >= 0.75 && owned.length > 0
      ? world.units.find(
          (o) =>
            o.alive &&
            o.faction !== u.faction &&
            !o.ghost &&
            !o.isEscort &&
            o.kind !== 'soldier' &&
            dist(u.x, u.y, o.x, o.y) < 1600 &&
            owned.some((t) => isLandKind(t.kind) && dist(o.x, o.y, t.depot.x, t.depot.y) < 360),
        ) ?? null
      : null;

  if (u.kind === 'fighter') {
    if (u.fuel < 16 || u.hp < u.maxHp * 0.45) {
      u.aiMode = 'return';
      const home = owned.find((t) => t.kind === 'airbase') ?? owned[0];
      u.aiTarget = home ? home.id : 0;
      return;
    }
    // Coordinated defense: scramble jets onto enemies pressing a friendly island.
    if (islandThreat && rng.chance(0.4 + coord * 0.45)) {
      u.aiMode = islandThreat.branch === 'sea' ? 'strike' : 'intercept';
      u.aiTarget = islandThreat.id;
      return;
    }
    // Prefer striking ships, then cover friendlies, then intercept.
    const ship = nearestEnemyShip(world, u, scanRange);
    if (ship && rng.chance(clamp(0.32 + aggro * 0.42, 0.25, 0.96))) {
      u.aiMode = 'strike';
      u.aiTarget = ship.id;
      return;
    }
    if (enemy && rng.chance(0.4 + aggro * 0.25)) {
      u.aiMode = 'intercept';
      u.aiTarget = enemy.id;
      return;
    }
    const fleet = world.units.find(
      (o) => o.alive && o.faction === u.faction && o.branch === 'sea' && o.kind !== 'amphib',
    );
    if (fleet && rng.chance(0.35)) {
      u.aiMode = 'cover';
      u.aiTarget = fleet.id;
      return;
    }
    u.aiMode = 'patrol';
    u.aiTarget = rng.pick(world.territories).id;
    return;
  }

  if (u.kind === 'tank') {
    const here = landAt(world.territories, u.x, u.y);
    // Prefer clearing garrison infantry / armor on the same island.
    const landFoe =
      enemy &&
      enemy.branch === 'land' &&
      landAt(world.territories, enemy.x, enemy.y) &&
      (!here || landAt(world.territories, enemy.x, enemy.y)?.id === here.id);
    if (
      landFoe &&
      dist(u.x, u.y, enemy!.x, enemy!.y) < 520 &&
      rng.chance(0.7 + aggro * 0.15)
    ) {
      u.aiMode = 'attack';
      u.aiTarget = enemy!.id;
      return;
    }
    // Push onto enemy or neutral land so the shared capture rules can fire.
    if (here && world.ownership[here.id] !== u.faction) {
      u.aiMode = 'capture';
      u.aiTarget = here.id;
      return;
    }
    if (here) {
      u.aiTarget = here.id;
      u.aiMode = 'patrol';
      if (dist(u.x, u.y, here.depot.x, here.depot.y) > 90 && rng.chance(0.55)) {
        u.aiMode = 'capture';
      }
    } else if (enemyLand.length && rng.chance(0.25 + aggro * 0.15)) {
      // Idle tanks may be stranded; amphib work usually brings them ashore.
      const tip = rng.pick(enemyLand);
      u.aiMode = 'capture';
      u.aiTarget = tip.id;
    }
    return;
  }

  if (u.kind === 'amphib') {
    if (u.cargo > 0 && enemyLand.length) {
      const near = [...enemyLand]
        .sort(
          (a, b) =>
            dist(u.x, u.y, a.depot.x, a.depot.y) - dist(u.x, u.y, b.depot.x, b.depot.y),
        )
        .slice(0, 4);
      const unguarded = near.filter(
        (t) =>
          !world.units.some(
            (o) =>
              o.alive &&
              o.faction !== u.faction &&
              o.branch === 'land' &&
              landAt(world.territories, o.x, o.y)?.id === t.id,
          ),
      );
      u.aiMode = 'invade';
      u.aiTarget = rng.pick(unguarded.length && rng.chance(0.55 + aggro * 0.25) ? unguarded : near).id;
      return;
    }
    u.aiMode = 'return';
    return;
  }

  // Ships
  if (u.kind === 'carrier') {
    // Stay near a friendly port so jets can recover and tanks can board.
    u.aiMode = 'hold';
    const port = owned.find((t) => t.kind === 'port') ?? owned[0];
    u.aiTarget = port?.id ?? 0;
    return;
  }

  // Freighters with free tank space linger at friendly piers for embark.
  // (Amphibs already returned above when empty or invading.)
  if (
    (u.kind === 'cruiser' || u.kind === 'destroyer' || u.kind === 'frigate') &&
    tanksAboard(world, u.id).length < tankCapFor(u.kind) &&
    rng.chance(0.2)
  ) {
    const port = owned.find((t) => t.kind === 'port');
    if (port) {
      u.aiMode = 'return';
      u.aiTarget = port.id;
      return;
    }
  }

  if (islandThreat && rng.chance(0.35 + coord * 0.5)) {
    u.aiMode = 'attack';
    u.aiTarget = islandThreat.id;
    return;
  }

  if (enemy && rng.chance(clamp(0.25 + aggro * 0.38, 0.22, 0.96))) {
    u.aiMode = 'attack';
    u.aiTarget = enemy.id;
    return;
  }

  if (enemyLand.length && (u.kind === 'destroyer' || u.kind === 'cruiser') && rng.chance(clamp(0.35 * aggro, 0.08, 0.85))) {
    u.aiMode = 'escort';
    const coast =
      enemyLand.find((t) => t.kind === 'port') ??
      enemyLand.find((t) => t.kind === 'airbase') ??
      enemyLand[0]!;
    u.aiTarget = coast.id;
    return;
  }

  u.aiMode = 'patrol';
  const seas = world.territories.filter((t) => t.kind === 'sea');
  u.aiTarget = rng.pick(seas.length ? seas : world.territories).id;
}

function nearestEnemyShip(_world: WorldState, u: UnitState, maxRange: number): UnitState | null {
  const hash = getSpatialHash();
  const hits = hash.queryRadius(u.x, u.y, maxRange);
  let best: UnitState | null = null;
  let bestD = maxRange;
  let bestId = 0;
  for (const o of hits) {
    if (!o.alive || o.faction === u.faction || o.ghost || o.isEscort) continue;
    if (o.branch !== 'sea') continue;
    const d = dist(u.x, u.y, o.x, o.y);
    if (d < bestD || (d === bestD && (!best || o.id < bestId))) {
      bestD = d;
      best = o;
      bestId = o.id;
    }
  }
  return best;
}


/**
 * In Key Islands and King of the Hill, units often head for the islands that win the match.
 * In Last Fleet Standing and Survival they lean harder on hunting enemy units.
 */
function focusModeObjective(world: WorldState, u: UnitState, rng: Rng): void {
  const mode = gameModeOf(world);
  if (mode === 'standard' || mode === 'roman') return;
  if (u.kind === 'carrier') return;
  const goals = modeObjectiveZones(world).filter((id) => world.ownership[id] !== u.faction);
  if (goals.length && (u.aiMode !== 'attack' || rng.chance(0.5)) && rng.chance(0.6)) {
    let best = goals[0]!;
    let bestD = Infinity;
    for (const id of goals) {
      const t = world.territories[id]!;
      const d = dist(u.x, u.y, t.depot.x, t.depot.y);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    u.aiTarget = best;
    u.aiMode = u.kind === 'amphib' ? 'invade' : 'capture';
    return;
  }
  if ((mode === 'lastfleet' || mode === 'survival') && u.aiMode !== 'attack' && rng.chance(0.45)) {
    const foe = nearestEnemy(world, u, 2600);
    if (foe && !areAllied(world, foe.faction, u.faction)) {
      u.aiMode = 'attack';
      u.aiTarget = foe.id;
    }
  }
}

function resolveTarget(
  world: WorldState,
  u: UnitState,
): { x: number; y: number } | null {
  if (u.aiMode === 'attack' || u.aiMode === 'intercept' || u.aiMode === 'strike') {
    const enemy = world.units.find((o) => o.id === u.aiTarget && o.alive);
    if (enemy) {
      // Tanks refuse waterborne chase targets so pathing stays ashore.
      if (u.branch === 'land' && landAt(world.territories, enemy.x, enemy.y) === null) {
        return null;
      }
      return { x: enemy.x, y: enemy.y };
    }
  }
  if (u.aiMode === 'cover') {
    const mate = world.units.find((o) => o.id === u.aiTarget && o.alive);
    if (mate) {
      const k = world.time * 0.5 + u.id;
      return { x: mate.x + Math.cos(k) * 140, y: mate.y + Math.sin(k) * 140 };
    }
  }
  if (u.aiMode === 'return') {
    // Prefer runway / airbase, then carrier deck, then any port.
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const t of world.territories) {
      if (world.ownership[t.id] !== u.faction) continue;
      const wantAir =
        u.kind === 'fighter' && (t.kind === 'airbase' || t.hasRunway);
      const wantPort = u.kind !== 'fighter' && t.kind === 'port';
      if (!wantAir && !wantPort) continue;
      const p = wantAir ? t.depot : t.dock;
      const d = dist(u.x, u.y, p.x, p.y);
      // Prefer true airbases slightly over short strips.
      const bias = u.kind === 'fighter' && t.kind === 'airbase' ? 0.85 : 1;
      const score = d * bias;
      if (score < bestD) {
        bestD = score;
        best = p;
      }
    }
    if (u.kind === 'fighter') {
      const deck = nearFriendlyCarrier(world, u, 2000);
      if (deck) {
        const d = dist(u.x, u.y, deck.x, deck.y);
        if (d < bestD) best = { x: deck.x, y: deck.y };
      }
    }
    if (best) return { ...best };
  }
  if (u.aiMode === 'capture') {
    const terr = world.territories[u.aiTarget];
    if (terr) return { ...terr.depot };
  }
  const terr = world.territories[u.aiTarget];
  if (terr) {
    if (u.branch === 'sea' && u.kind !== 'amphib' && terr.kind !== 'sea') return { ...terr.dock };
    const c = polyCentroid(terr.poly);
    if (terr.kind === 'sea' && u.branch !== 'land') {
      const k = world.time * 0.12 + u.id * 1.7;
      return { x: c.x + Math.cos(k) * 220, y: c.y + Math.sin(k * 1.3) * 180 };
    }
    if (u.branch === 'land') return { ...terr.depot };
    return c;
  }
  return null;
}

/** Apply AI commands + optional fire for all non-controlled units of AI factions. */
export function tickAi(
  world: WorldState,
  rng: Rng,
  applyCmd: (u: UnitState, c: UnitCommand) => void,
  skipUnitIds?: ReadonlySet<number>,
): void {
  for (const u of world.units) {
    if (!u.alive) continue;
    if (u.id === world.controlId) continue;
    if (skipUnitIds?.has(u.id)) continue;
    const f = world.factions[u.faction];
    if (!f || !f.alive) continue;
    // Stagger target acquisition for garrison infantry; still apply motion/reload every tick.
    if (u.kind === 'soldier' && (world.tick + u.id) % 6 !== 0) {
      const coast = emptyCommand(u.id);
      coast.aimX = u.x + Math.cos(u.turret) * 60;
      coast.aimY = u.y + Math.sin(u.turret) * 60;
      coast.throttle = Math.hypot(u.vx, u.vy) > 8 ? 0.15 : 0;
      applyCmd(u, coast);
      continue;
    }
    // Autodrive units (including teammates from /all-auto-drive) use the same brain.
    const auto = autodriveCommand(world, u);
    if (auto) {
      const cmd = emptyCommand(u.id);
      cmd.throttle = auto.throttle;
      cmd.steer = auto.steer;
      cmd.aimX = auto.aimX;
      cmd.aimY = auto.aimY;
      cmd.fire = auto.fire;
      if (auto.interact) cmd.interact = true;
      applyCmd(u, cmd);
      if (cmd.fire) tryFire(world, u, cmd.aimX, cmd.aimY);
      if (u.kind === 'fighter' && (cmd.fire || cmd.seeker) && findSeekerLock(world, u)) tryFireSeeker(world, u);
      continue;
    }
    // Friendly AI for player's other units + rival AI
    const cmd = aiCommand(world, u, rng);
    applyCmd(u, cmd);
    if (cmd.fire) {
      tryFire(world, u, cmd.aimX, cmd.aimY);
    }
    if (u.kind === 'fighter' && (cmd.fire || cmd.seeker) && findSeekerLock(world, u)) tryFireSeeker(world, u);
  }
}

export function steerToward(u: UnitState, x: number, y: number): number {
  const desired = wrapBearing(u.x, u.y, x, y);
  return clamp(angleDiff(u.angle, desired) * 2, -1, 1);
}

export function faceAngle(u: UnitState, ang: number): void {
  u.angle = normAngle(ang);
}
