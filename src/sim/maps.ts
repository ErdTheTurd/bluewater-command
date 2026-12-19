import { MAP_H, MAP_W } from './constants';
import type { TerritoryKind } from './types';

export interface Spec {
  name: string;
  kind: TerritoryKind;
  income: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  seed?: number;
  rot?: number;
  /** Giant-island coastline profile with deep bays and broad headlands. */
  giant?: boolean;
}

export interface MapDef {
  id: string;
  name: string;
  kothOnly?: boolean;
  specs: Spec[];
}

export const DEFAULT_MAP_ID = 'bluewater-archipelago';
export const KOTH_MAP_ID = 'koth-giant';

/** Classic 48-zone Bluewater theater. */
export const BLUEWATER_SPECS: Spec[] = [
  { name: 'Bluewater Roads', kind: 'sea', income: 8, cx: 1400, cy: 5600, w: 2200, h: 2800 },
  { name: 'Port Halloran', kind: 'port', income: 22, cx: 1680, cy: 3800, w: 520, h: 360, seed: 11, rot: -0.18 },
  { name: 'Halloran Reach', kind: 'land', income: 18, cx: 2900, cy: 3100, w: 1400, h: 380, seed: 22, rot: 0.08 },
  { name: 'West Reach Field', kind: 'airbase', income: 19, cx: 1700, cy: 7200, w: 480, h: 280, seed: 33, rot: 0.12 },
  { name: 'Cinder Chain', kind: 'land', income: 16, cx: 1100, cy: 9000, w: 980, h: 280, seed: 41, rot: -0.35 },
  { name: 'Port Cinder', kind: 'port', income: 20, cx: 2100, cy: 9600, w: 400, h: 280, seed: 42, rot: 0.2 },

  { name: 'North Sound', kind: 'sea', income: 7, cx: 4200, cy: 1400, w: 3600, h: 1600 },
  { name: 'Gull Peninsula', kind: 'land', income: 17, cx: 3600, cy: 2200, w: 420, h: 1600, seed: 51, rot: 0.05 },
  { name: 'Port Gull', kind: 'port', income: 21, cx: 4200, cy: 2800, w: 380, h: 260, seed: 52, rot: -0.25 },
  { name: 'Gull Field', kind: 'airbase', income: 18, cx: 3400, cy: 1200, w: 420, h: 260, seed: 53, rot: 0.15 },
  { name: 'Brine Channel', kind: 'sea', income: 6, cx: 4800, cy: 5200, w: 1600, h: 2600 },

  { name: 'Grey Spine', kind: 'land', income: 19, cx: 5600, cy: 3800, w: 2200, h: 520, seed: 61, rot: -0.08 },
  { name: 'Port Merrow', kind: 'port', income: 23, cx: 6200, cy: 4600, w: 440, h: 300, seed: 62, rot: 0.22 },
  { name: 'Merrow Field', kind: 'airbase', income: 18, cx: 5000, cy: 3200, w: 400, h: 240, seed: 63, rot: -0.1 },
  { name: 'Midsea Bank', kind: 'sea', income: 7, cx: 8400, cy: 5600, w: 2800, h: 3200 },
  { name: 'Knife Strait', kind: 'sea', income: 5, cx: 5600, cy: 5600, w: 900, h: 1800 },

  { name: 'Long Strand', kind: 'land', income: 20, cx: 7200, cy: 8800, w: 3200, h: 480, seed: 71, rot: 0.04 },
  { name: 'Strand Harbor', kind: 'port', income: 22, cx: 5800, cy: 9200, w: 420, h: 300, seed: 72, rot: -0.28 },
  { name: 'Strand Field', kind: 'airbase', income: 18, cx: 8600, cy: 8400, w: 400, h: 250, seed: 73, rot: 0.18 },
  { name: 'Southern Drift', kind: 'sea', income: 6, cx: 8400, cy: 10200, w: 5200, h: 1400 },
  { name: 'Low Reef Field', kind: 'airbase', income: 17, cx: 4200, cy: 9800, w: 440, h: 260, seed: 74, rot: 0.1 },

  { name: "Crow's Nest", kind: 'airbase', income: 19, cx: 9600, cy: 6400, w: 420, h: 260, seed: 81, rot: -0.18 },
  { name: 'Crow Chain', kind: 'land', income: 17, cx: 10200, cy: 5200, w: 1600, h: 360, seed: 82, rot: 0.55 },
  { name: 'Port Crow', kind: 'port', income: 21, cx: 9800, cy: 4600, w: 400, h: 280, seed: 83, rot: 0.3 },
  { name: 'Pike Field', kind: 'airbase', income: 18, cx: 11200, cy: 1800, w: 420, h: 260, seed: 91, rot: 0.2 },
  { name: 'Port Pike', kind: 'port', income: 20, cx: 11800, cy: 2800, w: 400, h: 280, seed: 92, rot: -0.12 },
  { name: 'Pike Ridge', kind: 'land', income: 17, cx: 12400, cy: 2200, w: 1400, h: 340, seed: 93, rot: -0.4 },

  { name: 'East Approaches', kind: 'sea', income: 7, cx: 14200, cy: 4800, w: 2600, h: 3000 },
  { name: 'East Shelf', kind: 'land', income: 19, cx: 13800, cy: 4000, w: 1800, h: 520, seed: 101, rot: 0.12 },
  { name: 'Port Kessler', kind: 'port', income: 22, cx: 13200, cy: 5000, w: 440, h: 300, seed: 102, rot: 0.28 },
  { name: 'East Strip', kind: 'airbase', income: 19, cx: 14800, cy: 6200, w: 440, h: 260, seed: 103, rot: -0.32 },

  { name: 'Reed Lagoon', kind: 'land', income: 18, cx: 12800, cy: 8600, w: 1100, h: 700, seed: 111, rot: 0.18 },
  { name: 'Port Reed', kind: 'port', income: 20, cx: 11800, cy: 9200, w: 400, h: 280, seed: 112, rot: -0.15 },
  { name: 'Reed Field', kind: 'airbase', income: 17, cx: 13600, cy: 9400, w: 400, h: 250, seed: 113, rot: 0.08 },

  { name: 'Isthmus March', kind: 'land', income: 20, cx: 8400, cy: 3600, w: 480, h: 2400, seed: 121, rot: 0.02 },
  { name: 'Port Isthmus', kind: 'port', income: 22, cx: 9000, cy: 2800, w: 400, h: 280, seed: 122, rot: -0.2 },
  { name: 'Isthmus Field', kind: 'airbase', income: 18, cx: 7800, cy: 4800, w: 380, h: 240, seed: 123, rot: 0.25 },
  { name: 'Narrow Gate', kind: 'sea', income: 5, cx: 8400, cy: 7000, w: 1100, h: 900 },

  { name: 'Seam Shoals', kind: 'land', income: 17, cx: 80, cy: 5600, w: 1600, h: 360, seed: 131, rot: 0.1 },
  { name: 'Port Seam', kind: 'port', income: 21, cx: 16400, cy: 5200, w: 400, h: 280, seed: 132, rot: -0.22 },
  { name: 'Seam Field', kind: 'airbase', income: 18, cx: 400, cy: 6400, w: 400, h: 250, seed: 133, rot: 0.3 },

  { name: 'Polar Band', kind: 'land', income: 16, cx: 8400, cy: 60, w: 2000, h: 300, seed: 141, rot: 0.0 },
  { name: 'Port Polar', kind: 'port', income: 19, cx: 4200, cy: 10600, w: 380, h: 260, seed: 142, rot: 0.15 },
  { name: 'Polar Field', kind: 'airbase', income: 17, cx: 9600, cy: 520, w: 380, h: 240, seed: 143, rot: -0.1 },

  { name: 'Copper Keys', kind: 'land', income: 15, cx: 2800, cy: 5600, w: 700, h: 280, seed: 151, rot: 0.6 },
  { name: 'Copper Field', kind: 'airbase', income: 16, cx: 3200, cy: 6200, w: 360, h: 230, seed: 152, rot: -0.4 },
  { name: 'Ash Atoll', kind: 'land', income: 15, cx: 10800, cy: 7400, w: 640, h: 420, seed: 161, rot: 0.35 },
  { name: 'Port Ash', kind: 'port', income: 19, cx: 11200, cy: 8000, w: 380, h: 260, seed: 162, rot: -0.18 },
  { name: 'Tin Ribbon', kind: 'land', income: 16, cx: 15000, cy: 8000, w: 1800, h: 320, seed: 171, rot: -0.12 },
  { name: 'Port Tin', kind: 'port', income: 20, cx: 15600, cy: 8600, w: 400, h: 280, seed: 172, rot: 0.25 },
  { name: 'Tin Field', kind: 'airbase', income: 17, cx: 14400, cy: 7600, w: 380, h: 240, seed: 173, rot: 0.05 },

  { name: 'Halloran Bay', kind: 'sea', income: 5, cx: 2400, cy: 4400, w: 1400, h: 1200 },
  { name: 'Strand Reach', kind: 'sea', income: 5, cx: 7200, cy: 7800, w: 2000, h: 1000 },
  { name: 'East Drift', kind: 'sea', income: 6, cx: 15000, cy: 2000, w: 2200, h: 1800 },
  { name: 'Reed Sound', kind: 'sea', income: 5, cx: 12000, cy: 10000, w: 2000, h: 1200 },

  { name: 'Moss Downs', kind: 'land', income: 15, cx: 6400, cy: 2400, w: 720, h: 480, seed: 181, rot: 0.4 },
  { name: 'Moss Field', kind: 'airbase', income: 16, cx: 7000, cy: 2000, w: 360, h: 230, seed: 182, rot: -0.2 },
  { name: 'Salt March', kind: 'land', income: 15, cx: 10000, cy: 9600, w: 900, h: 360, seed: 191, rot: 0.08 },
  { name: 'Broken Quay', kind: 'port', income: 18, cx: 4800, cy: 6800, w: 380, h: 260, seed: 201, rot: 0.35 },
  { name: 'Quay Field', kind: 'airbase', income: 16, cx: 5200, cy: 7400, w: 360, h: 230, seed: 202, rot: -0.15 },
];

