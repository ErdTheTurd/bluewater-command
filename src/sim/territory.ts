import {
  DIFFICULTIES,
  DT,
  INCOME_INTERVAL,
  NEUTRAL_OWNER,
  UNIT_STATS,
} from './constants';
import {
  applyCapture,
  buildSoldierHomeIndex,
  findCaptureTarget,
  updateCapturePrompt,
} from './capture';
import { tickGarrisonGrowth } from './garrison';
import { maybeAiLandworks } from './landworks';
import { dist, polyCentroid } from './math';
import { isLandKind, pointInTerritory } from './map';
import type { FactionId, OwnerId, UnitKind, WorldState } from './types';
import { createUnit, findSpawn } from './units';
import { Rng } from './rng';
import { checkModeVictory } from './modes';
import { hasTreaty } from './treaties';
import { RICH_ISLAND_INCOME_MULT } from './mapEvents';

export function tickTerritory(world: WorldState, rng: Rng): void {
  // Land conquest is now garrison-clear + explicit capture (player key / AI).
  // Soft sea-zone control by ship presence — run at ~7.5 Hz, scaled progress.
  if (world.tick % 8 === 0) {
    const seaStep = DT * 8;
    for (const t of world.territories) {
      if (t.kind !== 'sea') continue;
      const counts = new Map<FactionId, number>();
      for (const u of world.units) {
        if (!u.alive || u.branch !== 'sea') continue;
        if (!pointInTerritory(t, u.x, u.y)) continue;
        counts.set(u.faction, (counts.get(u.faction) ?? 0) + 1);
      }
      let best: FactionId | null = null;
      let bestN = 0;
      for (const [f, n] of counts) {
        if (n > bestN) {
          bestN = n;
          best = f;
        }
      }
      const cur = world.ownership[t.id]!;
      if (
        best !== null &&
        bestN >= 1 &&
        best !== cur &&
        !(cur >= 0 && world.treaties?.active.length && hasTreaty(world, cur, best))
      ) {
        let cap = world.captures.find((c) => c.territoryId === t.id);
        if (!cap) {
          cap = { territoryId: t.id, byFaction: best, progress: 0 };
          world.captures.push(cap);
        }
        if (cap.byFaction !== best) {
          cap.byFaction = best;
          cap.progress = 0;
        }
        cap.progress += seaStep * 0.35 * bestN;
        if (cap.progress >= 1) {
          world.ownership[t.id] = best;
          cap.progress = 0;
          world.events.push({
            type: 'capture',
            x: t.depot.x,
            y: t.depot.y,
            faction: best,
            territoryId: t.id,
          });
        }
      }
    }
  }

  // One soldier index for AI capture checks this tick.
  const byHome = buildSoldierHomeIndex(world);
  // Stagger AI capture evaluation across ticks so five factions are not all
  // walking every land territory every frame.
  for (const f of world.factions) {
    if (!f.alive || f.isPlayer) continue;
    if ((world.tick + f.id) % 4 === 0) {
      const tid = findCaptureTarget(world, f.id, undefined, undefined, byHome);
      if (tid >= 0) applyCapture(world, rng, tid, f.id);
    }
    maybeAiLandworks(world, rng, f.id);
  }

  tickGarrisonGrowth(world, rng);
  updateCapturePrompt(world);

  // Income
  world.incomeTimer -= DT;
  if (world.incomeTimer <= 0) {
    world.incomeTimer += INCOME_INTERVAL;
    payIncome(world, rng);
  }
}

