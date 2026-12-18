/**
 * Ship fuel and dockside service.
 * Ships carry a tank that lasts about ten minutes of normal cruising. They can
 * top up by docking at a friendly port or pier, a friendly runway island, or
 * alongside a friendly carrier, then pressing E.
 */
import {
  SHIP_CRAWL_SPEED,
  SHIP_FUEL_LOW,
  SHIP_FUEL_MAX,
  SHIP_REFUEL_CARRIER_RANGE,
  SHIP_REFUEL_PORT_RANGE,
  SHIP_REFUEL_SHORE_DEPTH,
  SHIP_DOCK_RANGE,
  SHORE_DOCK_GAP,
  TANK_BOARD_RANGE,
  DT,
} from './constants';
import { dist } from './math';
import { isLandKind, landAt, nearestShore } from './map';
import { isSeaTransport, recountCargo, tankCapFor, tanksAboard } from './embark';
import { wrapPos } from './wrap';
import { UNIT_STATS } from './constants';
import type { UnitState, WorldState } from './types';
import { wrapDist } from './wrap';

export function isFuelShip(u: UnitState): boolean {
  return u.branch === 'sea';
}

/** Where this ship can refuel, or null. */
export function shipRefuelSpot(world: WorldState, ship: UnitState): string | null {
  if (!isFuelShip(ship) || !ship.alive) return null;
  for (const t of world.territories) {
    if (t.kind !== 'port' || world.ownership[t.id] !== ship.faction) continue;
    if (dist(ship.x, ship.y, t.dock.x, t.dock.y) < SHIP_REFUEL_PORT_RANGE) return t.name;
  }
  for (const t of world.territories) {
    if (!isLandKind(t.kind) || world.ownership[t.id] !== ship.faction) continue;
    if (t.kind !== 'port' && !t.hasRunway) continue;
    const shore = nearestShore(t.poly, ship.x, ship.y);
    if (!shore.inside && shore.depth < SHIP_REFUEL_SHORE_DEPTH) return t.name;
  }
  for (const c of world.units) {
    if (!c.alive || c.kind !== 'carrier' || c.faction !== ship.faction || c.id === ship.id) continue;
    if (wrapDist(ship.x, ship.y, c.x, c.y) < SHIP_REFUEL_CARRIER_RANGE) return c.name;
  }
  return null;
}

/** Nearest place a ship can refuel, for AI and autodrive routing. */
export function nearestShipRefuelPoint(
  world: WorldState,
  ship: UnitState,
): { x: number; y: number; name: string } | null {
  let best: { x: number; y: number; name: string } | null = null;
  let bestD = Infinity;
  for (const t of world.territories) {
    if (!isLandKind(t.kind) || world.ownership[t.id] !== ship.faction) continue;
    if (t.kind !== 'port' && !t.hasRunway) continue;
    const p = t.kind === 'port' ? t.dock : t.depot;
    const d = wrapDist(ship.x, ship.y, p.x, p.y);
    if (d < bestD) {
      bestD = d;
      best = { x: p.x, y: p.y, name: t.name };
    }
  }
  for (const c of world.units) {
    if (!c.alive || c.kind !== 'carrier' || c.faction !== ship.faction || c.id === ship.id) continue;
    const d = wrapDist(ship.x, ship.y, c.x, c.y);
    if (d < bestD) {
      bestD = d;
      best = { x: c.x, y: c.y, name: c.name };
    }
  }
  return best;
}

export function shipNeedsFuel(u: UnitState): boolean {
  return isFuelShip(u) && u.fuel < SHIP_FUEL_LOW;
}

/** Full refuel, repair and rearm. Returns true if anything was restored. */
export function serviceShip(world: WorldState, ship: UnitState, announce: boolean): boolean {
  const changed = ship.fuel < SHIP_FUEL_MAX - 0.5 || ship.hp < ship.maxHp - 0.5 || ship.ammo < ship.maxAmmo - 0.5;
  ship.fuel = SHIP_FUEL_MAX;
  ship.hp = ship.maxHp;
  ship.ammo = ship.maxAmmo;
  ship.resupply = 'refueling';
  if (announce && ship.faction === world.playerFaction && ship.id === world.controlId) {
    world.message = changed
      ? `${ship.name} refueled, repaired and rearmed at the dock.`
      : `${ship.name} is already fully fueled, repaired and armed.`;
    world.messageT = 2.8;
  }
  return changed;
}

/**
 * E on a ship. Services it when it is docked somewhere friendly and needs it.
 * Returns true when the key was used for service.
 */
export function tryShipService(world: WorldState, ship: UnitState): boolean {
  if (!isFuelShip(ship)) return false;
  const spot = shipRefuelSpot(world, ship);
  if (!spot) return false;
  const needs = ship.fuel < SHIP_FUEL_MAX - 0.5 || ship.hp < ship.maxHp - 0.5 || ship.ammo < ship.maxAmmo - 0.5;
  if (!needs) return false;
  serviceShip(world, ship, true);
  return true;
}

