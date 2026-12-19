/**
 * Island upgrades bought with supply:
 * - Coastal Battery: fortified twin-gun emplacement that shells nearby enemy ships, tanks, and pirates.
 * - Repair Dock: upgraded harbor crane bay that repairs and resupplies nearby friendly units faster.
 * - Radar Tower: rotating radar dish that reveals enemies in a wide radius and boosts nearby friendly fire rate.
 */
import { DIFFICULTIES, DT, SHIP_FUEL_MAX } from './constants';
import { isLandKind } from './map';
import { dist } from './math';
import type { Rng } from './rng';
import { getSpatialHash } from './spatial';
import { hasTreaty } from './treaties';
import type {
  FactionId,
  IslandUpgradeKind,
  IslandUpgradeState,
  UnitState,
  WorldState,
} from './types';
import { wrapBearing } from './wrap';
import { statFor } from './medals';

export interface IslandUpgradeDef {
  kind: IslandUpgradeKind;
  name: string;
  shortName: string;
  cost: number;
  summary: string;
}

export const ISLAND_UPGRADES: Record<IslandUpgradeKind, IslandUpgradeDef> = {
  battery: {
    kind: 'battery',
    name: 'Coastal Battery',
    shortName: 'Battery',
    cost: 140,
    summary: 'Shells enemy ships, tanks, and pirates within range.',
  },
  repairDock: {
    kind: 'repairDock',
    name: 'Repair Dock',
    shortName: 'Repair Dock',
    cost: 120,
    summary: 'Repairs and reloads nearby friendly ships and tanks quickly.',
  },
  radar: {
    kind: 'radar',
    name: 'Radar Tower',
    shortName: 'Radar',
    cost: 100,
    summary: 'Reveals nearby threats and speeds up friendly reloads.',
  },
};

export const BATTERY_RANGE = 420;
export const BATTERY_COOLDOWN = 1.45;
export const BATTERY_DAMAGE = 22;
export const REPAIR_DOCK_RANGE = 270;
export const REPAIR_DOCK_RATE = 14; // HP per second
export const RADAR_RANGE = 680;

const upgradeQueryScratch: UnitState[] = [];

export function getIslandUpgrades(
  world: WorldState,
  territoryId: number,
): IslandUpgradeState {
  const existing = world.islandUpgrades?.[territoryId];
  if (existing) return existing;
  return { battery: false, repairDock: false, radar: false };
}

export function upgradeBitmask(st: IslandUpgradeState | undefined): number {
  if (!st) return 0;
  return (st.battery ? 1 : 0) | (st.repairDock ? 2 : 0) | (st.radar ? 4 : 0);
}

export function upgradeFromBitmask(mask: number): IslandUpgradeState {
  return {
    battery: (mask & 1) !== 0,
    repairDock: (mask & 2) !== 0,
    radar: (mask & 4) !== 0,
  };
}

export function canBuyIslandUpgrade(
  world: WorldState,
  faction: FactionId,
  territoryId: number,
  kind: IslandUpgradeKind,
): { ok: boolean; reason?: string } {
  const t = world.territories[territoryId];
  if (!t || !isLandKind(t.kind)) {
    return { ok: false, reason: 'Only land islands can be upgraded.' };
  }
  if (world.ownership[territoryId] !== faction) {
    return { ok: false, reason: 'You need to own that island before upgrading it.' };
  }
  const st = getIslandUpgrades(world, territoryId);
  if (st[kind]) {
    return { ok: false, reason: `${t.name} already has a ${ISLAND_UPGRADES[kind].name}.` };
  }
  const cost = ISLAND_UPGRADES[kind].cost;
  const fac = world.factions[faction];
  if (!fac || fac.treasury < cost) {
    return {
      ok: false,
      reason: `You need ${cost} supply to build a ${ISLAND_UPGRADES[kind].name}.`,
    };
  }
  return { ok: true };
}

