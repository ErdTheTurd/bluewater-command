import { MAP_H, MAP_W } from './constants';
import { polyCentroid } from './math';
import type { TerritoryDef, Vec2 } from './types';

/** Deterministic value noise for coast displacement. */
function n2(x: number, y: number, seed: number): number {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fbm(angle: number, seed: number): number {
  const t = angle * 10;
  return (
    (n2(Math.floor(t), seed, 1) - 0.5) * 0.72 +
    (n2(Math.floor(t * 2.3), seed + 3, 2) - 0.5) * 0.38 +
    (n2(Math.floor(t * 5.1), seed + 7, 3) - 0.5) * 0.2 +
    Math.sin(angle * 2.5 + seed * 0.7) * 0.12 +
    Math.sin(angle * 5.5 + seed * 1.9) * 0.08 +
    Math.sin(angle * 11 + seed) * 0.04
  );
}

/**
 * Organic island / coastal outline: dense points with bays and headlands.
 * Collision/ownership uses this polygon; art may refine further.
 */
function island(cx: number, cy: number, w: number, h: number, seed: number): Vec2[] {
  const hw = w / 2;
  const hh = h / 2;
  const steps = 48;
  const pts: Vec2[] = [];
  for (let i = 0; i < steps; i++) {
    const ang = (i / steps) * Math.PI * 2 - Math.PI / 2;
    let lobe = 1 + fbm(ang, seed + Math.floor(cx * 0.01 + cy * 0.01));
    // Deep bays and sharp headlands
    if (n2(i, seed, 11) < 0.16) lobe *= 0.62;
    else if (n2(i, seed, 12) < 0.14) lobe *= 1.22;
    const rx = hw * lobe * (0.86 + 0.12 * Math.cos(ang * 2 + seed));
    const ry = hh * lobe * (0.88 + 0.1 * Math.sin(ang * 3 + seed * 0.5));
    pts.push({
      x: cx + Math.cos(ang) * Math.max(hw * 0.45, rx),
      y: cy + Math.sin(ang) * Math.max(hh * 0.45, ry),
    });
  }
  return pts;
}

function seaZone(cx: number, cy: number, w: number, h: number): Vec2[] {
  const hw = w / 2;
  const hh = h / 2;
  return [
    { x: cx - hw, y: cy - hh },
    { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy + hh },
    { x: cx - hw, y: cy + hh },
  ];
}

/** Finite archipelago theater — land islands, ports, airbases, and sea lanes. */
export function buildTheater(): TerritoryDef[] {
  const defs: Omit<TerritoryDef, 'id'>[] = [
    {
      name: 'Bluewater Roads',
      kind: 'sea',
      poly: seaZone(520, 1600, 700, 900),
      neighbors: [],
      income: 8,
      depot: { x: 520, y: 1600 },
    },
    {
      name: 'Cape Meridian',
      kind: 'port',
      poly: island(780, 1180, 300, 220, 11),
      neighbors: [],
      income: 18,
      depot: { x: 780, y: 1180 },
    },
    {
      name: 'Meridian Hills',
      kind: 'land',
      poly: island(980, 980, 340, 280, 22),
      neighbors: [],
      income: 12,
      depot: { x: 980, y: 980 },
    },
    {
      name: 'West Reach Airfield',
      kind: 'airbase',
      poly: island(720, 1980, 280, 200, 33),
      neighbors: [],
      income: 16,
      depot: { x: 720, y: 1980 },
    },
    {
      name: 'Brine Channel',
      kind: 'sea',
      poly: seaZone(1400, 1600, 800, 1100),
      neighbors: [],
      income: 6,
      depot: { x: 1400, y: 1600 },
    },
    {
      name: 'Iron Atoll',
      kind: 'land',
      poly: island(2100, 900, 400, 300, 44),
      neighbors: [],
      income: 14,
      depot: { x: 2100, y: 900 },
    },
    {
      name: 'Iron Pier',
      kind: 'port',
      poly: island(2280, 1180, 260, 190, 55),
      neighbors: [],
      income: 20,
      depot: { x: 2280, y: 1180 },
    },
    {
      name: 'Midsea Bank',
      kind: 'sea',
      poly: seaZone(2400, 1600, 900, 1200),
      neighbors: [],
      income: 7,
      depot: { x: 2400, y: 1600 },
    },
    {
      name: 'Sandline Strand',
      kind: 'land',
      poly: island(2500, 2300, 440, 320, 66),
      neighbors: [],
      income: 13,
      depot: { x: 2500, y: 2300 },
    },
    {
      name: 'Strand Harbor',
      kind: 'port',
      poly: island(2320, 2480, 260, 180, 77),
      neighbors: [],
      income: 18,
      depot: { x: 2320, y: 2480 },
    },
    {
      name: 'Crow Nest Field',
      kind: 'airbase',
      poly: island(2680, 2100, 260, 180, 88),
      neighbors: [],
      income: 15,
      depot: { x: 2680, y: 2100 },
    },
    {
      name: 'Northwatch Sound',
      kind: 'sea',
      poly: seaZone(2400, 420, 1600, 520),
      neighbors: [],
      income: 6,
      depot: { x: 2400, y: 420 },
    },
    {
      name: 'Watchtower Isle',
      kind: 'land',
      poly: island(3000, 520, 320, 240, 99),
      neighbors: [],
      income: 11,
      depot: { x: 3000, y: 520 },
    },
    {
      name: 'Watchtower Docks',
      kind: 'port',
      poly: island(3180, 700, 240, 170, 101),
      neighbors: [],
      income: 17,
      depot: { x: 3180, y: 700 },
    },
    {
      name: 'Coral Approaches',
      kind: 'sea',
      poly: seaZone(3800, 1400, 800, 1000),
      neighbors: [],
      income: 7,
      depot: { x: 3800, y: 1400 },
    },
    {
      name: 'Coral Shelf',
      kind: 'land',
      poly: island(3900, 1100, 380, 300, 112),
      neighbors: [],
      income: 14,
      depot: { x: 3900, y: 1100 },
    },
    {
      name: 'Shelf Port',
      kind: 'port',
      poly: island(3720, 1320, 260, 180, 123),
      neighbors: [],
      income: 19,
      depot: { x: 3720, y: 1320 },
    },
    {
      name: 'East Flank Strip',
      kind: 'airbase',
      poly: island(4040, 1680, 260, 180, 134),
      neighbors: [],
      income: 15,
      depot: { x: 4040, y: 1680 },
    },
    {
      name: 'Ash Lagoon',
      kind: 'land',
      poly: island(3600, 2400, 400, 300, 145),
      neighbors: [],
      income: 12,
      depot: { x: 3600, y: 2400 },
    },
    {
      name: 'Lagoon Quay',
      kind: 'port',
      poly: island(3420, 2560, 250, 170, 156),
      neighbors: [],
      income: 16,
      depot: { x: 3420, y: 2560 },
    },
    {
      name: 'Southern Drift',
      kind: 'sea',
      poly: seaZone(2400, 2900, 1800, 500),
      neighbors: [],
      income: 5,
      depot: { x: 2400, y: 2900 },
    },
    {
      name: 'Low Reef',
      kind: 'land',
      poly: island(1400, 2500, 320, 240, 167),
      neighbors: [],
      income: 10,
      depot: { x: 1400, y: 2500 },
    },
  ];

  const territories: TerritoryDef[] = defs.map((d, i) => ({ ...d, id: i, neighbors: [] }));

  const cents = territories.map((t) => polyCentroid(t.poly));
  for (let i = 0; i < territories.length; i++) {
    const links: { j: number; d: number }[] = [];
    for (let j = 0; j < territories.length; j++) {
      if (i === j) continue;
      const d = Math.hypot(cents[i]!.x - cents[j]!.x, cents[i]!.y - cents[j]!.y);
      links.push({ j, d });
    }
    links.sort((a, b) => a.d - b.d);
    const maxLinks = territories[i]!.kind === 'sea' ? 5 : 4;
    for (const L of links.slice(0, maxLinks)) {
      if (L.d > 1400) continue;
      if (!territories[i]!.neighbors.includes(L.j)) territories[i]!.neighbors.push(L.j);
      if (!territories[L.j]!.neighbors.includes(i)) territories[L.j]!.neighbors.push(i);
    }
  }

  return territories;
}

export function territoryAt(
  territories: TerritoryDef[],
  x: number,
  y: number,
): TerritoryDef | null {
  let sea: TerritoryDef | null = null;
  for (const t of territories) {
    if (pointInPolyFast(x, y, t.poly)) {
      if (t.kind === 'sea') sea = t;
      else return t;
    }
  }
  return sea;
}

function pointInPolyFast(x: number, y: number, poly: Vec2[]): boolean {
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

export function isLandKind(kind: TerritoryDef['kind']): boolean {
  return kind === 'land' || kind === 'port' || kind === 'airbase';
}

export function clampToMap(x: number, y: number): Vec2 {
  return {
    x: Math.max(40, Math.min(MAP_W - 40, x)),
    y: Math.max(40, Math.min(MAP_H - 40, y)),
  };
}

export { MAP_W, MAP_H };