function payIncome(world: WorldState, rng: Rng): void {
  const diff = DIFFICULTIES[world.config.difficulty];
  const baseGained: number[] = new Array(world.factions.length).fill(0);
  for (const f of world.factions) {
    if (!f.alive) continue;
    let income = 0;
    for (let i = 0; i < world.ownership.length; i++) {
      if (world.ownership[i] === f.id) {
        const base = world.territories[i]!.income;
        const richMult =
          world.richIsland && world.richIsland.territoryId === i ? RICH_ISLAND_INCOME_MULT : 1;
        income += base * richMult;
      }
    }
    const mult = f.isPlayer ? diff.playerIncomeMult : diff.aiIncomeMult;
    const gained = Math.round(income * mult);
    baseGained[f.id] = gained;
    f.treasury += gained;
    world.events.push({
      type: 'income',
      x: 0,
      y: 0,
      faction: f.id,
      value: gained,
    });
  }
  const shares = world.treaties?.supplyShares;
  if (shares && shares.length) {
    for (const deal of shares) {
      const fromFac = world.factions[deal.from];
      const toFac = world.factions[deal.to];
      if (!fromFac?.alive || !toFac?.alive) continue;
      if (!hasTreaty(world, deal.from, deal.to)) continue;
      const amt = Math.round((baseGained[deal.from] ?? 0) * (deal.percent / 100));
      if (amt <= 0) continue;
      const paid = Math.min(fromFac.treasury, amt);
      fromFac.treasury -= paid;
      toFac.treasury += paid;
    }
  }
  for (const f of world.factions) {
    if (!f.alive) continue;
    tryBuyReinforcement(world, rng, f.id);
  }
}

function tryBuyReinforcement(world: WorldState, rng: Rng, faction: FactionId): void {
  const f = world.factions[faction]!;
  if (!f.alive) return;
  const ownedPorts = world.territories.filter(
    (t) => world.ownership[t.id] === faction && t.kind === 'port',
  );
  const ownedAir = world.territories.filter(
    (t) => world.ownership[t.id] === faction && t.kind === 'airbase',
  );
  const ownedLand = world.territories.filter(
    (t) => world.ownership[t.id] === faction && isLandKind(t.kind),
  );

  const diff = DIFFICULTIES[world.config.difficulty] ?? DIFFICULTIES.fleet;
  const unitCap = f.isPlayer ? 28 : diff.aiUnitCap;
  const aliveCount = world.units.filter(
    (u) => u.alive && u.faction === faction && u.kind !== 'soldier',
  ).length;
  if (aliveCount >= unitCap) return;

  const options: { kind: UnitKind; depot: { x: number; y: number }; spread: number }[] = [];
  for (const p of ownedPorts) {
    options.push({ kind: 'frigate', depot: p.dock, spread: 120 });
    options.push({ kind: 'destroyer', depot: p.dock, spread: 120 });
    if (f.treasury > 200) options.push({ kind: 'cruiser', depot: p.dock, spread: 120 });
    if (f.treasury > 240 && rng.chance(0.5)) options.push({ kind: 'amphib', depot: p.dock, spread: 120 });
    if (f.treasury > 400 && rng.chance(0.2)) options.push({ kind: 'carrier', depot: p.dock, spread: 140 });
  }
  for (const a of ownedAir) {
    options.push({ kind: 'fighter', depot: a.depot, spread: 90 });
  }
  for (const l of ownedLand) {
    if (l.kind === 'land' || l.kind === 'port') {
      options.push({ kind: 'tank', depot: l.depot, spread: 70 });
    }
  }

  if (options.length === 0) return;

  const seaN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'sea').length;
  const airN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'air').length;
  const landN = world.units.filter(
    (u) => u.alive && u.faction === faction && u.branch === 'land' && u.kind !== 'soldier',
  ).length;
  options.sort((a, b) => {
    const score = (k: UnitKind) => {
      const br = UNIT_STATS[k].branch;
      if (br === 'air') return 4 - airN + rng.range(0, 1);
      if (br === 'land') return 3.5 - landN + rng.range(0, 1);
      return 1.2 - seaN * 0.15 + rng.range(0, 1);
    };
    return score(b.kind) - score(a.kind);
  });

  const maxBuys = f.isPlayer ? 1 : diff.aiBuysPerTick;
  let bought = 0;
  for (const opt of options.slice(0, 6)) {
    if (aliveCount + bought >= unitCap) break;
    const cost = UNIT_STATS[opt.kind].cost;
    if (f.treasury < cost) continue;
    f.treasury -= cost;
    const ang = rng.range(0, Math.PI * 2);
    const at = findSpawn(world, rng, opt.kind, opt.depot.x, opt.depot.y, opt.spread);
    const u = createUnit(world, rng, faction, opt.kind, at.x, at.y, ang);
    world.units.push(u);
    world.events.push({
      type: 'spawn',
      x: u.x,
      y: u.y,
      unitId: u.id,
      faction,
      value: cost,
    });
    bought++;
    if (bought >= maxBuys) break;
  }
}

