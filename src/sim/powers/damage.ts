import { UNIT_STATS } from '../constants';
import type { Rng } from '../rng';
import type { UnitState, WorldState } from '../types';
import { sparedByOwner } from './spare';
import { effectiveStats } from './stats';

/**
 * Apply damage with spare list, god invuln, and angel mitigation.
 * weapon: 1 gun, 2 missile, 3 mine, 4 aura, 5 nuke/icbm
 */
export function damageUnit(
  world: WorldState,
  victim: UnitState,
  raw: number,
  attackerId: number,
  weapon: number,
  rng: Rng,
): void {
  if (!victim.alive) return;
  if (sparedByOwner(world, attackerId, victim)) return;
  if (victim.godMode) return;

  const st = effectiveStats(victim, world.shopHoming, world.shopPathing);
  let dmg = raw * st.damageTaken;
  if (dmg <= 0) return;

  victim.hp -= dmg;
  victim.sinceHit = 0;
  const attacker = world.units.find((u) => u.id === attackerId);
  world.events.push({
    type: 'hit',
    x: victim.x,
    y: victim.y,
    unitId: victim.id,
    otherId: attackerId,
    faction: attacker?.faction,
    value: dmg,
    weapon,
  });

  if (victim.hp > 0) return;

  victim.alive = false;
  victim.hp = 0;
  const big = UNIT_STATS[victim.kind].radius / 24;
  world.effects.push({
    id: world.nextId++,
    kind: 'explosion',
    x: victim.x,
    y: victim.y,
    angle: rng.range(0, Math.PI * 2),
    life: 0.9,
    maxLife: 0.9,
    scale: Math.max(0.9, big),
    faction: victim.faction,
  });
  world.events.push({
    type: 'kill',
    x: victim.x,
    y: victim.y,
    unitId: victim.id,
    otherId: attackerId,
    faction: attacker?.faction,
    value: weapon,
    weapon,
  });

  if (attacker && attacker.faction === world.playerFaction) {
    world.message =
      victim.branch === 'sea'
        ? `${victim.name} sunk.`
        : victim.branch === 'air'
          ? `${victim.name} down.`
          : `${victim.name} knocked out.`;
    world.messageT = 2.5;
  }

  if (world.boss?.unitIds.includes(victim.id)) {
    const left = world.boss.unitIds.filter((id) => world.units.some((u) => u.id === id && u.alive));
    if (left.length === 0) {
      world.boss.alive = false;
      world.message = 'Strike group down.';
      world.messageT = 3;
    }
  }
}
