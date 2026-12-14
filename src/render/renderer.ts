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

  ctx.fillStyle = P.paperDeep;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  const map = getMapCanvas(world);
  ctx.drawImage(map, 0, 0, world.config.mapWidth, world.config.mapHeight);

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
    ctx.arc(cx, cy, 32, -Math.PI / 2, -Math.PI / 2 + c.progress * Math.PI * 2);
    ctx.stroke();
  }

  for (const e of world.effects) {
    if (e.kind === 'scorch' || e.kind === 'wake' || e.kind === 'contrail') {
      drawEffect(ctx, e, quality.effects);
    }
  }

  for (const p of world.projectiles) {
    const f = world.factions[p.faction];
    inkStroke(ctx, f?.ink ?? P.ink, 2, 0.92);
    ctx.beginPath();
    ctx.moveTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  const controlled = getControlled(world);
  // Draw scale: readable ink stamps at gameplay zoom
  const unitScale = cam.zoom < 0.4 ? 2.8 : 2.55;

  for (const u of world.units) {
    if (!u.alive) continue;
    const f = world.factions[u.faction]!;

    // Detached fighter shadow on water/land
    if (u.branch === 'air') {
      ctx.save();
      ctx.translate(u.x + 10, u.y + 14);
      ctx.rotate(u.angle);
      ctx.scale(unitScale * 0.85, unitScale * 0.55);
      ctx.fillStyle = 'rgba(10, 24, 32, 0.28)';
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(14, 0);
      ctx.lineTo(-8, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const sprite = getUnitSprite(u.kind, f.color, f.ink, 1);
    ctx.save();
    ctx.translate(u.x, u.y);
    ctx.rotate(u.angle);
    ctx.scale(unitScale, unitScale);
    ctx.drawImage(sprite.canvas, -sprite.cx, -sprite.cy);
    if (u.kind === 'tank') {
      drawTankTurret(ctx, f.ink, f.color, u.turret - u.angle);
    }
    ctx.restore();

    if (controlled && u.id === controlled.id) {
      inkStroke(ctx, P.muzzle, 1.7, 0.85);
      ctx.beginPath();
      ctx.arc(u.x, u.y, UNIT_STATS[u.kind].radius * unitScale * 0.55 + 14, 0, Math.PI * 2);
      ctx.stroke();
      inkStroke(ctx, P.inkFaint, 1, 0.22);
      ctx.beginPath();
      ctx.arc(u.x, u.y, UNIT_STATS[u.kind].fireRange, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (u.hp < u.maxHp) {
      const bw = 34;
      const by = u.y - UNIT_STATS[u.kind].radius * unitScale * 0.5 - 16;
      ctx.fillStyle = P.paper;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(u.x - bw / 2, by, bw, 3);
      ctx.globalAlpha = 1;
      ctx.fillStyle = f.color;
      ctx.fillRect(u.x - bw / 2, by, bw * (u.hp / u.maxHp), 3);
    }
  }

  for (const e of world.effects) {
    if (e.kind !== 'scorch' && e.kind !== 'wake' && e.kind !== 'contrail') {
      drawEffect(ctx, e, quality.effects);
    }
  }

  ctx.restore();

  if (world.strategicView || cam.zoom < 0.45) {
    drawTerritoryLabels(
      ctx,
      world,
      (x, y) => worldToScreen(cam, x, y, w, h),
      cam.zoom,
      w,
      h,
    );
  }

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
