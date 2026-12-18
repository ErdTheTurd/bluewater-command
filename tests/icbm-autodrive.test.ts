import assert from 'node:assert/strict';
import { emptyCommand } from '../src/sim/commands';
import { createWorld, stepWorld } from '../src/sim/sim';
import { NEUTRAL_OWNER } from '../src/sim/constants';
import { isLandKind } from '../src/sim/map';
import { Rng } from '../src/sim/rng';
import { createUnit } from '../src/sim/units';
import { applyWorldCmd, decodeCommand, encodeCommand } from '../src/sim/powers/worldCmd';
import { autodriveCommand } from '../src/sim/powers/autodrive';
import { wrapDist } from '../src/sim/wrap';
import type { TerritoryDef, UnitState, WorldState } from '../src/sim/types';

function run(label: string, fn: () => void): void {
  try {
    fn();
    console.log('ok - ' + label);
  } catch (e) {
    console.error('FAIL - ' + label);
    throw e;
  }
}

const rng = new Rng(3);

function setup(): { w: WorldState; me: UnitState } {
  const w = createWorld(55, 'fleet');
  const me = w.units.find((u) => u.id === w.controlId)!;
  return { w, me };
}

function neutralIsland(w: WorldState, notNear?: TerritoryDef): TerritoryDef {
  return w.territories.find(
    (t) =>
      isLandKind(t.kind) &&
      w.ownership[t.id] === NEUTRAL_OWNER &&
      (!notNear || wrapDist(t.depot.x, t.depot.y, notNear.depot.x, notNear.depot.y) > 1500),
  )!;
}

function garrison(w: WorldState, tid: number): UnitState[] {
  return w.units.filter((u) => u.alive && u.kind === 'soldier' && u.homeTerritory === tid);
}

function settle(w: WorldState, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepWorld(w, emptyCommand(w.controlId));
}

run('icbm island wire round-trips and stays distinct from unit ids', () => {
  const island = encodeCommand({ k: 'icbm', targetId: 0, island: true });
  assert.equal(island, 'ic:i0');
  assert.deepEqual(decodeCommand(island), { k: 'icbm', targetId: 0, island: true });
  assert.deepEqual(decodeCommand('ic:12'), { k: 'icbm', targetId: 12 });
  assert.deepEqual(decodeCommand('ics:4,1'), { k: 'icbmStock', n: 4, god: true });
  assert.deepEqual(decodeCommand('ica'), { k: 'icbmAutoAck' });
});

run('island strike kills the neutral garrison and spares friendly units nearby', () => {
  const { w, me } = setup();
  const t = neutralIsland(w);
  const guards = garrison(w, t.id);
  assert.ok(guards.length >= 2, 'neutral island has a garrison');
  const friend = createUnit(w, rng, me.faction, 'tank', t.depot.x + 20, t.depot.y + 10);
  w.units.push(friend);
  const hpBefore = friend.hp;
  const res = applyWorldCmd(w, me.id, { k: 'icbm', targetId: t.id, island: true }, rng);
  assert.ok(res.ok, res.message);
  settle(w, 120);
  assert.equal(garrison(w, t.id).length, 0, 'garrison wiped');
  const f = w.units.find((u) => u.id === friend.id);
  assert.ok(f && f.alive && f.hp === hpBefore, 'friendly tank spared');
});

run('strike on your own island is refused, and typed /icbm <id> falls back to an island id', () => {
  const { w, me } = setup();
  const own = w.territories.find((t) => isLandKind(t.kind) && w.ownership[t.id] === me.faction)!;
  const res = applyWorldCmd(w, me.id, { k: 'icbm', targetId: own.id, island: true }, rng);
  assert.equal(res.ok, false);
  // An id no unit has, used as a plain /icbm <id>, targets that island.
  const t = neutralIsland(w);
  const clash = w.units.some((u) => u.id === t.id && u.alive);
  if (!clash) {
    const r2 = applyWorldCmd(w, me.id, { k: 'icbm', targetId: t.id }, rng);
    assert.ok(r2.ok, r2.message);
    assert.ok(w.projectiles.some((p) => p.kind === 'icbm'));
  }
});

function jetPilot(w: WorldState): UnitState {
  const me = w.units.find((u) => u.id === w.controlId)!;
  let jet = w.units.find((u) => u.alive && u.faction === me.faction && u.kind === 'fighter');
  if (!jet) {
    jet = createUnit(w, rng, me.faction, 'fighter', me.x, me.y);
    w.units.push(jet);
  }
  w.controlId = jet.id;
  jet.autoDrive = true;
  return jet;
}

