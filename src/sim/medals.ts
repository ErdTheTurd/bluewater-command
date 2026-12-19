/**
 * Match statistics tracking and end-of-match medal awards.
 */
import type { FactionId, FactionMatchStats, WorldState } from './types';

export type MedalIcon =
  | 'island'
  | 'treaty'
  | 'fleet'
  | 'supply'
  | 'builder'
  | 'pirate'
  | 'secret'
  | 'gold';

export interface MatchMedal {
  id: string;
  name: string;
  detail: string;
  icon: MedalIcon;
  tier: 'gold' | 'silver' | 'bronze';
  faction: FactionId;
  factionName: string;
  factionColor: string;
  value: number;
  valueLabel: string;
  isPlayer: boolean;
}

export function createMatchStats(factionCount: number): FactionMatchStats[] {
  const list: FactionMatchStats[] = [];
  for (let i = 0; i < factionCount; i++) {
    list.push({
      faction: i as FactionId,
      islandsClaimed: 0,
      unitsDestroyed: 0,
      unitsLost: 0,
      supplyDropsCollected: 0,
      upgradesBuilt: 0,
      piratesSunk: 0,
      longestTreatySec: 0,
      treatyDealsMade: 0,
      hiddenGoalsDone: 0,
      richIslandsClaimed: 0,
      damageDealt: 0,
    });
  }
  return list;
}

export function ensureMatchStats(world: WorldState): FactionMatchStats[] {
  if (!world.matchStats || world.matchStats.length < world.factions.length) {
    const existing = world.matchStats ?? [];
    world.matchStats = createMatchStats(world.factions.length);
    for (let i = 0; i < existing.length && i < world.matchStats.length; i++) {
      world.matchStats[i] = { ...world.matchStats[i]!, ...existing[i]! };
    }
  }
  return world.matchStats;
}

export function statFor(world: WorldState, faction: FactionId): FactionMatchStats | null {
  const stats = ensureMatchStats(world);
  return stats[faction] ?? null;
}

function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}

export function computeMatchMedals(world: WorldState): MatchMedal[] {
  const stats = ensureMatchStats(world);
  const medals: MatchMedal[] = [];

  const awardBest = (
    id: string,
    name: string,
    detail: string,
    icon: MedalIcon,
    tier: 'gold' | 'silver' | 'bronze',
    pick: (s: FactionMatchStats) => number,
    fmt: (v: number) => string,
    minVal = 1,
  ) => {
    let best: FactionMatchStats | null = null;
    let bestVal = minVal - 0.0001;
    for (const s of stats) {
      const v = pick(s);
      if (v > bestVal) {
        bestVal = v;
        best = s;
      } else if (best && v === bestVal && s.faction === world.playerFaction) {
        // Tie-breaker favors the player so ties feel rewarding.
        best = s;
      }
    }
    if (!best || bestVal < minVal) return;
    const f = world.factions[best.faction];
    medals.push({
      id,
      name,
      detail,
      icon,
      tier,
      faction: best.faction,
      factionName: f?.name ?? `Navy ${best.faction + 1}`,
      factionColor: f?.color ?? '#3b82f6',
      value: bestVal,
      valueLabel: fmt(bestVal),
      isPlayer: best.faction === world.playerFaction,
    });
  };

  awardBest(
    'conqueror',
    'Island Conqueror',
    'Most islands claimed during the match',
    'island',
    'gold',
    (s) => s.islandsClaimed,
    (v) => (v === 1 ? '1 island' : `${v} islands`),
  );
  awardBest(
    'peacemaker',
    'Peacemaker',
    'Longest active treaty held with an ally',
    'treaty',
    'silver',
    (s) => Math.round(s.longestTreatySec),
    (v) => fmtDuration(v),
    10,
  );
  awardBest(
    'destroyer',
    'Fleet Destroyer',
    'Most enemy units destroyed',
    'fleet',
    'gold',
    (s) => s.unitsDestroyed,
    (v) => (v === 1 ? '1 unit' : `${v} units`),
  );
  awardBest(
    'supply',
    'Supply Runner',
    'Most supply drops collected',
    'supply',
    'bronze',
    (s) => s.supplyDropsCollected,
    (v) => (v === 1 ? '1 drop' : `${v} drops`),
  );
  awardBest(
    'builder',
    'Master Builder',
    'Most island upgrades constructed',
    'builder',
    'silver',
    (s) => s.upgradesBuilt,
    (v) => (v === 1 ? '1 upgrade' : `${v} upgrades`),
  );
  awardBest(
    'corsair',
    'Corsair Hunter',
    'Most pirate raiders sunk',
    'pirate',
    'bronze',
    (s) => s.piratesSunk,
    (v) => (v === 1 ? '1 raider' : `${v} raiders`),
  );
  awardBest(
    'shadow',
    'Secret Operative',
    'Most hidden side goals completed',
    'secret',
    'gold',
    (s) => s.hiddenGoalsDone,
    (v) => (v === 1 ? '1 goal' : `${v} goals`),
  );
  awardBest(
    'goldrush',
    'Treasure Fleet',
    'Claimed a rich neutral island',
    'gold',
    'gold',
    (s) => s.richIslandsClaimed,
    (v) => (v === 1 ? '1 rich island' : `${v} rich islands`),
  );

  return medals;
}
