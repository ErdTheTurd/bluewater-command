import type { DifficultyId, MaterialKind, MaterialStock, UnitKind } from './types';

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

/** Theater size — roughly 3.5× the original 4800×3200 board. */
export const MAP_W = 16800;
export const MAP_H = 11200;

/** Hold this fraction of all territories to win (scaled with island count). */
export const WIN_SHARE = 0.6;

export const INCOME_INTERVAL = 12; // seconds between payouts

/** Fighter sortie fuel budget (seconds at cruise). */
export const MAX_FUEL = 60;

/** Landing-ship abstract invasion berths (spawned ashore). */
export const AMPHIB_CARGO = 3;

/** How many jets can sit parked on one carrier deck. */
export const CARRIER_JET_CAP = 4;

/** Real tanks a ship can carry when docked or beached at friendly shore. */
export const SHIP_TANK_CAP: Record<
  'carrier' | 'amphib' | 'cruiser' | 'destroyer' | 'frigate',
  number
> = {
  carrier: 4,
  amphib: 3,
  cruiser: 2,
  destroyer: 1,
  frigate: 1,
};

/** Seconds of free afterburner speed after leaving a carrier deck. */
export const TAKEOFF_BOOST_TIME = 5;

/** Peak speed multiplier while the takeoff boost lasts. */
export const TAKEOFF_BOOST_SPEED = 1.4;

/**
 * Jet service upgrades. A land-then-takeoff cycle only counts if the jet flew
 * at least VET_MIN_SORTIE seconds since its last takeoff (or spawn).
 */
export const VET_MIN_SORTIE = 20;
/** Sortie length (seconds) at which a cycle gives the full engine and turn gain. */
export const VET_FULL_SORTIE = 120;
/** Engine speed gain per cycle: 0.25% after a short qualifying flight, 0.8% after a long one. */
export const VET_SPEED_MIN = 0.0025;
export const VET_SPEED_MAX = 0.008;
/** Overall engine speed cap from service upgrades (+10%). */
export const VET_SPEED_CAP = 0.1;
/** Turn rate gain per cycle: 0.3% to 0.6%. */
export const VET_TURN_MIN = 0.003;
export const VET_TURN_MAX = 0.006;
/** Overall turn rate cap (+8%). */
export const VET_TURN_CAP = 0.08;
/** Max hull added per cycle, and the overall hull cap. */
export const VET_HULL_PER_CYCLE = 2;
export const VET_HULL_CAP = 16;
/** Missile capacity added per cycle, and the overall cap. */
export const VET_AMMO_PER_CYCLE = 2;
export const VET_AMMO_CAP = 16;
/** Extra fuel seconds per cycle, and the overall cap. */
export const VET_FUEL_PER_CYCLE = 1;
export const VET_FUEL_CAP = 12;

/** Ship fuel tank, in seconds. A ship cruising normally burns it in ten minutes. */
export const SHIP_FUEL_MAX = 600;
/** Fuel burn multiplier at a standstill, rising to 1 at normal cruise speed. */
export const SHIP_FUEL_IDLE_BURN = 0.25;
/** Extra burn per multiple of cruise speed above cruise, capped. */
export const SHIP_FUEL_FAST_BURN = 0.5;
export const SHIP_FUEL_MAX_BURN = 3;
/** AI and autodrive head for fuel below this (seconds). */
export const SHIP_FUEL_LOW = 120;
/** Top crawl speed when a ship is out of fuel. */
export const SHIP_CRAWL_SPEED = 14;
/** Per-tick drag while a ship is out of fuel, so it drifts to a stop. */
export const SHIP_DRY_DRAG = 0.955;
/** Seconds of held forward throttle for ship acceleration to double. */
export const SHIP_SPOOL_TIME = 12;
/** Safety ceiling for ship speed so the sim stays stable (far above normal play). */
export const SHIP_SPEED_SAFETY = 2400;
/** Longest move a ship makes in one collision sub-step. */
export const SHIP_SUBSTEP_DIST = 10;
export const SHIP_REFUEL_PORT_RANGE = 170;
export const SHIP_REFUEL_SHORE_DEPTH = 70;
export const SHIP_REFUEL_CARRIER_RANGE = 150;
/** How close a ship must be to a friendly port dock to dock with E. */
export const SHIP_DOCK_RANGE = 175;
/** Gap a ship keeps off the beach when docked at a runway island shore. */
export const SHORE_DOCK_GAP = 34;
/** A friendly tank this close to a docked ship boards it. */
export const TANK_BOARD_RANGE = 120;
/** A tank must be moving at least this fast to board a docked ship. */
export const TANK_BOARD_MIN_SPEED = 6;
/** Seconds after unloading before a tank can board again. */
export const TANK_REBOARD_BLOCK = 5;

