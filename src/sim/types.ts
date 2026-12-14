export type FactionId = 0 | 1 | 2 | 3 | 4 | 5;

export type Branch = 'sea' | 'air' | 'land';

export type UnitKind =
  | 'destroyer'
  | 'frigate'
  | 'cruiser'
  | 'carrier'
  | 'amphib'
  | 'fighter'
  | 'tank';

export type TerritoryKind = 'land' | 'sea' | 'port' | 'airbase';

export type DifficultyId = 'patrol' | 'fleet' | 'war';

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
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface FactionState {
  id: FactionId;
  name: string;
  color: string;
  ink: string;
  treasury: number;
  alive: boolean;
  isPlayer: boolean;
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
  /** Carrier / amphib embark capacity used. */
  cargo: number;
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
  alive: boolean;
  /** Soft stun after jump or landing. */
  controlLock: number;
  name: string;
}

export type AiMode =
  | 'hold'
  | 'patrol'
  | 'attack'
  | 'capture'
  | 'escort'
  | 'invade'
  | 'intercept'
  | 'return';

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
  kind: 'shell' | 'missile' | 'cannon' | 'bomb';
}

export interface Effect {
  id: number;
  kind: 'splash' | 'muzzle' | 'smoke' | 'scorch' | 'hit' | 'explosion' | 'dust';
  x: number;
  y: number;
  angle: number;
  life: number;
  maxLife: number;
  scale: number;
  faction: FactionId;
}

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
    | 'lose';
  x: number;
  y: number;
  unitId?: number;
  otherId?: number;
  faction?: FactionId;
  territoryId?: number;
  value?: number;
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
  jumpNext: boolean;
  jumpPrev: boolean;
  jumpId: number; // 0 = none
}

export interface WorldConfig {
  seed: number;
  difficulty: DifficultyId;
  rivalCount: number; // 3..5
  winShare: number; // 0..1 territory share to win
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
  ownership: FactionId[]; // index = territory id
  captures: CaptureProgress[];
  units: UnitState[];
  projectiles: Projectile[];
  effects: Effect[];
  events: SimEvent[];
  /** Player faction id. */
  playerFaction: FactionId;
  /** Controlled unit id (0 if none). */
  controlId: number;
  strategicView: boolean;
  winner: FactionId | null;
  incomeTimer: number;
  message: string;
  messageT: number;
}
