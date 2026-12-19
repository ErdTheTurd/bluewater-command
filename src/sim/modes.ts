/**
 * Game modes. Each mode changes what wins a match and nudges the AI toward that goal.
 * The standard mode keeps the original rule: hold 37 of the 61 zones.
 */
import { MAP_H, MAP_W, NEUTRAL_OWNER } from './constants';
import { isLandKind } from './map';
import { wrapDist } from './wrap';
import type { FactionId, GameModeId, TerritoryDef, WorldState } from './types';
import type { Rng } from './rng';
import { applyTreatyCommand, hasTreaty } from './treaties';
import { createUnit, findSpawn } from './units';
import type { UnitKind } from './types';

export interface GameModeDef {
  id: GameModeId;
  name: string;
  /** Relaxed sentence shown in the menu. */
  goal: string;
}

export const GAME_MODES: readonly GameModeDef[] = [
  {
    id: 'standard',
    name: 'Standard',
    goal: 'Hold 37 of the 61 zones before anyone else does.',
  },
  {
    id: 'roman',
    name: 'Roman Conquest',
    goal: 'You have to hold every zone on the map, and the first navy to take all of them wins.',
  },
  {
    id: 'lastfleet',
    name: 'Last Fleet Standing',
    goal: 'Defeat every other navy by taking their land and sinking their units. The last navy left wins.',
  },
  {
    id: 'keyislands',
    name: 'Key Islands',
    goal: 'Five key islands are marked on the map. Hold all five at the same time to win.',
  },
  {
    id: 'scorerace',
    name: 'Score Race',
    goal: 'The match lasts 15 minutes. Every zone you hold earns points each second, and the navy with the most points at the end wins.',
  },
  {
    id: 'kinghill',
    name: 'King of the Hill',
    goal: 'Hold the hill island in the middle of the map for 3 minutes in total to win. It does not have to be all at once.',
  },
  {
    id: 'allies',
    name: 'Allies Everywhere',
    goal: 'Make a treaty with every other navy on the map. Offer treaties with commands like /?treaty red, and you win once every other navy is your ally.',
  },
  {
    id: 'survival',
    name: 'Survival',
    goal: 'Enemy strike groups keep coming in bigger waves. Every player navy works together, and you win by lasting through 8 waves.',
  },
];

export const GAME_MODE_IDS: readonly GameModeId[] = GAME_MODES.map((m) => m.id);

export function isGameModeId(v: unknown): v is GameModeId {
  return typeof v === 'string' && (GAME_MODE_IDS as readonly string[]).includes(v);
}

export function gameModeOf(world: WorldState): GameModeId {
  const m = world.config.mode;
  return isGameModeId(m) ? m : 'standard';
}

export function gameModeDef(id: GameModeId): GameModeDef {
  return GAME_MODES.find((m) => m.id === id) ?? GAME_MODES[0]!;
}

export const SCORE_RACE_SECONDS = 15 * 60;
export const HILL_HOLD_SECONDS = 180;
export const KEY_ISLAND_COUNT = 5;
export const SURVIVAL_WAVES = 8;
export const SURVIVAL_FIRST_WAVE_AT = 45;
export const SURVIVAL_WAVE_GAP = 70;

function centreOf(t: TerritoryDef): { x: number; y: number } {
  return { x: (t.bbox.x0 + t.bbox.x1) / 2, y: (t.bbox.y0 + t.bbox.y1) / 2 };
}

/** Land zones that count for mode objectives. */
function landZones(world: WorldState): TerritoryDef[] {
  return world.territories.filter((t) => isLandKind(t.kind));
}

/** Pick the hill: the land zone nearest the middle of the map. */
export function pickHill(world: WorldState): number {
  let best = -1;
  let bestD = Infinity;
  for (const t of landZones(world)) {
    const c = centreOf(t);
    const d = wrapDist(c.x, c.y, MAP_W / 2, MAP_H / 2);
    if (d < bestD || (d === bestD && t.id < best)) {
      bestD = d;
      best = t.id;
    }
  }
  return best;
}

