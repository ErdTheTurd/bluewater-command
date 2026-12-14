import type { Effect } from '../sim/types';
import { inkStroke } from './ink';
import { P } from './palette';

export function drawEffect(ctx: CanvasRenderingContext2D, e: Effect, qualityEffects: boolean): void {
  const t = e.life / e.maxLife;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(e.angle);

  switch (e.kind) {
    case 'wake': {
      if (!qualityEffects) break;
      inkStroke(ctx, P.foam, 1.2, 0.25 * t);
      ctx.beginPath();
      ctx.moveTo(-6 * e.scale, -4);
      ctx.quadraticCurveTo(0, 0, 8 * e.scale, 0);
      ctx.moveTo(-6 * e.scale, 4);
      ctx.quadraticCurveTo(0, 0, 8 * e.scale, 0);
      ctx.stroke();
      break;
    }
    case 'contrail': {
      inkStroke(ctx, P.contrail, 1.4, 0.35 * t);
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(4, 0);
      ctx.stroke();
      break;
    }
    case 'muzzle': {
      inkStroke(ctx, P.muzzle, 2, 0.9 * t);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(10 * e.scale, 0);
      ctx.moveTo(2, -3);
      ctx.lineTo(8, 0);
      ctx.lineTo(2, 3);
      ctx.stroke();
      break;
    }
    case 'splash': {
      inkStroke(ctx, P.foam, 1.3, 0.7 * t);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 8 * e.scale * (1.2 - t), Math.sin(a) * 8 * e.scale * (1.2 - t));
      }
      ctx.stroke();
      break;
    }
    case 'hit': {
      inkStroke(ctx, P.danger, 1.6, 0.8 * t);
      ctx.beginPath();
      ctx.moveTo(-6, -6);
      ctx.lineTo(6, 6);
      ctx.moveTo(6, -6);
      ctx.lineTo(-6, 6);
      ctx.stroke();
      break;
    }
    case 'smoke': {
      ctx.fillStyle = P.smoke;
      ctx.globalAlpha = 0.4 * t;
      ctx.beginPath();
      ctx.ellipse(0, -4 * (1 - t), 10 * e.scale * (1.3 - t * 0.3), 7 * e.scale, 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'scorch': {
      ctx.fillStyle = P.scorch;
      ctx.globalAlpha = 0.5 * Math.min(1, t * 3);
      ctx.beginPath();
      ctx.ellipse(0, 0, 12 * e.scale, 8 * e.scale, e.angle, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'radar': {
      inkStroke(ctx, P.inkFaint, 1, 0.35 * t);
      ctx.beginPath();
      ctx.arc(0, 0, 40 * e.scale * (1 - t), 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}
