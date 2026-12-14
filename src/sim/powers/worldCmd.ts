/**
 * Deterministic world commands. Offline: apply immediately.
 * Online (later): host applies; clients send encodeCommand wire text.
 */
import { DT, MAP_H, MAP_W, UNIT_STATS } from '../constants';
import { dist } from '../math';
import { landAt } from '../map';
import type { Rng } from '../rng';
import { createUnit, findSpawn, validSpot } from '../units';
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
import { countOwned } from '../territory';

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
    case 'speed':
      return 'sp:' + c.v;
    case 'size':
      return 'sz:' + c.v;
    case 'icbm':
      return 'ic:' + (c.targetId | 0);
  }
}

export function decodeCommand(raw: unknown): WorldCmd | null {
  if (typeof raw !== 'string' || raw.length > 80) return null;
  const cut = raw.indexOf(':');
  const head = cut < 0 ? raw : raw.slice(0, cut);
  const arg = cut < 0 ? '' : raw.slice(cut + 1);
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
      x: Math.max(80, Math.min(MAP_W - 80, x)),
      y: Math.max(80, Math.min(MAP_H - 80, y)),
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
    const id = Number(arg);
    if (!Number.isInteger(id) || id < 1) return null;
    return { k: 'icbm', targetId: id };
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

/** Spiral-search for valid terrain for a branch. */
export function safeSpot(
  world: WorldState,
  branch: UnitState['branch'],
  x: number,
  y: number,
  pad = 40,
): { x: number; y: number } {
  if (validSpot(world, branch, x, y)) return { x, y };
  const step = 28;
  for (let ring = 1; ring <= 40; ring++) {
    const R = ring * step;
    const slots = Math.max(8, Math.ceil((Math.PI * 2 * R) / step));
    for (let k = 0; k < slots; k++) {
      const a = (k / slots) * Math.PI * 2 + ring * 0.618;
      const cx = x + Math.cos(a) * R;
      const cy = y + Math.sin(a) * R;
      if (validSpot(world, branch, cx, cy)) return { x: cx, y: cy };
    }
  }
  return { x: Math.max(pad, Math.min(MAP_W - pad, x)), y: Math.max(pad, Math.min(MAP_H - pad, y)) };
}

function teleportUnit(
  world: WorldState,
  u: UnitState,
  x: number,
  y: number,
  keepMomentum = false,
): void {
  queueRing(world, u.x, u.y, u.id, false);
  const spot = safeSpot(world, u.branch, x, y, UNIT_STATS[u.kind].radius + 12);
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
      e.x = p.x;
      e.y = p.y;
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
  world.message = 'Hostile strike group on scope.';
  world.messageT = 3.5;
}

export function applyWorldCmd(world: WorldState, unitId: number, cmd: WorldCmd, rng: Rng): CommandOutcome {
  const ship = world.units.find((u) => u.id === unitId && u.alive);
  if (!ship) return { ok: false, message: 'No unit' };
  const afloat = ship.alive;

  switch (cmd.k) {
    case 'god':
      ship.godMode = cmd.on;
      if (cmd.on) ship.angel = false;
      return { ok: true, message: cmd.on ? 'God mode on' : 'God mode off' };
    case 'angel':
      ship.angel = cmd.on;
      if (cmd.on) {
        ship.godMode = false;
        const st = UNIT_STATS[ship.kind];
        ship.maxHp = Math.round(st.maxHp * 2.2);
        ship.hp = Math.min(ship.maxHp, Math.max(ship.hp, ship.maxHp * 0.85));
      } else {
        const st = UNIT_STATS[ship.kind];
        ship.maxHp = st.maxHp;
        ship.hp = Math.min(ship.hp, ship.maxHp);
      }
      return { ok: true, message: cmd.on ? 'Angel on' : 'Angel off' };
    case 'ghost':
      ship.ghost = cmd.on;
      return { ok: true, message: cmd.on ? 'Ghost on' : 'Ghost off' };
    case 'friendly':
      ship.friendly = cmd.on;
      return { ok: true, message: cmd.on ? 'Friendly fire off' : 'Friendly fire on' };
    case 'autodrive':
      ship.autoDrive = cmd.on;
      return { ok: true, message: cmd.on ? 'Autodrive on' : 'Autodrive off' };
    case 'speed':
      ship.cmdSpeed = cmd.v;
      return { ok: true, message: 'Speed ' + cmd.v + 'x' };
    case 'size':
      ship.cmdSize = cmd.v;
      return { ok: true, message: 'Size ' + cmd.v + 'x' };
    case 'tp': {
      if (!afloat) return { ok: false, message: 'No unit' };
      teleportUnit(world, ship, cmd.x, cmd.y);
      return { ok: true, message: 'Warped' };
    }
    case 'tpLeader': {
      if (!afloat) return { ok: false, message: 'No unit' };
      const lead = findLeaderFlagship(world, ship.id);
      if (!lead) return { ok: false, message: 'No leader' };
      if (lead.id === ship.id) return { ok: false, message: 'You hold the lead' };
      const a = lead.angle + Math.PI;
      teleportUnit(world, ship, lead.x + Math.cos(a) * 200, lead.y + Math.sin(a) * 200);
      return { ok: true, message: 'Warped near ' + lead.name };
    }
    case 'tpHere': {
      if (!afloat) return { ok: false, message: 'No unit' };
      const targets = world.units.filter((u) => u.id !== ship.id && u.alive && !u.isEscort);
      if (!targets.length) return { ok: false, message: 'No units to pull' };
      const spots = ringSpots(world, ship, targets);
      for (let i = 0; i < targets.length; i++) teleportUnit(world, targets[i]!, spots[i]!.x, spots[i]!.y);
      return { ok: true, message: 'Pulled ' + targets.length + ' units' };
    }
    case 'tpHereNamed': {
      if (!afloat) return { ok: false, message: 'No unit' };
      const target = findNamedUnit(world, ship.id, cmd.name);
      if (!target) return { ok: false, message: 'No unit named ' + cmd.name };
      const spots = ringSpots(world, ship, [target]);
      teleportUnit(world, target, spots[0]!.x, spots[0]!.y);
      return { ok: true, message: 'Pulled ' + target.name };
    }
    case 'magnet':
      ship.cmdMagnet = cmd.on;
      return { ok: true, message: cmd.on ? 'Magnet on' : 'Magnet off' };
    case 'freeze': {
      if (!afloat) return { ok: false, message: 'No unit' };
      let n = 0;
      for (const u of world.units) {
        if (!u.alive || u.isEscort) continue;
        if (sparedByOwner(world, ship.id, u)) continue;
        if (u.faction === ship.faction) continue;
        u.freezeTimer = FREEZE_SECONDS;
        n++;
      }
      return { ok: true, message: n > 0 ? 'Freeze 10 s' : 'No enemies' };
    }
    case 'fleet':
      ship.fleetOn = cmd.on;
      if (!cmd.on) world.escorts = world.escorts.filter((e) => e.ownerId !== ship.id);
      return { ok: true, message: cmd.on ? 'Fleet on' : 'Fleet off' };
    case 'weather': {
      world.weather = cmd.kind;
      world.whirlpools = cmd.kind === 'whirlpool' ? spawnWhirlpools(world, ship) : [];
      return {
        ok: true,
        message: cmd.kind === 'calm' ? 'Seas calm' : cmd.kind === 'storm' ? 'Storm set' : 'Whirlpools up',
      };
    }
    case 'nuke': {
      if (!afloat) return { ok: false, message: 'No unit' };
      const left = Math.max(0, ship.nukeReadyAt - world.time);
      if (left > 0) return { ok: false, message: 'Nuke wait ' + Math.ceil(left) + 's' };
      const n = launchNukeAll(world, ship);
      if (!n) return { ok: false, message: 'No enemies' };
      return { ok: true, message: 'Nuke out: ' + n };
    }
    case 'mines': {
      if (!afloat) return { ok: false, message: 'No unit' };
      const left = Math.max(0, ship.mineReadyAt - world.time);
      if (left > 0) return { ok: false, message: 'Mines wait ' + Math.ceil(left) + 's' };
      if (ship.branch !== 'sea' && ship.branch !== 'air') {
        /* tanks can still drop at feet */
      }
      const n = dropMines(world, ship, cmd.n);
      return { ok: true, message: n ? 'Mines laid: ' + n : 'No clear water' };
    }
    case 'minesClear': {
      const before = world.mines.length;
      world.mines = world.mines.filter((m) => m.ownerId !== ship.id);
      const n = before - world.mines.length;
      return { ok: true, message: n ? 'Cleared ' + n : 'No mines' };
    }
    case 'swap':
    case 'swapNamed': {
      if (!afloat) return { ok: false, message: 'No unit' };
      const left = Math.max(0, ship.swapReadyAt - world.time);
      if (left > 0) return { ok: false, message: 'Swap wait ' + Math.ceil(left) + 's' };
      const target =
        cmd.k === 'swapNamed' ? findNamedUnit(world, ship.id, cmd.name) : findSwapTarget(world, ship);
      if (!target) return { ok: false, message: 'No unit to swap' };
      const ax = ship.x;
      const ay = ship.y;
      const bx = target.x;
      const by = target.y;
      teleportUnit(world, ship, bx, by, true);
      teleportUnit(world, target, ax, ay, true);
      ship.swapReadyAt = world.time + SWAP_COOLDOWN;
      return { ok: true, message: 'Swapped with ' + target.name };
    }
    case 'wind': {
      if (!WIND_CHOICES.includes(cmd.w as WindChoice)) return { ok: false, message: 'Unknown wind' };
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
      return { ok: true, message: 'Wind set' };
    }
    case 'guns': {
      if (cmd.n <= 0) {
        ship.gunsOverride = 0;
        return { ok: true, message: 'Guns reset' };
      }
      ship.gunsOverride = Math.max(1, Math.min(20, cmd.n));
      return { ok: true, message: ship.gunsOverride + ' per salvo' };
    }
    case 'boss': {
      if (!cmd.on) {
        return dismissBoss(world)
          ? { ok: true, message: 'Boss clear' }
          : { ok: false, message: 'No boss' };
      }
      if (!afloat) return { ok: false, message: 'No unit' };
      spawnBoss(world, rng, ship);
      return { ok: true, message: 'Boss inbound' };
    }
    case 'icbm': {
      if (!afloat) return { ok: false, message: 'No unit' };
      const target = world.units.find((u) => u.id === cmd.targetId && u.alive);
      if (!target) return { ok: false, message: 'No lock' };
      if (sparedByOwner(world, ship.id, target)) return { ok: false, message: 'Target spared' };
      if (target.faction === ship.faction && ship.friendly) return { ok: false, message: 'Friendly' };
      world.projectiles.push({
        id: world.nextId++,
        ownerId: ship.id,
        faction: ship.faction,
        x: target.x,
        y: target.y - 500,
        vx: 0,
        vy: 320,
        life: 1.55,
        damage: 220,
        kind: 'icbm',
        homing: false,
        pathing: false,
        turnRate: 0,
        targetId: target.id,
        blast: 110,
      });
      world.effects.push({
        id: world.nextId++,
        kind: 'nuke',
        x: target.x,
        y: target.y,
        angle: 0,
        life: 1.55,
        maxLife: 1.55,
        scale: 1,
        faction: ship.faction,
      });
      return { ok: true, message: 'ICBM away' };
    }
  }
}

void DT;
void MINE_ARM;
