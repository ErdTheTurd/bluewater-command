/**
 * Autodrive brain: sticky control transfer, land conquest, and resupply.
 * Deterministic - no Math.random; uses world.time / unit ids for pacing.
 */
import {
  applyCapture,
  canCaptureTerritory,
  factionNearTerritory,
} from '../capture';
import { CAPTURE_RANGE, NEUTRAL_OWNER, RUNWAY_PAD_RADIUS } from '../constants';
import { dockTargetFor, isDocked, nearestShipRefuelPoint, shipNeedsFuel } from '../shipfuel';
import {
  nearFriendlyRunway,
  parkedJetsOn,
  parkedJetsOnRunway,
  runwayCap,
  runwayOwnerOk,
} from '../embark';
import { nearFriendlyCarrier } from '../units';
import { CARRIER_JET_CAP } from '../constants';
import { jetFuelCap } from '../veterancy';
import { spawnIcbm, launchIslandIcbm, ICBM_BLAST } from './worldCmd';
import { sparedByOwner } from './spare';
import { SHIP_FUEL_MAX } from '../constants';
import { isLandKind, nearestShore, pointInTerritory } from '../map';
import { dist, polyCentroid } from '../math';
import type { Rng } from '../rng';
import type { FactionId, UnitState, WorldState } from '../types';
import { friendlyUnits } from '../units';
import { wrapBearing, wrapDist } from '../wrap';

export type AutodriveHelm = {
  throttle: number;
  steer: number;
  aimX: number;
  aimY: number;
  fire: boolean;
  /** Press E this tick, for docking a ship. */
  interact?: boolean;
};

/** Copy sticky autodrive onto the newly controlled unit. Never touches god mode. */
export function transferAutodrive(
  world: WorldState,
  faction: FactionId,
  fromId: number,
  to: UnitState,
): void {
  const fac = world.factions[faction];
  const from = world.units.find((u) => u.id === fromId);
  const sticky = !!fac?.autoDrive || !!from?.autoDrive;
  if (!sticky) return;
  to.autoDrive = true;
  if (fac) fac.autoDrive = true;
}

/** Clear sticky intent when the faction has no living controllable units. */
export function clearAutodriveIfNoUnits(world: WorldState, faction: FactionId): void {
  const fac = world.factions[faction];
  if (!fac?.autoDrive) return;
  const alive = friendlyUnits(world, faction);
  if (alive.length > 0) return;
  fac.autoDrive = false;
}

/** Enemy / neutral soldiers tied to a land territory. */
function soldiersOnTerritory(
  world: WorldState,
  tid: number,
  faction: FactionId,
): UnitState[] {
  const out: UnitState[] = [];
  for (const s of world.units) {
    if (!s.alive || s.kind !== 'soldier') continue;
    if (s.homeTerritory !== tid) continue;
    // Neutral garrisons wear a navy's color for art but fight everyone.
    if (s.faction === faction && world.ownership[tid] !== NEUTRAL_OWNER) continue;
    out.push(s);
  }
  return out;
}