/** Dedicated King of the Hill theater: one massive central island surrounded by 6 open-ocean approaches. */
export const KOTH_MAP: MapDef = {
  id: KOTH_MAP_ID,
  name: 'Mount Halcyon',
  kothOnly: true,
  specs: [
    {
      name: 'Mount Halcyon',
      kind: 'port',
      income: 48,
      cx: MAP_W / 2,
      cy: MAP_H / 2,
      w: 5800,
      h: 4100,
      seed: 707,
      rot: -0.06,
      giant: true,
    },
    { name: 'North Approach', kind: 'sea', income: 10, cx: 8400, cy: 1450, w: 5200, h: 1900 },
    { name: 'Northeast Reach', kind: 'sea', income: 10, cx: 14200, cy: 3150, w: 4000, h: 2900 },
    { name: 'Southeast Bight', kind: 'sea', income: 10, cx: 14200, cy: 8050, w: 4000, h: 2900 },
    { name: 'South Basin', kind: 'sea', income: 10, cx: 8400, cy: 9750, w: 5200, h: 1900 },
    { name: 'Southwest Sound', kind: 'sea', income: 10, cx: 2600, cy: 8050, w: 4000, h: 2900 },
    { name: 'Northwest Channel', kind: 'sea', income: 10, cx: 2600, cy: 3150, w: 4000, h: 2900 },
  ],
};

/* --------------------------------------------------------------------------
 * Hand-crafted map layout helpers.
 * Each of the 19 additional maps defines its own distinct macro-geography
 * (straits, atolls, twin continents, fjords, calderas, deltas, reefs, etc.)
 * with 38 land zones (10 ports, 10 airbases, 18 land masses) + 10 sea zones
 * = 48 territories, matching standard win thresholds and 6-navy balance.
 * -------------------------------------------------------------------------- */

const LAND_NAMES: readonly string[] = [
  'Alder', 'Barrow', 'Bram', 'Cairn', 'Calder', 'Carlow', 'Cove', 'Dover',
  'Dunmore', 'Farrow', 'Gale', 'Garth', 'Gorse', 'Harrow', 'Haven', 'Heron',
  'Kelp', 'Kestrel', 'Lark', 'Linden', 'Mallow', 'Marlow', 'Moor', 'Nairn',
  'Oakhill', 'Orkney', 'Pebble', 'Quarry', 'Riven', 'Rowan', 'Sable', 'Sedge',
  'Shale', 'Skye', 'Skerry', 'Slate', 'Sorrel', 'Tarn', 'Thorn', 'Warden',
];

const LAND_SUFFIX: readonly string[] = [
  'Point', 'Ridge', 'Head', 'Shelf', 'Bluff', 'Downs', 'Cay', 'Reach',
  'Bank', 'Strand', 'Shoal', 'Cape', 'Crag', 'Flat', 'Ness', 'Holm',
];

const SEA_NAMES: readonly string[] = [
  'North Reach', 'South Drift', 'West Sound', 'East Basin', 'Mid Channel',
  'Deep Bight', 'Outer Roads', 'Inner Strait', 'Leeward Sea', 'Windward Bay',
  'Cold Passage', 'Broad Water', 'High Bank', 'Long Narrows',
];

interface LandSlot {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
  kind: 'land' | 'port' | 'airbase';
}

