import type { FactionId, UnitState, WorldState } from './types';

/**
 * Display label for a unit: human-driven units show just their username,
 * and every AI/bot unit carries a "[BOT]" tag.
 */
export function unitDisplayName(world: WorldState, unit: UnitState): string {
  const human = world.humanDrivers?.[unit.id];
  if (human) return human;
  return `[BOT] ${unit.name}`;
}

/** True when a real human player is currently driving this unit. */
export function unitIsHuman(world: WorldState, unitId: number): boolean {
  return Boolean(world.humanDrivers?.[unitId]);
}

/**
 * Display label for a faction on scoreboards and end screens:
 * human factions show the human player name(s) with no tag; AI factions get "[BOT]".
 */
export function factionDisplayName(world: WorldState, factionId: FactionId): string {
  const f = world.factions[factionId];
  if (!f) return '[BOT] Unknown';
  const humans = world.factionHumans?.[factionId];
  if (humans && humans.length > 0) return humans.join(', ');
  if (f.isPlayer) return world.playerName || f.name;
  return `[BOT] ${f.name}`;
}
