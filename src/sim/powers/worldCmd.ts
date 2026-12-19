/**
 * Deterministic world commands. Offline: apply immediately.
 * Online (later): host applies; clients send encodeCommand wire text.
 */
import { DT, MAP_H, MAP_W, UNIT_STATS } from '../constants';
import { dist } from '../math';
import { clampToMap, isLandKind, landAt, nearestShore } from '../map';
import type { Rng } from '../rng';
import { createUnit, findSpawn, shoreClearance, validSpot } from '../units';
import type {
  FactionId,
  UnitState,
  WeatherKind,
  Whirlpool,
  WorldCmd,
  WorldState,
} from '../types';
import { escortTarget } from './escorts';
import { sparedByOwner } from './spare';
import {
  FREEZE_SECONDS,
  MINE_ARM,
  MINE_COOLDOWN,
  MINE_LIFE,
  NUKE_COOLDOWN,
  SWAP_COOLDOWN,
  SWAP_NEAR,
  SPAWN_INVULN,
} from './stats';
import {
  WIND_CALM,
  WIND_CHOICES,
  WIND_GALE,
  WIND_HEADINGS,
  type WindChoice,
} from './parse';
import { applyCapture } from '../capture';
import { applyRespawnHome, applySpawnAt } from '../spawnPick';
import { applyGrowLand, applyNewIsland } from '../landworks';
import { countOwned } from '../territory';
import {
  applyTreatyCommand,
  proposeIslandTrade,
  proposeSupplyShare,
  respondToTreatyDeal,
} from '../treaties';
import { buyIslandUpgrade } from '../islandUpgrades';
import type { IslandUpgradeKind } from '../types';

export interface CommandOutcome {
  ok: boolean;
  message: string;
}

const WEATHERS: WeatherKind[] = ['calm', 'storm', 'whirlpool'];

export function encodeCommand(c: WorldCmd): string {
  switch (c.k) {
    case 'tp':
      return 'tp:' + Math.round(c.x) + ',' + Math.round(c.y);
    case 'tpLeader':
      return 'tp:l';
    case 'tpHere':
      return 'tp:h';
    case 'tpHereNamed':
      return 'tp:n,' + c.name.slice(0, 60);
    case 'magnet':
      return 'mg:' + (c.on ? 1 : 0);
    case 'freeze':
      return 'fz';
    case 'fleet':
      return 'fl:' + (c.on ? 1 : 0);
    case 'weather':
      return 'wx:' + c.kind;
    case 'guns':
      return 'gn:' + (c.n | 0);
    case 'nuke':
      return 'nk';
    case 'mines':
      return 'mn:' + (c.n | 0);
    case 'minesClear':
      return 'mn:c';
    case 'swap':
      return 'sw';
    case 'swapNamed':
      return 'sw:' + c.name.slice(0, 60);
    case 'wind':
      return 'wd:' + c.w;
    case 'boss':
      return 'bs:' + (c.on ? 1 : 0);
    case 'god':
      return 'gd:' + (c.on ? 1 : 0);
    case 'angel':
      return 'an:' + (c.on ? 1 : 0);
    case 'ghost':
      return 'gh:' + (c.on ? 1 : 0);
    case 'friendly':
      return 'ff:' + (c.on ? 1 : 0);
    case 'autodrive':
      return 'ad:' + (c.on ? 1 : 0);
    case 'allGod':
      return 'agd:' + (c.on ? 1 : 0);
    case 'allAutodrive':
      return 'aad:' + (c.on ? 1 : 0);
    case 'allNuke':
      return 'ank';
    case 'speed':
      return 'sp:' + c.v;
    case 'size':
      return 'sz:' + c.v;
    case 'icbmStock':
      return 'ics:' + (c.n | 0) + ',' + (c.god ? 1 : 0);
    case 'icbmAutoAck':
      return 'ica';
    case 'icbm':
      // Islands ride as "i<territory id>" so they never collide with unit ids.
      return c.island ? 'ic:i' + (c.targetId | 0) : 'ic:' + (c.targetId | 0);
    case 'capture':
      return 'cp:' + (c.territoryId | 0);
    case 'growLand':
      return 'gl:' + (c.territoryId | 0) + ',' + Math.round(c.x) + ',' + Math.round(c.y);
    case 'respawnHome':
      return 'rsh';
    case 'spawnAt':
      return 'spw:' + (c.territoryId | 0);
    case 'newIsland':
      return 'ni:' + Math.round(c.x) + ',' + Math.round(c.y);
    case 'treaty':
      return 'ty:' + c.action[0] + ',' + (c.target | 0);
    case 'upgradeIsland':
      return 'ui:' + (c.territoryId | 0) + ',' + c.upgrade;
    case 'tradeIsland':
      return (
        'ti:' +
        (c.target | 0) +
        ',' +
        (c.giveTerritoryId | 0) +
        ',' +
        (c.wantTerritoryId !== undefined ? c.wantTerritoryId | 0 : -1)
      );
    case 'shareSupply':
      return 'ss:' + (c.target | 0) + ',' + Math.round(c.percent);
    case 'dealResponse':
      return 'dr:' + (c.target | 0) + ',' + (c.accept ? 1 : 0);
  }
}

