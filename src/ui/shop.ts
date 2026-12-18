import { MATERIAL_PACK, MATERIAL_PACK_COST } from '../sim/constants';
import {
  buyIcbmPack,
  HOMING_BASE_COST,
  HOMING_SHOP_MAX,
  ICBM_PACK_COST,
  ICBM_PACK_USES,
  loadCoins,
  materialUpgradeKey,
  saveCoins,
  spendCoins,
  type CoinSave,
} from '../sim/powers/coins';
import type { MaterialKind } from '../sim/types';
import {
  COSMETICS,
  SLOT_LABEL,
  equip,
  equippedId,
  isOwned,
  markOwned,
  type CosmeticSlot,
} from '../render/cosmetics';

export interface ShopApi {
  open(): void;
  close(): void;
  isOpen(): boolean;
  refresh(): void;
  onChange: ((s: CoinSave) => void) | null;
}

const PATH_COST = 100_000_000;
const TANK_PLATE_COST = 500_000;
const TANK_PLATE_MAX = 3;
const ROCKET_COST = 750_000;
const ROCKET_MAX = 2;
const JET_STOCK_COST = 250_000;
const JET_STOCK_MAX = 4;

/** Shop coin label: 1K / 1M / 100M (capital suffix). */
function fmt(n: number): string {
  if (n >= 1_000_000_000) {
    const v = n / 1_000_000_000;
    return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + 'B';
  }
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + 'M';
  }
  if (n >= 1_000) {
    const v = n / 1_000;
    return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + 'K';
  }
  return String(n);
}

function lvl(s: CoinSave, key: string): number {
  return Math.max(0, Math.floor(s.upgrades[key] ?? 0));
}

