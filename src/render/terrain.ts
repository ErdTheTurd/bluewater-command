import { MAP_H, MAP_W } from '../sim/constants';
import type { TerritoryDef, Vec2 } from '../sim/types';
import { bakeFacilities, clearings } from './facilities';
import { edt, fbm, hash2, pnoise, smoothstep } from './noise';

export interface IslandArt {
  t: TerritoryDef;
  /** Smooth coastline in world coordinates. */
  path: Path2D;
  x0: number;
  y0: number;
  w: number;
  h: number;
  canvas: HTMLCanvasElement;
  /** Pre-baked port / airbase / depot art (no flag); world-aligned with `canvas`. */
  facilities: HTMLCanvasElement | null;
}

export interface Terrain {
  sea: HTMLCanvasElement;
  islands: IslandArt[];
  waves: HTMLCanvasElement[];
}

let terrain: Terrain | null = null;

export function getTerrain(): Terrain | null {
  return terrain;
}

/** Drop the singleton so the next buildTerrain call rebuilds from scratch. */
export function clearTerrain(): void {
  terrain = null;
}

/**
 * Rebuild one island canvas after a poly change, and refresh the sea mask.
 * Keeps other island bakes. Call clearTheaterChart() from the caller too.
 */
export function rebakeIsland(t: TerritoryDef): IslandArt | null {
  if (!terrain) return null;
  const path = smoothPath(t.poly);
  const art = buildIsland(t, path);
  const idx = terrain.islands.findIndex((a) => a.t.id === t.id);
  if (idx >= 0) terrain.islands[idx] = art;
  else terrain.islands.push(art);
  // Keep IslandArt.t pointing at the live territory def.
  art.t = t;
  rebuildSea(terrain);
  return art;
}

/** Add a brand-new island bake (runtime cay). */
export function bakeNewIsland(t: TerritoryDef): IslandArt | null {
  return rebakeIsland(t);
}

function rebuildSea(tr: Terrain): void {
  const land = tr.islands.map((a) => a.t);
  const paths = tr.islands.map((a) => a.path);
  tr.sea = buildSea(land, paths);
}

export function smoothPath(pts: ReadonlyArray<Vec2>): Path2D {
  const p = new Path2D();
  const n = pts.length;
  const mid = (a: Vec2, b: Vec2) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const m0 = mid(pts[n - 1]!, pts[0]!);
  p.moveTo(m0.x, m0.y);
  for (let i = 0; i < n; i++) {
    const c = pts[i]!;
    const m = mid(c, pts[(i + 1) % n]!);
    p.quadraticCurveTo(c.x, c.y, m.x, m.y);
  }
  p.closePath();
  return p;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export async function buildTerrain(
  territories: TerritoryDef[],
  onProgress?: (f: number) => void,
): Promise<Terrain> {
  if (terrain) return terrain;
  const land = territories.filter((t) => t.kind !== 'sea');
  const paths = land.map((t) => smoothPath(t.poly));

  const sea = buildSea(land, paths);
  onProgress?.(0.15);
  await nextFrame();

  const islands: IslandArt[] = [];
  for (let i = 0; i < land.length; i++) {
    islands.push(buildIsland(land[i]!, paths[i]!));
    onProgress?.(0.15 + (0.8 * (i + 1)) / land.length);
    await nextFrame();
  }
  const waves = [makeWave(7, 256, 5), makeWave(23, 256, 4)];
  terrain = { sea, islands, waves };
  onProgress?.(1);
  return terrain;
}

/* ---------------------------------------------------------------- sea ---- */

/** Coarser cache on the bigger theater keeps sea build and GPU blit cheap. */
const SEA_SCALE = 8;
const SEA_STOPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.0, 92, 202, 190],
  [0.07, 62, 186, 188],
  [0.18, 36, 156, 182],
  [0.36, 24, 118, 160],
  [0.62, 16, 82, 128],
  [0.85, 11, 58, 98],
  [1.0, 8, 44, 80],
];