export function buyIslandUpgrade(
  world: WorldState,
  faction: FactionId,
  territoryId: number,
  kind: IslandUpgradeKind,
): { ok: boolean; message: string } {
  const check = canBuyIslandUpgrade(world, faction, territoryId, kind);
  if (!check.ok) return { ok: false, message: check.reason ?? 'Cannot build that upgrade.' };

  const def = ISLAND_UPGRADES[kind];
  const t = world.territories[territoryId]!;
  const fac = world.factions[faction]!;
  fac.treasury -= def.cost;

  if (!world.islandUpgrades) world.islandUpgrades = {};
  const cur = world.islandUpgrades[territoryId] ?? {
    battery: false,
    repairDock: false,
    radar: false,
  };
  cur[kind] = true;
  world.islandUpgrades[territoryId] = cur;

  const stats = statFor(world, faction);
  if (stats) stats.upgradesBuilt += 1;

  world.effects.push({
    id: world.nextId++,
    kind: 'ring',
    x: t.depot.x,
    y: t.depot.y,
    angle: 0,
    life: 0.7,
    maxLife: 0.7,
    scale: 1.5,
    faction,
  });
  world.events.push({
    type: 'islandUpgrade',
    x: t.depot.x,
    y: t.depot.y,
    faction,
    territoryId,
    value: kind === 'battery' ? 1 : kind === 'repairDock' ? 2 : 3,
  });

  const msg = `Built a ${def.name} on ${t.name}.`;
  if (faction === world.playerFaction) {
    world.message = msg;
    world.messageT = 2.6;
  }
  return { ok: true, message: msg };
}

export function tickIslandUpgrades(world: WorldState, rng: Rng): void {
  const upgrades = world.islandUpgrades;
  if (!upgrades) return;
  if (!world.batteryTimers) world.batteryTimers = {};

  const repairPulse = world.tick % 12 === 0;
  const repairDt = DT * 12;
  const radarPulse = world.tick % 10 === 0;
  const radarDt = DT * 10;

  const hash = getSpatialHash();

  for (const tidStr of Object.keys(upgrades)) {
    const tid = Number(tidStr);
    const up = upgrades[tid];
    if (!up) continue;
    const owner = world.ownership[tid];
    if (owner === undefined || owner < 0) continue;
    const t = world.territories[tid];
    if (!t) continue;
    const faction = owner as FactionId;

    // 1. Coastal Battery: fire heavy shells at nearby enemy units or pirate raiders.
    if (up.battery) {
      const cd = (world.batteryTimers[tid] ?? 0) - DT;
      if (cd <= 0) {
        let bestX = 0;
        let bestY = 0;
        let bestD = BATTERY_RANGE;
        let found = false;

        hash.queryRadius(t.depot.x, t.depot.y, BATTERY_RANGE, upgradeQueryScratch);
        for (const u of upgradeQueryScratch) {
          if (!u.alive || u.ghost || u.faction === faction) continue;
          if (u.branch === 'air') continue; // AA handles jets; coastal battery shells sea & land.
          if (hasTreaty(world, faction, u.faction)) continue;
          const d = dist(t.depot.x, t.depot.y, u.x, u.y);
          if (d < bestD) {
            bestD = d;
            bestX = u.x + u.vx * 0.25;
            bestY = u.y + u.vy * 0.25;
            found = true;
          }
        }
        // Also target nearby pirate raiders!
        if (world.pirates) {
          for (const p of world.pirates) {
            if (!p.alive) continue;
            const d = dist(t.depot.x, t.depot.y, p.x, p.y);
            if (d < bestD) {
              bestD = d;
              bestX = p.x + p.vx * 0.22;
              bestY = p.y + p.vy * 0.22;
              found = true;
            }
          }
        }

        if (found) {
          const ang = wrapBearing(t.depot.x, t.depot.y, bestX, bestY) + rng.range(-0.03, 0.03);
          const speed = 380;
          world.projectiles.push({
            id: world.nextId++,
            ownerId: 0,
            faction,
            x: t.depot.x + Math.cos(ang) * 18,
            y: t.depot.y + Math.sin(ang) * 18,
            vx: Math.cos(ang) * speed,
            vy: Math.sin(ang) * speed,
            life: BATTERY_RANGE / speed + 0.15,
            damage: BATTERY_DAMAGE,
            kind: 'shell',
            homing: false,
            pathing: false,
            turnRate: 0,
            targetId: 0,
            blast: 0,
            ownerBranch: 'land',
          });
          world.effects.push({
            id: world.nextId++,
            kind: 'muzzle',
            x: t.depot.x + Math.cos(ang) * 18,
            y: t.depot.y + Math.sin(ang) * 18,
            angle: ang,
            life: 0.18,
            maxLife: 0.18,
            scale: 1.25,
            faction,
          });
          world.batteryTimers[tid] = BATTERY_COOLDOWN;
        } else {
          world.batteryTimers[tid] = 0.25;
        }
      } else {
        world.batteryTimers[tid] = cd;
      }
    }

    // 2. Repair Dock: fast repair & reload for nearby friendly ships and tanks.
    if (up.repairDock && repairPulse) {
      const rx = t.kind === 'port' ? t.dock.x : t.depot.x;
      const ry = t.kind === 'port' ? t.dock.y : t.depot.y;
      hash.queryRadius(rx, ry, REPAIR_DOCK_RANGE, upgradeQueryScratch);
      for (const u of upgradeQueryScratch) {
        if (!u.alive || u.faction !== faction) continue;
        if (u.branch === 'air') continue;
        if (dist(rx, ry, u.x, u.y) > REPAIR_DOCK_RANGE) continue;
        if (u.hp < u.maxHp) {
          u.hp = Math.min(u.maxHp, u.hp + REPAIR_DOCK_RATE * repairDt);
        }
        if (u.ammo < u.maxAmmo) {
          u.ammo = Math.min(u.maxAmmo, u.ammo + 3 * repairDt);
        }
        if (u.branch === 'sea' && u.fuel < SHIP_FUEL_MAX) {
          u.fuel = Math.min(SHIP_FUEL_MAX, u.fuel + 18 * repairDt);
        }
      }
    }

    // 3. Radar Tower: boosts nearby friendly reload speed & missile readiness.
    if (up.radar && radarPulse) {
      hash.queryRadius(t.depot.x, t.depot.y, RADAR_RANGE, upgradeQueryScratch);
      for (const u of upgradeQueryScratch) {
        if (!u.alive || u.faction !== faction) continue;
        if (dist(t.depot.x, t.depot.y, u.x, u.y) > RADAR_RANGE) continue;
        if (u.reload > 0) {
          u.reload = Math.max(0, u.reload - radarDt * 0.14);
        }
      }
    }
  }

  // AI navies periodically buy island upgrades with surplus treasury.
  if (world.tick % 90 === 45) {
    maybeAiBuyUpgrades(world, rng);
  }
}

