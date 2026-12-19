import {
  DIFFICULTIES,
  DT,
  emptyMaterials,
  FACTION_COLORS,
  FACTION_INK,
  FACTION_NAMES,
  INCOME_INTERVAL,
  MAP_H,
  MAP_W,
  NEUTRAL_ISLAND_MAX,
  NEUTRAL_ISLAND_MIN,
  NEUTRAL_OWNER,
  TICK_HZ,
  WIN_SHARE,
} from './constants';
import { clampCommand, emptyCommand } from './commands';
import { seedStartingGarrisons } from './garrison';
import { buildTheater, getMapDef, isLandKind, landAt, pickMapId } from './map';
import { angleDiff, clamp, dist } from './math';
import { wrapBearing, wrapDist, wrapPos } from './wrap';
import { Rng } from './rng';
import { tickAi } from './ai';
import { tickDockedShips } from './shipfuel';
import { steerSeeker, tickSeekerReloads, tryFireSeeker } from './seekers';
import { factionDisplayName } from './labels';
import { checkVictory, countOwned, tickTerritory } from './territory';
import { initModeState } from './modes';
import { tickTreaties } from './treaties';
import { nextSupplyDropDelay } from './supplyDrops';
import { tickIslandUpgrades } from './islandUpgrades';
import { createMatchStats } from './medals';
import { initHiddenGoals, tickHiddenGoals } from './hiddenGoals';
import { initMapEvents, stepMapEvents } from './mapEvents';
import {
  applyUnitCommand,
  createUnit,
  cycleControl,
  findSpawn,
  friendlyUnits,
  separateUnits,
  tickLandings,
  tickSupply,
  tryFire,
} from './units';
import {
  applyEmbarkCommand,
  tickCarrierCiws,
  tickEmbark,
} from './embark';
import { getSpatialHash } from './spatial';
import {
  noteLosses,
  tickAa,
  tickBingoDitch,
  tickBuilds,
  tickTankSink,
} from './production';
import { projectileSkipsUnit } from './powers/spare';
import type {
  TerritoryDef,
  DifficultyId,
  FactionId,
  MaterialStock,
  OwnerId,
  UnitCommand,
  UnitKind,
  UnitState,
  WorldCmd,
  WorldConfig,
  WorldState,
  GameModeId,
} from './types';

const projectileHitScratch: UnitState[] = [];
import { damageUnit } from './powers/damage';
import { loadCoins } from './powers/coins';
import { loadNextChallengeIds } from './powers/challenges';
import { applyWorldCmd } from './powers/worldCmd';
import {
  clearAutodriveIfNoUnits,
  transferAutodrive,
} from './powers/autodrive';
import { autodriveCommand, stepPowers } from './powers/step';
import { effectiveStats, GOD_AURA_RADIUS } from './powers/stats';

export { TICK_HZ, DT, MAP_W, MAP_H };
export { applyWorldCmd, GOD_AURA_RADIUS };

