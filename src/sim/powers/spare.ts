/**
 * Shared spare list for every damaging power (guns, missiles, rams, mines,
 * god aura, nuke, ICBM, freeze). One rule: skip self, escorts, friendlies,
 * ghost, and spawn-shielded targets.
 */
import type { FactionId, UnitState, WorldState } from '../types';

export interface SpareContext {
  attackerId: number;
  attackerFaction: FactionId;
  /** /friendly on the attacker. */
  friendly: boolean;
  /** Escort unit ids owned by the attacker (never valid hit targets). */
  escortIds?: ReadonlySet<number>;
}

/** True when victim must not take this attacker's damage. */
export function isSpared(
  _world: WorldState,
  ctx: SpareContext,
  victim: UnitState,
): boolean {
  if (!victim.alive) return true;
  if (victim.id === ctx.attackerId) return true;
  if (ctx.escortIds?.has(victim.id)) return true;
  if (victim.ghost) return true;
  if (victim.invuln > 0) return true;
  if (ctx.friendly && victim.faction === ctx.attackerFaction) return true;
  return false;
}

/** Build spare context from an attacking unit (and optional escort set). */
export function spareFromUnit(
  world: WorldState,
  attacker: UnitState | undefined | null,
  escortIds?: ReadonlySet<number>,
): SpareContext | null {
  if (!attacker) return null;
  return {
    attackerId: attacker.id,
    attackerFaction: attacker.faction,
    friendly: !!attacker.friendly,
    escortIds: escortIds ?? escortIdSet(world, attacker.id),
  };
}

export function escortIdSet(world: WorldState, ownerId: number): Set<number> {
  const s = new Set<number>();
  for (const e of world.escorts) {
    if (e.ownerId === ownerId) s.add(e.id);
  }
  return s;
}

/** Convenience: spared if we can resolve the attacker. */
export function sparedByOwner(
  world: WorldState,
  ownerId: number,
  victim: UnitState,
): boolean {
  const owner = world.units.find((u) => u.id === ownerId);
  const ctx = spareFromUnit(world, owner);
  if (!ctx) return victim.id === ownerId || victim.ghost || victim.invuln > 0;
  return isSpared(world, ctx, victim);
}
