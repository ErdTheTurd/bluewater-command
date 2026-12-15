/** Continuous power effects: aura, mines, weather, magnet, escorts, supplies, boss, regen. */
import { DT, MAP_H, MAP_W, UNIT_STATS } from '../constants';
import { wrapBearing, wrapDelta } from '../wrap';
import { dist } from '../math';
import { landAt } from '../map';
import type { Rng } from '../rng';
import type { UnitState, WorldState } from '../types';
import { grantCoins } from './coins';
import { syncEscorts } from './escorts';
import { sparedByOwner } from './spare';
import {
  ANGEL,
  BOSS_AUTO_TIME,
  GOD_AURA_RADIUS,
  godAuraDps,
  MAGNET_RANGE,
  MINE_ARM,
  MINE_BLAST,
  MINE_DAMAGE,
  MINE_LIFE,
  MINE_TRIGGER,
  effectiveStats,
} from './stats';
import { spawnBoss } from './worldCmd';
import { damageUnit } from './damage';

export function stepPowers(world: WorldState, rng: Rng): void {
  // Flush queued teleport events into this tick's event list
  if (world.queuedEvents.length) {
    for (const e of world.queuedEvents) world.events.push(e);
    world.queuedEvents.length = 0;
  }
  world.pendingTeleports.length = 0;

  // Wind
  const storm = world.weather === 'storm';
  const want =
    world.wind.strengthOverride ??
    (storm ? 1.9 + Math.sin(world.time * 0.9) * 0.35 : 1);
  const ease = world.wind.fast > 0 ? world.wind.fast : 1.5;
  if (world.wind.fast > 0) world.wind.fast = Math.max(0, world.wind.fast - DT * 2);
  world.wind.strength += (want - world.wind.strength) * Math.min(1, DT * ease);
  let da = world.wind.targetAngle - world.wind.angle;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  world.wind.angle += da * Math.min(1, DT * (world.wind.fast > 0 ? 4 : 0.4));
  if (world.wind.shiftTimer > 0) world.wind.shiftTimer -= DT;
  else if (world.tick % 180 === 0) {
    world.wind.targetAngle += rng.range(-0.4, 0.4);
  }

  // Apply wind drift to sea units
  const wx = Math.cos(world.wind.angle) * world.wind.strength * 12;
  const wy = Math.sin(world.wind.angle) * world.wind.strength * 12;
  for (const u of world.units) {
    if (!u.alive || u.branch !== 'sea' || u.ghost) continue;
    u.vx += wx * DT;
    u.vy += wy * DT;
  }

  // Whirlpools
  for (const w of world.whirlpools) {
    for (const u of world.units) {
      if (!u.alive || u.ghost) continue;
      const dlt = wrapDelta(u.x, u.y, w.x, w.y);
      const dx = dlt.x;
      const dy = dlt.y;
      const d = Math.hypot(dx, dy);
      if (d >= w.radius || d < 6) continue;
      const t = 1 - d / w.radius;
      const nx = dx / d;
      const ny = dy / d;
      const tx = -ny * w.spin;
      const ty = nx * w.spin;
      const swirl = 140 * Math.sin(t * Math.PI) + 35 * t;
      u.vx += (tx * swirl + nx * 80 * t * t) * DT;
      u.vy += (ty * swirl + ny * 80 * t * t) * DT;
    }
    for (const p of world.projectiles) {
      const dlt = wrapDelta(p.x, p.y, w.x, w.y);
      const dx = dlt.x;
      const dy = dlt.y;
      const d = Math.hypot(dx, dy);
      if (d >= w.radius || d < 4) continue;
      const t = 1 - d / w.radius;
      const rot = w.spin * 1.5 * Math.sin(t * Math.PI) * DT;
      const c = Math.cos(rot);
      const sn = Math.sin(rot);
      const vx = p.vx * c - p.vy * sn;
      p.vy = p.vx * sn + p.vy * c;
      p.vx = vx;
    }
  }

  syncEscorts(world, DT);
  stepGodAura(world, rng);
  stepMines(world, rng);
  stepMagnet(world);
  stepSupplies(world, rng);
  stepRegen(world);
  stepBossAuto(world, rng);
  stepUpgrades(world, rng);
}

