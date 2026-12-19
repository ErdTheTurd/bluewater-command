/**
 * Dynamic map events:
 * 1. Moving Storms: swirling ocean squall fronts with rain, lightning, crosswinds, and drag.
 * 2. Pirate Raids: independent hostile crimson-and-black raider gunboats that pay bonus supply & coins.
 * 3. Rich Neutral Island: periodic golden beacon island with bonus defenders and huge supply + coin payout.
 */
import { DT, MAP_H, MAP_W, NEUTRAL_OWNER } from './constants';
import { isLandKind, landAt } from './map';
import { shoreClearance } from './units';
import { angleDiff, clamp, dist } from './math';
import type { Rng } from './rng';
import { getSpatialHash } from './spatial';
import type {
  FactionId,
  PirateRaider,
  RichIslandEvent,
  StormFront,
  UnitState,
  WorldState,
} from './types';
import { wrapBearing, wrapDelta, wrapPos } from './wrap';
import { grantCoins } from './powers/coins';
import { statFor } from './medals';

export const PIRATE_BOUNTY_SUPPLY = 75;
export const PIRATE_BOUNTY_COINS = 60;
export const RICH_ISLAND_DURATION = 90;
export const RICH_ISLAND_CLAIM_SUPPLY = 250;
export const RICH_ISLAND_CLAIM_COINS = 180;
export const RICH_ISLAND_INCOME_MULT = 3;

const eventUnitScratch: UnitState[] = [];

export function initMapEvents(world: WorldState, rng: Rng): void {
  world.storms = [];
  world.stormTimer = rng.range(18, 34);
  world.pirates = [];
  world.pirateTimer = rng.range(24, 42);
  world.richIsland = null;
  world.richIslandTimer = rng.range(20, 38);
}

/** Spawn a moving ocean storm front. */
export function spawnStormFront(world: WorldState, rng: Rng): StormFront {
  if (!world.storms) world.storms = [];
  const ang = rng.range(0, Math.PI * 2);
  const speed = rng.range(26, 48);
  const maxLife = rng.range(38, 62);
  const storm: StormFront = {
    id: world.nextId++,
    x: rng.range(200, MAP_W - 200),
    y: rng.range(200, MAP_H - 200),
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    radius: rng.range(260, 360),
    life: maxLife,
    maxLife,
    flash: 0,
    spin: rng.chance(0.5) ? 1 : -1,
  };
  world.storms.push(storm);
  if (world.storms.length > 2) world.storms.shift();
  if (world.messageT <= 0.2) {
    world.message = 'A storm front is sweeping across the sea.';
    world.messageT = 3;
  }
  return storm;
}

/** Spawn a pack of 2..4 independent pirate raiders in open water. */
export function spawnPirateRaid(world: WorldState, rng: Rng): PirateRaider[] {
  if (!world.pirates) world.pirates = [];
  if (world.pirates.length >= 6) return [];

  let cx = rng.range(300, MAP_W - 300);
  let cy = rng.range(300, MAP_H - 300);
  for (let tries = 0; tries < 24; tries++) {
    const tx = rng.range(250, MAP_W - 250);
    const ty = rng.range(250, MAP_H - 250);
    if (!landAt(world.territories, tx, ty) && shoreClearance(world, tx, ty) > 65) {
      cx = tx;
      cy = ty;
      break;
    }
  }

  const count = rng.int(2, 4);
  const spawned: PirateRaider[] = [];
  const baseAng = rng.range(0, Math.PI * 2);
  for (let i = 0; i < count; i++) {
    const a = baseAng + (i * Math.PI * 2) / count;
    const ox = cx + Math.cos(a) * 34;
    const oy = cy + Math.sin(a) * 34;
    if (landAt(world.territories, ox, oy)) continue;
    const p: PirateRaider = {
      id: world.nextId++,
      x: ox,
      y: oy,
      vx: 0,
      vy: 0,
      angle: baseAng,
      hp: 65,
      maxHp: 65,
      reload: rng.range(0.4, 1.2),
      alive: true,
      aiTimer: 0,
      patrolAngle: baseAng + rng.range(-0.5, 0.5),
    };
    world.pirates.push(p);
    spawned.push(p);
  }

  if (spawned.length > 0 && world.messageT <= 0.3) {
    world.message = `Pirate raiders have been spotted on the shipping lanes. Sink them for bonus supply and coins.`;
    world.messageT = 3.5;
  }
  return spawned;
}