/** AI and autodrive: service automatically once docked, and say nothing. */
export function autoServiceShip(world: WorldState, ship: UnitState): boolean {
  if (!isFuelShip(ship)) return false;
  if (ship.fuel >= SHIP_FUEL_MAX - 1 && ship.hp >= ship.maxHp - 1 && ship.ammo >= ship.maxAmmo - 1) return false;
  if (!shipRefuelSpot(world, ship)) return false;
  serviceShip(world, ship, false);
  return true;
}

export function shipCrawlSpeed(): number {
  return SHIP_CRAWL_SPEED;
}

// ---------------------------------------------------------------------------
// Docking. A ship close to a friendly port, pier, runway island shore or
// friendly carrier presses E to dock, like a jet landing. Docked ships stay
// put and get serviced until they undock with E or by throttling up.
// ---------------------------------------------------------------------------

export type DockTarget =
  | { kind: 'territory'; id: number; name: string; x: number; y: number; angle: number; atShip?: boolean }
  | { kind: 'carrier'; id: number; name: string; x: number; y: number; angle: number; atShip?: boolean };

export function isDocked(u: UnitState): boolean {
  return u.branch === 'sea' && (u.shipDock || 0) !== 0;
}

/** Friendly place this ship is close enough to dock at, nearest first. */
export function dockTargetFor(world: WorldState, ship: UnitState): DockTarget | null {
  if (!isSeaTransport(ship) || isDocked(ship)) return null;
  let best: DockTarget | null = null;
  let bestD = Infinity;
  for (const t of world.territories) {
    if (t.kind !== 'port' || world.ownership[t.id] !== ship.faction) continue;
    const d = dist(ship.x, ship.y, t.dock.x, t.dock.y);
    if (d < SHIP_DOCK_RANGE && d < bestD) {
      bestD = d;
      best = { kind: 'territory', id: t.id, name: t.name, x: t.dock.x, y: t.dock.y, angle: t.dockAngle + Math.PI / 2 };
    }
  }
  for (const t of world.territories) {
    if (!isLandKind(t.kind) || world.ownership[t.id] !== ship.faction) continue;
    if (t.kind !== 'port' && !t.hasRunway) continue;
    const shore = nearestShore(t.poly, ship.x, ship.y);
    if (shore.inside || shore.depth >= SHIP_REFUEL_SHORE_DEPTH) continue;
    if (shore.depth < bestD) {
      bestD = shore.depth;
      // Sit just off the beach, broadside to the shore.
      // shore.nx/ny is the outward normal (land to water). Sit a short gap off the beach.
      const gap = SHORE_DOCK_GAP - shore.depth;
      best = {
        kind: 'territory',
        id: t.id,
        name: t.name,
        x: ship.x + shore.nx * gap,
        y: ship.y + shore.ny * gap,
        angle: Math.atan2(shore.nx, -shore.ny),
        atShip: true,
      };
    }
  }
  for (const c of world.units) {
    if (!c.alive || c.kind !== 'carrier' || c.faction !== ship.faction || c.id === ship.id) continue;
    if (isDocked(c)) continue;
    const d = wrapDist(ship.x, ship.y, c.x, c.y);
    if (d < SHIP_REFUEL_CARRIER_RANGE && d < bestD) {
      bestD = d;
      best = { kind: 'carrier', id: c.id, name: c.name, x: ship.x, y: ship.y, angle: ship.angle };
    }
  }
  return best;
}

export function dockShip(world: WorldState, ship: UnitState, target: DockTarget): void {
  ship.shipDock = target.kind === 'territory' ? target.id + 1 : -target.id;
  ship.vx = 0;
  ship.vy = 0;
  ship.throttleHold = 0;
  // Shore berths settle where the ship already floats; port berths use the dock point.
  if (target.kind === 'territory' && target.atShip) {
    target.x = ship.x;
    target.y = ship.y;
    target.angle = ship.angle;
  }
  if (target.kind === 'territory') {
    const p = wrapPos(target.x, target.y);
    ship.x = p.x;
    ship.y = p.y;
    ship.angle = target.angle;
  }
  ship.dockAnchorX = ship.x;
  ship.dockAnchorY = ship.y;
  ship.dockAnchorSet = true;
  serviceShip(world, ship, false);
  if (ship.faction === world.playerFaction && ship.id === world.controlId) {
    world.message = `${ship.name} is docked at ${target.name} and getting refueled, repaired and rearmed. Drive your tanks on that island up to the dock to load them, press E to unload, and throttle up or press E to undock.`;
    world.messageT = 4.2;
  }
}

