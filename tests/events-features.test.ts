import assert from 'node:assert/strict';
import { createWorld, stepWorld } from '../src/sim/sim';
import { Rng } from '../src/sim/rng';
import { isLandKind } from '../src/sim/map';
import {
  nextSupplyDropDelay,
  spawnSupplyDropWave,
  SUPPLY_DROP_MAX_PER_WAVE,
  SUPPLY_DROP_MAX_SEC,
  SUPPLY_DROP_MIN_SEC,
} from '../src/sim/supplyDrops';
import {
  buyIslandUpgrade,
  getIslandUpgrades,
  ISLAND_UPGRADES,
  isRevealedByRadar,
  tickIslandUpgrades,
} from '../src/sim/islandUpgrades';
import { computeMatchMedals, statFor } from '../src/sim/medals';
import {
  applyTreatyCommand,
  proposeIslandTrade,
  proposeSupplyShare,
  respondToTreatyDeal,
  tickTreaties,
} from '../src/sim/treaties';
import {
  getFactionHiddenGoals,
  GRAND_BONUS_SUPPLY,
  HIDDEN_GOALS_PER_FACTION,
  hiddenGoalsForPeer,
  tickHiddenGoals,
} from '../src/sim/hiddenGoals';
import {
  PIRATE_BOUNTY_SUPPLY,
  RICH_ISLAND_CLAIM_SUPPLY,
  spawnPirateRaid,
  spawnRichIsland,
  spawnStormFront,
  stepMapEvents,
} from '../src/sim/mapEvents';
import { applyCapture } from '../src/sim/capture';
import { decodeCommand, encodeCommand } from '../src/sim/powers/worldCmd';
import { resolveSlash } from '../src/ui/runCommand';
import { PROTOCOL_VERSION, worldToSnapshot } from '../src/net/protocol';
import { applySnapshot } from '../src/net/apply';

function run(name: string, fn: () => void): void {
  fn();
  console.log('ok — ' + name);
}

run('supply drop intervals stay between 5s and 120s', () => {
  const rng = new Rng(12345);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 300; i++) {
    const d = nextSupplyDropDelay(rng);
    assert.ok(d >= SUPPLY_DROP_MIN_SEC && d <= SUPPLY_DROP_MAX_SEC, `delay ${d} out of [5, 120]`);
    if (d < min) min = d;
    if (d > max) max = d;
  }
  assert.ok(min < 15 && max > 105, 'intervals should span the 5..120s range');
});

run('supply drop waves spawn 0..min(20, islandCount) on distinct land islands (multi & 1-island KOTH)', () => {
  const wMulti = createWorld(77, 'fleet', 2, 'standard');
  const rng = new Rng(99);
  const landCount = wMulti.territories.filter((t) => isLandKind(t.kind)).length;
  const cap = Math.min(SUPPLY_DROP_MAX_PER_WAVE, landCount);
  let sawZero = false;
  let sawPositive = false;
  for (let k = 0; k < 60; k++) {
    wMulti.supplies = [];
    const drops = spawnSupplyDropWave(wMulti, rng);
    assert.ok(drops.length >= 0 && drops.length <= cap, `wave count ${drops.length} exceeds cap ${cap}`);
    const tids = new Set(drops.map((d) => d.territoryId));
    assert.equal(tids.size, drops.length, 'each drop in a wave lands on a distinct island');
    if (drops.length === 0) sawZero = true;
    if (drops.length > 0) sawPositive = true;
  }
  assert.ok(sawZero && sawPositive, 'waves should produce both 0 and >0 counts');

  // King of the Hill single giant island (Mount Halcyon)
  const wKoth = createWorld(88, 'fleet', 2, 'kinghill');
  const kothLand = wKoth.territories.filter((t) => isLandKind(t.kind));
  assert.equal(kothLand.length, 1);
  for (let k = 0; k < 25; k++) {
    wKoth.supplies = [];
    const drops = spawnSupplyDropWave(wKoth, rng);
    assert.ok(drops.length === 0 || drops.length === 1);
    if (drops.length === 1) assert.equal(drops[0]!.territoryId, kothLand[0]!.id);
  }
});