export function createWorld(
  seed: number,
  difficulty: DifficultyId = 'fleet',
  minFactions = 2,
  mode: GameModeId = 'standard',
  mapId?: string,
): WorldState {
  const diff = DIFFICULTIES[difficulty] ?? DIFFICULTIES.fleet;
  const rivals = Math.min(FACTION_NAMES.length - 1, Math.max(diff.rivalCount, minFactions - 1));
  const mapDef = getMapDef(mapId ?? pickMapId(seed, mode));
  const config: WorldConfig = {
    seed,
    difficulty,
    rivalCount: rivals,
    winShare: WIN_SHARE,
    mode,
    mapId: mapDef.id,
    mapName: mapDef.name,
    mapWidth: MAP_W,
    mapHeight: MAP_H,
  };

  const rng = new Rng(seed);
  // Clone so runtime coast edits never mutate the shared buildTheater() cache.
  const territories = cloneTheater(mapDef.id);
  const factionCount = rivals + 1;

  const factions = [];
  for (let i = 0; i < factionCount; i++) {
    factions.push({
      id: i as FactionId,
      name: FACTION_NAMES[i]!,
      color: FACTION_COLORS[i]!,
      ink: FACTION_INK[i]!,
      treasury: 80 + rng.int(0, 40),
      alive: true,
      isPlayer: i === 0,
      autoDrive: false,
    });
  }

  const ownership = new Array<OwnerId>(territories.length).fill(NEUTRAL_OWNER);
  const landTerrs = territories.filter((t) => isLandKind(t.kind));
  if (landTerrs.length === 1) {
    // Dedicated single-island King of the Hill map: keep the central island neutral
    // and assign the surrounding open-ocean approach zones evenly to the navies.
    const seas = territories.filter((t) => t.kind === 'sea');
    const step = seas.length / Math.max(1, factionCount);
    for (let f = 0; f < factionCount; f++) {
      const sea = seas[Math.floor(f * step) % seas.length];
      if (sea) ownership[sea.id] = f as FactionId;
    }
    for (let i = 0; i < seas.length; i++) {
      if (ownership[seas[i]!.id] === NEUTRAL_OWNER) {
        ownership[seas[i]!.id] = (i % factionCount) as FactionId;
      }
    }
  } else {
    // Standard multi-island theater: each hub claims itself + neighbors, rest -> nearest hub.
    for (let i = 0; i < territories.length; i++) ownership[i] = 0;
    const hubs = pickStartingHubs(territories, factionCount, rng);
    const claimed = new Set<number>();
    for (let f = 0; f < factionCount; f++) {
      const hub = hubs[f]!;
      ownership[hub] = f as FactionId;
      claimed.add(hub);
      for (const n of territories[hub]!.neighbors) {
        if (claimed.has(n)) continue;
        if (rng.chance(0.75)) {
          ownership[n] = f as FactionId;
          claimed.add(n);
        }
      }
    }
    for (let i = 0; i < territories.length; i++) {
      if (claimed.has(i)) continue;
      let bestF = 0 as FactionId;
      let bestD = Infinity;
      const cx =
        territories[i]!.poly.reduce((s, p) => s + p.x, 0) / territories[i]!.poly.length;
      const cy =
        territories[i]!.poly.reduce((s, p) => s + p.y, 0) / territories[i]!.poly.length;
      for (let f = 0; f < factionCount; f++) {
        const h = territories[hubs[f]!]!;
        const hx = h.poly.reduce((s, p) => s + p.x, 0) / h.poly.length;
        const hy = h.poly.reduce((s, p) => s + p.y, 0) / h.poly.length;
        const d = wrapDist(cx, cy, hx, hy);
        if (d < bestD) {
          bestD = d;
          bestF = f as FactionId;
        }
      }
      ownership[i] = bestF;
    }
    balanceStart(territories, ownership, hubs, factionCount);
    for (let f = 0; f < factionCount; f++) {
      ensureStarterAssets(territories, ownership, f as FactionId, rng);
    }
    ensureAirbaseCoverage(territories, ownership, factionCount);
    assignNeutralIslands(territories, ownership, hubs, factionCount, rng);
  }

  const coins =
    typeof localStorage !== 'undefined'
      ? loadCoins()
      : { homing: 0, pathing: false, upgrades: {} as Record<string, number> };
  const challengeIds =
    typeof localStorage !== 'undefined' ? loadNextChallengeIds() : ['gun3', 'sup8', 'survive120'];
  const materials = materialsFromUpgrades(coins.upgrades ?? {});

  const world: WorldState = {
    config,
    tick: 0,
    time: 0,
    phase: 'playing',
    rngSeed: rng.seed(),
    nextId: 1,
    factions,
    territories,
    ownership,
    captures: [],
    units: [],
    projectiles: [],
    effects: [],
    events: [],
    queuedEvents: [],
    pendingTeleports: [],
    playerFaction: 0,
    controlId: 0,
    strategicView: false,
    winner: null,
    incomeTimer: INCOME_INTERVAL * 0.5,
    message:
      'The match has started. Clear the soldiers on an island, then press Shift+C to claim it.',
    messageT: 4.5,
    driverKinds: {},
    unitToDriver: {},
    respawnRedirects: {},
    weather: 'calm',
    wind: {
      angle: rng.range(0, Math.PI * 2),
      targetAngle: rng.range(0, Math.PI * 2),
      strength: 1,
      shiftTimer: 30,
      fast: 0,
    },
    whirlpools: [],
    mines: [],
    escorts: [],
    supplies: [],
    boss: null,
    shopHoming: coins.homing ?? 0,
    shopPathing: !!coins.pathing,
    shopTankPlate: Math.max(0, Math.min(3, Math.floor(coins.upgrades?.tankPlate ?? 0))),
    shopRockets: Math.max(0, Math.min(2, Math.floor(coins.upgrades?.rockets ?? 0))),
    shopJetStock: Math.max(0, Math.min(4, Math.floor(coins.upgrades?.jetStock ?? 0))),
    challengeIds,
    supplyTimer: nextSupplyDropDelay(rng),
    upgradeTimer: 35 + rng.range(0, 20),
    builds: [],
    aaTimer: new Array(territories.length).fill(0),
    materials,
    builtIslands: 0,
    capturePromptId: -1,
    islandUpgrades: {},
    batteryTimers: {},
    matchStats: createMatchStats(factionCount),
  };

  // Spawn starting fleets, then island garrisons.
  for (let f = 0; f < factionCount; f++) {
    spawnStartingForce(world, rng, f as FactionId);
  }
  seedStartingGarrisons(world, rng);
  initMapEvents(world, rng);
  initHiddenGoals(world, rng);

  const playerUnits = friendlyUnits(world, 0);
  world.controlId = playerUnits[0]?.id ?? 0;
  world.rngSeed = rng.seed();
  world.treaties = { active: [], offers: [], broken: [] };
  initModeState(world);
  return world;
}