export function decodeCommand(raw: unknown): WorldCmd | null {
  if (typeof raw !== 'string' || raw.length > 120) return null;
  const cut = raw.indexOf(':');
  const head = cut < 0 ? raw : raw.slice(0, cut);
  const arg = cut < 0 ? '' : raw.slice(cut + 1);
  if (head === 'ty') {
    const [a, ts] = arg.split(',');
    const target = Number(ts);
    const actions = { o: 'offer', a: 'accept', d: 'decline', b: 'break' } as const;
    const action = actions[(a ?? '') as keyof typeof actions];
    if (!action || !Number.isInteger(target) || target < 0 || target > 5) return null;
    return { k: 'treaty', action, target: target as FactionId };
  }
  if (head === 'ui') {
    const [tidS, kind] = arg.split(',');
    const territoryId = Number(tidS);
    if (!Number.isInteger(territoryId) || territoryId < 0) return null;
    if (kind !== 'battery' && kind !== 'repairDock' && kind !== 'radar') return null;
    return { k: 'upgradeIsland', territoryId, upgrade: kind as IslandUpgradeKind };
  }
  if (head === 'ti') {
    const [ts, gs, ws] = arg.split(',');
    const target = Number(ts);
    const giveTerritoryId = Number(gs);
    const wantTerritoryId = Number(ws);
    if (!Number.isInteger(target) || target < 0 || target > 5) return null;
    if (!Number.isInteger(giveTerritoryId) || giveTerritoryId < 0) return null;
    return {
      k: 'tradeIsland',
      target: target as FactionId,
      giveTerritoryId,
      wantTerritoryId: Number.isInteger(wantTerritoryId) && wantTerritoryId >= 0 ? wantTerritoryId : undefined,
    };
  }
  if (head === 'ss') {
    const [ts, ps] = arg.split(',');
    const target = Number(ts);
    const percent = Number(ps);
    if (!Number.isInteger(target) || target < 0 || target > 5) return null;
    if (!Number.isFinite(percent)) return null;
    return { k: 'shareSupply', target: target as FactionId, percent };
  }
  if (head === 'dr') {
    const [ts, as] = arg.split(',');
    const target = Number(ts);
    const accept = as === '1';
    if (!Number.isInteger(target) || target < 0 || target > 5) return null;
    return { k: 'dealResponse', target: target as FactionId, accept };
  }
  if (head === 'tp') {
    if (arg === 'l' || arg === 'b') return { k: 'tpLeader' };
    if (arg === 'h') return { k: 'tpHere' };
    if (arg.startsWith('n,')) {
      const name = arg.slice(2).trim().slice(0, 60);
      if (!name) return null;
      return { k: 'tpHereNamed', name };
    }
    const [xs, ys] = arg.split(',');
    const x = Number(xs);
    const y = Number(ys);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return {
      k: 'tp',
      x: ((x % MAP_W) + MAP_W) % MAP_W,
      y: ((y % MAP_H) + MAP_H) % MAP_H,
    };
  }
  if (head === 'mg') return { k: 'magnet', on: arg === '1' };
  if (head === 'fz') return { k: 'freeze' };
  if (head === 'fl') return { k: 'fleet', on: arg === '1' };
  if (head === 'wx') return WEATHERS.includes(arg as WeatherKind) ? { k: 'weather', kind: arg as WeatherKind } : null;
  if (head === 'nk') return { k: 'nuke' };
  if (head === 'mn') {
    if (arg === 'c') return { k: 'minesClear' };
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 1 || n > 8) return null;
    return { k: 'mines', n };
  }
  if (head === 'sw') {
    const name = arg.trim().slice(0, 60);
    return name ? { k: 'swapNamed', name } : { k: 'swap' };
  }
  if (head === 'wd') return WIND_CHOICES.includes(arg as WindChoice) ? { k: 'wind', w: arg } : null;
  if (head === 'gn') {
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 0 || n > 20) return null;
    return { k: 'guns', n };
  }
  if (head === 'bs') return { k: 'boss', on: arg !== '0' };
  if (head === 'gd') return { k: 'god', on: arg === '1' };
  if (head === 'an') return { k: 'angel', on: arg === '1' };
  if (head === 'gh') return { k: 'ghost', on: arg === '1' };
  if (head === 'ff') return { k: 'friendly', on: arg === '1' };
  if (head === 'ad') return { k: 'autodrive', on: arg === '1' };
  if (head === 'agd') return { k: 'allGod', on: arg === '1' };
  if (head === 'aad') return { k: 'allAutodrive', on: arg === '1' };
  if (head === 'ank') return { k: 'allNuke' };
  if (head === 'sp') {
    const v = Number(arg);
    if (!Number.isFinite(v)) return null;
    return { k: 'speed', v };
  }
  if (head === 'sz') {
    const v = Number(arg);
    if (!Number.isFinite(v)) return null;
    return { k: 'size', v };
  }
  if (head === 'ic') {
    if (arg.startsWith('i')) {
      const tid = Number(arg.slice(1));
      if (!Number.isInteger(tid) || tid < 0) return null;
      return { k: 'icbm', targetId: tid, island: true };
    }
    const id = Number(arg);
    if (!Number.isInteger(id) || id < 1) return null;
    return { k: 'icbm', targetId: id };
  }
  if (head === 'ics') {
    const [ns, gs] = arg.split(',');
    const n = Number(ns);
    if (!Number.isInteger(n) || n < 0 || n > 99_999) return null;
    return { k: 'icbmStock', n, god: gs === '1' };
  }
  if (head === 'ica') return { k: 'icbmAutoAck' };
  if (head === 'rsh') return { k: 'respawnHome' };
  if (head === 'spw') {
    const id = Number(arg);
    if (!Number.isInteger(id) || id < 0) return null;
    return { k: 'spawnAt', territoryId: id };
  }
  if (head === 'cp') {
    const id = Number(arg);
    if (!Number.isInteger(id) || id < 0) return null;
    return { k: 'capture', territoryId: id };
  }
  if (head === 'gl') {
    const [ts, xs, ys] = arg.split(',');
    const territoryId = Number(ts);
    const x = Number(xs);
    const y = Number(ys);
    if (!Number.isInteger(territoryId) || territoryId < 0) return null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return {
      k: 'growLand',
      territoryId,
      x: ((x % MAP_W) + MAP_W) % MAP_W,
      y: ((y % MAP_H) + MAP_H) % MAP_H,
    };
  }
  if (head === 'ni') {
    const [xs, ys] = arg.split(',');
    const x = Number(xs);
    const y = Number(ys);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return {
      k: 'newIsland',
      x: ((x % MAP_W) + MAP_W) % MAP_W,
      y: ((y % MAP_H) + MAP_H) % MAP_H,
    };
  }
  return null;
}