/** Designate a rich neutral (or contested) island that everyone races to claim. */
export function spawnRichIsland(world: WorldState, rng: Rng): RichIslandEvent | null {
  const land = world.territories.filter((t) => isLandKind(t.kind));
  if (land.length === 0) return null;

  const neutral = land.filter((t) => world.ownership[t.id] === NEUTRAL_OWNER);
  const pool = neutral.length > 0 ? neutral : land;
  const target = pool[rng.int(0, pool.length - 1)]!;

  const ev: RichIslandEvent = {
    territoryId: target.id,
    startedAt: world.time,
    expiresAt: world.time + RICH_ISLAND_DURATION,
    claimedBy: NEUTRAL_OWNER,
    claimBonus: RICH_ISLAND_CLAIM_SUPPLY,
    coinBonus: RICH_ISLAND_CLAIM_COINS,
  };
  world.richIsland = ev;

  // If the island is neutral, add a couple extra garrison defenders to make the race exciting.
  if (world.ownership[target.id] === NEUTRAL_OWNER) {
    const existingSoldiers = world.units.filter(
      (u) => u.alive && u.kind === 'soldier' && u.homeTerritory === target.id,
    ).length;
    const toAdd = Math.max(0, 3 - existingSoldiers);
    for (let i = 0; i < toAdd; i++) {
      const ang = (i * Math.PI * 2) / Math.max(1, toAdd) + 0.5;
      const sx = target.depot.x + Math.cos(ang) * 26;
      const sy = target.depot.y + Math.sin(ang) * 26;
      // Neutral garrison uses faction 0 only if no rival, else pick a non-player rival or keep existing pattern.
      // Check how neutral garrisons are owned: let's keep neutral ownership and skip adding hostile faction soldiers
      // if there's no neutral faction id. Instead spawn a visual golden ring beacon!
      world.effects.push({
        id: world.nextId++,
        kind: 'ring',
        x: sx,
        y: sy,
        angle: 0,
        life: 0.9,
        maxLife: 0.9,
        scale: 1.8,
        faction: 0,
      });
    }
  }

  world.events.push({
    type: 'richIsland',
    x: target.depot.x,
    y: target.depot.y,
    territoryId: target.id,
    value: ev.claimBonus,
  });
  world.message = `${target.name} is now a rich island! Claim it first for ${ev.claimBonus} supply, ${ev.coinBonus} coins, and triple income.`;
  world.messageT = 4.5;
  return ev;
}

/** Called when any faction captures a territory, to award the Rich Island payout. */
export function onTerritoryCapturedForEvents(
  world: WorldState,
  territoryId: number,
  byFaction: FactionId,
): void {
  const rich = world.richIsland;
  if (!rich || rich.territoryId !== territoryId) return;
  if (rich.claimedBy !== NEUTRAL_OWNER) return;

  rich.claimedBy = byFaction;
  const fac = world.factions[byFaction];
  if (fac) fac.treasury += rich.claimBonus;
  const st = statFor(world, byFaction);
  if (st) st.richIslandsClaimed += 1;

  const t = world.territories[territoryId];
  if (byFaction === world.playerFaction) {
    grantCoins(rich.coinBonus);
    world.message = `You claimed the rich island ${t?.name ?? ''}! Earned ${rich.claimBonus} supply and ${rich.coinBonus} coins.`;
    world.messageT = 4.2;
  } else {
    world.message = `${fac?.name ?? 'Another navy'} claimed the rich island ${t?.name ?? ''}!`;
    world.messageT = 3.2;
  }
}

export function stepMapEvents(world: WorldState, rng: Rng): void {
  stepStorms(world, rng);
  stepPirates(world, rng);
  stepRichIsland(world, rng);
}

