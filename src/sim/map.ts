import { MAP_H, MAP_W } from './constants';
import { polyCentroid } from './math';
import type { TerritoryDef, Vec2 } from './types';

function rect(cx: number, cy: number, w: number, h: number, jitter = 0): Vec2[] {
  const hw = w / 2;
  const hh = h / 3;
  // Soft irregular coastal outline (deterministic offsets from position).
  const pts: Vec2[] = [];
  const steps = 10;
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    const ang = t * Math.PI * 2 - Math.PI / 2;
    const rx = hw * (0.85 + 0.15 * Math.sin(ang * 3 + cx * 0.01));
    const ry = hh * (0.9 + 0.12 * Math.cos(ang * 2 + cy * 0.01));
    const jx = jitter * Math.sin(ang * 5 + cx);
    const jy = jitter * Math.cos(ang * 4 + cy);
    pts.push({ x: cx + Math.cos(ang) * rx + jx, y: cy + Math.sin(ang) * ry + jy });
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
    // Western home waters / islands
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
      poly: rect(780, 1180, 280, 200, 8),
      neighbors: [],
      income: 18,
      depot: { x: 780, y: 1180 },
    },
    {
      name: 'Meridian Hills',
      kind: 'land',
      poly: rect(980, 980, 320, 260, 12),
      neighbors: [],
      income: 12,
      depot: { x: 980, y: 980 },
    },
    {
      name: 'West Reach Airfield',
      kind: 'airbase',
      poly: rect(720, 1980, 260, 180, 6),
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
    // Central archipelago
    {
      name: 'Iron Atoll',
      kind: 'land',
      poly: rect(2100, 900, 380, 280, 14),
      neighbors: [],
      income: 14,
      depot: { x: 2100, y: 900 },
    },
    {
      name: 'Iron Pier',
      kind: 'port',
      poly: rect(2280, 1180, 240, 170, 7),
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
      poly: rect(2500, 2300, 420, 300, 16),
      neighbors: [],
      income: 13,
      depot: { x: 2500, y: 2300 },
    },
    {
      name: 'Strand Harbor',
      kind: 'port',
      poly: rect(2320, 2480, 240, 160, 6),
      neighbors: [],
      income: 18,
      depot: { x: 2320, y: 2480 },
    },
    {
      name: 'Crow Nest Field',
      kind: 'airbase',
      poly: rect(2680, 2100, 240, 160, 5),
      neighbors: [],
      income: 15,
      depot: { x: 2680, y: 2100 },
    },
    // North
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
      poly: rect(3000, 520, 300, 220, 10),
      neighbors: [],
      income: 11,
      depot: { x: 3000, y: 520 },
    },
    {
      name: 'Watchtower Docks',
      kind: 'port',
      poly: rect(3180, 700, 220, 150, 5),
      neighbors: [],
      income: 17,
      depot: { x: 3180, y: 700 },
    },
    // East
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
      poly: rect(3900, 1100, 360, 280, 12),
      neighbors: [],
      income: 14,
      depot: { x: 3900, y: 1100 },
    },
    {
      name: 'Shelf Port',
      kind: 'port',
      poly: rect(3720, 1320, 240, 160, 6),
      neighbors: [],
      income: 19,
      depot: { x: 3720, y: 1320 },
    },
    {
      name: 'East Flank Strip',
      kind: 'airbase',
      poly: rect(4040, 1680, 240, 160, 5),
      neighbors: [],
      income: 15,
      depot: { x: 4040, y: 1680 },
    },
    {
      name: 'Ash Lagoon',
      kind: 'land',
      poly: rect(3600, 2400, 380, 280, 13),
      neighbors: [],
      income: 12,
      depot: { x: 3600, y: 2400 },
    },
    {
      name: 'Lagoon Quay',
      kind: 'port',
      poly: rect(3420, 2560, 230, 150, 5),
      neighbors: [],
      income: 16,
      depot: { x: 3420, y: 2560 },
    },
    // Southern sea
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
      poly: rect(1400, 2500, 300, 220, 10),
      neighbors: [],
      income: 10,
      depot: { x: 1400, y: 2500 },
    },
  ];

  const territories: TerritoryDef[] = defs.map((d, i) => ({ ...d, id: i, neighbors: [] }));

  // Neighbor links by proximity of centroids.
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
  // Prefer land/port/airbase over sea when overlapping edges.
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
