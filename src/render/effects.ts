import type { Effect } from '../sim/types';
import { hash2, inkStroke } from './ink';
import { P } from './palette';

export function drawEffect(ctx: CanvasRenderingContext2D, e: Effect, qualityEffects: boolean): void {
  const t = Math.max(0, Math.min(1, e.life / e.maxLife));
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(e.angle);

  switch (e.kind) {
    case 'wake': {
      if (!qualityEffects && t < 0.4) break;
      const s = e.scale;
      // Twin V-wake with ink wobble
      inkStroke(ctx, P.foam, 1.5, 0.4 * t);
      ctx.beginPath();
      ctx.moveTo(-14 * s, -7 * s);
      ctx.quadraticCurveTo(-2 * s, -2 * s, 12 * s, 0);
      ctx.moveTo(-14 * s, 7 * s);
      ctx.quadraticCurveTo(-2 * s, 2 * s, 12 * s, 0);
      ctx.stroke();
      inkStroke(ctx, P.inkFaint, 0.9, 0.2 * t);
      ctx.beginPath();
      ctx.moveTo(-8 * s, 0);
      ctx.lineTo(10 * s, 0);
      ctx.stroke();
      break;
    }
    case 'contrail': {
      const s = e.scale;
      inkStroke(ctx, P.inkSoft, 1.2, 0.28 * t);
      ctx.beginPath();
      const wob = (hash2(Math.floor(e.x), Math.floor(e.y), 3) - 0.5) * 2;
      ctx.moveTo(-16 * s, wob);
      ctx.quadraticCurveTo(-4 * s, -wob, 6 * s, wob * 0.5);
      ctx.stroke();
      inkStroke(ctx, P.contrail, 2.2, 0.35 * t);
      ctx.beginPath();
      ctx.moveTo(-14 * s, 0);
      ctx.lineTo(4 * s, 0);
      ctx.stroke();
      break;
    }
    case 'muzzle': {
      const s = e.scale;
      // Star burst flash — inked rays, no glow
      inkStroke(ctx, P.muzzle, 2.2, 0.95 * t);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(14 * s, 0);
      ctx.moveTo(2 * s, -4 * s);
      ctx.lineTo(10 * s, -1 * s);
      ctx.moveTo(2 * s, 4 * s);
      ctx.lineTo(10 * s, 1 * s);
      ctx.moveTo(4 * s, -7 * s);
      ctx.lineTo(8 * s, -2 * s);
      ctx.moveTo(4 * s, 7 * s);
      ctx.lineTo(8 * s, 2 * s);
      ctx.stroke();
      inkStroke(ctx, P.ink, 1.1, 0.5 * t);
      ctx.beginPath();
      ctx.arc(2 * s, 0, 3 * s, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'splash': {
      const s = e.scale * (1.3 - t * 0.4);
      // Concentric broken rings + spray ticks
      inkStroke(ctx, P.foam, 1.5, 0.75 * t);
      ctx.beginPath();
      ctx.arc(0, 0, 6 * s, 0.2, Math.PI * 1.6);
      ctx.stroke();
      inkStroke(ctx, P.inkFaint, 1.1, 0.45 * t);
      ctx.beginPath();
      ctx.arc(0, 0, 11 * s, -0.4, Math.PI * 1.3);
      ctx.stroke();
      inkStroke(ctx, P.foam, 1.2, 0.55 * t);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        const r0 = 3 * s;
        const r1 = 10 * s * (0.7 + (hash2(i, 2, 1) * 0.5));
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      }
      ctx.stroke();
      break;
    }
    case 'hit': {
      inkStroke(ctx, P.danger, 1.8, 0.85 * t);
      ctx.beginPath();
      ctx.moveTo(-7, -7);
      ctx.lineTo(7, 7);
      ctx.moveTo(7, -7);
      ctx.lineTo(-7, 7);
      ctx.moveTo(0, -9);
      ctx.lineTo(0, 9);
      ctx.stroke();
      break;
    }
    case 'smoke': {
      // Overlapping inked puffs with outlines
      const rise = (1 - t) * 10;
      for (let i = 0; i < 3; i++) {
        const ox = (hash2(i, Math.floor(e.id), 5) - 0.5) * 10;
        const oy = -rise - i * 5;
        const rx = (8 + i * 3) * e.scale * (1.1 - t * 0.25);
        const ry = (5 + i * 2) * e.scale;
        ctx.fillStyle = P.smoke;
        ctx.globalAlpha = 0.35 * t * (1 - i * 0.15);
        ctx.beginPath();
        ctx.ellipse(ox, oy, rx, ry, 0.15 * i, 0, Math.PI * 2);
        ctx.fill();
        inkStroke(ctx, P.inkSoft, 1, 0.35 * t);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'scorch': {
      ctx.fillStyle = P.scorch;
      ctx.globalAlpha = 0.45 * Math.min(1, t * 2.5);
      ctx.beginPath();
      ctx.ellipse(0, 0, 14 * e.scale, 9 * e.scale, e.angle * 0.2, 0, Math.PI * 2);
      ctx.fill();
      inkStroke(ctx, P.ink, 0.9, 0.25 * t);
      ctx.stroke();
      break;
    }
    case 'radar': {
      inkStroke(ctx, P.inkFaint, 1, 0.3 * t);
      ctx.beginPath();
      ctx.arc(0, 0, 40 * e.scale * (1 - t), 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}
