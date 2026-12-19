import { unitDisplayName } from './labels';
/**
 * Carrier deck landings and shipboard tank cargo.
 * Host-authoritative: parked jets and embarked tanks follow their host each tick.
 */
import {
  CARRIER_CIWS_RADIUS,
  CARRIER_DECK_RADIUS,
  CARRIER_JET_CAP,
  DT,
  NEUTRAL_OWNER,
  RUNWAY_JET_CAP,
  RUNWAY_JET_CAP_AIRBASE,
  RUNWAY_PAD_RADIUS,
  SHIP_TANK_CAP,
  TAKEOFF_BOOST_TIME,
  UNIT_STATS,
} from './constants';
import { angleDiff, clamp, dist, normAngle } from './math';
import { isLandKind, landAt, nearLandBBox, nearestShore } from './map';
import type { Rng } from './rng';
import type { FactionId, TerritoryDef, UnitCommand, UnitKind, UnitState, WorldState } from './types';
import { completeServiceCycle, jetFuelCap } from './veterancy';
import { refillSeekers } from './seekers';
import { dockShip, dockTargetFor, isDocked, undockShip } from './shipfuel';
import { wrapBearing, wrapPos } from './wrap';

const SEA_KINDS = new Set<UnitKind>(['carrier', 'amphib', 'cruiser', 'destroyer', 'frigate']);

export function tankCapFor(kind: UnitKind): number {
  if (kind in SHIP_TANK_CAP) return SHIP_TANK_CAP[kind as keyof typeof SHIP_TANK_CAP];
  return 0;
}

export function isSeaTransport(u: UnitState): boolean {
  return u.alive && u.branch === 'sea' && SEA_KINDS.has(u.kind);
}

/** Ship is tied up at a friendly pier or kissing friendly shore (load only). */
export function shipCanLoad(world: WorldState, ship: UnitState): boolean {
  if (!isSeaTransport(ship)) return false;
  // Tanks board by driving to a docked ship.
  if (!ship.shipDock) return false;
  for (const t of world.territories) {
    if (t.kind !== 'port' || world.ownership[t.id] !== ship.faction) continue;
    if (dist(ship.x, ship.y, t.dock.x, t.dock.y) < 175) return true;
  }
  for (const t of world.territories) {
    if (!isLandKind(t.kind) || world.ownership[t.id] !== ship.faction) continue;
    if (!nearLandBBox(t, ship.x, ship.y, 60)) continue;
    const shore = nearestShore(t.poly, ship.x, ship.y);
    if (shore.depth < 52) return true;
  }
  return false;
}

/** Unload at any pier/shore the hull is kissing, including enemy beaches. */
export function shipCanUnload(world: WorldState, ship: UnitState): boolean {
  if (!isSeaTransport(ship)) return false;
  if (shipCanLoad(world, ship)) return true;
  for (const t of world.territories) {
    if (t.kind === 'port' && dist(ship.x, ship.y, t.dock.x, t.dock.y) < 175) return true;
  }
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    if (!nearLandBBox(t, ship.x, ship.y, 60)) continue;
    const shore = nearestShore(t.poly, ship.x, ship.y);
    if (shore.depth < 52) return true;
  }
  return false;
}

/** @deprecated alias — prefer shipCanLoad / shipCanUnload */
export function shipCanTransfer(world: WorldState, ship: UnitState): boolean {
  return shipCanLoad(world, ship) || shipCanUnload(world, ship);
}

export function parkedJetsOn(world: WorldState, carrierId: number): UnitState[] {
  return world.units.filter(
    (u) => u.alive && u.kind === 'fighter' && u.embarkedOn === carrierId,
  );
}

export function parkedJetsOnRunway(world: WorldState, territoryId: number): UnitState[] {
  return world.units.filter(
    (u) => u.alive && u.kind === 'fighter' && u.runwayId === territoryId,
  );
}

export function runwayCap(t: TerritoryDef): number {
  return t.kind === 'airbase' ? RUNWAY_JET_CAP_AIRBASE : RUNWAY_JET_CAP;
}

/** Pad service is only for friendly-owned strips. Neutral strips stay cold. */
export function runwayOwnerOk(world: WorldState, t: TerritoryDef, faction: FactionId): boolean {
  if (!t.hasRunway) return false;
  const owner = world.ownership[t.id]!;
  if (owner === NEUTRAL_OWNER) return false;
  return owner === faction;
}