run('collecting a supply drop awards supply and increments match stats', () => {
  const w = createWorld(101, 'fleet', 2);
  const u = w.units.find((x) => x.alive && x.faction === 0)!;
  const beforeTreasury = w.factions[0]!.treasury;
  w.supplies = [
    { id: 9999, x: u.x, y: u.y, kind: 'supply', alive: true, value: 110, territoryId: 0, chute: 1 },
  ];
  stepWorld(w, null);
  assert.equal(w.supplies.length, 0, 'supply drop consumed');
  assert.ok(w.factions[0]!.treasury >= beforeTreasury + 110, 'treasury increased by drop value');
  assert.equal(statFor(w, 0)!.supplyDropsCollected, 1);
});

run('island upgrades can be bought, block duplicates, fire battery, repair friendlies, and reveal radar', () => {
  const w = createWorld(202, 'fleet', 2);
  const owned = w.territories.find((t) => isLandKind(t.kind) && w.ownership[t.id] === 0)!;
  const enemy = w.territories.find((t) => isLandKind(t.kind) && w.ownership[t.id] === 1)!;
  w.factions[0]!.treasury = 500;

  assert.equal(buyIslandUpgrade(w, 0, enemy.id, 'battery').ok, false, 'cannot upgrade enemy island');
  assert.equal(buyIslandUpgrade(w, 0, owned.id, 'battery').ok, true);
  assert.equal(buyIslandUpgrade(w, 0, owned.id, 'battery').ok, false, 'cannot buy same upgrade twice');
  assert.equal(buyIslandUpgrade(w, 0, owned.id, 'repairDock').ok, true);
  assert.equal(buyIslandUpgrade(w, 0, owned.id, 'radar').ok, true);

  const expectedSpent =
    ISLAND_UPGRADES.battery.cost + ISLAND_UPGRADES.repairDock.cost + ISLAND_UPGRADES.radar.cost;
  assert.equal(w.factions[0]!.treasury, 500 - expectedSpent);
  assert.equal(statFor(w, 0)!.upgradesBuilt, 3);
  const up = getIslandUpgrades(w, owned.id);
  assert.ok(up.battery && up.repairDock && up.radar);

  // Radar reveals point near island
  assert.equal(isRevealedByRadar(w, 0, owned.depot.x + 100, owned.depot.y), true);

  // Coastal battery fires at nearby enemy ship
  const foeShip = w.units.find((u) => u.alive && u.faction === 1 && u.branch === 'sea')!;
  foeShip.x = owned.depot.x + 220;
  foeShip.y = owned.depot.y;
  const projsBefore = w.projectiles.length;
  w.batteryTimers![owned.id] = 0;
  // Repair dock heals damaged friendly unit nearby
  const myUnit = w.units.find((u) => u.alive && u.faction === 0 && u.branch === 'sea')!;
  myUnit.x = owned.kind === 'port' ? owned.dock.x : owned.depot.x;
  myUnit.y = owned.kind === 'port' ? owned.dock.y : owned.depot.y;
  myUnit.hp = Math.max(10, myUnit.maxHp - 40);
  const hpBefore = myUnit.hp;

  w.tick = 12; // repairPulse tick
  stepWorld(w, null);
  assert.ok(w.projectiles.length > projsBefore || foeShip.hp < foeShip.maxHp, 'coastal battery fired');
  assert.ok(myUnit.hp > hpBefore, 'repair dock healed friendly ship');
  void tickIslandUpgrades;
});

run('treaty deals support trading islands and sharing supply income', () => {
  const w = createWorld(303, 'fleet', 2);
  const rng = new Rng(303);
  const myIsland = w.territories.find((t) => isLandKind(t.kind) && w.ownership[t.id] === 0)!;
  const theirIsland = w.territories.find((t) => isLandKind(t.kind) && w.ownership[t.id] === 1)!;

  // Supply sharing requires an active treaty first
  assert.equal(proposeSupplyShare(w, 0, 1, 20).ok, false);

  // Form a treaty
  applyTreatyCommand(w, 0, 'offer', 1);
  applyTreatyCommand(w, 1, 'accept', 0);

  // Propose and accept 25% supply sharing
  assert.equal(proposeSupplyShare(w, 0, 1, 25).ok, true);
  assert.equal(respondToTreatyDeal(w, 1, 0, true, rng).ok, true);
  assert.equal(w.treaties!.supplyShares!.length, 2);
  assert.equal(statFor(w, 0)!.treatyDealsMade, 1);

  // Trade islands
  assert.equal(proposeIslandTrade(w, 0, 1, myIsland.id, theirIsland.id).ok, true);
  assert.equal(respondToTreatyDeal(w, 1, 0, true, rng).ok, true);
  assert.equal(w.ownership[myIsland.id], 1);
  assert.equal(w.ownership[theirIsland.id], 0);

  // Advance treaty time for medal tracking
  w.time += 75;
  tickTreaties(w, rng, 1 / 60);
  assert.ok(statFor(w, 0)!.longestTreatySec >= 75);

  // Breaking treaty clears supply sharing deals
  applyTreatyCommand(w, 0, 'break', 1);
  assert.equal(w.treaties!.supplyShares!.length, 0);
});

