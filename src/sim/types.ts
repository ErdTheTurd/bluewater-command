export type FactionId = 0 | 1 | 2 | 3 | 4 | 5;

export type TreatyAction = 'offer' | 'accept' | 'decline' | 'break';

/** Territory owner: a navy, or -1 for unowned neutral land. */
export type OwnerId = FactionId | -1;

export type Branch = 'sea' | 'air' | 'land';

export type UnitKind =
  | 'destroyer'
  | 'frigate'
  | 'cruiser'
  | 'carrier'
  | 'amphib'
  | 'fighter'
  | 'tank'
  | 'soldier';

export type TerritoryKind = 'land' | 'sea' | 'port' | 'airbase';

/** Construction materials stocked for coastline work and new islands. */
export type MaterialKind = 'sand' | 'rock' | 'metal' | 'concrete' | 'water';

export interface MaterialStock {
  sand: number;
  rock: number;
  metal: number;
  concrete: number;
  water: number;
}

export type DifficultyId = 'calm' | 'light' | 'patrol' | 'fleet' | 'war' | 'fierce' | 'brutal';

export type GameModeId =
  | 'standard'
  | 'roman'
  | 'lastfleet'
  | 'keyislands'
  | 'scorerace'
  | 'kinghill'
  | 'survival'
  | 'allies';

export type GamePhase = 'menu' | 'playing' | 'paused' | 'victory' | 'defeat';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TerritoryDef {
  id: number;
  name: string;
  kind: TerritoryKind;
  /** Convex-ish polygon in world coords. */
  poly: Vec2[];
  neighbors: number[];
  income: number;
  /** Land spawn point for tanks and the anchor for facilities. */
  depot: Vec2;
  /** Open-water spawn point for ships (ports and coasts); equals depot for sea zones. */
  dock: Vec2;
  /** Point on the shoreline the dock faces (pier root). */
  quay: Vec2;
  /** Outward heading from island to dock, radians. */
  dockAngle: number;
  /** Runway / main axis heading for airbases, radians. */
  axis: number;
  /** True when this island has a paved strip jets can park on. */
  hasRunway: boolean;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  /**
   * World time when this coast was created or last grown (0 = original theater).
   * Used so young fill can sprout trees over time.
   */
  bornAt: number;
  /** How many times this coast has been extended in the match. */
  growthCount: number;
}

export interface FactionState {
  id: FactionId;
  name: string;
  color: string;
  ink: string;
  treasury: number;
  alive: boolean;
  isPlayer: boolean;
  /**
   * Sticky autodrive intent for this navy. Survives unit jumps and rebuilds
   * until the player turns it off or the faction has no units left.
   */
  autoDrive: boolean;
  /** Kind of unit this faction's human driver last drove while it was alive. */
  drivenKind?: UnitKind;
  /** Set when the driven unit was destroyed; the next spawn brings this kind back. */
  respawnKind?: UnitKind | null;
  /** Control id handed to this faction's driver after a respawn made a new unit. */
  respawnControlId?: number;
  /** Stored ICBM launches this navy's human reported, for autodrive jet strikes. */
  icbmStock?: number;
  /** This navy's human reported god mode, which makes autodrive strikes unlimited. */
  icbmGod?: boolean;
  /** Autodrive launches not yet paid for by the owning player. */
  icbmAutoUsed?: number;
  /** World time before which this navy's autodrive jets will not launch again. */
  icbmAutoReadyAt?: number;
}

