import { UNIT_STATS } from '../sim/constants';
import { polyCentroid } from '../sim/math';
import type { UnitState, WorldState } from '../sim/types';
import { C } from './palette';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const TAU = Math.PI * 2;

/** World-space overlay: hostile fronts, sector brackets and capture dials. */
export function drawTheaterOverlay(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  zoom: number,
  mix: number,
  time: number,
): void {
  if (mix <= 0.02) return;
  const px = 1 / zoom;
  ctx.save();
  ctx.globalAlpha = mix;

  // Sector brackets for sea zones, tinted by controlling faction.
  for (const t of world.territories) {
    if (t.kind !== 'sea') continue;
    const owner = world.factions[world.ownership[t.id]!]!;
    const b = t.bbox;
    const arm = 46;
    ctx.strokeStyle = owner.color;
    ctx.globalAlpha = mix * 0.65;
    ctx.lineWidth = 2.2 * px;
    ctx.lineCap = 'butt';
    for (const [x, y, sx, sy] of [
      [b.x0, b.y0, 1, 1],
      [b.x1, b.y0, -1, 1],
      [b.x1, b.y1, -1, -1],
      [b.x0, b.y1, 1, -1],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(x + sx * arm * Math.max(1, px * 0.6), y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * arm * Math.max(1, px * 0.6));
      ctx.stroke();
    }
    ctx.globalAlpha = mix * 0.035;
    ctx.fillStyle = owner.color;
    ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  }
  ctx.globalAlpha = mix;

  // Fronts between hostile neighbouring islands.
  ctx.setLineDash([10 * px, 7 * px]);
  ctx.lineDashOffset = -time * 14 * px;
  ctx.lineWidth = 2 * px;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  for (const t of world.territories) {
    if (t.kind === 'sea') continue;
    for (const n of t.neighbors) {
      if (n < t.id) continue;
      const o = world.territories[n]!;
      if (o.kind === 'sea') continue;
      if (world.ownership[n] === world.ownership[t.id]) continue;
      ctx.beginPath();
      ctx.moveTo(t.depot.x, t.depot.y);
      ctx.lineTo(o.depot.x, o.depot.y);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  // Capture dials.
  for (const c of world.captures) {
    if (c.progress < 0.04) continue;
    const t = world.territories[c.territoryId];
    const f = world.factions[c.byFaction];
    if (!t || !f || t.kind === 'sea') continue;
    const cen = polyCentroid(t.poly);
    const r = 30 * Math.max(1, px * 0.5);
    ctx.lineWidth = 5 * px;
    ctx.strokeStyle = 'rgba(8,14,18,0.7)';
    ctx.beginPath();
    ctx.arc(cen.x, cen.y, r, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = f.color;
    ctx.beginPath();
    ctx.arc(cen.x, cen.y, r, -Math.PI / 2, -Math.PI / 2 + Math.min(1, c.progress) * TAU);
    ctx.stroke();
  }
  ctx.restore();
}

/** Capture progress dial shown at tactical zoom too. */
export function drawCaptureDials(ctx: CanvasRenderingContext2D, world: WorldState, zoom: number): void {
  for (const c of world.captures) {
    if (c.progress < 0.04) continue;
    const t = world.territories[c.territoryId];
    const f = world.factions[c.byFaction];
    if (!t || !f || t.kind === 'sea') continue;
    const cx = t.depot.x;
    const cy = t.depot.y;
    const r = 24;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(8,14,18,0.65)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = f.color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.min(1, c.progress) * TAU);
    ctx.stroke();
  }
  void zoom;
}

/** Clean tactical symbols used when the whole theater is on screen. */
export function drawUnitIcon(
  ctx: CanvasRenderingContext2D,
  u: UnitState,
  color: string,
  zoom: number,
  controlled: boolean,
): void {
  const stats = UNIT_STATS[u.kind];
  const base = u.kind === 'carrier' ? 13 : u.kind === 'amphib' ? 11 : u.branch === 'sea' ? 9 : 8;
  const s = Math.max(base / zoom, stats.length * 0.5);
  ctx.save();
  ctx.translate(u.x, u.y);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.6 / zoom;
  ctx.strokeStyle = 'rgba(8,14,18,0.95)';
  ctx.fillStyle = color;
  if (u.branch === 'sea') {
    ctx.rotate(u.angle);
    ctx.beginPath();
    ctx.moveTo(s * 0.9, 0);
    ctx.lineTo(s * 0.2, -s * 0.38);
    ctx.lineTo(-s * 0.75, -s * 0.38);
    ctx.lineTo(-s * 0.75, s * 0.38);
    ctx.lineTo(s * 0.2, s * 0.38);
    ctx.closePath();
  } else if (u.branch === 'air') {
    ctx.rotate(u.angle);
    ctx.beginPath();
    ctx.moveTo(s * 0.7, 0);
    ctx.lineTo(-s * 0.55, -s * 0.55);
    ctx.lineTo(-s * 0.25, 0);
    ctx.lineTo(-s * 0.55, s * 0.55);
    ctx.closePath();
  } else {
    ctx.beginPath();
    ctx.rect(-s * 0.4, -s * 0.4, s * 0.8, s * 0.8);
  }
  ctx.fill();
  ctx.stroke();
  if (controlled) {
    ctx.rotate(u.branch === 'land' ? 0 : -u.angle);
    ctx.strokeStyle = C.amber;
    ctx.lineWidth = 2 / zoom;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.95, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

const PRIORITY: Record<string, number> = { port: 0, airbase: 1, land: 2, sea: 3 };

export function drawLabels(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  toScreen: (x: number, y: number) => { x: number; y: number },
  mix: number,
  viewW: number,
  viewH: number,
  avoid: Rect[],
): void {
  if (mix <= 0.05) return;
  const compact = viewW < 640;
  const fontPx = compact ? 10 : 11.5;
  ctx.save();
  ctx.globalAlpha = Math.min(1, mix * 1.4);
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${fontPx}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  const placed: Rect[] = [...avoid];
  const order = [...world.territories].sort((a, b) => PRIORITY[a.kind]! - PRIORITY[b.kind]!);
  for (const t of order) {
    if (compact && t.kind === 'sea') continue;
    const owner = world.factions[world.ownership[t.id]!]!;
    const anchor = t.kind === 'sea' ? t.depot : { x: (t.bbox.x0 + t.bbox.x1) / 2, y: t.bbox.y0 + (t.bbox.y1 - t.bbox.y0) * 0.1 };
    const sp = toScreen(anchor.x, anchor.y);
    let name = t.name.toUpperCase();
    const income = t.kind === 'sea' ? '' : `+${t.income}`;
    const tw = ctx.measureText(name).width;
    const iw = income ? ctx.measureText(income).width + 7 : 0;
    const h = compact ? 15 : 18;
    const w = 8 + tw + iw + 6;
    const r: Rect = { x: sp.x - w / 2, y: sp.y - h / 2 - 4, w, h };
    if (r.x < 4 || r.y < 4 || r.x + r.w > viewW - 4 || r.y + r.h > viewH - 4) continue;
    if (placed.some((p) => r.x < p.x + p.w + 3 && r.x + r.w + 3 > p.x && r.y < p.y + p.h + 3 && r.y + r.h + 3 > p.y)) continue;
    placed.push(r);
    ctx.fillStyle = 'rgba(14,19,23,0.9)';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = owner.color;
    ctx.fillRect(r.x, r.y, 3, r.h);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    ctx.fillStyle = t.kind === 'sea' ? C.muted : C.ink;
    ctx.fillText(name, r.x + 8, r.y + h / 2 + 0.5);
    if (income) {
      ctx.fillStyle = C.muted;
      ctx.fillText(income, r.x + 8 + tw + 7, r.y + h / 2 + 0.5);
    }
  }
  ctx.restore();
}
