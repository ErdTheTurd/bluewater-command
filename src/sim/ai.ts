import { DIFFICULTIES, DT, UNIT_STATS } from './constants';
import { angleDiff, clamp, dist, normAngle, polyCentroid } from './math';
import { isLandKind } from './map';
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

  return cmd;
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

  if (u.kind === 'tank' || u.kind === 'amphib') {
    if (enemyLand.length && rng.chance(0.4 + aggro * 0.35)) {
      u.aiMode = 'invade';
      // Prefer adjacent enemy land
      const frontier = enemyLand.filter((t) =>
        t.neighbors.some((n) => world.ownership[n] === u.faction),
      );
      const pick = rng.pick(frontier.length ? frontier : enemyLand);
      u.aiTarget = pick.id;
      return;
    }
    if (enemy && rng.chance(0.45)) {
      u.aiMode = 'attack';
      u.aiTarget = enemy.id;
      return;
    }
    u.aiMode = 'capture';
    const frontier = enemyLand[0];
    u.aiTarget = frontier ? frontier.id : owned[0]?.id ?? 0;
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
    const home = world.territories.find(
      (t) => world.ownership[t.id] === u.faction && (t.kind === 'airbase' || t.kind === 'port'),
    );
    if (home) return { ...home.depot };
  }
  const terr = world.territories[u.aiTarget];
  if (terr) {
    const c = polyCentroid(terr.poly);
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