function materialsFromUpgrades(up: Record<string, number>): MaterialStock {
  const m = emptyMaterials();
  m.sand = Math.max(0, Math.floor(up.materialSand ?? 0));
  m.rock = Math.max(0, Math.floor(up.materialRock ?? 0));
  m.metal = Math.max(0, Math.floor(up.materialMetal ?? 0));
  m.concrete = Math.max(0, Math.floor(up.materialConcrete ?? 0));
  m.water = Math.max(0, Math.floor(up.materialWater ?? 0));
  return m;
}

function cloneTheater(mapId: string): TerritoryDef[] {
  return buildTheater(mapId).map((t) => ({
    ...t,
    poly: t.poly.map((p) => ({ x: p.x, y: p.y })),
    neighbors: t.neighbors.slice(),
    depot: { ...t.depot },
    dock: { ...t.dock },
    quay: { ...t.quay },
    bbox: { ...t.bbox },
    bornAt: 0,
    growthCount: 0,
  }));
}

/**
 * Peel 8–12 smaller land islands into neutral ownership after hubs are secure.
 * Ports and airbases stay claimed so every navy still has a dock and field.
 */
function assignNeutralIslands(
  territories: TerritoryDef[],
  ownership: OwnerId[],
  hubs: number[],
  factionCount: number,
  rng: Rng,
): void {
  const hubSet = new Set(hubs);
  const area = (t: TerritoryDef) =>
    Math.max(1, (t.bbox.x1 - t.bbox.x0) * (t.bbox.y1 - t.bbox.y0));
  const candidates = territories
    .filter(
      (t) =>
        t.kind === 'land' &&
        !hubSet.has(t.id) &&
        ownership[t.id] !== NEUTRAL_OWNER,
    )
    .sort((a, b) => area(a) - area(b));
  const want = rng.int(NEUTRAL_ISLAND_MIN, NEUTRAL_ISLAND_MAX);
  let made = 0;
  for (const t of candidates) {
    if (made >= want) break;
    const owner = ownership[t.id]!;
    if (owner === NEUTRAL_OWNER) continue;
    // Never strip a navy of its last land tile or last plain land island.
    let landN = 0;
    let plainLandN = 0;
    for (let i = 0; i < ownership.length; i++) {
      if (ownership[i] === owner && isLandKind(territories[i]!.kind)) landN++;
      if (ownership[i] === owner && territories[i]!.kind === 'land') plainLandN++;
    }
    if (landN <= 2 || plainLandN <= 1) continue;
    ownership[t.id] = NEUTRAL_OWNER;
    made++;
  }
  // If we undershot (tight maps), allow a few more small lands even from richer navies.
  if (made < NEUTRAL_ISLAND_MIN) {
    for (const t of candidates) {
      if (made >= NEUTRAL_ISLAND_MIN) break;
      if (ownership[t.id] === NEUTRAL_OWNER) continue;
      if (hubSet.has(t.id)) continue;
      ownership[t.id] = NEUTRAL_OWNER;
      made++;
    }
  }
  void factionCount;
}

function pickStartingHubs(
  territories: TerritoryDef[],
  factions: number,
  rng: Rng,
): number[] {
  // Prefer ports as hubs, spread around the torus.
  const ports = territories.filter((t) => t.kind === 'port').map((t) => t.id);
  const hubs: number[] = [];
  const pool = ports.length >= factions ? [...ports] : territories.map((t) => t.id);
  // Greedy farthest-point sampling so starting navies are not stacked.
  while (hubs.length < factions && pool.length) {
    if (hubs.length === 0) {
      const idx = rng.int(0, pool.length - 1);
      hubs.push(pool.splice(idx, 1)[0]!);
      continue;
    }
    let bestI = 0;
    let bestScore = -1;
    for (let i = 0; i < pool.length; i++) {
      const t = territories[pool[i]!]!;
      const c = {
        x: (t.bbox.x0 + t.bbox.x1) / 2,
        y: (t.bbox.y0 + t.bbox.y1) / 2,
      };
      let minD = Infinity;
      for (const h of hubs) {
        const ht = territories[h]!;
        const hc = {
          x: (ht.bbox.x0 + ht.bbox.x1) / 2,
          y: (ht.bbox.y0 + ht.bbox.y1) / 2,
        };
        minD = Math.min(minD, wrapDist(c.x, c.y, hc.x, hc.y));
      }
      if (minD > bestScore) {
        bestScore = minD;
        bestI = i;
      }
    }
    hubs.push(pool.splice(bestI, 1)[0]!);
  }
  return hubs;
}

