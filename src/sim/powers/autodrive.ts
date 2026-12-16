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
};

/** Copy sticky autodrive (+ god, so it stays usable) onto the newly controlled unit. */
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
  if (from?.godMode || fac?.autoDrive) to.godMode = true;
  if (from?.godMode) from.angel = false;
  to.angel = false;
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
  const entry: TeamComm = {
    id: world.nextId++,
    faction: u.faction,
    unitId: u.id,
    name: u.name,
    text,
    time: world.time,
  };
  world.comms.push(entry);
  if (world.comms.length > COMMS_CAP) {
    world.comms.splice(0, world.comms.length - COMMS_CAP);
  }
  // Local player toast mirrors the latest friendly radio line.
  if (u.faction === world.playerFaction) {
    world.message = `${u.name}: ${text}`;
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

function canSpeak(u: UnitState, world: WorldState, topic?: string): boolean {
  if (world.time < u.commReadyAt) return false;
  if (!topic) return true;
  // Suppress duplicate team chatter about the same subject.
  for (let i = world.comms.length - 1; i >= 0; i--) {
    const c = world.comms[i]!;
    if (c.faction !== u.faction) continue;
    if (world.time - c.time > COMMS_COOLDOWN) break;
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

function readHelpRequest(
  world: WorldState,
  u: UnitState,
): { x: number; y: number; text: string } | null {
  const c = recentComm(world, u);
  if (!c) return null;
  const lower = c.text.toLowerCase();
  if (
    lower.includes('need help') ||
    lower.includes('could use support') ||
    lower.includes('under pressure') ||
    lower.includes('join the attack') ||
    lower.includes('please capture') ||
    lower.includes('island is clear')
  ) {
    const speaker = world.units.find((x) => x.id === c.unitId && x.alive);
    if (speaker) return { x: speaker.x, y: speaker.y, text: c.text };
    // Fall back to a named island mentioned in the line.
    for (const t of world.territories) {
      if (!isLandKind(t.kind)) continue;
      if (c.text.includes(t.name)) {
        const p = polyCentroid(t.poly);
        return { x: p.x, y: p.y, text: c.text };
      }
    }
  }
  return null;
}

/**
 * Autodrive helm. Stays active while the unit flag is on (god preferred but
 * conquest still runs if god was transferred with sticky intent).
 */
export function autodriveCommand(
  world: WorldState,
  u: UnitState,
): AutodriveHelm | null {
  if (!u.autoDrive || !u.alive) return null;
  // God is required for the original hunt loop; sticky transfer keeps it on.
  if (!u.godMode) return null;

  const help = readHelpRequest(world, u);
  const conquest = findConquestTarget(world, u);

  // Respond to teammates asking for help or a claim.
  if (help && (!conquest || conquest.mode === 'expand')) {
    const dHelp = wrapDist(u.x, u.y, help.x, help.y);
    if (dHelp > 160) {
      if (
        canSpeak(u, world, 'on my way to support') &&
        help.text.toLowerCase().includes('need help')
      ) {
        pushTeamComm(
          world,
          u,
          `I am on my way to support you. Hang on a moment.`,
        );
        spoke(u, world);
      } else if (
        canSpeak(u, world, 'Thanks for the heads up') &&
        help.text.toLowerCase().includes('island is clear')
      ) {
        pushTeamComm(
          world,
          u,
          `Thanks for the heads up. I will move in and claim it if I can.`,
        );
        spoke(u, world);
      }
      return steerTo(u, help.x, help.y, 420);
    }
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
