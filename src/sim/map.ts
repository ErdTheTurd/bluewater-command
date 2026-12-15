import { MAP_H, MAP_W } from './constants';
import { pointInPoly, TAU } from './math';
import type { TerritoryDef, TerritoryKind, Vec2 } from './types';

function hash3(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const HARMONICS: ReadonlyArray<readonly [number, number]> = [
  [2, 0.12],
  [3, 0.1],
  [4, 0.07],
  [5, 0.05],
  [6, 0.034],
  [9, 0.02],
  [13, 0.011],
];

/**
 * Natural island outline: a star-shaped sum of low harmonics. Smooth by
 * construction (no spikes, no noise stars), dense enough to render directly.
 */
function island(cx: number, cy: number, w: number, h: number, seed: number, rot = 0): Vec2[] {
  const steps = 168;
  const amp = HARMONICS.map(([k, a]) => a * (0.6 + 0.8 * hash3(seed, k, 1)));
  const phase = HARMONICS.map(([k]) => hash3(seed, k, 2) * TAU);
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const pts: Vec2[] = [];
  for (let i = 0; i < steps; i++) {
    const th = (i / steps) * TAU;
    let r = 1;
    for (let k = 0; k < HARMONICS.length; k++) {
      r += amp[k]! * Math.cos(HARMONICS[k]![0] * th + phase[k]!);
    }
    r = Math.max(0.62, Math.min(1.38, r));
    const ex = Math.cos(th) * r * (w / 2);
    const ey = Math.sin(th) * r * (h / 2);
    pts.push({ x: cx + ex * cr - ey * sr, y: cy + ex * sr + ey * cr });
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

interface Spec {
  name: string;
  kind: TerritoryKind;
  income: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  seed?: number;
  rot?: number;
}

/** Order matters: hub indices in `sim.ts` refer to ports by position. */
const SPECS: Spec[] = [
  { name: 'Bluewater Roads', kind: 'sea', income: 8, cx: 520, cy: 1600, w: 700, h: 900 },
  { name: 'Port Halloran', kind: 'port', income: 20, cx: 640, cy: 1060, w: 340, h: 240, seed: 11, rot: -0.2 },
  { name: 'Halloran Hills', kind: 'land', income: 16, cx: 1120, cy: 820, w: 460, h: 340, seed: 22, rot: 0.3 },
  { name: 'West Reach Field', kind: 'airbase', income: 18, cx: 640, cy: 2060, w: 380, h: 220, seed: 33, rot: 0.1 },
  { name: 'Brine Channel', kind: 'sea', income: 6, cx: 1400, cy: 1600, w: 800, h: 1100 },
  { name: 'Grey Atoll', kind: 'land', income: 18, cx: 2060, cy: 780, w: 520, h: 360, seed: 44, rot: -0.15 },
  { name: 'Port Merrow', kind: 'port', income: 22, cx: 2380, cy: 1240, w: 320, h: 230, seed: 55, rot: 0.25 },
  { name: 'Midsea Bank', kind: 'sea', income: 7, cx: 2400, cy: 1600, w: 900, h: 1200 },
  { name: 'Long Strand', kind: 'land', income: 17, cx: 2420, cy: 2330, w: 560, h: 380, seed: 66, rot: 0.12 },
  { name: 'Strand Harbor', kind: 'port', income: 20, cx: 1960, cy: 2560, w: 300, h: 220, seed: 77, rot: -0.3 },
  { name: "Crow's Nest", kind: 'airbase', income: 18, cx: 3060, cy: 2020, w: 360, h: 210, seed: 88, rot: -0.2 },
  { name: 'North Sound', kind: 'sea', income: 6, cx: 2400, cy: 420, w: 1600, h: 520 },
  { name: 'Pike Field', kind: 'airbase', income: 17, cx: 3060, cy: 520, w: 360, h: 210, seed: 99, rot: 0.2 },
  { name: 'Port Pike', kind: 'port', income: 19, cx: 3480, cy: 860, w: 300, h: 210, seed: 101, rot: -0.1 },
  { name: 'East Approaches', kind: 'sea', income: 7, cx: 3800, cy: 1400, w: 800, h: 1000 },
  { name: 'East Shelf', kind: 'land', income: 18, cx: 4040, cy: 1180, w: 500, h: 350, seed: 112, rot: 0.1 },
  { name: 'Port Kessler', kind: 'port', income: 21, cx: 3560, cy: 1440, w: 320, h: 220, seed: 123, rot: 0.3 },
  { name: 'East Strip', kind: 'airbase', income: 18, cx: 4260, cy: 1800, w: 370, h: 210, seed: 134, rot: -0.35 },
  { name: 'Reed Lagoon', kind: 'land', income: 16, cx: 3720, cy: 2440, w: 520, h: 360, seed: 145, rot: 0.2 },
  { name: 'Port Reed', kind: 'port', income: 18, cx: 3240, cy: 2760, w: 300, h: 200, seed: 156, rot: -0.15 },
  { name: 'Southern Drift', kind: 'sea', income: 5, cx: 2400, cy: 2900, w: 1800, h: 500 },
  { name: 'Low Reef Field', kind: 'airbase', income: 16, cx: 1300, cy: 2640, w: 380, h: 220, seed: 167, rot: 0.1 },
];

export function bboxOf(poly: ReadonlyArray<Vec2>): TerritoryDef['bbox'] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of poly) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

function centroid(poly: ReadonlyArray<Vec2>): Vec2 {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  return { x: x / poly.length, y: y / poly.length };
}

export function distToPoly(px: number, py: number, poly: ReadonlyArray<Vec2>): number {
  return nearestShore(poly, px, py).depth;
}

/**
 * Closest shoreline point and unit outward normal (land → water).
 * `depth` is distance to the boundary; the point is inside the poly when `inside`.
 */
export function nearestShore(
  poly: ReadonlyArray<Vec2>,
  px: number,
  py: number,
): { x: number; y: number; nx: number; ny: number; depth: number; inside: boolean } {
  let best = Infinity;
  let qx = px;
  let qy = py;
  let tx = 1;
  let ty = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
    const sx = a.x + dx * t;
    const sy = a.y + dy * t;
    const d = Math.hypot(px - sx, py - sy);
    if (d < best) {
      best = d;
      qx = sx;
      qy = sy;
      tx = dx;
      ty = dy;
    }
  }
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl;
  ty /= tl;
  // Outward normal: perpendicular that points into open water.
  let nx = -ty;
  let ny = tx;
  if (pointInPoly(qx + nx * 2, qy + ny * 2, poly)) {
    nx = -nx;
    ny = -ny;
  }
  return { x: qx, y: qy, nx, ny, depth: best, inside: pointInPoly(px, py, poly) };
}

let cached: TerritoryDef[] | null = null;

/** Finite archipelago theater: land islands, ports, airbases and sea lanes. */
export function buildTheater(): TerritoryDef[] {
  if (cached) return cached;
  const polys = SPECS.map((s) =>
    s.kind === 'sea' ? seaZone(s.cx, s.cy, s.w, s.h) : island(s.cx, s.cy, s.w, s.h, s.seed ?? 1, s.rot ?? 0),
  );
  const cents = polys.map(centroid);
  const landIdx = SPECS.map((s, i) => (s.kind === 'sea' ? -1 : i)).filter((i) => i >= 0);

  const territories: TerritoryDef[] = SPECS.map((s, i) => {
    const poly = polys[i]!;
    const c = cents[i]!;
    const bbox = bboxOf(poly);
    if (s.kind === 'sea') {
      return {
        id: i,
        name: s.name,
        kind: s.kind,
        poly,
        neighbors: [],
        income: s.income,
        depot: { x: s.cx, y: s.cy },
        dock: { x: s.cx, y: s.cy },
        quay: { x: s.cx, y: s.cy },
        dockAngle: 0,
        axis: 0,
        bbox,
      };
    }

    // Choose the open-water approach: best clearance from every other island.
    let bestScore = -Infinity;
    let bestAng = 0;
    let bestQuay = c;
    let bestDock = c;
    for (let k = 0; k < 28; k++) {
      const ang = (k / 28) * TAU;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      let r = 10;
      while (r < 600 && pointInPoly(c.x + dx * r, c.y + dy * r, poly)) r += 3;
      const quay = { x: c.x + dx * (r - 2), y: c.y + dy * (r - 2) };
      const dock = { x: c.x + dx * (r + 78), y: c.y + dy * (r + 78) };
      if (dock.x < 140 || dock.y < 140 || dock.x > MAP_W - 140 || dock.y > MAP_H - 140) continue;
      let clear = Infinity;
      for (const j of landIdx) {
        if (j === i) continue;
        clear = Math.min(clear, distToPoly(dock.x, dock.y, polys[j]!));
      }
      const towardCentre = (dx * (MAP_W / 2 - c.x) + dy * (MAP_H / 2 - c.y)) / 2000;
      const score = Math.min(clear, 260) + towardCentre * 20;
      if (score > bestScore) {
        bestScore = score;
        bestAng = ang;
        bestQuay = quay;
        bestDock = dock;
      }
    }

    const axis = (s.rot ?? 0) + (s.w >= s.h ? 0 : Math.PI / 2);
    let depot = c;
    if (s.kind === 'port') {
      depot = {
        x: bestQuay.x - Math.cos(bestAng) * 70,
        y: bestQuay.y - Math.sin(bestAng) * 70,
      };
      if (!pointInPoly(depot.x, depot.y, poly)) depot = c;
    }

    return {
      id: i,
      name: s.name,
      kind: s.kind,
      poly,
      neighbors: [],
      income: s.income,
      depot,
      dock: bestDock,
      quay: bestQuay,
      dockAngle: bestAng,
      axis,
      bbox,
    };
  });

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

  cached = territories;
  return territories;
}

export function pointInTerritory(t: TerritoryDef, x: number, y: number): boolean {
  const b = t.bbox;
  if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return false;
  return pointInPoly(x, y, t.poly);
}

export function territoryAt(territories: TerritoryDef[], x: number, y: number): TerritoryDef | null {
  let sea: TerritoryDef | null = null;
  for (const t of territories) {
    if (pointInTerritory(t, x, y)) {
      if (t.kind === 'sea') sea = t;
      else return t;
    }
  }
  return sea;
}

/** The land territory under a point, or null over open water. */
export function landAt(territories: TerritoryDef[], x: number, y: number): TerritoryDef | null {
  for (const t of territories) {
    if (t.kind !== 'sea' && pointInTerritory(t, x, y)) return t;
  }
  return null;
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
