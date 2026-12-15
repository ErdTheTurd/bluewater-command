import { UNIT_STATS } from '../sim/constants';
import type { UnitKind } from '../sim/types';
import { C } from './palette';

/**
 * Procedural top-down unit art. Everything is authored in unit space
 * (+x = bow, origin = centre) and baked at `R` pixels per world unit.
 * Directional lighting is applied live in `shadeUnit`, so the lit edge stays
 * on the north-west side whichever way the hull is pointing.
 */
export interface Sprite {
  canvas: HTMLCanvasElement;
  shadow: HTMLCanvasElement;
  R: number;
  hull: Path2D;
  hl: number;
  hw: number;
  turret?: TurretSprite;
}

export interface TurretSprite {
  canvas: HTMLCanvasElement;
  R: number;
  path: Path2D;
  hl: number;
  hw: number;
}

const cache = new Map<string, Sprite>();
let bakeScale = 3;

export function setSpriteResolution(r: number): void {
  if (r !== bakeScale) {
    bakeScale = r;
    cache.clear();
  }
}

export function clearSpriteCache(): void {
  cache.clear();
}

export function getSprite(kind: UnitKind, accent: string): Sprite {
  const key = `${kind}|${accent}|${bakeScale}`;
  let s = cache.get(key);
  if (!s) {
    s = bake(kind, accent);
    cache.set(key, s);
  }
  return s;
}

type G = CanvasRenderingContext2D;

function makeCanvas(wu: number, hu: number, R: number): { c: HTMLCanvasElement; g: G } {
  const c = document.createElement('canvas');
  c.width = Math.ceil(wu * R);
  c.height = Math.ceil(hu * R);
  const g = c.getContext('2d')!;
  g.setTransform(R, 0, 0, R, c.width / 2, c.height / 2);
  g.lineJoin = 'round';
  return { c, g };
}

function hullPath(L: number, B: number, bowFrac: number, sternRatio = 0.88): Path2D {
  const p = new Path2D();
  const hl = L / 2;
  const hw = B / 2;
  const sw = hw * sternRatio;
  const bs = hl - L * bowFrac;
  const k = hl - bs;
  p.moveTo(-hl, -sw + 1.4);
  p.quadraticCurveTo(-hl, -sw, -hl + 1.4, -sw);
  p.bezierCurveTo(-hl * 0.45, -hw, bs * 0.5, -hw, bs, -hw);
  p.bezierCurveTo(bs + k * 0.55, -hw, hl - k * 0.2, -hw * 0.32, hl, 0);
  p.bezierCurveTo(hl - k * 0.2, hw * 0.32, bs + k * 0.55, hw, bs, hw);
  p.bezierCurveTo(bs * 0.5, hw, -hl * 0.45, hw, -hl + 1.4, sw);
  p.quadraticCurveTo(-hl, sw, -hl, sw - 1.4);
  p.closePath();
  return p;
}

