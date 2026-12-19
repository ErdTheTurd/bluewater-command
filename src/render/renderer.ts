import { ownerFill } from './treatyPattern';
import { MAP_H, MAP_W, NEUTRAL_COLOR, TANK_SINK_TIME, UNIT_STATS } from '../sim/constants';
import { clamp } from '../sim/math';
import { unitDisplayName, unitIsHuman } from '../sim/labels';
import { isNeutralDefender } from '../sim/powers/spare';
import { GOD_AURA_RADIUS } from '../sim/powers/stats';
import type { UnitState, WorldState } from '../sim/types';
import type { Camera } from './camera';
import { worldToScreen } from './camera';
import { drawDamage, drawEffect, drawGroundEffect, drawProjectile } from './effects';
import { drawFacility, drawOwnerFlag } from './facilities';
import { drawLand, drawOcean, drawSurf, islandDrawOffsets, type View } from './ocean';
import { wrapBearing, wrapDist, wrapDrawOffsets } from '../sim/wrap';
import { C } from './palette';
import type { QualityState } from './quality';
import {
  drawCaptureDials,
  drawLabels,
  drawTheaterOverlay,
  drawUnitIcon,
  type Rect,
} from './strategic';
import { drawContestedFlash, ensureTheaterChart } from './theaterChart';
import { getTerrain } from './terrain';
import { drawContrails, drawTankTrails, drawWakes, updateTrails } from './trails';
import { drawUnitCosmetics } from './cosmeticArt';
import {
  drawIslandUpgrades,
  drawPirateRaider,
  drawRichIslandBeacon,
  drawStormFront,
  drawSupplyDrop,
} from './eventsArt';
import { getSprite, setSpriteResolution, shadeUnit, type Sprite } from './unitArt';

export interface RenderContext {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cam: Camera;
  quality: QualityState;
  w: number;
  h: number;
  dpr: number;
  /** Screen rectangles occupied by HUD panels; labels avoid them. */
  avoid: Rect[];
}

export interface RenderOpts {
  /** World-space aim point to draw a reticle at. */
  aim?: { x: number; y: number } | null;
  /** Whether to draw the player's selection chrome. */
  chrome?: boolean;
  /** Draw capture dials and territory labels. */
  overlays?: boolean;
}

