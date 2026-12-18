/**
 * Cosmetic shop items. Purely visual, stored in localStorage, and applied only
 * to your own faction's units on this screen. Nothing equipped means the
 * default look, unchanged.
 */

export type CosmeticSlot = 'shipTrail' | 'jetTrail' | 'tankTrail' | 'paint' | 'flag' | 'tracer';

export interface CosmeticItem {
  id: string;
  slot: CosmeticSlot;
  name: string;
  blurb: string;
  price: number;
  /** Main color used by the effect, as an rgb triplet. */
  rgb: string;
  /** Second color for two-tone effects. */
  rgb2?: string;
}

export const SLOT_LABEL: Record<CosmeticSlot, string> = {
  shipTrail: 'Ship wakes',
  jetTrail: 'Jet contrails',
  tankTrail: 'Tank tracks',
  paint: 'Paint schemes',
  flag: 'Flags',
  tracer: 'Tracers',
};

export const COSMETICS: readonly CosmeticItem[] = [
  { id: 'wake-foam', slot: 'shipTrail', name: 'Heavy foam wake', blurb: 'A broader, brighter wash of foam behind your ships.', price: 120_000, rgb: '236,250,246' },
  { id: 'wake-twin', slot: 'shipTrail', name: 'Twin screw wake', blurb: 'Two narrow lines of foam running back from the stern.', price: 180_000, rgb: '226,244,240' },
  { id: 'wake-teal', slot: 'shipTrail', name: 'Teal wake', blurb: 'Foam with a faint teal tint, like sunlit shallows.', price: 220_000, rgb: '150,214,206' },
  { id: 'jet-grey', slot: 'jetTrail', name: 'Smoke trail', blurb: 'A soft grey exhaust trail instead of white vapor.', price: 120_000, rgb: '176,180,182' },
  { id: 'jet-amber', slot: 'jetTrail', name: 'Amber contrail', blurb: 'A warm amber tint on the contrail, easy to spot from above.', price: 200_000, rgb: '236,196,132' },
  { id: 'jet-blue', slot: 'jetTrail', name: 'Ice blue contrail', blurb: 'A pale blue contrail that fades out slowly.', price: 200_000, rgb: '176,210,236' },
  { id: 'tank-tracks', slot: 'tankTrail', name: 'Track marks', blurb: 'Two dark tread lines left in the dirt behind your tanks.', price: 100_000, rgb: '62,52,38' },
  { id: 'tank-dust', slot: 'tankTrail', name: 'Dust trail', blurb: 'A low tan dust cloud kicked up behind moving tanks.', price: 150_000, rgb: '196,176,136' },
  { id: 'tank-mud', slot: 'tankTrail', name: 'Muddy ruts', blurb: 'Dark, wet looking ruts behind the tracks.', price: 150_000, rgb: '84,66,46' },
  { id: 'paint-slate', slot: 'paint', name: 'Slate deck paint', blurb: 'A darker slate band across the deck of your units.', price: 250_000, rgb: '70,82,92' },
  { id: 'paint-sand', slot: 'paint', name: 'Desert sand paint', blurb: 'A sandy tan band, like a unit painted for dry country.', price: 250_000, rgb: '196,176,130' },
  { id: 'paint-olive', slot: 'paint', name: 'Olive drab paint', blurb: 'A muted olive band across the hull or fuselage.', price: 250_000, rgb: '96,104,66' },
  { id: 'flag-pennant', slot: 'flag', name: 'Signal pennant', blurb: 'A small swallowtail pennant flying from your units.', price: 140_000, rgb: '232,226,206', rgb2: '160,48,44' },
  { id: 'flag-stripe', slot: 'flag', name: 'Striped ensign', blurb: 'A small striped flag in navy blue and cream.', price: 180_000, rgb: '40,66,110', rgb2: '232,226,206' },
  { id: 'tracer-green', slot: 'tracer', name: 'Green tracers', blurb: 'Your gun rounds and shells glow a dull green.', price: 160_000, rgb: '170,226,140' },
  { id: 'tracer-red', slot: 'tracer', name: 'Red tracers', blurb: 'Your gun rounds and shells glow a dull red.', price: 160_000, rgb: '236,120,96' },
];

const KEY = 'bwc_cosmetics_v1';

interface CosmeticSave {
  owned: string[];
  equipped: Partial<Record<CosmeticSlot, string>>;
}

let cache: CosmeticSave | null = null;
/** Faction whose units wear the local cosmetics. */
let localFaction = 0;

function load(): CosmeticSave {
  if (cache) return cache;
  let s: CosmeticSave = { owned: [], equipped: {} };
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) {
      const j = JSON.parse(raw) as Partial<CosmeticSave>;
      const ids = new Set(COSMETICS.map((c) => c.id));
      s = {
        owned: Array.isArray(j.owned) ? j.owned.filter((x) => ids.has(x)) : [],
        equipped: {},
      };
      for (const c of COSMETICS) {
        if (j.equipped?.[c.slot] === c.id && s.owned.includes(c.id)) s.equipped[c.slot] = c.id;
      }
    }
  } catch {
    /* ignore bad saves */
  }
  cache = s;
  return s;
}

function save(): void {
  try {
    if (typeof localStorage !== 'undefined' && cache) localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* storage may be blocked */
  }
}

export function isOwned(id: string): boolean {
  return load().owned.includes(id);
}

export function markOwned(id: string): void {
  const s = load();
  if (!s.owned.includes(id)) s.owned.push(id);
  save();
}

export function equippedId(slot: CosmeticSlot): string | null {
  return load().equipped[slot] ?? null;
}

export function equip(id: string): void {
  const item = COSMETICS.find((c) => c.id === id);
  if (!item || !isOwned(id)) return;
  const s = load();
  if (s.equipped[item.slot] === id) delete s.equipped[item.slot];
  else s.equipped[item.slot] = id;
  save();
}

export function setCosmeticFaction(f: number): void {
  localFaction = f;
}

export function cosmeticFaction(): number {
  return localFaction;
}

export function equippedItem(slot: CosmeticSlot): CosmeticItem | null {
  const id = equippedId(slot);
  return id ? COSMETICS.find((c) => c.id === id) ?? null : null;
}

/** Equipped item for a unit, only if it belongs to the local faction. */
export function cosmeticFor(slot: CosmeticSlot, faction: number): CosmeticItem | null {
  if (faction !== localFaction) return null;
  return equippedItem(slot);
}