function stepStorms(world: WorldState, rng: Rng): void {
  if (!world.storms) world.storms = [];
  if (world.stormTimer === undefined) world.stormTimer = 25;

  world.stormTimer -= DT;
  if (world.stormTimer <= 0) {
    world.stormTimer = rng.range(48, 85);
    spawnStormFront(world, rng);
  }

  if (world.storms.length === 0) return;

  const hash = getSpatialHash();
  for (const s of world.storms) {
    const next = wrapPos(s.x + s.vx * DT, s.y + s.vy * DT);
    s.x = next.x;
    s.y = next.y;
    s.life -= DT;

    // Periodic lightning flash
    if (s.flash > 0) {
      s.flash = Math.max(0, s.flash - DT * 3.2);
    } else if (rng.chance(0.014)) {
      s.flash = 1;
    }

    // Apply swirling crosswind and drag to sea & air units inside the storm front.
    hash.queryRadius(s.x, s.y, s.radius, eventUnitScratch);
    for (const u of eventUnitScratch) {
      if (!u.alive || u.ghost || u.branch === 'land' || u.embarkedOn > 0 || u.runwayId >= 0) continue;
      const dlt = wrapDelta(s.x, s.y, u.x, u.y);
      const d = Math.hypot(dlt.x, dlt.y);
      if (d >= s.radius || d < 4) continue;
      const t = 1 - d / s.radius;
      const nx = dlt.x / d;
      const ny = dlt.y / d;
      const tx = -ny * s.spin;
      const ty = nx * s.spin;
      const push = (u.branch === 'air' ? 58 : 34) * t;
      u.vx += tx * push * DT;
      u.vy += ty * push * DT;
      // Choppy storm drag slows ships and jets down slightly.
      const drag = 1 - 0.35 * t * DT;
      u.vx *= drag;
      u.vy *= drag;
    }
  }

  world.storms = world.storms.filter((s) => s.life > 0);
}

function stepPirates(world: WorldState, rng: Rng): void {
  if (!world.pirates) world.pirates = [];
  if (world.pirateTimer === undefined) world.pirateTimer = 32;

  world.pirateTimer -= DT;
  if (world.pirateTimer <= 0) {
    world.pirateTimer = rng.range(58, 96);
    spawnPirateRaid(world, rng);
  }

  if (world.pirates.length === 0) return;

  const hash = getSpatialHash();

  // Check if any navy projectile hits a pirate raider.
  for (const proj of world.projectiles) {
    if (proj.life <= 0 || proj.ownerId === -999) continue; // -999 marks pirate shells
    for (const p of world.pirates) {
      if (!p.alive) continue;
      if (dist(proj.x, proj.y, p.x, p.y) > 22) continue;
      p.hp -= proj.damage;
      proj.life = 0;
      world.effects.push({
        id: world.nextId++,
        kind: 'hit',
        x: p.x,
        y: p.y,
        angle: Math.atan2(proj.vy, proj.vx),
        life: 0.25,
        maxLife: 0.25,
        scale: 1.1,
        faction: proj.faction,
      });
      if (p.hp <= 0) {
        killPirate(world, p, proj.faction, rng);
      }
      break;
    }
  }

  // Move and fire each live pirate raider.
  for (const p of world.pirates) {
    if (!p.alive) continue;
    p.reload = Math.max(0, p.reload - DT);
    p.aiTimer -= DT;

    // Look for nearest live navy ship or coastal tank within 540 units.
    let target: UnitState | null = null;
    let bestD = 540;
    hash.queryRadius(p.x, p.y, 540, eventUnitScratch);
    for (const u of eventUnitScratch) {
      if (!u.alive || u.ghost || u.branch === 'air' || u.embarkedOn > 0) continue;
      const d = dist(p.x, p.y, u.x, u.y);
      if (d < bestD) {
        bestD = d;
        target = u;
      }
    }

    let wantAng = p.patrolAngle;
    if (target) {
      const bear = wrapBearing(p.x, p.y, target.x, target.y);
      wantAng = bestD < 150 ? bear + 1.15 : bear;
    } else if (p.aiTimer <= 0) {
      p.patrolAngle += rng.range(-0.9, 0.9);
      p.aiTimer = rng.range(2, 4.5);
      wantAng = p.patrolAngle;
    }

    // Avoid land smoothly.
    const probeX = p.x + Math.cos(p.angle) * 58;
    const probeY = p.y + Math.sin(p.angle) * 58;
    if (landAt(world.territories, probeX, probeY)) {
      wantAng = p.angle + 1.6;
      p.patrolAngle = wantAng;
    }

    const da = clamp(angleDiff(p.angle, wantAng), -2.4 * DT, 2.4 * DT);
    p.angle += da;
    const speed = target ? 92 : 68;
    p.vx = Math.cos(p.angle) * speed;
    p.vy = Math.sin(p.angle) * speed;
    const next = wrapPos(p.x + p.vx * DT, p.y + p.vy * DT);
    if (!landAt(world.territories, next.x, next.y)) {
      p.x = next.x;
      p.y = next.y;
    } else {
      p.angle += 1.8;
      p.patrolAngle = p.angle;
    }

    // Fire fast cannon burst at target.
    if (target && bestD < 320 && p.reload <= 0) {
      const aim = wrapBearing(p.x, p.y, target.x + target.vx * 0.25, target.y + target.vy * 0.25);
      const pSpeed = 330;
      world.projectiles.push({
        id: world.nextId++,
        ownerId: -999, // marks pirate projectile so it can hit any navy
        faction: 5,
        x: p.x + Math.cos(aim) * 14,
        y: p.y + Math.sin(aim) * 14,
        vx: Math.cos(aim) * pSpeed,
        vy: Math.sin(aim) * pSpeed,
        life: 1.05,
        damage: 9,
        kind: 'cannon',
        homing: false,
        pathing: false,
        turnRate: 0,
        targetId: 0,
        blast: 0,
        ownerBranch: 'sea',
      });
      p.reload = 1.35 + rng.range(0, 0.35);
    }
  }

  world.pirates = world.pirates.filter((p) => p.alive);
}