interface SeaSlot {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

function wrapX(x: number): number {
  return ((x % MAP_W) + MAP_W) % MAP_W;
}

function wrapY(y: number): number {
  return ((y % MAP_H) + MAP_H) % MAP_H;
}

function assembleMap(
  id: string,
  name: string,
  seedBase: number,
  lands: LandSlot[],
  seas: SeaSlot[],
  customSeaNames?: readonly string[],
): MapDef {
  const specs: Spec[] = [];
  const usedNames = new Set<string>();
  const pickBase = (i: number) => LAND_NAMES[(seedBase * 7 + i * 3) % LAND_NAMES.length]!;
  const pickSuf = (i: number) => LAND_SUFFIX[(seedBase * 5 + i * 7) % LAND_SUFFIX.length]!;

  for (let i = 0; i < lands.length; i++) {
    const L = lands[i]!;
    const base = pickBase(i);
    let label =
      L.kind === 'port'
        ? `Port ${base}`
        : L.kind === 'airbase'
          ? `${base} Field`
          : `${base} ${pickSuf(i)}`;
    if (usedNames.has(label)) {
      label =
        L.kind === 'port'
          ? `${base} Harbor`
          : L.kind === 'airbase'
            ? `${base} Strip`
            : `${base} ${pickSuf(i + 5)}`;
    }
    if (usedNames.has(label)) label = `${label} ${(i % 9) + 1}`;
    usedNames.add(label);

    const income =
      L.kind === 'port'
        ? 20 + ((seedBase + i) % 4)
        : L.kind === 'airbase'
          ? 17 + ((seedBase + i) % 3)
          : 15 + ((seedBase + i) % 6);

    specs.push({
      name: label,
      kind: L.kind,
      income,
      cx: Math.round(wrapX(L.cx)),
      cy: Math.round(wrapY(L.cy)),
      w: Math.round(L.w),
      h: Math.round(L.h),
      seed: seedBase * 100 + i * 3 + 11,
      rot: +L.rot.toFixed(3),
    });
  }

  for (let i = 0; i < seas.length; i++) {
    const S = seas[i]!;
    const sname =
      customSeaNames?.[i] ?? SEA_NAMES[(seedBase + i) % SEA_NAMES.length]!;
    specs.push({
      name: sname,
      kind: 'sea',
      income: 5 + ((seedBase + i) % 4),
      cx: Math.round(wrapX(S.cx)),
      cy: Math.round(wrapY(S.cy)),
      w: Math.round(S.w),
      h: Math.round(S.h),
    });
  }
  return { id, name, specs };
}

/** Deterministic PRNG for clean, repeatable hand-shaped geography placement. */
function det(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/** Assign 10 ports, 10 airbases, 18 land across 38 slots evenly by index. */
function roleOf(i: number, total: number): 'port' | 'airbase' | 'land' {
  // Spread 10 ports and 10 airbases evenly around the layout for 6-navy balance.
  if (i < total) {
    const pSlot = Math.floor((i * 10) / total);
    const pPrev = Math.floor(((i - 1) * 10) / total);
    if (i === 0 || pSlot !== pPrev) return 'port';
    const aSlot = Math.floor(((i + 1) * 10) / total);
    const aPrev = Math.floor((i * 10) / total);
    if (aSlot !== aPrev) return 'airbase';
  }
  return 'land';
}

function makeGridSeas(points: Array<[number, number, number, number]>): SeaSlot[] {
  return points.map(([cx, cy, w, h]) => ({ cx, cy, w, h }));
}

/* --- 2. Iron Strait: two north-south shelves flanking a central shipping strait --- */
function buildIronStrait(): MapDef {
  const r = det(201);
  const lands: LandSlot[] = [];
  // Western shelf (15 islands)
  const westX = [2200, 4400, 6200];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3; col++) {
      const idx = lands.length;
      const isMain = col === 1;
      const role = roleOf(idx, 38);
      lands.push({
        cx: westX[col]! + (r() - 0.5) * 420,
        cy: 1100 + row * 2150 + (col % 2) * 350,
        w: role === 'land' ? (isMain ? 1250 : 760) : 440,
        h: role === 'land' ? (isMain ? 520 : 380) : 280,
        rot: (r() - 0.5) * 0.4,
        kind: role,
      });
    }
  }
  // Eastern shelf (15 islands)
  const eastX = [10600, 12400, 14600];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3; col++) {
      const idx = lands.length;
      const isMain = col === 1;
      const role = roleOf(idx, 38);
      lands.push({
        cx: eastX[col]! + (r() - 0.5) * 420,
        cy: 1100 + row * 2150 + ((col + 1) % 2) * 350,
        w: role === 'land' ? (isMain ? 1250 : 760) : 440,
        h: role === 'land' ? (isMain ? 520 : 380) : 280,
        rot: (r() - 0.5) * 0.4,
        kind: role,
      });
    }
  }
  // 8 fortified strait cays down the middle channel
  for (let i = 0; i < 8; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 8400 + (i % 2 === 0 ? -460 : 460),
      cy: 800 + i * 1350,
      w: role === 'land' ? 620 : 390,
      h: role === 'land' ? 320 : 250,
      rot: (i % 2 === 0 ? 0.25 : -0.25),
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [8400, 2200, 2600, 2400], [8400, 5600, 2600, 2800], [8400, 9000, 2600, 2400],
    [700, 2800, 1600, 3200], [700, 8200, 1600, 3200],
    [16100, 2800, 1600, 3200], [16100, 8200, 1600, 3200],
    [5400, 5600, 1400, 2200], [11400, 5600, 1400, 2200], [8400, 10800, 3200, 1000],
  ]);
  return assembleMap('iron-strait', 'Iron Strait', 2, lands, seas, [
    'North Strait', 'Iron Narrows', 'South Strait', 'West Sound', 'Southwest Drift',
    'East Sound', 'Southeast Drift', 'West Channel', 'East Channel', 'Outer Passage',
  ]);
}

/* --- 3. Crescent Atoll: sweeping horseshoe of islands around a calm central lagoon --- */
function buildCrescentAtoll(): MapDef {
  const r = det(303);
  const lands: LandSlot[] = [];
  // Main outer crescent arc (22 islands sweeping 285 degrees, leaving a broad east mouth)
  for (let i = 0; i < 22; i++) {
    const a = 0.52 + (i / 21) * (Math.PI * 2 - 1.04);
    const rx = 5600 + (i % 2 === 0 ? 520 : -340);
    const ry = 3900 + (i % 2 === 0 ? 320 : -260);
    const role = roleOf(lands.length, 38);
    const tangent = a + Math.PI / 2;
    lands.push({
      cx: MAP_W / 2 + Math.cos(a) * rx,
      cy: MAP_H / 2 + Math.sin(a) * ry,
      w: role === 'land' ? 1150 : 440,
      h: role === 'land' ? 370 : 280,
      rot: tangent + (r() - 0.5) * 0.25,
      kind: role,
    });
  }
  // Inner lagoon islets (8)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: MAP_W / 2 + Math.cos(a) * 2350,
      cy: MAP_H / 2 + Math.sin(a) * 1650,
      w: role === 'land' ? 680 : 400,
      h: role === 'land' ? 340 : 260,
      rot: a + 0.4,
      kind: role,
    });
  }
  // Outer eastern guard islands (8)
  for (let i = 0; i < 8; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 14600 + (i % 2) * 1100,
      cy: 1400 + i * 1200,
      w: role === 'land' ? 760 : 410,
      h: role === 'land' ? 340 : 260,
      rot: (r() - 0.5) * 0.6,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [8400, 5600, 3600, 2800], [11600, 5600, 2400, 2600],
    [1600, 1800, 2600, 2200], [1600, 9400, 2600, 2200],
    [8400, 800, 4200, 1400], [8400, 10400, 4200, 1400],
    [15200, 5600, 2200, 2600], [13400, 1800, 2400, 2000],
    [13400, 9400, 2400, 2000], [1200, 5600, 2000, 2600],
  ]);
  return assembleMap('crescent-atoll', 'Crescent Atoll', 3, lands, seas, [
    'Central Lagoon', 'Eastern Mouth', 'Northwest Roads', 'Southwest Roads',
    'North Reef Sea', 'South Reef Sea', 'Outer East Basin', 'Northeast Sound',
    'Southeast Sound', 'Leeward Reach',
  ]);
}