function stepGodAura(world: WorldState, rng: Rng): void {
  for (const god of world.units) {
    if (!god.godMode || !god.alive) continue;
    for (const u of world.units) {
      if (!u.alive || u.isEscort) continue;
      if (sparedByOwner(world, god.id, u)) continue;
      if (u.faction === god.faction) continue;
      if (u.godMode) continue;
      const d = dist(god.x, god.y, u.x, u.y);
      if (d > GOD_AURA_RADIUS) continue;
      damageUnit(world, u, godAuraDps(d) * DT, god.id, 4, rng);
    }
  }
}

function stepMines(world: WorldState, rng: Rng): void {
  const keep = [];
  for (const m of world.mines) {
    m.life -= DT;
    if (m.life <= 0) continue;
    const age = MINE_LIFE - m.life;
    if (age >= MINE_ARM) m.armed = true;
    let boom = false;
    if (m.armed) {
      for (const u of world.units) {
        if (!u.alive || u.isEscort) continue;
        if (sparedByOwner(world, m.ownerId, u)) continue;
        if (u.faction === m.faction) continue;
        if (dist(m.x, m.y, u.x, u.y) < MINE_TRIGGER) {
          boom = true;
          break;
        }
      }
    }
    if (boom) {
      world.effects.push({
        id: world.nextId++,
        kind: 'explosion',
        x: m.x,
        y: m.y,
        angle: rng.range(0, Math.PI * 2),
        life: 0.7,
        maxLife: 0.7,
        scale: 1.2,
        faction: m.faction,
      });
      for (const u of world.units) {
        if (!u.alive || u.isEscort) continue;
        if (sparedByOwner(world, m.ownerId, u)) continue;
        if (u.faction === m.faction) continue;
        if (dist(m.x, m.y, u.x, u.y) < MINE_BLAST) {
          damageUnit(world, u, MINE_DAMAGE, m.ownerId, 3, rng);
        }
      }
      continue;
    }
    keep.push(m);
  }
  world.mines = keep;
}

function stepMagnet(world: WorldState): void {
  for (const u of world.units) {
    if (!u.cmdMagnet || !u.alive) continue;
    for (const s of world.supplies) {
      if (!s.alive) continue;
      const d = dist(u.x, u.y, s.x, s.y);
      if (d > MAGNET_RANGE || d < 1) continue;
      const speed = 220 + 700 * (1 - d / MAGNET_RANGE);
      const step = Math.min(d, speed * DT);
      s.x += ((u.x - s.x) / d) * step;
      s.y += ((u.y - s.y) / d) * step;
    }
  }
  // Pickup
  for (const u of world.units) {
    if (!u.alive) continue;
    for (const s of world.supplies) {
      if (!s.alive) continue;
      const r = UNIT_STATS[u.kind].radius * (u.cmdSize || 1) + 14;
      if (dist(u.x, u.y, s.x, s.y) > r) continue;
      s.alive = false;
      if (s.kind === 'ammo') u.ammo = Math.min(u.maxAmmo, u.ammo + s.value);
      else if (s.kind === 'repair') u.hp = Math.min(u.maxHp, u.hp + s.value);
      else if (s.kind === 'coins' && u.faction === world.playerFaction) {
        grantCoins(s.value);
        world.message = 'Picked up ' + s.value + ' coins.';
        world.messageT = 1.4;
      }
      world.events.push({
        type: 'supply',
        x: s.x,
        y: s.y,
        unitId: u.id,
        faction: u.faction,
        value: s.value,
      });
    }
  }
  world.supplies = world.supplies.filter((s) => s.alive);
}

function stepSupplies(world: WorldState, rng: Rng): void {
  world.supplyTimer -= DT;
  if (world.supplyTimer > 0) return;
  world.supplyTimer = 8 + rng.range(0, 6);
  if (world.supplies.length > 18) return;
  for (let tries = 0; tries < 12; tries++) {
    const x = rng.range(0, MAP_W);
    const y = rng.range(0, MAP_H);
    if (landAt(world.territories, x, y)) continue;
    const roll = rng.range(0, 1);
    const kind = roll < 0.45 ? 'ammo' : roll < 0.8 ? 'repair' : 'coins';
    world.supplies.push({
      id: world.nextId++,
      x,
      y,
      kind,
      alive: true,
      value: kind === 'coins' ? 40 + rng.int(0, 80) : kind === 'ammo' ? 12 : 28,
    });
    break;
  }
}

