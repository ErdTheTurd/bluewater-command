import { ownerFill, treatyChartSig } from '../render/treatyPattern';
import { MAP_H, MAP_W, NEUTRAL_COLOR } from '../sim/constants';
import type { WorldState } from '../sim/types';
import type { Camera } from '../render/camera';
import { getTerrain } from '../render/terrain';

export interface MinimapView {
  cam: Camera;
  w: number;
  h: number;
}

/** Cached sea + island art + ownership so we don't rebuild every frame. */
let landCache: HTMLCanvasElement | null = null;
let landKey = '';

/** Bust the land layer after a coast grows or a new cay appears. */
export function clearMinimapLandCache(): void {
  landKey = '';
}

export function sizeMinimap(canvas: HTMLCanvasElement): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = canvas.getBoundingClientRect();
  const w = Math.max(40, Math.round(r.width * dpr));
  const h = Math.max(30, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    landKey = '';
  }
}

function ownershipKey(world: WorldState): string {
  return world.ownership.join(',') + '|' + treatyChartSig(world);
}

/**
 * Same island canvases as the main view (transparent outside the coast),
 * scaled down — not placeholder rectangles.
 */
function ensureLandLayer(w: number, h: number, world: WorldState): HTMLCanvasElement | null {
  const terrain = getTerrain();
  if (!terrain) return null;
  const landSig = terrain.islands
    .map((a) => `${a.t.id}:${a.t.growthCount ?? 0}:${a.t.poly.length}`)
    .join('|');
  const key = `${w}x${h}:${ownershipKey(world)}:${landSig}`;
  if (landCache && landKey === key) return landCache;

  if (!landCache || landCache.width !== w || landCache.height !== h) {
    landCache = document.createElement('canvas');
    landCache.width = w;
    landCache.height = h;
  }
  const ctx = landCache.getContext('2d')!;
  const sx = w / MAP_W;
  const sy = h / MAP_H;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(terrain.sea, 0, 0, w, h);
  ctx.fillStyle = 'rgba(4,16,30,0.4)';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 800; x < MAP_W; x += 800) {
    ctx.moveTo(Math.round(x * sx) + 0.5, 0);
    ctx.lineTo(Math.round(x * sx) + 0.5, h);
  }
  for (let y = 800; y < MAP_H; y += 800) {
    ctx.moveTo(0, Math.round(y * sy) + 0.5);
    ctx.lineTo(w, Math.round(y * sy) + 0.5);
  }
  ctx.stroke();

  for (const a of terrain.islands) {
    const ownerId = world.ownership[a.t.id]!;
    const tint =
      ownerId === -1 ? NEUTRAL_COLOR : world.factions[ownerId]?.color ?? NEUTRAL_COLOR;
    // Canvas is transparent outside the coast after terrain alpha fix.
    ctx.drawImage(a.canvas, a.x0 * sx, a.y0 * sy, a.w * sx, a.h * sy);
    ctx.save();
    ctx.scale(sx, sy);
    ctx.globalAlpha = ownerId === -1 ? 0.4 : 0.55;
    ctx.fillStyle = ownerFill(ctx, world, ownerId, tint, 150);
    ctx.fill(a.path);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.2 / sx;
    ctx.strokeStyle = 'rgba(6,14,20,0.85)';
    ctx.stroke(a.path);
    ctx.restore();
  }

  landKey = key;
  return landCache;
}

export function drawMinimap(canvas: HTMLCanvasElement, world: WorldState, view?: MinimapView): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const sx = w / MAP_W;
  const sy = h / MAP_H;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0a2a44';
  ctx.fillRect(0, 0, w, h);

  const land = ensureLandLayer(w, h, world);
  if (land) ctx.drawImage(land, 0, 0);

  const dpr = w / Math.max(1, canvas.getBoundingClientRect().width || w);
  for (const u of world.units) {
    if (!u.alive) continue;
    const f = world.factions[u.faction]!;
    const me = u.id === world.controlId;
    const r = (me ? 3.4 : u.kind === 'carrier' || u.kind === 'cruiser' ? 2.4 : 1.8) * Math.max(1, dpr * 0.8);
    ctx.fillStyle = f.color;
    ctx.strokeStyle = me ? '#ffffff' : 'rgba(6,14,20,0.9)';
    ctx.lineWidth = me ? 1.6 : 1;
    ctx.beginPath();
    if (u.branch === 'air') {
      const x = u.x * sx;
      const y = u.y * sy;
      ctx.moveTo(x, y - r * 1.2);
      ctx.lineTo(x + r, y + r);
      ctx.lineTo(x - r, y + r);
      ctx.closePath();
    } else if (u.branch === 'land') {
      ctx.rect(u.x * sx - r * 0.8, u.y * sy - r * 0.8, r * 1.6, r * 1.6);
    } else {
      ctx.arc(u.x * sx, u.y * sy, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
  }

  // Storm fronts on minimap
  if (world.storms && world.storms.length) {
    for (const s of world.storms) {
      ctx.fillStyle = 'rgba(32, 62, 98, 0.42)';
      ctx.strokeStyle = 'rgba(154, 198, 238, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(s.x * sx, s.y * sy, Math.max(4, s.radius * sx), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Rich neutral island pulsing gold ring on minimap
  if (world.richIsland) {
    const rt = world.territories[world.richIsland.territoryId];
    if (rt) {
      const pulse = 0.5 + 0.5 * Math.sin(world.time * 5);
      ctx.strokeStyle = '#ffd54a';
      ctx.lineWidth = Math.max(1.4, dpr);
      ctx.beginPath();
      ctx.arc(rt.depot.x * sx, rt.depot.y * sy, (4.5 + pulse * 2.5) * Math.max(1, dpr * 0.7), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Island supply drops on minimap
  if (world.supplies.length) {
    for (const s of world.supplies) {
      if (!s.alive) continue;
      ctx.fillStyle = '#f5be38';
      ctx.fillRect(s.x * sx - 1.8, s.y * sy - 1.8, 3.6, 3.6);
    }
  }

  // Pirate raiders on minimap
  if (world.pirates && world.pirates.length) {
    for (const p of world.pirates) {
      if (!p.alive) continue;
      ctx.fillStyle = '#e03b43';
      ctx.beginPath();
      ctx.arc(p.x * sx, p.y * sy, 2.2 * Math.max(1, dpr * 0.75), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (view && !world.strategicView) {
    const z = view.cam.zoom;
    const vw = view.w / z;
    const vh = view.h / z;
    ctx.strokeStyle = '#f5a524';
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeRect((view.cam.x - vw / 2) * sx, (view.cam.y - vh / 2) * sy, vw * sx, vh * sy);
  }
}
