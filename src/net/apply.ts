/**
 * Apply host snapshots/deltas onto a client world (no local sim step).
 */

import { updateCapturePrompt } from '../sim/capture';
import { commandFromTuple, type CommandTuple } from '../sim/commands';
import { UNIT_STATS } from '../sim/constants';
import { recomputeTerritoryGeom } from '../sim/map';
import { upgradeFromBitmask } from '../sim/islandUpgrades';
import { createWorld } from '../sim/sim';
import type {
  FactionId,
  OwnerId,
  Projectile,
  TerritoryKind,
  UnitState,
  WorldState,
} from '../sim/types';
import {
  eventFromTuple,
  unitKindFromCode,
  type DeltaMsg,
  type NetEventTuple,
  type ProjectileTuple,
  type SnapshotMsg,
  type UnitTuple,
} from './protocol';

const PROJ_KINDS = ['shell', 'missile', 'cannon', 'bomb', 'homing', 'icbm'] as const;

function projKindFromCode(c: number): (typeof PROJ_KINDS)[number] {
  return PROJ_KINDS[c | 0] ?? 'shell';
}

function branchOf(kind: ReturnType<typeof unitKindFromCode>): UnitState['branch'] {
  if (kind === 'fighter') return 'air';
  if (kind === 'tank' || kind === 'soldier') return 'land';
  return 'sea';
}

function blankUnit(t: UnitTuple): UnitState {
  const kind = unitKindFromCode(t[2]);
  const stats = UNIT_STATS[kind];
  return {
    id: t[0],
    faction: t[1] as FactionId,
    kind,
    branch: branchOf(kind),
    name: `U${t[0]}`,
    x: t[3],
    y: t[4],
    vx: t[5],
    vy: t[6],
    angle: t[7] / 100,
    turret: t[8] / 100,
    hp: t[9],
    maxHp: t[10],
    reload: t[11] / 100,
    cargo: t[14] ?? 0,
    embarkedOn: t[15] ?? 0,
    runwayId: t[17] ?? -1,
    takeoffBoost: 0,
    landingProgress: 0,
    sortieTime: 0,
    throttleHold: 0,
    shipDock: 0,
    boardBlock: 0,
    seekers: 0,
    maxSeekers: 0,
    seekerReload: 0,
    dockAnchorX: 0,
    dockAnchorY: 0,
    dockAnchorSet: false,
    vetLevel: 0,
    vetSpeed: 0,
    vetTurn: 0,
    vetHull: 0,
    vetAmmo: 0,
    vetFuel: 0,
    landingPad: 0,
    aiTimer: 0,
    aiTarget: 0,
    aiMode: kind === 'soldier' ? 'hold' : 'patrol',
    fuel: t[12] / 100,
    ammo: stats.maxAmmo,
    maxAmmo: stats.maxAmmo,
    resupply: 'none',
    bingoTimer: 0,
    sinkTimer: kind === 'tank' && t[12] > 0 ? t[12] / 100 : 0,
    alive: (t[13] & 1) !== 0,
    controlLock: 0,
    homeTerritory: -1,
    godMode: false,
    angel: false,
    ghost: false,
    friendly: false,
    cmdMagnet: false,
    fleetOn: false,
    autoDrive: false,
    cmdSpeed: 1,
    cmdSize: 1,
    gunsOverride: 0,
    freezeTimer: 0,
    invuln: 0,
    nukeReadyAt: 0,
    mineReadyAt: 0,
    swapReadyAt: 0,
    sinceHit: 99,
    isBoss: false,
    isEscort: false,
    kills: 0,
  };
}