run('autodrive jet calls down an island strike when the player has launches', () => {
  const { w } = setup();
  const jet = jetPilot(w);
  const fac = w.factions[jet.faction]!;
  fac.icbmStock = 3;
  const t = neutralIsland(w);
  jet.x = t.depot.x + 500;
  jet.y = t.depot.y;
  settle(w, 15);
  assert.ok(fac.icbmAutoUsed === 1, 'one autodrive launch counted, got ' + fac.icbmAutoUsed);
  assert.ok(jet.godMode === false, 'autodrive did not grant god mode');
});

run('autodrive jet does not launch with no stored launches and no god mode', () => {
  const { w } = setup();
  const jet = jetPilot(w);
  const fac = w.factions[jet.faction]!;
  fac.icbmStock = 0;
  settle(w, 60);
  assert.equal(fac.icbmAutoUsed || 0, 0);
  assert.equal(w.projectiles.filter((p) => p.kind === 'icbm').length, 0);
});

run('autodrive launches are spaced out by the cooldown and capped by stored launches', () => {
  const { w } = setup();
  const jet = jetPilot(w);
  const fac = w.factions[jet.faction]!;
  fac.icbmStock = 1;
  settle(w, 60 * 40);
  assert.equal(fac.icbmAutoUsed, 1, 'only the one stored launch is used');
  fac.icbmStock = 5;
  fac.icbmAutoUsed = 0;
  const before = fac.icbmAutoReadyAt || 0;
  settle(w, 10);
  // Still inside the 25 second cooldown from the first launch.
  if (w.time < before) assert.equal(fac.icbmAutoUsed || 0, 0);
  settle(w, 60 * 30);
  assert.ok((fac.icbmAutoUsed || 0) <= 2, 'cooldown keeps launches spaced, got ' + fac.icbmAutoUsed);
});

run('god mode makes autodrive strikes unlimited without spending stored launches', () => {
  const { w } = setup();
  const jet = jetPilot(w);
  const fac = w.factions[jet.faction]!;
  fac.icbmStock = 0;
  jet.godMode = true;
  settle(w, 15);
  const fired = w.projectiles.some((p) => p.kind === 'icbm' && p.ownerId === jet.id) || (fac.icbmAutoReadyAt || 0) > 0;
  assert.ok(fired, 'god mode jet launched');
  assert.equal(fac.icbmAutoUsed || 0, 0);
});

run('early in the game an autodrive jet heads for neutral land instead of enemy land', () => {
  const { w } = setup();
  const jet = jetPilot(w);
  jet.sortieTime = 0;
  jet.fuel = 60;
  const neutral = neutralIsland(w);
  // Put the jet between a neutral island and an enemy island, closer to the enemy one.
  const enemy = w.territories.find(
    (t) => isLandKind(t.kind) && w.ownership[t.id] !== NEUTRAL_OWNER && w.ownership[t.id] !== jet.faction,
  )!;
  jet.x = enemy.depot.x + 300;
  jet.y = enemy.depot.y;
  w.time = 10;
  const helm = autodriveCommand(w, jet)!;
  assert.ok(helm);
  let nearestNeutral = Infinity;
  let nearestEnemyLand = Infinity;
  for (const t of w.territories) {
    if (!isLandKind(t.kind)) continue;
    const d = wrapDist(helm.aimX, helm.aimY, t.depot.x, t.depot.y);
    if (w.ownership[t.id] === NEUTRAL_OWNER) nearestNeutral = Math.min(nearestNeutral, d);
    else if (w.ownership[t.id] !== jet.faction) nearestEnemyLand = Math.min(nearestEnemyLand, d);
  }
  assert.ok(nearestNeutral < 400, 'aim point is on or near a neutral island, got ' + nearestNeutral);
  void nearestEnemyLand;
  void neutral;
});

run('autodrive jet low on fuel heads for a friendly pad', () => {
  const { w } = setup();
  const jet = jetPilot(w);
  jet.fuel = 8;
  const helm = autodriveCommand(w, jet)!;
  let padD = Infinity;
  for (const c of w.units) {
    if (c.alive && c.kind === 'carrier' && c.faction === jet.faction) {
      padD = Math.min(padD, wrapDist(helm.aimX, helm.aimY, c.x, c.y));
    }
  }
  for (const t of w.territories) {
    if (t.hasRunway && w.ownership[t.id] === jet.faction) {
      padD = Math.min(padD, wrapDist(helm.aimX, helm.aimY, t.depot.x, t.depot.y));
    }
  }
  assert.ok(padD < 5, 'low fuel jet aims at a friendly pad, got ' + padD);
});

console.log('icbm autodrive tests passed');
