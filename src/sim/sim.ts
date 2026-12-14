import {
  DIFFICULTIES,
  DT,
  FACTION_COLORS,
  FACTION_INK,
  FACTION_NAMES,
  INCOME_INTERVAL,
  MAP_H,
  MAP_W,
  TICK_HZ,
  UNIT_STATS,
  WIN_SHARE,
} from './constants';
import { clampCommand, emptyCommand } from './commands';
import { buildTheater, isLandKind } from './map';
import { dist } from './math';
import { Rng } from './rng';
import { tickAi } from './ai';
import { checkVictory, countOwned, tickTerritory } from './territory';
import {
  applyUnitCommand,
  createUnit,
  cycleControl,
  friendlyUnits,
  tryFire,
} from './units';
import type {
  DifficultyId,
  FactionId,
  UnitCommand,
  UnitKind,
  WorldConfig,
  WorldState,
} from './types';

export { TICK_HZ, DT, MAP_W, MAP_H };

export function createWorld(
  seed: number,
  difficulty: DifficultyId = 'fleet',
): WorldState {
  const diff = DIFFICULTIES[difficulty];
  const rivals = diff.rivalCount;
  const config: WorldConfig = {
    seed,
    difficulty,
    rivalCount: rivals,
    winShare: WIN_SHARE,
    mapWidth: MAP_W,
    mapHeight: MAP_H,
  };

  const rng = new Rng(seed);
  const territories = buildTheater();
  const factionCount = rivals + 1;

  const factions = [];
  for (let i = 0; i < factionCount; i++) {
    factions.push({
      id: i as FactionId,
      name: FACTION_NAMES[i]!,
      color: FACTION_COLORS[i]!,
      ink: FACTION_INK[i]!,
      treasury: 80 + rng.int(0, 40),
      alive: true,
      isPlayer: i === 0,
    });
  }

  // Assign starting territories — each hub claims itself + neighbors, rest → nearest hub
  const ownership = new Array<FactionId>(territories.length);
  for (let i = 0; i < territories.length; i++) ownership[i] = 0;
  const hubs = pickStartingHubs(territories.length, factionCount, rng);
  const claimed = new Set<number>();
  for (let f = 0; f < factionCount; f++) {
    const hub = hubs[f]!;
    ownership[hub] = f as FactionId;
    claimed.add(hub);
    for (const n of territories[hub]!.neighbors) {
      if (claimed.has(n)) continue;
      if (rng.chance(0.75)) {
        ownership[n] = f as FactionId;
        claimed.add(n);
      }
    }
  }
  for (let i = 0; i < territories.length; i++) {
    if (claimed.has(i)) continue;
    let bestF = 0 as FactionId;
    let bestD = Infinity;
    const cx =
      territories[i]!.poly.reduce((s, p) => s + p.x, 0) / territories[i]!.poly.length;
    const cy =
      territories[i]!.poly.reduce((s, p) => s + p.y, 0) / territories[i]!.poly.length;
    for (let f = 0; f < factionCount; f++) {
      const h = territories[hubs[f]!]!;
      const hx = h.poly.reduce((s, p) => s + p.x, 0) / h.poly.length;
      const hy = h.poly.reduce((s, p) => s + p.y, 0) / h.poly.length;
      const d = Math.hypot(cx - hx, cy - hy);
      if (d < bestD) {
        bestD = d;
        bestF = f as FactionId;
      }
    }
    ownership[i] = bestF;
  }
  for (let f = 0; f < factionCount; f++) {
    ensureStarterAssets(territories, ownership, f as FactionId, rng);
  }

  const world: WorldState = {
    config,
    tick: 0,
    time: 0,
    phase: 'playing',
    rngSeed: rng.seed(),
    nextId: 1,
    factions,
    territories,
    ownership,
    captures: [],
    units: [],
    projectiles: [],
    effects: [],
    events: [],
    playerFaction: 0,
    controlId: 0,
    strategicView: false,
    winner: null,
    incomeTimer: INCOME_INTERVAL * 0.5,
    message: 'Theater open — seize ports and islands',
    messageT: 4,
  };

  // Spawn starting fleets
  for (let f = 0; f < factionCount; f++) {
    spawnStartingForce(world, rng, f as FactionId);
  }

  const playerUnits = friendlyUnits(world, 0);
  world.controlId = playerUnits[0]?.id ?? 0;
  world.rngSeed = rng.seed();
  return world;
}

function pickStartingHubs(n: number, factions: number, rng: Rng): number[] {
  // Prefer ports as hubs
  const ports = [1, 6, 9, 13, 16, 19].filter((i) => i < n);
  const hubs: number[] = [];
  const pool = ports.length >= factions ? [...ports] : [...Array(n).keys()];
  while (hubs.length < factions && pool.length) {
    const idx = rng.int(0, pool.length - 1);
    hubs.push(pool.splice(idx, 1)[0]!);
  }
  return hubs;
}

