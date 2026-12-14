import type { TerritoryDef, WorldState } from '../sim/types';
import { isLandKind } from '../sim/map';
import { MAP_H, MAP_W } from '../sim/constants';
import { hash2, hatchFill, inkStroke, variableInkLoop, wobblePoly } from './ink';
import { P } from './palette';

let mapCache: HTMLCanvasElement | null = null;
let mapCacheKey = '';

export function invalidateMapCache(): void {
  mapCache = null;
  mapCacheKey = '';
}

/** Higher-res chart so tactical zoom stays sharp. */
const MAP_PX_W = 1920;

export function getMapCanvas(world: WorldState): HTMLCanvasElement {
  const key = world.ownership.join(',') + '|' + world.territories.length;
  if (mapCache && mapCacheKey === key) return mapCache;

  const c = document.createElement('canvas');
  c.width = MAP_PX_W;
  c.height = Math.round(MAP_PX_W * (MAP_H / MAP_W));
  const ctx = c.getContext('2d')!;
  const sx = c.width / MAP_W;
  const sy = c.height / MAP_H;

  // Layered sea — depth bands, not one flat fill (no glossy gradients)
  ctx.fillStyle = P.seaDeep;
  ctx.fillRect(0, 0, c.width, c.height);

  // Mid-depth washes as inked blobs
  for (let i = 0; i < 18; i++) {
    const cx = hash2(i, 1, 2) * c.width;
    const cy = hash2(i, 2, 3) * c.height;
    const rx = (120 + hash2(i, 3, 4) * 280) * sx * (MAP_W / 1200);
    const ry = (90 + hash2(i, 4, 5) * 200) * sy * (MAP_H / 800);
    ctx.save();
    wobblePoly(ctx, ellipsePts(cx, cy, rx, ry, i + 40, 28), 2.2, i + 9);
    ctx.fillStyle = i % 2 === 0 ? P.seaMid : P.seaLight;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.restore();
  }

  // Fine chart grain (sparse — keep phone FPS)
  inkStroke(ctx, P.ink, 0.6, 0.06);
  ctx.beginPath();
  for (let i = 0; i < 400; i++) {
    const x = hash2(i, 8, 1) * c.width;
    const y = hash2(i, 9, 2) * c.height;
    ctx.moveTo(x, y);
    ctx.lineTo(x + 1.2, y + 0.6);
  }
  ctx.stroke();

  // Chart graticule
  inkStroke(ctx, P.seaLight, 0.7, 0.18);
  ctx.beginPath();
  for (let x = 0; x < MAP_W; x += 200) {
    ctx.moveTo(x * sx, 0);
    ctx.lineTo(x * sx, c.height);
  }
  for (let y = 0; y < MAP_H; y += 200) {
    ctx.moveTo(0, y * sy);
    ctx.lineTo(c.width, y * sy);
  }
  ctx.stroke();

  // Bathymetric rings — denser near land masses
  const landCents = world.territories
    .filter((t) => isLandKind(t.kind))
    .map((t) => {
      let x = 0;
      let y = 0;
      for (const p of t.poly) {
        x += p.x;
        y += p.y;
      }
      return { x: (x / t.poly.length) * sx, y: (y / t.poly.length) * sy, id: t.id };
    });

  for (const lc of landCents) {
    for (let ring = 1; ring <= 4; ring++) {
      const rx = (55 + ring * 48 + hash2(lc.id, ring, 6) * 20) * sx * 2.2;
      const ry = (40 + ring * 36 + hash2(lc.id, ring, 7) * 16) * sy * 2.2;
      drawBathyRing(ctx, lc.x, lc.y, rx, ry, lc.id * 13 + ring, 0.48 - ring * 0.05);
    }
  }
  // Open-sea depth contours
  for (let i = 0; i < 20; i++) {
    const cx = hash2(i, 20, 1) * c.width;
    const cy = hash2(i, 21, 2) * c.height;
    const rx = (100 + hash2(i, 22, 3) * 340) * sx * 2;
    const ry = (70 + hash2(i, 23, 4) * 260) * sy * 2;
    drawBathyRing(ctx, cx, cy, rx, ry, 200 + i, 0.4);
  }

  // Shoreline shallows bands
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    const coast = refineCoast(t.poly, t.id, sx, sy);
    for (const pad of [28, 16, 8]) {
      ctx.save();
      wobblePoly(ctx, expandPoly(coast, pad), 2.0, t.id + pad);
      ctx.fillStyle = pad > 20 ? P.shallows : pad > 10 ? P.shoal : '#6a9aa0';
      ctx.globalAlpha = pad > 20 ? 0.42 : pad > 10 ? 0.32 : 0.22;
      ctx.fill();
      ctx.restore();
    }
  }

  // Sea zone ownership wash (very faint)
  for (const t of world.territories) {
    if (t.kind !== 'sea') continue;
    const owner = world.factions[world.ownership[t.id]!];
    if (!owner) continue;
    const pts = t.poly.map((p) => ({ x: p.x * sx, y: p.y * sy }));
    ctx.save();
    wobblePoly(ctx, pts, 2, t.id);
    ctx.fillStyle = owner.color;
    ctx.globalAlpha = 0.06;
    ctx.fill();
    inkStroke(ctx, P.inkFaint, 0.9, 0.15);
    ctx.stroke();
    ctx.restore();
  }

  // Land
  for (const t of world.territories) {
    if (!isLandKind(t.kind)) continue;
    drawLand(ctx, world, t, sx, sy);
  }

  // Chart frame
  inkStroke(ctx, P.inkSoft, 1.4, 0.4);
  ctx.strokeRect(10, 10, c.width - 20, c.height - 20);

  mapCache = c;
  mapCacheKey = key;
  return c;
}