/** Heat seekers carried by a fresh jet, plus one per upgrade level. */
export const SEEKER_START = 2;
/** Upgrade level at which a jet carries only heat seekers. */
export const SEEKER_ONLY_LEVEL = 8;
/** Seeker count for a seekers-only jet. */
export const SEEKER_MAX_FULL = 12;
export const SEEKER_DAMAGE = 44;
export const SEEKER_SPEED = 540;
/** Seeker steering limit, radians per second. */
export const SEEKER_TURN = 2.4;
export const SEEKER_LIFE = 3.4;
export const SEEKER_RELOAD = 0.9;
export const SEEKER_LOCK_RANGE = 720;
/** Half-angle of the lock cone, radians (about 25 degrees each side). */
export const SEEKER_CONE = 0.44;
/** A decoy must be this much hotter than the current target to pull the seeker. */
export const SEEKER_DECOY_BIAS = 1.25;

/** Deck radius for landing / hovering near a carrier. */
export const CARRIER_DECK_RADIUS = 78;

/** Enemy jets inside this ring get CIWS fire from the carrier. */
export const CARRIER_CIWS_RADIUS = 130;

/** Jets that can sit on one island runway (airbases get a bit more room). */
export const RUNWAY_JET_CAP = 3;
export const RUNWAY_JET_CAP_AIRBASE = 4;

/** Approach / park radius around a runway depot. */
export const RUNWAY_PAD_RADIUS = 88;

/** Soft caps per faction before auto-rebuild pauses. */
export const AIR_SOFT_CAP = 10;
export const LAND_SOFT_CAP = 12;

/** Seconds until a lost jet/tank rebuilds at a friendly base. */
export const REBUILD_DELAY = 14;

/** How long a tank stays afloat while sinking after driving into water. */
export const TANK_SINK_TIME = 1.15;

/** Unowned land marker in ownership[]. */
export const NEUTRAL_OWNER = -1 as const;

/** Soft sand-grey wash for neutral islands on the chart and map. */
export const NEUTRAL_COLOR = '#c4b89a';
export const NEUTRAL_INK = '#7a6e58';

/** How close a unit must be to claim a cleared island (on land or just offshore). */
export const CAPTURE_RANGE = 110;

/** Neutral islands seeded at match start (inclusive range). */
export const NEUTRAL_ISLAND_MIN = 8;
export const NEUTRAL_ISLAND_MAX = 12;

/** Garrison infantry caps. */
export const GARRISON_CAP = 10;
export const GARRISON_START_OWNED = 3;
export const GARRISON_START_NEUTRAL = 2;
export const GARRISON_AFTER_CAPTURE = 3;
/** Seconds between friendly garrison growth ticks on an owned island. */
export const GARRISON_GROW_INTERVAL = 18;

/** Built-island spacing and match caps so nobody walls the map. */
export const NEW_ISLAND_MIN_GAP = 420;
export const NEW_ISLAND_MAX_PER_MATCH = 6;
export const GROW_MAX_PER_ISLAND = 8;
export const GROW_BULGE = 95;

/** Coin shop pack sizes for materials. */
export const MATERIAL_PACK: Record<MaterialKind, number> = {
  sand: 4,
  rock: 3,
  metal: 2,
  concrete: 2,
  water: 3,
};

export const MATERIAL_PACK_COST: Record<MaterialKind, number> = {
  sand: 80_000,
  rock: 120_000,
  metal: 200_000,
  concrete: 160_000,
  water: 90_000,
};

/** Match-treasury cost if AI (or a player) buys a one-shot fill without shop stock. */
export const GROW_TREASURY_COST = 140;
export const NEW_ISLAND_TREASURY_COST = 320;

