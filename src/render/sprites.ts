import type { UnitKind } from '../sim/types';
import { hash2, inkStroke, variableInkLoop, wobblePoly } from './ink';
import { P } from './palette';

export interface SpriteSheet {
  canvas: HTMLCanvasElement;
  cx: number;
  cy: number;
}

const cache = new Map<string, SpriteSheet>();

export function clearSpriteCache(): void {
  cache.clear();
}

export function getUnitSprite(
  kind: UnitKind,
  fill: string,
  ink: string,
  scale = 1,
): SpriteSheet {
  const key = `${kind}|${fill}|${ink}|${scale}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const size = Math.ceil(96 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Soft drop shadow (consistent light from NW)
  ctx.save();
  ctx.translate(2.5, 3);
  ctx.fillStyle = P.shadow;
  drawSilhouette(ctx, kind);
  ctx.fill();
  ctx.restore();

  // Hull fill
  ctx.fillStyle = fill;
  drawSilhouette(ctx, kind);
  ctx.fill();

  // Steel wash
  ctx.save();
  drawSilhouette(ctx, kind);
  ctx.clip();
  const g = ctx.createLinearGradient(-30, -20, 30, 24);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.55, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(-40, -40, 80, 80);
  // Fine ink hatch on decks
  inkStroke(ctx, ink, 0.7, 0.18);
  ctx.beginPath();
  for (let y = -28; y < 28; y += 4.5) {
    const wob = (hash2(y | 0, kind.length, 3) - 0.5) * 1.1;
    ctx.moveTo(-26, y + wob);
    ctx.lineTo(26, y - wob * 0.4);
  }
  ctx.stroke();
  ctx.restore();

  // Details + outline
  drawDetails(ctx, kind, ink);
  const outline = silhouettePts(kind);
  variableInkLoop(ctx, outline, kind === 'carrier' ? 2.1 : 1.7, ink, 0.95, kind.length + 3);

  const sheet = { canvas, cx, cy };
  cache.set(key, sheet);
  return sheet;
}

function drawSilhouette(ctx: CanvasRenderingContext2D, kind: UnitKind): void {
  wobblePoly(ctx, silhouettePts(kind), 0.55, kind.length + 11);
}

function silhouettePts(kind: UnitKind): Array<{ x: number; y: number }> {
  switch (kind) {
    case 'carrier':
      return [
        { x: -36, y: -10 },
        { x: -20, y: -14 },
        { x: 28, y: -12 },
        { x: 36, y: -4 },
        { x: 36, y: 6 },
        { x: 20, y: 12 },
        { x: -24, y: 12 },
        { x: -36, y: 4 },
      ];
    case 'cruiser':
      return [
        { x: -30, y: -6 },
        { x: -10, y: -10 },
        { x: 22, y: -8 },
        { x: 30, y: 0 },
        { x: 22, y: 8 },
        { x: -10, y: 10 },
        { x: -30, y: 6 },
      ];
    case 'destroyer':
      return [
        { x: -26, y: -5 },
        { x: -6, y: -8 },
        { x: 20, y: -5 },
        { x: 26, y: 0 },
        { x: 18, y: 5 },
        { x: -6, y: 8 },
        { x: -26, y: 5 },
      ];
    case 'frigate':
      return [
        { x: -20, y: -4 },
        { x: -4, y: -7 },
        { x: 16, y: -4 },
        { x: 20, y: 0 },
        { x: 14, y: 4 },
        { x: -4, y: 7 },
        { x: -20, y: 4 },
      ];
    case 'amphib':
      return [
        { x: -28, y: -9 },
        { x: 18, y: -11 },
        { x: 28, y: -4 },
        { x: 28, y: 6 },
        { x: 16, y: 11 },
        { x: -28, y: 9 },
      ];
    case 'fighter':
      return [
        { x: -8, y: -2 },
        { x: 2, y: -3 },
        { x: 14, y: 0 },
        { x: 2, y: 3 },
        { x: -8, y: 2 },
        { x: -12, y: 8 },
        { x: -10, y: 0 },
        { x: -12, y: -8 },
      ];
    case 'tank':
      return [
        { x: -14, y: -8 },
        { x: 12, y: -8 },
        { x: 16, y: -4 },
        { x: 16, y: 4 },
        { x: 12, y: 8 },
        { x: -14, y: 8 },
        { x: -18, y: 4 },
        { x: -18, y: -4 },
      ];
  }
}

function drawDetails(ctx: CanvasRenderingContext2D, kind: UnitKind, ink: string): void {
  inkStroke(ctx, ink, 1.1, 0.9);
  if (kind === 'carrier') {
    ctx.beginPath();
    ctx.moveTo(-30, -2);
    ctx.lineTo(30, -2);
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(-8, -8, 10, 14);
    ctx.stroke();
  } else if (kind === 'cruiser' || kind === 'destroyer' || kind === 'frigate') {
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(8, 0);
    ctx.stroke();
    // Superstructure
    ctx.beginPath();
    ctx.rect(-4, -5, 8, 10);
    ctx.stroke();
    // Gun turret
    ctx.beginPath();
    ctx.arc(12, 0, 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(20, 0);
    ctx.stroke();
  } else if (kind === 'amphib') {
    ctx.beginPath();
    ctx.rect(-16, -6, 24, 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(20, -6);
    ctx.lineTo(26, 0);
    ctx.lineTo(20, 6);
    ctx.stroke();
  } else if (kind === 'fighter') {
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(10, 0);
    ctx.moveTo(-2, -7);
    ctx.lineTo(-2, 7);
    ctx.stroke();
  } else if (kind === 'tank') {
    // Tracks
    ctx.beginPath();
    ctx.moveTo(-16, -7);
    ctx.lineTo(14, -7);
    ctx.moveTo(-16, 7);
    ctx.lineTo(14, 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Draw tank with separate turret angle. */
export function drawTankTurret(
  ctx: CanvasRenderingContext2D,
  ink: string,
  turretAng: number,
): void {
  ctx.save();
  ctx.rotate(turretAng);
  inkStroke(ctx, ink, 1.4, 0.95);
  ctx.beginPath();
  ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(16, 0);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}