export interface UnitState {
  id: number;
  faction: FactionId;
  kind: UnitKind;
  branch: Branch;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Hull / nose heading. */
  angle: number;
  /** Tank turret aim; unused for other branches. */
  turret: number;
  hp: number;
  maxHp: number;
  reload: number;
  /**
   * Amphib abstract invasion berths, or live count of embarked tanks / parked jets
   * maintained by the embark pass (carriers and freighters).
   */
  cargo: number;
  /**
   * Host unit id when a jet is parked on a carrier deck or a tank is aboard a ship.
   * 0 means free / airborne / ashore.
   */
  embarkedOn: number;
  /**
   * Territory id of the island runway this jet is parked on, or -1 when free.
   * Mutually exclusive with embarkedOn for fighters.
   */
  runwayId: number;
  /**
   * Docked ship berth: 0 = under way, positive = territory id + 1, negative = -carrier id.
   */
  shipDock: number;
  /** Heat-seeking missiles left on this jet. */
  seekers: number;
  maxSeekers: number;
  seekerReload: number;
  /** Seconds before an unloaded tank may board a docked ship again. */
  boardBlock: number;
  /** Berth position a docked ship is held at. */
  dockAnchorX: number;
  dockAnchorY: number;
  dockAnchorSet: boolean;
  /** Seconds of forward throttle held, for ship acceleration spool-up. */
  throttleHold: number;
  /** Seconds this jet has flown since its last takeoff or spawn (service upgrades). */
  sortieTime: number;
  /** Completed land-then-takeoff cycles that earned upgrades. */
  vetLevel: number;
  /** Accumulated engine speed bonus as a fraction (0.008 = +0.8%). */
  vetSpeed: number;
  /** Accumulated turn rate bonus as a fraction. */
  vetTurn: number;
  /** Accumulated extra max hull from service upgrades. */
  vetHull: number;
  /** Accumulated extra missile capacity from service upgrades. */
  vetAmmo: number;
  /** Accumulated extra fuel seconds from service upgrades. */
  vetFuel: number;
  /** Seconds of takeoff speed left after leaving a friendly carrier or runway. */
  takeoffBoost: number;
  /**
   * 0 = flying free. While lining up on a friendly deck or runway this climbs
   * toward 1, then the jet parks. Unused for other kinds.
   */
  landingProgress: number;
  /**
   * While landingProgress > 0: positive = carrier unit id, negative = -(territoryId+1).
   * 0 when not on approach.
   */
  landingPad: number;
  /** Seconds until next AI decision. */
  aiTimer: number;
  /** Current AI target unit id or territory id (encoded). */
  aiTarget: number;
  aiMode: AiMode;
  /** Aircraft fuel / sortie timer. */
  fuel: number;
  /** Rounds in the magazine; refills over time and faster inside friendly territory. */
  ammo: number;
  maxAmmo: number;
  /** Pad / deck status for HUD. */
  resupply: ResupplyKind;
  /** Seconds spent at bingo (fuel empty); ditch after timeout. */
  bingoTimer: number;
  /**
   * Countdown while a tank is sinking after driving into water.
   * 0 means not sinking. Synced to clients via the fuel slot for tanks.
   */
  sinkTimer: number;
  alive: boolean;
  /** Soft stun after jump or landing. */
  controlLock: number;
  name: string;
  /**
   * Home land territory for garrison infantry (-1 = unbound).
   * Soldiers stay on this island and defend it.
   */
  homeTerritory: number;
  /** Slash-command powers (local / host-applied). */
  godMode: boolean;
  angel: boolean;
  ghost: boolean;
  friendly: boolean;
  cmdMagnet: boolean;
  fleetOn: boolean;
  autoDrive: boolean;
  cmdSpeed: number;
  cmdSize: number;
  /** 0 = ship default; 1..20 override rounds per salvo. */
  gunsOverride: number;
  freezeTimer: number;
  /** Spawn shield; spared from damage while > 0. */
  invuln: number;
  /** Cooldown timestamps (world.time). */
  nukeReadyAt: number;
  mineReadyAt: number;
  swapReadyAt: number;
  /** Seconds since last hit (angel regen). */
  sinceHit: number;
  /** Boss group member. */
  isBoss: boolean;
  /** Escort phantom (not a full unit for AI; tracked in world.escorts). */
  isEscort: boolean;
  /** Enemy units this one has destroyed since it last spawned. Resets on death. */
  kills: number;
}

export type AiMode =
  | 'hold'
  | 'patrol'
  | 'attack'
  | 'capture'
  | 'escort'
  | 'invade'
  | 'intercept'
  | 'return'
  | 'strike'
  | 'cover';

/** Active pad / deck work shown in the HUD. */
export type ResupplyKind = 'none' | 'rearming' | 'refueling' | 'repairing';

/** Queued rebuild of a lost tank or jet at a friendly base. */
export interface BuildOrder {
  id: number;
  faction: FactionId;
  kind: 'fighter' | 'tank';
  territoryId: number;
  readyAt: number;
}

export interface Projectile {
  id: number;
  ownerId: number;
  faction: FactionId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
  kind: 'shell' | 'missile' | 'cannon' | 'bomb' | 'homing' | 'icbm' | 'seeker';
  /** Homing / pathing. */
  homing: boolean;
  pathing: boolean;
  turnRate: number;
  targetId: number;
  blast: number;
  /**
   * Firing branch locked at shot time so counters still apply if the shooter dies.
   * `'aa'` marks ground flak (ownerId may be 0).
   */
  ownerBranch: Branch | 'aa';
}