function ensureStarterAssets(
  territories: WorldState['territories'],
  ownership: FactionId[],
  f: FactionId,
  rng: Rng,
): void {
  const hasPort = territories.some((t) => t.kind === 'port' && ownership[t.id] === f);
  const hasLand = territories.some((t) => isLandKind(t.kind) && ownership[t.id] === f);
  if (!hasPort) {
    const port = territories.find((t) => t.kind === 'port' && ownership[t.id] !== f);
    if (port) ownership[port.id] = f;
  }
  if (!hasLand) {
    const land = territories.find((t) => t.kind === 'land' && ownership[t.id] !== f);
    if (land) ownership[land.id] = f;
  }
  void rng;
}

function spawnStartingForce(world: WorldState, rng: Rng, faction: FactionId): void {
  const ports = world.territories.filter(
    (t) => t.kind === 'port' && world.ownership[t.id] === faction,
  );
  const airs = world.territories.filter(
    (t) => t.kind === 'airbase' && world.ownership[t.id] === faction,
  );
  const lands = world.territories.filter(
    (t) => isLandKind(t.kind) && world.ownership[t.id] === faction,
  );
  const port = ports[0] ?? lands[0];
  if (!port) return;

  const seaKinds: UnitKind[] =
    faction === 0
      ? ['destroyer', 'frigate', 'frigate', 'cruiser', 'amphib']
      : ['destroyer', 'frigate', 'frigate', 'amphib'];
  if (rng.chance(0.4)) seaKinds.push('carrier');

  for (const kind of seaKinds) {
    const u = createUnit(
      world,
      rng,
      faction,
      kind,
      port.depot.x + rng.range(-80, 80),
      port.depot.y + rng.range(40, 140),
      rng.range(0, Math.PI * 2),
    );
    world.units.push(u);
  }

  const air = airs[0];
  const fighterCount = faction === 0 ? 2 : 1;
  if (air) {
    for (let i = 0; i < fighterCount; i++) {
      world.units.push(
        createUnit(
          world,
          rng,
          faction,
          'fighter',
          air.depot.x + rng.range(-40, 40),
          air.depot.y + rng.range(-60, -20),
          -Math.PI / 2,
        ),
      );
    }
  }

  const tankCount = faction === 0 ? 3 : 2;
  const landDepot = lands.find((t) => t.kind === 'land') ?? lands[0] ?? port;
  for (let i = 0; i < tankCount; i++) {
    world.units.push(
      createUnit(
        world,
        rng,
        faction,
        'tank',
        landDepot.depot.x + rng.range(-50, 50),
        landDepot.depot.y + rng.range(-50, 50),
        rng.range(0, Math.PI * 2),
      ),
    );
  }
}

/** Restore RNG from world seed field for deterministic stepping. */
export function rngFromWorld(world: WorldState): Rng {
  return new Rng(world.rngSeed);
}

export function stepWorld(world: WorldState, playerCmd: UnitCommand | null): void {
  if (world.phase !== 'playing') return;

  const rng = new Rng(world.rngSeed);
  world.events.length = 0;

  // Player jump / control
  let cmd = playerCmd ? clampCommand(playerCmd) : emptyCommand(world.controlId);
  if (cmd.jumpNext) {
    world.controlId = cycleControl(world, world.playerFaction, world.controlId, 1);
    world.events.push({
      type: 'jump',
      x: 0,
      y: 0,
      unitId: world.controlId,
      faction: world.playerFaction,
    });
    const u = world.units.find((x) => x.id === world.controlId);
    if (u) {
      u.controlLock = 0.15;
      world.message = `Now commanding ${u.name}`;
      world.messageT = 2;
    }
  } else if (cmd.jumpPrev) {
    world.controlId = cycleControl(world, world.playerFaction, world.controlId, -1);
    world.events.push({
      type: 'jump',
      x: 0,
      y: 0,
      unitId: world.controlId,
      faction: world.playerFaction,
    });
    const u = world.units.find((x) => x.id === world.controlId);
    if (u) {
      u.controlLock = 0.15;
      world.message = `Now commanding ${u.name}`;
      world.messageT = 2;
    }
  } else if (cmd.jumpId > 0) {
    const target = world.units.find(
      (u) => u.id === cmd.jumpId && u.alive && u.faction === world.playerFaction,
    );
    if (target) {
      world.controlId = target.id;
      target.controlLock = 0.15;
      world.events.push({
        type: 'jump',
        x: target.x,
        y: target.y,
        unitId: target.id,
        faction: world.playerFaction,
      });
      world.message = `Now commanding ${target.name}`;
      world.messageT = 2;
    }
  }

  // Ensure control is valid
  const controlled = world.units.find((u) => u.id === world.controlId && u.alive);
  if (!controlled) {
    world.controlId = cycleControl(world, world.playerFaction, 0, 1);
  }

  const playerUnit = world.units.find((u) => u.id === world.controlId && u.alive);
  if (playerUnit) {
    cmd = { ...cmd, unitId: playerUnit.id };
    applyUnitCommand(world, playerUnit, cmd);
    if (cmd.fire) tryFire(world, playerUnit, cmd.aimX, cmd.aimY);
    // Wake / contrail FX
    spawnMotionFx(world, playerUnit);
  }

  tickAi(world, rng, (u, c) => {
    applyUnitCommand(world, u, c);
    spawnMotionFx(world, u);
  });

  tickProjectiles(world, rng);
  tickEffects(world);
  tickTerritory(world, rng);
  checkVictory(world);

  if (world.messageT > 0) world.messageT -= DT;

  world.tick++;
  world.time += DT;
  world.rngSeed = rng.seed();
}