export const GROW_MATERIALS: MaterialStock = {
  sand: 2,
  rock: 1,
  metal: 0,
  concrete: 1,
  water: 1,
};

export const NEW_ISLAND_MATERIALS: MaterialStock = {
  sand: 3,
  rock: 2,
  metal: 1,
  concrete: 2,
  water: 2,
};

export function emptyMaterials(): MaterialStock {
  return { sand: 0, rock: 0, metal: 0, concrete: 0, water: 0 };
}

/**
 * Six navies. Each sticks to one naming habit for hulls:
 * Bluewater = English coastal towns, Halifax = seabirds,
 * Murmansk = Arctic animals, Busan = Korean ports,
 * Toulon = Mediterranean towns, Aden = Gulf / Red Sea ports.
 */
export const FACTION_NAMES = [
  'Bluewater',
  'Halifax',
  'Murmansk',
  'Busan',
  'Toulon',
  'Aden',
] as const;

/** Faction accent colors: clean, distinct on turquoise water and green land. */
export const FACTION_COLORS = [
  '#3e86d4', // player cobalt
  '#c9443f', // crimson
  '#8b5fbf', // violet
  '#3aa57f', // jade
  '#b6bec6', // silver
  '#a8683a', // sienna
] as const;

export const FACTION_INK = [
  '#1d4a80',
  '#7a2420',
  '#4f2f78',
  '#1c6a4d',
  '#6f7a84',
  '#6a3f1c',
] as const;

export interface UnitStats {
  kind: UnitKind;
  branch: 'sea' | 'air' | 'land';
  maxHp: number;
  accel: number;
  maxSpeed: number;
  turnRate: number; // rad/s
  drag: number;
  fireRange: number;
  fireDamage: number;
  fireCooldown: number;
  projectileSpeed: number;
  projectileLife: number;
  radius: number;
  /** Bow-to-stern length in world units (render scale). */
  length: number;
  maxAmmo: number;
  /** Rounds regained per second (x4 inside friendly territory). */
  ammoRegen: number;
  cost: number;
  label: string;
}

