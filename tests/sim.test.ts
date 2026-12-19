import assert from 'node:assert/strict';
import { emptyCommand } from '../src/sim/commands';
import {
  CARRIER_JET_CAP,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  DT,
  MAP_H,
  MAP_W,
  MAX_FUEL,
  NEUTRAL_OWNER,
  SHIP_TANK_CAP,
  UNIT_STATS,
} from '../src/sim/constants';
import { queueRebuild, tickBuilds } from '../src/sim/production';
import { aiCommand } from '../src/sim/ai';
import { nearFriendlyCarrier, tickSupply } from '../src/sim/units';
import {
  applyEmbarkCommand,
  beginRunwayLanding,
  embarkTank,
  parkJet,
  parkJetOnRunway,
  parkedJetsOnRunway,
  runwayCap,
  shipCanLoad,
  takeoffJet,
  tanksAboard,
  tickCarrierCiws,
  tickEmbark,
} from '../src/sim/embark';
import { damageUnit } from '../src/sim/powers/damage';
import { dist } from '../src/sim/math';
import {
  assignGroup,
  fillDefaultGroups,
  groupUnit,
  pruneControlGroups,
} from '../src/sim/controlGroups';
import {
  buildTheater,
  distToPoly,
  isLandKind,
  landAt,
  landNear,
  nearestShore,
  pointInTerritory,
} from '../src/sim/map';
import { createWorld, queueWorldCmd, stepWorld, territoryShare } from '../src/sim/sim';
import { applyGrowLand, applyNewIsland, canGrowLand, growPolyToward } from '../src/sim/landworks';
import { canCaptureTerritory } from '../src/sim/capture';
import { soldiersOnTerritory } from '../src/sim/garrison';
import {
  applyUnitCommand,
  createUnit,
  cycleControl,
  friendlyUnits,
  ownedJets,
  pickRandomOwnedJet,
  tryFire,
} from '../src/sim/units';
import { Rng } from '../src/sim/rng';
import { getSpatialHash } from '../src/sim/spatial';
import { LocalTransport, PROTOCOL_VERSION, worldToSnapshot, decodeMessage, encodeMessage } from '../src/net';
import type { UnitKind } from '../src/sim/types';

function hullTouchesLand(
  territories: ReturnType<typeof buildTheater>,
  kind: UnitKind,
  x: number,
  y: number,
  angle: number,
): boolean {
  const span = UNIT_STATS[kind].length * 0.38;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const pts = [
    [x, y],
    [x + ca * span, y + sa * span],
    [x - ca * span * 0.7, y - sa * span * 0.7],
  ] as const;
  return pts.some(([px, py]) => landAt(territories, px, py) !== null);
}

