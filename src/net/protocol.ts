/**
 * Versioned, compact multiplayer protocol for Bluewater Command.
 *
 * Transport is undecided at the app layer: WebRTC data channels (preferred)
 * or Supabase Realtime relay (fallback) both carry these messages.
 * Territory ownership is event/delta driven — not resent in every unit snapshot.
 */

import type { CommandTuple } from '../sim/commands';
import type {
  DifficultyId,
  FactionId,
  FactionMatchStats,
  GameModeId,
  GamePhase,
  HiddenGoal,
  SimEvent,
  UnitKind,
  WorldState,
} from '../sim/types';
import { upgradeBitmask } from '../sim/islandUpgrades';
import { hiddenGoalsForPeer } from '../sim/hiddenGoals';

/** Bump when snapshot layout or channel semantics change. */
export const PROTOCOL_VERSION = 10 as const;

/** Signaling / data-channel label namespace. */
export const CHANNEL = {
  /** Reliable ordered: joins, handoff, territory deltas, edge inputs, world commands. */
  control: 'bwc-control-v1',
  /** Unreliable low-latency game ticks (WebRTC unordered maxRetransmits:0); relay may be ordered. */
  game: 'bwc-game-v1',
} as const;

export type PeerRole = 'host' | 'client';

/** Unit physics blob — fast path, no territory ownership. */
export type UnitTuple = [
  id: number,
  faction: number,
  kind: number, // UnitKind code
  x: number,
  y: number,
  vx: number,
  vy: number,
  angleCenti: number,
  turretCenti: number,
  hp: number,
  maxHp: number,
  reloadCenti: number,
  fuelCenti: number,
  flags: number, // bit0 alive, bit1 godMode, bit2 autoDrive, bit3 angel, bit4 ghost
  cargo?: number,
  /** Carrier / ship host id while parked or embarked; 0 = free. */
  embarkedOn?: number,
  /** Takeoff boost or landing progress centiseconds (fighters). */
  boostCenti?: number,
  /** Island runway territory id while parked, or -1. */
  runwayId?: number,
  /** Enemy units destroyed by this unit since it spawned (kill scaling). */
  kills?: number,
  /** Fighter service upgrade level (completed land-and-takeoff cycles). */
  vetLevel?: number,
  /** Fighter extra fuel seconds from service upgrades, in centiseconds. */
  vetFuelCenti?: number,
  /** Docked ship berth code: 0 under way, territory id + 1, or -carrier id. */
  shipDock?: number,
  /** Heat seekers left on a fighter. */
  seekers?: number,
];

export type ProjectileTuple = [
  id: number,
  ownerId: number,
  faction: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  lifeCenti: number,
  damage: number,
  kind: number,
];

export type FactionTuple = [
  id: number,
  treasury: number,
  alive: number,
  isPlayer: number,
  /** bit0 sticky autoDrive intent */
  flags: number,
  /** Autodrive ICBM launches not yet paid for by the owning player. */
  icbmAutoUsed?: number,
];

/** Compact sim event for client effects, audio and kill counter. */
export type NetEventTuple = [
  kindCode: number, // 0 fire, 1 hit, 2 kill, 3 capture, 4 splash, 5 jump
  x: number,
  y: number,
  unitId: number,
  faction: number, // -1 if none
  otherId: number, // 0 if none
];