function stepRegen(world: WorldState): void {
  for (const u of world.units) {
    if (!u.alive) continue;
    u.sinceHit += DT;
    const st = effectiveStats(u, world.shopHoming, world.shopPathing);
    if (st.regen > 0 && u.hp < u.maxHp) {
      const rate =
        u.angel && u.sinceHit < ANGEL.calmAfter ? ANGEL.regenCombat : st.regen;
      u.hp = Math.min(u.maxHp, u.hp + rate * DT * (u.maxHp / 100));
    }
    if (u.godMode) {
      u.hp = u.maxHp;
      u.ammo = u.maxAmmo;
    }
  }
}

function stepBossAuto(world: WorldState, rng: Rng): void {
  if (world.boss?.alive || world.boss?.autoSpawned) return;
  if (world.time < BOSS_AUTO_TIME) return;
  const me = world.units.find((u) => u.id === world.controlId && u.alive);
  if (!me) return;
  spawnBoss(world, rng, me);
  if (world.boss) world.boss.autoSpawned = true;
}

const UPGRADE_MSGS = [
  'You picked up a reload kit.',
  'You picked up some hull plate.',
  'You picked up a speed kit.',
  'You picked up extra rounds.',
  'You picked up a sensor pack.',
  'You picked up a repair drip.',
];

function stepUpgrades(world: WorldState, rng: Rng): void {
  world.upgradeTimer -= DT;
  if (world.upgradeTimer > 0) return;
  world.upgradeTimer = 45 + rng.range(0, 25);
  const me = world.units.find((u) => u.id === world.controlId && u.alive);
  if (!me || me.godMode) return;
  const pick = rng.int(0, UPGRADE_MSGS.length - 1);
  switch (pick) {
    case 0:
      me.reload = 0;
      break;
    case 1:
      me.maxHp = Math.round(me.maxHp * 1.08);
      me.hp = Math.min(me.maxHp, me.hp + 20);
      break;
    case 2:
      me.cmdSpeed = Math.min(5, me.cmdSpeed * 1.08);
      break;
    case 3:
      me.maxAmmo += 6;
      me.ammo = me.maxAmmo;
      break;
    case 4:
      /* homing nudge via shop mirror — small local buff */
      me.gunsOverride = Math.max(me.gunsOverride, 2);
      break;
    default:
      me.hp = Math.min(me.maxHp, me.hp + 35);
      break;
  }
  world.message = UPGRADE_MSGS[pick]!;
  world.messageT = 2;
  world.events.push({
    type: 'upgrade',
    x: me.x,
    y: me.y,
    unitId: me.id,
    faction: me.faction,
    value: pick,
  });
}

/** Autodrive: steer toward nearest supply while god is on. */
export function autodriveCommand(
  world: WorldState,
  u: UnitState,
): { throttle: number; steer: number; aimX: number; aimY: number; fire: boolean } | null {
  if (!u.autoDrive || !u.godMode || !u.alive) return null;
  let best = world.supplies.find((s) => s.alive) ?? null;
  let bestD = Infinity;
  for (const s of world.supplies) {
    if (!s.alive) continue;
    const d = dist(u.x, u.y, s.x, s.y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  let tx = u.x + Math.cos(u.angle) * 200;
  let ty = u.y + Math.sin(u.angle) * 200;
  if (best) {
    tx = best.x;
    ty = best.y;
  } else {
    // Hunt nearest foe
    for (const o of world.units) {
      if (!o.alive || o.faction === u.faction || o.ghost) continue;
      const d = dist(u.x, u.y, o.x, o.y);
      if (d < bestD) {
        bestD = d;
        tx = o.x;
        ty = o.y;
      }
    }
  }
  const want = wrapBearing(u.x, u.y, tx, ty);
  let da = want - u.angle;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  return {
    throttle: 1,
    steer: Math.max(-1, Math.min(1, da * 2)),
    aimX: tx,
    aimY: ty,
    fire: bestD < 420,
  };
}
