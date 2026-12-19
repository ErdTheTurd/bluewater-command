import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../src/sim/sim';
import { emptyCommand } from '../src/sim/commands';
import { checkVictory } from '../src/sim/territory';
import { GAME_MODES, HILL_HOLD_SECONDS, SCORE_RACE_SECONDS, modeHud } from '../src/sim/modes';
import {
  applyTreatyCommand,
  areAllied,
  hasTreaty,
  parseTreatyCommand,
  tickTreaties,
} from '../src/sim/treaties';
import { isSpared, projectileSkipsUnit, spareFromUnit } from '../src/sim/powers/spare';
import { canCaptureTerritory } from '../src/sim/capture';
import { decodeCommand, encodeCommand } from '../src/sim/powers/worldCmd';
import { resolveSlash } from '../src/ui/runCommand';
import { worldToSnapshot, PROTOCOL_VERSION } from '../src/net/protocol';
import { worldFromSnapshot } from '../src/net/apply';
import type { GameModeId } from '../src/sim/types';

let passed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log('ok — ' + name);
  } catch (e) {
    console.error('FAIL — ' + name);
    throw e;
  }
}

const flags = { god: false, angel: false, ghost: false, friendly: false, autoDrive: false, magnet: false, fleet: false };

test('there are at least six modes including standard, Roman Conquest and Last Fleet Standing', () => {
  assert.ok(GAME_MODES.length >= 6);
  const ids = GAME_MODES.map((m) => m.id);
  for (const id of ['standard', 'roman', 'lastfleet', 'keyislands', 'scorerace', 'kinghill']) assert.ok(ids.includes(id as GameModeId));
  for (const m of GAME_MODES) {
    assert.ok(!/—/.test(m.goal + m.name));
    assert.ok(!/enslav/i.test(m.goal + m.name));
  }
});

test('standard mode still ends when a navy holds 37 zones', () => {
  const w = createWorld(7, 'fleet');
  assert.equal(w.config.mode, 'standard');
  for (let i = 0; i < 37; i++) w.ownership[i] = 0;
  checkVictory(w);
  assert.equal(w.phase, 'victory');
});

test('Roman Conquest does not end at 37 zones but ends when one navy holds all', () => {
  const w = createWorld(7, 'fleet', 2, 'roman');
  for (let i = 0; i < w.ownership.length; i++) w.ownership[i] = i < 40 ? 0 : 1;
  // keep faction 1 alive with a unit
  checkVictory(w);
  assert.equal(w.phase, 'playing');
  for (let i = 0; i < w.ownership.length; i++) w.ownership[i] = 0;
  checkVictory(w);
  assert.equal(w.phase, 'victory');
  assert.equal(w.winner, 0);
});

test('Roman Conquest loss when a rival holds all zones', () => {
  const w = createWorld(7, 'fleet', 2, 'roman');
  w.ownership.fill(1);
  checkVictory(w);
  assert.equal(w.phase, 'defeat');
  assert.equal(w.winner, 1);
});

test('Last Fleet Standing ignores zone count and ends when rivals are gone', () => {
  const w = createWorld(7, 'fleet', 2, 'lastfleet');
  for (let i = 0; i < 45; i++) w.ownership[i] = 0;
  checkVictory(w);
  assert.equal(w.phase, 'playing');
  for (const f of w.factions) if (f.id !== 0) f.alive = false;
  checkVictory(w);
  assert.equal(w.phase, 'victory');
});

test('Key Islands picks five spread islands and wins when one navy holds all five', () => {
  const w = createWorld(7, 'fleet', 2, 'keyislands');
  const keys = w.modeState!.keyIslands;
  assert.equal(keys.length, 5);
  assert.equal(new Set(keys).size, 5);
  for (const id of keys.slice(0, 4)) w.ownership[id] = 0;
  w.ownership[keys[4]!] = 1;
  checkVictory(w);
  assert.equal(w.phase, 'playing');
  w.ownership[keys[4]!] = 0;
  checkVictory(w);
  assert.equal(w.phase, 'victory');
});

test('King of the Hill counts hold time and wins at three minutes', () => {
  const w = createWorld(7, 'fleet', 2, 'kinghill');
  const hill = w.modeState!.hillId;
  assert.ok(hill >= 0);
  w.ownership[hill] = 1;
  w.modeState!.hillHold[1] = HILL_HOLD_SECONDS - 0.001;
  checkVictory(w, undefined);
  // dt is one tick, so it crosses the line
  assert.equal(w.phase, 'defeat');
  assert.equal(w.winner, 1);
});

