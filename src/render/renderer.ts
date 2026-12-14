import type { WorldState } from '../sim/types';
import { UNIT_STATS } from '../sim/constants';
import { getControlled } from '../sim/sim';
import type { Camera } from './camera';
import { worldToScreen } from './camera';
import { drawEffect } from './effects';
import { drawTerritoryLabels, getMapCanvas } from './mapArt';
import { inkStroke } from './ink';
import { P } from './palette';
import type { QualityState } from './quality';
import { drawTankTurret, getUnitSprite } from './sprites';

export interface RenderContext {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cam: Camera;
  quality: QualityState;
  w: number;
  h: number;
}

export function resizeRenderer(rc: RenderContext): void {
  const dpr = Math.min(rc.quality.dprCap, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const h = window.innerHeight;
  rc.w = w;
  rc.h = h;
  rc.canvas.width = Math.floor(w * dpr);
  rc.canvas.height = Math.floor(h * dpr);
  rc.canvas.style.width = `${w}px`;
  rc.canvas.style.height = `${h}px`;
  rc.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function renderWorld(rc: RenderContext, world: WorldState): void {
  const { ctx, cam, w, h, quality } = rc;
  ctx.clearRect(0, 0, w, h);

  // Paper surround
  ctx.fillStyle = P.paperDeep;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  // Chart map
  const map = getMapCanvas(world);
  ctx.drawImage(map, 0, 0, world.config.mapWidth, world.config.mapHeight);

  // Capture progress rings
  for (const c of world.captures) {
    if (c.progress <= 0.05) continue;
    const t = world.territories[c.territoryId];
    if (!t) continue;
    const owner = world.factions[c.byFaction];
    if (!owner) continue;
    let cx = 0;
    let cy = 0;
    for (const p of t.poly) {
      cx += p.x;
      cy += p.y;
    }
    cx /= t.poly.length;
    cy /= t.poly.length;
    inkStroke(ctx, owner.color, 2.5, 0.7);
    ctx.beginPath();
    ctx.arc(cx, cy, 28, -Math.PI / 2, -Math.PI / 2 + c.progress * Math.PI * 2);
    ctx.stroke();
  }

  // Effects under units
  for (const e of world.effects) {
    if (e.kind === 'scorch' || e.kind === 'wake' || e.kind === 'contrail') {
      drawEffect(ctx, e, quality.effects);
    }
  }

  // Projectiles
  for (const p of world.projectiles) {
    const f = world.factions[p.faction];
    inkStroke(ctx, f?.ink ?? P.ink, 1.6, 0.9);
    ctx.beginPath();
    ctx.moveTo(p.x - p.vx * 0.02, p.y - p.vy * 0.02);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  // Units
  const controlled = getControlled(world);
  for (const u of world.units) {
    if (!u.alive) continue;
    const f = world.factions[u.faction]!;
    const sprite = getUnitSprite(u.kind, f.color, f.ink, 1);
    ctx.save();
    ctx.translate(u.x, u.y);
    ctx.rotate(u.angle);
    // Slightly oversized silhouettes read better as ink stamps
    const scale = cam.zoom < 0.4 ? 2.1 : 1.35;
    ctx.scale(scale, scale);
    ctx.drawImage(sprite.canvas, -sprite.cx, -sprite.cy);
    if (u.kind === 'tank') {
      drawTankTurret(ctx, f.ink, u.turret - u.angle);
    }
    ctx.restore();

    // Selection ring
    if (controlled && u.id === controlled.id) {
      inkStroke(ctx, P.muzzle, 1.6, 0.85);
      ctx.beginPath();
      ctx.arc(u.x, u.y, UNIT_STATS[u.kind].radius + 10, 0, Math.PI * 2);
      ctx.stroke();
      // Range ring
      inkStroke(ctx, P.inkFaint, 1, 0.25);
      ctx.beginPath();
      ctx.arc(u.x, u.y, UNIT_STATS[u.kind].fireRange, 0, Math.PI * 2);
      ctx.stroke();
    }

    // HP tick
    if (u.hp < u.maxHp) {
      const bw = 28;
      ctx.fillStyle = P.paper;
      ctx.globalAlpha = 0.8;
      ctx.fillRect(u.x - bw / 2, u.y - UNIT_STATS[u.kind].radius - 12, bw, 3);
      ctx.globalAlpha = 1;
      ctx.fillStyle = f.color;
      ctx.fillRect(u.x - bw / 2, u.y - UNIT_STATS[u.kind].radius - 12, bw * (u.hp / u.maxHp), 3);
    }
  }

  // Over effects
  for (const e of world.effects) {
    if (e.kind !== 'scorch' && e.kind !== 'wake' && e.kind !== 'contrail') {
      drawEffect(ctx, e, quality.effects);
    }
  }

  ctx.restore();

  // Labels in strategic view (screen space)
  if (world.strategicView || cam.zoom < 0.45) {
    drawTerritoryLabels(
      ctx,
      world,
      (x, y) => worldToScreen(cam, x, y, w, h),
      cam.zoom,
    );
  }

  // Chart corner marks
  inkStroke(ctx, P.inkSoft, 1.2, 0.4);
  const m = 18;
  ctx.beginPath();
  ctx.moveTo(m, m + 14);
  ctx.lineTo(m, m);
  ctx.lineTo(m + 14, m);
  ctx.moveTo(w - m, m + 14);
  ctx.lineTo(w - m, m);
  ctx.lineTo(w - m - 14, m);
  ctx.moveTo(m, h - m - 14);
  ctx.lineTo(m, h - m);
  ctx.lineTo(m + 14, h - m);
  ctx.moveTo(w - m, h - m - 14);
  ctx.lineTo(w - m, h - m);
  ctx.lineTo(w - m - 14, h - m);
  ctx.stroke();
}