/* --- 4. Twin Continents: heavy west and east landmasses with a wide ocean trench --- */
function buildTwinContinents(): MapDef {
  const r = det(404);
  const lands: LandSlot[] = [];
  const westPts: Array<[number, number, number, number, number]> = [
    [3200, 1800, 2100, 620, 0.08], [2600, 3200, 1800, 560, -0.1], [4400, 3000, 480, 300, 0.2],
    [1800, 4500, 1600, 520, 0.14], [3800, 4600, 1900, 560, -0.06], [5200, 4400, 460, 290, -0.22],
    [2400, 6000, 2200, 620, 0.04], [4600, 6100, 1400, 460, 0.18], [1600, 7400, 1500, 480, -0.15],
    [3400, 7600, 1900, 540, 0.07], [5100, 7800, 460, 290, 0.25], [2600, 9100, 2100, 560, -0.09],
    [4500, 9300, 1200, 420, 0.12], [1100, 2600, 460, 290, -0.3], [1100, 9000, 460, 290, 0.2],
    [5600, 2100, 460, 290, 0.1],
  ];
  for (const [cx, cy, w, h, rot] of westPts) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx, cy, w: role === 'land' ? w : Math.min(w, 460), h: role === 'land' ? h : Math.min(h, 300), rot, kind: role });
  }
  const eastPts: Array<[number, number, number, number, number]> = [
    [13600, 1800, 2100, 620, -0.08], [14200, 3200, 1800, 560, 0.1], [12400, 3000, 480, 300, -0.2],
    [15000, 4500, 1600, 520, -0.14], [13000, 4600, 1900, 560, 0.06], [11600, 4400, 460, 290, 0.22],
    [14400, 6000, 2200, 620, -0.04], [12200, 6100, 1400, 460, -0.18], [15200, 7400, 1500, 480, 0.15],
    [13400, 7600, 1900, 540, -0.07], [11700, 7800, 460, 290, -0.25], [14200, 9100, 2100, 560, 0.09],
    [12300, 9300, 1200, 420, -0.12], [15700, 2600, 460, 290, 0.3], [15700, 9000, 460, 290, -0.2],
    [11200, 2100, 460, 290, -0.1],
  ];
  for (const [cx, cy, w, h, rot] of eastPts) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx, cy, w: role === 'land' ? w : Math.min(w, 460), h: role === 'land' ? h : Math.min(h, 300), rot, kind: role });
  }
  // 6 mid-trench stepping stones
  for (let i = 0; i < 6; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 8400 + (i % 2 === 0 ? -900 : 900) + (r() - 0.5) * 300,
      cy: 1200 + i * 1750,
      w: role === 'land' ? 680 : 410,
      h: role === 'land' ? 350 : 260,
      rot: (r() - 0.5) * 0.7,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [8400, 2000, 4200, 2400], [8400, 5600, 4200, 3200], [8400, 9200, 4200, 2400],
    [600, 5600, 1600, 4200], [16200, 5600, 1600, 4200],
    [3400, 600, 3200, 1100], [13400, 600, 3200, 1100],
    [3400, 10500, 3200, 1100], [13400, 10500, 3200, 1100],
    [6500, 5600, 1600, 2200],
  ]);
  return assembleMap('twin-continents', 'Twin Continents', 4, lands, seas);
}

/* --- 5. Northern Fjords: long parallel north-south fingers in the north, open southern sea --- */
function buildNorthernFjords(): MapDef {
  const r = det(505);
  const lands: LandSlot[] = [];
  // 6 long glacier-cut fjord peninsulas across the northern half (3 segments each = 18)
  for (let f = 0; f < 6; f++) {
    const fx = 1400 + f * 2800;
    for (let seg = 0; seg < 3; seg++) {
      const role = roleOf(lands.length, 38);
      lands.push({
        cx: fx + (seg - 1) * 180 + (r() - 0.5) * 200,
        cy: 1300 + seg * 1850,
        w: role === 'land' ? 480 : 380,
        h: role === 'land' ? 1450 : 280,
        rot: 0.08 * (f % 2 === 0 ? 1 : -1),
        kind: role,
      });
    }
  }
  // Coastal headland bases in the fjord mouths (10)
  for (let i = 0; i < 10; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 900 + i * 1650,
      cy: 6400 + (i % 2) * 700,
      w: role === 'land' ? 780 : 420,
      h: role === 'land' ? 360 : 270,
      rot: (r() - 0.5) * 0.5,
      kind: role,
    });
  }
  // Southern drift islands across the open sea (10)
  for (let i = 0; i < 10; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 1300 + i * 1580,
      cy: 8700 + ((i + 1) % 2) * 900,
      w: role === 'land' ? 920 : 430,
      h: role === 'land' ? 350 : 270,
      rot: (r() - 0.5) * 0.4,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [2800, 3200, 1400, 3800], [5600, 3200, 1400, 3800], [8400, 3200, 1400, 3800],
    [11200, 3200, 1400, 3800], [14000, 3200, 1400, 3800],
    [3200, 7600, 3600, 1800], [8400, 7600, 3800, 1800], [13600, 7600, 3600, 1800],
    [5200, 10200, 4200, 1400], [11600, 10200, 4200, 1400],
  ]);
  return assembleMap('northern-fjords', 'Northern Fjords', 5, lands, seas);
}

/* --- 6. Caldera Basin: volcanic rim encircling a flooded crater sea with central spire --- */
function buildCalderaBasin(): MapDef {
  const r = det(606);
  const lands: LandSlot[] = [];
  // Central volcanic spire + 2 flank rocks
  lands.push({ cx: 8400, cy: 5600, w: 1250, h: 980, rot: 0.2, kind: 'land' });
  lands.push({ cx: 7400, cy: 4900, w: 420, h: 280, rot: -0.3, kind: 'port' });
  lands.push({ cx: 9400, cy: 6300, w: 420, h: 270, rot: 0.3, kind: 'airbase' });
  // Inner caldera rim (18 islands)
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: MAP_W / 2 + Math.cos(a) * 4300,
      cy: MAP_H / 2 + Math.sin(a) * 3100,
      w: role === 'land' ? 1100 : 440,
      h: role === 'land' ? 380 : 280,
      rot: a + Math.PI / 2,
      kind: role,
    });
  }
  // Outer volcanic flank islands in all four quadrants (17)
  for (let i = 0; i < 17; i++) {
    const a = (i / 17) * Math.PI * 2 + 0.14;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: MAP_W / 2 + Math.cos(a) * 7050,
      cy: MAP_H / 2 + Math.sin(a) * 4650,
      w: role === 'land' ? 960 : 430,
      h: role === 'land' ? 380 : 270,
      rot: a + (r() - 0.5) * 0.5,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [8400, 3800, 2600, 1600], [8400, 7400, 2600, 1600],
    [6000, 5600, 2000, 2200], [10800, 5600, 2000, 2200],
    [1800, 1800, 2800, 2400], [15000, 1800, 2800, 2400],
    [1800, 9400, 2800, 2400], [15000, 9400, 2800, 2400],
    [8400, 800, 3800, 1200], [8400, 10400, 3800, 1200],
  ]);
  return assembleMap('caldera-basin', 'Caldera Basin', 6, lands, seas);
}