function queueRing(world: WorldState, x: number, y: number, unitId: number, heavy = false): void {
  world.queuedEvents.push({
    type: 'teleport',
    x,
    y,
    unitId,
    value: heavy ? 1 : 0,
    faction: world.playerFaction,
  });
  world.effects.push({
    id: world.nextId++,
    kind: 'ring',
    x,
    y,
    angle: 0,
    life: 0.55,
    maxLife: 0.55,
    scale: heavy ? 1.6 : 1.1,
    faction: world.playerFaction,
  });
}

/** Spiral-search for valid terrain for a branch (ships stay in open water). */
export function safeSpot(
  world: WorldState,
  branch: UnitState['branch'],
  x: number,
  y: number,
  _pad = 40,
  margin = 0,
): { x: number; y: number } {
  const seaPad = branch === 'sea' ? Math.max(14, margin) : 0;
  const ok = (cx: number, cy: number): boolean => {
    if (!validSpot(world, branch, cx, cy)) return false;
    if (seaPad > 0 && shoreClearance(world, cx, cy) < seaPad) return false;
    return true;
  };
  if (ok(x, y)) return { x, y };
  const step = 28;
  for (let ring = 1; ring <= 40; ring++) {
    const R = ring * step;
    const slots = Math.max(8, Math.ceil((Math.PI * 2 * R) / step));
    for (let k = 0; k < slots; k++) {
      const a = (k / slots) * Math.PI * 2 + ring * 0.618;
      const cx = x + Math.cos(a) * R;
      const cy = y + Math.sin(a) * R;
      if (ok(cx, cy)) return { x: cx, y: cy };
    }
  }
  return {
    x: ((x % MAP_W) + MAP_W) % MAP_W,
    y: ((y % MAP_H) + MAP_H) % MAP_H,
  };
}

/** Nudge an escort phantom into open water if it drifts onto an island. */
export function keepEscortAfloat(world: WorldState, x: number, y: number): { x: number; y: number } {
  let px = x;
  let py = y;
  const margin = 14;
  for (let iter = 0; iter < 4; iter++) {
    let pushX = 0;
    let pushY = 0;
    let hits = 0;
    for (const t of world.territories) {
      if (t.kind === 'sea') continue;
      const shore = nearestShore(t.poly, px, py);
      const need = shore.inside ? shore.depth + margin : margin - shore.depth;
      if (need <= 0.05) continue;
      if (!shore.inside && shore.depth > margin + 4) continue;
      hits++;
      pushX += shore.nx * need;
      pushY += shore.ny * need;
    }
    if (!hits) break;
    px += pushX / hits;
    py += pushY / hits;
  }
  const c = clampToMap(px, py);
  if (landAt(world.territories, c.x, c.y)) {
    return safeSpot(world, 'sea', c.x, c.y, 40, margin);
  }
  return c;
}

function teleportUnit(
  world: WorldState,
  u: UnitState,
  x: number,
  y: number,
  keepMomentum = false,
): void {
  queueRing(world, u.x, u.y, u.id, false);
  const scale = Math.max(0.35, u.cmdSize || 1);
  const margin =
    u.branch === 'sea' ? Math.max(14, UNIT_STATS[u.kind].radius * scale * 0.55) : 0;
  const spot = safeSpot(world, u.branch, x, y, UNIT_STATS[u.kind].radius + 12, margin);
  world.pendingTeleports.push({ unitId: u.id, x: spot.x, y: spot.y, keepMomentum });
  u.x = spot.x;
  u.y = spot.y;
  if (!keepMomentum) {
    u.vx = Math.cos(u.angle) * 20;
    u.vy = Math.sin(u.angle) * 20;
  }
  queueRing(world, spot.x, spot.y, u.id, true);
  for (const e of world.escorts) {
    if (e.ownerId === u.id) {
      const p = escortTarget(u, e.slot);
      const afloat = keepEscortAfloat(world, p.x, p.y);
      e.x = afloat.x;
      e.y = afloat.y;
    }
  }
}