/** Move border territories from the largest faction to the smallest until starts are within one of each other. */
function balanceStart(
  territories: TerritoryDef[],
  ownership: OwnerId[],
  hubs: number[],
  factionCount: number,
): void {
  const centre = (t: TerritoryDef) => ({
    x: (t.bbox.x0 + t.bbox.x1) / 2,
    y: (t.bbox.y0 + t.bbox.y1) / 2,
  });
  for (let guard = 0; guard < 60; guard++) {
    const counts = new Array<number>(factionCount).fill(0);
    for (const o of ownership) {
      if (o === NEUTRAL_OWNER) continue;
      counts[o]!++;
    }
    let big = 0;
    let small = 0;
    for (let f = 1; f < factionCount; f++) {
      if (counts[f]! > counts[big]!) big = f;
      if (counts[f]! < counts[small]!) small = f;
    }
    if (counts[big]! - counts[small]! <= 1) return;
    const target = centre(territories[hubs[small]!]!);
    let pick = -1;
    let pickD = Infinity;
    for (const t of territories) {
      if (ownership[t.id] !== big || hubs.includes(t.id)) continue;
      const c = centre(t);
      const d = wrapDist(c.x, c.y, target.x, target.y);
      if (d < pickD) {
        pickD = d;
        pick = t.id;
      }
    }
    if (pick < 0) return;
    ownership[pick] = small as FactionId;
  }
}

function ensureStarterAssets(
  territories: WorldState['territories'],
  ownership: OwnerId[],
  f: FactionId,
  rng: Rng,
): void {
  const hasPort = territories.some((t) => t.kind === 'port' && ownership[t.id] === f);
  const hasLand = territories.some((t) => isLandKind(t.kind) && ownership[t.id] === f);
  if (!hasPort) {
    const port = territories.find(
      (t) => t.kind === 'port' && ownership[t.id] !== f && ownership[t.id] !== NEUTRAL_OWNER,
    );
    if (port) ownership[port.id] = f;
  }
  if (!hasLand) {
    const land = territories.find(
      (t) => t.kind === 'land' && ownership[t.id] !== f && ownership[t.id] !== NEUTRAL_OWNER,
    );
    if (land) ownership[land.id] = f;
  }
  void rng;
}

/** Give every navy an airfield when the map has enough; extras stay with whoever held them. */
function ensureAirbaseCoverage(
  territories: WorldState['territories'],
  ownership: OwnerId[],
  factionCount: number,
): void {
  const airs = territories.filter((t) => t.kind === 'airbase');
  if (airs.length === 0) return;
  const have = new Set<number>();
  for (const a of airs) {
    const o = ownership[a.id]!;
    if (o !== NEUTRAL_OWNER) have.add(o);
  }
  for (let f = 0; f < factionCount; f++) {
    if (have.has(f)) continue;
    const counts = new Array(factionCount).fill(0);
    for (const a of airs) {
      const o = ownership[a.id]!;
      if (o !== NEUTRAL_OWNER) counts[o]!++;
    }
    let donor = -1;
    let donorN = 1;
    for (let i = 0; i < factionCount; i++) {
      if (counts[i]! > donorN) {
        donorN = counts[i]!;
        donor = i;
      }
    }
    if (donor < 0) break;
    const gift = airs.find((t) => ownership[t.id] === donor);
    if (!gift) break;
    ownership[gift.id] = f as FactionId;
    counts[donor]!--;
    have.add(f);
  }
}