/** Full join / host-handoff snapshot. Territory ownership sent once here, then deltas. */
export interface SnapshotMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'snapshot';
  tick: number;
  timeCenti: number;
  phase: GamePhase;
  seed: number;
  difficulty: DifficultyId;
  /** Game mode chosen by the host. Missing means standard. */
  mode?: GameModeId;
  /** Theater map id chosen by the host so clients build the exact same map. */
  mapId?: string;
  playerFaction: FactionId;
  controlId: number;
  nextId: number;
  incomeCenti: number;
  winner: number; // -1 none
  ownership: number[]; // FactionId per territory (-1 = neutral)
  factions: FactionTuple[];
  units: UnitTuple[];
  projectiles: ProjectileTuple[];
  controlIds: number[]; // legacy fallback
  /** Explicit peerId -> controlled unitId map (works for shared-team co-op). */
  peerControls?: Record<string, number>;
  /**
   * Runtime land edits (grown coasts + new cays). Empty when the theater is still stock.
   * Each patch: [id, kindCode, income, bornAtCenti, growthCount, polyDoubles...]
   * kindCode: 0 land, 1 port, 2 airbase (sea never patched).
   */
  landPatches?: number[][];
  materials?: number[]; // sand, rock, metal, concrete, water
  builtIslands?: number;
  /** Active treaties as flat [a, b, ...] pairs. */
  treaties?: number[];
  /** Open treaty offers as flat [from, to, timeCenti, ...]. */
  treatyOffers?: number[];
  /** Mode progress: [hillId, wave, ...hillHold centiseconds, ...scores]. */
  modeState?: number[];
  keyIslands?: number[];
  supplies?: number[][];
  islandUpgrades?: number[];
  storms?: number[][];
  pirates?: number[][];
  richIsland?: number[] | null;
  supplyShares?: number[];
  dealOffers?: number[][];
  hiddenGoals?: Partial<Record<FactionId, HiddenGoal[]>>;
  matchStats?: FactionMatchStats[];
}

/** Periodic host broadcast — true delta (only changed units and newly spawned projectiles). */
export interface DeltaMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'delta';
  tick: number;
  timeCenti: number;
  units: UnitTuple[];
  projectiles: ProjectileTuple[];
  removedUnits?: number[];
  removedProjectiles?: number[];
  controlId?: number;
  /** Updated peerId -> controlled unitId map when any human's controlled unit changed. */
  peerControls?: Record<string, number>;
  /** Flat pairs [territoryId, newOwnerId, ...] when any island changed hands. */
  ownershipPatch?: number[];
  /** Periodic faction treasury / alive / isPlayer sync. */
  factions?: FactionTuple[];
  phase?: GamePhase;
  winner?: number;
  /** Compact combat/capture events since last delta for client VFX & audio. */
  events?: NetEventTuple[];
  mode?: GameModeId;
  /** Active treaties as flat [a, b, ...] pairs. */
  treaties?: number[];
  /** Open treaty offers as flat [from, to, timeCenti, ...]. */
  treatyOffers?: number[];
  /** Mode progress: [hillId, wave, ...hillHold centiseconds, ...scores]. */
  modeState?: number[];
  keyIslands?: number[];
  supplies?: number[][];
  islandUpgrades?: number[];
  storms?: number[][];
  pirates?: number[][];
  richIsland?: number[] | null;
  supplyShares?: number[];
  dealOffers?: number[][];
  hiddenGoals?: Partial<Record<FactionId, HiddenGoal[]>>;
  matchStats?: FactionMatchStats[];
}

export type TerritoryEventKind = 'capture' | 'income' | 'spawn' | 'eliminated' | 'win';

export interface TerritoryEventMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'territory';
  tick: number;
  ev: TerritoryEventKind;
  territoryId?: number;
  faction?: FactionId;
  value?: number;
  /** Ownership patch: [territoryId, factionId] pairs. */
  patch?: number[];
}

export interface InputMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'input';
  tick: number;
  peerId: string;
  cmd: CommandTuple;
}

export interface HelloMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'hello';
  peerId: string;
  name: string;
  protocol: typeof PROTOCOL_VERSION;
}

export interface WelcomeMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'welcome';
  peerId: string;
  role: PeerRole;
  hostId: string;
}

export interface HandoffMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'handoff';
  newHostId: string;
  snapshot: SnapshotMsg;
}

export interface PingMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'ping' | 'pong';
  t: number;
}

export interface LobbyMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'lobby';
  hostId: string;
  room: string;
  phase: 'lobby' | 'starting' | 'playing';
  difficulty: DifficultyId;
  seed: number;
  startsAt: number;
  cheats: boolean;
  allHumansOneTeam?: boolean;
  mode?: GameModeId;
  seats: Array<{ peerId: string; name: string; faction: FactionId; ready: boolean }>;
}

