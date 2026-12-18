import type { Effect, Projectile, UnitState } from '../sim/types';
import { cosmeticFor } from './cosmetics';

const TAU = Math.PI * 2;

function rnd(seed: number, k: number): number {
  const s = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

function puff(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number): void {
  if (a <= 0.01 || r <= 0.1) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(0.6, `rgba(${rgb},${a * 0.55})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** Ground-level marks drawn under units: oil slicks and scorch. */
export function drawGroundEffect(ctx: CanvasRenderingContext2D, e: Effect): void {
  if (e.kind !== 'scorch') return;
  const t = 1 - e.life / e.maxLife;
  const a = (1 - t) * 0.34 * Math.min(1, t * 8 + 0.2);
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(e.angle);
  ctx.scale(1.4, 0.9);
  puff(ctx, 0, 0, 26 * e.scale * (0.8 + t * 0.5), '8,14,18', a);
  ctx.restore();
}

export function drawEffect(ctx: CanvasRenderingContext2D, e: Effect): void {
  const t = 1 - e.life / e.maxLife;
  const s = e.scale;
  switch (e.kind) {
    case 'muzzle': {
      const a = 1 - t;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle);
      ctx.fillStyle = `rgba(255,226,150,${a * 0.95})`;
      ctx.beginPath();
      const len = 15 * s * (0.5 + 0.5 * a);
      ctx.moveTo(0, -2.6 * s);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, 2.6 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = `rgba(255,250,235,${a})`;
      ctx.beginPath();
      ctx.arc(1, 0, 3.2 * s * a + 0.6, 0, TAU);
      ctx.fill();
      for (const k of [-0.5, 0.5]) {
        ctx.strokeStyle = `rgba(255,214,130,${a * 0.8})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(1, 0);
        ctx.lineTo(Math.cos(k) * len * 0.7, Math.sin(k) * len * 0.7);
        ctx.stroke();
      }
      ctx.restore();
      puff(ctx, e.x + Math.cos(e.angle) * 8 * t, e.y + Math.sin(e.angle) * 8 * t, 5 + 9 * t, '210,214,216', 0.34 * (1 - t));
      break;
    }
    case 'hit': {
      const a = 1 - t;
      ctx.fillStyle = `rgba(255,250,236,${a * 0.95})`;
      ctx.beginPath();
      ctx.arc(e.x, e.y, (5 + 9 * easeOut(t)) * s, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,196,96,${a})`;
      ctx.lineWidth = 1.3;
      for (let i = 0; i < 7; i++) {
        const ang = e.angle + Math.PI + (rnd(e.id, i) - 0.5) * 2.6;
        const r0 = 4 + 5 * t;
        const r1 = r0 + (8 + rnd(e.id, i + 9) * 12) * easeOut(t);
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(ang) * r0, e.y + Math.sin(ang) * r0);
        ctx.lineTo(e.x + Math.cos(ang) * r1, e.y + Math.sin(ang) * r1);
        ctx.stroke();
      }
      break;
    }
    case 'splash': {
      const a = 1 - t;
      const r = (6 + 24 * easeOut(t)) * s;
      ctx.strokeStyle = `rgba(240,252,252,${a * 0.75})`;
      ctx.lineWidth = 2.2 * (1 - t) + 0.6;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = `rgba(240,252,252,${a * 0.4})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r * 0.62, 0, TAU);
      ctx.stroke();
      const col = Math.sin(Math.min(1, t * 1.6) * Math.PI);
      puff(ctx, e.x, e.y - 3 * col, (4 + 6 * col) * s, '246,253,253', 0.9 * a);
      ctx.fillStyle = `rgba(246,253,253,${a * 0.9})`;
      for (let i = 0; i < 7; i++) {
        const ang = rnd(e.id, i) * TAU;
        const d = (4 + 15 * easeOut(t)) * s * (0.6 + rnd(e.id, i + 4) * 0.6);
        ctx.beginPath();
        ctx.arc(e.x + Math.cos(ang) * d, e.y + Math.sin(ang) * d, 1.1 * (1 - t) + 0.3, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'sink': {
      // Uneven ripples + a few lazy bubbles — reads as a hull going under, not a VFX pack.
      const a = (1 - t) * (0.55 + 0.45 * Math.sin(Math.min(1, t * 1.4) * Math.PI));
      const rx = (8 + 22 * easeOut(t)) * s;
      const ry = rx * (0.55 + rnd(e.id, 1) * 0.2);
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle * 0.15 + (rnd(e.id, 2) - 0.5) * 0.4);
      ctx.strokeStyle = `rgba(228,244,248,${a * 0.7})`;
      ctx.lineWidth = 1.6 * (1 - t) + 0.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = `rgba(210,232,238,${a * 0.35})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(1.5, 0.8, rx * 0.62, ry * 0.7, 0.2, 0, TAU);
      ctx.stroke();
      ctx.restore();
      for (let i = 0; i < 5; i++) {
        const rise = easeOut(t) * (10 + rnd(e.id, i + 3) * 14);
        const drift = (rnd(e.id, i + 8) - 0.5) * 16 * s;
        const br = (1.2 + rnd(e.id, i + 11) * 2.2) * s * (1 - t * 0.5);
        const bx = e.x + drift + Math.cos(e.angle) * (rnd(e.id, i) - 0.5) * 8;
        const by = e.y - rise * 0.35 + Math.sin(e.angle) * (rnd(e.id, i + 5) - 0.5) * 6;
        ctx.strokeStyle = `rgba(246,253,253,${a * (0.55 + rnd(e.id, i) * 0.35)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0.15, TAU - 0.4);
        ctx.stroke();
        if (rnd(e.id, i + 14) > 0.45) {
          ctx.fillStyle = `rgba(246,253,253,${a * 0.35})`;
          ctx.beginPath();
          ctx.arc(bx - br * 0.25, by - br * 0.2, br * 0.35, 0, TAU);
          ctx.fill();
        }
      }
      puff(ctx, e.x, e.y, (5 + 10 * t) * s, '200,220,226', 0.22 * a);
      break;
    }
    case 'dust': {
      const a = 1 - t;
      puff(ctx, e.x, e.y, (7 + 18 * easeOut(t)) * s, '186,168,126', 0.55 * a);
      for (let i = 0; i < 5; i++) {
        const ang = rnd(e.id, i) * TAU;
        const d = (3 + 14 * easeOut(t)) * s;
        puff(ctx, e.x + Math.cos(ang) * d, e.y + Math.sin(ang) * d, 5 * s * (0.5 + t), '170,152,112', 0.32 * a);
      }
      break;
    }
    case 'explosion': {
      const a = 1 - t;
      const r = 8 + 30 * easeOut(Math.min(1, t * 1.25));
      puff(ctx, e.x, e.y, r * s * 1.5, '255,120,40', 0.85 * a);
      puff(ctx, e.x, e.y, r * s * 1.1, '255,196,90', 0.95 * a);
      puff(ctx, e.x, e.y, r * s * 0.6, '255,248,224', a * a);
      ctx.strokeStyle = `rgba(255,255,255,${a * 0.6})`;
      ctx.lineWidth = 2.4 * a + 0.4;
      ctx.beginPath();
      ctx.arc(e.x, e.y, (10 + 64 * easeOut(t)) * s, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,208,120,${a})`;
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 10; i++) {
        const ang = rnd(e.id, i) * TAU;
        const r0 = (6 + 8 * t) * s;
        const r1 = r0 + (14 + rnd(e.id, i + 3) * 28) * easeOut(t) * s;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(ang) * r0, e.y + Math.sin(ang) * r0);
        ctx.lineTo(e.x + Math.cos(ang) * r1, e.y + Math.sin(ang) * r1);
        ctx.stroke();
      }
      break;
    }
    case 'smoke': {
      const a = Math.min(1, (1 - t) * 1.6);
      for (let i = 0; i < 5; i++) {
        const dx = (rnd(e.id, i) - 0.5) * 26 * s + t * 20 * (rnd(e.id, i + 5) - 0.2);
        const dy = (rnd(e.id, i + 2) - 0.5) * 20 * s - t * 24;
        const r = (9 + 18 * t) * s * (0.7 + rnd(e.id, i + 7) * 0.6);
        const shade = Math.round(36 + 70 * t + rnd(e.id, i) * 16);
        puff(ctx, e.x + dx, e.y + dy, r, `${shade},${shade + 3},${shade + 6}`, 0.46 * a);
      }
      break;
    }
    case 'scorch':
      break;
    case 'ring':
    case 'teleport': {
      const a = (1 - t) * 0.85;
      const r = (18 + t * 54) * s;
      ctx.strokeStyle = `rgba(245,165,36,${a})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = `rgba(230,235,239,${a * 0.45})`;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r * 0.62, 0, TAU);
      ctx.stroke();
      break;
    }
    case 'nuke': {
      const a = Math.min(1, t * 3) * (1 - t);
      puff(ctx, e.x, e.y, 40 * s * (0.4 + t), '255,180,60', a * 0.5);
      ctx.strokeStyle = `rgba(255,210,120,${a})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 20 + t * 70 * s, 0, TAU);
      ctx.stroke();
      break;
    }
    case 'aura':
      break;
  }
}

/** Shells read as short warm tracers; missiles as a small body with a smoke trail. */
// cosmetic tint { cosmeticFor } from './cosmetics';

export function drawProjectile(ctx: CanvasRenderingContext2D, p: Projectile): void {
  const sp = Math.hypot(p.vx, p.vy) || 1;
  const nx = p.vx / sp;
  const ny = p.vy / sp;
  if (p.kind === 'icbm') {
    ctx.fillStyle = 'rgba(255,200,80,0.9)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, TAU);
    ctx.fill();
    const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y - 40);
    g.addColorStop(0, 'rgba(255,180,60,0.7)');
    g.addColorStop(1, 'rgba(255,180,60,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y - 40);
    ctx.stroke();
    return;
  }
  if (p.kind === 'seeker') {
    // Heat seeker: slim olive body, small fins, and a hot orange-white exhaust.
    const px = -ny;
    const py = nx;
    const fl = ctx.createLinearGradient(p.x - nx * 6, p.y - ny * 6, p.x - nx * 30, p.y - ny * 30);
    fl.addColorStop(0, 'rgba(255,236,190,0.95)');
    fl.addColorStop(0.35, 'rgba(255,138,48,0.7)');
    fl.addColorStop(1, 'rgba(120,110,100,0)');
    ctx.strokeStyle = fl;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - nx * 6, p.y - ny * 6);
    ctx.lineTo(p.x - nx * 30, p.y - ny * 30);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(150,146,138,0.35)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(p.x - nx * 26, p.y - ny * 26);
    ctx.lineTo(p.x - nx * 62, p.y - ny * 62);
    ctx.stroke();
    ctx.fillStyle = '#6f7560';
    ctx.beginPath();
    ctx.moveTo(p.x + nx * 6, p.y + ny * 6);
    ctx.lineTo(p.x - nx * 5 + px * 1.8, p.y - ny * 5 + py * 1.8);
    ctx.lineTo(p.x - nx * 5 - px * 1.8, p.y - ny * 5 - py * 1.8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#3d4236';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(p.x - nx * 4 + px * 4.2, p.y - ny * 4 + py * 4.2);
    ctx.lineTo(p.x - nx * 6 - px * 4.2, p.y - ny * 6 - py * 4.2);
    ctx.stroke();
    ctx.fillStyle = '#c8462f';
    ctx.beginPath();
    ctx.arc(p.x + nx * 4.5, p.y + ny * 4.5, 1.2, 0, TAU);
    ctx.fill();
    return;
  }
  if (p.kind === 'missile' || p.kind === 'homing') {
    const g = ctx.createLinearGradient(p.x, p.y, p.x - nx * 34, p.y - ny * 34);
    g.addColorStop(0, 'rgba(240,244,246,0.75)');
    g.addColorStop(1, 'rgba(240,244,246,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - nx * 34, p.y - ny * 34);
    ctx.stroke();
    ctx.strokeStyle = '#f4f6f7';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - nx * 6, p.y - ny * 6);
    ctx.stroke();
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.arc(p.x - nx * 7, p.y - ny * 7, 1.3, 0, TAU);
    ctx.fill();
    return;
  }
  const tracer = cosmeticFor('tracer', p.faction);
  if (tracer && p.kind !== 'bomb') {
    const len = p.kind === 'cannon' ? 14 : 24;
    const g = ctx.createLinearGradient(p.x, p.y, p.x - nx * len, p.y - ny * len);
    g.addColorStop(0, `rgba(${tracer.rgb},0.95)`);
    g.addColorStop(0.4, `rgba(${tracer.rgb},0.6)`);
    g.addColorStop(1, `rgba(${tracer.rgb},0)`);
    ctx.strokeStyle = g;
    ctx.lineWidth = p.kind === 'cannon' ? 2.8 : 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - nx * len, p.y - ny * len);
    ctx.stroke();
    return;
  }
  const len = p.kind === 'cannon' ? 14 : 24;
  const g = ctx.createLinearGradient(p.x, p.y, p.x - nx * len, p.y - ny * len);
  g.addColorStop(0, 'rgba(255,248,214,1)');
  g.addColorStop(0.35, 'rgba(255,206,110,0.8)');
  g.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.strokeStyle = g;
  ctx.lineWidth = p.kind === 'cannon' ? 2.8 : 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x - nx * len, p.y - ny * len);
  ctx.stroke();
}

/** Stateless smoke and fire for badly damaged units. */
export function drawDamage(ctx: CanvasRenderingContext2D, u: UnitState, time: number, radius: number): void {
  const frac = u.hp / u.maxHp;
  if (frac > 0.45) return;
  const severity = 1 - frac / 0.45;
  const n = 3 + Math.round(severity * 3);
  const ox = u.x + Math.cos(u.angle) * radius * 0.2;
  const oy = u.y + Math.sin(u.angle) * radius * 0.2;
  for (let i = 0; i < n; i++) {
    const phase = (time * 0.55 + i / n + u.id * 0.13) % 1;
    const drift = phase * (26 + severity * 18);
    const r = (4 + phase * 14) * (0.8 + severity * 0.5);
    const shade = Math.round(38 + phase * 52);
    puff(ctx, ox + drift * 0.55 + 3, oy - drift, r, `${shade},${shade + 2},${shade + 5}`, (1 - phase) * (0.45 + severity * 0.25));
  }
  if (frac < 0.22) {
    const flick = 0.6 + 0.4 * Math.sin(time * 28 + u.id * 3);
    puff(ctx, ox, oy, 5 + 2 * flick, '255,150,50', 0.85);
    puff(ctx, ox, oy, 2.6, '255,236,170', 0.95 * flick);
  }
}
