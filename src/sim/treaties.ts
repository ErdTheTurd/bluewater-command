/**
 * Treaties between navies. One side offers, the other accepts, and while the
 * treaty holds the two sides do not attack each other or claim each other's land.
 */
import type { FactionId, TreatyAction, WorldState } from './types';
import type { Rng } from './rng';

export const TREATY_OFFER_SECONDS = 60;
export const TREATY_REOFFER_SECONDS = 45;
const AI_DECIDE_SECONDS = 4;

export interface ColorName {
  id: FactionId;
  /** Everyday color name players are likely to type. */
  color: string;
}

/** Color words accepted for each navy, based on its map color. */
const COLOR_WORDS: Record<string, FactionId> = {
  blue: 0,
  cobalt: 0,
  bluewater: 0,
  red: 1,
  crimson: 1,
  halifax: 1,
  purple: 2,
  violet: 2,
  murmansk: 2,
  green: 3,
  jade: 3,
  busan: 3,
  silver: 4,
  white: 4,
  grey: 4,
  gray: 4,
  toulon: 4,
  brown: 5,
  sienna: 5,
  orange: 5,
  aden: 5,
};

export const FACTION_COLOR_WORDS = ['blue', 'red', 'purple', 'green', 'silver', 'brown'] as const;

export function factionColorWord(f: FactionId): string {
  return FACTION_COLOR_WORDS[f] ?? 'blue';
}

export function factionByColorWord(word: string): FactionId | null {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  const v = COLOR_WORDS[w];
  return v === undefined ? null : v;
}

/**
 * Parse treaty commands. Accepts ?treatygreen, treatygreen, treaty green,
 * ?treaty green, breaktreaty red, ?breaktreaty red, accepttreaty green and so on.
 * Returns null when the command is not a treaty command at all.
 */
export function parseTreatyCommand(
  cmd: string,
  args: string[],
): { action: TreatyAction; target: FactionId | null } | { error: string } | null {
  let c = cmd.toLowerCase();
  while (c.startsWith('?')) c = c.slice(1);
  const rest = [...args];
  let action: TreatyAction | null = null;
  let tail = '';
  const verbs: Array<[string, TreatyAction]> = [
    ['breaktreaty', 'break'],
    ['endtreaty', 'break'],
    ['canceltreaty', 'break'],
    ['accepttreaty', 'accept'],
    ['declinetreaty', 'decline'],
    ['rejecttreaty', 'decline'],
    ['offertreaty', 'offer'],
    ['treaty', 'offer'],
  ];
  for (const [v, a] of verbs) {
    if (c === v) {
      action = a;
      break;
    }
    if (c.startsWith(v) && c.length > v.length) {
      action = a;
      tail = c.slice(v.length);
      break;
    }
  }
  if (c === 'break' || c === 'end') {
    if ((rest[0] ?? '').replace(/^\?/, '') !== 'treaty') return null;
    action = 'break';
    rest.shift();
  }
  if ((c === 'accept' || c === 'decline' || c === 'reject') && rest.length) {
    const first = rest[0]!.replace(/^\?/, '');
    if (first === 'treaty') rest.shift();
    action = c === 'accept' ? 'accept' : 'decline';
  }
  if (!action) return null;
  const words = [tail, ...rest].map((w) => w.replace(/^\?/, '')).filter(Boolean);
  if (!words.length) {
    if (action === 'offer') return { action, target: null };
    return { error: 'Add the color of the navy, like /accept green.' };
  }
  const target = factionByColorWord(words[0]!);
  if (target === null) {
    return { error: "There is no navy with that color. Try blue, red, purple, green, silver or brown." };
  }
  return { action, target };
}

function ensure(world: WorldState) {
  if (!world.treaties) world.treaties = { active: [], offers: [], broken: [] };
  if (!world.treaties.broken) world.treaties.broken = [];
  return world.treaties;
}

function pair(a: FactionId, b: FactionId): [FactionId, FactionId] {
  return a < b ? [a, b] : [b, a];
}

