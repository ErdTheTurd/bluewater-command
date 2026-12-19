/**
 * Treaties between navies. One side offers, the other accepts, and while the
 * treaty holds the two sides do not attack each other or claim each other's land.
 */
import type { FactionId, SupplyShareDeal, TreatyAction, TreatyDealOffer, WorldState } from './types';
import type { Rng } from './rng';
import { isLandKind } from './map';
import { ejectRunwayIntruders } from './embark';
import { reseatGarrison } from './garrison';
import { statFor } from './medals';
import { getIslandUpgrades } from './islandUpgrades';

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
  if (!world.treaties) {
    world.treaties = { active: [], offers: [], broken: [], activeSince: {}, supplyShares: [], dealOffers: [] };
  }
  if (!world.treaties.broken) world.treaties.broken = [];
  if (!world.treaties.activeSince) world.treaties.activeSince = {};
  if (!world.treaties.supplyShares) world.treaties.supplyShares = [];
  if (!world.treaties.dealOffers) world.treaties.dealOffers = [];
  return world.treaties;
}

function pairKey(a: FactionId, b: FactionId): string {
  const [x, y] = pair(a, b);
  return `${x}-${y}`;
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
    t.activeSince![pairKey(actor, target)] = world.time;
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
  delete t.activeSince![pairKey(x, y)];
  t.supplyShares = (t.supplyShares ?? []).filter(
    (d) => !((d.from === x && d.to === y) || (d.from === y && d.to === x)),
  );
  t.dealOffers = (t.dealOffers ?? []).filter(
    (o) => !((o.from === x && o.to === y) || (o.from === y && o.to === x)),
  );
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
export function tickTreaties(world: WorldState, rng: Rng, _dt: number): void {
  const t = world.treaties;
  if (!t) return;
  if (t.active.length) {
    t.active = t.active.filter(([a, b]) => {
      const fa = world.factions[a];
      const fb = world.factions[b];
      if (fa?.alive && fb?.alive) {
        const key = pairKey(a, b);
        if (t.activeSince && t.activeSince[key] === undefined) {
          t.activeSince[key] = world.time;
        }
        const dur = world.time - (t.activeSince?.[key] ?? world.time);
        const sa = statFor(world, a);
        const sb = statFor(world, b);
        if (sa && dur > sa.longestTreatySec) sa.longestTreatySec = dur;
        if (sb && dur > sb.longestTreatySec) sb.longestTreatySec = dur;
        return true;
      }
      const gone = !fa?.alive ? a : b;
      t.supplyShares = (t.supplyShares ?? []).filter(
        (d) => !((d.from === a && d.to === b) || (d.from === b && d.to === a)),
      );
      say(world, 'The treaty with ' + name(world, gone) + ' ended because ' + name(world, gone) + ' is out of the fight.');
      return false;
    });
  }
  // Tick pending treaty deal offers (expire or let AI answer).
  if (t.dealOffers && t.dealOffers.length) {
    const keepDeals: TreatyDealOffer[] = [];
    const aiDeals: Array<{ offer: TreatyDealOffer; accept: boolean }> = [];
    for (const o of t.dealOffers) {
      if (world.time - o.offeredAt > TREATY_OFFER_SECONDS) {
        say(world, 'The treaty deal offer from ' + name(world, o.from) + ' to ' + name(world, o.to) + ' expired.');
        continue;
      }
      if (!world.factions[o.from]?.alive || !world.factions[o.to]?.alive) continue;
      if (!isHuman(world, o.to) && world.time - o.offeredAt >= AI_DECIDE_SECONDS) {
        aiDeals.push({ offer: o, accept: aiAcceptsDeal(world, o) });
        continue;
      }
      keepDeals.push(o);
    }
    t.dealOffers = keepDeals.concat(aiDeals.map((d) => d.offer));
    for (const d of aiDeals) {
      respondToTreatyDeal(world, d.offer.to, d.offer.from, d.accept, rng);
    }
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


function islandTradeValue(world: WorldState, tid: number): number {
  const terr = world.territories[tid];
  if (!terr) return 0;
  const up = getIslandUpgrades(world, tid);
  const upVal = (up.battery ? 18 : 0) + (up.repairDock ? 15 : 0) + (up.radar ? 12 : 0);
  return terr.income + upVal + (terr.kind === 'airbase' ? 12 : terr.kind === 'port' ? 8 : 0);
}

export function aiAcceptsDeal(world: WorldState, offer: TreatyDealOffer): boolean {
  if (offer.kind === 'tradeIsland') {
    const giveVal = offer.giveTerritoryId !== undefined && offer.giveTerritoryId >= 0
      ? islandTradeValue(world, offer.giveTerritoryId)
      : 0;
    const wantVal = offer.wantTerritoryId !== undefined && offer.wantTerritoryId >= 0
      ? islandTradeValue(world, offer.wantTerritoryId)
      : 0;
    // Pure gift: AI always accepts.
    if (wantVal <= 0 && giveVal > 0) return true;
    const allied = hasTreaty(world, offer.from, offer.to);
    return giveVal >= wantVal * (allied ? 0.65 : 0.85);
  }
  // Supply sharing: accept reasonable pacts (10..35%) with allies.
  const pct = offer.percent ?? 20;
  return hasTreaty(world, offer.from, offer.to) && pct >= 5 && pct <= 35;
}

export function proposeIslandTrade(
  world: WorldState,
  actor: FactionId,
  target: FactionId,
  giveTerritoryId: number,
  wantTerritoryId?: number,
  rng?: Rng,
): TreatyOutcome {
  const t = ensure(world);
  if (!world.factions[target]?.alive) return { ok: false, message: 'That navy is not in the match.' };
  if (target === actor) return { ok: false, message: 'You cannot trade an island with your own navy.' };
  const giveT = world.territories[giveTerritoryId];
  if (!giveT || !isLandKind(giveT.kind) || world.ownership[giveTerritoryId] !== actor) {
    return { ok: false, message: 'You can only offer a land island that you currently own.' };
  }
  const hasWant = wantTerritoryId !== undefined && wantTerritoryId >= 0;
  let wantT = hasWant ? world.territories[wantTerritoryId!] : undefined;
  if (hasWant && (!wantT || !isLandKind(wantT.kind) || world.ownership[wantTerritoryId!] !== target)) {
    return { ok: false, message: 'The other navy does not own that requested island.' };
  }

  const offer: TreatyDealOffer = {
    id: world.nextId++,
    kind: 'tradeIsland',
    from: actor,
    to: target,
    giveTerritoryId,
    wantTerritoryId: hasWant ? wantTerritoryId : -1,
    offeredAt: world.time,
  };
  // Replace any earlier pending deal offer between the same pair.
  t.dealOffers = (t.dealOffers ?? []).filter((o) => !(o.from === actor && o.to === target));
  t.dealOffers.push(offer);

  const me = name(world, actor);
  const them = name(world, target);
  if (hasWant && wantT) {
    say(world, `${me} offered to trade ${giveT.name} for ${them}'s ${wantT.name}.`);
  } else {
    say(world, `${me} offered to give ${giveT.name} to ${them}.`);
  }

  // If target is AI and we were given an rng, let pure gifts go through immediately for snappy UX.
  if (!isHuman(world, target) && !hasWant && rng) {
    return respondToTreatyDeal(world, target, actor, true, rng);
  }
  return { ok: true, message: world.message };
}

export function proposeSupplyShare(
  world: WorldState,
  actor: FactionId,
  target: FactionId,
  rawPercent: number,
): TreatyOutcome {
  const t = ensure(world);
  if (!world.factions[target]?.alive) return { ok: false, message: 'That navy is not in the match.' };
  if (target === actor) return { ok: false, message: 'You cannot share supply income with yourself.' };
  if (!hasTreaty(world, actor, target)) {
    return {
      ok: false,
      message: `You need an active treaty with ${name(world, target)} before sharing supply income.`,
    };
  }
  const percent = Math.max(5, Math.min(50, Math.round(rawPercent || 20)));
  const offer: TreatyDealOffer = {
    id: world.nextId++,
    kind: 'shareSupply',
    from: actor,
    to: target,
    percent,
    offeredAt: world.time,
  };
  t.dealOffers = (t.dealOffers ?? []).filter((o) => !(o.from === actor && o.to === target));
  t.dealOffers.push(offer);
  say(
    world,
    `${name(world, actor)} proposed sharing ${percent}% of supply income with ${name(world, target)}.`,
  );
  return { ok: true, message: world.message };
}

export function respondToTreatyDeal(
  world: WorldState,
  actor: FactionId,
  from: FactionId,
  accept: boolean,
  rng: Rng,
): TreatyOutcome {
  const t = ensure(world);
  const list = t.dealOffers ?? [];
  const idx = list.findIndex((o) => o.from === from && o.to === actor);
  if (idx < 0) {
    return { ok: false, message: `${name(world, from)} has not sent you a treaty deal.` };
  }
  const offer = list[idx]!;
  list.splice(idx, 1);

  const me = name(world, actor);
  const them = name(world, from);
  if (!accept) {
    say(world, `${me} turned down the deal from ${them}.`);
    return { ok: true, message: world.message };
  }

  if (offer.kind === 'tradeIsland') {
    const giveId = offer.giveTerritoryId ?? -1;
    const wantId = offer.wantTerritoryId ?? -1;
    if (giveId < 0 || world.ownership[giveId] !== from) {
      return { ok: false, message: 'That island is no longer owned by the offering navy.' };
    }
    if (wantId >= 0 && world.ownership[wantId] !== actor) {
      return { ok: false, message: 'That requested island is no longer owned by your navy.' };
    }
    world.ownership[giveId] = actor;
    ejectRunwayIntruders(world, giveId);
    reseatGarrison(world, rng, giveId, actor);
    if (wantId >= 0) {
      world.ownership[wantId] = from;
      ejectRunwayIntruders(world, wantId);
      reseatGarrison(world, rng, wantId, from);
      say(
        world,
        `${them} and ${me} traded ${world.territories[giveId]?.name ?? 'an island'} for ${world.territories[wantId]?.name ?? 'an island'}.`,
      );
    } else {
      say(
        world,
        `${them} handed over ${world.territories[giveId]?.name ?? 'an island'} to ${me}.`,
      );
    }
  } else if (offer.kind === 'shareSupply') {
    const pct = Math.max(5, Math.min(50, offer.percent ?? 20));
    t.supplyShares = (t.supplyShares ?? []).filter(
      (d) => !((d.from === from && d.to === actor) || (d.from === actor && d.to === from)),
    );
    const dealA: SupplyShareDeal = { from, to: actor, percent: pct };
    const dealB: SupplyShareDeal = { from: actor, to: from, percent: pct };
    t.supplyShares.push(dealA, dealB);
    say(
      world,
      `${them} and ${me} agreed to share ${pct}% of their supply income each cycle.`,
    );
  }

  const s1 = statFor(world, actor);
  const s2 = statFor(world, from);
  if (s1) s1.treatyDealsMade += 1;
  if (s2) s2.treatyDealsMade += 1;
  world.events.push({
    type: 'treatyDeal',
    x: 0,
    y: 0,
    faction: actor,
    otherId: from,
  });
  return { ok: true, message: world.message };
}

export function pendingDealOffersTo(world: WorldState, f: FactionId): TreatyDealOffer[] {
  return (world.treaties?.dealOffers ?? []).filter((o) => o.to === f);
}

export function activeSupplySharesFor(world: WorldState, f: FactionId): SupplyShareDeal[] {
  return (world.treaties?.supplyShares ?? []).filter((d) => d.from === f);
}