function nearestHostileSoldier(
  world: WorldState,
  u: UnitState,
  tid: number,
): UnitState | null {
  let best: UnitState | null = null;
  let bestD = Infinity;
  for (const s of soldiersOnTerritory(world, tid, u.faction)) {
    const d = wrapDist(u.x, u.y, s.x, s.y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}


/** Opening stretch of a match, when neutral land is the prize. */
export const EARLY_GAME_SECONDS = 180;

function earlyJet(world: WorldState, u: UnitState): boolean {
  return u.kind === 'fighter' && world.time < EARLY_GAME_SECONDS;
}

/** Early jet targets on neutral land count as much closer, so they win over enemy islands. */
function earlyNeutralBias(
  world: WorldState,
  u: UnitState,
  owner: number,
  d: number,
): number {
  if (earlyJet(world, u) && owner === NEUTRAL_OWNER) return d * 0.35 - 4000;
  if (earlyJet(world, u)) return d + 2000;
  return d;
}

/** Prefer islands we can clear or claim near this unit. */
function findConquestTarget(
  world: WorldState,
  u: UnitState,
): { tid: number; mode: 'clear' | 'claim' | 'defend' | 'expand' } | null {
  let best: { tid: number; mode: 'clear' | 'claim' | 'defend' | 'expand'; d: number } | null =
    null;

  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    const owner = world.ownership[t.id]!;
    const c = polyCentroid(t.poly);
    const d = wrapDist(u.x, u.y, c.x, c.y);
    if (d > (earlyJet(world, u) ? 9500 : 2200)) continue;

    if (owner === u.faction) {
      // Defend: hostile soldiers somehow still on our ground, or foes nearby.
      const hostiles = soldiersOnTerritory(world, t.id, u.faction);
      if (hostiles.length) {
        if (!best || d < best.d - 80) best = { tid: t.id, mode: 'defend', d };
      }
      continue;
    }

    const enemies = soldiersOnTerritory(world, t.id, u.faction);
    if (enemies.length) {
      // Early on, jets go for neutral islands before enemy held ones.
      const score = earlyNeutralBias(world, u, owner, d);
      if (!best || score < best.d) best = { tid: t.id, mode: 'clear', d: score };
      continue;
    }
    // Clear of defenders — claim if we can get close, else expand toward it.
    if (canCaptureTerritory(world, t.id, u.faction)) {
      const score = earlyNeutralBias(world, u, owner, d);
      if (!best || score < best.d - 40) best = { tid: t.id, mode: 'claim', d: score };
    } else if (owner === NEUTRAL_OWNER || owner !== u.faction) {
      if (!best || (best.mode === 'expand' && d < best.d)) {
        if (!best || best.mode === 'expand' || d < best.d * 0.7) {
          best = { tid: t.id, mode: 'expand', d };
        }
      }
    }
  }
  return best ? { tid: best.tid, mode: best.mode } : null;
}

function approachPoint(
  world: WorldState,
  u: UnitState,
  tid: number,
): { x: number; y: number } {
  const t = world.territories[tid]!;
  if (u.branch === 'land' || u.branch === 'air') {
    return { x: t.depot.x, y: t.depot.y };
  }
  // Sea units sit just offshore.
  const shore = nearestShore(t.poly, u.x, u.y);
  if (shore.inside) {
    const c = polyCentroid(t.poly);
    const ang = Math.atan2(u.y - c.y, u.x - c.x);
    return {
      x: c.x + Math.cos(ang) * (CAPTURE_RANGE * 0.85),
      y: c.y + Math.sin(ang) * (CAPTURE_RANGE * 0.85),
    };
  }
  return { x: shore.x, y: shore.y };
}

function steerTo(
  u: UnitState,
  tx: number,
  ty: number,
  fireRange: number,
): AutodriveHelm {
  const want = wrapBearing(u.x, u.y, tx, ty);
  let da = want - u.angle;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  const d = wrapDist(u.x, u.y, tx, ty);
  return {
    throttle: d > 90 ? 1 : d > 40 ? 0.45 : 0.12,
    steer: Math.max(-1, Math.min(1, da * 2)),
    aimX: tx,
    aimY: ty,
    fire: d < fireRange,
  };
}

/**
 * Autodrive helm. Runs whenever the unit flag is on. God mode is optional
 * and never granted by autodrive itself.
 */
export function autodriveCommand(
  world: WorldState,
  u: UnitState,
): AutodriveHelm | null {
  if (!u.autoDrive || !u.alive) return null;

  const landing = jetLandingHelm(world, u);
  if (landing) return landing;

  // Ships running low on fuel break off, dock somewhere friendly, and refuel.
  if (u.branch === 'sea' && u.embarkedOn <= 0) {
    if (isDocked(u)) {
      const full = u.fuel >= SHIP_FUEL_MAX - 1 && u.hp >= u.maxHp - 1;
      return { throttle: full ? 1 : 0, steer: 0, aimX: u.x, aimY: u.y, fire: false };
    }
    if (shipNeedsFuel(u) || u.fuel <= 0) {
      if (dockTargetFor(world, u)) {
        return { throttle: 0, steer: 0, aimX: u.x, aimY: u.y, fire: false, interact: true };
      }
      const spot = nearestShipRefuelPoint(world, u);
      if (spot) return steerTo(u, spot.x, spot.y, 420);
    }
  }

  const conquest = findConquestTarget(world, u);

  if (conquest) {
    if (conquest.mode === 'clear' || conquest.mode === 'defend') {
      const foe = nearestHostileSoldier(world, u, conquest.tid);
      if (foe) {
        return steerTo(u, foe.x, foe.y, 380);
      }
    }

    if (conquest.mode === 'claim') {
      const spot = approachPoint(world, u, conquest.tid);
      return steerTo(u, spot.x, spot.y, 200);
    }

    if (conquest.mode === 'expand') {
      const spot = approachPoint(world, u, conquest.tid);
      // Shoot defenders if any appear while closing in.
      const foe = nearestHostileSoldier(world, u, conquest.tid);
      if (foe) return steerTo(u, foe.x, foe.y, 380);
      return steerTo(u, spot.x, spot.y, 260);
    }
  }

  // Supply hunt (original behavior), then nearest foe.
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
  return steerTo(u, tx, ty, 420);
}


type JetPad = { x: number; y: number; d: number };

/** Nearest friendly carrier deck or runway with room, for an autodrive jet. */
function nearestJetPad(world: WorldState, u: UnitState): JetPad | null {
  let best: JetPad | null = null;
  for (const c of world.units) {
    if (!c.alive || c.kind !== 'carrier' || c.faction !== u.faction) continue;
    const parked = parkedJetsOn(world, c.id);
    if (parked.length >= CARRIER_JET_CAP && !parked.some((p) => p.id === u.id)) continue;
    const d = wrapDist(u.x, u.y, c.x, c.y);
    if (!best || d < best.d) best = { x: c.x, y: c.y, d };
  }
  for (const t of world.territories) {
    if (!t.hasRunway || !runwayOwnerOk(world, t, u.faction)) continue;
    const parked = parkedJetsOnRunway(world, t.id);
    if (parked.length >= runwayCap(t) && !parked.some((p) => p.id === u.id)) continue;
    const d = wrapDist(u.x, u.y, t.depot.x, t.depot.y);
    if (!best || d < best.d) best = { x: t.depot.x, y: t.depot.y, d };
  }
  return best;
}

/** Seconds of flying before an autodrive jet goes back to land for a service upgrade. */
const JET_SERVICE_SORTIE = 45;
const JET_LOW_FUEL_FRAC = 0.3;

/**
 * Landing priorities for autodrive jets. Returns a helm while the jet is parked,
 * on approach, or heading home to refuel or earn a landing upgrade. Null means
 * the jet should keep fighting.
 */
function jetLandingHelm(world: WorldState, u: UnitState): AutodriveHelm | null {
  if (u.kind !== 'fighter') return null;
  if (u.embarkedOn > 0 || u.runwayId >= 0) {
    const ready =
      u.fuel >= jetFuelCap(u) - 1 && u.ammo >= u.maxAmmo - 1 && u.hp >= u.maxHp - 1;
    // Throttle up launches, the same as a player holding W.
    return { throttle: ready ? 1 : 0, steer: 0, aimX: u.x, aimY: u.y, fire: false };
  }
  if (u.landingProgress > 0) {
    // Let the approach finish; ease off so the jet settles onto the pad.
    return { throttle: 0.3, steer: 0, aimX: u.x, aimY: u.y, fire: false };
  }
  const cap = jetFuelCap(u);
  const lowFuel = u.fuel < Math.max(14, cap * JET_LOW_FUEL_FRAC) || u.bingoTimer > 0;
  const hurt = u.hp < u.maxHp * 0.45;
  const serviceDue = (u.sortieTime || 0) >= JET_SERVICE_SORTIE;
  if (!lowFuel && !hurt && !serviceDue) return null;
  const pad = nearestJetPad(world, u);
  if (!pad) return null;
  // A service trip is only worth it when a pad is reasonably close, unless fuel is low.
  if (!lowFuel && !hurt && pad.d > 2600) return null;
  // Press E once over a friendly pad, like the AI does when it comes home.
  const strip = nearFriendlyRunway(world, u, RUNWAY_PAD_RADIUS);
  const deck = nearFriendlyCarrier(world, u, 90);
  const overPad =
    (!!strip && parkedJetsOnRunway(world, strip.id).length < runwayCap(strip)) ||
    (!!deck && parkedJetsOn(world, deck.id).length < CARRIER_JET_CAP);
  const helm = steerTo(u, pad.x, pad.y, 0);
  helm.fire = false;
  if (pad.d < 260) helm.throttle = Math.min(helm.throttle, 0.45);
  if (overPad && pad.d < 120) {
    helm.interact = true;
    helm.throttle = 0.3;
  }
  return helm;
}

/** Seconds between autodrive ICBM launches for one navy. */
export const AUTO_ICBM_COOLDOWN = 25;

function autoIcbmAvailable(world: WorldState, u: UnitState): boolean {
  const fac = world.factions[u.faction];
  if (!fac) return false;
  if (world.time < (fac.icbmAutoReadyAt || 0)) return false;
  if (u.godMode || fac.icbmGod) return true;
  // Keep launches the autodrive already fired but the player has not paid for yet.
  return (fac.icbmStock || 0) - (fac.icbmAutoUsed || 0) > 0;
}

/**
 * Autodrive jets call down ICBM strikes on worthwhile targets: a neutral or enemy
 * island they are working on with defenders left, or a cluster of enemy units.
 * Uses the same availability as /icbm and never grants god mode.
 */
export function stepAutodriveIcbm(world: WorldState): void {
  for (const u of world.units) {
    if (!u.alive || !u.autoDrive || u.kind !== 'fighter') continue;
    if (u.embarkedOn > 0 || u.runwayId >= 0) continue;
    if ((world.tick + u.id) % 10 !== 0) continue;
    if (!autoIcbmAvailable(world, u)) continue;
    const fac = world.factions[u.faction]!;

    let launched = false;
    // Island first: the conquest target, if it still has hostile defenders.
    const conquest = findConquestTarget(world, u);
    if (conquest && (conquest.mode === 'clear' || conquest.mode === 'defend')) {
      const t = world.territories[conquest.tid]!;
      const guards = soldiersOnTerritory(world, t.id, u.faction);
      const d = wrapDist(u.x, u.y, t.depot.x, t.depot.y);
      if (guards.length >= 2 && d < 1800 && world.ownership[t.id] !== u.faction) {
        launched = launchIslandIcbm(world, u, t.id).ok;
      }
    }
    if (!launched) {
      // Otherwise the densest group of enemy units within reach.
      let best: UnitState | null = null;
      let bestScore = 0;
      for (const o of world.units) {
        if (!o.alive || o.ghost || o.isEscort || o.kind === 'soldier') continue;
        if (o.faction === u.faction) continue;
        if (sparedByOwner(world, u.id, o)) continue;
        const d = wrapDist(u.x, u.y, o.x, o.y);
        if (d > 2400) continue;
        let near = 0;
        for (const q of world.units) {
          if (!q.alive || q.ghost || q.isEscort || q.faction === u.faction) continue;
          if (wrapDist(o.x, o.y, q.x, q.y) < 260) near++;
        }
        const score = near * 10 + (o.kind === 'carrier' ? 6 : 0) - d / 800;
        if (!best || score > bestScore) {
          best = o;
          bestScore = score;
        }
      }
      // Don't spend a launch on a lone small ship far away.
      if (best && (bestScore >= 10 || best.kind === 'carrier' || wrapDist(u.x, u.y, best.x, best.y) < 900)) {
        spawnIcbm(world, u, best.x, best.y, best.id, ICBM_BLAST);
        launched = true;
      }
    }
    if (!launched) continue;
    fac.icbmAutoReadyAt = world.time + AUTO_ICBM_COOLDOWN;
    if (!(u.godMode || fac.icbmGod)) {
      fac.icbmAutoUsed = (fac.icbmAutoUsed || 0) + 1;
    }
  }
}

/** Capture for autodrive units using the same rules as Shift+C. */
export function stepAutodriveCapture(world: WorldState, rng: Rng): void {
  // Stagger a little so five autodrive units do not all claim the same tick.
  for (const u of world.units) {
    if (!u.alive || !u.autoDrive || u.kind === 'soldier') continue;
    if ((world.tick + u.id) % 4 !== 0) continue;
    for (const t of world.territories) {
      if (!isLandKind(t.kind)) continue;
      if (world.ownership[t.id] === u.faction) continue;
      if (!canCaptureTerritory(world, t.id, u.faction)) continue;
      // Prefer units that are actually near this island.
      if (!factionNearTerritory(world, t.id, u.faction)) continue;
      const near =
        pointInTerritory(t, u.x, u.y) ||
        (() => {
          const shore = nearestShore(t.poly, u.x, u.y);
          return !shore.inside && shore.depth <= CAPTURE_RANGE * 1.35;
        })() ||
        (u.branch === 'air' &&
          wrapDist(u.x, u.y, t.depot.x, t.depot.y) <= CAPTURE_RANGE * 1.35);
      if (!near) continue;
      if (applyCapture(world, rng, t.id, u.faction)) {
        break;
      }
    }
  }
}