export interface StartMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'start';
  seed: number;
  difficulty: DifficultyId;
  cheats: boolean;
  allHumansOneTeam?: boolean;
  mode?: GameModeId;
  /** Theater map id chosen by the host. */
  mapId?: string;
  /** peerId → faction */
  assignments: Array<[string, FactionId]>;
  snapshot: SnapshotMsg;
}

export interface AssignMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'assign';
  peerId: string;
  faction: FactionId;
  controlId: number;
}

export interface WorldCmdMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'worldcmd';
  peerId: string;
  unitId: number;
  /** encodeCommand wire text. */
  wire: string;
}

export interface ReadyMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'ready';
  peerId: string;
  ready: boolean;
}

export interface CheatsMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'cheats';
  enabled: boolean;
}

export interface TeamModeMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'teamMode';
  allHumansOneTeam: boolean;
}

export interface GameModeMsg {
  v: typeof PROTOCOL_VERSION;
  kind: 'gameMode';
  mode: GameModeId;
}

export type NetMessage =
  | SnapshotMsg
  | DeltaMsg
  | TerritoryEventMsg
  | InputMsg
  | HelloMsg
  | WelcomeMsg
  | HandoffMsg
  | PingMsg
  | LobbyMsg
  | StartMsg
  | AssignMsg
  | WorldCmdMsg
  | ReadyMsg
  | CheatsMsg
  | TeamModeMsg
  | GameModeMsg;

const UNIT_KINDS: UnitKind[] = [
  'destroyer',
  'frigate',
  'cruiser',
  'carrier',
  'amphib',
  'fighter',
  'tank',
  'soldier',
];

const PROJ_KINDS = ['shell', 'missile', 'cannon', 'bomb', 'homing', 'icbm', 'seeker'] as const;

const NET_EVENT_KINDS = ['fire', 'hit', 'kill', 'capture', 'splash', 'jump'] as const;

export function eventToTuple(ev: SimEvent): NetEventTuple | null {
  const code = (NET_EVENT_KINDS as readonly string[]).indexOf(ev.type);
  if (code < 0) return null;
  return [
    code,
    Math.round(ev.x),
    Math.round(ev.y),
    ev.unitId ?? 0,
    ev.faction ?? -1,
    ev.otherId ?? 0,
  ];
}

export function eventFromTuple(t: NetEventTuple): SimEvent {
  const type = NET_EVENT_KINDS[t[0] | 0] ?? 'hit';
  return {
    type,
    x: t[1],
    y: t[2],
    unitId: t[3] || undefined,
    faction: t[4] >= 0 ? (t[4] as FactionId) : undefined,
    otherId: t[5] || undefined,
  };
}

export function unitKindCode(k: UnitKind): number {
  const i = UNIT_KINDS.indexOf(k);
  return i < 0 ? 0 : i;
}

export function unitKindFromCode(c: number): UnitKind {
  return UNIT_KINDS[c | 0] ?? 'frigate';
}

export function projKindCode(k: (typeof PROJ_KINDS)[number]): number {
  const i = PROJ_KINDS.indexOf(k);
  return i < 0 ? 0 : i;
}

const q1 = (v: number): number => Math.round(v * 10) / 10;
const centi = (v: number): number => Math.round(v * 100);