function spawnStartingForce(world: WorldState, rng: Rng, faction: FactionId): void {
  const ports = world.territories.filter(
    (t) => t.kind === 'port' && world.ownership[t.id] === faction,
  );
  const airs = world.territories.filter(
    (t) => t.kind === 'airbase' && world.ownership[t.id] === faction,
  );
  const lands = world.territories.filter(
    (t) => isLandKind(t.kind) && world.ownership[t.id] === faction,
  );
  const seas = world.territories.filter(
    (t) => t.kind === 'sea' && world.ownership[t.id] === faction,
  );
  const seaOnly = lands.length === 0;
  const port = ports[0] ?? lands[0] ?? seas[0];
  if (!port) return;

  // On single-island KOTH maps every navy starts at sea with a carrier and extra amphibs for beach landings.
  const seaKinds: UnitKind[] = seaOnly
    ? faction === 0
      ? ['carrier', 'cruiser', 'destroyer', 'destroyer', 'frigate', 'frigate', 'amphib', 'amphib', 'amphib']
      : ['carrier', 'cruiser', 'destroyer', 'frigate', 'frigate', 'amphib', 'amphib', 'amphib']
    : faction === 0
      ? ['cruiser', 'destroyer', 'destroyer', 'frigate', 'frigate', 'frigate', 'amphib', 'amphib']
      : ['destroyer', 'destroyer', 'frigate', 'frigate', 'amphib'];
  if (!seaOnly) {
    if (rng.chance(faction === 0 ? 0.85 : 0.65)) seaKinds.unshift('carrier');
    if (faction !== 0 && rng.chance(0.35)) seaKinds.push('cruiser');
  }

  const heading = seaOnly
    ? wrapBearing(port.dock.x, port.dock.y, MAP_W / 2, MAP_H / 2)
    : port.dockAngle;
  for (const kind of seaKinds) {
    const at = findSpawn(world, rng, kind, port.dock.x, port.dock.y, seaOnly ? 320 : 180);
    world.units.push(createUnit(world, rng, faction, kind, at.x, at.y, heading + rng.range(-0.5, 0.5)));
  }

  const air = airs[0] ?? port;
  const fighterCount = (faction === 0 ? 6 : 3) + (faction === 0 ? world.shopJetStock : 0);
  const base = airs[0] ? air.depot : port.dock;
  for (let i = 0; i < fighterCount; i++) {
    const at = findSpawn(world, rng, 'fighter', base.x, base.y, 180);
    world.units.push(
      createUnit(world, rng, faction, 'fighter', at.x, at.y, heading + (i % 2 ? 0.25 : -0.25)),
    );
  }

  if (!seaOnly) {
    const tankCount = faction === 0 ? 7 : 4;
    const landDepot = lands.find((t) => t.kind === 'land') ?? lands[0] ?? port;
    for (let i = 0; i < tankCount; i++) {
      const at = findSpawn(world, rng, 'tank', landDepot.depot.x, landDepot.depot.y, 90);
      world.units.push(createUnit(world, rng, faction, 'tank', at.x, at.y, rng.range(0, Math.PI * 2)));
    }
  }
}

/** Restore RNG from world seed field for deterministic stepping. */
export function rngFromWorld(world: WorldState): Rng {
  return new Rng(world.rngSeed);
}

/** Queue a deterministic world command to apply at the start of the next step. */
const pendingCmds: Array<{ unitId: number; cmd: WorldCmd }> = [];

export function queueWorldCmd(unitId: number, cmd: WorldCmd): void {
  pendingCmds.push({ unitId, cmd });
}

/** Extra human drivers for host-authoritative multiplayer. */
export interface RemoteHumanInput {
  /** Stable peer identifier so per-driver respawn state never collides on shared teams. */
  peerId?: string;
  faction: FactionId;
  /** Mutable control id for this human; updated by jump intents. */
  controlId: number;
  cmd: UnitCommand | null;
}

export interface StepOpts {
  remotes?: RemoteHumanInput[];
}

