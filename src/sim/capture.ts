import { CAPTURE_RANGE, NEUTRAL_OWNER } from './constants';
import { enemySoldiersOnTerritory, reseatGarrison } from './garrison';
import { isLandKind, nearestShore, pointInTerritory } from './map';
import { polyCentroid } from './math';
import type { Rng } from './rng';
import type { FactionId, WorldState } from './types';
import { wrapDist } from './wrap';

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
): boolean {
  const t = world.territories[tid];
  if (!t || !isLandKind(t.kind)) return false;
  const owner = world.ownership[tid]!;
  if (owner === faction) return false;
  if (enemySoldiersOnTerritory(world, tid, faction).length > 0) return false;
  return factionNearTerritory(world, tid, faction);
}

/** First territory the faction can capture right now, preferring the controlled unit's island. */
export function findCaptureTarget(
  world: WorldState,
  faction: FactionId,
  preferX?: number,
  preferY?: number,
): number {
  let best = -1;
  let bestD = Infinity;
  for (const t of world.territories) {
    if (!canCaptureTerritory(world, t.id, faction)) continue;
    if (preferX === undefined || preferY === undefined) return t.id;
    const c = polyCentroid(t.poly);
    const d = wrapDist(preferX, preferY, c.x, c.y);
    if (d < bestD) {
      bestD = d;
      best = t.id;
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
  const cap = world.captures.find((c) => c.territoryId === tid);
  if (cap) {
    cap.progress = 0;
    cap.byFaction = taker;
  }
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
  return true;
}

/** Refresh the on-screen capture prompt for the local player. */
export function updateCapturePrompt(world: WorldState): void {
  const u = world.units.find((x) => x.id === world.controlId && x.alive);
  const tid = findCaptureTarget(world, world.playerFaction, u?.x, u?.y);
  world.capturePromptId = tid;
}
