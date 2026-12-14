import type { UnitState, WorldState } from './types';
import { friendlyUnits } from './units';

/** Slots 1..9 → unit id, or 0 if empty. Index 0 unused. */
export type ControlGroups = number[];

export function emptyControlGroups(): ControlGroups {
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
}

/** Bind player's living units to slots 1..n in spawn order. */
export function fillDefaultGroups(world: WorldState): ControlGroups {
  const g = emptyControlGroups();
  const friends = friendlyUnits(world, world.playerFaction);
  const n = Math.min(9, friends.length);
  for (let i = 0; i < n; i++) g[i + 1] = friends[i]!.id;
  return g;
}

export function assignGroup(groups: ControlGroups, slot: number, unitId: number): void {
  if (slot < 1 || slot > 9) return;
  groups[slot] = unitId > 0 ? unitId : 0;
}

export function groupUnit(groups: ControlGroups, slot: number, world: WorldState): UnitState | null {
  if (slot < 1 || slot > 9) return null;
  const id = groups[slot] ?? 0;
  if (!id) return null;
  return world.units.find((u) => u.id === id && u.alive && u.faction === world.playerFaction) ?? null;
}

/** Drop bindings whose units are gone. */
export function pruneControlGroups(groups: ControlGroups, world: WorldState): void {
  for (let s = 1; s <= 9; s++) {
    const id = groups[s] ?? 0;
    if (!id) continue;
    const u = world.units.find((x) => x.id === id && x.alive && x.faction === world.playerFaction);
    if (!u) groups[s] = 0;
  }
}