export interface Effect {
  id: number;
  kind:
    | 'splash'
    | 'muzzle'
    | 'smoke'
    | 'scorch'
    | 'hit'
    | 'explosion'
    | 'dust'
    | 'ring'
    | 'teleport'
    | 'nuke'
    | 'aura'
    | 'sink';
  x: number;
  y: number;
  angle: number;
  life: number;
  maxLife: number;
  scale: number;
  faction: FactionId;
}

export type WeatherKind = 'calm' | 'storm' | 'whirlpool';

export interface WindState {
  angle: number;
  targetAngle: number;
  strength: number;
  strengthOverride?: number;
  shiftTimer: number;
  fast: number;
}

export interface Whirlpool {
  id: number;
  x: number;
  y: number;
  radius: number;
  spin: number;
}

export interface Mine {
  id: number;
  ownerId: number;
  faction: FactionId;
  x: number;
  y: number;
  life: number;
  armed: boolean;
}

export interface Escort {
  id: number;
  ownerId: number;
  slot: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  bob: number;
}

export interface SupplyDrop {
  id: number;
  x: number;
  y: number;
  kind: 'supply' | 'ammo' | 'repair' | 'coins';
  alive: boolean;
  value: number;
  /** Territory id of the island this drop landed on (-1 if at sea). */
  territoryId?: number;
  /** Parachute descent progress 0..1 (1 = landed on the island). */
  chute?: number;
  /** World time when this drop spawned. */
  bornAt?: number;
}

export type IslandUpgradeKind = 'battery' | 'repairDock' | 'radar';

export interface IslandUpgradeState {
  battery: boolean;
  repairDock: boolean;
  radar: boolean;
}

export interface StormFront {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  /** Current lightning flash intensity 0..1. */
  flash: number;
  /** Swirl direction +1 or -1. */
  spin: number;
}

export interface PirateRaider {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
  reload: number;
  alive: boolean;
  aiTimer: number;
  patrolAngle: number;
}

export interface RichIslandEvent {
  territoryId: number;
  startedAt: number;
  expiresAt: number;
  /** Faction that first claimed the rich island during this event, or -1. */
  claimedBy: OwnerId;
  /** Bonus supply paid on claim. */
  claimBonus: number;
  /** Bonus coins paid to a human who claims it. */
  coinBonus: number;
}

export type HiddenGoalKind =
  | 'claimTarget'
  | 'collectDrops'
  | 'buildUpgrades'
  | 'sinkCapital'
  | 'holdTreaty'
  | 'huntPirates'
  | 'claimRich'
  | 'navalAce'
  | 'sharePact';

export type HiddenRewardKind = 'supply' | 'fighter' | 'cruiser' | 'icbm' | 'repair';

export interface HiddenGoal {
  id: string;
  kind: HiddenGoalKind;
  title: string;
  detail: string;
  target: number;
  progress: number;
  /** Optional territory id when kind === 'claimTarget'. */
  territoryId?: number;
  coins: number;
  rewardKind: HiddenRewardKind;
  rewardAmount: number;
  rewardLabel: string;
  done: boolean;
  /** True once coins and strategic reward have been paid. */
  paid: boolean;
}

export interface FactionMatchStats {
  faction: FactionId;
  islandsClaimed: number;
  unitsDestroyed: number;
  unitsLost: number;
  supplyDropsCollected: number;
  upgradesBuilt: number;
  piratesSunk: number;
  longestTreatySec: number;
  treatyDealsMade: number;
  hiddenGoalsDone: number;
  richIslandsClaimed: number;
  damageDealt: number;
}

export interface SupplyShareDeal {
  from: FactionId;
  to: FactionId;
  /** Percentage 5..50 of supply income shared each income tick. */
  percent: number;
}

export interface TreatyDealOffer {
  id: number;
  kind: 'tradeIsland' | 'shareSupply';
  from: FactionId;
  to: FactionId;
  /** Island offered by 'from' (-1 if none). */
  giveTerritoryId?: number;
  /** Optional island requested from 'to' (-1 means gift/cede). */
  wantTerritoryId?: number;
  /** Percentage 5..50 for shareSupply deals. */
  percent?: number;
  offeredAt: number;
}

export interface BossGroup {
  /** Flagship + escorts. */
  unitIds: number[];
  /** When dismissed / sunk. */
  alive: boolean;
  /** Auto-spawn fired. */
  autoSpawned: boolean;
}

export interface PendingTeleport {
  unitId: number;
  x: number;
  y: number;
  keepMomentum: boolean;
}