export function hasTreaty(world: WorldState, a: number, b: number): boolean {
  const t = world.treaties;
  if (!t || a === b || a < 0 || b < 0) return false;
  const [x, y] = pair(a as FactionId, b as FactionId);
  for (const p of t.active) if (p[0] === x && p[1] === y) return true;
  return false;
}

/** Allied means the same navy or a treaty partner. Used by targeting and damage. */
export function areAllied(world: WorldState, a: number, b: number): boolean {
  if (a === b) return true;
  const t = world.treaties;
  if (!t || t.active.length === 0) return false;
  return hasTreaty(world, a, b);
}

/** Treaty partners of a faction, sorted by id. */
export function treatyPartners(world: WorldState, f: number): FactionId[] {
  const t = world.treaties;
  if (!t || !t.active.length) return [];
  const out: FactionId[] = [];
  for (const [a, b] of t.active) {
    if (a === f) out.push(b);
    else if (b === f) out.push(a);
  }
  return out.sort((x, y) => x - y);
}

export function treatySignature(world: WorldState): string {
  const t = world.treaties;
  if (!t || !t.active.length) return '';
  return t.active.map((p) => p[0] + '-' + p[1]).join(',');
}

function name(world: WorldState, f: FactionId): string {
  return world.factions[f]?.name ?? 'That navy';
}

function isHuman(world: WorldState, f: FactionId): boolean {
  const fac = world.factions[f];
  if (!fac) return false;
  if (fac.isPlayer) return true;
  return (world.factionHumans?.[f]?.length ?? 0) > 0;
}

function say(world: WorldState, msg: string): void {
  world.message = msg;
  world.messageT = 4.5;
}

export interface TreatyOutcome {
  ok: boolean;
  message: string;
}

export function applyTreatyCommand(
  world: WorldState,
  actor: FactionId,
  action: TreatyAction,
  target: FactionId,
): TreatyOutcome {
  const t = ensure(world);
  if (!world.factions[target]) return { ok: false, message: 'That navy is not in this match.' };
  if (target === actor) return { ok: false, message: 'You cannot make a treaty with your own navy.' };
  const me = name(world, actor);
  const them = name(world, target);
  const color = factionColorWord(target);

  if (action === 'offer') {
    if (hasTreaty(world, actor, target)) {
      return { ok: false, message: 'You already have a treaty with ' + them + '.' };
    }
    // Offering back to a navy that already offered you counts as accepting.
    const incoming = t.offers.find((o) => o[0] === target && o[1] === actor);
    if (incoming) return applyTreatyCommand(world, actor, 'accept', target);
    if (t.offers.some((o) => o[0] === actor && o[1] === target)) {
      return { ok: false, message: 'Your treaty offer to ' + them + ' is still waiting for an answer.' };
    }
    if (!world.factions[target]!.alive) return { ok: false, message: them + ' is already out of the fight.' };
    t.offers.push([actor, target, world.time]);
    if (isHuman(world, target)) {
      say(
        world,
        me + ' offered ' + them + ' a treaty. ' + them + ' can type /accept ' + factionColorWord(actor) + ' or /decline ' + factionColorWord(actor) + '.',
      );
    } else {
      say(world, me + ' offered ' + them + ' a treaty, and ' + them + ' is thinking it over.');
    }
    return { ok: true, message: world.message };
  }

  if (action === 'accept' || action === 'decline') {
    const idx = t.offers.findIndex((o) => o[0] === target && o[1] === actor);
    if (idx < 0) {
      return { ok: false, message: them + ' has not offered you a treaty.' };
    }
    t.offers.splice(idx, 1);
    if (action === 'decline') {
      say(world, me + ' turned down the treaty offer from ' + them + '.');
      return { ok: true, message: world.message };
    }
    const p = pair(actor, target);
    t.active.push(p);
    t.offers = t.offers.filter((o) => !((o[0] === actor && o[1] === target) || (o[0] === target && o[1] === actor)));
    say(world, me + ' and ' + them + ' agreed to a treaty, so their islands are checkered now and they will not attack each other.');
    return { ok: true, message: world.message };
  }

  // break
  const [x, y] = pair(actor, target);
  const before = t.active.length;
  t.active = t.active.filter((p) => !(p[0] === x && p[1] === y));
  if (t.active.length === before) {
    const oi = t.offers.findIndex((o) => (o[0] === actor && o[1] === target) || (o[0] === target && o[1] === actor));
    if (oi >= 0) {
      t.offers.splice(oi, 1);
      say(world, 'The treaty offer between ' + me + ' and ' + them + ' was withdrawn.');
      return { ok: true, message: world.message };
    }
    return { ok: false, message: 'You do not have a treaty with ' + them + '.' };
  }
  t.broken.push([x, y, world.time]);
  void color;
  say(world, me + ' broke the treaty with ' + them + ', so they are enemies again.');
  return { ok: true, message: world.message };
}