function bareName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

function nameScore(unitName: string, query: string): number {
  const q = bareName(query);
  if (!q) return 0;
  const full = unitName.toLowerCase().replace(/\s+/g, ' ').trim();
  if (full === q) return 3;
  if (full.startsWith(q)) return 2;
  if (full.includes(q)) return 1;
  return 0;
}

export function findNamedUnit(world: WorldState, casterId: number, query: string): UnitState | null {
  let best: UnitState | null = null;
  let bestScore = 0;
  for (const u of world.units) {
    if (u.id === casterId || !u.alive || u.isEscort) continue;
    const score = nameScore(u.name, query);
    if (!score) continue;
    if (!best || score > bestScore || (score === bestScore && u.name.length < best.name.length)) {
      best = u;
      bestScore = score;
    }
  }
  return best;
}

/** Top faction by territory, then units; their flagship (carrier > cruiser > rest). */
export function findLeaderFlagship(world: WorldState, excludeId: number): UnitState | null {
  let bestF: FactionId = 0;
  let bestScore = -1;
  for (const f of world.factions) {
    if (!f.alive) continue;
    const score = countOwned(world, f.id) * 100 + world.units.filter((u) => u.alive && u.faction === f.id).length;
    if (score > bestScore) {
      bestScore = score;
      bestF = f.id;
    }
  }
  const pool = world.units.filter((u) => u.alive && u.faction === bestF && u.id !== excludeId && !u.isEscort);
  const rank = (k: string) => (k === 'carrier' ? 3 : k === 'cruiser' ? 2 : k === 'destroyer' ? 1 : 0);
  pool.sort((a, b) => rank(b.kind) - rank(a.kind) || b.maxHp - a.maxHp);
  return pool[0] ?? null;
}

export function findSwapTarget(world: WorldState, me: UnitState): UnitState | null {
  let nearest: UnitState | null = null;
  let nd = Infinity;
  for (const u of world.units) {
    if (u.id === me.id || !u.alive || u.isEscort) continue;
    const d = dist(me.x, me.y, u.x, u.y);
    if (d < nd) {
      nd = d;
      nearest = u;
    }
  }
  if (nearest && nd <= SWAP_NEAR) return nearest;
  return findLeaderFlagship(world, me.id) ?? nearest;
}

function spawnWhirlpools(world: WorldState, near: UnitState): Whirlpool[] {
  const out: Whirlpool[] = [];
  const base = (world.tick * 0.618) % (Math.PI * 2);
  for (let i = 0; i < 3; i++) {
    const a = base + (i / 3) * Math.PI * 2;
    const d = 380 + i * 140;
    const spot = safeSpot(world, 'sea', near.x + Math.cos(a) * d, near.y + Math.sin(a) * d, 80);
    out.push({ id: world.nextId++, x: spot.x, y: spot.y, radius: 180 + i * 16, spin: i % 2 === 0 ? 1 : -1 });
  }
  return out;
}

function ringSpots(world: WorldState, me: UnitState, targets: UnitState[]): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  const n = targets.length;
  for (let i = 0; i < n; i++) {
    const t = targets[i]!;
    const gap = 70;
    const base = UNIT_STATS[me.kind].radius + UNIT_STATS[t.kind].radius + gap;
    let chosen: { x: number; y: number } | null = null;
    for (let ring = 0; ring < 6 && !chosen; ring++) {
      const R = base + ring * 50;
      const slots = Math.max(n * 2, 10);
      for (let k = 0; k < slots; k++) {
        const a = me.angle + Math.PI * 0.5 + ((i + k) / slots) * Math.PI * 2;
        const spot = safeSpot(world, t.branch, me.x + Math.cos(a) * R, me.y + Math.sin(a) * R);
        if (dist(spot.x, spot.y, me.x, me.y) < base * 0.6) continue;
        chosen = spot;
        break;
      }
    }
    out.push(chosen ?? safeSpot(world, t.branch, me.x + Math.cos(me.angle) * (base + 200), me.y + Math.sin(me.angle) * (base + 200)));
  }
  return out;
}

function dropMines(world: WorldState, ship: UnitState, n: number): number {
  const ang = ship.angle + Math.PI;
  let laid = 0;
  for (let i = 0; i < n; i++) {
    const spread = (i - (n - 1) / 2) * 28;
    const back = 50 + i * 18;
    const x = ship.x + Math.cos(ang) * back + Math.cos(ang + Math.PI / 2) * spread;
    const y = ship.y + Math.sin(ang) * back + Math.sin(ang + Math.PI / 2) * spread;
    const spot = safeSpot(world, 'sea', x, y, 20);
    if (landAt(world.territories, spot.x, spot.y)) continue;
    world.mines.push({
      id: world.nextId++,
      ownerId: ship.id,
      faction: ship.faction,
      x: spot.x,
      y: spot.y,
      life: MINE_LIFE,
      armed: false,
    });
    laid++;
  }
  ship.mineReadyAt = world.time + MINE_COOLDOWN;
  return laid;
}