export function mountShop(root: HTMLElement): ShopApi {
  const el = document.createElement('div');
  el.id = 'shop-panel';
  el.className = 'sheet hidden';
  el.innerHTML = `
    <div class="dialog shop-dialog">
      <div class="p-head">Shop<span class="r" id="shop-coins">0</span></div>
      <div class="d-body">
        <p class="sub">Buy upgrades and strike gear with the coins you've earned.</p>
        <div class="shop-rows" id="shop-rows"></div>
        <button type="button" class="btn" id="shop-close">Close</button>
      </div>
    </div>
  `;
  root.appendChild(el);
  const rows = el.querySelector('#shop-rows')!;
  const coinEl = el.querySelector('#shop-coins')!;

  let open = false;
  const api: ShopApi = {
    onChange: null,
    open() {
      open = true;
      el.classList.remove('hidden');
      document.body.classList.add('sheet-open');
      api.refresh();
    },
    close() {
      open = false;
      el.classList.add('hidden');
      document.body.classList.remove('sheet-open');
    },
    isOpen: () => open,
    refresh() {
      const s = loadCoins();
      coinEl.textContent = fmt(s.coins) + ' coins';
      const homingCost = HOMING_BASE_COST * Math.pow(2, s.homing);
      const plate = lvl(s, 'tankPlate');
      const rockets = lvl(s, 'rockets');
      const jets = lvl(s, 'jetStock');
      rows.innerHTML = `
        <button type="button" class="shop-row" data-buy="icbm">
          <span class="shop-name">ICBM pack</span>
          <span class="shop-blurb">Adds ${ICBM_PACK_USES} launches (you have ${s.icbmUses}).</span>
          <span class="shop-price">${fmt(ICBM_PACK_COST)}</span>
        </button>
        <button type="button" class="shop-row" data-buy="homing" ${s.homing >= HOMING_SHOP_MAX ? 'disabled' : ''}>
          <span class="shop-name">Homing missiles</span>
          <span class="shop-blurb">Missile tracking, level ${s.homing} of ${HOMING_SHOP_MAX}.</span>
          <span class="shop-price">${s.homing >= HOMING_SHOP_MAX ? 'Max' : fmt(homingCost)}</span>
        </button>
        <button type="button" class="shop-row" data-buy="path" ${s.pathing ? 'disabled' : ''}>
          <span class="shop-name">Pathing missiles</span>
          <span class="shop-blurb">Missiles steer around islands.</span>
          <span class="shop-price">${s.pathing ? 'Owned' : fmt(PATH_COST)}</span>
        </button>
        <button type="button" class="shop-row" data-buy="rockets" ${rockets >= ROCKET_MAX ? 'disabled' : ''}>
          <span class="shop-name">Rocket pods</span>
          <span class="shop-blurb">Stronger jet rockets, level ${rockets} of ${ROCKET_MAX}.</span>
          <span class="shop-price">${rockets >= ROCKET_MAX ? 'Max' : fmt(ROCKET_COST * Math.pow(2, rockets))}</span>
        </button>
        <button type="button" class="shop-row" data-buy="plate" ${plate >= TANK_PLATE_MAX ? 'disabled' : ''}>
          <span class="shop-name">Tank plate</span>
          <span class="shop-blurb">Extra tank armor, level ${plate} of ${TANK_PLATE_MAX}.</span>
          <span class="shop-price">${plate >= TANK_PLATE_MAX ? 'Max' : fmt(TANK_PLATE_COST * Math.pow(2, plate))}</span>
        </button>
        <button type="button" class="shop-row" data-buy="jet" ${jets >= JET_STOCK_MAX ? 'disabled' : ''}>
          <span class="shop-name">Extra jet</span>
          <span class="shop-blurb">One more jet at match start (${jets} of ${JET_STOCK_MAX}).</span>
          <span class="shop-price">${jets >= JET_STOCK_MAX ? 'Max' : fmt(JET_STOCK_COST)}</span>
        </button>
        ${materialRow(s, 'sand', 'Sand', 'Soft fill for a natural beach when you push a coastline out.')}
        ${materialRow(s, 'rock', 'Rock fill', 'Heavier fill that holds a new cape in place.')}
        ${materialRow(s, 'metal', 'Metal', 'Rebar and plate for a brand new cay in open water.')}
        ${materialRow(s, 'concrete', 'Concrete', 'Sets the core of grown shore and new islands.')}
        ${materialRow(s, 'water', 'Fresh water', 'For desalination gear and crops on young land.')}
        <div class="shop-sec" id="shop-cosmetics"><span>Cosmetics</span><small>Looks only, nothing here changes how a unit fights.</small></div>
        ${cosmeticRows()}
      `;
    },
  };

  function materialRow(s: CoinSave, kind: MaterialKind, title: string, blurb: string): string {
    const key = materialUpgradeKey(kind);
    const have = lvl(s, key);
    const pack = MATERIAL_PACK[kind];
    const cost = MATERIAL_PACK_COST[kind];
    return `<button type="button" class="shop-row" data-buy="mat-${kind}">
          <span class="shop-name">${title}</span>
          <span class="shop-blurb">${blurb} You have ${have}; this pack adds ${pack}.</span>
          <span class="shop-price">${fmt(cost)}</span>
        </button>`;
  }


  function cosmeticRows(): string {
    const slots: CosmeticSlot[] = ['shipTrail', 'jetTrail', 'tankTrail', 'paint', 'flag', 'tracer'];
    let html = '';
    for (const slot of slots) {
      html += `<div class="shop-slot">${SLOT_LABEL[slot]}</div>`;
      for (const c of COSMETICS.filter((x) => x.slot === slot)) {
        const owned = isOwned(c.id);
        const on = equippedId(slot) === c.id;
        const action = !owned ? fmt(c.price) : on ? 'Unequip' : 'Equip';
        html += `<button type="button" class="shop-row cosmetic${on ? ' equipped' : ''}" data-cos="${c.id}">
          <span class="cos-chip" style="--a: rgb(${c.rgb}); --b: rgb(${c.rgb2 ?? c.rgb})" data-slot="${slot}"></span>
          <span class="shop-name">${c.name}</span>
          <span class="shop-blurb">${c.blurb}</span>
          <span class="shop-price">${action}</span>
        </button>`;
      }
    }
    return html;
  }

  rows.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-buy], button[data-cos]') as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
    const cos = btn.dataset.cos;
    if (cos) {
      const item = COSMETICS.find((c) => c.id === cos);
      if (!item) return;
      if (!isOwned(cos)) {
        const next = spendCoins(item.price);
        if (!next) return;
        markOwned(cos);
        equip(cos);
        api.refresh();
        api.onChange?.(next);
        return;
      }
      equip(cos);
      api.refresh();
      return;
    }
    const buy = btn.dataset.buy;
    let s = loadCoins();
    if (buy === 'icbm') {
      const next = buyIcbmPack();
      if (!next) return;
      s = next;
    } else if (buy === 'homing') {
      if (s.homing >= HOMING_SHOP_MAX) return;
      const cost = HOMING_BASE_COST * Math.pow(2, s.homing);
      const next = spendCoins(cost);
      if (!next) return;
      next.homing += 1;
      saveCoins(next);
      s = next;
    } else if (buy === 'path') {
      if (s.pathing) return;
      const next = spendCoins(PATH_COST);
      if (!next) return;
      next.pathing = true;
      saveCoins(next);
      s = next;
    } else if (buy === 'rockets') {
      const n = lvl(s, 'rockets');
      if (n >= ROCKET_MAX) return;
      const next = spendCoins(ROCKET_COST * Math.pow(2, n));
      if (!next) return;
      next.upgrades.rockets = n + 1;
      saveCoins(next);
      s = next;
    } else if (buy === 'plate') {
      const n = lvl(s, 'tankPlate');
      if (n >= TANK_PLATE_MAX) return;
      const next = spendCoins(TANK_PLATE_COST * Math.pow(2, n));
      if (!next) return;
      next.upgrades.tankPlate = n + 1;
      saveCoins(next);
      s = next;
    } else if (buy === 'jet') {
      const n = lvl(s, 'jetStock');
      if (n >= JET_STOCK_MAX) return;
      const next = spendCoins(JET_STOCK_COST);
      if (!next) return;
      next.upgrades.jetStock = n + 1;
      saveCoins(next);
      s = next;
    } else if (buy?.startsWith('mat-')) {
      const kind = buy.slice(4) as MaterialKind;
      if (!(kind in MATERIAL_PACK)) return;
      const next = spendCoins(MATERIAL_PACK_COST[kind]);
      if (!next) return;
      const key = materialUpgradeKey(kind);
      next.upgrades[key] = lvl(next, key) + MATERIAL_PACK[kind];
      saveCoins(next);
      s = next;
    }
    api.refresh();
    api.onChange?.(s);
  });

  el.querySelector('#shop-close')!.addEventListener('click', () => api.close());
  el.addEventListener('click', (e) => {
    if (e.target === el) api.close();
  });
  return api;
}
