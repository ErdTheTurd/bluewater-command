/**
 * Shared spare list for every damaging power (guns, missiles, rams, mines,
 * god aura, nuke, ICBM, freeze). One rule: skip self, escorts, same faction,
 * ghost, and spawn-shielded targets. Friendly fire is always off.
 *
 * Exception: garrison soldiers on neutral islands fight every navy, so the
 * faction id they wear for art does not spare them from anyone else's fire.
 */
import { NEUTRAL_OWNER } from '../constants';
import type { FactionId, Projectile, UnitState, WorldState } from '../types';
import { areAllied } from '../treaties';

export interface SpareContext {
  attackerId: number;
  attackerFaction: FactionId;
  /** Legacy /friendly flag; same-faction units are always spared regardless. */
  friendly: boolean;
  /** Escort unit ids owned by the attacker (never valid hit targets). */
  escortIds?: ReadonlySet<number>;
}

/** Soldiers holding an unowned island — hostile to every navy. */
export function isNeutralDefender(world: WorldState, u: UnitState): boolean {
  return (
    u.alive &&
    u.kind === 'soldier' &&
    u.homeTerritory >= 0 &&
    world.ownership[u.homeTerritory] === NEUTRAL_OWNER
  );
}

/** True when victim must not take this attacker's damage. */
export function isSpared(
  world: WorldState,
  ctx: SpareContext,
  victim: UnitState,
): boolean {
  if (!victim.alive) return true;
  if (victim.id === ctx.attackerId) return true;
  if (ctx.escortIds?.has(victim.id)) return true;
  if (victim.ghost) return true;
  if (victim.invuln > 0) return true;
  if (victim.faction === ctx.attackerFaction) {
    if (isNeutralDefender(world, victim)) return false;
    return true;
  }
  if (world.treaties?.active.length && areAllied(world, victim.faction, ctx.attackerFaction)) return true;
  return false;
}

/**
 * Projectile hit/splash skip: same-faction units (and the shooter) are never
 * struck, so shots pass through instead of detonating on friendlies.
 * Uses projectile.faction so AA (ownerId 0) and dead shooters still work.
 * Neutral-island defenders are never skipped for faction match.
 */
export function projectileSkipsUnit(
  world: WorldState,
  p: Projectile,
  victim: UnitState,
): boolean {
  if (!victim.alive || victim.isEscort) return true;
  if (victim.id === p.ownerId) return true;
  if (p.ownerId === -999) return false; // Pirate raider projectiles can strike any navy.
  if (victim.faction === p.faction) {
    if (isNeutralDefender(world, victim)) return false;
    return true;
  }
  if (world.treaties?.active.length && areAllied(world, victim.faction, p.faction)) return true;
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
