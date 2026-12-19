import { UNIT_STATS } from '../constants';
import { unitDisplayName } from '../labels';
import { loseEmbarkedWithHost } from '../embark';
import type { Rng } from '../rng';
import type { Branch, UnitState, WorldState } from '../types';
import { sparedByOwner } from './spare';
import { effectiveStats } from './stats';
import { statFor } from '../medals';
import { noteCapitalKill } from '../hiddenGoals';

/**
 * Apply damage with spare list, god invuln, and angel mitigation.
 * weapon: 1 gun, 2 missile, 3 mine, 4 aura, 5 nuke/icbm
 * attackerBranch: locked at fire time (`'aa'` = ground flak).
 */
export function damageUnit(
  world: WorldState,
  victim: UnitState,
  raw: number,
  attackerId: number,
  weapon: number,
  rng: Rng,
  attackerBranch?: Branch | 'aa' | null,
): void {
  if (!victim.alive) return;
  if (sparedByOwner(world, attackerId, victim)) return;
  if (victim.godMode) return;

  const st = effectiveStats(victim, world.shopHoming, world.shopPathing);
  let dmg = raw * st.damageTaken;
  const attacker = world.units.find((u) => u.id === attackerId);
  const branch = attackerBranch ?? attacker?.branch ?? null;
  // Branch counters: jets hurt ships/tanks; guns and AA shred jets; tanks own land fights.
  if (branch === 'aa' && victim.branch === 'air') dmg *= 1.7;
  else if (branch === 'air' && victim.branch === 'sea') dmg *= 1.55;
  else if (branch === 'air' && victim.branch === 'land') dmg *= 1.35;
  else if (branch === 'sea' && victim.branch === 'air') dmg *= 1.85;
  else if (branch === 'land' && victim.branch === 'air') dmg *= 0.55;
  else if (branch === 'land' && victim.branch === 'land') dmg *= 1.15;
  if (victim.kind === 'tank' && world.shopTankPlate > 0) {
    dmg *= Math.max(0.55, 1 - world.shopTankPlate * 0.12);
  }
  if (dmg <= 0) return;

  victim.hp -= dmg;
  victim.sinceHit = 0;
  if (attacker) {
    const aStat = statFor(world, attacker.faction);
    if (aStat) aStat.damageDealt += dmg;
  }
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
  const vStat = statFor(world, victim.faction);
  if (vStat) vStat.unitsLost += 1;
  if (attacker && attacker.faction !== victim.faction) {
    const aStat = statFor(world, attacker.faction);
    if (aStat) aStat.unitsDestroyed += 1;
    if (victim.kind === 'carrier' || victim.kind === 'cruiser') {
      noteCapitalKill(world, attacker.faction);
    }
  }
  if (victim.branch === 'sea') loseEmbarkedWithHost(world, victim);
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
    const victimLabel = unitDisplayName(world, victim);
    world.message =
      victim.branch === 'sea'
        ? `${victimLabel} was sunk.`
        : victim.branch === 'air'
          ? `${victimLabel} was shot down.`
          : `${victimLabel} was knocked out.`;
    world.messageT = 2.5;
  }

  // Kill credit for scaling. Only enemy units count, and escorts share their owner's tally.
  if (attacker && attacker.alive && attacker.faction !== victim.faction) {
    if (attacker.kind !== 'soldier') attacker.kills = (attacker.kills | 0) + 1;
  }

  if (world.boss?.unitIds.includes(victim.id)) {
    const left = world.boss.unitIds.filter((id) => world.units.some((u) => u.id === id && u.alive));
    if (left.length === 0) {
      world.boss.alive = false;
      world.message = 'The strike group is gone.';
      world.messageT = 3;
    }
  }
}