function rampSea(t: number): [number, number, number] {
  for (let i = 1; i < SEA_STOPS.length; i++) {
    const b = SEA_STOPS[i]!;
    if (t <= b[0]) {
      const a = SEA_STOPS[i - 1]!;
      const k = (t - a[0]) / (b[0] - a[0] || 1);
      return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    }
  }
  const e = SEA_STOPS[SEA_STOPS.length - 1]!;
  return [e[1], e[2], e[3]];
}

function buildSea(_land: TerritoryDef[], paths: Path2D[]): HTMLCanvasElement {
  const w = Math.ceil(MAP_W / SEA_SCALE);
  const h = Math.ceil(MAP_H / SEA_SCALE);
  const mask = document.createElement('canvas');
  mask.width = w;
  mask.height = h;
  const mx = mask.getContext('2d', { willReadFrequently: true })!;
  mx.setTransform(1 / SEA_SCALE, 0, 0, 1 / SEA_SCALE, 0, 0);
  mx.fillStyle = '#fff';
  for (const p of paths) mx.fill(p);
  const md = mx.getImageData(0, 0, w, h).data;
  const feature = new Uint8Array(w * h);
  for (let i = 0; i < feature.length; i++) feature[i] = md[i * 4 + 3]! > 127 ? 1 : 0;
  const dist = edt(feature, w, h);

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ox = out.getContext('2d')!;
  const img = ox.createImageData(w, h);
  const px = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const wx = x * SEA_SCALE;
      const wy = y * SEA_SCALE;
      const d = feature[i] ? 0 : dist[i]! * SEA_SCALE;
      const bank = fbm(wx * 0.0021, wy * 0.0021, 5, 3) - 0.5;
      const shoal = smoothstep(0.62, 0.8, fbm(wx * 0.0042 + 9, wy * 0.0042, 11, 3));
      let depth = Math.min(1, d / 440);
      depth = Math.pow(depth, 0.72);
      depth += bank * 0.42;
      depth -= shoal * 0.32 * smoothstep(0, 220, d) * (1 - smoothstep(380, 760, d));
      depth = Math.max(0, Math.min(1, depth));
      // No edge vignette — the map wraps, so every shore is open ocean.
      const [r, g, b] = rampSea(depth);
      const o = i * 4;
      px[o] = r;
      px[o + 1] = g;
      px[o + 2] = b;
      px[o + 3] = 255;
    }
  }
  ox.putImageData(img, 0, 0);
  return out;
}

/* ------------------------------------------------------------- islands ---- */

const RES = 1.25;

type RGB = [number, number, number];
const SAND_WET: RGB = [178, 163, 122];
const SAND: RGB = [217, 202, 158];
const SAND_DRY: RGB = [228, 215, 174];
const GRASS_DRY: RGB = [150, 164, 96];
const GRASS: RGB = [104, 150, 78];
const GRASS_LUSH: RGB = [84, 130, 64];
const FOREST: RGB = [48, 92, 52];
const ROCK: RGB = [138, 132, 118];
const ROCK_LIGHT: RGB = [170, 164, 148];
const SCRUB: RGB = [130, 138, 84];

function mixc(a: RGB, b: RGB, t: number, out: RGB): void {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
}