function unitFromTuple(t: UnitTuple, prev?: UnitState): UnitState {
  const base = prev ?? blankUnit(t);
  const kind = unitKindFromCode(t[2]);
  base.id = t[0];
  base.faction = t[1] as FactionId;
  base.kind = kind;
  base.branch = branchOf(kind);
  base.x = t[3];
  base.y = t[4];
  base.vx = t[5];
  base.vy = t[6];
  base.angle = t[7] / 100;
  base.turret = t[8] / 100;
  base.hp = t[9];
  base.maxHp = t[10];
  base.reload = t[11] / 100;
  base.fuel = t[12] / 100;
  base.sinkTimer = kind === 'tank' && t[12] > 0 ? t[12] / 100 : 0;
  if (kind === 'tank' || kind === 'soldier') base.fuel = 0;
  const flags = t[13] | 0;
  base.alive = (flags & 1) !== 0;
  base.godMode = (flags & 2) !== 0;
  base.autoDrive = (flags & 4) !== 0;
  base.angel = (flags & 8) !== 0;
  base.ghost = (flags & 16) !== 0;
  base.cargo = t[14] ?? 0;
  base.embarkedOn = t[15] ?? 0;
  base.runwayId = t[17] ?? -1;
  base.vetLevel = kind === 'fighter' ? t[19] ?? 0 : 0;
  base.vetFuel = kind === 'fighter' ? (t[20] ?? 0) / 100 : 0;
  base.shipDock = base.branch === 'sea' ? t[21] ?? 0 : 0;
  if (kind === 'fighter') {
    base.seekers = t[22] ?? 0;
    base.maxSeekers = Math.max(base.maxSeekers || 0, base.seekers);
  }
  if (base.landingPad === undefined) base.landingPad = 0;
  const boost = (t[16] ?? 0) / 100;
  if (kind === 'fighter') {
    if (base.embarkedOn > 0 || base.runwayId >= 0) {
      base.takeoffBoost = 0;
      base.landingProgress = 1;
    } else if (boost >= 10) {
      base.takeoffBoost = boost - 10;
      base.landingProgress = 0;
    } else {
      base.takeoffBoost = 0;
      base.landingProgress = boost;
    }
  } else {
    base.takeoffBoost = 0;
    base.landingProgress = 0;
    base.runwayId = -1;
  }
  base.kills = t[18] ?? 0;
  if (base.homeTerritory === undefined) base.homeTerritory = -1;
  return base;
}

function applyEvents(world: WorldState, tuples: NetEventTuple[] | undefined): void {
  world.events.length = 0;
  if (!tuples?.length) return;
  for (const t of tuples) {
    const ev = eventFromTuple(t);
    world.events.push(ev);
    const fac = (ev.faction ?? 0) as FactionId;
    if (ev.type === 'kill') {
      world.effects.push({
        id: world.nextId++,
        kind: 'explosion',
        x: ev.x,
        y: ev.y,
        angle: 0,
        life: 0.85,
        maxLife: 0.85,
        scale: 1.2,
        faction: fac,
      });
    } else if (ev.type === 'hit') {
      world.effects.push({
        id: world.nextId++,
        kind: 'hit',
        x: ev.x,
        y: ev.y,
        angle: 0,
        life: 0.25,
        maxLife: 0.25,
        scale: 0.9,
        faction: fac,
      });
    } else if (ev.type === 'splash') {
      world.effects.push({
        id: world.nextId++,
        kind: 'splash',
        x: ev.x,
        y: ev.y,
        angle: 0,
        life: 0.45,
        maxLife: 0.45,
        scale: 0.85,
        faction: fac,
      });
    }
  }
}

function projectileFromTuple(t: ProjectileTuple): Projectile {
  const kind = projKindFromCode(t[9]);
  return {
    id: t[0],
    ownerId: t[1],
    faction: t[2] as FactionId,
    x: t[3],
    y: t[4],
    vx: t[5],
    vy: t[6],
    life: t[7] / 100,
    damage: t[8],
    kind,
    homing: kind === 'homing' || kind === 'icbm',
    pathing: false,
    turnRate: 2.2,
    targetId: 0,
    blast: kind === 'icbm' ? 90 : 0,
    ownerBranch: 'sea',
  };
}

/** Build a fresh world from a full join snapshot (keeps theater layout from seed). */
const unitIndexCache = new WeakMap<WorldState, Map<number, UnitState>>();

function getUnitIndex(world: WorldState): Map<number, UnitState> {
  let map = unitIndexCache.get(world);
  if (!map || map.size !== world.units.length) {
    map = new Map<number, UnitState>();
    for (const u of world.units) map.set(u.id, u);
    unitIndexCache.set(world, map);
  }
  return map;
}

/** Build a fresh world from a full join snapshot (keeps theater layout from mapId/seed). */
export function worldFromSnapshot(
  snap: SnapshotMsg,
  localFaction: FactionId,
  localPeerId?: string,
): WorldState {
  const world = createWorld(snap.seed, snap.difficulty, 2, snap.mode ?? 'standard', snap.mapId);
  applySnapshot(world, snap, localFaction, localPeerId);
  return world;
}

