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

/**
 * Live theater chrome only — no rectangular sea-zone fills.
 * Fronts / ownership rims live in the cached chart at full strategic zoom;
 * mid-zoom still draws light hostile threads here.
 */
export function drawTheaterOverlay(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  zoom: number,
  mix: number,
  time: number,
  opts: { charted?: boolean } = {},
): void {
  if (mix <= 0.02) return;
  const px = 1 / zoom;
  ctx.save();

  // Mid-zoom only: soft hostile threads (chart already has them when charted).
  if (!opts.charted) {
    ctx.globalAlpha = mix * 0.45;
    ctx.setLineDash([12 * px, 10 * px]);
    ctx.lineDashOffset = -time * 8 * px;
    ctx.lineWidth = 1.4 * px;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineCap = 'round';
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
  }

  // Capture dials (always live — progress changes every tick).
  ctx.globalAlpha = mix;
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
  // Active island supply drop beacons on the strategic chart
  if (world.supplies.length) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);
    for (const s of world.supplies) {
      if (!s.alive) continue;
      const r = 8 * px;
      ctx.strokeStyle = `rgba(248, 190, 56, ${(0.45 + 0.4 * pulse).toFixed(2)})`;
      ctx.lineWidth = 2 * px;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * (1.35 + pulse * 0.4), 0, TAU);
      ctx.stroke();
      ctx.fillStyle = '#f5be38';
      ctx.strokeStyle = '#181e22';
      ctx.lineWidth = 1.4 * px;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y - r);
      ctx.lineTo(s.x + r, s.y);
      ctx.lineTo(s.x, s.y + r);
      ctx.lineTo(s.x - r, s.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // Island upgrade pips (battery / dock / radar) on strategic chart
  if (world.islandUpgrades) {
    for (const tidStr of Object.keys(world.islandUpgrades)) {
      const tid = Number(tidStr);
      const up = world.islandUpgrades[tid];
      const t = world.territories[tid];
      if (!up || !t) continue;
      const pips: string[] = [];
      if (up.battery) pips.push('#ef6b5b');
      if (up.repairDock) pips.push('#5ee89c');
      if (up.radar) pips.push('#66d4ff');
      if (!pips.length) continue;
      const step = 9 * px;
      const startX = t.depot.x - ((pips.length - 1) * step) / 2;
      const py = t.depot.y + 26 * px;
      for (let i = 0; i < pips.length; i++) {
        ctx.fillStyle = pips[i]!;
        ctx.strokeStyle = 'rgba(8,14,18,0.85)';
        ctx.lineWidth = 1.2 * px;
        ctx.beginPath();
        ctx.arc(startX + i * step, py, 3.6 * px, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  // Rich neutral island pulsing gold star & ring
  if (world.richIsland) {
    const t = world.territories[world.richIsland.territoryId];
    if (t) {
      const pulse = (time * 0.85) % 1;
      const cx = t.depot.x;
      const cy = t.depot.y;
      ctx.strokeStyle = `rgba(255, 210, 64, ${((1 - pulse) * 0.85).toFixed(2)})`;
      ctx.lineWidth = 3 * px;
      ctx.beginPath();
      ctx.arc(cx, cy, (20 + pulse * 44) * px, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = '#ffd54a';
      ctx.lineWidth = 2.4 * px;
      ctx.beginPath();
      ctx.arc(cx, cy, 18 * px, 0, TAU);
      ctx.stroke();
    }
  }

  // Moving storm fronts on strategic chart
  if (world.storms && world.storms.length) {
    for (const s of world.storms) {
      ctx.fillStyle = 'rgba(26, 48, 76, 0.34)';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(154, 198, 238, 0.62)';
      ctx.lineWidth = 2.2 * px;
      ctx.setLineDash([10 * px, 8 * px]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Pirate raiders on strategic chart
  if (world.pirates && world.pirates.length) {
    for (const p of world.pirates) {
      if (!p.alive) continue;
      const r = 7 * px;
      ctx.fillStyle = '#e03b43';
      ctx.strokeStyle = '#111418';
      ctx.lineWidth = 1.6 * px;
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(p.angle) * r * 1.3, p.y + Math.sin(p.angle) * r * 1.3);
      ctx.lineTo(p.x + Math.cos(p.angle + 2.3) * r, p.y + Math.sin(p.angle + 2.3) * r);
      ctx.lineTo(p.x + Math.cos(p.angle - 2.3) * r, p.y + Math.sin(p.angle - 2.3) * r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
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
  const base = u.kind === 'carrier' ? 11 : u.kind === 'amphib' ? 9 : u.branch === 'sea' ? 7.5 : 7;
  const s = Math.max(base / zoom, stats.length * 0.42);
  ctx.save();
  ctx.translate(u.x, u.y);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.35 / zoom;
  ctx.strokeStyle = 'rgba(8,14,18,0.9)';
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
  } else if (u.kind === 'soldier') {
    const r = s * 0.38;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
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
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1.6 / zoom;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.95, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

const PRIORITY: Record<string, number> = { port: 0, airbase: 1, land: 2, sea: 3 };

/**
 * Hand-chart labels: fewer, non-overlapping, zoom-scaled.
 * At full theater, ports + airbases only (sea names and minor fields stay off).
 */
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
  const theater = mix > 0.75;
  const compact = viewW < 640 || theater;
  const fontPx = theater ? 10 : compact ? 10 : 11.5;
  ctx.save();
  ctx.globalAlpha = theater ? Math.min(0.92, mix * 0.95) : Math.min(1, mix * 1.4);
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${fontPx}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  const placed: Rect[] = [...avoid];
  const gap = theater ? 8 : 3;
  const maxLabels = theater ? 12 : 48;
  let placedN = 0;
  const order = [...world.territories].sort((a, b) => {
    const pd = PRIORITY[a.kind]! - PRIORITY[b.kind]!;
    if (pd !== 0) return pd;
    return b.income - a.income;
  });
  for (const t of order) {
    if (placedN >= maxLabels) break;
    if (t.kind === 'sea') continue;
    // Theater chart: ports only — airfields/depots stay unnamed to cut clutter.
    if (theater && t.kind !== 'port') continue;
    const ownerId = world.ownership[t.id]!;
    const ownerColor =
      ownerId === -1
        ? '#c4b89a'
        : world.factions[ownerId]?.color ?? '#c4b89a';
    const anchor = {
      x: (t.bbox.x0 + t.bbox.x1) / 2,
      y: t.bbox.y0 + (t.bbox.y1 - t.bbox.y0) * 0.12,
    };
    const sp = toScreen(anchor.x, anchor.y);
    const name = t.name;
    const income = theater ? '' : `+${t.income}`;
    const tw = ctx.measureText(name).width;
    const iw = income ? ctx.measureText(income).width + 7 : 0;
    const h = compact ? 14 : 18;
    const w = 8 + tw + iw + 6;
    const r: Rect = { x: sp.x - w / 2, y: sp.y - h / 2 - 4, w, h };
    if (r.x < 4 || r.y < 4 || r.x + r.w > viewW - 4 || r.y + r.h > viewH - 4) continue;
    if (
      placed.some(
        (p) =>
          r.x < p.x + p.w + gap &&
          r.x + r.w + gap > p.x &&
          r.y < p.y + p.h + gap &&
          r.y + r.h + gap > p.y,
      )
    ) {
      continue;
    }
    placed.push(r);
    placedN++;

    if (theater) {
      // Soft ink plate — chart card, not HUD brick.
      ctx.fillStyle = 'rgba(10,16,22,0.55)';
      ctx.beginPath();
      const rr = 3;
      roundRect(ctx, r.x, r.y, r.w, r.h, rr);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = ownerColor;
      ctx.globalAlpha = (theater ? 0.92 : 1) * 0.85;
      ctx.fillRect(r.x + 2, r.y + 3, 2, r.h - 6);
      ctx.globalAlpha = theater ? Math.min(0.92, mix * 0.95) : Math.min(1, mix * 1.4);
      ctx.fillStyle = C.ink;
      ctx.fillText(name, r.x + 8, r.y + h / 2 + 0.5);
    } else {
      ctx.fillStyle = 'rgba(14,19,23,0.9)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.fillStyle = ownerColor;
      ctx.fillRect(r.x, r.y, 3, r.h);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.fillStyle = C.ink;
      ctx.fillText(name, r.x + 8, r.y + h / 2 + 0.5);
      if (income) {
        ctx.fillStyle = C.muted;
        ctx.fillText(income, r.x + 8 + tw + 7, r.y + h / 2 + 0.5);
      }
    }
  }
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
