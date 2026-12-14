import { P } from './palette';

/** Deterministic hash in [0, 1). */
export function hash2(x: number, y: number, seed = 0): number {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function inkStroke(
  ctx: CanvasRenderingContext2D,
  color: string = P.ink,
  width = 1.5,
  alpha = 1,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = alpha;
}

/** Stable frame-to-frame wobble for hand-inked polylines. */
export function wobblePoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  jitter = 0.7,
  seed = 1,
): void {
  if (pts.length < 2) return;
  const n = pts.length;
  const j = (i: number) => hash2(i, seed, 17) - 0.5;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const mx = (a.x + b.x) / 2 + j(i * 3) * jitter;
    const my = (a.y + b.y) / 2 + j(i * 3 + 1) * jitter;
    if (i === 0) ctx.moveTo(a.x + j(0) * jitter * 0.5, a.y + j(1) * jitter * 0.5);
    ctx.quadraticCurveTo(a.x, a.y, mx, my);
  }
  ctx.closePath();
}

/** Variable-weight ink outline with SE light bias. */
export function variableInkLoop(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  baseWidth = 1.8,
  color: string = P.ink,
  alpha = 0.95,
  seed = 1,
): void {
  const n = pts.length;
  if (n < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    const p0 = pts[i]!;
    const p1 = pts[(i + 1) % n]!;
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len;
    const ny = -dx / len;
    const shadowBias = Math.max(0, nx * 0.65 + ny * 0.65);
    const jitter = (hash2(i, seed, 31) - 0.5) * 0.4;
    ctx.lineWidth = Math.max(0.65, baseWidth * (0.78 + shadowBias * 0.5 + jitter));
    const w0 = (hash2(i, seed, 7) - 0.5) * 0.35;
    const w1 = (hash2(i + 1, seed, 7) - 0.5) * 0.35;
    ctx.beginPath();
    ctx.moveTo(p0.x + w0, p0.y + w0 * 0.6);
    ctx.lineTo(p1.x + w1, p1.y + w1 * 0.6);
    ctx.stroke();
  }
  ctx.restore();
}

export function hatchFill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  spacing = 5,
  alpha = 0.2,
  angle = 0.35,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  inkStroke(ctx, P.ink, 0.85, alpha);
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);
  ctx.beginPath();
  const span = Math.hypot(w, h);
  let i = 0;
  for (let yy = -span; yy <= span; yy += spacing) {
    const wob = (hash2(i++, 3, 9) - 0.5) * 1.2;
    ctx.moveTo(-span, yy + wob);
    ctx.lineTo(span, yy - wob * 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawContourEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  color: string = P.seaLight,
  alpha = 0.35,
): void {
  const pts: Array<{ x: number; y: number }> = [];
  const steps = 24;
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const wob = 1 + (hash2(i, seed, 4) - 0.5) * 0.06;
    pts.push({ x: cx + Math.cos(t) * rx * wob, y: cy + Math.sin(t) * ry * wob });
  }
  ctx.save();
  inkStroke(ctx, color, 1.1, alpha);
  wobblePoly(ctx, pts, 1.2, seed);
  ctx.stroke();
  ctx.restore();
}