const KIND_FROM: TerritoryKind[] = ['land', 'port', 'airbase'];

function applyLandPatches(world: WorldState, patches: number[][]): void {
  for (const row of patches) {
    if (row.length < 7) continue;
    const id = row[0]!;
    const kind = KIND_FROM[row[1]!] ?? 'land';
    const income = row[2]!;
    const bornAt = row[3]! / 100;
    const growthCount = row[4]!;
    const poly: { x: number; y: number }[] = [];
    for (let i = 5; i + 1 < row.length; i += 2) {
      poly.push({ x: row[i]!, y: row[i + 1]! });
    }
    if (poly.length < 3) continue;
    let t = world.territories[id];
    if (!t) {
      t = {
        id,
        name: `Cay ${id}`,
        kind,
        poly,
        neighbors: [],
        income,
        depot: { x: poly[0]!.x, y: poly[0]!.y },
        dock: { x: poly[0]!.x, y: poly[0]!.y },
        quay: { x: poly[0]!.x, y: poly[0]!.y },
        dockAngle: 0,
        axis: 0,
        hasRunway: kind === 'airbase' || kind === 'port',
        bbox: { x0: 0, y0: 0, x1: 0, y1: 0 },
        bornAt,
        growthCount,
      };
      recomputeTerritoryGeom(t);
      world.territories.push(t);
      while (world.ownership.length <= id) world.ownership.push(-1);
      while (world.aaTimer.length <= id) world.aaTimer.push(0);
    } else {
      t.poly = poly;
      t.kind = kind;
      t.income = income;
      t.bornAt = bornAt;
      t.growthCount = growthCount;
      recomputeTerritoryGeom(t);
    }
  }
}

export function applySnapshot(
  world: WorldState,
  snap: SnapshotMsg,
  localFaction: FactionId,
  localPeerId?: string,
): void {
  world.tick = snap.tick;
  world.time = snap.timeCenti / 100;
  world.phase = snap.phase;
  world.nextId = snap.nextId;
  world.incomeTimer = snap.incomeCenti / 100;
  world.winner = snap.winner < 0 ? null : (snap.winner as FactionId);
  world.playerFaction = localFaction;
  if (snap.landPatches?.length) applyLandPatches(world, snap.landPatches);
  for (let i = 0; i < snap.ownership.length; i++) {
    const v = snap.ownership[i]!;
    world.ownership[i] = (v === -1 ? -1 : (v as FactionId)) as OwnerId;
  }
  for (const ft of snap.factions) {
    const f = world.factions[ft[0]];
    if (!f) continue;
    f.treasury = ft[1];
    f.alive = !!ft[2];
    f.isPlayer = !!ft[3];
    f.autoDrive = !!ft[4];
    f.icbmAutoUsed = ft[5] ?? 0;
  }
  if (snap.materials && snap.materials.length >= 5) {
    world.materials = {
      sand: snap.materials[0]!,
      rock: snap.materials[1]!,
      metal: snap.materials[2]!,
      concrete: snap.materials[3]!,
      water: snap.materials[4]!,
    };
  }
  if (snap.builtIslands != null) world.builtIslands = snap.builtIslands;
  const prev = getUnitIndex(world);
  const nextUnits: UnitState[] = new Array(snap.units.length);
  const nextMap = new Map<number, UnitState>();
  for (let i = 0; i < snap.units.length; i++) {
    const t = snap.units[i]!;
    const u = unitFromTuple(t, prev.get(t[0]));
    nextUnits[i] = u;
    nextMap.set(u.id, u);
  }
  world.units = nextUnits;
  unitIndexCache.set(world, nextMap);
  world.projectiles = snap.projectiles.map(projectileFromTuple);

  const explicitControl = localPeerId && snap.peerControls ? snap.peerControls[localPeerId] : undefined;
  if (explicitControl != null && explicitControl > 0) {
    world.controlId = explicitControl;
  } else if (snap.controlIds.length) {
    const idx = Math.max(
      0,
      snap.factions.findIndex((f) => f[0] === localFaction),
    );
    const cid = snap.controlIds[idx] ?? snap.controlId;
    if (cid != null) world.controlId = cid;
  } else if (snap.controlId) {
    world.controlId = snap.controlId;
  }
  applyModeTreaty(world, snap);
  applyEventsExtras(world, snap);
  if (snap.mode) world.config.mode = snap.mode;
  updateCapturePrompt(world);
}

