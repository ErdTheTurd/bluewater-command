import { MAP_H, MAP_W } from './constants';
import { pointInPoly, TAU } from './math';
import { unwrapNear, wrapDelta, wrapDelta1, wrapDist, wrapPos } from './wrap';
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
 * Natural island outline: a star-shaped sum of low harmonics.
 * For long strips (aspect > ~2.4), pinch the short axis and add bay/cape
 * modulation so coasts feel hand-placed rather than noisy blobs.
 */
/** Public island outline builder for runtime-created cays. */
export function makeIslandPoly(
  cx: number,
  cy: number,
  w: number,
  h: number,
  seed: number,
  rot = 0,
): Vec2[] {
  return island(cx, cy, w, h, seed, rot);
}

function island(cx: number, cy: number, w: number, h: number, seed: number, rot = 0): Vec2[] {
  const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
  const strip = aspect > 2.35;
  const steps = strip ? 220 : 168;
  const amp = HARMONICS.map(([k, a]) => a * (0.55 + 0.85 * hash3(seed, k, 1)));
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
    // Long strips: smooth sin^2 flattening (no abs kinks) plus gentle bays.
    if (strip) {
      const along = Math.cos(th);
      const across = Math.sin(th);
      const along2 = along * along;
      const across2 = across * across;
      r *= 0.84 + 0.2 * along2;
      r *= 1 - 0.1 * across2;
      r *= 1 + 0.06 * Math.sin(th * 3 + hash3(seed, 3, 9) * TAU) * across2;
      r *= 1 + 0.05 * Math.cos(th * 2 + hash3(seed, 5, 9) * TAU) * along2;
    }
    r = Math.max(0.58, Math.min(1.38, r));
    const ex = Math.cos(th) * r * (w / 2);
    const ey = Math.sin(th) * r * (h / 2);
    pts.push({ x: cx + ex * cr - ey * sr, y: cy + ex * sr + ey * cr });
  }
  if (strip) {
    // One Laplacian pass keeps strip tips from pinching into spikes.
    const smoothed: Vec2[] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[(i + n - 1) % n]!;
      const b = pts[i]!;
      const c = pts[(i + 1) % n]!;
      smoothed.push({ x: (a.x + b.x * 2 + c.x) / 4, y: (a.y + b.y * 2 + c.y) / 4 });
    }
    return smoothed;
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

/**
 * Hand-laid theater on the 16800×11200 torus.
 * Long continent strips, island chains, peninsulas, channels, and a few
 * seam-straddling masses so wrap reads as one continuous ocean.
 * Hub ports for starting fleets are named with "Port" — indices are
 * discovered dynamically in sim.ts.
 */