/* --- 7. Trident Channel: three-way Y-shaped deep lanes splitting three balanced clusters --- */
function buildTridentChannel(): MapDef {
  const r = det(707);
  const lands: LandSlot[] = [];
  const centers: Array<[number, number]> = [
    [3600, 3200],
    [13200, 3200],
    [8400, 8700],
  ];
  for (let c = 0; c < 3; c++) {
    const [bx, by] = centers[c]!;
    const count = c === 2 ? 14 : 12;
    for (let i = 0; i < count; i++) {
      const ring = i < 4 ? 1250 : i < 9 ? 2350 : 3250;
      const a = (i / Math.max(1, count)) * Math.PI * 2 + c * 0.7;
      const role = roleOf(lands.length, 38);
      lands.push({
        cx: bx + Math.cos(a) * ring * 1.15,
        cy: by + Math.sin(a) * ring * 0.72,
        w: role === 'land' ? 1050 : 440,
        h: role === 'land' ? 400 : 280,
        rot: a + (r() - 0.5) * 0.5,
        kind: role,
      });
    }
  }
  const seas = makeGridSeas([
    [8400, 2600, 3000, 3400], [8400, 5600, 3200, 2200],
    [4800, 7400, 2800, 2600], [12000, 7400, 2800, 2600],
    [1200, 8600, 2200, 2800], [15600, 8600, 2200, 2800],
    [8400, 600, 3600, 1200], [3600, 3200, 1400, 1200],
    [13200, 3200, 1400, 1200], [8400, 8700, 1400, 1200],
  ]);
  return assembleMap('trident-channel', 'Trident Channel', 7, lands, seas);
}

/* --- 8. Barrier Chain: long diagonal reef sweep from southwest to northeast --- */
function buildBarrierChain(): MapDef {
  const r = det(808);
  const lands: LandSlot[] = [];
  // Primary diagonal barrier (18 islands)
  for (let i = 0; i < 18; i++) {
    const t = i / 17;
    const role = roleOf(lands.length, 38);
    const off = (i % 2 === 0 ? -1 : 1) * (420 + r() * 280);
    lands.push({
      cx: 1200 + t * 14400 + off * 0.5,
      cy: 9900 - t * 8600 + off * 0.75,
      w: role === 'land' ? 1280 : 440,
      h: role === 'land' ? 350 : 270,
      rot: -0.54 + (r() - 0.5) * 0.2,
      kind: role,
    });
  }
  // Northwest open-sea forward bases (10)
  for (let i = 0; i < 10; i++) {
    const role = roleOf(lands.length, 38);
    const col = i % 5;
    const row = Math.floor(i / 5);
    lands.push({
      cx: 1600 + col * 2100 + row * 700,
      cy: 1500 + row * 2200 + (col % 2) * 450,
      w: role === 'land' ? 860 : 420,
      h: role === 'land' ? 370 : 270,
      rot: -0.35 + (r() - 0.5) * 0.4,
      kind: role,
    });
  }
  // Southeast open-sea forward bases (10)
  for (let i = 0; i < 10; i++) {
    const role = roleOf(lands.length, 38);
    const col = i % 5;
    const row = Math.floor(i / 5);
    lands.push({
      cx: 6600 + col * 2100 + row * 500,
      cy: 7200 + row * 2200 + (col % 2) * 450,
      w: role === 'land' ? 860 : 420,
      h: role === 'land' ? 370 : 270,
      rot: -0.35 + (r() - 0.5) * 0.4,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [3400, 3000, 3200, 2600], [6400, 2200, 3200, 2400], [2200, 6200, 2600, 2600],
    [13400, 8200, 3200, 2600], [10400, 9000, 3200, 2400], [14600, 5000, 2600, 2600],
    [8400, 5600, 2600, 2200], [5000, 8000, 2200, 2000], [11800, 3200, 2200, 2000],
    [8400, 1000, 3000, 1400],
  ]);
  return assembleMap('barrier-chain', 'Barrier Chain', 8, lands, seas);
}

/* --- 9. Shattered Delta: river-mouth islands fanning from a northern shelf into southern shoals --- */
function buildShatteredDelta(): MapDef {
  const r = det(909);
  const lands: LandSlot[] = [];
  // Broad northern continental shelf (10 large islands)
  for (let i = 0; i < 10; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 1300 + i * 1580,
      cy: 1500 + (i % 2) * 650,
      w: role === 'land' ? 1280 : 450,
      h: role === 'land' ? 460 : 290,
      rot: (r() - 0.5) * 0.25,
      kind: role,
    });
  }
  // Mid-delta branching bars (16)
  for (let i = 0; i < 16; i++) {
    const row = Math.floor(i / 8);
    const col = i % 8;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 1600 + col * 1940 + row * 720,
      cy: 4200 + row * 2100 + (col % 2) * 380,
      w: role === 'land' ? 920 : 420,
      h: role === 'land' ? 420 : 270,
      rot: (col - 3.5) * 0.08,
      kind: role,
    });
  }
  // Southern barrier shoals (12)
  for (let i = 0; i < 12; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 1100 + i * 1330,
      cy: 8900 + (i % 3) * 520,
      w: role === 'land' ? 760 : 400,
      h: role === 'land' ? 310 : 250,
      rot: (r() - 0.5) * 0.35,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [3200, 3200, 2600, 1600], [8400, 3200, 2800, 1600], [13600, 3200, 2600, 1600],
    [2800, 5600, 2400, 1800], [8400, 5600, 2600, 1800], [14000, 5600, 2400, 1800],
    [4400, 7600, 3200, 1600], [12400, 7600, 3200, 1600],
    [8400, 7600, 2800, 1600], [8400, 10500, 5200, 1100],
  ]);
  return assembleMap('shattered-delta', 'Shattered Delta', 9, lands, seas);
}

/* --- 10. Compass Rose: four cardinal island clusters around a central crossroads sea --- */
function buildCompassRose(): MapDef {
  const r = det(1010);
  const lands: LandSlot[] = [];
  const arms: Array<[number, number, number]> = [
    [8400, 2000, 0],
    [13800, 5600, Math.PI / 2],
    [8400, 9200, Math.PI],
    [3000, 5600, -Math.PI / 2],
  ];
  for (const [ax, ay, dir] of arms) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + dir;
      const rx = i < 3 ? 950 : 2100;
      const ry = i < 3 ? 650 : 1400;
      const role = roleOf(lands.length, 38);
      lands.push({
        cx: ax + Math.cos(a) * rx,
        cy: ay + Math.sin(a) * ry,
        w: role === 'land' ? 920 : 420,
        h: role === 'land' ? 370 : 270,
        rot: a + (r() - 0.5) * 0.4,
        kind: role,
      });
    }
  }
  // 6 corner supply outposts
  const corners: Array<[number, number]> = [
    [2200, 1600], [14600, 1600], [2200, 9600], [14600, 9600], [8400, 5600], [6600, 5600],
  ];
  for (const [cx, cy] of corners) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx, cy, w: role === 'land' ? 760 : 420, h: role === 'land' ? 380 : 270, rot: (r() - 0.5) * 0.5, kind: role });
  }
  const seas = makeGridSeas([
    [8400, 5600, 3600, 2800], [4600, 2600, 2800, 2400], [12200, 2600, 2800, 2400],
    [4600, 8600, 2800, 2400], [12200, 8600, 2800, 2400], [800, 5600, 1600, 3000],
    [16000, 5600, 1600, 3000], [8400, 500, 3600, 1000], [8400, 10700, 3600, 1000],
    [10200, 5600, 1600, 2000],
  ]);
  return assembleMap('compass-rose', 'Compass Rose', 10, lands, seas);
}