export function applyDelta(
  world: WorldState,
  delta: DeltaMsg,
  localPeerId?: string,
): void {
  if (delta.tick < world.tick) return;
  world.tick = delta.tick;
  world.time = delta.timeCenti / 100;

  if (delta.phase) world.phase = delta.phase;
  applyModeTreaty(world, delta);
  applyEventsExtras(world, delta);
  if (delta.mode) world.config.mode = delta.mode;
  if (delta.winner !== undefined) {
    world.winner = delta.winner < 0 ? null : (delta.winner as FactionId);
  }
  if (delta.ownershipPatch?.length) {
    for (let i = 0; i + 1 < delta.ownershipPatch.length; i += 2) {
      const tid = delta.ownershipPatch[i]!;
      const owner = delta.ownershipPatch[i + 1]!;
      if (tid >= 0 && tid < world.ownership.length) {
        world.ownership[tid] = (owner === -1 ? -1 : (owner as FactionId)) as OwnerId;
      }
    }
  }
  if (delta.factions?.length) {
    for (const ft of delta.factions) {
      const f = world.factions[ft[0]];
      if (!f) continue;
      f.treasury = ft[1];
      f.alive = !!ft[2];
      f.isPlayer = !!ft[3];
      f.autoDrive = !!ft[4];
    f.icbmAutoUsed = ft[5] ?? 0;
    }
  }

  const index = getUnitIndex(world);
  if (delta.removedUnits?.length) {
    let removedAny = false;
    for (const id of delta.removedUnits) {
      if (index.delete(id)) removedAny = true;
    }
    if (removedAny) {
      let write = 0;
      for (let i = 0; i < world.units.length; i++) {
        const u = world.units[i]!;
        if (index.has(u.id)) world.units[write++] = u;
      }
      world.units.length = write;
    }
  }
  for (let i = 0; i < delta.units.length; i++) {
    const t = delta.units[i]!;
    const existing = index.get(t[0]);
    if (existing) {
      unitFromTuple(t, existing);
    } else {
      const created = unitFromTuple(t);
      index.set(created.id, created);
      world.units.push(created);
    }
  }

  if (delta.removedProjectiles?.length) {
    const kill = new Set(delta.removedProjectiles);
    world.projectiles = world.projectiles.filter((p) => !kill.has(p.id));
  }
  if (delta.projectiles.length) {
    const pmap = new Map(world.projectiles.map((p) => [p.id, p]));
    for (const t of delta.projectiles) {
      pmap.set(t[0], projectileFromTuple(t));
    }
    world.projectiles = [...pmap.values()];
  }

  const explicitControl = localPeerId && delta.peerControls ? delta.peerControls[localPeerId] : undefined;
  if (explicitControl != null && explicitControl > 0) {
    world.controlId = explicitControl;
  } else if (delta.controlId != null && !localPeerId) {
    world.controlId = delta.controlId;
  }
  applyEvents(world, delta.events);
  updateCapturePrompt(world);
}

export function parseInputCmd(tuple: CommandTuple) {
  return commandFromTuple(tuple);
}

/** Copy treaties and mode progress from a host snapshot or delta onto the client world. */
export function applyModeTreaty(
  world: WorldState,
  msg: {
    treaties?: number[];
    treatyOffers?: number[];
    modeState?: number[];
    keyIslands?: number[];
  },
): void {
  if (!world.treaties) world.treaties = { active: [], offers: [], broken: [] };
  if (msg.treaties !== undefined) {
    const active: Array<[FactionId, FactionId]> = [];
    for (let i = 0; i + 1 < msg.treaties.length; i += 2) {
      active.push([msg.treaties[i] as FactionId, msg.treaties[i + 1] as FactionId]);
    }
    world.treaties.active = active;
  }
  if (msg.treatyOffers !== undefined) {
    const offers: Array<[FactionId, FactionId, number]> = [];
    for (let i = 0; i + 2 < msg.treatyOffers.length; i += 3) {
      offers.push([msg.treatyOffers[i] as FactionId, msg.treatyOffers[i + 1] as FactionId, msg.treatyOffers[i + 2]! / 100]);
    }
    world.treaties.offers = offers;
  }
  if (msg.modeState && msg.modeState.length >= 2) {
    const n = world.factions.length;
    const arr = msg.modeState;
    const prev = world.modeState;
    world.modeState = {
      keyIslands: msg.keyIslands ? msg.keyIslands.slice() : prev?.keyIslands ?? [],
      hillId: arr[0]!,
      wave: arr[1]!,
      hillHold: arr.slice(2, 2 + n).map((v) => v / 100),
      scores: arr.slice(2 + n, 2 + 2 * n),
      scoreClock: 0,
      waveTimer: 0,
      waveUnits: prev?.waveUnits ?? [],
    };
  } else if (msg.keyIslands) {
    if (world.modeState) world.modeState.keyIslands = msg.keyIslands.slice();
  }
}


