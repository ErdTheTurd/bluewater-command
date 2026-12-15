import { DIFFICULTIES, DT, INCOME_INTERVAL, UNIT_STATS } from './constants';
import { dist, polyCentroid } from './math';
import { isLandKind, pointInTerritory } from './map';
import type { FactionId, UnitKind, WorldState } from './types';
import { createUnit, findSpawn } from './units';
import type { Rng } from './rng';

const CAPTURE_RATE = 0.22; // progress per second with one unit
const CAPTURE_NEED = 1;

export function tickTerritory(world: WorldState, rng: Rng): void {
  // Build occupancy for land territories
  const landIds = world.territories.filter((t) => isLandKind(t.kind)).map((t) => t.id);
  const present = new Map<number, Map<FactionId, number>>();

  for (const tid of landIds) {
    present.set(tid, new Map());
  }

  for (const u of world.units) {
    if (!u.alive || u.branch === 'air') continue;
    // Find territory containing unit
    for (const tid of landIds) {
      const t = world.territories[tid]!;
      if (pointInTerritory(t, u.x, u.y)) {
        // Land and airbases need ground presence. Ports need tanks or landing ships —
        // gunships alone cannot flip a quay.
        if (u.branch === 'sea') {
          if (u.kind !== 'amphib') continue;
          if (t.kind !== 'port') continue;
        }
        const m = present.get(tid)!;
        m.set(u.faction, (m.get(u.faction) ?? 0) + (u.branch === 'land' ? 1.35 : 0.9));
      }
    }
  }

  for (const tid of landIds) {
    const owner = world.ownership[tid]!;
    const m = present.get(tid)!;
    let topFaction: FactionId | null = null;
    let topWeight = 0;
    let secondWeight = 0;
    for (const [, w] of m) {
      if (w > topWeight) {
        secondWeight = topWeight;
        topWeight = w;
      } else if (w > secondWeight) {
        secondWeight = w;
      }
    }
    for (const [f, w] of m) {
      if (w === topWeight) {
        topFaction = f;
        break;
      }
    }
    // Majority required — tied or empty stalls capture
    const hasMajority = topFaction !== null && topWeight >= secondWeight + 0.5;

    let cap = world.captures.find((c) => c.territoryId === tid);
    if (!cap) {
      cap = { territoryId: tid, byFaction: owner, progress: 0 };
      world.captures.push(cap);
    }

    if (!hasMajority || topWeight < 0.5) {
      cap.progress = Math.max(0, cap.progress - DT * 0.15);
      continue;
    }

    if (topFaction === owner) {
      cap.progress = Math.max(0, cap.progress - DT * 0.25);
      continue;
    }

    // Capturing with majority presence
    if (cap.byFaction !== topFaction) {
      cap.byFaction = topFaction!;
      cap.progress = Math.max(0, cap.progress * 0.35);
    }
    const edge = Math.max(0.5, topWeight - secondWeight);
    cap.progress += DT * CAPTURE_RATE * Math.min(2.5, edge + topWeight * 0.35);

    if (cap.progress >= CAPTURE_NEED && topFaction !== null) {
      const taker = topFaction;
      world.ownership[tid] = taker;
      cap.progress = 0;
      const t = world.territories[tid]!;
      const name = t.name;
      const fname = world.factions[taker]?.name ?? 'Enemy';
      world.events.push({
        type: 'capture',
        x: polyCentroid(t.poly).x,
        y: polyCentroid(t.poly).y,
        faction: taker,
        territoryId: tid,
      });
      if (taker === world.playerFaction) {
        pushMessage(world, `You took ${name}. Supply income is up by ${t.income}.`);
      } else {
        pushMessage(world, `${fname} took ${name}.`);
      }
    }
  }

  // Sea zone "control" — soft ownership by majority ships present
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
    if (best !== null && bestN >= 1 && best !== world.ownership[t.id]) {
      // Sea flips faster but needs presence
      let cap = world.captures.find((c) => c.territoryId === t.id);
      if (!cap) {
        cap = { territoryId: t.id, byFaction: best, progress: 0 };
        world.captures.push(cap);
      }
      if (cap.byFaction !== best) {
        cap.byFaction = best;
        cap.progress = 0;
      }
      cap.progress += DT * 0.35 * bestN;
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

  // Income
  world.incomeTimer -= DT;
  if (world.incomeTimer <= 0) {
    world.incomeTimer += INCOME_INTERVAL;
    payIncome(world, rng);
  }
}

function payIncome(world: WorldState, rng: Rng): void {
  const diff = DIFFICULTIES[world.config.difficulty];
  for (const f of world.factions) {
    if (!f.alive) continue;
    let income = 0;
    for (let i = 0; i < world.ownership.length; i++) {
      if (world.ownership[i] === f.id) income += world.territories[i]!.income;
    }
    const mult = f.isPlayer ? diff.playerIncomeMult : diff.aiIncomeMult;
    const gained = Math.round(income * mult);
    f.treasury += gained;
    world.events.push({
      type: 'income',
      x: 0,
      y: 0,
      faction: f.id,
      value: gained,
    });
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

  const aliveCount = world.units.filter((u) => u.alive && u.faction === faction).length;
  if (aliveCount >= 28) return;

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

  // Prefer filling air and land first so jets and tanks stay in the fight.
  const seaN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'sea').length;
  const airN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'air').length;
  const landN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'land').length;
  options.sort((a, b) => {
    const score = (k: UnitKind) => {
      const br = UNIT_STATS[k].branch;
      if (br === 'air') return 4 - airN + rng.range(0, 1);
      if (br === 'land') return 3.5 - landN + rng.range(0, 1);
      return 1.2 - seaN * 0.15 + rng.range(0, 1);
    };
    return score(b.kind) - score(a.kind);
  });

  for (const opt of options.slice(0, 6)) {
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
    break;
  }
}

export function countOwned(world: WorldState, faction: FactionId): number {
  let n = 0;
  for (const o of world.ownership) if (o === faction) n++;
  return n;
}

export function checkVictory(world: WorldState): void {
  const total = world.territories.length;
  const need = Math.ceil(total * world.config.winShare);

  for (const f of world.factions) {
    if (!f.alive) continue;
    // Eliminated if no units and no territories
    const units = world.units.some((u) => u.alive && u.faction === f.id);
    const lands = countOwned(world, f.id);
    if (!units && lands === 0 && !f.isPlayer) {
      f.alive = false;
      pushMessage(world, `${f.name} is out of the fight.`);
    }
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

  // Player wiped
  const pf = world.playerFaction;
  const playerAlive =
    world.factions[pf]?.alive &&
    (world.units.some((u) => u.alive && u.faction === pf) || countOwned(world, pf) > 0);
  if (!playerAlive) {
    world.phase = 'defeat';
    world.winner = null;
    world.events.push({ type: 'lose', x: 0, y: 0, faction: pf });
    pushMessage(world, 'You lost your last unit.');
  }

  // Only one faction left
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