function driveHuman(
  world: WorldState,
  faction: FactionId,
  controlId: number,
  playerCmd: UnitCommand | null,
  rng: Rng,
  isLocal: boolean,
  driverKey: string,
  skip?: ReadonlySet<number>,
): number {
  let cmd = playerCmd ? clampCommand(playerCmd) : emptyCommand(controlId);
  let nextControl = controlId;
  const fac = world.factions[faction];
  world.driverKinds ??= {};
  const dState = (world.driverKinds[driverKey] ??= {});

  // Per-driver respawn redirect: only this specific driver consumes its own respawned unit.
  const redirectId = world.respawnRedirects?.[controlId];
  if (redirectId && redirectId > 0) {
    delete world.respawnRedirects![controlId];
    const fresh = world.units.find((u) => u.id === redirectId && u.alive && (!skip || !skip.has(u.id)));
    if (fresh) nextControl = fresh.id;
    if (fac && fac.respawnControlId === redirectId) fac.respawnControlId = 0;
  } else if (isLocal && fac?.respawnControlId) {
    const fresh = world.units.find((u) => u.id === fac.respawnControlId && u.alive && (!skip || !skip.has(u.id)));
    fac.respawnControlId = 0;
    if (fresh) nextControl = fresh.id;
  }
  // Never allow this driver to stay bound to a unit already claimed by another human.
  if (nextControl > 0 && skip?.has(nextControl)) {
    nextControl = 0;
  }
  const prevControl = controlId;
  if (cmd.jumpNext) {
    nextControl = cycleControl(world, faction, nextControl, 1, skip);
    world.events.push({ type: 'jump', x: 0, y: 0, unitId: nextControl, faction });
    const u = world.units.find((x) => x.id === nextControl);
    if (u) {
      u.controlLock = 0.15;
      transferAutodrive(world, faction, prevControl, u);
      if (isLocal) {
        world.message = `You're now controlling ${u.name}.`;
        world.messageT = 2;
      }
    }
  } else if (cmd.jumpPrev) {
    nextControl = cycleControl(world, faction, nextControl, -1, skip);
    world.events.push({ type: 'jump', x: 0, y: 0, unitId: nextControl, faction });
    const u = world.units.find((x) => x.id === nextControl);
    if (u) {
      u.controlLock = 0.15;
      transferAutodrive(world, faction, prevControl, u);
      if (isLocal) {
        world.message = `You're now controlling ${u.name}.`;
        world.messageT = 2;
      }
    }
  } else if (cmd.jumpId > 0) {
    const target = world.units.find((u) => u.id === cmd.jumpId && u.alive && u.faction === faction && (!skip || !skip.has(u.id)));
    if (target) {
      nextControl = target.id;
      target.controlLock = 0.15;
      transferAutodrive(world, faction, prevControl, target);
      world.events.push({
        type: 'jump',
        x: target.x,
        y: target.y,
        unitId: target.id,
        faction,
      });
      if (isLocal) {
        world.message = `You're now controlling ${target.name}.`;
        world.messageT = 2;
      }
    }
  }

  let controlled = world.units.find((u) => u.id === nextControl && u.alive && (!skip || !skip.has(u.id)));
  if (!controlled) {
    // Remember what THIS driver was driving so respawn brings back their own unit kind.
    const lastKind = dState.driven ?? (isLocal ? fac?.drivenKind : undefined);
    if (lastKind) {
      dState.respawn = lastKind;
      if (isLocal && fac) fac.respawnKind = lastKind;
    }
    // Strictly exclude units claimed by other humans so two players never share controls.
    nextControl = cycleControl(world, faction, 0, 1, skip, Boolean(skip && skip.size > 0));
    controlled = world.units.find((u) => u.id === nextControl && u.alive);
    if (!controlled && skip && skip.size > 0 && fac?.alive) {
      // Every existing friendly unit is already driven by another human on this team:
      // roll out a dedicated replacement hull so controls are never shared.
      const fallbackKind: UnitKind = lastKind && lastKind !== 'soldier' ? lastKind : 'destroyer';
      const baseTerr =
        world.territories.find((t) => t.kind === 'port' && world.ownership[t.id] === faction) ??
        world.territories.find((t) => isLandKind(t.kind) && world.ownership[t.id] === faction) ??
        world.territories.find((t) => world.ownership[t.id] === faction);
      if (baseTerr) {
        const anchor = fallbackKind === 'tank' ? baseTerr.depot : baseTerr.dock;
        const spot = findSpawn(world, rng, fallbackKind, anchor.x, anchor.y, 140);
        const fresh = createUnit(world, rng, faction, fallbackKind, spot.x, spot.y, baseTerr.dockAngle);
        world.units.push(fresh);
        controlled = fresh;
        nextControl = fresh.id;
      }
    }
    if (controlled) transferAutodrive(world, faction, prevControl, controlled);
    else clearAutodriveIfNoUnits(world, faction);
  }

  if (controlled && controlled.kind !== 'soldier') {
    dState.driven = controlled.kind;
    if (isLocal && fac) fac.drivenKind = controlled.kind;
  }
  if (controlled) {
    const auto = autodriveCommand(world, controlled);
    if (auto) {
      cmd = {
        ...cmd,
        unitId: controlled.id,
        throttle: auto.throttle,
        steer: auto.steer,
        aimX: auto.aimX,
        aimY: auto.aimY,
        fire: auto.fire || cmd.fire,
        interact: (auto as { interact?: boolean }).interact || cmd.interact,
      };
    } else {
      cmd = { ...cmd, unitId: controlled.id };
    }
    applyEmbarkCommand(world, controlled, cmd, rng);
    applyUnitCommand(world, controlled, cmd);
    if (cmd.fire) tryFire(world, controlled, cmd.aimX, cmd.aimY);
    if (cmd.seeker) tryFireSeeker(world, controlled);
  }
  return nextControl;
}

