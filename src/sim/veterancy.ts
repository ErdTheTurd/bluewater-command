/**
 * Jet service upgrades. Every completed land-then-takeoff cycle tunes that jet
 * a little, more so the longer it flew since its last landing. Upgrades last
 * until the jet is destroyed (a rebuilt jet is a fresh unit).
 */
import {
  MAX_FUEL,
  VET_AMMO_CAP,
  VET_AMMO_PER_CYCLE,
  VET_FULL_SORTIE,
  VET_FUEL_CAP,
  VET_FUEL_PER_CYCLE,
  VET_HULL_CAP,
  VET_HULL_PER_CYCLE,
  VET_MIN_SORTIE,
  VET_SPEED_CAP,
  VET_SPEED_MAX,
  VET_SPEED_MIN,
  VET_TURN_CAP,
  VET_TURN_MAX,
  VET_TURN_MIN,
} from './constants';
import { clamp } from './math';
import type { UnitState, WorldState } from './types';
import { syncSeekerCapacity } from './seekers';

/** Fuel tank size for a jet, including any fuel upgrades it earned. */
export function jetFuelCap(u: UnitState): number {
  return u.kind === 'fighter' ? MAX_FUEL + (u.vetFuel || 0) : MAX_FUEL;
}

export type CycleResult = 'none' | 'short' | 'upgraded';

/**
 * Called when a parked jet leaves its pad. Counts the sortie that ended at the
 * landing, applies the upgrades if it was long enough, and starts a new sortie.
 */
export function completeServiceCycle(world: WorldState, jet: UnitState): CycleResult {
  if (jet.kind !== 'fighter') return 'none';
  const sortie = jet.sortieTime || 0;
  jet.sortieTime = 0;
  const mine = jet.faction === world.playerFaction && jet.id === world.controlId;
  if (sortie < VET_MIN_SORTIE) {
    if (mine) {
      world.message = `${jet.name} is airborne. That flight was under ${VET_MIN_SORTIE} seconds, so it was too short to earn any upgrades.`;
      world.messageT = 3.2;
    }
    return 'short';
  }
  const f = clamp((sortie - VET_MIN_SORTIE) / (VET_FULL_SORTIE - VET_MIN_SORTIE), 0, 1);

  jet.vetSpeed = Math.min(VET_SPEED_CAP, (jet.vetSpeed || 0) + VET_SPEED_MIN + (VET_SPEED_MAX - VET_SPEED_MIN) * f);
  jet.vetTurn = Math.min(VET_TURN_CAP, (jet.vetTurn || 0) + VET_TURN_MIN + (VET_TURN_MAX - VET_TURN_MIN) * f);
  jet.vetFuel = Math.min(VET_FUEL_CAP, (jet.vetFuel || 0) + VET_FUEL_PER_CYCLE);

  const hullGain = Math.min(VET_HULL_PER_CYCLE, VET_HULL_CAP - (jet.vetHull || 0));
  if (hullGain > 0) {
    jet.vetHull = (jet.vetHull || 0) + hullGain;
    jet.maxHp += hullGain;
    jet.hp = Math.min(jet.maxHp, jet.hp + hullGain);
  }
  const ammoGain = Math.min(VET_AMMO_PER_CYCLE, VET_AMMO_CAP - (jet.vetAmmo || 0));
  if (ammoGain > 0) {
    jet.vetAmmo = (jet.vetAmmo || 0) + ammoGain;
    jet.maxAmmo += ammoGain;
    jet.ammo = Math.min(jet.maxAmmo, jet.ammo + ammoGain);
  }
  jet.vetLevel = (jet.vetLevel || 0) + 1;
  syncSeekerCapacity(jet);

  if (mine) {
    const pct = (jet.vetSpeed * 100).toFixed(1);
    world.message =
      f >= 0.75
        ? `Your engine picked up a little more speed after that long flight. ${jet.name} is at upgrade level ${jet.vetLevel}, with ${pct}% more engine speed.`
        : `Your engine picked up a tiny bit of speed after that flight. ${jet.name} is at upgrade level ${jet.vetLevel}, with ${pct}% more engine speed.`;
    world.messageT = 3.6;
  }
  return 'upgraded';
}
