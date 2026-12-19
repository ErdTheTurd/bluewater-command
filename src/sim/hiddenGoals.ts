/**
 * Per-navy secret hidden side goals.
 * Each navy gets 3 high-stakes private goals that other navies cannot see.
 * Completing them pays large coin payouts plus major mid-match strategic rewards.
 */
import { isLandKind } from './map';
import type { Rng } from './rng';
import type {
  FactionId,
  HiddenGoal,
  HiddenRewardKind,
  WorldState,
} from './types';
import { createUnit, findSpawn } from './units';
import { grantCoins } from './powers/coins';
import { statFor } from './medals';

export const HIDDEN_GOALS_PER_FACTION = 3;
export const GRAND_BONUS_COINS = 500;
export const GRAND_BONUS_SUPPLY = 300;

interface GoalTemplate {
  kind: HiddenGoal['kind'];
  make: (world: WorldState, faction: FactionId, rng: Rng, idx: number) => HiddenGoal | null;
}

function makeGoal(
  id: string,
  kind: HiddenGoal['kind'],
  title: string,
  detail: string,
  target: number,
  coins: number,
  rewardKind: HiddenRewardKind,
  rewardAmount: number,
  rewardLabel: string,
  territoryId?: number,
): HiddenGoal {
  return {
    id,
    kind,
    title,
    detail,
    target,
    progress: 0,
    territoryId,
    coins,
    rewardKind,
    rewardAmount,
    rewardLabel,
    done: false,
    paid: false,
  };
}

const TEMPLATES: GoalTemplate[] = [
  {
    kind: 'claimTarget',
    make: (world, faction, rng, idx) => {
      const candidates = world.territories.filter(
        (t) => isLandKind(t.kind) && world.ownership[t.id] !== faction,
      );
      if (candidates.length === 0) return null;
      const target = candidates[rng.int(0, candidates.length - 1)]!;
      return makeGoal(
        `hg-${faction}-claim-${idx}`,
        'claimTarget',
        `Seize ${target.name}`,
        `Capture and hold ${target.name} for your navy.`,
        1,
        480,
        'supply',
        240,
        '+240 supply',
        target.id,
      );
    },
  },
  {
    kind: 'collectDrops',
    make: (_world, faction, _rng, idx) =>
      makeGoal(
        `hg-${faction}-drops-${idx}`,
        'collectDrops',
        'Supply Scavenger',
        'Collect 3 island supply drops before anyone else grabs them.',
        3,
        360,
        'fighter',
        1,
        '+1 fighter jet',
      ),
  },
  {
    kind: 'buildUpgrades',
    make: (world, faction, _rng, idx) => {
      const landCount = world.territories.filter((t) => isLandKind(t.kind)).length;
      const target = landCount <= 1 ? 1 : 2;
      return makeGoal(
        `hg-${faction}-upg-${idx}`,
        'buildUpgrades',
        'Fortify the Fleet',
        target === 1
          ? 'Build an upgrade on an island you own.'
          : 'Build 2 upgrades on islands you own.',
        target,
        420,
        'supply',
        260,
        '+260 supply',
      );
    },
  },
  {
    kind: 'huntPirates',
    make: (_world, faction, _rng, idx) =>
      makeGoal(
        `hg-${faction}-pirates-${idx}`,
        'huntPirates',
        'Clear the Raiders',
        'Sink 2 pirate raiders out on the shipping lanes.',
        2,
        440,
        'cruiser',
        1,
        '+1 cruiser',
      ),
  },
  {
    kind: 'claimRich',
    make: (_world, faction, _rng, idx) =>
      makeGoal(
        `hg-${faction}-rich-${idx}`,
        'claimRich',
        'Gold Rush',
        'Be the navy that claims a rich neutral island.',
        1,
        650,
        'icbm',
        1,
        '+1 ICBM strike & 120 supply',
      ),
  },
  {
    kind: 'navalAce',
    make: (_world, faction, _rng, idx) =>
      makeGoal(
        `hg-${faction}-ace-${idx}`,
        'navalAce',
        'Sea Dominance',
        'Destroy 6 enemy ships, jets, or tanks.',
        6,
        520,
        'supply',
        280,
        '+280 supply',
      ),
  },
  {
    kind: 'holdTreaty',
    make: (world, faction, _rng, idx) => {
      if (world.factions.length < 2) return null;
      return makeGoal(
        `hg-${faction}-treaty-${idx}`,
        'holdTreaty',
        'Trusted Ally',
        'Hold an active treaty with another navy for 60 seconds.',
        60,
        450,
        'supply',
        250,
        '+250 supply',
      );
    },
  },
  {
    kind: 'sinkCapital',
    make: (_world, faction, _rng, idx) =>
      makeGoal(
        `hg-${faction}-cap-${idx}`,
        'sinkCapital',
        'Capital Hunter',
        'Sink an enemy carrier or cruiser.',
        1,
        550,
        'repair',
        1,
        'Fleet repair + 200 supply',
      ),
  },
  {
    kind: 'sharePact',
    make: (world, faction, _rng, idx) => {
      if (world.factions.length < 2) return null;
      return makeGoal(
        `hg-${faction}-share-${idx}`,
        'sharePact',
        'Trade Partner',
        'Complete an island trade or supply-sharing deal with another navy.',
        1,
        380,
        'supply',
        220,
        '+220 supply',
      );
    },
  },
];