/* --- 11. Emerald Sound: wide calm inland sea framed by outer ring of coastal peninsulas --- */
function buildEmeraldSound(): MapDef {
  const r = det(1111);
  const lands: LandSlot[] = [];
  // Outer coastal rim (26 islands around the perimeter)
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: MAP_W / 2 + Math.cos(a) * 6750,
      cy: MAP_H / 2 + Math.sin(a) * 4450,
      w: role === 'land' ? 1320 : 440,
      h: role === 'land' ? 400 : 280,
      rot: a + Math.PI / 2,
      kind: role,
    });
  }
  // 12 scattered sound islets inside the wide central sea
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.3;
    const scale = i % 2 === 0 ? 0.55 : 0.32;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: MAP_W / 2 + Math.cos(a) * 6000 * scale,
      cy: MAP_H / 2 + Math.sin(a) * 3800 * scale,
      w: role === 'land' ? 760 : 410,
      h: role === 'land' ? 360 : 260,
      rot: (r() - 0.5) * 1.2,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [8400, 5600, 4200, 3200], [5200, 4200, 2600, 2000], [11600, 4200, 2600, 2000],
    [5200, 7000, 2600, 2000], [11600, 7000, 2600, 2000], [8400, 3200, 3200, 1600],
    [8400, 8000, 3200, 1600], [1200, 1200, 2200, 2000], [15600, 1200, 2200, 2000],
    [8400, 10800, 3800, 1000],
  ]);
  return assembleMap('emerald-sound', 'Emerald Sound', 11, lands, seas);
}

/* --- 12. Corsair Narrows: S-curve maritime choke corridor flanked by wide open bays --- */
function buildCorsairNarrows(): MapDef {
  const r = det(1212);
  const lands: LandSlot[] = [];
  // S-curve channel walls (24 islands forming north and south banks of the winding strait)
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const x = 1100 + t * 14600;
    const curveY = 5600 + Math.sin(t * Math.PI * 2) * 2400;
    const slope = Math.cos(t * Math.PI * 2) * 0.55;
    const rN = roleOf(lands.length, 38);
    lands.push({
      cx: x,
      cy: curveY - 1250,
      w: rN === 'land' ? 1100 : 430,
      h: rN === 'land' ? 370 : 270,
      rot: slope,
      kind: rN,
    });
    const rS = roleOf(lands.length, 38);
    lands.push({
      cx: x + 400,
      cy: curveY + 1250,
      w: rS === 'land' ? 1100 : 430,
      h: rS === 'land' ? 370 : 270,
      rot: slope,
      kind: rS,
    });
  }
  // Outer bay bases north and south (14)
  for (let i = 0; i < 7; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx: 1800 + i * 2200, cy: 1100 + (i % 2) * 550, w: role === 'land' ? 880 : 420, h: role === 'land' ? 340 : 260, rot: (r() - 0.5) * 0.4, kind: role });
  }
  for (let i = 0; i < 7; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx: 1800 + i * 2200, cy: 9900 - (i % 2) * 550, w: role === 'land' ? 880 : 420, h: role === 'land' ? 340 : 260, rot: (r() - 0.5) * 0.4, kind: role });
  }
  const seas = makeGridSeas([
    [3200, 7400, 2600, 1600], [6400, 6800, 2600, 1600], [10400, 4400, 2600, 1600],
    [13600, 3800, 2600, 1600], [4200, 2800, 3400, 2200], [12600, 8400, 3400, 2200],
    [8400, 5600, 2200, 1600], [1200, 5600, 2000, 2400], [15600, 5600, 2000, 2400],
    [8400, 1800, 2800, 1600],
  ]);
  return assembleMap('corsair-narrows', 'Corsair Narrows', 12, lands, seas);
}

/* --- 13. Outer Skerries: compact rocky islands in 6 tight tactical clusters --- */
function buildOuterSkerries(): MapDef {
  const r = det(1313);
  const lands: LandSlot[] = [];
  const clusters: Array<[number, number, number]> = [
    [2800, 2600, 7], [8400, 2400, 6], [14000, 2600, 6],
    [2800, 8400, 6], [8400, 8600, 7], [14000, 8400, 6],
  ];
  for (const [cx, cy, count] of clusters) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + r() * 0.3;
      const rad = i === 0 ? 0 : 1250 + (i % 2) * 520;
      const role = roleOf(lands.length, 38);
      lands.push({
        cx: cx + Math.cos(a) * rad * 1.15,
        cy: cy + Math.sin(a) * rad * 0.85,
        w: role === 'land' ? 680 : 410,
        h: role === 'land' ? 420 : 270,
        rot: (r() - 0.5) * Math.PI,
        kind: role,
      });
    }
  }
  const seas = makeGridSeas([
    [5600, 2600, 2400, 2600], [11200, 2600, 2400, 2600],
    [5600, 8400, 2400, 2600], [11200, 8400, 2400, 2600],
    [2800, 5600, 2800, 2400], [8400, 5600, 3200, 2400], [14000, 5600, 2800, 2400],
    [5600, 5600, 2200, 2200], [11200, 5600, 2200, 2200], [8400, 10800, 4200, 1000],
  ]);
  return assembleMap('outer-skerries', 'Outer Skerries', 13, lands, seas);
}

/* --- 14. Equatorial Belt: dense east-west band across the center with wide polar oceans --- */
function buildEquatorialBelt(): MapDef {
  const r = det(1414);
  const lands: LandSlot[] = [];
  // Dense central belt (26 islands across 3 staggered rows)
  for (let i = 0; i < 26; i++) {
    const row = i % 3;
    const col = Math.floor(i / 3);
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 950 + col * 1850 + row * 560,
      cy: 3900 + row * 1700 + (col % 2 === 0 ? -240 : 240),
      w: role === 'land' ? 1240 : 440,
      h: role === 'land' ? 370 : 270,
      rot: (r() - 0.5) * 0.22,
      kind: role,
    });
  }
  // 6 northern ocean outposts
  for (let i = 0; i < 6; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx: 1600 + i * 2700, cy: 1450 + (i % 2) * 550, w: role === 'land' ? 840 : 420, h: role === 'land' ? 340 : 270, rot: (r() - 0.5) * 0.4, kind: role });
  }
  // 6 southern ocean outposts
  for (let i = 0; i < 6; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx: 2200 + i * 2650, cy: 9650 - (i % 2) * 550, w: role === 'land' ? 840 : 420, h: role === 'land' ? 340 : 270, rot: (r() - 0.5) * 0.4, kind: role });
  }
  const seas = makeGridSeas([
    [2800, 1600, 3200, 2200], [8400, 1600, 3600, 2200], [14000, 1600, 3200, 2200],
    [2800, 9600, 3200, 2200], [8400, 9600, 3600, 2200], [14000, 9600, 3200, 2200],
    [4200, 5600, 2400, 1600], [8400, 5600, 2400, 1600], [12600, 5600, 2400, 1600],
    [16200, 5600, 1600, 2400],
  ]);
  return assembleMap('equatorial-belt', 'Equatorial Belt', 14, lands, seas);
}

