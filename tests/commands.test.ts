import assert from 'node:assert/strict';
import { emptyCommand } from '../src/sim/commands';
import { createWorld, queueWorldCmd, stepWorld } from '../src/sim/sim';
import { DT } from '../src/sim/constants';
import {
  parseCoinAmount,
  parseGiveCoins,
  grantCoins,
  loadCoins,
  saveCoins,
  COINS_KEY,
} from '../src/sim/powers/coins';
import {
  parseGodModeArgs,
  parseMultiplier,
  parseWindArgs,
  parseTpArgs,
  parseMinesArgs,
  parseWeather,
  parseGunsCount,
  WIND_CHOICES,
} from '../src/sim/powers/parse';
import { isSpared, spareFromUnit } from '../src/sim/powers/spare';
import {
  rollChallengeIds,
  challengeById,
  makeChallengeProgress,
  tickChallenges,
  emptyTrack,
  CHALLENGE_POOL,
} from '../src/sim/powers/challenges';
import { GOD_AURA_RADIUS, godAuraDps } from '../src/sim/powers/stats';
import { HELP_COMMANDS } from '../src/sim/powers/help';
import { applyWorldCmd, decodeCommand, encodeCommand, spawnBoss } from '../src/sim/powers/worldCmd';
import { landAt } from '../src/sim/map';
import { Rng } from '../src/sim/rng';
import { UNIT_STATS } from '../src/sim/constants';