/** Deterministic world commands (host-authoritative later). */
export type WorldCmd =
  | { k: 'tp'; x: number; y: number }
  | { k: 'tpLeader' }
  | { k: 'tpHere' }
  | { k: 'tpHereNamed'; name: string }
  | { k: 'magnet'; on: boolean }
  | { k: 'freeze' }
  | { k: 'fleet'; on: boolean }
  | { k: 'weather'; kind: WeatherKind }
  | { k: 'guns'; n: number }
  | { k: 'nuke' }
  | { k: 'mines'; n: number }
  | { k: 'minesClear' }
  | { k: 'swap' }
  | { k: 'swapNamed'; name: string }
  | { k: 'wind'; w: string }
  | { k: 'boss'; on: boolean }
  | { k: 'god'; on: boolean }
  | { k: 'angel'; on: boolean }
  | { k: 'ghost'; on: boolean }
  | { k: 'friendly'; on: boolean }
  | { k: 'autodrive'; on: boolean }
  | { k: 'allGod'; on: boolean }
  | { k: 'allAutodrive'; on: boolean }
  | { k: 'allNuke' }
  | { k: 'speed'; v: number }
  | { k: 'size'; v: number }
  | { k: 'icbm'; targetId: number; island?: boolean }
  /** Report this player's stored ICBM launches (and god mode) so autodrive jets can use them. */
  | { k: 'icbmStock'; n: number; god: boolean }
  /** The owning player paid for one autodrive launch out of their stored uses. */
  | { k: 'icbmAutoAck' }
  | { k: 'capture'; territoryId: number }
  | { k: 'growLand'; territoryId: number; x: number; y: number }
  | { k: 'newIsland'; x: number; y: number }
  | { k: 'spawnAt'; territoryId: number }
  | { k: 'respawnHome' }
  | { k: 'treaty'; action: TreatyAction; target: FactionId }
  | { k: 'upgradeIsland'; territoryId: number; upgrade: IslandUpgradeKind }
  | { k: 'tradeIsland'; target: FactionId; giveTerritoryId: number; wantTerritoryId?: number }
  | { k: 'shareSupply'; target: FactionId; percent: number }
  | { k: 'dealResponse'; target: FactionId; accept: boolean };

export interface CaptureProgress {
  territoryId: number;
  byFaction: FactionId;
  progress: number;
}

export interface SimEvent {
  type:
    | 'fire'
    | 'hit'
    | 'kill'
    | 'capture'
    | 'income'
    | 'spawn'
    | 'jump'
    | 'splash'
    | 'land'
    | 'win'
    | 'lose'
    | 'teleport'
    | 'supply'
    | 'boss'
    | 'challenge'
    | 'upgrade'
    | 'landgrow'
    | 'landnew'
    | 'islandUpgrade'
    | 'pirateKill'
    | 'richIsland'
    | 'hiddenGoal'
    | 'treatyDeal';
  x: number;
  y: number;
  unitId?: number;
  otherId?: number;
  faction?: FactionId;
  territoryId?: number;
  value?: number;
  /** Weapon tag for challenges: 1 gun, 2 missile, 3 mine, 4 aura, 5 nuke. */
  weapon?: number;
}

/** Unified command channel for humans and bots. */
export interface UnitCommand {
  unitId: number;
  throttle: number; // -1..1
  steer: number; // -1..1
  aimX: number;
  aimY: number;
  fire: boolean;
  secondary: boolean;
  /** Load / unload tanks, or request a carrier landing / takeoff. */
  interact: boolean;
  /** Launch a heat-seeking missile (jets, F key). */
  seeker: boolean;
  jumpNext: boolean;
  jumpPrev: boolean;
  jumpId: number; // 0 = none
}

export interface WorldConfig {
  seed: number;
  difficulty: DifficultyId;
  rivalCount: number; // 1..5
  winShare: number; // 0..1 territory share to win
  /** Game mode. Missing means the standard hold-37 mode. */
  mode?: GameModeId;
  /** Selected theater map id (deterministic from seed or dedicated KOTH map). */
  mapId?: string;
  /** Display name of the active theater map. */
  mapName?: string;
  mapWidth: number;
  mapHeight: number;
}