export function unitToTuple(u: WorldState['units'][number]): UnitTuple {
  // Tanks piggy-back sink remaining on the fuel slot so clients can fade/tilt.
  const fuelOrSink = u.kind === 'tank' && u.sinkTimer > 0 ? u.sinkTimer : u.fuel;
  let flags = u.alive ? 1 : 0;
  if (u.godMode) flags |= 2;
  if (u.autoDrive) flags |= 4;
  if (u.angel) flags |= 8;
  if (u.ghost) flags |= 16;
  // Fighters: takeoff boost is offset by +10 so it never collides with 0..1 landing progress.
  let boost = 0;
  if (u.kind === 'fighter') {
    if (u.takeoffBoost > 0) boost = u.takeoffBoost + 10;
    else if (u.embarkedOn <= 0) boost = u.landingProgress;
  }
  const t: UnitTuple = [
    u.id,
    u.faction,
    unitKindCode(u.kind),
    q1(u.x),
    q1(u.y),
    q1(u.vx),
    q1(u.vy),
    centi(u.angle),
    centi(u.turret),
    Math.round(u.hp),
    Math.round(u.maxHp),
    centi(u.reload),
    centi(fuelOrSink),
    flags,
    Math.round(u.cargo) | 0,
    u.embarkedOn | 0,
    centi(boost),
    u.runwayId ?? -1,
    u.kills | 0,
    u.kind === 'fighter' ? u.vetLevel || 0 : 0,
    u.kind === 'fighter' ? centi(u.vetFuel || 0) : 0,
    u.branch === 'sea' ? u.shipDock || 0 : 0,
    u.kind === 'fighter' ? u.seekers || 0 : 0,
  ];
  // Trim trailing default fields (0, or -1 for runwayId at index 17) to keep packets compact.
  while (t.length > 14) {
    const idx = t.length - 1;
    const def = idx === 17 ? -1 : 0;
    if (t[idx] === def) t.pop();
    else break;
  }
  return t;
}

export function projectileToTuple(p: WorldState['projectiles'][number]): ProjectileTuple {
  return [
    p.id,
    p.ownerId,
    p.faction,
    q1(p.x),
    q1(p.y),
    q1(p.vx),
    q1(p.vy),
    centi(p.life),
    Math.round(p.damage),
    projKindCode(p.kind),
  ];
}

const KIND_CODE: Record<string, number> = { land: 0, port: 1, airbase: 2 };

function landPatchesFromWorld(world: WorldState): number[][] {
  const out: number[][] = [];
  for (const t of world.territories) {
    if (t.kind === 'sea') continue;
    if ((t.growthCount ?? 0) <= 0 && (t.bornAt ?? 0) <= 0) continue;
    const row: number[] = [
      t.id,
      KIND_CODE[t.kind] ?? 0,
      t.income,
      centi(t.bornAt ?? 0),
      t.growthCount ?? 0,
    ];
    for (const p of t.poly) {
      row.push(q1(p.x), q1(p.y));
    }
    out.push(row);
  }
  for (const t of world.territories) {
    if (t.kind === 'sea') continue;
    if (t.id < 61) continue;
    if (out.some((r) => r[0] === t.id)) continue;
    const row: number[] = [t.id, KIND_CODE[t.kind] ?? 0, t.income, centi(t.bornAt ?? 0), t.growthCount ?? 0];
    for (const p of t.poly) row.push(q1(p.x), q1(p.y));
    out.push(row);
  }
  return out;
}

export function worldToSnapshot(
  world: WorldState,
  controlIds: number[] = [],
  peerControls?: Record<string, number>,
  forFaction?: FactionId,
): SnapshotMsg {
  const patches = landPatchesFromWorld(world);
  return {
    v: PROTOCOL_VERSION,
    kind: 'snapshot',
    tick: world.tick,
    timeCenti: centi(world.time),
    phase: world.phase,
    seed: world.config.seed,
    difficulty: world.config.difficulty,
    mode: world.config.mode ?? 'standard',
    mapId: world.config.mapId,
    playerFaction: world.playerFaction,
    controlId: world.controlId,
    nextId: world.nextId,
    incomeCenti: centi(world.incomeTimer),
    winner: world.winner ?? -1,
    ownership: world.ownership.slice(),
    factions: world.factions.map((f) => [
      f.id,
      Math.round(f.treasury),
      f.alive ? 1 : 0,
      f.isPlayer ? 1 : 0,
      f.autoDrive ? 1 : 0,
      // Autodrive ICBM launches the owning player still has to pay for.
      f.icbmAutoUsed || 0,
    ]),
    units: world.units.filter((u) => u.alive).map(unitToTuple),
    projectiles: world.projectiles.map(projectileToTuple),
    controlIds: controlIds.length ? controlIds : [world.controlId],
    peerControls,
    landPatches: patches.length ? patches : undefined,
    materials: [
      world.materials.sand,
      world.materials.rock,
      world.materials.metal,
      world.materials.concrete,
      world.materials.water,
    ],
    builtIslands: world.builtIslands,
    ...modeTreatyFields(world),
    ...eventsExtrasFields(world, forFaction, true),
  };
}