export function countOwned(world: WorldState, faction: FactionId): number {
  let n = 0;
  for (const o of world.ownership) if (o === faction) n++;
  return n;
}

export function isNeutralOwner(owner: OwnerId): boolean {
  return owner === NEUTRAL_OWNER;
}

export function checkVictory(world: WorldState, rng?: Rng): void {
  if (world.config.mode && world.config.mode !== 'standard') {
    checkModeVictory(world, rng ?? new Rng(world.rngSeed ^ world.tick), DT);
    return;
  }
  const total = world.territories.length;
  const need = Math.ceil(total * world.config.winShare);

  for (const f of world.factions) {
    if (!f.alive) continue;
    const units = world.units.some(
      (u) => u.alive && u.faction === f.id && u.kind !== 'soldier',
    );
    const lands = countOwned(world, f.id);
    // Neutral garrison soldiers tagged with a rival faction do not keep that rival alive alone.
    const realUnits = world.units.some(
      (u) =>
        u.alive &&
        u.faction === f.id &&
        !(u.kind === 'soldier' && world.ownership[u.homeTerritory] === NEUTRAL_OWNER),
    );
    if (!realUnits && lands === 0 && !f.isPlayer) {
      f.alive = false;
      pushMessage(world, `${f.name} is out of the fight.`);
    }
    void units;
    if (lands >= need) {
      world.winner = f.id;
      const localWin = f.id === world.playerFaction;
      world.phase = localWin ? 'victory' : 'defeat';
      world.events.push({
        type: localWin ? 'win' : 'lose',
        x: 0,
        y: 0,
        faction: f.id,
        value: lands,
      });
      pushMessage(
        world,
        localWin
          ? 'You control enough of the map to win.'
          : `${f.name} took control of the map.`,
      );
      return;
    }
  }

  const pf = world.playerFaction;
  const playerAlive =
    world.factions[pf]?.alive &&
    (world.units.some(
      (u) =>
        u.alive &&
        u.faction === pf &&
        !(u.kind === 'soldier' && world.ownership[u.homeTerritory] === NEUTRAL_OWNER),
    ) ||
      countOwned(world, pf) > 0);
  if (!playerAlive) {
    world.phase = 'defeat';
    world.winner = null;
    world.events.push({ type: 'lose', x: 0, y: 0, faction: pf });
    pushMessage(world, 'You lost your last unit.');
  }

  const living = world.factions.filter((f) => f.alive);
  if (living.length === 1) {
    const w = living[0]!;
    world.winner = w.id;
    world.phase = w.id === world.playerFaction ? 'victory' : 'defeat';
  }
}

function pushMessage(world: WorldState, msg: string): void {
  world.message = msg;
  world.messageT = 3.5;
}

export function nearestOwnedDepot(
  world: WorldState,
  faction: FactionId,
  x: number,
  y: number,
  kinds?: Array<'port' | 'airbase' | 'land'>,
): { x: number; y: number; id: number } | null {
  let best: { x: number; y: number; id: number } | null = null;
  let bestD = Infinity;
  for (const t of world.territories) {
    if (world.ownership[t.id] !== faction) continue;
    if (kinds && !kinds.includes(t.kind as 'port' | 'airbase' | 'land') && t.kind !== 'port') {
      if (!(kinds.includes('land') && isLandKind(t.kind))) continue;
    }
    const d = dist(x, y, t.depot.x, t.depot.y);
    if (d < bestD) {
      bestD = d;
      best = { x: t.depot.x, y: t.depot.y, id: t.id };
    }
  }
  return best;
}

void polyCentroid;