export function resizeRenderer(rc: RenderContext): void {
  const dpr = Math.min(rc.quality.dprCap, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const h = window.innerHeight;
  rc.w = w;
  rc.h = h;
  rc.dpr = dpr;
  rc.canvas.width = Math.floor(w * dpr);
  rc.canvas.height = Math.floor(h * dpr);
  rc.canvas.style.width = `${w}px`;
  rc.canvas.style.height = `${h}px`;
  rc.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const SHADOW_OFF = { sea: [3.2, 4.8], land: [2, 3], air: [22, 32] } as const;

function iconMode(zoom: number): boolean {
  return zoom < 0.5;
}

export function renderWorld(rc: RenderContext, world: WorldState, opts: RenderOpts = {}): void {
  const { ctx, cam, w, h, quality } = rc;
  const terrain = getTerrain();
  ctx.setTransform(rc.dpr, 0, 0, rc.dpr, 0, 0);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);
  if (!terrain) return;

  const fancy = quality.effective === 'high' && !quality.reducedMotion;
  setSpriteResolution(quality.effective === 'low' ? 2 : 3);
  updateTrails(world);

  const zoom = cam.zoom;
  const camX = cam.x + cam.shakeX / zoom;
  const camY = cam.y + cam.shakeY / zoom;
  const rc_ = Math.abs(Math.cos(cam.rot));
  const rs_ = Math.abs(Math.sin(cam.rot));
  const halfX = (rc_ * w + rs_ * h) / 2 / zoom + 60;
  const halfY = (rs_ * w + rc_ * h) / 2 / zoom + 60;
  const view: View = { x0: camX - halfX, y0: camY - halfY, x1: camX + halfX, y1: camY + halfY };
  const time = world.time;
  const mix = clamp((0.56 - zoom) / 0.22, 0, 1);

  ctx.save();
  ctx.translate(w / 2, h / 2);
  if (cam.rot !== 0) ctx.rotate(cam.rot);
  ctx.scale(zoom, zoom);
  ctx.translate(-camX, -camY);

  // Full theater: one cached chart blit (sea + islands + ownership + fronts).
  // Rebuilds only when ownership changes — keeps zoom-out under a 12ms render budget.
  const useChart = mix > 0.7;
  if (useChart) {
    const chart = ensureTheaterChart(terrain, world);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    for (const { ox, oy } of wrapDrawOffsets(MAP_W / 2, MAP_H / 2, MAP_W / 2, MAP_H / 2, view)) {
      ctx.drawImage(chart, ox, oy, MAP_W, MAP_H);
    }
    drawContestedFlash(ctx, terrain, time, zoom, view);
  } else {
    drawOcean(ctx, terrain, view, time, zoom, fancy);
    if (mix > 0.02) {
      // Soft uniform wash — never per-zone rectangles.
      for (const { ox, oy } of wrapDrawOffsets(MAP_W / 2, MAP_H / 2, MAP_W / 2, MAP_H / 2, view)) {
        ctx.fillStyle = `rgba(4,16,30,${0.28 * mix})`;
        ctx.fillRect(ox, oy, MAP_W, MAP_H);
      }
    }

    for (const a of terrain.islands) {
      const offs = islandDrawOffsets(a, view);
      if (!offs.length) continue;
      for (const { ox, oy } of offs) drawSurf(ctx, a, time, zoom, ox, oy);
    }
    const drawFacilities = zoom >= 0.32;
    for (const a of terrain.islands) {
      const offs = islandDrawOffsets(a, view);
      if (!offs.length) continue;
      const ownerId = world.ownership[a.t.id]!;
      const ownerColor =
        ownerId === -1 ? NEUTRAL_COLOR : world.factions[ownerId]?.color ?? NEUTRAL_COLOR;
      for (const { ox, oy } of offs) {
        drawLand(ctx, a, mix > 0.02 ? ownerFill(ctx, world, ownerId, ownerColor, 70) : ownerColor, time, zoom, mix, ox, oy);
        if (!drawFacilities) continue;
        ctx.save();
        ctx.translate(ox, oy);
        if (a.facilities) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(a.facilities, a.x0, a.y0, a.w, a.h);
          drawOwnerFlag(ctx, a.t, ownerColor, zoom);
        } else {
          drawFacility(ctx, a.t, ownerColor, time, zoom);
        }
        const up = world.islandUpgrades?.[a.t.id];
        if (up) drawIslandUpgrades(ctx, a.t, up, ownerColor, time, zoom);
        if (world.richIsland && world.richIsland.territoryId === a.t.id) {
          drawRichIslandBeacon(ctx, a.t, time);
        }
        ctx.restore();
      }
    }
  }

  drawTheaterOverlay(ctx, world, zoom, mix, time, { charted: useChart });
  if (mix < 0.5) drawCaptureDials(ctx, world, zoom);

  for (const e of world.effects) if (e.kind === 'scorch') drawGroundEffect(ctx, e);

  // Mines / supplies / escorts stay tactical — clutter the chart at theater zoom.
  if (!useChart) drawPowerOverlays(ctx, world, view, time);

  const controlled = world.units.find((u) => u.id === world.controlId && u.alive) ?? null;
  const icons = iconMode(zoom);

  if (!icons) {
    drawWakes(ctx, time, view);
    if (world.pirates && world.pirates.length) {
      for (const p of world.pirates) {
        if (!p.alive) continue;
        for (const { ox, oy } of wrapDrawOffsets(p.x, p.y, 40, 40, view)) {
          ctx.save();
          ctx.translate(ox, oy);
          drawPirateRaider(ctx, p, time);
          ctx.restore();
        }
      }
    }
    drawGroundUnits(rc, world, view, 'sea', fancy);
    drawDeckCargo(rc, world, view, fancy);
    drawTankTrails(ctx, time, view);
    drawGroundUnits(rc, world, view, 'land', fancy);
    drawAirUnits(rc, world, view, time);
  } else {
    for (const u of world.units) {
      if (!u.alive) continue;
      const f = world.factions[u.faction]!;
      for (const { ox, oy } of unitVisible(u, view, 60)) {
        ctx.save();
        ctx.translate(ox, oy);
        drawUnitIcon(ctx, u, f.color, zoom, controlled?.id === u.id);
        ctx.restore();
      }
    }
  }

  for (const p of world.projectiles) {
    for (const { ox, oy } of wrapDrawOffsets(p.x, p.y, 20, 20, view)) {
      ctx.save();
      ctx.translate(ox, oy);
      drawProjectile(ctx, p);
      ctx.restore();
    }
  }
  for (const e of world.effects) {
    if (e.kind === 'scorch') continue;
    for (const { ox, oy } of wrapDrawOffsets(e.x, e.y, 80, 80, view)) {
      ctx.save();
      ctx.translate(ox, oy);
      drawEffect(ctx, e);
      ctx.restore();
    }
  }
  if (!useChart && world.storms && world.storms.length) {
    for (const s of world.storms) {
      for (const { ox, oy } of wrapDrawOffsets(s.x, s.y, s.radius + 40, s.radius + 40, view)) {
        ctx.save();
        ctx.translate(ox, oy);
        drawStormFront(ctx, s, time);
        ctx.restore();
      }
    }
  }

  if (!icons && quality.effects) {
    for (const u of world.units) {
      if (!u.alive || u.kind === 'soldier') continue;
      for (const { ox, oy } of wrapDrawOffsets(u.x, u.y, 40, 40, view)) {
        ctx.save();
        ctx.translate(ox, oy);
        drawDamage(ctx, u, time, UNIT_STATS[u.kind].radius);
        ctx.restore();
      }
    }
  }

  if (!icons) {
    drawHealthBars(ctx, world, view, zoom, controlled);
    if (zoom >= 0.52) drawUnitLabels(ctx, world, view, zoom, controlled);
  }
  if (opts.chrome && controlled && !icons) {
    drawSelection(ctx, controlled, opts.aim ?? null, zoom, time);
  }

  ctx.restore();

  if (opts.overlays !== false && mix > 0.05) {
    drawLabels(
      ctx,
      world,
      (x, y) => worldToScreen({ ...cam, x: camX, y: camY }, x, y, w, h),
      mix,
      w,
      h,
      rc.avoid,
    );
  }

  drawVignette(ctx, w, h, mix);
}