function refineCoast(
  poly: Array<{ x: number; y: number }>,
  seed: number,
  sx: number,
  sy: number,
): Array<{ x: number; y: number }> {
  // Subdivide edges and nudge with noise for inked irregularity at draw time
  const out: Array<{ x: number; y: number }> = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    out.push({ x: a.x * sx, y: a.y * sy });
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const push = (hash2(i, seed, 19) - 0.5) * 18;
    out.push({ x: (mx + nx * push) * sx, y: (my + ny * push) * sy });
  }
  return out;
}

function drawLand(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  t: TerritoryDef,
  sx: number,
  sy: number,
): void {
  const coast = refineCoast(t.poly, t.id + 7, sx, sy);
  const owner = world.factions[world.ownership[t.id]!];
  const fill = t.kind === 'airbase' ? P.sand : t.kind === 'port' ? '#b9a888' : P.grass;

  // Land fill
  ctx.save();
  wobblePoly(ctx, coast, 1.0, t.id + 7);
  ctx.fillStyle = fill;
  ctx.fill();
  if (owner) {
    ctx.fillStyle = owner.color;
    ctx.globalAlpha = 0.16;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Interior hatch (clipped)
  const xs = coast.map((p) => p.x);
  const ys = coast.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  wobblePoly(ctx, coast, 1.0, t.id + 7);
  ctx.clip();
  hatchFill(ctx, minX, minY, maxX - minX, maxY - minY, 7, 0.09, 0.35 + (t.id % 5) * 0.07);

  // Topographic contour rings inland
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rw = (maxX - minX) / 2;
  const rh = (maxY - minY) / 2;
  for (let ring = 1; ring <= 4; ring++) {
    const s = 0.78 - ring * 0.14;
    const ringPts = ellipsePts(cx, cy, rw * s, rh * s, t.id * 17 + ring, 24);
    inkStroke(ctx, P.ink, 1.05, 0.34);
    wobblePoly(ctx, ringPts, 1.8, t.id + ring * 3);
    ctx.stroke();
  }
  ctx.restore();

  // Sand beach rim just inside the coast
  ctx.save();
  wobblePoly(ctx, coast, 1.0, t.id + 7);
  ctx.clip();
  inkStroke(ctx, P.sand, 5.5, 0.45);
  wobblePoly(ctx, coast, 1.0, t.id + 7);
  ctx.stroke();
  ctx.restore();

  // Coast ink outline
  variableInkLoop(ctx, coast, 2.6, P.ink, 0.96, t.id + 9);

  // Facilities (drawn large enough to read at tactical zoom)
  const dx = t.depot.x * sx;
  const dy = t.depot.y * sy;
  const facScale = 1.85;
  ctx.save();
  ctx.translate(dx, dy);
  ctx.scale(facScale, facScale);
  ctx.translate(-dx, -dy);
  if (t.kind === 'port') drawPort(ctx, dx, dy, t.id);
  else if (t.kind === 'airbase') drawAirbase(ctx, dx, dy, t.id);
  else drawDepot(ctx, dx, dy, t.id);
  ctx.restore();

  // Inked road
  inkStroke(ctx, P.inkSoft, 1.35, 0.6);
  ctx.beginPath();
  const roadAng = hash2(t.id, 1, 4) * Math.PI * 2;
  ctx.moveTo(dx, dy);
  ctx.quadraticCurveTo(
    dx + Math.cos(roadAng) * 28 + 6,
    dy + Math.sin(roadAng) * 22,
    dx + Math.cos(roadAng) * 52,
    dy + Math.sin(roadAng) * 40,
  );
  ctx.stroke();
}

function drawPort(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number): void {
  inkStroke(ctx, P.ink, 1.4, 0.9);
  // Quay
  ctx.beginPath();
  ctx.moveTo(x - 14, y - 2);
  ctx.lineTo(x + 10, y - 4);
  ctx.lineTo(x + 12, y + 6);
  ctx.lineTo(x - 12, y + 8);
  ctx.closePath();
  ctx.fillStyle = P.sandShadow;
  ctx.fill();
  ctx.stroke();
  // Piers
  for (let i = 0; i < 3; i++) {
    const px = x - 6 + i * 7 + (hash2(i, seed, 2) - 0.5) * 2;
    ctx.beginPath();
    ctx.moveTo(px, y + 6);
    ctx.lineTo(px + 1, y + 16 + i);
    ctx.stroke();
  }
  // Crane mark
  ctx.beginPath();
  ctx.moveTo(x + 4, y - 4);
  ctx.lineTo(x + 4, y - 14);
  ctx.lineTo(x + 12, y - 10);
  ctx.stroke();
}

function drawAirbase(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number): void {
  const ang = (hash2(seed, 3, 1) - 0.5) * 0.5;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  // Runway
  ctx.fillStyle = P.steel;
  ctx.fillRect(-22, -3.5, 44, 7);
  inkStroke(ctx, P.ink, 1.2, 0.9);
  ctx.strokeRect(-22, -3.5, 44, 7);
  // Centerline dashes
  inkStroke(ctx, P.paper, 1, 0.85);
  ctx.beginPath();
  for (let i = -18; i < 18; i += 6) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 3, 0);
  }
  ctx.stroke();
  // Threshold marks
  inkStroke(ctx, P.ink, 1, 0.7);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.moveTo(-20, -2.5 + i * 1.5);
    ctx.lineTo(-16, -2.5 + i * 1.5);
    ctx.moveTo(16, -2.5 + i * 1.5);
    ctx.lineTo(20, -2.5 + i * 1.5);
  }
  ctx.stroke();
  // Hangar
  ctx.fillStyle = P.steelDark;
  ctx.fillRect(-8, 8, 12, 8);
  ctx.strokeRect(-8, 8, 12, 8);
  ctx.restore();
}

