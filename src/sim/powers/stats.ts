/** God / angel / speed / size modifiers applied on top of base UNIT_STATS. */
import { UNIT_STATS } from '../constants';
import type { UnitKind, UnitState } from '../types';

export const GOD = {
  speed: 1.55,
  accel: 2.2,
  turn: 1.6,
  damage: 8,
  reload: 0.2,
  range: 1.35,
  missileDamage: 6,
  regen: 0.4,
  fireCd: 0.14,
  homingTurn: 6.5,
  homingRange: 1500,
  homingLife: 4.2,
} as const;

export const ANGEL = {
  hull: 2.2,
  damageTaken: 0.65,
  regenCombat: 0.08,
  regenCalm: 0.1,
  calmAfter: 4,
  speed: 1.3,
  accel: 1.35,
  turn: 1.3,
  reloadDiv: 1.5,
  damage: 1.6,
  extraMissiles: 2,
  homingTurn: 1.8,
  homingRange: 900,
} as const;

export const GOD_AURA_RADIUS = 320;
export const GOD_AURA_DPS_RIM = 40;
export const GOD_AURA_CENTER_BOOST = 0.45;
export const FREEZE_SECONDS = 10;
export const MAGNET_RANGE = 380;
export const SWAP_NEAR = 1200;
export const SWAP_COOLDOWN = 1.5;
export const MINE_ARM = 0.8;
export const MINE_LIFE = 45;
export const MINE_TRIGGER = 48;
export const MINE_BLAST = 140;
export const MINE_DAMAGE = 90;
export const MINE_COOLDOWN = 1.2;
export const NUKE_COOLDOWN = 3;
export const ESCORT_COUNT = 3;
export const ESCORT_SCALE = 0.56;
export const BOSS_AUTO_TIME = 60;
export const SPAWN_INVULN = 2.2;

export function godAuraDps(d: number): number {
  const t = Math.max(0, Math.min(1, 1 - d / GOD_AURA_RADIUS));
  return GOD_AURA_DPS_RIM * (1 + GOD_AURA_CENTER_BOOST * t);
}

export interface EffectiveStats {
  maxHp: number;
  accel: number;
  maxSpeed: number;
  turnRate: number;
  fireRange: number;
  fireDamage: number;
  fireCooldown: number;
  projectileSpeed: number;
  projectileLife: number;
  radius: number;
  maxAmmo: number;
  damageTaken: number;
  regen: number;
  guns: number;
  homing: boolean;
  pathing: boolean;
  homingTurn: number;
  homingRange: number;
}

/**
 * Kill scaling. Each enemy unit destroyed makes the killer a bit faster and
 * hit harder, up to KILL_BONUS_CAP kills. The count lives on the unit, so it
 * resets when that unit dies and a replacement rolls out.
 */
export const KILL_SPEED_PER = 0.03;
export const KILL_DAMAGE_PER = 0.06;
export const KILL_BONUS_CAP = 10;

export function killBonusKills(u: UnitState): number {
  const k = u.kills | 0;
  if (k <= 0 || u.isEscort || u.kind === 'soldier') return 0;
  return Math.min(KILL_BONUS_CAP, k);
}

export function killSpeedMul(u: UnitState): number {
  return 1 + KILL_SPEED_PER * killBonusKills(u);
}

export function killDamageMul(u: UnitState): number {
  return 1 + KILL_DAMAGE_PER * killBonusKills(u);
}

export function effectiveStats(u: UnitState, shopHoming = 0, shopPathing = false): EffectiveStats {
  const base = UNIT_STATS[u.kind as UnitKind];
  const speedMul = Math.max(0.5, Math.min(5, u.cmdSpeed || 1));
  const sizeMul = Math.max(0.4, Math.min(3, u.cmdSize || 1));
  let accel = base.accel;
  let maxSpeed = base.maxSpeed;
  let turnRate = base.turnRate;
  let fireDamage = base.fireDamage;
  let fireCooldown = base.fireCooldown;
  let fireRange = base.fireRange;
  let maxHp = base.maxHp;
  let damageTaken = 1;
  let regen = 0;
  let guns = u.gunsOverride > 0 ? u.gunsOverride : 1;
  let homing = shopHoming > 0 || u.godMode || u.angel;
  let pathing = shopPathing || u.godMode;
  let homingTurn = shopHoming > 0 ? 1.2 + shopHoming * 0.65 : 0;
  let homingRange = shopHoming > 0 ? 800 + shopHoming * 85 : 0;

  if (u.godMode) {
    accel *= GOD.accel;
    maxSpeed *= GOD.speed;
    turnRate *= GOD.turn;
    fireDamage *= GOD.damage;
    fireCooldown = GOD.fireCd;
    fireRange *= GOD.range;
    regen = GOD.regen;
    homing = true;
    pathing = true;
    homingTurn = GOD.homingTurn;
    homingRange = GOD.homingRange;
  } else if (u.angel) {
    maxHp = Math.round(base.maxHp * ANGEL.hull);
    damageTaken = ANGEL.damageTaken;
    regen = ANGEL.regenCalm;
    accel *= ANGEL.accel;
    maxSpeed *= ANGEL.speed;
    turnRate *= ANGEL.turn;
    fireDamage *= ANGEL.damage;
    fireCooldown /= ANGEL.reloadDiv;
    homing = true;
    homingTurn = Math.max(homingTurn, ANGEL.homingTurn);
    homingRange = Math.max(homingRange, ANGEL.homingRange);
  }

  // Jet service upgrades earned by landing and taking off again.
  if (u.kind === 'fighter' && u.vetSpeed > 0) {
    maxSpeed *= 1 + u.vetSpeed;
    accel *= 1 + u.vetSpeed;
  }
  if (u.kind === 'fighter' && u.vetTurn > 0) turnRate *= 1 + u.vetTurn;

  accel *= speedMul;
  maxSpeed *= speedMul;
  const kb = killBonusKills(u);
  if (kb > 0) {
    const ks = 1 + KILL_SPEED_PER * kb;
    accel *= ks;
    maxSpeed *= ks;
    fireDamage *= 1 + KILL_DAMAGE_PER * kb;
  }

  return {
    maxHp,
    accel,
    maxSpeed,
    turnRate,
    fireRange,
    fireDamage,
    fireCooldown,
    projectileSpeed: base.projectileSpeed,
    projectileLife: u.godMode ? GOD.homingLife : base.projectileLife,
    radius: base.radius * sizeMul,
    maxAmmo: base.maxAmmo + (u.angel ? ANGEL.extraMissiles : 0),
    damageTaken,
    regen,
    guns,
    homing,
    pathing,
    homingTurn,
    homingRange,
  };
}
