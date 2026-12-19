/**
 * Random island supply drops: every 5 to 120 seconds, drops land on a random
 * count of 0..min(20, islandCount) distinct islands across the map.
 */
import { DT, UNIT_STATS } from './constants';
import { isLandKind, pointInTerritory } from './map';
import { dist } from './math';
import type { Rng } from './rng';
import type { SupplyDrop, TerritoryDef, WorldState } from './types';
import { grantCoins } from './powers/coins';
import { statFor } from './medals';

export const SUPPLY_DROP_MIN_SEC = 5;
export const SUPPLY_DROP_MAX_SEC = 120;
export const SUPPLY_DROP_MAX_PER_WAVE = 20;
const MAX_ACTIVE_DROPS = 42;
const CHUTE_DESCENT_SEC = 2.2;

export function nextSupplyDropDelay(rng: Rng): number {
  return rng.range(SUPPLY_DROP_MIN_SEC, SUPPLY_DROP_MAX_SEC);
}

/** Pick a valid drop coordinate on a given land island (varied inland/coastal spots). */
function pickDropPointOnIsland(t: TerritoryDef, rng: Rng): { x: number; y: number } {
  const { x0, y0, x1, y1 } = t.bbox;
  for (let tries = 0; tries < 18; tries++) {
    const x = rng.range(x0, x1);
    const y = rng.range(y0, y1);
    if (pointInTerritory(t, x, y)) return { x, y };
  }
  return { x: t.depot.x, y: t.depot.y };
}

/** Spawn a random wave of 0..min(20, landIslands.length) drops on distinct islands. */
export function spawnSupplyDropWave(world: WorldState, rng: Rng): SupplyDrop[] {
  const landIslands = world.territories.filter((t) => isLandKind(t.kind));
  if (landIslands.length === 0) return [];

  const maxCount = Math.min(SUPPLY_DROP_MAX_PER_WAVE, landIslands.length);
  const count = rng.int(0, maxCount);
  if (count <= 0) return [];

  // Fisher-Yates partial shuffle to pick distinct islands deterministically.
  const pool = landIslands.slice();
  const spawned: SupplyDrop[] = [];
  for (let i = 0; i < count; i++) {
    const j = rng.int(i, pool.length - 1);
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
    const island = pool[i]!;

    const pt = pickDropPointOnIsland(island, rng);
    const roll = rng.range(0, 1);
    const kind: SupplyDrop['kind'] =
      roll < 0.5 ? 'supply' : roll < 0.72 ? 'repair' : roll < 0.88 ? 'ammo' : 'coins';
    const value =
      kind === 'supply'
        ? rng.int(80, 145)
        : kind === 'coins'
          ? rng.int(55, 115)
          : kind === 'repair'
            ? 55
            : 18;

    const drop: SupplyDrop = {
      id: world.nextId++,
      x: pt.x,
      y: pt.y,
      kind,
      alive: true,
      value,
      territoryId: island.id,
      chute: 0,
      bornAt: world.time,
    };
    world.supplies.push(drop);
    spawned.push(drop);
  }

  // Keep total active drops bounded so the map stays clean.
  if (world.supplies.length > MAX_ACTIVE_DROPS) {
    world.supplies.splice(0, world.supplies.length - MAX_ACTIVE_DROPS);
  }

  if (spawned.length > 0 && world.messageT <= 0.2) {
    world.message =
      spawned.length === 1
        ? 'A supply drop is parachuting onto an island.'
        : `${spawned.length} supply drops are parachuting onto islands across the map.`;
    world.messageT = 3.2;
  }

  return spawned;
}

export function stepSupplyDrops(world: WorldState, rng: Rng): void {
  // Advance parachute descent on active drops.
  for (const s of world.supplies) {
    if (!s.alive) continue;
    const c = s.chute ?? 1;
    if (c < 1) {
      s.chute = Math.min(1, c + DT / CHUTE_DESCENT_SEC);
    }
  }

  // Periodic wave timer (5s to 120s).
  world.supplyTimer -= DT;
  if (world.supplyTimer <= 0) {
    world.supplyTimer = nextSupplyDropDelay(rng);
    spawnSupplyDropWave(world, rng);
  }

  // Pickup check for all live units (ships close to shore, tanks ashore, jets flying over).
  if (world.supplies.length === 0) return;
  let removed = false;
  for (const u of world.units) {
    if (!u.alive || u.isEscort) continue;
    const baseR = UNIT_STATS[u.kind].radius * (u.cmdSize || 1);
    const pickupR = u.branch === 'sea' ? baseR + 42 : baseR + 28;
    for (const s of world.supplies) {
      if (!s.alive) continue;
      if (dist(u.x, u.y, s.x, s.y) > pickupR) continue;

      s.alive = false;
      removed = true;
      const faction = world.factions[u.faction];
      const st = statFor(world, u.faction);
      if (st) st.supplyDropsCollected += 1;

      if (s.kind === 'supply') {
        if (faction) faction.treasury += s.value;
        u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.22));
        u.ammo = Math.min(u.maxAmmo, u.ammo + 8);
        if (u.faction === world.playerFaction) {
          grantCoins(25);
          world.message = `Collected a supply drop for ${s.value} supply and 25 coins.`;
          world.messageT = 2.4;
        }
      } else if (s.kind === 'ammo') {
        u.ammo = u.maxAmmo;
        if (u.kind === 'fighter' && u.maxSeekers > 0) {
          u.seekers = Math.min(u.maxSeekers, u.seekers + 1);
        }
        if (faction) faction.treasury += 65;
        if (u.faction === world.playerFaction) {
          world.message = 'Collected an ordnance drop with full ammo and 65 supply.';
          world.messageT = 2.2;
        }
      } else if (s.kind === 'repair') {
        u.hp = Math.min(u.maxHp, u.hp + s.value);
        if (faction) faction.treasury += 65;
        if (u.faction === world.playerFaction) {
          world.message = 'Collected a repair crate and 65 supply.';
          world.messageT = 2.2;
        }
      } else if (s.kind === 'coins') {
        if (faction) faction.treasury += 55;
        if (u.faction === world.playerFaction) {
          grantCoins(s.value);
          world.message = `Collected a coin crate worth ${s.value} coins and 55 supply.`;
          world.messageT = 2.4;
        }
      }

      world.effects.push({
        id: world.nextId++,
        kind: 'ring',
        x: s.x,
        y: s.y,
        angle: 0,
        life: 0.55,
        maxLife: 0.55,
        scale: 1.15,
        faction: u.faction,
      });
      world.events.push({
        type: 'supply',
        x: s.x,
        y: s.y,
        unitId: u.id,
        faction: u.faction,
        territoryId: s.territoryId,
        value: s.value,
      });
    }
  }
  if (removed) {
    world.supplies = world.supplies.filter((s) => s.alive);
  }
}