test('Score Race ends at 15 minutes with the highest score', () => {
  const w = createWorld(7, 'fleet', 2, 'scorerace');
  w.time = SCORE_RACE_SECONDS;
  w.modeState!.scores[0] = 100;
  w.modeState!.scores[1] = 500;
  checkVictory(w);
  assert.equal(w.phase, 'defeat');
  assert.equal(w.winner, 1);
  const w2 = createWorld(7, 'fleet', 2, 'scorerace');
  w2.time = 10;
  checkVictory(w2);
  assert.equal(w2.phase, 'playing');
});

test('Score Race adds points for held zones as time passes', () => {
  const w = createWorld(7, 'fleet', 2, 'scorerace');
  const cmd = emptyCommand(w.controlId);
  for (let i = 0; i < 130; i++) stepWorld(w, cmd);
  assert.ok(w.modeState!.scores.some((s) => s > 0));
});

test('Survival spawns waves and does not end early', () => {
  const w = createWorld(7, 'fleet', 2, 'survival');
  const cmd = emptyCommand(w.controlId);

  for (let i = 0; i < 60 * 50; i++) stepWorld(w, cmd);
  assert.ok(w.modeState!.wave >= 1);
  assert.ok(w.modeState!.waveUnits.length > 0 || w.units.some((u) => u.alive && u.kind !== "soldier"));
  assert.equal(w.phase, 'playing');
});

test('HUD describes the mode goal', () => {
  const w = createWorld(7, 'fleet', 2, 'roman');
  const h = modeHud(w, 0)!;
  assert.match(h.label, /Roman Conquest/);
  assert.equal(modeHud(createWorld(7, 'fleet'), 0), null);
});

test('treaty commands parse every requested spelling', () => {
  const cases: Array<[string, string[], string, number | null]> = [
    ['?treatygreen', [], 'offer', 3],
    ['?treatyred', [], 'offer', 1],
    ['treatygreen', [], 'offer', 3],
    ['treaty', ['green'], 'offer', 3],
    ['?treaty', ['red'], 'offer', 1],
    ['?treaty', ['blue'], 'offer', 0],
    ['treaty', ['purple'], 'offer', 2],
    ['treaty', ['silver'], 'offer', 4],
    ['treatybrown', [], 'offer', 5],
    ['?treaty', [], 'offer', null],
    ['?breaktreaty', ['red'], 'break', 1],
    ['breaktreatyred', [], 'break', 1],
    ['accept', ['green'], 'accept', 3],
    ['decline', ['green'], 'decline', 3],
  ];
  for (const [cmd, args, action, target] of cases) {
    const r = parseTreatyCommand(cmd, args);
    assert.ok(r && !('error' in r), cmd);
    assert.equal((r as { action: string }).action, action, cmd);
    assert.equal((r as { target: number | null }).target, target, cmd);
  }
  assert.equal(parseTreatyCommand('god-mode', []), null);
  assert.equal(parseTreatyCommand('help', []), null);
  const slash = resolveSlash('?treatygreen', [], flags);
  assert.equal(slash.kind, 'world');
  if (slash.kind === 'world') assert.deepEqual(slash.cmd, { k: 'treaty', action: 'offer', target: 3 });
});

test('treaty wire encoding round trips', () => {
  for (const action of ['offer', 'accept', 'decline', 'break'] as const) {
    const d = decodeCommand(encodeCommand({ k: 'treaty', action, target: 4 }));
    assert.deepEqual(d, { k: 'treaty', action, target: 4 });
  }
});

test('a treaty needs an offer and an acceptance', () => {
  const w = createWorld(7, 'war');
  assert.equal(applyTreatyCommand(w, 0, 'accept', 1).ok, false);
  assert.equal(applyTreatyCommand(w, 0, 'offer', 1).ok, true);
  assert.equal(hasTreaty(w, 0, 1), false);
  assert.equal(applyTreatyCommand(w, 1, 'accept', 0).ok, true);
  assert.equal(hasTreaty(w, 0, 1), true);
  assert.equal(hasTreaty(w, 1, 0), true);
  assert.ok(areAllied(w, 0, 1));
  assert.ok(!areAllied(w, 0, 2));
});

test('offering back accepts, declining refuses, breaking ends the treaty', () => {
  const w = createWorld(7, 'war');
  applyTreatyCommand(w, 1, 'offer', 0);
  applyTreatyCommand(w, 0, 'offer', 1);
  assert.ok(hasTreaty(w, 0, 1));
  applyTreatyCommand(w, 0, 'break', 1);
  assert.ok(!hasTreaty(w, 0, 1));
  assert.match(w.message, /broke the treaty/);

  const w2 = createWorld(7, 'war');
  applyTreatyCommand(w2, 2, 'offer', 0);
  applyTreatyCommand(w2, 0, 'decline', 2);
  assert.ok(!hasTreaty(w2, 0, 2));
  assert.equal(w2.treaties!.offers.length, 0);
});

