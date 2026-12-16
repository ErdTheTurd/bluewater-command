import assert from 'node:assert/strict';
import { commandFromTuple, commandToTuple, emptyCommand } from '../src/sim/commands';
import { createWorld, stepWorld } from '../src/sim/sim';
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

console.log('net tests passed');
