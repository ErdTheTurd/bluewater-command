import { MAP_H, MAP_W } from './constants';
import { pointInPoly, TAU } from './math';
import { unwrapNear, wrapDelta, wrapDelta1, wrapDist, wrapPos } from './wrap';
import type { TerritoryDef, Vec2 } from './types';
import {
  ALL_MAPS,
  BLUEWATER_SPECS,
  DEFAULT_MAP_ID,
  KOTH_MAP_ID,
  RANDOM_MAPS,
  getMapDef,
  pickMapId,
  type MapDef,
  type Spec,
} from './maps';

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

const GIANT_HARMONICS: ReadonlyArray<readonly [number, number]> = [
  [2, 0.09],
  [3, 0.11],
  [4, 0.085],
  [5, 0.068],
  [6, 0.048],
  [7, 0.036],
  [9, 0.026],
  [11, 0.018],
  [14, 0.012],
];

/** Public island outline builder for runtime-created cays. */
export function makeIslandPoly(
  cx: number,
  cy: number,
  w: number,
  h: number,
  seed: number,
  rot = 0,
  giant = false,
): Vec2[] {
  return island(cx, cy, w, h, seed, rot, giant);
}

function island(
  cx: number,
  cy: number,
  w: number,
  h: number,
  seed: number,
  rot = 0,
  giant = false,
): Vec2[] {
  const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
  const strip = !giant && aspect > 2.35;
  const steps = giant ? 260 : strip ? 220 : 168;
  const harm = giant ? GIANT_HARMONICS : HARMONICS;
  const amp = harm.map(([k, a]) => a * (0.55 + 0.85 * hash3(seed, k, 1)));
  const phase = harm.map(([k]) => hash3(seed, k, 2) * TAU);
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const pts: Vec2[] = [];
  for (let i = 0; i < steps; i++) {
    const th = (i / steps) * TAU;
    let r = 1;
    for (let k = 0; k < harm.length; k++) {
      r += amp[k]! * Math.cos(harm[k]![0] * th + phase[k]!);
    }
    if (giant) {
      // Carve 6 broad coastal landing bays around the perimeter so every navy has a clear beachhead.
      const bay = Math.pow(Math.max(0, Math.cos(th * 3 + 0.45)), 4);
      r -= bay * 0.14;
      r = Math.max(0.62, Math.min(1.24, r));
    } else if (strip) {
      const along = Math.cos(th);
      const across = Math.sin(th);
      const along2 = along * along;
      const across2 = across * across;
      r *= 0.84 + 0.2 * along2;
      r *= 1 - 0.1 * across2;
      r *= 1 + 0.06 * Math.sin(th * 3 + hash3(seed, 3, 9) * TAU) * across2;
      r *= 1 + 0.05 * Math.cos(th * 2 + hash3(seed, 5, 9) * TAU) * along2;
      r = Math.max(0.58, Math.min(1.38, r));
    } else {
      r = Math.max(0.58, Math.min(1.38, r));
    }
    const ex = Math.cos(th) * r * (w / 2);
    const ey = Math.sin(th) * r * (h / 2);
    pts.push({ x: cx + ex * cr - ey * sr, y: cy + ex * sr + ey * cr });
  }
  if (strip || giant) {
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

function polyRef(poly: ReadonlyArray<Vec2>): Vec2 {
  return centroid(poly);
}

export function distToPoly(px: number, py: number, poly: ReadonlyArray<Vec2>): number {
  return nearestShore(poly, px, py).depth;
}

/**
 * Closest shoreline point and unit outward normal (land -> water).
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

function wrapCoordSafe(x: number): number {
  return ((x % MAP_W) + MAP_W) % MAP_W;
}

function wrapCoordSafeY(y: number): number {
  return ((y % MAP_H) + MAP_H) % MAP_H;
}

/**
 * Gentle deterministic relaxation so no two land islands overlap or choke
 * ship channels while preserving each map's hand-crafted macro silhouette.
 */
function separateLandPolys(specs: Spec[], polys: Vec2[][], landIdx: number[]): void {
  if (landIdx.length <= 1) return;
  const boxes = polys.map(bboxOf);
  const cents = polys.map(centroid);
  const radii = landIdx.map((idx) => {
    const b = boxes[idx]!;
    return Math.hypot((b.x1 - b.x0) * 0.5, (b.y1 - b.y0) * 0.5);
  });

  const MIN_GAP = 140;
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let a = 0; a < landIdx.length; a++) {
      const i = landIdx[a]!;
      for (let b = a + 1; b < landIdx.length; b++) {
        const j = landIdx[b]!;
        const d = wrapDelta(cents[i]!.x, cents[i]!.y, cents[j]!.x, cents[j]!.y);
        const distC = Math.hypot(d.x, d.y);
        const maxBound = radii[a]! + radii[b]! + MIN_GAP;
        if (distC > maxBound) continue;

        // Check actual polygon overlap / tight channel clearance using sampled vertices.
        const pi = polys[i]!;
        const pj = polys[j]!;
        let tooClose = false;
        let minEdge = Infinity;
        for (let k = 0; k < pi.length; k += 6) {
          const pt = unwrapNear(pi[k]!.x, pi[k]!.y, cents[j]!.x, cents[j]!.y);
          if (pointInPoly(pt.x, pt.y, pj)) {
            tooClose = true;
            minEdge = 0;
            break;
          }
        }
        if (!tooClose) {
          for (let k = 0; k < pj.length; k += 6) {
            const pt = unwrapNear(pj[k]!.x, pj[k]!.y, cents[i]!.x, cents[i]!.y);
            if (pointInPoly(pt.x, pt.y, pi)) {
              tooClose = true;
              minEdge = 0;
              break;
            }
          }
        }
        if (!tooClose) {
          for (let k = 0; k < pi.length; k += 12) {
            const s = nearestShore(pj, pi[k]!.x, pi[k]!.y);
            if (s.inside) {
              tooClose = true;
              minEdge = 0;
              break;
            }
            if (s.depth < minEdge) minEdge = s.depth;
          }
          if (minEdge < MIN_GAP) tooClose = true;
        }
        if (!tooClose) continue;

        const ux = distC > 1 ? d.x / distC : Math.cos((i + j) * 1.7);
        const uy = distC > 1 ? d.y / distC : Math.sin((i + j) * 1.7);
        const push = minEdge === 0 ? 110 : Math.max(24, (MIN_GAP - minEdge) * 0.65);
        // Smaller islands yield more so major continent strips keep their intended shape.
        const areaI = specs[i]!.w * specs[i]!.h;
        const areaJ = specs[j]!.w * specs[j]!.h;
        const wi = areaJ / (areaI + areaJ);
        const wj = areaI / (areaI + areaJ);
        const shift = (poly: Vec2[], sx: number, sy: number) => {
          for (const p of poly) {
            p.x += sx;
            p.y += sy;
          }
        };
        shift(pi, -ux * push * wi, -uy * push * wi);
        shift(pj, ux * push * wj, uy * push * wj);
        cents[i] = centroid(pi);
        cents[j] = centroid(pj);
        boxes[i] = bboxOf(pi);
        boxes[j] = bboxOf(pj);
        moved = true;
      }
    }
    if (!moved) break;
  }

  // Keep centroids inside [0, MAP_W) x [0, MAP_H) after nudging.
  for (const i of landIdx) {
    const c = cents[i]!;
    const wx = wrapCoordSafe(c.x);
    const wy = wrapCoordSafeY(c.y);
    const dx = wx - c.x;
    const dy = wy - c.y;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      for (const p of polys[i]!) {
        p.x += dx;
        p.y += dy;
      }
    }
  }
}