export function stepWorld(
  world: WorldState,
  playerCmd: UnitCommand | null,
  opts?: StepOpts,
): void {
  if (world.phase !== 'playing') return;

  const rng = new Rng(world.rngSeed);
  world.events.length = 0;

  // Host-style: apply world commands before unit movement
  while (pendingCmds.length) {
    const c = pendingCmds.shift()!;
    applyWorldCmd(world, c.unitId, c.cmd, rng);
  }

  // Rebuild after world cmds and before human fire so tryFire / nearestEnemy see new units.
  getSpatialHash().rebuild(world.units);

  // Build a conflict-free ownership set so two humans can never claim or un-skip the same unit.
  const liveIds = new Set<number>();
  for (const u of world.units) if (u.alive) liveIds.add(u.id);

  const remotes = opts?.remotes ?? [];
  // Pre-seed remote live controls excluding the host's own live controlId.
  const hostLive = world.controlId > 0 && liveIds.has(world.controlId) ? world.controlId : 0;
  const skipForHost = new Set<number>();
  for (const r of remotes) {
    if (r.controlId > 0 && r.controlId !== hostLive && liveIds.has(r.controlId)) {
      skipForHost.add(r.controlId);
    }
  }

  const unitToDriver: Record<number, string> = {};
  const finalClaimed = new Set<number>();

  world.controlId = driveHuman(
    world,
    world.playerFaction,
    world.controlId,
    playerCmd,
    rng,
    true,
    'local',
    skipForHost,
  );
  if (world.controlId > 0) {
    finalClaimed.add(world.controlId);
    unitToDriver[world.controlId] = 'local';
  }

  for (let i = 0; i < remotes.length; i++) {
    const remote = remotes[i]!;
    const key = remote.peerId ?? `remote-${i}`;
    const skipForRemote = new Set<number>(finalClaimed);
    for (let j = i + 1; j < remotes.length; j++) {
      const other = remotes[j]!;
      if (other.controlId > 0 && other.controlId !== remote.controlId && liveIds.has(other.controlId)) {
        skipForRemote.add(other.controlId);
      }
    }
    remote.controlId = driveHuman(
      world,
      remote.faction,
      remote.controlId,
      remote.cmd,
      rng,
      false,
      key,
      skipForRemote,
    );
    if (remote.controlId > 0) {
      finalClaimed.add(remote.controlId);
      unitToDriver[remote.controlId] = key;
    }
  }
  world.unitToDriver = unitToDriver;
  const skip = finalClaimed;

  tickAi(
    world,
    rng,
    (u, c) => {
      if (u.ghost) return;
      if (u.freezeTimer > 0) return;
      applyEmbarkCommand(world, u, c, rng);
      applyUnitCommand(world, u, c);
    },
    skip,
  );

  separateUnits(world); // rebuilds spatial hash after movement
  tickEmbark(world, rng);
  tickDockedShips(world);
  tickSeekerReloads(world);
  tickSupply(world);
  tickLandings(world, rng);
  // Landed tanks must be in the hash before projectile queries this tick.
  getSpatialHash().rebuild(world.units);
  const aliveBefore = world.units.filter((u) => u.alive && (u.kind === 'fighter' || u.kind === 'tank'));
  tickAa(world, rng);
  tickCarrierCiws(world, rng);
  tickProjectiles(world, rng);
  tickBingoDitch(world, rng);
  tickTankSink(world, rng);
  tickBuilds(world, rng);
  stepPowers(world, rng);
  // After powers so mine / aura losses also queue rebuilds.
  noteLosses(world, aliveBefore);
  tickEffects(world);
  tickIslandUpgrades(world, rng);
  stepMapEvents(world, rng);
  tickTerritory(world, rng);
  tickTreaties(world, rng, DT);
  tickHiddenGoals(world, rng);
  checkVictory(world, rng);

  if (world.messageT > 0) world.messageT -= DT;

  world.tick++;
  world.time += DT;
  world.rngSeed = rng.seed();
}