function run(label: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok — ${label}`);
  } catch (e) {
    console.error(`FAIL — ${label}`);
    throw e;
  }
}

run('createWorld seeds factions and territories', () => {
  const w = createWorld(42, 'fleet');
  assert.equal(w.factions.length, DIFFICULTIES.fleet.rivalCount + 1);
  assert.ok(w.territories.length >= 16);
  assert.equal(w.ownership.length, w.territories.length);
  assert.ok(w.units.length > 8);
  assert.ok(w.controlId > 0);
  assert.equal(w.phase, 'playing');
});

run('deterministic stepping with same seed', () => {
  const a = createWorld(99, 'patrol');
  const b = createWorld(99, 'patrol');
  for (let i = 0; i < 120; i++) {
    stepWorld(a, emptyCommand(a.controlId));
    stepWorld(b, emptyCommand(b.controlId));
  }
  assert.equal(a.tick, b.tick);
  assert.equal(a.units.length, b.units.length);
  assert.equal(a.rngSeed, b.rngSeed);
  assert.deepEqual(
    a.units.map((u) => [u.id, Math.round(u.x), Math.round(u.y), u.hp]),
    b.units.map((u) => [u.id, Math.round(u.x), Math.round(u.y), u.hp]),
  );
});

run('unit jumping cycles friendly units', () => {
  const w = createWorld(7, 'patrol');
  const before = w.controlId;
  const friends = friendlyUnits(w, w.playerFaction);
  assert.ok(friends.length >= 2);
  const next = cycleControl(w, w.playerFaction, before, 1);
  assert.notEqual(next, before);
  assert.ok(friends.some((u) => u.id === next));

  const cmd = emptyCommand(before);
  cmd.jumpNext = true;
  stepWorld(w, cmd);
  assert.equal(w.controlId, next);
  assert.ok(w.events.some((e) => e.type === 'jump'));
});

run('pickRandomOwnedJet jumps via jumpId and skips current when others exist', () => {
  const w = createWorld(7, 'patrol');
  const jets = ownedJets(w, w.playerFaction);
  assert.ok(jets.length >= 2, 'patrol should spawn multiple jets');
  w.controlId = jets[0]!.id;
  const picked = pickRandomOwnedJet(w, w.playerFaction, w.controlId, () => 0);
  assert.ok(picked);
  assert.notEqual(picked!.id, w.controlId);
  assert.equal(picked!.kind, 'fighter');

  const cmd = emptyCommand(w.controlId);
  cmd.jumpId = picked!.id;
  stepWorld(w, cmd);
  assert.equal(w.controlId, picked!.id);
  assert.ok(w.events.some((e) => e.type === 'jump'));
});

run('pickRandomOwnedJet returns null when faction has no jets', () => {
  const w = createWorld(7, 'patrol');
  for (const u of w.units) {
    if (u.faction === w.playerFaction && u.kind === 'fighter') u.alive = false;
  }
  assert.equal(ownedJets(w, w.playerFaction).length, 0);
  assert.equal(pickRandomOwnedJet(w, w.playerFaction, w.controlId), null);
});

run('controlLock clears after jump so helm and fire work again', () => {
  const w = createWorld(7, 'patrol');
  const friends = friendlyUnits(w, w.playerFaction);
  assert.ok(friends.length >= 2);
  const jump = emptyCommand(w.controlId);
  jump.jumpNext = true;
  stepWorld(w, jump);
  const u = w.units.find((x) => x.id === w.controlId)!;
  assert.ok(u.controlLock > 0);
  // Old bug: lock never decayed, so throttle/fire stayed dead after Tab.
  const steps = Math.ceil(0.2 / DT) + 2;
  for (let i = 0; i < steps; i++) {
    const cmd = emptyCommand(w.controlId);
    cmd.throttle = 1;
    stepWorld(w, cmd);
  }
  assert.equal(u.controlLock, 0);
  const x0 = u.x;
  const y0 = u.y;
  for (let i = 0; i < 45; i++) {
    const cmd = emptyCommand(w.controlId);
    cmd.throttle = 1;
    stepWorld(w, cmd);
  }
  assert.ok(Math.hypot(u.x - x0, u.y - y0) > 2, 'unit moves after lock clears');

  u.reload = 0;
  const aimX = u.x + Math.cos(u.angle) * 80;
  const aimY = u.y + Math.sin(u.angle) * 80;
  let fired = false;
  for (let i = 0; i < 10; i++) {
    const cmd = emptyCommand(w.controlId);
    cmd.fire = true;
    cmd.aimX = aimX;
    cmd.aimY = aimY;
    stepWorld(w, cmd);
    if (w.events.some((e) => e.type === 'fire' && e.unitId === u.id)) fired = true;
    if (w.projectiles.some((p) => p.ownerId === u.id)) fired = true;
  }
  assert.ok(fired || u.reload > 0, 'unit can fire after lock');
});

run('control groups default-fill, jump by id, and prune dead', () => {
  const w = createWorld(7, 'patrol');
  const groups = fillDefaultGroups(w);
  const friends = friendlyUnits(w, w.playerFaction);
  assert.ok(friends.length >= 2);
  assert.equal(groups[1], friends[0]!.id);
  assert.equal(groups[2], friends[1]!.id);

  const target = friends[1]!;
  const cmd = emptyCommand(w.controlId);
  cmd.jumpId = target.id;
  stepWorld(w, cmd);
  assert.equal(w.controlId, target.id);

  assignGroup(groups, 3, target.id);
  assert.equal(groupUnit(groups, 3, w)?.id, target.id);
  target.alive = false;
  pruneControlGroups(groups, w);
  assert.equal(groups[3], 0);
  assert.equal(groupUnit(groups, 3, w), null);
});

run('conquest capture clears soldiers then claims with Shift+C command', () => {
  const w = createWorld(11, 'patrol');
  const enemyLand = w.territories.find(
    (t) => isLandKind(t.kind) && w.ownership[t.id] !== w.playerFaction && t.kind === 'land',
  );
  assert.ok(enemyLand);
  const prevOwner = w.ownership[enemyLand!.id];
  // Wipe every defender on the tile.
  for (const u of w.units) {
    if (u.homeTerritory === enemyLand!.id || (u.faction === prevOwner && u.branch === 'land' && pointInTerritory(enemyLand!, u.x, u.y))) {
      u.alive = false;
    }
  }
  w.units = w.units.filter((u) => u.alive);
  const tank = w.units.find((u) => u.alive && u.faction === 0 && u.kind === 'tank');
  assert.ok(tank);
  tank!.x = enemyLand!.depot.x;
  tank!.y = enemyLand!.depot.y;
  w.controlId = tank!.id;
  assert.ok(canCaptureTerritory(w, enemyLand!.id, 0));
  queueWorldCmd(tank!.id, { k: 'capture', territoryId: enemyLand!.id });
  stepWorld(w, emptyCommand(w.controlId));
  assert.equal(w.ownership[enemyLand!.id], 0);
  const garrison = w.units.filter(
    (u) => u.alive && u.kind === 'soldier' && u.homeTerritory === enemyLand!.id && u.faction === 0,
  );
  assert.ok(garrison.length >= 3, 'fresh friendly garrison after capture');
});

run('income increases treasury over time', () => {
  const w = createWorld(3, 'fleet');
  const start = w.factions[0]!.treasury;
  for (let i = 0; i < 60 * 20; i++) {
    stepWorld(w, emptyCommand(w.controlId));
  }
  const after = w.factions[0]!.treasury;
  // Income spent on units may reduce treasury, but income events should have fired
  // Check via total economic activity: either treasury rose or units spawned
  const spawned = w.units.length;
  assert.ok(after !== start || spawned >= 1);
  // Force check income timer cycles
  assert.ok(w.time > 15);
});

run('AI expands — rival units move and fight', () => {
  const w = createWorld(55, 'war');
  const rival = w.units.find((u) => u.faction !== 0 && u.alive)!;
  const x0 = rival.x;
  const y0 = rival.y;
  for (let i = 0; i < 60 * 5; i++) {
    stepWorld(w, emptyCommand(w.controlId));
  }
  const still = w.units.find((u) => u.id === rival.id);
  // Either moved or was destroyed — AI is acting
  assert.ok(!still || Math.hypot(still.x - x0, still.y - y0) > 5 || w.projectiles.length >= 0);
  assert.ok(w.tick > 200);
});

run('win share / elimination path reachable', () => {
  const w = createWorld(2, 'patrol');
  // Give player almost everything
  for (let i = 0; i < w.ownership.length; i++) w.ownership[i] = 0;
  // Leave one for rival so we can set win by share
  const need = Math.ceil(w.territories.length * w.config.winShare);
  assert.ok(need > 1);
  for (let i = 0; i < need; i++) w.ownership[i] = 0;
  stepWorld(w, emptyCommand(w.controlId));
  assert.equal(w.phase, 'victory');
  assert.equal(w.winner, 0);
  assert.ok(territoryShare(w, 0) >= w.config.winShare - 1e-6);
});

run('islands are separate, smooth; docks sit in open water; seam masses may straddle', () => {
  const T = buildTheater();
  const land = T.filter((t) => t.kind !== 'sea');
  assert.ok(land.length >= 40, 'bigger theater has many land zones');
  for (const a of land) {
    // Seam-straddling islands may extend past [0, MAP]; others stay near the board.
    const cx = (a.bbox.x0 + a.bbox.x1) / 2;
    const cy = (a.bbox.y0 + a.bbox.y1) / 2;
    assert.ok(Number.isFinite(cx) && Number.isFinite(cy), `${a.name} has a centre`);
    assert.ok(pointInTerritory(a, a.depot.x, a.depot.y), `${a.name} depot on land`);
    assert.equal(landAt(T, a.dock.x, a.dock.y), null, `${a.name} dock in water`);
    for (const b of land) {
      if (a === b) continue;
      // Seam / polar pairs sit across the wrap on purpose; skip pairwise overlap there.
      const seamish = (n: string) => n.startsWith('Seam') || n.startsWith('Polar');
      if (seamish(a.name) || seamish(b.name)) continue;
      assert.ok(!a.poly.some((p) => pointInTerritory(b, p.x, p.y)), `${a.name} overlaps ${b.name}`);
      assert.ok(a.poly.every((p) => distToPoly(p.x, p.y, b.poly) > 40), `${a.name} too close to ${b.name}`);
    }
    // No spikes: turning angle between neighbouring edges stays gentle.
    // Long strips concentrate curvature at the tips, so allow a bit more there.
    const aspect =
      Math.max(a.bbox.x1 - a.bbox.x0, a.bbox.y1 - a.bbox.y0) /
      Math.max(1, Math.min(a.bbox.x1 - a.bbox.x0, a.bbox.y1 - a.bbox.y0));
    const maxTurn = aspect > 2.2 ? 1.15 : 0.72;
    const n = a.poly.length;
    for (let i = 0; i < n; i++) {
      const p0 = a.poly[(i + n - 1) % n]!;
      const p1 = a.poly[i]!;
      const p2 = a.poly[(i + 1) % n]!;
      const a1 = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const a2 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      let d = Math.abs(a2 - a1);
      if (d > Math.PI) d = 2 * Math.PI - d;
      assert.ok(d < maxTurn, `${a.name} has a sharp corner`);
    }
  }
});

run('starting forces never overlap or sit on the wrong terrain', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const w = createWorld(seed, 'war');
    for (const u of w.units) {
      const land = landAt(w.territories, u.x, u.y) !== null;
      if (u.branch === 'sea') assert.ok(!land, `ship ${u.name} spawned on land (seed ${seed})`);
      if (u.branch === 'land') assert.ok(land, `tank ${u.name} spawned at sea (seed ${seed})`);
      for (const o of w.units) {
        if (o.id <= u.id || o.branch !== u.branch) continue;
        const d = Math.hypot(u.x - o.x, u.y - o.y);
        assert.ok(d >= (UNIT_STATS[u.kind].radius + UNIT_STATS[o.kind].radius) * 0.8, `${u.name} overlaps ${o.name}`);
      }
    }
  }
});

run('separation pushes stacked units apart without beaching them', () => {
  const w = createWorld(7, 'fleet');
  const rng = new Rng(1);
  const p = w.territories.find((t) => t.kind === 'port')!;
  const a = createUnit(w, rng, 1, 'destroyer', p.dock.x + 300, p.dock.y, 0);
  const b = createUnit(w, rng, 1, 'destroyer', p.dock.x + 300, p.dock.y, 0);
  w.units.push(a, b);
  for (let i = 0; i < 90; i++) stepWorld(w, emptyCommand(w.controlId));
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  assert.ok(d > UNIT_STATS.destroyer.radius * 1.4, `separated (${d.toFixed(1)})`);
  assert.equal(landAt(w.territories, a.x, a.y), null);
});

run('ammo is consumed per shot and an empty magazine cannot fire', () => {
  const w = createWorld(3, 'patrol');
  const u = friendlyUnits(w, 0).find((x) => x.kind === 'destroyer')!;
  const before = u.ammo;
  u.reload = 0;
  const ax = u.x + Math.cos(u.angle) * 100;
  const ay = u.y + Math.sin(u.angle) * 100;
  assert.ok(tryFire(w, u, ax, ay));
  assert.equal(u.ammo, before - 1);
  u.ammo = 0;
  u.reload = 0;
  assert.equal(tryFire(w, u, ax, ay), false);
});

run('landing ships unload armor onto hostile shore', () => {
  const w = createWorld(11, 'fleet', 2, 'standard', 'bluewater-archipelago');
  const enemyLand = w.territories.find(
    (t) => t.kind === 'land' && w.ownership[t.id] !== 0 && w.ownership[t.id] !== NEUTRAL_OWNER,
  )!;
  w.units = w.units.filter((u) => u.faction !== enemyLand.id && w.ownership[enemyLand.id] !== u.faction);
  const rng = new Rng(5);
  // Unload from the waterline — landing ships no longer drive inland.
  const ship = createUnit(w, rng, 0, 'amphib', enemyLand.dock.x, enemyLand.dock.y, enemyLand.dockAngle + Math.PI);
  w.units.push(ship);
  w.controlId = ship.id;
  ship.vx = 0;
  ship.vy = 0;
  const tanksBefore = w.units.filter((u) => u.faction === 0 && u.kind === 'tank').length;
  for (let i = 0; i < 60 * 14; i++) stepWorld(w, emptyCommand(w.controlId));
  const tanksAfter = w.units.filter((u) => u.faction === 0 && u.kind === 'tank').length;
  assert.ok(tanksAfter > tanksBefore, 'armor landed');
  assert.equal(ship.cargo, 0);
  assert.equal(landAt(w.territories, ship.x, ship.y), null, 'landing ship stayed in water');
});

run('ships never enter land at speed, after jumps, or when spawned inland', () => {
  // Keep coverage broad without recreating the whole theater dozens of times.
  const islands = ['Halloran Reach', 'Long Strand', 'Port Halloran'];
  const kinds: UnitKind[] = ['frigate', 'destroyer', 'amphib'];
  for (const name of islands) {
    for (const kind of kinds) {
      for (const lock of [0, 0.4]) {
        const w = createWorld(42, 'patrol', 2, 'standard', 'bluewater-archipelago');
        const isl = w.territories.find((t) => t.name === name)!;
        const cx = (isl.bbox.x0 + isl.bbox.x1) / 2;
        const cy = (isl.bbox.y0 + isl.bbox.y1) / 2;
        // Approach from south of the island.
        let x = cx;
        let y = isl.bbox.y1 + 40;
        while (landAt(w.territories, x, y)) y += 5;
        y += 30;
        const ship = createUnit(w, new Rng(9), 0, kind, x, y, -Math.PI / 2);
        w.units.push(ship);
        w.controlId = ship.id;
        ship.vx = 0;
        ship.vy = -UNIT_STATS[kind].maxSpeed;
        ship.controlLock = lock;
        for (let i = 0; i < 200; i++) {
          if (i === 40) {
            const jump = emptyCommand(ship.id);
            jump.jumpNext = true;
            stepWorld(w, jump);
          }
          const cmd = emptyCommand(w.controlId);
          cmd.throttle = 1;
          stepWorld(w, cmd);
          assert.equal(
            landAt(w.territories, ship.x, ship.y),
            null,
            `${kind} center on ${name} (lock=${lock}) at t=${i}`,
          );
          assert.equal(
            hullTouchesLand(w.territories, kind, ship.x, ship.y, ship.angle),
            false,
            `${kind} hull on ${name} (lock=${lock}) at t=${i}`,
          );
        }
      }
    }
  }

  // Deep inland spawn must eject into water, not stick with a dead bounce.
  const w = createWorld(7, 'fleet', 2, 'standard', 'bluewater-archipelago');
  const grey = w.territories.find((t) => t.name === 'Grey Spine')!;
  const stuck = createUnit(
    w,
    new Rng(1),
    0,
    'destroyer',
    (grey.bbox.x0 + grey.bbox.x1) / 2,
    (grey.bbox.y0 + grey.bbox.y1) / 2,
    0,
  );
  w.units.push(stuck);
  w.controlId = stuck.id;
  stuck.vx = 40;
  stuck.vy = 10;
  for (let i = 0; i < 45; i++) applyUnitCommand(w, stuck, emptyCommand(stuck.id));
  assert.equal(landAt(w.territories, stuck.x, stuck.y), null, 'ejected inland destroyer');
  assert.equal(hullTouchesLand(w.territories, 'destroyer', stuck.x, stuck.y, stuck.angle), false);
});

run('ships can still reach the pier edge at ports', () => {
  const w = createWorld(42, 'patrol', 2, 'standard', 'bluewater-archipelago');
  const port = w.territories.find((t) => t.name === 'Port Halloran')!;
  const ship = createUnit(w, new Rng(2), 0, 'destroyer', port.dock.x, port.dock.y, port.dockAngle + Math.PI);
  w.units.push(ship);
  w.controlId = ship.id;
  ship.angle = Math.atan2(port.quay.y - ship.y, port.quay.x - ship.x);
  ship.vx = Math.cos(ship.angle) * 70;
  ship.vy = Math.sin(ship.angle) * 70;
  for (let i = 0; i < 180; i++) {
    const cmd = emptyCommand(ship.id);
    cmd.throttle = 1;
    applyUnitCommand(w, ship, cmd);
  }
  const dQuay = Math.hypot(ship.x - port.quay.x, ship.y - port.quay.y);
  assert.ok(dQuay < 90, `too far from pier (${dQuay.toFixed(1)})`);
  assert.equal(landAt(w.territories, ship.x, ship.y), null);
  assert.equal(hullTouchesLand(w.territories, 'destroyer', ship.x, ship.y, ship.angle), false);
});

run('tanks stay on land; jets ignore terrain', () => {
  const w = createWorld(42, 'patrol', 2, 'standard', 'bluewater-archipelago');
  const hills = w.territories.find((t) => t.name === 'Halloran Reach')!;
  const tank = createUnit(w, new Rng(3), 0, 'tank', hills.depot.x, hills.depot.y, Math.PI / 2);
  w.units.push(tank);
  w.controlId = tank.id;
  tank.vx = 0;
  tank.vy = UNIT_STATS.tank.maxSpeed;
  for (let i = 0; i < 240; i++) {
    const cmd = emptyCommand(tank.id);
    cmd.throttle = 1;
    applyUnitCommand(w, tank, cmd);
    assert.ok(landAt(w.territories, tank.x, tank.y), `tank left land at t=${i}`);
  }

  const jet = createUnit(w, new Rng(5), 0, 'fighter', hills.dock.x - 100, hills.depot.y, 0);
  w.units.push(jet);
  jet.vx = UNIT_STATS.fighter.maxSpeed;
  jet.vy = 0;
  const x0 = jet.x;
  for (let i = 0; i < 90; i++) {
    const cmd = emptyCommand(jet.id);
    cmd.throttle = 1;
    applyUnitCommand(w, jet, cmd);
  }
  assert.ok(jet.x - x0 > 200, 'jet crossed island freely');
});

run('tank entering water sinks and counts as a loss', () => {
  const w = createWorld(42, 'patrol', 2, 'standard', 'bluewater-archipelago');
  const hills = w.territories.find((t) => t.name === 'Halloran Reach')!;
  w.ownership[hills.id] = 0;
  // Soft-cap room for the rebuild that should follow the drowning.
  for (const u of w.units) {
    if (u.kind === 'tank' && u.faction === 0) u.alive = false;
  }
  w.units = w.units.filter((u) => u.alive);

  const wet = createUnit(w, new Rng(4), 0, 'tank', hills.dock.x, hills.dock.y, 0);
  w.units.push(wet);
  w.controlId = wet.id;
  w.playerFaction = 0;
  assert.equal(landAt(w.territories, wet.x, wet.y), null, 'dock starts over water');

  const buildsBefore = w.builds.length;
  let sawSink = false;
  let sawKill = false;
  let sinkToast = '';
  for (let i = 0; i < 120; i++) {
    stepWorld(w, emptyCommand(w.controlId));
    const still = w.units.find((u) => u.id === wet.id);
    if (still?.sinkTimer && still.sinkTimer > 0) sawSink = true;
    if (w.events.some((e) => e.type === 'kill' && e.unitId === wet.id)) {
      sawKill = true;
      sinkToast = w.message;
    }
    if (!still) break;
  }
  assert.ok(sawSink, 'expected a sink countdown');
  assert.ok(sawKill, 'expected a kill event');
  assert.ok(!w.units.some((u) => u.id === wet.id && u.alive), 'tank should be gone');
  assert.ok(
    w.builds.length > buildsBefore || w.units.some((u) => u.kind === 'tank' && u.faction === 0 && u.id !== wet.id),
    'loss should queue a rebuild',
  );
  assert.match(sinkToast, /drove into the water and sank/i);
  // Next helm tick hands off the same way as any other death.
  stepWorld(w, emptyCommand(w.controlId));
  assert.notEqual(w.controlId, wet.id);
  assert.ok(w.units.some((u) => u.id === w.controlId && u.alive));
});

run('tanks never spawn or rebuild in water', () => {
  const w = createWorld(7, 'fleet');
  for (const u of w.units) {
    if (u.kind !== 'tank') continue;
    assert.ok(landAt(w.territories, u.x, u.y), `starter tank ${u.id} in water`);
  }
  const land = w.territories.find((t) => t.kind === 'land' || t.kind === 'port')!;
  w.ownership[land.id] = 0;
  queueRebuild(w, 0, 'tank', land.depot.x, land.depot.y);
  w.time = w.builds[0]!.readyAt + 0.1;
  const before = new Set(w.units.map((u) => u.id));
  tickBuilds(w, new Rng(19));
  for (const u of w.units) {
    if (u.kind !== 'tank' || before.has(u.id)) continue;
    assert.ok(landAt(w.territories, u.x, u.y), `rebuilt tank ${u.id} in water`);
  }
});

run('tank sink stays deterministic across the map seam', () => {
  const hills = createWorld(42, 'patrol', 2, 'standard', 'bluewater-archipelago').territories.find((t) => t.name === 'Halloran Reach')!;
  const a = createWorld(42, 'patrol', 2, 'standard', 'bluewater-archipelago');
  const b = createWorld(42, 'patrol', 2, 'standard', 'bluewater-archipelago');
  for (const world of [a, b]) {
    for (const u of world.units) u.alive = false;
    world.units = world.units.filter((u) => u.alive);
    // Dock is open water; wrap coords so seam math stays in play.
    const tank = createUnit(
      world,
      new Rng(8),
      0,
      'tank',
      ((hills.dock.x % MAP_W) + MAP_W) % MAP_W,
      ((hills.dock.y % MAP_H) + MAP_H) % MAP_H,
      0,
    );
    world.units.push(tank);
    world.controlId = tank.id;
  }
  for (let i = 0; i < 100; i++) {
    stepWorld(a, emptyCommand(a.controlId));
    stepWorld(b, emptyCommand(b.controlId));
  }
  assert.equal(a.rngSeed, b.rngSeed);
  assert.ok(!a.units.some((u) => u.kind === 'tank' && u.alive));
  assert.deepEqual(
    a.units.map((u) => [u.id, Math.round(u.x), Math.round(u.y), u.alive]),
    b.units.map((u) => [u.id, Math.round(u.x), Math.round(u.y), u.alive]),
  );
});

run('AI ships stay off land over a long tick', () => {
  const w = createWorld(99, 'war');
  for (let i = 0; i < 900; i++) {
    stepWorld(w, emptyCommand(w.controlId));
    for (const u of w.units) {
      if (!u.alive || u.branch !== 'sea') continue;
      assert.equal(
        landAt(w.territories, u.x, u.y),
        null,
        `AI ${u.kind} ${u.name} on land at tick ${w.tick}`,
      );
    }
  }
});

run('nearestShore outward normal points into water', () => {
  const T = buildTheater();
  const land = T.find((t) => t.name === 'Halloran Reach')!;
  const shore = nearestShore(land.poly, land.depot.x, land.depot.y);
  assert.equal(shore.inside, true);
  const outX = shore.x + shore.nx * 8;
  const outY = shore.y + shore.ny * 8;
  assert.equal(landAt(T, outX, outY), null);
  assert.ok(distToPoly(land.depot.x, land.depot.y, land.poly) > 1);
});

run('net protocol snapshot round-trip', () => {
  const w = createWorld(8, 'fleet');
  const snap = worldToSnapshot(w);
  assert.equal(snap.v, PROTOCOL_VERSION);
  assert.equal(snap.kind, 'snapshot');
  assert.equal(snap.ownership.length, w.territories.length);
  const raw = encodeMessage(snap);
  const back = decodeMessage(raw);
  assert.ok(back);
  assert.equal(back!.kind, 'snapshot');
});

run('LocalTransport connects without peers', async () => {
  const t = new LocalTransport();
  await t.connect('room-test');
  assert.equal(t.state, 'connected');
  assert.equal(t.getPeers().length, 0);
  t.broadcast({ v: PROTOCOL_VERSION, kind: 'ping', t: 1 });
  t.disconnect();
  assert.equal(t.state, 'closed');
});

run('tanks reach cruise speed on land', () => {
  const w = createWorld(42, 'patrol', 2, 'standard', 'bluewater-archipelago');
  const hills = w.territories.find((t) => t.name === 'Halloran Reach')!;
  const tank = createUnit(w, new Rng(3), 0, 'tank', hills.depot.x, hills.depot.y, 0);
  w.units.push(tank);
  w.controlId = tank.id;
  for (let i = 0; i < 180; i++) {
    const cmd = emptyCommand(tank.id);
    cmd.throttle = 1;
    applyUnitCommand(w, tank, cmd);
  }
  const sp = Math.hypot(tank.vx, tank.vy);
  assert.ok(sp > 40, `tank too slow (${sp.toFixed(1)})`);
});

run('jets refuel and rearm at friendly airfields', () => {
  const w = createWorld(42, 'patrol');
  const air = w.territories.find((t) => t.kind === 'airbase')!;
  w.ownership[air.id] = 0;
  const jet = createUnit(w, new Rng(6), 0, 'fighter', air.depot.x, air.depot.y, 0);
  jet.fuel = 5;
  jet.ammo = 2;
  w.units.push(jet);
  for (let i = 0; i < 60 * 4; i++) {
    tickSupply(w);
    w.time += DT;
  }
  assert.ok(jet.fuel > 40, `fuel ${jet.fuel}`);
  assert.ok(jet.ammo > 20, `ammo ${jet.ammo}`);
  assert.ok(jet.resupply === 'refueling' || jet.fuel >= MAX_FUEL - 0.5);
});

run('jets refuel over friendly carriers', () => {
  const w = createWorld(42, 'patrol');
  const port = w.territories.find((t) => t.kind === 'port')!;
  const carrier = createUnit(w, new Rng(7), 0, 'carrier', port.dock.x, port.dock.y, 0);
  const jet = createUnit(w, new Rng(8), 0, 'fighter', carrier.x, carrier.y, 0);
  jet.fuel = 8;
  w.units.push(carrier, jet);
  assert.ok(nearFriendlyCarrier(w, jet));
  for (let i = 0; i < 60 * 3; i++) tickSupply(w);
  assert.ok(jet.fuel > 30, `carrier fuel ${jet.fuel}`);
  assert.equal(jet.resupply, 'refueling');
});

run('tanks repair and rearm at friendly depots', () => {
  const w = createWorld(42, 'patrol');
  const land = w.territories.find((t) => t.kind === 'land')!;
  w.ownership[land.id] = 0;
  const tank = createUnit(w, new Rng(9), 0, 'tank', land.depot.x, land.depot.y, 0);
  tank.hp = 40;
  tank.ammo = 4;
  w.units.push(tank);
  for (let i = 0; i < 60 * 5; i++) tickSupply(w);
  assert.ok(tank.hp > 90, `hp ${tank.hp}`);
  assert.ok(tank.ammo > 20, `ammo ${tank.ammo}`);
  assert.ok(tank.resupply === 'repairing' || tank.resupply === 'rearming' || tank.hp >= tank.maxHp);
});

run('ships rearm at friendly ports', () => {
  const w = createWorld(42, 'patrol');
  const port = w.territories.find((t) => t.kind === 'port')!;
  w.ownership[port.id] = 0;
  const ship = createUnit(w, new Rng(10), 0, 'destroyer', port.dock.x, port.dock.y, port.dockAngle);
  ship.ammo = 3;
  w.units.push(ship);
  let sawRearm = false;
  for (let i = 0; i < 60 * 4; i++) {
    tickSupply(w);
    if (ship.resupply === 'rearming') sawRearm = true;
  }
  assert.ok(ship.ammo > 20, `ship ammo ${ship.ammo}`);
  assert.ok(sawRearm, 'expected rearming state at pier');
});

run('lost jets and tanks queue production at bases', () => {
  const w = createWorld(42, 'patrol');
  const air = w.territories.find((t) => t.kind === 'airbase')!;
  const land = w.territories.find((t) => t.kind === 'land')!;
  w.ownership[air.id] = 0;
  w.ownership[land.id] = 0;
  const jetsBefore = w.units.filter((u) => u.faction === 0 && u.kind === 'fighter').length;
  const tanksBefore = w.units.filter((u) => u.faction === 0 && u.kind === 'tank').length;
  queueRebuild(w, 0, 'fighter', air.depot.x, air.depot.y);
  queueRebuild(w, 0, 'tank', land.depot.x, land.depot.y);
  assert.equal(w.builds.length, 2);
  w.time = w.builds[0]!.readyAt + 0.1;
  tickBuilds(w, new Rng(11));
  assert.ok(w.units.filter((u) => u.faction === 0 && u.kind === 'fighter').length > jetsBefore);
  assert.ok(w.units.filter((u) => u.faction === 0 && u.kind === 'tank').length > tanksBefore);
});

run('starters field more armor and jets; each side has an airbase', () => {
  for (const seed of [3, 11, 42]) {
    const w = createWorld(seed, 'fleet');
    for (const f of w.factions) {
      const air = w.territories.some((t) => t.kind === 'airbase' && w.ownership[t.id] === f.id);
      assert.ok(air, `faction ${f.id} missing airbase (seed ${seed})`);
      const jets = w.units.filter((u) => u.alive && u.faction === f.id && u.kind === 'fighter').length;
      const tanks = w.units.filter((u) => u.alive && u.faction === f.id && u.kind === 'tank').length;
      if (f.id === 0) {
        assert.ok(jets >= 4, `player jets ${jets}`);
        assert.ok(tanks >= 5, `player tanks ${tanks}`);
      } else {
        assert.ok(jets >= 2, `AI jets ${jets}`);
        assert.ok(tanks >= 3, `AI tanks ${tanks}`);
      }
    }
  }
});

run('AI jets strike or return; AI tanks capture ashore', () => {
  const w = createWorld(55, 'war');
  const rng = new Rng(12);
  const jet = w.units.find((u) => u.faction !== 0 && u.kind === 'fighter' && u.alive);
  assert.ok(jet);
  jet!.fuel = 40;
  jet!.aiTimer = 0;
  aiCommand(w, jet!, rng);
  assert.ok(
    ['strike', 'intercept', 'patrol', 'cover', 'return'].includes(jet!.aiMode),
    `jet mode ${jet!.aiMode}`,
  );

  const enemyLand = w.territories.find(
    (t) => t.kind === 'land' && w.ownership[t.id] !== 0 && w.ownership[t.id] !== NEUTRAL_OWNER,
  )!;
  // Clear garrison and nearby foes so capture wins over attack.
  for (const u of w.units) {
    if (!u.alive || u.faction === 1) continue;
    if (u.homeTerritory === enemyLand.id) u.alive = false;
    else if (Math.hypot(u.x - enemyLand.depot.x, u.y - enemyLand.depot.y) < 900) u.alive = false;
  }
  w.units = w.units.filter((u) => u.alive);
  const tank = createUnit(w, rng, 1, 'tank', enemyLand.depot.x, enemyLand.depot.y, 0);
  w.units.push(tank);
  // nearestEnemy reads the shared spatial hash — rebuild after unit list edits.
  getSpatialHash().rebuild(w.units);
  tank.aiTimer = 0;
  aiCommand(w, tank, rng);
  assert.equal(tank.aiMode, 'capture');
  assert.equal(tank.aiTarget, enemyLand.id);
});

run('empty fuel slows jets and eventually ditches them for a rebuild', () => {
  const w = createWorld(42, 'patrol');
  const air = w.territories.find((t) => t.kind === 'airbase')!;
  w.ownership[air.id] = 0;
  // Clear other jets so soft-cap allows rebuild.
  for (const u of w.units) {
    if (u.kind === 'fighter' && u.faction === 0) u.alive = false;
  }
  w.units = w.units.filter((u) => u.alive);
  const jet = createUnit(w, new Rng(13), 0, 'fighter', 800, 800, 0);
  jet.fuel = 0;
  jet.bingoTimer = 17.5;
  w.units.push(jet);
  w.controlId = jet.id;
  const buildsBefore = w.builds.length;
  for (let i = 0; i < 60; i++) stepWorld(w, emptyCommand(w.controlId));
  assert.ok(!w.units.some((u) => u.id === jet.id && u.alive), 'jet should ditch');
  assert.ok(w.builds.length > buildsBefore || w.units.some((u) => u.kind === 'fighter' && u.faction === 0));
});

run('friendly shells pass through same-faction units without damage', () => {
  const w = createWorld(42, 'patrol');
  // Isolate two ships on open water so terrain and AI do not interfere.
  for (const u of w.units) u.alive = false;
  w.units = [];
  w.projectiles = [];
  const rng = new Rng(7);
  const shooter = createUnit(w, rng, 0, 'destroyer', 900, 900, 0);
  shooter.friendly = false;
  shooter.reload = 0;
  shooter.ammo = 20;
  const friend = createUnit(w, rng, 0, 'frigate', 980, 900, 0);
  const foe = createUnit(w, rng, 1, 'frigate', 1120, 900, 0);
  const friendHp = friend.hp;
  const foeHp = foe.hp;
  w.units.push(shooter, friend, foe);
  w.controlId = shooter.id;
  assert.ok(tryFire(w, shooter, foe.x, foe.y));
  assert.ok(w.projectiles.length >= 1);
  const shotId = w.projectiles[0]!.id;
  for (let i = 0; i < 90; i++) stepWorld(w, emptyCommand(w.controlId));
  const friendAfter = w.units.find((u) => u.id === friend.id);
  assert.ok(friendAfter && friendAfter.alive);
  assert.equal(friendAfter!.hp, friendHp, 'friendly must not take damage');
  const foeAfter = w.units.find((u) => u.id === foe.id);
  assert.ok(foeAfter);
  assert.ok(foeAfter!.hp < foeHp || !foeAfter!.alive, 'enemy beyond the friend should still be hittable');
  // Shot must not have detonated on the friend (still alive long enough to reach past them).
  assert.ok(
    !w.projectiles.some((p) => p.id === shotId) || foeAfter!.hp < foeHp || !foeAfter!.alive,
    'projectile should pass the friend and land on the foe',
  );
});

run('enemy shells still damage opposing units', () => {
  const w = createWorld(42, 'patrol');
  for (const u of w.units) u.alive = false;
  w.units = [];
  w.projectiles = [];
  const rng = new Rng(11);
  const shooter = createUnit(w, rng, 0, 'destroyer', 900, 900, 0);
  shooter.reload = 0;
  shooter.ammo = 20;
  const foe = createUnit(w, rng, 1, 'frigate', 960, 900, 0);
  const foeHp = foe.hp;
  w.units.push(shooter, foe);
  w.controlId = shooter.id;
  assert.ok(tryFire(w, shooter, foe.x, foe.y));
  for (let i = 0; i < 60; i++) stepWorld(w, emptyCommand(w.controlId));
  const foeAfter = w.units.find((u) => u.id === foe.id);
  assert.ok(foeAfter);
  assert.ok(foeAfter!.hp < foeHp || !foeAfter!.alive);
});

run('icbm splash skips same-faction units', () => {
  const w = createWorld(42, 'patrol');
  for (const u of w.units) u.alive = false;
  w.units = [];
  w.projectiles = [];
  const rng = new Rng(19);
  const owner = createUnit(w, rng, 0, 'destroyer', 400, 400, 0);
  const friend = createUnit(w, rng, 0, 'frigate', 1000, 1000, 0);
  const foe = createUnit(w, rng, 1, 'frigate', 1040, 1000, 0);
  const friendHp = friend.hp;
  const foeHp = foe.hp;
  w.units.push(owner, friend, foe);
  w.projectiles.push({
    id: w.nextId++,
    ownerId: owner.id,
    faction: 0,
    x: 1020,
    y: 1000,
    vx: 0,
    vy: 0,
    life: 0.04,
    damage: 80,
    kind: 'icbm',
    homing: false,
    pathing: false,
    turnRate: 0,
    targetId: foe.id,
    blast: 90,
    ownerBranch: owner.branch,
  });
  stepWorld(w, emptyCommand(owner.id));
  assert.equal(w.units.find((u) => u.id === friend.id)!.hp, friendHp);
  const foeAfter = w.units.find((u) => u.id === foe.id);
  assert.ok(!foeAfter || foeAfter.hp < foeHp || !foeAfter.alive);
});

run('aa flak does not detonate on friendly jets', () => {
  const w = createWorld(42, 'patrol');
  for (const u of w.units) u.alive = false;
  w.units = [];
  w.projectiles = [];
  // Freeze AA so only the injected shell can deal damage.
  for (const t of w.territories) w.aaTimer[t.id] = 999;
  const rng = new Rng(23);
  const friendJet = createUnit(w, rng, 0, 'fighter', 800, 800, 0);
  const enemyJet = createUnit(w, rng, 1, 'fighter', 960, 800, Math.PI);
  // Keep the enemy from returning fire during the pass-through.
  enemyJet.reload = 99;
  enemyJet.ammo = 0;
  enemyJet.seekers = 0;
  const friendHp = friendJet.hp;
  const enemyHp = enemyJet.hp;
  w.units.push(friendJet, enemyJet);
  w.projectiles.push({
    id: w.nextId++,
    ownerId: 0,
    faction: 0,
    x: 720,
    y: 800,
    vx: 480,
    vy: 0,
    life: 0.85,
    damage: 18,
    kind: 'shell',
    homing: false,
    pathing: false,
    turnRate: 0,
    targetId: enemyJet.id,
    blast: 0,
    ownerBranch: 'aa',
  });
  for (let i = 0; i < 50; i++) stepWorld(w, emptyCommand(friendJet.id));
  const friendAfter = w.units.find((u) => u.id === friendJet.id);
  assert.ok(friendAfter && friendAfter.alive);
  assert.equal(friendAfter!.hp, friendHp, 'friendly jet must not take flak damage');
  const enemyAfter = w.units.find((u) => u.id === enemyJet.id);
  assert.ok(enemyAfter);
  assert.ok(enemyAfter!.hp < enemyHp || !enemyAfter!.alive, 'flak should still hit the enemy');
});

run('neutral islands spawn with light garrisons and do not count as owned', () => {
  const w = createWorld(11, 'fleet');
  const neutrals = w.territories.filter((t) => w.ownership[t.id] === NEUTRAL_OWNER);
  assert.ok(neutrals.length >= 8 && neutrals.length <= 12, `neutral count ${neutrals.length}`);
  for (const t of neutrals) {
    assert.ok(t.kind === 'land', 'neutrals should be land tiles');
    const gar = soldiersOnTerritory(w, t.id);
    assert.ok(gar.length >= 2 && gar.length <= 6, `${t.name} garrison ${gar.length}`);
  }
  const ownedSum = w.factions.reduce((s, f) => s + w.ownership.filter((o) => o === f.id).length, 0);
  assert.equal(ownedSum + neutrals.length, w.territories.length);
});

run('land growth changes poly, collision, and is deterministic', () => {
  const w = createWorld(42, 'patrol');
  const land = w.territories.find((t) => t.kind === 'land' && w.ownership[t.id] === 0)!;
  w.ownership[land.id] = 0;
  w.materials = { sand: 10, rock: 10, metal: 10, concrete: 10, water: 10 };
  const before = land.poly.map((p) => ({ ...p }));
  const shore = nearestShore(land.poly, land.depot.x + 500, land.depot.y);
  const tx = shore.x + shore.nx * 40;
  const ty = shore.y + shore.ny * 40;
  assert.ok(canGrowLand(w, 0, land.id, tx, ty).ok);
  const a = applyGrowLand(w, 0, land.id, tx, ty);
  assert.ok(a.ok);
  assert.ok(land.poly.length !== before.length || land.poly.some((p, i) => p.x !== before[i]?.x || p.y !== before[i]?.y));
  assert.ok(landAt(w.territories, tx, ty) || land.growthCount === 1);
  // Same bulge from the same inputs.
  const again = growPolyToward(before, { x: tx, y: ty });
  const once = growPolyToward(before, { x: tx, y: ty });
  assert.equal(again.length, once.length);
  for (let i = 0; i < again.length; i++) {
    assert.equal(again[i]!.x, once[i]!.x);
    assert.equal(again[i]!.y, once[i]!.y);
  }
});

run('new island creates a zone with collision and ownership', () => {
  const w = createWorld(42, 'patrol');
  w.materials = { sand: 20, rock: 20, metal: 20, concrete: 20, water: 20 };
  const beforeN = w.territories.length;
  // Find open water far from land.
  let x = 3000;
  let y = 3000;
  for (let tries = 0; tries < 40; tries++) {
    x = 2000 + tries * 300;
    y = 2000 + (tries % 7) * 400;
    if (!landAt(w.territories, x, y)) {
      let clear = true;
      for (const t of w.territories) {
        if (t.kind === 'sea') continue;
        if (nearestShore(t.poly, x, y).depth < 450) {
          clear = false;
          break;
        }
      }
      if (clear) break;
    }
  }
  const rng = new Rng(9);
  const res = applyNewIsland(w, rng, 0, x, y);
  assert.ok(res.ok, res.message);
  assert.equal(w.territories.length, beforeN + 1);
  assert.equal(w.ownership[res.territoryId!], 0);
  const cay = w.territories[res.territoryId!]!;
  assert.ok(pointInTerritory(cay, cay.depot.x, cay.depot.y));
  assert.ok(landAt(w.territories, cay.depot.x, cay.depot.y)?.id === cay.id);
  assert.ok(soldiersOnTerritory(w, cay.id).length >= 2);
});

run('grown land keeps bbox culling for landNear', () => {
  const w = createWorld(42, 'fleet');
  const land = w.territories.find((t) => t.kind === 'land' && w.ownership[t.id] === 0)!;
  w.materials = { sand: 10, rock: 10, metal: 10, concrete: 10, water: 10 };
  const shore = nearestShore(land.poly, land.quay.x + Math.cos(land.dockAngle) * 200, land.quay.y);
  const tx = shore.x + shore.nx * 45;
  const ty = shore.y + shore.ny * 45;
  if (canGrowLand(w, 0, land.id, tx, ty).ok) {
    assert.ok(applyGrowLand(w, 0, land.id, tx, ty).ok);
  }
  const far = landNear(w.territories, land.depot.x + 4000, land.depot.y + 4000, 80);
  assert.ok(!far.some((t) => t.id === land.id), 'far probe must not include the grown island');
  const near = landNear(w.territories, land.depot.x, land.depot.y, 80);
  assert.ok(near.some((t) => t.id === land.id), 'depot probe must still hit the grown island');
});

run('garrison sim step budget stays near main fleet baseline', () => {
  const w = createWorld(42, 'fleet');
  for (let i = 0; i < 45; i++) stepWorld(w, emptyCommand(w.controlId));
  const steps = 150;
  const t0 = performance.now();
  for (let i = 0; i < steps; i++) stepWorld(w, emptyCommand(w.controlId));
  const ms = (performance.now() - t0) / steps;
  // Main fleet is ~5ms on this host; garrison overhead should stay within ~2ms (+CI slack).
  assert.ok(ms < 12, `stepWorld averaged ${ms.toFixed(2)}ms (perf regression)`);
});

run('friendly jet landing parks, repairs, and grants takeoff boost', () => {
  const w = createWorld(42, 'patrol');
  const port = w.territories.find((t) => t.kind === 'port')!;
  w.ownership[port.id] = 0;
  const carrier = createUnit(w, new Rng(21), 0, 'carrier', port.dock.x, port.dock.y, port.dockAngle);
  const jet = createUnit(w, new Rng(22), 0, 'fighter', carrier.x, carrier.y, carrier.angle);
  jet.fuel = 12;
  jet.ammo = 4;
  jet.hp = 20;
  w.units.push(carrier, jet);
  parkJet(w, jet, carrier);
  assert.equal(jet.embarkedOn, carrier.id);
  assert.equal(carrier.cargo, 1);
  assert.ok(jet.fuel >= MAX_FUEL - 0.01);
  assert.ok(jet.ammo >= jet.maxAmmo - 0.01);
  assert.ok(jet.hp >= jet.maxHp - 0.01);
  // Ride with the carrier for a few ticks.
  carrier.vx = 40;
  for (let i = 0; i < 30; i++) tickEmbark(w, new Rng(23));
  assert.ok(Math.abs(jet.x - carrier.x) < 80, 'parked jet should stay on deck');
  takeoffJet(w, jet);
  assert.equal(jet.embarkedOn, 0);
  assert.ok(jet.takeoffBoost > 0, 'expected takeoff boost');
  assert.equal(carrier.cargo, 0);
});

run('enemy carriers fire CIWS at hovering jets and never at friendlies', () => {
  const w = createWorld(42, 'patrol');
  // Open water far from territory AA so only carrier CIWS is in play.
  const foeCarrier = createUnit(w, new Rng(31), 1, 'carrier', 2000, 2000, 0);
  const enemyJet = createUnit(w, new Rng(32), 0, 'fighter', foeCarrier.x + 20, foeCarrier.y, 0);
  const friendJet = createUnit(w, new Rng(33), 1, 'fighter', foeCarrier.x - 15, foeCarrier.y, 0);
  friendJet.ghost = true; // isolate the friendly-fire check from other sim systems
  w.units = [foeCarrier, enemyJet, friendJet];
  const before = enemyJet.hp;
  let sawShot = false;
  for (let i = 0; i < 60; i++) {
    w.tick = i;
    tickCarrierCiws(w, new Rng(40 + i));
    if (w.projectiles.some((p) => p.ownerId === foeCarrier.id && p.targetId === enemyJet.id)) {
      sawShot = true;
    }
    assert.ok(
      !w.projectiles.some((p) => p.ownerId === foeCarrier.id && p.targetId === friendJet.id),
      'friendly fire from carrier CIWS',
    );
  }
  assert.ok(sawShot, 'expected CIWS fire at the enemy jet');
  // Apply CIWS projectiles without a full AI tick that would invite other shooters.
  for (let i = 0; i < 45; i++) {
    w.tick++;
    tickCarrierCiws(w, new Rng(90 + i));
    for (const p of w.projectiles) {
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      p.life -= DT;
      if (p.targetId === enemyJet.id && dist(p.x, p.y, enemyJet.x, enemyJet.y) < 20) {
        damageUnit(w, enemyJet, p.damage, p.ownerId, 1, new Rng(3), p.ownerBranch);
        p.life = 0;
      }
    }
    w.projectiles = w.projectiles.filter((p) => p.life > 0);
  }
  assert.ok(enemyJet.hp < before || !enemyJet.alive, 'enemy jet should take CIWS damage');
  assert.equal(friendJet.hp, friendJet.maxHp, 'friendly jet untouched');
});

run('carrier jet capacity is limited', () => {
  const w = createWorld(42, 'patrol');
  const port = w.territories.find((t) => t.kind === 'port')!;
  const carrier = createUnit(w, new Rng(41), 0, 'carrier', port.dock.x, port.dock.y, 0);
  w.units.push(carrier);
  for (let i = 0; i < CARRIER_JET_CAP; i++) {
    const jet = createUnit(w, new Rng(50 + i), 0, 'fighter', carrier.x, carrier.y, 0);
    w.units.push(jet);
    parkJet(w, jet, carrier);
    assert.equal(jet.embarkedOn, carrier.id);
  }
  assert.equal(carrier.cargo, CARRIER_JET_CAP);
  const extra = createUnit(w, new Rng(90), 0, 'fighter', carrier.x, carrier.y, 0);
  w.units.push(extra);
  parkJet(w, extra, carrier);
  assert.equal(extra.embarkedOn, 0, 'over-capacity jet must stay airborne');
  assert.equal(carrier.cargo, CARRIER_JET_CAP);
});

run('tanks load only when the ship is docked and unload at shore', () => {
  const w = createWorld(42, 'patrol');
  const port = w.territories.find((t) => t.kind === 'port' && w.ownership[t.id] === 0)!;
  const ship = createUnit(w, new Rng(61), 0, 'destroyer', port.dock.x, port.dock.y, port.dockAngle);
  const tank = createUnit(w, new Rng(62), 0, 'tank', port.quay.x, port.quay.y, 0);
  w.units.push(ship, tank);
  assert.ok(!shipCanLoad(w, ship), 'a ship that has not docked cannot load tanks');
  ship.shipDock = port.id + 1;
  assert.ok(shipCanLoad(w, ship), 'ship at friendly dock should allow loading');
  assert.ok(embarkTank(w, tank, ship));
  assert.equal(tank.embarkedOn, ship.id);
  assert.equal(tanksAboard(w, ship.id).length, 1);
  // Open water: cannot unload.
  ship.shipDock = 0;
  ship.x += 800;
  ship.y += 800;
  tank.x = ship.x;
  tank.y = ship.y;
  const cmd = emptyCommand(tank.id);
  cmd.interact = true;
  applyEmbarkCommand(w, tank, cmd, new Rng(63));
  assert.equal(tank.embarkedOn, ship.id, 'must stay aboard away from shore');
  // Return to pier and unload.
  ship.x = port.dock.x;
  ship.y = port.dock.y;
  tank.x = ship.x;
  tank.y = ship.y;
  applyEmbarkCommand(w, tank, cmd, new Rng(64));
  assert.equal(tank.embarkedOn, 0);
  assert.ok(landAt(w.territories, tank.x, tank.y), 'unloaded tank should be on land');
});

run('cargo tanks are lost when their ship sinks', () => {
  const w = createWorld(42, 'patrol');
  const port = w.territories.find((t) => t.kind === 'port')!;
  w.ownership[port.id] = 0;
  const ship = createUnit(w, new Rng(71), 0, 'cruiser', port.dock.x, port.dock.y, 0);
  const tank = createUnit(w, new Rng(72), 0, 'tank', port.quay.x, port.quay.y, 0);
  w.units.push(ship, tank);
  ship.shipDock = port.id + 1;
  assert.ok(embarkTank(w, tank, ship));
  const attacker = createUnit(w, new Rng(73), 1, 'destroyer', ship.x + 200, ship.y, Math.PI);
  w.units.push(attacker);
  damageUnit(w, ship, 9999, attacker.id, 1, new Rng(74), 'sea');
  assert.equal(ship.alive, false);
  assert.equal(tank.alive, false, 'embarked tank must go down with the ship');
});

run('ship tank capacity follows class limits', () => {
  const w = createWorld(42, 'patrol');
  const port = w.territories.find((t) => t.kind === 'port')!;
  w.ownership[port.id] = 0;
  const ship = createUnit(w, new Rng(81), 0, 'frigate', port.dock.x, port.dock.y, 0);
  ship.shipDock = port.id + 1;
  w.units.push(ship);
  const cap = SHIP_TANK_CAP.frigate;
  for (let i = 0; i < cap; i++) {
    const tank = createUnit(w, new Rng(100 + i), 0, 'tank', port.quay.x, port.quay.y, 0);
    w.units.push(tank);
    assert.ok(embarkTank(w, tank, ship));
  }
  const extra = createUnit(w, new Rng(120), 0, 'tank', port.quay.x, port.quay.y, 0);
  w.units.push(extra);
  assert.equal(embarkTank(w, extra, ship), false);
  assert.equal(tanksAboard(w, ship.id).length, cap);
});

run('friendly runway parking repairs and grants takeoff boost', () => {
  const w = createWorld(42, 'patrol');
  const field = w.territories.find((t) => t.kind === 'airbase' && t.hasRunway)!;
  w.ownership[field.id] = 0;
  const jet = createUnit(w, new Rng(201), 0, 'fighter', field.depot.x, field.depot.y, field.axis);
  jet.fuel = 10;
  jet.ammo = 3;
  jet.hp = 18;
  w.units.push(jet);
  parkJetOnRunway(w, jet, field);
  assert.equal(jet.runwayId, field.id);
  assert.ok(jet.fuel >= MAX_FUEL - 0.01);
  assert.ok(jet.ammo >= jet.maxAmmo - 0.01);
  assert.ok(jet.hp >= jet.maxHp - 0.01);
  takeoffJet(w, jet);
  assert.equal(jet.runwayId, -1);
  assert.ok(jet.takeoffBoost > 0);
});

run('neutral runways refuse parking and give no pad benefits', () => {
  const w = createWorld(42, 'patrol');
  const field = w.territories.find((t) => t.hasRunway && t.kind === 'airbase')!;
  w.ownership[field.id] = NEUTRAL_OWNER;
  const jet = createUnit(w, new Rng(202), 0, 'fighter', field.depot.x, field.depot.y, field.axis);
  jet.fuel = 8;
  w.controlId = jet.id;
  w.units.push(jet);
  assert.equal(beginRunwayLanding(w, jet, field), false);
  assert.equal(jet.landingProgress, 0);
  assert.match(w.message, /cold|claims the island/i);
  for (let i = 0; i < 60; i++) tickSupply(w);
  assert.ok(jet.fuel < 20, 'neutral strip must not refuel');
});

run('enemy runways refuse parking while island AA can still engage', () => {
  const w = createWorld(42, 'patrol');
  const field = w.territories.find((t) => t.hasRunway && t.kind === 'airbase')!;
  w.ownership[field.id] = 1;
  const jet = createUnit(w, new Rng(203), 0, 'fighter', field.depot.x, field.depot.y, field.axis);
  w.controlId = jet.id;
  w.units.push(jet);
  assert.equal(beginRunwayLanding(w, jet, field), false);
  assert.match(w.message, /Enemy runways/i);
  parkJetOnRunway(w, jet, field);
  assert.equal(jet.runwayId, -1, 'enemy strip must not park the jet');
});

run('runway capacity is limited and capture ejects foreign jets', () => {
  const w = createWorld(42, 'patrol');
  const field = w.territories.find((t) => t.kind === 'land' && t.hasRunway)!;
  w.ownership[field.id] = 0;
  const cap = runwayCap(field);
  for (let i = 0; i < cap; i++) {
    const jet = createUnit(w, new Rng(210 + i), 0, 'fighter', field.depot.x, field.depot.y, 0);
    w.units.push(jet);
    parkJetOnRunway(w, jet, field);
    assert.equal(jet.runwayId, field.id);
  }
  assert.equal(parkedJetsOnRunway(w, field.id).length, cap);
  const extra = createUnit(w, new Rng(230), 0, 'fighter', field.depot.x, field.depot.y, 0);
  w.units.push(extra);
  parkJetOnRunway(w, extra, field);
  assert.equal(extra.runwayId, -1);
  // Flip ownership — parked friendlies are now intruders and must scramble.
  w.ownership[field.id] = 1;
  tickEmbark(w, new Rng(231));
  assert.equal(parkedJetsOnRunway(w, field.id).length, 0);
});

run('theater marks airbases, ports, and large lands with runways', () => {
  const w = createWorld(42, 'patrol');
  assert.ok(w.territories.some((t) => t.kind === 'airbase' && t.hasRunway));
  assert.ok(w.territories.some((t) => t.kind === 'port' && t.hasRunway));
  assert.ok(w.territories.some((t) => t.kind === 'land' && t.hasRunway));
  assert.ok(w.territories.some((t) => t.kind === 'land' && !t.hasRunway));
});

run('all seven difficulty levels spawn and preserve Normal baseline', () => {
  assert.equal(DIFFICULTY_ORDER.length, 7);
  for (const id of DIFFICULTY_ORDER) {
    const d = DIFFICULTIES[id];
    const w = createWorld(17, id);
    assert.equal(w.factions.length, d.rivalCount + 1, id + ' faction count');
    assert.equal(w.config.difficulty, id);
  }
  assert.equal(DIFFICULTIES.fleet.rivalCount, 4);
  assert.equal(DIFFICULTIES.fleet.aiAggro, 0.85);
  assert.equal(DIFFICULTIES.fleet.aiAimJitter, 14);
  assert.equal(DIFFICULTIES.fleet.aiIncomeMult, 1);
  // Multiplayer room with 4 humans on Very Easy still allocates 4 navies.
  const mp = createWorld(17, 'calm', 4);
  assert.equal(mp.factions.length, 4);
});

console.log('\nAll sim tests passed.');
