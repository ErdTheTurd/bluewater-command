/** Shop coins + ICBM uses in localStorage. Progress survives reloads. */

import type { MaterialKind, MaterialStock } from '../types';
import { emptyMaterials } from '../constants';

export const COINS_KEY = 'bwc_coins_v1';
export const MAX_COIN_AMOUNT = 999_999_999_999;
export const ICBM_PACK_COST = 1_000_000;
export const ICBM_PACK_USES = 5;
export const ICBM_USES_MAX = 99_999;
export const HOMING_SHOP_MAX = 8;
export const HOMING_BASE_COST = 1_000_000;

export function materialUpgradeKey(kind: MaterialKind): string {
  switch (kind) {
    case 'sand':
      return 'materialSand';
    case 'rock':
      return 'materialRock';
    case 'metal':
      return 'materialMetal';
    case 'concrete':
      return 'materialConcrete';
    case 'water':
      return 'materialWater';
  }
}

export interface CoinSave {
  coins: number;
  icbmUses: number;
  /** Homing missile shop level 0..8. */
  homing: number;
  /** Island-pathing missiles unlocked. */
  pathing: boolean;
  /** Permanent upgrade levels. */
  upgrades: Record<string, number>;
}

export function materialsFromSave(s: CoinSave): MaterialStock {
  const m = emptyMaterials();
  const up = s.upgrades ?? {};
  m.sand = Math.max(0, Math.floor(up.materialSand ?? 0));
  m.rock = Math.max(0, Math.floor(up.materialRock ?? 0));
  m.metal = Math.max(0, Math.floor(up.materialMetal ?? 0));
  m.concrete = Math.max(0, Math.floor(up.materialConcrete ?? 0));
  m.water = Math.max(0, Math.floor(up.materialWater ?? 0));
  return m;
}

const DEFAULT: CoinSave = {
  coins: 0,
  icbmUses: 0,
  homing: 0,
  pathing: false,
  upgrades: {},
};

function clampCoins(n: unknown): number {
  const v = Math.floor(Number(n ?? 0));
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(MAX_COIN_AMOUNT, v));
}

function clampUses(n: unknown): number {
  const v = Math.floor(Number(n ?? 0));
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(ICBM_USES_MAX, v));
}

export function loadCoins(): CoinSave {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT, upgrades: {} };
    const raw = localStorage.getItem(COINS_KEY);
    if (!raw) return { ...DEFAULT, upgrades: {} };
    const j = JSON.parse(raw) as Partial<CoinSave>;
    return {
      coins: clampCoins(j.coins),
      icbmUses: clampUses(j.icbmUses),
      homing: Math.max(0, Math.min(HOMING_SHOP_MAX, Math.floor(Number(j.homing) || 0))),
      pathing: !!j.pathing,
      upgrades: j.upgrades && typeof j.upgrades === 'object' ? { ...j.upgrades } : {},
    };
  } catch {
    return { ...DEFAULT, upgrades: {} };
  }
}

export function saveCoins(s: CoinSave): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      COINS_KEY,
      JSON.stringify({
        coins: clampCoins(s.coins),
        icbmUses: clampUses(s.icbmUses),
        homing: s.homing,
        pathing: !!s.pathing,
        upgrades: s.upgrades,
      }),
    );
  } catch {
    /* private mode */
  }
}

export function grantCoins(amount: number): CoinSave {
  const s = loadCoins();
  s.coins = clampCoins(s.coins + Math.max(0, Math.floor(amount)));
  saveCoins(s);
  return s;
}

export function spendCoins(amount: number): CoinSave | null {
  const s = loadCoins();
  const cost = Math.max(0, Math.floor(amount));
  if (s.coins < cost) return null;
  s.coins -= cost;
  saveCoins(s);
  return s;
}

export function buyIcbmPack(): CoinSave | null {
  const s = spendCoins(ICBM_PACK_COST);
  if (!s) return null;
  s.icbmUses = clampUses(s.icbmUses + ICBM_PACK_USES);
  saveCoins(s);
  return s;
}

export function consumeIcbmUse(): boolean {
  const s = loadCoins();
  if (s.icbmUses < 1) return false;
  s.icbmUses -= 1;
  saveCoins(s);
  return true;
}

/**
 * Parses a coin amount: plain integers with optional comma/underscore separators
 * or shorthand k/m/b ("500k", "1m", "10m").
 */
export function parseCoinAmount(raw: string): number | null {
  let s = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  if (/^\d{1,3}([,_]\d{3})+(\.\d+)?[kmb]?$/.test(s)) s = s.replace(/[,_]/g, '');
  const m = /^(\d+(?:\.\d+)?|\.\d+)([kmb])?$/.exec(s);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  if (!m[2] && !Number.isInteger(base)) return null;
  const mult = m[2] === 'k' ? 1_000 : m[2] === 'm' ? 1_000_000 : m[2] === 'b' ? 1_000_000_000 : 1;
  const value = base * mult;
  if (!Number.isFinite(value)) return MAX_COIN_AMOUNT;
  const whole = Math.floor(value + 1e-6);
  if (whole <= 0) return null;
  return Math.min(whole, MAX_COIN_AMOUNT);
}

export type GiveCoinsParse =
  | { kind: 'other' }
  | { kind: 'prompt' }
  | { kind: 'amount'; amount: number }
  | { kind: 'invalid' };

export function parseGiveCoins(tokens: string[]): GiveCoinsParse {
  if (tokens.length === 0) return { kind: 'other' };
  const joined = tokens.join(' ');
  const m = /^(?:give[\s_-]*coins)(?:\s+(.*))?$/.exec(joined);
  if (!m) return { kind: 'other' };
  const rest = (m[1] ?? '').trim();
  if (!rest) return { kind: 'prompt' };
  const amount = parseCoinAmount(rest);
  return amount === null ? { kind: 'invalid' } : { kind: 'amount', amount };
}