/** Generate 3 private hidden goals for each faction at match start. */
export function initHiddenGoals(world: WorldState, rng: Rng): void {
  const goals: Partial<Record<FactionId, HiddenGoal[]>> = {};
  for (const f of world.factions) {
    const pool = TEMPLATES.slice();
    // Shuffle templates per faction so every navy has a distinct secret dossier.
    for (let i = pool.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    const picked: HiddenGoal[] = [];
    for (const tpl of pool) {
      if (picked.length >= HIDDEN_GOALS_PER_FACTION) break;
      const g = tpl.make(world, f.id, rng, picked.length);
      if (g) picked.push(g);
    }
    goals[f.id] = picked;
  }
  world.hiddenGoals = goals;
  world.hiddenGrandBonusPaid = {};
}

export function getFactionHiddenGoals(world: WorldState, faction: FactionId): HiddenGoal[] {
  return world.hiddenGoals?.[faction] ?? [];
}

/**
 * Filter hidden goals for a specific player faction (used in multiplayer so no
 * navy ever sees another navy's secret side goals).
 */
export function hiddenGoalsForPeer(
  world: WorldState,
  faction: FactionId,
): Partial<Record<FactionId, HiddenGoal[]>> {
  const mine = world.hiddenGoals?.[faction];
  if (!mine) return {};
  return { [faction]: mine.map((g) => ({ ...g })) };
}

function grantStrategicReward(world: WorldState, faction: FactionId, goal: HiddenGoal, rng: Rng): void {
  const fac = world.factions[faction];
  if (!fac || !fac.alive) return;

  if (goal.rewardKind === 'supply') {
    fac.treasury += goal.rewardAmount;
  } else if (goal.rewardKind === 'icbm') {
    fac.icbmStock = (fac.icbmStock ?? 0) + goal.rewardAmount;
    fac.treasury += 120;
  } else if (goal.rewardKind === 'repair') {
    for (const u of world.units) {
      if (u.alive && u.faction === faction) {
        u.hp = u.maxHp;
        u.ammo = u.maxAmmo;
      }
    }
    fac.treasury += 200;
  } else if (goal.rewardKind === 'fighter' || goal.rewardKind === 'cruiser') {
    const kind = goal.rewardKind;
    const owned = world.territories.find(
      (t) => world.ownership[t.id] === faction && isLandKind(t.kind),
    );
    const anchor = owned ?? world.territories.find((t) => world.ownership[t.id] === faction) ?? world.territories[0];
    if (anchor) {
      const basePt = kind === 'cruiser' ? anchor.dock : anchor.depot;
      const spot = findSpawn(world, rng, kind, basePt.x, basePt.y, 120);
      const u = createUnit(world, rng, faction, kind, spot.x, spot.y, anchor.dockAngle);
      world.units.push(u);
      world.events.push({
        type: 'spawn',
        x: u.x,
        y: u.y,
        unitId: u.id,
        faction,
      });
    } else {
      fac.treasury += 220;
    }
  }

  // In Score Race mode, hidden goals also give a meaningful score bump.
  if (world.config.mode === 'scorerace' && world.modeState) {
    world.modeState.scores[faction] = (world.modeState.scores[faction] ?? 0) + 120;
  }
}

export function tickHiddenGoals(world: WorldState, rng: Rng): void {
  if (!world.hiddenGoals) return;

  // Check capital ship kills from this tick's kill events.
  const capitalKillers = new Set<FactionId>();
  for (const ev of world.events) {
    if (ev.type === 'kill' && ev.faction !== undefined && ev.unitId !== undefined) {
      // Victim was marked alive = false in damageUnit; check if it was a carrier or cruiser.
      // Note: tickProjectiles filters dead units at end of tickProjectiles, so also check stat updates
      // via damageUnit or inspect any remaining dead units.
      const victim = world.units.find((u) => u.id === ev.unitId);
      if (victim && (victim.kind === 'carrier' || victim.kind === 'cruiser')) {
        capitalKillers.add(ev.faction);
      }
    }
  }

  for (const f of world.factions) {
    if (!f.alive) continue;
    const list = world.hiddenGoals[f.id];
    if (!list || list.length === 0) continue;
    const st = statFor(world, f.id);

    for (const g of list) {
      if (g.done) continue;
      let p = g.progress;
      switch (g.kind) {
        case 'claimTarget':
          if (g.territoryId !== undefined && world.ownership[g.territoryId] === f.id) {
            p = 1;
          }
          break;
        case 'collectDrops':
          p = st?.supplyDropsCollected ?? 0;
          break;
        case 'buildUpgrades':
          p = st?.upgradesBuilt ?? 0;
          break;
        case 'huntPirates':
          p = st?.piratesSunk ?? 0;
          break;
        case 'claimRich':
          p = st?.richIslandsClaimed ?? 0;
          break;
        case 'navalAce':
          p = st?.unitsDestroyed ?? 0;
          break;
        case 'holdTreaty':
          p = Math.floor(st?.longestTreatySec ?? 0);
          break;
        case 'sinkCapital':
          if (capitalKillers.has(f.id)) p = 1;
          break;
        case 'sharePact':
          p = st?.treatyDealsMade ?? 0;
          break;
      }

      g.progress = Math.min(g.target, p);
      if (g.progress >= g.target && !g.done) {
        g.done = true;
        g.paid = true;
        if (st) st.hiddenGoalsDone += 1;
        grantStrategicReward(world, f.id, g, rng);
        if (f.id === world.playerFaction) {
          grantCoins(g.coins);
          world.message = `Secret goal complete: ${g.title}. Earned ${g.coins} coins and ${g.rewardLabel}.`;
          world.messageT = 4.2;
        }
        world.events.push({
          type: 'hiddenGoal',
          x: 0,
          y: 0,
          faction: f.id,
          value: g.coins,
        });
      }
    }

    // Grand bonus for completing all 3 hidden goals!
    if (
      list.length >= HIDDEN_GOALS_PER_FACTION &&
      list.every((g) => g.done) &&
      !world.hiddenGrandBonusPaid?.[f.id]
    ) {
      if (!world.hiddenGrandBonusPaid) world.hiddenGrandBonusPaid = {};
      world.hiddenGrandBonusPaid[f.id] = true;
      f.treasury += GRAND_BONUS_SUPPLY;
      if (f.id === world.playerFaction) {
        grantCoins(GRAND_BONUS_COINS);
        world.message = `All secret goals complete! Bonus ${GRAND_BONUS_COINS} coins and ${GRAND_BONUS_SUPPLY} supply.`;
        world.messageT = 5;
      }
    }
  }
}

/** Notify hidden goal tracker when a capital ship (carrier/cruiser) is destroyed. */
export function noteCapitalKill(world: WorldState, killerFaction: FactionId): void {
  const list = world.hiddenGoals?.[killerFaction];
  if (!list) return;
  for (const g of list) {
    if (!g.done && g.kind === 'sinkCapital') {
      g.progress = g.target;
    }
  }
}