function maybeAiBuyUpgrades(world: WorldState, rng: Rng): void {
  const diff = DIFFICULTIES[world.config.difficulty];
  if (!diff || diff.aiIncomeMult < 0.85) return; // Calm/Light AI leaves upgrades mostly to player.

  for (const f of world.factions) {
    if (!f.alive || f.isPlayer) continue;
    if (f.treasury < 260) continue;
    if (!rng.chance(0.32)) continue;

    // Pick an owned land island that still lacks at least one upgrade.
    const owned: number[] = [];
    for (let i = 0; i < world.territories.length; i++) {
      if (world.ownership[i] !== f.id) continue;
      if (!isLandKind(world.territories[i]!.kind)) continue;
      const st = getIslandUpgrades(world, i);
      if (!st.battery || !st.repairDock || !st.radar) owned.push(i);
    }
    if (owned.length === 0) continue;

    const tid = owned[rng.int(0, owned.length - 1)]!;
    const st = getIslandUpgrades(world, tid);
    const t = world.territories[tid]!;
    const order: IslandUpgradeKind[] =
      t.kind === 'port'
        ? ['repairDock', 'battery', 'radar']
        : ['battery', 'radar', 'repairDock'];
    for (const k of order) {
      if (!st[k] && f.treasury >= ISLAND_UPGRADES[k].cost + 80) {
        buyIslandUpgrade(world, f.id, tid, k);
        break;
      }
    }
  }
}

/** Find the nearest owned land island to a world point within maxDist. */
export function findNearestOwnedIsland(
  world: WorldState,
  faction: FactionId,
  x: number,
  y: number,
  maxDist = 520,
): number {
  let bestId = -1;
  let bestD = maxDist;
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    if (world.ownership[t.id] !== faction) continue;
    const d = dist(x, y, t.depot.x, t.depot.y);
    if (d < bestD) {
      bestD = d;
      bestId = t.id;
    }
  }
  return bestId;
}

/** Check if a given world point is revealed by any Radar Tower owned by faction (or allies). */
export function isRevealedByRadar(
  world: WorldState,
  faction: FactionId,
  x: number,
  y: number,
): boolean {
  const upgrades = world.islandUpgrades;
  if (!upgrades) return false;
  for (const tidStr of Object.keys(upgrades)) {
    const tid = Number(tidStr);
    if (!upgrades[tid]?.radar) continue;
    const owner = world.ownership[tid];
    if (owner === faction || (owner !== undefined && owner >= 0 && hasTreaty(world, faction, owner as FactionId))) {
      const t = world.territories[tid];
      if (t && dist(x, y, t.depot.x, t.depot.y) <= RADAR_RANGE) return true;
    }
  }
  return false;
}
