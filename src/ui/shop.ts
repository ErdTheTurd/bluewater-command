import {
  buyIcbmPack,
  HOMING_BASE_COST,
  HOMING_SHOP_MAX,
  ICBM_PACK_COST,
  ICBM_PACK_USES,
  loadCoins,
  saveCoins,
  spendCoins,
  type CoinSave,
} from '../sim/powers/coins';

export interface ShopApi {
  open(): void;
  close(): void;
  isOpen(): boolean;
  refresh(): void;
  onChange: ((s: CoinSave) => void) | null;
}

const PATH_COST = 100_000_000;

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

export function mountShop(root: HTMLElement): ShopApi {
  const el = document.createElement('div');
  el.id = 'shop-panel';
  el.className = 'sheet hidden';
  el.innerHTML = `
    <div class="dialog shop-dialog">
      <div class="p-head">Shop<span class="r" id="shop-coins">0</span></div>
      <div class="d-body">
        <p class="sub">Spend coins on strike gear.</p>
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
      api.refresh();
    },
    close() {
      open = false;
      el.classList.add('hidden');
    },
    isOpen: () => open,
    refresh() {
      const s = loadCoins();
      coinEl.textContent = fmt(s.coins) + ' coins';
      const homingCost = HOMING_BASE_COST * Math.pow(2, s.homing);
      rows.innerHTML = `
        <button type="button" class="shop-row" data-buy="icbm">
          <span class="shop-name">ICBM pack</span>
          <span class="shop-blurb">${ICBM_PACK_USES} launches · held ${s.icbmUses}</span>
          <span class="shop-price">${fmt(ICBM_PACK_COST)}</span>
        </button>
        <button type="button" class="shop-row" data-buy="homing" ${s.homing >= HOMING_SHOP_MAX ? 'disabled' : ''}>
          <span class="shop-name">Homing missiles</span>
          <span class="shop-blurb">Level ${s.homing}/${HOMING_SHOP_MAX}</span>
          <span class="shop-price">${s.homing >= HOMING_SHOP_MAX ? 'Max' : fmt(homingCost)}</span>
        </button>
        <button type="button" class="shop-row" data-buy="path" ${s.pathing ? 'disabled' : ''}>
          <span class="shop-name">Pathing missiles</span>
          <span class="shop-blurb">Steer around islands</span>
          <span class="shop-price">${s.pathing ? 'Owned' : fmt(PATH_COST)}</span>
        </button>
      `;
    },
  };

  rows.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-buy]') as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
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
