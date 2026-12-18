import { unitDisplayName } from '../labels';
/**
 * Autodrive brain: sticky control transfer, land conquest, and team radio.
 * Deterministic — no Math.random; uses world.time / unit ids for pacing.
 */
import {
  applyCapture,
  canCaptureTerritory,
  factionNearTerritory,
} from '../capture';
import { CAPTURE_RANGE, NEUTRAL_OWNER } from '../constants';
import { dockTargetFor, isDocked, nearestShipRefuelPoint, shipNeedsFuel } from '../shipfuel';
import { SHIP_FUEL_MAX } from '../constants';
import { isLandKind, nearestShore, pointInTerritory } from '../map';
import { dist, polyCentroid } from '../math';
import type { Rng } from '../rng';
import type { FactionId, TeamComm, UnitState, WorldState } from '../types';
import { friendlyUnits } from '../units';
import { wrapBearing, wrapDist } from '../wrap';

const COMMS_CAP = 10;
const COMMS_TTL = 14;
const COMMS_COOLDOWN = 4.5;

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

export function pushTeamComm(
  world: WorldState,
  u: UnitState,
  text: string,
): void {
  const label = unitDisplayName(world, u);
  const entry: TeamComm = {
    id: world.nextId++,
    faction: u.faction,
    unitId: u.id,
    name: label,
    text,
    time: world.time,
  };
  world.comms.push(entry);
  if (world.comms.length > COMMS_CAP) {
    world.comms.splice(0, world.comms.length - COMMS_CAP);
  }
  // Local player toast mirrors the latest friendly radio line.
  if (u.faction === world.playerFaction) {
    world.message = `${label}: ${text}`;
    world.messageT = Math.min(3.2, Math.max(world.messageT, 2.4));
  }
}

export function pruneTeamComms(world: WorldState): void {
  const cutoff = world.time - COMMS_TTL;
  if (!world.comms.length) return;
  world.comms = world.comms.filter((c) => c.time >= cutoff);
}

function recentComm(world: WorldState, u: UnitState): TeamComm | null {
  for (let i = world.comms.length - 1; i >= 0; i--) {
    const c = world.comms[i]!;
    if (c.faction !== u.faction) continue;
    if (c.unitId === u.id) continue;
    if (world.time - c.time > COMMS_TTL) continue;
    return c;
  }
  return null;
}

function canSpeak(
  u: UnitState,
  world: WorldState,
  topic?: string,
  ignoreUnitId?: number,
): boolean {
  if (world.time < u.commReadyAt) return false;
  if (!topic) return true;
  // Suppress duplicate answers about the same subject, but ignore the
  // inbound request (and our own lines, already gated by commReadyAt).
  for (let i = world.comms.length - 1; i >= 0; i--) {
    const c = world.comms[i]!;
    if (c.faction !== u.faction) continue;
    if (world.time - c.time > COMMS_COOLDOWN) break;
    if (c.unitId === u.id || c.unitId === ignoreUnitId) continue;
    if (c.text.includes(topic)) return false;
  }
  return true;
}

