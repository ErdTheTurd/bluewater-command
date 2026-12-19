import assert from 'node:assert/strict';
import { commandFromTuple, commandToTuple, emptyCommand } from '../src/sim/commands';
import { ClientInterpolator } from '../src/net/clientInterp';
import { factionDisplayName, unitDisplayName } from '../src/sim/labels';
import { createWorld, queueWorldCmd, stepWorld, type RemoteHumanInput } from '../src/sim/sim';
import { encodeCommand, decodeCommand } from '../src/sim/powers/worldCmd';
import {
  CHANNEL_PREFIX,
  ROOM_CHANNEL_PREFIX,
  decodeMessage,
  encodeMessage,
  makeRoomCode,
  normalizeRoomCode,
  worldToSnapshot,
  unitToTuple,
  projectileToTuple,
  PROTOCOL_VERSION,
} from '../src/net';
import { applyDelta, applySnapshot, worldFromSnapshot } from '../src/net/apply';
import type { DeltaMsg, InputMsg } from '../src/net/protocol';

function run(label: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok — ${label}`);
  } catch (e) {
    console.error(`FAIL — ${label}`);
    throw e;
  }
}

run('channel prefix is bluewater: not torpedo:', () => {
  assert.equal(CHANNEL_PREFIX, 'bluewater:');
  assert.ok(ROOM_CHANNEL_PREFIX.startsWith('bluewater:'));
  assert.ok(!ROOM_CHANNEL_PREFIX.includes('torpedo'));
});

run('room codes normalize and generate cleanly', () => {
  assert.equal(normalizeRoomCode(' ab-12 '), 'AB12');
  const code = makeRoomCode(5);
  assert.equal(code.length, 5);
  assert.match(code, /^[A-Z0-9]+$/);
});

run('command tuple round-trip preserves order and flags', () => {
  const cmd = emptyCommand(42);
  cmd.throttle = 0.55;
  cmd.steer = -0.25;
  cmd.aimX = 1200.4;
  cmd.aimY = 800.2;
  cmd.fire = true;
  cmd.secondary = true;
  cmd.jumpNext = true;
  cmd.interact = true;
  cmd.jumpId = 99;
  const t = commandToTuple(cmd);
  assert.deepEqual(t, [42, 55, -25, 12004, 8002, 1 | 2 | 4 | 16, 99]);
  const back = commandFromTuple(t);
  assert.equal(back.unitId, 42);
  assert.ok(Math.abs(back.throttle - 0.55) < 0.01);
  assert.ok(Math.abs(back.steer - -0.25) < 0.01);
  assert.equal(back.fire, true);
  assert.equal(back.secondary, true);
  assert.equal(back.jumpNext, true);
  assert.equal(back.interact, true);
  assert.equal(back.jumpId, 99);
});

run('input messages encode with stable command order', () => {
  const a = commandToTuple({ ...emptyCommand(1), throttle: 1, fire: true });
  const b = commandToTuple({ ...emptyCommand(1), throttle: 1, fire: true });
  assert.deepEqual(a, b);
  const msg: InputMsg = {
    v: PROTOCOL_VERSION,
    kind: 'input',
    tick: 10,
    peerId: 'abc',
    cmd: a,
  };
  const raw = encodeMessage(msg);
  const decoded = decodeMessage(raw);
  assert.ok(decoded);
  assert.equal(decoded!.kind, 'input');
  if (decoded && decoded.kind === 'input') {
    assert.deepEqual(decoded.cmd, a);
    assert.equal(decoded.peerId, 'abc');
  }
});

run('worldcmd wire encode/decode round-trip', () => {
  const wire = encodeCommand({ k: 'speed', v: 2 });
  assert.equal(decodeCommand(wire)?.k, 'speed');
  const ghost = encodeCommand({ k: 'ghost', on: true });
  assert.deepEqual(decodeCommand(ghost), { k: 'ghost', on: true });
});

run('snapshot serialize then apply restores unit positions', () => {
  const world = createWorld(12345, 'fleet');
  stepWorld(world, emptyCommand(world.controlId));
  const snap = worldToSnapshot(world, [world.controlId]);
  assert.equal(snap.v, PROTOCOL_VERSION);
  assert.equal(snap.kind, 'snapshot');
  assert.ok(snap.units.length > 0);
  const client = worldFromSnapshot(snap, 0);
  assert.equal(client.tick, world.tick);
  assert.equal(client.units.length, snap.units.length);
  const hostU = world.units.find((u) => u.id === world.controlId)!;
  const clientU = client.units.find((u) => u.id === world.controlId)!;
  assert.ok(Math.abs(hostU.x - clientU.x) < 0.2);
  assert.ok(Math.abs(hostU.y - clientU.y) < 0.2);
});

run('delta apply updates units and drops removals', () => {
  const world = createWorld(99, 'patrol');
  const snap = worldToSnapshot(world);
  const client = worldFromSnapshot(snap, 0);
  const alive = world.units.filter((u) => u.alive);
  const victim = alive[alive.length - 1]!;
  const delta: DeltaMsg = {
    v: PROTOCOL_VERSION,
    kind: 'delta',
    tick: world.tick + 1,
    timeCenti: Math.round((world.time + 1 / 60) * 100),
    units: alive.filter((u) => u.id !== victim.id).map(unitToTuple),
    projectiles: world.projectiles.map(projectileToTuple),
    removedUnits: [victim.id],
  };
  applyDelta(client, delta);
  assert.equal(client.tick, world.tick + 1);
  assert.ok(!client.units.some((u) => u.id === victim.id));
});

run('applySnapshot ownership patch', () => {
  const world = createWorld(7, 'fleet');
  const snap = worldToSnapshot(world);
  snap.ownership[0] = 2;
  applySnapshot(world, snap, 0);
  assert.equal(world.ownership[0], 2);
});

run('reject wrong protocol version', () => {
  assert.equal(decodeMessage(JSON.stringify({ v: 999, kind: 'ping', t: 1 })), null);
  assert.equal(decodeMessage('not-json'), null);
});

run('peerControls resolves distinct units for humans sharing a faction', () => {
  const world = createWorld(101, 'patrol');
  const f0 = world.units.filter((u) => u.alive && u.faction === 0 && u.kind !== 'soldier');
  assert.ok(f0.length >= 2);
  const peerControls = { peerA: f0[0]!.id, peerB: f0[1]!.id };
  const snap = worldToSnapshot(world, [f0[0]!.id, f0[1]!.id], peerControls);
  const clientB = worldFromSnapshot(snap, 0, 'peerB');
  assert.equal(clientB.controlId, f0[1]!.id);
  const delta: DeltaMsg = {
    v: PROTOCOL_VERSION,
    kind: 'delta',
    tick: world.tick + 4,
    timeCenti: Math.round((world.time + 0.1) * 100),
    units: [],
    projectiles: [],
    peerControls: { peerA: f0[0]!.id, peerB: f0[2]?.id ?? f0[0]!.id },
    ownershipPatch: [0, 0],
    events: [[2, 500, 600, 99, 0, 1]],
  };
  applyDelta(clientB, delta, 'peerB');
  assert.equal(clientB.controlId, f0[2]?.id ?? f0[0]!.id);
  assert.equal(clientB.ownership[0], 0);
  assert.equal(clientB.events.length, 1);
  assert.equal(clientB.effects.length, 1);
});

run('client interpolator smooths unit positions and advances projectiles', () => {
  const world = createWorld(42, 'patrol');
  const interp = new ClientInterpolator();
  const u = world.units.find((x) => x.alive && x.kind !== 'soldier')!;
  const startX = u.x;
  interp.ingest(world);
  // Simulate an authoritative target 20 px east without snapping u.x
  u.x = startX + 20;
  interp.ingest(world, new Set([u.id]));
  u.x = startX;
  interp.step(world, 1 / 60, null);
  assert.ok(u.x > startX && u.x < startX + 20, 'unit should move smoothly toward target');
});

run('labels tag bots with [BOT] and show plain usernames for humans', () => {
  const world = createWorld(55, 'patrol');
  const u0 = world.units.find((x) => x.alive && x.faction === 0)!;
  const bot = world.units.find((x) => x.alive && x.id !== u0.id)!;
  world.humanDrivers = { [u0.id]: 'Alice' };
  world.factionHumans = { 0: ['Alice', 'Bob'] };
  assert.equal(unitDisplayName(world, u0), 'Alice');
  assert.equal(unitDisplayName(world, bot), `[BOT] ${bot.name}`);
  assert.equal(factionDisplayName(world, 0), 'Alice, Bob');
  assert.ok(factionDisplayName(world, 1).startsWith('[BOT] '));
});

run('protocol v8 snapshot and delta sync unit kills for kill scaling', () => {
  assert.equal(PROTOCOL_VERSION, 10);
  const world = createWorld(77, 'patrol');
  const u = world.units.find((x) => x.alive && x.kind !== 'soldier')!;
  u.kills = 3;
  const snap = worldToSnapshot(world);
  const client = worldFromSnapshot(snap, 0);
  const cu = client.units.find((x) => x.id === u.id)!;
  assert.equal(cu.kills, 3);
  u.kills = 5;
  const delta: DeltaMsg = {
    v: PROTOCOL_VERSION,
    kind: 'delta',
    tick: world.tick + 4,
    timeCenti: Math.round((world.time + 0.1) * 100),
    units: [unitToTuple(u)],
    projectiles: [],
  };
  applyDelta(client, delta);
  assert.equal(client.units.find((x) => x.id === u.id)!.kills, 5);
});

run('snapshot and delta carry jet upgrades, ship docking and seekers without touching kills', () => {
  const world = createWorld(91, 'fleet');
  const jet = world.units.find((x) => x.alive && x.kind === 'fighter')!;
  const ship = world.units.find((x) => x.alive && x.branch === 'sea' && x.kind !== 'fighter')!;
  jet.kills = 4;
  jet.vetLevel = 3;
  jet.vetFuel = 12.5;
  jet.seekers = 5;
  ship.kills = 2;
  ship.shipDock = 7;
  const snap = worldToSnapshot(world);
  const client = worldFromSnapshot(snap, 0);
  const cj = client.units.find((x) => x.id === jet.id)!;
  const cs = client.units.find((x) => x.id === ship.id)!;
  assert.equal(cj.kills, 4);
  assert.equal(cj.vetLevel, 3);
  assert.equal(cj.vetFuel, 12.5);
  assert.equal(cj.seekers, 5);
  assert.equal(cs.kills, 2);
  assert.equal(cs.shipDock, 7);
  jet.vetLevel = 4;
  jet.seekers = 1;
  ship.shipDock = 0;
  const delta: DeltaMsg = {
    v: PROTOCOL_VERSION,
    kind: 'delta',
    tick: world.tick + 2,
    timeCenti: Math.round((world.time + 0.05) * 100),
    units: [unitToTuple(jet), unitToTuple(ship)],
    projectiles: [],
  };
  applyDelta(client, delta);
  const dj = client.units.find((x) => x.id === jet.id)!;
  const ds = client.units.find((x) => x.id === ship.id)!;
  assert.equal(dj.vetLevel, 4);
  assert.equal(dj.seekers, 1);
  assert.equal(dj.kills, 4);
  assert.equal(ds.shipDock, 0);
  assert.equal(ds.kills, 2);
});

run('protocol v9 snapshot syncs mapId and game mode cleanly to client', () => {
  const koth = createWorld(42, 'fleet', 2, 'kinghill');
  assert.equal(koth.config.mapId, 'koth-giant');
  const snap = worldToSnapshot(koth, [koth.controlId], { host: koth.controlId });
  assert.equal(snap.mapId, 'koth-giant');
  const client = worldFromSnapshot(snap, 0, 'host');
  assert.equal(client.config.mapId, 'koth-giant');
  assert.equal(client.config.mode, 'kinghill');
  assert.equal(client.territories.length, koth.territories.length);

  const custom = createWorld(19, 'fleet', 2, 'standard', 'crescent-atoll');
  const cSnap = worldToSnapshot(custom, [custom.controlId], { host: custom.controlId });
  const cClient = worldFromSnapshot(cSnap, 0, 'host');
  assert.equal(cClient.config.mapId, 'crescent-atoll');
  assert.equal(cClient.territories[0]!.name, custom.territories[0]!.name);
});

run('compact unit tuples trim trailing defaults and restore cleanly on applyDelta', () => {
  const world = createWorld(11, 'fleet');
  const soldier = world.units.find((u) => u.alive && u.kind === 'soldier')!;
  const tuple = unitToTuple(soldier);
  assert.equal(tuple.length, 14, 'default soldier tuple should trim trailing zeros');
  const snap = worldToSnapshot(world);
  const client = worldFromSnapshot(snap, 0);
  const cs = client.units.find((u) => u.id === soldier.id)!;
  assert.equal(cs.runwayId, -1);
  assert.equal(cs.kills, 0);
  assert.equal(cs.cargo, 0);
});

run('simultaneous kill on the same team never swaps places or shares controls', () => {
  const w = createWorld(77, 'fleet', 2, 'standard', 'bluewater-archipelago');
  // Put two humans on Navy 0: host in a fighter, remote peer in a destroyer.
  const hostJet = w.units.find((u) => u.alive && u.faction === 0 && u.kind === 'fighter')!;
  const peerShip = w.units.find(
    (u) => u.alive && u.faction === 0 && u.kind === 'destroyer' && u.id !== hostJet.id,
  )!;
  assert.ok(hostJet && peerShip);
  w.controlId = hostJet.id;
  const remote: RemoteHumanInput = {
    peerId: 'peer-b',
    faction: 0,
    controlId: peerShip.id,
    cmd: null,
  };
  // Tick once so both drivers record their own drivenKind.
  stepWorld(w, emptyCommand(w.controlId), { remotes: [remote] });
  assert.equal(w.controlId, hostJet.id);
  assert.equal(remote.controlId, peerShip.id);

  // Kill BOTH human units on the exact same tick!
  hostJet.alive = false;
  peerShip.alive = false;
  stepWorld(w, emptyCommand(w.controlId), { remotes: [remote] });

  assert.ok(w.controlId > 0, 'host should be reassigned to a live unit');
  assert.ok(remote.controlId > 0, 'remote should be reassigned to a live unit');
  assert.notEqual(w.controlId, remote.controlId, 'two humans must never share a unit after simultaneous death');

  // Now both players request respawnHome on the exact same tick!
  queueWorldCmd(w.controlId, { k: 'respawnHome' });
  queueWorldCmd(remote.controlId, { k: 'respawnHome' });
  stepWorld(w, emptyCommand(w.controlId), { remotes: [remote] });

  assert.notEqual(w.controlId, remote.controlId, 'two humans must remain on distinct units after simultaneous respawn');
  const hostAfter = w.units.find((u) => u.id === w.controlId && u.alive)!;
  const peerAfter = w.units.find((u) => u.id === remote.controlId && u.alive)!;
  assert.equal(hostAfter.kind, 'fighter', 'host should respawn in their own kind (fighter), not swapped to destroyer');
  assert.equal(peerAfter.kind, 'destroyer', 'remote should respawn in their own kind (destroyer), not swapped to fighter');

  // Verify independent controls: steering host does not steer remote's unit.
  const peerAngleBefore = peerAfter.angle;
  const hostCmd = { ...emptyCommand(w.controlId), steer: 1, throttle: 1 };
  stepWorld(w, hostCmd, { remotes: [{ ...remote, cmd: emptyCommand(remote.controlId) }] });
  assert.notEqual(hostAfter.angle, peerAfter.angle);
  assert.ok(Math.abs(peerAfter.angle - peerAngleBefore) < 0.01, 'host steering must not move remote unit');
});

run('simultaneous kill on different teams keeps each player on their own distinct unit', () => {
  const w = createWorld(88, 'fleet', 2, 'standard', 'iron-strait');
  const u0 = w.units.find((u) => u.alive && u.faction === 0 && u.kind === 'cruiser') ?? w.units.find((u) => u.alive && u.faction === 0 && u.kind !== 'soldier')!;
  const u1 = w.units.find((u) => u.alive && u.faction === 1 && u.kind === 'fighter') ?? w.units.find((u) => u.alive && u.faction === 1 && u.kind !== 'soldier')!;
  w.controlId = u0.id;
  const remote: RemoteHumanInput = { peerId: 'peer-1', faction: 1, controlId: u1.id, cmd: null };
  stepWorld(w, emptyCommand(w.controlId), { remotes: [remote] });

  u0.alive = false;
  u1.alive = false;
  stepWorld(w, emptyCommand(w.controlId), { remotes: [remote] });
  assert.notEqual(w.controlId, remote.controlId);

  queueWorldCmd(w.controlId, { k: 'respawnHome' });
  queueWorldCmd(remote.controlId, { k: 'respawnHome' });
  stepWorld(w, emptyCommand(w.controlId), { remotes: [remote] });

  assert.notEqual(w.controlId, remote.controlId);
  const a0 = w.units.find((u) => u.id === w.controlId && u.alive)!;
  const a1 = w.units.find((u) => u.id === remote.controlId && u.alive)!;
  assert.equal(a0.faction, 0);
  assert.equal(a1.faction, 1);
  assert.equal(a0.kind, u0.kind);
  assert.equal(a1.kind, u1.kind);
});

console.log('net tests passed');