run('hidden side goals are private per faction and pay large rewards + grand bonus', () => {
  const w = createWorld(404, 'fleet', 2);
  const rng = new Rng(404);
  const p0 = getFactionHiddenGoals(w, 0);
  const p1 = getFactionHiddenGoals(w, 1);
  assert.equal(p0.length, HIDDEN_GOALS_PER_FACTION);
  assert.equal(p1.length, HIDDEN_GOALS_PER_FACTION);

  // Secrecy filter: peer 0 never sees faction 1's hidden goals
  const filtered0 = hiddenGoalsForPeer(w, 0);
  assert.ok(filtered0[0] && filtered0[0]!.length === HIDDEN_GOALS_PER_FACTION);
  assert.equal(filtered0[1], undefined);

  // Complete all 3 goals for faction 0 and verify treasury surge + grand bonus
  const st0 = statFor(w, 0)!;
  st0.supplyDropsCollected = 10;
  st0.upgradesBuilt = 10;
  st0.piratesSunk = 10;
  st0.richIslandsClaimed = 2;
  st0.unitsDestroyed = 20;
  st0.longestTreatySec = 200;
  st0.treatyDealsMade = 5;
  for (const g of p0) {
    if (g.kind === 'claimTarget' && g.territoryId !== undefined) {
      w.ownership[g.territoryId] = 0;
    }
    if (g.kind === 'sinkCapital') g.progress = g.target;
  }
  const beforeT = w.factions[0]!.treasury;
  tickHiddenGoals(w, rng);
  assert.ok(p0.every((g) => g.done && g.paid), 'all 3 hidden goals marked done and paid');
  assert.equal(st0.hiddenGoalsDone, 3);
  assert.ok(w.factions[0]!.treasury >= beforeT + GRAND_BONUS_SUPPLY, 'grand bonus supply awarded');
});

run('all three map events (storms, pirate raids, rich neutral island) work cleanly', () => {
  const w = createWorld(505, 'fleet', 2);
  const rng = new Rng(505);

  // 1. Storm front moves and affects units inside
  const storm = spawnStormFront(w, rng);
  const sx0 = storm.x;
  const sy0 = storm.y;
  stepMapEvents(w, rng);
  assert.ok(storm.x !== sx0 || storm.y !== sy0, 'storm front moves each tick');

  // 2. Pirate raid spawns raiders, takes damage from navy shells, and pays bounty when sunk
  const raiders = spawnPirateRaid(w, rng);
  assert.ok(raiders.length >= 2 && raiders.length <= 4);
  const p0 = raiders[0]!;
  const beforeT = w.factions[0]!.treasury;
  w.projectiles.push({
    id: w.nextId++,
    ownerId: 1,
    faction: 0,
    x: p0.x,
    y: p0.y,
    vx: 0,
    vy: 0,
    life: 1,
    damage: 200,
    kind: 'shell',
    homing: false,
    pathing: false,
    turnRate: 0,
    targetId: 0,
    blast: 0,
    ownerBranch: 'sea',
  });
  stepMapEvents(w, rng);
  assert.equal(p0.alive, false, 'pirate raider sunk by navy shell');
  assert.equal(w.factions[0]!.treasury, beforeT + PIRATE_BOUNTY_SUPPLY);
  assert.equal(statFor(w, 0)!.piratesSunk, 1);

  // 3. Rich neutral island lights up and pays bonus on capture
  const rich = spawnRichIsland(w, rng)!;
  assert.ok(rich && rich.territoryId >= 0);
  // Clear any enemy soldiers on that island and position a player unit to capture
  for (const u of w.units) {
    if (u.kind === 'soldier' && u.homeTerritory === rich.territoryId) u.alive = false;
  }
  const myUnit = w.units.find((u) => u.alive && u.faction === 0)!;
  const rt = w.territories[rich.territoryId]!;
  myUnit.x = rt.depot.x;
  myUnit.y = rt.depot.y;
  w.ownership[rich.territoryId] = -1;
  const beforeClaim = w.factions[0]!.treasury;
  assert.equal(applyCapture(w, rng, rich.territoryId, 0), true);
  assert.equal(w.factions[0]!.treasury, beforeClaim + RICH_ISLAND_CLAIM_SUPPLY);
  assert.equal(statFor(w, 0)!.richIslandsClaimed, 1);
});