function launchNukeAll(world: WorldState, owner: UnitState): number {
  let n = 0;
  for (const u of world.units) {
    if (!u.alive || u.isEscort) continue;
    if (sparedByOwner(world, owner.id, u)) continue;
    if (u.faction === owner.faction && owner.friendly) continue;
    if (u.faction === owner.faction) continue;
    world.projectiles.push({
      id: world.nextId++,
      ownerId: owner.id,
      faction: owner.faction,
      x: u.x,
      y: u.y - 400,
      vx: 0,
      vy: 280,
      life: 1.4,
      damage: 999,
      kind: 'icbm',
      homing: false,
      pathing: false,
      turnRate: 0,
      targetId: u.id,
      blast: 90,
      ownerBranch: owner.branch,
    });
    world.effects.push({
      id: world.nextId++,
      kind: 'nuke',
      x: u.x,
      y: u.y,
      angle: 0,
      life: 1.4,
      maxLife: 1.4,
      scale: 1.2,
      faction: owner.faction,
    });
    n++;
  }
  owner.nukeReadyAt = world.time + NUKE_COOLDOWN;
  return n;
}

export const ICBM_BLAST = 110;
/** Island strikes land on the depot, where the garrison stands, and reach a bit farther. */
export const ICBM_ISLAND_BLAST = 170;

/** Drop one ICBM onto a point. Shared by player launches and autodrive jets. */
export function spawnIcbm(
  world: WorldState,
  owner: UnitState,
  x: number,
  y: number,
  targetId: number,
  blast: number,
): void {
  world.projectiles.push({
    id: world.nextId++,
    ownerId: owner.id,
    faction: owner.faction,
    x,
    y: y - 500,
    vx: 0,
    vy: 320,
    life: 1.55,
    damage: 220,
    kind: 'icbm',
    homing: false,
    pathing: false,
    turnRate: 0,
    targetId,
    blast,
    ownerBranch: owner.branch,
  });
  world.effects.push({
    id: world.nextId++,
    kind: 'nuke',
    x,
    y,
    angle: 0,
    life: 1.55,
    maxLife: 1.55,
    scale: 1,
    faction: owner.faction,
  });
}

/** Strike an enemy or neutral island at its depot. Your own islands are refused. */
export function launchIslandIcbm(
  world: WorldState,
  ship: UnitState,
  tid: number,
): CommandOutcome {
  const t = world.territories[tid];
  if (!t || !isLandKind(t.kind)) return { ok: false, message: 'No valid lock.' };
  if (world.ownership[tid] === ship.faction) {
    return { ok: false, message: 'That island is yours, so the strike will not lock on.' };
  }
  spawnIcbm(world, ship, t.depot.x, t.depot.y, 0, ICBM_ISLAND_BLAST);
  return { ok: true, message: `ICBM launched at ${t.name}.` };
}

export function dismissBoss(world: WorldState): boolean {
  if (!world.boss || !world.boss.alive) return false;
  for (const id of world.boss.unitIds) {
    const u = world.units.find((x) => x.id === id);
    if (u) {
      u.alive = false;
      world.effects.push({
        id: world.nextId++,
        kind: 'smoke',
        x: u.x,
        y: u.y,
        angle: 0,
        life: 1.2,
        maxLife: 1.2,
        scale: 1.5,
        faction: u.faction,
      });
    }
  }
  world.units = world.units.filter((u) => u.alive);
  world.boss.alive = false;
  world.boss.unitIds = [];
  return true;
}

export function spawnBoss(world: WorldState, rng: Rng, near: UnitState): void {
  dismissBoss(world);
  const ahead = 420;
  const cx = near.x + Math.cos(near.angle) * ahead;
  const cy = near.y + Math.sin(near.angle) * ahead;
  const foe = (world.factions.find((f) => f.alive && f.id !== world.playerFaction)?.id ?? 1) as FactionId;
  const spot = findSpawn(world, rng, 'carrier', cx, cy, 120);
  const flag = createUnit(world, rng, foe, 'carrier', spot.x, spot.y, near.angle + Math.PI);
  flag.isBoss = true;
  flag.maxHp = Math.round(flag.maxHp * 2.4);
  flag.hp = flag.maxHp;
  flag.name = 'Task Force';
  flag.invuln = SPAWN_INVULN;
  world.units.push(flag);
  const ids = [flag.id];
  for (let i = 0; i < 2; i++) {
    const kind = i === 0 ? 'cruiser' : 'destroyer';
    const s = findSpawn(world, rng, kind, spot.x, spot.y, 160);
    const u = createUnit(world, rng, foe, kind, s.x, s.y, near.angle + Math.PI);
    u.isBoss = true;
    u.maxHp = Math.round(u.maxHp * 1.6);
    u.hp = u.maxHp;
    u.name = i === 0 ? 'Heavy Escort' : 'Screen';
    world.units.push(u);
    ids.push(u.id);
  }
  world.boss = { unitIds: ids, alive: true, autoSpawned: world.boss?.autoSpawned ?? false };
  world.events.push({ type: 'boss', x: flag.x, y: flag.y, unitId: flag.id, faction: foe });
  world.message = 'A heavy strike group just entered the area.';
  world.messageT = 3.5;
}