function spawnMotionFx(world: WorldState, u: import('./types').UnitState): void {
  const sp = Math.hypot(u.vx, u.vy);
  if (u.branch === 'sea' && sp > 20 && world.tick % 3 === (u.id % 3)) {
    world.effects.push({
      id: world.nextId++,
      kind: 'wake',
      x: u.x - Math.cos(u.angle) * 22,
      y: u.y - Math.sin(u.angle) * 22,
      angle: u.angle,
      life: 1.6,
      maxLife: 1.6,
      scale: 1 + sp / 100,
      faction: u.faction,
    });
  }
  if (u.branch === 'air' && world.tick % 2 === (u.id % 2)) {
    world.effects.push({
      id: world.nextId++,
      kind: 'contrail',
      x: u.x - Math.cos(u.angle) * 14,
      y: u.y - Math.sin(u.angle) * 14,
      angle: u.angle,
      life: 1.1,
      maxLife: 1.1,
      scale: 1.15,
      faction: u.faction,
    });
  }
}

function tickProjectiles(world: WorldState, rng: Rng): void {
  for (const p of world.projectiles) {
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    p.life -= DT;
    if (p.life <= 0) {
      world.effects.push({
        id: world.nextId++,
        kind: 'splash',
        x: p.x,
        y: p.y,
        angle: 0,
        life: 0.55,
        maxLife: 0.55,
        scale: 1.35,
        faction: p.faction,
      });
      continue;
    }

    for (const u of world.units) {
      if (!u.alive || u.faction === p.faction) continue;
      const r = UNIT_STATS[u.kind].radius + 6;
      if (dist(p.x, p.y, u.x, u.y) < r) {
        u.hp -= p.damage;
        p.life = 0;
        world.effects.push({
          id: world.nextId++,
          kind: 'hit',
          x: u.x,
          y: u.y,
          angle: 0,
          life: 0.25,
          maxLife: 0.25,
          scale: 1.2,
          faction: p.faction,
        });
        world.events.push({
          type: 'hit',
          x: u.x,
          y: u.y,
          unitId: u.id,
          otherId: p.ownerId,
          faction: p.faction,
          value: p.damage,
        });
        if (u.hp <= 0) {
          u.alive = false;
          u.hp = 0;
          world.effects.push({
            id: world.nextId++,
            kind: 'smoke',
            x: u.x,
            y: u.y,
            angle: 0,
            life: 2.5,
            maxLife: 2.5,
            scale: 2,
            faction: u.faction,
          });
          world.effects.push({
            id: world.nextId++,
            kind: 'scorch',
            x: u.x,
            y: u.y,
            angle: rng.range(0, Math.PI * 2),
            life: 12,
            maxLife: 12,
            scale: 1.5,
            faction: u.faction,
          });
          world.events.push({
            type: 'kill',
            x: u.x,
            y: u.y,
            unitId: u.id,
            otherId: p.ownerId,
            faction: p.faction,
          });
          const killer = world.units.find((x) => x.id === p.ownerId);
          const victimName = u.name;
          if (killer && killer.faction === world.playerFaction) {
            world.message = `${victimName} destroyed`;
            world.messageT = 2.5;
          }
        }
        break;
      }
    }
  }
  world.projectiles = world.projectiles.filter((p) => p.life > 0);
  world.units = world.units.filter((u) => u.alive || world.tick % 120 !== 0);
  // Keep dead units briefly? Filter dead for gameplay cleanliness
  world.units = world.units.filter((u) => u.alive);
}

function tickEffects(world: WorldState): void {
  for (const e of world.effects) {
    e.life -= DT;
  }
  world.effects = world.effects.filter((e) => e.life > 0);
}

export function getControlled(world: WorldState) {
  return world.units.find((u) => u.id === world.controlId && u.alive) ?? null;
}

export function territoryShare(world: WorldState, faction: FactionId): number {
  return countOwned(world, faction) / Math.max(1, world.territories.length);
}

export function summarizeFactions(world: WorldState) {
  return world.factions.map((f) => ({
    id: f.id,
    name: f.name,
    color: f.color,
    treasury: f.treasury,
    territories: countOwned(world, f.id),
    units: world.units.filter((u) => u.alive && u.faction === f.id).length,
    alive: f.alive,
    isPlayer: f.isPlayer,
  }));
}