/* --- 15. Anvil Peninsula: hammer-shaped western landmass facing an eastern island arc --- */
function buildAnvilPeninsula(): MapDef {
  const r = det(1515);
  const lands: LandSlot[] = [];
  // Western anvil head (north-south bar at x=2400..5200) + handle stretching east to x=8600
  const anvil: Array<[number, number, number, number, number]> = [
    [2200, 1800, 1500, 520, 0.1], [4200, 1700, 1400, 480, -0.08], [2000, 3300, 1200, 520, 0.05],
    [3800, 3200, 1500, 480, 0.12], [2200, 4900, 1600, 540, -0.06], [4400, 5000, 1700, 520, 0.04],
    [6500, 5200, 1600, 460, -0.05], [8400, 5500, 1400, 440, 0.08], [2200, 6600, 1500, 520, 0.07],
    [4200, 6600, 1400, 480, -0.1], [2100, 8200, 1400, 480, -0.08], [4100, 8400, 1500, 500, 0.1],
    [3100, 9700, 1600, 460, 0.02], [6000, 3700, 460, 290, 0.2], [6000, 6800, 460, 290, -0.2],
    [7800, 4100, 440, 280, -0.15], [7800, 6900, 440, 280, 0.15], [5600, 2200, 680, 340, 0.25],
    [5600, 8900, 680, 340, -0.25],
  ];
  for (const [cx, cy, w, h, rot] of anvil) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx, cy, w: role === 'land' ? w : Math.min(w, 450), h: role === 'land' ? h : Math.min(h, 290), rot, kind: role });
  }
  // Eastern defensive arc (19 islands curving around the anvil tip)
  for (let i = 0; i < 19; i++) {
    const a = -1.35 + (i / 18) * 2.7;
    const rad = i % 2 === 0 ? 4800 : 6400;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 8600 + Math.cos(a) * rad,
      cy: 5600 + Math.sin(a) * (rad * 0.72),
      w: role === 'land' ? 980 : 430,
      h: role === 'land' ? 370 : 270,
      rot: a + Math.PI / 2 + (r() - 0.5) * 0.3,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [8200, 2200, 3400, 2200], [8200, 9000, 3400, 2200], [11200, 5600, 2800, 3200],
    [15600, 5600, 2000, 3600], [600, 5600, 1400, 4200], [12000, 2200, 2600, 2000],
    [12000, 9000, 2600, 2000], [6200, 800, 3200, 1400], [6200, 10400, 3200, 1400],
    [14400, 2400, 2200, 2000],
  ]);
  return assembleMap('anvil-peninsula', 'Anvil Peninsula', 15, lands, seas);
}

/* --- 16. Halcyon Ring: double concentric island rings around a central sea --- */
function buildHalcyonRing(): MapDef {
  const r = det(1616);
  const lands: LandSlot[] = [];
  // Inner ring (14 islands)
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: MAP_W / 2 + Math.cos(a) * 3200,
      cy: MAP_H / 2 + Math.sin(a) * 2250,
      w: role === 'land' ? 880 : 420,
      h: role === 'land' ? 360 : 270,
      rot: a + Math.PI / 2,
      kind: role,
    });
  }
  // Outer ring (24 islands)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + 0.13;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: MAP_W / 2 + Math.cos(a) * 6500,
      cy: MAP_H / 2 + Math.sin(a) * 4350,
      w: role === 'land' ? 1120 : 440,
      h: role === 'land' ? 380 : 280,
      rot: a + Math.PI / 2 + (r() - 0.5) * 0.2,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [8400, 5600, 3200, 2200], [8400, 2200, 3600, 1400], [8400, 9000, 3600, 1400],
    [3600, 5600, 2200, 2800], [13200, 5600, 2200, 2800],
    [4400, 3000, 2200, 1800], [12400, 3000, 2200, 1800],
    [4400, 8200, 2200, 1800], [12400, 8200, 2200, 1800],
    [1200, 1400, 2200, 2000],
  ]);
  return assembleMap('halcyon-ring', 'Halcyon Ring', 16, lands, seas);
}

/* --- 17. Meridian Divide: vertical north-south spine along the center meridian --- */
function buildMeridianDivide(): MapDef {
  const r = det(1717);
  const lands: LandSlot[] = [];
  // Central vertical spine (16 islands)
  for (let i = 0; i < 16; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 8400 + (i % 2 === 0 ? -720 : 720) + (r() - 0.5) * 240,
      cy: 500 + i * 680,
      w: role === 'land' ? 560 : 400,
      h: role === 'land' ? 920 : 280,
      rot: (r() - 0.5) * 0.25,
      kind: role,
    });
  }
  // Western sea archipelago (11)
  for (let i = 0; i < 11; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 1500 + (i % 3) * 1800,
      cy: 1200 + Math.floor(i / 3) * 2550 + (i % 2) * 450,
      w: role === 'land' ? 920 : 420,
      h: role === 'land' ? 390 : 270,
      rot: (r() - 0.5) * 0.6,
      kind: role,
    });
  }
  // Eastern sea archipelago (11)
  for (let i = 0; i < 11; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 11700 + (i % 3) * 1800,
      cy: 1200 + Math.floor(i / 3) * 2550 + ((i + 1) % 2) * 450,
      w: role === 'land' ? 920 : 420,
      h: role === 'land' ? 390 : 270,
      rot: (r() - 0.5) * 0.6,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [5200, 2200, 2800, 2600], [5200, 5600, 2800, 2800], [5200, 9000, 2800, 2600],
    [11600, 2200, 2800, 2600], [11600, 5600, 2800, 2800], [11600, 9000, 2800, 2600],
    [1200, 4200, 2000, 2800], [15600, 4200, 2000, 2800],
    [1200, 8200, 2000, 2800], [15600, 8200, 2000, 2800],
  ]);
  return assembleMap('meridian-divide', 'Meridian Divide', 17, lands, seas);
}