function tickProjectiles(world: WorldState, rng: Rng): void {
  for (const p of world.projectiles) {
    // Homing steer
    if (p.kind === 'seeker') {
      steerSeeker(world, p, rng);
    } else if (p.homing && p.targetId) {
      const t = world.units.find((u) => u.id === p.targetId && u.alive && !u.ghost);
      if (t) {
        const want = wrapBearing(p.x, p.y, t.x, t.y);
        const cur = Math.atan2(p.vy, p.vx);
        let da = angleDiff(cur, want);
        da = clamp(da, -p.turnRate * DT, p.turnRate * DT);
        const sp = Math.hypot(p.vx, p.vy) || 1;
        const na = cur + da;
        p.vx = Math.cos(na) * sp;
        p.vy = Math.sin(na) * sp;
      }
    }
    // Path around islands: soft push when heading into land
    if (p.pathing && landAt(world.territories, p.x + p.vx * DT * 3, p.y + p.vy * DT * 3)) {
      const a = Math.atan2(p.vy, p.vx) + 0.7;
      const sp = Math.hypot(p.vx, p.vy) || 1;
      p.vx = Math.cos(a) * sp;
      p.vy = Math.sin(a) * sp;
    }

    const next = wrapPos(p.x + p.vx * DT, p.y + p.vy * DT);
    p.x = next.x;
    p.y = next.y;
    p.life -= DT;

    if (p.kind === 'icbm' && p.life <= 0.05) {
      const blast = p.blast || 90;
      world.effects.push({
        id: world.nextId++,
        kind: 'explosion',
        x: p.x,
        y: p.y,
        angle: 0,
        life: 1.1,
        maxLife: 1.1,
        scale: 2.2,
        faction: p.faction,
      });
      for (const u of world.units) {
        if (projectileSkipsUnit(world, p, u)) continue;
        if (dist(p.x, p.y, u.x, u.y) > blast) continue;
        damageUnit(world, u, p.damage, p.ownerId, 5, rng, p.ownerBranch);
      }
      p.life = 0;
      continue;
    }

    if (p.life <= 0) {
      world.effects.push({
        id: world.nextId++,
        kind: landAt(world.territories, p.x, p.y) ? 'dust' : 'splash',
        x: p.x,
        y: p.y,
        angle: rng.range(0, Math.PI * 2),
        life: 0.7,
        maxLife: 0.7,
        scale: p.kind === 'missile' || p.kind === 'homing' ? 0.8 : 1.2,
        faction: p.faction,
      });
      continue;
    }

    // Carrier 55 × /size 3 + hit pad 6 ≈ 171; keep headroom for shop growth.
    getSpatialHash().queryRadius(p.x, p.y, 200, projectileHitScratch);
    projectileHitScratch.sort((a, b) => a.id - b.id);
    for (const u of projectileHitScratch) {
      if (projectileSkipsUnit(world, p, u)) continue;
      const st = effectiveStats(u, world.shopHoming, world.shopPathing);
      const r = st.radius + 6;
      if (dist(p.x, p.y, u.x, u.y) >= r) continue;
      const weapon = p.kind === 'homing' || p.kind === 'missile' ? 2 : 1;
      const before = u.hp;
      damageUnit(world, u, p.damage, p.ownerId, weapon, rng, p.ownerBranch);
      if (u.hp < before || !u.alive) {
        p.life = 0;
        world.effects.push({
          id: world.nextId++,
          kind: 'hit',
          x: p.x,
          y: p.y,
          angle: Math.atan2(p.vy, p.vx),
          life: 0.28,
          maxLife: 0.28,
          scale: 1.2,
          faction: p.faction,
        });
        break;
      }
    }
  }
  world.projectiles = world.projectiles.filter((p) => p.life > 0);
  world.units = world.units.filter((u) => u.alive);
}

function tickEffects(world: WorldState): void {
  for (const e of world.effects) {
    e.life -= DT;
  }
  world.effects = world.effects.filter((e) => e.life > 0);
}

export function getControlled(world: WorldState) {
  return world.units.find((u) => u.id === world.controlId && u.alive) ?? null;
}

export function territoryShare(world: WorldState, faction: FactionId): number {
  return countOwned(world, faction) / Math.max(1, world.territories.length);
}

export function summarizeFactions(world: WorldState) {
  return world.factions.map((f) => ({
    id: f.id,
    name: factionDisplayName(world, f.id),
    color: f.color,
    treasury: f.treasury,
    territories: countOwned(world, f.id),
    units: world.units.filter((u) => {
      if (!u.alive || u.faction !== f.id) return false;
      // Neutral island defenders wear a navy tint for art but do not count as that navy.
      if (u.kind === 'soldier' && world.ownership[u.homeTerritory] === NEUTRAL_OWNER) return false;
      return true;
    }).length,
    alive: f.alive,
    isPlayer: f.isPlayer,
  }));
}
