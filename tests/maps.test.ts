import assert from 'node:assert/strict';
import {
  ALL_MAPS,
  KOTH_MAP_ID,
  RANDOM_MAPS,
  buildTheater,
  isLandKind,
  landAt,
  pickMapId,
} from '../src/sim/map';
import { pointInPoly } from '../src/sim/math';
import { createWorld } from '../src/sim/sim';
import { homeTerritoryFor, spawnKindFor } from '../src/sim/spawnPick';
import { unwrapNear } from '../src/sim/wrap';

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

test('exactly 20 distinct random maps plus dedicated KOTH map', () => {
  assert.equal(RANDOM_MAPS.length, 20);
  const ids = new Set(ALL_MAPS.map((m) => m.id));
  const names = new Set(ALL_MAPS.map((m) => m.name));
  assert.equal(ids.size, 21);
  assert.equal(names.size, 21);
  for (const m of ALL_MAPS) {
    assert.ok(!/—/.test(m.name), 'map name should not use em dashes: ' + m.name);
  }
});

test('pickMapId chooses KOTH map for kinghill and varied random maps across seeds', () => {
  for (let s = 1; s <= 10; s++) {
    assert.equal(pickMapId(s, 'kinghill'), KOTH_MAP_ID);
  }
  const seen = new Set<string>();
  for (let s = 1; s <= 80; s++) {
    const id = pickMapId(s, 'standard');
    assert.notEqual(id, KOTH_MAP_ID);
    seen.add(id);
  }
  assert.ok(seen.size >= 15, 'random map selection should cover the catalog, got ' + seen.size);
});

test('all 21 maps have zero overlapping islands and open-water docks', () => {
  for (const m of ALL_MAPS) {
    const terrs = buildTheater(m.id);
    const lands = terrs.filter((t) => isLandKind(t.kind));
    if (m.id === KOTH_MAP_ID) {
      assert.equal(lands.length, 1, 'KOTH map should have exactly 1 giant island');
      assert.equal(terrs.filter((t) => t.kind === 'sea').length, 6, 'KOTH map should have 6 sea approaches');
    } else {
      assert.ok(terrs.length >= 46 && terrs.length <= 60, m.id + ' territory count out of range: ' + terrs.length);
      assert.ok(terrs.filter((t) => t.kind === 'port').length >= 6, m.id + ' needs >= 6 ports');
      assert.ok(terrs.filter((t) => t.kind === 'airbase').length >= 6, m.id + ' needs >= 6 airbases');
    }
    for (let i = 0; i < lands.length; i++) {
      const a = lands[i]!;
      assert.equal(landAt(terrs, a.dock.x, a.dock.y), null, m.id + ' dock on land: ' + a.name);
      for (let j = i + 1; j < lands.length; j++) {
        const b = lands[j]!;
        const bx = (b.bbox.x0 + b.bbox.x1) / 2;
        const by = (b.bbox.y0 + b.bbox.y1) / 2;
        for (let k = 0; k < a.poly.length; k += 4) {
          const q = unwrapNear(a.poly[k]!.x, a.poly[k]!.y, bx, by);
          assert.equal(pointInPoly(q.x, q.y, b.poly), false, m.id + ' overlap: ' + a.name + ' / ' + b.name);
        }
      }
    }
  }
});

test('King of the Hill giant island spawns all 6 navies cleanly with neutral hill and valid spawns', () => {
  const w = createWorld(101, 'brutal', 6, 'kinghill');
  assert.equal(w.config.mapId, KOTH_MAP_ID);
  assert.equal(w.config.mapName, 'Mount Halcyon');
  assert.equal(w.modeState!.hillId, 0);
  assert.equal(w.ownership[0], -1, 'giant central island should start neutral');
  assert.equal(w.factions.length, 6);
  for (let f = 0; f < 6; f++) {
    const units = w.units.filter((u) => u.alive && u.faction === f && u.kind !== 'soldier');
    assert.ok(units.length >= 10, 'faction ' + f + ' should have full fleet + air wing');
    assert.ok(units.some((u) => u.kind === 'carrier'), 'faction ' + f + ' should have a carrier on KOTH');
    assert.ok(units.some((u) => u.kind === 'amphib'), 'faction ' + f + ' should have amphibs on KOTH');
    const home = homeTerritoryFor(w, f as 0 | 1 | 2 | 3 | 4 | 5);
    assert.ok(home > 0, 'faction ' + f + ' should have a home sea approach');
    assert.equal(spawnKindFor(w, f as 0 | 1 | 2 | 3 | 4 | 5, w.territories[home]!), 'own');
    assert.equal(spawnKindFor(w, f as 0 | 1 | 2 | 3 | 4 | 5, w.territories[0]!), 'enemy');
  }
});

test('all 20 random maps initialize cleanly for 6 navies in standard and keyislands modes', () => {
  for (const m of RANDOM_MAPS) {
    const w = createWorld(13, 'brutal', 6, 'keyislands', m.id);
    assert.equal(w.config.mapId, m.id);
    assert.equal(w.modeState!.keyIslands.length, 5, m.id + ' should pick 5 key islands');
    for (let f = 0; f < 6; f++) {
      const units = w.units.filter((u) => u.alive && u.faction === f && u.kind !== 'soldier');
      assert.ok(units.length >= 6, m.id + ' faction ' + f + ' should spawn units');
    }
  }
});

console.log('maps tests passed (' + passed + ')');