/* --- 18. Storm Bight: sweeping L-shaped western/southern coast opening to a broad NE sea --- */
function buildStormBight(): MapDef {
  const r = det(1818);
  const lands: LandSlot[] = [];
  // Sweeping western and southern coast wall (22 islands)
  for (let i = 0; i < 11; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 1500 + (i % 2) * 1450,
      cy: 900 + i * 940,
      w: role === 'land' ? 1020 : 430,
      h: role === 'land' ? 420 : 280,
      rot: 0.25 + (r() - 0.5) * 0.3,
      kind: role,
    });
  }
  for (let i = 0; i < 11; i++) {
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 3800 + i * 1160,
      cy: 8600 + (i % 2) * 1150,
      w: role === 'land' ? 1040 : 430,
      h: role === 'land' ? 370 : 270,
      rot: -0.1 + (r() - 0.5) * 0.25,
      kind: role,
    });
  }
  // Northeastern open-sea forward islands (16)
  for (let i = 0; i < 16; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 5800 + col * 2800 + (row % 2) * 900,
      cy: 1300 + row * 1850 + (col % 2) * 320,
      w: role === 'land' ? 880 : 420,
      h: role === 'land' ? 380 : 270,
      rot: (r() - 0.5) * 0.7,
      kind: role,
    });
  }
  const seas = makeGridSeas([
    [7200, 3200, 3400, 2600], [11600, 3200, 3400, 2600], [14800, 3200, 2400, 2600],
    [7200, 6200, 3400, 2400], [11600, 6200, 3400, 2400], [14800, 6200, 2400, 2400],
    [4400, 4800, 2200, 2600], [8400, 1000, 3600, 1400], [14000, 1000, 3000, 1400],
    [4400, 2000, 2200, 2000],
  ]);
  return assembleMap('storm-bight', 'Storm Bight', 18, lands, seas);
}

/* --- 19. Four Seas: X-shaped diagonal island chains dividing the ocean into four basins --- */
function buildFourSeas(): MapDef {
  const r = det(1919);
  const lands: LandSlot[] = [];
  // NW-to-SE diagonal (15)
  for (let i = 0; i < 15; i++) {
    const t = i / 14;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 1200 + t * 14400 + (i % 2 === 0 ? -380 : 380),
      cy: 1000 + t * 9200,
      w: role === 'land' ? 1020 : 430,
      h: role === 'land' ? 350 : 270,
      rot: 0.52,
      kind: role,
    });
  }
  // SW-to-NE diagonal (15, skipping the very center so there's a crossroad)
  for (let i = 0; i < 15; i++) {
    if (i === 7) continue;
    const t = i / 14;
    const role = roleOf(lands.length, 38);
    lands.push({
      cx: 1200 + t * 14400 + (i % 2 === 0 ? 380 : -380),
      cy: 10200 - t * 9200,
      w: role === 'land' ? 1020 : 430,
      h: role === 'land' ? 350 : 270,
      rot: -0.52,
      kind: role,
    });
  }
  // 9 basin strongholds (2 in each of the 4 basins + 1 central crossroads fort)
  const basinPts: Array<[number, number]> = [
    [8400, 1700], [6600, 1900],
    [8400, 9500], [10200, 9300],
    [2200, 5600], [3800, 4800],
    [14600, 5600], [13000, 6400],
    [8400, 5600],
  ];
  for (const [cx, cy] of basinPts) {
    const role = roleOf(lands.length, 38);
    lands.push({ cx, cy, w: role === 'land' ? 820 : 420, h: role === 'land' ? 380 : 270, rot: (r() - 0.5) * 0.6, kind: role });
  }
  const seas = makeGridSeas([
    [8400, 2600, 3800, 2200], [8400, 8600, 3800, 2200],
    [2600, 5600, 2800, 3400], [14200, 5600, 2800, 3400],
    [5400, 1800, 2400, 2000], [11400, 1800, 2400, 2000],
    [5400, 9400, 2400, 2000], [11400, 9400, 2400, 2000],
    [4800, 5600, 2000, 2200], [12000, 5600, 2000, 2200],
  ]);
  return assembleMap('four-seas', 'Four Seas', 19, lands, seas);
}

/* --- 20. Far Reaches: six balanced regional island groups separated by wide bluewater --- */
function buildFarReaches(): MapDef {
  const r = det(2020);
  const lands: LandSlot[] = [];
  // Hexagonal placement of 6 distinct regional theaters across the torus
  const regions: Array<[number, number, number]> = [
    [2400, 2400, 6], [8400, 1900, 6], [14400, 2400, 6],
    [2400, 8800, 6], [8400, 9300, 6], [14400, 8800, 6],
  ];
  for (let reg = 0; reg < regions.length; reg++) {
    const [rx, ry, count] = regions[reg]!;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + reg * 0.4;
      const dist = i === 0 ? 0 : 1280;
      const role = roleOf(lands.length, 38);
      lands.push({
        cx: rx + Math.cos(a) * dist * 1.18,
        cy: ry + Math.sin(a) * dist * 0.85,
        w: role === 'land' ? (i === 0 ? 1150 : 760) : 430,
        h: role === 'land' ? (i === 0 ? 480 : 340) : 280,
        rot: a + (r() - 0.5) * 0.4,
        kind: role,
      });
    }
  }
  // 2 prized central mid-ocean islands
  lands.push({ cx: 7300, cy: 5600, w: 920, h: 420, rot: -0.22, kind: 'port' });
  lands.push({ cx: 9500, cy: 5600, w: 880, h: 380, rot: 0.22, kind: 'airbase' });
  const seas = makeGridSeas([
    [5400, 2400, 2800, 2600], [11400, 2400, 2800, 2600],
    [5400, 8800, 2800, 2600], [11400, 8800, 2800, 2600],
    [2400, 5600, 3200, 2800], [8400, 5600, 3200, 2600], [14400, 5600, 3200, 2800],
    [5400, 5600, 2400, 2400], [11400, 5600, 2400, 2400], [8400, 5600, 1800, 1800],
  ]);
  return assembleMap('far-reaches', 'Far Reaches', 20, lands, seas);
}

/** All 20 random maps available for regular matches. */
export const RANDOM_MAPS: readonly MapDef[] = [
  { id: DEFAULT_MAP_ID, name: 'Bluewater Archipelago', specs: BLUEWATER_SPECS },
  buildIronStrait(),
  buildCrescentAtoll(),
  buildTwinContinents(),
  buildNorthernFjords(),
  buildCalderaBasin(),
  buildTridentChannel(),
  buildBarrierChain(),
  buildShatteredDelta(),
  buildCompassRose(),
  buildEmeraldSound(),
  buildCorsairNarrows(),
  buildOuterSkerries(),
  buildEquatorialBelt(),
  buildAnvilPeninsula(),
  buildHalcyonRing(),
  buildMeridianDivide(),
  buildStormBight(),
  buildFourSeas(),
  buildFarReaches(),
];

export const ALL_MAPS: readonly MapDef[] = [...RANDOM_MAPS, KOTH_MAP];

const BY_ID = new Map<string, MapDef>(ALL_MAPS.map((m) => [m.id, m]));

export function getMapDef(id?: string): MapDef {
  if (id && BY_ID.has(id)) return BY_ID.get(id)!;
  return BY_ID.get(DEFAULT_MAP_ID)!;
}

/** Deterministic random map pick from a match seed (King of the Hill always uses Mount Halcyon). */
export function pickMapId(seed: number, mode?: string): string {
  if (mode === 'kinghill') return KOTH_MAP_ID;
  const idx = ((Math.imul(seed | 0, 2654435761) >>> 0) % RANDOM_MAPS.length);
  return RANDOM_MAPS[idx]!.id;
}