function spoke(u: UnitState, world: WorldState): void {
  u.commReadyAt = world.time + COMMS_COOLDOWN;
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
    if (s.faction === faction) continue;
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
    if (d > 2200) continue;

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
      if (!best || d < best.d) best = { tid: t.id, mode: 'clear', d };
      continue;
    }
    // Clear of defenders — claim if we can get close, else expand toward it.
    if (canCaptureTerritory(world, t.id, u.faction)) {
      if (!best || d < best.d - 40) best = { tid: t.id, mode: 'claim', d };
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

type TeamOrder = {
  x: number;
  y: number;
  text: string;
  kind: 'help' | 'capture' | 'attack' | 'clear';
  placeName?: string;
};

/** Loose match of recent team radio into a place or speaker to move toward. */
function readTeamOrder(world: WorldState, u: UnitState): TeamOrder | null {
  const c = recentComm(world, u);
  if (!c) return null;
  const lower = c.text.toLowerCase();

  let named: { name: string; x: number; y: number } | null = null;
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    if (lower.includes(t.name.toLowerCase())) {
      const p = polyCentroid(t.poly);
      named = { name: t.name, x: p.x, y: p.y };
      break;
    }
  }

  const wantsHelp =
    /need help|help me|help us|backup|could use support|under pressure|assist|join (me|us|the attack)/.test(
      lower,
    );
  const wantsCapture =
    /please capture|capture |claim |take |go claim|go capture|island is clear/.test(lower);
  const wantsAttack =
    /attack |hit |push (to|on|toward|towards) |assault |clear (the |those )?soldiers|wipe (out )?/.test(
      lower,
    );

  if (named && (wantsCapture || wantsAttack || wantsHelp)) {
    const kind: TeamOrder['kind'] = wantsCapture
      ? 'capture'
      : wantsAttack
        ? 'attack'
        : wantsHelp
          ? 'help'
          : 'clear';
    return {
      x: named.x,
      y: named.y,
      text: c.text,
      kind,
      placeName: named.name,
    };
  }

  if (wantsHelp || wantsCapture || wantsAttack || lower.includes('island is clear')) {
    const speaker = world.units.find((x) => x.id === c.unitId && x.alive);
    if (speaker) {
      return {
        x: speaker.x,
        y: speaker.y,
        text: c.text,
        kind: wantsCapture ? 'capture' : wantsAttack ? 'attack' : 'help',
        placeName: named?.name,
      };
    }
    if (named) {
      return {
        x: named.x,
        y: named.y,
        text: c.text,
        kind: wantsCapture ? 'capture' : wantsAttack ? 'attack' : 'help',
        placeName: named.name,
      };
    }
  }
  return null;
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

  const order = readTeamOrder(world, u);
  const conquest = findConquestTarget(world, u);

  // Answer teammates (human or auto) asking for help, a claim, or an attack.
  if (order && (!conquest || conquest.mode === 'expand' || order.kind !== 'help')) {
    const dHelp = wrapDist(u.x, u.y, order.x, order.y);
    const speakerId = recentComm(world, u)?.unitId;
    if (
      canSpeak(u, world, order.placeName ?? 'on my way', speakerId)
    ) {
      if (order.kind === 'help') {
        pushTeamComm(
          world,
          u,
          order.placeName
            ? `I heard you. I am heading to ${order.placeName} to help.`
            : `I am on my way to support you. Hang on a moment.`,
        );
      } else if (order.kind === 'capture') {
        pushTeamComm(
          world,
          u,
          order.placeName
            ? `Understood. I will move on ${order.placeName} and claim it if I can.`
            : `Understood. I will move in and claim it if I can.`,
        );
      } else {
        pushTeamComm(
          world,
          u,
          order.placeName
            ? `Copy that. I am pushing toward ${order.placeName} now.`
            : `Copy that. I am moving to join the attack.`,
        );
      }
      spoke(u, world);
    }
    if (dHelp > 140) return steerTo(u, order.x, order.y, 420);
  }

  if (conquest) {
    const t = world.territories[conquest.tid]!;
    if (conquest.mode === 'clear' || conquest.mode === 'defend') {
      const foe = nearestHostileSoldier(world, u, conquest.tid);
      if (foe) {
        if (canSpeak(u, world, t.name) && conquest.mode === 'clear') {
          pushTeamComm(
            world,
            u,
            `I am clearing soldiers on ${t.name}. Call if you can join the attack.`,
          );
          spoke(u, world);
        } else if (canSpeak(u, world, t.name) && conquest.mode === 'defend') {
          pushTeamComm(
            world,
            u,
            `${t.name} is under pressure. I could use support here.`,
          );
          spoke(u, world);
        }
        return steerTo(u, foe.x, foe.y, 380);
      }
    }

    if (conquest.mode === 'claim') {
      if (canSpeak(u, world, t.name)) {
        pushTeamComm(
          world,
          u,
          `${t.name} is clear of defenders. Please capture it if you are closer, or I will take it.`,
        );
        spoke(u, world);
      }
      const spot = approachPoint(world, u, conquest.tid);
      return steerTo(u, spot.x, spot.y, 200);
    }

    if (conquest.mode === 'expand') {
      const spot = approachPoint(world, u, conquest.tid);
      if (
        canSpeak(u, world, t.name) &&
        wrapDist(u.x, u.y, spot.x, spot.y) > 500
      ) {
        pushTeamComm(
          world,
          u,
          `I am pushing toward ${t.name} to expand our hold.`,
        );
        spoke(u, world);
      }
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
        if (canSpeak(u, world, t.name)) {
          pushTeamComm(
            world,
            u,
            `I claimed ${t.name}. A fresh garrison is moving in.`,
          );
          spoke(u, world);
        }
        break;
      }
    }
  }
}