export interface WorldState {
  config: WorldConfig;
  tick: number;
  time: number;
  phase: GamePhase;
  rngSeed: number;
  nextId: number;
  factions: FactionState[];
  territories: TerritoryDef[];
  /** Owner per territory id; -1 means neutral / unowned. */
  ownership: OwnerId[];
  captures: CaptureProgress[];
  /** Match materials stock (from shop + in-match purchases). */
  materials: MaterialStock;
  /** How many player-built islands exist this match (cap enforcement). */
  builtIslands: number;
  units: UnitState[];
  projectiles: Projectile[];
  effects: Effect[];
  events: SimEvent[];
  /** Teleport rings wait here until the next tick clears events. */
  queuedEvents: SimEvent[];
  pendingTeleports: PendingTeleport[];
  /** Player faction id. */
  playerFaction: FactionId;
  /** Controlled unit id (0 if none). */
  controlId: number;
  strategicView: boolean;
  winner: FactionId | null;
  incomeTimer: number;
  message: string;
  messageT: number;
  weather: WeatherKind;
  wind: WindState;
  whirlpools: Whirlpool[];
  mines: Mine[];
  escorts: Escort[];
  supplies: SupplyDrop[];
  boss: BossGroup | null;
  /** Shop homing level mirrored into the match for deterministic fire. */
  shopHoming: number;
  shopPathing: boolean;
  /** Shop tank plate level (damage taken down). */
  shopTankPlate: number;
  /** Shop rocket pods (fighter damage up). */
  shopRockets: number;
  /** Extra starting jets from shop. */
  shopJetStock: number;
  /** Challenge ids active this match. */
  challengeIds: string[];
  /** Next supply spawn timer. */
  supplyTimer: number;
  /** Random upgrade timer. */
  upgradeTimer: number;
  /** Pending tank / jet rebuilds from bases and airfields. */
  builds: BuildOrder[];
  /** AA flak cooldown per territory id. */
  aaTimer: number[];
  /** Territory id the player can capture right now, or -1. */
  capturePromptId: number;
  /** Map of unitId -> human username for units currently driven by a real person. */
  humanDrivers?: Record<number, string>;
  /** Map of factionId -> list of human usernames on that faction. */
  factionHumans?: Partial<Record<FactionId, string[]>>;
  /** Per-driver last-driven / pending-respawn unit kind so simultaneous kills never swap or clobber. */
  driverKinds?: Record<string, { driven?: UnitKind; respawn?: UnitKind | null }>;
  /** Map of current unitId -> driverKey for active human drivers on the host. */
  unitToDriver?: Record<number, string>;
  /** Pending per-unit respawn redirect (oldControlUnitId -> newRespawnedUnitId). */
  respawnRedirects?: Record<number, number>;
  /** Local player display name (used in solo and multiplayer). */
  playerName?: string;
  /** Active treaties and open offers. */
  treaties?: TreatyState;
  /** Progress for the current game mode. */
  modeState?: ModeState;
  /** Installed upgrades per territory id. */
  islandUpgrades?: Record<number, IslandUpgradeState>;
  /** Cooldown seconds per territory id for coastal battery shots. */
  batteryTimers?: Record<number, number>;
  /** Active moving storm fronts. */
  storms?: StormFront[];
  /** Seconds until next storm front spawns. */
  stormTimer?: number;
  /** Active independent pirate raiders. */
  pirates?: PirateRaider[];
  /** Seconds until next pirate raid spawns. */
  pirateTimer?: number;
  /** Active rich neutral island race event, or null. */
  richIsland?: RichIslandEvent | null;
  /** Seconds until next rich island event spawns. */
  richIslandTimer?: number;
  /** Secret hidden side goals per faction (clients only receive their own faction's goals). */
  hiddenGoals?: Partial<Record<FactionId, HiddenGoal[]>>;
  /** Per-faction match statistics for end-of-match medals and scoreboard. */
  matchStats?: FactionMatchStats[];
  /** Set when a faction completes all of its hidden goals for the grand bonus. */
  hiddenGrandBonusPaid?: Partial<Record<FactionId, boolean>>;
}

export interface TreatyState {
  /** Active treaties as [a, b] with a < b. */
  active: Array<[FactionId, FactionId]>;
  /** Open offers: from, to, world time offered. */
  offers: Array<[FactionId, FactionId, number]>;
  /** Recent breaks, so the same pair does not instantly re-offer: [a, b, time]. */
  broken: Array<[FactionId, FactionId, number]>;
  /** World time when each active treaty pair ("a-b") started, for medal tracking. */
  activeSince?: Record<string, number>;
  /** Active supply income sharing deals between allied navies. */
  supplyShares?: SupplyShareDeal[];
  /** Open island-trade or supply-share deal proposals. */
  dealOffers?: TreatyDealOffer[];
}

export interface ModeState {
  keyIslands: number[];
  hillId: number;
  hillHold: number[];
  scores: number[];
  scoreClock: number;
  wave: number;
  waveTimer: number;
  waveUnits: number[];
}