const cacheByMap = new Map<string, TerritoryDef[]>();

/** Build (and cache) a theater by map ID. Defaults to Bluewater Archipelago. */
export function buildTheater(mapId: string = DEFAULT_MAP_ID): TerritoryDef[] {
  const def = getMapDef(mapId);
  const hit = cacheByMap.get(def.id);
  if (hit) return hit;

  const specs = def.specs;
  const polys = specs.map((s) =>
    s.kind === 'sea'
      ? seaZone(s.cx, s.cy, s.w, s.h)
      : island(s.cx, s.cy, s.w, s.h, s.seed ?? 1, s.rot ?? 0, Boolean(s.giant)),
  );
  const landIdx = specs.map((s, i) => (s.kind === 'sea' ? -1 : i)).filter((i) => i >= 0);

  if (def.id !== DEFAULT_MAP_ID && landIdx.length > 1) {
    separateLandPolys(specs, polys, landIdx);
  }

  const cents = polys.map(centroid);

  const territories: TerritoryDef[] = specs.map((s, i) => {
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
    const maxR = Math.hypot(s.w, s.h) + 250;
    const stepR = s.giant ? 6 : 3;
    const rays = s.giant ? 36 : 28;
    for (let k = 0; k < rays; k++) {
      const ang = (k / rays) * TAU;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      let r = 10;
      while (r < maxR && pointInPoly(c.x + dx * r, c.y + dy * r, poly)) r += stepR;
      const quay = { x: c.x + dx * (r - 2), y: c.y + dy * (r - 2) };
      const dock = { x: c.x + dx * (r + 90), y: c.y + dy * (r + 90) };
      let clear = Infinity;
      for (const j of landIdx) {
        if (j === i) continue;
        const shore = nearestShore(polys[j]!, dock.x, dock.y);
        const d = shore.inside ? -shore.depth : shore.depth;
        clear = Math.min(clear, d);
      }
      const towardCentre =
        (dx * wrapDelta(c.x, c.y, MAP_W / 2, MAP_H / 2).x +
          dy * wrapDelta(c.x, c.y, MAP_W / 2, MAP_H / 2).y) /
        4000;
      const score = Math.min(clear, 360) + towardCentre * 20;
      if (score > bestScore) {
        bestScore = score;
        bestAng = ang;
        bestQuay = quay;
        bestDock = dock;
      }
    }

    const axis = (s.rot ?? 0) + (s.w >= s.h ? 0 : Math.PI / 2);
    let depot = c;
    if (s.kind === 'port' && !s.giant) {
      depot = {
        x: bestQuay.x - Math.cos(bestAng) * 70,
        y: bestQuay.y - Math.sin(bestAng) * 70,
      };
      if (!pointInPoly(depot.x, depot.y, poly)) depot = c;
    }

    const hasRunway =
      Boolean(s.giant) ||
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

  const maxLinkDist = def.id === KOTH_MAP_ID ? 7000 : 3200;
  for (let i = 0; i < territories.length; i++) {
    const links: { j: number; d: number }[] = [];
    for (let j = 0; j < territories.length; j++) {
      if (i === j) continue;
      const d = wrapDist(cents[i]!.x, cents[i]!.y, cents[j]!.x, cents[j]!.y);
      links.push({ j, d });
    }
    links.sort((a, b) => a.d - b.d);
    const maxLinks = def.id === KOTH_MAP_ID ? 6 : territories[i]!.kind === 'sea' ? 6 : 5;
    for (const L of links.slice(0, maxLinks)) {
      if (L.d > maxLinkDist) continue;
      if (!territories[i]!.neighbors.includes(L.j)) territories[i]!.neighbors.push(L.j);
      if (!territories[L.j]!.neighbors.includes(i)) territories[L.j]!.neighbors.push(i);
    }
  }

  cacheByMap.set(def.id, territories);
  return territories;
}

/** True when (x, y) sits inside territory t's polygon (torus-aware). */
export function pointInTerritory(t: TerritoryDef, x: number, y: number): boolean {
  if (!nearLandBBox(t, x, y, 2)) return false;
  const refX = (t.bbox.x0 + t.bbox.x1) * 0.5;
  const refY = (t.bbox.y0 + t.bbox.y1) * 0.5;
  const q = unwrapNear(x, y, refX, refY);
  return pointInPoly(q.x, q.y, t.poly);
}

/** Return the land territory covering (x, y), or null if open water. */
export function landAt(territories: readonly TerritoryDef[], x: number, y: number): TerritoryDef | null {
  for (const t of territories) {
    if (t.kind === 'sea') continue;
    if (!nearLandBBox(t, x, y, 2)) continue;
    const refX = (t.bbox.x0 + t.bbox.x1) * 0.5;
    const refY = (t.bbox.y0 + t.bbox.y1) * 0.5;
    const q = unwrapNear(x, y, refX, refY);
    if (pointInPoly(q.x, q.y, t.poly)) return t;
  }
  return null;
}

/**
 * Cheap toroidal AABB proximity test: true if (x, y) is within `pad` of `t.bbox`.
 */
export function nearLandBBox(t: TerritoryDef, x: number, y: number, pad: number): boolean {
  const cx = (t.bbox.x0 + t.bbox.x1) * 0.5;
  const cy = (t.bbox.y0 + t.bbox.y1) * 0.5;
  const hx = (t.bbox.x1 - t.bbox.x0) * 0.5 + pad;
  const hy = (t.bbox.y1 - t.bbox.y0) * 0.5 + pad;
  return Math.abs(wrapDelta1(x - cx, MAP_W)) <= hx && Math.abs(wrapDelta1(y - cy, MAP_H)) <= hy;
}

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

export function recomputeTerritoryGeom(t: TerritoryDef): void {
  t.bbox = bboxOf(t.poly);
  const c = centroid(t.poly);
  if (!pointInPoly(t.depot.x, t.depot.y, t.poly)) {
    t.depot = { x: c.x, y: c.y };
  }
}

export function clampToMap(x: number, y: number): Vec2 {
  return wrapPos(x, y);
}

/** @deprecated alias kept for call sites that still say "clamp". */
export const wrapToMap = clampToMap;

export function theaterStats(mapId: string = DEFAULT_MAP_ID): {
  total: number;
  land: number;
  ports: number;
  need: number;
} {
  const specs = getMapDef(mapId).specs;
  const total = specs.length;
  const land = specs.filter((s) => s.kind !== 'sea').length;
  const ports = specs.filter((s) => s.kind === 'port').length;
  const need = Math.ceil(total * 0.6);
  return { total, land, ports, need };
}

export {
  MAP_W,
  MAP_H,
  BLUEWATER_SPECS as SPECS,
  DEFAULT_MAP_ID,
  KOTH_MAP_ID,
  RANDOM_MAPS,
  ALL_MAPS,
  getMapDef,
  pickMapId,
  type MapDef,
  type Spec,
};