export const UNIT_STATS: Record<UnitKind, UnitStats> = {
  destroyer: {
    kind: 'destroyer',
    branch: 'sea',
    maxHp: 140,
    accel: 38,
    maxSpeed: 95,
    turnRate: 0.85,
    drag: 0.985,
    fireRange: 340,
    fireDamage: 20,
    fireCooldown: 0.48,
    projectileSpeed: 440,
    projectileLife: 1.15,
    radius: 30,
    length: 72,
    maxAmmo: 44,
    ammoRegen: 2.6,
    cost: 120,
    label: 'Destroyer',
  },
  frigate: {
    kind: 'frigate',
    branch: 'sea',
    maxHp: 90,
    accel: 48,
    maxSpeed: 110,
    turnRate: 1.1,
    drag: 0.982,
    fireRange: 280,
    fireDamage: 14,
    fireCooldown: 0.36,
    projectileSpeed: 420,
    projectileLife: 0.95,
    radius: 23,
    length: 54,
    maxAmmo: 40,
    ammoRegen: 2.8,
    cost: 80,
    label: 'Frigate',
  },
  cruiser: {
    kind: 'cruiser',
    branch: 'sea',
    maxHp: 200,
    accel: 28,
    maxSpeed: 80,
    turnRate: 0.65,
    drag: 0.988,
    fireRange: 400,
    fireDamage: 28,
    fireCooldown: 0.7,
    projectileSpeed: 400,
    projectileLife: 1.35,
    radius: 36,
    length: 86,
    maxAmmo: 52,
    ammoRegen: 2.4,
    cost: 180,
    label: 'Cruiser',
  },
  carrier: {
    kind: 'carrier',
    branch: 'sea',
    maxHp: 280,
    accel: 18,
    maxSpeed: 60,
    turnRate: 0.4,
    drag: 0.99,
    fireRange: 280,
    fireDamage: 16,
    fireCooldown: 0.55,
    projectileSpeed: 400,
    projectileLife: 0.95,
    radius: 55,
    length: 130,
    maxAmmo: 42,
    ammoRegen: 2.4,
    cost: 320,
    label: 'Carrier',
  },
  amphib: {
    kind: 'amphib',
    branch: 'sea',
    maxHp: 160,
    accel: 22,
    maxSpeed: 70,
    turnRate: 0.55,
    drag: 0.989,
    fireRange: 180,
    fireDamage: 8,
    fireCooldown: 0.7,
    projectileSpeed: 320,
    projectileLife: 0.7,
    radius: 40,
    length: 94,
    maxAmmo: 28,
    ammoRegen: 1.6,
    cost: 160,
    label: 'Landing ship',
  },
  fighter: {
    kind: 'fighter',
    branch: 'air',
    maxHp: 62,
    accel: 260,
    maxSpeed: 310,
    turnRate: 2.8,
    drag: 0.955,
    fireRange: 290,
    fireDamage: 28,
    fireCooldown: 0.28,
    projectileSpeed: 560,
    projectileLife: 0.95,
    radius: 13,
    length: 30,
    maxAmmo: 48,
    ammoRegen: 3.2,
    cost: 90,
    label: 'Fighter',
  },
  tank: {
    kind: 'tank',
    branch: 'land',
    maxHp: 125,
    accel: 70,
    maxSpeed: 88,
    turnRate: 1.85,
    // High drag like ships — low drag capped cruise near ~8 u/s (playtest bug).
    drag: 0.986,
    fireRange: 220,
    fireDamage: 28,
    fireCooldown: 0.55,
    projectileSpeed: 380,
    projectileLife: 0.8,
    radius: 14,
    length: 30,
    maxAmmo: 36,
    ammoRegen: 2.2,
    cost: 100,
    label: 'Tank',
  },
  soldier: {
    kind: 'soldier',
    branch: 'land',
    maxHp: 32,
    accel: 55,
    maxSpeed: 48,
    turnRate: 2.4,
    drag: 0.978,
    fireRange: 118,
    fireDamage: 9,
    fireCooldown: 0.62,
    projectileSpeed: 340,
    projectileLife: 0.55,
    radius: 5.5,
    length: 11,
    maxAmmo: 24,
    ammoRegen: 1.8,
    cost: 28,
    label: 'Soldier',
  },
};

export interface DifficultyTuning {
  id: DifficultyId;
  label: string;
  blurb: string;
  aiAggro: number;
  aiIncomeMult: number;
  playerIncomeMult: number;
  aiAimJitter: number;
  /** Scales the baseline velocity lead on lower levels (1.0 on Normal). */
  aiLeadFactor: number;
  /** Projectile-flight-time ballistic lead factor on Hard and above (0 on Normal and below). */
  aiBallisticLead: number;
  aiReactMin: number;
  aiReactMax: number;
  aiLaunchChance: number;
  aiUnloadChance: number;
  aiAfterburnerChance: number;
  aiCoord: number;
  aiUnitCap: number;
  aiBuysPerTick: number;
  rivalCount: number;
  reactChance: number;
}

export const DIFFICULTY_ORDER: readonly DifficultyId[] = [
  'calm',
  'light',
  'patrol',
  'fleet',
  'war',
  'fierce',
  'brutal',
];