function rr(g: G, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

/** Raised structure: dark footprint, then a lit top face. */
function block(g: G, x: number, y: number, w: number, h: number, top: string = C.superTop, side: string = C.superstructure): void {
  g.fillStyle = 'rgba(14,20,24,0.45)';
  rr(g, x + 0.5, y + 0.8, w, h, 0.7);
  g.fill();
  g.fillStyle = side;
  rr(g, x, y, w, h, 0.7);
  g.fill();
  g.strokeStyle = 'rgba(40,50,56,0.7)';
  g.lineWidth = 0.3;
  g.stroke();
  g.fillStyle = top;
  rr(g, x + 0.5, y + 0.5, w - 1.0, h - 1.0, 0.5);
  g.fill();
}

function gunTurret(g: G, x: number, y: number, r: number, barrel: number, ang = 0, twin = false): void {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.fillStyle = 'rgba(14,20,24,0.5)';
  g.beginPath();
  g.arc(0.4, 0.7, r * 1.05, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#20272b';
  const offs = twin ? [-r * 0.38, r * 0.38] : [0];
  for (const o of offs) g.fillRect(r * 0.2, o - 0.55, barrel, 1.1);
  g.fillStyle = '#10161a';
  for (const o of offs) g.fillRect(r * 0.2 + barrel - 1.2, o - 0.75, 1.2, 1.5);
  g.fillStyle = '#5f6a72';
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#8a959c';
  g.beginPath();
  g.ellipse(-r * 0.12, -r * 0.12, r * 0.78, r * 0.68, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(20,28,32,0.8)';
  g.lineWidth = 0.35;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

function vlsBlock(g: G, x: number, y: number, cols: number, rows: number): void {
  const w = cols * 1.7 + 0.7;
  const h = rows * 1.7 + 0.7;
  g.fillStyle = 'rgba(14,20,24,0.5)';
  g.fillRect(x + 0.4, y + 0.6, w, h);
  g.fillStyle = '#4c565d';
  g.fillRect(x, y, w, h);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      g.fillStyle = '#1e262b';
      g.fillRect(x + 0.7 + c * 1.7, y + 0.7 + r * 1.7, 1.2, 1.2);
      g.fillStyle = 'rgba(190,200,206,0.35)';
      g.fillRect(x + 0.7 + c * 1.7, y + 0.7 + r * 1.7, 1.2, 0.3);
    }
  }
}

function mast(g: G, x: number, y: number, h = 3.6): void {
  const r = Math.max(0.8, h * 0.2);
  g.fillStyle = 'rgba(14,20,24,0.4)';
  g.beginPath();
  g.arc(x + 0.6, y + 0.9, r, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e9eef0';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#6c777e';
  g.lineWidth = 0.3;
  g.stroke();
  g.fillStyle = '#9aa5ab';
  g.beginPath();
  g.arc(x - r * 0.25, y - r * 0.25, r * 0.4, 0, Math.PI * 2);
  g.fill();
}

function bridgeWindows(g: G, x: number, y: number, w: number, h: number): void {
  g.fillStyle = '#243d4b';
  g.fillRect(x + w - 1.5, y + 0.9, 0.9, h - 1.8);
  g.fillStyle = 'rgba(140,190,210,0.5)';
  g.fillRect(x + w - 1.5, y + 0.9, 0.9, 0.35);
  g.fillStyle = 'rgba(70,80,86,0.35)';
  g.fillRect(x + 0.9, y + h / 2 - 0.2, w - 3.4, 0.4);
}

function ring(g: G, x: number, y: number, r: number, color: string, w = 0.9): void {
  g.strokeStyle = color;
  g.lineWidth = w;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
}

function hullBody(g: G, hull: Path2D, deck: Path2D, B: number): void {
  const gr = g.createLinearGradient(0, -B / 2, 0, B / 2);
  gr.addColorStop(0, C.hullDark);
  gr.addColorStop(0.5, C.hullLight);
  gr.addColorStop(1, C.hullDark);
  g.fillStyle = gr;
  g.fill(hull);
  g.lineWidth = 0.7;
  g.strokeStyle = '#2d363c';
  g.stroke(hull);
  const gd = g.createLinearGradient(0, -B * 0.36, 0, B * 0.36);
  gd.addColorStop(0, C.deckDark);
  gd.addColorStop(0.5, C.deck);
  gd.addColorStop(1, C.deckDark);
  g.fillStyle = gd;
  g.fill(deck);
  g.lineWidth = 0.3;
  g.strokeStyle = 'rgba(30,38,44,0.75)';
  g.stroke(deck);
}

function rim(g: G, path: Path2D, accent: string, width = 1.5): void {
  g.save();
  g.clip(path);
  g.strokeStyle = accent;
  g.globalAlpha = 0.9;
  g.lineWidth = width * 2;
  g.stroke(path);
  g.restore();
  g.strokeStyle = 'rgba(20,28,34,0.55)';
  g.lineWidth = 0.35;
  g.stroke(path);
}

function accentBand(g: G, x: number, w: number, half: number, accent: string): void {
  g.fillStyle = accent;
  g.fillRect(x, -half, w, half * 2);
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.fillRect(x, -half, w, 0.45);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(x, half - 0.45, w, 0.45);
}

function silhouetteShadow(path: Path2D, wu: number, hu: number, R: number, blur: number, alpha: number): HTMLCanvasElement {
  const { c, g } = makeCanvas(wu, hu, R);
  g.setTransform(R, 0, 0, R, c.width / 2 - c.width, c.height / 2);
  g.shadowColor = `rgba(4,18,28,${alpha})`;
  g.shadowBlur = blur * R;
  g.shadowOffsetX = c.width;
  g.shadowOffsetY = 0;
  g.fillStyle = '#000';
  g.fill(path);
  g.fill(path);
  return c;
}

interface Built {
  body: HTMLCanvasElement;
  hull: Path2D;
  hw: number;
  hl: number;
  shadow: Path2D;
  turret?: TurretSprite;
  wu: number;
  hu: number;
}

function bake(kind: UnitKind, accent: string): Sprite {
  const R = bakeScale;
  let b: Built;
  switch (kind) {
    case 'destroyer':
      b = destroyer(R, accent);
      break;
    case 'frigate':
      b = frigate(R, accent);
      break;
    case 'cruiser':
      b = cruiser(R, accent);
      break;
    case 'carrier':
      b = carrier(R, accent);
      break;
    case 'amphib':
      b = amphib(R, accent);
      break;
    case 'fighter':
      b = fighter(R, accent);
      break;
    case 'soldier':
      b = soldier(R, accent);
      break;
    default:
      b = tank(R, accent);
  }
  const air = kind === 'fighter';
  const shadow = silhouetteShadow(b.shadow, b.wu + 8, b.hu + 8, R, air ? 3.2 : 2.2, air ? 0.5 : 0.55);
  return { canvas: b.body, shadow, R, hull: b.hull, hl: b.hl, hw: b.hw, turret: b.turret };
}

/* ------------------------------------------------------------- warships -- */

function destroyer(R: number, accent: string): Built {
  const L = UNIT_STATS.destroyer.length;
  const B = 11.5;
  const { c, g } = makeCanvas(L + 6, B + 6, R);
  const hull = hullPath(L, B, 0.34);
  const deck = hullPath(L - 3, B * 0.7, 0.36);
  hullBody(g, hull, deck, B);
  rim(g, hull, accent, 0.9);
  accentBand(g, 5, 17, 2.4, accent);
  gunTurret(g, 24.5, 0, 2.9, 8.5);
  vlsBlock(g, 14, -3.4, 3, 4);
  block(g, -4, -3.8, 12, 7.6);
  block(g, 1.6, -2.7, 5, 5.4, '#cfd6da', '#b3bcc1');
  bridgeWindows(g, 1.6, -2.7, 5, 5.4);
  mast(g, 3.8, 0, 4.4);
  block(g, -11, -3, 5.5, 2.6, '#7b868d', '#566068');
  block(g, -11, 0.4, 5.5, 2.6, '#7b868d', '#566068');
  vlsBlock(g, -21, -3.4, 3, 4);
  g.fillStyle = '#7e898f';
  g.beginPath();
  g.arc(-27, 0, 3.9, 0, Math.PI * 2);
  g.fill();
  ring(g, -27, 0, 3.2, accent, 0.9);
  g.fillStyle = 'rgba(240,244,246,0.85)';
  g.fillRect(-28.6, -0.25, 3.2, 0.5);
  gunTurret(g, -16.5, 0, 1.5, 3, Math.PI);
  return { body: c, hull, hw: B / 2, hl: L / 2, shadow: hull, wu: L + 6, hu: B + 6 };
}

function frigate(R: number, accent: string): Built {
  const L = UNIT_STATS.frigate.length;
  const B = 8.6;
  const { c, g } = makeCanvas(L + 6, B + 6, R);
  const hull = hullPath(L, B, 0.34);
  const deck = hullPath(L - 2.6, B * 0.7, 0.36);
  hullBody(g, hull, deck, B);
  rim(g, hull, accent, 0.8);
  accentBand(g, 4, 13, 1.9, accent);
  gunTurret(g, 18.4, 0, 2.3, 6.4);
  block(g, -4, -3, 10, 6);
  block(g, 0.2, -2, 4.2, 4, '#cfd6da', '#b3bcc1');
  bridgeWindows(g, 0.2, -2, 4.2, 4);
  mast(g, 2.2, 0, 3.6);
  block(g, -9, -1.5, 4, 3, '#7b868d', '#566068');
  vlsBlock(g, 8.8, -1.9, 2, 2);
  g.fillStyle = '#7e898f';
  g.beginPath();
  g.arc(-17, 0, 3, 0, Math.PI * 2);
  g.fill();
  ring(g, -17, 0, 2.4, accent, 0.8);
  return { body: c, hull, hw: B / 2, hl: L / 2, shadow: hull, wu: L + 6, hu: B + 6 };
}

function cruiser(R: number, accent: string): Built {
  const L = UNIT_STATS.cruiser.length;
  const B = 14;
  const { c, g } = makeCanvas(L + 6, B + 6, R);
  const hull = hullPath(L, B, 0.32);
  const deck = hullPath(L - 3.4, B * 0.72, 0.34);
  hullBody(g, hull, deck, B);
  rim(g, hull, accent, 1);
  accentBand(g, 4, 24, 3.1, accent);
  gunTurret(g, 33, 0, 3.2, 9, 0, true);
  gunTurret(g, 24.4, 0, 3.4, 9.5, 0, true);
  vlsBlock(g, 12.2, -5.2, 4, 6);
  block(g, -6, -4.6, 15, 9.2);
  block(g, 0, -3.3, 7, 6.6, '#cfd6da', '#b3bcc1');
  bridgeWindows(g, 0, -3.3, 7, 6.6);
  mast(g, 3.4, 0, 5.4);
  block(g, -14, -3.6, 6, 3, '#7b868d', '#566068');
  block(g, -14, 0.6, 6, 3, '#7b868d', '#566068');
  vlsBlock(g, -25, -5.2, 4, 6);
  gunTurret(g, -19.2, 0, 2.2, 5, Math.PI);
  g.fillStyle = '#7e898f';
  g.beginPath();
  g.arc(-35, 0, 4.4, 0, Math.PI * 2);
  g.fill();
  ring(g, -35, 0, 3.7, accent, 1);
  g.fillStyle = 'rgba(240,244,246,0.85)';
  g.fillRect(-36.8, -0.3, 3.6, 0.6);
  return { body: c, hull, hw: B / 2, hl: L / 2, shadow: hull, wu: L + 6, hu: B + 6 };
}

function jetMark(g: G, x: number, y: number, ang: number, s: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.scale(s, s);
  g.fillStyle = 'rgba(14,20,24,0.4)';
  g.beginPath();
  g.moveTo(14, 1.6);
  g.lineTo(-4, 12);
  g.lineTo(-14, 3);
  g.closePath();
  g.fill();
  g.fillStyle = '#aab2b7';
  g.beginPath();
  g.moveTo(15, 0);
  g.lineTo(4, -1.9);
  g.lineTo(-4, -11);
  g.lineTo(-8, -11);
  g.lineTo(-9, -1.9);
  g.lineTo(-15, -1.4);
  g.lineTo(-15, 1.4);
  g.lineTo(-9, 1.9);
  g.lineTo(-8, 11);
  g.lineTo(-4, 11);
  g.lineTo(4, 1.9);
  g.closePath();
  g.fill();
  g.restore();
}

function carrier(R: number, accent: string): Built {
  const L = UNIT_STATS.carrier.length;
  const { c, g } = makeCanvas(L + 12, 46, R);
  const deck = new Path2D();
  deck.moveTo(-65, -12);
  deck.lineTo(-42, -12.6);
  deck.lineTo(-10, -17.6);
  deck.lineTo(18, -17.6);
  deck.lineTo(30, -13.4);
  deck.bezierCurveTo(48, -13.4, 60, -9, 65, 0);
  deck.bezierCurveTo(60, 9, 48, 13.4, 30, 13.4);
  deck.lineTo(-34, 13.4);
  deck.lineTo(-65, 12.4);
  deck.closePath();
  const hull = hullPath(L - 2, 25, 0.26, 0.92);
  g.fillStyle = '#3f484e';
  g.fill(hull);
  g.lineWidth = 0.7;
  g.strokeStyle = '#2a3237';
  g.stroke(hull);
  const gd = g.createLinearGradient(0, -17, 0, 14);
  gd.addColorStop(0, '#6d767c');
  gd.addColorStop(0.5, '#838c92');
  gd.addColorStop(1, '#6a7379');
  g.fillStyle = gd;
  g.fill(deck);
  rim(g, deck, accent, 1.2);
  g.save();
  g.clip(deck);
  g.fillStyle = 'rgba(0,0,0,0.07)';
  for (let x = -64; x < 64; x += 6) g.fillRect(x, -18, 3, 33);
  g.strokeStyle = 'rgba(240,244,246,0.85)';
  g.lineWidth = 0.55;
  g.beginPath();
  g.moveTo(-66, -4.6);
  g.lineTo(16, -15.4);
  g.moveTo(-66, -9.2);
  g.lineTo(8, -17.5);
  g.moveTo(-66, 0.4);
  g.lineTo(26, -11.4);
  g.stroke();
  g.setLineDash([3.5, 2.8]);
  g.lineWidth = 0.5;
  g.strokeStyle = 'rgba(240,244,246,0.9)';
  g.beginPath();
  g.moveTo(-66, -2.2);
  g.lineTo(20, -13.5);
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = 'rgba(30,36,40,0.75)';
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(22, -4);
  g.lineTo(60, -2.4);
  g.moveTo(22, 4);
  g.lineTo(60, 2.4);
  g.stroke();
  g.strokeStyle = 'rgba(240,244,246,0.7)';
  g.lineWidth = 0.4;
  g.beginPath();
  g.moveTo(22, -5);
  g.lineTo(60, -3.3);
  g.moveTo(22, 5);
  g.lineTo(60, 3.3);
  g.stroke();
  g.fillStyle = accent;
  g.fillRect(31, -14, 3.2, 28);
  g.restore();
  for (const [x, y, w, h] of [
    [-40, 8.2, 11, 5.2],
    [12, 8.2, 12, 5.2],
    [-4, -17.6, 11, 4.6],
  ] as const) {
    g.fillStyle = '#4a5358';
    g.fillRect(x, y, w, h);
    g.strokeStyle = '#d3b24a';
    g.lineWidth = 0.35;
    g.strokeRect(x + 0.2, y + 0.2, w - 0.4, h - 0.4);
  }
  for (const [x, y, a] of [
    [-54, 5.6, -0.15],
    [-47, 8, 0.1],
    [-30, 4.6, 0.05],
    [-22, 9.4, -0.2],
    [-12, -13.4, 0.9],
    [36, 6.6, 0],
  ] as const) {
    jetMark(g, x, y, a, 0.5);
  }
  block(g, -16, 5.6, 24, 7.2);
  block(g, -10, 6.6, 9, 5.4, '#cfd6da', '#b3bcc1');
  bridgeWindows(g, -10, 6.6, 9, 5.4);
  g.fillStyle = '#f1f4f5';
  g.beginPath();
  g.arc(3.4, 9.2, 1.8, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#8a9298';
  g.lineWidth = 0.35;
  g.stroke();
  mast(g, -5.6, 9.2, 5);
  gunTurret(g, 52, 11.4, 1.5, 2.4);
  gunTurret(g, -60, 9, 1.5, 2.4, Math.PI);
  gunTurret(g, 2, -19.2, 1.4, 2.4, -Math.PI / 2);
  return { body: c, hull: deck, hw: 15, hl: L / 2 + 1, shadow: deck, wu: L + 12, hu: 46 };
}

function amphib(R: number, accent: string): Built {
  const L = UNIT_STATS.amphib.length;
  const B = 22;
  const { c, g } = makeCanvas(L + 6, B + 6, R);
  const hull = hullPath(L, B, 0.24, 0.94);
  const deck = hullPath(L - 2.6, B - 2.6, 0.25, 0.94);
  g.fillStyle = '#3f484e';
  g.fill(hull);
  g.lineWidth = 0.7;
  g.strokeStyle = '#2a3237';
  g.stroke(hull);
  const gd = g.createLinearGradient(0, -B / 2, 0, B / 2);
  gd.addColorStop(0, '#6a7379');
  gd.addColorStop(0.5, '#7f898f');
  gd.addColorStop(1, '#656e74');
  g.fillStyle = gd;
  g.fill(deck);
  rim(g, deck, accent, 1.2);
  g.fillStyle = '#262e33';
  g.fillRect(-47.2, -6.2, 3.6, 12.4);
  g.fillStyle = '#383f45';
  g.fillRect(-44, -5.4, 2, 10.8);
  for (const x of [-30, -14, 2, 18]) {
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.beginPath();
    g.arc(x, -2.2, 4.4, 0, Math.PI * 2);
    g.fill();
    ring(g, x, -2.2, 3.7, accent, 1.1);
    g.fillStyle = 'rgba(240,244,246,0.8)';
    g.fillRect(x - 1.6, -2.5, 3.2, 0.6);
  }
  g.strokeStyle = 'rgba(240,244,246,0.55)';
  g.lineWidth = 0.4;
  g.setLineDash([3, 2.5]);
  g.beginPath();
  g.moveTo(-40, -2.2);
  g.lineTo(32, -2.2);
  g.stroke();
  g.setLineDash([]);
  block(g, -10, 5, 18, 5.4);
  block(g, -5, 5.7, 8, 4, '#cfd6da', '#b3bcc1');
  bridgeWindows(g, -5, 5.7, 8, 4);
  mast(g, -1.4, 7.7, 4.6);
  g.fillStyle = '#f1f4f5';
  g.beginPath();
  g.arc(6, 7.7, 1.3, 0, Math.PI * 2);
  g.fill();
  vlsBlock(g, 30, 3, 2, 2);
  gunTurret(g, 36, -4.6, 1.8, 3.4);
  gunTurret(g, -38, 7, 1.5, 2.6, Math.PI);
  return { body: c, hull: deck, hw: B / 2, hl: L / 2, shadow: hull, wu: L + 6, hu: B + 6 };
}

/* ------------------------------------------------------------------ jet -- */

function fighter(R: number, accent: string): Built {
  const L = UNIT_STATS.fighter.length;
  const { c, g } = makeCanvas(L + 6, 26, R);
  const sil = new Path2D();
  sil.moveTo(16, 0);
  sil.lineTo(9, -1.7);
  sil.lineTo(5, -2);
  sil.lineTo(-3, -11.4);
  sil.lineTo(-8, -11.4);
  sil.lineTo(-9.5, -2);
  sil.lineTo(-12.5, -1.8);
  sil.lineTo(-14.4, -5.4);
  sil.lineTo(-16.2, -5.4);
  sil.lineTo(-15.4, -1.2);
  sil.lineTo(-15.4, 1.2);
  sil.lineTo(-16.2, 5.4);
  sil.lineTo(-14.4, 5.4);
  sil.lineTo(-12.5, 1.8);
  sil.lineTo(-9.5, 2);
  sil.lineTo(-8, 11.4);
  sil.lineTo(-3, 11.4);
  sil.lineTo(5, 2);
  sil.lineTo(9, 1.7);
  sil.closePath();
  const wing = g.createLinearGradient(0, -11, 0, 11);
  wing.addColorStop(0, '#7c868d');
  wing.addColorStop(0.5, '#9ea8ae');
  wing.addColorStop(1, '#7c868d');
  g.fillStyle = wing;
  g.fill(sil);
  g.lineWidth = 0.35;
  g.strokeStyle = '#3a444a';
  g.stroke(sil);
  g.strokeStyle = 'rgba(40,50,56,0.55)';
  g.lineWidth = 0.25;
  g.beginPath();
  g.moveTo(-1, -2.2);
  g.lineTo(-6.5, -10.4);
  g.moveTo(-1, 2.2);
  g.lineTo(-6.5, 10.4);
  g.moveTo(-9, -3.4);
  g.lineTo(-12, -1.9);
  g.stroke();
  const fus = new Path2D();
  fus.moveTo(16, 0);
  fus.bezierCurveTo(11, -1.6, 7, -2.4, 3, -2.5);
  fus.lineTo(-13, -2);
  fus.lineTo(-15.4, -1.3);
  fus.lineTo(-15.4, 1.3);
  fus.lineTo(-13, 2);
  fus.lineTo(3, 2.5);
  fus.bezierCurveTo(7, 2.4, 11, 1.6, 16, 0);
  fus.closePath();
  const fg = g.createLinearGradient(0, -2.5, 0, 2.5);
  fg.addColorStop(0, '#9aa4aa');
  fg.addColorStop(0.5, '#c0c8cc');
  fg.addColorStop(1, '#939da3');
  g.fillStyle = fg;
  g.fill(fus);
  g.strokeStyle = '#4a555c';
  g.lineWidth = 0.3;
  g.stroke(fus);
  g.fillStyle = '#262e33';
  g.fillRect(-1.8, -3.5, 4, 1.1);
  g.fillRect(-1.8, 2.4, 4, 1.1);
  g.fillStyle = accent;
  g.fillRect(-15.9, -5.4, 1.5, 1.7);
  g.fillRect(-15.9, 3.7, 1.5, 1.7);
  for (const s of [-1, 1]) {
    g.fillStyle = '#e7ecee';
    g.beginPath();
    g.arc(-4.6, s * 7.4, 2.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = accent;
    g.beginPath();
    g.arc(-4.6, s * 7.4, 1.65, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e7ecee';
    g.beginPath();
    g.arc(-4.6, s * 7.4, 0.65, 0, Math.PI * 2);
    g.fill();
  }
  const cg = g.createLinearGradient(-1, -1.6, 7, 1.6);
  cg.addColorStop(0, '#16303f');
  cg.addColorStop(0.5, '#3d6a82');
  cg.addColorStop(1, '#0f2431');
  g.fillStyle = cg;
  g.beginPath();
  g.ellipse(4.2, 0, 4, 1.45, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(210,235,245,0.6)';
  g.beginPath();
  g.ellipse(3.4, -0.5, 1.7, 0.45, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#1e262b';
  g.beginPath();
  g.ellipse(-15.2, 0, 0.9, 1.2, 0, 0, Math.PI * 2);
  g.fill();
  return { body: c, hull: sil, hw: 11.4, hl: 16, shadow: sil, wu: L + 6, hu: 26 };
}

/* ----------------------------------------------------------------- tank -- */

function tank(R: number, accent: string): Built {
  const { c, g } = makeCanvas(34, 22, R);
  const hullP = new Path2D();
  hullP.moveTo(-13, -4.8);
  hullP.lineTo(10, -4.8);
  hullP.lineTo(13.4, -2.8);
  hullP.lineTo(13.4, 2.8);
  hullP.lineTo(10, 4.8);
  hullP.lineTo(-13, 4.8);
  hullP.closePath();
  const full = new Path2D();
  full.rect(-13.6, -9.4, 27.4, 18.8);
  for (const s of [-1, 1]) {
    const ty = s < 0 ? -9.2 : 5;
    g.fillStyle = 'rgba(8,14,10,0.4)';
    rr(g, -13.2 + 0.6, ty + 0.9, 27, 4.4, 1.4);
    g.fill();
    g.fillStyle = '#262c30';
    rr(g, -13.6, ty, 27.2, 4.4, 1.5);
    g.fill();
    g.strokeStyle = '#4a545a';
    g.lineWidth = 0.35;
    for (let x = -12.6; x < 13; x += 1.5) {
      g.beginPath();
      g.moveTo(x, ty + 0.4);
      g.lineTo(x, ty + 4);
      g.stroke();
    }
    g.fillStyle = '#3d474d';
    for (let x = -10.5; x <= 10.5; x += 3.5) {
      g.beginPath();
      g.arc(x, ty + 2.2, 1.35, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.fillRect(-12.5, ty + (s < 0 ? 0.2 : 3.6), 25, 0.5);
  }
  const hg = g.createLinearGradient(0, -4.8, 0, 4.8);
  hg.addColorStop(0, '#59634f');
  hg.addColorStop(0.5, '#7c8770');
  hg.addColorStop(1, '#566049');
  g.fillStyle = hg;
  g.fill(hullP);
  g.lineWidth = 0.4;
  g.strokeStyle = '#2d352a';
  g.stroke(hullP);
  g.strokeStyle = 'rgba(30,38,28,0.7)';
  g.lineWidth = 0.4;
  for (let x = -12; x < -5; x += 1.3) {
    g.beginPath();
    g.moveTo(x, -3.4);
    g.lineTo(x, 3.4);
    g.stroke();
  }
  g.fillStyle = 'rgba(30,38,28,0.35)';
  g.fillRect(-12.4, -3.8, 7.6, 0.7);
  g.fillRect(-12.4, 3.1, 7.6, 0.7);
  g.fillStyle = accent;
  g.fillRect(-6.4, -2.4, 3.2, 4.8);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.moveTo(10, -4.4);
  g.lineTo(12.9, -2.6);
  g.lineTo(12.9, 2.6);
  g.lineTo(10, 4.4);
  g.closePath();
  g.fill();

  const tw = 12;
  const { c: tc, g: tg } = makeCanvas(tw + 14, tw, R);
  tg.setTransform(R, 0, 0, R, 8 * R, (tw * R) / 2);
  const tp = new Path2D();
  tp.moveTo(-5.4, -3.2);
  tp.lineTo(2.2, -4.1);
  tp.lineTo(5.6, -2.6);
  tp.lineTo(5.6, 2.6);
  tp.lineTo(2.2, 4.1);
  tp.lineTo(-5.4, 3.2);
  tp.closePath();
  tg.fillStyle = 'rgba(8,14,10,0.4)';
  tg.save();
  tg.translate(0.7, 1);
  tg.fill(tp);
  tg.restore();
  tg.fillStyle = '#20262a';
  tg.fillRect(5, -0.8, 12, 1.6);
  tg.fillStyle = '#12171a';
  tg.fillRect(15.4, -1.1, 2.4, 2.2);
  tg.fillStyle = '#3b4439';
  tg.fillRect(9.2, -1.1, 2.4, 2.2);
  const tgd = tg.createLinearGradient(0, -4.1, 0, 4.1);
  tgd.addColorStop(0, '#6a7560');
  tgd.addColorStop(0.5, '#8b977c');
  tgd.addColorStop(1, '#636d58');
  tg.fillStyle = tgd;
  tg.fill(tp);
  tg.strokeStyle = '#2d352a';
  tg.lineWidth = 0.4;
  tg.stroke(tp);
  tg.fillStyle = accent;
  tg.fillRect(-4.2, -1.3, 6.4, 2.6);
  tg.fillStyle = '#3a4337';
  tg.beginPath();
  tg.arc(-2.4, 2, 1.1, 0, Math.PI * 2);
  tg.fill();
  tg.fillStyle = '#9ba88b';
  tg.beginPath();
  tg.arc(-2.6, 1.8, 0.8, 0, Math.PI * 2);
  tg.fill();
  tg.fillStyle = '#3a4337';
  tg.beginPath();
  tg.arc(-1.4, -2, 0.9, 0, Math.PI * 2);
  tg.fill();

  return {
    body: c,
    hull: full,
    hw: 9.4,
    hl: 13.6,
    shadow: full,
    wu: 34,
    hu: 22,
    turret: { canvas: tc, R, path: tp, hl: 6, hw: 4.2 },
  };
}

/** Compact top-down infantry — helmet, torso, and a short rifle in the same olive language as tanks. */
function soldier(R: number, accent: string): Built {
  const { c, g } = makeCanvas(16, 12, R);
  const hullP = new Path2D();
  // Shoulders / torso oval with a slight forward lean.
  hullP.moveTo(-3.2, -3.4);
  hullP.quadraticCurveTo(-4.2, -1.2, -3.6, 2.8);
  hullP.quadraticCurveTo(-1.2, 4.2, 2.4, 3.6);
  hullP.quadraticCurveTo(4.6, 1.6, 4.2, -1.4);
  hullP.quadraticCurveTo(3.2, -3.8, 0.4, -4.2);
  hullP.quadraticCurveTo(-1.8, -4.4, -3.2, -3.4);
  hullP.closePath();

  g.fillStyle = 'rgba(8,14,10,0.4)';
  g.beginPath();
  g.ellipse(0.6, 1.2, 4.2, 3.6, 0.15, 0, Math.PI * 2);
  g.fill();

  const body = g.createLinearGradient(0, -4, 0, 4);
  body.addColorStop(0, '#5a6450');
  body.addColorStop(0.45, '#7a866c');
  body.addColorStop(1, '#4e5846');
  g.fillStyle = body;
  g.fill(hullP);
  g.strokeStyle = '#2a3228';
  g.lineWidth = 0.35;
  g.stroke(hullP);

  // Helmet plate
  g.fillStyle = '#3a4338';
  g.beginPath();
  g.ellipse(0.2, -2.6, 2.6, 1.7, -0.1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#6d7960';
  g.beginPath();
  g.ellipse(0.05, -2.85, 2.1, 1.2, -0.1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = accent;
  g.fillRect(-1.1, -2.4, 2.4, 1.1);

  // Pack / webbing
  g.fillStyle = '#2f382c';
  rr(g, -2.6, -0.6, 2.2, 2.8, 0.5);
  g.fill();
  g.fillStyle = accent;
  g.fillRect(-2.2, 0.2, 1.4, 1.5);

  // Short rifle along the bow axis
  g.strokeStyle = '#1a2018';
  g.lineWidth = 0.7;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(2.2, -0.4);
  g.lineTo(7.4, -0.15);
  g.stroke();
  g.strokeStyle = '#4a5446';
  g.lineWidth = 0.35;
  g.beginPath();
  g.moveTo(2.4, -0.55);
  g.lineTo(6.6, -0.3);
  g.stroke();
  g.fillStyle = '#2a3228';
  rr(g, 3.2, -1.15, 1.6, 1.5, 0.3);
  g.fill();

  // Boots suggestion
  g.fillStyle = '#262c28';
  g.beginPath();
  g.ellipse(-1.6, 3.5, 1.1, 0.7, 0.2, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.ellipse(1.4, 3.4, 1.1, 0.7, -0.15, 0, Math.PI * 2);
  g.fill();

  return {
    body: c,
    hull: hullP,
    hw: 4.4,
    hl: 7.6,
    shadow: hullP,
    wu: 16,
    hu: 12,
  };
}

/* -------------------------------------------------------------- lighting -- */

/**
 * Apply the single NW sun to a rotated sprite: a lit edge on the sun side,
 * soft shade on the far side. Must be called with the unit's transform active.
 */
export function shadeUnit(
  g: G,
  path: Path2D,
  worldAngle: number,
  hl: number,
  hw: number,
  strength = 1,
): void {
  const c = Math.cos(-worldAngle);
  const s = Math.sin(-worldAngle);
  const lx = C.sun[0] * c - C.sun[1] * s;
  const ly = C.sun[0] * s + C.sun[1] * c;
  const reach = Math.abs(lx) * hl + Math.abs(ly) * hw + 0.001;
  const gr = g.createLinearGradient(lx * reach, ly * reach, -lx * reach, -ly * reach);
  gr.addColorStop(0, `rgba(255,250,238,${0.3 * strength})`);
  gr.addColorStop(0.42, 'rgba(255,250,238,0)');
  gr.addColorStop(0.62, 'rgba(6,14,22,0)');
  gr.addColorStop(1, `rgba(6,14,22,${0.36 * strength})`);
  g.save();
  g.clip(path);
  g.fillStyle = gr;
  g.fillRect(-hl - 3, -hw - 3, hl * 2 + 6, hw * 2 + 6);
  g.restore();
}