run('end-of-match medals award distinct categories accurately', () => {
  const w = createWorld(606, 'fleet', 2);
  const s0 = statFor(w, 0)!;
  const s1 = statFor(w, 1)!;
  s0.islandsClaimed = 9;
  s1.islandsClaimed = 4;
  s0.longestTreatySec = 135;
  s1.unitsDestroyed = 14;
  s0.unitsDestroyed = 8;
  s0.supplyDropsCollected = 5;
  s0.upgradesBuilt = 4;
  s0.piratesSunk = 3;
  s0.hiddenGoalsDone = 3;
  s0.richIslandsClaimed = 1;

  const medals = computeMatchMedals(w);
  assert.equal(medals.length, 8);
  assert.equal(medals.find((m) => m.id === 'conqueror')?.faction, 0);
  assert.equal(medals.find((m) => m.id === 'destroyer')?.faction, 1);
  assert.equal(medals.find((m) => m.id === 'peacemaker')?.faction, 0);
  assert.equal(medals.find((m) => m.id === 'shadow')?.faction, 0);
});

run('new slash commands and wire encode/decode + protocol v10 snapshot roundtrip', () => {
  assert.equal(PROTOCOL_VERSION, 10);
  const w = createWorld(707, 'fleet', 2);
  const rng = new Rng(707);
  w.factions[0]!.treasury = 500;
  const owned = w.territories.find((t) => isLandKind(t.kind) && w.ownership[t.id] === 0)!;

  // Slash command parsing
  const flags = { god: false, angel: false, ghost: false, friendly: false, autoDrive: false, magnet: false, fleet: false };
  const upAct = resolveSlash('upgrade', ['battery', owned.name], flags, w);
  assert.equal(upAct.kind, 'world');
  if (upAct.kind === 'world') {
    assert.deepEqual(decodeCommand(encodeCommand(upAct.cmd)), upAct.cmd);
  }
  const shareAct = resolveSlash('sharesupply', ['red', '25'], flags, w);
  assert.equal(shareAct.kind, 'world');
  if (shareAct.kind === 'world') {
    assert.deepEqual(decodeCommand(encodeCommand(shareAct.cmd)), shareAct.cmd);
  }

  // Snapshot roundtrip (v10) with per-faction filtered hiddenGoals
  buyIslandUpgrade(w, 0, owned.id, 'radar');
  spawnStormFront(w, rng);
  spawnPirateRaid(w, rng);
  spawnRichIsland(w, rng);
  w.supplies = [{ id: 55, x: owned.depot.x, y: owned.depot.y, kind: 'supply', alive: true, value: 90, territoryId: owned.id, chute: 0.5 }];

  const snap = worldToSnapshot(w, [w.controlId], undefined, 1);
  assert.equal(snap.hiddenGoals?.[0], undefined, 'faction 1 snapshot must not leak faction 0 hidden goals');
  assert.equal(snap.hiddenGoals?.[1]?.length, HIDDEN_GOALS_PER_FACTION);

  const client = createWorld(707, 'fleet', 2);
  applySnapshot(client, snap);
  assert.equal(client.islandUpgrades?.[owned.id]?.radar, true);
  assert.equal(client.storms?.length, 1);
  assert.ok((client.pirates?.length ?? 0) >= 2);
  assert.equal(client.richIsland?.territoryId, w.richIsland?.territoryId);
  assert.equal(client.supplies.length, 1);
  assert.equal(client.hiddenGoals?.[0], undefined);
  assert.equal(client.hiddenGoals?.[1]?.length, HIDDEN_GOALS_PER_FACTION);
});