function drawPowerOverlays(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  view: View,
  time: number,
): void {
  for (const s of world.supplies) {
    if (!s.alive) continue;
    for (const { ox, oy } of wrapDrawOffsets(s.x, s.y, 45, 45, view)) {
      ctx.save();
      ctx.translate(ox, oy);
      drawSupplyDrop(ctx, s, time);
      ctx.restore();
    }
  }
  for (const m of world.mines) {
    for (const { ox, oy } of wrapDrawOffsets(m.x, m.y, 10, 10, view)) {
      ctx.fillStyle = m.armed ? '#e0533f' : '#8795a1';
      ctx.beginPath();
      ctx.arc(m.x + ox, m.y + oy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const e of world.escorts) {
    const offs = wrapDrawOffsets(e.x, e.y, 40, 40, view);
    if (!offs.length) continue;
    for (const { ox, oy } of offs) {
    ctx.save();
    ctx.translate(e.x + ox, e.y + oy);
    ctx.rotate(e.angle);
    ctx.fillStyle = 'rgba(62,134,212,0.85)';
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-10, 6);
    ctx.lineTo(-8, 0);
    ctx.lineTo(-10, -6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    }
  }
  for (const w of world.whirlpools) {
    for (const { ox, oy } of wrapDrawOffsets(w.x, w.y, w.radius + 20, w.radius + 20, view)) {
      ctx.strokeStyle = 'rgba(142,193,216,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w.x + ox, w.y + oy, w.radius * (0.7 + 0.08 * Math.sin(time * 2 + w.id)), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  for (const u of world.units) {
    if (!u.godMode || !u.alive) continue;
    for (const { ox, oy } of wrapDrawOffsets(u.x, u.y, GOD_AURA_RADIUS + 10, GOD_AURA_RADIUS + 10, view)) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245,165,36,0.55)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.arc(u.x + ox, u.y + oy, GOD_AURA_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }
}

function unitVisible(u: UnitState, view: View, pad: number): Array<{ ox: number; oy: number }> {
  return wrapDrawOffsets(u.x, u.y, pad, pad, view);
}

function drawGroundUnits(
  rc: RenderContext,
  world: WorldState,
  view: View,
  branch: 'sea' | 'land',
  fancy: boolean,
): void {
  const { ctx } = rc;
  const list: Array<{ u: UnitState; ox: number; oy: number }> = [];
  for (const u of world.units) {
    if (!u.alive || u.branch !== branch) continue;
    // Embarked tanks ride the deck and are drawn with their host.
    if (branch === 'land' && u.embarkedOn > 0) continue;
    for (const o of unitVisible(u, view, 80)) list.push({ u, ox: o.ox, oy: o.oy });
  }
  const off = SHADOW_OFF[branch];
  const accentFor = (u: UnitState): string => {
    if (isNeutralDefender(world, u)) return NEUTRAL_COLOR;
    return world.factions[u.faction]?.color ?? NEUTRAL_COLOR;
  };
  for (const { u, ox, oy } of list) {
    const sp = getSprite(u.kind, accentFor(u));
    const sink = sinkProgress(u);
    ctx.save();
    ctx.translate(u.x + ox + off[0], u.y + oy + off[1]);
    ctx.rotate(u.angle);
    if (sink > 0) {
      const tip = ((u.id & 1) === 0 ? 1 : -1) * sink * 0.55;
      ctx.rotate(tip);
      ctx.scale(1 - sink * 0.12, 1 - sink * 0.4);
    }
    const sw = sp.shadow.width / sp.R;
    const sh = sp.shadow.height / sp.R;
    ctx.globalAlpha = (branch === 'sea' ? 0.9 : 0.8) * (1 - sink * 0.85);
    ctx.drawImage(sp.shadow, -sw / 2, -sh / 2, sw, sh);
    ctx.restore();
  }
  for (const { u, ox, oy } of list) {
    const sp = getSprite(u.kind, accentFor(u));
    const speed = Math.hypot(u.vx, u.vy);
    const sink = sinkProgress(u);
    ctx.save();
    ctx.translate(u.x + ox, u.y + oy);
    ctx.rotate(u.angle);
    if (sink > 0) {
      const tip = ((u.id & 1) === 0 ? 1 : -1) * sink * 0.7;
      ctx.rotate(tip);
      ctx.scale(1 - sink * 0.08, 1 - sink * 0.42);
      ctx.globalAlpha = 1 - sink * 0.88;
    }
    if (branch === 'sea' && speed > 14) drawBowWave(ctx, u, speed);
    // Garrison infantry skip fancy shade — many pads on screen, look unchanged.
    drawBody(ctx, sp, u, fancy && u.kind !== 'soldier');
    if (sink <= 0) drawUnitCosmetics(ctx, u, world.time);
    ctx.restore();
  }
}

/** Small tank sprites riding on freighter decks. */
function drawDeckCargo(
  rc: RenderContext,
  world: WorldState,
  view: View,
  fancy: boolean,
): void {
  const { ctx } = rc;
  for (const u of world.units) {
    if (!u.alive || u.kind !== 'tank' || u.embarkedOn <= 0) continue;
    const accent = world.factions[u.faction]?.color ?? NEUTRAL_COLOR;
    const sp = getSprite('tank', accent);
    for (const { ox, oy } of unitVisible(u, view, 50)) {
      ctx.save();
      ctx.translate(u.x + ox, u.y + oy);
      ctx.rotate(u.angle);
      ctx.scale(0.55, 0.55);
      drawBody(ctx, sp, u, fancy);
      ctx.restore();
    }
  }
}

/** 0..1 how far a tank has sunk; also inferred from fuel sync on clients. */
function sinkProgress(u: UnitState): number {
  if (u.kind !== 'tank') return 0;
  if (u.sinkTimer > 0) return 1 - u.sinkTimer / TANK_SINK_TIME;
  // Clients receive sink remaining in the fuel slot while a tank is going under.
  if (u.fuel > 0 && u.fuel <= TANK_SINK_TIME + 0.05) return 1 - u.fuel / TANK_SINK_TIME;
  return 0;
}

function drawBody(ctx: CanvasRenderingContext2D, sp: Sprite, u: UnitState, fancy: boolean): void {
  const bw = sp.canvas.width / sp.R;
  const bh = sp.canvas.height / sp.R;
  ctx.drawImage(sp.canvas, -bw / 2, -bh / 2, bw, bh);
  if (fancy) shadeUnit(ctx, sp.hull, u.angle, sp.hl, sp.hw);
  if (sp.turret) {
    const t = sp.turret;
    ctx.save();
    ctx.rotate(u.turret - u.angle);
    const tw = t.canvas.width / t.R;
    const th = t.canvas.height / t.R;
    ctx.drawImage(t.canvas, -8, -th / 2, tw, th);
    if (fancy) shadeUnit(ctx, t.path, u.turret, t.hl, t.hw, 0.9);
    ctx.restore();
  }
}

function drawBowWave(ctx: CanvasRenderingContext2D, u: UnitState, speed: number): void {
  const stats = UNIT_STATS[u.kind];
  const s = Math.min(1, speed / stats.maxSpeed);
  const L = stats.length;
  const hw = u.kind === 'carrier' ? 12 : u.kind === 'amphib' ? 9 : u.kind === 'cruiser' ? 6 : 5;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.strokeStyle = `rgba(244,253,251,${0.5 * s})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(L * 0.5 - 2, 0);
    ctx.quadraticCurveTo(L * 0.28, side * hw * 0.7, L * 0.08, side * (hw + 3.5));
    ctx.stroke();
    ctx.strokeStyle = `rgba(244,253,251,${0.24 * s})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(L * 0.5 - 4, 0);
    ctx.quadraticCurveTo(L * 0.28, side * (hw + 1), L * 0.04, side * (hw + 6));
    ctx.stroke();
  }
}

function drawAirUnits(rc: RenderContext, world: WorldState, view: View, time: number): void {
  const { ctx } = rc;
  const list: Array<{ u: UnitState; ox: number; oy: number }> = [];
  for (const u of world.units) {
    if (!u.alive || u.branch !== 'air') continue;
    for (const o of unitVisible(u, view, 120)) list.push({ u, ox: o.ox, oy: o.oy });
  }
  const off = SHADOW_OFF.air;
  for (const { u, ox, oy } of list) {
    const f = world.factions[u.faction]!;
    const sp = getSprite(u.kind, f.color);
    const parked = u.embarkedOn > 0 || u.runwayId >= 0;
    ctx.save();
    ctx.translate(u.x + ox + (parked ? 1.2 : off[0]), u.y + oy + (parked ? 1.2 : off[1]));
    ctx.rotate(u.angle);
    ctx.scale(parked ? 0.72 : 0.92, parked ? 0.72 : 0.92);
    const sw = sp.shadow.width / sp.R;
    const sh = sp.shadow.height / sp.R;
    ctx.globalAlpha = parked ? 0.28 : 0.5;
    ctx.drawImage(sp.shadow, -sw / 2, -sh / 2, sw, sh);
    ctx.restore();
  }
  drawContrails(ctx, time, view);
  const fancy = rc.quality.effective === 'high' && !rc.quality.reducedMotion;
  for (const { u, ox, oy } of list) {
    const f = world.factions[u.faction]!;
    const sp = getSprite(u.kind, f.color);
    const stats = UNIT_STATS[u.kind];
    const speed = Math.hypot(u.vx, u.vy);
    const parked = u.embarkedOn > 0 || u.runwayId >= 0;
    const landing = u.landingProgress > 0 && u.embarkedOn <= 0 && u.runwayId < 0;
    ctx.save();
    ctx.translate(u.x + ox, u.y + oy);
    ctx.rotate(u.angle);
    if (parked) ctx.scale(0.78, 0.78);
    else if (landing) ctx.scale(0.88, 0.88);
    if (!parked && speed > stats.maxSpeed * 1.05) {
      const flick = 0.75 + 0.25 * Math.sin(time * 60 + u.id);
      const g = ctx.createLinearGradient(-16, 0, -30 * flick, 0);
      g.addColorStop(0, 'rgba(255,244,214,0.95)');
      g.addColorStop(0.4, 'rgba(255,170,70,0.8)');
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-15.5, -1.5);
      ctx.lineTo(-30 * flick, 0);
      ctx.lineTo(-15.5, 1.5);
      ctx.closePath();
      ctx.fill();
    }
    drawBody(ctx, sp, u, fancy && !parked);
    drawUnitCosmetics(ctx, u, time);
    ctx.restore();
  }
}

function drawHealthBars(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  view: View,
  zoom: number,
  controlled: UnitState | null,
): void {
  const k = Math.max(1, 0.95 / zoom);
  for (const u of world.units) {
    if (!u.alive || u.sinkTimer > 0 || u.kind === 'soldier') continue;
    const mine = u.faction === world.playerFaction;
    if (u.hp >= u.maxHp && !(controlled && u.id === controlled.id)) continue;
    for (const { ox, oy } of unitVisible(u, view, 40)) {
      const f = world.factions[u.faction]!;
      const stats = UNIT_STATS[u.kind];
      const bw = Math.max(28, stats.length * 0.55) * k;
      const bh = 3.4 * k;
      const x = u.x + ox - bw / 2;
      const y = u.y + oy - stats.radius - 14 * k - (u.branch === 'air' ? 22 : 0);
      ctx.fillStyle = 'rgba(8,14,18,0.82)';
      ctx.fillRect(x - 1, y - 1, bw + 2, bh + 2);
      const frac = clamp(u.hp / u.maxHp, 0, 1);
      ctx.fillStyle = frac < 0.3 ? '#e0533f' : mine ? '#e6ebef' : f.color;
      ctx.fillRect(x, y, bw * frac, bh);
      ctx.fillStyle = 'rgba(8,14,18,0.8)';
      for (let i = 1; i < 5; i++) ctx.fillRect(x + (bw * i) / 5 - 0.4, y, 0.8, bh);
    }
  }
}

const labelWidthCache = new Map<string, number>();

function cachedTextWidth(ctx: CanvasRenderingContext2D, key: string, text: string): number {
  let w = labelWidthCache.get(key);
  if (w === undefined) {
    if (labelWidthCache.size > 500) labelWidthCache.clear();
    w = ctx.measureText(text).width;
    labelWidthCache.set(key, w);
  }
  return w;
}

function drawUnitLabels(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  view: View,
  zoom: number,
  controlled: UnitState | null,
): void {
  const k = Math.max(0.9, 0.95 / zoom);
  const showBots = zoom >= 0.68;

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // Pass 1: Bot unit labels ("[BOT] Name"), quieter so human usernames stand out cleanly.
  if (showBots) {
    const botFontPx = 10.5 * k;
    ctx.font = `500 ${botFontPx.toFixed(1)}px "Barlow Condensed", sans-serif`;
    const padX = 4.5 * k;
    const h = 14.5 * k;
    for (const u of world.units) {
      if (!u.alive || u.sinkTimer > 0 || u.kind === 'soldier' || u.embarkedOn > 0) continue;
      if (unitIsHuman(world, u.id)) continue;
      const offs = unitVisible(u, view, 48);
      if (!offs.length) continue;
      const label = unitDisplayName(world, u);
      const tw = cachedTextWidth(ctx, `b:${botFontPx.toFixed(0)}:${label}`, label);
      const bw = tw + padX * 2;
      const stats = UNIT_STATS[u.kind];
      const airOff = u.branch === 'air' ? 22 : 0;
      const barOff = u.hp < u.maxHp ? 7 * k : 0;
      for (const { ox, oy } of offs) {
        const cx = u.x + ox;
        const y = u.y + oy - stats.radius - 16 * k - airOff - barOff - h;
        const x = cx - bw / 2;
        ctx.fillStyle = 'rgba(7,15,24,0.62)';
        ctx.fillRect(x, y, bw, h);
        ctx.fillStyle = '#c5d3e0';
        ctx.fillText(label, x + padX, y + h * 0.54);
      }
    }
  }

  // Pass 2: Human player labels (plain username, high contrast, drawn on top).
  const humFontPx = 12.5 * k;
  ctx.font = `600 ${humFontPx.toFixed(1)}px "Barlow Condensed", sans-serif`;
  const hPadX = 6 * k;
  const accentW = 2.6 * k;
  const hh = 17.5 * k;
  for (const u of world.units) {
    if (!u.alive || u.sinkTimer > 0 || u.embarkedOn > 0) continue;
    if (!unitIsHuman(world, u.id)) continue;
    const offs = unitVisible(u, view, 60);
    if (!offs.length) continue;
    const label = unitDisplayName(world, u);
    const tw = cachedTextWidth(ctx, `h:${humFontPx.toFixed(0)}:${label}`, label);
    const bw = tw + hPadX * 2 + accentW;
    const stats = UNIT_STATS[u.kind];
    const airOff = u.branch === 'air' ? 22 : 0;
    const isLocal = Boolean(controlled && u.id === controlled.id);
    const f = world.factions[u.faction];
    const barOff = isLocal || u.hp < u.maxHp ? 8 * k : 0;
    for (const { ox, oy } of offs) {
      const cx = u.x + ox;
      const y = u.y + oy - stats.radius - 17 * k - airOff - barOff - hh;
      const x = cx - bw / 2;
      ctx.fillStyle = 'rgba(7,16,26,0.86)';
      ctx.fillRect(x, y, bw, hh);
      ctx.fillStyle = isLocal ? C.amber : (f?.color ?? '#7fd3ff');
      ctx.fillRect(x, y, accentW, hh);
      ctx.strokeStyle = isLocal ? 'rgba(245,165,36,0.55)' : 'rgba(255,255,255,0.24)';
      ctx.lineWidth = Math.max(0.8, 0.9 / zoom);
      ctx.strokeRect(x, y, bw, hh);
      ctx.fillStyle = '#f6f8fa';
      ctx.fillText(label, x + accentW + hPadX, y + hh * 0.54);
    }
  }

  ctx.restore();
}

function drawSelection(
  ctx: CanvasRenderingContext2D,
  u: UnitState,
  aim: { x: number; y: number } | null,
  zoom: number,
  time: number,
): void {
  const stats = UNIT_STATS[u.kind];
  const px = 1 / zoom;
  // Weapon envelope
  ctx.save();
  ctx.setLineDash([6 * px, 8 * px]);
  ctx.lineDashOffset = -time * 10 * px;
  ctx.lineWidth = 1.2 * px;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.arc(u.x, u.y, stats.fireRange, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Corner brackets
  const r = stats.radius * 1.05 + 12 * px;
  const arm = Math.min(r * 0.55, 16 * px + 4);
  const pulse = 1 + Math.sin(time * 4) * 0.03;
  const rr = r * pulse;
  ctx.save();
  ctx.translate(u.x, u.y);
  ctx.strokeStyle = C.amber;
  ctx.lineWidth = 2 * px;
  ctx.lineCap = 'square';
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(sx * rr, sy * (rr - arm));
    ctx.lineTo(sx * rr, sy * rr);
    ctx.lineTo(sx * (rr - arm), sy * rr);
    ctx.stroke();
  }
  ctx.restore();

  if (aim && u.branch !== 'air') {
    const d = wrapDist(u.x, u.y, aim.x, aim.y);
    const bearing = wrapBearing(u.x, u.y, aim.x, aim.y);
    const ax = u.x + Math.cos(bearing) * d;
    const ay = u.y + Math.sin(bearing) * d;
    const inRange = d <= stats.fireRange * 1.05;
    const a = inRange ? 0.95 : 0.5;
    ctx.save();
    ctx.strokeStyle = `rgba(245,165,36,${a * 0.5})`;
    ctx.lineWidth = 1.2 * px;
    ctx.setLineDash([3 * px, 6 * px]);
    ctx.beginPath();
    ctx.moveTo(u.x, u.y);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = `rgba(245,165,36,${a})`;
    ctx.lineWidth = 1.8 * px;
    const cr = 9 * px;
    ctx.beginPath();
    ctx.arc(ax, ay, cr, 0, Math.PI * 2);
    ctx.moveTo(ax - cr * 1.7, ay);
    ctx.lineTo(ax - cr * 0.55, ay);
    ctx.moveTo(ax + cr * 0.55, ay);
    ctx.lineTo(ax + cr * 1.7, ay);
    ctx.moveTo(ax, ay - cr * 1.7);
    ctx.lineTo(ax, ay - cr * 0.55);
    ctx.moveTo(ax, ay + cr * 0.55);
    ctx.lineTo(ax, ay + cr * 1.7);
    ctx.stroke();
    ctx.restore();
  }
}

let vignette: { key: string; g: CanvasGradient } | null = null;
function drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number, mix: number): void {
  const key = `${w}x${h}`;
  if (!vignette || vignette.key !== key) {
    const r = Math.hypot(w, h) / 2;
    const g = ctx.createRadialGradient(w / 2, h / 2, r * 0.55, w / 2, h / 2, r);
    g.addColorStop(0, 'rgba(4,12,20,0)');
    g.addColorStop(1, 'rgba(4,12,20,0.42)');
    vignette = { key, g };
  }
  ctx.globalAlpha = 1 - mix * 0.6;
  ctx.fillStyle = vignette.g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
}

export { MAP_H, MAP_W };