function drawDepot(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number): void {
  inkStroke(ctx, P.ink, 1.2, 0.85);
  ctx.fillStyle = P.sandShadow;
  const ox = (hash2(seed, 1, 5) - 0.5) * 4;
  ctx.fillRect(x - 7 + ox, y - 5, 10, 8);
  ctx.strokeRect(x - 7 + ox, y - 5, 10, 8);
  ctx.fillRect(x + 2, y - 3, 8, 6);
  ctx.strokeRect(x + 2, y - 3, 8, 6);
  // Fence ticks
  ctx.beginPath();
  ctx.moveTo(x - 12, y + 6);
  ctx.lineTo(x + 14, y + 6);
  ctx.stroke();
}

function drawBathyRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  alpha: number,
): void {
  const pts = ellipsePts(cx, cy, rx, ry, seed, 32);
  inkStroke(ctx, P.seaLight, 1.05, alpha);
  wobblePoly(ctx, pts, 2.0, seed);
  ctx.stroke();
}

function ellipsePts(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  steps: number,
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const wob = 1 + (hash2(i, seed, 4) - 0.5) * 0.1;
    pts.push({ x: cx + Math.cos(t) * rx * wob, y: cy + Math.sin(t) * ry * wob });
  }
  return pts;
}

function expandPoly(pts: Array<{ x: number; y: number }>, amt: number) {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  return pts.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / len) * amt, y: p.y + (dy / len) * amt };
  });
}