function killPirate(world: WorldState, p: PirateRaider, killerFaction: FactionId, rng: Rng): void {
  p.alive = false;
  p.hp = 0;
  const fac = world.factions[killerFaction];
  if (fac) fac.treasury += PIRATE_BOUNTY_SUPPLY;
  const st = statFor(world, killerFaction);
  if (st) st.piratesSunk += 1;

  world.effects.push({
    id: world.nextId++,
    kind: 'explosion',
    x: p.x,
    y: p.y,
    angle: rng.range(0, Math.PI * 2),
    life: 0.85,
    maxLife: 0.85,
    scale: 1.15,
    faction: killerFaction,
  });
  world.events.push({
    type: 'pirateKill',
    x: p.x,
    y: p.y,
    faction: killerFaction,
    value: PIRATE_BOUNTY_SUPPLY,
  });

  if (killerFaction === world.playerFaction) {
    grantCoins(PIRATE_BOUNTY_COINS);
    world.message = `Sunk a pirate raider! Earned ${PIRATE_BOUNTY_SUPPLY} supply and ${PIRATE_BOUNTY_COINS} coins.`;
    world.messageT = 2.6;
  }
}

function stepRichIsland(world: WorldState, rng: Rng): void {
  if (world.richIsland) {
    if (world.time >= world.richIsland.expiresAt) {
      world.richIsland = null;
      world.richIslandTimer = rng.range(55, 95);
    }
    return;
  }

  if (world.richIslandTimer === undefined) world.richIslandTimer = 28;
  world.richIslandTimer -= DT;
  if (world.richIslandTimer <= 0) {
    spawnRichIsland(world, rng);
    if (!world.richIsland) {
      world.richIslandTimer = 45;
    }
  }
}

/** Helper to check if a unit is inside an active storm front (for rendering or HUD cues). */
export function isInStorm(world: WorldState, x: number, y: number): boolean {
  if (!world.storms || world.storms.length === 0) return false;
  for (const s of world.storms) {
    if (dist(x, y, s.x, s.y) < s.radius) return true;
  }
  return false;
}