export function applyWorldCmd(world: WorldState, unitId: number, cmd: WorldCmd, rng: Rng): CommandOutcome {
  const ship = world.units.find((u) => u.id === unitId && u.alive);
  if (!ship) return { ok: false, message: 'You need a unit for that.' };
  if (cmd.k === 'treaty') {
    const res = applyTreatyCommand(world, ship.faction, cmd.action, cmd.target);
    return res;
  }
  if (cmd.k === 'upgradeIsland') {
    return buyIslandUpgrade(world, ship.faction, cmd.territoryId, cmd.upgrade);
  }
  if (cmd.k === 'tradeIsland') {
    return proposeIslandTrade(
      world,
      ship.faction,
      cmd.target,
      cmd.giveTerritoryId,
      cmd.wantTerritoryId,
      rng,
    );
  }
  if (cmd.k === 'shareSupply') {
    return proposeSupplyShare(world, ship.faction, cmd.target, cmd.percent);
  }
  if (cmd.k === 'dealResponse') {
    return respondToTreatyDeal(world, ship.faction, cmd.target, cmd.accept, rng);
  }
  const afloat = ship.alive;

  switch (cmd.k) {
    case 'god':
      ship.godMode = cmd.on;
      if (cmd.on) ship.angel = false;
      return { ok: true, message: cmd.on ? 'God mode is on.' : 'God mode is off.' };
    case 'angel':
      ship.angel = cmd.on;
      if (cmd.on) {
        ship.godMode = false;
        const st = UNIT_STATS[ship.kind];
        ship.maxHp = Math.round(st.maxHp * 2.2);
        ship.hp = Math.min(ship.maxHp, Math.max(ship.hp, ship.maxHp * 0.85));
      } else {
        const st = UNIT_STATS[ship.kind];
        ship.maxHp = st.maxHp + (ship.kind === 'fighter' ? ship.vetHull || 0 : 0);
        ship.hp = Math.min(ship.hp, ship.maxHp);
      }
      return { ok: true, message: cmd.on ? 'Angel mode is on.' : 'Angel mode is off.' };
    case 'ghost':
      ship.ghost = cmd.on;
      // Leaving ghost while inland must re-seat the hull in open water.
      if (!cmd.on && ship.branch === 'sea') {
        const scale = Math.max(0.35, ship.cmdSize || 1);
        const margin = Math.max(14, UNIT_STATS[ship.kind].radius * scale * 0.55);
        const spot = safeSpot(world, 'sea', ship.x, ship.y, UNIT_STATS[ship.kind].radius + 12, margin);
        ship.x = spot.x;
        ship.y = spot.y;
      }
      return { ok: true, message: cmd.on ? 'Ghost mode is on.' : 'Ghost mode is off.' };
    case 'friendly':
      ship.friendly = cmd.on;
      return {
        ok: true,
        message: 'Friendly fire stays off. Your weapons will not hurt your own side.',
      };
    case 'autodrive': {
      ship.autoDrive = cmd.on;
      const fac = world.factions[ship.faction];
      if (fac) {
        if (cmd.on) fac.autoDrive = true;
        else if (!world.units.some((u) => u.alive && u.faction === ship.faction && u.autoDrive && u.id !== ship.id)) {
          fac.autoDrive = false;
        }
      }
      return { ok: true, message: cmd.on ? 'Autodrive is on.' : 'Autodrive is off.' };
    }
    case 'allGod': {
      let n = 0;
      for (const u of world.units) {
        if (!u.alive || u.faction !== ship.faction || u.kind === 'soldier') continue;
        u.godMode = cmd.on;
        if (cmd.on) u.angel = false;
        n++;
      }
      return {
        ok: true,
        message: cmd.on
          ? n
            ? `God mode is on for your whole team (${n} units).`
            : 'No teammates to give god mode to.'
          : n
            ? `God mode is off for your whole team (${n} units).`
            : 'No teammates to update.',
      };
    }
    case 'allAutodrive': {
      const fac = world.factions[ship.faction];
      if (fac) fac.autoDrive = cmd.on;
      let n = 0;
      for (const u of world.units) {
        if (!u.alive || u.faction !== ship.faction || u.kind === 'soldier') continue;
        u.autoDrive = cmd.on;
        n++;
      }
      return {
        ok: true,
        message: cmd.on
          ? n
            ? `Autodrive is on for your whole team (${n} units).`
            : 'No teammates to put on autodrive.'
          : n
            ? `Autodrive is off for your whole team (${n} units).`
            : 'No teammates to update.',
      };
    }
    case 'allNuke': {
      // Each living controllable teammate fires its own nuke salvo at enemies.
      let ships = 0;
      let hits = 0;
      for (const u of world.units) {
        if (!u.alive || u.faction !== ship.faction || u.kind === 'soldier') continue;
        if (u.isEscort) continue;
        const left = Math.max(0, u.nukeReadyAt - world.time);
        if (left > 0) continue;
        const n = launchNukeAll(world, u);
        if (n > 0) {
          ships++;
          hits += n;
        }
      }
      if (!ships) {
        return {
          ok: false,
          message: 'Nobody on your team could fire a nuke right now.',
        };
      }
      return {
        ok: true,
        message: `${ships} teammate${ships === 1 ? '' : 's'} launched nukes covering ${hits} targets.`,
      };
    }
    case 'speed':
      ship.cmdSpeed = cmd.v;
      return { ok: true, message: 'Speed set to ' + cmd.v + 'x.' };
    case 'size': {
      ship.cmdSize = cmd.v;
      // Growing the hull can put the bow on the beach — re-seat in open water.
      if (ship.branch === 'sea' && !ship.ghost) {
        const scale = Math.max(0.35, cmd.v);
        const margin = Math.max(14, UNIT_STATS[ship.kind].radius * scale * 0.55);
        const spot = safeSpot(world, 'sea', ship.x, ship.y, UNIT_STATS[ship.kind].radius + 12, margin);
        ship.x = spot.x;
        ship.y = spot.y;
      }
      return { ok: true, message: 'Size set to ' + cmd.v + 'x.' };
    }
    case 'tp': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      teleportUnit(world, ship, cmd.x, cmd.y);
      return { ok: true, message: 'Warped to that spot.' };
    }
    case 'tpLeader': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      const lead = findLeaderFlagship(world, ship.id);
      if (!lead) return { ok: false, message: "Couldn't find a leader to warp near." };
      if (lead.id === ship.id) return { ok: false, message: "You're already in the lead." };
      const a = lead.angle + Math.PI;
      teleportUnit(world, ship, lead.x + Math.cos(a) * 200, lead.y + Math.sin(a) * 200);
      return { ok: true, message: 'Warped near ' + lead.name + '.' };
    }
    case 'tpHere': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      const targets = world.units.filter((u) => u.id !== ship.id && u.alive && !u.isEscort);
      if (!targets.length) return { ok: false, message: 'There are no units to pull over.' };
      const spots = ringSpots(world, ship, targets);
      for (let i = 0; i < targets.length; i++) teleportUnit(world, targets[i]!, spots[i]!.x, spots[i]!.y);
      return { ok: true, message: 'Pulled ' + targets.length + ' units to you.' };
    }
    case 'tpHereNamed': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      const target = findNamedUnit(world, ship.id, cmd.name);
      if (!target) return { ok: false, message: "Couldn't find a unit named " + cmd.name + '.' };
      const spots = ringSpots(world, ship, [target]);
      teleportUnit(world, target, spots[0]!.x, spots[0]!.y);
      return { ok: true, message: 'Pulled ' + target.name + ' over to you.' };
    }
    case 'magnet':
      ship.cmdMagnet = cmd.on;
      return { ok: true, message: cmd.on ? 'Supply magnet is on.' : 'Supply magnet is off.' };
    case 'freeze': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      let n = 0;
      for (const u of world.units) {
        if (!u.alive || u.isEscort) continue;
        if (sparedByOwner(world, ship.id, u)) continue;
        if (u.faction === ship.faction) continue;
        u.freezeTimer = FREEZE_SECONDS;
        n++;
      }
      return {
        ok: true,
        message: n > 0 ? 'Enemies are frozen for 10 seconds.' : 'No enemies to freeze.',
      };
    }
    case 'fleet':
      ship.fleetOn = cmd.on;
      if (!cmd.on) world.escorts = world.escorts.filter((e) => e.ownerId !== ship.id);
      return { ok: true, message: cmd.on ? 'Your escort fleet is on.' : 'Your escort fleet is off.' };
    case 'weather': {
      world.weather = cmd.kind;
      world.whirlpools = cmd.kind === 'whirlpool' ? spawnWhirlpools(world, ship) : [];
      return {
        ok: true,
        message:
          cmd.kind === 'calm'
            ? 'The seas are calm.'
            : cmd.kind === 'storm'
              ? 'A storm is rolling in.'
              : 'Whirlpools are up.',
      };
    }
    case 'nuke': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      const left = Math.max(0, ship.nukeReadyAt - world.time);
      if (left > 0) return { ok: false, message: 'Nuke is ready in ' + Math.ceil(left) + 's.' };
      const n = launchNukeAll(world, ship);
      if (!n) return { ok: false, message: 'No enemies in range.' };
      return { ok: true, message: 'Nuke hit ' + n + ' targets.' };
    }
    case 'mines': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      const left = Math.max(0, ship.mineReadyAt - world.time);
      if (left > 0) return { ok: false, message: 'Mines are ready in ' + Math.ceil(left) + 's.' };
      if (ship.branch !== 'sea' && ship.branch !== 'air') {
        /* tanks can still drop at feet */
      }
      const n = dropMines(world, ship, cmd.n);
      return {
        ok: true,
        message: n ? 'Laid ' + n + ' mines.' : "Couldn't find clear water for mines.",
      };
    }
    case 'minesClear': {
      const before = world.mines.length;
      world.mines = world.mines.filter((m) => m.ownerId !== ship.id);
      const n = before - world.mines.length;
      return { ok: true, message: n ? 'Cleared ' + n + ' mines.' : 'No mines to clear.' };
    }
    case 'swap':
    case 'swapNamed': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      const left = Math.max(0, ship.swapReadyAt - world.time);
      if (left > 0) return { ok: false, message: 'Swap is ready in ' + Math.ceil(left) + 's.' };
      const target =
        cmd.k === 'swapNamed' ? findNamedUnit(world, ship.id, cmd.name) : findSwapTarget(world, ship);
      if (!target) return { ok: false, message: 'No unit nearby to swap with.' };
      const ax = ship.x;
      const ay = ship.y;
      const bx = target.x;
      const by = target.y;
      teleportUnit(world, ship, bx, by, true);
      teleportUnit(world, target, ax, ay, true);
      ship.swapReadyAt = world.time + SWAP_COOLDOWN;
      return { ok: true, message: 'Swapped places with ' + target.name + '.' };
    }
    case 'wind': {
      if (!WIND_CHOICES.includes(cmd.w as WindChoice)) return { ok: false, message: "That wind setting isn't valid." };
      const w = world.wind;
      const choice = cmd.w as WindChoice;
      if (choice === 'flip') {
        w.targetAngle = w.targetAngle + Math.PI;
        w.fast = 6;
      } else if (choice === 'calm') {
        w.strengthOverride = WIND_CALM;
      } else if (choice === 'gale') {
        w.strengthOverride = WIND_GALE;
      } else if (choice === 'auto') {
        w.strengthOverride = undefined;
      } else {
        w.targetAngle = WIND_HEADINGS[choice]!;
        w.fast = 6;
      }
      if (choice !== 'calm' && choice !== 'gale') w.shiftTimer = 75;
      return { ok: true, message: 'Wind updated.' };
    }
    case 'guns': {
      if (cmd.n <= 0) {
        ship.gunsOverride = 0;
        return { ok: true, message: 'Guns are back to the default salvo.' };
      }
      ship.gunsOverride = Math.max(1, Math.min(20, cmd.n));
      return { ok: true, message: 'Firing ' + ship.gunsOverride + ' rounds per salvo.' };
    }
    case 'boss': {
      if (!cmd.on) {
        return dismissBoss(world)
          ? { ok: true, message: 'Boss group cleared.' }
          : { ok: false, message: 'There is no boss group out.' };
      }
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      spawnBoss(world, rng, ship);
      return { ok: true, message: 'Boss group is on the way.' };
    }
    case 'icbm': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      if (cmd.island) return launchIslandIcbm(world, ship, cmd.targetId);
      const target = world.units.find((u) => u.id === cmd.targetId && u.alive);
      if (!target) {
        // Typed /icbm <id>: if no unit has that id, try it as an island id.
        const t = world.territories[cmd.targetId];
        if (t && isLandKind(t.kind)) return launchIslandIcbm(world, ship, cmd.targetId);
        return { ok: false, message: 'No valid lock.' };
      }
      if (sparedByOwner(world, ship.id, target)) return { ok: false, message: 'That target is spared.' };
      if (target.faction === ship.faction) {
        return { ok: false, message: 'That is one of yours, so the strike will not lock on.' };
      }
      spawnIcbm(world, ship, target.x, target.y, target.id, ICBM_BLAST);
      return { ok: true, message: 'ICBM launched.' };
    }
    case 'icbmStock': {
      const fac = world.factions[ship.faction];
      if (fac) {
        fac.icbmStock = Math.max(0, Math.floor(cmd.n));
        fac.icbmGod = !!cmd.god;
      }
      return { ok: true, message: '' };
    }
    case 'icbmAutoAck': {
      const fac = world.factions[ship.faction];
      if (fac && (fac.icbmAutoUsed || 0) > 0) fac.icbmAutoUsed = (fac.icbmAutoUsed || 0) - 1;
      return { ok: true, message: '' };
    }
    case 'respawnHome': {
      const res = applyRespawnHome(world, rng, ship);
      if (res.message && (ship.faction === world.playerFaction || !res.ok)) {
        world.message = res.message;
        world.messageT = 3;
      }
      return res;
    }
    case 'spawnAt': {
      const res = applySpawnAt(world, rng, ship, cmd.territoryId);
      if (ship.faction === world.playerFaction || !res.ok) {
        world.message = res.message;
        world.messageT = res.ok ? 3 : 2.4;
      }
      return res;
    }
    case 'capture': {
      if (!afloat) return { ok: false, message: 'You need a unit nearby to claim land.' };
      const ok = applyCapture(world, rng, cmd.territoryId, ship.faction);
      if (!ok) {
        return {
          ok: false,
          message:
            'That island is not ready to claim yet. Clear every enemy soldier and keep a unit on or next to it.',
        };
      }
      return { ok: true, message: world.message || 'Territory claimed.' };
    }
    case 'growLand': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      const res = applyGrowLand(world, ship.faction, cmd.territoryId, cmd.x, cmd.y);
      if (res.ok && res.message) {
        world.message = res.message;
        world.messageT = 3.5;
      }
      return res;
    }
    case 'newIsland': {
      if (!afloat) return { ok: false, message: 'You need a unit for that.' };
      const res = applyNewIsland(world, rng, ship.faction, cmd.x, cmd.y);
      if (res.ok && res.message) {
        world.message = res.message;
        world.messageT = 3.5;
      }
      return { ok: res.ok, message: res.message };
    }
  }
}

void DT;
void MINE_ARM;