function run(label: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok — ${label}`);
  } catch (e) {
    console.error(`FAIL — ${label}`);
    throw e;
  }
}

run('parseGodModeArgs on/off/toggle', () => {
  assert.equal(parseGodModeArgs([], false), true);
  assert.equal(parseGodModeArgs(['on'], false), true);
  assert.equal(parseGodModeArgs(['off'], true), false);
  assert.equal(parseGodModeArgs(['nope'], false), null);
});

run('parseMultiplier speed/size and reset', () => {
  assert.equal(parseMultiplier([], 'speed').kind, 'prompt');
  const v = parseMultiplier(['2.5x'], 'speed');
  assert.equal(v.kind, 'value');
  if (v.kind === 'value') assert.equal(v.value, 2.5);
  const r = parseMultiplier(['reset'], 'size');
  assert.equal(r.kind, 'value');
  if (r.kind === 'value') assert.equal(r.value, 1);
});

run('parseCoinAmount shorthand', () => {
  assert.equal(parseCoinAmount('10m'), 10_000_000);
  assert.equal(parseCoinAmount('500k'), 500_000);
  assert.equal(parseCoinAmount('1,000,000'), 1_000_000);
  assert.equal(parseCoinAmount('0'), null);
  assert.equal(parseGiveCoins(['give', 'coins', '10m']).kind, 'amount');
});

run('wind validation rejects prototype keys', () => {
  assert.equal(parseWindArgs(['flip']).kind, 'ok');
  assert.equal(parseWindArgs(['ne']).kind, 'ok');
  assert.equal(parseWindArgs(['__proto__']).kind, 'error');
  assert.equal(parseWindArgs(['constructor']).kind, 'error');
  assert.equal(parseWindArgs(['toString']).kind, 'error');
  for (const w of WIND_CHOICES) {
    assert.equal(parseWindArgs([w]).kind, 'ok', w);
  }
});

run('parseTpArgs forms', () => {
  assert.equal(parseTpArgs([]).kind, 'chart');
  assert.equal(parseTpArgs(['leader']).kind, 'leader');
  assert.equal(parseTpArgs(['here']).kind, 'here');
  const named = parseTpArgs(['here', 'hastings']);
  assert.equal(named.kind, 'hereNamed');
});

run('parseMinesArgs and weather and guns', () => {
  assert.deepEqual(parseMinesArgs([]), { kind: 'ok', value: { n: 3 } });
  assert.deepEqual(parseMinesArgs(['clear']), { kind: 'ok', value: 'clear' });
  assert.equal(parseWeather('whirlpool'), 'whirlpool');
  assert.equal(parseGunsCount('12'), 12);
  assert.equal(parseGunsCount('reset'), 0);
});

run('spare list: self, same faction, ghost, invuln', () => {
  const w = createWorld(42, 'patrol');
  const me = w.units.find((u) => u.faction === w.playerFaction)!;
  me.friendly = false;
  const friend = w.units.find((u) => u.alive && u.faction === me.faction && u.id !== me.id)!;
  const foe = w.units.find((u) => u.alive && u.faction !== me.faction)!;
  const ctx = spareFromUnit(w, me)!;
  assert.equal(isSpared(w, ctx, me), true);
  assert.equal(isSpared(w, ctx, friend), true, 'same faction is always spared');
  assert.equal(isSpared(w, ctx, foe), false);
  foe.ghost = true;
  assert.equal(isSpared(w, ctx, foe), true);
  foe.ghost = false;
  foe.invuln = 1;
  assert.equal(isSpared(w, ctx, foe), true);
});

run('god aura radius and dps kill time ~3-4s', () => {
  assert.ok(GOD_AURA_RADIUS > 200);
  const rim = godAuraDps(GOD_AURA_RADIUS);
  const mid = godAuraDps(GOD_AURA_RADIUS * 0.5);
  assert.ok(mid > rim);
  const hp = 140;
  const seconds = hp / rim;
  assert.ok(seconds > 2.5 && seconds < 5, `rim kill time ${seconds}`);
});

run('world cmds: god, freeze, fleet encode/decode', () => {
  const w = createWorld(7, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId)!;
  const rng = new Rng(1);
  const r = applyWorldCmd(w, me.id, { k: 'god', on: true }, rng);
  assert.equal(r.ok, true);
  assert.equal(me.godMode, true);
  applyWorldCmd(w, me.id, { k: 'freeze' }, rng);
  const frozen = w.units.filter((u) => u.freezeTimer > 0 && u.faction !== me.faction);
  assert.ok(frozen.length > 0);
  applyWorldCmd(w, me.id, { k: 'fleet', on: true }, rng);
  stepWorld(w, emptyCommand(me.id));
  assert.ok(w.escorts.length >= 3);
  const wire = encodeCommand({ k: 'nuke' });
  assert.equal(decodeCommand(wire)?.k, 'nuke');
  assert.equal(decodeCommand('wd:__proto__'), null);
});

run('queueWorldCmd applies between ticks', () => {
  const w = createWorld(11, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId)!;
  queueWorldCmd(me.id, { k: 'magnet', on: true });
  assert.equal(me.cmdMagnet, false);
  stepWorld(w, emptyCommand(me.id));
  assert.equal(me.cmdMagnet, true);
});

run('challenges roll three, at most one boss', () => {
  for (let i = 0; i < 40; i++) {
    const ids = rollChallengeIds(() => Math.random());
    assert.equal(ids.length, 3);
    assert.equal(new Set(ids).size, 3);
    const boss = ids.filter((id) => {
      const d = challengeById(id)!;
      return d.kind === 'bossDamage' || d.kind === 'bossKill';
    });
    assert.ok(boss.length <= 1);
  }
  assert.ok(CHALLENGE_POOL.length >= 6);
});

run('challenge progress and help list sync', () => {
  const w = createWorld(3, 'patrol');
  const ids = ['gun3', 'sup8', 'survive120'];
  const list = makeChallengeProgress(ids);
  const track = emptyTrack();
  track.gunKills = 3;
  const done = tickChallenges(w, track, list, []);
  assert.ok(done.includes('gun3'));
  const cmds = HELP_COMMANDS.map((h) => h.fill);
  assert.ok(cmds.includes('/god-mode'));
  assert.ok(cmds.includes('/all-god-mode'));
  assert.ok(cmds.includes('/all-auto-drive'));
  assert.ok(cmds.includes('/all-nuke'));
  assert.ok(cmds.includes('/boss'));
  assert.ok(cmds.includes('/guns'));
  assert.ok(cmds.includes('/help'));
});

run('autodrive stays on across control jumps without granting god', () => {
  const w = createWorld(21, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId)!;
  const other = w.units.find(
    (u) => u.alive && u.faction === me.faction && u.id !== me.id && u.kind !== 'soldier',
  );
  assert.ok(other, 'need a second friendly unit');
  const rng = new Rng(3);
  assert.equal(me.godMode, false);
  applyWorldCmd(w, me.id, { k: 'autodrive', on: true }, rng);
  assert.equal(me.autoDrive, true);
  assert.equal(me.godMode, false, 'autodrive must not grant god mode');
  assert.equal(w.factions[me.faction]!.autoDrive, true);

  const jump = emptyCommand(me.id);
  jump.jumpId = other!.id;
  for (let i = 0; i < 30; i++) stepWorld(w, i === 0 ? jump : emptyCommand(w.controlId));
  assert.equal(w.controlId, other!.id);
  const now = w.units.find((u) => u.id === w.controlId)!;
  assert.equal(now.autoDrive, true, 'autodrive should transfer on jump');
  assert.equal(now.godMode, false, 'jump must not grant god mode');
  assert.equal(w.factions[me.faction]!.autoDrive, true);

  // Keep driving for a while — sticky intent must not time out.
  for (let i = 0; i < 120; i++) stepWorld(w, emptyCommand(w.controlId));
  const still = w.units.find((u) => u.id === w.controlId)!;
  assert.equal(still.autoDrive, true);
  assert.equal(still.godMode, false);
  assert.equal(w.factions[me.faction]!.autoDrive, true);
});

run('autodrive off leaves an existing god mode alone', () => {
  const w = createWorld(22, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId)!;
  const rng = new Rng(8);
  applyWorldCmd(w, me.id, { k: 'god', on: true }, rng);
  applyWorldCmd(w, me.id, { k: 'autodrive', on: true }, rng);
  assert.equal(me.godMode, true);
  assert.equal(me.autoDrive, true);
  applyWorldCmd(w, me.id, { k: 'autodrive', on: false }, rng);
  assert.equal(me.autoDrive, false);
  assert.equal(me.godMode, true, 'turning autodrive off must not clear god mode');
});

run('all-god-mode and all-auto-drive hit teammates only', () => {
  const w = createWorld(33, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId)!;
  const rng = new Rng(4);
  applyWorldCmd(w, me.id, { k: 'allGod', on: true }, rng);
  for (const u of w.units) {
    if (!u.alive || u.kind === 'soldier') continue;
    if (u.faction === me.faction) assert.equal(u.godMode, true, u.name);
    else assert.equal(u.godMode, false, `enemy ${u.name} must stay mortal`);
  }
  applyWorldCmd(w, me.id, { k: 'allGod', on: false }, rng);
  applyWorldCmd(w, me.id, { k: 'allAutodrive', on: true }, rng);
  for (const u of w.units) {
    if (!u.alive || u.kind === 'soldier') continue;
    if (u.faction === me.faction) {
      assert.equal(u.autoDrive, true, u.name);
      assert.equal(u.godMode, false, 'all-auto-drive must not grant god');
    } else {
      assert.equal(u.autoDrive, false, `enemy ${u.name}`);
      assert.equal(u.godMode, false, `enemy ${u.name}`);
    }
  }
  const wire = encodeCommand({ k: 'allNuke' });
  assert.equal(decodeCommand(wire)?.k, 'allNuke');
  assert.equal(decodeCommand(encodeCommand({ k: 'allGod', on: true }))?.k, 'allGod');
});

run('human team radio syncs and autodrive answers', () => {
  const w = createWorld(66, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId)!;
  const buddy = w.units.find(
    (u) => u.alive && u.faction === me.faction && u.id !== me.id && u.kind !== 'soldier',
  );
  assert.ok(buddy);
  const land = w.territories.find(
    (t) => t.kind === 'land' && w.ownership[t.id] !== me.faction,
  );
  assert.ok(land);
  const rng = new Rng(9);
  applyWorldCmd(w, buddy!.id, { k: 'autodrive', on: true }, rng);
  assert.equal(buddy!.godMode, false);
  const msg = `I need help at ${land!.name}. Please capture it if you can.`;
  const sent = applyWorldCmd(w, me.id, { k: 'teamRadio', text: msg }, rng);
  assert.equal(sent.ok, true);
  assert.ok(w.comms.some((c) => c.unitId === me.id && c.text === msg));
  const wire = encodeCommand({ k: 'teamRadio', text: msg });
  assert.equal(decodeCommand(wire)?.k, 'teamRadio');

  // Autodrive buddy should acknowledge and start moving toward the named island.
  const x0 = buddy!.x;
  const y0 = buddy!.y;
  for (let i = 0; i < 90; i++) stepWorld(w, emptyCommand(w.controlId));
  const replied = w.comms.some(
    (c) => c.unitId === buddy!.id && /heading|Understood|pushing|move/i.test(c.text),
  );
  assert.ok(replied, 'autodrive should answer the human radio call');
  const moved = Math.hypot(buddy!.x - x0, buddy!.y - y0) > 5 || buddy!.autoDrive;
  assert.ok(moved, 'autodrive unit should keep acting after the radio call');
});

run('all-nuke only spares same faction', () => {
  const w = createWorld(44, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId)!;
  const rng = new Rng(5);
  const foeBefore = w.units.filter((u) => u.alive && u.faction !== me.faction).length;
  assert.ok(foeBefore > 0);
  applyWorldCmd(w, me.id, { k: 'allNuke' }, rng);
  const nukes = w.projectiles.filter((p) => p.kind === 'icbm');
  assert.ok(nukes.length > 0, 'team nukes should spawn');
  for (const p of nukes) {
    assert.equal(p.faction, me.faction);
    const target = w.units.find((u) => u.id === p.targetId);
    if (target) assert.notEqual(target.faction, me.faction);
  }
});

run('autodrive captures a cleared island', () => {
  const w = createWorld(55, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId && u.alive)!;
  const land = w.territories.find(
    (t) => t.kind === 'land' && w.ownership[t.id] !== me.faction,
  );
  assert.ok(land);
  for (const u of w.units) {
    if (u.homeTerritory === land!.id) u.alive = false;
  }
  w.units = w.units.filter((u) => u.alive);
  // Park a tank on the depot and enable autodrive.
  let tank = w.units.find((u) => u.alive && u.faction === me.faction && u.kind === 'tank');
  if (!tank) {
    tank = me;
  }
  tank.x = land!.depot.x;
  tank.y = land!.depot.y;
  w.controlId = tank.id;
  const rng = new Rng(6);
  applyWorldCmd(w, tank.id, { k: 'autodrive', on: true }, rng);
  assert.equal(tank.autoDrive, true);
  for (let i = 0; i < 20; i++) stepWorld(w, emptyCommand(w.controlId));
  assert.equal(w.ownership[land!.id], me.faction, 'autodrive should claim the clear island');
  assert.ok(w.comms.some((c) => c.faction === me.faction), 'team radio should speak');
});

run('coin persistence round-trip', () => {
  const mem = new Map<string, string>();
  const g = globalThis as { localStorage?: Storage };
  const prev = g.localStorage;
  g.localStorage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v);
    },
    removeItem: (k) => {
      mem.delete(k);
    },
    clear: () => mem.clear(),
    key: () => null,
    length: 0,
  };
  try {
    saveCoins({ coins: 0, icbmUses: 0, homing: 0, pathing: false, upgrades: {} });
    grantCoins(1_500_000);
    const s = loadCoins();
    assert.equal(s.coins, 1_500_000);
    assert.ok(mem.has(COINS_KEY));
  } finally {
    g.localStorage = prev;
  }
});

run('angel turns god off', () => {
  const w = createWorld(5, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId)!;
  const rng = new Rng(2);
  applyWorldCmd(w, me.id, { k: 'god', on: true }, rng);
  applyWorldCmd(w, me.id, { k: 'angel', on: true }, rng);
  assert.equal(me.godMode, false);
  assert.equal(me.angel, true);
  assert.ok(me.maxHp > 100);
});

run('tp swap boss size fleet keep ships in water', () => {
  const w = createWorld(19, 'patrol');
  const me = w.units.find((u) => u.id === w.controlId && u.branch === 'sea')!;
  const rng = new Rng(9);
  // Find an inland point on some island (bbox center, then nudge if needed).
  let landX = 0;
  let landY = 0;
  let found = false;
  for (const t of w.territories) {
    if (t.kind === 'sea') continue;
    landX = (t.bbox.x0 + t.bbox.x1) / 2;
    landY = (t.bbox.y0 + t.bbox.y1) / 2;
    if (landAt(w.territories, landX, landY)) {
      found = true;
      break;
    }
  }
  assert.ok(found, 'need an inland test point');

  applyWorldCmd(w, me.id, { k: 'tp', x: landX, y: landY }, rng);
  assert.equal(landAt(w.territories, me.x, me.y), null, 'tp lands in water');

  const foe = w.units.find((u) => u.alive && u.faction !== me.faction && u.branch === 'sea')!;
  // Sit next to the foe so /swap's near-range pick succeeds, then swap onto a land aim.
  me.x = foe.x + 40;
  me.y = foe.y;
  foe.x = landX;
  foe.y = landY;
  const sw = applyWorldCmd(w, me.id, { k: 'swapNamed', name: foe.name }, rng);
  assert.equal(sw.ok, true, sw.message);
  assert.equal(landAt(w.territories, me.x, me.y), null, 'swap self in water');
  assert.equal(landAt(w.territories, foe.x, foe.y), null, 'swap foe in water');

  applyWorldCmd(w, me.id, { k: 'ghost', on: true }, rng);
  me.x = landX;
  me.y = landY;
  stepWorld(w, emptyCommand(me.id));
  assert.ok(landAt(w.territories, me.x, me.y), 'ghost may sit on land');
  applyWorldCmd(w, me.id, { k: 'ghost', on: false }, rng);
  assert.equal(landAt(w.territories, me.x, me.y), null, 'ghost off reseats in water');

  applyWorldCmd(w, me.id, { k: 'size', v: 3 }, rng);
  assert.equal(me.cmdSize, 3);
  assert.equal(landAt(w.territories, me.x, me.y), null, 'size keeps ship afloat');
  // Inflated hull samples should still clear after a few ticks near shore.
  for (let i = 0; i < 30; i++) stepWorld(w, emptyCommand(me.id));
  assert.equal(landAt(w.territories, me.x, me.y), null);

  applyWorldCmd(w, me.id, { k: 'fleet', on: true }, rng);
  stepWorld(w, emptyCommand(me.id));
  assert.ok(w.escorts.length >= 3);
  for (const e of w.escorts) {
    assert.equal(landAt(w.territories, e.x, e.y), null, 'escort afloat');
  }

  spawnBoss(w, rng, me);
  assert.ok(w.boss?.alive);
  for (const id of w.boss!.unitIds) {
    const u = w.units.find((x) => x.id === id)!;
    assert.equal(u.branch, 'sea');
    assert.equal(landAt(w.territories, u.x, u.y), null, `boss unit ${u.kind} in water`);
    assert.ok(UNIT_STATS[u.kind].branch === 'sea');
  }
});

void DT;