/** Pick key islands spread around the map, starting from the one nearest the middle. */
export function pickKeyIslands(world: WorldState): number[] {
  const lands = landZones(world);
  if (!lands.length) return [];
  const chosen: TerritoryDef[] = [];
  const hill = world.territories[pickHill(world)];
  if (hill) chosen.push(hill);
  while (chosen.length < KEY_ISLAND_COUNT && chosen.length < lands.length) {
    let best: TerritoryDef | null = null;
    let bestD = -1;
    for (const t of lands) {
      if (chosen.includes(t)) continue;
      const c = centreOf(t);
      let nearest = Infinity;
      for (const k of chosen) {
        const kc = centreOf(k);
        nearest = Math.min(nearest, wrapDist(c.x, c.y, kc.x, kc.y));
      }
      // Prefer ports and airbases a little, since they read as important places.
      const weight = t.kind === 'land' ? 1 : 1.12;
      const score = nearest * weight;
      if (score > bestD || (score === bestD && best && t.id < best.id)) {
        bestD = score;
        best = t;
      }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen.map((t) => t.id).sort((a, b) => a - b);
}

/** Set up mode state on a fresh world. Called from createWorld. */
export function initModeState(world: WorldState): void {
  const mode = gameModeOf(world);
  world.modeState = {
    keyIslands: mode === 'keyislands' ? pickKeyIslands(world) : [],
    hillId: mode === 'kinghill' ? pickHill(world) : -1,
    hillHold: world.factions.map(() => 0),
    scores: world.factions.map(() => 0),
    scoreClock: 0,
    wave: 0,
    waveTimer: SURVIVAL_FIRST_WAVE_AT,
    waveUnits: [],
  };
}

export function ensureModeState(world: WorldState): NonNullable<WorldState['modeState']> {
  if (!world.modeState) initModeState(world);
  const ms = world.modeState!;
  while (ms.hillHold.length < world.factions.length) ms.hillHold.push(0);
  while (ms.scores.length < world.factions.length) ms.scores.push(0);
  return ms;
}

function realUnits(world: WorldState, f: FactionId): boolean {
  return world.units.some(
    (u) =>
      u.alive &&
      u.faction === f &&
      !(u.kind === 'soldier' && world.ownership[u.homeTerritory] === NEUTRAL_OWNER),
  );
}

function ownedCount(world: WorldState, f: FactionId): number {
  let n = 0;
  for (const o of world.ownership) if (o === f) n++;
  return n;
}

function isHumanFaction(world: WorldState, f: FactionId): boolean {
  const fac = world.factions[f];
  if (!fac) return false;
  if (fac.isPlayer) return true;
  return (world.factionHumans?.[f]?.length ?? 0) > 0;
}

function say(world: WorldState, msg: string): void {
  world.message = msg;
  world.messageT = 4;
}

function finish(world: WorldState, winner: FactionId | null, winText: string, loseText: string): void {
  world.winner = winner;
  const localWin =
    winner !== null &&
    (winner === world.playerFaction ||
      (gameModeOf(world) === 'survival' && isHumanFaction(world, winner)));
  world.phase = localWin ? 'victory' : 'defeat';
  world.events.push({ type: localWin ? 'win' : 'lose', x: 0, y: 0, faction: winner ?? undefined });
  say(world, localWin ? winText : loseText);
}

function fname(world: WorldState, f: FactionId): string {
  return world.factions[f]?.name ?? 'Someone';
}

/** Mark factions that have lost all units and land, same rule as the standard mode. */
function markEliminated(world: WorldState): void {
  for (const f of world.factions) {
    if (!f.alive || f.isPlayer) continue;
    if (!realUnits(world, f.id) && ownedCount(world, f.id) === 0) {
      f.alive = false;
      say(world, f.name + ' is out of the fight.');
    }
  }
}

function playerDefeated(world: WorldState): boolean {
  const pf = world.playerFaction;
  const alive =
    world.factions[pf]?.alive && (realUnits(world, pf) || ownedCount(world, pf) > 0);
  if (!alive) {
    world.phase = 'defeat';
    world.winner = null;
    world.events.push({ type: 'lose', x: 0, y: 0, faction: pf });
    say(world, 'You lost your last unit.');
    return true;
  }
  return false;
}

/**
 * Mode specific progress and win checks for every mode except standard.
 * Returns true when the match ended.
 */
export function checkModeVictory(world: WorldState, rng: Rng, dt: number): boolean {
  const mode = gameModeOf(world);
  if (mode === 'standard') return false;
  const ms = ensureModeState(world);
  const pf = world.playerFaction;

  if (mode === 'scorerace') {
    ms.scoreClock += dt;
    while (ms.scoreClock >= 1) {
      ms.scoreClock -= 1;
      for (const f of world.factions) ms.scores[f.id] = (ms.scores[f.id] ?? 0) + ownedCount(world, f.id);
    }
  }
  if (mode === 'kinghill' && ms.hillId >= 0) {
    const holder = world.ownership[ms.hillId];
    if (holder !== undefined && holder >= 0) {
      ms.hillHold[holder] = (ms.hillHold[holder] ?? 0) + dt;
    }
  }
  if (mode === 'survival') {
    tickSurvivalWaves(world, rng, dt);
  }

  if (mode !== 'survival') markEliminated(world);

  if (mode === 'allies') {
    tickAlliesAi(world, rng, dt);
    const others = world.factions.filter((f) => f.id !== pf && f.alive);
    const friends = others.filter((f) => hasTreaty(world, pf, f.id));
    if (others.length === 0 || friends.length === others.length) {
      finish(world, pf, 'Every other navy on the map is your ally now.', '');
      return true;
    }
    // A rival that befriends everyone else wins too.
    for (const f of world.factions) {
      if (f.id === pf || !f.alive || isHumanFaction(world, f.id)) continue;
      const rest = world.factions.filter((o) => o.id !== f.id && o.alive);
      if (rest.length && rest.every((o) => hasTreaty(world, f.id, o.id))) {
        finish(world, f.id, '', f.name + ' made treaties with every other navy.');
        return true;
      }
    }
  }

  if (mode === 'roman') {
    const total = world.territories.length;
    for (const f of world.factions) {
      if (!f.alive) continue;
      if (ownedCount(world, f.id) >= total) {
        finish(
          world,
          f.id,
          'You hold every zone on the map, so the whole world is yours.',
          fname(world, f.id) + ' took every zone on the map.',
        );
        return true;
      }
    }
  } else if (mode === 'keyislands') {
    for (const f of world.factions) {
      if (!f.alive) continue;
      if (ms.keyIslands.length > 0 && ms.keyIslands.every((id) => world.ownership[id] === f.id)) {
        finish(
          world,
          f.id,
          'You hold all five key islands.',
          fname(world, f.id) + ' holds all five key islands.',
        );
        return true;
      }
    }
  } else if (mode === 'kinghill') {
    for (const f of world.factions) {
      if ((ms.hillHold[f.id] ?? 0) >= HILL_HOLD_SECONDS) {
        finish(
          world,
          f.id,
          'You held the hill for 3 minutes.',
          fname(world, f.id) + ' held the hill for 3 minutes.',
        );
        return true;
      }
    }
  } else if (mode === 'scorerace') {
    if (world.time >= SCORE_RACE_SECONDS) {
      let best: FactionId | null = null;
      let bestScore = -1;
      let tie = false;
      for (const f of world.factions) {
        const s = ms.scores[f.id] ?? 0;
        if (s > bestScore) {
          bestScore = s;
          best = f.id;
          tie = false;
        } else if (s === bestScore) tie = true;
      }
      if (tie) {
        // Tie on points: whoever holds more zones right now takes it.
        let bestOwned = -1;
        for (const f of world.factions) {
          if ((ms.scores[f.id] ?? 0) !== bestScore) continue;
          const o = ownedCount(world, f.id);
          if (o > bestOwned) {
            bestOwned = o;
            best = f.id;
          }
        }
      }
      finish(
        world,
        best,
        'Time is up, and you finished with the most points.',
        'Time is up, and ' + (best !== null ? fname(world, best) : 'another navy') + ' finished with the most points.',
      );
      return true;
    }
  }

  if (mode === 'survival') {
    const humans = world.factions.filter((f) => isHumanFaction(world, f.id));
    const humansAlive = humans.some((f) => realUnits(world, f.id) || ownedCount(world, f.id) > 0);
    if (!humansAlive) {
      world.phase = 'defeat';
      world.winner = null;
      world.events.push({ type: 'lose', x: 0, y: 0, faction: pf });
      say(world, 'The last wave wiped out every player navy on wave ' + Math.max(1, ms.wave) + '.');
      return true;
    }
    if (ms.wave >= SURVIVAL_WAVES && ms.waveUnits.every((id) => !world.units.find((u) => u.id === id)?.alive)) {
      finish(world, pf, 'You lasted through all 8 waves.', '');
      return true;
    }
    return false;
  }

  if (playerDefeated(world)) return true;

  // Last navy standing ends every non-standard mode.
  const living = world.factions.filter((f) => f.alive);
  if (living.length === 1) {
    const w = living[0]!;
    finish(
      world,
      w.id,
      mode === 'lastfleet' ? 'Every other navy is beaten, so you are the last fleet standing.' : 'Every other navy is out of the fight.',
      w.name + ' is the last navy left.',
    );
    return true;
  }
  return false;
}

function tickSurvivalWaves(world: WorldState, rng: Rng, dt: number): void {
  const ms = ensureModeState(world);
  if (ms.wave >= SURVIVAL_WAVES) return;
  ms.waveUnits = ms.waveUnits.filter((id) => world.units.find((u) => u.id === id)?.alive);
  ms.waveTimer -= dt;
  const cleared = ms.wave > 0 && ms.waveUnits.length === 0 && ms.waveTimer < SURVIVAL_WAVE_GAP - 12;
  if (ms.waveTimer > 0 && !cleared) return;
  ms.wave += 1;
  ms.waveTimer = SURVIVAL_WAVE_GAP;
  spawnWave(world, rng, ms.wave);
}

function spawnWave(world: WorldState, rng: Rng, wave: number): void {
  const ids = spawnWaveUnits(world, rng, wave);
  const ms = ensureModeState(world);
  ms.waveUnits.push(...ids);
  say(world, 'Wave ' + wave + ' of ' + SURVIVAL_WAVES + ' is coming in from the edge of the map.');
}




const alliesOfferClock = new WeakMap<WorldState, number>();

/**
 * In Allies Everywhere, AI navies sometimes offer treaties to each other or to the player,
 * and they are a bit more open to offers. They still refuse when it suits them.
 */
function tickAlliesAi(world: WorldState, rng: Rng, dt: number): void {
  const next = (alliesOfferClock.get(world) ?? 25) - dt;
  if (next > 0) {
    alliesOfferClock.set(world, next);
    return;
  }
  alliesOfferClock.set(world, rng.range(18, 30));
  const ais = world.factions.filter((f) => f.alive && !isHumanFaction(world, f.id));
  if (!ais.length) return;
  const from = ais[rng.int(0, ais.length - 1)]!;
  const targets = world.factions.filter(
    (f) =>
      f.alive &&
      f.id !== from.id &&
      !hasTreaty(world, from.id, f.id) &&
      !(world.treaties?.offers ?? []).some((o) => (o[0] === from.id && o[1] === f.id) || (o[0] === f.id && o[1] === from.id)),
  );
  if (!targets.length) return;
  // Lean toward the player so a player who wants friends gets offers to answer.
  const player = targets.find((f) => f.id === world.playerFaction);
  const to = player && rng.chance(0.5) ? player : targets[rng.int(0, targets.length - 1)]!;
  applyTreatyCommand(world, from.id, 'offer', to.id);
}

function spawnWaveUnits(world: WorldState, rng: Rng, wave: number): number[] {
  const ids: number[] = [];
  const hosts = world.factions.filter((f) => !isHumanFaction(world, f.id));
  if (!hosts.length) return ids;
  const count = 2 + wave * 2;
  const kinds: UnitKind[] = ['frigate', 'destroyer', 'cruiser', 'fighter'];
  if (wave >= 4) kinds.push('carrier');
  for (let i = 0; i < count; i++) {
    const host = hosts[i % hosts.length]!;
    host.alive = true;
    const edge = rng.int(0, 3);
    const along = rng.range(0.1, 0.9);
    const x = edge === 0 ? along * MAP_W : edge === 1 ? MAP_W - 200 : edge === 2 ? along * MAP_W : 200;
    const y = edge === 0 ? 200 : edge === 1 ? along * MAP_H : edge === 2 ? MAP_H - 200 : along * MAP_H;
    const kind = kinds[rng.int(0, kinds.length - 1)]!;
    const at = findSpawn(world, rng, kind, x, y, 260);
    const u = createUnit(world, rng, host.id, kind, at.x, at.y, rng.range(0, Math.PI * 2));
    world.units.push(u);
    ids.push(u.id);
  }
  return ids;
}

/** Short HUD line describing progress toward the mode goal. */
export function modeHud(
  world: WorldState,
  me: FactionId,
): { label: string; value: string; frac: number } | null {
  const mode = gameModeOf(world);
  if (mode === 'standard') return null;
  const ms = ensureModeState(world);
  const total = world.territories.length;
  const owned = ownedCount(world, me);
  const fmt = (s: number) => {
    const v = Math.max(0, Math.ceil(s));
    return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0');
  };
  switch (mode) {
    case 'roman':
      return { label: 'Roman Conquest, hold all ' + total, value: owned + ' / ' + total, frac: owned / total };
    case 'lastfleet': {
      const left = world.factions.filter((f) => f.alive && f.id !== me).length;
      return {
        label: 'Last Fleet Standing, ' + left + (left === 1 ? ' navy' : ' navies') + ' left to beat',
        value: owned + ' held',
        frac: 1 - left / Math.max(1, world.factions.length - 1),
      };
    }
    case 'keyislands': {
      const k = ms.keyIslands.filter((id) => world.ownership[id] === me).length;
      return { label: 'Key Islands, hold all 5', value: k + ' / ' + ms.keyIslands.length, frac: k / Math.max(1, ms.keyIslands.length) };
    }
    case 'scorerace': {
      let lead = 0;
      for (const f of world.factions) lead = Math.max(lead, ms.scores[f.id] ?? 0);
      const mine = ms.scores[me] ?? 0;
      return {
        label: 'Score Race, ' + fmt(SCORE_RACE_SECONDS - world.time) + ' left',
        value: mine + ' pts',
        frac: lead > 0 ? mine / lead : 0,
      };
    }
    case 'kinghill': {
      const held = ms.hillHold[me] ?? 0;
      const hill = world.territories[ms.hillId];
      return {
        label: 'King of the Hill' + (hill ? ', ' + hill.name : ''),
        value: fmt(held) + ' / ' + fmt(HILL_HOLD_SECONDS),
        frac: held / HILL_HOLD_SECONDS,
      };
    }
    case 'allies': {
      const others = world.factions.filter((f) => f.id !== me && f.alive);
      const friends = others.filter((f) => hasTreaty(world, me, f.id)).length;
      return {
        label: 'Allies Everywhere, befriend every other navy',
        value: friends + ' / ' + others.length,
        frac: others.length ? friends / others.length : 1,
      };
    }
    case 'survival':
      return {
        label: 'Survival, wave ' + ms.wave + ' of ' + SURVIVAL_WAVES,
        value: ms.waveUnits.length + ' in wave',
        frac: ms.wave / SURVIVAL_WAVES,
      };
  }
  return null;
}

/** Zones this mode cares about, used for map markers and AI focus. */
export function modeObjectiveZones(world: WorldState): number[] {
  const mode = gameModeOf(world);
  const ms = world.modeState;
  if (!ms) return [];
  if (mode === 'keyislands') return ms.keyIslands;
  if (mode === 'kinghill' && ms.hillId >= 0) return [ms.hillId];
  return [];
}