function strength(world: WorldState, f: FactionId): number {
  let s = 0;
  for (const o of world.ownership) if (o === f) s += 3;
  for (const u of world.units) if (u.alive && u.faction === f && u.kind !== 'soldier') s += 1;
  return s;
}

/** AI answer to an offer. Takes a treaty when it is not clearly winning, and refuses a much weaker navy that is losing. */
export function aiAcceptsTreaty(world: WorldState, ai: FactionId, from: FactionId): boolean {
  const mine = strength(world, ai);
  const theirs = strength(world, from);
  let leader = 0;
  for (const f of world.factions) leader = Math.max(leader, strength(world, f.id));
  const friendlyMode = world.config.mode === 'allies';
  // Already far ahead of everyone: no reason to tie hands.
  if (!friendlyMode && mine >= leader && mine > theirs * 1.6) return false;
  // A much stronger navy offering peace is usually worth taking.
  if (theirs > mine * 1.25) return true;
  // Otherwise accept unless the offerer is weak and we are doing well.
  if (theirs * 2 < mine && mine >= leader * 0.8) return friendlyMode;
  return true;
}

/** Expire offers, let AI answer offers, and end treaties when a side is knocked out. */
export function tickTreaties(world: WorldState, _rng: Rng, _dt: number): void {
  const t = world.treaties;
  if (!t) return;
  if (t.active.length) {
    t.active = t.active.filter(([a, b]) => {
      const fa = world.factions[a];
      const fb = world.factions[b];
      if (fa?.alive && fb?.alive) return true;
      const gone = !fa?.alive ? a : b;
      say(world, 'The treaty with ' + name(world, gone) + ' ended because ' + name(world, gone) + ' is out of the fight.');
      return false;
    });
  }
  if (!t.offers.length) return;
  const keep: typeof t.offers = [];
  const decisions: Array<[FactionId, FactionId, boolean]> = [];
  for (const o of t.offers) {
    const [from, to, at] = o;
    if (world.time - at > TREATY_OFFER_SECONDS) {
      say(world, 'The treaty offer from ' + name(world, from) + ' to ' + name(world, to) + ' expired.');
      continue;
    }
    if (!world.factions[from]?.alive || !world.factions[to]?.alive) continue;
    if (!isHuman(world, to) && world.time - at >= AI_DECIDE_SECONDS) {
      decisions.push([to, from, aiAcceptsTreaty(world, to, from)]);
      continue;
    }
    keep.push(o);
  }
  // Keep the offers being answered in place so accept and decline can find them.
  t.offers = keep.concat(
    decisions
      .map(([to, from]) => t.offers.find((o) => o[0] === from && o[1] === to))
      .filter((o): o is [FactionId, FactionId, number] => !!o),
  );
  for (const [to, from, yes] of decisions) {
    applyTreatyCommand(world, to, yes ? 'accept' : 'decline', from);
  }
}

/** Pending offers made to this faction, for the HUD prompt. */
export function pendingOffersTo(world: WorldState, f: FactionId): FactionId[] {
  const t = world.treaties;
  if (!t) return [];
  return t.offers.filter((o) => o[1] === f).map((o) => o[0]);
}
