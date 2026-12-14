import { DIFFICULTIES, DT, UNIT_STATS } from './constants';
import { angleDiff, clamp, dist, normAngle, polyCentroid } from './math';
import { isLandKind, landAt } from './map';
import type { UnitCommand, UnitState, WorldState } from './types';
import { emptyCommand } from './commands';
import { nearestEnemy, tryFire } from './units';
import type { Rng } from './rng';

/** Drive a non-player unit through the shared command interface. */
export function aiCommand(
  world: WorldState,
  u: UnitState,
  rng: Rng,
): UnitCommand {
  const cmd = emptyCommand(u.id);
  const diff = DIFFICULTIES[world.config.difficulty];

  u.aiTimer -= DT;
  if (u.aiTimer <= 0) {
    pickMode(world, u, rng, diff.aiAggro);
    u.aiTimer = rng.range(1.2, 3.2);
  }

  const targetPos = resolveTarget(world, u);
  const enemy = nearestEnemy(world, u, u.branch === 'air' ? 700 : 520);

  if (targetPos) {
    const desired = Math.atan2(targetPos.y - u.y, targetPos.x - u.x);
    const ad = angleDiff(u.angle, desired);
    cmd.steer = clamp(ad * 1.8, -1, 1);
    const d = dist(u.x, u.y, targetPos.x, targetPos.y);
    if (u.branch === 'air') {
      cmd.throttle = d > 180 ? 1 : 0.55;
      cmd.secondary = d > 400 && Math.abs(ad) < 0.4;
    } else if (u.branch === 'sea') {
      cmd.throttle = d > 120 ? (Math.abs(ad) < 0.9 ? 1 : 0.45) : 0.15;
    } else {
      cmd.throttle = d > 60 ? (Math.abs(ad) < 0.7 ? 1 : 0.4) : 0.05;
    }
  } else {
    cmd.throttle = u.branch === 'air' ? 0.6 : 0.2;
    cmd.steer = Math.sin(world.time * 0.4 + u.id) * 0.3;
  }

  // Aim / fire
  if (enemy) {
    const jitter = diff.aiAimJitter;
    const lead = 0.15 + enemy.hp * 0.0005;
    const ax = enemy.x + enemy.vx * lead + rng.range(-jitter, jitter);
    const ay = enemy.y + enemy.vy * lead + rng.range(-jitter, jitter);
    cmd.aimX = ax;
    cmd.aimY = ay;
    if (u.branch === 'land') {
      // turret handled in applyUnitCommand via aim
    }
    const range = UNIT_STATS[u.kind].fireRange;
    const d = dist(u.x, u.y, enemy.x, enemy.y);
    const facing =
      u.branch === 'land'
        ? Math.abs(angleDiff(u.turret, Math.atan2(ay - u.y, ax - u.x)))
        : Math.abs(angleDiff(u.angle, Math.atan2(ay - u.y, ax - u.x)));
    if (d < range && facing < (u.branch === 'sea' ? 1.4 : 0.55)) {
      cmd.fire = rng.chance(0.55 + diff.aiAggro * 0.25);
    }
    // Engage overrides soft patrol
    if (u.aiMode === 'patrol' || u.aiMode === 'hold') {
      if (d < range * 1.3) {
        const desired = Math.atan2(enemy.y - u.y, enemy.x - u.x);
        const ad = angleDiff(u.angle, desired);
        if (u.branch === 'sea') {
          // Broadside preference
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

  // Fighter bingo fuel → return
  if (u.kind === 'fighter' && u.fuel < 10) {
    u.aiMode = 'return';
  }

  avoidTerrain(world, u, cmd);
  return cmd;
}

function blockedAt(world: WorldState, u: UnitState, x: number, y: number): boolean {
  if (u.branch === 'air' || u.kind === 'amphib') return false;
  const land = landAt(world.territories, x, y) !== null;
  return u.branch === 'land' ? !land : land;
}

/** Look-ahead steering: ships keep off the beach, tanks keep off the water. */
function avoidTerrain(world: WorldState, u: UnitState, cmd: UnitCommand): void {
  if (u.branch === 'air' || u.kind === 'amphib') return;
  const sp = Math.hypot(u.vx, u.vy);
  const r = UNIT_STATS[u.kind].radius;
  const look = u.branch === 'land' ? 36 + r : Math.max(90, sp * 1.9 + r * 1.4);
  const probe = (a: number) =>
    blockedAt(world, u, u.x + Math.cos(u.angle + a) * look, u.y + Math.sin(u.angle + a) * look);
  if (!probe(0) && !probe(0.5) && !probe(-0.5)) return;
  const left = probe(-0.85);
  const right = probe(0.85);
  if (right && !left) cmd.steer = -1;
  else if (left && !right) cmd.steer = 1;
  else cmd.steer = probe(0.5) && !probe(-0.5) ? -1 : 1;
  cmd.throttle = Math.min(cmd.throttle, u.branch === 'land' ? 0.3 : 0.45);
}

function pickMode(
  world: WorldState,
  u: UnitState,
  rng: Rng,
  aggro: number,
): void {
  const owned = world.territories.filter((t) => world.ownership[t.id] === u.faction);
  const enemyLand = world.territories.filter(
    (t) => isLandKind(t.kind) && world.ownership[t.id] !== u.faction,
  );
  const enemy = nearestEnemy(world, u, 900);

  if (u.kind === 'fighter') {
    if (u.fuel < 12) {
      u.aiMode = 'return';
      const home = owned.find((t) => t.kind === 'airbase') ?? owned[0];
      u.aiTarget = home ? home.id : 0;
      return;
    }
    if (enemy && rng.chance(0.5 + aggro * 0.3)) {
      u.aiMode = 'intercept';
      u.aiTarget = enemy.id;
      return;
    }
    u.aiMode = 'patrol';
    u.aiTarget = rng.pick(world.territories).id;
    return;
  }

  if (u.kind === 'tank') {
    const here = landAt(world.territories, u.x, u.y);
    if (enemy && dist(u.x, u.y, enemy.x, enemy.y) < 520 && rng.chance(0.7)) {
      u.aiMode = 'attack';
      u.aiTarget = enemy.id;
      return;
    }
    if (here) {
      u.aiTarget = here.id;
      u.aiMode = world.ownership[here.id] === u.faction ? 'patrol' : 'capture';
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
        .slice(0, 3);
      const unguarded = near.filter(
        (t) => !world.units.some((o) => o.alive && o.faction !== u.faction && o.branch === 'land' && landAt(world.territories, o.x, o.y)?.id === t.id),
      );
      u.aiMode = 'invade';
      u.aiTarget = rng.pick(unguarded.length && rng.chance(0.6 + aggro * 0.2) ? unguarded : near).id;
      return;
    }
    u.aiMode = 'return';
    return;
  }

  // Ships
  if (u.kind === 'carrier') {
    u.aiMode = 'hold';
    const port = owned.find((t) => t.kind === 'port') ?? owned[0];
    u.aiTarget = port?.id ?? 0;
    return;
  }

  if (enemy && rng.chance(0.35 + aggro * 0.3)) {
    u.aiMode = 'attack';
    u.aiTarget = enemy.id;
    return;
  }

  if (enemyLand.length && (u.kind === 'destroyer' || u.kind === 'cruiser') && rng.chance(0.3 * aggro)) {
    u.aiMode = 'escort';
    const coast = enemyLand.find((t) => t.kind === 'port') ?? enemyLand[0]!;
    u.aiTarget = coast.id;
    return;
  }

  u.aiMode = 'patrol';
  const seas = world.territories.filter((t) => t.kind === 'sea');
  u.aiTarget = rng.pick(seas.length ? seas : world.territories).id;
}

function resolveTarget(
  world: WorldState,
  u: UnitState,
): { x: number; y: number } | null {
  if (u.aiMode === 'attack' || u.aiMode === 'intercept') {
    const enemy = world.units.find((o) => o.id === u.aiTarget && o.alive);
    if (enemy) return { x: enemy.x, y: enemy.y };
  }
  if (u.aiMode === 'return') {
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const t of world.territories) {
      if (world.ownership[t.id] !== u.faction) continue;
      const wantAir = u.kind === 'fighter' && t.kind === 'airbase';
      const wantPort = u.kind !== 'fighter' && t.kind === 'port';
      if (!wantAir && !wantPort) continue;
      const p = wantAir ? t.depot : t.dock;
      const d = dist(u.x, u.y, p.x, p.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) return { ...best };
  }
  const terr = world.territories[u.aiTarget];
  if (terr) {
    if (u.branch === 'sea' && u.kind !== 'amphib' && terr.kind !== 'sea') return { ...terr.dock };
    const c = polyCentroid(terr.poly);
    if (terr.kind === 'sea' && u.branch !== 'land') {
      const k = world.time * 0.12 + u.id * 1.7;
      return { x: c.x + Math.cos(k) * 220, y: c.y + Math.sin(k * 1.3) * 180 };
    }
    return c;
  }
  return null;
}

/** Apply AI commands + optional fire for all non-controlled units of AI factions. */
export function tickAi(world: WorldState, rng: Rng, applyCmd: (u: UnitState, c: UnitCommand) => void): void {
  for (const u of world.units) {
    if (!u.alive) continue;
    if (u.id === world.controlId) continue;
    const f = world.factions[u.faction];
    if (!f || !f.alive) continue;
    // Friendly AI for player's other units + rival AI
    const cmd = aiCommand(world, u, rng);
    applyCmd(u, cmd);
    if (cmd.fire) {
      tryFire(world, u, cmd.aimX, cmd.aimY);
    }
  }
}

export function steerToward(u: UnitState, x: number, y: number): number {
  const desired = Math.atan2(y - u.y, x - u.x);
  return clamp(angleDiff(u.angle, desired) * 2, -1, 1);
}

export function faceAngle(u: UnitState, ang: number): void {
  u.angle = normAngle(ang);
}
