import { DIFFICULTIES, DT, INCOME_INTERVAL, UNIT_STATS } from './constants';
import { dist, polyCentroid } from './math';
import { isLandKind } from './map';
import type { FactionId, UnitKind, WorldState } from './types';
import { createUnit } from './units';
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
      if (pointIn(u.x, u.y, t.poly)) {
        // Sea units only count at ports for capture; tanks anywhere on land
        if (u.branch === 'sea' && t.kind !== 'port' && u.kind !== 'amphib') continue;
        if (u.branch === 'sea' && t.kind === 'land') continue;
        const m = present.get(tid)!;
        m.set(u.faction, (m.get(u.faction) ?? 0) + (u.branch === 'land' ? 1.25 : 0.85));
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
      const name = world.territories[tid]!.name;
      const fname = world.factions[taker]?.name ?? 'Force';
      world.events.push({
        type: 'capture',
        x: polyCentroid(world.territories[tid]!.poly).x,
        y: polyCentroid(world.territories[tid]!.poly).y,
        faction: taker,
        territoryId: tid,
      });
      pushMessage(world, `${fname} takes ${name}`);
    }
  }

  // Sea zone "control" — soft ownership by majority ships present
  for (const t of world.territories) {
    if (t.kind !== 'sea') continue;
    const counts = new Map<FactionId, number>();
    for (const u of world.units) {
      if (!u.alive || u.branch !== 'sea') continue;
      if (!pointIn(u.x, u.y, t.poly)) continue;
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

  const options: { kind: UnitKind; depot: { x: number; y: number } }[] = [];
  for (const p of ownedPorts) {
    options.push({ kind: 'frigate', depot: p.depot });
    options.push({ kind: 'destroyer', depot: p.depot });
    if (f.treasury > 200) options.push({ kind: 'cruiser', depot: p.depot });
    if (f.treasury > 280 && rng.chance(0.35)) options.push({ kind: 'amphib', depot: p.depot });
    if (f.treasury > 400 && rng.chance(0.2)) options.push({ kind: 'carrier', depot: p.depot });
  }
  for (const a of ownedAir) {
    options.push({ kind: 'fighter', depot: { x: a.depot.x, y: a.depot.y - 40 } });
  }
  for (const l of ownedLand) {
    if (l.kind === 'land' || l.kind === 'port') {
      options.push({ kind: 'tank', depot: l.depot });
    }
  }

  if (options.length === 0) return;

  // Prefer filling weakest branch
  const seaN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'sea').length;
  const airN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'air').length;
  const landN = world.units.filter((u) => u.alive && u.faction === faction && u.branch === 'land').length;
  options.sort((a, b) => {
    const score = (k: UnitKind) => {
      const br = UNIT_STATS[k].branch;
      if (br === 'sea') return -seaN + rng.range(0, 1);
      if (br === 'air') return -airN + rng.range(0, 1);
      return -landN + rng.range(0, 1);
    };
    return score(b.kind) - score(a.kind);
  });

  for (const opt of options.slice(0, 6)) {
    const cost = UNIT_STATS[opt.kind].cost;
    if (f.treasury < cost) continue;
    f.treasury -= cost;
    const ang = rng.range(0, Math.PI * 2);
    const u = createUnit(
      world,
      rng,
      faction,
      opt.kind,
      opt.depot.x + rng.range(-30, 30),
      opt.depot.y + rng.range(-30, 30),
      ang,
    );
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
      pushMessage(world, `${f.name} eliminated`);
    }
    if (lands >= need) {
      world.winner = f.id;
      world.phase = f.isPlayer ? 'victory' : 'defeat';
      world.events.push({
        type: f.isPlayer ? 'win' : 'lose',
        x: 0,
        y: 0,
        faction: f.id,
        value: lands,
      });
      pushMessage(world, f.isPlayer ? 'Theater secured' : `${f.name} controls the theater`);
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
    pushMessage(world, 'Command lost — all forces destroyed');
  }

  // Only one faction left
  const living = world.factions.filter((f) => f.alive);
  if (living.length === 1) {
    const w = living[0]!;
    world.winner = w.id;
    world.phase = w.isPlayer ? 'victory' : 'defeat';
  }
}

function pointIn(x: number, y: number, poly: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const pi = poly[i]!;
    const pj = poly[j]!;
    if (pi.y > y !== pj.y > y && x < ((pj.x - pi.x) * (y - pi.y)) / (pj.y - pi.y + 1e-12) + pi.x) {
      inside = !inside;
    }
  }
  return inside;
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