export function undockShip(world: WorldState, ship: UnitState): void {
  if (!isDocked(ship)) return;
  ship.shipDock = 0;
  ship.dockAnchorSet = false;
  ship.controlLock = 0.2;
  const push = 18;
  ship.vx = Math.cos(ship.angle) * push;
  ship.vy = Math.sin(ship.angle) * push;
  if (ship.faction === world.playerFaction && ship.id === world.controlId) {
    world.message = `${ship.name} has undocked.`;
    world.messageT = 2;
  }
}

/** Keep a docked ship tied to its berth and service it. */
export function tickDockedShips(world: WorldState): void {
  // An unloaded tank can board again once it has driven away from the dock.
  for (const u of world.units) {
    if (!u.boardBlock || !u.alive || u.kind !== 'tank') continue;
    const nearDocked = world.units.some(
      (s) => s.alive && s.branch === 'sea' && s.shipDock > 0 && wrapDist(u.x, u.y, s.x, s.y) < TANK_BOARD_RANGE + 40,
    );
    if (!nearDocked) u.boardBlock = 0;
  }
  for (const ship of world.units) {
    if (!ship.alive || !isDocked(ship)) continue;
    const code = ship.shipDock;
    if (code > 0) {
      const t = world.territories[code - 1];
      if (!t || world.ownership[t.id] !== ship.faction) {
        undockShip(world, ship);
        continue;
      }
      // Hold the berth against bumps from other ships and the shore.
      if (ship.dockAnchorSet) {
        ship.x = ship.dockAnchorX;
        ship.y = ship.dockAnchorY;
      }
    } else {
      const c = world.units.find((h) => h.id === -code && h.alive);
      if (!c || c.faction !== ship.faction) {
        undockShip(world, ship);
        continue;
      }
      // Ride alongside the carrier.
      const side = UNIT_STATS[c.kind].radius + UNIT_STATS[ship.kind].radius + 6;
      const p = wrapPos(c.x - Math.sin(c.angle) * side, c.y + Math.cos(c.angle) * side);
      ship.x = p.x;
      ship.y = p.y;
      ship.angle = c.angle;
    }
    ship.vx = 0;
    ship.vy = 0;
    if (ship.fuel < SHIP_FUEL_MAX) ship.fuel = Math.min(SHIP_FUEL_MAX, ship.fuel + 120 * DT);
    if (ship.ammo < ship.maxAmmo) ship.ammo = Math.min(ship.maxAmmo, ship.ammo + 12 * DT);
    if (ship.hp < ship.maxHp) ship.hp = Math.min(ship.maxHp, ship.hp + 16 * DT);
    ship.resupply =
      ship.hp < ship.maxHp ? 'repairing' : ship.fuel < SHIP_FUEL_MAX ? 'refueling' : ship.ammo < ship.maxAmmo ? 'rearming' : 'refueling';

    // Tanks from the island drive up to the dock and board on their own.
    if (code > 0) {
      const cap = tankCapFor(ship.kind);
      for (const tank of world.units) {
        if (!tank.alive || tank.kind !== 'tank' || tank.embarkedOn > 0) continue;
        if (tank.faction !== ship.faction) continue;
        if (tanksAboard(world, ship.id).length >= cap) break;
        if (wrapDist(tank.x, tank.y, ship.x, ship.y) > TANK_BOARD_RANGE) continue;
        // Only tanks of this island, and only while they are actually driving.
        if (tank.boardBlock) continue;
        if (!tankBelongsToDock(world, tank, code - 1)) continue;
        boardDockedShip(world, tank, ship);
      }
    }
  }
}

function boardDockedShip(world: WorldState, tank: UnitState, ship: UnitState): void {
  tank.embarkedOn = ship.id;
  tank.sinkTimer = 0;
  tank.vx = 0;
  tank.vy = 0;
  tank.controlLock = 0.15;
  recountCargo(world, ship);
  world.events.push({ type: 'land', x: ship.x, y: ship.y, unitId: tank.id, otherId: ship.id, faction: tank.faction });
  if (tank.faction === world.playerFaction && (tank.id === world.controlId || ship.id === world.controlId)) {
    world.message = `${tank.name} drove aboard ${ship.name}.`;
    world.messageT = 2.6;
  }
}

/** Tank is on the docked island, or in the water right off its shore. */
function tankBelongsToDock(world: WorldState, tank: UnitState, tid: number): boolean {
  const t = world.territories[tid];
  if (!t) return false;
  const here = landAt(world.territories, tank.x, tank.y);
  if (here) return here.id === tid;
  const shore = nearestShore(t.poly, tank.x, tank.y);
  return !shore.inside && shore.depth < 140;
}

/** Territory id a ship is docked at, or -1. */
export function dockedTerritory(ship: UnitState): number {
  return isDocked(ship) && ship.shipDock > 0 ? ship.shipDock - 1 : -1;
}