const SPECS: Spec[] = [
  // —— Western approaches ——
  { name: 'Bluewater Roads', kind: 'sea', income: 8, cx: 1400, cy: 5600, w: 2200, h: 2800 },
  { name: 'Port Halloran', kind: 'port', income: 22, cx: 1680, cy: 3800, w: 520, h: 360, seed: 11, rot: -0.18 },
  { name: 'Halloran Reach', kind: 'land', income: 18, cx: 2900, cy: 3100, w: 1400, h: 380, seed: 22, rot: 0.08 },
  { name: 'West Reach Field', kind: 'airbase', income: 19, cx: 1700, cy: 7200, w: 480, h: 280, seed: 33, rot: 0.12 },
  { name: 'Cinder Chain', kind: 'land', income: 16, cx: 1100, cy: 9000, w: 980, h: 280, seed: 41, rot: -0.35 },
  { name: 'Port Cinder', kind: 'port', income: 20, cx: 2100, cy: 9600, w: 400, h: 280, seed: 42, rot: 0.2 },

  // —— North-west peninsula & bay ——
  { name: 'North Sound', kind: 'sea', income: 7, cx: 4200, cy: 1400, w: 3600, h: 1600 },
  { name: 'Gull Peninsula', kind: 'land', income: 17, cx: 3600, cy: 2200, w: 420, h: 1600, seed: 51, rot: 0.05 },
  { name: 'Port Gull', kind: 'port', income: 21, cx: 4200, cy: 2800, w: 380, h: 260, seed: 52, rot: -0.25 },
  { name: 'Gull Field', kind: 'airbase', income: 18, cx: 3400, cy: 1200, w: 420, h: 260, seed: 53, rot: 0.15 },
  { name: 'Brine Channel', kind: 'sea', income: 6, cx: 4800, cy: 5200, w: 1600, h: 2600 },

  // —— Central west land mass with strait ——
  { name: 'Grey Spine', kind: 'land', income: 19, cx: 5600, cy: 3800, w: 2200, h: 520, seed: 61, rot: -0.08 },
  { name: 'Port Merrow', kind: 'port', income: 23, cx: 6200, cy: 4600, w: 440, h: 300, seed: 62, rot: 0.22 },
  { name: 'Merrow Field', kind: 'airbase', income: 18, cx: 5000, cy: 3200, w: 400, h: 240, seed: 63, rot: -0.1 },
  { name: 'Midsea Bank', kind: 'sea', income: 7, cx: 8400, cy: 5600, w: 2800, h: 3200 },
  { name: 'Knife Strait', kind: 'sea', income: 5, cx: 5600, cy: 5600, w: 900, h: 1800 },

  // —— Southern long strand (continent strip) ——
  { name: 'Long Strand', kind: 'land', income: 20, cx: 7200, cy: 8800, w: 3200, h: 480, seed: 71, rot: 0.04 },
  { name: 'Strand Harbor', kind: 'port', income: 22, cx: 5800, cy: 9200, w: 420, h: 300, seed: 72, rot: -0.28 },
  { name: 'Strand Field', kind: 'airbase', income: 18, cx: 8600, cy: 8400, w: 400, h: 250, seed: 73, rot: 0.18 },
  { name: 'Southern Drift', kind: 'sea', income: 6, cx: 8400, cy: 10200, w: 5200, h: 1400 },
  { name: 'Low Reef Field', kind: 'airbase', income: 17, cx: 4200, cy: 9800, w: 440, h: 260, seed: 74, rot: 0.1 },

  // —— Crow / Pike northern chain ——
  { name: "Crow's Nest", kind: 'airbase', income: 19, cx: 9600, cy: 6400, w: 420, h: 260, seed: 81, rot: -0.18 },
  { name: 'Crow Chain', kind: 'land', income: 17, cx: 10200, cy: 5200, w: 1600, h: 360, seed: 82, rot: 0.55 },
  { name: 'Port Crow', kind: 'port', income: 21, cx: 9800, cy: 4600, w: 400, h: 280, seed: 83, rot: 0.3 },
  { name: 'Pike Field', kind: 'airbase', income: 18, cx: 11200, cy: 1800, w: 420, h: 260, seed: 91, rot: 0.2 },
  { name: 'Port Pike', kind: 'port', income: 20, cx: 11800, cy: 2800, w: 400, h: 280, seed: 92, rot: -0.12 },
  { name: 'Pike Ridge', kind: 'land', income: 17, cx: 12400, cy: 2200, w: 1400, h: 340, seed: 93, rot: -0.4 },

  // —— Eastern shelf & Kessler ——
  { name: 'East Approaches', kind: 'sea', income: 7, cx: 14200, cy: 4800, w: 2600, h: 3000 },
  { name: 'East Shelf', kind: 'land', income: 19, cx: 13800, cy: 4000, w: 1800, h: 520, seed: 101, rot: 0.12 },
  { name: 'Port Kessler', kind: 'port', income: 22, cx: 13200, cy: 5000, w: 440, h: 300, seed: 102, rot: 0.28 },
  { name: 'East Strip', kind: 'airbase', income: 19, cx: 14800, cy: 6200, w: 440, h: 260, seed: 103, rot: -0.32 },
  { name: 'Kessler Barrens', kind: 'land', income: 16, cx: 14600, cy: 3400, w: 900, h: 320, seed: 104, rot: 0.45 },

  // —— Reed lagoon south-east ——
  { name: 'Reed Lagoon', kind: 'land', income: 18, cx: 12800, cy: 8600, w: 1100, h: 700, seed: 111, rot: 0.18 },
  { name: 'Port Reed', kind: 'port', income: 20, cx: 11800, cy: 9200, w: 400, h: 280, seed: 112, rot: -0.15 },
  { name: 'Reed Field', kind: 'airbase', income: 17, cx: 13600, cy: 9400, w: 400, h: 250, seed: 113, rot: 0.08 },

  // —— Central isthmus / continent strip (north–south) ——
  { name: 'Isthmus March', kind: 'land', income: 20, cx: 8400, cy: 3600, w: 480, h: 2400, seed: 121, rot: 0.02 },
  { name: 'Port Isthmus', kind: 'port', income: 22, cx: 9000, cy: 2800, w: 400, h: 280, seed: 122, rot: -0.2 },
  { name: 'Isthmus Field', kind: 'airbase', income: 18, cx: 7800, cy: 4800, w: 380, h: 240, seed: 123, rot: 0.25 },
  { name: 'Narrow Gate', kind: 'sea', income: 5, cx: 8400, cy: 7000, w: 1100, h: 900 },

  // —— Far west seam-straddling chain (crosses x=0) ——
  { name: 'Seam Shoals', kind: 'land', income: 17, cx: 80, cy: 5600, w: 1600, h: 360, seed: 131, rot: 0.1 },
  { name: 'Port Seam', kind: 'port', income: 21, cx: 16400, cy: 5200, w: 400, h: 280, seed: 132, rot: -0.22 },
  { name: 'Seam Field', kind: 'airbase', income: 18, cx: 400, cy: 6400, w: 400, h: 250, seed: 133, rot: 0.3 },

  // —— Far north seam strip (crosses y=0); keep south-side port clear across wrap ——
  { name: 'Polar Band', kind: 'land', income: 16, cx: 8400, cy: 60, w: 2000, h: 300, seed: 141, rot: 0.0 },
  { name: 'Port Polar', kind: 'port', income: 19, cx: 4200, cy: 10600, w: 380, h: 260, seed: 142, rot: 0.15 },
  { name: 'Polar Field', kind: 'airbase', income: 17, cx: 9600, cy: 520, w: 380, h: 240, seed: 143, rot: -0.1 },

  // —— Additional chains for land campaigns ——
  { name: 'Copper Keys', kind: 'land', income: 15, cx: 2800, cy: 5600, w: 700, h: 280, seed: 151, rot: 0.6 },
  { name: 'Copper Field', kind: 'airbase', income: 16, cx: 3200, cy: 6200, w: 360, h: 230, seed: 152, rot: -0.4 },
  { name: 'Ash Atoll', kind: 'land', income: 15, cx: 10800, cy: 7400, w: 640, h: 420, seed: 161, rot: 0.35 },
  { name: 'Port Ash', kind: 'port', income: 19, cx: 11200, cy: 8000, w: 380, h: 260, seed: 162, rot: -0.18 },
  { name: 'Tin Ribbon', kind: 'land', income: 16, cx: 15000, cy: 8000, w: 1800, h: 320, seed: 171, rot: -0.12 },
  { name: 'Port Tin', kind: 'port', income: 20, cx: 15600, cy: 8600, w: 400, h: 280, seed: 172, rot: 0.25 },
  { name: 'Tin Field', kind: 'airbase', income: 17, cx: 14400, cy: 7600, w: 380, h: 240, seed: 173, rot: 0.05 },

  // —— Inner lakes / bays as sea zones ——
  { name: 'Halloran Bay', kind: 'sea', income: 5, cx: 2400, cy: 4400, w: 1400, h: 1200 },
  { name: 'Strand Reach', kind: 'sea', income: 5, cx: 7200, cy: 7800, w: 2000, h: 1000 },
  { name: 'East Drift', kind: 'sea', income: 6, cx: 15000, cy: 2000, w: 2200, h: 1800 },
  { name: 'Reed Sound', kind: 'sea', income: 5, cx: 12000, cy: 10000, w: 2000, h: 1200 },

  // —— Extra inland pads ——
  { name: 'Moss Downs', kind: 'land', income: 15, cx: 6400, cy: 2400, w: 720, h: 480, seed: 181, rot: 0.4 },
  { name: 'Moss Field', kind: 'airbase', income: 16, cx: 7000, cy: 2000, w: 360, h: 230, seed: 182, rot: -0.2 },
  { name: 'Salt March', kind: 'land', income: 15, cx: 10000, cy: 9600, w: 900, h: 360, seed: 191, rot: 0.08 },
  { name: 'Broken Quay', kind: 'port', income: 18, cx: 4800, cy: 6800, w: 380, h: 260, seed: 201, rot: 0.35 },
  { name: 'Quay Field', kind: 'airbase', income: 16, cx: 5200, cy: 7400, w: 360, h: 230, seed: 202, rot: -0.15 },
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

/** Reference point for unwrap — prefer depot/centre stored on the def when available. */
function polyRef(poly: ReadonlyArray<Vec2>): Vec2 {
  return centroid(poly);
}

export function distToPoly(px: number, py: number, poly: ReadonlyArray<Vec2>): number {
  return nearestShore(poly, px, py).depth;
}

/**
 * Closest shoreline point and unit outward normal (land → water).
 * Query is unwrapped near the polygon so islands that straddle a seam still
 * collide correctly.
 */
export function nearestShore(
  poly: ReadonlyArray<Vec2>,
  px: number,
  py: number,
): { x: number; y: number; nx: number; ny: number; depth: number; inside: boolean } {
  const ref = polyRef(poly);
  const q = unwrapNear(px, py, ref.x, ref.y);
  let best = Infinity;
  let qx = q.x;
  let qy = q.y;
  let tx = 1;
  let ty = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
    const sx = a.x + dx * t;
    const sy = a.y + dy * t;
    const d = Math.hypot(q.x - sx, q.y - sy);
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
  let nx = -ty;
  let ny = tx;
  if (pointInPoly(qx + nx * 2, qy + ny * 2, poly)) {
    nx = -nx;
    ny = -ny;
  }
  return { x: qx, y: qy, nx, ny, depth: best, inside: pointInPoly(q.x, q.y, poly) };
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
        depot: { x: wrapCoordSafe(s.cx), y: wrapCoordSafeY(s.cy) },
        dock: { x: wrapCoordSafe(s.cx), y: wrapCoordSafeY(s.cy) },
        quay: { x: wrapCoordSafe(s.cx), y: wrapCoordSafeY(s.cy) },
        dockAngle: 0,
        axis: 0,
        hasRunway: false,
        bbox,
        bornAt: 0,
        growthCount: 0,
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
      while (r < 800 && pointInPoly(c.x + dx * r, c.y + dy * r, poly)) r += 3;
      const quay = { x: c.x + dx * (r - 2), y: c.y + dy * (r - 2) };
      const dock = { x: c.x + dx * (r + 90), y: c.y + dy * (r + 90) };
      // Toroidal map: no hard edge reject — only require open water clearance.
      let clear = Infinity;
      for (const j of landIdx) {
        if (j === i) continue;
        clear = Math.min(clear, distToPoly(dock.x, dock.y, polys[j]!));
      }
      const towardCentre =
        (dx * wrapDelta(c.x, c.y, MAP_W / 2, MAP_H / 2).x +
          dy * wrapDelta(c.x, c.y, MAP_W / 2, MAP_H / 2).y) /
        4000;
      const score = Math.min(clear, 320) + towardCentre * 20;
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

    // Airbases always have a strip. Ports and larger land masses get a shorter one.
    const hasRunway =
      s.kind === 'airbase' ||
      s.kind === 'port' ||
      (s.kind === 'land' && s.w * s.h >= 280_000);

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
      hasRunway,
      bbox,
      bornAt: 0,
      growthCount: 0,
    };
  });

  for (let i = 0; i < territories.length; i++) {
    const links: { j: number; d: number }[] = [];
    for (let j = 0; j < territories.length; j++) {
      if (i === j) continue;
      const d = wrapDist(cents[i]!.x, cents[i]!.y, cents[j]!.x, cents[j]!.y);
      links.push({ j, d });
    }
    links.sort((a, b) => a.d - b.d);
    const maxLinks = territories[i]!.kind === 'sea' ? 6 : 5;
    for (const L of links.slice(0, maxLinks)) {
      if (L.d > 3200) continue;
      if (!territories[i]!.neighbors.includes(L.j)) territories[i]!.neighbors.push(L.j);
      if (!territories[L.j]!.neighbors.includes(i)) territories[L.j]!.neighbors.push(i);
    }
  }

  cached = territories;
  return territories;
}