const SUPPLY_KINDS = ['supply', 'ammo', 'repair', 'coins'] as const;

export function eventsExtrasFields(
  world: WorldState,
  forFaction?: FactionId,
  includeStats = false,
): {
  supplies?: number[][];
  islandUpgrades?: number[];
  storms?: number[][];
  pirates?: number[][];
  richIsland?: number[] | null;
  supplyShares?: number[];
  dealOffers?: number[][];
  hiddenGoals?: Partial<Record<FactionId, HiddenGoal[]>>;
  matchStats?: FactionMatchStats[];
} {
  const supplies = world.supplies
    .filter((s) => s.alive)
    .map((s) => [
      s.id,
      Math.round(s.x),
      Math.round(s.y),
      Math.max(0, SUPPLY_KINDS.indexOf(s.kind)),
      Math.round(s.value),
      s.territoryId ?? -1,
      centi(s.chute ?? 1),
    ]);

  const islandUpgrades: number[] = [];
  if (world.islandUpgrades) {
    for (const k of Object.keys(world.islandUpgrades)) {
      const tid = Number(k);
      const mask = upgradeBitmask(world.islandUpgrades[tid]);
      if (mask > 0) islandUpgrades.push(tid, mask);
    }
  }

  const storms = (world.storms ?? []).map((s) => [
    s.id,
    Math.round(s.x),
    Math.round(s.y),
    Math.round(s.radius),
    q1(s.vx),
    q1(s.vy),
    centi(s.flash),
    s.spin,
  ]);

  const pirates = (world.pirates ?? [])
    .filter((p) => p.alive)
    .map((p) => [
      p.id,
      q1(p.x),
      q1(p.y),
      q1(p.vx),
      q1(p.vy),
      centi(p.angle),
      Math.round(p.hp),
      Math.round(p.maxHp),
    ]);

  const richIsland = world.richIsland
    ? [world.richIsland.territoryId, centi(world.richIsland.expiresAt), world.richIsland.claimedBy]
    : null;

  const supplyShares = (world.treaties?.supplyShares ?? []).flatMap((d) => [d.from, d.to, d.percent]);

  const dealOffers = (world.treaties?.dealOffers ?? []).map((o) => [
    o.id,
    o.kind === 'shareSupply' ? 1 : 0,
    o.from,
    o.to,
    o.giveTerritoryId ?? -1,
    o.wantTerritoryId ?? -1,
    o.percent ?? 0,
  ]);

  const hiddenGoals =
    forFaction !== undefined
      ? hiddenGoalsForPeer(world, forFaction)
      : world.hiddenGoals;

  return {
    supplies,
    islandUpgrades,
    storms,
    pirates,
    richIsland,
    supplyShares,
    dealOffers,
    hiddenGoals,
    matchStats: includeStats || world.phase === 'victory' || world.phase === 'defeat' ? world.matchStats : undefined,
  };
}

/** Treaty and mode progress fields shared by snapshots and deltas. */
export function modeTreatyFields(world: WorldState): {
  treaties?: number[];
  treatyOffers?: number[];
  modeState?: number[];
  keyIslands?: number[];
} {
  const t = world.treaties;
  const ms = world.modeState;
  return {
    treaties: t ? t.active.flat() : [],
    treatyOffers: t ? t.offers.flatMap((o) => [o[0], o[1], centi(o[2])]) : [],
    modeState: ms
      ? [ms.hillId, ms.wave, ...ms.hillHold.map(centi), ...ms.scores.map((v) => Math.round(v))]
      : undefined,
    keyIslands: ms && ms.keyIslands.length ? ms.keyIslands.slice() : undefined,
  };
}

export function encodeMessage(msg: NetMessage): string {
  return JSON.stringify(msg);
}

export function decodeMessage(raw: string): NetMessage | null {
  try {
    const m = JSON.parse(raw) as NetMessage;
    if (!m || m.v !== PROTOCOL_VERSION || typeof m.kind !== 'string') return null;
    return m;
  } catch {
    return null;
  }
}