const SUPPLY_KIND_LIST = ['supply', 'ammo', 'repair', 'coins'] as const;

export function applyEventsExtras(
  world: WorldState,
  msg: Pick<
    DeltaMsg,
    | 'supplies'
    | 'islandUpgrades'
    | 'storms'
    | 'pirates'
    | 'richIsland'
    | 'supplyShares'
    | 'dealOffers'
    | 'hiddenGoals'
    | 'matchStats'
  >,
): void {
  if (msg.supplies !== undefined) {
    world.supplies = msg.supplies.map((s) => ({
      id: s[0]!,
      x: s[1]!,
      y: s[2]!,
      kind: SUPPLY_KIND_LIST[s[3]! | 0] ?? 'supply',
      alive: true,
      value: s[4] ?? 80,
      territoryId: s[5] ?? -1,
      chute: (s[6] ?? 100) / 100,
    }));
  }
  if (msg.islandUpgrades !== undefined) {
    const map: Record<number, { battery: boolean; repairDock: boolean; radar: boolean }> = {};
    for (let i = 0; i + 1 < msg.islandUpgrades.length; i += 2) {
      map[msg.islandUpgrades[i]!] = upgradeFromBitmask(msg.islandUpgrades[i + 1]!);
    }
    world.islandUpgrades = map;
  }
  if (msg.storms !== undefined) {
    world.storms = msg.storms.map((s) => ({
      id: s[0]!,
      x: s[1]!,
      y: s[2]!,
      radius: s[3]!,
      vx: s[4]!,
      vy: s[5]!,
      life: 30,
      maxLife: 45,
      flash: (s[6] ?? 0) / 100,
      spin: s[7] ?? 1,
    }));
  }
  if (msg.pirates !== undefined) {
    world.pirates = msg.pirates.map((p) => ({
      id: p[0]!,
      x: p[1]!,
      y: p[2]!,
      vx: p[3]!,
      vy: p[4]!,
      angle: (p[5] ?? 0) / 100,
      hp: p[6] ?? 65,
      maxHp: p[7] ?? 65,
      reload: 0,
      alive: true,
      aiTimer: 0,
      patrolAngle: 0,
    }));
  }
  if (msg.richIsland !== undefined) {
    if (msg.richIsland === null) {
      world.richIsland = null;
    } else {
      world.richIsland = {
        territoryId: msg.richIsland[0]!,
        startedAt: 0,
        expiresAt: (msg.richIsland[1] ?? 0) / 100,
        claimedBy: (msg.richIsland[2] ?? -1) as OwnerId,
        claimBonus: 250,
        coinBonus: 180,
      };
    }
  }
  if (msg.supplyShares !== undefined) {
    if (!world.treaties) world.treaties = { active: [], offers: [], broken: [] };
    const shares = [];
    for (let i = 0; i + 2 < msg.supplyShares.length; i += 3) {
      shares.push({
        from: msg.supplyShares[i] as FactionId,
        to: msg.supplyShares[i + 1] as FactionId,
        percent: msg.supplyShares[i + 2]!,
      });
    }
    world.treaties.supplyShares = shares;
  }
  if (msg.dealOffers !== undefined) {
    if (!world.treaties) world.treaties = { active: [], offers: [], broken: [] };
    world.treaties.dealOffers = msg.dealOffers.map((o) => ({
      id: o[0]!,
      kind: o[1] === 1 ? 'shareSupply' : 'tradeIsland',
      from: o[2] as FactionId,
      to: o[3] as FactionId,
      giveTerritoryId: o[4],
      wantTerritoryId: o[5],
      percent: o[6],
      offeredAt: world.time,
    }));
  }
  if (msg.hiddenGoals !== undefined) {
    world.hiddenGoals = msg.hiddenGoals;
  }
  if (msg.matchStats !== undefined) {
    world.matchStats = msg.matchStats;
  }
}
