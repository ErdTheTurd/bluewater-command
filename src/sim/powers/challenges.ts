/**
 * Match challenges: three small goals rolled each match. Pay shop coins on complete.
 */
import type { SimEvent, WorldState } from '../types';
import { grantCoins } from './coins';

export const CHALLENGES_KEY = 'bwc_challenges_v1';

export type ChallengeKind =
  | 'gunKills'
  | 'missileKills'
  | 'supply'
  | 'streak'
  | 'bossDamage'
  | 'bossKill'
  | 'survive'
  | 'capture';

export interface ChallengeDef {
  id: string;
  kind: ChallengeKind;
  text: string;
  target: number;
  coins: number;
  seconds?: boolean;
}

export const CHALLENGE_POOL: ChallengeDef[] = [
  { id: 'gun3', kind: 'gunKills', text: 'Destroy 3 units with guns', target: 3, coins: 250 },
  { id: 'mis3', kind: 'missileKills', text: 'Destroy 3 units with missiles', target: 3, coins: 250 },
  { id: 'sup8', kind: 'supply', text: 'Pick up 8 supply drops', target: 8, coins: 150 },
  { id: 'streak3', kind: 'streak', text: 'Get a 3-kill streak', target: 3, coins: 250 },
  { id: 'bossHurt', kind: 'bossDamage', text: 'Deal 200 damage to the boss group', target: 200, coins: 300 },
  { id: 'bossKill', kind: 'bossKill', text: 'Take out the boss group', target: 1, coins: 400 },
  { id: 'survive120', kind: 'survive', text: 'Stay in the fight for 2 minutes', target: 120, coins: 150, seconds: true },
  { id: 'cap2', kind: 'capture', text: 'Capture 2 islands', target: 2, coins: 200 },
];

const BY_ID = new Map(CHALLENGE_POOL.map((c) => [c.id, c]));

export function challengeById(id: string): ChallengeDef | undefined {
  return BY_ID.get(id);
}

function isBoss(d: ChallengeDef): boolean {
  return d.kind === 'bossDamage' || d.kind === 'bossKill';
}

/** Three distinct goals, at most one about the boss. */
export function rollChallengeIds(rand: () => number = Math.random): string[] {
  const pool = [...CHALLENGE_POOL];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  const out: ChallengeDef[] = [];
  for (const d of pool) {
    if (out.length >= 3) break;
    if (isBoss(d) && out.some(isBoss)) continue;
    out.push(d);
  }
  return out.map((d) => d.id);
}

function validIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const ids = raw.filter((x): x is string => typeof x === 'string' && BY_ID.has(x));
  if (ids.length !== 3 || new Set(ids).size !== 3) return null;
  return ids;
}

export function loadNextChallengeIds(): string[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CHALLENGES_KEY);
      if (raw) {
        const ids = validIds((JSON.parse(raw) as { ids?: unknown }).ids);
        if (ids) return ids;
      }
    }
  } catch {
    /* fall through */
  }
  return rollNextChallengeIds();
}

export function rollNextChallengeIds(): string[] {
  const ids = rollChallengeIds();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CHALLENGES_KEY, JSON.stringify({ ids }));
    }
  } catch {
    /* private mode */
  }
  return ids;
}

export interface ChallengeProgress {
  id: string;
  progress: number;
  done: boolean;
  paid: boolean;
}

export function makeChallengeProgress(ids: string[]): ChallengeProgress[] {
  return ids.map((id) => ({ id, progress: 0, done: false, paid: false }));
}

export interface ChallengeTrack {
  gunKills: number;
  missileKills: number;
  supply: number;
  streak: number;
  bestStreak: number;
  bossDamage: number;
  bossKill: number;
  captures: number;
}

export function emptyTrack(): ChallengeTrack {
  return {
    gunKills: 0,
    missileKills: 0,
    supply: 0,
    streak: 0,
    bestStreak: 0,
    bossDamage: 0,
    bossKill: 0,
    captures: 0,
  };
}

/** Update track from sim events. Returns newly completed challenge ids (not yet paid). */
export function tickChallenges(
  world: WorldState,
  track: ChallengeTrack,
  list: ChallengeProgress[],
  events: SimEvent[],
): string[] {
  for (const ev of events) {
    if (ev.type === 'kill' && ev.faction === world.playerFaction) {
      track.streak += 1;
      if (track.streak > track.bestStreak) track.bestStreak = track.streak;
      const weapon = ev.value ?? 0;
      if (weapon === 2) track.missileKills += 1;
      else track.gunKills += 1;
      if (ev.otherId && world.boss && world.boss.unitIds.includes(ev.unitId ?? -1)) {
        /* kill event unitId is victim */
      }
      if (ev.unitId && world.boss?.unitIds.includes(ev.unitId)) {
        const left = world.boss.unitIds.filter((id) => world.units.some((u) => u.id === id && u.alive));
        if (left.length === 0) track.bossKill = 1;
      }
    }
    if (ev.type === 'hit' && ev.faction === world.playerFaction && world.boss?.unitIds.includes(ev.unitId ?? -1)) {
      track.bossDamage += ev.value ?? 0;
    }
    if (ev.type === 'capture' && ev.faction === world.playerFaction) track.captures += 1;
    if (ev.type === 'supply' && ev.faction === world.playerFaction) track.supply += 1;
  }

  const completed: string[] = [];
  for (const c of list) {
    if (c.done) continue;
    const def = challengeById(c.id);
    if (!def) continue;
    let p = 0;
    switch (def.kind) {
      case 'gunKills':
        p = track.gunKills;
        break;
      case 'missileKills':
        p = track.missileKills;
        break;
      case 'supply':
        p = track.supply;
        break;
      case 'streak':
        p = track.bestStreak;
        break;
      case 'bossDamage':
        p = track.bossDamage;
        break;
      case 'bossKill':
        p = track.bossKill;
        break;
      case 'survive':
        p = world.time;
        break;
      case 'capture':
        p = track.captures;
        break;
    }
    c.progress = Math.min(def.target, p);
    if (c.progress >= def.target) {
      c.done = true;
      completed.push(c.id);
    }
  }
  return completed;
}

export function payChallenge(id: string): number {
  const def = challengeById(id);
  if (!def) return 0;
  grantCoins(def.coins);
  return def.coins;
}
