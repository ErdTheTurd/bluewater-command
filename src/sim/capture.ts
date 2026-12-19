import { hasTreaty } from './treaties';
import { statFor } from './medals';
import { onTerritoryCapturedForEvents } from './mapEvents';
import { CAPTURE_RANGE, NEUTRAL_OWNER } from './constants';
import { ejectRunwayIntruders } from './embark';
import { reseatGarrison } from './garrison';
import { isLandKind, nearestShore, nearLandBBox, pointInTerritory } from './map';
import { polyCentroid } from './math';
import type { Rng } from './rng';
import type { FactionId, TerritoryDef, UnitState, WorldState } from './types';
import { wrapDist } from './wrap';

/** Conservative prefilter: keep every unit that factionNearTerritory could accept. */
function nearCaptureIsland(t: TerritoryDef, x: number, y: number): boolean {
  return nearLandBBox(t, x, y, CAPTURE_RANGE * 1.35);
}

/** One-pass map of living soldiers keyed by homeTerritory. */
function soldiersByHome(world: WorldState): Map<number, UnitState[]> {
  const map = new Map<number, UnitState[]>();
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'soldier' || u.homeTerritory < 0) continue;
    let list = map.get(u.homeTerritory);
    if (!list) {
      list = [];
      map.set(u.homeTerritory, list);
    }
    list.push(u);
  }
  return map;
}

function hasEnemySoldier(
  byHome: Map<number, UnitState[]>,
  tid: number,
  faction: FactionId,
): boolean {
  const list = byHome.get(tid);
  if (!list) return false;
  for (const u of list) {
    if (u.faction !== faction) return true;
  }
  return false;
}

/** True when a living unit of `faction` is on the island or just off its shore. */
export function factionNearTerritory(
  world: WorldState,
  tid: number,
  faction: FactionId,
): boolean {
  const t = world.territories[tid];
  if (!t || !isLandKind(t.kind)) return false;
  for (const u of world.units) {
    if (!u.alive || u.faction !== faction) continue;
    if (u.kind === 'soldier') continue;
    if (pointInTerritory(t, u.x, u.y)) return true;
    // Just offshore / on the beach approach.
    const shore = nearestShore(t.poly, u.x, u.y);
    if (!shore.inside && shore.depth <= CAPTURE_RANGE) return true;
    // Air units circling overhead count if close to the depot.
    if (u.branch === 'air' && wrapDist(u.x, u.y, t.depot.x, t.depot.y) <= CAPTURE_RANGE * 1.35) {
      return true;
    }
  }
  return false;
}

/**
 * Capture is available when every enemy soldier on the territory is gone
 * and the faction still has a non-soldier unit on or right next to it.
 * Sea zones are not claimed this way.
 */
export function canCaptureTerritory(
  world: WorldState,
  tid: number,
  faction: FactionId,
  byHome?: Map<number, UnitState[]>,
): boolean {
  const t = world.territories[tid];
  if (!t || !isLandKind(t.kind)) return false;
  const owner = world.ownership[tid]!;
  if (owner === faction) return false;
  if (owner >= 0 && world.treaties?.active.length && hasTreaty(world, owner, faction)) return false;
  if (byHome) {
    if (hasEnemySoldier(byHome, tid, faction)) return false;
  } else {
    for (const u of world.units) {
      if (!u.alive || u.kind !== 'soldier') continue;
      if (u.homeTerritory !== tid) continue;
      if (u.faction !== faction) return false;
    }
  }
  return factionNearTerritory(world, tid, faction);
}

/** First territory the faction can capture right now, preferring the controlled unit's island. */
export function findCaptureTarget(
  world: WorldState,
  faction: FactionId,
  preferX?: number,
  preferY?: number,
  byHome?: Map<number, UnitState[]>,
): number {
  const index = byHome ?? soldiersByHome(world);
  // Candidate islands: any land a friendly non-soldier could be claiming (bbox, not depot).
  const near = new Set<number>();
  for (const u of world.units) {
    if (!u.alive || u.faction !== faction || u.kind === 'soldier') continue;
    for (const t of world.territories) {
      if (!isLandKind(t.kind)) continue;
      if (world.ownership[t.id] === faction) continue;
      if (!nearCaptureIsland(t, u.x, u.y)) continue;
      near.add(t.id);
    }
  }
  let best = -1;
  let bestD = Infinity;
  for (const tid of near) {
    if (!canCaptureTerritory(world, tid, faction, index)) continue;
    if (preferX === undefined || preferY === undefined) return tid;
    const t = world.territories[tid]!;
    const c = polyCentroid(t.poly);
    const d = wrapDist(preferX, preferY, c.x, c.y);
    if (d < bestD) {
      bestD = d;
      best = tid;
    }
  }
  return best;
}

export function applyCapture(
  world: WorldState,
  rng: Rng,
  tid: number,
  taker: FactionId,
): boolean {
  if (!canCaptureTerritory(world, tid, taker)) return false;
  const t = world.territories[tid]!;
  const prev = world.ownership[tid]!;
  world.ownership[tid] = taker;
  const takerStat = statFor(world, taker);
  if (takerStat) takerStat.islandsClaimed += 1;
  const cap = world.captures.find((c) => c.territoryId === tid);
  if (cap) {
    cap.progress = 0;
    cap.byFaction = taker;
  }
  ejectRunwayIntruders(world, tid);
  reseatGarrison(world, rng, tid, taker);
  const c = polyCentroid(t.poly);
  world.events.push({
    type: 'capture',
    x: c.x,
    y: c.y,
    faction: taker,
    territoryId: tid,
  });
  const name = t.name;
  const fname = world.factions[taker]?.name ?? 'Enemy';
  if (taker === world.playerFaction) {
    const wasNeutral = prev === NEUTRAL_OWNER;
    world.message = wasNeutral
      ? `You claimed ${name}. A fresh garrison is settling in.`
      : `You took ${name}. A fresh garrison is settling in, and supply income is up by ${t.income}.`;
  } else {
    world.message =
      prev === NEUTRAL_OWNER
        ? `${fname} claimed ${name}.`
        : `${fname} took ${name}.`;
  }
  world.messageT = 3.5;
  onTerritoryCapturedForEvents(world, tid, taker);
  return true;
}

/** Refresh the on-screen capture prompt for the local player. */
export function updateCapturePrompt(world: WorldState): void {
  // UI only needs ~10 Hz; still revalidate a live prompt every tick.
  if (world.tick % 6 !== 0 && world.capturePromptId >= 0) {
    if (canCaptureTerritory(world, world.capturePromptId, world.playerFaction)) return;
    world.capturePromptId = -1;
  }
  if (world.tick % 6 !== 0) return;
  const u = world.units.find((x) => x.id === world.controlId && x.alive);
  // Controlled unit ranks eligible islands; other friendlies still establish candidates.
  world.capturePromptId = findCaptureTarget(
    world,
    world.playerFaction,
    u?.x,
    u?.y,
  );
}

/** Shared soldier index for territory tick (AI capture + prompt). */
export function buildSoldierHomeIndex(world: WorldState): Map<number, UnitState[]> {
  return soldiersByHome(world);
}