export const DIFFICULTIES: Record<DifficultyId, DifficultyTuning> = {
  calm: {
    id: 'calm',
    label: 'Very Easy',
    blurb: 'One slow opponent that gives you plenty of room to learn the controls.',
    aiAggro: 0.2,
    aiIncomeMult: 0.45,
    playerIncomeMult: 1.5,
    aiAimJitter: 56,
    aiLeadFactor: 0,
    aiBallisticLead: 0,
    aiReactMin: 2.8,
    aiReactMax: 5.0,
    aiLaunchChance: 0.1,
    aiUnloadChance: 0.15,
    aiAfterburnerChance: 0,
    aiCoord: 0.15,
    aiUnitCap: 16,
    aiBuysPerTick: 1,
    rivalCount: 1,
    reactChance: 0.12,
  },
  light: {
    id: 'light',
    label: 'Relaxed',
    blurb: 'Two easygoing opponents with loose aim and light patrols.',
    aiAggro: 0.35,
    aiIncomeMult: 0.65,
    playerIncomeMult: 1.35,
    aiAimJitter: 42,
    aiLeadFactor: 0.35,
    aiBallisticLead: 0,
    aiReactMin: 2.0,
    aiReactMax: 4.0,
    aiLaunchChance: 0.18,
    aiUnloadChance: 0.24,
    aiAfterburnerChance: 0.2,
    aiCoord: 0.3,
    aiUnitCap: 20,
    aiBuysPerTick: 1,
    rivalCount: 2,
    reactChance: 0.22,
  },
  patrol: {
    id: 'patrol',
    label: 'Easy',
    blurb: 'Three quieter opponents that give you time to build up.',
    aiAggro: 0.5,
    aiIncomeMult: 0.8,
    playerIncomeMult: 1.2,
    aiAimJitter: 30,
    aiLeadFactor: 0.7,
    aiBallisticLead: 0,
    aiReactMin: 1.4,
    aiReactMax: 3.2,
    aiLaunchChance: 0.26,
    aiUnloadChance: 0.32,
    aiAfterburnerChance: 0.45,
    aiCoord: 0.45,
    aiUnitCap: 24,
    aiBuysPerTick: 1,
    rivalCount: 3,
    reactChance: 0.3,
  },
  fleet: {
    id: 'fleet',
    label: 'Normal',
    blurb: 'Four opponents. A fair fight.',
    aiAggro: 0.85,
    aiIncomeMult: 1,
    playerIncomeMult: 1,
    aiAimJitter: 14,
    aiLeadFactor: 1,
    aiBallisticLead: 0,
    aiReactMin: 1.0,
    aiReactMax: 2.8,
    aiLaunchChance: 0.35,
    aiUnloadChance: 0.4,
    aiAfterburnerChance: 1,
    aiCoord: 0.6,
    aiUnitCap: 28,
    aiBuysPerTick: 1,
    rivalCount: 4,
    reactChance: 0.55,
  },
  war: {
    id: 'war',
    label: 'Hard',
    blurb: 'Five opponents who push with jets and armor.',
    aiAggro: 1.2,
    aiIncomeMult: 1.2,
    playerIncomeMult: 0.88,
    aiAimJitter: 5,
    aiLeadFactor: 1,
    aiBallisticLead: 0.45,
    aiReactMin: 0.75,
    aiReactMax: 2.0,
    aiLaunchChance: 0.48,
    aiUnloadChance: 0.55,
    aiAfterburnerChance: 1,
    aiCoord: 0.8,
    aiUnitCap: 30,
    aiBuysPerTick: 1,
    rivalCount: 5,
    reactChance: 0.8,
  },
  fierce: {
    id: 'fierce',
    label: 'Very Hard',
    blurb: 'Five sharp opponents that lead their shots, press islands, and reinforce fast.',
    aiAggro: 1.45,
    aiIncomeMult: 1.45,
    playerIncomeMult: 0.8,
    aiAimJitter: 2.2,
    aiLeadFactor: 1,
    aiBallisticLead: 0.78,
    aiReactMin: 0.5,
    aiReactMax: 1.35,
    aiLaunchChance: 0.65,
    aiUnloadChance: 0.72,
    aiAfterburnerChance: 1,
    aiCoord: 0.92,
    aiUnitCap: 34,
    aiBuysPerTick: 2,
    rivalCount: 5,
    reactChance: 0.92,
  },
  brutal: {
    id: 'brutal',
    label: 'Extreme',
    blurb: 'Five relentless opponents with tight aim, fast reactions, and constant pressure.',
    aiAggro: 1.7,
    aiIncomeMult: 1.75,
    playerIncomeMult: 0.72,
    aiAimJitter: 0.8,
    aiLeadFactor: 1,
    aiBallisticLead: 0.96,
    aiReactMin: 0.35,
    aiReactMax: 0.9,
    aiLaunchChance: 0.82,
    aiUnloadChance: 0.9,
    aiAfterburnerChance: 1,
    aiCoord: 1.0,
    aiUnitCap: 38,
    aiBuysPerTick: 2,
    rivalCount: 5,
    reactChance: 1.0,
  },
};

export function difficultyFor(id: string | undefined): DifficultyTuning {
  if (id && id in DIFFICULTIES) return DIFFICULTIES[id as DifficultyId];
  return DIFFICULTIES.fleet;
}