test('allied units are spared by guns and projectiles', () => {
  const w = createWorld(7, 'war');
  const a = w.units.find((u) => u.alive && u.faction === 0 && u.kind !== 'soldier')!;
  const b = w.units.find((u) => u.alive && u.faction === 1 && u.kind !== 'soldier')!;
  b.invuln = 0;
  const ctx = spareFromUnit(w, a)!;
  assert.equal(isSpared(w, ctx, b), false);
  applyTreatyCommand(w, 0, 'offer', 1);
  applyTreatyCommand(w, 1, 'accept', 0);
  assert.equal(isSpared(w, ctx, b), true);
  const p = { ownerId: a.id, faction: 0 } as unknown as Parameters<typeof projectileSkipsUnit>[1];
  assert.equal(projectileSkipsUnit(w, p, b), true);
});

test('AI answers treaty offers after a few seconds', () => {
  const w = createWorld(7, 'war');
  applyTreatyCommand(w, 0, 'offer', 2);
  assert.equal(w.treaties!.offers.length, 1);
  w.time += 5;
  tickTreaties(w, null as never, 0.016);
  assert.equal(w.treaties!.offers.length, 0);
  // Either accepted or declined, but answered.
  assert.ok(/treaty/.test(w.message));
});

test('offers to the player stay open for the player to answer', () => {
  const w = createWorld(7, 'war');
  applyTreatyCommand(w, 1, 'offer', 0);
  w.time += 10;
  tickTreaties(w, null as never, 0.016);
  assert.equal(w.treaties!.offers.length, 1);
});

test('snapshot carries mode and treaties to clients', () => {
  const w = createWorld(7, 'war', 2, 'kinghill');
  applyTreatyCommand(w, 0, 'offer', 1);
  applyTreatyCommand(w, 1, 'accept', 0);
  const snap = worldToSnapshot(w);
  assert.equal(snap.v, PROTOCOL_VERSION);
  assert.equal(snap.mode, 'kinghill');
  const c = worldFromSnapshot(snap, 1);
  assert.equal(c.config.mode, 'kinghill');
  assert.ok(hasTreaty(c, 0, 1));
  assert.equal(c.modeState!.hillId, w.modeState!.hillId);
});


test('Allies Everywhere is listed and wins only when every other living navy is an ally', () => {
  assert.ok(GAME_MODES.some((m) => m.id === 'allies' && m.name === 'Allies Everywhere'));
  const w = createWorld(7, 'war', 2, 'allies');
  const others = w.factions.filter((f) => f.id !== 0).map((f) => f.id);
  assert.ok(others.length >= 2);
  for (const o of others.slice(0, -1)) {
    applyTreatyCommand(w, 0, 'offer', o as 1);
    applyTreatyCommand(w, o as 1, 'accept', 0);
  }
  checkVictory(w);
  assert.equal(w.phase, 'playing');
  const last = others[others.length - 1]! as 1;
  applyTreatyCommand(w, 0, 'offer', last);
  applyTreatyCommand(w, last, 'accept', 0);
  checkVictory(w);
  assert.equal(w.phase, 'victory');
});

test('Allies Everywhere does not count a broken treaty', () => {
  const w = createWorld(7, 'war', 2, 'allies');
  const others = w.factions.filter((f) => f.id !== 0).map((f) => f.id);
  for (const o of others) {
    applyTreatyCommand(w, 0, 'offer', o as 1);
    applyTreatyCommand(w, o as 1, 'accept', 0);
  }
  applyTreatyCommand(w, others[0]! as 1, 'break', 0);
  checkVictory(w);
  assert.equal(w.phase, 'playing');
  const h = modeHud(w, 0)!;
  assert.match(h.label, /Allies Everywhere/);
});

test('holding 37 zones does not win Allies Everywhere', () => {
  const w = createWorld(7, 'war', 2, 'allies');
  for (let i = 0; i < 50; i++) w.ownership[i] = 0;
  checkVictory(w);
  assert.equal(w.phase, 'playing');
});


test('an AI that wants a treaty actually signs it through the sim step', () => {
  const w = createWorld(7, 'fleet', 2, 'allies');
  const cmd = emptyCommand(w.controlId);
  applyTreatyCommand(w, 0, 'offer', 1);
  for (let i = 0; i < 300; i++) stepWorld(w, cmd);
  assert.ok(hasTreaty(w, 0, 1));
});

void canCaptureTerritory;
console.log(passed + ' mode and treaty tests passed');
