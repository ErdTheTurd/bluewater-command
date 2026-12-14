import type { DifficultyId, UnitKind } from './types';

export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;

export const MAP_W = 4800;
export const MAP_H = 3200;

export const WIN_SHARE = 0.6;

export const INCOME_INTERVAL = 12; // seconds between payouts

export const FACTION_NAMES = [
  'Bluewater',
  'Iron Reef',
  'Sandline',
  'Northwatch',
  'Coral Pact',
  'Ash Harbor',
] as const;

/** Chart-ink faction accents — muted, print-like. */
export const FACTION_COLORS = [
  '#2f5d72', // player steel-blue
  '#6b4e3d', // iron umber
  '#5a6b3f', // olive
  '#4a4f63', // slate
  '#7a5a4a', // coral clay
  '#3d5550', // ash teal
] as const;

export const FACTION_INK = [
  '#1a3340',
  '#3a2a20',
  '#2e3820',
  '#282c38',
  '#403028',
  '#22332f',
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
    fireRange: 320,
    fireDamage: 18,
    fireCooldown: 0.55,
    projectileSpeed: 420,
    projectileLife: 1.1,
    radius: 22,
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
    fireRange: 260,
    fireDamage: 12,
    fireCooldown: 0.4,
    projectileSpeed: 400,
    projectileLife: 0.9,
    radius: 16,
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
    fireRange: 380,
    fireDamage: 26,
    fireCooldown: 0.75,
    projectileSpeed: 380,
    projectileLife: 1.3,
    radius: 28,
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
    fireRange: 220,
    fireDamage: 10,
    fireCooldown: 0.9,
    projectileSpeed: 360,
    projectileLife: 0.8,
    radius: 40,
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
    radius: 30,
    cost: 160,
    label: 'Landing Ship',
  },
  fighter: {
    kind: 'fighter',
    branch: 'air',
    maxHp: 55,
    accel: 220,
    maxSpeed: 280,
    turnRate: 2.4,
    drag: 0.96,
    fireRange: 240,
    fireDamage: 14,
    fireCooldown: 0.22,
    projectileSpeed: 520,
    projectileLife: 0.7,
    radius: 12,
    cost: 90,
    label: 'Fighter',
  },
  tank: {
    kind: 'tank',
    branch: 'land',
    maxHp: 110,
    accel: 55,
    maxSpeed: 70,
    turnRate: 1.6,
    drag: 0.9,
    fireRange: 200,
    fireDamage: 22,
    fireCooldown: 0.65,
    projectileSpeed: 360,
    projectileLife: 0.75,
    radius: 14,
    cost: 100,
    label: 'Tank',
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
  rivalCount: number;
  reactChance: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyTuning> = {
  patrol: {
    id: 'patrol',
    label: 'Patrol',
    blurb: 'Cautious rivals. Room to learn the theater.',
    aiAggro: 0.55,
    aiIncomeMult: 0.85,
    playerIncomeMult: 1.15,
    aiAimJitter: 28,
    rivalCount: 3,
    reactChance: 0.35,
  },
  fleet: {
    id: 'fleet',
    label: 'Fleet Action',
    blurb: 'Balanced pressure across sea, air, and shore.',
    aiAggro: 0.85,
    aiIncomeMult: 1,
    playerIncomeMult: 1,
    aiAimJitter: 14,
    rivalCount: 4,
    reactChance: 0.55,
  },
  war: {
    id: 'war',
    label: 'Open War',
    blurb: 'Aggressive invasions. Mistakes are punished.',
    aiAggro: 1.15,
    aiIncomeMult: 1.15,
    playerIncomeMult: 0.9,
    aiAimJitter: 6,
    rivalCount: 5,
    reactChance: 0.75,
  },
};

export const UNIT_NAMES = {
  sea: [
    'Harrow',
    'Keelward',
    'Brine',
    'Cutter',
    'Wake',
    'Gale',
    'Ridge',
    'Harbor',
    'Sentry',
    'Vigil',
  ],
  air: ['Dart', 'Shear', 'Kite', 'Vesper', 'Ash', 'Crow', 'Nimbus', 'Quill'],
  land: ['Anvil', 'Ridgeback', 'Mortar', 'Spur', 'Bolt', 'Hearth', 'Rampart', 'Forge'],
} as const;