export function nearFriendlyRunway(
  world: WorldState,
  jet: UnitState,
  radius = RUNWAY_PAD_RADIUS,
): TerritoryDef | null {
  let best: TerritoryDef | null = null;
  let bestD = radius;
  for (const t of world.territories) {
    if (!runwayOwnerOk(world, t, jet.faction)) continue;
    const d = dist(jet.x, jet.y, t.depot.x, t.depot.y);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

/** Runway parking slot along the strip axis. */
export function runwaySlot(
  t: TerritoryDef,
  index: number,
  total: number,
): { x: number; y: number; angle: number } {
  const half = t.kind === 'airbase' ? 70 : 48;
  const along = -half + (index + 0.5) * ((half * 2) / Math.max(1, total));
  // Airbase apron sits south of the strip; port/land short strips are offset in art.
  const side =
    t.kind === 'airbase'
      ? 18 + (index % 2) * 4
      : t.kind === 'port'
        ? 42 + (index % 2) * 3
        : -52 + (index % 2) * 3;
  const ca = Math.cos(t.axis);
  const sa = Math.sin(t.axis);
  return {
    x: t.depot.x + ca * along - sa * side,
    y: t.depot.y + sa * along + ca * side,
    angle: t.axis,
  };
}

function jetCanParkRunway(world: WorldState, t: TerritoryDef, jet: UnitState): boolean {
  if (!runwayOwnerOk(world, t, jet.faction)) return false;
  const parked = parkedJetsOnRunway(world, t.id);
  if (parked.some((p) => p.id === jet.id)) return true;
  return parked.length < runwayCap(t);
}

export function tanksAboard(world: WorldState, shipId: number): UnitState[] {
  return world.units.filter((u) => u.alive && u.kind === 'tank' && u.embarkedOn === shipId);
}

export function recountCargo(world: WorldState, ship: UnitState): void {
  if (ship.kind === 'carrier') {
    ship.cargo = parkedJetsOn(world, ship.id).length;
  } else if (ship.kind === 'amphib') {
    // Keep abstract invasion berths; live tanks are tracked via embarkedOn.
    // HUD prefers live count when any tanks are aboard.
    const live = tanksAboard(world, ship.id).length;
    if (live > 0) ship.cargo = live;
  } else if (isSeaTransport(ship)) {
    ship.cargo = tanksAboard(world, ship.id).length;
  }
}

/** Deck parking slot in world space for the n-th parked jet. */
export function deckSlot(
  carrier: UnitState,
  index: number,
  total: number,
): { x: number; y: number; angle: number } {
  const L = UNIT_STATS.carrier.length;
  // Stagger along the angled runway, slightly port of centerline.
  const along = -L * 0.28 + (index + 0.5) * ((L * 0.55) / Math.max(1, total));
  const side = -6.5 + (index % 2) * 2.2;
  const ca = Math.cos(carrier.angle);
  const sa = Math.sin(carrier.angle);
  return {
    x: carrier.x + ca * along - sa * side,
    y: carrier.y + sa * along + ca * side,
    angle: carrier.angle - 0.18,
  };
}

/** Tank cargo pad on a freighter deck. */
export function cargoSlot(
  ship: UnitState,
  index: number,
  total: number,
): { x: number; y: number; angle: number } {
  const L = UNIT_STATS[ship.kind].length;
  const along = -L * 0.18 + (index + 0.5) * ((L * 0.4) / Math.max(1, total));
  const side = ((index & 1) === 0 ? -1 : 1) * Math.min(8, UNIT_STATS[ship.kind].radius * 0.22);
  const ca = Math.cos(ship.angle);
  const sa = Math.sin(ship.angle);
  return {
    x: ship.x + ca * along - sa * side,
    y: ship.y + sa * along + ca * side,
    angle: ship.angle,
  };
}

export function nearCarrier(
  world: WorldState,
  jet: UnitState,
  radius: number,
  sameFaction: boolean | null,
): UnitState | null {
  let best: UnitState | null = null;
  let bestD = radius;
  for (const o of world.units) {
    if (!o.alive || o.kind !== 'carrier') continue;
    if (sameFaction === true && o.faction !== jet.faction) continue;
    if (sameFaction === false && o.faction === jet.faction) continue;
    const d = dist(jet.x, jet.y, o.x, o.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function jetCanPark(world: WorldState, carrier: UnitState, jet: UnitState): boolean {
  if (carrier.faction !== jet.faction) return false;
  const parked = parkedJetsOn(world, carrier.id);
  if (parked.some((p) => p.id === jet.id)) return true;
  return parked.length < CARRIER_JET_CAP;
}

/** Begin or continue lining up for a friendly deck. */
export function beginLanding(world: WorldState, jet: UnitState, carrier: UnitState): boolean {
  if (jet.kind !== 'fighter' || jet.embarkedOn > 0 || jet.runwayId >= 0) return false;
  if (!jetCanPark(world, carrier, jet)) {
    if (jet.faction === world.playerFaction && jet.id === world.controlId) {
      world.message = 'That carrier deck is full.';
      world.messageT = 2.2;
    }
    return false;
  }
  jet.landingPad = carrier.id;
  if (jet.landingProgress <= 0) jet.landingProgress = 0.05;
  return true;
}

/** Begin lining up for a friendly island runway. */
export function beginRunwayLanding(
  world: WorldState,
  jet: UnitState,
  t: TerritoryDef,
): boolean {
  if (jet.kind !== 'fighter' || jet.embarkedOn > 0 || jet.runwayId >= 0) return false;
  if (!t.hasRunway) return false;
  const owner = world.ownership[t.id]!;
  if (owner === NEUTRAL_OWNER) {
    if (jet.faction === world.playerFaction && jet.id === world.controlId) {
      world.message =
        'That strip is cold until someone claims the island. Capture it before you try to park.';
      world.messageT = 3.2;
    }
    return false;
  }
  if (owner !== jet.faction) {
    if (jet.faction === world.playerFaction && jet.id === world.controlId) {
      world.message = 'Enemy runways will not service your jet. Their guns are already looking.';
      world.messageT = 3;
    }
    return false;
  }
  if (!jetCanParkRunway(world, t, jet)) {
    if (jet.faction === world.playerFaction && jet.id === world.controlId) {
      world.message = 'That runway is full.';
      world.messageT = 2.2;
    }
    return false;
  }
  jet.landingPad = -(t.id + 1);
  if (jet.landingProgress <= 0) jet.landingProgress = 0.05;
  return true;
}

export function parkJet(world: WorldState, jet: UnitState, carrier: UnitState): void {
  if (!jetCanPark(world, carrier, jet)) return;
  jet.embarkedOn = carrier.id;
  jet.runwayId = -1;
  jet.landingProgress = 1;
  jet.landingPad = 0;
  jet.vx = 0;
  jet.vy = 0;
  jet.bingoTimer = 0;
  jet.fuel = jetFuelCap(jet);
  jet.ammo = jet.maxAmmo;
  refillSeekers(jet);
  jet.hp = jet.maxHp;
  jet.resupply = 'refueling';
  jet.controlLock = 0.2;
  const parked = parkedJetsOn(world, carrier.id);
  const slot = deckSlot(carrier, Math.max(0, parked.findIndex((p) => p.id === jet.id)), parked.length || 1);
  const p = wrapPos(slot.x, slot.y);
  jet.x = p.x;
  jet.y = p.y;
  jet.angle = slot.angle;
  recountCargo(world, carrier);
  world.events.push({
    type: 'land',
    x: jet.x,
    y: jet.y,
    unitId: jet.id,
    otherId: carrier.id,
    faction: jet.faction,
  });
  if (jet.faction === world.playerFaction) {
    world.message = `${jet.name} is parked on ${carrier.name}. Throttle up or press E to take off.`;
    world.messageT = 3.2;
  }
}

export function parkJetOnRunway(world: WorldState, jet: UnitState, t: TerritoryDef): void {
  if (!jetCanParkRunway(world, t, jet)) return;
  jet.runwayId = t.id;
  jet.embarkedOn = 0;
  jet.landingProgress = 1;
  jet.landingPad = 0;
  jet.vx = 0;
  jet.vy = 0;
  jet.bingoTimer = 0;
  jet.fuel = jetFuelCap(jet);
  jet.ammo = jet.maxAmmo;
  refillSeekers(jet);
  jet.hp = jet.maxHp;
  jet.resupply = 'refueling';
  jet.controlLock = 0.2;
  const parked = parkedJetsOnRunway(world, t.id);
  const slot = runwaySlot(t, Math.max(0, parked.findIndex((p) => p.id === jet.id)), parked.length || 1);
  const p = wrapPos(slot.x, slot.y);
  jet.x = p.x;
  jet.y = p.y;
  jet.angle = slot.angle;
  world.events.push({
    type: 'land',
    x: jet.x,
    y: jet.y,
    unitId: jet.id,
    territoryId: t.id,
    faction: jet.faction,
  });
  if (jet.faction === world.playerFaction) {
    world.message = `${jet.name} is parked on the ${t.name} runway. Throttle up or press E to take off.`;
    world.messageT = 3.2;
  }
}

export function takeoffJet(world: WorldState, jet: UnitState): void {
  if (jet.kind !== 'fighter') return;
  if (jet.embarkedOn <= 0 && jet.runwayId < 0) return;
  const carrier =
    jet.embarkedOn > 0 ? world.units.find((u) => u.id === jet.embarkedOn) : undefined;
  jet.embarkedOn = 0;
  jet.runwayId = -1;
  jet.landingProgress = 0;
  jet.landingPad = 0;
  jet.takeoffBoost = TAKEOFF_BOOST_TIME;
  jet.fuel = jetFuelCap(jet);
  jet.ammo = jet.maxAmmo;
  jet.invuln = Math.max(jet.invuln, 1.2);
  const boost = UNIT_STATS.fighter.maxSpeed * 0.85;
  jet.vx = Math.cos(jet.angle) * boost;
  jet.vy = Math.sin(jet.angle) * boost;
  const p = wrapPos(jet.x + Math.cos(jet.angle) * 40, jet.y + Math.sin(jet.angle) * 40);
  jet.x = p.x;
  jet.y = p.y;
  if (carrier) recountCargo(world, carrier);
  const cycle = completeServiceCycle(world, jet);
  jet.fuel = jetFuelCap(jet);
  jet.ammo = jet.maxAmmo;
  if (
    jet.faction === world.playerFaction &&
    !(jet.id === world.controlId && cycle !== 'none')
  ) {
    world.message = `${jet.name} is airborne with a hot takeoff.`;
    world.messageT = 2.4;
  }
}

/** Kick foreign jets off a strip when ownership flips. */
export function ejectRunwayIntruders(world: WorldState, territoryId: number): void {
  for (const jet of world.units) {
    if (!jet.alive || jet.kind !== 'fighter' || jet.runwayId !== territoryId) continue;
    const owner = world.ownership[territoryId]!;
    if (owner === jet.faction) continue;
    jet.runwayId = -1;
    jet.landingProgress = 0;
    jet.landingPad = 0;
    jet.takeoffBoost = 0;
    const boost = UNIT_STATS.fighter.maxSpeed * 0.55;
    completeServiceCycle(world, jet);
    jet.vx = Math.cos(jet.angle) * boost;
    jet.vy = Math.sin(jet.angle) * boost;
    if (jet.faction === world.playerFaction) {
      world.message = `${jet.name} had to scramble when the island changed hands.`;
      world.messageT = 2.8;
    }
  }
}

export function embarkTank(world: WorldState, tank: UnitState, ship: UnitState): boolean {
  if (tank.kind !== 'tank' || tank.embarkedOn > 0 || tank.sinkTimer > 0) return false;
  if (!isSeaTransport(ship) || ship.faction !== tank.faction) return false;
  if (!shipCanLoad(world, ship)) return false;
  const cap = tankCapFor(ship.kind);
  const aboard = tanksAboard(world, ship.id);
  if (aboard.length >= cap) {
    if (tank.faction === world.playerFaction && tank.id === world.controlId) {
      world.message = `${ship.name} has no room for more tanks.`;
      world.messageT = 2.2;
    }
    return false;
  }
  if (dist(tank.x, tank.y, ship.x, ship.y) > 95) return false;
  tank.embarkedOn = ship.id;
  tank.sinkTimer = 0;
  tank.vx = 0;
  tank.vy = 0;
  tank.controlLock = 0.15;
  recountCargo(world, ship);
  world.events.push({
    type: 'land',
    x: ship.x,
    y: ship.y,
    unitId: tank.id,
    otherId: ship.id,
    faction: tank.faction,
  });
  if (tank.faction === world.playerFaction) {
    world.message = `${tank.name} is aboard ${ship.name}. Press E again to unload when you are docked.`;
    world.messageT = 3;
  }
  return true;
}

export function disembarkTank(world: WorldState, tank: UnitState, rng: Rng): boolean {
  if (tank.kind !== 'tank' || tank.embarkedOn <= 0) return false;
  const ship = world.units.find((u) => u.id === tank.embarkedOn && u.alive);
  if (!ship || !shipCanUnload(world, ship)) {
    if (tank.faction === world.playerFaction && tank.id === world.controlId) {
      world.message = 'Pull up to a pier or shore before unloading.';
      world.messageT = 2.4;
    }
    return false;
  }
  // Drop onto land near the quay / shore (friendly resupply or enemy beach).
  let spotX = ship.x;
  let spotY = ship.y;
  let found = false;
  let bestD = 120;
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    const shore = nearestShore(t.poly, ship.x, ship.y);
    if (shore.depth > bestD) continue;
    const sx = shore.x - shore.nx * 22;
    const sy = shore.y - shore.ny * 22;
    if (!landAt(world.territories, sx, sy)) continue;
    bestD = shore.depth;
    spotX = sx + (rng.next() - 0.5) * 10;
    spotY = sy + (rng.next() - 0.5) * 10;
    found = true;
  }
  if (!found) {
    const port = world.territories.find(
      (t) => t.kind === 'port' && dist(ship.x, ship.y, t.dock.x, t.dock.y) < 200,
    );
    if (port) {
      spotX = port.quay.x - Math.cos(port.dockAngle) * 20;
      spotY = port.quay.y - Math.sin(port.dockAngle) * 20;
      found = landAt(world.territories, spotX, spotY) !== null;
      if (!found) {
        spotX = port.depot.x;
        spotY = port.depot.y;
        found = landAt(world.territories, spotX, spotY) !== null;
      }
    }
  }
  if (!found || landAt(world.territories, spotX, spotY) === null) {
    if (tank.faction === world.playerFaction) {
      world.message = 'There is no clear shore to unload onto.';
      world.messageT = 2.2;
    }
    return false;
  }
  tank.embarkedOn = 0;
  tank.x = spotX;
  tank.y = spotY;
  tank.vx = 0;
  tank.vy = 0;
  tank.sinkTimer = 0;
  tank.controlLock = 0.2;
  tank.boardBlock = 1;
  recountCargo(world, ship);
  if (tank.faction === world.playerFaction) {
    world.message = `${tank.name} is ashore again.`;
    world.messageT = 2.4;
  }
  return true;
}

/** When a transport dies, everyone still aboard goes down with it. */
export function loseEmbarkedWithHost(world: WorldState, host: UnitState): void {
  if (!host.branch || host.branch !== 'sea') return;
  for (const u of world.units) {
    if (!u.alive || u.embarkedOn !== host.id) continue;
    u.alive = false;
    u.hp = 0;
    u.embarkedOn = 0;
    world.events.push({
      type: 'kill',
      x: host.x,
      y: host.y,
      unitId: u.id,
      otherId: host.id,
      faction: host.faction === world.playerFaction ? undefined : host.faction,
      value: 0,
    });
    if (u.faction === world.playerFaction) {
      const uLabel = unitDisplayName(world, u);
      const hLabel = unitDisplayName(world, host);
      world.message =
        u.kind === 'fighter'
          ? `${uLabel} went down with ${hLabel}.`
          : `${uLabel} was lost when ${hLabel} sank.`;
      world.messageT = 2.8;
    }
  }
}

/**
 * Player / AI interact: land, take off, load, or unload.
 * Returns true when the command was handled.
 */
export function handleInteract(
  world: WorldState,
  u: UnitState,
  rng: Rng,
): boolean {
  if (u.kind === 'fighter') {
    if (u.embarkedOn > 0 || u.runwayId >= 0) {
      takeoffJet(world, u);
      return true;
    }
    const deck = nearCarrier(world, u, CARRIER_DECK_RADIUS + 30, true);
    const strip = nearFriendlyRunway(world, u, RUNWAY_PAD_RADIUS + 36);
    // Cold / enemy strip under the nose: explain why E does nothing useful.
    const under = landAt(world.territories, u.x, u.y);
    if (under?.hasRunway && !runwayOwnerOk(world, under, u.faction)) {
      beginRunwayLanding(world, u, under);
      // Still try a friendly pad if one is closer.
    }
    if (deck && strip) {
      const dd = dist(u.x, u.y, deck.x, deck.y);
      const sd = dist(u.x, u.y, strip.depot.x, strip.depot.y);
      if (sd <= dd) return beginRunwayLanding(world, u, strip);
      return beginLanding(world, u, deck);
    }
    if (strip) return beginRunwayLanding(world, u, strip);
    if (deck) return beginLanding(world, u, deck);
    return false;
  }
  if (u.kind === 'tank') {
    if (u.embarkedOn > 0) return disembarkTank(world, u, rng);
    let best: UnitState | null = null;
    let bestD = 95;
    for (const s of world.units) {
      if (!isSeaTransport(s) || s.faction !== u.faction) continue;
      if (!shipCanLoad(world, s)) continue;
      const d = dist(u.x, u.y, s.x, s.y);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best) return embarkTank(world, u, best);
    return false;
  }
  if (isSeaTransport(u)) {
    // Docked: E unloads one tank if any are aboard, otherwise it undocks.
    if (isDocked(u)) {
      const aboard = tanksAboard(world, u.id);
      if (aboard.length > 0) {
        const pick = aboard.slice().sort((a, b) => a.id - b.id)[0]!;
        return disembarkTank(world, pick, rng);
      }
      undockShip(world, u);
      return true;
    }
    const target = dockTargetFor(world, u);
    if (target) {
      dockShip(world, u, target);
      return true;
    }
    // Under way near a beach: unload cargo onto the shore.
    const aboard = tanksAboard(world, u.id);
    if (aboard.length > 0 && shipCanUnload(world, u)) {
      const pick = aboard.slice().sort((a, b) => a.id - b.id)[0]!;
      return disembarkTank(world, pick, rng);
    }
  }
  return false;
}

function serviceParkedJet(jet: UnitState): void {
  jet.bingoTimer = 0;
  if (jet.fuel < jetFuelCap(jet)) jet.fuel = Math.min(jetFuelCap(jet), jet.fuel + 18 * DT);
  if (jet.ammo < jet.maxAmmo) jet.ammo = Math.min(jet.maxAmmo, jet.ammo + 12 * DT);
  if ((jet.seekers || 0) < (jet.maxSeekers || 0)) jet.seekers = Math.min(jet.maxSeekers, (jet.seekers || 0) + 3 * DT);
  if (jet.hp < jet.maxHp) jet.hp = Math.min(jet.maxHp, jet.hp + 16 * DT);
  jet.resupply =
    jet.hp < jet.maxHp
      ? 'repairing'
      : jet.fuel < jetFuelCap(jet)
        ? 'refueling'
        : jet.ammo < jet.maxAmmo
          ? 'rearming'
          : 'refueling';
}

/** Advance landing approaches and keep embarked units glued to their hosts. */
export function tickEmbark(world: WorldState, rng: Rng): void {
  // Clear stale hosts.
  for (const u of world.units) {
    if (!u.alive) continue;
    if (u.embarkedOn > 0) {
      const host = world.units.find((h) => h.id === u.embarkedOn && h.alive);
      if (!host) {
        if (u.kind === 'fighter') completeServiceCycle(world, u);
        u.embarkedOn = 0;
        u.landingProgress = 0;
        u.landingPad = 0;
      }
    }
    if (u.runwayId >= 0) {
      const t = world.territories[u.runwayId];
      if (!t || !runwayOwnerOk(world, t, u.faction)) {
        // Ownership flipped or strip gone — scramble without a free boost.
        if (u.kind === 'fighter') ejectRunwayIntruders(world, u.runwayId);
        else {
          u.runwayId = -1;
          u.landingProgress = 0;
          u.landingPad = 0;
        }
      }
    }
  }

  for (const jet of world.units) {
    if (!jet.alive || jet.kind !== 'fighter') continue;
    // Count airborne time for service upgrades; sitting on a pad does not count.
    if (jet.embarkedOn <= 0 && jet.runwayId < 0) jet.sortieTime = (jet.sortieTime || 0) + DT;
    if (jet.takeoffBoost > 0) jet.takeoffBoost = Math.max(0, jet.takeoffBoost - DT);

    if (jet.embarkedOn > 0) {
      const carrier = world.units.find((h) => h.id === jet.embarkedOn && h.alive);
      if (!carrier) continue;
      const parked = parkedJetsOn(world, carrier.id).sort((a, b) => a.id - b.id);
      const idx = parked.findIndex((p) => p.id === jet.id);
      const slot = deckSlot(carrier, Math.max(0, idx), parked.length || 1);
      const p = wrapPos(slot.x, slot.y);
      jet.x = p.x;
      jet.y = p.y;
      jet.angle = slot.angle;
      jet.vx = carrier.vx;
      jet.vy = carrier.vy;
      serviceParkedJet(jet);
      continue;
    }

    if (jet.runwayId >= 0) {
      const t = world.territories[jet.runwayId];
      if (!t || !runwayOwnerOk(world, t, jet.faction)) continue;
      const parked = parkedJetsOnRunway(world, t.id).sort((a, b) => a.id - b.id);
      const idx = parked.findIndex((p) => p.id === jet.id);
      const slot = runwaySlot(t, Math.max(0, idx), parked.length || 1);
      const p = wrapPos(slot.x, slot.y);
      jet.x = p.x;
      jet.y = p.y;
      jet.angle = slot.angle;
      jet.vx = 0;
      jet.vy = 0;
      serviceParkedJet(jet);
      continue;
    }

    if (jet.landingProgress > 0) {
      if (jet.landingPad < 0) {
        const tid = -jet.landingPad - 1;
        const strip = world.territories[tid];
        if (!strip || !jetCanParkRunway(world, strip, jet)) {
          jet.landingProgress = 0;
          jet.landingPad = 0;
          continue;
        }
        const align = angleDiff(jet.angle, strip.axis);
        jet.angle = normAngle(jet.angle + clamp(align, -2.2 * DT, 2.2 * DT));
        const d = dist(jet.x, jet.y, strip.depot.x, strip.depot.y);
        const approach = Math.min(90, 36 + d * 0.35);
        jet.vx = Math.cos(jet.angle) * approach;
        jet.vy = Math.sin(jet.angle) * approach;
        const parked = parkedJetsOnRunway(world, strip.id);
        const slot = runwaySlot(strip, parked.length, parked.length + 1);
        jet.x += (slot.x - jet.x) * Math.min(1, 2.2 * DT);
        jet.y += (slot.y - jet.y) * Math.min(1, 2.2 * DT);
        const p = wrapPos(jet.x, jet.y);
        jet.x = p.x;
        jet.y = p.y;
        jet.landingProgress = Math.min(1, jet.landingProgress + DT * (0.55 + (1 - d / 120) * 0.6));
        jet.fuel = Math.max(0, jet.fuel - DT * 0.35);
        if (jet.landingProgress >= 1 && d < RUNWAY_PAD_RADIUS * 0.65 && Math.abs(align) < 0.55) {
          parkJetOnRunway(world, jet, strip);
        }
        continue;
      }

      const carrier =
        jet.landingPad > 0
          ? world.units.find((h) => h.id === jet.landingPad && h.alive && h.kind === 'carrier')
          : nearCarrier(world, jet, CARRIER_DECK_RADIUS + 50, true);
      if (!carrier || !jetCanPark(world, carrier, jet)) {
        jet.landingProgress = 0;
        jet.landingPad = 0;
        continue;
      }
      const align = angleDiff(jet.angle, carrier.angle - 0.18);
      jet.angle = normAngle(jet.angle + clamp(align, -2.2 * DT, 2.2 * DT));
      const d = dist(jet.x, jet.y, carrier.x, carrier.y);
      const approach = Math.min(95, 40 + d * 0.35);
      jet.vx = Math.cos(jet.angle) * approach;
      jet.vy = Math.sin(jet.angle) * approach;
      const parked = parkedJetsOn(world, carrier.id);
      const slot = deckSlot(carrier, parked.length, parked.length + 1);
      jet.x += (slot.x - jet.x) * Math.min(1, 2.2 * DT);
      jet.y += (slot.y - jet.y) * Math.min(1, 2.2 * DT);
      const p = wrapPos(jet.x, jet.y);
      jet.x = p.x;
      jet.y = p.y;
      jet.landingProgress = Math.min(1, jet.landingProgress + DT * (0.55 + (1 - d / 120) * 0.6));
      jet.fuel = Math.max(0, jet.fuel - DT * 0.35);
      if (jet.landingProgress >= 1 && d < CARRIER_DECK_RADIUS * 0.7 && Math.abs(align) < 0.55) {
        parkJet(world, jet, carrier);
      }
      continue;
    }

    // Soft auto-land when a bingo jet is crawling over a friendly pad.
    if (jet.fuel < 18 || jet.aiMode === 'return') {
      const strip = nearFriendlyRunway(world, jet, RUNWAY_PAD_RADIUS * 0.9);
      if (strip && jetCanParkRunway(world, strip, jet)) {
        const sp = Math.hypot(jet.vx, jet.vy);
        const align = Math.abs(angleDiff(jet.angle, strip.axis));
        if (sp < 120 && align < 0.95) beginRunwayLanding(world, jet, strip);
      }
      const carrier = nearCarrier(world, jet, CARRIER_DECK_RADIUS * 0.85, true);
      if (carrier && jetCanPark(world, carrier, jet) && jet.landingProgress <= 0) {
        const sp = Math.hypot(jet.vx, jet.vy);
        const align = Math.abs(angleDiff(jet.angle, carrier.angle - 0.18));
        if (sp < 120 && align < 0.9) beginLanding(world, jet, carrier);
      }
    }
  }

  for (const tank of world.units) {
    if (!tank.alive || tank.kind !== 'tank' || tank.embarkedOn <= 0) continue;
    const ship = world.units.find((h) => h.id === tank.embarkedOn && h.alive);
    if (!ship) continue;
    const aboard = tanksAboard(world, ship.id).sort((a, b) => a.id - b.id);
    const idx = aboard.findIndex((t) => t.id === tank.id);
    const slot = cargoSlot(ship, Math.max(0, idx), aboard.length || 1);
    const p = wrapPos(slot.x, slot.y);
    tank.x = p.x;
    tank.y = p.y;
    tank.angle = slot.angle;
    tank.turret = slot.angle;
    tank.vx = ship.vx;
    tank.vy = ship.vy;
    tank.sinkTimer = 0;
  }

  for (const ship of world.units) {
    if (isSeaTransport(ship)) recountCargo(world, ship);
  }

  void rng;
}

/**
 * Carrier guns and CIWS hammer enemy jets that linger over the deck.
 * Same-faction jets are never targeted (friendly fire stays off).
 */
export function tickCarrierCiws(world: WorldState, rng: Rng): void {
  for (const carrier of world.units) {
    if (!carrier.alive || carrier.kind !== 'carrier') continue;
    // Stagger by hull id so volleys are deterministic but not global-sync.
    if ((world.tick + carrier.id * 3) % 8 !== 0) continue;

    let target: UnitState | null = null;
    let bestD = CARRIER_CIWS_RADIUS;
    for (const jet of world.units) {
      if (!jet.alive || jet.kind !== 'fighter') continue;
      if (jet.faction === carrier.faction) continue;
      if (jet.ghost || jet.embarkedOn > 0) continue;
      const d = dist(carrier.x, carrier.y, jet.x, jet.y);
      if (d < bestD || (d === bestD && (!target || jet.id < target.id))) {
        bestD = d;
        target = jet;
      }
    }
    if (!target) continue;

    const ang = wrapBearing(carrier.x, carrier.y, target.x, target.y);
    const jitter = rng.range(-0.08, 0.08);
    // Dual CIWS burst + a heavier deck gun round.
    for (let i = 0; i < 3; i++) {
      const a = ang + jitter + (i - 1) * 0.045;
      const sp = 520 + i * 18;
      world.projectiles.push({
        id: world.nextId++,
        ownerId: carrier.id,
        faction: carrier.faction,
        x: carrier.x + Math.cos(a) * 28,
        y: carrier.y + Math.sin(a) * 28,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.55,
        damage: i === 1 ? 22 : 14,
        kind: 'shell',
        homing: true,
        pathing: false,
        turnRate: 3.4,
        targetId: target.id,
        blast: 0,
        ownerBranch: 'aa',
      });
    }
    world.effects.push({
      id: world.nextId++,
      kind: 'muzzle',
      x: carrier.x + Math.cos(ang) * 22,
      y: carrier.y + Math.sin(ang) * 22,
      angle: ang,
      life: 0.12,
      maxLife: 0.12,
      scale: 1.05,
      faction: carrier.faction,
    });
    world.events.push({
      type: 'fire',
      x: carrier.x,
      y: carrier.y,
      unitId: carrier.id,
      otherId: target.id,
      faction: carrier.faction,
      weapon: 1,
    });
  }
}

/** AI helper: find a friendly docked ship with free tank space. */
export function findLoadShip(
  world: WorldState,
  tank: UnitState,
): UnitState | null {
  let best: UnitState | null = null;
  let bestD = 420;
  for (const s of world.units) {
    if (!isSeaTransport(s) || s.faction !== tank.faction) continue;
    const d = dist(tank.x, tank.y, s.x, s.y);
    if (d >= bestD) continue;
    if (tanksAboard(world, s.id).length >= tankCapFor(s.kind)) continue;
    if (!shipCanLoad(world, s)) continue;
    bestD = d;
    best = s;
  }
  return best;
}

export function findUnloadShoreTarget(
  world: WorldState,
  ship: UnitState,
  faction: FactionId,
): { x: number; y: number } | null {
  // Prefer enemy / neutral land near the ship for invasion drops.
  let best: { x: number; y: number; d: number } | null = null;
  for (const t of world.territories) {
    if (!isLandKind(t.kind) || world.ownership[t.id] === faction) continue;
    const d = dist(ship.x, ship.y, t.dock.x, t.dock.y);
    if (!best || d < best.d) best = { x: t.dock.x, y: t.dock.y, d };
  }
  return best ? { x: best.x, y: best.y } : null;
}

/** Apply interact / throttle takeoff inside the unit command path. */
export function applyEmbarkCommand(
  world: WorldState,
  u: UnitState,
  cmd: UnitCommand,
  rng: Rng,
): void {
  if (cmd.interact) handleInteract(world, u, rng);

  // Parked jet: throttle or afterburner launches.
  if (
    u.kind === 'fighter' &&
    (u.embarkedOn > 0 || u.runwayId >= 0) &&
    (cmd.throttle > 0.45 || cmd.secondary)
  ) {
    takeoffJet(world, u);
  }
  // Docked ship: throttle up casts off, same as a parked jet.
  if (isDocked(u) && cmd.throttle > 0.45) undockShip(world, u);
}
