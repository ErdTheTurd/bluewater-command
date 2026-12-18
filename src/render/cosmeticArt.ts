import { UNIT_STATS } from '../sim/constants';
import type { UnitState } from '../sim/types';
import { cosmeticFor } from './cosmetics';

function rgbOf(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Paint band and flag, drawn in the unit's local frame (nose along +x).
 * Does nothing when no paint or flag is equipped, so the default look is unchanged.
 */
export function drawUnitCosmetics(ctx: CanvasRenderingContext2D, u: UnitState, time: number): void {
  if (u.kind === 'soldier' || u.isEscort) return;
  const paint = cosmeticFor('paint', u.faction);
  const flag = cosmeticFor('flag', u.faction);
  if (!paint && !flag) return;
  const st = UNIT_STATS[u.kind];
  const len = st.length;
  const beam = st.radius * 1.25;
  if (paint) {
    const [r, g, b] = rgbOf(paint.rgb);
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    if (u.branch === 'air') {
      // Wing band across the fuselage.
      ctx.fillRect(-len * 0.08, -len * 0.36, len * 0.12, len * 0.72);
    } else if (u.branch === 'land') {
      ctx.fillRect(-len * 0.2, -beam * 0.42, len * 0.34, beam * 0.84);
    } else {
      // Deck band just aft of the bridge.
      ctx.fillRect(-len * 0.22, -beam * 0.36, len * 0.16, beam * 0.72);
    }
    ctx.restore();
  }
  if (flag) {
    const fw = Math.max(7, len * 0.2);
    const fh = fw * 0.6;
    const x0 = -len * 0.42;
    const wave = Math.sin(time * 6 + u.id) * fh * 0.18;
    ctx.save();
    ctx.translate(x0, 0);
    ctx.strokeStyle = 'rgba(30,30,28,0.8)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-1.5, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -fh / 2);
    if (flag.id === 'flag-pennant') {
      ctx.lineTo(-fw, -fh / 2 + wave);
      ctx.lineTo(-fw * 0.72, wave * 0.5);
      ctx.lineTo(-fw, fh / 2 + wave);
    } else {
      ctx.lineTo(-fw, -fh / 2 + wave);
      ctx.lineTo(-fw, fh / 2 + wave);
    }
    ctx.lineTo(0, fh / 2);
    ctx.closePath();
    ctx.fillStyle = `rgb(${flag.rgb})`;
    ctx.fill();
    if (flag.rgb2) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = `rgb(${flag.rgb2})`;
      if (flag.id === 'flag-pennant') {
        ctx.beginPath();
        ctx.moveTo(-fw * 0.45, -fh);
        ctx.lineTo(-fw * 0.7, 0);
        ctx.lineTo(-fw * 0.45, fh);
        ctx.lineTo(-fw * 0.2, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-fw, -fh / 6, fw, fh / 3);
      }
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(20,24,26,0.55)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.restore();
  }
}