export function drawTerritoryLabels(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  worldToScreen: (x: number, y: number) => { x: number; y: number },
  zoom: number,
  viewW: number,
  viewH: number,
): void {
  if (zoom >= 0.7) return;
  const mobile = viewW < 720;
  ctx.font = mobile ? '600 10px "Barlow Condensed", sans-serif' : '600 11px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Keep labels out of HUD chrome
  const padX = 10;
  const padTop = mobile ? 64 : 56;
  const padBottom = mobile ? 128 : 48;
  const padRight = mobile ? 128 : 20;

  for (const t of world.territories) {
    // Phones: skip sea-zone labels — they clutter open water and sit under Jump/Map/Fire
    if (mobile && t.kind === 'sea') continue;

    let cx = 0;
    let cy = 0;
    for (const p of t.poly) {
      cx += p.x;
      cy += p.y;
    }
    cx /= t.poly.length;
    cy /= t.poly.length;
    const s = worldToScreen(cx, cy);
    if (s.x < -40 || s.x > viewW + 40 || s.y < -20 || s.y > viewH + 20) continue;

    let label = t.name;
    if (mobile) label = shortenLabel(label);

    let tw = ctx.measureText(label).width + 8;
    let x = Math.max(padX + tw / 2, Math.min(viewW - padRight - tw / 2, s.x));
    let y = Math.max(padTop, Math.min(viewH - padBottom, s.y));

    // If still overflowing width, truncate with ellipsis carefully
    const maxW = viewW - padX - padRight - 8;
    if (tw > maxW) {
      label = truncateToWidth(ctx, label, maxW - 8);
      tw = ctx.measureText(label).width + 8;
      x = Math.max(padX + tw / 2, Math.min(viewW - padRight - tw / 2, s.x));
    }

    ctx.fillStyle = P.paper;
    ctx.globalAlpha = 0.82;
    ctx.fillRect(x - tw / 2, y - 7, tw, 14);
    ctx.globalAlpha = 1;
    inkStroke(ctx, P.inkSoft, 0.8, 0.35);
    ctx.strokeRect(x - tw / 2, y - 7, tw, 14);
    ctx.fillStyle = P.ink;
    ctx.fillText(label, x, y);
  }
}

function shortenLabel(name: string): string {
  const map: Record<string, string> = {
    'Watchtower Docks': 'Wtch Docks',
    'Watchtower Isle': 'Wtch Isle',
    'West Reach Airfield': 'West Reach',
    'Crow Nest Field': 'Crow Nest',
    'East Flank Strip': 'East Flank',
    'Sandline Strand': 'Sandline',
    'Strand Harbor': 'Strand Hbr',
    'Cape Meridian': 'Cape Mer.',
    'Meridian Hills': 'Meridian',
    'Coral Approaches': 'Coral Sea',
    'Bluewater Roads': 'Bluewater',
    'Northwatch Sound': 'N. Sound',
    'Southern Drift': 'S. Drift',
    'Lagoon Quay': 'Lagoon',
    'Low Reef': 'Low Reef',
    'Iron Pier': 'Iron Pier',
    'Iron Atoll': 'Iron Atoll',
    'Shelf Port': 'Shelf Port',
    'Ash Lagoon': 'Ash Lagoon',
  };
  return map[name] ?? name;
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 3 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
