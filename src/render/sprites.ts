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

/**
 * Cached unit stamp. Hull is naval steel; faction color is a restrained accent
 * (stripe / pennant / turret ring) — never the whole fill.
 */
export function getUnitSprite(
  kind: UnitKind,
  accent: string,
  ink: string,
  scale = 1,
): SpriteSheet {
  const key = `${kind}|${accent}|${ink}|${scale}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const base = kind === 'carrier' ? 140 : kind === 'fighter' ? 100 : 120;
  const size = Math.ceil(base * scale);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Drop shadow (NW light) — fighters get a detached shadow drawn at render time too
  ctx.save();
  ctx.translate(kind === 'fighter' ? 4 : 2.5, kind === 'fighter' ? 6 : 3.5);
  ctx.fillStyle = P.shadow;
  drawSilhouette(ctx, kind);
  ctx.fill();
  ctx.restore();

  // Steel hull fill — light enough that ink details read
  ctx.fillStyle = P.steelLight;
  drawSilhouette(ctx, kind);
  ctx.fill();

  // Darker steel shade on SE (flat wash, no gradient)
  ctx.save();
  drawSilhouette(ctx, kind);
  ctx.clip();
  ctx.fillStyle = 'rgba(40, 48, 54, 0.28)';
  ctx.fillRect(2, -40, 50, 80);
  // Deck hatch
  inkStroke(ctx, ink, 0.7, 0.2);
  ctx.beginPath();
  const span = kind === 'carrier' ? 34 : 24;
  for (let y = -span; y < span; y += 4.2) {
    const wob = (hash2(y | 0, kind.length, 3) - 0.5) * 1.0;
    ctx.moveTo(-span + 2, y + wob);
    ctx.lineTo(span - 2, y - wob * 0.4);
  }
  ctx.stroke();
  ctx.restore();

  // Faction accent stripe (bow-aft band)
  drawAccent(ctx, kind, accent);

  drawDetails(ctx, kind, ink, accent);
  variableInkLoop(ctx, silhouettePts(kind), kind === 'carrier' ? 2.6 : 2.2, ink, 0.98, kind.length + 3);

  const sheet = { canvas, cx, cy };
  cache.set(key, sheet);
  return sheet;
}

function drawAccent(ctx: CanvasRenderingContext2D, kind: UnitKind, accent: string): void {
  ctx.save();
  drawSilhouette(ctx, kind);
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.55;
  if (kind === 'fighter') {
    ctx.fillRect(-4, -2, 8, 4);
  } else if (kind === 'tank') {
    ctx.fillRect(-6, -3, 12, 6);
  } else {
    // Hull stripe amidships
    ctx.fillRect(-6, -14, 8, 28);
  }
  ctx.restore();
}

function drawSilhouette(ctx: CanvasRenderingContext2D, kind: UnitKind): void {
  wobblePoly(ctx, silhouettePts(kind), 0.45, kind.length + 11);
}

function silhouettePts(kind: UnitKind): Array<{ x: number; y: number }> {
  switch (kind) {
    case 'carrier':
      return [
        { x: -42, y: -12 },
        { x: -28, y: -16 },
        { x: 8, y: -15 },
        { x: 34, y: -12 },
        { x: 42, y: -4 },
        { x: 42, y: 6 },
        { x: 30, y: 14 },
        { x: -26, y: 14 },
        { x: -42, y: 6 },
      ];
    case 'cruiser':
      return [
        { x: -36, y: -7 },
        { x: -14, y: -12 },
        { x: 10, y: -11 },
        { x: 28, y: -7 },
        { x: 36, y: 0 },
        { x: 26, y: 8 },
        { x: -12, y: 11 },
        { x: -36, y: 7 },
      ];
    case 'destroyer':
      return [
        { x: -32, y: -6 },
        { x: -10, y: -10 },
        { x: 12, y: -8 },
        { x: 28, y: -4 },
        { x: 34, y: 0 },
        { x: 24, y: 5 },
        { x: -8, y: 9 },
        { x: -32, y: 5 },
      ];
    case 'frigate':
      return [
        { x: -26, y: -5 },
        { x: -6, y: -9 },
        { x: 14, y: -6 },
        { x: 26, y: 0 },
        { x: 18, y: 5 },
        { x: -6, y: 8 },
        { x: -26, y: 4 },
      ];
    case 'amphib':
      return [
        { x: -34, y: -11 },
        { x: 8, y: -13 },
        { x: 28, y: -8 },
        { x: 34, y: 0 },
        { x: 28, y: 9 },
        { x: 6, y: 13 },
        { x: -34, y: 11 },
      ];
    case 'fighter':
      return [
        { x: -10, y: -2 },
        { x: 4, y: -3 },
        { x: 18, y: 0 },
        { x: 4, y: 3 },
        { x: -10, y: 2 },
        { x: -16, y: 11 },
        { x: -12, y: 0 },
        { x: -16, y: -11 },
      ];
    case 'tank':
      return [
        { x: -18, y: -10 },
        { x: 14, y: -10 },
        { x: 20, y: -5 },
        { x: 20, y: 5 },
        { x: 14, y: 10 },
        { x: -18, y: 10 },
        { x: -22, y: 5 },
        { x: -22, y: -5 },
      ];
  }
}

function drawDetails(
  ctx: CanvasRenderingContext2D,
  kind: UnitKind,
  ink: string,
  accent: string,
): void {
  inkStroke(ctx, ink, 1.45, 0.95);

  if (kind === 'carrier') {
    // Flight deck centerline
    ctx.beginPath();
    ctx.moveTo(-36, -2);
    ctx.lineTo(38, -2);
    ctx.stroke();
    // Island superstructure starboard
    ctx.fillStyle = P.steelDark;
    ctx.fillRect(-6, -14, 14, 10);
    ctx.strokeRect(-6, -14, 14, 10);
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(0, -20);
    ctx.stroke();
    // Deck parking ticks
    ctx.beginPath();
    for (let i = -28; i < 30; i += 8) {
      ctx.moveTo(i, 4);
      ctx.lineTo(i + 3, 4);
    }
    ctx.stroke();
    // Accent pennant
    ctx.fillStyle = accent;
    ctx.fillRect(4, -18, 5, 3);
  } else if (kind === 'cruiser' || kind === 'destroyer' || kind === 'frigate') {
    const bowGun = kind === 'frigate' ? 14 : 18;
    // Superstructure
    ctx.fillStyle = P.steelDark;
    ctx.fillRect(-5, -6, 11, 12);
    ctx.strokeRect(-5, -6, 11, 12);
    // Mast
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(0, -14);
    ctx.lineTo(4, -10);
    ctx.stroke();
    // Forward turret + barrel
    ctx.beginPath();
    ctx.arc(bowGun - 4, 0, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = P.steelLight;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bowGun - 4, 0);
    ctx.lineTo(bowGun + 8, 0);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.lineWidth = 1.15;
    if (kind === 'cruiser') {
      // Aft turret
      ctx.beginPath();
      ctx.arc(-18, 0, 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-18, 0);
      ctx.lineTo(-28, 0);
      ctx.stroke();
    }
    // Accent funnel band
    ctx.fillStyle = accent;
    ctx.fillRect(-2, -5, 5, 3);
  } else if (kind === 'amphib') {
    // Well deck / vehicle bay
    ctx.strokeRect(-20, -7, 30, 14);
    ctx.beginPath();
    ctx.moveTo(-8, -7);
    ctx.lineTo(-8, 7);
    ctx.moveTo(4, -7);
    ctx.lineTo(4, 7);
    ctx.stroke();
    // Bow ramp
    ctx.beginPath();
    ctx.moveTo(24, -8);
    ctx.lineTo(34, 0);
    ctx.lineTo(24, 8);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.fillRect(-18, -3, 6, 6);
  } else if (kind === 'fighter') {
    // Swept wing already in silhouette; cockpit + fins
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(12, 0);
    ctx.moveTo(-2, -9);
    ctx.lineTo(2, 0);
    ctx.lineTo(-2, 9);
    ctx.moveTo(-10, -3);
    ctx.lineTo(-14, -1);
    ctx.moveTo(-10, 3);
    ctx.lineTo(-14, 1);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(2, 0, 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'tank') {
    // Tracks
    ctx.beginPath();
    ctx.moveTo(-20, -9);
    ctx.lineTo(16, -9);
    ctx.moveTo(-20, 9);
    ctx.lineTo(16, 9);
    ctx.stroke();
    for (let i = -16; i <= 12; i += 5) {
      ctx.beginPath();
      ctx.arc(i, -9, 1.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(i, 9, 1.6, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Hull plate
    ctx.strokeRect(-10, -5, 18, 10);
    ctx.fillStyle = accent;
    ctx.fillRect(-2, -2, 5, 4);
  }
}

/** Draw tank turret separately (rotates independent of hull). */
export function drawTankTurret(
  ctx: CanvasRenderingContext2D,
  ink: string,
  accent: string,
  turretAng: number,
): void {
  ctx.save();
  ctx.rotate(turretAng);
  ctx.fillStyle = P.steelDark;
  ctx.beginPath();
  ctx.arc(0, 0, 6, 0, Math.PI * 2);
  ctx.fill();
  inkStroke(ctx, ink, 1.5, 0.95);
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();
  inkStroke(ctx, ink, 2.2, 0.95);
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.lineTo(22, 0);
  ctx.stroke();
  ctx.restore();
}