type NamePool = { sea: readonly string[]; air: readonly string[]; land: readonly string[] };

/**
 * Hull names only. Index matches FACTION_NAMES.
 * Type (destroyer, fighter, tank) is shown next to the name in the HUD.
 */
export const UNIT_NAMES: readonly NamePool[] = [
  // Bluewater — English coastal towns
  {
    sea: ['Hastings', 'Belfast', 'Dover', 'Plymouth', 'Harwich', 'Whitby', 'Falmouth', 'Scarborough', 'Yarmouth', 'Portsmouth'],
    air: ['Brighton', 'Ramsgate', 'Newhaven', 'Shoreham', 'Folkestone', 'Deal', 'Margate', 'Lowestoft'],
    land: [
      'Cornwall',
      'Devon',
      'Kent',
      'Sussex',
      'Norfolk',
      'Dorset',
      'Essex',
      'Suffolk',
      'Wight',
      'Humber',
      'Mersey',
      'Tyne',
    ],
  },
  // Halifax — seabirds
  {
    sea: ['Kestrel', 'Osprey', 'Tern', 'Petrel', 'Gannet', 'Puffin', 'Auk', 'Skua', 'Fulmar', 'Shearwater'],
    air: ['Kestrel', 'Tern', 'Petrel', 'Gannet', 'Puffin', 'Skua', 'Fulmar', 'Auk'],
    land: ['Osprey', 'Gannet', 'Tern', 'Petrel', 'Puffin', 'Auk', 'Skua', 'Fulmar', 'Murre', 'Gull', 'Loon', 'Dove'],
  },
  // Murmansk — Arctic animals
  {
    sea: ['Beluga', 'Narwhal', 'Walrus', 'Seal', 'Orca', 'Minke', 'Bowhead', 'Ringed', 'Bearded', 'Harp'],
    air: ['Beluga', 'Narwhal', 'Walrus', 'Seal', 'Orca', 'Minke', 'Bowhead', 'Harp'],
    land: ['Walrus', 'Seal', 'Beluga', 'Narwhal', 'Orca', 'Minke', 'Ringed', 'Bearded', 'Fox', 'Hare', 'Lynx', 'Otter'],
  },
  // Busan — Korean ports and coasts
  {
    sea: ['Busan', 'Incheon', 'Mokpo', 'Gunsan', 'Ulsan', 'Pohang', 'Jeju', 'Yeosu', 'Tongyeong', 'Sokcho'],
    air: ['Busan', 'Incheon', 'Mokpo', 'Ulsan', 'Jeju', 'Yeosu', 'Pohang', 'Sokcho'],
    land: ['Busan', 'Incheon', 'Mokpo', 'Gunsan', 'Ulsan', 'Jeju', 'Yeosu', 'Pohang', 'Gimhae', 'Jinhae', 'Geoje', 'Namhae'],
  },
  // Toulon — Mediterranean towns
  {
    sea: ['Toulon', 'Nice', 'Ajaccio', 'Bastia', 'Livorno', 'Genoa', 'Palermo', 'Bari', 'Split', 'Dubrovnik'],
    air: ['Toulon', 'Nice', 'Ajaccio', 'Livorno', 'Genoa', 'Palermo', 'Split', 'Bari'],
    land: ['Provence', 'Corsica', 'Liguria', 'Calabria', 'Dalmatia', 'Sicily', 'Apulia', 'Var', 'Alpes', 'Latium', 'Abruzzo', 'Marche'],
  },
  // Aden — Gulf / Red Sea ports
  {
    sea: ['Aden', 'Jeddah', 'Aqaba', 'Suez', 'Muscat', 'Salalah', 'Djibouti', 'Berbera', 'Mukalla', 'Hodeidah'],
    air: ['Aden', 'Jeddah', 'Aqaba', 'Suez', 'Muscat', 'Salalah', 'Djibouti', 'Berbera'],
    land: ['Aden', 'Jeddah', 'Aqaba', 'Suez', 'Muscat', 'Salalah', 'Djibouti', 'Mukalla', 'Yanbu', 'Jizan', 'Fujairah', 'Sur'],
  },
];