function buildIsland(t: TerritoryDef, path: Path2D): IslandArt {
  // Pad past pier tips / runway ends so facility bakes aren't clipped at the AABB.
  const pad = 56;
  const x0 = Math.floor(t.bbox.x0) - pad;
  const y0 = Math.floor(t.bbox.y0) - pad;
  const w = Math.ceil(t.bbox.x1 - x0) + pad;
  const h = Math.ceil(t.bbox.y1 - y0) + pad;
  const maxDim = Math.max(w, h);
  const res = maxDim > 2400 ? Math.min(RES, 2600 / maxDim) : RES;
  const giant = maxDim > 3400;
  const pw = Math.ceil(w * res);
  const ph = Math.ceil(h * res);
  const seed = 31 + t.id * 7;
  const flat = !giant && t.kind !== 'land';

  const mc = document.createElement('canvas');
  mc.width = pw;
  mc.height = ph;
  const mx = mc.getContext('2d', { willReadFrequently: true })!;
  mx.setTransform(res, 0, 0, res, -x0 * res, -y0 * res);
  mx.fillStyle = '#fff';
  mx.fill(path);
  const md = mx.getImageData(0, 0, pw, ph).data;
  const outside = new Uint8Array(pw * ph);
  for (let i = 0; i < outside.length; i++) outside[i] = md[i * 4 + 3]! < 128 ? 1 : 0;
  const dist = edt(outside, pw, ph);
  let maxD = 1;
  for (let i = 0; i < dist.length; i++) if (dist[i]! > maxD) maxD = dist[i]!;

  const H = new Float32Array(pw * ph);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const i = y * pw + x;
      const wx = x0 + x / res;
      const wy = y0 + y / res;
      const e0 = Math.pow(dist[i]! / maxD, 0.85);
      const edgeFade = smoothstep(0, 0.32, e0);
      const n1 = fbm(wx * 0.011, wy * 0.011, seed, 4);
      const ridge = 1 - Math.abs(2 * fbm(wx * 0.021, wy * 0.021, seed + 9, 3) - 1);
      let v: number;
      if (flat) v = e0 * 0.22 + (n1 - 0.45) * 0.22 * edgeFade;
      else v = e0 * 0.5 + (n1 - 0.42) * 0.95 * edgeFade + ridge * 0.3 * edgeFade * e0;
      H[i] = Math.max(0, Math.min(1.2, v));
    }
  }

  const c = document.createElement('canvas');
  c.width = pw;
  c.height = ph;
  const cx = c.getContext('2d')!;
  const img = cx.createImageData(pw, ph);
  const px = img.data;
  const col: RGB = [0, 0, 0];
  const tmp: RGB = [0, 0, 0];
  const tmp2: RGB = [0, 0, 0];
  const Hs = flat ? 34 : 78;
  const sunX = -0.62 * 0.64;
  const sunY = -0.78 * 0.64;
  const sunZ = 0.77;

  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const i = y * pw + x;
      const wx = x0 + x / res;
      const wy = y0 + y / res;
      const d = dist[i]! / res;
      const e = H[i]!;
      const xm = x > 0 ? H[i - 1]! : e;
      const xp = x < pw - 1 ? H[i + 1]! : e;
      const ym = y > 0 ? H[i - pw]! : e;
      const yp = y < ph - 1 ? H[i + pw]! : e;
      const gx = ((xp - xm) * Hs * res) / 2;
      const gy = ((yp - ym) * Hs * res) / 2;
      const len = Math.sqrt(gx * gx + gy * gy + 1);
      const lambert = (-gx * sunX - gy * sunY + sunZ) / len;
      const shade = Math.max(0.6, Math.min(1.42, 1 + (lambert / sunZ - 1) * 1.7));

      const vg = fbm(wx * 0.034, wy * 0.034, seed + 3, 3);
      const patch = fbm(wx * 0.0125, wy * 0.0125, seed + 5, 3);
      const forestMask =
        (flat ? 0.25 : 1) *
        smoothstep(0.5, 0.62, patch) *
        (1 - smoothstep(0.55, 0.85, e)) *
        smoothstep(10, 30, d);
      const rockMask = flat ? 0 : smoothstep(0.58, 0.8, e + (vg - 0.5) * 0.22);
      const beach = 1 - smoothstep(4, 13 + vg * 9, d);
      const wet = 1 - smoothstep(0, 3.6, d);

      mixc(GRASS_DRY, GRASS, flat ? vg * 0.7 : vg, col);
      if (!flat) mixc(col, GRASS_LUSH, smoothstep(0.45, 0.7, patch) * 0.55, col);
      mixc(col, SCRUB, smoothstep(0.5, 0.7, vg) * (flat ? 0.25 : 0.4), col);
      mixc(col, FOREST, forestMask * 0.85, col);
      mixc(ROCK, ROCK_LIGHT, vg, tmp);
      mixc(col, tmp, rockMask * 0.95, col);
      mixc(SAND, SAND_DRY, vg, tmp2);
      mixc(col, tmp2, beach * (flat ? 1 : 0.95), col);
      mixc(col, SAND_WET, wet * 0.7, col);

      const o = i * 4;
      if (outside[i]) {
        // Transparent outside the coast — blits must never show the AABB as sand.
        px[o] = 0;
        px[o + 1] = 0;
        px[o + 2] = 0;
        px[o + 3] = 0;
      } else {
        px[o] = col[0] * shade;
        px[o + 1] = col[1] * shade;
        px[o + 2] = col[2] * shade;
        px[o + 3] = 255;
      }
    }
  }
  cx.putImageData(img, 0, 0);

  // Trees: soft canopies with a drop shadow, placed by forest density.
  cx.setTransform(res, 0, 0, res, -x0 * res, -y0 * res);
  const holes = clearings(t);
  const step = giant ? 18 : 8.5;
  const shadows: Array<[number, number, number]> = [];
  const crowns: Array<[number, number, number, number]> = [];
  for (let gy = t.bbox.y0; gy < t.bbox.y1; gy += step) {
    for (let gx = t.bbox.x0; gx < t.bbox.x1; gx += step) {
      const jx = gx + hash2(gx | 0, gy | 0, seed) * step;
      const jy = gy + hash2(gx | 0, gy | 0, seed + 1) * step;
      const px_ = Math.floor((jx - x0) * res);
      const py_ = Math.floor((jy - y0) * res);
      if (px_ < 0 || py_ < 0 || px_ >= pw || py_ >= ph) continue;
      const i = py_ * pw + px_;
      const d = dist[i]! / res;
      if (d < 20) continue;
      const e = H[i]!;
      if (e > 0.82) continue;
      let blocked = false;
      for (const hc of holes) {
        if ((jx - hc.x) ** 2 + (jy - hc.y) ** 2 < hc.r * hc.r) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      const patch = fbm(jx * 0.0125, jy * 0.0125, seed + 5, 3);
      const dens = (flat ? 0.1 : 0.14) + (flat ? 0.25 : 1) * smoothstep(0.46, 0.62, patch) * 0.86;
      if (hash2(gx | 0, gy | 0, seed + 2) > dens) continue;
      const r = 3 + hash2(gx | 0, gy | 0, seed + 3) * 2.8;
      shadows.push([jx, jy, r]);
      crowns.push([jx, jy, r, hash2(gx | 0, gy | 0, seed + 4)]);
    }
  }
  cx.fillStyle = 'rgba(8,22,12,0.34)';
  for (const [x, y, r] of shadows) {
    cx.beginPath();
    cx.ellipse(x + 2.2, y + 2.8, r * 1.02, r * 0.9, 0.5, 0, Math.PI * 2);
    cx.fill();
  }
  for (const [x, y, r, k] of crowns) {
    cx.fillStyle = `rgb(${38 + k * 16},${84 + k * 26},${42 + k * 12})`;
    cx.beginPath();
    cx.arc(x, y, r, 0, Math.PI * 2);
    cx.fill();
    cx.fillStyle = `rgba(${96 + k * 30},${150 + k * 30},${82 + k * 20},0.75)`;
    cx.beginPath();
    cx.arc(x - r * 0.28, y - r * 0.32, r * 0.62, 0, Math.PI * 2);
    cx.fill();
  }

  const art: IslandArt = { t, path, x0, y0, w, h, canvas: c, facilities: null };
  art.facilities = bakeFacilities(art, RES);
  return art;
}

/* --------------------------------------------------------------- waves ---- */

function makeWave(seed: number, size: number, cells: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * cells;
      const ny = (y / size) * cells;
      const v1 = pnoise(nx, ny, cells, seed);
      const v2 = pnoise(nx * 2, ny * 2, cells * 2, seed + 1);
      const v3 = pnoise(nx * 4, ny * 4, cells * 4, seed + 2);
      const f = v1 * 0.58 + v2 * 0.3 + v3 * 0.12;
      const ridge = 1 - Math.abs(f * 2 - 1);
      const crest = smoothstep(0.72, 1.0, ridge) ** 1.6;
      const o = (y * size + x) * 4;
      img.data[o] = 236;
      img.data[o + 1] = 250;
      img.data[o + 2] = 250;
      img.data[o + 3] = crest * 170;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