function wrapCoordSafe(x: number): number {
  return wrapPos(x, 0).x;
}
function wrapCoordSafeY(y: number): number {
  return wrapPos(0, y).y;
}

/**
 * Point-in-territory with wrap: unwrap the query near the territory's
 * geometric centre so seam-straddling polys still work.
 */
export function pointInTerritory(t: TerritoryDef, x: number, y: number): boolean {
  const refX = (t.bbox.x0 + t.bbox.x1) * 0.5;
  const refY = (t.bbox.y0 + t.bbox.y1) * 0.5;
  const q = unwrapNear(x, y, refX, refY);
  const b = t.bbox;
  // Expand bbox slightly for unwrap float noise.
  if (q.x < b.x0 - 4 || q.x > b.x1 + 4 || q.y < b.y0 - 4 || q.y > b.y1 + 4) return false;
  return pointInPoly(q.x, q.y, t.poly);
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

/**
 * True when (x,y) is inside the territory's AABB expanded by `pad`, using
 * toroidal distance to the box centre. Used to skip expensive shore tests.
 */
export function nearLandBBox(t: TerritoryDef, x: number, y: number, pad: number): boolean {
  const cx = (t.bbox.x0 + t.bbox.x1) * 0.5;
  const cy = (t.bbox.y0 + t.bbox.y1) * 0.5;
  const hx = (t.bbox.x1 - t.bbox.x0) * 0.5 + pad;
  const hy = (t.bbox.y1 - t.bbox.y0) * 0.5 + pad;
  return Math.abs(wrapDelta1(x - cx, MAP_W)) <= hx && Math.abs(wrapDelta1(y - cy, MAP_H)) <= hy;
}

/**
 * Fill `out` with land territories whose expanded bbox covers (x, y).
 * Deterministic: same order as `territories`.
 */
export function landNear(
  territories: readonly TerritoryDef[],
  x: number,
  y: number,
  pad: number,
  out: TerritoryDef[] = [],
): TerritoryDef[] {
  out.length = 0;
  for (const t of territories) {
    if (t.kind === 'sea') continue;
    if (nearLandBBox(t, x, y, pad)) out.push(t);
  }
  return out;
}

export function isLandKind(kind: TerritoryDef['kind']): boolean {
  return kind === 'land' || kind === 'port' || kind === 'airbase';
}

/** Refresh bbox (and keep depot on land) after a runtime poly edit. */
export function recomputeTerritoryGeom(t: TerritoryDef): void {
  t.bbox = bboxOf(t.poly);
  const c = centroid(t.poly);
  if (!pointInPoly(t.depot.x, t.depot.y, t.poly)) {
    t.depot = { x: c.x, y: c.y };
  }
}

/** Wrap onto the torus — replaces the old hard border clamp. */
export function clampToMap(x: number, y: number): Vec2 {
  return wrapPos(x, y);
}

/** @deprecated alias kept for call sites that still say "clamp". */
export const wrapToMap = clampToMap;

export function theaterStats(): { total: number; land: number; ports: number; need: number } {
  const total = SPECS.length;
  const land = SPECS.filter((s) => s.kind !== 'sea').length;
  const ports = SPECS.filter((s) => s.kind === 'port').length;
  const need = Math.ceil(total * 0.6);
  return { total, land, ports, need };
}

export { MAP_W, MAP_H, SPECS };
